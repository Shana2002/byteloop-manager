import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { database, staff } from './postgres.mjs'
import { minorUnits, balance, collected, displayStatus, partial } from '../src/billing.ts'

const invoice={type:'record',kind:'invoice',id:'1'.repeat(32),title:'Retainer',client:'Example',date:'2026-03-02',
  version:0,owner:staff.Finance,amount:11050,tax:1050,currency:'LKR',status:'Issued',detail:'Override'}
const subscription={...invoice,id:'2'.repeat(32),kind:'subscription',amount:10000,tax:0,detail:'Monthly',status:'Active'}
const payment={type:'payment',recordId:invoice.id,id:randomUUID(),amount:3050,date:'2026-01-01',
  method:'Bank transfer',reference:'REF-123',version:1}
const invalid={code:'BL001'},denied={code:'42501'},conflict={code:'BL409'}
const row=(snapshot,id=invoice.id)=>snapshot.items.find(r=>r.id===id)

test('LKR inputs accept only exact minor units, and late partial payments retain both flags',()=>{
  assert.equal(minorUnits('0.29'),29)
  assert.equal(minorUnits('1099.5'),109950)
  assert.equal(minorUnits('999999999.00'),99999999900)
  for(const value of ['','1.999','-1','1e2','NaN','1,000','999999999.01'])assert.equal(minorUnits(value),null)
  const item={...invoice,entries:[{amount:3050}],date:'2001-01-01'}
  assert.equal(collected(item),3050)
  assert.equal(balance(item),8000)
  assert.equal(partial(item),true)
  assert.equal(displayStatus(item),'Overdue')
  assert.equal(displayStatus({...item,date:'2100-01-01'}),'Part paid')
  assert.equal(displayStatus({...item,status:'Draft'}),'Draft')
})

