-- REVIEW ONLY: disposable DB after Connect review SQL. No hosted image store.
-- Deliberately tiny bounded database pilot, not production media architecture.
create table app_private.progress_photos_v1(
 id uuid primary key,owner_id uuid not null references auth.users(id) on delete cascade,
 organization_id uuid not null,client_id uuid not null,linked_at timestamptz not null,
 captured_on date,pose text check(pose in ('front','side','back','other')),
 jpeg bytea,thread_id uuid references app_private.connect_threads_v1(id) on delete set null,
 revision integer not null check(revision between 1 and 1000000),
 deleted boolean not null default false,created_at timestamptz not null default statement_timestamp(),
 foreign key(client_id,organization_id) references public.clients(id,organization_id) on delete cascade,
 check((not deleted and captured_on is not null and pose is not null and jpeg is not null and octet_length(jpeg) between 4 and 153600)
 or (deleted and captured_on is null and pose is null and jpeg is null and thread_id is null))
);
create index progress_owner_v1 on app_private.progress_photos_v1(owner_id) where not deleted;
create index progress_thread_v1 on app_private.progress_photos_v1(thread_id) where not deleted;
create table app_private.progress_receipts_v1(
 request_id uuid primary key,photo_id uuid not null references app_private.progress_photos_v1(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,digest text not null,
 revision integer not null,deleted boolean not null,created_at timestamptz not null default statement_timestamp()
);
create index progress_receipt_owner_v1 on app_private.progress_receipts_v1(owner_id,created_at);
alter table app_private.progress_photos_v1 enable row level security;
alter table app_private.progress_receipts_v1 enable row level security;
revoke all on app_private.progress_photos_v1,app_private.progress_receipts_v1 from public,anon,authenticated;
create function app_private.progress_account_v1(p_user uuid)
returns uuid language plpgsql security invoker set search_path='' as $f$
declare a uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if a is null or a is distinct from p_user or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$'
 or not exists(select 1 from auth.users u where u.id=a and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp())) then raise exception using errcode='42501',message='Progress denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Progress denied';end if;
 perform app_private.require_aal2_session();return a;
end;$f$;
create function app_private.progress_link_v1(p_org uuid,p_client uuid,p_actor uuid)
returns timestamptz language sql stable security invoker set search_path='' as $f$
 select l.linked_at from public.client_users l join public.clients c on (c.organization_id,c.id)=(l.organization_id,l.client_id)
 where l.organization_id=p_org and l.client_id=p_client and l.user_id=p_actor and l.revoked_at is null and c.archived_at is null;
$f$;
create function app_private.progress_share_current_v1(p app_private.progress_photos_v1)
returns boolean language sql stable security invoker set search_path='' as $f$
 select exists(select 1 from app_private.connect_threads_v1 t where t.id=p.thread_id and t.organization_id=p.organization_id and t.client_id=p.client_id and t.student_id=p.owner_id and t.linked_at=p.linked_at and t.closed_at is null
 and app_private.connect_link_current_v1(t) and exists(select 1 from app_private.connect_messages_v1 m where m.thread_id=t.id and m.sender_role='student'));
$f$;
create function app_private.progress_view_v1(p app_private.progress_photos_v1,staff boolean)
returns jsonb language sql stable security invoker set search_path='' as $f$
 select jsonb_build_object('id',p.id,'day',p.captured_on,'pose',p.pose,'revision',p.revision,'bytes',octet_length(p.jpeg),
 'shared',app_private.progress_share_current_v1(p),'threadId',case when staff then null else p.thread_id end);
