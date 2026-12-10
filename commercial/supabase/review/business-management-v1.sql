-- REVIEW ONLY: commercial catalogue and fixed-term agreements.
-- No payment, invoicing, clinical access or automatic renewal.
create table app_private.business_services_v1(
 id uuid primary key,organization_id uuid not null references public.organizations(id) on delete cascade,
 name text not null check(length(name) between 2 and 100),price_cents integer not null check(price_cents between 0 and 9999999),
 months integer not null check(months in (1,3,6,12)),active boolean not null,revision integer not null check(revision>=1),
 unique(organization_id,id)
);
create table app_private.business_agreements_v1(
 id uuid primary key,organization_id uuid not null,client_id uuid not null,service_id uuid not null,
 service_name text not null,price_cents integer not null check(price_cents between 0 and 9999999),
 months integer not null check(months in (1,3,6,12)),starts_on date not null,ends_before date not null,
 cancelled boolean not null default false,cancelled_at timestamptz,created_at timestamptz not null default statement_timestamp(),revision integer not null check(revision in (1,2)),
 foreign key(client_id,organization_id) references public.clients(id,organization_id),
 foreign key(organization_id,service_id) references app_private.business_services_v1(organization_id,id),
 check(ends_before>starts_on),check(cancelled=(revision=2)),check(cancelled=(cancelled_at is not null))
);
create index business_agreements_scope_v1 on app_private.business_agreements_v1(organization_id,client_id,starts_on,id);
create table app_private.business_receipts_v1(
 request_id uuid primary key,organization_id uuid not null references public.organizations(id) on delete cascade,
 actor_id uuid not null references auth.users(id),digest text not null,entity_id uuid not null,revision integer not null,created_at timestamptz not null default statement_timestamp()
);
alter table app_private.business_services_v1 enable row level security;
alter table app_private.business_agreements_v1 enable row level security;
alter table app_private.business_receipts_v1 enable row level security;
revoke all on app_private.business_services_v1,app_private.business_agreements_v1,app_private.business_receipts_v1 from public,anon,authenticated;
create function app_private.business_manager_v1(o uuid,u uuid,writing boolean)
returns uuid language plpgsql security invoker set search_path='' as $f$
declare a uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if a is null or a is distinct from u or writing is null
 or not exists(select 1 from public.organization_members m join auth.users au on au.id=m.user_id where m.organization_id=o and m.user_id=a and (m.role='owner' or (not writing and m.role='admin')) and au.email_confirmed_at is not null and (au.banned_until is null or au.banned_until<=statement_timestamp()))
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' then raise exception using errcode='42501',message='Business access denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Business access denied';end if;
 perform app_private.require_aal2_session();return a;
