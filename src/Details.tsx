import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Check, CheckCircle2, ChevronRight, Circle, Pencil, Plus, Send } from 'lucide-react'
import { day, due, formatDate, id, labels, manages, money, progress, projectStates, projectTypes, roles, statuses } from './model'
import type { Item, Kind, Milestone, Note, Person, Project, Role } from './model'
import { useWorkspace } from './store'
import { Avatar, Dialog, Empty, Mark, Owner, Status, itemTitle } from './ui'

type Fields = (key:string)=>string
function Form({children,label,onSave,onCancel}:{children:ReactNode;label:string;onSave:(get:Fields)=>void;onCancel?:()=>void}){
  const {show,saving}=useWorkspace()
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const values=new FormData(event.currentTarget)
    onSave(k=>String(values.get(k)??'').trim())
  }
  return <form className="form" onSubmit={submit}>
    {children}
    <div className="form-footer"><button className="secondary" type="button" onClick={onCancel??(()=>show(null))}>Cancel</button>
      <button className="primary" type="submit" disabled={saving}>{saving?'Saving…':label}</button></div>
  </form>
}
function TextField({name,label,value='',type='text',required=true}:{name:string;label:string;value?:string;type?:string;required?:boolean}){
  return <label>{label}<input name={name} type={type} defaultValue={value} required={required}
    pattern={type==='text'?'.*\\S.*':undefined} minLength={1} maxLength={100}
    min={type==='date'?'2000-01-01':undefined} max={type==='date'?'2100-12-31':undefined}/></label>
}
function Select({name,label,values,value}:{name:string;label:string;values:readonly string[];value?:string}){
  return <label>{label}<select name={name} defaultValue={value}>{values.map(v=><option key={v}>{v}</option>)}</select></label>
}
function Assignee({value,kind}:{value?:string;kind?:Kind}){
  const {data,user}=useWorkspace()
  const staff=data.people.filter(p=>p.active!==false && (p.role==='Admin'|| (kind==='invoice'||kind==='subscription'?p.role==='Finance':
    p.role==='Manager'|| (kind==='ticket'||kind==='lead'?p.role==='Support':p.role==='Team'))))
  const unavailable=value && !staff.some(p=>p.id===value)
  return <label>Assigned to<select name="owner" required defaultValue={unavailable?'':value??user.id}>
    {unavailable&&<option value="" disabled>Choose an active assignee</option>}
    {staff.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
  </select></label>
}

function Discussion({record}:{record:Project|Item}){
  const {save,panel,saving}=useWorkspace()
  const [text,setText]=useState('')
  const project='milestones' in record
  async function post(e:FormEvent){
    e.preventDefault()
    if(!text.trim()) return
    const note:Note={text:text.trim(),time:new Date().toISOString(),author:''}
    if(await save({type:'note',recordId:record.id,note},project?'Message posted':'Note added',panel))setText('')
  }
  return <div className="thread">
    <h3>{project?'Discussion':'Internal notes'} <small>{record.notes.length}</small></h3>
    {!project&&record.kind==='ticket'&&<small>Only staff can see these notes. The customer receives no message.</small>}
    {record.notes.map((n,i)=><div className="note" key={i}>
      <div><Owner id={n.author} full/><small>{new Date(n.time).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</small></div>
      <p>{n.text}</p></div>)}
    <form onSubmit={post} className="compose">
      <textarea aria-label={project?'Message':'Note'} value={text} disabled={saving} onChange={e=>setText(e.target.value)} maxLength={1500}
        placeholder={project?'Write a message…':'Write an internal note…'} rows={2}/>
      <button className="primary" disabled={saving||!text.trim()} type="submit"><Send/>{project?'Post':'Add note'}</button>
    </form>
  </div>
}

export function ProjectView({project:p}:{project:Project}){
  const {user,show,save,panel}=useWorkspace()
  const canManage=manages(user)
  return <Dialog title="Project details"><div className="details">
    <div className="summary"><Mark project={p}/><div><h2>{p.title}</h2><small>{p.client} · {p.type}</small></div>
      {canManage && <button className="secondary" onClick={()=>show({type:'editProject',id:p.id})}><Pencil/>Edit</button>}</div>
    <dl><dt>Status</dt><dd><Status value={p.status}/></dd><dt>Project lead</dt><dd><Owner id={p.owner} full/></dd>
      <dt>Due date</dt><dd>{formatDate(p.date,true)}</dd></dl>
    <div className="group-title"><h3>Milestones <small>{progress(p)}%</small></h3>
      {canManage && <button className="link" onClick={()=>show({type:'milestone',projectId:p.id})}><Plus size={16}/>Add milestone</button>}</div>
    {!p.milestones.length && <Empty>There are no milestones yet.</Empty>}
    {[...p.milestones].sort((a,b)=>a.date.localeCompare(b.date)).map(m=><div className="milestone-detail" key={m.id}>
      <button className="icon" aria-label={(m.done?'Reopen ':'Complete ')+m.title} disabled={!canManage&&m.owner!==user.id}
        onClick={()=>save({type:'milestone',projectId:p.id,milestone:{...m,done:!m.done}},m.done?'Milestone reopened':'Milestone completed',panel)}>
        {m.done?<CheckCircle2 className="done-icon"/>:<Circle/>}</button>
      <button onClick={()=>show({type:'milestone',id:m.id,projectId:p.id})}>
        <span className={m.done?'muted':''}>{m.title}</span><Owner id={m.owner}/>
        <time className={m.date<day()&&!m.done?'danger':''}>{due(m.date)}</time>
      </button>
    </div>)}
    <Discussion record={p}/>
  </div></Dialog>
}
export function ProjectForm({project:p}:{project?:Project}){
  const {show,save,data}=useWorkspace()
  const back=p?()=>show({type:'project',id:p.id}):undefined
  function submit(get:Fields){
    const project:Project={id:p?.id??id(),version:p?.version,mark:p?.mark??data.projects.length,notes:p?.notes??[],milestones:p?.milestones??[],
      title:get('title'),client:get('client'),type:get('type'),owner:get('owner'),date:get('date'),status:get('status')}
    save({type:'project',project},p?'Project updated':'Project created',{type:'project',id:project.id})
  }
  const open=p?.milestones.some(m=>!m.done)
  return <Dialog title={p?'Edit project':'New project'} back={back}>
    <Form label={p?'Save changes':'Create project'} onSave={submit} onCancel={back}>
      <TextField label="Project name" name="title" value={p?.title}/>
      <TextField label="Client" name="client" value={p?.client}/>
      <Select label="Project type" name="type" value={p?.type} values={projectTypes}/>
      <Assignee value={p?.owner}/>
      <TextField label="Due date" name="date" type="date" value={p?.date??day(14)}/>
      <Select label="Status" name="status" value={p?.status} values={open?projectStates.slice(0,-1):projectStates}/>
      {open && <small>Finish all milestones before marking the project complete.</small>}
    </Form>
  </Dialog>
}
export function MilestoneForm({project:p,milestone:m}:{project?:Project;milestone?:Milestone}){
  const {user,save,show,projects}=useWorkspace()
  const back=p?()=>show({type:'project',id:p.id}):undefined
  function submit(get:Fields){
    const milestone={id:m?.id??id(),version:m?.version,title:get('title'),owner:get('owner'),date:get('date'),done:get('done')==='on'}
    const projectId=p?.id??get('projectId')
    save({type:'milestone',projectId,milestone},m?'Milestone updated':'Milestone assigned',{type:'project',id:projectId})
  }
  return <Dialog title={m?'Milestone details':'New milestone'} back={back}>
    {p && <button className="project-link" onClick={back}><Mark project={p}/>{p.title}<ChevronRight size={17}/></button>}
    {manages(user)?<Form label={m?'Save changes':'Assign milestone'} onSave={submit} onCancel={back}>
      {!p && <label>Project<select required name="projectId">
        {projects.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}</select></label>}
      <TextField label="Milestone name" name="title" value={m?.title}/>
      <Assignee value={m?.owner??p?.owner}/>
      <TextField label="Due date" name="date" type="date" value={m?.date??p?.date??day(7)}/>
      <label className="checkbox"><input name="done" type="checkbox" defaultChecked={m?.done}/>Completed</label>
    </Form>:m&&p&&<div className="details"><h2>{m.title}</h2><Owner id={m.owner} full/><p>Due {formatDate(m.date,true)}</p>
      <Status value={m.done?'Completed':'Open'}/>
      {user.id===m.owner&&<div className="actions"><button className="primary"
        onClick={()=>save({type:'milestone',projectId:p.id,milestone:{...m,done:!m.done}},'Milestone updated',{type:'project',id:p.id})}>
        <Check/>{m.done?'Reopen milestone':'Complete milestone'}</button></div>}</div>}
  </Dialog>
}

const fields:Record<Kind,string[]>={
  campaign:['Campaign name','Client','Channel','Launch date','Brief'],
  ticket:['Subject','Customer','Priority','Due date','Customer message'],
  lead:['Service requested','Contact name','Email address','Submission date','Website message'],
  invoice:['Description','Client','Invoice number','Due date','Billing notes'],
  subscription:['Plan','Client','Billing cycle','Renewal date','Subscription notes'],
}

export function RecordView({item:i}:{item:Item}){
  const {show,data,items,user,live,go}=useWorkspace()
  const receipt=data.receipts?.[i.id]
  const ticket=data.appTickets?.[i.id]
  const campaign=receipt?.campaignId&&items.find(c=>c.id===receipt.campaignId&&c.kind==='campaign')
  const leads=i.kind==='campaign'&&live&&manages(user)
    ?Object.values(data.receipts??{}).filter(r=>r.campaignId===i.id).length:null
  const [,client,detail,date,description]=fields[i.kind]
  return <Dialog title={itemTitle(i)}><div className="details">
    <div className="summary"><h2>{i.title}</h2><button className="secondary" onClick={()=>show({type:'editItem',id:i.id,kind:i.kind})}><Pencil/>Edit</button></div>
    <dl><dt>Status</dt><dd><Status value={i.status}/></dd><dt>{client}</dt><dd>{i.client}</dd>
      {ticket&&<>
        <dt>Email address</dt><dd>{ticket.email}</dd>
        <dt>App</dt><dd>{ticket.appName}</dd>
        <dt>Requester ID</dt><dd>{ticket.requesterId}</dd>
        <dt>Request ID</dt><dd>{ticket.externalId}</dd>
        <dt>Received</dt><dd><time dateTime={ticket.receivedAt}>
          {new Date(ticket.receivedAt).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})}</time></dd>
      </>}
      <dt>{detail}</dt><dd>{i.detail}</dd>
      {receipt?<><dt>Received</dt><dd><time dateTime={receipt.receivedAt}>
        {new Date(receipt.receivedAt).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})}</time></dd>
        {receipt.phone&&<><dt>Phone</dt><dd>{receipt.phone}</dd></>}
        <dt>Source</dt><dd>{receipt.source}</dd>
        <dt>Submission ID</dt><dd>{receipt.submissionId}</dd>
        {campaign&&<><dt>Campaign</dt><dd><button className="link campaign-link"
          onClick={()=>show({type:'record',id:campaign.id})}>{campaign.title}</button></dd></>}
        <dt>Marketing consent</dt><dd>{receipt.marketingConsent?'Opted in':'Not opted in'}</dd>
        <dt>Notice version</dt><dd>{receipt.noticeVersion}</dd>
      </>:<><dt>{date}</dt><dd>{formatDate(i.date,true)}</dd></>}
      {leads!==null&&<><dt>Website leads</dt><dd><button className="link"
        onClick={()=>go('Website leads','campaign/'+i.id)}>View leads ({leads})</button></dd></>}
      {i.amount!==undefined&&<><dt>Amount</dt><dd>{money(i.amount)}</dd></>}
      <dt>Assigned to</dt><dd><Owner id={i.owner} full/></dd></dl>
    {i.description && <><h3>{description}</h3><p>{i.description}</p></>}
    <Discussion record={i}/>
  </div></Dialog>
}
export function RecordForm({kind,item:i}:{kind:Kind;item?:Item}){
  const {save,show,user,live,data}=useWorkspace()
  const submitted=i&&data.receipts?.[i.id]
  const ticket=i&&data.appTickets?.[i.id]
  const [title,client,detail,date,description]=fields[kind]
  const back=i?()=>show({type:'record',id:i.id}):undefined
  const billing=kind==='invoice'||kind==='subscription'
  function submit(get:Fields){
    const item:Item=i&&(submitted||ticket)?{...i,owner:get('owner'),status:get('status'),
        ...(ticket?{detail:get('detail'),date:get('date')}:{})}:
      {kind,id:i?.id??(live?id():id().slice(0,8)),version:i?.version,notes:i?.notes??[],owner:get('owner')||user.id,
      title:get('title'),client:get('client'),date:get('date'),detail:get('detail'),status:get('status'),
      description:get('description'),amount:billing?Math.round(Number(get('amount'))*100):undefined}
    save({type:'item',item},labels[kind]+(i?' updated':' created'),{type:'record',id:item.id})
  }
  return <Dialog title={(i?'Edit ':'New ')+labels[kind].toLowerCase()} back={back}>
    <Form label={i?'Save changes':'Create '+labels[kind].toLowerCase()} onSave={submit} onCancel={back}>
      {i&&(submitted||ticket)?<><h3>{i.title} · {i.client}</h3>
        <p>The original submission from {ticket?.appName??submitted?.source} is read-only. Add corrections in internal notes.</p>
        {ticket&&<>
          <Select name="detail" label={detail} value={i.detail} values={['Normal','High','Low']}/>
          <TextField label={date} type="date" name="date" value={i.date}/>
        </>}
        <Assignee value={i.owner} kind={kind}/>
      </>:user.role==='Team'?<h3>{i?.title}</h3>:<>
        <TextField label={title} name="title" value={i?.title}/>
        <TextField label={client} name="client" value={i?.client}/>
        {kind==='ticket'||kind==='subscription'?
          <Select name="detail" label={detail} value={i?.detail} values={kind==='ticket'?['Normal','High','Low']:['Monthly','Quarterly','Yearly']}/>:
          <TextField label={detail} name="detail" value={i?.detail} type={kind==='lead'?'email':'text'}/>}
        {billing&&<label>Amount (USD)<input type="number" min="0.01" max="999999999" step="0.01" name="amount" required defaultValue={i?.amount?i.amount/100:''}/></label>}
        <TextField label={date} type="date" name="date" value={i?.date??day(kind==='lead'?0:7)}/>
        <Assignee value={i?.owner} kind={kind}/>
        <label>{description}<textarea rows={3} name="description" defaultValue={i?.description} maxLength={2000}/></label>
      </>}
      <Select label="Status" name="status" value={i?.status} values={statuses[kind]}/>
    </Form>
  </Dialog>
}

