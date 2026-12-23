import { ArrowDownRight, ArrowUpRight, FolderKanban, Ticket, Inbox, ReceiptText, Flag, Megaphone, Users, RefreshCcw, CalendarDays } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { active, day, followUpDue, formatDate } from './model'
import type { Section } from './model'
import { useWorkspace } from './store'
import { Heading, ItemList, Owner, ProjectList, Timeline, Empty } from './ui'
import { CreateButton } from './Work'
import { LeadList } from './Leads'
import { useId } from 'react'

type Metric = {
  title:string; value:number; color:string; icon:LucideIcon; history:number[]
  page:Section; filter:string
}

function History({values}:{values:number[]}){
  const fade=useId()
  const min=Math.min(...values), range=Math.max(1,Math.max(...values)-min)
  const coords=values.map((n,i)=>[i*104/(values.length-1),30-26*(n-min)/range])
  let path='M0 '+coords[0][1]
  coords.slice(1).forEach(([x,y],i)=>{
    const [px,py]=coords[i]
    path+=' C'+(px+4)+' '+py+' '+(x-4)+' '+y+' '+x+' '+y
  })
  return <svg className="history" viewBox="0 0 106 40" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
      <stop stopColor="currentColor" stopOpacity=".18"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/>
    </linearGradient></defs>
    <path d={path+' V40 H0Z'} fill={'url(#'+fade+')'}/>
    <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
  </svg>
}
function MetricRow({metrics}:{metrics:Metric[]}){
  const {go,live}=useWorkspace()
  return <div className={'metrics count-'+metrics.length}>
    {metrics.map(({title,value,color,icon:Icon,history,page,filter})=>{
      const delta=value-history[0]
      const change=delta>0?'Up '+delta:delta<0?'Down '+Math.abs(delta):'No change'
      return <button className={'metric '+color} key={title} onClick={()=>go(page,filter)}
        title={live?title:title+' · '+change+' from the sample week’s start'}>
        <span className="metric-label"><Icon size={18}/>{title}</span>
        <span className="figure"><strong>{value}</strong>
          {!live&&delta!==0 && <span className="delta">{delta>0?<ArrowUpRight/>:<ArrowDownRight/>}{Math.abs(delta)}</span>}
        </span>
        {!live&&<History values={[...history,value]}/>}
      </button>
    })}
  </div>
}

function Discussion(){
  const {projects,show}=useWorkspace()
  const messages=projects.flatMap(project=>project.notes.map(n=>({...n,project})))
    .sort((a,b)=>b.time.localeCompare(a.time)).slice(0,4)
  return <section className="block">
    <Heading>Recent discussions</Heading>
    {!messages.length && <Empty>Post a message inside a project to start a discussion.</Empty>}
    {messages.map((m,i)=><button className="discussion-row row" key={i}
      onClick={()=>show({type:'project',id:m.project.id})}>
      <Owner id={m.author}/><span className="stack"><strong>{m.project.title}</strong><small>{m.text}</small></span>
      <small>{new Date(m.time).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})}</small>
    </button>)}
  </section>
}

