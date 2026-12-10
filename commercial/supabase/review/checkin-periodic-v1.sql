-- REVIEW ONLY: disposable DB after Connect review SQL. No hosted migration.
-- Individual invitations, explicit submission and review. No automatic health
-- data collection, clinical score, reminders, or copied diary/recovery records.
create table app_private.checkins_v1(
 id uuid primary key,organization_id uuid not null,client_id uuid not null,
 student_id uuid not null references auth.users(id),staff_id uuid not null references auth.users(id),
 linked_at timestamptz not null,professional_label text not null check(length(professional_label) between 2 and 80),opens_on date not null,due_on date not null,
 state text not null check(state in ('invited','submitted','reviewed','declined','cancelled')),
 revision integer not null check(revision between 1 and 3),answers jsonb,feedback text,
 created_at timestamptz not null default statement_timestamp(),
 submitted_at timestamptz,reviewed_at timestamptz,
 foreign key(client_id,organization_id) references public.clients(id,organization_id),
 check(student_id<>staff_id),check(opens_on<=due_on),
 check((state in ('submitted','reviewed'))=(answers is not null)),
 check((state in ('submitted','reviewed'))=(submitted_at is not null)),
 check((state='reviewed')=(feedback is not null)),check((state='reviewed')=(reviewed_at is not null))
);
create index checkins_scope_v1 on app_private.checkins_v1(organization_id,client_id,staff_id,student_id,linked_at,id);
create unique index checkins_one_open_v1 on app_private.checkins_v1(organization_id,client_id,staff_id,student_id,linked_at) where state in ('invited','submitted');
create table app_private.checkin_receipts_v1(
 request_id uuid primary key,checkin_id uuid not null references app_private.checkins_v1(id),
 actor_id uuid not null references auth.users(id),digest text not null,
 revision integer not null,state text not null,created_at timestamptz not null default statement_timestamp()
);
alter table app_private.checkins_v1 enable row level security;
alter table app_private.checkin_receipts_v1 enable row level security;
revoke all on app_private.checkins_v1,app_private.checkin_receipts_v1 from public,anon,authenticated;
create function app_private.checkin_current_v1(t app_private.checkins_v1)
returns boolean language sql stable security invoker set search_path='' as $f$
 select app_private.connect_staff_allowed_v1(t.organization_id,t.client_id,t.staff_id)
 and exists(select 1 from public.client_users l join auth.users u on u.id=l.user_id
 where l.organization_id=t.organization_id and l.client_id=t.client_id and l.user_id=t.student_id
 and l.linked_at=t.linked_at and l.revoked_at is null and u.email_confirmed_at is not null
 and (u.banned_until is null or u.banned_until<=statement_timestamp()));
$f$;
create function app_private.checkin_view_v1(t app_private.checkins_v1)
returns jsonb language sql stable security invoker set search_path='' as $f$
 select jsonb_build_object('id',t.id,'professionalLabel',t.professional_label,'revision',t.revision,'state',t.state,'opensOn',t.opens_on,'dueOn',t.due_on,
 'answers',t.answers,'feedback',t.feedback,'submittedAt',t.submitted_at,'reviewedAt',t.reviewed_at);
