import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { handleEnquiry } from '../supabase/functions/website-intake/handler.ts'
import { staff } from './postgres.mjs'

export const newKey=()=> 'bl_'+randomBytes(32).toString('hex')
export const digest=token=>createHash('sha256').update(token).digest('hex')
export const newSource=key=>({
  type:'websiteSource',id:randomUUID(),name:'Website contact',owner:staff.Support,
  enabled:true,version:0,keyHash:digest(key),
})
export const submission=sourceId=>({
  sourceId,submissionId:'form-1',name:'Riley Example',email:'riley@example.test',phone:'+94 77 123 4567',
  service:'Web design',message:'Please send a proposal.',
  consent:{marketing:false,noticeVersion:'privacy-v1'},
})

// Exercise the same HTTP handler and SQL function as the Edge runtime.
export function website(db){
  const env=name=>({SUPABASE_URL:'https://example.test',SUPABASE_SECRET_KEYS:'{"default":"sb_secret_test"}'})[name]
  const send=async (url,options)=>{
    if(url.pathname!=='/rest/v1/rpc/byteloop_receive_enquiry'||options.headers.get('apikey')!=='sb_secret_test')
      throw new Error('Invalid gateway request')
    const {payload,key_hash}=JSON.parse(options.body)
    const result=await db.transaction(async tx=>{
      await tx.exec('set local role service_role')
      return (await tx.query('select public.byteloop_receive_enquiry($1,$2) as result',
        [JSON.stringify(payload),key_hash])).rows[0].result
    })
    return Response.json(result)
  }
  return (key,data,extra={},transport=send)=>handleEnquiry(new Request('https://example.test/functions/v1/website-intake/v1/enquiries',{
    method:'POST',headers:{'content-type':'application/json','x-byteloop-key':key},body:JSON.stringify(data),...extra,
  }),env,transport)
}
