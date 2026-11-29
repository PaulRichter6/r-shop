import { Gamepad2, X, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { DownloadJob, Game } from '../types.ts'

export const panelEase = [0.22, 1, 0.36, 1] as const

export function ShopBag() {
  return <span className="rshop-bag" aria-hidden>R</span>
}

export function Brand({onClick}: {onClick?: () => void}) {
  const content = <><span className="brand-icon"><ShopBag/></span><span>R Shop</span></>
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
  const boxArt = game.openArchiveCover || game.artwork?.startsWith('https://thumbnails.libretro.com/')
  return <div className={'artwork ' + className} data-fit={boxArt ? 'contain' : undefined}>
    {game.artwork && game.artwork !== failed
      ? <img src={game.artwork} alt="" onError={() => setFailed(game.artwork ?? '')} />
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
