import { createContext, useContext } from 'react'
import { sampleData } from './seed'
import type { Action, Data, Kind, Person, Section, workspace } from './model'

export type Panel = {
  type:'project'|'editProject'|'milestone'|'record'|'editItem'|'person'|'search'|'notifications'|'account'|'reset'|'menu'|'source'|'supportApp'|'payment'
  id?:string
  subscriptionId?:string
  reverses?:string
  projectId?:string
  kind?:Kind
}
export type Target = {page:Section; filter:string}
type Workspace = ReturnType<typeof workspace> & {
  data:Data; user:Person; target:Target; panel:Panel|null
  live:boolean; saving:boolean; error:string
  refresh:()=>void
  show:(panel:Panel|null)=>void
  go:(page:Section,filter?:string)=>void
  save:(action:Action,message:string,next?:Panel|null)=>Promise<boolean>
  signIn:(id:string)=>void
  reset:()=>void
}
export const Context=createContext<Workspace|null>(null)
export function useWorkspace(){
  const context=useContext(Context)
  if(!context) throw new Error('Missing workspace')
  return context
}
export const storageKey = 'byteloop.workspace.v1'
export const sessionKey = 'byteloop.user.v1'
export function restore() {
  if(!import.meta.env.DEV&&import.meta.env.VITE_DEMO!=='true'){
    throw new Error('Demo data is disabled in this build.')
  }
  try {
    const raw=localStorage.getItem(storageKey)
    const data:Data=raw?JSON.parse(raw):sampleData()
    if(!data.people?.length || !Array.isArray(data.projects) || !Array.isArray(data.items)) throw Error()
    for(const item of data.items)if(item.amount!==undefined&&!item.currency)item.currency='USD'
    const session=localStorage.getItem(sessionKey) ?? 'admin'
    return {data,session,warning:''}
  } catch {
    return {data:sampleData(),session:'admin',warning:'Saved data could not be read. Reset demo data in Settings to enable saving.'}
  }
}
