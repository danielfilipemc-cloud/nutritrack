'use client';
import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {db} from '../lib/supabase';
import {nutritionRequest} from '../lib/nutrition-request';
import {createProgressPort,normalizeProgressPhoto,decodeProgressJpeg,photoPoses,type Pose,type PhotoMeta,type ProgressAudience,type ProgressCommand} from '../lib/progress-private';
import {businessToday} from '../lib/care';
import {useDraftNavigation} from '../lib/use-draft-navigation';
import type {TrainingScope} from '../lib/training-contract';
type Guard={dirty:boolean;pending:boolean};
type Props={scope:TrainingScope|null;userId:string;audience:ProgressAudience;enabled:boolean;onGuardChange?:(g:Guard)=>void};
type List=Awaited<ReturnType<ReturnType<typeof createProgressPort>['list']>>;
type Preview=Awaited<ReturnType<typeof normalizeProgressPhoto>>;
export default function ProgressWorkspace(p:Props){return <ScopedProgress key={JSON.stringify([p.scope,p.userId,p.audience])} {...p}/>;}
function Photo({meta,load,enabled,exportable}:{meta:PhotoMeta;load:(m:PhotoMeta,s:AbortSignal)=>Promise<Uint8Array<ArrayBuffer>>;enabled:boolean;exportable?:boolean}){
 const [url,setUrl]=useState(''),[error,setError]=useState(false);
 useEffect(()=>{
  let objectUrl='';const ctl=new AbortController();setUrl('');setError(false);
  if(enabled)void load(meta,ctl.signal).then(bytes=>{if(ctl.signal.aborted)return;objectUrl=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));setUrl(objectUrl);}).catch(()=>{if(!ctl.signal.aborted)setError(true);});
  return()=>{ctl.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[meta.id,meta.revision,meta.bytes,load,enabled]);
 if(!enabled)return null;
 return <figure className="aura-progress-photo">{url?<img src={url} alt={'Fotografia de '+photoPoses[meta.pose]+' de '+meta.day}/>:<p>{error?'Fotografia indisponível.':'A consultar fotografia…'}</p>}<figcaption>{meta.day} · {photoPoses[meta.pose]}</figcaption>{url&&exportable&&<a className="outline link" download={'aura-'+meta.day+'-'+meta.pose+'.jpg'} href={url}>Guardar cópia</a>}</figure>;
}
function ScopedProgress({scope,userId,audience,enabled,onGuardChange}:Props){
 const port=useMemo(()=>db?createProgressPort(db,scope,userId,audience):null,[scope?.organizationId,scope?.clientId,userId,audience]);
 const [list,setList]=useState<List|null>(null),[status,setStatus]=useState<'loading'|'ready'|'denied'>('loading'),[revision,setRevision]=useState(0),[first,setFirst]=useState(''),[second,setSecond]=useState('');
 const [day,setDay]=useState(businessToday),[pose,setPose]=useState<Pose>('front'),[adult,setAdult]=useState(false),[preview,setPreview]=useState<Preview|null>(null),[previewUrl,setPreviewUrl]=useState(''),[recipient,setRecipient]=useState('');
 const [processing,setProcessing]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
 const pending=useRef<ProgressCommand|null>(null),writing=useRef(false),read=useRef<AbortController|null>(null),write=useRef<AbortController|null>(null),normalize=useRef<AbortController|null>(null),epoch=useRef(0),notify=useRef(onGuardChange);notify.current=onGuardChange;
 const guard=useRef<Guard>({dirty:false,pending:false});guard.current={dirty:preview!==null,pending:busy||uncertain||processing};
 useDraftNavigation(()=>guard.current,()=>setNotice('Confirma primeiro a operação pendente.'));
 useEffect(()=>{notify.current?.(guard.current);},[preview,busy,uncertain,processing]);
 useEffect(()=>()=>{read.current?.abort();write.current?.abort();normalize.current?.abort();epoch.current++;notify.current?.({dirty:false,pending:false});},[]);
 useEffect(()=>{if(!preview||!enabled){setPreviewUrl('');return;}const url=URL.createObjectURL(new Blob([decodeProgressJpeg(preview.jpeg)],{type:'image/jpeg'}));setPreviewUrl(url);return()=>URL.revokeObjectURL(url);},[preview,enabled]);
 const refresh=useCallback(()=>{read.current?.abort();setList(null);setStatus('loading');setRevision(n=>n+1);},[]);
 const clearLocal=useCallback(()=>{normalize.current?.abort();setProcessing(false);setPreview(null);setPreviewUrl('');setAdult(false);setRecipient('');setFirst('');setSecond('');},[]);
 useEffect(()=>{
  if(!db)return;
  const sub=db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||session?.user.id&&session.user.id!==userId){epoch.current++;write.current?.abort();pending.current=null;writing.current=false;setBusy(false);setUncertain(false);clearLocal();}refresh();});
  const focus=()=>refresh(),visible=()=>{if(document.visibilityState==='visible')refresh();},restore=(e:PageTransitionEvent)=>{if(e.persisted)refresh();};
  window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',restore);
  return()=>{sub.data.subscription.unsubscribe();window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',restore);};
 },[refresh,clearLocal,userId]);
 useEffect(()=>{
  const ctl=new AbortController();read.current=ctl;const signal=ctl.signal;setList(null);setStatus('loading');
  if(!enabled)return()=>ctl.abort();
  void(async()=>{try{const client=db;if(!client||!port)throw Error();
   const a=await nutritionRequest(signal,()=>client.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   const v=await port.list(signal),b=await nutritionRequest(signal,()=>client.auth.getUser());if(b.error||b.data.user?.id!==userId)throw Error();
   if(!signal.aborted){setList(v);setFirst(old=>v.items.some(x=>x.id===old)?old:'');setSecond(old=>v.items.some(x=>x.id===old)?old:'');setRecipient(old=>v.contacts.some(x=>x.id===old)?old:'');setStatus('ready');}
  }catch{if(!signal.aborted)setStatus('denied');}})();
  return()=>ctl.abort();
 },[port,userId,enabled,revision]);
 const load=useCallback(async(meta:PhotoMeta,signal:AbortSignal)=>{
  if(!db||!port||!enabled)throw Error();const client=db,a=await nutritionRequest(signal,()=>client.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
  const bytes=await port.read(meta,signal),b=await nutritionRequest(signal,()=>client.auth.getUser());if(b.error||b.data.user?.id!==userId||signal.aborted)throw Error();return bytes;
 },[port,userId,enabled]);
 const blocked=busy||uncertain||processing||status!=='ready';
 async function chooseFile(file:File|undefined){
  if(blocked||!adult||!file)return;normalize.current?.abort();const ctl=new AbortController();normalize.current=ctl;setPreview(null);setProcessing(true);setNotice('');
  try{const p=await normalizeProgressPhoto(file,ctl.signal);if(!ctl.signal.aborted)setPreview(p);}
  catch{if(!ctl.signal.aborted)setNotice('Imagem não aceite. Escolhe JPEG, PNG ou WebP até 8 MiB, que possa ser comprimida.');}
  finally{if(!ctl.signal.aborted)setProcessing(false);}
 }
 async function transmit(command:ProgressCommand){
  if(!port||!enabled||writing.current)return;writing.current=true;pending.current=command;guard.current.pending=true;notify.current?.(guard.current);setBusy(true);setNotice('');
  const ctl=new AbortController();write.current=ctl;const generation=epoch.current;
  try{const client=db;if(!client)throw Error();const a=await nutritionRequest(ctl.signal,()=>client.auth.getUser());if(a.error||a.data.user?.id!==userId)throw Error();
   await port.action(command,ctl.signal);if(ctl.signal.aborted||generation!==epoch.current)return;
   pending.current=null;setUncertain(false);setPreview(null);setAdult(false);setRecipient('');setNotice(command.op==='delete'?'Fotografia eliminada da área ativa.':'Operação confirmada.');refresh();
  }catch{if(generation!==epoch.current)return;setUncertain(true);setNotice('Resultado por confirmar. Consulta o estado ou repete o mesmo pedido.');refresh();}
  finally{if(generation===epoch.current){writing.current=false;setBusy(false);}}
 }
 function create(e:FormEvent){e.preventDefault();if(blocked||audience!=='student'||!list||!preview||!adult||day>list.day||day<'2000-01-01')return;
  if(window.confirm('Guardar esta fotografia comprimida, inicialmente privada?'))void transmit({id:crypto.randomUUID(),requestId:crypto.randomUUID(),expected:0,op:'create',body:{day,pose,jpeg:preview.jpeg,adultConfirmed:true}});
 }
 function change(meta:PhotoMeta,op:'share'|'withdraw'|'delete'){
  if(blocked||audience==='staff'||op==='share'&&(audience!=='student'||!list?.contacts.some(x=>x.id===recipient)))return;
  if(window.confirm(op==='share'?'Autorizar apenas o profissional selecionado a consultar esta fotografia?':op==='withdraw'?'Retirar a partilha desta fotografia?':'Eliminar definitivamente esta fotografia da área ativa?'))void transmit({id:meta.id,requestId:crypto.randomUUID(),expected:meta.revision,op,body:op==='share'?{threadId:recipient}:{}});
 }
 if(!enabled)return null;
 const a=list?.items.find(x=>x.id===first),b=list?.items.find(x=>x.id===second);
 return <section className="panel aura-progress" aria-label="Fotografias de progresso"><header><span className="eyebrow">AURA PROGRESS</span><h2>{audience==='staff'?'Fotografias partilhadas':audience==='privacy'?'Gerir fotografias privadas':'Evolução visual privada'}</h2><p>Registos voluntários, sem classificação do corpo, inferência de saúde ou comparação automática. Só fotografias próprias, de adulto e com roupa; nunca imagens íntimas ou de terceiros.</p></header>
 <button type="button" className="outline" disabled={busy} onClick={refresh}>Atualizar fotografias</button><p role="status">{notice}</p>
 {uncertain&&<div role="alert"><p>Pedido por confirmar. Não inicies uma nova operação.</p><button disabled={busy} onClick={()=>{if(pending.current&&window.confirm('Repetir exclusivamente o mesmo pedido?'))void transmit(pending.current);}}>Repetir pedido exato</button>{status==='ready'&&<button type="button" className="outline" onClick={()=>{if(window.confirm('Abandonar o pedido sem assumir que falhou?')){pending.current=null;setUncertain(false);setPreview(null);}}}>Abandonar após consulta</button>}</div>}
 {status==='loading'?<p>A verificar sessão e fotografias…</p>:status==='denied'?<p role="alert">Fotografias indisponíveis. É necessário MFA recente e autorização.</p>:list&&<>
 {audience==='student'&&<><p>Até 12 fotografias por conta, 150 KiB cada. A capacidade global do piloto pode impedir novas gravações.</p><a className="outline link" href="/aluno/progresso/privacidade">Gerir todas as minhas fotografias</a>
 <form onSubmit={create}><h3>Adicionar fotografia privada</h3><label><input type="checkbox" checked={adult} disabled={blocked} onChange={e=>{setAdult(e.target.checked);if(!e.target.checked)setPreview(null);}}/> Confirmo ter 18 ou mais anos e que esta fotografia é minha, com roupa e sem outras pessoas.</label>
 <label>Data da fotografia<input type="date" required min="2000-01-01" max={list.day} value={day} disabled={blocked} onChange={e=>setDay(e.target.value)}/></label>
 <label>Posição<select aria-label="Posição" value={pose} disabled={blocked} onChange={e=>setPose(e.target.value as Pose)}>{Object.entries(photoPoses).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label>
 <label>Selecionar fotografia<input type="file" accept="image/jpeg,image/png,image/webp" disabled={blocked||!adult} onChange={e=>{const f=e.target.files?.[0];e.target.value='';void chooseFile(f);}}/></label>
 {processing&&<p>A preparar a imagem no dispositivo…</p>}{preview&&previewUrl&&<figure className="aura-progress-photo"><img src={previewUrl} alt="Pré-visualização privada"/><figcaption>{preview.width} × {preview.height} · {Math.ceil(preview.bytes/1024)} KiB. O ficheiro original não é enviado.</figcaption></figure>}
 <div className="aura-quick-actions"><button disabled={blocked||!preview||!adult}>Guardar fotografia privada</button>{preview&&<button type="button" className="outline" disabled={blocked} onClick={()=>setPreview(null)}>Descartar pré-visualização</button>}</div></form></>}
 {!list.items.length?<p>Sem fotografias disponíveis.</p>:<>
 <p>{list.items.length} fotografias disponíveis. Seleciona até duas para consultar lado a lado; as restantes não são carregadas.</p>
 <div className="aura-progress-selectors"><label>Primeira fotografia<select aria-label="Primeira fotografia" value={first} disabled={busy||uncertain} onChange={e=>{setFirst(e.target.value);if(e.target.value===second)setSecond('');setRecipient('');}}><option value="">Escolher</option>{list.items.map(m=><option key={m.id} value={m.id}>{m.day} · {photoPoses[m.pose]} · {m.id.slice(-6)}</option>)}</select></label>
 <label>Segunda fotografia<select aria-label="Segunda fotografia" value={second} disabled={busy||uncertain} onChange={e=>setSecond(e.target.value)}><option value="">Escolher</option>{list.items.filter(m=>m.id!==first).map(m=><option key={m.id} value={m.id}>{m.day} · {photoPoses[m.pose]} · {m.id.slice(-6)}</option>)}</select></label></div>
 {a&&b&&<p>{a.pose!==b.pose?'Posições diferentes; não são comparáveis diretamente.':'A iluminação, distância, roupa e postura podem alterar a aparência. Não é uma medição.'}</p>}
 <div className="aura-progress-compare">{a&&<Photo key={a.id+':'+a.revision} meta={a} load={load} enabled={enabled} exportable={audience==='privacy'}/>}{b&&<Photo key={b.id+':'+b.revision} meta={b} load={load} enabled={enabled} exportable={audience==='privacy'}/>}</div>
 {a&&audience!=='staff'&&<div><h3>Gerir primeira fotografia</h3><p>{a.shared?'Partilhada com o profissional autorizado.':a.threadId?'Partilha atualmente indisponível; retira-a se já não a pretendes.':'Privada.'}</p>
 {audience==='student'&&<><label>Profissional autorizado<select aria-label="Profissional autorizado" value={recipient} disabled={blocked} onChange={e=>setRecipient(e.target.value)}><option value="">Escolher</option>{list.contacts.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label><p>Apenas contactos Connect ativos e iniciados por ti. A partilha é individual, não para toda a equipa.</p><button type="button" disabled={blocked||!recipient} onClick={()=>change(a,'share')}>Partilhar fotografia</button></>}
 <div className="aura-quick-actions">{a.threadId&&<button type="button" className="outline" disabled={blocked} onClick={()=>change(a,'withdraw')}>Retirar partilha</button>}<button type="button" className="outline" disabled={blocked} onClick={()=>change(a,'delete')}>Eliminar fotografia</button></div>
 <p>Retirar o acesso não apaga cópias já vistas ou guardadas pelo destinatário. A eliminação ativa não garante remoção imediata de cópias de segurança.</p></div>}
 </>}
 </>}
 </section>;
}
