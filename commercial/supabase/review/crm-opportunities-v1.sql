-- REVIEW ONLY. CRM after business-management-v1. No outreach or clinical record creation.
create table app_private.crm_leads_v1(
 id uuid primary key,organization_id uuid not null references public.organizations(id) on delete cascade,
 name text,channel text check(channel in ('email','phone','in-person','other')),contact text,
 source text not null check(source in ('referral','website','social','walk-in','other')),
 stage text not null check(stage in ('new','contacted','proposal','won','lost')),
 followup_on date,stopped boolean not null default false,erased boolean not null default false,
 service_id uuid,service_name text,service_revision integer,price_cents integer,months integer,
 agreement_id uuid unique references app_private.business_agreements_v1(id),
 loss_reason text check(loss_reason in ('price','timing','fit','no-response','withdrawn','other')),
 revision integer not null check(revision between 1 and 201),
 created_at timestamptz not null default statement_timestamp(),updated_at timestamptz not null default statement_timestamp(),
 closed_at timestamptz,
 foreign key(organization_id,service_id) references app_private.business_services_v1(organization_id,id),
 check((erased and name is null and channel is null and contact is null and stopped and followup_on is null and stage='lost' and agreement_id is null and service_id is null and service_name is null and service_revision is null and price_cents is null and months is null) or (not erased and name is not null and length(name) between 2 and 100 and channel is not null)),
 check((channel in ('email','phone') and contact is not null and length(contact) between 3 and 160) or (coalesce(channel,'other') not in ('email','phone') and contact is null)),
 check((service_id is null and service_name is null and service_revision is null and price_cents is null and months is null) or (service_id is not null and service_name is not null and service_revision is not null and price_cents between 0 and 9999999 and months in (1,3,6,12))),
 check((stage in ('won','lost'))=(closed_at is not null)),check((stage='won')=(agreement_id is not null)),
 check((stage='lost')=(loss_reason is not null)),check(stage not in ('proposal','won') or service_id is not null),
 check((not stopped and stage not in ('won','lost')) or followup_on is null)
);
create index crm_scope_v1 on app_private.crm_leads_v1(organization_id,id);
create table app_private.crm_events_v1(
 lead_id uuid not null references app_private.crm_leads_v1(id) on delete cascade,
 seq integer not null check(seq between 1 and 201),operation text not null check(operation in ('create','edit','contact','proposal','schedule','stop','win','lose','erase')),
 actor_id uuid not null references auth.users(id),recorded_at timestamptz not null default statement_timestamp(),
 primary key(lead_id,seq)
);
create table app_private.crm_receipts_v1(
 request_id uuid primary key,lead_id uuid not null references app_private.crm_leads_v1(id) on delete cascade,
 actor_id uuid not null references auth.users(id),digest text not null,revision integer not null
);
alter table app_private.crm_leads_v1 enable row level security;
alter table app_private.crm_events_v1 enable row level security;
alter table app_private.crm_receipts_v1 enable row level security;
revoke all on app_private.crm_leads_v1,app_private.crm_events_v1,app_private.crm_receipts_v1 from public,anon,authenticated;
create function app_private.crm_view_v1(p app_private.crm_leads_v1,detail boolean)
returns jsonb language sql stable security invoker set search_path='' as $f$
 select jsonb_build_object('id',p.id,'name',p.name,'stage',p.stage,'source',p.source,'followupOn',p.followup_on,'stopped',p.stopped,'revision',p.revision,'erased',p.erased,'createdAt',p.created_at,'closedAt',p.closed_at,
 'proposal',case when p.service_id is null then null else jsonb_build_object('serviceId',p.service_id,'name',p.service_name,'serviceRevision',p.service_revision,'priceCents',p.price_cents,'months',p.months) end,
 'lossReason',p.loss_reason,'agreementId',p.agreement_id,'contact',case when detail and not p.erased then jsonb_build_object('channel',p.channel,'value',p.contact) else null end);
