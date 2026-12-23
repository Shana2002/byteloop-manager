import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  ArrowRight, Bell, Check, ChevronRight, ChevronsUpDown, CreditCard, Flag,
  FolderKanban, Inbox, LayoutGrid, LogOut, Megaphone, Menu, PanelLeft, Search,
  RefreshCw, Settings as SettingsIcon, Ticket, Users, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { active, allowed, manages, update, workspace } from './model'
import { inbox } from './inbox'
import type { Inbox as InboxData, WorkRow } from './inbox'
import { Notifications } from './Notifications'
import { ConnectionForm } from './Connections'
import { BillingForm, PaymentForm } from './BillingPanels'
import type { Action, Data, Person, Section } from './model'
import { Context, restore, sessionKey, storageKey, useWorkspace } from './store'
import type { Panel, Target } from './store'
import { Avatar, Brand, Dialog, Empty } from './ui'
import { MemberForm, MilestoneForm, ProjectForm, ProjectView, RecordForm, RecordView } from './Details'
import { Settings, Work } from './Work'
import Overview from './Overview'
import { AuthPage } from './Auth'
import { AccessError, addMember, requestWorkspace, supabase } from './supabase'

const icons:Record<Section,LucideIcon>={
  Overview:LayoutGrid,Projects:FolderKanban,Milestones:Flag,Marketing:Megaphone,Tickets:Ticket,
  Leads:Inbox,Billing:CreditCard,Team:Users,Settings:SettingsIcon,
}
const navigation:{group:string;pages:Section[]}[]=[
  {group:'Workspace',pages:['Overview','Projects','Milestones','Marketing']},
  {group:'Operations',pages:['Tickets','Leads','Billing']},
  {group:'Organization',pages:['Team','Settings']},
]
const home:Target={page:'Overview',filter:'All'}

function SideNav(){
  const {target,user,go,show,items,live}=useWorkspace()
  const open=items.filter(i=>i.kind==='ticket'&&active(i)).length
  return <div className="nav-inner">
    <Brand/>
    <nav aria-label="Main">
      {navigation.map(group=>{
        const available=group.pages.filter(page=>allowed(user,page))
        return available.length>0 && <div key={group.group} className="nav-group">
          <div className="nav-label">{group.group}</div>
          {available.map(page=>{
            const Icon=icons[page]
            return <button key={page} onClick={()=>go(page)} aria-current={page===target.page?'page':undefined}>
              <Icon/>{page}{page==='Tickets'&&open>0&&<span className="count">{open}</span>}
            </button>
          })}
        </div>
      })}
    </nav>
    <div className="nav-foot">
      <button className="account" onClick={()=>show({type:'account'})}
        aria-label={user.name+' '+user.role+' · '+(live?'Account and sign out':'Switch account or sign out')}>
        <span aria-hidden="true"><Avatar person={user}/></span><span className="stack"><strong>{user.name}</strong>{' '}
          <small>{user.role}</small></span><ChevronsUpDown size={17}/>
      </button>
    </div>
  </div>
}

function Finder({records}:{records:WorkRow[]}){
  const ctx=useWorkspace()
  const [query,setQuery]=useState('')
  const rows=records.filter(r=>[r.title,r.description,r.searchText].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  return <Dialog title="Search workspace" center>
    <div className="search-field"><Search size={19}/><input type="search" data-initial
      onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();ctx.show(null)}}}
      aria-label="Search workspace" value={query} placeholder="Search by title, client or ticket number" onChange={e=>setQuery(e.target.value)}/></div>
    {!rows.length && <Empty>No matches. Try another name or number.</Empty>}
    {rows.map(r=><button key={r.panel.type+r.panel.id} className="result row" onClick={()=>ctx.show(r.panel)}>
      <span className="stack"><strong>{r.title}</strong><small>{r.description}</small></span><ChevronRight size={16}/>
    </button>)}
  </Dialog>
}
function Accounts({data,current,signIn}:{data:Data;current?:string;signIn:(id:string)=>void}){
  return <div className="accounts">
    <p>Choose a staff account to explore the demo with its role permissions.</p>
    {data.people.map(p=><button className="person-row row" key={p.id} onClick={()=>signIn(p.id)}>
      <Avatar person={p}/><strong>{p.name}</strong><span>{p.role}</span>
      {p.id===current?<Check size={17}/>:<ArrowRight size={17}/>}
    </button>)}
    {current&&<button className="sign-out" onClick={()=>signIn('')}><LogOut size={17}/>Sign out</button>}
  </div>
}

