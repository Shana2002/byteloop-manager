import { demoBillingRecord, demoPayment } from './billing.ts'
import type { BillingEntry, Payment } from './billing.ts'

export const roles = ['Admin', 'Manager', 'Team', 'Support', 'Finance', 'Marketing'] as const
export type Role = typeof roles[number]
export type Person = { id: string; name: string; role: Role; color: string; active?:boolean; version?:number }
export const kinds = ['campaign', 'ticket', 'lead', 'invoice', 'subscription'] as const
export type Kind = typeof kinds[number]
export type Page = 'Overview' | 'Projects' | 'Milestones' | 'Marketing' | 'Tickets' | 'Leads' | 'Billing' | 'Team'
export type Section = Page | 'Settings'
export const sections: Record<Kind,Page> = {
  campaign: 'Marketing', ticket: 'Tickets', lead: 'Leads', invoice: 'Billing', subscription: 'Billing',
}
export const labels: Record<Kind,string> = {
  campaign: 'Campaign', ticket: 'Ticket', lead: 'Lead', invoice: 'Invoice', subscription: 'Subscription',
}
export const statuses = {
  campaign: ['Draft','Scheduled','Running','Paused','Completed'],
  ticket: ['Open','In progress','Waiting','Resolved'],
  lead: ['New','Contacted','Qualified','Won','Closed'],
  invoice: ['Draft','Issued','Overdue','Paid','Void'],
  subscription: ['Active','Payment failed','Paused','Cancelled'],
}
export const projectStates = ['On track','In review','At risk','On hold','Completed']
export const projectTypes = ['Development','Social media','Design','Marketing']
export type Note = { author:string; text:string; time:string }
export type Milestone = { id:string; title:string; owner:string; date:string; done:boolean; version?:number }
export type Project = {
  id:string; title:string; client:string; type:string; status:string; date:string; owner:string;
  mark:number; milestones:Milestone[]; notes:Note[]; version?:number
}
export type Item = {
  id:string; kind:Kind; title:string; client:string; owner:string; status:string; date:string;
  detail:string; description:string; amount?:number; notes:Note[]; version?:number
  currency?:'LKR'|'USD'; tax?:number; subscriptionId?:string; entries?:BillingEntry[]
  phone?:string; location?:string; company?:string; leadSource?:string; followUp?:string
}
export type AssignmentAlert = {id:string; recipient:string; recordId:string; milestoneId?:string}
export type SupportApp = {
  id:string; name:string; owner:string; enabled:boolean; version:number
}
export type WebsiteSource = SupportApp & {campaignId:string|null}
export type AppTicket = {
  appId:string; appName:string; externalId:string; requesterId:string; email:string; receivedAt:string
}
export type EnquiryReceipt = {
  source:string; submissionId:string; receivedAt:string; phone?:string
  marketingConsent:boolean; noticeVersion:string; campaignId?:string
}
export type Data = {
  people:Person[]; projects:Project[]; items:Item[]; created:string; workspaceName?:string
  unread?:AssignmentAlert[]
  sources?:WebsiteSource[]; receipts?:Record<string,EnquiryReceipt>
  leadContacts?:boolean
  supportApps?:SupportApp[]; appTickets?:Record<string,AppTicket>
}
export const id = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  n=>n.toString(16).padStart(2,'0')).join('')
export const dateKey = (d = new Date()) =>
  [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
export function day(offset = 0, base = new Date()) {
  const d = new Date(base)
  d.setDate(d.getDate()+offset)
  return dateKey(d)
}
export function formatDate(value:string, long = false) {
  return new Date(value+'T12:00:00').toLocaleDateString('en-US',long
    ? {weekday:'long',month:'long',day:'numeric',year:'numeric'}
    : {month:'short',day:'numeric'})
}
export function due(date:string) {
  return date === day() ? 'Today' : date === day(1) ? 'Tomorrow' : formatDate(date)
}
export function progress(project:Project){
  const { milestones } = project
  if (!milestones.length) return project.status==='Completed'?100:0
  return Math.round(100*milestones.filter(m=>m.done).length/milestones.length)
}
export function active(item:Item){
  return !['Resolved','Completed','Won','Closed','Paid','Void','Cancelled'].includes(item.status)
}
const rupees=new Intl.NumberFormat('en-US',{style:'currency',currency:'LKR',currencyDisplay:'code'})
const legacyDollars=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',currencyDisplay:'code'})
export const money=(amount:number,currency:Item['currency']='LKR')=>
  (currency==='USD'?legacyDollars:rupees).format(amount/100)

const operational:Page[] = ['Projects','Milestones','Marketing']
const intake:Page[] = ['Tickets','Leads']
const scopes:Record<Role,Page[]> = {
  Admin:[...operational,...intake,'Billing','Team'],
  Manager:[...operational,...intake,'Team'],
  Team:operational, Support:intake, Finance:['Billing'], Marketing:['Leads'],
}
export function allowed(user:Person,page:Section) {
  return page === 'Overview' || page === 'Settings' || scopes[user.role].includes(page)
}
export function manages(user:Person) {
  return user.role === 'Admin' || user.role === 'Manager'
}
export function member(project:Project, user:Person) {
  return project.owner === user.id || project.milestones.some(m=>m.owner===user.id)
}
export function workspace(data:Data, user:Person) {
  const projects = data.projects.filter(p=>allowed(user,'Projects') && (manages(user) || member(p,user)))
  const items = data.items.filter(item=>allowed(user,sections[item.kind]) &&
    (user.role!=='Team'||item.owner===user.id) && (user.role!=='Marketing'||!data.receipts?.[item.id]))
  const milestones = projects.flatMap(p=>p.milestones.map(m=>({...m,project:p}))).sort((a,b)=>a.date.localeCompare(b.date))
  return {projects,items,milestones}
}
export type Action =
  | {type:'project'; project:Project}
  | {type:'milestone'; projectId:string; milestone:Milestone}
  | {type:'item'; item:Item; issue?:string}
  | Payment
  | {type:'note'; recordId:string; note:Note}
  | {type:'person'; person:Person; email?:string}
  | {type:'readAssignments'; ids:string[]}
  | {type:'websiteSource'; source:WebsiteSource; keyHash?:string}
  | {type:'supportApp'; source:SupportApp; keyHash?:string}
function put<T extends {id:string}>(list:T[],record:T) {
  return list.some(row=>row.id===record.id) ? list.map(row=>row.id===record.id?record:row) : [record,...list]
}

// Demo alerts follow the same transitions as the database triggers.
function assign(data:Data,recordId:string,owner:string,previous:string|undefined,open:boolean,milestoneId?:string) {
  if(open && previous===owner) return data
  const unread=(data.unread??[]).filter(a=>a.recordId!==recordId || a.milestoneId!==milestoneId)
  if(open&&owner)unread.unshift({id:id(),recipient:owner,recordId,milestoneId})
  return {...data,unread}
}

// Keep the demo's write rules beside its read rules. Production enforces both on the server.
export function update(data:Data, user:Person, action:Action):Data {
  const { projects, items } = workspace(data,user)
  switch(action.type) {
    case 'supportApp':
    case 'websiteSource': return data // Credentials are unavailable in the demo.
    case 'project': {
      if(!manages(user)) return data
      const p=action.project
      if(p.status==='Completed' && p.milestones.some(m=>!m.done)) return data
      const previous=projects.find(row=>row.id===p.id)
      return assign({...data,projects:put(data.projects,p)},p.id,p.owner,previous?.owner,p.status!=='Completed')
    }
    case 'milestone': {
      const project=projects.find(p=>p.id===action.projectId)
      if(!project) return data
      let milestone=action.milestone
      if(!manages(user)){
        const original=project.milestones.find(m=>m.id===milestone.id && m.owner===user.id)
        if(!original) return data
        milestone={...original,done:milestone.done}
      }
      const status = project.status==='Completed' && !milestone.done ? 'On track' : project.status
      const previous=project.milestones.find(m=>m.id===milestone.id)
      const revised={...project,status,milestones:put(project.milestones,milestone)}
      return assign({...data,projects:put(data.projects,revised)},project.id,milestone.owner,previous?.owner,!milestone.done,milestone.id)
    }
    case 'payment': {
      const invoice=items.find(i=>i.id===action.recordId&&i.kind==='invoice')
      if(!invoice)return data
      const item=demoPayment(invoice,action,user.id)
      return assign({...data,items:put(data.items,item)},item.id,item.owner,item.owner,active(item))
    }
    case 'item': {
      let item=action.item
      if(!allowed(user,sections[item.kind])) return data
      const stored=data.items.find(i=>i.id===item.id)
      if(stored && stored.kind!==item.kind) return data
      if(item.kind==='invoice'||item.kind==='subscription')item=demoBillingRecord(items,item,stored,user.id,action.issue)
      if(user.role==='Team'){
        const original=items.find(i=>i.id===item.id && i.kind===item.kind)
        if(!original) return data
        item={...original,status:item.status}
      }
      if(item.kind==='lead'){
        const submitted=!!data.receipts?.[item.id]
        const owner=data.people.find(p=>p.id===item.owner)
        if(!statuses.lead.includes(item.status) || (submitted&&!item.owner))return data
        if(item.owner&&(!owner || !leadOwner(owner,user,submitted)))return data
        if(user.role==='Marketing'){
          if(submitted || stored?.owner && stored.owner!==user.id)return data
          if(stored&&!stored.owner){
            if(!active(stored)||item.owner!==user.id)return data
            item={...stored,owner:user.id}
          }
        }
        if(submitted && stored)item={...stored,status:item.status,owner:item.owner}
        else if(!item.client.trim() || contactError(item.phone??'',item.detail))return data
      }
      return assign({...data,items:put(data.items,item)},item.id,item.owner,stored?.owner,active(item))
    }
    case 'readAssignments': {
      const ids=new Set(action.ids)
      return {...data,unread:(data.unread??[]).filter(a=>a.recipient!==user.id||!ids.has(a.id))}
    }
    case 'note': {
      const project=projects.find(p=>p.id===action.recordId)
      const item=items.find(i=>i.id===action.recordId)
      const note={...action.note,author:user.id}
      if(project) return {...data,projects:put(data.projects,{...project,notes:[...project.notes,note]})}
      if(item) return {...data,items:put(data.items,{...item,notes:[...item.notes,note]})}
      return data
    }
    case 'person': {
      if(user.role!=='Admin' || action.person.id===user.id && action.person.role!=='Admin') return data
      return {...data,people:put(data.people,action.person)}
    }
  }
}

export function leadOwner(person:Person,user:Person,submitted=false){
  return person.active!==false && (person.role==='Marketing'?!submitted:
    user.role!=='Marketing'&&(manages(person)||person.role==='Support'))
}
export function contactError(phone:string,email:string){
  if(!phone && !email)return 'Enter a phone number or email address.'
  if(phone && (!/^[+]?[0-9 ().-]+$/.test(phone)||!/^\d{7,15}$/.test(phone.replace(/\D/g,''))||phone.length>32))
    return 'Enter a phone number with 7 to 15 digits, including the country code if needed.'
  if(email && !/^[^\s@]+@[^\s@]+$/.test(email))return 'Enter a valid email address.'
  return ''
}
export function followUpDue(item:Item){
  return item.kind==='lead' && active(item) && !!item.followUp && item.followUp<=day()
}
export function leadSearchText(item:Item,receipt?:EnquiryReceipt){
  const phone=receipt?.phone??item.phone
  return [item.company,item.location,item.leadSource,item.detail,receipt?.source,receipt?.submissionId,
    phone,phone?.replace(/\D/g,'')].join(' ')
}
