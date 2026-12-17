-- REVIEW ONLY. Install after nutrition-plan-offer-lifecycle-v2.sql.
-- Preserve the complete frozen recipe in the private copy; never look up
-- a mutable professional document or grant the student access to its store.
create or replace function app_private.personal_plan_dish(p jsonb) returns jsonb
language plpgsql immutable set search_path='' as $fn$
declare reference jsonb;
begin
 if p->>'source'='manual' and app_private.nutrition_keys(p,array['source','items']) then
  return jsonb_build_object('source','manual','items',app_private.nutrition_document_items(p->'items'));
 end if;
 if not coalesce(app_private.nutrition_keys(p,array['source','recipeId','revision','snapshot']),false) or p->>'source' is distinct from 'recipe' then
  raise exception using errcode='22023',message='Invalid frozen personal dish';
 end if;
 reference:=app_private.nutrition_document_dish(p-'snapshot');
 return reference||jsonb_build_object('snapshot',app_private.nutrition_document_recipe(p->'snapshot'));
end;$fn$;
create or replace function app_private.nutrition_offer_projection_v1(p jsonb)
returns jsonb language plpgsql immutable security invoker set search_path='' as $fn$
declare body jsonb;
begin
 body:=app_private.personal_plan_body(p);
 perform app_private.nutrition_review_document_mass(body);
 return body;
end;$fn$;
-- A student's personal revision may retain an existing frozen recipe or
-- remove it, but cannot create or modify a reference claiming professional
-- provenance. It may still add or edit manual dishes.
create function app_private.personal_plan_frozen_revision_guard_v2() returns trigger
language plpgsql set search_path='' as $fn$
declare previous jsonb;d jsonb;
begin
 if new.status<>'available' or new.source_label<>'Ajuste pessoal — não validado por profissional' then return new;end if;
 select body into previous from app_private.nutrition_personal_plan_versions
 where organization_id=new.organization_id and client_id=new.client_id and personal_user_id=new.personal_user_id and revision=new.revision-1;
 for d in
  select m->'primary' from jsonb_array_elements(new.body->'meals') m
  union all
  select a->'dish' from jsonb_array_elements(new.body->'meals') m cross join lateral jsonb_array_elements(m->'alternatives') a
 loop
  if d->>'source'='recipe' and not exists(
   select 1 from (
    select m->'primary' dish from jsonb_array_elements(previous->'meals') m
    union all
    select a->'dish' from jsonb_array_elements(previous->'meals') m cross join lateral jsonb_array_elements(m->'alternatives') a
   ) old_dishes where old_dishes.dish=d
  ) then raise exception using errcode='22023',message='Frozen recipe cannot be changed in a personal revision';end if;
 end loop;
 return new;
end;$fn$;
revoke all on function app_private.personal_plan_frozen_revision_guard_v2() from public,anon,authenticated;
-- Trigger name sorts after personal_plan_insert_guard: compare canonical bodies.
create trigger personal_plan_z_frozen_revision_guard_v2 before insert on app_private.nutrition_personal_plan_versions
for each row execute function app_private.personal_plan_frozen_revision_guard_v2();
