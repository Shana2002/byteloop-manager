import { useState } from 'react'
import { Plus } from 'lucide-react'
import { balance, billingDay, collected, decimal, displayStatus, maxTotal, methods, minorUnits, overdue } from './billing'
import { day, formatDate, id, labels, money, statuses } from './model'
import type { Item } from './model'
import { useWorkspace } from './store'
import { Dialog, Status } from './ui'
import { Assignee, Form, Select, TextField } from './Fields'
import type { Fields } from './Fields'

export function BillingSummary(){
  const {items,go}=useWorkspace()
  const issued=items.filter(i=>i.currency==='LKR'&&i.kind==='invoice'&&i.status==='Issued')
  const outstanding=issued.reduce((n,i)=>n+balance(i),0)
  const late=issued.filter(overdue).reduce((n,i)=>n+balance(i),0)
  const failures=items.filter(i=>i.kind==='subscription'&&i.status==='Payment failed').length
  return <div className="billing-summary">
    <button onClick={()=>go('Billing','Issued')}><small>Outstanding</small><strong>{money(outstanding)}</strong></button>
    <button onClick={()=>go('Billing','Overdue')}><small>Overdue</small><strong className={late?'danger':''}>{money(late)}</strong></button>
    <button onClick={()=>go('Billing','Payment failed')}><small>Failed renewals</small><strong>{failures}</strong></button>
  </div>
}

function Amount({label,value,onChange,locked=false,optional=false}:{
  label:string;value:string;onChange:(value:string)=>void;locked?:boolean;optional?:boolean
}){
  return <label>{label}<input type="text" inputMode="decimal" required={!optional} readOnly={locked}
    pattern="[0-9]{1,9}([.][0-9]{1,2})?" maxLength={12} title="Enter an amount with up to two decimal places"
    value={value} onChange={event=>onChange(event.target.value)} placeholder="0.00"/></label>
}

export function BillingForm({kind,item,subscription}:{kind:'invoice'|'subscription';item?:Item;subscription?:Item}){
  const {show,save}=useWorkspace()
  const invoice=kind==='invoice'
  const origin=item??subscription
  const back=origin?()=>show({type:'record',id:origin.id}):undefined
  const [amount,setAmount]=useState(origin?.amount?decimal(origin.amount-(origin.tax??0)):'')
  const [tax,setTax]=useState(item?.tax?decimal(item.tax):'')
  const [status,setStatus]=useState(item?.status??(invoice?'Draft':'Active'))
  const [error,setError]=useState('')
  const [recordId]=useState(()=>item?.id??id())
  const fixed=!!item&&collected(item)>0
  const linked=!!subscription||!!item?.subscriptionId
  const base=minorUnits(amount)
  const extra=tax?minorUnits(tax):0
  const total=base!==null&&extra!==null?base+extra:0
  const valid=!!base&&total>0&&total<=maxTotal
  const choices=invoice?(fixed?['Issued']:!item?['Draft','Issued']:
    item.status==='Draft'?['Draft','Issued','Void']:['Issued','Void']):statuses.subscription
  function submit(get:Fields){
    if(!valid){
      setError('Enter a positive amount. The total can be up to LKR 999,999,999.00.')
      return
    }
    const updated:Item={
      id:recordId,version:item?.version,kind,title:get('title'),client:get('client'),owner:get('owner'),status,
      detail:invoice?item?.detail??'':get('detail'),date:get('date'),description:get('description'),notes:item?.notes??[],
      amount:total,tax:extra??0,currency:'LKR',subscriptionId:item?.subscriptionId??subscription?.id,
    }
    save({type:'item',item:updated,issue:get('issue')},labels[kind]+(item?' updated':' created'),{type:'record',id:recordId})
  }
  return <Dialog title={subscription?'Renewal invoice':(item?'Edit ':'New ')+labels[kind].toLowerCase()} back={back}>
    <Form label={item?'Save changes':'Create '+labels[kind].toLowerCase()} onSave={submit} onCancel={back}>
      {invoice&&<small>{item?.detail??'Invoice number assigned on save'}</small>}
      <TextField label={invoice?'Description':'Plan'} name="title" value={origin?.title}/>
      <label>Client<input name="client" defaultValue={origin?.client} readOnly={linked||fixed} required maxLength={100} pattern=".*\S.*"/></label>
      {!invoice&&<Select label="Billing cycle" name="detail" value={item?.detail} values={['Monthly','Quarterly','Yearly']}/>}
      <div className={invoice?'invoice-amounts':''}>
        <Amount label={invoice?'Subtotal (LKR)':'Amount (LKR)'} value={amount} onChange={setAmount} locked={fixed}/>
        {invoice&&<Amount label="Tax (LKR, optional)" value={tax} onChange={setTax} optional locked={fixed}/>}
      </div>
      {invoice&&<div className="invoice-total" aria-live="polite">Total <strong>{valid?money(total):'—'}</strong></div>}
      {fixed&&<small>Reverse the recorded payments before changing the client, amounts or invoice status.</small>}
      <label>{invoice?'Due date':'Renewal date'}<input type="date" name="date" required readOnly={linked}
        defaultValue={origin?.date??day(7)} min="2000-01-01" max="2100-12-31"/></label>
      <Assignee value={origin?.owner} kind={kind}/>
      <label>Status<select name="status" value={status} onChange={e=>setStatus(e.target.value)}>
        {choices.map(s=><option key={s}>{s}</option>)}
      </select></label>
      {status==='Payment failed'&&item?.status!==status&&
        <label>Failure reason<textarea name="issue" rows={2} maxLength={500} required/></label>}
      {['Void','Cancelled'].includes(status)&&<p className="danger">This change is final. Existing payment and renewal history will stay on file.</p>}
      <label>{invoice?'Billing notes':'Subscription notes'}<textarea name="description" rows={2} maxLength={2000} defaultValue={item?.description}/></label>
      {error&&<p role="alert" className="danger">{error}</p>}
    </Form>
  </Dialog>
}

