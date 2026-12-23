import assert from 'node:assert/strict'
import axe from 'axe-core'

// Inject axe into the browser under test. It is never imported by the application.
export async function checkAccessibility(page,screen){
  await page.evaluate(async()=>{
    await document.fonts.ready
    await Promise.allSettled(document.getAnimations()
      .filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished))
  })
  if(!await page.evaluate(()=>!!window.axe))await page.evaluate(axe.source)
  const failures=await page.evaluate(async()=>{
    const {violations}=await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
      resultTypes:['violations'],
    })
    return violations.map(v=>({
      rule:v.id,count:v.nodes.length,
      examples:v.nodes.slice(0,3).map(n=>({target:n.target,reason:n.failureSummary})),
    }))
  })
  assert.equal(failures.length,0,screen+' accessibility issues '+JSON.stringify(failures))
}
