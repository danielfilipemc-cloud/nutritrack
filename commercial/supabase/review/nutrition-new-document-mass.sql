-- Review candidate only; apply on a disposable baseline after nutrition-new-meal-mass.sql.
-- Existing parsers, RLS, receipts, snapshots and ACL remain unchanged.
-- AFTER INSERT sees normalized/frozen contents. Failure rolls back the full
-- publication, revision, receipt and audit transaction. Withdrawals preserve history.
create function app_private.nutrition_review_document_mass(p_body jsonb) returns void
language plpgsql immutable security invoker set search_path='' as $review$
declare meal jsonb; alternative jsonb; dish jsonb; dishes jsonb;
begin
 if jsonb_typeof(p_body) is distinct from 'object' then raise exception using errcode='22023',message='Invalid document body';end if;
 if (p_body ? 'items') and not (p_body ? 'meals') then
  perform app_private.nutrition_new_meal_items_plausible(p_body->'items');return;
 end if;
 if jsonb_typeof(p_body->'meals') is distinct from 'array' or (p_body ? 'items') then raise exception using errcode='22023',message='Invalid plan body';end if;
 if jsonb_array_length(p_body->'meals') not between 1 and 12 then raise exception using errcode='22023',message='Invalid plan body';end if;
 for meal in select value from jsonb_array_elements(p_body->'meals') loop
  if jsonb_typeof(meal->'alternatives') is distinct from 'array' then raise exception using errcode='22023',message='Invalid plan alternatives';end if;
  if jsonb_array_length(meal->'alternatives')>3 then raise exception using errcode='22023',message='Invalid plan alternatives';end if;
  dishes:=jsonb_build_array(meal->'primary');
  for alternative in select value from jsonb_array_elements(meal->'alternatives') loop dishes:=dishes||jsonb_build_array(alternative->'dish');end loop;
  for dish in select value from jsonb_array_elements(dishes) loop
   if dish->>'source'='manual' then perform app_private.nutrition_new_meal_items_plausible(dish->'items');
   elsif dish->>'source'='recipe' then perform app_private.nutrition_new_meal_items_plausible(dish->'snapshot'->'items');
   else raise exception using errcode='22023',message='Invalid frozen dish';end if;
  end loop;
 end loop;
end;$review$;
revoke all on function app_private.nutrition_review_document_mass(jsonb) from public,anon,authenticated;

create function app_private.nutrition_review_document_insert() returns trigger
language plpgsql security invoker set search_path='' as $review$
begin
 if new.status in ('draft','published','available') then perform app_private.nutrition_review_document_mass(new.body);
 elsif new.status is distinct from 'withdrawn' then raise exception using errcode='22023',message='Unexpected document status';end if;
 return new;
end;$review$;
revoke all on function app_private.nutrition_review_document_insert() from public,anon,authenticated;
-- Baselines may have one or both independent document stores.
-- No table creation or new grant. No data backfill.
do $review$
begin
 if to_regprocedure('app_private.nutrition_new_meal_items_plausible(jsonb)') is null then raise exception 'Missing prior meal review helper';end if;
 if to_regclass('public.nutrition_document_versions') is null and to_regclass('app_private.nutrition_personal_plan_versions') is null then raise exception 'No reviewed document store available';end if;
 if to_regclass('public.nutrition_document_versions') is not null then
  execute 'create trigger nutrition_document_mass_review after insert on public.nutrition_document_versions for each row execute function app_private.nutrition_review_document_insert()';
 end if;
 if to_regclass('app_private.nutrition_personal_plan_versions') is not null then
  execute 'create trigger nutrition_personal_plan_mass_review after insert on app_private.nutrition_personal_plan_versions for each row execute function app_private.nutrition_review_document_insert()';
 end if;
end;$review$;