end;$f$;
create function app_private.business_read_v1(o uuid,u uuid,search_text text,client uuid,after_client uuid)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare a uuid:=app_private.business_manager_v1(o,u,false);today date:=app_private.business_today();services jsonb;clients jsonb;agreements jsonb;can_manage boolean;summary jsonb;cursor_id uuid;
begin
 if search_text is null or length(search_text)>160 or search_text ~ '[[:cntrl:]]' then raise exception using errcode='22023',message='Invalid search';end if;
 select m.role='owner' into can_manage from public.organization_members m where m.organization_id=o and m.user_id=a;
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'priceCents',s.price_cents,'months',s.months,'active',s.active,'revision',s.revision) order by s.id),'[]'::jsonb) into services from app_private.business_services_v1 s where s.organization_id=o;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.full_name,'archived',c.archived_at is not null) order by c.id),'[]'::jsonb) into clients
 from (select p.id,p.full_name,p.archived_at from public.clients p where p.organization_id=o and (after_client is null or p.id>after_client) and (search_text='' or strpos(lower(p.full_name),lower(search_text))>0) order by p.id limit 26) c;
 if jsonb_array_length(clients)>25 then clients:=clients-25;cursor_id:=(clients->24->>'id')::uuid;end if;
 if client is not null and not exists(select 1 from public.clients c where c.id=client and c.organization_id=o) then raise exception using errcode='42501',message='Client unavailable';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'clientId',v.client_id,'serviceId',v.service_id,'serviceName',v.service_name,'priceCents',v.price_cents,'months',v.months,'startsOn',v.starts_on,'endsBefore',v.ends_before,'cancelled',v.cancelled,'revision',v.revision) order by v.starts_on desc,v.id),'[]'::jsonb) into agreements
 from app_private.business_agreements_v1 v where v.organization_id=o and v.client_id=client;
 select jsonb_build_object('active',count(*) filter(where not v.cancelled and v.starts_on<=today and v.ends_before>today),
 'scheduled',count(*) filter(where not v.cancelled and v.starts_on>today),
 'expired',count(*) filter(where not v.cancelled and v.ends_before<=today),
 'cancelled',count(*) filter(where v.cancelled),
 'contractedCents',coalesce(sum(v.price_cents) filter(where not v.cancelled and v.starts_on<=today and v.ends_before>today),0),
 'renewals',count(*) filter(where not v.cancelled and v.starts_on<=today and v.ends_before>today and v.ends_before<=today+30 and not exists(select 1 from app_private.business_agreements_v1 n where n.organization_id=o and n.client_id=v.client_id and n.service_id=v.service_id and not n.cancelled and n.starts_on=v.ends_before)))
 into summary from app_private.business_agreements_v1 v where v.organization_id=o;
 return jsonb_build_object('organizationId',o,'day',today,'canManage',can_manage,'services',services,'clients',clients,'nextClient',cursor_id,'selectedClient',client,'agreements',agreements,'summary',summary);
