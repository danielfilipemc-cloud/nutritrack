-- REVIEW ONLY: separate private snapshot storage, not a migration or live API.
-- Run on a disposable DB after the existing baseline. No real data.
create table app_private.nutrition_food_snapshot_v2(
 snapshot_sha text primary key check(snapshot_sha ~ '^[0-9a-f]{64}$'),
 canonical_json text not null check(octet_length(canonical_json) between 2 and 1000000),
 check(snapshot_sha=encode(sha256(convert_to(canonical_json,'UTF8')),'hex')),
 check(((canonical_json::jsonb->>'kind'='food-snapshot') and (canonical_json::jsonb->>'schemaVersion'='2')) is true)
);
create table app_private.nutrition_recipe_snapshot_v2(
 organization_id uuid not null, client_id uuid not null, recipe_id uuid not null,
 revision integer not null check(revision>=1), parent_revision integer, parent_sha text,
 snapshot_sha text not null check(snapshot_sha ~ '^[0-9a-f]{64}$'),
 canonical_json text not null check(octet_length(canonical_json) between 2 and 1000000),
 primary key(organization_id,client_id,recipe_id,revision),
 unique(organization_id,client_id,recipe_id,revision,snapshot_sha),
 foreign key(client_id,organization_id) references public.clients(id,organization_id),
 foreign key(organization_id,client_id,recipe_id,parent_revision,parent_sha)
  references app_private.nutrition_recipe_snapshot_v2(organization_id,client_id,recipe_id,revision,snapshot_sha),
 check(((revision=1 and parent_revision is null and parent_sha is null) or
 (revision>1 and parent_revision is not null and parent_revision=revision-1 and parent_sha is not null)) is true),
 check(snapshot_sha=encode(sha256(convert_to(canonical_json,'UTF8')),'hex')),
 check(((canonical_json::jsonb->>'kind'='recipe-snapshot') and (canonical_json::jsonb->>'schemaVersion'='2')
  and (canonical_json::jsonb#>>'{input,organizationId}'=organization_id::text)
  and (canonical_json::jsonb#>>'{input,clientId}'=client_id::text)
  and (canonical_json::jsonb#>>'{input,recipeId}'=recipe_id::text)
  and (canonical_json::jsonb#>>'{input,revision}'=revision::text)
  and ((canonical_json::jsonb#>>'{input,parentSha}') is not distinct from parent_sha)) is true)
);
create table app_private.nutrition_recipe_food_snapshot_v2(
 organization_id uuid not null,client_id uuid not null,recipe_id uuid not null,revision integer not null,
 food_snapshot_sha text not null references app_private.nutrition_food_snapshot_v2(snapshot_sha),
 primary key(organization_id,client_id,recipe_id,revision,food_snapshot_sha),
 foreign key(organization_id,client_id,recipe_id,revision)
  references app_private.nutrition_recipe_snapshot_v2(organization_id,client_id,recipe_id,revision)
);
-- Enforce exact referenced foods and scope atomically, even on direct inserts.
-- Application server still must recompute canonical content and verify approved
-- source/engine/permissions before a future trusted write. SQL hash alone is not trust.
create function app_private.nutrition_snapshot_food_links_v2() returns trigger
language plpgsql security invoker set search_path='' as $fn$
declare body jsonb:=new.canonical_json::jsonb; refs jsonb; ref text; actual jsonb;
begin
 refs:=body->'foodSnapshotShas';
 if jsonb_typeof(refs) is distinct from 'array' or jsonb_typeof(body#>'{input,ingredients}') is distinct from 'array' then
  raise exception using errcode='22023',message='Invalid snapshot references';
 end if;
 if jsonb_array_length(refs) not between 1 and 8 or jsonb_array_length(body#>'{input,ingredients}') not between 1 and 8 then
  raise exception using errcode='22023',message='Invalid snapshot reference count';
 end if;
 select jsonb_agg(s order by s) into actual from (select distinct i->>'foodSnapshotSha' as s from jsonb_array_elements(body#>'{input,ingredients}') i) t;
 if actual is distinct from refs then raise exception using errcode='22023',message='Snapshot reference mismatch';end if;
 for ref in select jsonb_array_elements_text(refs) loop
  insert into app_private.nutrition_recipe_food_snapshot_v2 values(new.organization_id,new.client_id,new.recipe_id,new.revision,ref);
 end loop;
 return new;
end;$fn$;
create trigger nutrition_snapshot_food_links_v2 after insert on app_private.nutrition_recipe_snapshot_v2 for each row execute function app_private.nutrition_snapshot_food_links_v2();
create function app_private.nutrition_snapshot_append_only_v2() returns trigger
language plpgsql security invoker set search_path='' as $fn$
begin raise exception using errcode='55000',message='Snapshot versions are append-only in this candidate';end;$fn$;
create trigger nutrition_food_snapshot_immutable_v2 before update or delete on app_private.nutrition_food_snapshot_v2 for each row execute function app_private.nutrition_snapshot_append_only_v2();
create trigger nutrition_recipe_snapshot_immutable_v2 before update or delete on app_private.nutrition_recipe_snapshot_v2 for each row execute function app_private.nutrition_snapshot_append_only_v2();
create trigger nutrition_recipe_food_snapshot_immutable_v2 before update or delete on app_private.nutrition_recipe_food_snapshot_v2 for each row execute function app_private.nutrition_snapshot_append_only_v2();
alter table app_private.nutrition_food_snapshot_v2 enable row level security;
alter table app_private.nutrition_recipe_snapshot_v2 enable row level security;
alter table app_private.nutrition_recipe_food_snapshot_v2 enable row level security;
revoke all on app_private.nutrition_food_snapshot_v2,app_private.nutrition_recipe_snapshot_v2,app_private.nutrition_recipe_food_snapshot_v2 from public,anon,authenticated;
revoke all on function app_private.nutrition_snapshot_food_links_v2(),app_private.nutrition_snapshot_append_only_v2() from public,anon,authenticated;
-- No authenticated policy, grants, exposed RPC or new definer. No live usage.
