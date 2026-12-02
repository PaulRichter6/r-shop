import { ArrowDownToLine, ArrowLeft, ArrowRight, Gamepad2, Image, LibraryBig, Server, Star } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { ArchiveItem, DeviceGame, Game, LibraryArtworkProvider, LibraryArtworkResult, LibraryArtworkVariant, LibraryCatalog, LibraryDiagnostics, LibraryEntry, LibraryKind, LibrarySort, SaveVersion } from '../types.ts'
import { Overlay } from './Overlay.tsx'
import { Artwork, PanelHeading } from './Ui.tsx'
import { DeviceGames, SaveTools } from './LibraryTools.tsx'

export type Favorite =
  | {kind:'library';key:string;title:string;entry:LibraryEntry;address:string}
  | {kind:'item';key:string;title:string;entry:ArchiveItem}
  | {kind:'game';key:string;title:string;entry:Game}
export const favoritesStorage = 'r-shop-favorites-v1'
export function readFavorites():Favorite[] {
  try {
    const records:unknown = JSON.parse(localStorage.getItem(favoritesStorage) ?? '[]')
    return Array.isArray(records) ? records.filter(entry => entry && typeof entry.key === 'string' &&
      typeof entry.title === 'string' && ['library','item','game'].includes(entry.kind) && entry.entry) : []
  } catch {return []}
}
const size = (bytes:number) => new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(bytes)+'B'
export const libraryCover = (entry:LibraryEntry,wide = false,revision = 0) =>
  (entry.cover || entry.wideCover) && /^[a-f0-9]{32}$/.test(entry.id) ?
    '/library-cover/' + entry.id + '?wide='+(wide ? 1 : 0)+'&v='+revision : undefined
const libraryKinds:[LibraryKind,string][] = [['Game','ROMs'],['Port','Ports'],['Recomp','Recomps'],['Save','Saves'],['BIOS','BIOS']]

function LibraryArtwork({entry,revision,enabled,className=''}:{
  entry:LibraryEntry;revision:number;enabled?:boolean;className?:string
}) {
  const target=useRef<HTMLDivElement>(null)
  const [fallback,setFallback]=useState<{title:string;url:string}>()
  const cover=libraryCover(entry,false,revision)
  useEffect(()=>{
    const element=target.current
    const lookup=window.cartridge?.deviceLibraryCover
    if (!enabled || !element || !lookup || cover || entry.kind==='Save' || entry.kind==='BIOS') return
    let active=true
    const observer=new IntersectionObserver(entries=>{
      if (!entries.some(item=>item.isIntersecting)) return
      observer.disconnect()
      void lookup(entry.title).then(url=>{if(active && url)setFallback({title:entry.title,url})}).catch(()=>{})
    })
    observer.observe(element)
    return ()=>{active=false;observer.disconnect()}
  },[cover,enabled,entry.title,entry.kind])
  const url=cover ?? (enabled && fallback?.title===entry.title ? fallback.url : undefined)
  return <div ref={target}>{url ? <Artwork game={{artwork:url,openArchiveCover:true}} className={className}/> :
    <div className={'artwork library-art '+className}><LibraryBig aria-hidden/></div>}</div>
}

