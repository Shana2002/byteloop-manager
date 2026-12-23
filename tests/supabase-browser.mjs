import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { database, staff } from './postgres.mjs'

// Auth and PostgREST HTTP transport are simulated. Each call runs the real RPC as a DB role.
const {db,rpc}=await database()
const api='http://127.0.0.1:58678'
const server=await createServer({
  envDir:false,
  define:{
    'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(api),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':JSON.stringify('sb_publishable_browser_test'),
  },
  server:{host:'127.0.0.1',port:0},
})
const errors=[]
const browser=await chromium.launch()
try{
  await server.listen()
  const url=server.resolvedUrls.local[0]
  const button=(page,name)=>page.getByRole('button',{name,exact:true})
  async function open(name){
    const page=await browser.newPage({viewport:{width:1280,height:860}})
    page.setDefaultTimeout(7000)
    page.on('pageerror',err=>errors.push(err.message))
    await page.route(api+'/**',async route=>{
      const request=route.request()
      const path=new URL(request.url()).pathname
      const respond=(json,status=200)=>route.fulfill({json,status,headers:{'access-control-allow-origin':'*'}})
      if(path==='/auth/v1/token'){
        const credentials=request.postDataJSON()
        if(credentials.email!==name.toLowerCase()+'@example.test')return respond({message:'Invalid credentials'},400)
        return respond({access_token:'test-'+name,refresh_token:'refresh',token_type:'bearer',expires_in:3600,
          user:{id:staff[name],email:credentials.email,role:'authenticated',user_metadata:{},app_metadata:{}}})
      }
      if(request.headers().authorization!=='Bearer test-'+name)return respond({message:'Missing token'},401)
      if(path==='/auth/v1/logout')return respond({})
      if(path==='/rest/v1/rpc/byteloop_workspace'||path==='/rest/v1/rpc/byteloop_save'){
        try{
          const change=path.endsWith('_save')?request.postDataJSON().change:undefined
          return respond(await rpc(name,change))
        }catch(err){
          return respond({code:err.code,message:err.message},400)
        }
      }
      errors.push('Unexpected request to '+path)
      return respond({},404)
    })
    await page.goto(url)
    await page.getByLabel('Work email').waitFor()
    await page.setViewportSize({width:320,height:740})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.setViewportSize({width:1280,height:860})
    await page.getByLabel('Work email').fill(name.toLowerCase()+'@example.test')
    await page.getByLabel('Password').fill('test-only')
    await button(page,'Sign in').click()
    return page
  }

  const admin=await open('Admin')
  const click=name=>button(admin,name).click()
  await admin.locator('h1').filter({hasText:'Admin'}).waitFor()
  assert.equal(await admin.locator('.demo,.history,.delta').count(),0)
  await click('New project')
  await admin.getByLabel('Project name').fill('Shared project')
  await admin.getByLabel('Client').fill('Example')
  await click('Create project')
  await click('Add milestone')
  await admin.getByLabel('Milestone name').fill('Review layout')
  await admin.getByLabel('Assigned to').selectOption(staff.Team)
  await click('Assign milestone')
  await admin.getByLabel('Message').fill('Review the mobile view.')
  await click('Post')
  await admin.locator('.note p').filter({hasText:'Review the mobile view.'}).waitFor()
  await click('Close')
  await admin.getByRole('button',{name:/Notifications, 1 unread assignment/}).click()
  await admin.locator('.notification-row').filter({hasText:'Shared project'}).waitFor()
  assert.equal(await admin.locator('dialog').getByText('Review layout',{exact:true}).count(),0)
  await click('Mark all as read')
  await admin.getByRole('heading',{name:'Open assignments'}).waitFor()
  await admin.keyboard.press('Escape')
  await admin.reload()
  await admin.getByRole('button',{name:/Notifications, 0 unread assignments/}).click()
  await admin.locator('.notification-row').filter({hasText:'Shared project'}).click()
  await click('Edit')
  const team=await open('Team')
  const teamBell=(count)=>team.getByRole('button',{name:new RegExp('Notifications, '+count+' unread')})
  await teamBell(1).waitFor()
  const campaign={type:'record',id:'c'.repeat(32),kind:'campaign',title:'Launch email',client:'Example',
    owner:staff.Team,version:0,date:'2028-01-15',detail:'Email',status:'Scheduled'}
  await rpc('Manager',campaign)
  await button(team,'Refresh workspace').click()
  await teamBell(2).click()
  // Reassign during the time between refresh and opening the notification.
  await rpc('Manager',{...campaign,version:1,owner:staff.Manager})
  await team.locator('.notification-row').filter({hasText:campaign.title}).click()
  await team.getByRole('alert').filter({hasText:'assignment changed'}).waitFor()
  assert.equal(await team.getByText(campaign.title,{exact:true}).count(),0)
  await button(team,'Close').click()
  await team.setViewportSize({width:320,height:720})
  await teamBell(1).click()
  await team.getByRole('button',{name:/Needs attention/}).click()
  await team.getByText('You have no urgent items.').waitFor()
  await team.getByRole('button',{name:/My assignments/}).click()
  assert.ok(await team.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await team.locator('.notification-row').filter({hasText:'Review layout'}).click()
  await team.getByRole('dialog',{name:'Milestone details'}).waitFor()
  assert.deepEqual((await rpc('Team')).unread,[])
  await button(team,'Back').click()
  await team.setViewportSize({width:1280,height:860})
  await button(team,'Complete Review layout').click()
  await team.locator('dialog h3 small').filter({hasText:'100%'}).waitFor()
  assert.equal(await team.locator('aside').getByText('Billing').count(),0)
  await team.getByLabel('Message').fill('Done.')
  await button(team,'Post').click()
  await team.getByText('Done.',{exact:true}).first().waitFor()

  const project=(await rpc('Admin')).projects[0]
  await rpc('Manager',{...project,type:'record',kind:'project',detail:project.type,title:'Updated title'})
  await admin.getByLabel('Project name').fill('Stale change')
  await click('Save changes')
  await admin.getByRole('alert').filter({hasText:'Someone changed'}).waitFor()
  assert.equal(await admin.getByLabel('Project name').inputValue(),'Stale change')
  await click('Close')
  await click('Refresh workspace')
  await admin.locator('.project-grid').filter({hasText:'Updated title'}).click()
  await admin.locator('dialog').getByText('Done.',{exact:true}).waitFor()
  await admin.reload()
  await admin.locator('.project-grid').filter({hasText:'Updated title'}).waitFor()
  assert.equal(await admin.evaluate(()=>localStorage.getItem('byteloop.workspace.v1')),null)

  await admin.locator('aside nav').getByText('Team',{exact:true}).click()
  await admin.locator('.work-list .person-row').filter({hasText:'Team'}).click()
  await admin.getByLabel('Active member').uncheck()
  await click('Save changes')
  await admin.getByText('Team · Inactive').waitFor()
  await button(team,'Close').click()
  await button(team,'Refresh workspace').or(team.getByRole('heading',{name:'Workspace unavailable'})).first().waitFor()
  if(await button(team,'Refresh workspace').isVisible()) await button(team,'Refresh workspace').click()
  await team.getByText(/no active workspace/).waitFor()
  await button(team,'Sign out').click()
  await team.getByLabel('Work email').waitFor()
  await click('Account and sign out')
  await click('Sign out')
  await admin.getByLabel('Work email').waitFor()
  assert.deepEqual(errors,[])
  console.log('Supabase client, two staff sessions, notifications, writes, conflicts, revocation and sign-out passed.')
}finally{
  await browser.close()
  await server.close()
  await db.close()
}
