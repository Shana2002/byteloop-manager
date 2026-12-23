import { useState } from 'react'
import { Plus, CheckCircle2, Circle, ChevronRight, RotateCcw, LogOut, ArrowLeftRight } from 'lucide-react'
import { useWorkspace } from './store'
import { Connections } from './Connections'
import { BillingSummary } from './BillingPanels'
import { LeadList } from './Leads'
import { overdue, partial } from './billing'
import { Avatar, Owner, Empty, Find, ItemList, ProjectList } from './ui'
import { active, day, due, followUpDue, labels, leadSearchText, manages, projectStates, sections, statuses } from './model'
import type { Section, Kind } from './model'

const kindFor:Partial<Record<Section,Kind>>={
  Marketing:'campaign',Tickets:'ticket',Leads:'lead',Billing:'invoice',
}
export function CreateButton(){
  const {target:{page},user,show}=useWorkspace()
  if(user.role==='Team' || page==='Settings' || page==='Team'&&user.role!=='Admin') return null
  const current=page==='Overview'?(user.role==='Support'?'Tickets':user.role==='Finance'?'Billing':
    user.role==='Marketing'?'Leads':'Projects'):page
  const kind=kindFor[current]
  if(kind) return <div className="create">
    {current==='Billing' && <button className="secondary" onClick={()=>show({type:'editItem',kind:'subscription'})}>
      <Plus/>Subscription</button>}
    <button className="primary" onClick={()=>show({type:'editItem',kind})}><Plus/>New {labels[kind].toLowerCase()}</button>
  </div>
  const type=current==='Projects'?'editProject':current==='Milestones'?'milestone':'person'
  return <button className="primary" onClick={()=>show({type})}><Plus/>
    {type==='editProject'?'New project':type==='milestone'?'New milestone':'Add member'}
  </button>
}

