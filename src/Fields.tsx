import type { FormEvent, ReactNode } from 'react'
import type { Kind } from './model'
import { useWorkspace } from './store'

export type Fields = (key:string)=>string
export function Form({children,label,onSave,onCancel}:{children:ReactNode;label:string;onSave:(get:Fields)=>void;onCancel?:()=>void}){
  const {show,saving}=useWorkspace()
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    const values=new FormData(event.currentTarget)
    onSave(k=>String(values.get(k)??'').trim())
  }
  return <form className="form" onSubmit={submit}>
    {children}
    <div className="form-footer"><button className="secondary" type="button" onClick={onCancel??(()=>show(null))}>Cancel</button>
      <button className="primary" type="submit" disabled={saving}>{saving?'Saving…':label}</button></div>
  </form>
}
export function TextField({name,label,value='',type='text',required=true}:{name:string;label:string;value?:string;type?:string;required?:boolean}){
  return <label>{label}<input name={name} type={type} defaultValue={value} required={required}
    pattern={type==='text'?'.*\\S.*':undefined} minLength={1} maxLength={100}
    min={type==='date'?'2000-01-01':undefined} max={type==='date'?'2100-12-31':undefined}/></label>
}
export function Select({name,label,values,value}:{name:string;label:string;values:readonly string[];value?:string}){
  return <label>{label}<select name={name} defaultValue={value}>{values.map(v=><option key={v}>{v}</option>)}</select></label>
}
export function Assignee({value,kind}:{value?:string;kind?:Kind}){
  const {data,user}=useWorkspace()
  const staff=data.people.filter(p=>p.active!==false && (p.role==='Admin'|| (kind==='invoice'||kind==='subscription'?p.role==='Finance':
    p.role==='Manager'|| (kind==='ticket'||kind==='lead'?p.role==='Support':p.role==='Team'))))
  const unavailable=value && !staff.some(p=>p.id===value)
  return <label>Assigned to<select name="owner" required defaultValue={unavailable?'':value??user.id}>
    {unavailable&&<option value="" disabled>Choose an active assignee</option>}
    {staff.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
  </select></label>
}