$f$;
create function app_private.progress_list_v1(o uuid,c uuid,u uuid,audience text)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare a uuid:=app_private.progress_account_v1(u);items jsonb;contacts jsonb:='[]'::jsonb;link_time timestamptz;
begin
 if audience='privacy' then
 if o is not null or c is not null then raise exception using errcode='22023',message='Invalid context';end if;
 elsif audience='student' then
 perform app_private.student_module_actor_v1(o,c,u,false);link_time:=app_private.progress_link_v1(o,c,a);
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'label',t.label) order by t.id),'[]'::jsonb) into contacts from app_private.connect_threads_v1 t where t.organization_id=o and t.client_id=c and t.student_id=a and t.linked_at=link_time and t.closed_at is null and app_private.connect_link_current_v1(t)
 and exists(select 1 from app_private.connect_messages_v1 m where m.thread_id=t.id and m.sender_role='student');
 elsif audience='staff' then
 perform app_private.connect_actor_v1(o,c,u,'staff');
 else raise exception using errcode='42501',message='Progress denied';end if;
 select coalesce(jsonb_agg(app_private.progress_view_v1(q.p,audience='staff') order by q.captured_on desc,q.id),'[]'::jsonb) into items
 from (select p as p,p.captured_on,p.id from app_private.progress_photos_v1 p where not p.deleted and
 ((audience='privacy' and p.owner_id=a) or (audience='student' and p.organization_id=o and p.client_id=c and p.owner_id=a and p.linked_at=link_time)
 or (audience='staff' and p.organization_id=o and p.client_id=c and app_private.progress_share_current_v1(p)
 and exists(select 1 from app_private.connect_threads_v1 t where t.id=p.thread_id and t.staff_id=a))) order by p.captured_on desc,p.id limit 13) q;
 if jsonb_array_length(items)>12 or jsonb_array_length(contacts)>20 then raise exception using errcode='54000',message='Progress limit';end if;
 return jsonb_build_object('items',items,'contacts',contacts,'day',app_private.business_today());
end;$f$;
create function app_private.progress_read_v1(o uuid,c uuid,u uuid,audience text,pid uuid)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare a uuid:=app_private.progress_account_v1(u);p app_private.progress_photos_v1%rowtype;
begin
 if audience='privacy' then
 if o is not null or c is not null then raise exception using errcode='22023',message='Invalid context';end if;
 elsif audience='student' then perform app_private.student_module_actor_v1(o,c,u,false);
 elsif audience='staff' then perform app_private.connect_actor_v1(o,c,u,'staff');
 else raise exception using errcode='42501',message='Progress denied';end if;
 select * into p from app_private.progress_photos_v1 where id=pid and not deleted;
 if not found or not coalesce(((audience='privacy' and p.owner_id=a) or
 (audience='student' and p.owner_id=a and p.organization_id=o and p.client_id=c and p.linked_at=app_private.progress_link_v1(o,c,a))
 or (audience='staff' and p.organization_id=o and p.client_id=c and app_private.progress_share_current_v1(p) and exists(select 1 from app_private.connect_threads_v1 t where t.id=p.thread_id and t.staff_id=a))),false) then raise exception using errcode='42501',message='Progress denied';end if;
 return jsonb_build_object('id',p.id,'revision',p.revision,'jpeg',replace(encode(p.jpeg,'base64'),E'\n',''));
