// Self-contained customer form. The only endpoint it calls is the host app's own server.
class ByteLoopSupport extends HTMLElement {
  constructor(){
    super()
    const root=this.attachShadow({mode:'open'})
    root.innerHTML=`
      <style>
        :host{display:block;color:#17233a;font:400 15px/1.5 Inter,system-ui,sans-serif;max-width:520px}
        *{box-sizing:border-box}
        [hidden]{display:none!important}
        section{background:#fff;border:1px solid #dfe4ed;border-radius:14px;padding:clamp(16px,4vw,26px)}
        h2,p{margin:0}
        h2{display:flex;align-items:center;gap:10px;font-size:21px;line-height:1.35;letter-spacing:-.03em;font-weight:600}
        svg{width:23px;height:23px;color:#344de3;flex-shrink:0}
        p{color:#53617a;margin-top:8px;font-size:14px}
        #help{margin-top:-10px}
        form,.receipt{margin-top:22px;display:grid;gap:17px;grid-template-columns:minmax(0,1fr)}
        label{display:grid;gap:6px;font-size:14px;font-weight:550}
        input,textarea,select,button{border:1px solid #cdd5e1;border-radius:8px;min-width:0;min-height:44px;
          padding:10px 12px;color:inherit;background:white;font-family:inherit;font-size:16px;line-height:1.4}
        input,textarea,select{width:100%;font-weight:400;caret-color:#344de3}
        textarea{resize:vertical;min-height:122px;line-height:1.45}
        input:hover,textarea:hover,select:hover{border-color:#8294b1}
        :focus-visible{outline:3px solid #6882ff;outline-offset:2px}
        ::selection{background:#dae4ff}
        button{font-size:14px;font-weight:600;cursor:pointer;padding:10px 16px}
        button:hover{background:#f1f5fa}
        .primary{color:white;background:#354ee3;border-color:transparent}
        .primary:hover{background:#253cc4}
        button:disabled{cursor:wait;opacity:.65}
        .row{display:flex;gap:12px;flex-wrap:wrap;align-items:end;justify-content:space-between}
        .row label{flex:1;max-width:160px;min-width:100px}
        .receipt p{margin:0}
        strong{color:#17233a;font-variant-numeric:tabular-nums}
        [role=alert]{color:#aa263e}
        p:empty{display:none}
        @media(max-width:365px){.row>*{min-width:100%}.row label{max-width:none;min-width:100%}}
      </style>
      <section aria-labelledby="heading">
        <h2 id="heading" tabindex="-1">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 14v-2a9 9 0 1 1 18 0v6a3 3 0 0 1-3 3h-5"/>
            <rect x="3" y="11" width="5" height="8" rx="2"/><rect x="16" y="11" width="5" height="7" rx="2"/>
          </svg><span>Contact support</span>
        </h2>
        <form>
          <label>Subject<input name="subject" required maxlength="100" autocomplete="off"></label>
          <label>What happened?<textarea name="body" required maxlength="2000" rows="5" aria-describedby="help"></textarea></label>
          <p id="help">Include the steps that led to the issue. Leave out passwords and payment details.</p>
          <div class="row">
            <label>Priority<select name="priority"><option>Normal</option><option>High</option><option>Low</option></select></label>
            <button class="primary" type="submit">Submit ticket</button>
          </div>
        </form>
        <div class="receipt" hidden>
          <p>Ticket <strong id="reference"></strong> is with the support team.</p>
          <p>Status <strong id="state"></strong></p>
          <div class="row"><button id="another">New request</button><button class="primary" id="check">Check status</button></div>
        </div>
        <p role="alert"></p><p role="status"></p>
      </section>`
    const find=selector=>root.querySelector(selector)
    const form=find('form')
    const receipt=find('.receipt')
    const submit=find('[type=submit]')
    const check=find('#check')
    const error=find('[role=alert]')
    const notice=find('[role=status]')
    const heading=find('h2')
    let ticketId=''
    let externalId=''
    let busy=false
    const updateView=()=>{
      form.hidden=!!ticketId
      receipt.hidden=!ticketId
      find('h2 span').textContent=ticketId?'Ticket received':'Contact support'
      heading.focus()
    }
    const send=async()=>{
      if(busy)return
      const lookup=!!ticketId
      const button=lookup?check:submit
      const original=button.textContent
      error.textContent=''
      notice.textContent=''
      const values=Object.fromEntries(new FormData(form))
      if(!lookup&&(!values.subject.trim()||!values.body.trim())){
        error.textContent='Enter a subject and describe the issue.'
        return
      }
      busy=true
      button.textContent=lookup?'Checking…':'Submitting…'
      for(const control of root.querySelectorAll('button,input,select,textarea'))control.disabled=true
      try{
        const url=new URL(this.getAttribute('endpoint')||'/api/support',location.origin)
        if(url.origin!==location.origin)throw new Error()
        const options={method:lookup?'GET':'POST',headers:{'X-ByteLoop-Desk':'1'},mode:'same-origin',
          cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)}
        if(lookup)url.searchParams.set('ticket',ticketId)
        else{
          externalId ||= crypto.randomUUID()
          options.headers['Content-Type']='application/json'
          options.body=JSON.stringify({...values,externalId})
        }
        const result=await fetch(url,options)
        if(!result.ok){
          const reasons={
            401:'Sign in again to use the support desk.',
            404:'This ticket is unavailable for your account.',
            409:'That request ID is already in use. Submit a new ticket only if this is a separate issue.',
            413:'Shorten the description and try again.',
            422:'Check the subject and description, then try again.',
            429:'Support is busy. Try again in one minute.',
          }
          if(!reasons[result.status])throw new Error()
          error.textContent=reasons[result.status]
          if(result.status===409){externalId='';submit.textContent='Submit new ticket'}
          return
        }
        const data=await result.json()
        if(!/^[0-9a-f]{32}$/.test(data.id)||!['Open','In progress','Waiting','Resolved'].includes(data.status))
          throw new Error()
        ticketId=data.id
        find('#reference').textContent='#'+ticketId.slice(0,8)
        find('#state').textContent=data.status
        if(lookup)notice.textContent='Last checked at '+new Date().toLocaleTimeString()+'.'
        else{
          form.reset()
          updateView()
          this.dispatchEvent(new CustomEvent('ticket-created',{detail:{id:ticketId},bubbles:true}))
        }
      }catch{
        error.textContent=lookup?'Could not check the status. Try again.':
          'We couldn’t confirm delivery. Retry with the same details to avoid a duplicate.'
      }finally{
        busy=false
        if(button.textContent!=='Submit new ticket')button.textContent=original
        for(const control of root.querySelectorAll('button,input,select,textarea'))control.disabled=false
      }
    }
    form.addEventListener('submit',event=>{event.preventDefault();send()})
    check.addEventListener('click',send)
    find('#another').addEventListener('click',()=>{
      externalId=ticketId=''
      submit.textContent='Submit ticket'
      error.textContent=notice.textContent=''
      updateView()
    })
  }
}
if(!customElements.get('byteloop-support'))customElements.define('byteloop-support',ByteLoopSupport)
