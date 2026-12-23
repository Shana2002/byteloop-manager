import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Action, Data } from './model'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
export const demo = !url && !key && (import.meta.env.DEV || import.meta.env.VITE_DEMO==='true')

function connect(){
  if(!url || !key?.startsWith('sb_publishable_')) return null
  try {
    const endpoint = new URL(url)
    if(endpoint.protocol!=='https:' && !['localhost','127.0.0.1'].includes(endpoint.hostname)) return null
    return createClient(url,key)
  } catch { return null }
}
export const supabase = connect()
export const enquiryUrl = supabase?new URL('/functions/v1/website-intake/v1/enquiries',url).href:''
export const ticketsUrl = supabase?new URL('/functions/v1/support-tickets/v1/tickets',url).href:''

// Send a single edit with its original version. Child records and authors are never replaced.
export function mutation(action:Action){
  switch(action.type){
    case 'supportApp':
    case 'websiteSource':
      return {type:action.type,...action.source,keyHash:action.keyHash}
    case 'payment':
    case 'readAssignments':
      return action
    case 'project': {
      const {id,version=0,title,client,owner,status,date,type,mark}=action.project
      return {type:'record',kind:'project',id,version,title,client,owner,status,date,detail:type,mark}
    }
    case 'item': {
      const {id,kind,version=0,title,client,owner,status,date,detail,description,amount,currency,tax,subscriptionId}=action.item
      return {type:'record',id,kind,version,title,client,owner,status,date,detail,description,amount,currency,tax,subscriptionId,issue:action.issue}
    }
    case 'milestone':
      return {type:'milestone',projectId:action.projectId,...action.milestone,version:action.milestone.version??0}
    case 'note':
      return {type:'note',recordId:action.recordId,text:action.note.text}
    case 'person': {
      const {id,version=0,name,role,active=true}=action.person
      return {type:'person',id,version,name,role,active,email:action.email}
    }
  }
}

export class AccessError extends Error {}
export async function requestWorkspace(client:SupabaseClient,userId:string,action?:Action):Promise<Data>{
  const query=action?client.rpc('byteloop_save',{change:mutation(action)}):client.rpc('byteloop_workspace')
  const {data,error}=await query.abortSignal(AbortSignal.timeout(15000))
  if(error){
    if(error.code==='BL409') throw new Error('Someone changed this record. Close this panel and refresh the workspace before editing again.')
    if(error.code==='BL001') throw new Error(error.message)
    if(error.code==='42501' && action) throw new Error('Your account cannot make this change. Refresh to check your access.')
    if(error.code?.startsWith('22') || error.code?.startsWith('23')) throw new Error('Check the values and assignee, then try again.')
    throw new Error(action?'Could not confirm the save. Refresh before retrying.':'Could not load the workspace. Check your connection and Supabase setup.')
  }
  if(!data || data.userId!==userId || !data.people?.some((p:Data['people'][number])=>p.id===userId && p.active)){
    throw new AccessError('This account has no active workspace. Ask your administrator to check your membership.')
  }
  return data
}
