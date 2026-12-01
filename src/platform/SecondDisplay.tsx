import { useEffect, useState } from 'react'
import type { PreviewState } from './android.ts'
import { ShopMark } from '../components/Home.tsx'
import { Artwork, Brand, GameMeta, JobProgress } from '../components/Ui.tsx'
import { ProfileAvatar } from '../components/ProfileAvatar.tsx'

export function SecondDisplay() {
  const [state,setState] = useState<PreviewState>(() => window.cartridgePreview ?? {})
  useEffect(() => {
    const receive = (event:Event) => setState((event as CustomEvent<PreviewState>).detail)
    window.addEventListener('cartridge-preview',receive)
    if (window.cartridgePreview) setState(window.cartridgePreview)
    return () => window.removeEventListener('cartridge-preview',receive)
  },[])
  useEffect(() => {document.documentElement.dataset.theme = state.theme ?? 'light'}, [state.theme])
  const game = state.game
  const job = state.job

  return <main className="second-display" aria-label="r Shop preview">
    <header className="top">
      <div className="shell top-wrap preview-top">
        <Brand/>
        <div className="row-actions">
          {state.avatar && <ProfileAvatar value={state.avatar}/>}
          <span className="display-label">Second screen</span>
        </div>
      </div>
    </header>
    {job ? <section className="shell second-idle">
      <article className="second-job">
        <p className="eyebrow">Downloads</p>
        <h1 className="view-title">{job.title}</h1>
        <JobProgress job={job}/>
        {job.message && <p className={job.status === 'failed' ? 'error' : 'muted'}>{job.message}</p>}
      </article>
    </section> : game ? <article className="shell second-layout">
      <Artwork game={game} className="second-picture"/>
      <div className="second-copy">
        <h1 className="view-title">{game.title}</h1>
        <GameMeta game={game}/>
        <p className="detail-description">{game.description}</p>
      </div>
    </article> : <section className="shell second-idle">
      <ShopMark/>
      <p>Select a game to preview it here.</p>
    </section>}
  </main>
}
