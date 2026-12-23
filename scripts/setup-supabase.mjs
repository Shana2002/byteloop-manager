import { spawnSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const projectName='byteloop-manager'

// Let the CLI own login, organization, region and password prompts. Never collect secrets in Vite.
function cli(args,json=false){
  const result=spawnSync(process.execPath,[
    process.env.npm_execpath,'exec','--yes','--package=supabase@3.6.0','--','supabase',
    ...args,...(json?['--output','json']:[]),
  ],{stdio:json?['inherit','pipe','inherit']:'inherit',encoding:'utf8'})
  if(result.status!==0) throw new Error('Supabase '+args.slice(0,2).join(' ')+' failed. Check the CLI output and your login.')
  if(json){
    try{return JSON.parse(result.stdout)}
    catch{throw new Error('The Supabase CLI did not return JSON. Check the CLI version and login.')}
  }
}

export async function provision({run,confirm,save,ref,sleep=wait}){
  const list=()=>{
    const result=run(['projects','list'],true)
    const projects=Array.isArray(result)?result:result.projects
    if(!Array.isArray(projects)) throw new Error('Unable to read the project list.')
    return projects.filter(p=>p.name===projectName).map(p=>({...p,id:p.ref??p.id}))
  }
  let matches=list()
  if(!ref){
    if(matches.length) throw new Error('A ByteLoop project already exists. To resume, run npm run supabase:setup -- YOUR_PROJECT_REF.')
    if(!await confirm('Create byteloop-manager? Check your organization’s plan for possible charges first.'))return
    run(['projects','create',projectName,'--wizard'])
    matches=list()
    if(matches.length!==1) throw new Error('Could not uniquely identify the new project. Check your dashboard before retrying.')
    ref=matches[0].id
  }
  if(!/^[a-z]{20}$/.test(ref) || !matches.some(p=>p.id===ref)){
    throw new Error('Choose a project named byteloop-manager in your account.')
  }
  for(let attempt=0;matches.find(p=>p.id===ref)?.status!=='ACTIVE_HEALTHY';attempt++){
    if(attempt===36)throw new Error('Project is still starting. Resume with npm run supabase:setup -- '+ref)
    await sleep(5000)
    matches=list()
  }
  const remote='--remote='+ref
  const result=run(['projects','api-keys',remote],true)
  const keys=Array.isArray(result)?result:result.keys
  const key=keys?.find(k=>k.type==='publishable' && /^sb_publishable_[\w-]+$/.test(k.api_key))?.api_key
  if(!key)throw new Error('No publishable key found. Create one in the Supabase dashboard, then resume setup.')
  run(['db','push',remote,'--skip-vault'])
  save('VITE_SUPABASE_URL=https://'+ref+'.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY='+key+'\n')
  return ref
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(!process.stdin.isTTY || !process.env.npm_execpath)throw new Error('Run npm run supabase:setup in an interactive terminal.')
    if(existsSync('.env.local')) throw new Error('An .env.local file already exists. Follow supabase/README.md to configure it manually.')
    const connected=await provision({
      run:cli,ref:process.argv[2],
      confirm:async question=>{
        const terminal=createInterface({input:process.stdin,output:process.stdout})
        try{return (await terminal.question(question+' [y/N] ')).trim().toLowerCase()==='y'}
        finally{terminal.close()}
      },
      save:env=>writeFileSync('.env.local',env,{flag:'wx',mode:0o600}),
    })
    if(connected)console.log('Connected to '+connected+'. Follow supabase/README.md to configure Auth and add your first administrator.')
  }catch(err){
    console.error(err.message)
    process.exitCode=1
  }
}
