const maxBytes=16*1024
export type Environment = (name:string)=>string|undefined
export type Fields = Record<string,unknown>

export function response(status:number,body:Fields,allow="POST"){
  const headers=new Headers({'Cache-Control':'no-store'})
  if(status===405) headers.set('Allow',allow)
  if(status===429) headers.set('Retry-After','60')
  return Response.json(body,{status,headers})
}

export async function parse(request:Request){
  if(Number(request.headers.get('content-length'))>maxBytes) throw new RangeError()
  const reader=request.body?.getReader()
  if(!reader)return null
  const bytes=new Uint8Array(maxBytes)
  let size=0
  try {
    while(true){
      const chunk=await reader.read()
      if(chunk.done)break
      if(size+chunk.value.length>maxBytes){
        await reader.cancel()
        throw new RangeError()
      }
      bytes.set(chunk.value,size)
      size+=chunk.value.length
    }
  } finally { reader.releaseLock() }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size)))
}

export function object(value:unknown,keys:string[]):value is Fields {
  return !!value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).every(k=>keys.includes(k))
}
export function field(value:unknown,max:number,multiline=false){
  if(typeof value!=='string' || value.length>max || /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uD800-\uDFFF]/u.test(value))return ''
  if(!multiline && /[\r\n\t]/.test(value))return ''
  return value.trim()
}

// Never forward the integration key or untrusted request headers to PostgREST.
export async function callService(rpc:'byteloop_receive_enquiry'|'byteloop_support_ticket',payload:Fields,
  token:string,env:Environment,send:typeof fetch){
  const url=env('SUPABASE_URL')
  const secret=JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}')?.default || env('SUPABASE_SERVICE_ROLE_KEY')
  if(!url||!secret)throw new Error()
  const headers=new Headers({'Content-Type':'application/json',apikey:secret})
  if(!secret.startsWith('sb_secret_'))headers.set('Authorization','Bearer '+secret)
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))
  const key_hash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
  const result=await send(new URL('/rest/v1/rpc/'+rpc,url),{
    method:'POST',headers,body:JSON.stringify({payload,key_hash}),
    redirect:'error',signal:AbortSignal.timeout(10000),
  })
  if(!result.ok)throw new Error()
  return result.json()
}