function Overlay({panel,feed}:{panel:Panel;feed:InboxData}){
  const {data,projects,items,user,show,signIn,reset,live}=useWorkspace()
  const project=projects.find(p=>p.id===(panel.projectId??panel.id))
  const item=items.find(i=>i.id===panel.id)
  switch(panel.type){
    case 'menu':return <Dialog title="Navigation"><SideNav/></Dialog>
    case 'notifications':return <Notifications inbox={feed}/>
    case 'supportApp':
    case 'source':return live&&user.role==='Admin'&&<ConnectionForm type={panel.type} id={panel.id}/>
    case 'search':return <Finder records={feed.rows}/>
    case 'account':return live?<Dialog title="Your account" center>
      <div className="person-row details"><Avatar person={user}/><strong>{user.name}</strong><span>{user.role}</span></div>
      <button className="sign-out" onClick={()=>signIn('')}><LogOut size={17}/>Sign out</button>
    </Dialog>:<Dialog title="Demo accounts" center><Accounts data={data} current={user.id} signIn={signIn}/></Dialog>
    case 'project':return project&&<ProjectView project={project}/>
    case 'editProject':return manages(user)&&<ProjectForm project={project}/>
    case 'milestone':return <MilestoneForm project={project} milestone={project?.milestones.find(m=>m.id===panel.id)}/>
    case 'record':return item&&<RecordView item={item}/>
    case 'payment':return item?.kind==='invoice'&&<PaymentForm invoice={item} reverses={panel.reverses}/>
    case 'editItem':return panel.kind==='invoice'||panel.kind==='subscription'?
      <BillingForm kind={panel.kind} item={item} subscription={items.find(i=>i.id===panel.subscriptionId&&i.kind==='subscription')}/>:
      panel.kind&&<RecordForm kind={panel.kind} item={item}/>
    case 'person':return allowed(user,'Team')&&<MemberForm person={data.people.find(p=>p.id===panel.id)}/>
    case 'reset':return !live&&user.role==='Admin'&&<Dialog title="Reset demo data?" center><div className="details">
      <p>This replaces all demo records and staff changes in this browser with the original examples.</p>
      <div className="actions"><button className="secondary" onClick={()=>show(null)}>Cancel</button>
        <button className="primary destructive" onClick={reset}>Reset demo data</button></div></div></Dialog>
  }
}

function Shell(){
  const {target:{page},show,panel,...ctx}=useWorkspace()
  const [collapsed,toggle]=useState(false)
  const feed=inbox(ctx,ctx.data,ctx.user)
  const count=feed.unread.length
  const bellLabel='Notifications, '+count+' unread assignment'+(count===1?'':'s')+', '+feed.urgent.length+' needing attention'
  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
        event.preventDefault()
        if(!panel) show({type:'search'})
      }
    }
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  },[panel,show])
  return <div className={'app'+(collapsed?' collapsed':'')}>
    <aside><SideNav/></aside>
    <div className="main">
      <header>
        <button className="icon desktop-toggle" aria-label="Toggle sidebar" onClick={()=>toggle(!collapsed)}><PanelLeft/></button>
        <button className="icon mobile-toggle" aria-label="Open navigation" onClick={()=>show({type:'menu'})}><Menu/></button>
        <div className="crumbs"><span>Workspace</span><ChevronRight size={14}/><strong>{page}</strong></div>
        <div className="grow"/>
        {ctx.live?<button className="icon" aria-label="Refresh workspace" title="Refresh workspace" onClick={ctx.refresh}>
          <RefreshCw/>
        </button>:<span className="demo">Demo data</span>}
        <button className="search-trigger" aria-label="Search workspace" aria-keyshortcuts="Control+k Meta+k" onClick={()=>show({type:'search'})}>
          <Search size={17}/><span>Search</span><kbd aria-hidden="true" data-shortcut="Ctrl K"/>
        </button>
        <button className="icon bell" title={bellLabel} aria-label={bellLabel} onClick={()=>show({type:'notifications'})}>
          <Bell/>{count>0?<span>{count>99?'99+':count}</span>:feed.urgent.length>0&&<i/>}
        </button>
      </header>
      <main key={page}>{page==='Overview'?<Overview/>:page==='Settings'?<Settings/>:<Work/>}</main>
    </div>
    {panel&&<Overlay key={panel.type+(panel.id??'')} panel={panel} feed={feed}/>}
  </div>
}

