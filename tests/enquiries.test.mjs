import { test } from 'node:test'
import assert from 'node:assert/strict'
import { database, staff } from './postgres.mjs'
import { website, newKey, digest, newSource, submission } from './enquiries.mjs'
import { handleEnquiry } from '../supabase/functions/website-intake/handler.ts'

const denied={code:'42501'}
const campaign={type:'record',kind:'campaign',id:'4'.repeat(32),owner:staff.Team,version:0,
  status:'Running',title:'Winter launch',client:'Example',date:'2027-01-01',detail:'Email'}

test('function routing and legacy gateway credentials stay separate from the website key',async()=>{
  const key=newKey()
  const request=path=>new Request('https://example.test'+path,{
    method:'POST',headers:{'x-byteloop-key':key,'content-type':'application/json'},
    body:JSON.stringify(submission(crypto.randomUUID())),
  })
  const env=name=>({SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'legacy-test'})[name]
  const send=async(_,options)=>{
    assert.equal(options.headers.get('Authorization'),'Bearer legacy-test')
    assert.equal(options.headers.get('apikey'),'legacy-test')
    assert.equal(options.headers.has('x-byteloop-key'),false)
    assert.ok(!options.body.includes(key))
    assert.ok(JSON.parse(options.body).key_hash===digest(key))
    return Response.json({status:'unauthorized'})
  }
  assert.equal((await handleEnquiry(request('/other/v1/enquiries'),env,send)).status,404)
  assert.equal((await handleEnquiry(request('/website-intake/v1/enquiries'),env,send)).status,401)
  assert.equal((await handleEnquiry(request('/v1/enquiries'),()=>undefined,send)).status,503)
})

