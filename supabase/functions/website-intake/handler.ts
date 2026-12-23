const maxBytes=16*1024
type Environment = (name:string)=>string|undefined
type Fields = Record<string,unknown>

function response(status:number,body:Fields){
  const headers=new Headers({'Cache-Control':'no-store'})
  if(status===405) headers.set('Allow','POST')
  if(status===429) headers.set('Retry-After','60')
  return Response.json(body,{status,headers})
}

async function parse(request:Request){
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

function object(value:unknown,keys:string[]):value is Fields {
  return !!value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).every(k=>keys.includes(k))
}
function field(value:unknown,max:number,multiline=false){
  if(typeof value!=='string' || value.length>max || /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uD800-\uDFFF]/u.test(value))return ''
  if(!multiline && /[\r\n\t]/.test(value))return ''
  return value.trim()
}

function validate(input:unknown){
  if(!object(input,['sourceId','submissionId','name','email','phone','service','message','consent','website']))return null
  if(input.website!==undefined && input.website!=='')return null // Optional honeypot.
  const sourceId=field(input.sourceId,36).toLowerCase()
  const submissionId=field(input.submissionId,100)
  const email=field(input.email,100)
  const phone=field(input.phone,32)
  const name=field(input.name,100)
  const service=field(input.service,100)
  const message=field(input.message,2000,true)
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(sourceId) ||
    !/^[a-zA-Z0-9_.:-]+$/.test(submissionId)|| !name || !service || !message ||
    !/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email))return null
  if(input.phone!==undefined && (!/^[\d+ ().-]{3,32}$/.test(phone)||!/\d/.test(phone)))return null
  if(!object(input.consent,['marketing','noticeVersion'])||typeof input.consent.marketing!=='boolean')return null
  const noticeVersion=field(input.consent.noticeVersion,80)
  if(!noticeVersion)return null
  return {sourceId,submissionId,name,email,phone:phone||undefined,service,message,
    consent:{marketing:input.consent.marketing,noticeVersion}}
}

// Called by a website backend. No browser CORS or staff credentials are needed.
export async function handleEnquiry(request:Request,env:Environment,send:typeof fetch=fetch){
  const path=new URL(request.url).pathname
  if(!['/v1/enquiries','/website-intake/v1/enquiries','/functions/v1/website-intake/v1/enquiries'].includes(path))
    return response(404,{error:'not_found'})
  if(request.method!=='POST')return response(405,{error:'method_not_allowed'})
  const token=request.headers.get('x-byteloop-key')
  if(!token || !/^bl_[a-f0-9]{64}$/.test(token))return response(401,{error:'unauthorized'})
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
    return response(415,{error:'expected_json'})
  let payload
  try {
    payload=validate(await parse(request))
  } catch(error){
    if(error instanceof RangeError)return response(413,{error:'too_large'})
    return response(400,{error:'invalid_json'})
  }
  if(!payload)return response(422,{error:'invalid_enquiry'})

  try {
    const url=env('SUPABASE_URL')
    const secret=JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}')?.default || env('SUPABASE_SERVICE_ROLE_KEY')
    if(!url||!secret)throw new Error()
    const headers=new Headers({'Content-Type':'application/json',apikey:secret})
    if(!secret.startsWith('sb_secret_'))headers.set('Authorization','Bearer '+secret)
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))
    const key_hash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
    const result=await send(new URL('/rest/v1/rpc/byteloop_receive_enquiry',url),{
      method:'POST',headers,body:JSON.stringify({payload,key_hash}),
      redirect:'error',signal:AbortSignal.timeout(10000),
    })
    if(!result.ok)throw new Error()
    const receipt=await result.json()
    switch(receipt?.status){
      case 'created':
      case 'duplicate':
        return response(receipt.status==='created'?201:200,{
          id:receipt.id,receivedAt:receipt.receivedAt,duplicate:receipt.status==='duplicate',
        })
      case 'unauthorized':return response(401,{error:'unauthorized'})
      case 'conflict':return response(409,{error:'submission_id_conflict'})
      case 'limited':return response(429,{error:'rate_limited'})
      default:return response(503,{error:'unavailable'})
    }
  } catch {
    // Never relay database errors, contact data or credentials.
    return response(503,{error:'unavailable'})
  }
}
