-- REVIEW ONLY. Emergency brake for plan delivery; not part of any installation. Run by an operator, with approval.
-- Stops new offers and new acceptances in the database itself, whatever the published pages show.
-- Deliberately still works: reading the plan and its history, the withdrawn plan warning, cancelling an offer,
-- withdrawing an accepted copy, and repeating a request that was already recorded (it returns its receipt).
-- Nothing is deleted or changed. Lift it with nutrition-plan-offer-resume-v1.sql. Running it twice is harmless.
-- It is on only when the last query returns 2. If anything fails nothing is installed: run the whole file again.
-- Not covered: nutrition-assisted-delivery.sql, an optional operator-only path that writes personal copies itself.
-- Pages published before the 'paused' message exists show the refusal as unconfirmed; they do not record it either.
-- The first statement clears a failed earlier attempt left open in the same session.
rollback;
begin;
-- Waits for writes in progress, so that none is recorded after this commits. The first table is the one an offer writes, the second the one an acceptance writes.
set local lock_timeout='5s';
lock table app_private.nutrition_plan_offers_v1,app_private.nutrition_plan_offer_receipts_v1 in share row exclusive mode;
create or replace function app_private.nutrition_offer_paused_v1() returns trigger
language plpgsql security invoker set search_path='' as $fn$
begin
 raise exception using errcode='PT503',message='Plan delivery paused';
end;$fn$;
revoke all on function app_private.nutrition_offer_paused_v1() from public,anon,authenticated;
create or replace trigger nutrition_offer_paused_v1 before insert on app_private.nutrition_plan_offers_v1
 for each row execute function app_private.nutrition_offer_paused_v1();
create or replace trigger nutrition_offer_paused_v1 before insert on app_private.nutrition_plan_offer_receipts_v1
 for each row when(new.operation='accept') execute function app_private.nutrition_offer_paused_v1();
commit;
-- Confirm: must return 2.
select count(*) as paused_tables from pg_catalog.pg_trigger where tgname='nutrition_offer_paused_v1' and tgenabled='O';
