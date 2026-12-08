-- REVIEW CANDIDATE ONLY. Not a migration or installable cloud package.
-- Intended after the complete selected baseline in a disposable synthetic DB.
-- The old parser and stored snapshots are deliberately NOT changed.
-- No ACL, RLS, auth, table or data change. Must be applied in a transaction.
create function app_private.nutrition_new_meal_items_plausible(p_items jsonb) returns void
language plpgsql immutable security invoker set search_path='' as $plausible$
declare item jsonb; n jsonb; known_mass numeric;
begin
 if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
  raise exception using errcode='22023',message='Invalid new meal items';
 end if;
 if jsonb_array_length(p_items) not between 1 and 50 then
  raise exception using errcode='22023',message='Invalid new meal items';
 end if;
 for item in select value from jsonb_array_elements(p_items) loop
  if app_private.nutrition_composition_valid(item->'composition') is distinct from true then
   raise exception using errcode='22023',message='Invalid new meal composition';
  end if;
  n:=item->'composition'->'nutrients';
  -- Sum only known nonnegative amounts per 100g. Numeric arithmetic is exact.
  -- Same candidate allowance as validateManualComposition: 1.5g for
  -- three independently rounded whole-gram declarations, not a legal tolerance.
  known_mass:=coalesce((n->>'protein')::numeric,0)+coalesce((n->>'carbs')::numeric,0)+coalesce((n->>'fat')::numeric,0);
  if known_mass>101.5 then
   raise exception using errcode='22023',message='New meal composition exceeds nominal mass allowance';
  end if;
 end loop;
end;$plausible$;
revoke all on function app_private.nutrition_new_meal_items_plausible(jsonb) from public,anon,authenticated;

-- Deliberately patch only the new-write branch of the exact selected core.
-- Existing replay returns before this point. Void copies historical items
-- through its own branch. Existing authorization, locks, CAS, receipt hashing,
-- ownership, and immutable history remain the authority.
-- Fail closed if this source shape is not the reviewed canonical/scoped shape.
do $review$
declare target regprocedure; source text;
 needle constant text:=$needle$else
  for item in select value from jsonb_array_elements(command->'items') loop$needle$;
 replacement constant text:=$replacement$else
  perform app_private.nutrition_new_meal_items_plausible(command->'items');
  for item in select value from jsonb_array_elements(command->'items') loop$replacement$;
begin
 target:=to_regprocedure('app_private.nutrition_meal_save_scoped(uuid,uuid,jsonb,boolean)');
 if target is null then
  target:=to_regprocedure('app_private.nutrition_meal_save(uuid,uuid,jsonb)');
 end if;
 if target is null then raise exception 'Expected meal write core missing';end if;
 source:=pg_get_functiondef(target);
 if (length(source)-length(replace(source,needle,'')))/length(needle)<>1
 or strpos(source,'command:=app_private.nutrition_command_v1(p_command);')=0
 or strpos(source,'receipt.command_hash<>hash')=0
 or strpos(source,'nutrition_new_meal_items_plausible')<>0
 or strpos(source,needle)<=strpos(source,'receipt.command_hash<>hash')
 then raise exception 'Unexpected meal write core: review required';end if;
 execute replace(source,needle,replacement);
end;$review$;
