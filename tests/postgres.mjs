import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

export const staff = Object.fromEntries(
  ['Admin','Manager','Team','Support','Finance','Outside','Unassigned','Marketing'].map((role,i)=>
    [role,'10000000-0000-4000-8000-00000000000'+i])
)

export async function database(){
  const db = new PGlite()
  // Emulate the Supabase Auth boundary only. Execute real SQL, RLS and grants.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, email text unique);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.uid() to authenticated;
  `)
  for(const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort()){
    await db.exec(readFileSync('supabase/migrations/'+file,'utf8'))
  }
  for(const [name,id] of Object.entries(staff)){
    await db.query('insert into auth.users values ($1,$2)',[id,name.toLowerCase()+'@example.test'])
  }
  await db.exec(readFileSync('supabase/bootstrap.sql','utf8')
    .replace('REPLACE_WITH_STAFF_EMAIL','admin@example.test').replace('REPLACE_WITH_STAFF_NAME','Admin'))
  await db.exec("insert into byteloop.workspaces(name) values ('Other')")
  for(const [name,id] of Object.entries(staff)){
    if(name!=='Unassigned' && name!=='Admin') await db.query(`
      insert into byteloop.staff(id,workspace_id,name,role)
      select $1,id,$2,$3 from byteloop.workspaces where name=$4
    `, [id,name,name==='Outside'?'Admin':name,name==='Outside'?'Other':'ByteLoop'])
  }
  return workspaceClient(db)
}

export function workspaceClient(db){
  const as = (name,sql,params=[]) => db.transaction(async tx=>{
    await tx.exec(name==='anon'?'set local role anon':'set local role authenticated')
    if(name!=='anon') await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[staff[name]])
    return (await tx.query(sql,params)).rows
  })
  const rpc = async (name,change) => {
    const rows = change ? await as(name,'select public.byteloop_save($1) as data',[JSON.stringify(change)])
      : await as(name,'select public.byteloop_workspace() as data')
    return rows[0].data
  }
  return {db,as,rpc}
}
