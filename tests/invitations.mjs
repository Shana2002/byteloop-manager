import { randomUUID } from 'node:crypto'
import { handleInvitation } from '../supabase/functions/invite-member/handler.ts'
import { staff } from './postgres.mjs'

const env=name=>({
  SUPABASE_URL:'https://project.example.test',
  SUPABASE_PUBLISHABLE_KEYS:'{"default":"sb_publishable_example"}',
  SUPABASE_SECRET_KEYS:'{"default":"sb_secret_example"}',
})[name]

// Replace only the Auth and HTTP boundaries. Membership checks use the migrated SQL.
export function invitations(db,rpc,onInvite){
  const sent=[]
  const send=async(url,options)=>{
    const headers=new Headers(options.headers)
    const body=JSON.parse(options.body)
    if(url.origin!=='https://project.example.test'||options.method!=='POST')throw new Error('Invalid destination')
    if(url.pathname==='/rest/v1/rpc/byteloop_save'){
      if(headers.get('apikey')!=='sb_publishable_example')throw new Error('Unexpected RPC key')
      const role=Object.keys(staff).find(name=>headers.get('authorization')==='Bearer test-'+name)
      if(!role)return Response.json({code:'invalid_token'},{status:401})
      try{return Response.json(await rpc(role,body.change))}
      catch(error){return Response.json({code:error.code,message:error.message},{status:400})}
    }
    if(url.pathname!=='/auth/v1/invite'||url.search||headers.has('authorization')||
      headers.get('apikey')!=='sb_secret_example'||Object.keys(body).join()!=='email')
      throw new Error('Unexpected invitation request')
    sent.push(body.email)
    if(onInvite)return onInvite(body.email)
    const id=randomUUID()
    await db.query('insert into auth.users(id,email) values ($1,$2)',[id,body.email])
    return Response.json({id,email:body.email})
  }
  const handle=request=>handleInvitation(request,env,send)
  const submit=(name,payload)=>handle(new Request('https://project.example.test/functions/v1/invite-member',{
    method:'POST',headers:{'content-type':'application/json',authorization:'Bearer test-'+name},
    body:JSON.stringify(payload),
  }))
  return {handle,submit,sent}
}