end;$f$;
create function app_private.business_action_v1(o uuid,u uuid,eid uuid,rid uuid,op text,expected integer,b jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid;s app_private.business_services_v1%rowtype;v app_private.business_agreements_v1%rowtype;r app_private.business_receipts_v1%rowtype;
 fp text;rev integer;today date:=app_private.business_today();d date;finish date;cid uuid;sid uuid;sr integer;
begin
 perform 1 from public.organizations where id=o for update;
 a:=app_private.business_manager_v1(o,u,true);
 if eid is null or eid='00000000-0000-0000-0000-000000000000'::uuid or rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid or expected is null or expected not between 0 and 999999 or op is null or op not in ('service','agreement','cancel') or b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>4096 then raise exception using errcode='22023',message='Invalid commercial command';end if;
 perform pg_advisory_xact_lock(hashtextextended('business:'||rid::text,0));
 fp:=encode(sha256(convert_to(jsonb_build_array(o,a,eid,op,expected,b)::text,'UTF8')),'hex');
 select * into r from app_private.business_receipts_v1 where request_id=rid;
 if found then
 if r.organization_id<>o or r.actor_id<>a or r.entity_id<>eid or r.digest<>fp then raise exception using errcode='PT409',message='Request conflict';end if;
 return jsonb_build_object('id',eid,'requestId',rid,'revision',r.revision,'replayed',true);
 end if;
 if op='service' then
 if not b ?& array['name','priceCents','months','active'] or b-array['name','priceCents','months','active']<>'{}'::jsonb or jsonb_typeof(b->'name') is distinct from 'string' or length(b->>'name') not between 2 and 100 or btrim(b->>'name')<>b->>'name' or (b->>'name') ~ '[[:cntrl:]]' or jsonb_typeof(b->'priceCents') is distinct from 'number' or (b->>'priceCents') !~ '^[0-9]{1,7}$' or jsonb_typeof(b->'months') is distinct from 'number' or b->>'months' not in ('1','3','6','12') or jsonb_typeof(b->'active') is distinct from 'boolean' then raise exception using errcode='22023',message='Invalid service';end if;
 select * into s from app_private.business_services_v1 where id=eid;
 if s.id is not null and s.organization_id<>o then raise exception using errcode='42501',message='Service unavailable';end if;
 if coalesce(s.revision,0)<>expected then raise exception using errcode='PT409',message='Revision conflict';end if;
 if s.id is null then
 if (select count(*) from app_private.business_services_v1 x where x.organization_id=o)>=50 then raise exception using errcode='54000',message='Service limit';end if;
 insert into app_private.business_services_v1 values(eid,o,b->>'name',(b->>'priceCents')::integer,(b->>'months')::integer,(b->>'active')::boolean,1) returning revision into rev;
 else update app_private.business_services_v1 set name=b->>'name',price_cents=(b->>'priceCents')::integer,months=(b->>'months')::integer,active=(b->>'active')::boolean,revision=revision+1 where id=eid returning revision into rev;end if;
 elsif op='agreement' then
 if expected<>0 or not b ?& array['clientId','serviceId','serviceRevision','startsOn'] or b-array['clientId','serviceId','serviceRevision','startsOn']<>'{}'::jsonb or coalesce(b->>'startsOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or jsonb_typeof(b->'serviceRevision') is distinct from 'number' or (b->>'serviceRevision') !~ '^[0-9]{1,6}$' then raise exception using errcode='22023',message='Invalid agreement';end if;
 cid:=(b->>'clientId')::uuid;sid:=(b->>'serviceId')::uuid;sr:=(b->>'serviceRevision')::integer;d:=(b->>'startsOn')::date;
 if d<today or d>today+366 then raise exception using errcode='22023',message='Invalid start';end if;
 if not exists(select 1 from public.clients c where c.organization_id=o and c.id=cid and c.archived_at is null) then raise exception using errcode='42501',message='Client unavailable';end if;
 select * into s from app_private.business_services_v1 where organization_id=o and id=sid and active;
 if not found or s.revision<>sr then raise exception using errcode='PT409',message='Service changed';end if;
 finish:=(d+make_interval(months=>s.months))::date;
 if exists(select 1 from app_private.business_agreements_v1 x where x.id=eid) then raise exception using errcode='PT409',message='Agreement exists';end if;
 if (select count(*) from app_private.business_agreements_v1 x where x.organization_id=o and x.client_id=cid)>=100 then raise exception using errcode='54000',message='Client agreement limit';end if;
 if exists(select 1 from app_private.business_agreements_v1 x where x.organization_id=o and x.client_id=cid and x.service_id=sid and not x.cancelled and x.starts_on<finish and x.ends_before>d) then raise exception using errcode='PT409',message='Overlapping service period';end if;
 insert into app_private.business_agreements_v1(id,organization_id,client_id,service_id,service_name,price_cents,months,starts_on,ends_before,revision) values(eid,o,cid,sid,s.name,s.price_cents,s.months,d,finish,1) returning revision into rev;
 else
 select * into v from app_private.business_agreements_v1 where id=eid and organization_id=o;
 if not found then raise exception using errcode='42501',message='Agreement unavailable';end if;
 if b<>'{}'::jsonb or v.cancelled or expected<>v.revision or v.ends_before<=today then raise exception using errcode='PT409',message='Agreement cannot be cancelled';end if;
 update app_private.business_agreements_v1 set cancelled=true,cancelled_at=statement_timestamp(),revision=2 where id=eid returning revision into rev;
 end if;
 perform app_private.business_manager_v1(o,u,true);
 insert into app_private.business_receipts_v1(request_id,organization_id,actor_id,digest,entity_id,revision) values(rid,o,a,fp,eid,rev);
 return jsonb_build_object('id',eid,'requestId',rid,'revision',rev,'replayed',false);
end;$f$;
create function public.aura_business_read_v1(o uuid,u uuid,search_text text,client uuid,after_client uuid) returns jsonb language sql security invoker set search_path='' as $f$select app_private.business_read_v1(o,u,search_text,client,after_client);$f$;
create function public.aura_business_action_v1(o uuid,u uuid,eid uuid,rid uuid,op text,expected integer,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.business_action_v1(o,u,eid,rid,op,expected,b);$f$;
revoke all on function app_private.business_manager_v1(uuid,uuid,boolean),app_private.business_read_v1(uuid,uuid,text,uuid,uuid),public.aura_business_read_v1(uuid,uuid,text,uuid,uuid),app_private.business_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb),public.aura_business_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function app_private.business_read_v1(uuid,uuid,text,uuid,uuid),public.aura_business_read_v1(uuid,uuid,text,uuid,uuid),app_private.business_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb),public.aura_business_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb) to authenticated;
