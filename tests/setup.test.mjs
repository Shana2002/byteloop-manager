import test from 'node:test'
import assert from 'node:assert/strict'
import { provision } from '../scripts/setup-supabase.mjs'

const ref='a'.repeat(20)
const existing={ref:'b'.repeat(20),name:'Other',status:'ACTIVE_HEALTHY'}
const target={ref,name:'byteloop-manager',status:'ACTIVE_HEALTHY'}
const keys=[{type:'secret',api_key:'sb_secret_private'},{type:'publishable',api_key:'sb_publishable_public'}]

test('setup creates a dedicated project and scopes migration and environment to it',async()=>{
  const calls=[]
  let created=false,ready=false,env
  await provision({
    run(args){
      calls.push(args)
      switch(args[1]){
        case 'list':return created?[existing,{...target,status:ready?target.status:'COMING_UP'}]:[existing]
        case 'create':created=true;return
        case 'api-keys':return keys
      }
    },
    sleep:async()=>{ready=true},
    confirm:async()=>true,
    save:data=>{env=data},
  })
  assert.deepEqual(calls.filter(args=>args[1]!=='list'),[
    ['projects','create','byteloop-manager','--wizard'],
    ['projects','api-keys','--remote='+ref],
    ['db','push','--remote='+ref,'--skip-vault'],
  ])
  assert.equal(env,'VITE_SUPABASE_URL=https://'+ref+'.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_public\n')
})

test('setup stops before creating duplicates, targeting unrelated projects or using a secret key',async()=>{
  const options={
    run(args){
      if(args[1]==='list')return [existing,target]
      if(args[1]==='api-keys')return [keys[0]]
      assert.fail('Unexpected command')
    },
    save:()=>assert.fail('Unexpected write'),
  }
  await assert.rejects(provision(options),/already exists/)
  await assert.rejects(provision({...options,ref:existing.ref}),/Choose a project/)
  await assert.rejects(provision({...options,ref}),/No publishable key/)
})
