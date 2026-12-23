import type { Item } from './model.ts'

export const methods=['Bank transfer','Cash','Card','Other']
export type BillingEntry={
  id:string; type:'Payment'|'Reversal'|'Failure'|'Recovery'; actor:string; date:string; postedAt:string
  amount:number; method?:string; reference?:string; reason?:string; reverses?:string
}
export type Payment={
  type:'payment'; id:string; recordId:string; version:number
  amount?:number; date?:string; method?:string; reference?:string; reverses?:string; reason?:string
}

const colombo=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Colombo'})
export const billingDay=()=>colombo.format(new Date())
export const maxTotal=99999999900

// Parse decimal digits directly. A third decimal place is an error, never a silent rounding.
export function minorUnits(input:string){
  if(!/^\d{1,9}(\.\d{1,2})?$/.test(input))return null
  const [whole,cents='']=input.split('.')
  const value=Number(whole)*100+Number(cents.padEnd(2,'0'))
  return value<=maxTotal?value:null
}
export const decimal=(amount:number)=>(amount/100).toFixed(2)
export const collected=(item:Item)=>item.entries?.reduce((sum,e)=>sum+e.amount,0)??0
export const balance=(item:Item)=>['Void','Paid'].includes(item.status)?0:(item.amount??0)-collected(item)
export const overdue=(item:Item)=>item.kind==='invoice'&&(item.status==='Overdue'||item.status==='Issued'&&item.date<billingDay())
export const partial=(item:Item)=>item.kind==='invoice'&&item.status==='Issued'&&collected(item)>0
export const displayStatus=(item:Item)=>overdue(item)?'Overdue':partial(item)?'Part paid':item.status

export function demoBillingRecord(items:Item[],item:Item,previous:Item|undefined,actor:string,issue?:string):Item{
  if(previous&&(previous.currency!=='LKR'||['Paid','Void','Cancelled'].includes(previous.status)))
    throw new Error('This billing record is read-only.')
  const next={...item,currency:'LKR' as const,entries:previous?.entries??[],version:(previous?.version??0)+1}
  if(item.kind==='invoice'){
    if(item.status==='Paid')throw new Error('Record a payment to settle this invoice.')
    if(previous&&collected(previous)>0&&(item.status!=='Issued'||item.client!==previous.client||
      item.amount!==previous.amount||item.tax!==previous.tax))throw new Error('Reverse payments before changing the invoice.')
    if(previous)next.detail=previous.detail
    else{
      const latest=items.reduce((n,i)=>i.kind==='invoice'&&/^INV-\d+$/.test(i.detail)?Math.max(n,Number(i.detail.slice(4))):n,0)
      next.detail='INV-'+String(latest+1).padStart(6,'0')
    }
    if(item.subscriptionId&&items.some(i=>i.subscriptionId===item.subscriptionId&&i.date===item.date&&i.id!==item.id&&i.status!=='Void'))
      throw new Error('This renewal already has an invoice.')
  }else if(item.status!==previous?.status&&(item.status==='Payment failed'||previous?.status==='Payment failed')){
    const failed=item.status==='Payment failed'
    next.entries=[...next.entries,{id:crypto.randomUUID(),type:failed?'Failure':'Recovery',
      reason:failed?issue||'Renewal payment failed':'Status changed to '+item.status,
      actor,amount:0,date:billingDay(),postedAt:new Date().toISOString()}]
  }
  return next
}

export function demoPayment(item:Item,action:Payment,actor:string):Item{
  const entries=item.entries??[]
  const original=entries.find(e=>e.id===action.reverses&&e.type==='Payment')
  if(item.currency!=='LKR'||!['Issued','Paid'].includes(item.status))throw new Error('Select an issued invoice.')
  if(action.reverses&&(!original||!action.reason||entries.some(e=>e.reverses===original.id)))
    throw new Error('Check the payment and enter a reason.')
  if(entries.some(e=>e.id===action.id))return item
  if(!original&&(!action.amount||action.amount<=0||action.amount>balance(item)))throw new Error('Check the payment amount.')
  if(action.reference&&entries.some(e=>e.reference?.toLowerCase()===action.reference?.toLowerCase()&&
      !entries.some(r=>r.reverses===e.id)))throw new Error('A payment with this reference already exists on this invoice.')
  const entry:BillingEntry={id:action.id,type:original?'Reversal':'Payment',actor,postedAt:new Date().toISOString(),
    amount:original?-original.amount:action.amount!,date:action.date??billingDay(),method:action.method,
    reference:action.reference,reason:action.reason,reverses:original?.id}
  return {...item,entries:[...entries,entry],version:(item.version??0)+1,
    status:collected(item)+entry.amount===item.amount?'Paid':'Issued'}
}
