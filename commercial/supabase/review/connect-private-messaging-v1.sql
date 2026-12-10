-- REVIEW ONLY. Disposable DB, after student-training-recovery-rpc-v1.
-- Direct one-to-one contact; no implicit team inbox, no files or external push.
create table app_private.connect_threads_v1(
 id uuid primary key,organization_id uuid not null,client_id uuid not null,
 student_id uuid not null references auth.users(id),staff_id uuid not null references auth.users(id),
 linked_at timestamptz not null,label text not null check(length(label) between 2 and 80),
 created_at timestamptz not null default statement_timestamp(),closed_at timestamptz,
 unique(organization_id,client_id,student_id,staff_id,linked_at),
 foreign key(client_id,organization_id) references public.clients(id,organization_id),
 check(student_id<>staff_id)
);
create table app_private.connect_messages_v1(
 thread_id uuid not null references app_private.connect_threads_v1(id),seq integer not null check(seq between 1 and 1000000),
 request_id uuid not null unique,sender_id uuid not null references auth.users(id),
 sender_role text not null check(sender_role in ('student','staff')),
 topic text not null check(topic in ('general','training','nutrition','assessment')),
 body text not null check(length(body) between 1 and 2000 and octet_length(body)<=8000),
 sent_at timestamptz not null default statement_timestamp(),primary key(thread_id,seq)
);
create index connect_messages_rate_v1 on app_private.connect_messages_v1(sender_id,sent_at);
alter table app_private.connect_threads_v1 enable row level security;
alter table app_private.connect_messages_v1 enable row level security;
revoke all on app_private.connect_threads_v1,app_private.connect_messages_v1 from public,anon,authenticated;
create function app_private.connect_staff_allowed_v1(o uuid,c uuid,u uuid)
returns boolean language sql stable security invoker set search_path='' as $f$
 select exists(select 1 from public.client_assignments a join public.staff_capabilities s using(organization_id,user_id)
 join public.organization_members m using(organization_id,user_id)
 join public.clients cl on (cl.organization_id,cl.id)=(a.organization_id,a.client_id)
 join auth.users au on au.id=a.user_id
 where a.organization_id=o and a.client_id=c and a.user_id=u and s.module='followup' and s.can_write and cl.archived_at is null
 and au.email_confirmed_at is not null and (au.banned_until is null or au.banned_until<=statement_timestamp()));
$f$;
create function app_private.connect_actor_v1(o uuid,c uuid,u uuid,audience text)
returns uuid language plpgsql security invoker set search_path='' as $f$
declare a uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if audience='student' then return app_private.student_module_actor_v1(o,c,u,false);end if;
 if audience is distinct from 'staff' or a is null or a is distinct from u or not app_private.connect_staff_allowed_v1(o,c,a)
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' then raise exception using errcode='42501',message='Connect denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Connect denied';end if;
 perform app_private.require_aal2_session();return a;
end;$f$;
create function app_private.connect_link_current_v1(t app_private.connect_threads_v1)
returns boolean language sql stable security invoker set search_path='' as $f$
 select app_private.connect_staff_allowed_v1(t.organization_id,t.client_id,t.staff_id)
 and exists(select 1 from public.client_users l join auth.users u on u.id=l.user_id
 where l.organization_id=t.organization_id and l.client_id=t.client_id and l.user_id=t.student_id
 and l.linked_at=t.linked_at and l.revoked_at is null and u.email_confirmed_at is not null
 and (u.banned_until is null or u.banned_until<=statement_timestamp()));
$f$;
create function app_private.connect_thread_v1(o uuid,c uuid,u uuid,audience text,tid uuid)
returns app_private.connect_threads_v1 language plpgsql security invoker set search_path='' as $f$
declare a uuid:=app_private.connect_actor_v1(o,c,u,audience);t app_private.connect_threads_v1%rowtype;
begin
 select * into t from app_private.connect_threads_v1 where id=tid and organization_id=o and client_id=c
 and ((audience='student' and student_id=a) or (audience='staff' and staff_id=a));
 if not found or not app_private.connect_link_current_v1(t) then raise exception using errcode='42501',message='Connect denied';end if;
 return t;
end;$f$;
create function app_private.connect_list_v1(o uuid,c uuid,u uuid,audience text)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare a uuid:=app_private.connect_actor_v1(o,c,u,audience);items jsonb;recipient jsonb;
begin
 if audience='staff' then
 select jsonb_build_object('userId',l.user_id,'linkedAt',l.linked_at) into recipient
 from public.client_users l join auth.users au on au.id=l.user_id
 where l.organization_id=o and l.client_id=c and l.revoked_at is null and l.user_id<>a
 and au.email_confirmed_at is not null and (au.banned_until is null or au.banned_until<=statement_timestamp());
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'label',q.label,'closed',q.closed_at is not null,
 'started',exists(select 1 from app_private.connect_messages_v1 m where m.thread_id=q.id and m.sender_role='student')) order by q.id),'[]'::jsonb) into items
 from (select t.id,t.label,t.closed_at from app_private.connect_threads_v1 t where t.organization_id=o and t.client_id=c
 and ((audience='student' and t.student_id=a) or (audience='staff' and t.staff_id=a)) and app_private.connect_link_current_v1(t) order by t.id limit 21) q;
 if jsonb_array_length(items)>20 then raise exception using errcode='54000',message='Connect limit';end if;
 return jsonb_build_object('items',items,'recipient',recipient);