end;$f$;
create function app_private.progress_action_v1(o uuid,c uuid,u uuid,audience text,pid uuid,rid uuid,op text,expected integer,b jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid:=app_private.progress_account_v1(u);p app_private.progress_photos_v1%rowtype;r app_private.progress_receipts_v1%rowtype;
 fingerprint text;link_time timestamptz;raw bytea;d date;tid uuid;
begin
 -- Serialize pilot capacity, ownership changes and receipt deduplication.
 if audience='student' then
 perform 1 from public.organizations where id=o for update;
 perform app_private.student_module_actor_v1(o,c,u,true);link_time:=app_private.progress_link_v1(o,c,a);
 elsif audience='privacy' then
 if o is not null or c is not null or op not in ('delete','withdraw') then raise exception using errcode='42501',message='Progress denied';end if;
 else raise exception using errcode='42501',message='Progress denied';end if;
 perform pg_advisory_xact_lock(hashtextextended('aura-progress-pilot-v1',0));
 if pid is null or pid='00000000-0000-0000-0000-000000000000'::uuid or rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid or expected is null or expected not between 0 and 999999 or op is null or op not in ('create','share','withdraw','delete') or b is null or octet_length(b::text)>206000 then raise exception using errcode='22023',message='Invalid progress command';end if;
 select * into p from app_private.progress_photos_v1 where id=pid;
 if found and (p.owner_id<>a or (audience='student' and (p.organization_id<>o or p.client_id<>c or p.linked_at is distinct from link_time))) then raise exception using errcode='42501',message='Progress denied';end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(o,c,a,audience,pid,op,expected,b)::text,'UTF8')),'hex');
 select * into r from app_private.progress_receipts_v1 where request_id=rid;
 if found then
 if r.owner_id<>a or r.photo_id<>pid or r.digest<>fingerprint then raise exception using errcode='PT409',message='Request conflict';end if;
 return jsonb_build_object('id',pid,'requestId',rid,'revision',r.revision,'deleted',r.deleted,'replayed',true);
 end if;
 if op<>'delete' and op<>'withdraw' and (select count(*) from app_private.progress_receipts_v1 x where x.owner_id=a and x.created_at>statement_timestamp()-interval '24 hours')>=40 then raise exception using errcode='54000',message='Progress request limit';end if;
 if op='create' then
 if audience<>'student' or p.id is not null or expected<>0 or link_time is null or jsonb_typeof(b) is distinct from 'object' or not b ?& array['day','pose','jpeg','adultConfirmed'] or b-array['day','pose','jpeg','adultConfirmed']<>'{}'::jsonb
 or b->'adultConfirmed' is distinct from 'true'::jsonb or coalesce(b->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(b->>'pose','') not in ('front','side','back','other')
 or jsonb_typeof(b->'jpeg') is distinct from 'string' or length(b->>'jpeg') not between 8 and 204800 or (b->>'jpeg') !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception using errcode='22023',message='Invalid photograph';end if;
 d:=(b->>'day')::date;raw:=decode(b->>'jpeg','base64');
 -- Signature and bounded bytes only; not a trusted decoder or content moderation.
 if d<'2000-01-01'::date or d>app_private.business_today() or octet_length(raw) not between 4 and 153600 or substring(raw from 1 for 2)<>decode('ffd8','hex') or substring(raw from octet_length(raw)-1 for 2)<>decode('ffd9','hex') or replace(encode(raw,'base64'),E'\n','')<>b->>'jpeg' then raise exception using errcode='22023',message='Invalid photograph';end if;
 if (select count(*) from app_private.progress_photos_v1 x where x.owner_id=a and not x.deleted)>=12 or (select count(*) from app_private.progress_photos_v1 x where not x.deleted)>=200 then raise exception using errcode='54000',message='Progress capacity reached';end if;
 insert into app_private.progress_photos_v1(id,owner_id,organization_id,client_id,linked_at,captured_on,pose,jpeg,revision) values(pid,a,o,c,link_time,d,b->>'pose',raw,1) returning * into p;
 else
 if p.id is null or p.deleted then raise exception using errcode='42501',message='Progress denied';end if;
 if p.revision<>expected then raise exception using errcode='PT409',message='Revision conflict';end if;
 if op='share' then
 if audience<>'student' or jsonb_typeof(b) is distinct from 'object' or not b ? 'threadId' or b-'threadId'<>'{}'::jsonb then raise exception using errcode='22023',message='Invalid share';end if;
 tid:=(b->>'threadId')::uuid;
 p.thread_id:=tid;
 if not app_private.progress_share_current_v1(p) then raise exception using errcode='42501',message='Recipient unavailable';end if;
 update app_private.progress_photos_v1 set thread_id=tid,revision=revision+1 where id=pid returning * into p;
 elsif op='withdraw' and b='{}'::jsonb then
 update app_private.progress_photos_v1 set thread_id=null,revision=revision+1 where id=pid returning * into p;
 elsif op='delete' and b='{}'::jsonb then
 update app_private.progress_photos_v1 set thread_id=null,jpeg=null,captured_on=null,pose=null,deleted=true,revision=revision+1 where id=pid returning * into p;
 else raise exception using errcode='22023',message='Invalid transition';end if;
 end if;
 perform app_private.progress_account_v1(u);
 if audience='student' then perform app_private.student_module_actor_v1(o,c,u,true);end if;
 insert into app_private.progress_receipts_v1(request_id,photo_id,owner_id,digest,revision,deleted) values(rid,pid,a,fingerprint,p.revision,p.deleted);
 return jsonb_build_object('id',pid,'requestId',rid,'revision',p.revision,'deleted',p.deleted,'replayed',false);
end;$f$;
create function public.aura_progress_list_v1(o uuid,c uuid,u uuid,audience text) returns jsonb language sql security invoker set search_path='' as $f$select app_private.progress_list_v1(o,c,u,audience);$f$;
create function public.aura_progress_read_v1(o uuid,c uuid,u uuid,audience text,pid uuid) returns jsonb language sql security invoker set search_path='' as $f$select app_private.progress_read_v1(o,c,u,audience,pid);$f$;
create function public.aura_progress_action_v1(o uuid,c uuid,u uuid,audience text,pid uuid,rid uuid,op text,expected integer,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.progress_action_v1(o,c,u,audience,pid,rid,op,expected,b);$f$;
revoke all on function app_private.progress_account_v1(uuid),app_private.progress_link_v1(uuid,uuid,uuid),app_private.progress_share_current_v1(app_private.progress_photos_v1),app_private.progress_view_v1(app_private.progress_photos_v1,boolean) from public,anon,authenticated;
revoke all on function app_private.progress_list_v1(uuid,uuid,uuid,text),
public.aura_progress_list_v1(uuid,uuid,uuid,text),
app_private.progress_read_v1(uuid,uuid,uuid,text,uuid),
public.aura_progress_read_v1(uuid,uuid,uuid,text,uuid),
app_private.progress_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),
public.aura_progress_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function app_private.progress_list_v1(uuid,uuid,uuid,text),
public.aura_progress_list_v1(uuid,uuid,uuid,text),
app_private.progress_read_v1(uuid,uuid,uuid,text,uuid),
public.aura_progress_read_v1(uuid,uuid,uuid,text,uuid),
app_private.progress_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),
public.aura_progress_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb) to authenticated;

