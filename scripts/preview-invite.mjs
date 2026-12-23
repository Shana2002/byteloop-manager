import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { loadEnv } from 'vite'

export function invitation(){
  const {config,error}=ts.readConfigFile('supabase/config.jsonc',ts.sys.readFile)
  if(error)throw new Error('Could not read supabase/config.jsonc.')
  const {subject,content_path}=config.auth.email.template.invite
  const html=readFileSync(content_path,'utf8')
  return {subject,html}
}

const escape=value=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

export function preview(url=''){
  const project=/^https:\/\/([a-z0-9]{20})\.supabase\.co\/?$/.exec(url)?.[1]??'_'
  const {subject,html}=invitation()
  // The displayed sample uses inert links. Copy the unmodified Go template for Supabase.
  const sample=html.replaceAll('{{ .Email }}','alex@example.test')
    .replaceAll('{{ .ConfirmationURL }}','#preview').replaceAll('{{ .SiteURL }}','#preview')
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Staff invitation · ByteLoop Manager</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.55 Inter,system-ui,sans-serif;color:#182033}
main{display:grid;grid-template-columns:minmax(320px,430px) 1fr;min-height:100vh}
section{padding:clamp(28px,5vw,76px) clamp(20px,3vw,44px)}
h1{font-size:30px;line-height:1.25;letter-spacing:-1px;margin:0 0 16px}
p{color:#3f495e}a{color:#2849d3}label,button{font-size:14px;font-weight:600}
label{display:block;margin-top:24px}input,textarea{display:block;width:100%;border:1px solid #d5dbe6;border-radius:8px;padding:10px;margin:6px 0 10px;color:inherit;font-family:inherit;font-size:14px;line-height:1.5}
textarea{height:120px;font:12px/1.5 monospace;resize:vertical}
button{background:#3757ed;color:white;border:0;border-radius:8px;padding:11px 16px;cursor:pointer}
button:hover{background:#2849d3}iframe{height:100%;width:100%;min-height:600px;border:0;background:#f7f9fc}
[role=status]{color:#107452;font-size:14px;min-height:22px}
@media(max-width:855px){main{grid-template-columns:100%}section{max-width:540px;margin:auto}}
</style>
<main><section>
<h1>Staff invitation</h1>
<p>Open <a href="https://supabase.com/dashboard/project/${project}/auth/templates" target="_blank" rel="noopener noreferrer">Supabase email templates</a> and select <strong>Invite user</strong>. Paste both fields and save.</p>
<label for="subject">Subject</label><input readonly id="subject" value="${escape(subject)}">
<button data-copy="subject">Copy subject</button>
<label for="html">Email body</label><textarea readonly id="html" spellcheck="false">${escape(html)}</textarea>
<button data-copy="html">Copy HTML</button>
<p role="status"></p><p>Preview links are disabled. Supabase fills in the recipient and links when it sends the invitation.</p>
</section><iframe sandbox title="Sample invitation" srcdoc="${escape(sample)}"></iframe></main>
<script>
for(const button of document.querySelectorAll('button'))button.onclick=async()=>{
  const field=document.getElementById(button.dataset.copy)
  const status=document.querySelector('[role=status]')
  try{
    await navigator.clipboard.writeText(field.value)
    status.textContent=field.id==='subject'?'Subject copied.':'HTML copied.'
  }catch{
    field.focus()
    field.select()
    status.textContent='Use Ctrl+C or Command+C to copy the selection.'
  }
}
</script></html>`
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const file=resolve('supabase/.temp/invite-preview.html')
  mkdirSync('supabase/.temp',{recursive:true})
  writeFileSync(file,preview(loadEnv('development',process.cwd()).VITE_SUPABASE_URL))
  console.log('Open',pathToFileURL(file).href)
}
