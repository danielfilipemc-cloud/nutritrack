'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createDataLifecyclePort,ownCategories,linkedCategories,type ErasurePreview,type ConsentHistory} from '../lib/privacy-data-lifecycle';
const purposes={progress_photos:'Fotografias de evolução',optional_notifications:'Notificações opcionais'} as const;
function usePrivateRead<T>(user:string,load:(signal:AbortSignal)=>Promise<T>){
 const [data,setData]=useState<T|null>(null),[status,setStatus]=useState<'idle'|'loading'|'ready'|'denied'>('idle');
 const current=useRef<AbortController|null>(null);
 const clear=useCallback(()=>{current.current?.abort();current.current=null;setData(null);setStatus('idle');},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange(()=>clear());
  const restore=(e:PageTransitionEvent)=>{if(e.persisted)clear();};
  window.addEventListener('focus',clear);document.addEventListener('visibilitychange',clear);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',clear);document.removeEventListener('visibilitychange',clear);window.removeEventListener('pageshow',restore);current.current?.abort();current.current=null;};
 },[clear,user]);
 async function read(){
  const sdk=db;if(!sdk)return;
  current.current?.abort();const ctl=new AbortController();current.current=ctl;const signal=ctl.signal;setData(null);setStatus('loading');
  try{
   const a=await nutritionRequest(signal,()=>sdk.auth.getUser());if(a.error||a.data.user?.id!==user)throw Error();
   const v=await load(signal),b=await nutritionRequest(signal,()=>sdk.auth.getUser());
   if(signal.aborted||current.current!==ctl||b.error||b.data.user?.id!==user||document.visibilityState!=='visible')throw Error();
   setData(v);setStatus('ready');
  }catch{if(!signal.aborted&&current.current===ctl)setStatus('denied');}
 }
 return {data,status,read,clear};
}
export function ErasurePreviewPanel({user,org,caseId,revision}:{user:string;org:string;caseId:string;revision:number}){
 const {data,status,read,clear}=usePrivateRead<ErasurePreview>(user,s=>{if(!db)throw Error();return createDataLifecyclePort(db,user).preview(org,caseId,revision,s);});
 return <section className="panel" aria-label="Inventário não destrutivo"><h4>Inventário não destrutivo</h4>
 <p>Consulta parcial de contagens no estabelecimento e neste pedido em análise. Não mostra conteúdos, não decide o que eliminar e não altera dados.</p>
 <button type="button" className="outline" disabled={status==='loading'} onClick={()=>void read()}>Simular inventário de eliminação</button>
 {status==='loading'&&<p role="status">A verificar âmbito e contagens…</p>}{status==='denied'&&<p role="alert">Inventário indisponível. Confirma a sessão, o pedido e a revisão atual.</p>}
 {data&&<><p>Gerado em {new Date(data.generatedAt).toLocaleString('pt-PT',{timeZone:'Europe/Lisbon'})}. Revisão do pedido: {data.caseRevision}.</p>
 <h5>Registos atribuídos à conta ou destinados à conta</h5><dl className="aura-lifecycle-counts">{Object.entries(ownCategories).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{data.own[k as keyof typeof ownCategories]}</dd></div>)}</dl>
 <h5>Candidatos ligados ao perfil conservado</h5><p>Estas contagens não demonstram que os registos pertencem à pessoa. Confirma a identidade e o histórico de vínculos antes de tomar decisões.</p><dl className="aura-lifecycle-counts">{Object.entries(linkedCategories).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{data.linkedCandidates[k as keyof typeof linkedCategories]}</dd></div>)}</dl>
 {data.staffMembership&&<p role="status">A conta também tem uma associação profissional neste estabelecimento. É necessário distinguir os dois papéis.</p>}
 <p>{data.legacyRetentionConfigured?'Existe configuração de retenção anterior, que não prova aprovação por categoria.':'Não foi encontrada configuração de retenção anterior neste estabelecimento.'}</p>
 <p><strong>Eliminação não autorizada.</strong> Faltam análise de históricos e autoria, dependências, dados externos, cópias de segurança, retenção legal e verificação humana. Zero significa apenas nenhum registo encontrado nesta consulta, não ausência de dados pessoais.</p>
 <button type="button" className="outline" onClick={clear}>Ocultar inventário</button></>}
 </section>;
}
export function ConsentHistoryPanel({user}:{user:string}){
 const [cursors,setCursors]=useState<(string|null)[]>([null]),after=cursors.at(-1)??null;
 return <ConsentHistoryPage key={user+':'+(after??'first')} user={user} after={after} previous={cursors.length>1?()=>setCursors(old=>old.slice(0,-1)):undefined} next={id=>setCursors(old=>[...old,id])}/>;
}
function ConsentHistoryPage({user,after,previous,next}:{user:string;after:string|null;previous?:()=>void;next:(id:string)=>void}){
 const {data,status,read,clear}=usePrivateRead<ConsentHistory>(user,s=>{if(!db)throw Error();return createDataLifecyclePort(db,user).consents(after,s);});
 return <section className="panel" aria-label="Histórico de consentimentos"><h2>Histórico de declarações de consentimento</h2><p>Registos anteriores efetuados pela tua conta. A versão indicada é a que foi registada na altura; este histórico não comprova o conteúdo apresentado, a validade jurídica ou uma autorização atual. Não cria consentimentos novos.</p>
 <button type="button" className="outline" disabled={status==='loading'} onClick={()=>void read()}>Consultar declarações</button>
 {status==='loading'&&<p role="status">A verificar conta e declarações…</p>}{status==='denied'&&<p role="alert">Histórico indisponível. Confirma a autenticação multifator recente.</p>}
 {data&&<>{!data.items.length?<p>Sem declarações nesta página.</p>:data.items.map(e=><article className="aura-business-row" key={e.id}><div><strong>{purposes[e.purpose]} — {e.accepted?'Aceitação registada':'Retirada registada'}</strong><p>Versão: {e.documentVersion} · {new Date(e.recordedAt).toLocaleString('pt-PT',{timeZone:'Europe/Lisbon'})}</p><small>Estabelecimento: {e.organizationId}</small></div></article>)}<p>Ordem por identificador, não por data. Consulta todas as páginas para o histórico conservado.</p>
 <button type="button" className="outline" disabled={!previous} onClick={previous}>Página anterior</button><button type="button" className="outline" disabled={!data.nextCursor} onClick={()=>{if(data.nextCursor)next(data.nextCursor);}}>Página seguinte</button><button type="button" className="outline" onClick={clear}>Ocultar histórico</button></>}
 {process.env.NEXT_PUBLIC_AURA_PROGRESS==='1'&&<p>Para gerir as autorizações efetivas de fotografias, utiliza <a href="/aluno/progresso/privacidade">Privacidade das fotografias</a>. A retirada de uma partilha não recupera cópias já exportadas.</p>}
 </section>;
}
