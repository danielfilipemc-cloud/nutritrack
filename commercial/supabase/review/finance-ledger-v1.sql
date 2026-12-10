-- REVIEW ONLY. Apply after business-management-v1 in disposable DB.
-- Operational records only: no invoice, collection, refund or gateway.
create table app_private.finance_obligations_v1(
 agreement_id uuid primary key references app_private.business_agreements_v1(id),
 amount_cents integer not null check(amount_cents between 1 and 9999999),
 due_on date not null,revision integer not null check(revision between 1 and 202),
 voided boolean not null default false,created_at timestamptz not null default statement_timestamp()
);
create table app_private.finance_entries_v1(
 id uuid primary key,agreement_id uuid not null references app_private.finance_obligations_v1(agreement_id),
 seq integer not null check(seq between 2 and 202),
 kind text not null check(kind in ('receipt','reverse','void')),
 amount_cents integer not null,received_on date,method text,
 reverses uuid references app_private.finance_entries_v1(id),
 reason text,actor_id uuid not null references auth.users(id),recorded_at timestamptz not null default statement_timestamp(),
 unique(agreement_id,seq),
 check((kind='receipt' and amount_cents>0 and received_on is not null and method in ('cash','transfer','mbway','card','other') and reverses is null and reason is null)
 or (kind='reverse' and amount_cents<0 and received_on is null and method is null and reverses is not null and reason is not null and length(reason) between 2 and 240)
 or (kind='void' and amount_cents=0 and received_on is null and method is null and reverses is null and reason is not null and length(reason) between 2 and 240))
);
create unique index finance_reverse_once_v1 on app_private.finance_entries_v1(reverses) where reverses is not null;
create table app_private.finance_receipts_v1(
 request_id uuid primary key,agreement_id uuid not null references app_private.finance_obligations_v1(agreement_id),
 actor_id uuid not null references auth.users(id),digest text not null,revision integer not null,created_at timestamptz not null default statement_timestamp()
);
alter table app_private.finance_obligations_v1 enable row level security;
alter table app_private.finance_entries_v1 enable row level security;
alter table app_private.finance_receipts_v1 enable row level security;
revoke all on app_private.finance_obligations_v1,app_private.finance_entries_v1,app_private.finance_receipts_v1 from public,anon,authenticated;
create function app_private.finance_net_v1(aid uuid) returns bigint language sql stable security invoker set search_path='' as $f$
 select coalesce(sum(e.amount_cents),0) from app_private.finance_entries_v1 e where e.agreement_id=aid;
$f$;
create function app_private.finance_read_v1(o uuid,u uuid,search_text text,client uuid,after_client uuid,agreement uuid)
returns jsonb language plpgsql security definer set search_path='' as $f$
declare base jsonb;items jsonb;entries jsonb;summary jsonb;today date:=app_private.business_today();
begin
 base:=app_private.business_read_v1(o,u,search_text,client,after_client);
 if agreement is not null and (client is null or not exists(select 1 from app_private.business_agreements_v1 a where a.id=agreement and a.organization_id=o and a.client_id=client)) then raise exception using errcode='42501',message='Finance agreement unavailable';end if;
 select coalesce(jsonb_agg(jsonb_build_object('agreementId',f.agreement_id,'amountCents',f.amount_cents,'dueOn',f.due_on,'revision',f.revision,'voided',f.voided,'receivedCents',app_private.finance_net_v1(f.agreement_id)) order by f.agreement_id),'[]'::jsonb) into items
 from app_private.finance_obligations_v1 f join app_private.business_agreements_v1 a on a.id=f.agreement_id where a.organization_id=o and a.client_id=client;
 select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'seq',e.seq,'kind',e.kind,'amountCents',e.amount_cents,'receivedOn',e.received_on,'method',e.method,'reverses',e.reverses,'reason',e.reason,'recordedAt',e.recorded_at) order by e.seq),'[]'::jsonb) into entries
 from app_private.finance_entries_v1 e where e.agreement_id=agreement;
 select jsonb_build_object('assessedCents',coalesce(sum(q.amount_cents) filter(where not q.voided),0),
 'receivedCents',coalesce(sum(q.net),0),'outstandingCents',coalesce(sum(q.amount_cents-q.net) filter(where not q.voided),0),
 'overdueCents',coalesce(sum(q.amount_cents-q.net) filter(where not q.voided and q.due_on<today),0),
 'unassessed', (select count(*) from app_private.business_agreements_v1 a where a.organization_id=o and not a.cancelled and a.price_cents>0 and not exists(select 1 from app_private.finance_obligations_v1 f where f.agreement_id=a.id)))
 into summary from (select f.amount_cents,f.voided,f.due_on,app_private.finance_net_v1(f.agreement_id) net from app_private.finance_obligations_v1 f join app_private.business_agreements_v1 a on a.id=f.agreement_id where a.organization_id=o) q;
 perform app_private.business_manager_v1(o,u,false);
 return jsonb_build_object('business',base,'obligations',items,'selectedAgreement',agreement,'entries',entries,'summary',summary);
