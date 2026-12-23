import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build, loadEnv } from 'vite'

// The Vercel release target is the hosted Supabase app. Local stacks use npm run dev.
export function releaseConfig(env){
  const url=env.VITE_SUPABASE_URL?.trim()
  const key=env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if(env.VITE_DEMO&&env.VITE_DEMO!=='false')throw new Error('Disable VITE_DEMO for the staff release.')
  if(!url||!/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url))
    throw new Error('Set VITE_SUPABASE_URL to the hosted project HTTPS origin.')
  if(!key||!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key))
    throw new Error('Set VITE_SUPABASE_PUBLISHABLE_KEY to the public browser key.')
  return {url:new URL(url).origin,key}
}

export function checkOutput(dir,config){
  let connected=false
  for(const name of readdirSync(dir,{recursive:true,withFileTypes:true})){
    if(name.isDirectory())continue
    if(!name.isFile()||!/\.(js|css|html|svg|woff2?)$/.test(name.name))
      throw new Error('Unexpected file in the static output. Review dist before publishing.')
    if(/\.woff2?$/.test(name.name))continue
    const body=readFileSync(join(name.parentPath,name.name),'utf8')
    if(/sb_secret_[\w-]{15,}|sbp_[a-f\d]{30,}|\b(?:bl|bt)_[0-9a-f]{64}\b|postgres(?:ql)?:\/\/\S+:\S+@|-----BEGIN [\w ]*PRIVATE KEY-----|Orbit Website|Example studio|Riley Example/i.test(body))
      throw new Error('Release includes a possible server credential or sample record. Review the build inputs.')
    if(name.name.endsWith('.js')&&body.includes(config.url)&&body.includes(config.key))connected=true
  }
  if(!connected)throw new Error('The release did not include the expected Supabase client settings.')
}

export async function buildRelease(env,outDir='dist'){
  const config=releaseConfig(env)
  await build({
    configFile:false,envDir:false,envPrefix:'BYTELOOP_INTERNAL_UNUSED_',mode:'production',
    define:{
      'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(config.url),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify(config.key),
      'import.meta.env.VITE_DEMO':'"false"',
    },
    build:{outDir,sourcemap:false,emptyOutDir:outDir==='dist'},
  })
  checkOutput(outDir,config)
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await buildRelease(loadEnv('production',process.cwd()))
  console.log('Verified the connected ByteLoop staff build in dist.')
}