$f$;
create function app_private.checkin_answers_valid_v1(b jsonb)
returns boolean language plpgsql immutable security invoker set search_path='' as $f$
declare k text;v jsonb;
begin
 if jsonb_typeof(b) is distinct from 'object' or not b ?& array['training','nutrition','energy','satisfaction','note'] or b-array['training','nutrition','energy','satisfaction','note']<>'{}'::jsonb then return false;end if;
 foreach k in array array['training','nutrition','energy','satisfaction'] loop
 v:=b->k;if v<>'null'::jsonb and (jsonb_typeof(v) is distinct from 'number' or v::text not in ('1','2','3','4','5')) then return false;end if;
 end loop;
 v:=b->'note';if v<>'null'::jsonb and (jsonb_typeof(v) is distinct from 'string' or length(v#>>'{}') not between 1 and 1000 or octet_length(v#>>'{}')>4000 or btrim(v#>>'{}',E' \n\t\r')<>v#>>'{}') then return false;end if;
 return exists(select 1 from jsonb_each(b) e where e.value<>'null'::jsonb);
end;$f$;
create function app_private.checkin_list_v1(o uuid,c uuid,u uuid,audience text,after_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare a uuid:=app_private.connect_actor_v1(o,c,u,audience);items jsonb;recipient jsonb;cursor_id uuid;
begin
 if audience='staff' then
 select jsonb_build_object('userId',l.user_id,'linkedAt',l.linked_at) into recipient
 from public.client_users l join auth.users au on au.id=l.user_id
 where l.organization_id=o and l.client_id=c and l.revoked_at is null and l.user_id<>a
 and au.email_confirmed_at is not null and (au.banned_until is null or au.banned_until<=statement_timestamp());
 end if;
 select coalesce(jsonb_agg(app_private.checkin_view_v1(q.row_value) order by q.id),'[]'::jsonb) into items
 from (select t.id,t as row_value from app_private.checkins_v1 t where t.organization_id=o and t.client_id=c
 and ((audience='student' and t.student_id=a) or (audience='staff' and t.staff_id=a))
 and app_private.checkin_current_v1(t) and (after_id is null or t.id>after_id) order by t.id limit 26) q;
 if jsonb_array_length(items)>25 then items:=items-25;cursor_id:=(items->24->>'id')::uuid;end if;
 return jsonb_build_object('items',items,'recipient',recipient,'nextCursor',cursor_id,'day',app_private.business_today());
end;$f$;
create function app_private.checkin_action_v1(o uuid,c uuid,u uuid,audience text,tid uuid,rid uuid,op text,expected integer,b jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid;t app_private.checkins_v1%rowtype;r app_private.checkin_receipts_v1%rowtype;
 fingerprint text;today date:=app_private.business_today();first_day date;last_day date;recip uuid;link_time timestamptz;
begin
 perform 1 from public.organizations where id=o for update;
 a:=app_private.connect_actor_v1(o,c,u,audience);
 if audience='student' then perform app_private.student_module_actor_v1(o,c,u,true);end if;
 if tid is null or tid='00000000-0000-0000-0000-000000000000'::uuid or rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid or expected is null or expected not between 0 and 2 or op is null
 or (audience='staff' and op not in ('invite','review','cancel')) or (audience='student' and op not in ('submit','decline'))
 or b is null or octet_length(b::text)>8192 then raise exception using errcode='22023',message='Invalid check-in command';end if;
 perform pg_advisory_xact_lock(hashtextextended('checkin:'||rid::text,0));
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(o,c,a,audience,tid,op,expected,b)::text,'UTF8')),'hex');
 select * into t from app_private.checkins_v1 where id=tid;
 if found and (t.organization_id<>o or t.client_id<>c or (audience='student' and t.student_id<>a) or (audience='staff' and t.staff_id<>a) or not app_private.checkin_current_v1(t)) then raise exception using errcode='42501',message='Check-in denied';end if;
 select * into r from app_private.checkin_receipts_v1 where request_id=rid;
 if found then
 if t.id is null or r.actor_id<>a or r.checkin_id<>tid or r.digest<>fingerprint then raise exception using errcode='PT409',message='Request conflict';end if;
 return jsonb_build_object('requestId',rid,'id',tid,'revision',r.revision,'state',r.state,'replayed',true);
 end if;
 if op='invite' then
 if t.id is not null or expected<>0 or jsonb_typeof(b) is distinct from 'object' or not b ?& array['recipient','linkedAt','opensOn','dueOn','professionalLabel'] or b-array['recipient','linkedAt','opensOn','dueOn','professionalLabel']<>'{}'::jsonb
 or jsonb_typeof(b->'professionalLabel') is distinct from 'string' or length(b->>'professionalLabel') not between 2 and 80 or btrim(b->>'professionalLabel')<>b->>'professionalLabel' or (b->>'professionalLabel') ~ '[[:cntrl:]]'
 or coalesce(b->>'opensOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(b->>'dueOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception using errcode='22023',message='Invalid invitation';end if;
 recip:=(b->>'recipient')::uuid;link_time:=(b->>'linkedAt')::timestamptz;first_day:=(b->>'opensOn')::date;last_day:=(b->>'dueOn')::date;
 if first_day<today or last_day<first_day or last_day>today+90 or last_day-first_day>31 then raise exception using errcode='22023',message='Invalid period';end if;
 if not exists(select 1 from public.client_users l join auth.users au on au.id=l.user_id where l.organization_id=o and l.client_id=c and l.user_id=recip and l.user_id<>a and l.linked_at=link_time and l.revoked_at is null and au.email_confirmed_at is not null and (au.banned_until is null or au.banned_until<=statement_timestamp())) then raise exception using errcode='42501',message='Recipient unavailable';end if;
 if exists(select 1 from app_private.checkins_v1 x where x.organization_id=o and x.client_id=c and x.staff_id=a and x.student_id=recip and x.linked_at=link_time and x.state in ('invited','submitted')) then raise exception using errcode='PT409',message='Open check-in exists';end if;
 if (select count(*) from app_private.checkins_v1 x where x.organization_id=o and x.client_id=c and x.staff_id=a and x.created_at>statement_timestamp()-interval '30 days')>=12 then raise exception using errcode='54000',message='Invitation limit';end if;
 insert into app_private.checkins_v1(id,organization_id,client_id,student_id,staff_id,linked_at,professional_label,opens_on,due_on,state,revision) values(tid,o,c,recip,a,link_time,b->>'professionalLabel',first_day,last_day,'invited',1) returning * into t;
 else
 if t.id is null then raise exception using errcode='42501',message='Check-in unavailable';end if;
 if t.revision<>expected then raise exception using errcode='PT409',message='Revision conflict';end if;
 if op='submit' and t.state='invited' and today>=t.opens_on and app_private.checkin_answers_valid_v1(b) then
 update app_private.checkins_v1 set state='submitted',revision=revision+1,answers=b,submitted_at=statement_timestamp() where id=tid returning * into t;
 elsif op='review' and t.state='submitted' and jsonb_typeof(b)='string' and length(b#>>'{}') between 1 and 1000 and octet_length(b#>>'{}')<=4000 and btrim(b#>>'{}',E' \n\t\r')=b#>>'{}' then
 update app_private.checkins_v1 set state='reviewed',revision=revision+1,feedback=b#>>'{}',reviewed_at=statement_timestamp() where id=tid returning * into t;
 elsif op in ('decline','cancel') and t.state='invited' and b='{}'::jsonb then
 update app_private.checkins_v1 set state=case when op='decline' then 'declined' else 'cancelled' end,revision=revision+1 where id=tid returning * into t;
 else raise exception using errcode='22023',message='Invalid transition';end if;
 end if;
 if not app_private.checkin_current_v1(t) then raise exception using errcode='42501',message='Check-in denied';end if;
 perform app_private.connect_actor_v1(o,c,u,audience);
 if audience='student' then perform app_private.student_module_actor_v1(o,c,u,true);end if;
 insert into app_private.checkin_receipts_v1(request_id,checkin_id,actor_id,digest,revision,state) values(rid,tid,a,fingerprint,t.revision,t.state);
 return jsonb_build_object('requestId',rid,'id',tid,'revision',t.revision,'state',t.state,'replayed',false);
end;$f$;
-- Separate bounded batch, no questionnaire content in the portfolio.
create function app_private.checkin_counts_v1(o uuid,u uuid,clients uuid[])
returns jsonb language plpgsql security definer set search_path='' as $f$
declare a uuid:=auth.uid();result jsonb;claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if a is null or a is distinct from u or not exists(select 1 from public.organization_members m join auth.users au on au.id=m.user_id where m.organization_id=o and m.user_id=a and au.email_confirmed_at is not null and (au.banned_until is null or au.banned_until<=statement_timestamp())) or coalesce(claims->>'exp','') !~ '^[0-9]{1,12} raise exception using errcode='42501',message='Check-in counts denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Check-in counts denied';end if;
 perform app_private.require_aal2_session();
 if clients is null or cardinality(clients)>25 or array_position(clients,null) is not null or cardinality(clients)<>(select count(distinct x) from unnest(clients) x) then raise exception using errcode='22023',message='Invalid client list';end if;
 select coalesce(jsonb_agg(jsonb_build_object('clientId',q.client_id,'pendingReview',q.pending,'overdue',q.overdue) order by q.client_id),'[]'::jsonb) into result from (
 select x.client_id,count(t.id) filter(where t.state='submitted') as pending,count(t.id) filter(where t.state='invited' and t.due_on<app_private.business_today()) as overdue
 from unnest(clients) x(client_id) left join app_private.checkins_v1 t on t.organization_id=o and t.client_id=x.client_id and t.staff_id=a and app_private.checkin_current_v1(t)
 where app_private.connect_staff_allowed_v1(o,x.client_id,a) and app_private.can_access_client(o,x.client_id,'profile',false) group by x.client_id) q;
 return result;
end;$f$;
create function public.aura_checkin_list_v1(o uuid,c uuid,u uuid,audience text,after_id uuid) returns jsonb language sql security invoker set search_path='' as $f$select app_private.checkin_list_v1(o,c,u,audience,after_id);$f$;
create function public.aura_checkin_action_v1(o uuid,c uuid,u uuid,audience text,tid uuid,rid uuid,op text,expected integer,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.checkin_action_v1(o,c,u,audience,tid,rid,op,expected,b);$f$;
create function public.aura_checkin_counts_v1(o uuid,u uuid,clients uuid[]) returns jsonb language sql security invoker set search_path='' as $f$select app_private.checkin_counts_v1(o,u,clients);$f$;
revoke all on function app_private.checkin_current_v1(app_private.checkins_v1),app_private.checkin_view_v1(app_private.checkins_v1),app_private.checkin_answers_valid_v1(jsonb) from public,anon,authenticated;
revoke all on function app_private.checkin_list_v1(uuid,uuid,uuid,text,uuid),public.aura_checkin_list_v1(uuid,uuid,uuid,text,uuid),app_private.checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),public.aura_checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),app_private.checkin_counts_v1(uuid,uuid,uuid[]),public.aura_checkin_counts_v1(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function app_private.checkin_list_v1(uuid,uuid,uuid,text,uuid),public.aura_checkin_list_v1(uuid,uuid,uuid,text,uuid),app_private.checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),public.aura_checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),app_private.checkin_counts_v1(uuid,uuid,uuid[]),public.aura_checkin_counts_v1(uuid,uuid,uuid[]) to authenticated;
 then raise exception using errcode='42501',message='Check-in counts denied';end if;
 perform app_private.require_aal2_session();
 if clients is null or cardinality(clients)>25 or array_position(clients,null) is not null or cardinality(clients)<>(select count(distinct x) from unnest(clients) x) then raise exception using errcode='22023',message='Invalid client list';end if;
 select coalesce(jsonb_agg(jsonb_build_object('clientId',q.client_id,'pendingReview',q.pending,'overdue',q.overdue) order by q.client_id),'[]'::jsonb) into result from (
 select x.client_id,count(t.id) filter(where t.state='submitted') as pending,count(t.id) filter(where t.state='invited' and t.due_on<app_private.business_today()) as overdue
 from unnest(clients) x(client_id) left join app_private.checkins_v1 t on t.organization_id=o and t.client_id=x.client_id and t.staff_id=a and app_private.checkin_current_v1(t)
 where app_private.connect_staff_allowed_v1(o,x.client_id,a) and app_private.can_access_client(o,x.client_id,'profile',false) group by x.client_id) q;
 return result;
end;$f$;
create function public.aura_checkin_list_v1(o uuid,c uuid,u uuid,audience text,after_id uuid) returns jsonb language sql security invoker set search_path='' as $f$select app_private.checkin_list_v1(o,c,u,audience,after_id);$f$;
create function public.aura_checkin_action_v1(o uuid,c uuid,u uuid,audience text,tid uuid,rid uuid,op text,expected integer,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.checkin_action_v1(o,c,u,audience,tid,rid,op,expected,b);$f$;
create function public.aura_checkin_counts_v1(o uuid,u uuid,clients uuid[]) returns jsonb language sql security invoker set search_path='' as $f$select app_private.checkin_counts_v1(o,u,clients);$f$;
revoke all on function app_private.checkin_current_v1(app_private.checkins_v1),app_private.checkin_view_v1(app_private.checkins_v1),app_private.checkin_answers_valid_v1(jsonb) from public,anon,authenticated;
revoke all on function app_private.checkin_list_v1(uuid,uuid,uuid,text,uuid),public.aura_checkin_list_v1(uuid,uuid,uuid,text,uuid),app_private.checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),public.aura_checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),app_private.checkin_counts_v1(uuid,uuid,uuid[]),public.aura_checkin_counts_v1(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function app_private.checkin_list_v1(uuid,uuid,uuid,text,uuid),public.aura_checkin_list_v1(uuid,uuid,uuid,text,uuid),app_private.checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),public.aura_checkin_action_v1(uuid,uuid,uuid,text,uuid,uuid,text,integer,jsonb),app_private.checkin_counts_v1(uuid,uuid,uuid[]),public.aura_checkin_counts_v1(uuid,uuid,uuid[]) to authenticated;
