import { useState, type CSSProperties, type FormEvent } from 'react'
import { UserRound } from 'lucide-react'
import type { AvatarProfile, ProfileAction, ProfileResult } from '../types.ts'
import { useAutosave } from '../hooks/use-autosave.ts'
import { AvatarExtras } from './AvatarExtras.tsx'
import { AvatarTurntable } from './ProfileAvatar.tsx'
import { avatarPalettes as palettes } from '../services/avatar-scene.ts'

const key = 'r-shop-device-profile-v1'
const initial:AvatarProfile = {
  name:'',shape:1,skin:1,shirt:0,expression:0,hair:0,hairColor:0,accessory:0,height:1,faceShape:0,eyes:0,
}
const choices = [
  ['height','Height',['Short','Medium','Tall']],
  ['shape','Build',['Slim','Medium','Broad']],
  ['faceShape','Face shape',['Rounded','Oval','Soft square']],
  ['eyes','Eye shape',['Oval','Round','Soft']],
  ['hair','Hair',['Side swept','Cropped','Curls','Long','Shaved']],
  ['expression','Expression',['Smile','Grin','Calm','Wink']],
  ['accessory','Accessory',['None','Round glasses','Square glasses','Headband','Headphones']],
] as const
export function readDeviceProfile():AvatarProfile|null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    return saved && typeof saved.name==='string' && saved.name.trim() ? {...initial,...saved} : null
  } catch {return null}
}
export function writeDeviceProfile(profile:AvatarProfile) {localStorage.setItem(key,JSON.stringify(profile))}

function Palette({label,items,value,change}:{
  label:string;items:string[][];value:number;change:(value:number)=>void
}) {
  return <div className="avatar-palette">
    <span>{label}</span>
    <div role="group" aria-label={label}>{items.map(([name,color],index)=>
      <button key={name} type="button" className="avatar-swatch" aria-label={name} title={name}
        aria-pressed={value===index} onClick={()=>change(index)} style={{'--swatch':color} as CSSProperties}/>)}</div>
  </div>
}

export function ProfileEditor({profile,username,canConnect,loading,accountError,onAccount,onSave}:{
  profile:AvatarProfile|null;username?:string;canConnect:boolean;loading:boolean;accountError:string
  onAccount:(request:ProfileAction)=>Promise<ProfileResult>;onSave:(value:AvatarProfile)=>Promise<void>
}) {
  const [draft,setDraft] = useState(profile ?? initial)
  const [mode,setMode] = useState<'login'|'register'>()
  const [login,setLogin] = useState('')
  const [password,setPassword] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const auto = useAutosave(onSave)
  const commit = (next:AvatarProfile) => {
    setDraft(next)
    if (profile && next.name.trim()) auto.save({...next,name:next.name.trim()})
  }
  const change = <K extends keyof AvatarProfile>(field:K,value:AvatarProfile[K]) => commit({...draft,[field]:value})
  async function submit(event:FormEvent) {
    event.preventDefault()
    if (!mode) return
    setError('');setBusy(true)
    try {
      if (mode==='register') await onAccount({action:'register',username:login,password,profile:{...draft,name:draft.name.trim() || login.trim()}})
      else await onAccount({action:'login',username:login,password})
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not open this account.')}
    finally {setPassword('');setBusy(false)}
  }
  return <div className="profile-layout">
    <div className="profile-stage">
      <AvatarTurntable value={draft}/>
      <div className="profile-stage-info">
        <strong>{draft.name.trim() || 'Your avatar'}</strong>
        {username && <span className="muted">@{username}</span>}
      </div>
    </div>
    <section className="setting-group profile-controls">
      <h3><UserRound aria-hidden/>Profile and avatar</h3>
      <label className="field"><span>Display name</span><input value={draft.name} maxLength={28} autoComplete="nickname"
        onChange={event=>change('name',event.target.value)}/></label>
      <div className="profile-options">
        {choices.map(([field,label,options])=><label className="field" key={field}><span>{label}</span>
          <select aria-label={label} value={draft[field] ?? initial[field]} onChange={event=>change(field,Number(event.target.value))}>
            {options.map((option,index)=><option value={index} key={option}>{option}</option>)}
          </select>
        </label>)}
      </div>
      <Palette label="Shirt color" items={palettes.shirt} value={draft.shirt} change={value=>change('shirt',value)}/>
      <Palette label="Hair color" items={palettes.hairColor} value={draft.hairColor} change={value=>change('hairColor',value)}/>
      <Palette label="Skin tone" items={palettes.skin} value={draft.skin} change={value=>change('skin',value)}/>
      {!profile && <button type="button" className="soft-button" disabled={!draft.name.trim() || loading}
        onClick={()=>auto.save({...draft,name:draft.name.trim()})}>Create device profile</button>}
      {auto.status && <p className={auto.failed ? 'error' : 'muted'} role="status">{auto.status}{auto.failed && <> <button type="button" className="text-button" onClick={auto.retry}>Retry</button></>}</p>}
      <AvatarExtras avatar={draft} replace={commit}/>
      <div className="profile-account">
        <h3>Library account</h3>
        <p className="muted">{username ? 'Your name and avatar sync with your library server.' :
          canConnect ? 'Use a library account to keep your avatar across devices.' : 'Connect a library server in Sources to use a shared account.'}</p>
        {accountError && <p className="error" role="status">{accountError}</p>}
        {username ? <button className="soft-button" type="button" disabled={busy || auto.status==='Saving…'} onClick={async ()=>{
          setBusy(true);setError('')
          try {await onAccount({action:'logout'})}
          catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not sign out.')}
          finally {setBusy(false)}
        }}>Sign out</button> : canConnect && !loading && <div className="row-actions">
          <button type="button" className="soft-button" disabled={busy} aria-pressed={mode==='register'} onClick={()=>{setMode('register');setError('')}}>Create account</button>
          <button type="button" className="soft-button" disabled={busy} aria-pressed={mode==='login'} onClick={()=>{setMode('login');setError('')}}>Sign in</button>
        </div>}
        {error && <p className="error" role="alert">{error}</p>}
        {!username && mode && <form className="account-form" onSubmit={event=>void submit(event)}>
          <label className="field"><span>Username</span><input autoComplete="username" required minLength={3}
            maxLength={28} value={login} onChange={event=>setLogin(event.target.value)}/></label>
          <label className="field"><span>Password</span><input type="password" autoComplete={mode==='register' ? 'new-password' : 'current-password'}
            required minLength={10} maxLength={128} value={password} onChange={event=>setPassword(event.target.value)}/></label>
          <button className="primary" type="submit" disabled={busy}>{busy ? 'Connecting…' : mode==='register' ? 'Register on this server' : 'Sign in to this server'}</button>
        </form>}
      </div>
    </section>
  </div>
}