$f$;
create function app_private.crm_read_v1(o uuid,u uuid,search_text text,stage_filter text,after_id uuid,selected uuid,client_search text,client uuid,after_client uuid)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare base jsonb;items jsonb;detail jsonb;events jsonb;summary jsonb;cursor_id uuid;today date:=app_private.business_today();
begin
 base:=app_private.business_read_v1(o,u,client_search,client,after_client);
 if search_text is null or length(search_text)>100 or search_text ~ '[[:cntrl:]]' or stage_filter is null or stage_filter not in ('all','new','contacted','proposal','won','lost','due') then raise exception using errcode='22023',message='Invalid CRM filter';end if;
 select coalesce(jsonb_agg(app_private.crm_view_v1(q.p,false) order by q.id),'[]'::jsonb) into items
 from (select l as p,l.id from app_private.crm_leads_v1 l where l.organization_id=o and not l.erased and (after_id is null or l.id>after_id)
 and (search_text='' or strpos(lower(l.name),lower(search_text))>0)
 and (stage_filter='all' or l.stage=stage_filter or (stage_filter='due' and not l.stopped and l.followup_on<=today)) order by l.id limit 26) q;
 if jsonb_array_length(items)>25 then items:=items-25;cursor_id:=(items->24->>'id')::uuid;end if;
 if selected is not null then
 select app_private.crm_view_v1(l,true) into detail from app_private.crm_leads_v1 l where l.organization_id=o and l.id=selected and not l.erased;
 if detail is null then raise exception using errcode='42501',message='CRM lead unavailable';end if;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('seq',e.seq,'operation',e.operation,'recordedAt',e.recorded_at) order by e.seq),'[]'::jsonb) into events from app_private.crm_events_v1 e where e.lead_id=selected;
 select jsonb_build_object('new',count(*) filter(where stage='new'),'contacted',count(*) filter(where stage='contacted'),'proposal',count(*) filter(where stage='proposal'),'won',count(*) filter(where stage='won'),'lost',count(*) filter(where stage='lost'),'due',count(*) filter(where not stopped and followup_on<=today)) into summary from app_private.crm_leads_v1 l where l.organization_id=o and not l.erased;
 perform app_private.business_manager_v1(o,u,false);
 return jsonb_build_object('business',base,'items',items,'nextCursor',cursor_id,'selected',detail,'events',events,'summary',summary);
