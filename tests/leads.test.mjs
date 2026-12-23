import assert from 'node:assert/strict'
import { test } from 'node:test'
import { database, staff } from './postgres.mjs'
import { newKey, newSource, submission, website } from './enquiries.mjs'
import { day, update, workspace } from '../src/model.ts'
import { inbox } from '../src/inbox.ts'
import { sampleData } from '../src/seed.ts'

const lead={type:'record',kind:'lead',id:'e'.repeat(32),version:0,owner:'',title:'Design',
  client:'Riley Example',phone:'+1 (202) 555-0137',company:'Oak Studio',location:'Colombo',
  leadSource:'Exhibition',detail:'',date:'2026-12-23',followUp:'2026-12-26',status:'New',description:'Call after lunch'}
const denied={code:'42501'}

test('manual lead intake, shared ownership, follow-up and privacy',async t=>{
  const {db,as,rpc}=await database()
  t.after(()=>db.close())
  await rpc('Admin',{type:'person',version:0,email:'unassigned@example.test',name:'Second rep',role:'Marketing'})
  const key=newKey(),source=newSource(key)
  await rpc('Admin',source)
  const receipt=await website(db)(key,submission(source.id))
  assert.equal(receipt.status,201)
  const [submitted]=(await rpc('Support')).items
  const web={...submitted,type:'record'}

  await t.test('website details, assignment rules and private notes stay separate',async()=>{
    await rpc('Admin',{type:'note',recordId:web.id,text:'Private enquiry'})
    await assert.rejects(rpc('Admin',{...web,owner:staff.Marketing}),{code:'BL001'})
    await assert.rejects(rpc('Support',{...web,location:'New location'}),{code:'BL001'})
    await assert.rejects(rpc('Marketing',{...web,owner:staff.Marketing}),denied)
    await assert.rejects(rpc('Marketing',{type:'note',recordId:web.id,text:'Invalid'}),denied)
    await assert.rejects(rpc('Marketing',{...lead,kind:'campaign',status:'Draft',detail:'Email',owner:staff.Marketing}),denied)
    assert.deepEqual((await rpc('Marketing')).receipts,{})
    assert.deepEqual(await as('Marketing','select * from byteloop.notes'),[])
    assert.deepEqual(await as('Marketing','select * from byteloop.records'),[])
  })

  await t.test('validate contacts, permissions and assignment before creating a record',async()=>{
    for(const name of ['Team','Finance'])await assert.rejects(rpc(name,lead),denied)
    for(const owner of [staff.Team,staff.Finance,staff.Outside])
      await assert.rejects(rpc('Support',{...lead,owner}),{code:'BL001'})
    await assert.rejects(rpc('Admin',{...lead,phone:''}),{code:'BL001'})
    for(const change of [{detail:'invalid'},{phone:'12-34'},{phone:'bad1234567'},{location:'a'.repeat(301)},{status:'Draft'}])
      await assert.rejects(rpc('Admin',{...lead,...change}),{code:'23514'})
    const {people}=await rpc('Support',lead)
    assert.ok(people.some(p=>p.id===staff.Marketing))
    for(const name of ['Team','Finance','Outside'])
      assert.deepEqual(await as(name,"select id from byteloop.records where kind='lead'"),[])
    for(const name of ['Marketing','Unassigned']){
      const {items,unread}=await rpc(name)
      assert.equal(items.length,1)
      assert.equal(items[0].owner,'')
      for(const k of ['client','detail','phone','company','location','leadSource','followUp','description'])
        assert.equal(items[0][k],lead[k])
      assert.deepEqual(unread,[])
    }
  })

  await t.test('claim once, keep shared visibility, reassign and close without stale alerts',async()=>{
    const claim={...lead,owner:staff.Marketing,version:1,client:'Ignored during claim'}
    const first=await rpc('Marketing',claim)
    assert.equal(first.items[0].client,lead.client)
    assert.equal(first.unread[0].recordId,lead.id)
    await assert.rejects(rpc('Unassigned',{...claim,owner:staff.Unassigned}),{code:'BL409'})
    await assert.rejects(rpc('Unassigned',{...claim,version:2,owner:staff.Unassigned}),denied)
    await assert.rejects(rpc('Marketing',{...claim,version:2,owner:staff.Admin}),{code:'BL001'})
    await rpc('Marketing',{type:'note',recordId:lead.id,text:'Called'})
    const changed=await rpc('Marketing',{...lead,owner:staff.Marketing,version:2,
      status:'Contacted',followUp:'2027-01-05',detail:'riley@example.test'})
    assert.equal(changed.items[0].followUp,'2027-01-05')
    const seen=(await rpc('Unassigned')).items[0]
    assert.equal(seen.notes[0].author,staff.Marketing)
    assert.equal(seen.detail,'riley@example.test')
    await rpc('Manager',{...seen,type:'record',owner:''})
    assert.deepEqual((await rpc('Marketing')).unread,[])
    await rpc('Admin',{...lead,version:4,owner:staff.Unassigned})
    assert.equal((await rpc('Unassigned')).unread.length,1)
    const closed=await rpc('Unassigned',{...lead,version:5,owner:staff.Unassigned,status:'Won',followUp:''})
    assert.deepEqual(closed.unread,[])
    assert.equal(closed.items[0].followUp,undefined)
    await rpc('Admin',{type:'person',id:staff.Marketing,name:'Marketer',role:'Marketing',active:false,version:1})
    assert.equal(await rpc('Marketing'),null)
    await assert.rejects(rpc('Support',{...lead,version:6,owner:staff.Marketing}),{code:'BL001'})
  })
})

test('demo hides website leads from Marketing and tracks due callbacks separately from new assignments',()=>{
  let data=sampleData()
  const marketer=data.people.find(p=>p.role==='Marketing')
  const queue=()=>workspace(data,marketer)
  const feed=()=>inbox(queue(),data,marketer)
  assert.ok(queue().items.length>0&&queue().items.every(i=>i.kind==='lead'&&!data.receipts[i.id]))
  const shared=queue().items.find(i=>!i.owner)
  const item={...shared,owner:marketer.id}
  data=update(data,marketer,{type:'item',item})
  assert.equal(feed().unread[0].panel.id,item.id)
  data=update(data,marketer,{type:'item',item:{...item,status:'Contacted',followUp:day(1)}})
  assert.ok(!feed().urgent.some(r=>r.panel.id===item.id))
  data=update(data,marketer,{type:'item',item:{...item,status:'Contacted',followUp:day(-1)}})
  assert.ok(feed().urgent.some(r=>r.panel.id===item.id))
  const submitted=data.items.find(i=>data.receipts[i.id])
  assert.equal(update(data,marketer,{type:'item',item:{...submitted,owner:marketer.id}}),data)
})
