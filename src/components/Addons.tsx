import { Download, FileJson, Image, PackagePlus, Plus, Trash2, type LucideIcon } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { createAddon, installAddon, parseAddon, toggleAddon, type AddonPack, type AddonSettings } from '../services/addons.ts'
import { systems, type System } from '../types.ts'

type Editor = 'import' | 'create'
const maxFileBytes = 64 * 1024

function EditorTab({icon:Icon, active, label, select}: {icon:LucideIcon; active:boolean; label:string; select:()=>void}) {
  return <button className="soft-button" aria-pressed={active} onClick={select}><Icon aria-hidden />{label}</button>
}

function ArtworkAddon({enabled,toggle}: {enabled:boolean;toggle:(value:boolean)=>void}) {
  const api = window.cartridge
  const [key,setKey] = useState('')
  const [saved,setSaved] = useState(false)
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState<{text:string;error?:boolean}>()
  useEffect(() => {
    let active = true
    void api?.artworkKeySaved?.().then(value => {if (active) setSaved(value)}).catch(() => {})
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

  return <article className="addon-card">
    <div className="addon-row">
      <span className="tile-icon"><Image aria-hidden /></span>
      <div><h2>Game artwork</h2><p>Load game covers and screenshots from Libretro.</p></div>
      <label className="toggle addon-toggle"><input type="checkbox" checked={enabled}
        aria-label="Enable game artwork" onChange={event => toggle(event.target.checked)}/>
        {enabled ? 'Enabled' : 'Disabled'}
      </label>
    </div>
    {enabled && api?.saveArtworkKey && <form className="addon-form" onSubmit={event => {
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
      {notice && <p role="status" className={notice.error ? 'error' : 'muted'}>{notice.text}</p>}
    </form>}
  </article>
}

export function Addons({settings, save, restoreTags}: {
  settings:AddonSettings; save:(value:AddonSettings)=>void; restoreTags:(tags:NonNullable<AddonPack['tags']>)=>void
}) {
  const [tab,setTab] = useState<'official'|'community'>('official')
  const [editor,setEditor] = useState<Editor>('import')
  const [json,setJson] = useState('')
  const [name,setName] = useState('')
  const [lines,setLines] = useState('')
  const [tags,setTags] = useState('')
  const [system,setSystem] = useState<System>()
  const [shared,setShared] = useState<AddonPack>()
  const [confirm,setConfirm] = useState<string>()
  const [notice,setNotice] = useState<{text:string;error?:boolean}>()

  const run = (action:()=>void) => {
    setNotice(undefined)
    try {action()} catch(error) {setNotice({text:error instanceof Error ? error.message : 'This operation failed.',error:true})}
  }
  async function readFile(file:File | undefined) {
    if (!file) return
    if (file.size > maxFileBytes) {setNotice({text:'JSON packages can be up to 64 KB.',error:true});return}
    try {setJson(await file.text());setNotice(undefined)}
    catch {setNotice({text:'Could not read this JSON file.',error:true})}
  }
  async function pickNativeFile() {
    try {
      const text = await window.cartridge?.pickAddon?.()
      if (text !== undefined) {setJson(text);setNotice(undefined)}
    } catch (error) {
      setNotice({text:error instanceof Error ? error.message : 'Could not read this JSON file.',error:true})
    }
  }

  function add(event:FormEvent) {
    event.preventDefault()
    run(() => {
      const pack = editor === 'import' ? parseAddon(json) : createAddon(name,lines,system,tags)
      save(installAddon(settings,pack))
      if (!pack.collections.length && pack.tags?.length) {
        restoreTags(pack.tags)
        setNotice({text:pack.name + ' is enabled. Its search tags are on Home and in Archive.'})
      } else {
        setNotice({text:pack.name + ' installed. Enable it to use its Archive items and tags.'})
      }
      setShared(undefined)
      if (editor === 'import') setJson('')
      else {setName('');setLines('');setTags('');setSystem(undefined)}
    })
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
        <div><h2>Internet Archive search</h2><p>Search the public Archive index by title and system</p></div>
        <label className="toggle addon-toggle"><input type="checkbox" checked={settings.archiveEnabled}
          aria-label="Enable Internet Archive search"
          onChange={event => run(() => save({...settings,archiveEnabled:event.target.checked}))}/>
          {settings.archiveEnabled ? 'Enabled' : 'Disabled'}
        </label>
      </div>
    </article>
    <ArtworkAddon enabled={settings.artworkEnabled !== false}
      toggle={artworkEnabled => run(() => save({...settings,artworkEnabled}))}/>
    </> : <>
      <section className="addon-card">
        <div className="row-actions">
          <EditorTab icon={FileJson} label="Import JSON" active={editor === 'import'} select={() => {setEditor('import');setNotice(undefined)}}/>
          <EditorTab icon={Plus} label="Create package" active={editor === 'create'} select={() => {setEditor('create');setNotice(undefined)}}/>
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
              <textarea value={json} rows={5} onChange={event => setJson(event.target.value)} spellCheck={false}/>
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
          </>}
          <div className="row-actions">
            <button className="primary" type="submit">{editor === 'import' ? 'Install package' : 'Save package'}</button>
          </div>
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
            ].filter(Boolean).join(' · ')}</p></div>
            <label className="toggle addon-toggle"><input type="checkbox" checked={enabled} aria-label={'Enable ' + pack.name}
              onChange={() => run(() => save(toggleAddon(settings,pack.id)))}/>{enabled ? 'Enabled' : 'Disabled'}</label>
          </div>
          <div className="row-actions">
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
          {shared?.id === pack.id && <label className="field"><span>Shareable JSON</span>
            <textarea rows={7} value={JSON.stringify(pack,null,2)} readOnly spellCheck={false} onFocus={event => event.target.select()}/>
          </label>}
        </article>)}
      </section>
    </>}
    {notice && <p className={'feedback' + (notice.error ? ' error' : '')} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
  </section>
}