export function BillingTotals({item}:{item:Item}){
  if(item.kind==='subscription'||item.currency==='USD')return <><dt>Amount</dt><dd>{money(item.amount!,item.currency)}</dd></>
  return <>
    <dt>Subtotal</dt><dd>{money(item.amount!-(item.tax??0))}</dd>
    <dt>Tax</dt><dd>{money(item.tax??0)}</dd>
    <dt>Total</dt><dd>{money(item.amount!)}</dd>
    {!['Draft','Void'].includes(item.status)&&<>
      <dt>Paid</dt><dd>{money(collected(item))}</dd>
      <dt>Balance due</dt><dd><strong>{money(balance(item))}</strong></dd>
    </>}
  </>
}

export function BillingDetails({item}:{item:Item}){
  const {show,data,items}=useWorkspace()
  const entries=item.entries??[]
  const invoice=item.kind==='invoice'
  const parent=items.find(i=>i.id===item.subscriptionId)
  const renewals=invoice?[]:items.filter(i=>i.subscriptionId===item.id)
  const billed=renewals.some(i=>i.status!=='Void'&&i.date===item.date)
  if(item.currency==='USD')return <p>This earlier USD record is read-only and excluded from LKR balances.</p>
  return <>
    {parent&&<button className="link campaign-link" onClick={()=>show({type:'record',id:parent.id})}>Subscription · {parent.title}</button>}
    {invoice&&item.status==='Issued'&&<div className="actions billing-actions">
      <button className="primary" onClick={()=>show({type:'payment',id:item.id})}><Plus/>Record payment</button>
    </div>}
    {invoice&&item.status==='Draft'&&<p>Change the status to Issued before recording a payment.</p>}
    {!invoice&&<div className="thread">
      <h3>Renewal invoices</h3>
      {renewals.map(i=><button key={i.id} className="renewal-link" onClick={()=>show({type:'record',id:i.id})}>
        <span className="stack"><strong>{i.detail}</strong><small>{formatDate(i.date,true)} · {money(i.amount!)}</small></span>
        <Status value={displayStatus(i)}/>
      </button>)}
      {billed?<p>Update the renewal date for the next billing cycle.</p>:
        ['Active','Payment failed'].includes(item.status)?
          <button className="link" onClick={()=>show({type:'editItem',kind:'invoice',subscriptionId:item.id})}><Plus size={16}/>Create renewal invoice</button>:
          !renewals.length&&<p>No invoices for this subscription.</p>}
    </div>}
    {!!entries.length&&<div className="thread">
      <h3>{invoice?'Payment history':'Renewal issues'}</h3>
      {[...entries].reverse().map(e=>{
        const reversed=entries.some(r=>r.reverses===e.id)
        const original=entries.find(p=>p.id===e.reverses)
        const title=e.type==='Failure'?'Payment failed':e.type==='Recovery'?'Issue closed':
          e.type==='Payment'?e.method:'Reversal'
        const reference=e.reference||original?.reference
        return <div key={e.id} className="billing-entry">
          <div><strong>{title}{reversed?' · Reversed':''}</strong>{invoice&&<strong>{money(e.amount)}</strong>}</div>
          <small>{formatDate(e.date,true)} · {data.people.find(p=>p.id===e.actor)?.name??'Staff'}</small>
          {reference&&<small>Reference {reference}</small>}
          {e.reason&&<p>{e.reason}</p>}
          {e.type==='Payment'&&!reversed&&<button className="link" onClick={()=>show({type:'payment',id:item.id,reverses:e.id})}>Reverse payment</button>}
        </div>
      })}
    </div>}
  </>
}