test('website intake from server request to staff handoff',async t=>{
  const {db,rpc,as}=await database()
  t.after(()=>db.close())
  const post=website(db)
  const key=newKey()
  const source={...newSource(key),campaignId:campaign.id}
  const payload=submission(source.id)
  await rpc('Manager',campaign)

  await t.test('source management requires an active admin and a valid owner and campaign',async()=>{
    for(const role of ['Manager','Team','Support','Finance','Unassigned'])await assert.rejects(rpc(role,source),denied)
    for(const owner of [staff.Finance,staff.Team,staff.Outside])await assert.rejects(rpc('Admin',{...source,owner}),{code:'BL001'})
    await assert.rejects(rpc('Admin',{...source,campaignId:'0'.repeat(32)}),{code:'BL001'})
    const {sources}=await rpc('Admin',source)
    assert.equal(sources[0].version,1)
    assert.ok(!JSON.stringify(sources).includes(source.keyHash))
    assert.ok(!JSON.stringify((await db.query('select * from byteloop.audit')).rows).includes(source.keyHash))
    await assert.rejects(rpc('Admin',source),{code:'BL409'})
    for(const role of ['anon','Admin','Support','Outside']){
      await assert.rejects(as(role,'select * from byteloop.website_sources'),denied)
      await assert.rejects(as(role,'select * from byteloop.enquiries'),denied)
      await assert.rejects(as(role,'select public.byteloop_receive_enquiry($1,$2)',[JSON.stringify(payload),source.keyHash]),denied)
    }
    assert.deepEqual((await rpc('Outside')).sources,[])
    assert.deepEqual((await rpc('Manager')).sources,[])
  })

  await t.test('malformed, oversize, spam and unauthorized requests leave no data',async()=>{
    assert.equal((await post('',payload)).status,401)
    assert.equal((await post(newKey(),payload)).status,401)
    assert.equal((await post(key,{...payload,sourceId:crypto.randomUUID()})).status,401)
    assert.equal((await post(key,payload,{method:'GET',body:undefined})).status,405)
    assert.equal((await post(key,payload,{headers:{'x-byteloop-key':key,'content-type':'text/plain'}})).status,415)
    assert.equal((await post(key,payload,{body:'{'})).status,400)
    assert.equal((await post(key,payload,{body:'a'.repeat(16385)})).status,413)
    for(const change of [{message:' '},{service:'x'.repeat(101)},{email:'invalid'},{website:'spam'},
      {submissionId:'bad id'},{owner:staff.Admin},{consent:null},{message:'a'.repeat(2001)},
      {consent:{marketing:'yes',noticeVersion:'v1'}},{phone:123},{name:'Line\nbreak'}]){
      assert.equal((await post(key,{...payload,...change})).status,422)
    }
    const failed=await post(key,payload,{},async()=>{throw new Error(key)})
    assert.equal(failed.status,503)
    assert.equal((await failed.text()).includes(key),false)
    assert.equal((await rpc('Support')).items.length,0)
  })

  await t.test('one receipt, alert and lead for simultaneous retries, followed by a named handoff',async()=>{
    const requests=await Promise.all([post(key,payload),post(key,payload)])
    assert.deepEqual(requests.map(r=>r.status).sort(),[200,201])
    const result=await requests[0].json()
    const duplicate=await requests[1].json()
    assert.equal(result.id,duplicate.id)
    assert.equal(result.receivedAt,duplicate.receivedAt)
    assert.notEqual(result.duplicate,duplicate.duplicate)
    assert.equal((await post(key,{...payload,message:'Different'})).status,409)
    const support=await rpc('Support')
    assert.equal(support.items.length,1)
    const [lead]=support.items
    assert.equal(lead.id,result.id)
    assert.equal(lead.owner,staff.Support)
    assert.equal(lead.status,'New')
    assert.equal(lead.date,new Date(result.receivedAt).toISOString().slice(0,10))
    assert.equal(support.unread.length,1)
    assert.equal(support.receipts[lead.id].marketingConsent,false)
    assert.equal(support.receipts[lead.id].phone,payload.phone)
    assert.equal(support.receipts[lead.id].campaignId,undefined)
    assert.equal((await rpc('Manager')).receipts[lead.id].campaignId,campaign.id)
    for(const role of ['Team','Finance','Outside'])assert.deepEqual((await rpc(role)).receipts,{})
    await assert.rejects(rpc('Support',{...lead,type:'record',description:'Modified'}),{code:'BL001'})
    await rpc('Support',{...lead,type:'record',status:'Qualified',owner:staff.Manager})
    assert.equal((await rpc('Support')).unread.length,0)
    assert.ok((await rpc('Manager')).unread.some(a=>a.recordId===lead.id))
    assert.equal((await post(key,payload)).status,200)
    assert.equal((await rpc('Support')).items[0].status,'Qualified')
  })

  await t.test('rate limits isolate sources and preserve idempotent retries',async()=>{
    for(let i=2;i<=30;i++)assert.equal((await post(key,{...payload,submissionId:'form-'+i})).status,201)
    const limited=await post(key,{...payload,submissionId:'form-31'})
    assert.equal(limited.status,429)
    assert.equal(limited.headers.get('retry-after'),'60')
    assert.equal((await post(key,payload)).status,200)
    const other=newKey()
    const second=newSource(other)
    await rpc('Admin',second)
    assert.equal((await post(other,{...payload,sourceId:second.id})).status,201)
    assert.equal((await post(other,payload)).status,401)
    await db.exec("update byteloop.enquiries set received_at=received_at-interval '61 seconds'")
    assert.equal((await post(key,{...payload,submissionId:'form-31'})).status,201)
  })

  await t.test('pause, key rotation, future routing and owner deactivation',async()=>{
    await rpc('Admin',{...source,version:1,enabled:false})
    assert.equal((await post(key,payload)).status,401)
    const replacement=newKey()
    await rpc('Admin',{...source,version:2,keyHash:digest(replacement),owner:staff.Manager,campaignId:null})
    assert.equal((await post(key,payload)).status,401)
    assert.equal((await post(replacement,payload)).status,200)
    const result=await post(replacement,{...payload,submissionId:'new',consent:{marketing:true,noticeVersion:'v2'}})
    assert.equal(result.status,201)
    const {id}=await result.json()
    const admin=await rpc('Admin')
    assert.equal(admin.items.find(i=>i.id===id).owner,staff.Manager)
    assert.equal(admin.receipts[id].campaignId,undefined)
    assert.equal(admin.receipts[id].marketingConsent,true)
    await rpc('Admin',{type:'person',id:staff.Manager,name:'Manager',role:'Manager',version:1,active:false})
    assert.equal((await post(replacement,{...payload,submissionId:'blocked'})).status,503)
  })
})
