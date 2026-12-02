import { Bookmark, Download, FileJson, Image, PackagePlus, Plus, Trash2, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createAddon, installAddon, parseAddon, replaceAddon, toggleAddon, type AddonPack, type AddonList, type AddonSettings } from '../services/addons.ts'
import { InternetArchiveService } from '../services/internet-archive.ts'
import { systems, type LibraryArtworkProvider, type ScreenScraperCredentials, type System } from '../types.ts'

type Editor = 'import' | 'create'
const maxFileBytes = 64 * 1024
const archive = new InternetArchiveService(undefined,true)

function EditorTab({icon:Icon, active, label, select}: {icon:LucideIcon; active:boolean; label:string; select:()=>void}) {
  return <button className="soft-button" aria-pressed={active} onClick={select}><Icon aria-hidden />{label}</button>
}

const screenFields = [['devid','Developer ID'],['devpassword','Developer password'],['ssid','Account username'],['sspassword','Account password']] as const
const noScreenCredentials:ScreenScraperCredentials = {devid:'',devpassword:'',ssid:'',sspassword:''}

function ArtworkAddon({enabled,toggle,provider,selectProvider}: {
  enabled:boolean;toggle:(value:boolean)=>void;provider:LibraryArtworkProvider;selectProvider:(value:LibraryArtworkProvider)=>void
}) {
  const api = window.cartridge
  const [key,setKey] = useState('')
  const [credentials,setCredentials] = useState(noScreenCredentials)
  const [screenSaved,setScreenSaved] = useState(false)
  const [saved,setSaved] = useState(false)
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState<{text:string;error?:boolean}>()
  useEffect(() => {
    let active = true
    void api?.artworkKeySaved?.().then(value => {if (active) setSaved(value)}).catch(() => {})
    void api?.screenArtworkSaved?.().then(value => {if (active) setScreenSaved(value)}).catch(() => {})
    return () => {active = false}
  }, [api])

  async function save(value:string) {
    if (!api?.saveArtworkKey) return
    setBusy(true)
    setNotice(undefined)
    try {
      const present = await api.saveArtworkKey(value)
      setSaved(present)
      setKey('')
      setNotice({text:present ? 'SteamGridDB key saved.' : 'SteamGridDB key removed.'})
    } catch (error) {
      setNotice({error:true,text:error instanceof Error ? error.message : 'Could not save the artwork key.'})
    } finally {setBusy(false)}
  }
  async function saveScreen(value?:ScreenScraperCredentials) {
    if (!api?.saveScreenArtwork) return
    setBusy(true);setNotice(undefined)
    try {
      const present = await api.saveScreenArtwork(value)
      setScreenSaved(present);setCredentials(noScreenCredentials)
      setNotice({text:present ? 'ScreenScraper connection verified and saved.' : 'ScreenScraper credentials removed.'})
    } catch (error) {
      setNotice({error:true,text:error instanceof Error ? error.message : 'Could not save ScreenScraper credentials.'})
    } finally {setBusy(false)}
  }

  return <article className="addon-card">
    <div className="addon-row">
      <span className="tile-icon"><Image aria-hidden /></span>
      <div><h2>Game artwork</h2><p>Load Archive artwork and fill missing library covers with your saved SteamGridDB key.</p></div>
      <label className="toggle addon-toggle"><input type="checkbox" checked={enabled}
        aria-label="Enable game artwork" onChange={event => toggle(event.target.checked)}/>
        {enabled ? 'Enabled' : 'Disabled'}
      </label>
    </div>
    {enabled && api?.saveScreenArtwork && <label className="field">
      <span>Artwork provider</span>
      <select value={provider} disabled={busy} onChange={event => {
        setNotice(undefined);setKey('');setCredentials(noScreenCredentials);selectProvider(event.target.value as LibraryArtworkProvider)
      }}>
        <option value="steamgriddb">SteamGridDB</option>
        <option value="screenscraper">ScreenScraper</option>
      </select>
    </label>}
    {enabled && provider==='steamgriddb' && api?.saveArtworkKey && <form className="addon-form" onSubmit={event => {
      event.preventDefault()
      if (key.trim()) void save(key.trim())
    }}>
      <label className="field">
        <span>SteamGridDB API key <small className="muted">(optional)</small></span>
        <input type="password" value={key} maxLength={128} autoComplete="off" spellCheck={false}
          placeholder={saved ? 'Key saved on this device' : 'Enter your SteamGridDB key'}
          onChange={event => setKey(event.target.value)}/>
      </label>
      <p className="muted">Fill missing covers with community artwork. Generate a key in your SteamGridDB account under Preferences → API.</p>
      <div className="row-actions">
        <button className="soft-button" type="submit" disabled={busy || !key.trim()}>{busy ? 'Checking…' : 'Verify and save key'}</button>
        {saved && <button className="soft-button" type="button" disabled={busy} onClick={() => void save('')}>Remove key</button>}
      </div>
    </form>}
    {enabled && provider==='screenscraper' && api?.saveScreenArtwork && <form className="addon-form" onSubmit={event => {
      event.preventDefault()
      if (Object.values(credentials).every(value=>value.trim())) void saveScreen(credentials)
    }}>
      <div className="server-credentials">
        {screenFields.map(([field,label])=><label key={field} className="field"><span>{label}</span>
          <input type={field.endsWith('password') ? 'password' : 'text'} autoComplete="off" spellCheck={false} maxLength={160}
            placeholder={screenSaved ? 'Saved on this device' : undefined} value={credentials[field]}
            onChange={event=>setCredentials({...credentials,[field]:event.target.value})}/>
        </label>)}
      </div>
      <p className="muted">ScreenScraper requires developer credentials and a user account. Libretro fills in missing artwork.</p>
      <div className="row-actions">
        <button className="soft-button" type="submit" disabled={busy || !Object.values(credentials).every(value=>value.trim())}>
          {busy ? 'Checking…' : 'Verify and save'}
        </button>
        {screenSaved && <button className="soft-button" type="button" disabled={busy} onClick={()=>void saveScreen()}>Remove credentials</button>}
      </div>
    </form>}
    {notice && <p role="status" className={notice.error ? 'error' : 'muted'}>{notice.text}</p>}
  </article>
}

