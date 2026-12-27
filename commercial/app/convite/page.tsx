"use client";
import {useAuthCaptcha} from '../../components/AuthCaptcha';
import AuraBrand from '../../components/AuraBrand';
import {useEffect,useRef,useState,type FormEvent} from "react";
import {db} from "../../lib/supabase";
import {useProfessional} from "../../lib/use-professional";
export default function Invitation(){
 const {user,authLoading}=useProfessional();const [student,setStudent]=useState(false);const [token,setToken]=useState(""),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[signup,setSignup]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState(""),[accepted,setAccepted]=useState(false),[linkFailed,setLinkFailed]=useState<""|"expired"|"other">("");const alive=useRef(true),authPending=useRef(false),challenge=useAuthCaptcha(!user);
 useEffect(()=>{alive.current=true;setStudent(new URLSearchParams(window.location.search).get("aluno")==="1");
  // A link pasted into this open page only changes the hash, so it is read on arrival and on every change.
  // Session callbacks belong to the auth client and are left untouched.
  const read=()=>{const fragment=window.location.hash.slice(1),invited=/^[0-9a-f]{64}$/.test(fragment),params=new URLSearchParams(fragment),failed=params.has("error")||params.has("error_code");if(!invited&&!failed)return;
   if(invited){setToken(fragment);setAccepted(false);}setLinkFailed(failed?params.get("error_code")==="otp_expired"?"expired":"other":"");setStatus("");window.history.replaceState(null,"",window.location.pathname+window.location.search);};
  read();window.addEventListener("hashchange",read);return()=>{alive.current=false;window.removeEventListener("hashchange",read);};},[]);
 async function authenticate(e:FormEvent){e.preventDefault();if(!db||busy||authPending.current)return;const t=challenge.take();if(!t.ok){setStatus("Conclui uma nova verificação de segurança.");return;}authPending.current=true;setBusy(true);setStatus("");try{
 const result=signup?await db.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:window.location.origin+"/convite"+(student?"?aluno=1":""),...(t.token?{captchaToken:t.token}:{})}}):await db.auth.signInWithPassword({email:email.trim(),password,...(t.token?{options:{captchaToken:t.token}}:{})});
 if(!alive.current)return;setPassword("");if(!result.error)setLinkFailed("");
 // Same words whatever the reason, so the page does not add confirmation that an account exists.
 setStatus(result.error?signup?"Não foi possível criar a conta. Se já tens conta com este email, escolhe «Já tenho conta» e inicia sessão. Se não, confirma os dados e tenta novamente.":"Não foi possível concluir. Confirma os dados e tenta novamente.":signup?"Confirma o teu email e volta a abrir o link original do convite para aceitar. Se já tinhas conta com este email, podes não receber mensagem: escolhe «Já tenho conta».":"Sessão iniciada. Confirma a aceitação abaixo.");
 }catch{if(alive.current)setStatus("Falha de ligação. Tenta novamente.");}finally{authPending.current=false;if(alive.current)setBusy(false);}}
 // Ends only this browser's session and keeps the invitation on the page for the next account.
 async function switchAccount(){if(!db||busy)return;setBusy(true);setStatus("");try{
 const {error}=await db.auth.signOut({scope:"local"}),session=await db.auth.getSession();if(!alive.current)return;
 if(session.error||session.data.session){setStatus("Não foi possível terminar a sessão. Tenta novamente.");return;}
 setEmail("");setPassword("");setSignup(false);setStatus((error?"Saíste neste browser, mas o serviço não confirmou o fim da sessão. ":"")+"Inicia sessão com a conta do email que recebeu o convite.");
 }catch{if(alive.current)setStatus("Não foi possível terminar a sessão. Tenta novamente.");}finally{if(alive.current)setBusy(false);}}
 async function accept(e:FormEvent){e.preventDefault();if(!db||busy||!user)return;const actor=user.id;setBusy(true);setStatus("");try{
 const {error}=await db.rpc(student?"aura_student_invite_accept":"aura_invitation_accept",{p_token:token.trim()});if(!alive.current)return;
 const current=await db.auth.getUser();if(current.data.user?.id!==actor)return;
 if(error){setStatus("Não foi possível aceitar. O convite pode estar expirado, revogado ou ser para outro email. Confirma também o teu email.");return;}
 setToken("");setAccepted(true);setStatus("Convite aceite. O teu acesso ficou associado.");
 }catch{if(alive.current)setStatus("Não foi possível concluir a aceitação.");}finally{if(alive.current)setBusy(false);}}
 return <main className="shell" id="main-content" tabIndex={-1}><header><AuraBrand/><a className="outline link" href="/">Painel principal</a></header><section className="login"><span className="eyebrow">{student?"CONVITE DO ALUNO":"CONVITE PROFISSIONAL"}</span><h1>{student?"Liga a tua conta ao acompanhamento.":"Junta-te à equipa."}</h1><p>O convite é pessoal e requer uma conta com o email do destinatário confirmado.</p>
 {linkFailed&&!authLoading&&<p role="alert" className="status">{linkFailed==="expired"?"O link de confirmação já foi usado ou expirou.":"Não foi possível confirmar o email com este link."} {user?"Já tens sessão iniciada: volta a abrir o link original do convite para aceitar.":"Se já confirmaste o email, escolhe «Já tenho conta» e inicia sessão. Se não, escolhe «Criar conta» com o mesmo email e a mesma palavra-passe para receberes outro link."}</p>}
 {!user?<><div className="columns"><button className="outline" disabled={busy} onClick={()=>{if(signup){challenge.reset();setSignup(false);}}}>Já tenho conta</button><button className="outline" disabled={busy} onClick={()=>{if(!signup){challenge.reset();setSignup(true);}}}>Criar conta</button></div><form onSubmit={authenticate}><label>Email<input required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Palavra-passe<input required type="password" minLength={signup?12:1} autoComplete={signup?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)}/></label>{challenge.element}<button disabled={busy||!db||!challenge.ready}>{signup?"Criar conta e confirmar email":"Iniciar sessão"}</button></form>{signup&&<p>Usa pelo menos 12 caracteres. A criação da conta não concede acesso até aceitares um convite válido.</p>}</>:<><p>Sessão iniciada: {user.email}</p>{!accepted&&<button type="button" className="outline" disabled={busy} onClick={()=>void switchAccount()}>Usar outra conta</button>}</>}
 {!accepted?<form onSubmit={accept}><label>Código do convite<input value={token} autoComplete="off" spellCheck={false} maxLength={64} onChange={e=>setToken(e.target.value)} placeholder="Preenchido pelo link ou colado aqui"/></label><button disabled={!user||busy||!/^[0-9a-f]{64}$/.test(token)}>Aceitar convite</button>{user&&!token&&!linkFailed&&<p>Para aceitar, volta a abrir o link original do convite.</p>}</form>:<a href={student?"/aluno":"/"} className="outline link">Abrir a minha área →</a>}
 <p role="status" className="status">{status}</p></section></main>;
}
