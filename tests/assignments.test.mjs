import assert from 'node:assert/strict'
import { test } from 'node:test'
import { database, staff } from './postgres.mjs'
import { inbox } from '../src/inbox.ts'
import { update, workspace } from '../src/model.ts'
import { sampleData } from '../src/seed.ts'

const base={
  type:'record',kind:'project',title:'New site',client:'Example',detail:'Development',
  id:'e'.repeat(32),version:0,date:'2027-03-05',owner:staff.Admin,status:'On track',
}
const task={
  type:'milestone',title:'Landing page',projectId:base.id,id:'a'.repeat(32),
  date:'2027-03-02',owner:staff.Team,done:false,version:0,
}
const mark=(...ids)=>({type:'readAssignments',ids})
const denied={code:'42501'}

test('pending alerts are transactional, private and tied to the current assignment',async t=>{
  const {db,as,rpc}=await database()
  t.after(()=>db.close())

  await t.test('failed changes and rolled back assignments leave no alerts',async()=>{
    await assert.rejects(rpc('Team',base),denied)
    await assert.rejects(db.transaction(async tx=>{
      await tx.exec("set local role authenticated")
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[staff.Admin])
      const {rows}=await tx.query('select public.byteloop_save($1) as result',[JSON.stringify(base)])
      assert.equal(rows[0].result.unread.length,1)
      throw new Error('Cancel assignment')
    }),/Cancel assignment/)
    const result=await rpc('Admin')
    assert.deepEqual(result.unread,[])
    assert.deepEqual(result.projects,[])
    await assert.rejects(rpc('Unassigned',mark()),denied)
    await assert.rejects(as('anon','select * from byteloop.assignment_alerts'),denied)
    await assert.rejects(as('Admin','delete from byteloop.assignment_alerts'),denied)
  })

  await t.test('self-assignments appear once, read state is independent of edits and versions',async()=>{
    const created=await rpc('Admin',base)
    assert.equal(created.unread.length,1)
    const [alert]=created.unread
    assert.deepEqual(alert,{id:alert.id,recordId:base.id,recipient:staff.Admin})
    assert.deepEqual((await rpc('Manager')).unread,[])
    const edited=await rpc('Manager',{...base,version:1,title:'Renamed'})
    assert.deepEqual(edited.unread,[])
    assert.deepEqual((await rpc('Admin')).unread,[alert])
    const read=await rpc('Admin',mark(alert.id))
    assert.equal(read.projects[0].version,2)
    assert.deepEqual(read.unread,[])
    const again=await rpc('Admin',{...base,version:2})
    assert.deepEqual(again.unread,[])
    assert.deepEqual((await rpc('Admin',mark(alert.id))).unread,[])
  })

  await t.test('another user cannot inspect or clear an alert, even as workspace admin',async()=>{
    const manager=await rpc('Manager',task)
    assert.deepEqual(manager.unread,[])
    const [alert]=(await rpc('Team')).unread
    assert.equal(alert.milestoneId,task.id)
    assert.equal(alert.recordId,base.id)
    assert.equal(alert.recipient,staff.Team)
    for(const other of ['Admin','Manager','Outside','Support','Finance']){
      assert.deepEqual(await as(other,'select id from byteloop.assignment_alerts'),[])
      assert.deepEqual((await rpc(other,mark(alert.id))).unread,[])
    }
    assert.deepEqual((await rpc('Team')).unread,[alert])
    await assert.rejects(rpc('Team',{...task,version:42,done:true}),{code:'BL409'})
    assert.deepEqual((await rpc('Team')).unread,[alert])
  })

  await t.test('reassignment replaces the alert, stale acknowledgement preserves later assignments',async()=>{
    const [old]=(await rpc('Team')).unread
    const mine=await rpc('Admin',{...task,owner:staff.Admin,version:1})
    assert.equal(mine.unread.length,1)
    assert.deepEqual((await rpc('Team')).unread,[])
    await rpc('Admin',{...task,version:2})
    const [current]=(await rpc('Team',mark(old.id))).unread
    assert.notEqual(current.id,old.id)
    assert.deepEqual((await rpc('Admin')).unread,[])
    const campaign={...base,id:'c'.repeat(32),kind:'campaign',detail:'Email',owner:staff.Team,status:'Draft'}
    await rpc('Manager',campaign)
    const [latest,older]=(await rpc('Team')).unread
    assert.equal(latest.recordId,campaign.id)
    assert.deepEqual(older,current)
    assert.deepEqual((await rpc('Team',mark(current.id))).unread,[latest])
    const done=await rpc('Team',{...campaign,version:1,status:'Completed'})
    assert.deepEqual(done.unread,[])
    const reopened=await rpc('Team',{...campaign,version:2,status:'Running'})
    assert.deepEqual(reopened.unread,[])
    await rpc('Admin',{...task,id:'b'.repeat(32)})
    const completed=await rpc('Team',{...task,id:'b'.repeat(32),version:1,done:true})
    assert.deepEqual(completed.unread,[])
  })

  await t.test('closed work stays quiet and role changes revoke alert visibility',async()=>{
    const invoice={...base,id:'f'.repeat(32),kind:'invoice',owner:staff.Finance,currency:'LKR',status:'Issued',amount:500}
    await rpc('Admin',invoice)
    const ticket={...base,id:'1'.repeat(32),kind:'ticket',owner:staff.Support,detail:'High',status:'Open'}
    await rpc('Admin',ticket)
    await rpc('Admin',{...ticket,id:'2'.repeat(32),status:'Resolved'})
    assert.deepEqual((await rpc('Support')).unread.map(a=>a.recordId),[ticket.id])
    assert.deepEqual((await rpc('Finance')).unread.map(a=>a.recordId),[invoice.id])
    await rpc('Admin',{type:'person',id:staff.Finance,name:'Finance',role:'Team',active:true,version:1})
    assert.deepEqual((await rpc('Finance')).unread,[])
    assert.deepEqual(await as('Finance','select * from byteloop.assignment_alerts'),[])
    await rpc('Admin',{type:'person',id:staff.Support,name:'Support',role:'Support',active:false,version:1})
    assert.equal(await rpc('Support'),null)
    assert.deepEqual(await as('Support','select * from byteloop.assignment_alerts'),[])
    await assert.rejects(rpc('Support',mark()),denied)
  })
})

