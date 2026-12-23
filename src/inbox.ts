import { active, day, due, followUpDue, labels, leadSearchText } from './model.ts'
import { billingDay, displayStatus } from './billing.ts'
import type { Data, Kind, Person, Project, workspace } from './model.ts'
import type { Panel } from './store'

export type WorkRow = {
  title:string; description:string; panel:Panel; date:string; attention:boolean
  kind:Kind|'project'|'milestone'; project?:Project; owner:string; open:boolean
  alertId?:string; searchText?:string; followUp?:boolean
}

// Search, urgent work and the personal list all start from the same permission-filtered records.
export function inbox({projects,milestones,items}:ReturnType<typeof workspace>,data:Data,user:Person){
  const today=day()
  const rows:WorkRow[]=[
    ...projects.map((p):WorkRow=>({
      title:p.title,description:'Project · '+p.client+' · '+p.status,panel:{type:'project',id:p.id},
      kind:'project',project:p,date:p.date,owner:p.owner,open:p.status!=='Completed',
      attention:p.status==='At risk'||p.date<today&&p.status!=='Completed',
    })),
    ...milestones.map((m):WorkRow=>({
      title:m.title,description:m.project.title+' · '+(m.done?'Completed':m.date<today?'Overdue':due(m.date)),
      panel:{type:'milestone',id:m.id,projectId:m.project.id},
      kind:'milestone',project:m.project,date:m.date,owner:m.owner,open:!m.done,
      attention:!m.done&&m.date<=today,
    })),
    ...items.map((i):WorkRow=>({
      title:i.kind==='lead'?i.client:i.title,
      description:labels[i.kind]+(i.kind==='ticket'?' #'+i.id.slice(0,8):i.kind==='invoice'?' '+i.detail:'')+' · '+
        (i.kind==='lead'?i.title:i.client)+' · '+displayStatus(i)+
        (i.kind==='ticket'&&i.detail==='High'?' · High priority':''),
      searchText:i.kind==='lead'?leadSearchText(i,data.receipts?.[i.id]):undefined,
      panel:{type:'record',id:i.id},kind:i.kind,date:i.followUp||i.date,followUp:!!i.followUp,owner:i.owner,open:active(i),
      attention:active(i)&&(['Payment failed','Overdue'].includes(i.status)
        ||i.kind==='ticket'&&(i.detail==='High'||i.date<today)
        ||i.kind==='lead'&&(i.followUp?followUpDue(i):i.status==='New'&&i.date<=today)
        ||i.kind==='invoice'&&i.status==='Issued'&&i.date<=billingDay()||i.kind==='campaign'&&i.date<=today),
    })),
  ]
  const mine=rows.filter(r=>r.owner===user.id&&r.open)
  const targets=new Map(mine.map(row=>[
    row.panel.projectId ? row.panel.projectId+'/'+row.panel.id : row.panel.id,row
  ]))
  const unread:(WorkRow & {alertId:string})[]=[]
  for(const alert of data.unread??[]){
    if(alert.recipient!==user.id) continue
    const row=targets.get(alert.milestoneId ? alert.recordId+'/'+alert.milestoneId : alert.recordId)
    if(!row||row.alertId) continue
    unread.push(Object.assign(row,{alertId:alert.id}))
  }
  const read=mine.filter(r=>!r.alertId).sort((a,b)=>a.date.localeCompare(b.date))
  return {rows,unread,read,urgent:rows.filter(r=>r.attention)}
}
export type Inbox = ReturnType<typeof inbox>
