import assert from 'node:assert/strict'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkOutput, releaseConfig } from '../scripts/build-release.mjs'

const url='https://xxxxxxxxxxxxxxxxxxxx.supabase.co'
const key='sb_publishable_synthetic_browser_key'
const env={VITE_SUPABASE_URL:url,VITE_SUPABASE_PUBLISHABLE_KEY:key}

test('staff builds require a hosted origin and a browser key, with demo mode disabled',()=>{
  assert.deepEqual(releaseConfig({...env,VITE_SUPABASE_URL:url+'/',VITE_DEMO:'false'}),{url,key})
  for(const value of [undefined,'',url+'/path',url+'.example.test',url.replace('https:','http:'),
    url.replace('https://','https://user@'),'http://127.0.0.1:54321']){
    assert.throws(()=>releaseConfig({...env,VITE_SUPABASE_URL:value}),/VITE_SUPABASE_URL/)
  }
  for(const value of [undefined,'','sb_publishable_','sb_secret_synthetic_internal_key','eyJ.fake.token']){
    assert.throws(()=>releaseConfig({...env,VITE_SUPABASE_PUBLISHABLE_KEY:value}),/PUBLISHABLE_KEY/)
  }
  assert.throws(()=>releaseConfig({...env,VITE_DEMO:'true'}),/VITE_DEMO/)
})

test('release inspection rejects mismatched settings, leaked inputs, demo seeds and extra files',t=>{
  const output=mkdtempDisposableSync(join(tmpdir(),'byteloop-inspect-'))
  t.after(()=>output.remove())
  const inspect=()=>checkOutput(output.path,{url,key})
  const write=(file,text)=>writeFileSync(join(output.path,file),text)
  const client=JSON.stringify([url,key])
  write('client.js',client)
  inspect()
  write('client.js',url)
  assert.throws(inspect,/expected Supabase/)
  write('client.js',client)
  for(const value of ['Orbit Website','sb_secret_synthetic_internal_key','bl_'+'1'.repeat(64),
    'bt_'+'2'.repeat(64),'postgresql://user:pass@localhost/postgres']){
    write('chunk.js',value)
    assert.throws(inspect,err=>/credential or sample/.test(err.message)&&!err.message.includes(value))
  }
  write('chunk.js','')
  write('client.js.map','{}')
  assert.throws(inspect,/Unexpected file/)
})
