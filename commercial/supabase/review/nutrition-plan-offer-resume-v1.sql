-- REVIEW ONLY. Lifts the brake installed by nutrition-plan-offer-pause-v1.sql, with approval and after the
-- cause is known. Offers that were waiting can be accepted again if they are still valid; cancelled ones cannot.
-- Running it when nothing is paused is harmless. If it fails, delivery stays paused: run the whole file again.
rollback;
begin;
set local lock_timeout='5s';
drop trigger if exists nutrition_offer_paused_v1 on app_private.nutrition_plan_offers_v1;
drop trigger if exists nutrition_offer_paused_v1 on app_private.nutrition_plan_offer_receipts_v1;
drop function if exists app_private.nutrition_offer_paused_v1();
commit;
-- Confirm: must return 0.
select count(*) as paused_tables from pg_catalog.pg_trigger where tgname='nutrition_offer_paused_v1';