test('demo inbox separates self, teammates, open assignments and urgent work',()=>{
  let data=sampleData()
  const [admin,manager,team]=data.people
  const list=user=>inbox(workspace(data,user),data,user)
  const project={...data.projects[0],id:'project',owner:admin.id,milestones:[],notes:[],status:'At risk'}
  data=update(data,admin,{type:'project',project})
  const milestone={...task,id:'milestone',owner:team.id}
  data=update(data,admin,{type:'milestone',projectId:project.id,milestone})
  assert.equal(list(admin).unread[0].title,project.title)
  assert.ok(list(admin).urgent.some(row=>row.panel.id===project.id))
  assert.equal(list(team).unread[0].title,task.title)
  assert.equal(list(manager).unread.length,0)
  data=update(data,team,mark(...data.unread.map(a=>a.id)))
  assert.equal(list(team).unread.length,0)
  assert.equal(list(admin).unread.length,1)
  assert.ok(list(team).read.some(r=>r.panel.id===milestone.id))
  data=update(data,admin,{type:'milestone',projectId:project.id,milestone:{...milestone,owner:manager.id}})
  assert.ok(!list(team).rows.some(r=>r.panel.id===milestone.id))
  assert.equal(list(manager).unread.length,1)
  data=update(data,manager,{type:'milestone',projectId:project.id,milestone:{...milestone,owner:manager.id,done:true}})
  assert.equal(list(manager).unread.length,0)
})
