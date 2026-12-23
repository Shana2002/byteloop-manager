import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, staff } from './postgres.mjs'

const project = {
  type:'record',kind:'project',id:'a'.repeat(32),title:'Launch',client:'Example',detail:'Design',
  owner:staff.Manager,date:'2027-03-10',status:'On track',mark:1,version:0,
}
const milestone = {
  type:'milestone',projectId:project.id,id:'b'.repeat(32),owner:staff.Team,
  title:'Review',date:'2027-03-09',done:false,version:0,
}
const note = {type:'note',recordId:project.id,text:'Reviewed',author:staff.Admin,time:'2000-01-01'}
const campaign = {...project,kind:'campaign',id:'c'.repeat(32),owner:staff.Team,status:'Draft',detail:'Social'}
const invoice = {...project,kind:'invoice',id:'d'.repeat(32),owner:staff.Finance,status:'Issued',currency:'LKR',amount:10010}
const ticket = {...project,kind:'ticket',id:'e'.repeat(32),owner:staff.Support,status:'Open',detail:'High'}
const member = {type:'person',id:staff.Team,role:'Team',active:false,name:'Team',version:1}
const denied = {code:'42501'}

test('Supabase database contract',async t=>{
  const {db,rpc,as}=await database()
  t.after(()=>db.close())

  await t.test('anonymous and unassigned accounts cannot read or mutate workspace data',async()=>{
    await assert.rejects(rpc('anon'),denied)
    await assert.rejects(rpc('anon',project),denied)
    assert.equal(await rpc('Unassigned'),null)
    await assert.rejects(rpc('Unassigned',project),denied)
    await assert.rejects(as('Admin','select * from byteloop.audit'),denied)
    await assert.rejects(as('Admin','update byteloop.staff set active=false'),denied)
    await assert.rejects(as('Team',"select byteloop.save_person(null,'{}')"),denied)
    assert.deepEqual((await rpc('Team')).people.map(p=>p.id),[staff.Team])
  })

  await t.test('membership grants access and authorship comes from the active session',async()=>{
    const created=await rpc('Manager',project)
    assert.equal(created.projects[0].version,1)
    assert.equal((await rpc('Team')).projects.length,0)
    await assert.rejects(rpc('Team',note),denied)
    await assert.rejects(rpc('Support',note),denied)
    await assert.rejects(rpc('Team',milestone),denied)
    await assert.rejects(rpc('Admin',{...milestone,owner:staff.Outside}),{code:'BL001'})
    await assert.rejects(rpc('Manager',{...milestone,owner:staff.Finance}),{code:'BL001'})
    await rpc('Manager',milestone)
    const visible=await rpc('Team',note)
    assert.equal(visible.projects[0].notes[0].author,staff.Team)
    assert.ok(!visible.projects[0].notes[0].time.startsWith('2000-01-01'))
    assert.ok(!visible.people.some(p=>p.id===staff.Finance))
    assert.deepEqual(await as('Support','select * from byteloop.notes'),[])
    assert.deepEqual(await as('Outside','select * from byteloop.milestones'),[])
    await assert.rejects(rpc('Outside',note),denied)
    await assert.rejects(rpc('Outside',{...project,version:1,owner:staff.Outside}),{code:'BL409'})
    assert.equal((await rpc('Outside')).projects.length,0)
    await assert.rejects(rpc('Team',{...project,version:1,owner:staff.Team}),denied)
  })

  await t.test('server enforces completion, version checks and team field restrictions',async()=>{
    const complete={...project,status:'Completed',version:1}
    await assert.rejects(rpc('Manager',complete),{code:'BL001'})
    const done={...milestone,version:1,owner:staff.Admin,title:'Forgery',done:true}
    const saved=(await rpc('Team',done)).projects[0].milestones[0]
    assert.equal(saved.title,'Review')
    assert.equal(saved.owner,staff.Team)
    assert.equal(saved.done,true)
    await assert.rejects(rpc('Manager',done),{code:'BL409'})
    await rpc('Manager',complete)
    const reopened=(await rpc('Team',{...milestone,version:2})).projects[0]
    assert.equal(reopened.status,'On track')
    assert.equal(reopened.version,3)
    assert.equal(reopened.notes.length,1)
    await assert.rejects(rpc('Admin',{...project,version:3,date:'2027-02-30'}),{code:'22008'})
    await rpc('Manager',{...milestone,version:3,owner:staff.Manager})
    assert.deepEqual((await rpc('Team')).projects,[])
    await assert.rejects(rpc('Team',{...milestone,version:4}),denied)
    await assert.rejects(rpc('Team',note),denied)
  })

  await t.test('billing, support and campaign data remain separated in direct reads and writes',async()=>{
    await rpc('Support',ticket)
    await rpc('Finance',invoice)
    await rpc('Manager',campaign)
    await rpc('Support',{...ticket,id:'f'.repeat(32),kind:'lead',detail:'test@example.test',status:'New'})
    await rpc('Finance',{...invoice,id:'1'.repeat(32),kind:'subscription',detail:'Monthly',status:'Payment failed'})
    for(const [role,expected] of Object.entries({
      Admin:['campaign','invoice','lead','subscription','ticket'],Manager:['campaign','lead','ticket'],
      Support:['lead','ticket'],Finance:['invoice','subscription'],Team:['campaign'],Outside:[],
      Marketing:['lead'],
    })){
      const data=await rpc(role)
      assert.deepEqual(data.items.map(i=>i.kind).sort(),expected)
      const rows=await as(role,"select kind from byteloop.records where kind <> 'project'")
      assert.deepEqual(rows.map(i=>i.kind).sort(),expected)
    }
    for(const role of ['Team','Support','Manager']){
      await assert.rejects(rpc(role,{...invoice,version:1,status:'Paid'}),denied)
      await assert.rejects(rpc(role,{...note,recordId:invoice.id}),denied)
    }
    await assert.rejects(rpc('Manager',{...campaign,id:invoice.id,version:1}),denied)
    await assert.rejects(rpc('Finance',{...invoice,version:1,amount:-1}),{code:'23514'})
    const updated=await rpc('Team',{...campaign,version:1,status:'Running',owner:staff.Support,title:'Changed'})
    assert.equal(updated.items[0].title,campaign.title)
    assert.equal(updated.items[0].owner,staff.Team)
    assert.equal(updated.items[0].status,'Running')
    assert.equal((await rpc('Finance')).items.find(i=>i.kind==='invoice').amount,10010)
  })

  await t.test('staff changes require an admin, preserve history and revoke existing sessions',async()=>{
    await assert.rejects(rpc('Manager',member),denied)
    await assert.rejects(rpc('Admin',{...member,id:staff.Admin}),denied)
    await assert.rejects(rpc('Admin',{...member,id:staff.Outside}),{code:'BL409'})
    await assert.rejects(rpc('Admin',{...member,version:0,email:'outside@example.test'}),{code:'BL001'})
    await rpc('Admin',{...member,version:0,email:'unassigned@example.test',role:'Support',name:'New'})
    assert.equal((await rpc('Unassigned')).items.length,2)
    await rpc('Admin',member)
    assert.equal(await rpc('Team'),null)
    assert.deepEqual(await as('Team','select * from byteloop.records'),[])
    await assert.rejects(rpc('Team',{...note,recordId:campaign.id}),denied)
    const log=await db.query("select actor,previous,current_row from byteloop.audit where resource='staff' order by id desc limit 1")
    assert.equal(log.rows[0].actor,staff.Admin)
    assert.equal(log.rows[0].previous.active,true)
    assert.equal(log.rows[0].current_row.active,false)
  })
})
