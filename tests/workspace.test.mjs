import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sampleData } from '../src/seed.ts'
import { active, allowed, day, money, progress, update, workspace } from '../src/model.ts'

const initial = sampleData()
const [admin, manager, team, , support, finance, marketing] = initial.people

test('each role has the expected section access', () => {
  for (const person of initial.people) assert.ok(allowed(person,'Overview'))
  for (const page of ['Projects','Milestones','Marketing','Tickets','Leads','Billing','Team']) {
    assert.ok(allowed(admin,page))
    assert.equal(allowed(manager,page),page!=='Billing')
    assert.equal(allowed(team,page),['Projects','Milestones','Marketing'].includes(page))
    assert.equal(allowed(support,page),['Tickets','Leads'].includes(page))
    assert.equal(allowed(marketing,page),page==='Leads')
    assert.equal(allowed(finance,page),page==='Billing')
  }
})

test('team sees only member projects and assigned campaigns', () => {
  const visible=workspace(initial, team)
  assert.deepEqual(visible.projects.map(p=>p.id),['p0','p2','p3','p4','p6'])
  assert.ok(visible.items.length>0 && visible.items.every(i=>i.kind==='campaign' && i.owner===team.id))
  assert.ok(!visible.milestones.some(m=>m.project.id==='p1'))
  assert.equal(workspace(initial, support).projects.length,0)
  assert.ok(workspace(initial, finance).items.every(i=>['invoice','subscription'].includes(i.kind)))
})

test('milestone assignment controls project access and completion only changes the assigned task', () => {
  const p=initial.projects[1]
  const m=p.milestones.find(m=>!m.done)
  const action={type:'milestone',projectId:p.id,milestone:{...m,owner:team.id}}
  assert.equal(update(initial,team,action),initial)
  const assigned=update(initial,manager,action)
  assert.ok(workspace(assigned,team).projects.some(project=>project.id===p.id))
  const done=update(assigned,team,{...action,milestone:{...m,title:'Invalid',done:true}})
  const saved=done.projects.find(row=>row.id===p.id)
  assert.equal(progress(saved),100)
  assert.equal(saved.milestones.find(row=>row.id===m.id).owner,team.id)
  assert.equal(saved.milestones.find(row=>row.id===m.id).title,m.title)
  assert.equal(progress(p),80)
  assert.equal(update(initial,manager,{type:'project',project:{...p,status:'Completed'}}),initial)
})

test('comments require access, and team members cannot reassign other people’s work', () => {
  const project=initial.projects[0]
  const note={type:'note',recordId:project.id,note:{author:'admin',text:'Review',time:new Date().toISOString()}}
  assert.equal(update(initial,support,note),initial)
  const withNote=update(initial,team,note)
  assert.equal(withNote.projects[0].notes.at(-1).author,team.id)
  const other=project.milestones.find(m=>m.owner!==team.id)
  assert.equal(update(initial,team,{type:'milestone',projectId:project.id,milestone:{...other,done:!other.done}}),initial)
  assert.equal(update(initial,team,{type:'project',project}),initial)
})

test('finance, support and staff role changes are separate', () => {
  const invoice=initial.items.find(i=>i.kind==='invoice')
  const action={type:'payment',id:crypto.randomUUID(),recordId:invoice.id,amount:invoice.amount,method:'Cash',date:day(),version:0}
  for(const actor of [team,manager,support]) assert.equal(update(initial,actor,action),initial)
  const paid=update(initial,finance,action)
  assert.equal(active(paid.items.find(i=>i.id===invoice.id)),false)
  assert.equal(money(31505).replace(/\s/g,' '),'LKR 315.05')
  const role={type:'person',person:{...team,role:'Finance'}}
  assert.equal(update(initial,manager,role),initial)
  assert.ok(update(initial,admin,role).people.some(p=>p.id===team.id&&p.role==='Finance'))
  assert.equal(update(initial,admin,{type:'person',person:{...admin,role:'Team'}}),initial)
})

test('calendar offsets cross year boundaries using local dates', () => {
  assert.equal(day(1,new Date(2026,11,31,23,59)),'2027-01-01')
  assert.equal(day(-1,new Date(2024,2,1,0,5)),'2024-02-29')
})
