import { useEffect, useRef, useState } from 'react'
import type { Game, LibraryArtworkProvider } from '../types.ts'
import { Artwork } from './Ui.tsx'
import { LibretroArtwork } from '../services/libretro.ts'

type OpenGame = (game:Game) => void
const browserArtwork = new LibretroArtwork()

export function GameCard({game, open, preview, artworkEnabled, artworkProvider}: {
  game:Game; open:OpenGame; preview?:OpenGame; artworkEnabled:boolean; artworkProvider?:LibraryArtworkProvider
}) {
  const card = useRef<HTMLButtonElement>(null)
  const [cover,setCover] = useState<{id:string;url:string}>()
  const visibleGame = artworkEnabled && cover?.id === game.id ? {...game,artwork:cover.url} : game
  useEffect(() => {
    const element = card.current
    if (!element || !artworkEnabled || !game.archive || !game.system || game.openArchiveCover) return
    let active = true
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return
      observer.disconnect()
      const lookup = window.cartridge?.cover ? window.cartridge.cover(game,artworkProvider) : browserArtwork.cover(game)
      void lookup.then(url => {
        if (!active || !url) return
        setCover({id:game.id,url})
        if (document.activeElement === element) preview?.({...game,artwork:url})
      }).catch(() => {})
    },{rootMargin:'120px'})
    observer.observe(element)
    return () => {active = false;observer.disconnect()}
  },[artworkEnabled,artworkProvider,game,preview])
  return <button ref={card} className="game-card" onFocus={() => preview?.(visibleGame)} onPointerEnter={() => preview?.(visibleGame)}
    onClick={() => open(visibleGame)}>
    <Artwork game={visibleGame}/>
    <span className="card-copy">
      <span className="card-title" title={game.title}>{game.title}</span>
      <span className="card-meta">
        {game.system && <span className="system-label">{game.system}</span>}
        <span>{game.genre ?? (game.archive?.source ? 'Torrent listed' : 'Archive listing')}</span>
      </span>
    </span>
  </button>
}