export default function Overview(){
  const {projects,items,user,milestones,go}=useWorkspace()
  const hour=new Date().getHours()
  const greeting=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening'
  const projectsOpen=projects.filter(p=>p.status!=='Completed')
  const open=items.filter(active)
  const tickets=open.filter(i=>i.kind==='ticket')
  const leads=items.filter(i=>i.kind==='lead')
  const invoices=open.filter(i=>i.kind==='invoice')
  const subscriptions=open.filter(i=>i.kind==='subscription')
  const appointments=milestones.filter(m=>!m.done)
  const project:Metric={title:'Active projects',value:projectsOpen.length,icon:FolderKanban,color:'blue',
    history:[6,6,5,6,6,7,6,6,7,8,7,7],page:'Projects',filter:'Active'}
  const ticket:Metric={title:'Open tickets',value:tickets.length,icon:Ticket,color:'amber',
    history:[8,7,8,6,7,7,5,6,5,4,6,4],page:'Tickets',filter:'Active'}
  const lead:Metric={title:'New leads',value:leads.filter(i=>i.status==='New').length,icon:Inbox,color:'teal',
    history:[7,8,7,9,8,7,10,9,8,10,11,10],page:'Leads',filter:'New'}
  const invoice:Metric={title:'Pending invoices',value:invoices.length,icon:ReceiptText,color:'purple',
    history:[4,3,4,5,4,4,2,3,4,2,2,3],page:'Billing',filter:'Pending invoices'}
  const milestone:Metric={title:'Open milestones',value:appointments.length,icon:Flag,color:'teal',
    history:[18,18,16,17,16,14,14,15,12,14,15,14],page:'Milestones',filter:'Active'}
  const metrics:Record<typeof user.role,Metric[]>={
    Admin:[project,ticket,lead,invoice],Manager:[project,ticket,lead,milestone],
    Team:[project,milestone,{title:'My campaigns',value:items.length,icon:Megaphone,color:'purple',
      history:[1,1,2,2,3,3,2,1,2,2,2,1],page:'Marketing',filter:'All'}],
    Marketing:[
      {title:'Unassigned',value:open.filter(i=>!i.owner).length,icon:Inbox,color:'blue',
        history:[2,1,3,2,1,2,2],page:'Leads',filter:'Unassigned'},
      {title:'My leads',value:open.filter(i=>i.owner===user.id).length,icon:Users,color:'teal',
        history:[1,2,2,2,1,0,1],page:'Leads',filter:'Mine'},
      {title:'Follow-up due',value:open.filter(followUpDue).length,icon:CalendarDays,color:'amber',
        history:[1,1,1,2,1,3,2],page:'Leads',filter:'Follow-up due'},
    ],
    Support:[ticket,lead,{title:'All enquiries',value:leads.length,icon:Users,color:'purple',
      history:[5,6,6,8,8,9,9,9,10,11,11,12],page:'Leads',filter:'All'}],
    Finance:[invoice,{title:'Open subscriptions',value:subscriptions.length,icon:RefreshCcw,color:'blue',
      history:[1,1,2,2,3,3,2,2,2,3,3,2],page:'Billing',filter:'Open subscriptions'}],
  }
  const operational=user.role!=='Finance'&&user.role!=='Support'
  return <>
    <div className="intro"><div>
      <h1>{greeting}, {user.name.split(' ')[0]}</h1>
      <p><CalendarDays size={15}/>{formatDate(day(),true)}</p>
    </div><CreateButton/></div>
    <MetricRow metrics={metrics[user.role]}/>
    {user.role==='Marketing'?<section className="block work-list">
      <Heading onMore={()=>go('Leads')}>Shared lead queue</Heading>
      {open.length?<LeadList list={open.slice(0,8)}/>:<Empty>No open leads. New contacts will appear here.</Empty>}
    </section>:<div className="dashboard">
      {operational ? <>
        <section className="block"><Heading onMore={()=>go('Projects','Active')}>Active projects</Heading>
          <ProjectList list={projectsOpen.slice(0,5)}/></section>
        <section className="block"><Heading onMore={()=>go('Milestones','Active')}>Upcoming milestones</Heading>
          <Timeline list={appointments.slice(0,5)}/></section>
        {user.role==='Team' ? <section className="block"><Heading onMore={()=>go('Marketing')}>My campaigns</Heading>
          <ItemList list={items.slice(0,4)}/></section> : <section className="block"><Heading onMore={()=>go('Tickets','Active')}>Open tickets</Heading>
            <ItemList list={tickets.slice(0,4)}/></section>}
        <Discussion/>
      </> : user.role==='Finance'? <>
        <section className="block"><Heading onMore={()=>go('Billing','Invoices')}>Pending invoices</Heading><ItemList list={invoices}/></section>
        <section className="block"><Heading onMore={()=>go('Billing','Subscriptions')}>Subscriptions</Heading><ItemList compact list={subscriptions}/></section>
      </> : <>
        <section className="block"><Heading onMore={()=>go('Tickets')}>Open tickets</Heading><ItemList list={tickets}/></section>
        <section className="block"><Heading onMore={()=>go('Leads')}>Leads</Heading><ItemList compact list={leads.slice(0,5)}/></section>
      </>}
    </div>}
  </>
}

