import { ArrowRight, ChevronRight, X, Search } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useWorkspace } from './store'
import { balance, displayStatus, partial } from './billing'
import { day, due, formatDate, money, progress, labels } from './model'
import type { Item, Person, Project, Milestone } from './model'

export function Brand() {
  return <div className="brand"><img src="/byteloop.svg" width="34" height="34" alt=""/>ByteLoop</div>
}
export function Avatar({person}:{person:Person}){
  const initials=person.name.split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()
  return <span className={'avatar '+person.color} role="img" title={person.name} aria-label={person.name} data-initials={initials}/>
}
export function Owner({id,full=false}:{id:string;full?:boolean}){
  const {data}=useWorkspace()
  const person=data.people.find(p=>p.id===id)
  if(!person) return <span className="muted">Unassigned</span>
  return <span className="owner"><Avatar person={person}/>{full && person.name}</span>
}

const marks = [
  <g transform="rotate(-38 18 18)" key="orbit" fill="none" stroke="white" strokeWidth="2.3"><circle cx="18" cy="18" r="10"/><ellipse cx="18" cy="18" rx="14" ry="5.6"/></g>,
  <g key="forma" fill="white">{Array.from({length:12},(_,i)=><rect key={i} x="16" y="5" width="4" height="12" transform={'rotate('+i*30+' 18 18)'}/>)}<circle cx="18" cy="18" r="3"/></g>,
  <g key="luma" fill="white"><path d="M7 22 16 6h5L10 26zM13 27 24 8l3 5-8 14zM22 27l6-10 3 5-3 5z"/></g>,
  <g key="layers" fill="white"><path d="m18 6 13 7-13 7L5 13z"/><path d="m5 18 3-1.7L18 22l10-5.7 3 1.7-13 7z" opacity=".8"/><path d="m5 23 3-1.7L18 27l10-5.7 3 1.7-13 7z" opacity=".6"/></g>,
  <g key="acme" fill="white"><path d="M6 28 17 7h6L12 28zM16 28l7-13 7 13h-6l-1-3-2 3z"/></g>,
  <path key="north" d="m18 4 3.4 10.6L32 18l-10.6 3.4L18 32l-3.4-10.6L4 18l10.6-3.4z" fill="white"/>,
  <g key="studio" fill="white"><rect x="7" y="7" width="10" height="10" rx="5"/><rect x="19" y="19" width="10" height="10" rx="5"/><path d="M19 7h10v10H19zM7 19h10v10H7z"/></g>,
  <path key="cove" d="M27 13a10 10 0 1 0 0 10" stroke="white" strokeWidth="5" fill="none" strokeLinecap="round"/>,
]
export function Mark({project}:{project:Project}){
  const i=project.mark%marks.length
  return <svg className={'mark mark'+i} viewBox="0 0 36 36" aria-hidden="true">{marks[i]}</svg>
}
export function Status({value}:{value:string}){
  const color=['On track','Completed','Resolved','Paid','Won','Running','Active','Qualified'].includes(value)?'green':
    ['At risk','Waiting','Paused','On hold'].includes(value)?'amber':
    ['Overdue','Payment failed','High'].includes(value)?'red':
    ['Closed','Draft','Cancelled','Void'].includes(value)?'gray':
    ['In review','Scheduled','In progress','Contacted','Part paid'].includes(value)?'purple':'blue'
  return <span className={'status '+color}>{value}</span>
}
export function Heading({children,onMore}:{children:ReactNode;onMore?:()=>void}){
  return <div className="block-title"><h2>{children}</h2>{onMore &&
    <button className="link" onClick={onMore}>View all <ArrowRight size={15}/></button>}</div>
}
export function Empty({children}:{children:ReactNode}){
  return <p className="empty">{children}</p>
}
export function ProjectList({list}:{list:Project[]}){
  const {show}=useWorkspace()
  if(!list.length) return <Empty>No matching projects. Try another filter or create a project.</Empty>
  return <div className="project-table">
    <div className="project-grid column-labels"><span>Project</span><span>Status</span><span>Progress</span><span>Due date</span></div>
    {list.map(p=><button className="project-grid row" key={p.id} onClick={()=>show({type:'project',id:p.id})}>
      <span className="subject"><Mark project={p}/><span className="stack"><strong>{p.title}</strong><small>{p.type}</small></span></span>
      <Status value={p.status}/>
      <span className="progress"><span className="track"><span style={{width:progress(p)+'%'}}/></span>{progress(p)}%</span>
      <time className={p.date<day()&&p.status!=='Completed'?'danger':''} dateTime={p.date}>{formatDate(p.date)}</time>
    </button>)}
  </div>
}
export function Timeline({list}:{list:(Milestone & {project:Project})[]}){
  const {show}=useWorkspace()
  if(!list.length) return <Empty>You’re all caught up. There are no open milestones.</Empty>
  return <div className="timeline">
    {list.map(m=><button key={m.id} className={'stop '+(m.date<day()?'late':m.date===day()?'today':'')}
      onClick={()=>show({type:'milestone',id:m.id,projectId:m.project.id})}>
      <span className="marker"/><span className="stack"><strong>{m.title}</strong><small>{m.project.title}</small></span>
      <span className="relative-date" title={formatDate(m.date,true)}>{m.date<day()?'Overdue':due(m.date)}</span>
    </button>)}
  </div>
}
export function ItemList({list,compact=false}:{list:Item[];compact?:boolean}){
  const {show,data}=useWorkspace()
  if(!list.length) return <Empty>No records match this view.</Empty>
  return <div className={compact?'compact':''}>
    {list.map(i=><button className="item-row row" key={i.id} onClick={()=>show({type:'record',id:i.id})}>
      <span className="stack"><strong>{i.kind==='lead'?i.client:i.title}</strong><small>{i.kind==='ticket'?'#'+i.id.slice(0,8)+' · ':i.kind==='invoice'?i.detail+' · ':''}{i.kind==='lead'?i.title:i.client}
        {data.receipts?.[i.id]&&' · '+data.receipts[i.id].source}
        {data.appTickets?.[i.id]&&' · '+data.appTickets[i.id].appName}</small></span>
      {!compact && <><span className="detail-text">{partial(i)?money(balance(i))+' due':
        i.amount!==undefined?money(i.amount,i.currency):i.detail}</span>
        <Owner id={i.owner}/></>}
      <Status value={displayStatus(i)}/>
      <time dateTime={i.date}>{formatDate(i.date)}</time>
      <ChevronRight size={16}/>
    </button>)}
  </div>
}