-- Revoking a professional's explicit assignment or write-capable follow-up
-- permission withdraws that recipient's photo shares. A later regrant must NOT
-- resurrect earlier photo consent. The owner retains their private image.
create function app_private.progress_staff_revoke_v1()
returns trigger language plpgsql security definer set search_path='' as $f$
declare client_filter uuid;
begin
 if tg_table_name='staff_capabilities' then
  if old.module<>'followup' or not old.can_write then return null;end if;
  if tg_op='UPDATE' then
   if new.organization_id=old.organization_id and new.user_id=old.user_id and new.module=old.module and new.can_write then return null;end if;
  end if;
 elsif tg_table_name='client_assignments' then
  client_filter:=old.client_id;
  if tg_op='UPDATE' then
   if new.organization_id=old.organization_id and new.client_id=old.client_id and new.user_id=old.user_id then return null;end if;
  end if;
 else raise exception 'Unexpected photo revocation source';
 end if;
 -- Same lock as photo commands, including detached owner withdrawal/deletion.
 perform pg_advisory_xact_lock(hashtextextended('aura-progress-pilot-v1',0));
 update app_private.progress_photos_v1 p set thread_id=null,revision=least(p.revision+1,1000000)
 where p.organization_id=old.organization_id and not p.deleted and p.thread_id is not null
 and (client_filter is null or p.client_id=client_filter)
 and exists(select 1 from app_private.connect_threads_v1 t where t.id=p.thread_id and t.organization_id=p.organization_id and t.client_id=p.client_id and t.staff_id=old.user_id);
 return null;
end;$f$;
revoke all on function app_private.progress_staff_revoke_v1() from public,anon,authenticated;
create trigger progress_assignment_revoked_v1 after delete or update on public.client_assignments for each row execute function app_private.progress_staff_revoke_v1();
create trigger progress_followup_revoked_v1 after delete or update on public.staff_capabilities for each row execute function app_private.progress_staff_revoke_v1();
