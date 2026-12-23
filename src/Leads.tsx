import { useRef, useState } from 'react'
import { ChevronRight, Mail, MapPin, Phone } from 'lucide-react'
import { active, contactError, day, due, formatDate, id, leadOwner, statuses } from './model'
import type { Item } from './model'
import { Form, Select, TextField } from './Fields'
import type { Fields } from './Fields'
import { useWorkspace } from './store'
import { Dialog, Owner, Status } from './ui'

export function LeadList({list}:{list:Item[]}){
  const {data,show}=useWorkspace()
  return <>
    <div className="lead-grid column-labels">
      <span>Contact</span><span>Phone or email</span><span>Assigned to</span><span>Status</span><span>Follow-up</span>
    </div>
    {list.map(i=>{
      const receipt=data.receipts?.[i.id]
      const next=active(i)&&i.followUp
      return <button className="row item-row lead-grid" key={i.id} onClick={()=>show({type:'record',id:i.id})}>
        <span className="stack lead-name">
          <strong>{i.client}{i.company&&' · '+i.company}</strong>
          <small>{i.title}{receipt&&' · '+receipt.source}</small>
        </span>
        <span className="stack lead-contact">
          <span>{i.phone||receipt?.phone||i.detail}</span>
          {i.location&&<small>{i.location}</small>}
        </span>
        {i.owner?<Owner id={i.owner} full/>:<span className="owner muted">Unassigned</span>}
        <Status value={i.status}/>
        {next?<time dateTime={next} className={next<day()?'danger':''} title={formatDate(next,true)}>
          {next<day()?'Overdue · ':''}{due(next)}</time>:<span className="muted no-follow-up">—</span>}
        <ChevronRight size={16}/>
      </button>
    })}
  </>
}

export function LeadContact({item,phone}:{item:Item;phone?:string}){
  const number=phone?.replace(/[^0-9+]/g,'')
  return <>
    {phone&&<><dt>Phone</dt><dd>{number&&/^[+]?\d+$/.test(number)?
      <a className="contact-link" href={'tel:'+number}><Phone size={15}/>{phone}</a>:phone}</dd></>}
    {item.detail&&<><dt>Email address</dt><dd><a className="contact-link"
      href={'mailto:'+encodeURIComponent(item.detail).replace('%40','@')}><Mail size={15}/>{item.detail}</a></dd></>}
    {item.location&&<><dt>Location</dt><dd><a className="contact-link" target="_blank" rel="noreferrer"
      href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(item.location)}>
      <MapPin size={15}/>{item.location}</a></dd></>}
    {item.leadSource&&<><dt>Lead source</dt><dd>{item.leadSource}</dd></>}
    {item.followUp&&active(item)&&<><dt>Follow-up</dt><dd>
      <time dateTime={item.followUp} className={item.followUp<day()?'danger':''}>
        {item.followUp<day()?'Overdue · ':''}{formatDate(item.followUp,true)}
      </time>
    </dd></>}
  </>
}

export function LeadForm({item}:{item?:Item}){
  const {data,user,live,show,save}=useWorkspace()
  const [error,setError]=useState('')
  const phoneField=useRef<HTMLInputElement>(null)
  const back=item?()=>show({type:'record',id:item.id}):undefined
  const owners=data.people.filter(p=>leadOwner(p,user))
  const owner=owners.find(p=>p.id===item?.owner)
  const [assigned,setAssigned]=useState(owner?.id??'')
  function submit(get:Fields){
    const status=get('status')||'New'
    const followUp=['Closed','Won'].includes(status)?'':get('followUp')
    const phone=get('phone'),detail=get('detail')
    const problem=contactError(phone,detail)
    if(problem){
      setError(problem)
      phoneField.current?.focus()
      return
    }
    const lead:Item={kind:'lead',id:item?.id??id(),version:item?.version,notes:item?.notes??[],
      client:get('client'),company:get('company'),phone,detail,location:get('location'),
      title:get('title')||'General enquiry',leadSource:get('leadSource'),description:get('description'),
      owner:get('owner'),date:get('date')||day(),status,followUp}
    save({type:'item',item:lead},item?'Lead updated':'Lead created',{type:'record',id:lead.id})
  }
  if(live&&!data.leadContacts)return <Dialog title="Lead setup required" back={back}>
    <p className="details">Ask your administrator to apply the manual leads migration, then refresh the workspace.</p>
  </Dialog>
  const assignment=<div className="lead-pair">
    <label>Assigned to<select name="owner" value={assigned} onChange={e=>setAssigned(e.target.value)}>
      <option value="">Marketing queue</option>
      {owners.map(p=><option key={p.id} value={p.id}>{p.name} · {p.role}</option>)}
    </select></label>
    <TextField name="followUp" label="Follow-up date (optional)" type="date" required={false} value={item?item.followUp:day()}/>
    <small>{assigned?'Marketing can see this lead. A new assignment sends an in-app alert.':
      'Anyone in Marketing can claim this lead.'}</small>
  </div>
  return <Dialog title={item?'Edit lead':'New lead'} back={back}>
    <Form onSave={submit} onCancel={back} label={item?'Save changes':'Create lead'}>
      {item&&<div className="lead-pair">
        <Select name="status" label="Status" values={statuses.lead} value={item.status}/>
        <TextField name="date" label="Date added" type="date" value={item.date}/>
      </div>}
      {item&&assignment}
      <div className="lead-pair">
        <TextField name="client" label="Contact name" value={item?.client}/>
        <TextField name="company" label="Company (optional)" required={false} value={item?.company}/>
      </div>
      <div className="lead-pair" onChange={()=>setError('')}>
        <label>Phone number<input name="phone" type="tel" ref={phoneField} defaultValue={item?.phone}
          maxLength={32} aria-describedby="contact-hint"/></label>
        <label>Email address<input name="detail" type="email" defaultValue={item?.detail}
          maxLength={100} aria-describedby="contact-hint"/></label>
        {error?<small id="contact-hint" role="alert" className="danger">{error}</small>:
          <small id="contact-hint">Include a phone number, an email address or both.</small>}
      </div>
      <label>Location (optional)<input name="location" defaultValue={item?.location}
        placeholder="City or street address" maxLength={300}/></label>
      <div className="lead-pair">
        <TextField name="title" label="Service of interest (optional)" value={item?.title} required={false}/>
        <label>Lead source (optional)<input name="leadSource" defaultValue={item?.leadSource}
          placeholder="Referral, event, social media" maxLength={100}/></label>
      </div>
      <label>Details (optional)<textarea name="description" rows={3} defaultValue={item?.description}
        placeholder="What do they need? When is a good time to call?" maxLength={2000}/></label>
      {!item&&assignment}
    </Form>
  </Dialog>
}