export function Addons({settings, save, restoreTags, openList}: {
  settings:AddonSettings; save:(value:AddonSettings)=>void; restoreTags:(tags:NonNullable<AddonPack['tags']>)=>void
  openList:(key:string)=>void
}) {
  const [tab,setTab] = useState<'official'|'community'>('official')
  const [editor,setEditor] = useState<Editor>('import')
  const [json,setJson] = useState('')
  const [name,setName] = useState('')
  const [lines,setLines] = useState('')
  const [tags,setTags] = useState('')
  const [system,setSystem] = useState<System>()
  const [listName,setListName] = useState('')
  const [listMode,setListMode] = useState<Extract<AddonList['mode'],'files'|'games'>>('files')
  const [shared,setShared] = useState<AddonPack>()
  const [replacement,setReplacement] = useState<AddonPack>()
  const [confirm,setConfirm] = useState<string>()
  const [checking,setChecking] = useState<string>()
  const [checked,setChecked] = useState<{id:string;sources:{identifier:string;status:string}[]}>()
  const [notice,setNotice] = useState<{text:string;error?:boolean}>()
  const checkRequest = useRef<AbortController>(undefined)
  useEffect(() => () => checkRequest.current?.abort(),[])

  const run = (action:()=>void) => {
    setNotice(undefined)
    try {action()} catch(error) {setNotice({text:error instanceof Error ? error.message : 'This operation failed.',error:true})}
  }
  async function readFile(file:File | undefined) {
    if (!file) return
    if (file.size > maxFileBytes) {setNotice({text:'JSON packages can be up to 64 KB.',error:true});return}
    try {setJson(await file.text());setReplacement(undefined);setNotice(undefined)}
    catch {setNotice({text:'Could not read this JSON file.',error:true})}
  }
  async function pickNativeFile() {
    try {
      const text = await window.cartridge?.pickAddon?.()
      if (text !== undefined) {setJson(text);setReplacement(undefined);setNotice(undefined)}
    } catch (error) {
      setNotice({text:error instanceof Error ? error.message : 'Could not read this JSON file.',error:true})
    }
  }

  function add(event:FormEvent) {
    event.preventDefault()
    run(() => {
      const pack = editor === 'import' ? parseAddon(json) : createAddon(name,lines,system,tags,{name:listName,mode:listMode})
      if (settings.installed.some(entry => entry.pack.id === pack.id)) {setReplacement(pack);return}
      save(installAddon(settings,pack))
      if (!pack.collections.length) {
        if (pack.tags?.length) restoreTags(pack.tags)
        setNotice({text:pack.name + ' is enabled.'})
      } else {
        setNotice({text:pack.name + ' installed. Enable it to show its Archive items, quick lists and tags.'})
      }
      setShared(undefined)
      if (editor === 'import') setJson('')
      else {setName('');setLines('');setTags('');setSystem(undefined);setListName('');setListMode('files')}
    })
  }

  async function checkSources(pack:AddonPack) {
    checkRequest.current?.abort()
    const request = new AbortController()
    checkRequest.current = request
    setChecking(pack.id)
    setChecked(undefined)
    const sources:{identifier:string;status:string}[] = []
    for (let start=0; start<pack.collections.length; start+=4) {
      if (request.signal.aborted) return
      const results = await Promise.all(pack.collections.slice(start,start+4).map(async ({identifier}) => {
        const url = 'https://archive.org/details/'+encodeURIComponent(identifier)
        try {
          const result = await (window.cartridge?.archiveItems?.(url,1,true,request.signal) ??
            archive.searchItems(url,1,true,request.signal))
          return {identifier,status:result.items.length ? 'Available' : 'Unavailable'}
        } catch (error) {
          return {identifier,status:error instanceof Error && error.message.includes('recognized open license')
            ? 'Restricted or missing license' : 'Unavailable'}
        }
      }))
      sources.push(...results)
    }
    if (!request.signal.aborted) {setChecked({id:pack.id,sources});setChecking(undefined)}
  }

  return <section className="addon-page" aria-labelledby="addons-title">
    <h1 id="addons-title" className="view-title">Add-ons</h1>
    <nav className="tabs addon-tabs" aria-label="Add-on categories">
      <button aria-current={tab === 'official' ? 'page' : undefined} onClick={() => {setTab('official');setNotice(undefined)}}>Built-in</button>
      <button aria-current={tab === 'community' ? 'page' : undefined} onClick={() => {setTab('community');setNotice(undefined)}}>Community</button>
    </nav>
    {tab === 'official' ? <><article className="addon-card">
      <div className="addon-row">
        <span className="tile-icon"><PackagePlus aria-hidden /></span>
        <div><h2>Internet Archive search</h2><p>Search Project Gutenberg, LibriVox and enabled packages.</p></div>
        <label className="toggle addon-toggle"><input type="checkbox" checked={settings.archiveEnabled}
          aria-label="Enable Internet Archive search"
          onChange={event => run(() => save({...settings,archiveEnabled:event.target.checked}))}/>
          {settings.archiveEnabled ? 'Enabled' : 'Disabled'}
        </label>
      </div>
    </article>
    <article className="addon-card">
      <div className="addon-row">
        <span className="tile-icon"><Bookmark aria-hidden /></span>
        <div><h2>Books and audiobooks</h2><p>Quick lists for Project Gutenberg and LibriVox.</p></div>
        <label className="toggle addon-toggle"><input type="checkbox" checked={settings.archiveBrowseEnabled !== false}
          aria-label="Show book and audiobook quick lists"
          onChange={event => run(() => save({...settings,archiveBrowseEnabled:event.target.checked}))}/>
          {settings.archiveBrowseEnabled !== false ? 'Enabled' : 'Disabled'}
        </label>
      </div>
    </article>
    <ArtworkAddon enabled={settings.artworkEnabled !== false} provider={settings.artworkProvider ?? 'steamgriddb'}
      selectProvider={artworkProvider=>run(()=>save({...settings,artworkProvider}))}
      toggle={artworkEnabled => run(() => save({...settings,artworkEnabled}))}/>
    </> : <>
      <section className="addon-card">
        <div className="row-actions">
            <EditorTab icon={FileJson} label="Import JSON" active={editor === 'import'} select={() => {setEditor('import');setReplacement(undefined);setNotice(undefined)}}/>
            <EditorTab icon={Plus} label="Create package" active={editor === 'create'} select={() => {setEditor('create');setReplacement(undefined);setNotice(undefined)}}/>
        </div>
        <form className="addon-form" onSubmit={add}>
          {editor === 'import' ? <>
            {window.cartridge?.pickAddon ? <div className="row-actions">
              <button className="soft-button" type="button" onClick={() => void pickNativeFile()}><FileJson aria-hidden />Choose JSON file</button>
            </div> : <label className="field"><span>JSON file</span>
              <input type="file" accept=".json,application/json" onChange={event => {
                void readFile(event.currentTarget.files?.[0])
                event.currentTarget.value = ''
              }}/>
            </label>}
            <label className="field"><span>Package JSON</span>
              <textarea value={json} rows={5} onChange={event => {setJson(event.target.value);setReplacement(undefined)}} spellCheck={false}/>
            </label>
          </> : <>
            <label className="field"><span>Package name</span>
              <input value={name} maxLength={60} onChange={event => setName(event.target.value)} required/>
            </label>
            <label className="field"><span>Archive item links or identifiers, one per line</span>
              <textarea rows={5} value={lines} onChange={event => setLines(event.target.value)} spellCheck={false}/>
            </label>
            <label className="field"><span>Search tags, one per line</span>
              <textarea rows={3} value={tags} onChange={event => setTags(event.target.value)} placeholder="My tag | pdf, epub"/>
            </label>
            <label className="field"><span>System for these items</span>
              <select value={system ?? ''} onChange={event => setSystem((event.target.value || undefined) as System | undefined)}>
                <option value="">Detect from metadata and filenames</option>
                {systems.map(entry => <option key={entry}>{entry}</option>)}
              </select>
            </label>
            <label className="field"><span>Quick list name <small className="muted">(optional)</small></span>
              <input value={listName} maxLength={40} onChange={event => setListName(event.target.value)}/>
            </label>
            {listName.trim() && <label className="field"><span>Open quick list as</span>
              <select value={listMode} onChange={event => setListMode(event.target.value as typeof listMode)}>
                <option value="files">Files</option>
                <option value="games">Games</option>
              </select>
            </label>}
          </>}
          <div className="row-actions">
            <button className="primary" type="submit">{editor === 'import' ? 'Install package' : 'Save package'}</button>
          </div>
          {replacement && <div className="feedback" role="status">
            <p>Replace the installed copy of {replacement.name}?</p>
            <div className="row-actions">
              <button type="button" className="soft-button" onClick={() => run(() => {
                const next = replaceAddon(settings,replacement)
                save(next)
                if (replacement.tags?.length) restoreTags(replacement.tags)
                setReplacement(undefined);setShared(undefined);setJson('');setChecked(undefined)
                if (editor === 'create') {setName('');setLines('');setTags('');setSystem(undefined);setListName('');setListMode('files')}
                setNotice({text:next.installed.find(entry => entry.pack.id === replacement.id)?.enabled
                  ? replacement.name+' updated.' : replacement.name+' updated. Enable it to use its Archive items.'})
              })}>Replace package</button>
              <button type="button" className="soft-button" onClick={() => setReplacement(undefined)}>Cancel</button>
            </div>
          </div>}
        </form>
      </section>
      <section className="addon-list" aria-labelledby="installed-addons">
        <div className="section-heading"><h2 id="installed-addons">Installed packages</h2></div>
        {settings.installed.length === 0 && <p className="feedback">Import a JSON file or create a package from Archive links.</p>}
        {settings.installed.map(({pack,enabled}) => <article key={pack.id} className="addon-card">
          <div className="addon-row">
            <span className="tile-icon"><FileJson aria-hidden /></span>
            <div><h3>{pack.name}</h3><p>{[
              pack.collections.length ? pack.collections.length + (pack.collections.length === 1 ? ' Archive item' : ' Archive items') : '',
              pack.tags?.length ? pack.tags.length + (pack.tags.length === 1 ? ' search tag' : ' search tags') : '',
              pack.lists?.length ? pack.lists.length + (pack.lists.length === 1 ? ' quick list' : ' quick lists') : '',
            ].filter(Boolean).join(' · ')}</p></div>
            <label className="toggle addon-toggle"><input type="checkbox" checked={enabled} aria-label={'Enable ' + pack.name}
              onChange={() => run(() => save(toggleAddon(settings,pack.id)))}/>{enabled ? 'Enabled' : 'Disabled'}</label>
          </div>
          {enabled && pack.collections.length > 0 && <p className="muted">
            Archive game searches use the files in the listed items. Search tags only filter results.
          </p>}
          {enabled && !!pack.lists?.length && <div className="filters" role="group" aria-label={pack.name+' quick lists'}>
            {pack.lists.filter(list=>settings.archiveEnabled || list.mode==='library' || list.mode==='favorites')
              .map(list => <button key={list.id} onClick={() => openList(pack.id+'/'+list.id)}>{list.name}</button>)}
          </div>}
          <div className="row-actions">
            {!!pack.collections.length && <button className="soft-button" disabled={checking !== undefined}
              onClick={() => void checkSources(pack)}>{checking === pack.id ? 'Checking…' : 'Check sources'}</button>}
            <button className="soft-button" onClick={() => setShared(shared?.id === pack.id ? undefined : pack)}><Download aria-hidden />
              {shared?.id === pack.id ? 'Hide JSON' : 'Export JSON'}
            </button>
            {confirm === pack.id ? <>
              <button className="soft-button" onClick={() => run(() => {
                save({...settings,installed:settings.installed.filter(entry => entry.pack.id !== pack.id)})
                setConfirm(undefined)
                if (shared?.id === pack.id) setShared(undefined)
              })}>Confirm removal</button>
              <button className="soft-button" onClick={() => setConfirm(undefined)}>Cancel</button>
            </> : <button className="icon-button" aria-label={'Remove ' + pack.name} onClick={() => setConfirm(pack.id)}><Trash2 aria-hidden /></button>}
          </div>
          {checked?.id === pack.id && <ul className="addon-source-results" aria-label="Archive source check">
            {checked.sources.map(source => <li key={source.identifier}><span>{source.identifier}</span>
              <span className={source.status === 'Available' ? 'muted' : 'error'}>{source.status}</span>
            </li>)}
          </ul>}
          {shared?.id === pack.id && <label className="field"><span>Shareable JSON</span>
            <textarea rows={7} value={JSON.stringify(pack,null,2)} readOnly spellCheck={false} onFocus={event => event.target.select()}/>
          </label>}
        </article>)}
      </section>
    </>}
    {notice && <p className={'feedback' + (notice.error ? ' error' : '')} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </section>
}
