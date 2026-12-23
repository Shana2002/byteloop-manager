import { field, object, parse } from '../_shared/intake.ts'
import type { Environment } from '../_shared/intake.ts'

const cors={
  'Access-Control-Allow-Origin':'*',
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage',
  'Cache-Control':'no-store',
}
const reply=(status:number,message:string)=>Response.json({message},{status,headers:cors})
const uncertain='Could not confirm the invitation. Refresh Team before trying again with the same email.'
const incomplete='Invitation sent, but membership was not confirmed. Refresh Team. If the person is missing, add the same email again.'
const roles=['Admin','Manager','Team','Support','Finance','Marketing']

export async function handleInvitation(request:Request,env:Environment,send:typeof fetch=fetch){
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors})
  if(request.method!=='POST')return reply(405,'Use POST.')
  const authorization=request.headers.get('authorization')
  if(!authorization || !/^Bearer \S+$/i.test(authorization))return reply(401,'Sign in again to add a member.')
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
    return reply(415,'Send JSON.')
  let input
  try{input=await parse(request)}catch{ return reply(400,'Check the member details.') }
  if(!object(input,['email','name','role']))return reply(400,'Check the member details.')
  const email=field(input.email,254).toLowerCase()
  const name=field(input.name,100)
  const role=field(input.role,20)
  if(!name||!roles.includes(role)||!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email))
    return reply(422,'Enter a full name, a valid work email and a team role.')

  let invited=false
  try{
    const url=env('SUPABASE_URL')
    const publicKey=JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS')||'{}')?.default || env('SUPABASE_ANON_KEY')
    if(!url||!publicKey)return reply(503,'Check the Supabase settings for invite-member.')
    // Both attempts run as the caller. The database checks the current Admin role,
    // chooses the workspace, resolves the Auth user by email and records the actor.
    const save=(invitedId?:string)=>send(new URL('/rest/v1/rpc/byteloop_save',url),{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'Content-Type':'application/json',apikey:publicKey,authorization},
      body:JSON.stringify({change:{type:'person',version:0,name,email,role,invitedId}}),
    })
    const result=await save()
    if(result.ok)return Response.json({workspace:await result.json(),invited},{headers:cors})
    const failure=await result.json()
    if(result.status===401)return reply(401,'Sign in again to add a member.')
    if(result.status===403||failure.code==='42501')return reply(403,'Only active administrators can add members.')
    if(failure.code==='BL001')return reply(409,failure.message)
    if(failure.code==='BL409')return reply(409,'Membership changed. Refresh Team before trying again.')
    if(failure.code!=='BL404')return reply(503,'Could not check membership. Refresh Team and try again.')

    // Only the missing-account response from the Admin-only write authorizes email.
    // Use Supabase's configured Site URL. Never accept a client-supplied redirect or metadata.
    const secret=JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}')?.default || env('SUPABASE_SERVICE_ROLE_KEY')
    if(!secret)return reply(503,'Check the Supabase settings for invite-member.')
    const headers=new Headers({'Content-Type':'application/json',apikey:secret})
    if(!secret.startsWith('sb_secret_'))headers.set('Authorization','Bearer '+secret)
    const invite=await send(new URL('/auth/v1/invite',url),{
      method:'POST',headers,body:JSON.stringify({email}),redirect:'error',signal:AbortSignal.timeout(12000),
    })
    const auth=await invite.json()
    if(!invite.ok){
      const code=auth.error_code??auth.code
      const providerError=String(auth.msg??auth.message??auth.error_description??'')
      if(code==='email_address_not_authorized'||/email address not authorized/i.test(auth.msg??''))
        return reply(422,'Supabase cannot email this address with its default mail service. Configure custom SMTP in Supabase Auth, then try again.')
      if(invite.status===429||code==='over_email_send_rate_limit')
        return reply(429,'Supabase reached its email limit. Wait before trying again.')
      if(/(?:535|password_mismatch|authentication failed)/i.test(providerError))
        return reply(503,'Invitation email failed because the SMTP server rejected its login. Update the SMTP username and password in Supabase Auth email settings, save them, then try this email again.')
      if(code==='email_exists'||code==='user_already_exists')
        return reply(409,'This account was just created. Refresh Team and add the same email if needed.')
      return reply(502,'Supabase could not send the invitation. Check the address and Auth email settings.')
    }
    invited=true
    const account=auth.user??auth
    if(typeof account.id!=='string'||account.email?.toLowerCase()!==email)return reply(502,incomplete)
    const linked=await save(account.id)
    if(!linked.ok)return reply(409,incomplete)
    return Response.json({workspace:await linked.json(),invited},{status:201,headers:cors})
  }catch{
    return reply(503,invited?incomplete:uncertain)
  }
}
