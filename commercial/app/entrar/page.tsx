'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {db} from '../../lib/supabase';
import {captchaEnabled} from '../../lib/auth-captcha';
import {useAuthCaptcha} from '../../components/AuthCaptcha';
import LoginExperience from '../../components/LoginExperience';
export default function ProtectedLogin(){
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[student,setStudent]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const pending=useRef(false),alive=useRef(false),challenge=useAuthCaptcha();
 useEffect(()=>{alive.current=true;setStudent(new URLSearchParams(location.search).get('area')==='aluno');return()=>{alive.current=false;};},[]);
 async function submit(e:FormEvent){
  e.preventDefault();if(!db||pending.current)return;
  const t=challenge.take();if(!t.ok){setMessage('Conclui uma nova verificação de segurança.');return;}
  pending.current=true;setBusy(true);setMessage('A autenticar…');
  try{const r=await db.auth.signInWithPassword({email:email.trim(),password,options:{captchaToken:t.token}});
   if(!alive.current)return;setPassword('');
   if(r.error||!r.data.user||!r.data.session){setMessage('Credenciais inválidas ou acesso indisponível. Conclui uma nova verificação.');return;}
   location.replace(student?'/aluno':'/');
  }catch{if(alive.current){setPassword('');setMessage('Não foi possível iniciar sessão. Conclui uma nova verificação.');}}
  finally{pending.current=false;if(alive.current)setBusy(false);}
 }
 if(!captchaEnabled)return <main className="shell"><h1>Entrada protegida indisponível</h1><a href="/">Voltar</a></main>;
 return <LoginExperience title="Entrada protegida" description="Entra com a tua conta e conclui a verificação de segurança." status={message}>
 <form onSubmit={submit} aria-busy={busy}><label>Email<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required disabled={busy}/></label><label>Palavra-passe<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required disabled={busy}/></label>
 {challenge.element}<button disabled={!db||busy||!challenge.ready}>Entrar com verificação</button></form>
 <p className="aura-entry-student-link"><a href="/recuperar">Recuperar palavra-passe</a></p>
 </LoginExperience>;
}