test('manual LKR billing',async t=>{
  const {db,rpc,as}=await database()
  t.after(()=>db.close())

  await t.test('numbers are assigned per workspace, constrained amounts roll back without consuming a number',async()=>{
    await assert.rejects(rpc('Finance',{...invoice,currency:'USD'}),invalid)
    await assert.rejects(rpc('Finance',{...invoice,currency:undefined}),invalid)
    await assert.rejects(rpc('Finance',{...invoice,tax:invoice.amount}),{code:'23514'})
    await assert.rejects(rpc('Finance',{...invoice,amount:10.55}),{code:'22P02'})
    await assert.rejects(rpc('Finance',{...invoice,status:'Paid'}),invalid)
    await assert.rejects(rpc('Finance',{...invoice,owner:staff.Support}),invalid)
    const first=await rpc('Finance',invoice)
    assert.equal(row(first).detail,'INV-000001')
    assert.equal(row(first).currency,'LKR')
    assert.equal(row(first).tax,1050)
    assert.deepEqual(row(first).entries,[])
    await assert.rejects(rpc('Finance',invoice),conflict)
    const separate=await rpc('Outside',{...invoice,owner:staff.Outside,status:'Draft'})
    assert.equal(row(separate).detail,'INV-000001')
    await assert.rejects(rpc('Outside',payment),invalid)
    const drafts=await Promise.all(['3','4'].map(x=>rpc('Admin',{...invoice,id:x.repeat(32),status:'Draft'})))
    assert.deepEqual(drafts.map((d,index)=>row(d,String(index+3).repeat(32)).detail).sort(),['INV-000002','INV-000003'])
  })

  await t.test('reject forged, future, unsupported and excess payments before touching balances',async()=>{
    for(const role of ['Unassigned','Manager','Support','Team'])await assert.rejects(rpc(role,payment),denied)
    for(const change of [{amount:0},{amount:-5},{amount:11051},{currency:'USD'},{date:'2100-01-01'}])
      await assert.rejects(rpc('Finance',{...payment,...change}),invalid)
    await assert.rejects(rpc('Finance',{...payment,method:'Unknown'}),{code:'23514'})
    await assert.rejects(rpc('Finance',{...payment,recordId:'3'.repeat(32)}),invalid)
    assert.equal(row(await rpc('Admin')).version,1)
  })

  await t.test('partial payment, lost response and repeated saves keep one original receipt',async()=>{
    const pair=await Promise.all([rpc('Finance',payment),rpc('Finance',payment)])
    for(const result of pair){
      const item=row(result)
      assert.equal(item.status,'Issued')
      assert.equal(item.version,2)
      assert.equal(item.entries.length,1)
      assert.equal(item.entries[0].amount,3050)
      assert.equal(item.entries[0].actor,staff.Finance)
    }
    await assert.rejects(rpc('Finance',{...payment,amount:3450}),invalid)
    await assert.rejects(rpc('Admin',{...payment,id:randomUUID()}),conflict)
    await assert.rejects(rpc('Admin',{...payment,id:randomUUID(),version:2,reference:'ref-123'}),invalid)
    for(const edit of [{amount:5000},{tax:0},{status:'Void'},{status:'Paid'},{client:'Other'}])
      await assert.rejects(rpc('Admin',{...invoice,...edit,version:2}),invalid)
  })

  await t.test('payment history is scoped to billing staff and is append-only',async()=>{
    for(const role of ['Manager','Team','Support','Outside']){
      assert.deepEqual(await as(role,'select * from byteloop.billing_entries'),[])
      assert.ok(!JSON.stringify(await rpc(role)).includes(payment.reference))
    }
    for(const role of ['Finance','Admin']){
      assert.equal((await as(role,'select * from byteloop.billing_entries')).length,1)
      await assert.rejects(as(role,'delete from byteloop.billing_entries'),denied)
      await assert.rejects(as(role,'update byteloop.billing_entries set amount=1'),denied)
      await assert.rejects(as(role,'select * from byteloop.invoice_counters'),denied)
    }
    assert.equal((await db.query("select count(*)::int as n from byteloop.audit where resource='billing_entries'")).rows[0].n,1)
  })

  await t.test('settlement clears the alert and a reasoned reversal reopens only that invoice',async()=>{
    const final={...payment,id:randomUUID(),version:2,reference:'',amount:8000,method:'Cash'}
    const paid=await rpc('Finance',final)
    assert.equal(row(paid).status,'Paid')
    assert.ok(!paid.unread.some(a=>a.recordId===invoice.id))
    assert.equal(row(await rpc('Finance',payment)).entries.length,2)
    await assert.rejects(rpc('Admin',{...invoice,version:3}),invalid)
    const reverse={type:'payment',id:randomUUID(),recordId:invoice.id,reverses:payment.id,reason:'Wrong receipt',version:3}
    await assert.rejects(rpc('Admin',{...reverse,reason:' '}),invalid)
    await assert.rejects(rpc('Outside',reverse),invalid)
    await assert.rejects(rpc('Admin',{...reverse,recordId:'3'.repeat(32)}),invalid)
    const corrected=row(await rpc('Admin',reverse))
    assert.equal(corrected.status,'Issued')
    assert.deepEqual(corrected.entries.map(e=>e.amount),[3050,8000,-3050])
    assert.equal(row(await rpc('Admin',reverse)).version,4)
    await assert.rejects(rpc('Admin',{...reverse,version:4,id:randomUUID()}),invalid)
    const settled=row(await rpc('Finance',{...payment,version:4,id:randomUUID()}))
    assert.equal(settled.status,'Paid')
    assert.equal(settled.detail,'INV-000001')
  })

  await t.test('renewal invoices, issue history and cancellation stay linked to the right subscription',async()=>{
    await rpc('Admin',subscription)
    const renewal={...invoice,id:'5'.repeat(32),subscriptionId:subscription.id}
    await assert.rejects(rpc('Outside',{...renewal,owner:staff.Outside}),invalid)
    await assert.rejects(rpc('Finance',{...renewal,client:'Other'}),invalid)
    const created=row(await rpc('Finance',renewal),renewal.id)
    assert.equal(created.subscriptionId,subscription.id)
    await assert.rejects(rpc('Finance',{...renewal,id:'6'.repeat(32)}),invalid)
    await assert.rejects(rpc('Finance',{...renewal,subscriptionId:null,version:1}),invalid)
    await rpc('Admin',{...subscription,status:'Payment failed',issue:'Transfer declined',version:1})
    const active=row(await rpc('Admin',{...subscription,date:'2026-04-02',version:2}),subscription.id)
    assert.deepEqual(active.entries.map(e=>e.type),['Failure','Recovery'])
    assert.equal(active.entries[0].reason,'Transfer declined')
    const cancelled=await rpc('Finance',{...subscription,version:3,status:'Cancelled'})
    assert.equal(row(cancelled,subscription.id).status,'Cancelled')
    await assert.rejects(rpc('Finance',{...subscription,version:4}),invalid)
    assert.equal(row(cancelled,renewal.id).status,'Issued')
  })
})
