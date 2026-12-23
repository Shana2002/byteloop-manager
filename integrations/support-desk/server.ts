// Copy this file into the application server. Call it after authenticating the app session.
// Both the user and config arguments must come from trusted server code.
export type SupportUser = { id:string; name:string; email:string }
export type SupportConfig = { endpoint:string; appKey:string; origin:string }

function reply(status:number,body:object){
  const headers=new Headers({'Cache-Control':'private, no-store'})
  if(status===429)headers.set('Retry-After','60')
  return Response.json(body,{status,headers})
}

async function readForm(request:Request){
  const limit=16*1024
  const stream=request.body?.getReader()
  if(!stream)return null
  const bytes=new Uint8Array(limit)
  let offset=0
  try{
    while(true){
      const {done,value}=await stream.read()
      if(done)break
      if(offset+value.length>limit){
        await stream.cancel()
        throw new RangeError()
      }
      bytes.set(value,offset)
      offset+=value.length
    }
  }finally{stream.releaseLock()}
  const parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,offset)))
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||
    Object.keys(parsed).some(k=>!['externalId','subject','body','priority'].includes(k)))return null
  return parsed
}

export async function supportDesk(request:Request,user:SupportUser|null,config:SupportConfig,send:typeof fetch=fetch){
  if(!user||!/^[A-Za-z0-9_.:@|+-]{1,128}$/.test(user.id)||!user.id||!user.name||!user.email)
    return reply(401,{error:'sign_in_required'})
  const {method}=request
  if(method!=='POST'&&method!=='GET')return reply(405,{error:'method_not_allowed'})
  const origin=request.headers.get('origin')
  if(!config.origin||request.headers.get('x-byteloop-desk')!=='1'||
    ((method==='POST'||origin!==null)&&origin!==config.origin))
    return reply(403,{error:'forbidden'})

  let body:string|undefined
  let path=''
  if(method==='POST'){
    if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
      return reply(415,{error:'expected_json'})
    try{
      const form=await readForm(request)
      if(!form)return reply(422,{error:'invalid_ticket'})
      const {id,name,email}=user
      body=JSON.stringify({...form,requester:{id,name,email}})
    }catch(error){
      return error instanceof RangeError?reply(413,{error:'too_large'}):reply(400,{error:'invalid_json'})
    }
  }else{
    const id=new URL(request.url).searchParams.get('ticket')??''
    if(!/^[0-9a-f]{32}$/.test(id))return reply(404,{error:'not_found'})
    path='/'+id
  }

  try{
    const endpoint=new URL(config.endpoint)
    if(endpoint.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(endpoint.hostname))
      return reply(503,{error:'unavailable'})
    endpoint.pathname=endpoint.pathname.replace(/\/$/,'')+path
    const headers=new Headers({'X-ByteLoop-Key':config.appKey})
    if(method==='GET')headers.set('X-ByteLoop-Requester-Id',user.id)
    else headers.set('Content-Type','application/json')
    const result=await send(endpoint,{
      method,headers,body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
    })
    if(!result.ok){
      if([400,404,409,413,422,429].includes(result.status))return reply(result.status,{error:'request_failed'})
      return reply(503,{error:'unavailable'})
    }
    const {id,status,receivedAt}=await result.json()
    if(!/^[0-9a-f]{32}$/.test(id)||!['Open','In progress','Waiting','Resolved'].includes(status)||
       typeof receivedAt!=='string')return reply(503,{error:'unavailable'})
    return reply(result.status,{id,status,receivedAt})
  }catch{
    return reply(503,{error:'unavailable'})
  }
}
