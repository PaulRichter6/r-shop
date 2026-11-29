import { Archive, ArrowDownToLine, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleCheck, FolderOpen, Gamepad2, HardDrive, KeyRound, LoaderCircle, MonitorUp, Moon, Settings2, Sun, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { isAndroid } from '../platform/android.ts'
import { Overlay } from './Overlay.tsx'
import { Artwork, GameMeta, isActiveJob, JobProgress, PanelHeading } from './Ui.tsx'
import type { AudioSettings, DownloadJob, Game, Settings } from '../types.ts'

const message = (error:unknown) => error instanceof Error
  ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
  : 'Something went wrong.'
const formatSize = (bytes:number) => {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(2) + ' GB'
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' MB'
  return (bytes / 1000).toFixed(1) + ' KB'
}

export function GameDetail({game, settings, close, queued, configure, artworkEnabled}: {
  game:Game; settings:Settings; close:()=>void; queued:()=>void; configure:()=>void; artworkEnabled:boolean
}) {
  const [detail,setDetail] = useState(game)
  const [slide,setSlide] = useState(0)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const rank = (region:string) => {
    const found = settings.regionOrder.findIndex(entry => region.split(', ').includes(entry))
    return found < 0 ? settings.regionOrder.length : found
  }
  const versions = [...(game.archive?.versions ?? [])].sort((a,b) => rank(a.region)-rank(b.region) || a.path.localeCompare(b.path))
  const [path,setPath] = useState(versions[0]?.path ?? '')
  const version = versions.find(entry => entry.path === path)

  useEffect(() => {
    let active = true
    if (artworkEnabled && game.archive) void window.cartridge?.detail(game).then(value => {if (active) setDetail(value)}).catch(() => {})
    return () => {active = false}
  }, [game,artworkEnabled])

  const queue = async () => {
    if (!game.archive?.source || !game.system || !path || !window.cartridge) return
    if (!settings.keySaved || (!settings.directory && !settings.askDownloadFolder) || settings.provider !== 'TorBox') {configure(); return}
    setBusy(true)
    setError('')
    try {
      if (await window.cartridge.enqueue(game.archive.identifier,game.system,path)) queued()
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }
  const images = detail.screenshots ?? []
  const coverSource = detail.openArchiveCover ? 'Cover marked CC0 by the uploader'
    : detail.artwork?.startsWith('https://thumbnails.libretro.com/') ? 'Cover from Libretro' : undefined

  return <Overlay close={close} label={game.title}>
    <PanelHeading title="Game details" icon={Gamepad2} close={close}/>
    <div className="panel-body detail-body">
      <div className="detail-grid">
        <Artwork game={detail} className="detail-cover"/>
        <div className="detail-info">
          <div className="detail-heading">
            {game.archive && <p className="eyebrow">Internet Archive</p>}
            <h2 className="view-title">{game.title}</h2>
            <GameMeta game={game} extra={version?.size !== undefined ? formatSize(version.size) : undefined}/>
          </div>
          {game.developer && <p className="detail-credit">{game.archive ? 'Archive creator' : 'Developer'} · {game.developer}</p>}
          {coverSource && <p className="detail-credit">{coverSource}</p>}
          {game.description && <p className="detail-description">{game.description}</p>}
          {versions.length > 0 && <label className="field">
            <span>ROM version</span>
            <select value={path} onChange={event => setPath(event.target.value)}>
              {versions.map(option => <option key={option.path} value={option.path}>
                {[option.region,option.languages.join(', '),option.path].filter(Boolean).join(' · ')}
              </option>)}
            </select>
          </label>}
          {game.archive && <div className="row-actions">
            {game.archive.source && window.cartridge && <button className="primary" onClick={() => void queue()} disabled={busy}>
              {busy ? <LoaderCircle className="spin" aria-hidden /> : <ArrowDownToLine aria-hidden />} Download with TorBox
            </button>}
            <a className={game.archive.source && window.cartridge ? 'soft-button' : 'primary'}
              href={'https://archive.org/details/' + encodeURIComponent(game.archive.identifier)}
              target={isAndroid() ? '_self' : '_blank'} rel="noreferrer">Open Archive listing</a>
          </div>}
          {game.archive?.source && !window.cartridge && <p className="feedback">Use the installed app to download this version.</p>}
          {game.archive && !game.archive.source && <p className="detail-credit">This listing provides an Archive link only</p>}
          {error && <p className="feedback error" role="alert">{error}</p>}
        </div>
      </div>
      {images.length > 0 && <section className="media">
        <div className="section-heading">
          <h3>Screenshots</h3>
          {images.length > 1 && <div className="shelf-arrows">
            <button className="icon-button" data-pad-slide="previous" aria-label="Previous screenshot"
              onClick={() => setSlide((slide + images.length - 1) % images.length)}><ChevronLeft aria-hidden /></button>
            <button className="icon-button" data-pad-slide="next" aria-label="Next screenshot"
              onClick={() => setSlide((slide + 1) % images.length)}><ChevronRight aria-hidden /></button>
          </div>}
        </div>
        <img src={images[slide % images.length]} alt={'Screenshot ' + (slide % images.length + 1) + ' of ' + game.title}/>
      </section>}
      {detail.video && <section className="media">
        <div className="section-heading"><h3>Archive video</h3></div>
        <video src={detail.video} controls preload="none"/>
      </section>}
    </div>
  </Overlay>
}

export function Downloads({jobs, close, settings}: {jobs:DownloadJob[]; close:()=>void; settings:()=>void}) {
  const [retrying,setRetrying] = useState<string>()
  const [resumeError,setResumeError] = useState('')
  const resume = async (id:string) => {
    setRetrying(id)
    setResumeError('')
    try { await window.cartridge?.resume?.(id) }
    catch (error) { setResumeError(error instanceof Error ? error.message : 'Could not resume the download.') }
    finally { setRetrying(undefined) }
  }
  return <Overlay drawer close={close} label="Downloads">
    <PanelHeading title="Downloads" icon={ArrowDownToLine} close={close}/>
    <div className="panel-body drawer-body">
      {resumeError && <p className="error" role="alert">{resumeError}</p>}
      {!jobs.length ? <div className="empty-download">
        <span className="tile-icon"><HardDrive aria-hidden /></span>
        <div><h3>No downloads yet</h3><p>Open an Archive item to see its download options.</p></div>
        <button className="soft-button" onClick={settings}><Settings2 aria-hidden />Download settings</button>
      </div> : <div className="job-list">
        {[...jobs].reverse().map(job => <article className="job" key={job.id}>
          <div className="job-header">
            <h3>{job.title}</h3>
            {isActiveJob(job) && <button aria-label={'Cancel ' + job.title} className="icon-button"
              onClick={() => {void window.cartridge?.cancel(job.id)}}><X aria-hidden /></button>}
            {job.status === 'complete' && <CircleCheck className="job-done" aria-hidden />}
            {job.status === 'failed' && window.cartridge?.resume && <button className="soft-button"
              disabled={!!retrying} onClick={() => {void resume(job.id)}}>Resume</button>}
          </div>
          <JobProgress job={job}/>
          {job.message && <p className={job.status === 'failed' ? 'error' : 'muted'}>{job.message}</p>}
        </article>)}
      </div>}
    </div>
  </Overlay>
}

export function Preferences({value, save, close, previewAudio}: {
  value:Settings; save:(value:Settings, key?:string)=>Promise<void>; close:()=>void
  previewAudio:(settings?:AudioSettings)=>void
}) {
  const [draft,setDraft] = useState(value)
  const [key,setKey] = useState('')
  const [clearKey,setClearKey] = useState(false)
  const [busy,setBusy] = useState(false)
  const [feedback,setFeedback] = useState<{text:string; error:boolean}>()
  const {music,sounds,musicVolume,sfxVolume} = draft
  useEffect(() => {previewAudio({music,sounds,musicVolume,sfxVolume})}, [previewAudio,music,sounds,musicVolume,sfxVolume])
  useEffect(() => () => previewAudio(undefined), [previewAudio])
  const modify = <K extends keyof Settings>(field:K, next:Settings[K]) => setDraft(current => ({...current,[field]:next}))
  const order = (index:number, delta:number) => {
    const next = [...draft.regionOrder]
    const region = next[index]
    next[index] = next[index + delta]
    next[index + delta] = region
    modify('regionOrder',next)
  }
  async function run(action:() => Promise<void>) {
    setBusy(true)
    setFeedback(undefined)
    try {await action()}
    catch (error) {setFeedback({text:message(error),error:true})}
    finally {setBusy(false)}
  }
  const submit = (event:FormEvent) => {
    event.preventDefault()
    void run(async () => {
      await save(draft,clearKey ? '' : key.trim() || undefined)
      close()
    })
  }
  const test = () => void run(async () => {
    await window.cartridge?.testConnection(key.trim() || undefined)
    setFeedback({text:'TorBox connection verified',error:false})
  })
  const pickFolder = () => void run(async () => {
    const folder = await window.cartridge?.pickDirectory()
    if (folder) modify('directory',folder)
  })
  return <Overlay close={close} label="Settings" wide>
    <PanelHeading title="Settings" icon={Settings2} close={close}/>
    <form className="settings-form" onSubmit={submit}>
      <div className="panel-body settings-body">
        <div className="settings-grid">
          <section className="setting-group">
            <h3><KeyRound aria-hidden />TorBox</h3>
            <label className="field"><span>API key</span>
              <input disabled={!window.cartridge} type="password" autoComplete="off"
                placeholder={value.keySaved && !clearKey ? 'Saved key' : 'Enter your API key'} value={key}
                onChange={event => {setClearKey(false);setKey(event.target.value)}}/>
            </label>
            <div className="row-actions">
              <button className="soft-button" type="button"
                disabled={!window.cartridge || busy || (!key.trim() && (!value.keySaved || clearKey))} onClick={test}>Test connection</button>
              {value.keySaved && <button className="text-button" type="button" onClick={() => {setKey('');setClearKey(!clearKey)}}>
                {clearKey ? 'Keep saved key' : 'Remove saved key'}
              </button>}
            </div>
          </section>

          <section className="setting-group">
            <h3><FolderOpen aria-hidden />Download storage</h3>
            <div className="field">
              <span>Destination folder</span>
              <p className="folder-label" title={draft.directory || undefined}>
                {draft.directory || (window.cartridge ? 'No folder selected' : 'Folder selection is available in the installed app')}
              </p>
            </div>
            <div className="row-actions">
              <button className="soft-button" type="button" disabled={!window.cartridge || busy} onClick={pickFolder}>Choose folder</button>
            </div>
            {isAndroid() && <label className="toggle"><input type="checkbox" checked={draft.askDownloadFolder === true}
              onChange={event => modify('askDownloadFolder',event.target.checked)}/>Ask where to save each download</label>}
            <label className="toggle"><input type="checkbox" checked={draft.extract}
              onChange={event => modify('extract',event.target.checked)}/>Automatically extract ZIP and 7z files</label>
          </section>

          <section className="setting-group">
            <h3><Archive aria-hidden />Region priority</h3>
            <ol className="region-list">
              {draft.regionOrder.map((region,index) => <li key={region}>
                <span>{region}</span>
                <button type="button" className="icon-button" aria-label={'Move ' + region + ' up'}
                  disabled={index === 0} onClick={() => order(index,-1)}><ChevronUp aria-hidden /></button>
                <button type="button" className="icon-button" aria-label={'Move ' + region + ' down'}
                  disabled={index === draft.regionOrder.length-1} onClick={() => order(index,1)}><ChevronDown aria-hidden /></button>
              </li>)}
            </ol>
          </section>

          <section className="setting-group">
            <h3><Sun aria-hidden />Appearance and sound</h3>
            <div className="row-actions">
              <button type="button" className="soft-button" aria-pressed={draft.theme === 'light'}
                onClick={() => modify('theme','light')}><Sun aria-hidden />Light</button>
              <button type="button" className="soft-button" aria-pressed={draft.theme === 'dark'}
                onClick={() => modify('theme','dark')}><Moon aria-hidden />Dark</button>
            </div>
            <label className="toggle"><input type="checkbox" checked={draft.music}
              onChange={event => modify('music',event.target.checked)}/>Ambient music</label>
            <label className="volume-field">
              <span>Music volume <output>{musicVolume}%</output></span>
              <input type="range" min="0" max="100" step="1" value={musicVolume} aria-label="Music volume"
                onChange={event => modify('musicVolume',event.target.valueAsNumber)}/>
            </label>
            <label className="toggle"><input type="checkbox" checked={draft.sounds}
              onChange={event => modify('sounds',event.target.checked)}/>Interface sounds</label>
            <label className="volume-field">
              <span>SFX volume <output>{sfxVolume}%</output></span>
              <input type="range" min="0" max="100" step="1" value={sfxVolume} aria-label="SFX volume"
                onChange={event => modify('sfxVolume',event.target.valueAsNumber)}/>
            </label>
          </section>

          {isAndroid() && <section className="setting-group setting-group-wide">
            <h3><MonitorUp aria-hidden />Second screen</h3>
            <label className="toggle"><input type="checkbox" checked={draft.dualDisplay !== false}
              onChange={event => modify('dualDisplay',event.target.checked)}/>Show artwork and download status on a connected display</label>
          </section>}
          <section className="setting-group setting-group-wide">
            <h3>About r Shop</h3>
            <p className="detail-credit">Independent handheld frontend. Listings come from the Internet Archive and some covers from Libretro.</p>
          </section>
        </div>
      </div>
      <footer className="settings-footer">
        {feedback && <p className={'feedback' + (feedback.error ? ' error' : '')} role="status">{feedback.text}</p>}
        <div className="row-actions">
          <button type="button" className="soft-button" onClick={close}>Cancel</button>
          <button className="primary" disabled={busy} type="submit">Save settings</button>
        </div>
      </footer>
    </form>
  </Overlay>
}
