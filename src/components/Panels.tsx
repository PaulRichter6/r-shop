import { ArrowDownToLine, ChevronLeft, ChevronRight, CircleCheck, Gamepad2, HardDrive, LoaderCircle, Settings2, Star, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isAndroid } from '../platform/android.ts'

import { Overlay } from './Overlay.tsx'
import { Artwork, GameMeta, isActiveJob, JobProgress, PanelHeading } from './Ui.tsx'
import type { DownloadJob, Game, LibraryArtworkProvider, Settings } from '../types.ts'

const message = (error:unknown) => error instanceof Error
  ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '')
  : 'Something went wrong.'
const formatSize = (bytes:number) => {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(2) + ' GB'
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + ' MB'
  return (bytes / 1000).toFixed(1) + ' KB'
}

export function GameDetail({game, settings, close, queued, configure, artworkEnabled, artworkProvider, favorite, toggleFavorite}: {
  game:Game; settings:Settings; close:()=>void; queued:()=>void; configure:()=>void; artworkEnabled:boolean
  favorite:boolean;toggleFavorite:()=>void
  artworkProvider?:LibraryArtworkProvider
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
    if (artworkEnabled && game.archive) void window.cartridge?.detail(game,artworkProvider).then(value => {if (active) setDetail(value)}).catch(() => {})
    return () => {active = false}
  }, [game,artworkEnabled,artworkProvider])

  const queue = async (viaTorBox:boolean) => {
    const api = window.cartridge
    if (!game.archive || !path || !api) return
    if ((!settings.directory && !settings.askDownloadFolder) ||
        (viaTorBox && (!settings.keySaved || settings.provider !== 'TorBox'))) {configure(); return}
    setBusy(true)
    setError('')
    try {
      const id = viaTorBox && game.system ? await api.enqueue(game.archive.identifier,game.system,path) :
        await api.enqueueArchive?.(game.archive.identifier,path)
      if (id) queued()
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }
  const images = detail.screenshots ?? []
  const coverSource = detail.openArchiveCover ? 'Cover marked CC0 by the uploader'
    : detail.artwork?.startsWith('https://appassets.androidplatform.net/screen-art/') ? 'Cover from ScreenScraper'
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
            <button className="soft-button" aria-pressed={favorite} onClick={toggleFavorite}>
              <Star aria-hidden/>{favorite ? 'Saved' : 'Save favorite'}</button>
            {window.cartridge?.enqueueArchive && !!path && <button className="primary" onClick={() => void queue(false)} disabled={busy}>
              {busy ? <LoaderCircle className="spin" aria-hidden /> : <ArrowDownToLine aria-hidden />} Download file
            </button>}
            {game.archive.source && window.cartridge && <button className={window.cartridge.enqueueArchive ? 'soft-button' : 'primary'}
              onClick={() => void queue(true)} disabled={busy}>
              {busy ? <LoaderCircle className="spin" aria-hidden /> : <ArrowDownToLine aria-hidden />} Download with TorBox
            </button>}
            <a className={window.cartridge?.enqueueArchive || game.archive.source && window.cartridge ? 'soft-button' : 'primary'}
              href={'https://archive.org/details/' + encodeURIComponent(game.archive.identifier)}
              target={isAndroid() ? '_self' : '_blank'} rel="noreferrer">Open Archive listing</a>
          </div>}
          {game.archive?.source && !window.cartridge && <p className="feedback">Use the installed app to download this version.</p>}
          {game.archive && !game.archive.source && !window.cartridge?.enqueueArchive && <p className="detail-credit">This listing provides an Archive link only</p>}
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
