import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { database, staff } from './postgres.mjs'
import { invitations } from './invitations.mjs'
import { invitation, preview } from '../scripts/preview-invite.mjs'

const member={name:'New member',email:'New@Example.test',role:'Support'}

test('ByteLoop invitations use the Auth acceptance link and keep the sample out of outgoing email',()=>{
  const {subject,html}=invitation()
  assert.match(subject,/ByteLoop Manager/)
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(match=>match[1]),
    ['{{ .ConfirmationURL }}','{{ .SiteURL }}'])
  assert.match(html,/\{\{ \.Email \}\}/)
  assert.doesNotMatch(html,/example\.test|<script|<form|<img|#preview/i)
  const local=preview('https://xxxxxxxxxxxxxxxxxxxx.supabase.co')
  assert.match(local,/dashboard\/project\/xxxxxxxxxxxxxxxxxxxx\/auth\/templates/)
  assert.match(local,/alex@example\.test/)
})

test('staff invitation and membership',async t=>{
  const {db,rpc}=await database()
  t.after(()=>db.close())
  const {handle,submit,sent}=invitations(db,rpc)
  const url='https://project.example.test/functions/v1/invite-member'

  await t.test('CORS supports the browser but only a current Admin can invite',async()=>{
    const preflight=await handle(new Request(url,{method:'OPTIONS'}))
    assert.equal(preflight.status,204)
    assert.match(preflight.headers.get('access-control-allow-headers'),/authorization/)
    assert.equal((await handle(new Request(url,{method:'POST'}))).status,401)
    assert.equal((await submit('Unknown',member)).status,401)
    for(const name of ['Manager','Team','Finance','Support','Marketing','Unassigned'])
      assert.equal((await submit(name,member)).status,403)
    for(const invalid of [{email:'bad'},{name:' '},{role:'Owner'},{workspaceId:'other'},{id:staff.Outside},
      {redirectTo:'https://untrusted.example'},{active:true},{name:'a'.repeat(101)}])
      assert.ok([400,422].includes((await submit('Admin',{...member,...invalid})).status))
    assert.deepEqual(sent,[])
  })

  await t.test('known accounts link without delivery and never switch workspaces or reactivate silently',async()=>{
    const payload={...member,email:' unASSIGNED@example.test ',role:'Marketing'}
    const added=await submit('Admin',payload)
    assert.equal(added.status,200)
    assert.equal((await added.json()).invited,false)
    assert.ok((await rpc('Unassigned')).people.some(p=>p.id===staff.Unassigned&&p.role==='Marketing'))
    const replay=await submit('Admin',{...payload,role:'Admin'})
    assert.equal(replay.status,409)
    assert.match((await replay.json()).message,/already on your team/)
    const elsewhere=await submit('Admin',{...member,email:'outside@example.test'})
    assert.equal(elsewhere.status,409)
    assert.doesNotMatch(await elsewhere.text(),/Other|Outside/)
    await rpc('Admin',{type:'person',id:staff.Unassigned,version:1,name:member.name,active:false,role:'Support'})
    const inactive=await submit('Admin',payload)
    assert.equal(inactive.status,409)
    assert.match((await inactive.json()).message,/inactive/)
    assert.equal(await rpc('Unassigned'),null)
    assert.deepEqual(sent,[])
  })

  await t.test('new email sends once and links the returned ID with the inviting Admin as actor',async()=>{
    const result=await submit('Admin',member)
    assert.equal(result.status,201)
    const {workspace,invited}=await result.json()
    assert.equal(invited,true)
    const {rows:[entry]}=await db.query("select id from auth.users where email='new@example.test'")
    const person=workspace.people.find(p=>p.id===entry.id)
    assert.equal(person.role,'Support')
    assert.equal(person.name,member.name)
    const audit=await db.query("select actor from byteloop.audit where resource='staff' and current_row->>'id'=$1",[entry.id])
    assert.deepEqual(audit.rows,[{actor:staff.Admin}])
    assert.equal((await submit('Admin',member)).status,409)
    assert.deepEqual(sent,['new@example.test'])
  })

  await t.test('SMTP restrictions, limits and failures keep membership unchanged and hide server details',async()=>{
    for(const [status,code,expected,text] of [
      [400,'email_address_not_authorized',422,/custom SMTP/],
      [429,'over_email_send_rate_limit',429,/email limit/],
      [500,'unexpected_failure',502,/email settings/],
    ]){
      const mail=invitations(db,rpc,()=>Response.json({error_code:code,msg:'sb_secret_example'},{status}))
      const result=await mail.submit('Admin',{...member,email:'blocked@example.test'})
      assert.equal(result.status,expected)
      const {message}=await result.json()
      assert.match(message,text)
      assert.doesNotMatch(message,/sb_secret_example/)
    }
    assert.equal((await db.query("select id from auth.users where email='blocked@example.test'")).rows.length,0)
  })

  await t.test('interrupted linking cannot attach the wrong account and a retry skips email',async()=>{
    const id=randomUUID()
    const mail=invitations(db,rpc,async email=>{
      await db.query('insert into auth.users(id,email) values ($1,$2)',[id,email])
      return Response.json({id:randomUUID(),email})
    })
    const payload={...member,email:'retry@example.test'}
    const result=await mail.submit('Admin',payload)
    assert.equal(result.status,409)
    assert.match((await result.json()).message,/Invitation sent/)
    assert.ok(!(await rpc('Admin')).people.some(p=>p.id===id))
    const retry=await mail.submit('Admin',payload)
    assert.equal(retry.status,200)
    assert.equal((await retry.json()).invited,false)
    assert.deepEqual(mail.sent,[payload.email])
  })

  await t.test('an Admin deactivated during delivery cannot grant access or send another invitation',async()=>{
    const id=randomUUID()
    const mail=invitations(db,rpc,async email=>{
      await db.query('insert into auth.users(id,email) values ($1,$2)',[id,email])
      await db.query('update byteloop.staff set active=false where id=$1',[staff.Admin])
      return Response.json({id,email})
    })
    const payload={...member,email:'pending@example.test'}
    assert.equal((await mail.submit('Admin',payload)).status,409)
    assert.deepEqual((await db.query('select id from byteloop.staff where id=$1',[id])).rows,[])
    assert.equal((await mail.submit('Admin',{...member,email:'another@example.test'})).status,403)
    assert.deepEqual(mail.sent,[payload.email])
  })
})
