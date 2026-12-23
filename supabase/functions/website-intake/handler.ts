import { callService, field, object, parse, response } from '../_shared/intake.ts'
import type { Environment } from '../_shared/intake.ts'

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
    const receipt=await callService('byteloop_receive_enquiry',payload,token,env,send)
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
