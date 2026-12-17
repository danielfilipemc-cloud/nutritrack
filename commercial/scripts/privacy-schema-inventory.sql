-- RN-03: read-only structural inventory. Run on a disposable LOCAL database,
-- after the exact selected manifest. Never use as an erasure script or RPC.
-- Returns schema metadata only: no subject identifier, record value or count.
-- FK reachability denotes dependency, NOT ownership, legal retention or deletion order.
with recursive relations as (
 select c.oid,n.nspname||'.'||c.relname as relation,c.relrowsecurity,c.relforcerowsecurity
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where n.nspname in ('public','app_private') and c.relkind in ('r','p')
), fk as (
 select c.oid,c.conrelid child,c.confrelid parent,c.conname,
 case c.confdeltype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT' when 'c' then 'CASCADE'
 when 'n' then 'SET NULL' when 'd' then 'SET DEFAULT' else 'UNKNOWN' end as delete_action,
 c.condeferrable,c.condeferred,c.conkey,
 pg_catalog.pg_get_constraintdef(c.oid,true) as definition,
 nc.nspname||'.'||rc.relname as child_name,
 np.nspname||'.'||rp.relname as parent_name
 from pg_catalog.pg_constraint c
 join pg_catalog.pg_class rc on rc.oid=c.conrelid join pg_catalog.pg_namespace nc on nc.oid=rc.relnamespace
 join pg_catalog.pg_class rp on rp.oid=c.confrelid join pg_catalog.pg_namespace np on np.oid=rp.relnamespace
 where c.contype='f'
), roots(kind,oid) as (
 values ('account'::text,pg_catalog.to_regclass('auth.users')::oid),('client'::text,pg_catalog.to_regclass('public.clients')::oid)
), reachable(kind,oid) as (
 select kind,oid from roots where oid is not null
 union
 select r.kind,f.child from reachable r join fk f on f.parent=r.oid
)
select r.relation,
 exists(select 1 from reachable q where q.kind='account' and q.oid=r.oid) as account_dependent,
 exists(select 1 from reachable q where q.kind='client' and q.oid=r.oid) as client_dependent,
 r.relrowsecurity as rls_enabled,r.relforcerowsecurity as rls_forced,
 pg_catalog.has_table_privilege('anon',r.oid,'SELECT,INSERT,UPDATE,DELETE') as anon_has_any_dml,
 pg_catalog.has_table_privilege('authenticated',r.oid,'SELECT') as authenticated_select,
 pg_catalog.has_table_privilege('authenticated',r.oid,'INSERT,UPDATE,DELETE') as authenticated_has_write,
 coalesce((select jsonb_agg(jsonb_build_object('name',a.attname,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),
 'nullable',not a.attnotnull,'hasOutgoingFk',exists(select 1 from fk f where f.child=r.oid and a.attnum=any(f.conkey)))
 order by a.attnum) from pg_catalog.pg_attribute a where a.attrelid=r.oid and a.attnum>0 and not a.attisdropped),'[]'::jsonb) as columns,
 coalesce((select jsonb_agg(a.attname order by a.attnum) from pg_catalog.pg_attribute a
 where a.attrelid=r.oid and a.attnum>0 and not a.attisdropped
 and (a.atttypid='uuid'::regtype or a.attname ~* '(user|actor|subject|author|owner|recipient|client|email|name|phone|by$)')),'[]'::jsonb) as identity_candidates,
 coalesce((select jsonb_agg(a.attname order by a.attnum) from pg_catalog.pg_attribute a
 where a.attrelid=r.oid and a.attnum>0 and not a.attisdropped
 and (a.atttypid in ('text'::regtype,'varchar'::regtype,'json'::regtype,'jsonb'::regtype,'bytea'::regtype) or a.attndims>0)),'[]'::jsonb) as content_candidates,
 coalesce((select jsonb_agg(jsonb_build_object('name',f.conname,'target',f.parent_name,'deleteAction',f.delete_action,
 'deferrable',f.condeferrable,'initiallyDeferred',f.condeferred,'definition',f.definition) order by f.conname)
 from fk f where f.child=r.oid),'[]'::jsonb) as outbound_fks,
 coalesce((select jsonb_agg(jsonb_build_object('name',f.conname,'source',f.child_name,'deleteAction',f.delete_action,
 'definition',f.definition) order by f.child_name,f.conname) from fk f where f.parent=r.oid),'[]'::jsonb) as inbound_fks,
 coalesce((select jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,'definition',pg_catalog.pg_get_triggerdef(t.oid,true)) order by t.tgname)
 from pg_catalog.pg_trigger t where t.tgrelid=r.oid and not t.tgisinternal),'[]'::jsonb) as triggers
from relations r order by r.relation;
