'use client';
import {useEffect,useState} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {readCheckinCounts,type CheckinCount} from '../lib/checkin-periodic';
import type {Professional360Page} from '../lib/professional-360';
export default function CheckinPortfolio({data,userId}:{data:Professional360Page;userId:string}){
 const [rows,setRows]=useState<CheckinCount[]|null>(null),[status,setStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal;setRows(null);setStatus('loading');
  void(async()=>{try{const client=db;if(!client)throw Error();
   const first=await nutritionRequest(signal,()=>client.auth.getUser());if(first.error||first.data.user?.id!==userId)throw Error();
   const v=await readCheckinCounts(client,data.organizationId,userId,data.items.map(x=>x.id),signal);
   const last=await nutritionRequest(signal,()=>client.auth.getUser());if(last.error||last.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setRows(v);setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('unavailable');}})();
  return()=>controller.abort();
 },[data,userId]);
 return <section className="panel" aria-label="Prioridades de check-in"><h2>Check-ins por acompanhar</h2><p>Indicadores dos alunos da página carregada, apenas dos teus próprios check-ins autorizados. Não incluem respostas nem notas.</p>
 {status==='loading'?<p role="status">A consultar prioridades…</p>:status==='unavailable'?<p>Indicadores de check-in indisponíveis.</p>:rows&&<>
  <p>{rows.length?rows.reduce((s,x)=>s+x.pendingReview,0)+' respostas por rever · '+rows.reduce((s,x)=>s+x.overdue,0)+' convites com prazo ultrapassado':'Sem alunos com autorização de check-in nesta página.'}</p>
  {rows.length>0&&<p>{rows.length} alunos com acesso confirmado; os restantes não são contabilizados.</p>}
  {rows.filter(x=>x.pendingReview>0||x.overdue>0).map(x=><article key={x.clientId}><h3>{data.items.find(r=>r.id===x.clientId)?.name}</h3><p>{x.pendingReview} por rever · {x.overdue} prazos ultrapassados</p><a className="outline link" href={'/alunos/'+encodeURIComponent(x.clientId)+'/checkins?org='+encodeURIComponent(data.organizationId)}>Abrir check-ins</a></article>)}
 </>}
 </section>;
}
