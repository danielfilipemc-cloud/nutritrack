-- REVIEW ONLY. Versioned draft decisions, never an effective retention policy.
-- No deletion scheduler, legal approval, or implicit deadlines.
create table app_private.privacy_retention_proposals_v1(
 organization_id uuid not null references public.organizations(id),
 category text not null check(category in ('identity','nutrition','training','recovery','assessments','communications','photos','commercial','privacy-audit')),
 revision integer not null check(revision between 1 and 200),
 request_id uuid not null unique,actor_id uuid not null references auth.users(id),
 mode text not null check(mode in ('time-limited','manual-review')),
 days integer check(days between 1 and 36500),
 anchor text check(anchor in ('record-created','end-of-service','request-closed','last-update')),
 reference text not null check(reference ~ '^[A-Za-z0-9][A-Za-z0-9_-]{4,79}$'),
 recorded_at timestamptz not null default statement_timestamp(),
 primary key(organization_id,category,revision),
 check((mode='time-limited' and days is not null and anchor is not null) or (mode='manual-review' and days is null and anchor is null))
);
alter table app_private.privacy_retention_proposals_v1 enable row level security;
revoke all on app_private.privacy_retention_proposals_v1 from public,anon,authenticated;
create function app_private.privacy_retention_proposals_read_v1(o uuid,u uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $f$
declare a uuid:=app_private.business_manager_v1(o,u,true);v jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('category',p.category,'revision',p.revision,'mode',p.mode,'days',p.days,'anchor',p.anchor,'reference',p.reference,'recordedAt',p.recorded_at) order by p.category),'[]'::jsonb) into v
 from (select distinct on (x.category) x.category,x.revision,x.mode,x.days,x.anchor,x.reference,x.recorded_at from app_private.privacy_retention_proposals_v1 x where x.organization_id=o order by x.category,x.revision desc) p;
 perform app_private.business_manager_v1(o,u,true);
 return jsonb_build_object('organizationId',o,'effective',false,'items',v);
end;$f$;
create function app_private.privacy_retention_proposal_save_v1(o uuid,u uuid,cat text,rid uuid,expected integer,b jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid;r app_private.privacy_retention_proposals_v1%rowtype;v integer;d integer;an text;mo text;ref text;
begin
 perform 1 from public.organizations where id=o for update;
 a:=app_private.business_manager_v1(o,u,true);
 if cat is null or cat not in ('identity','nutrition','training','recovery','assessments','communications','photos','commercial','privacy-audit')
 or rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid or expected is null or expected not between 0 and 199
 or b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>512 or not b ?& array['mode','days','anchor','reference'] or b-array['mode','days','anchor','reference']<>'{}'::jsonb
 or jsonb_typeof(b->'mode') is distinct from 'string' or coalesce(b->>'mode','') not in ('time-limited','manual-review')
 or jsonb_typeof(b->'reference') is distinct from 'string' or coalesce(b->>'reference','') !~ '^[A-Za-z0-9][A-Za-z0-9_-]{4,79}$'
 then raise exception using errcode='22023',message='Invalid retention proposal';end if;
 mo:=b->>'mode';ref:=b->>'reference';
 if mo='time-limited' then
 if jsonb_typeof(b->'days') is distinct from 'number' or coalesce(b->>'days','') !~ '^[0-9]{1,5}$' or jsonb_typeof(b->'anchor') is distinct from 'string' or coalesce(b->>'anchor','') not in ('record-created','end-of-service','request-closed','last-update') then raise exception using errcode='22023',message='Invalid proposed duration';end if;
 d:=(b->>'days')::integer;an:=b->>'anchor';
 if d not between 1 and 36500 then raise exception using errcode='22023',message='Invalid proposed duration';end if;
 else
 if b->'days'<>'null'::jsonb or b->'anchor'<>'null'::jsonb then raise exception using errcode='22023',message='Manual review has no duration';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('privacy-retention:'||rid::text,0));
 select * into r from app_private.privacy_retention_proposals_v1 x where x.request_id=rid;
 if found then
 if r.organization_id<>o or r.actor_id<>a or r.category<>cat or r.revision<>expected+1 or r.mode<>mo or r.days is distinct from d or r.anchor is distinct from an or r.reference<>ref then raise exception using errcode='PT409',message='Retention request conflict';end if;
 return jsonb_build_object('category',cat,'requestId',rid,'revision',r.revision,'replayed',true);
 end if;
 select coalesce(max(x.revision),0) into v from app_private.privacy_retention_proposals_v1 x where x.organization_id=o and x.category=cat;
 if v<>expected then raise exception using errcode='PT409',message='Retention proposal changed';end if;
 perform app_private.business_manager_v1(o,u,true);
 insert into app_private.privacy_retention_proposals_v1(organization_id,category,revision,request_id,actor_id,mode,days,anchor,reference) values(o,cat,v+1,rid,a,mo,d,an,ref);
 return jsonb_build_object('category',cat,'requestId',rid,'revision',v+1,'replayed',false);
end;$f$;
create function public.aura_privacy_retention_proposals_read_v1(o uuid,u uuid) returns jsonb language sql stable security invoker set search_path='' as $f$select app_private.privacy_retention_proposals_read_v1(o,u);$f$;
create function public.aura_privacy_retention_proposal_save_v1(o uuid,u uuid,cat text,rid uuid,expected integer,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.privacy_retention_proposal_save_v1(o,u,cat,rid,expected,b);$f$;
revoke all on function app_private.privacy_retention_proposals_read_v1(uuid,uuid),public.aura_privacy_retention_proposals_read_v1(uuid,uuid),app_private.privacy_retention_proposal_save_v1(uuid,uuid,text,uuid,integer,jsonb),public.aura_privacy_retention_proposal_save_v1(uuid,uuid,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function app_private.privacy_retention_proposals_read_v1(uuid,uuid),public.aura_privacy_retention_proposals_read_v1(uuid,uuid),app_private.privacy_retention_proposal_save_v1(uuid,uuid,text,uuid,integer,jsonb),public.aura_privacy_retention_proposal_save_v1(uuid,uuid,text,uuid,integer,jsonb) to authenticated;