export function LibraryConnection({address,close,connected}: {address:string;close:()=>void;connected:(address:string)=>void}) {
  const [value,setValue] = useState(address)
  const [token,setToken] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [diagnostics,setDiagnostics] = useState<LibraryDiagnostics>()
  const [verified,setVerified] = useState(false)
  async function check() {
    setBusy(true);setError('');setDiagnostics(undefined)
    try {setDiagnostics(await window.cartridge?.libraryDiagnostics?.(value,token || undefined))}
    catch (error) {setError(error instanceof Error ? error.message : 'Server check failed.')}
    finally {setBusy(false)}
  }
  async function connect(event?:FormEvent,remove = false) {
    event?.preventDefault()
    setBusy(true);setError('')
    try {
      const api = window.cartridge?.connectLibrary
      if (!api) throw new Error('Library connections are available in the Android app.')
      const origin=await api(remove ? '' : value,remove ? '' : token)
      connected(origin)
      if (remove || !window.cartridge?.libraryDiagnostics) close()
      else {
        setToken('')
        setVerified(true)
        const status=await window.cartridge.libraryDiagnostics(origin)
        setDiagnostics(status)
      }
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not connect to the library.')}
    finally {setBusy(false)}
  }
  return <Overlay close={close} label="Library connection">
    <PanelHeading title="Library connection" icon={Server} close={close}/>
    <form className="panel-body addon-form" onSubmit={event => void connect(event)}>
      <label className="field"><span>Server address</span><input type="url" value={value} onChange={event=>setValue(event.target.value)}
        placeholder="https://library.example.com" autoComplete="off" onInput={()=>{setVerified(false);setDiagnostics(undefined)}} required/></label>
      <label className="field"><span>Access token</span><input type="password" value={token} onChange={event=>setToken(event.target.value)}
        autoComplete="off" required/></label>
      {error && <p className="error" role="alert">{error}</p>}
      {diagnostics && <div className="setting-group" role="status">
        <strong>HTTPS and token verified</strong>
        <p>Companion {diagnostics.version} · {diagnostics.games} games · {diagnostics.systems} systems</p>
        {diagnostics.version==='1.08 or earlier' && <p className="muted">Update the companion for grouping, save backups and shared favorites.</p>}
      </div>}
      <div className="row-actions">
        {verified ? <button type="button" className="primary" disabled={busy} onClick={close}>Done</button> :
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Working…' : 'Connect library'}</button>}
        {window.cartridge?.libraryDiagnostics && <button type="button" className="soft-button" disabled={busy || !value || (!token && value!==address)}
          onClick={()=>void check()}>Test server</button>}
        {address && <button type="button" className="soft-button" disabled={busy} onClick={() => void connect(undefined,true)}>Disconnect</button>}
      </div>
    </form>
  </Overlay>
}

export function Library({address,query,initialSystem,initialKind,initialSort,heading,extensions,configure,configureStorage,open,preview,revision,artworkEnabled}: {
  address:string;query:string;initialSystem:string;extensions:string[];configure:()=>void
  initialKind?:LibraryKind;initialSort?:LibrarySort;heading?:string
  configureStorage:()=>void
  open:(entry:LibraryEntry)=>void;preview?:(entry:LibraryEntry)=>void
  revision:number;artworkEnabled?:boolean
}) {
  const [system,setSystem] = useState(initialSystem)
  const [kind,setKind] = useState<LibraryKind | undefined>(initialKind)
  const [sort,setSort] = useState<LibrarySort>(initialSort ?? 'relevance')
  const [device,setDevice] = useState(false)
  const [missing,setMissing] = useState('')
  const [page,setPage] = useState(1)
  const [retry,setRetry] = useState(0)
  const [result,setResult] = useState<LibraryCatalog>()
  const [loading,setLoading] = useState(false)
  const [error,setError] = useState('')
  useEffect(()=>{setSystem(initialSystem);setPage(1)},[initialSystem])
  useEffect(()=>{setKind(initialKind);setPage(1)},[initialKind])
  useEffect(()=>{setPage(1)},[query,extensions])
  useEffect(() => {
    if (device || !address || !window.cartridge?.libraryCatalog) return
    const abort = new AbortController()
    setLoading(true);setError('')
    const timer = setTimeout(() => {
      void window.cartridge!.libraryCatalog!(query,system,page,extensions,abort.signal,kind,missing,sort)
        .then(value => {if (!abort.signal.aborted) setResult(value)})
        .catch(reason => {if (!abort.signal.aborted) {setResult(undefined);setError(reason instanceof Error ? reason.message : 'Library unavailable.')}})
        .finally(() => {if (!abort.signal.aborted) setLoading(false)})
    },160)
    return () => {clearTimeout(timer);abort.abort()}
  }, [address,query,system,kind,page,extensions,retry,revision,device,missing,sort])
  useEffect(() => {
    if (!address) return
    const interval = setInterval(() => setRetry(value=>value+1),30_000)
    return () => clearInterval(interval)
  }, [address])
  useEffect(()=>{
    if (!preview || device) return
    const id = (document.activeElement as HTMLElement | null)?.dataset.libraryEntryId
    const focused = result?.items.find(entry=>entry.id===id)
    if (focused) preview(focused)
  },[device,preview,result])
  const go = (value:number) => {setPage(value);window.scrollTo({top:0})}
  return <section className="results" aria-labelledby="library-title">
    <header className="results-heading">
      <div><h1 className="view-title" id="library-title">{heading ?? 'Your library'}</h1>
        {address && <p className="muted">{new URL(address).host}</p>}</div>
      {window.cartridge?.connectLibrary && <button className="soft-button" onClick={configure}>
        <Server aria-hidden/>{address ? 'Connection' : 'Connect server'}
      </button>}
    </header>
    {window.cartridge?.deviceLibrary && <div className="filters" role="group" aria-label="Library location">
      <button aria-pressed={!device} onClick={()=>setDevice(false)}>Server</button>
      <button aria-pressed={device} onClick={()=>setDevice(true)}>On this device</button>
    </div>}
    {device ? <DeviceGames query={query} configure={configureStorage}/> : !address ? <p className="feedback">{window.cartridge?.connectLibrary ?
      'Connect your server to browse its game folders.' : 'Connect to a self-hosted library from the Android app.'}</p> : <>
      <div className="filters" role="group" aria-label="Library file type">
        <button aria-pressed={!kind} onClick={() => {setKind(undefined);go(1)}}>All files</button>
        {libraryKinds.map(([value,label]) => <button key={value} aria-pressed={kind===value}
          onClick={() => {setKind(value);if(value==='Save' || value==='BIOS') setMissing('');go(1)}}>{label}</button>)}
      </div>
      <label className="field library-art-filter"><span>Artwork</span><select aria-label="Artwork filter" value={missing} onChange={event=>{
        setMissing(event.target.value);setKind(undefined);go(1)
      }}>
        <option value="">All artwork</option><option value="portrait">Missing cover</option>
        <option value="wide">Missing wide preview</option><option value="review">Needs review</option>
      </select></label>
      <label className="field library-art-filter"><span>Sort by</span><select
        value={sort} onChange={event=>{setSort(event.target.value as LibrarySort);go(1)}}>
        <option value="relevance">Relevance</option>
        <option value="recent">Recently modified</option>
        <option value="title">Title A–Z</option>
      </select></label>
      {!!result?.systems.length && <div className="filters" role="group" aria-label="Library systems">
        <button aria-pressed={!system} onClick={() => {setSystem('');go(1)}}>All systems</button>
        {result.systems.map(name => <button key={name} aria-pressed={system===name} onClick={() => {setSystem(name);go(1)}}>{name}</button>)}
      </div>}
      {loading && <p className="feedback" role="status">Loading library…</p>}
      {error && <div className="feedback" role="alert"><p className="error">{error}</p>
        <button className="soft-button" onClick={() => setRetry(value=>value+1)}>Try again</button></div>}
      {!loading && result?.items.length === 0 && <p className="feedback">No files match this view.</p>}
      {!!result?.items.length && <div className="results-grid" aria-busy={loading}>
        {result.items.map(entry => <button className="game-card" key={entry.id} data-library-entry-id={entry.id} onClick={() => open(entry)}
          onFocus={preview ? () => preview(entry) : undefined} onPointerEnter={preview ? () => preview(entry) : undefined}>
          <LibraryArtwork entry={entry} revision={revision} enabled={artworkEnabled}/>
          <span className="card-copy"><strong className="card-title">{entry.title}</strong><span className="card-meta">
            {entry.system} · {entry.versions?.length ? entry.versions.length+' files' :
              (entry.kind && entry.kind !== 'Game' ? entry.kind + ' · ' : '')+size(entry.size)}
            {!!entry.artworkReview?.length && ' · Artwork review'}</span></span>
        </button>)}
      </div>}
      {!!result && (page>1 || result.total>24) && <div className="pagination">
        <button className="soft-button" disabled={loading || page===1} onClick={() => go(page-1)}><ArrowLeft aria-hidden/>Previous</button>
        <span>Page {page}</span>
        <button className="soft-button" disabled={loading || page*24>=result.total} onClick={() => go(page+1)}>Next<ArrowRight aria-hidden/></button>
      </div>}
    </>}
  </section>
}

export function LibraryDetail({entry,close,queued,configure,favorite,toggle,revision,onArtwork,onSaveChange,artworkEnabled}: {
  entry:LibraryEntry;close:()=>void;queued:()=>void;configure:()=>void;favorite:boolean;toggle:()=>void
  revision:number;onArtwork:(entry:LibraryEntry)=>void;onSaveChange:()=>void;artworkEnabled?:boolean
}) {
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [editing,setEditing] = useState(false)
  const [artQuery,setArtQuery] = useState(entry.artworkQuery ?? entry.title.slice(0,120))
  const [variant,setVariant] = useState<LibraryArtworkVariant>('portrait')
  const [provider,setProvider] = useState<LibraryArtworkProvider|''>(entry.artworkProviders?.[0] ?? '')
  const [art,setArt] = useState<LibraryArtworkResult>()
  const [selected,setSelected] = useState<string[]>([])
  const [local,setLocal] = useState<DeviceGame[]>()
  useEffect(()=>{
    let active=true
    void window.cartridge?.deviceLibrary?.().then(result=>{
      if (active) setLocal(result.items.filter(game=>game.serverId===entry.id || entry.versions?.some(file=>file.id===game.serverId) ||
        (!game.serverId && (game.name===entry.name || entry.versions?.some(file=>file.name===game.name)))))
    }).catch(()=>{})
    return ()=>{active=false}
  },[entry.id,entry.name,entry.versions])
  const download = async (files:LibraryEntry[]) => {
    setBusy(true);setError('')
    try {
      const api = window.cartridge!
      const settings = await api.getSettings()
      if (!settings.directory && !settings.askDownloadFolder) {configure();return}
      if (files.length>1 && api.enqueueLibraryBatch) {
        if ((await api.enqueueLibraryBatch(files)).length) queued()
      } else if (await api.enqueueLibrary?.(files[0])) queued()
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not queue this download.')}
    finally {setBusy(false)}
  }
  const restore = (save:LibraryEntry,version:SaveVersion) =>
    void download([{...save,id:version.id,name:version.name,size:version.size,backup:true}])
  async function findArtwork(event:FormEvent) {
    event.preventDefault()
    setBusy(true);setError('');setArt(undefined)
    try {
      const result = await window.cartridge?.libraryArtwork?.(entry.id,artQuery,variant,provider || undefined)
      setArt(result)
      if (result) setArtQuery(result.query)
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not find artwork.')}
    finally {setBusy(false)}
  }
  async function chooseArtwork(url:string) {
    if (!art) return
    setBusy(true);setError('')
    try {
      await window.cartridge?.saveLibraryArtwork?.(entry.id,art.query,variant,url)
      onArtwork({...entry,cover:true,wideCover:variant === 'wide' || entry.wideCover,artworkQuery:art.query,
        artworkReview:entry.artworkReview?.filter(value=>value!==variant)})
      setEditing(false);setArt(undefined)
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not save artwork.')}
    finally {setBusy(false)}
  }
  const flagged = entry.artworkReview?.includes(variant) ?? false
  async function toggleReview() {
    setBusy(true);setError('')
    try {
      await window.cartridge?.flagLibraryArtwork?.(entry.id,variant,!flagged)
      const current=entry.artworkReview ?? []
      onArtwork({...entry,artworkReview:flagged ? current.filter(value=>value!==variant) : [...current,variant]})
    } catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not mark artwork for review.')}
    finally {setBusy(false)}
  }
  return <Overlay close={close} label={entry.title}>
    <PanelHeading title={entry.title} icon={LibraryBig} close={close}/>
    <div className="panel-body detail-stack">
      <LibraryArtwork entry={entry} revision={revision} enabled={artworkEnabled} className="detail-cover library-detail-art"/>
      <p className="muted">{entry.system} · {entry.kind ?? 'Game'} · {size(entry.size)}</p>
      <p className="library-filename">{entry.name}</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row-actions">
        {!entry.versions?.length && <button className="primary" disabled={busy} onClick={() => void download([entry])}><ArrowDownToLine aria-hidden/>Download</button>}
        <button className="soft-button" aria-pressed={favorite} onClick={toggle}><Star aria-hidden/>{favorite ? 'Saved' : 'Save favorite'}</button>
        {entry.kind !== 'Save' && entry.kind !== 'BIOS' && window.cartridge?.libraryArtwork &&
          <button className="soft-button" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            <Image aria-hidden/>Artwork
          </button>}
      </div>
      {local?.map(game=><button className="soft-button" key={game.id} disabled={busy} onClick={()=>
        void window.cartridge?.openDeviceGame?.(game.id).catch(error=>setError(error.message))}>
        <Gamepad2 aria-hidden/>Play{local.length>1 ? ' · '+game.name : ''}
      </button>)}
      {!!entry.versions?.length && <section className="setting-group">
        <h3>Versions and disc files</h3>
        {entry.versions.map(file=><label className="toggle file-choice" key={file.id}>
          <input type="checkbox" checked={selected.includes(file.id)}
            onChange={event=>setSelected(current=>event.target.checked ? [...current,file.id] : current.filter(id=>id!==file.id))}/>
          <span>{file.name} <small>{size(file.size)}</small></span>
        </label>)}
        <div className="row-actions">
          <button className="soft-button" onClick={()=>setSelected(selected.length===entry.versions!.length ? [] : entry.versions!.map(file=>file.id))}>
            {selected.length===entry.versions.length ? 'Clear selection' : 'Select all files'}
          </button>
          <button className="primary" disabled={busy || !selected.length} onClick={()=>void download(entry.versions!.filter(file=>selected.includes(file.id)))}>
            Download selected
          </button>
        </div>
      </section>}
      {editing && <form className="addon-form" onSubmit={event => void findArtwork(event)}>
        <label className="field"><span>Artwork search name</span><input value={artQuery} maxLength={120}
          onChange={event=>{setArtQuery(event.target.value);setArt(undefined)}}/></label>
        <div className="row-actions">
          {!!entry.artworkProviders?.length && <label className="field"><span>Provider</span>
            <select value={provider} onChange={event=>{setProvider(event.target.value as LibraryArtworkProvider|'');setArt(undefined)}}>
              {entry.artworkProviders.map(value=><option key={value} value={value}>{value==='steamgriddb' ? 'SteamGridDB' : 'ScreenScraper'}</option>)}
            </select>
          </label>}
          <label className="field"><span>Artwork format</span><select value={variant}
            onChange={event=>{setVariant(event.target.value as LibraryArtworkVariant);setArt(undefined)}}>
            <option value="portrait">Portrait cover</option><option value="wide">Wide preview</option>
          </select></label>
          <button className="primary" disabled={busy} type="submit">{busy ? 'Working…' : 'Find artwork'}</button>
          {window.cartridge?.flagLibraryArtwork && <button className="soft-button" type="button" disabled={busy}
            aria-pressed={flagged} onClick={()=>void toggleReview()}>{flagged ? 'Remove review flag' : 'Mark for review'}</button>}
        </div>
        {art && (art.choices.length ? <div className="results-grid artwork-options">{art.choices.map((choice,index) =>
          <button className="game-card" type="button" disabled={busy} key={choice.url+index}
            onClick={() => void chooseArtwork(choice.url)}>
            <Artwork game={{artwork:choice.thumb,openArchiveCover:true}}/>
            <span className="card-copy"><strong className="card-title">{choice.title}</strong></span>
          </button>)}</div> : <p className="feedback">{art.emptyReason==='title' ? 'SteamGridDB found no matching title.' :
          art.emptyReason==='images' ? 'SteamGridDB found the title, but returned no supported cover or banner images.' :
          'No artwork found. Try another search name.'}</p>)}
      </form>}
      {!!entry.saves?.length && <section className="detail-stack">
        <h3>Saves and save states</h3>
        {entry.saves.map(save => <div className="detail-stack" key={save.id}><button className="job archive-row" onClick={() => void download([save])} disabled={busy}>
          {save.cover ? <img className="save-thumb" src={libraryCover(save)} alt=""/> : <LibraryBig aria-hidden/>}
          <span><strong>{save.name}</strong><small>{size(save.size)}</small></span><ArrowDownToLine aria-hidden/>
        </button>{window.cartridge?.librarySave && <SaveTools entry={save} restore={version=>restore(save,version)} changed={onSaveChange}/>}</div>)}
      </section>}
      {entry.kind==='Save' && window.cartridge?.librarySave && <SaveTools entry={entry} restore={version=>restore(entry,version)} changed={onSaveChange}/>}
    </div>
  </Overlay>
}

export function Favorites({entries,open,remove,heading,initialSort}: {
  entries:Favorite[];open:(entry:Favorite)=>void;remove:(entry:Favorite)=>void;heading?:string;initialSort?:'title'|'recent'
}) {
  const [sort,setSort] = useState<string>(initialSort ?? 'recent')
  const ordered = sort === 'title' ? [...entries].sort((a,b)=>a.title.localeCompare(b.title)) :
    sort === 'source' ? [...entries].sort((a,b)=>a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title)) : entries
  return <section className="results">
    <div className="results-heading"><h1 className="view-title">{heading ?? 'Favorites'}</h1>
      {!!entries.length && <label className="field"><span>Sort by</span><select value={sort} onChange={event=>setSort(event.target.value)}>
        <option value="recent">Date saved</option><option value="title">Title</option><option value="source">Source</option>
      </select></label>}
    </div>
    {!entries.length && <p className="feedback">Save items from your library or the Archive to find them here.</p>}
    {ordered.map(entry => <article className="job favorite-row" key={entry.key}>
      <button className="job archive-row" onClick={() => open(entry)}><Star aria-hidden/><span><strong>{entry.title}</strong>
        <small>{entry.kind === 'library' ? 'Your library' : 'Internet Archive'}</small></span><ArrowRight aria-hidden/></button>
      <button className="icon-button" onClick={() => remove(entry)} aria-label={'Remove favorite '+entry.title}>×</button>
    </article>)}
  </section>
}
