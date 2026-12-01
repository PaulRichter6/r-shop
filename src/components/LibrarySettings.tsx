import { useEffect, useState } from 'react'
import { Image, RefreshCw, Server } from 'lucide-react'
import type { LibrarySecrets, LibrarySettings, LibrarySettingsAction } from '../types.ts'
import { useAutosave } from '../hooks/use-autosave.ts'

const screens = [['screenDevId','Developer ID'],['screenDevPassword','Developer password'],
  ['screenUser','ScreenScraper username'],['screenPassword','ScreenScraper password']] as const

export function LibrarySettingsPanel({address,connect,refresh}: {address:string;connect:()=>void;refresh:()=>void}) {
  const [values,setValues] = useState<LibrarySettings>()
  const [secrets,setSecrets] = useState<LibrarySecrets>({})
  const [status,setStatus] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [retry,setRetry] = useState(0)
  async function send(body:LibrarySettingsAction) {
    const data = await window.cartridge!.librarySettings!(address,body)
    setValues(current=>current ? {...current,steamReady:data.steamReady,screenReady:data.screenReady} : data)
  }
  const autosave = useAutosave<LibrarySettingsAction>(send)
  useEffect(()=>{
    if (!address || !window.cartridge?.librarySettings) return
    let active = true
    setError('')
    void window.cartridge.librarySettings(address)
      .then(data=>{if(active) setValues(data)})
      .catch(reason=>{if(active) setError(reason instanceof Error ? reason.message : 'Could not open server settings.')})
    return ()=>{active=false}
  },[address,retry])
  const modify = (next:LibrarySettings) => {
    setValues(next);setStatus('');setError('')
    autosave.save({action:'configure',provider:next.provider,automatic:next.automatic})
  }
  async function run(action:'test'|'rescan'|'change'|'remove') {
    if (!values) return
    setBusy(true);setError('');setStatus('')
    try {
      if (action==='change' || action==='remove') {
        const keys = values.provider==='steamgriddb' ? ['steamKey'] as const : screens.map(([key])=>key)
        const fields = Object.fromEntries(keys.flatMap(key => action==='remove' ? [[key,'']] :
          secrets[key]?.trim() ? [[key,secrets[key]!.trim()]] : []))
        await send({action:'configure',provider:values.provider,automatic:values.automatic,...fields})
        setSecrets({})
        refresh()
        if (action==='change') {
          setStatus('Credentials saved on server')
          await send({action:'test'})
          setStatus('Artwork connection verified')
        } else setStatus('Credentials removed')
      } else {
        await send({action})
        if (action==='rescan') refresh()
        setStatus(action==='rescan' ? 'Library index refreshed' : 'Artwork connection verified')
      }
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not update the server.')}
    finally {setBusy(false)}
  }
  const active = values?.provider
  const ready = active==='steamgriddb' ? values?.steamReady : values?.screenReady
  const waiting = busy || autosave.status==='Saving…'
  const edit = (name:keyof LibrarySecrets,value:string) => setSecrets(current=>({...current,[name]:value}))
  return <section className="setting-group">
    <h3><Server aria-hidden/>Library server</h3>
    {address && <p className="folder-label">{new URL(address).host}</p>}
    <div className="row-actions">
      <button className="soft-button" type="button" disabled={waiting} onClick={connect}>{address ? 'Edit connection' : 'Connect server'}</button>
      {values && <button className="soft-button" type="button" disabled={waiting} onClick={()=>void run('rescan')}>
        <RefreshCw aria-hidden/>Rescan library</button>}
      {error && !values && <button className="soft-button" type="button" onClick={()=>setRetry(value=>value+1)}>Retry</button>}
    </div>
    {!address && <p className="muted">Connect your companion to choose how it finds library artwork.</p>}
    {address && !values && !error && <p className="muted" role="status">Loading server settings…</p>}
    {values && <>
      <h3 className="settings-subheading"><Image aria-hidden/>Library artwork</h3>
      <label className="field"><span>Artwork provider</span>
        <select value={values.provider} disabled={busy} onChange={event=>{
          setSecrets({})
          modify({...values,provider:event.target.value as LibrarySettings['provider']})
        }}>
          <option value="off">Local artwork only</option>
          <option value="steamgriddb">SteamGridDB</option>
          <option value="screenscraper">ScreenScraper</option>
        </select>
      </label>
      {active!=='off' && <>
        <label className="toggle"><input type="checkbox" checked={values.automatic} disabled={busy}
          onChange={event=>modify({...values,automatic:event.target.checked})}/>Find missing artwork automatically</label>
        {active==='steamgriddb' ? <label className="field"><span>SteamGridDB API key</span>
          <input type="password" autoComplete="off" maxLength={256} placeholder={ready ? 'Key saved' : ''}
            value={secrets.steamKey ?? ''} disabled={busy} onChange={event=>edit('steamKey',event.target.value)}/>
        </label> : <>
          <p className="muted">Enter a ScreenScraper developer ID and password, plus your ScreenScraper account.</p>
          <div className="profile-options server-credentials">
            {screens.map(([key,label])=><label className="field" key={key}><span>{label}</span>
              <input type={key.endsWith('Password') ? 'password' : 'text'} autoComplete="off" maxLength={256}
                placeholder={ready ? 'Saved on server' : ''} value={secrets[key] ?? ''} disabled={busy}
                onChange={event=>edit(key,event.target.value)}/>
            </label>)}
          </div>
        </>}
        <div className="row-actions">
          <button type="button" className="soft-button" disabled={waiting || !Object.values(secrets).some(value=>value.trim())}
            onClick={()=>void run('change')}>Save and test credentials</button>
          <button type="button" className="soft-button" disabled={waiting || !ready}
            onClick={()=>void run('test')}>Test connection</button>
          {ready && <button type="button" className="text-button" disabled={waiting} onClick={()=>void run('remove')}>Remove credentials</button>}
        </div>
      </>}
    </>}
    {(error || status || autosave.status) && <p className={error || autosave.failed ? 'error' : 'muted'} role="status">
      {error || status || autosave.status}
      {autosave.failed && <> <button type="button" className="text-button" onClick={autosave.retry}>Retry save</button></>}
    </p>}
  </section>
}
