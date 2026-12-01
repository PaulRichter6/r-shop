import { ArrowDownToLine, Gamepad2, Link2, RefreshCw, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { DeviceCatalog, LibraryEntry, SaveVersion } from '../types.ts'

const explain = (error:unknown) => error instanceof Error ? error.message : 'The operation could not be completed.'
export function DeviceGames({query,configure}:{query:string;configure:()=>void}) {
  const [catalog,setCatalog] = useState<DeviceCatalog>()
  const [error,setError] = useState('')
  const [scan,setScan] = useState(0)
  useEffect(()=>{
    let active=true
    const refresh=()=>setScan(value=>value+1)
    window.addEventListener('cartridge-device',refresh)
    void window.cartridge?.deviceLibrary?.().then(value=>{if(active) setCatalog(value)})
      .catch(error=>{if(active) setError(explain(error))})
    return ()=>{active=false;window.removeEventListener('cartridge-device',refresh)}
  },[scan])
  const matches = catalog?.items.filter(game=>query.trim().toLowerCase().split(/\s+/).every(term=>
    (game.name+' '+game.system).toLowerCase().includes(term))) ?? []
  return <section className="detail-stack">
    <div className="row-actions">
      <button className="soft-button" onClick={()=>{setError('');setScan(value=>value+1)}}><RefreshCw aria-hidden/>Refresh files</button>
      <button className="soft-button" onClick={configure}>Download folder</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {!catalog && !error && <p className="feedback" role="status">Reading games on this device…</p>}
    {catalog && !matches.length && <p className="feedback">{query.trim() ? 'No local files match.' : 'No games found in the selected folders.'}</p>}
    {catalog?.limited && <p className="muted">Showing up to 1,500 local files</p>}
    <div className="results-grid">
      {matches.map(game=><button type="button" className="game-card" key={game.id}
        onClick={()=>{setError('');void window.cartridge?.openDeviceGame?.(game.id).catch(error=>setError(explain(error)))}}>
        <span className="card-copy"><strong className="card-title">{game.name}</strong>
          <span className="card-meta"><Gamepad2 aria-hidden/> {game.system}</span></span>
      </button>)}
    </div>
  </section>
}

export function SaveTools({entry,restore,changed}:{
  entry:LibraryEntry;restore:(version:SaveVersion)=>void;changed:()=>void
}) {
  const [open,setOpen]=useState(false)
  const [search,setSearch]=useState('')
  const [matches,setMatches]=useState<LibraryEntry[]>([])
  const [versions,setVersions]=useState<SaveVersion[]>([])
  const [status,setStatus]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    if (!open) return
    let active=true
    void window.cartridge?.librarySave?.(entry.id).then(result=>{if(active) setVersions(result.versions)})
      .catch(error=>{if(active) setError(explain(error))})
    return ()=>{active=false}
  },[open,entry.id])
  useEffect(()=>{
    if (!open || search.trim().length<2) return
    const abort = new AbortController()
    const timer=setTimeout(()=>void window.cartridge?.libraryCatalog?.(search,'',1,[],abort.signal,'Game')
      .then(result=>{if(!abort.signal.aborted) setMatches(result.items.slice(0,8))})
      .catch(error=>{if(!abort.signal.aborted) setError(explain(error))}),200)
    return ()=>{clearTimeout(timer);abort.abort()}
  },[open,search])
  async function update(action:{action:'backup'}|{action:'assign';gameId:string|null}) {
    setError('');setStatus('');setBusy(true)
    try {
      const result=await window.cartridge?.librarySave?.(entry.id,action)
      if (result) setVersions(result.versions)
      setStatus(action.action==='backup' ? 'Backup saved' : 'Save assignment updated')
      if (action.action==='assign') {setSearch('');setMatches([]);changed()}
    } catch (issue) {setError(explain(issue))}
    finally {setBusy(false)}
  }
  return <section className="detail-stack">
    <button className="soft-button" onClick={()=>{setOpen(value=>!value);setError('')}} aria-expanded={open}>
      <ShieldCheck aria-hidden/>Manage save
    </button>
    {open && <div className="setting-group">
      <div className="row-actions">
        <button className="soft-button" disabled={busy} onClick={()=>void update({action:'backup'})}>Back up this save</button>
        <button className="text-button" disabled={busy} onClick={()=>void update({action:'assign',gameId:null})}>Unlink from game</button>
      </div>
      <label className="field"><span>Assign to a game</span><input value={search} maxLength={160}
        onChange={event=>{setMatches([]);setSearch(event.target.value)}}/></label>
      {matches.map(game=><button className="soft-button" key={game.id} disabled={busy}
        onClick={()=>void update({action:'assign',gameId:game.id})}><Link2 aria-hidden/>{game.title} · {game.system}</button>)}
      {!!versions.length && <h3>Backup history</h3>}
      {versions.map(version=><button className="job archive-row" key={version.id} disabled={busy} onClick={()=>restore(version)}>
        <ArrowDownToLine aria-hidden/><span><strong>Restore copy</strong>
          <small>{new Date(version.date).toLocaleString()} · {version.name}</small></span>
      </button>)}
      {status && <p className="muted" role="status">{status}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>}
  </section>
}
