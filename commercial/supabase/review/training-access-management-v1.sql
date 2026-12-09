-- REVIEW ONLY. Apply to disposable test database after professional-training-rpc-v1.
-- Existing general client assignments are reused, never granted implicitly.
create function app_private.training_access_manager_v1(p_org uuid,p_expected_user uuid,p_write boolean)
returns uuid language plpgsql security invoker set search_path='' as $fn$
declare actor uuid:=auth.uid();claims jsonb:=coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb;
begin
 if actor is null or actor is distinct from p_expected_user or p_write is null
 or not exists(select 1 from public.organization_members m where m.organization_id=p_org and m.user_id=actor and (m.role='owner' or (not p_write and m.role='admin')))
 or not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$'
 then raise exception using errcode='42501',message='Training access management denied';end if;
 if (claims->>'exp')::bigint<=extract(epoch from statement_timestamp()) then raise exception using errcode='42501',message='Training access management denied';end if;
 perform app_private.require_aal2_session();
 return actor;
end;$fn$;
create function app_private.training_access_mode_v1(p_org uuid,p_staff uuid)
returns text language sql stable security invoker set search_path='' as $fn$
 select coalesce((select case when can_write then 'write' else 'read' end from app_private.training_capabilities_v1 where organization_id=p_org and user_id=p_staff),'none');
$fn$;
create function app_private.training_access_read_v1(p_org uuid,p_expected_user uuid,p_staff uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=app_private.training_access_manager_v1(p_org,p_expected_user,false);owner boolean;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_staff) then raise exception using errcode='42501',message='Professional unavailable';end if;
 select role='owner' into owner from public.organization_members where organization_id=p_org and user_id=actor;
 return jsonb_build_object('organizationId',p_org,'staffId',p_staff,'mode',app_private.training_access_mode_v1(p_org,p_staff),'canManage',owner);
end;$fn$;
create function app_private.training_access_save_v1(p_org uuid,p_expected_user uuid,p_staff uuid,p_expected text,p_mode text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $fn$
declare actor uuid;old_mode text;
begin
 perform 1 from public.organizations where id=p_org for update;
 actor:=app_private.training_access_manager_v1(p_org,p_expected_user,true);
 if p_expected is null or p_expected not in ('none','read','write') or p_mode is null or p_mode not in ('none','read','write') then raise exception using errcode='22023',message='Invalid capability mode';end if;
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=p_staff) then raise exception using errcode='42501',message='Professional unavailable';end if;
 old_mode:=app_private.training_access_mode_v1(p_org,p_staff);
 if old_mode is distinct from p_expected then raise exception using errcode='PT409',message='Capability changed; reload';end if;
 if old_mode<>p_mode then
  if p_mode='none' then delete from app_private.training_capabilities_v1 where organization_id=p_org and user_id=p_staff;
  else insert into app_private.training_capabilities_v1(organization_id,user_id,can_write) values(p_org,p_staff,p_mode='write')
   on conflict(organization_id,user_id) do update set can_write=excluded.can_write;
  end if;
  insert into app_private.foundation_events(organization_id,actor_id,subject_id,action) values(p_org,actor,p_staff,'training_capability:'||old_mode||':'||p_mode);
 end if;
 perform app_private.training_access_manager_v1(p_org,p_expected_user,true);
 return jsonb_build_object('organizationId',p_org,'staffId',p_staff,'mode',p_mode,'canManage',true);
end;$fn$;
create function public.aura_training_access_read_v1(p_org uuid,p_expected_user uuid,p_staff uuid) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.training_access_read_v1(p_org,p_expected_user,p_staff);$fn$;
create function public.aura_training_access_save_v1(p_org uuid,p_expected_user uuid,p_staff uuid,p_expected text,p_mode text) returns jsonb language sql security invoker set search_path='' as $fn$select app_private.training_access_save_v1(p_org,p_expected_user,p_staff,p_expected,p_mode);$fn$;
revoke all on function app_private.training_access_manager_v1(uuid,uuid,boolean),app_private.training_access_mode_v1(uuid,uuid),app_private.training_access_read_v1(uuid,uuid,uuid),app_private.training_access_save_v1(uuid,uuid,uuid,text,text),public.aura_training_access_read_v1(uuid,uuid,uuid),public.aura_training_access_save_v1(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function app_private.training_access_read_v1(uuid,uuid,uuid),app_private.training_access_save_v1(uuid,uuid,uuid,text,text),public.aura_training_access_read_v1(uuid,uuid,uuid),public.aura_training_access_save_v1(uuid,uuid,uuid,text,text) to authenticated;
