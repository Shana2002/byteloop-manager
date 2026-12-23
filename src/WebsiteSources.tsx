import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, ChevronRight, Copy, Globe, Plus } from 'lucide-react'
import { id } from './model'
import type { Person, WebsiteSource } from './model'
import { useWorkspace } from './store'
import { Dialog, Status } from './ui'
import { enquiryUrl } from './supabase'

const canReceive=(person:Person)=>person.active!==false&&['Admin','Manager','Support'].includes(person.role)

export function WebsiteSources(){
  const {show,data}=useWorkspace()
  return <section className="block website-sources">
    <div className="block-title"><h2>Website sources</h2>
      <button className="link" onClick={()=>show({type:'source'})}><Plus size={16}/>Add source</button>
    </div>
    <p>Connect a website form through its server and choose who receives each new lead.</p>
    {data.sources?.map(source=>{
      const person=data.people.find(p=>p.id===source.owner)
      const ready=person&&canReceive(person)
      return <button key={source.id} className="row source-row" onClick={()=>show({type:'source',id:source.id})}>
        <Globe size={19}/><span className="stack"><strong>{source.name}</strong>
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

export function SourceForm({source}:{source?:WebsiteSource}){
  const {data,user,items,panel,show,save,saving}=useWorkspace()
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
      const updated:WebsiteSource={
        id:source?.id??crypto.randomUUID(),version:source?.version??0,name:get('name'),
        owner:get('owner'),campaignId:get('campaign')||null,enabled:!source||form.has('enabled'),
      }
      // Generate the key once in this admin session. Only its digest reaches the staff RPC.
      const token=!source||rotate?'bl_'+id()+id():''
      let keyHash
      if(token){
        const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))
        keyHash=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
      }
      const saved=await save({type:'websiteSource',source:updated,keyHash},token?'':'Website source updated',token?panel:null)
      if(saved&&token)setIssued({id:updated.id,token})
    }catch{
      setError('Could not prepare a key. Open ByteLoop over HTTPS or on localhost and try again.')
    }finally{setPreparing(false)}
  }
  if(issued)return <Dialog title="Website connection" key="issued"><div className="form">
    <p role="status">Save the source key now. You can replace it later, but you can’t view it again.</p>
    <CopyField label="Endpoint" value={enquiryUrl}/>
    <CopyField label="Source ID" value={issued.id}/>
    <CopyField label="Source key" value={issued.token}/>
    <p>Send the key in the X-ByteLoop-Key header from your website server. Keep it out of browser code and public forms.</p>
    <div className="form-footer"><button className="primary" onClick={()=>show(null)}>Done</button></div>
  </div></Dialog>
  return <Dialog title={source?'Edit website source':'Add website source'}>
    <form className="form" onSubmit={submit}>
      <label>Source name<input name="name" defaultValue={source?.name} placeholder="Main contact form" required maxLength={80} pattern=".*\S.*"/></label>
      <label>Assigned to<select name="owner" defaultValue={source?.owner??user.id} required>
        {invalidOwner&&<option value={source.owner}>Previous owner unavailable</option>}
        {owners.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}
      </select></label>
      <label>Campaign (optional)<select name="campaign" defaultValue={source?.campaignId??''}>
        <option value="">No campaign</option>
        {items.filter(i=>i.kind==='campaign').map(i=><option key={i.id} value={i.id}>{i.title} · {i.client}</option>)}
      </select></label>
      {source?<><small>Routing changes apply to future submissions.</small>
        <label className="checkbox"><input type="checkbox" name="enabled" defaultChecked={source.enabled}/>Accept submissions</label>
        <CopyField label="Endpoint" value={enquiryUrl}/>
        <CopyField label="Source ID" value={source.id}/>
        <label className="checkbox"><input type="checkbox" checked={rotate} onChange={e=>setRotate(e.target.checked)}/>Replace source key</label>
        {rotate&&<p className="danger">Saving will immediately stop the old key from working. Update your website server with the new key.</p>}
      </>:<p>After saving, copy the connection details to your website server. New enquiries will appear in Website leads.</p>}
      {error&&<p role="alert" className="danger">{error}</p>}
      <div className="form-footer"><button type="button" className="secondary" onClick={()=>show(null)}>Cancel</button>
        <button className="primary" type="submit" disabled={saving||preparing}>
          {saving||preparing?'Saving…':!source?'Create source':rotate?'Replace key and save':'Save changes'}
        </button>
      </div>
    </form>
  </Dialog>
}