export default function Workspace({userId}:{userId?:string}){
  const live=!!userId
  const [initial]=useState(()=>userId?{data:null,session:userId,warning:''}:restore())
  const [data,setData]=useState<Data|null>(initial.data)
  const [session,setSession]=useState(initial.session)
  const [target,setTarget]=useState(home)
  const [panel,setPanel]=useState<Panel|null>(null)
  const [notice,setNotice]=useState('')
  const [warning,setWarning]=useState(initial.warning)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState('')
  const [revision,reload]=useState(0)
  const writes=useRef({sequence:0,pending:false})
  const user:Person|undefined=data?.people.find(p=>p.id===session)
  function refresh(){reload(n=>n+1)}
  useEffect(()=>{
    if(live||initial.warning) return
    try{
      localStorage.setItem(storageKey,JSON.stringify(data))
      localStorage.setItem(sessionKey,session)
      setWarning('')
    }catch{setWarning('Browser storage is unavailable. Changes will last only until you reload.')}
  },[data,session,initial,live])
  const mergeRefresh=useEffectEvent((latest:Data)=>{
    const actor=latest.people.find(p=>p.id===session)!
    const changedRole=user && actor.role!==user.role
    const removed=panel?.id && ![
      ...latest.projects,...latest.items,...latest.projects.flatMap(p=>p.milestones),...latest.people,
      ...(latest.sources??[]),...(latest.supportApps??[])
    ].some(row=>row.id===panel.id)
    if(changedRole || removed){
      setPanel(null)
      setTarget(home)
      setError('')
    }
    // Preserve the form's original version so a background read cannot mask a conflict.
    const editing=panel && ['editProject','editItem','milestone','person','source','supportApp','payment'].includes(panel.type)
    if(!editing || changedRole || removed) setData(latest)
    setWarning('')
  })
  useEffect(()=>{
    if(!userId || !supabase) return
    const client=supabase
    let cancelled=false
    let fetching=false
    async function load(){
      if(fetching || writes.current.pending) return
      const {sequence}=writes.current
      fetching=true
      try {
        const latest=await requestWorkspace(client,session)
        if(!cancelled && sequence===writes.current.sequence) mergeRefresh(latest)
      } catch(err){
        if(cancelled || sequence!==writes.current.sequence) return
        if(err instanceof AccessError){
          setData(null)
          setPanel(null)
          setTarget(home)
        }
        setWarning(err instanceof Error?err.message:'Workspace refresh failed.')
      } finally { fetching=false }
    }
    void load()
    const timer=window.setInterval(()=>{if(!document.hidden) void load()},30000)
    window.addEventListener('focus',load)
    return ()=>{cancelled=true;clearInterval(timer);window.removeEventListener('focus',load)}
  },[userId,session,revision])
  useEffect(()=>{
    document.title='ByteLoop · '+(user?target.page:'Sign in')
  },[user,target])
  useEffect(()=>{
    if(!notice) return
    const timer=setTimeout(()=>setNotice(''),2600)
    return ()=>clearTimeout(timer)
  },[notice])
  function show(next:Panel|null){
    if(saving)return
    setError('')
    setPanel(next)
  }
  async function signIn(id:string){
    if(live){
      if(!id && supabase){
        const {error}=await supabase.auth.signOut({scope:'local'})
        if(error) {show(null);setWarning('Could not sign out. Check your connection and try again.')}
      }
      return
    }
    show(null)
    setTarget(home)
    setSession(id)
    setNotice('')
    window.scrollTo(0,0)
  }
  function reset(){
    if(live||user?.role!=='Admin') return
    try {
      localStorage.removeItem(storageKey)
      localStorage.removeItem(sessionKey)
      window.location.reload()
    } catch { setWarning('Unable to reset. Allow storage in this browser and try again.') }
  }
  function go(page:Section,filter='All'){
    if(!user||!allowed(user,page))return
    show(null)
    setTarget({page,filter})
    if(target.page!==page) window.scrollTo(0,0)
  }
  async function save(action:Action,message:string,next:Panel|null=null){
    if(!data||!user||writes.current.pending)return false
    // An in-flight read must never replace a newer committed write.
    writes.current.sequence++
    writes.current.pending=true
    setSaving(true)
    setError('')
    try{
      let updated:Data
      if(live&&action.type==='person'&&!action.person.version){
        const result=await addMember(supabase!,session,action)
        updated=result.workspace
        if(result.invited)message='Member added and invitation sent'
      }else{
        updated=live?await requestWorkspace(supabase!,session,action):update(data,user,action)
      }
      if(updated===data)throw new Error('This change is unavailable for your account.')
      setData(updated)
      if(live)setWarning('')
      if(action.type==='readAssignments'&&next?.id){
        // The assignee may have changed between the last refresh and this click.
        const actor=updated.people.find(p=>p.id===user.id)!
        const current=inbox(workspace(updated,actor),updated,actor)
        if(!current.read.some(r=>r.panel.id===next.id && r.panel.type===next.type && r.panel.projectId===next.projectId)){
          setError('This assignment changed. Check your updated list.')
          return false
        }
      }
      setNotice(message)
      setPanel(next)
      return true
    } catch(err){
      setError(err instanceof Error?err.message:'Unable to save this change.')
      if(live)refresh()
      return false
    } finally {writes.current.pending=false;setSaving(false)}
  }
  if(!data || (live && !user)) return <AuthPage title={warning?'Workspace unavailable':'Opening ByteLoop'}>
    <p role={warning?'alert':'status'}>{warning||'Loading your workspace…'}</p>
    {warning&&<div className="actions"><button className="primary" onClick={refresh}>Try again</button>
      <button className="secondary" onClick={()=>signIn('')}>Sign out</button></div>}
  </AuthPage>
  return <>
    {warning&&<div className="warning" role="alert">{warning}</div>}
    {user?<Context.Provider value={{...workspace(data,user),data,user,target,panel,show,go,save,signIn,reset,live,saving,error,refresh}}>
      <Shell key={user.id}/>
    </Context.Provider>:<main className="login"><div className="block"><Brand/><h1>Sign in to ByteLoop</h1>
      <Accounts data={data} signIn={signIn}/></div></main>}
    {notice&&!panel&&<div className="toast" role="status">{notice}<button className="icon" aria-label="Dismiss" onClick={()=>setNotice('')}><X/></button></div>}
  </>
}
