import { Gamepad2, X, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { DownloadJob, Game } from '../types.ts'

export const panelEase = [0.22, 1, 0.36, 1] as const

export function ShopBag() {
  return <svg className="rshop-bag" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" fillRule="evenodd" d="M7 7V6a5 5 0 0 1 10 0v1h3a1 1 0 0 1 1 .9l1.1 12A2.8 2.8 0 0 1 19.3 23H4.7a2.8 2.8 0 0 1-2.8-3.1L3 7.9A1 1 0 0 1 4 7z M9 7h6V6a3 3 0 0 0-6 0z M9 11h2.6v1.4c.9-1.2 2.1-1.7 3.7-1.5v2.6c-2.4-.3-3.7.5-3.7 2.6V20H9z"/>
  </svg>
}

export function Brand({onClick}: {onClick?: () => void}) {
  const content = <><span className="brand-icon"><ShopBag/></span><span>r Shop</span></>
  return onClick
    ? <button type="button" className="brand" onClick={onClick}>{content}</button>
    : <div className="brand">{content}</div>
}

export function PanelHeading({title, icon:Icon, close}: {title:string; icon:LucideIcon; close:()=>void}) {
  return <header className="panel-header">
    <h2><Icon aria-hidden />{title}</h2>
    <button type="button" className="icon-button" aria-label="Close" onClick={close}><X aria-hidden /></button>
  </header>
}

export function Artwork({game, className = ''}: {game:Pick<Game,'artwork'|'openArchiveCover'>; className?:string}) {
  const [failed, setFailed] = useState('')
  const steam = /^https:\/\/cdn2?\.steamgriddb\.com\//.test(game.artwork ?? '')
  const src = steam && window.CartridgeNative ? '/steam-art?image='+encodeURIComponent(game.artwork!) : game.artwork
  const boxArt = game.openArchiveCover || game.artwork?.startsWith('https://thumbnails.libretro.com/') ||
    steam ||
    game.artwork?.startsWith('https://appassets.androidplatform.net/screen-art/')
  return <div className={'artwork ' + className} data-fit={boxArt ? 'contain' : undefined}>
    {src && src !== failed
      ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
      : <Gamepad2 aria-hidden />}
  </div>
}

export function GameMeta({game, extra}: {game:Pick<Game,'system'|'genre'|'year'>; extra?:string}) {
  const captions = [game.genre, game.year, extra].filter(Boolean)
  if (!game.system && captions.length === 0) return null
  return <p className="game-meta">
    {game.system && <span className="system-label">{game.system}</span>}
    {captions.length > 0 && <span>{captions.join(' · ')}</span>}
  </p>
}

const jobLabels: Record<DownloadJob['status'], string> = {
  queued:'Queued',
  caching:'Caching with TorBox',
  downloading:'Downloading',
  extracting:'Extracting archive',
  complete:'Complete',
  failed:'Failed',
  cancelled:'Cancelled',
}

export const isActiveJob = (job:DownloadJob) =>
  ['queued','caching','downloading','extracting'].includes(job.status)

export function JobProgress({job}: {job:DownloadJob}) {
  const {status,progress,speed} = job
  const label = jobLabels[status]
  return <div className="job-progress" data-status={status}>
    <p className="job-summary">
      <span aria-live="polite">{label}</span>
      {speed !== undefined && speed > 0 && <span>{(speed / 1e6).toFixed(1)} MB/s</span>}
      {progress !== undefined && <span>{Math.round(progress * 100)}%</span>}
    </p>
    {(isActiveJob(job) || status === 'complete') && <progress aria-label={label} max={1} value={progress}/>}
  </div>
}