export function Dialog({title,children,center=false,back}:{title:string;children:ReactNode;center?:boolean;back?:()=>void}){
  const {show,error,saving}=useWorkspace()
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-initial]')?.focus()
    return ()=>dialog.close()
  },[])
  return <dialog className={center?'center-dialog':'sheet'} ref={ref} aria-label={title}
    onCancel={e=>{e.preventDefault();show(null)}} onClick={e=>{if(e.target===ref.current)show(null)}}>
    <div className="dialog-content" aria-busy={saving}>
      <div className="dialog-header">
        {back && <button className="icon" aria-label="Back" onClick={back}><ArrowRight style={{transform:'rotate(180deg)'}}/></button>}
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={()=>show(null)}><X/></button>
      </div>
      {error&&<div className="warning" role="alert">{error}</div>}
      <div inert={saving}>{children}</div>
    </div>
  </dialog>
}
export function Find({value,onChange,placeholder}:{value:string;onChange:(s:string)=>void;placeholder:string}){
  return <label className="find"><Search size={17}/><input type="search" value={value} aria-label={placeholder}
    placeholder={placeholder} onChange={e=>onChange(e.target.value)}/></label>
}
export function itemTitle(item:Item) {
  return labels[item.kind]+(item.kind==='ticket'?' #'+item.id.slice(0,8):'')
}
