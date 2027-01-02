/** Read-only description of the application schemas, by category, used to recognise a database before and after
 * the delivery package. Compares structure and the rights of anonymous and signed-in users; never reads records.
 * Run it with search_path set to pg_catalog: names in definitions depend on it. */
export const fingerprintCategories=['relations','columns','constraints','indexes','policies','triggers','rules','types','functions','rights'] as const;
const lines:Record<typeof fingerprintCategories[number],string>={
 relations:"select concat_ws('|',o.name,o.relkind,o.relrowsecurity,o.relforcerowsecurity) from objects o where o.relkind in ('r','p','v','m','S','f')",
 columns:"select concat_ws('|',o.name,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,coalesce(pg_get_expr(d.adbin,d.adrelid),'')) from objects o join pg_attribute a on a.attrelid=o.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where o.relkind in ('r','p','v','m')",
 constraints:"select concat_ws('|',o.name,c.conname,c.convalidated,pg_get_constraintdef(c.oid)) from objects o join pg_constraint c on c.conrelid=o.oid where c.contype<>'n'",
 indexes:"select concat_ws('|',o.name,i.indisvalid,pg_get_indexdef(i.indexrelid)) from objects o join pg_index i on i.indrelid=o.oid",
 policies:"select concat_ws('|',o.name,p.polname,p.polcmd,p.polpermissive,(select string_agg(case when r=0 then 'public' else pg_get_userbyid(r)::text end,',' order by r) from unnest(p.polroles) r),coalesce(pg_get_expr(p.polqual,p.polrelid),''),coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'')) from objects o join pg_policy p on p.polrelid=o.oid",
 triggers:"select concat_ws('|',o.name,t.tgenabled,pg_get_triggerdef(t.oid)) from objects o join pg_trigger t on t.tgrelid=o.oid and not t.tgisinternal",
 rules:"select concat_ws('|',o.name,r.rulename,r.ev_enabled,pg_get_ruledef(r.oid)) from objects o join pg_rewrite r on r.ev_class=o.oid where o.relkind in ('r','p')",
 types:"select concat_ws('|',n.nspname,t.typname,t.typtype) from pg_type t join pg_namespace n on n.oid=t.typnamespace where n.nspname in ('public','app_private') and t.typtype in ('e','d','r','m') and not exists(select 1 from outside x where x.classid='pg_type'::regclass and x.objid=t.oid)",
 functions:"select concat_ws('|',f.name,pg_get_function_arguments(f.oid),pg_get_function_result(f.oid),f.prokind,f.prosecdef,f.provolatile,f.proisstrict,l.lanname,coalesce(array_to_string(f.proconfig,','),''),encode(sha256(convert_to(replace(f.prosrc,E'\\r',''),'UTF8')),'hex')) from routines f join pg_language l on l.oid=f.prolang",
 rights:`select concat_ws('|',r.role,o.name,p.privilege) from roles r cross join objects o cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(privilege) where o.relkind in ('r','p','v','m') and has_table_privilege(r.role,o.oid,p.privilege)
  union all select concat_ws('|',r.role,o.name,a.attname,p.privilege) from roles r cross join objects o join pg_attribute a on a.attrelid=o.oid and a.attnum>0 and not a.attisdropped cross join unnest(array['SELECT','INSERT','UPDATE','REFERENCES']) p(privilege) where o.relkind in ('r','p','v','m') and has_column_privilege(r.role,o.oid,a.attnum,p.privilege) and not has_table_privilege(r.role,o.oid,p.privilege)
  union all select concat_ws('|',r.role,f.name,'EXECUTE') from roles r cross join routines f where has_function_privilege(r.role,f.oid,'EXECUTE')
  union all select concat_ws('|',r.role,n.nspname,p.privilege) from roles r cross join pg_namespace n cross join unnest(array['USAGE','CREATE']) p(privilege) where n.nspname in ('public','app_private') and has_schema_privilege(r.role,n.oid,p.privilege)`,
};
const inputs=`with outside as (select classid,objid from pg_depend where deptype='e'),
 objects as (select c.oid,c.relkind,c.relrowsecurity,c.relforcerowsecurity,n.nspname||'.'||c.relname as name from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','app_private') and not (n.nspname='app_private' and c.relname='aura_delivery_installation') and not exists(select 1 from outside x where x.classid='pg_class'::regclass and x.objid=c.oid)),
 routines as (select p.*,n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' as name from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app_private') and not exists(select 1 from outside x where x.classid='pg_proc'::regclass and x.objid=p.oid)),
 roles as (select unnest(array['anon','authenticated']) as role)`;
/** One JSON object: category to SHA-256 of its sorted lines. */
export const fingerprintQuery=`${inputs}\n select jsonb_build_object(${fingerprintCategories.map(k=>`'${k}',(select encode(sha256(convert_to(coalesce(string_agg(line,E'\\n' order by line collate "C"),''),'UTF8')),'hex') from (${lines[k]}) x(line))`).join(',\n ')})`;
/** The same lines in clear, to explain a difference during a review. */
export const fingerprintLines=(k:typeof fingerprintCategories[number])=>`${inputs} select line from (${lines[k]}) x(line) order by line collate "C"`;