export function PaymentForm({invoice,reverses}:{invoice:Item;reverses?:string}){
  const {show,save}=useWorkspace()
  const [entryId]=useState(()=>crypto.randomUUID())
  const [amount,setAmount]=useState(decimal(balance(invoice)))
  const [error,setError]=useState('')
  const original=invoice.entries?.find(e=>e.id===reverses)
  const back=()=>show({type:'record',id:invoice.id})
  function submit(get:Fields){
    const payment=minorUnits(amount)
    if(original&&!get('reason'))return setError('Enter a reason for the reversal.')
    if(!original&&(!payment||payment>balance(invoice)))return setError('Enter a positive amount up to the balance due.')
    const entry={id:entryId,recordId:invoice.id,version:invoice.version??0}
    save(original?{type:'payment',...entry,reverses,reason:get('reason')}:
      {type:'payment',...entry,amount:payment!,method:get('method'),date:get('date'),reference:get('reference')},
      original?'Payment reversed':'Payment recorded',{type:'record',id:invoice.id})
  }
  if(reverses&&!original)return null
  return <Dialog title={original?'Reverse payment':'Record payment'} back={back}>
    <Form label={original?'Confirm reversal':'Save payment'} onSave={submit} onCancel={back}>
      <h3>{invoice.detail} · {invoice.client}</h3>
      <div className="invoice-total">{original?'Payment':'Balance due'}<strong>{money(original?.amount??balance(invoice))}</strong></div>
      {original?<><p>{original.method} · {formatDate(original.date,true)} {original.reference}</p>
        <label>Reason for reversal<textarea rows={3} name="reason" required maxLength={500}/></label>
        <p>This corrects the payment history and increases the balance due. No refund is sent.</p></>:<>
        <Amount label="Payment amount (LKR)" value={amount} onChange={setAmount}/>
        <Select label="Payment method" name="method" values={methods}/>
        <label>Payment date<input name="date" type="date" min="2000-01-01" max={billingDay()} defaultValue={billingDay()} required/></label>
        <TextField name="reference" label="Reference (optional)" required={false}/>
        <p>Record money already received. Saving a payment won’t charge the client.</p>
      </>}
      {error&&<p role="alert" className="danger">{error}</p>}
    </Form>
  </Dialog>
}