end;$f$;
create function app_private.finance_action_v1(o uuid,u uuid,aid uuid,rid uuid,op text,expected integer,b jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $f$
declare a uuid;v app_private.business_agreements_v1%rowtype;f app_private.finance_obligations_v1%rowtype;r app_private.finance_receipts_v1%rowtype;e app_private.finance_entries_v1%rowtype;
 fp text;today date:=app_private.business_today();d date;amount integer;net bigint;target uuid;why text;rev integer;
begin
 perform 1 from public.organizations where id=o for update;
 a:=app_private.business_manager_v1(o,u,true);
 if aid is null or rid is null or rid='00000000-0000-0000-0000-000000000000'::uuid or expected is null or expected not between 0 and 201 or op is null or op not in ('open','receipt','reverse','void') or b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>2048 then raise exception using errcode='22023',message='Invalid finance command';end if;
 select * into v from app_private.business_agreements_v1 where id=aid and organization_id=o;
 if not found then raise exception using errcode='42501',message='Finance agreement unavailable';end if;
 perform pg_advisory_xact_lock(hashtextextended('finance:'||rid::text,0));
 fp:=encode(sha256(convert_to(jsonb_build_array(o,a,aid,op,expected,b)::text,'UTF8')),'hex');
 select * into r from app_private.finance_receipts_v1 where request_id=rid;
 if found then
 if r.actor_id<>a or r.agreement_id<>aid or r.digest<>fp then raise exception using errcode='PT409',message='Request conflict';end if;
 return jsonb_build_object('agreementId',aid,'requestId',rid,'revision',r.revision,'replayed',true);
 end if;
 select * into f from app_private.finance_obligations_v1 where agreement_id=aid;
 if coalesce(f.revision,0)<>expected then raise exception using errcode='PT409',message='Finance revision conflict';end if;
 if op='open' then
 if f.agreement_id is not null or v.cancelled or v.price_cents<=0 or not b ? 'dueOn' or b-'dueOn'<>'{}'::jsonb or coalesce(b->>'dueOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception using errcode='22023',message='Invalid obligation';end if;
 d:=(b->>'dueOn')::date;
 if d<'2000-01-01'::date or d>today+366 then raise exception using errcode='22023',message='Invalid due date';end if;
 insert into app_private.finance_obligations_v1(agreement_id,amount_cents,due_on,revision) values(aid,v.price_cents,d,1);
 rev:=1;
 else
 if f.agreement_id is null or f.voided then raise exception using errcode='PT409',message='Obligation unavailable';end if;
 net:=app_private.finance_net_v1(aid);rev:=f.revision+1;
 if op='receipt' then
 if not b ?& array['amountCents','receivedOn','method'] or b-array['amountCents','receivedOn','method']<>'{}'::jsonb or jsonb_typeof(b->'amountCents') is distinct from 'number' or (b->>'amountCents') !~ '^[0-9]{1,7}$' or coalesce(b->>'receivedOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(b->>'method','') not in ('cash','transfer','mbway','card','other') then raise exception using errcode='22023',message='Invalid receipt';end if;
 amount:=(b->>'amountCents')::integer;d:=(b->>'receivedOn')::date;
 if amount<=0 or amount>f.amount_cents-net or d<'2000-01-01'::date or d>today then raise exception using errcode='22023',message='Invalid amount or date';end if;
 if (select count(*) from app_private.finance_entries_v1 x where x.agreement_id=aid and x.kind='receipt')>=100 then raise exception using errcode='54000',message='Receipt limit';end if;
 insert into app_private.finance_entries_v1(id,agreement_id,seq,kind,amount_cents,received_on,method,actor_id) values(rid,aid,rev,'receipt',amount,d,b->>'method',a);
 elsif op='reverse' then
 if not b ?& array['entryId','reason'] or b-array['entryId','reason']<>'{}'::jsonb or jsonb_typeof(b->'reason') is distinct from 'string' then raise exception using errcode='22023',message='Invalid correction';end if;
 why:=b->>'reason';target:=(b->>'entryId')::uuid;
 if length(why) not between 2 and 240 or btrim(why)<>why or why ~ '[[:cntrl:]]' then raise exception using errcode='22023',message='Invalid reason';end if;
 select * into e from app_private.finance_entries_v1 where id=target and agreement_id=aid and kind='receipt';
 if not found or exists(select 1 from app_private.finance_entries_v1 x where x.reverses=target) or net<e.amount_cents then raise exception using errcode='PT409',message='Receipt already corrected or unavailable';end if;
 insert into app_private.finance_entries_v1(id,agreement_id,seq,kind,amount_cents,reverses,reason,actor_id) values(rid,aid,rev,'reverse',-e.amount_cents,target,why,a);
 else
 if not b ? 'reason' or b-'reason'<>'{}'::jsonb or jsonb_typeof(b->'reason') is distinct from 'string' or net<>0 then raise exception using errcode='22023',message='Void requires zero net receipts';end if;
 why:=b->>'reason';if length(why) not between 2 and 240 or btrim(why)<>why or why ~ '[[:cntrl:]]' then raise exception using errcode='22023',message='Invalid reason';end if;
 insert into app_private.finance_entries_v1(id,agreement_id,seq,kind,amount_cents,reason,actor_id) values(rid,aid,rev,'void',0,why,a);
 end if;
 update app_private.finance_obligations_v1 set revision=rev,voided=(op='void') where agreement_id=aid;
 end if;
 perform app_private.business_manager_v1(o,u,true);
 insert into app_private.finance_receipts_v1(request_id,agreement_id,actor_id,digest,revision) values(rid,aid,a,fp,rev);
 return jsonb_build_object('agreementId',aid,'requestId',rid,'revision',rev,'replayed',false);
end;$f$;
create function public.aura_finance_read_v1(o uuid,u uuid,search_text text,client uuid,after_client uuid,agreement uuid) returns jsonb language sql security invoker set search_path='' as $f$select app_private.finance_read_v1(o,u,search_text,client,after_client,agreement);$f$;
create function public.aura_finance_action_v1(o uuid,u uuid,aid uuid,rid uuid,op text,expected integer,b jsonb) returns jsonb language sql security invoker set search_path='' as $f$select app_private.finance_action_v1(o,u,aid,rid,op,expected,b);$f$;
revoke all on function app_private.finance_net_v1(uuid),app_private.finance_read_v1(uuid,uuid,text,uuid,uuid,uuid),public.aura_finance_read_v1(uuid,uuid,text,uuid,uuid,uuid),app_private.finance_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb),public.aura_finance_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function app_private.finance_read_v1(uuid,uuid,text,uuid,uuid,uuid),public.aura_finance_read_v1(uuid,uuid,text,uuid,uuid,uuid),app_private.finance_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb),public.aura_finance_action_v1(uuid,uuid,uuid,uuid,text,integer,jsonb) to authenticated;