export function MemberForm({person}:{person?:Person}){
  const {user,save,live}=useWorkspace()
  function submit(get:Fields){
    save({type:'person',email:get('email'),person:{id:person?.id??id(),name:get('name'),
      version:person?.version,active:!live||!person||person.id===user.id||get('active')==='on',
      role:(get('role')||'Admin') as Role,color:person?.color??'teal'}},
      person?'Member updated':live?'Member added':'Demo member added')
  }
  return <Dialog title={person?'Member details':'Add member'}>
    {user.role==='Admin'?<Form label={person?'Save changes':'Add member'} onSave={submit}>
      <TextField name="name" label="Full name" value={person?.name}/>
      {live&&!person&&<TextField name="email" label="Work email" type="email"/>}
      {person?.id===user.id?<p>Your current administrator role is locked.</p>:
        <Select label="Role" name="role" values={roles} value={person?.role??'Team'}/>}
      {live?person?person.id!==user.id&&<>
        <label className="checkbox"><input name="active" type="checkbox" defaultChecked={person.active}/>Active member</label>
        <small>Clearing this removes workspace access. Existing assignments and messages stay on file.</small>
      </>:<small>Invite this person in Supabase Auth first, then enter the same email here to grant workspace access.</small>
        :<small>Demo roles change which records this account can open. No invitations are sent.</small>}
    </Form>:person&&<div className="details"><Avatar person={person}/><h2>{person.name}</h2><p>{person.role}</p></div>}
  </Dialog>
}
