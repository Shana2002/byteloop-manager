import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AppWindow, Check, ChevronRight, Copy, Globe, Plus } from 'lucide-react'
import { id } from './model'
import type { Person, SupportApp } from './model'
import { useWorkspace } from './store'
import { Dialog, Status } from './ui'
import { enquiryUrl, ticketsUrl } from './supabase'

const canReceive=(person:Person)=>person.active!==false&&['Admin','Manager','Support'].includes(person.role)
type ConnectionType='source'|'supportApp'

export function Connections({type}:{type:ConnectionType}){
  const {show,data}=useWorkspace()
  const app=type==='supportApp'
  const connections=app?data.supportApps:data.sources
  const Icon=app?AppWindow:Globe
  return <section className="block connections">
    <div className="block-title"><h2>{app?'Support apps':'Website sources'}</h2>
      <button className="link" onClick={()=>show({type})}><Plus size={16}/>{app?'Add app':'Add source'}</button>
    </div>
    <p>{app?'Connect the support desk in a ByteLoop app and choose who receives new tickets.':
      'Connect a website form through its server and choose who receives each new lead.'}</p>
    {connections?.map(source=>{
      const person=data.people.find(p=>p.id===source.owner)
      const ready=person&&canReceive(person)
      return <button key={source.id} className="row source-row" onClick={()=>show({type,id:source.id})}>
        <Icon size={19}/><span className="stack"><strong>{source.name}</strong>
          <small>{ready?'Assigned to '+person.name:'Choose an active owner'}</small>
        </span>
        <Status value={!source.enabled?'Paused':ready?'Active':'At risk'}/><ChevronRight size={16}/>
      </button>
    })}
  </section>
}

function CopyField({label,value}:{label:string;value:string}){
  const field=useRef<HTMLInputElement>(null)
  const [copied,setCopied]=useState(false)
  const [manual,setManual]=useState(false)
  async function copy(){
    try{
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(()=>setCopied(false),2000)
    }catch{
      field.current?.select()
      setManual(true)
    }
  }
  return <div className="connection-field">
    <label>{label}<input ref={field} value={value} readOnly spellCheck={false} autoComplete="off" onFocus={e=>e.target.select()}/></label>
    <button type="button" className="secondary" aria-label={'Copy '+label} onClick={copy}>
      {copied?<Check/>:<Copy/>}{copied?'Copied':'Copy'}
    </button>
    {manual&&<small role="status">Copy the selected text with your keyboard.</small>}
  </div>
}

export function ConnectionForm({type,id:connectionId}:{type:ConnectionType;id?:string}){
  const {data,user,items,panel,show,save,saving}=useWorkspace()
  const app=type==='supportApp'
  const website=app?undefined:data.sources?.find(s=>s.id===connectionId)
  const source=app?data.supportApps?.find(s=>s.id===connectionId):website
  const endpoint=app?ticketsUrl:enquiryUrl
  const keyLabel=app?'App key':'Source key'
  const server=app?'app server':'website server'
  const [rotate,setRotate]=useState(false)
  const [issued,setIssued]=useState<{id:string;token:string}|null>(null)
  const [error,setError]=useState('')
  const [preparing,setPreparing]=useState(false)
  const owners=data.people.filter(canReceive)
  const invalidOwner=source&&!owners.some(p=>p.id===source.owner)
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    if(preparing||saving)return
    const form=new FormData(event.currentTarget)
    const get=(name:string)=>String(form.get(name)??'').trim()
    setPreparing(true)
    setError('')
    try{
      const updated:SupportApp={
        id:source?.id??crypto.randomUUID(),version:source?.version??0,name:get('name'),
        owner:get('owner'),enabled:!source||form.has('enabled'),
      }
      // Generate the key once in this admin session. Only its digest reaches the staff RPC.
      const token=!source||rotate?(app?'bt_':'bl_')+id()+id():''
      let keyHash
      if(token){
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))
        keyHash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
      }
      const saved=await save(app?{type:'supportApp',source:updated,keyHash}:
        {type:'websiteSource',source:{...updated,campaignId:get('campaign')||null},keyHash},
        token?'':app?'Support app updated':'Website source updated',token?panel:null)
      if(saved&&token)setIssued({id:updated.id,token})
    }catch{
      setError('Could not prepare a key. Open ByteLoop over HTTPS or on localhost and try again.')
    }finally{setPreparing(false)}
  }
  if(issued)return <Dialog title={app?'Support connection':'Website connection'} key="issued"><div className="form">
    <p role="status">Save the {keyLabel.toLowerCase()} now. You can replace it later, but you can’t view it again.</p>
    <CopyField label="Endpoint" value={endpoint}/>
    {!app&&<CopyField label="Source ID" value={issued.id}/>}
    <CopyField label={keyLabel} value={issued.token}/>
    <p>Send the key in the X-ByteLoop-Key header from your {server}. Keep it out of browser code and public forms.</p>
    <div className="form-footer"><button className="primary" onClick={()=>show(null)}>Done</button></div>
  </div></Dialog>
  return <Dialog title={(source?'Edit ':'Add ')+(app?'support app':'website source')}>
    <form className="form" onSubmit={submit}>
      <label>{app?'App name':'Source name'}<input name="name" defaultValue={source?.name}
        placeholder={app?'Booking app':'Main contact form'} required maxLength={80} pattern=".*\S.*"/></label>
      <label>Assigned to<select name="owner" defaultValue={source?.owner??user.id} required>
        {invalidOwner&&<option value={source.owner}>Previous owner unavailable</option>}
        {owners.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}
      </select></label>
      {!app&&<label>Campaign (optional)<select name="campaign" defaultValue={website?.campaignId??''}>
        <option value="">No campaign</option>
        {items.filter(i=>i.kind==='campaign').map(i=><option key={i.id} value={i.id}>{i.title} · {i.client}</option>)}
      </select></label>}
      {source?<><small>Routing changes apply to future submissions.</small>
        <label className="checkbox"><input type="checkbox" name="enabled" defaultChecked={source.enabled}/>
          {app?'Allow tickets and status checks':'Accept submissions'}</label>
        <CopyField label="Endpoint" value={endpoint}/>
        {!app&&<CopyField label="Source ID" value={source.id}/>}
        <label className="checkbox"><input type="checkbox" checked={rotate} onChange={e=>setRotate(e.target.checked)}/>Replace {keyLabel.toLowerCase()}</label>
        {rotate&&<p className="danger">Saving will immediately stop the old key from working. Update your {server} with the new key.</p>}
      </>:<p>After saving, copy the connection details to your {server}. {app?
        'Requests will appear in Tickets. Staff notes stay internal.':'New enquiries will appear in Website leads.'}</p>}
      {error&&<p role="alert" className="danger">{error}</p>}
      <div className="form-footer"><button type="button" className="secondary" onClick={()=>show(null)}>Cancel</button>
        <button className="primary" type="submit" disabled={saving||preparing}>
          {saving||preparing?'Saving…':!source?(app?'Create app':'Create source'):rotate?'Replace key and save':'Save changes'}
        </button>
      </div>
    </form>
  </Dialog>
}
