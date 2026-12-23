import { randomBytes, randomUUID } from 'node:crypto'
import { handleTicket } from '../supabase/functions/support-tickets/handler.ts'
import { supportDesk } from '../integrations/support-desk/server.ts'
import { staff } from './postgres.mjs'
import { digest } from './enquiries.mjs'

export const appKey=()=> 'bt_'+randomBytes(32).toString('hex')
export const newApp=key=>({
  type:'supportApp',id:randomUUID(),name:'Booking app',owner:staff.Support,enabled:true,version:0,keyHash:digest(key),
})
export const customer={id:'acct-55',name:'Sam Example',email:'sam@example.test'}
export const form={externalId:'req-001',subject:'Cannot reschedule',body:'Changing the date shows a blank screen.',priority:'High'}
export const endpoint='https://project.example.test/functions/v1/support-tickets/v1/tickets'
export const origin='https://booking.example.test'
export const makeRequest=(payload=form,headers={})=>new Request(origin+'/api/support',{
  method:'POST',headers:{origin,'content-type':'application/json','x-byteloop-desk':'1',...headers},
  body:JSON.stringify(payload),
})

export function tickets(db){
  const env=name=>({SUPABASE_URL:'https://project.example.test',SUPABASE_SECRET_KEYS:'{"default":"sb_secret_test"}'})[name]
  const service=async(url,options)=>{
    if(url.pathname!=='/rest/v1/rpc/byteloop_support_ticket'||options.headers.get('apikey')!=='sb_secret_test'
      ||options.headers.has('x-byteloop-key'))throw new Error('Invalid gateway request')
    const {payload,key_hash}=JSON.parse(options.body)
    const result=await db.transaction(async tx=>{
      await tx.exec('set local role service_role')
      return (await tx.query('select public.byteloop_support_ticket($1,$2) as result',
        [JSON.stringify(payload),key_hash])).rows[0].result
    })
    return Response.json(result)
  }
  const edge=(url,options)=>handleTicket(new Request(url,options),env,service)
  const desk=(key,request=makeRequest(),user=customer,transport=edge)=>
    supportDesk(request,user,{endpoint,appKey:key,origin},transport)
  const lookup=(key,id,user=customer)=>desk(key,new Request(origin+'/api/support?ticket='+id,{
    headers:{'x-byteloop-desk':'1'},
  }),user)
  const create=(key,payload={...form,requester:customer},extra={})=>edge(endpoint,{
    method:'POST',headers:{'x-byteloop-key':key,'content-type':'application/json'},body:JSON.stringify(payload),...extra,
  })
  return {desk,lookup,create,edge}
}