export function Work(){
  const {target:{page,filter},go,show,user,projects,items,milestones,data,live}=useWorkspace()
  const [query,setQuery]=useState('')
  const kind=kindFor[page]
  const options=page==='Billing'?['Invoices','Subscriptions','Pending invoices','Open subscriptions',
    'Draft','Issued','Part paid','Overdue','Paid','Void',...statuses.subscription]:
    page==='Projects'?['Active',...projectStates]:
    page==='Milestones'?['Active','Mine','Overdue','Completed']:
    kind==='lead'?['Active','Unassigned','Mine','Follow-up due',...statuses.lead,
      ...(user.role==='Marketing'?[]:['From website','Manual'])]:
    kind?['Active',...statuses[kind],...(kind==='ticket'&&live?['From app','Manual']:[])]:[]
  const apps=kind==='ticket'&&live?new Map(Object.values(data.appTickets??{}).map(t=>[t.appId,t.appName])):new Map<string,string>()
  const campaigns=kind==='lead'&&live&&manages(user)?items.filter(i=>i.kind==='campaign'):[]
  const matches=(...fields:string[])=>fields.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const projectList=projects.filter(p=>matches(p.title,p.type,p.client) &&
    (filter==='All' || (filter==='Active'?p.status!=='Completed':p.status===filter)))
  const milestoneList=milestones.filter(m=>matches(m.title,m.project.title) &&
    (filter==='All' || (filter==='Completed'?m.done:!m.done &&
      (filter==='Active'||filter==='Mine'&&m.owner===user.id||filter==='Overdue'&&m.date<day()))))
  const itemList=items.filter(i=>{
    if(sections[i.kind]!==page)return false
    const receipt=data.receipts?.[i.id]
    const ticket=data.appTickets?.[i.id]
    if(!matches(i.title,i.client,i.detail,i.kind==='ticket'?'#'+i.id:i.id,i.description,i.kind==='lead'?leadSearchText(i,receipt):'',
      ticket?.appName??'',ticket?.externalId??'',ticket?.email??'',ticket?.requesterId??''))return false
    if(i.kind==='ticket'){
      if(filter==='From app')return !!ticket
      if(filter==='Manual')return !ticket
      if(filter.startsWith('app/'))return ticket?.appId===filter.slice(4)
    }
    if(i.kind==='lead'){
      if(filter==='Unassigned')return active(i)&&!i.owner
      if(filter==='Mine')return active(i)&&i.owner===user.id
      if(filter==='Follow-up due')return followUpDue(i)
      if(filter==='From website')return !!receipt
      if(filter==='Manual')return !receipt
      if(filter.startsWith('campaign/'))return receipt?.campaignId===filter.slice(9)
    }
    if(i.kind==='invoice'&&filter==='Overdue')return overdue(i)
    if(i.kind==='invoice'&&filter==='Part paid')return partial(i)
    if(page==='Billing'&&filter==='Active')return i.kind==='subscription'&&i.status==='Active'
    return filter==='All'||filter==='Active'&&active(i)||filter===i.status||
      i.kind==='invoice'&&(filter==='Invoices'||filter==='Pending invoices'&&active(i))||
      i.kind==='subscription'&&(filter==='Subscriptions'||filter==='Open subscriptions'&&active(i))
  })
  const people=data.people.filter(p=>matches(p.name,p.role))
  const total=page==='Projects'?projectList.length:page==='Milestones'?milestoneList.length:page==='Team'?people.length:itemList.length
  const title=page==='Marketing'?'Marketing campaigns':page
  return <>
    <div className="intro">
      <h1>{title}</h1>
      <CreateButton/>
    </div>
    <section className="block work-list">
      {page==='Billing'&&<BillingSummary/>}
      <div className="toolbar">
        <Find placeholder={'Search '+title.toLowerCase()} value={query} onChange={setQuery}/>
        <span className="grow"/>
        <small aria-live="polite">{total} {total===1?'result':'results'}</small>
        {!!options.length && <select aria-label="Filter records" value={filter} onChange={e=>go(page,e.target.value)}>
          {['All',...options].map(o=><option key={o}>{o}</option>)}
          {!!apps.size&&<optgroup label="Apps">
            {[...apps].map(([id,name])=><option key={id} value={'app/'+id}>{name}</option>)}
          </optgroup>}
          {!!campaigns.length&&<optgroup label="Campaigns">
            {campaigns.map(c=><option key={c.id} value={'campaign/'+c.id}>{c.title} · {c.client}</option>)}
          </optgroup>}
        </select>}
      </div>
      {page==='Leads'&&!total&&!query&&filter==='All'?<Empty>Select New lead to add your first contact.</Empty>:
        !total?<Empty>No results. Try another search or filter.</Empty>:
        page==='Leads'?<LeadList list={itemList}/>:
        page==='Projects'?<ProjectList list={projectList}/>:
        page==='Milestones'?milestoneList.map(m=>
          <button className="row milestone-row" key={m.id} onClick={()=>show({type:'milestone',projectId:m.project.id,id:m.id})}>
            {m.done?<CheckCircle2 className="done-icon"/>:<Circle/>}
            <span className="stack"><strong>{m.title}</strong><small>{m.project.title}</small></span>
            <Owner id={m.owner} full/><time className={m.date<day()&&!m.done?'danger':''}>{due(m.date)}</time>
            <ChevronRight size={16}/>
          </button>):
        page==='Team'?people.map(p=><button key={p.id} className="row person-row" onClick={()=>show({type:'person',id:p.id})}>
          <Avatar person={p}/><strong>{p.name}{user.id===p.id?' (you)':''}</strong>
          <span>{p.role}{p.active===false?' · Inactive':''}</span><ChevronRight size={16}/>
        </button>):<ItemList list={itemList}/>}
    </section>
    {page==='Projects'&&manages(user)&&<p className="hint">Open a project to assign milestones and join the discussion.</p>}
  </>
}

export function Settings(){
  const {user,show,signIn,live,data}=useWorkspace()
  return <>
    <div className="intro"><h1>Settings</h1></div>
    <section className="block settings">
      <div className="person-row"><Avatar person={user}/><strong>{user.name}</strong><span>{user.role}</span></div>
      {live?<><h2>{data.workspaceName}</h2>
        <p>Your work is shared with authorized staff and saved to Supabase. Connected apps can submit tickets and website forms can send leads. Billing records LKR payments manually. ByteLoop never charges clients.</p>
        <button className="secondary" onClick={()=>signIn('')}><LogOut/>Sign out</button>
      </>:<>
      <p>This demo workspace saves sample data in this browser. All demo accounts share the same records. Use sample information only.</p>
      <div className="actions"><button className="secondary" onClick={()=>show({type:'account'})}><ArrowLeftRight/>Switch account</button>
        <button className="secondary" onClick={()=>signIn('')}><LogOut/>Sign out</button></div>
      <hr/>
      <h2>Demo data</h2><p>Ticket and website entries simulate external submissions. Billing uses Sri Lankan rupees. No messages or payments are sent.</p>
      <p>Overview trends compare the current counts with illustrative activity from a sample week.</p>
      {user.role==='Admin' && <button className="secondary danger" onClick={()=>show({type:'reset'})}><RotateCcw/>Reset demo data</button>}
      </>}
    </section>
    {live&&user.role==='Admin'&&<><Connections type="supportApp"/><Connections type="source"/></>}
  </>
}
