import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { database, staff, workspaceClient } from './postgres.mjs'
import { newKey, newSource, submission, website } from './enquiries.mjs'
import { appKey, customer, makeRequest, newApp, tickets } from './tickets.mjs'

const report=readFileSync('supabase/release-check.sql','utf8')
const summary=async db=>(await db.query(report)).rows[0]
const history=async db=>(await db.query('select * from byteloop.audit order by id')).rows
const roles=['Admin','Manager','Team','Support','Finance','Marketing','Outside']
const snapshots=async rpc=>Promise.all(roles.map(role=>rpc(role)))
const denied={code:'42501'}

test('restore a local backup with history, private alerts and interrupted deliveries',async t=>{
  const original=await database()
  const sourceKey=newKey(),source=newSource(sourceKey),key=appKey(),app=newApp(key)
  const lead=submission(source.id)
  const invoice={type:'record',kind:'invoice',id:'1'.repeat(32),title:'Retainer',client:'Example',date:'2026-03-02',
    version:0,owner:staff.Finance,amount:11050,tax:1050,currency:'LKR',status:'Issued'}
  const payment={type:'payment',recordId:invoice.id,id:randomUUID(),amount:3050,date:'2025-01-01',
    method:'Bank transfer',reference:'REHEARSAL',version:1}
  let backup,audit,before,visible
  try{
    const {db,rpc}=original
    // Simulate an earlier audit period in the disposable fixture only.
    await db.exec("update byteloop.audit set changed_at=changed_at-interval '2 years'")
    await rpc('Admin',source)
    await rpc('Admin',app)
    const project=await rpc('Admin',{type:'record',kind:'project',id:'2'.repeat(32),title:'Pilot',client:'Example',
      owner:staff.Admin,version:0,detail:'Development',date:'2027-06-12',status:'On track'})
    await rpc('Admin',{type:'readAssignments',ids:[project.unread[0].id]})
    await rpc('Finance',invoice)
    await rpc('Finance',payment)

    // One request fails before commit. The other loses its response after commit.
    const failed=await website(db)(sourceKey,lead,{},async()=>{throw new Error('Offline')})
    assert.equal(failed.status,503)
    const {desk,edge}=tickets(db)
    const lost=await desk(key,makeRequest(),customer,async(url,options)=>{
      await edge(url,options)
      throw new Error('Lost response')
    })
    assert.equal(lost.status,503)
    before=await summary(db)
    assert.equal(before.website_receipts,0)
    assert.equal(before.ticket_receipts,1)
    assert.equal(before.billing_entries,1)
    assert.equal(before.missing_rls,0)
    assert.equal(before.unsafe_grants,0)
    assert.equal(before.unexpected_rpc_access,0)
    assert.equal(before.unroutable_connections,0)
    audit=await history(db)
    assert.equal(before.audit_entries,audit.length)
    assert.ok(before.last_audit-before.first_audit>700*86400000)
    for(const secret of [sourceKey,source.keyHash,key,app.keyHash])assert.ok(!JSON.stringify(audit).includes(secret))
    visible=await snapshots(rpc)
    backup=await db.dumpDataDir('none')
  }finally{
    await original.db.close()
  }

  const {db,rpc,as}=workspaceClient(new PGlite({loadDataDir:backup}))
  t.after(()=>db.close())
  await db.waitReady
  await t.test('all role views, previous audit entries and access controls survive recovery',async()=>{
    assert.deepEqual(await summary(db),before)
    assert.deepEqual(await history(db),audit)
    assert.deepEqual(await snapshots(rpc),visible)
    assert.deepEqual((await rpc('Admin')).unread,[])
    assert.equal((await rpc('Support')).unread.length,1)
    await assert.rejects(rpc('anon'),denied)
    assert.equal(await rpc('Unassigned'),null)
    await assert.rejects(rpc('Unassigned',invoice),denied)
    for(const role of roles){
      await assert.rejects(as(role,'select * from byteloop.audit'),denied)
      await assert.rejects(as(role,'delete from byteloop.audit where false'),denied)
    }
  })

  await t.test('retry with the same identifiers preserves committed receipts and unread state',async()=>{
    const ticket=(await rpc('Support')).items[0]
    const result=await tickets(db).desk(key)
    assert.equal(result.status,200)
    assert.equal((await result.json()).id,ticket.id)
    await rpc('Finance',payment)
    assert.deepEqual(await summary(db),before)
    const retry=website(db)
    const sent=await retry(sourceKey,lead)
    assert.equal(sent.status,201)
    const receipt=await sent.json()
    const duplicate=await retry(sourceKey,lead)
    assert.equal(duplicate.status,200)
    assert.equal((await duplicate.json()).id,receipt.id)
    const queue=await rpc('Support')
    assert.equal(queue.items.length,2)
    assert.deepEqual(queue.unread.map(a=>a.recordId).sort(),[ticket.id,receipt.id].sort())
    const after=await summary(db)
    assert.equal(after.website_receipts,1)
    assert.equal(after.pending_alerts,before.pending_alerts+1)
    assert.equal(after.audit_entries,before.audit_entries+1)
    assert.deepEqual((await history(db)).slice(0,audit.length),audit)
    const id='3'.repeat(32)
    const next=await rpc('Finance',{...invoice,id})
    assert.equal(next.items.find(item=>item.id===id).detail,'INV-000002')
  })

  await t.test('release report detects permission and owner changes in a discarded transaction',async()=>{
    await assert.rejects(db.transaction(async tx=>{
      await tx.exec(`
        alter table byteloop.audit disable row level security;
        grant update on byteloop.audit to authenticated;
        grant execute on function public.byteloop_support_ticket(jsonb,text) to anon;
        update byteloop.staff set active=false where role='Support';
      `)
      const drift=await summary(tx)
      assert.equal(drift.missing_rls,1)
      assert.equal(drift.unsafe_grants,1)
      assert.equal(drift.unexpected_rpc_access,1)
      assert.equal(drift.unroutable_connections,2)
      throw new Error('Discard fixture')
    }),/Discard fixture/)
  })
})
