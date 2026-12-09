-- REVIEW ONLY: disposable database after student-training-recovery-rpc-v1.
-- Single bounded request; no additional table grants or production activation.
create function app_private.student_nutrition_range_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_end date,p_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare d date;page jsonb;result jsonb:='[]'::jsonb;bytes bigint:=0;
begin
 perform app_private.student_module_actor_v1(p_org,p_client,p_expected_user,false);
 if p_days is null or p_days not in (7,30,90) or p_end is null or p_end>app_private.business_today() or p_end-(p_days-1)<date '2000-01-01' then
 raise exception using errcode='22023',message='Invalid range';end if;
 for i in reverse p_days-1..0 loop
  d:=p_end-i;
  page:=app_private.student_nutrition_diary(p_org,p_client,d,null);
  bytes:=bytes+octet_length(page::text)+64;
  if bytes>2097152 then raise exception using errcode='54000',message='Range exceeds review limit';end if;
  result:=result||jsonb_build_array(jsonb_build_object('day',d,'page',page));
 end loop;
 return result;
end;$fn$;
create function app_private.student_published_assessments_v1(p_org uuid,p_client uuid,p_expected_user uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare result jsonb;
begin
 perform app_private.student_module_actor_v1(p_org,p_client,p_expected_user,false);
 select coalesce(jsonb_agg(to_jsonb(a) order by a.assessed_on desc,a.id desc),'[]'::jsonb) into result
 from app_private.student_assessments(p_org,p_client,0) a;
 return result;
end;$fn$;
create function public.aura_student_nutrition_range_v1(p_org uuid,p_client uuid,p_expected_user uuid,p_end date,p_days integer)
returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_nutrition_range_v1(p_org,p_client,p_expected_user,p_end,p_days);$fn$;
create function public.aura_student_published_assessments_v1(p_org uuid,p_client uuid,p_expected_user uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$select app_private.student_published_assessments_v1(p_org,p_client,p_expected_user);$fn$;
revoke all on function app_private.student_nutrition_range_v1(uuid,uuid,uuid,date,integer),public.aura_student_nutrition_range_v1(uuid,uuid,uuid,date,integer),app_private.student_published_assessments_v1(uuid,uuid,uuid),public.aura_student_published_assessments_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.student_nutrition_range_v1(uuid,uuid,uuid,date,integer),public.aura_student_nutrition_range_v1(uuid,uuid,uuid,date,integer),app_private.student_published_assessments_v1(uuid,uuid,uuid),public.aura_student_published_assessments_v1(uuid,uuid,uuid) to authenticated;
