import { useRef, useState } from 'react'
import { CheckCheck, ChevronRight, CreditCard, Inbox, Megaphone, ReceiptText, Ticket } from 'lucide-react'
import { day, due, formatDate } from './model'
import { useWorkspace } from './store'
import { Dialog, Empty, Mark } from './ui'
import type { Inbox as InboxData, WorkRow } from './inbox'

const icons={campaign:Megaphone,ticket:Ticket,lead:Inbox,invoice:ReceiptText,subscription:CreditCard}

function NotificationRow({row}:{row:WorkRow}){
  const {show,save}=useWorkspace()
  const Icon=row.kind==='project'||row.kind==='milestone'?null:icons[row.kind]
  const event=row.kind==='lead'?(row.followUp?'Follow-up':'Received'):row.kind==='subscription'?'Renewal':row.kind==='campaign'?'Launch':''
  const overdue=(!event||row.followUp) && row.date<day()
  const description=row.kind==='milestone'?'Milestone · '+row.project?.title:row.description
  function open(){
    if(row.alertId) void save({type:'readAssignments',ids:[row.alertId]},'',row.panel)
    else show(row.panel)
  }
  return <button className="row notification-row" onClick={open}>
    {row.project?<Mark project={row.project}/>:Icon&&<span className="assignment-icon"><Icon size={18}/></span>}
    <span className="stack">
      <strong>{row.title}</strong>
      <small>{description}</small>
    </span>
    <span className="assignment-date">
      {row.alertId&&<span className="unread-label">Unread</span>}
      {event&&<span>{event}</span>}
      {overdue&&<span className="danger">Overdue</span>}
      <time dateTime={row.date} title={formatDate(row.date,true)}>{due(row.date)}</time>
    </span>
    <ChevronRight size={16} aria-hidden="true"/>
  </button>
}

export function Notifications({inbox}:{inbox:InboxData}){
  const {save,saving,panel}=useWorkspace()
  const {unread,read,urgent}=inbox
  const total=unread.length+read.length
  const [mine,setMine]=useState(()=>total>0||!urgent.length)
  const assignments=useRef<HTMLButtonElement>(null)
  const render=(row:WorkRow)=><NotificationRow key={row.kind+row.panel.id} row={row}/>
  async function markAll(){
    if(await save({type:'readAssignments',ids:unread.map(r=>r.alertId)},'',panel)){
      requestAnimationFrame(()=>assignments.current?.focus())
    }
  }
  return <Dialog title="Notifications">
    <div className="inbox-switch" role="group" aria-label="Notification view">
      <button ref={assignments} aria-pressed={mine} onClick={()=>setMine(true)}>My assignments <span>{total}</span></button>
      <button aria-pressed={!mine} onClick={()=>setMine(false)}>Needs attention <span>{urgent.length}</span></button>
    </div>
    {mine?<>
      {!!unread.length&&<>
        <div className="inbox-heading">
          <h3>Unread ({unread.length})</h3>
          <button className="link" disabled={saving} onClick={markAll}>
            <CheckCheck size={16}/>Mark all as read
          </button>
        </div>
        {unread.map(render)}
      </>}
      {!!read.length&&<>
        <div className="inbox-heading"><h3>{unread.length?'Other open work':'Open assignments'}</h3></div>
        {read.map(render)}
      </>}
      {!total&&<Empty>You have no open assignments.</Empty>}
    </>:urgent.length?urgent.map(render):<Empty>You have no urgent items.</Empty>}
  </Dialog>
}