end;$f$;
create function app_private.crm_action_v1(o uuid,u uuid,lid uuid,rid uuid,op text,expected integer,b jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid;l app_private.crm_leads_v1%rowtype;r app_private.crm_receipts_v1%rowtype;s app_private.business_services_v1%rowtype;v app_private.business_agreements_v1%rowtype;
 fp text;today date:=app_private.business_today();d date;ch text;val text;rev integer;
begin
 perform 1 from public.organizations where id=o for update;
 a:=app_private.business_manager_v1(o,u,true);
 if lid is null or lid='00000000-0000-0000-0000-000000000000'::uuid or rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid or expected is null or expected not between 0 and 200 or op is null or op not in ('create','edit','contact','proposal','schedule','stop','win','lose','erase') or b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>4096 then raise exception using errcode='22023',message='Invalid CRM command';end if;
 select * into l from app_private.crm_leads_v1 where id=lid;
 if l.id is not null and l.organization_id<>o then raise exception using errcode='42501',message='CRM denied';end if;
 perform pg_advisory_xact_lock(hashtextextended('crm:'||rid::text,0));
 fp:=encode(sha256(convert_to(jsonb_build_array(o,a,lid,op,expected,b)::text,'UTF8')),'hex');
 select * into r from app_private.crm_receipts_v1 where request_id=rid;
 if found then
 if l.id is null or r.actor_id<>a or r.lead_id<>lid or r.digest<>fp then raise exception using errcode='PT409',message='Request conflict';end if;
 return jsonb_build_object('id',lid,'requestId',rid,'revision',r.revision,'replayed',true);
 end if;
 if coalesce(l.revision,0)<>expected or l.erased then raise exception using errcode='PT409',message='CRM revision conflict';end if;
 if expected>=199 and op not in ('lose','erase') or expected>=200 and op<>'erase' then raise exception using errcode='54000',message='CRM revision limit';end if;
 rev:=expected+1;
 if op in ('create','edit') then
 if not b ?& array['name','channel','contact','source'] or b-array['name','channel','contact','source']<>'{}'::jsonb or jsonb_typeof(b->'name') is distinct from 'string' or length(b->>'name') not between 2 and 100 or btrim(b->>'name')<>b->>'name' or (b->>'name') ~ '[[:cntrl:]]' or coalesce(b->>'channel','') not in ('email','phone','in-person','other') or coalesce(b->>'source','') not in ('referral','website','social','walk-in','other') then raise exception using errcode='22023',message='Invalid contact';end if;
 ch:=b->>'channel';val:=b->>'contact';
 if ch in ('email','phone') and jsonb_typeof(b->'contact') is distinct from 'string' then raise exception using errcode='22023',message='Invalid contact value';end if;
 if (ch='email' and (val is null or length(val)>160 or val !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')) or (ch='phone' and (val is null or length(val) not between 5 and 32 or val !~ '^[+0-9 ()-]+$' or length(regexp_replace(val,'[^0-9]','','g'))<5)) or (ch not in ('email','phone') and b->'contact'<>'null'::jsonb) then raise exception using errcode='22023',message='Invalid contact value';end if;
 if op='create' then
 if l.id is not null or expected<>0 then raise exception using errcode='PT409',message='Lead exists';end if;
 if (select count(*) from app_private.crm_leads_v1 x where x.organization_id=o and not x.erased)>=500 then raise exception using errcode='54000',message='CRM capacity';end if;
 insert into app_private.crm_leads_v1(id,organization_id,name,channel,contact,source,stage,revision) values(lid,o,b->>'name',ch,val,b->>'source','new',rev);
 else
 if l.id is null or l.stage in ('won','lost') or l.stopped then raise exception using errcode='PT409',message='Lead closed or stopped';end if;
 update app_private.crm_leads_v1 set name=b->>'name',channel=ch,contact=val,source=b->>'source',revision=rev,updated_at=statement_timestamp() where id=lid;
 end if;
 else
 if l.id is null then raise exception using errcode='42501',message='Lead unavailable';end if;
 if op='erase' then
 if b<>'{}'::jsonb or l.stage='won' then raise exception using errcode='22023',message='Converted lead requires linked privacy review';end if;
 -- Erase prospect identity and proposal. Tombstone and non-content audit remain.
 delete from app_private.crm_receipts_v1 where lead_id=lid;
 update app_private.crm_leads_v1 set name=null,contact=null,channel=null,source='other',stage='lost',loss_reason='withdrawn',followup_on=null,stopped=true,erased=true,service_id=null,service_name=null,service_revision=null,price_cents=null,months=null,closed_at=coalesce(closed_at,statement_timestamp()),revision=rev,updated_at=statement_timestamp() where id=lid;
 elsif op='stop' then
 if b<>'{}'::jsonb or l.stopped or l.stage in ('won','lost') then raise exception using errcode='PT409',message='Stop unavailable';end if;
 update app_private.crm_leads_v1 set stopped=true,followup_on=null,revision=rev,updated_at=statement_timestamp() where id=lid;
 elsif op='lose' then
 if l.stage in ('won','lost') or not b ? 'reason' or b-'reason'<>'{}'::jsonb or coalesce(b->>'reason','') not in ('price','timing','fit','no-response','withdrawn','other') then raise exception using errcode='22023',message='Invalid closure';end if;
 update app_private.crm_leads_v1 set stage='lost',loss_reason=b->>'reason',followup_on=null,closed_at=statement_timestamp(),revision=rev,updated_at=statement_timestamp() where id=lid;
 else
 if l.stage in ('won','lost') or l.stopped then raise exception using errcode='PT409',message='Lead closed or stopped';end if;
 if op='contact' and l.stage='new' and b='{}'::jsonb then
 update app_private.crm_leads_v1 set stage='contacted',revision=rev,updated_at=statement_timestamp() where id=lid;
 elsif op='schedule' and not b ?& array['day'] then raise exception using errcode='22023',message='Invalid schedule';
 elsif op='schedule' and b-'day'='{}'::jsonb then
 if b->'day'='null'::jsonb then d:=null;else
 if coalesce(b->>'day','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception using errcode='22023',message='Invalid date';end if;
 d:=(b->>'day')::date;if d<today or d>today+90 then raise exception using errcode='22023',message='Invalid date';end if;end if;
 update app_private.crm_leads_v1 set followup_on=d,revision=rev,updated_at=statement_timestamp() where id=lid;
 elsif op='proposal' and l.stage in ('contacted','proposal') and b ?& array['serviceId','serviceRevision'] and b-array['serviceId','serviceRevision']='{}'::jsonb then
 if jsonb_typeof(b->'serviceRevision') is distinct from 'number' or coalesce(b->>'serviceRevision','') !~ '^[0-9]{1,6}$' then raise exception using errcode='22023',message='Invalid proposal';end if;
 select * into s from app_private.business_services_v1 where organization_id=o and id=(b->>'serviceId')::uuid and active;
 if not found or s.revision<>(b->>'serviceRevision')::integer then raise exception using errcode='PT409',message='Service changed';end if;
 update app_private.crm_leads_v1 set stage='proposal',service_id=s.id,service_name=s.name,service_revision=s.revision,price_cents=s.price_cents,months=s.months,revision=rev,updated_at=statement_timestamp() where id=lid;
 elsif op='win' and l.stage='proposal' and b ? 'agreementId' and b-'agreementId'='{}'::jsonb then
 select * into v from app_private.business_agreements_v1 x where x.organization_id=o and x.id=(b->>'agreementId')::uuid and not x.cancelled;
 if not found or v.service_id<>l.service_id or v.price_cents<>l.price_cents or v.months<>l.months or v.service_name<>l.service_name or exists(select 1 from app_private.crm_leads_v1 x where x.agreement_id=v.id) then raise exception using errcode='PT409',message='Agreement does not match proposal';end if;
 update app_private.crm_leads_v1 set stage='won',agreement_id=v.id,followup_on=null,closed_at=statement_timestamp(),revision=rev,updated_at=statement_timestamp() where id=lid;
 else raise exception using errcode='22023',message='Invalid transition';end if;
 end if;
 end if;
 perform app_private.business_manager_v1(o,u,true);
 insert into app_private.crm_events_v1(lead_id,seq,operation,actor_id) values(lid,rev,op,a);
 insert into app_private.crm_receipts_v1 values(rid,lid,a,fp,rev);
 return jsonb_build_object('id',lid,'requestId',rid,'revision',rev,'replayed',false);
end;$f$;
create function public.aura_crm_read_v1(o uuid,u uuid,search_text text,stage_filter text,after_id uuid,selected uuid,client_search text,client uuid,after_client uuid) returns jsonb language sql security invoker set search_path='' as $f$select app_private.crm_read_v1(o,u,search_text,stage_filter,after_id,selected,client_search,client,after_client);$f$;
create function public.aura_crm_action_v1(o uuid,u uuid,lid uuid,rid uuid,op text,expected integer,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.crm_action_v1(o,u,lid,rid,op,expected,b);$f$;
revoke all on function app_private.crm_view_v1(app_private.crm_leads_v1,boolean),app_private.crm_read_v1(uuid,uuid,text,text,uuid,uuid,text,uuid,uuid),public.aura_crm_read_v1(uuid,uuid,text,text,uuid,uuid,text,uuid,uuid),app_private.crm_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb),public.aura_crm_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function app_private.crm_read_v1(uuid,uuid,text,text,uuid,uuid,text,uuid,uuid),public.aura_crm_read_v1(uuid,uuid,text,text,uuid,uuid,text,uuid,uuid),app_private.crm_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb),public.aura_crm_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb) to authenticated;