end;$f$;
create function app_private.connect_open_v1(o uuid,c uuid,u uuid,tid uuid,recipient uuid,link_time timestamptz,public_label text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid;t app_private.connect_threads_v1%rowtype;
begin
 perform 1 from public.organizations where id=o for update;
 a:=app_private.connect_actor_v1(o,c,u,'staff');
 if tid is null or tid='00000000-0000-0000-0000-000000000000'::uuid or recipient is null or recipient=a or link_time is null
 or public_label is null or length(public_label) not between 2 and 80 or btrim(public_label)<>public_label or public_label ~ '[[:cntrl:]]' then raise exception using errcode='22023',message='Invalid channel';end if;
 if not exists(select 1 from public.client_users l join auth.users au on au.id=l.user_id where l.organization_id=o and l.client_id=c and l.user_id=recipient and l.linked_at=link_time and l.revoked_at is null and au.email_confirmed_at is not null and (au.banned_until is null or au.banned_until<=statement_timestamp())) then raise exception using errcode='42501',message='Recipient unavailable';end if;
 select * into t from app_private.connect_threads_v1 where id=tid;
 if found then
 if t.organization_id<>o or t.client_id<>c or t.staff_id<>a or t.student_id<>recipient or t.linked_at<>link_time or t.label<>public_label then raise exception using errcode='PT409',message='Channel conflict';end if;
 return jsonb_build_object('threadId',tid,'replayed',true);
 end if;
 if (select count(*) from app_private.connect_threads_v1 x where x.organization_id=o and x.client_id=c and x.student_id=recipient and x.linked_at=link_time)>=20 then raise exception using errcode='54000',message='Channel limit';end if;
 if exists(select 1 from app_private.connect_threads_v1 x where x.organization_id=o and x.client_id=c and x.staff_id=a and x.student_id=recipient and x.linked_at=link_time) then raise exception using errcode='PT409',message='Channel already exists';end if;
 insert into app_private.connect_threads_v1(id,organization_id,client_id,student_id,staff_id,linked_at,label) values(tid,o,c,recipient,a,link_time,public_label);
 perform app_private.connect_actor_v1(o,c,u,'staff');
 return jsonb_build_object('threadId',tid,'replayed',false);
end;$f$;
create function app_private.connect_read_v1(o uuid,c uuid,u uuid,audience text,tid uuid,before_seq integer)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare t app_private.connect_threads_v1:=app_private.connect_thread_v1(o,c,u,audience,tid);items jsonb;cursor_seq integer;
begin
 if before_seq is not null and before_seq not between 1 and 1000000 then raise exception using errcode='22023',message='Invalid cursor';end if;
 select coalesce(jsonb_agg(jsonb_build_object('seq',m.seq,'sender',m.sender_role,'topic',m.topic,'body',m.body,'sentAt',m.sent_at) order by m.seq desc),'[]'::jsonb) into items
 from (select x.* from app_private.connect_messages_v1 x where x.thread_id=t.id and (before_seq is null or x.seq<before_seq) order by x.seq desc limit 26) m;
 if jsonb_array_length(items)>25 then items:=items-25;cursor_seq:=(items->24->>'seq')::integer;end if;
 return jsonb_build_object('threadId',t.id,'closed',t.closed_at is not null,'started',exists(select 1 from app_private.connect_messages_v1 m where m.thread_id=t.id and m.sender_role='student'),'items',items,'nextBefore',cursor_seq);
end;$f$;
create function app_private.connect_send_v1(o uuid,c uuid,u uuid,audience text,tid uuid,rid uuid,category text,message text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare t app_private.connect_threads_v1%rowtype;m app_private.connect_messages_v1%rowtype;n integer;a uuid:=auth.uid();
begin
 perform 1 from public.organizations where id=o for update;
 t:=app_private.connect_thread_v1(o,c,u,audience,tid);
 if rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid or category is null or category not in ('general','training','nutrition','assessment')
 or message is null or length(message) not between 1 and 2000 or octet_length(message)>8000 or btrim(message,E' \n\r\t')<>message then raise exception using errcode='22023',message='Invalid message';end if;
 perform pg_advisory_xact_lock(hashtextextended('connect:'||rid::text,0));
 select * into m from app_private.connect_messages_v1 where request_id=rid;
 if found then
 if m.thread_id<>tid or m.sender_id<>a or m.sender_role<>audience or m.topic<>category or m.body<>message then raise exception using errcode='PT409',message='Request conflict';end if;
 return jsonb_build_object('requestId',rid,'threadId',tid,'seq',m.seq,'replayed',true);
 end if;
 if t.closed_at is not null or (audience='staff' and not exists(select 1 from app_private.connect_messages_v1 x where x.thread_id=tid and x.sender_role='student')) then raise exception using errcode='42501',message='Channel unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('connect-sender:'||a::text,0));
 if (select count(*) from app_private.connect_messages_v1 x where x.sender_id=a and x.sent_at>statement_timestamp()-interval '1 minute')>=20
 or (select count(*) from app_private.connect_messages_v1 x where x.sender_id=a and x.sent_at>statement_timestamp()-interval '24 hours')>=200 then raise exception using errcode='54000',message='Message limit';end if;
 select coalesce(max(x.seq),0)+1 into n from app_private.connect_messages_v1 x where x.thread_id=tid;
 insert into app_private.connect_messages_v1(thread_id,seq,request_id,sender_id,sender_role,topic,body) values(tid,n,rid,a,audience,category,message);
 perform app_private.connect_thread_v1(o,c,u,audience,tid);
 return jsonb_build_object('requestId',rid,'threadId',tid,'seq',n,'replayed',false);
end;$f$;
create function app_private.connect_close_v1(o uuid,c uuid,u uuid,audience text,tid uuid)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare t app_private.connect_threads_v1%rowtype;
begin
 perform 1 from public.organizations where id=o for update;
 t:=app_private.connect_thread_v1(o,c,u,audience,tid);
 update app_private.connect_threads_v1 set closed_at=statement_timestamp() where id=t.id and closed_at is null;
 return jsonb_build_object('threadId',tid,'closed',true);
end;$f$;
create function public.aura_connect_list_v1(o uuid,c uuid,u uuid,audience text) returns jsonb language sql security invoker set search_path='' as $f$select app_private.connect_list_v1(o,c,u,audience);$f$;
create function public.aura_connect_open_v1(o uuid,c uuid,u uuid,tid uuid,recipient uuid,link_time timestamptz,public_label text) returns jsonb language sql security invoker set search_path='' as $f$select app_private.connect_open_v1(o,c,u,tid,recipient,link_time,public_label);$f$;
create function public.aura_connect_read_v1(o uuid,c uuid,u uuid,audience text,tid uuid,before_seq integer) returns jsonb language sql security invoker set search_path='' as $f$select app_private.connect_read_v1(o,c,u,audience,tid,before_seq);$f$;
create function public.aura_connect_send_v1(o uuid,c uuid,u uuid,audience text,tid uuid,rid uuid,category text,message text) returns jsonb language sql security invoker set search_path='' as $f$select app_private.connect_send_v1(o,c,u,audience,tid,rid,category,message);$f$;
create function public.aura_connect_close_v1(o uuid,c uuid,u uuid,audience text,tid uuid) returns jsonb language sql security invoker set search_path='' as $f$select app_private.connect_close_v1(o,c,u,audience,tid);$f$;
revoke all on function app_private.connect_staff_allowed_v1(uuid,uuid,uuid),app_private.connect_actor_v1(uuid,uuid,uuid,text),app_private.connect_link_current_v1(app_private.connect_threads_v1),app_private.connect_thread_v1(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
revoke all on function app_private.connect_list_v1(uuid,uuid,uuid,text),
public.aura_connect_list_v1(uuid,uuid,uuid,text),
app_private.connect_open_v1(uuid,uuid,uuid,uuid,uuid,timestamptz,text),
public.aura_connect_open_v1(uuid,uuid,uuid,uuid,uuid,timestamptz,text),
app_private.connect_read_v1(uuid,uuid,uuid,text,uuid,integer),
public.aura_connect_read_v1(uuid,uuid,uuid,text,uuid,integer),
app_private.connect_send_v1(uuid,uuid,uuid,text,uuid,uuid,text,text),
public.aura_connect_send_v1(uuid,uuid,uuid,text,uuid,uuid,text,text),
app_private.connect_close_v1(uuid,uuid,uuid,text,uuid),
public.aura_connect_close_v1(uuid,uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function app_private.connect_list_v1(uuid,uuid,uuid,text),
public.aura_connect_list_v1(uuid,uuid,uuid,text),
app_private.connect_open_v1(uuid,uuid,uuid,uuid,uuid,timestamptz,text),
public.aura_connect_open_v1(uuid,uuid,uuid,uuid,uuid,timestamptz,text),
app_private.connect_read_v1(uuid,uuid,uuid,text,uuid,integer),
public.aura_connect_read_v1(uuid,uuid,uuid,text,uuid,integer),
app_private.connect_send_v1(uuid,uuid,uuid,text,uuid,uuid,text,text),
public.aura_connect_send_v1(uuid,uuid,uuid,text,uuid,uuid,text,text),
app_private.connect_close_v1(uuid,uuid,uuid,text,uuid),
public.aura_connect_close_v1(uuid,uuid,uuid,text,uuid) to authenticated;
