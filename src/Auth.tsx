import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ArrowRight, Mail } from 'lucide-react'
import { Brand } from './ui'

export function AuthPage({title,children}:{title:string;children:ReactNode}){
  useEffect(()=>{document.title='ByteLoop · '+title},[title])
  return <main className="login"><div className="block auth">
    <Brand/><h1>{title}</h1>{children}
  </div></main>
}

function SignIn({client}:{client:SupabaseClient}){
  const [link,setLink]=useState(false)
  const [pending,setPending]=useState(false)
  const [sent,setSent]=useState(false)
  const [error,setError]=useState('')
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(pending) return
    const fields=new FormData(event.currentTarget)
    const email=String(fields.get('email')).trim()
    setPending(true)
    setError('')
    try{
      const result=link
        ?await client.auth.signInWithOtp({email,options:{shouldCreateUser:false,emailRedirectTo:window.location.origin}})
        :await client.auth.signInWithPassword({email,password:String(fields.get('password'))})
      if(result.error) throw result.error
      if(link) setSent(true)
    } catch {
      setError(link?'Could not send a link. Check your staff email or try again later.':'Sign-in failed. Check your email and password and try again.')
    } finally { setPending(false) }
  }
  return <AuthPage title={sent?'Check your inbox':'Sign in to ByteLoop'}>
    <form className="form" onSubmit={submit}>
      {sent?<p role="status">Open the sign-in link in your email to access your workspace.</p>:<>
        <p>{link?'We’ll email a sign-in link to your staff address.':'Use your staff account to open your workspace.'}</p>
        <label>Work email<input name="email" type="email" autoComplete="email" required/></label>
        {!link&&<label>Password<input name="password" type="password" autoComplete="current-password" required/></label>}
        {error&&<p className="danger" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={pending}>
          {pending?'Please wait…':link?<>Send sign-in link<Mail/></>:<>Sign in<ArrowRight/></>}
        </button>
      </>}
      <button type="button" className="link" disabled={pending}
        onClick={()=>{setLink(!link);setSent(false);setError('')}}>
        {link?'Use a password':'Email me a sign-in link'}
      </button>
    </form>
  </AuthPage>
}

export function Auth({client,children}:{client:SupabaseClient;children:(userId:string)=>ReactNode}){
  const [userId,setUserId]=useState<string|null>()
  useEffect(()=>{
    const {data}=client.auth.onAuthStateChange((_event,session)=>setUserId(session?.user.id??null))
    return ()=>data.subscription.unsubscribe()
  },[client])
  if(userId===undefined) return <AuthPage title="Opening ByteLoop"><p role="status">Checking your session…</p></AuthPage>
  return userId?children(userId):<SignIn client={client}/>
}
