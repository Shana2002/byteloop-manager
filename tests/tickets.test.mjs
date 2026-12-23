import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database,staff } from './postgres.mjs'
import { digest,newKey } from './enquiries.mjs'
import { appKey,customer,endpoint,form,makeRequest,newApp,tickets } from './tickets.mjs'

const denied={code:'42501'}
const otherCustomer={...customer,id:'acct-56'}

test('in-app support from authenticated customer to ByteLoop staff',async t=>{
  const {db,rpc,as}=await database()
  t.after(()=>db.close())
  const {desk,lookup,create,edge}=tickets(db)
  const key=appKey(),otherKey=appKey()
  const app=newApp(key)
  const second={...newApp(otherKey),name:'Inventory app'}
  const outsideKey=appKey()
  const post={...form,requester:customer}
  let id

  await t.test('only an active admin can configure their own apps and assign eligible staff',async()=>{
    for(const role of ['Manager','Team','Finance','Support','Unassigned'])await assert.rejects(rpc(role,app),denied)
    for(const owner of [staff.Outside,staff.Team,staff.Finance])await assert.rejects(rpc('Admin',{...app,owner}),{code:'BL001'})
    await rpc('Admin',app)
    await rpc('Admin',second)
    await rpc('Outside',{...newApp(outsideKey),owner:staff.Outside})
    await assert.rejects(rpc('Admin',app),{code:'BL409'})
    const snapshot=await rpc('Admin')
    assert.equal(snapshot.supportApps.length,2)
    assert.ok(!JSON.stringify(snapshot).includes(app.keyHash))
    assert.ok(!JSON.stringify((await db.query('select * from byteloop.audit')).rows).includes(app.keyHash))
    for(const role of ['anon','Admin','Support','Outside']){
      await assert.rejects(as(role,'select * from byteloop.support_apps'),denied)
      await assert.rejects(as(role,'select * from byteloop.app_tickets'),denied)
      await assert.rejects(as(role,'select public.byteloop_support_ticket($1,$2)',[JSON.stringify(post),app.keyHash]),denied)
    }
  })

  await t.test('the app server derives identity and rejects cross-origin and forged requests',async()=>{
    assert.equal((await desk(key,makeRequest(),null)).status,401)
    assert.equal((await desk(key,makeRequest(form,{origin:'https://other.example.test'}))).status,403)
    assert.equal((await desk(key,makeRequest(form,{'x-byteloop-desk':'0'}))).status,403)
    assert.equal((await desk(key,makeRequest({...form,requester:otherCustomer}))).status,422)
    assert.equal((await desk(key,makeRequest({...form,body:'x'.repeat(17000)}))).status,413)
    assert.equal((await desk(key,makeRequest({...form,owner:staff.Admin}))).status,422)
    assert.equal((await desk(key,makeRequest({...form,body:' '}))).status,422)
  })

  await t.test('the Edge Function rejects invalid keys, routes, malformed input and injected staff fields',async()=>{
    for(const invalid of ['',newKey(),appKey()])assert.equal((await create(invalid)).status,401)
    assert.equal((await edge(endpoint,{})).status,405)
    assert.equal((await edge(endpoint+'/invalid',{})).status,404)
    assert.equal((await create(key,post,{body:'{'})).status,400)
    assert.equal((await create(key,post,{body:'x'.repeat(17000)})).status,413)
    assert.equal((await create(key,post,{headers:{'x-byteloop-key':key}})).status,415)
    for(const override of [{operation:'read'},{subject:' '},{subject:'x'.repeat(101)},{priority:'Critical'},
      {status:'Resolved'},{owner:staff.Manager},{body:'x'.repeat(2001)},{externalId:'bad id'},
      {requester:{...customer,email:'bad'}},{requester:{...customer,id:''}},{requester:null}]){
      assert.equal((await create(key,{...post,...override})).status,422)
    }
    assert.equal((await rpc('Admin')).items.length,0)
  })

  await t.test('a lost response and concurrent retries create just one ticket and assignment',async()=>{
    const lost=await desk(key,makeRequest(),customer,async(url,options)=>{
      await edge(url,options)
      throw new Error('Connection lost '+key)
    })
    assert.equal(lost.status,503)
    assert.ok(!(await lost.text()).includes(key))
    const results=await Promise.all([desk(key),desk(key)])
    assert.deepEqual(results.map(r=>r.status),[200,200])
    const receipt=await results[0].json()
    id=receipt.id
    assert.deepEqual(await results[1].json(),receipt)
    assert.equal((await desk(key,makeRequest({...form,subject:'Something else'}))).status,409)
    const support=await rpc('Support')
    assert.equal(support.items.length,1)
    assert.equal(support.items[0].owner,staff.Support)
    assert.equal(support.items[0].detail,'High')
    assert.equal(support.items[0].date,receipt.receivedAt.slice(0,10))
    assert.equal(support.unread.length,1)
    assert.equal(support.unread[0].recordId,id)
    assert.equal(support.appTickets[id].email,customer.email)
    assert.deepEqual(support.supportApps,[])
    for(const role of ['Team','Finance','Outside'])assert.deepEqual((await rpc(role)).appTickets,{})
  })

  await t.test('status stays scoped to one app and requester, including across workspaces',async()=>{
    assert.equal((await lookup(key,id,otherCustomer)).status,404)
    assert.equal((await lookup(otherKey,id)).status,404)
    assert.equal((await lookup(outsideKey,id)).status,404)
    assert.equal((await edge(endpoint+'/'+id,{headers:{'x-byteloop-key':key}})).status,404)
    assert.equal((await desk(otherKey)).status,201)
    assert.equal((await desk(outsideKey)).status,201)
    assert.equal((await lookup(key,'0'.repeat(32))).status,404)
  })

  await t.test('staff triage preserves the original, internal notes stay private and replay preserves changes',async()=>{
    const ticket=(await rpc('Manager')).items.find(i=>i.id===id)
    for(const field of ['title','description','client']){
      await assert.rejects(rpc('Support',{...ticket,type:'record',[field]:'Edited'}),{code:'BL001'})
    }
    await rpc('Support',{type:'note',recordId:id,text:'Private investigation'})
    await rpc('Support',{...ticket,type:'record',status:'In progress',owner:staff.Manager,detail:'Normal',date:'2028-01-02'})
    const manager=await rpc('Manager')
    assert.ok(manager.unread.some(a=>a.recordId===id))
    assert.equal(manager.items.find(i=>i.id===id).notes[0].text,'Private investigation')
    const status=await (await lookup(key,id)).json()
    assert.deepEqual(Object.keys(status).sort(),['id','receivedAt','status'])
    assert.equal(status.status,'In progress')
    assert.deepEqual(await (await desk(key)).json(),status)
    assert.equal((await rpc('Manager')).items.find(i=>i.id===id).detail,'Normal')
  })

  await t.test('pause and rotation revoke old keys, recovery keeps existing receipt IDs',async()=>{
    await rpc('Admin',{...app,version:1,enabled:false})
    assert.equal((await create(key)).status,401)
    assert.equal((await lookup(key,id)).status,503)
    const replacement=appKey()
    await rpc('Admin',{...app,version:2,keyHash:digest(replacement)})
    assert.equal((await create(key)).status,401)
    assert.equal((await lookup(replacement,id)).status,200)
    await rpc('Admin',{type:'person',id:staff.Support,name:'Support',role:'Support',version:1,active:false})
    const retry={...post,externalId:'unavailable'}
    assert.equal((await create(replacement,retry)).status,503)
    await rpc('Admin',{...app,version:3,keyHash:undefined,owner:staff.Admin})
    assert.equal((await create(replacement,retry)).status,201)
    assert.equal((await desk(replacement)).status,200)
  })

  await t.test('rate limits accept status reads and identical retries and recover after a minute',async()=>{
    await rpc('Admin',{...second,version:1,owner:staff.Admin})
    for(let i=2;i<=30;i++)assert.equal((await create(otherKey,{...post,externalId:'case-'+i})).status,201)
    const limited=await create(otherKey,{...post,externalId:'case-31'})
    assert.equal(limited.status,429)
    assert.equal(limited.headers.get('retry-after'),'60')
    const original=await create(otherKey)
    assert.equal(original.status,200)
    assert.equal((await lookup(otherKey,(await original.json()).id)).status,200)
    await db.exec("update byteloop.app_tickets set received_at=received_at-interval '61 seconds'")
    assert.equal((await create(otherKey,{...post,externalId:'case-31'})).status,201)
  })
})
