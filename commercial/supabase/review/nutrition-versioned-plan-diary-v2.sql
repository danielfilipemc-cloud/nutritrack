-- REVIEW ONLY. After nutrition-versioned-snapshots-v2.sql, disposable DB.
-- No public API, role grant, activation, trusted writer or clinical validation.
create table app_private.nutrition_plan_snapshot_v2(
 organization_id uuid not null,client_id uuid not null,plan_id uuid not null,
 revision integer not null check(revision>=1),parent_revision integer,parent_sha text,
 snapshot_sha text not null check(snapshot_sha ~ '^[0-9a-f]{64}$'),
 canonical_json text not null check(octet_length(canonical_json) between 2 and 1000000),
 primary key(organization_id,client_id,plan_id,revision),
 unique(organization_id,client_id,plan_id,revision,snapshot_sha),
 unique(organization_id,client_id,snapshot_sha),
 foreign key(client_id,organization_id) references public.clients(id,organization_id),
 foreign key(organization_id,client_id,plan_id,parent_revision,parent_sha)
  references app_private.nutrition_plan_snapshot_v2(organization_id,client_id,plan_id,revision,snapshot_sha),
 check(((revision=1 and parent_revision is null and parent_sha is null) or
 (revision>1 and parent_revision is not null and parent_revision=revision-1 and parent_sha is not null)) is true),
 check(snapshot_sha=encode(sha256(convert_to(canonical_json,'UTF8')),'hex')),
 check(((canonical_json::jsonb->>'kind'='plan-snapshot') and (canonical_json::jsonb->>'schemaVersion'='2')
  and (canonical_json::jsonb#>>'{input,organizationId}'=organization_id::text)
  and (canonical_json::jsonb#>>'{input,clientId}'=client_id::text)
  and (canonical_json::jsonb#>>'{input,planId}'=plan_id::text)
  and (canonical_json::jsonb#>>'{input,revision}'=revision::text)
  and ((canonical_json::jsonb#>>'{input,parentSha}') is not distinct from parent_sha)) is true)
);
create table app_private.nutrition_plan_option_snapshot_v2(
 organization_id uuid not null,client_id uuid not null,plan_sha text not null,
 meal_id uuid not null,option_id uuid not null,is_primary boolean not null,
 recipe_id uuid not null,recipe_revision integer not null,recipe_sha text not null,
 primary key(organization_id,client_id,plan_sha,option_id),
 unique(organization_id,client_id,plan_sha,meal_id,option_id,recipe_id,recipe_revision,recipe_sha),
 foreign key(organization_id,client_id,plan_sha)
  references app_private.nutrition_plan_snapshot_v2(organization_id,client_id,snapshot_sha),
 foreign key(organization_id,client_id,recipe_id,recipe_revision,recipe_sha)
  references app_private.nutrition_recipe_snapshot_v2(organization_id,client_id,recipe_id,revision,snapshot_sha)
);
create unique index nutrition_plan_one_primary_v2 on app_private.nutrition_plan_option_snapshot_v2(organization_id,client_id,plan_sha,meal_id) where is_primary;
create function app_private.nutrition_plan_option_links_v2() returns trigger
language plpgsql security invoker set search_path='' as $fn$
declare b jsonb:=new.canonical_json::jsonb;m jsonb;o jsonb;ref jsonb;actual jsonb;
 seen uuid[]:='{}';mid uuid;oid uuid;primary_id uuid;
begin
 if jsonb_typeof(b#>'{input,meals}') is distinct from 'array' or jsonb_typeof(b->'recipeRefs') is distinct from 'array' then
  raise exception using errcode='22023',message='Invalid plan source links';end if;
 if jsonb_array_length(b#>'{input,meals}') not between 1 and 12 then raise exception using errcode='22023',message='Invalid meal count';end if;
 for m in select value from jsonb_array_elements(b#>'{input,meals}') loop
  mid:=(m->>'id')::uuid;primary_id:=(m#>>'{primary,id}')::uuid;
  if mid is null or mid=any(seen) or primary_id is null or jsonb_typeof(m->'primary') is distinct from 'object' or jsonb_typeof(m->'alternatives') is distinct from 'array' then
   raise exception using errcode='22023',message='Invalid meal links';end if;
  if jsonb_array_length(m->'alternatives')>3 then raise exception using errcode='22023',message='Too many alternatives';end if;
  seen:=array_append(seen,mid);
  for o in select value from jsonb_array_elements(jsonb_build_array(m->'primary')||(m->'alternatives')) loop
   oid:=(o->>'id')::uuid;ref:=o->'recipe';
   if oid is null or oid=any(seen) or jsonb_typeof(ref) is distinct from 'object' then raise exception using errcode='22023',message='Invalid option links';end if;
   seen:=array_append(seen,oid);
   insert into app_private.nutrition_plan_option_snapshot_v2 values(new.organization_id,new.client_id,new.snapshot_sha,mid,oid,oid=primary_id,(ref->>'recipeId')::uuid,(ref->>'revision')::integer,ref->>'snapshotSha');
  end loop;
 end loop;
 select jsonb_agg(jsonb_build_object('recipeId',recipe_id,'revision',recipe_revision,'snapshotSha',recipe_sha) order by recipe_sha collate "C")
 into actual from (select distinct recipe_id,recipe_revision,recipe_sha from app_private.nutrition_plan_option_snapshot_v2 where organization_id=new.organization_id and client_id=new.client_id and plan_sha=new.snapshot_sha) t;
 if actual is distinct from b->'recipeRefs' then raise exception using errcode='22023',message='Plan recipe reference mismatch';end if;
 return new;
end;$fn$;
create trigger nutrition_plan_option_links_v2 after insert on app_private.nutrition_plan_snapshot_v2 for each row execute function app_private.nutrition_plan_option_links_v2();
create table app_private.nutrition_plan_consumption_snapshot_v2(
 organization_id uuid not null,client_id uuid not null,user_id uuid not null references auth.users(id),
 entry_id uuid not null,revision integer not null check(revision>=1),parent_revision integer,parent_sha text,
 snapshot_sha text not null check(snapshot_sha ~ '^[0-9a-f]{64}$'),canonical_json text not null check(octet_length(canonical_json) between 2 and 1000000),
 plan_sha text not null,meal_id uuid not null,option_id uuid not null,recipe_id uuid not null,recipe_revision integer not null,recipe_sha text not null,
 primary key(organization_id,client_id,user_id,entry_id,revision),
 unique(organization_id,client_id,user_id,entry_id,revision,snapshot_sha),
 foreign key(organization_id,client_id,user_id,entry_id,parent_revision,parent_sha)
  references app_private.nutrition_plan_consumption_snapshot_v2(organization_id,client_id,user_id,entry_id,revision,snapshot_sha),
 foreign key(organization_id,client_id,plan_sha,meal_id,option_id,recipe_id,recipe_revision,recipe_sha)
  references app_private.nutrition_plan_option_snapshot_v2(organization_id,client_id,plan_sha,meal_id,option_id,recipe_id,recipe_revision,recipe_sha),
 check(((revision=1 and parent_revision is null and parent_sha is null) or
 (revision>1 and parent_revision is not null and parent_revision=revision-1 and parent_sha is not null)) is true),
 check(snapshot_sha=encode(sha256(convert_to(canonical_json,'UTF8')),'hex')),
 check(((canonical_json::jsonb->>'kind'='plan-consumption-snapshot') and (canonical_json::jsonb->>'schemaVersion'='2')
  and (canonical_json::jsonb#>>'{input,organizationId}'=organization_id::text)
  and (canonical_json::jsonb#>>'{input,clientId}'=client_id::text)
  and (canonical_json::jsonb#>>'{input,userId}'=user_id::text)
  and (canonical_json::jsonb#>>'{input,entryId}'=entry_id::text)
  and (canonical_json::jsonb#>>'{input,revision}'=revision::text)
  and ((canonical_json::jsonb#>>'{input,parentSha}') is not distinct from parent_sha)
  and (canonical_json::jsonb#>>'{input,planSha}'=plan_sha)
  and (canonical_json::jsonb#>>'{input,mealId}'=meal_id::text)
  and (canonical_json::jsonb#>>'{input,optionId}'=option_id::text)
  and (canonical_json::jsonb#>>'{recipe,recipeId}'=recipe_id::text)
  and (canonical_json::jsonb#>>'{recipe,revision}'=recipe_revision::text)
  and (canonical_json::jsonb#>>'{recipe,snapshotSha}'=recipe_sha)) is true)
);
-- Structural owner-only gate, NOT authentication or consent to publish.
create function app_private.nutrition_consumption_link_v2() returns trigger
language plpgsql security invoker set search_path='' as $fn$
begin
 perform 1 from public.client_users where organization_id=new.organization_id and client_id=new.client_id and user_id=new.user_id and revoked_at is null for share;
 if not found then raise exception using errcode='42501',message='No active personal link';end if;
 return new;
end;$fn$;
create trigger nutrition_consumption_link_v2 before insert on app_private.nutrition_plan_consumption_snapshot_v2 for each row execute function app_private.nutrition_consumption_link_v2();
create trigger nutrition_plan_snapshot_immutable_v2 before update or delete on app_private.nutrition_plan_snapshot_v2 for each row execute function app_private.nutrition_snapshot_append_only_v2();
create trigger nutrition_plan_option_immutable_v2 before update or delete on app_private.nutrition_plan_option_snapshot_v2 for each row execute function app_private.nutrition_snapshot_append_only_v2();
create trigger nutrition_plan_consumption_immutable_v2 before update or delete on app_private.nutrition_plan_consumption_snapshot_v2 for each row execute function app_private.nutrition_snapshot_append_only_v2();
alter table app_private.nutrition_plan_snapshot_v2 enable row level security;
alter table app_private.nutrition_plan_option_snapshot_v2 enable row level security;
alter table app_private.nutrition_plan_consumption_snapshot_v2 enable row level security;
revoke all on app_private.nutrition_plan_snapshot_v2,app_private.nutrition_plan_option_snapshot_v2,app_private.nutrition_plan_consumption_snapshot_v2 from public,anon,authenticated;
revoke all on function app_private.nutrition_plan_option_links_v2(),app_private.nutrition_consumption_link_v2() from public,anon,authenticated;
