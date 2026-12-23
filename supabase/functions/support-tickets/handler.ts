import { callService, field, object, parse, response } from '../_shared/intake.ts'
import type { Environment, Fields } from '../_shared/intake.ts'

const validRequester=/^[A-Za-z0-9_.:@|+-]{1,128}$/

function ticket(input:unknown){
  if(!object(input,['externalId','requester','subject','body','priority']))return null
  if(!object(input.requester,['id','name','email']))return null
  const id=field(input.requester.id,128)
  const name=field(input.requester.name,100)
  const email=field(input.requester.email,254)
  const subject=field(input.subject,100)
  const body=field(input.body,2000,true)
  const externalId=field(input.externalId,100)
  const priority=input.priority===undefined?'Normal':field(input.priority,6)
  if(!validRequester.test(id)||!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email)||!name||!subject||!body||
     !/^[A-Za-z0-9_.:-]+$/.test(externalId)||!['Low','Normal','High'].includes(priority))return null
  return {operation:'create',externalId,requester:{id,name,email},subject,body,priority}
}

export async function handleTicket(request:Request,env:Environment,send:typeof fetch=fetch){
  const route=/^(?:(?:\/functions\/v1)?\/support-tickets)?\/v1\/tickets(?:\/([0-9a-f]{32}))?$/.exec(new URL(request.url).pathname)
  if(!route)return response(404,{error:'not_found'})
  const method=route[1]?'GET':'POST'
  if(request.method!==method)return response(405,{error:'method_not_allowed'},method)
  const token=request.headers.get('x-byteloop-key')
  if(!token||!/^bt_[a-f0-9]{64}$/.test(token))return response(401,{error:'unauthorized'})
  let payload:Fields
  if(route[1]){
    const requesterId=request.headers.get('x-byteloop-requester-id')??''
    if(!validRequester.test(requesterId))return response(404,{error:'not_found'})
    payload={operation:'read',id:route[1],requesterId}
  }else{
    if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')
      return response(415,{error:'expected_json'})
    try{
      const validated=ticket(await parse(request))
      if(!validated)return response(422,{error:'invalid_ticket'})
      payload=validated
    }catch(error){
      return error instanceof RangeError?response(413,{error:'too_large'}):response(400,{error:'invalid_json'})
    }
  }
  try{
    const result=await callService('byteloop_support_ticket',payload,token,env,send)
    switch(result?.status){
      case 'found':
      case 'created':
      case 'duplicate':
        return response(result.status==='created'?201:200,{
          id:result.id,status:result.state,receivedAt:result.receivedAt,
        })
      case 'unauthorized':return response(401,{error:'unauthorized'})
      case 'missing':return response(404,{error:'not_found'})
      case 'conflict':return response(409,{error:'external_id_conflict'})
      case 'limited':return response(429,{error:'rate_limited'})
      default:return response(503,{error:'unavailable'})
    }
  }catch{
    return response(503,{error:'unavailable'})
  }
}
