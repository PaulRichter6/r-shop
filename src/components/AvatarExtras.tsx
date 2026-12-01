import { QrCode } from 'lucide-react'
import { useState } from 'react'
import type { AvatarProfile } from '../types.ts'

const key='r-shop-avatar-presets-v1'
const prefix='rshop-avatar:'
const fields={shape:3,skin:5,shirt:6,expression:4,hair:5,hairColor:5,accessory:5,height:3,faceShape:3,eyes:3}
interface Outfit {label:string;avatar:AvatarProfile}
function encode(profile:AvatarProfile) {
  const data = {name:profile.name,...Object.fromEntries(Object.keys(fields).map(field=>[field,profile[field as keyof AvatarProfile]]))}
  return prefix+btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data))))
    .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
function decode(code:string):AvatarProfile {
  if (!code.startsWith(prefix) || code.length>1000) throw new Error('Paste a r Shop avatar code.')
  try {
    const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(
      atob(code.slice(prefix.length).replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0))))
    if (typeof raw?.name!=='string' || raw.name.length>28) throw new Error()
    const result:Record<string,string|number>={name:raw.name.trim()}
    for (const [field,count] of Object.entries(fields)) {
      const value=raw[field]
      if (value===undefined && ['height','faceShape','eyes'].includes(field)) continue
      if (!Number.isInteger(value) || value<0 || value>=count) throw new Error()
      result[field]=value
    }
    return result as unknown as AvatarProfile
  } catch {throw new Error('This avatar code is invalid.')}
}
function readOutfits():Outfit[] {
  try {
    const values:Outfit[]=JSON.parse(localStorage.getItem(key) ?? '[]')
    return values.filter(value=>typeof value.label==='string' && value.avatar).slice(0,8)
  } catch {return []}
}

export function AvatarExtras({avatar,replace}:{avatar:AvatarProfile;replace:(next:AvatarProfile)=>void}) {
  const [open,setOpen]=useState(false)
  const [qr,setQr]=useState<{code:string;image:string}>()
  const [outfits,setOutfits]=useState(readOutfits)
  const [label,setLabel]=useState('')
  const [incoming,setIncoming]=useState('')
  const [status,setStatus]=useState('')
  const [error,setError]=useState('')
  function store(values:Outfit[]) {
    localStorage.setItem(key,JSON.stringify(values));setOutfits(values)
  }
  async function showQr() {
    setError('')
    try {
      const {default:qrcode}=await import('qrcode-generator')
      const code=encode(avatar)
      const matrix=qrcode(0,'M')
      matrix.addData(code);matrix.make()
      setQr({code,image:matrix.createDataURL(5,20)})
    } catch {setError('Could not generate the avatar QR code.')}
  }
  function apply() {
    setError('');setStatus('')
    try {replace(decode(incoming.trim()));setIncoming('');setStatus('Avatar applied')}
    catch (error) {setError((error as Error).message)}
  }
  function save() {
    const name=label.trim()
    if (!name) return
    store([{label:name,avatar},...outfits.filter(item=>item.label.toLowerCase()!==name.toLowerCase())].slice(0,8))
    setLabel('');setStatus('Look saved')
  }
  return <section className="detail-stack profile-account">
    <button className="soft-button" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}><QrCode aria-hidden/>Share and save looks</button>
    {open && <>
      <div className="row-actions">
        <label className="field"><span>Preset name</span><input value={label} maxLength={24}
          onChange={event=>setLabel(event.target.value)}/></label>
        <button type="button" className="soft-button" disabled={!label.trim()} onClick={save}>Save look</button>
      </div>
      {outfits.map(item=><div className="row-actions" key={item.label}>
        <button type="button" className="soft-button" onClick={()=>replace({...item.avatar,name:avatar.name})}>{item.label}</button>
        <button type="button" className="text-button" aria-label={'Remove '+item.label}
          onClick={()=>store(outfits.filter(value=>value!==item))}>Remove</button>
      </div>)}
      <button type="button" className="soft-button" onClick={()=>void showQr()}>Show avatar QR code</button>
      {qr && <div className="avatar-qr">
        <img src={qr.image} alt="Avatar QR code"/>
        <label className="field"><span>Share code</span><input readOnly value={qr.code} onFocus={event=>event.target.select()}/></label>
      </div>}
      <label className="field"><span>Import avatar code</span><input maxLength={1000} value={incoming}
        onChange={event=>setIncoming(event.target.value)}/></label>
      <button className="soft-button" type="button" disabled={!incoming.trim()} onClick={apply}>Apply avatar</button>
      {(error || status) && <p className={error ? 'error' : 'muted'} role="status">{error || status}</p>}
    </>}
  </section>
}
