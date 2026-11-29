import { ArrowRight, Disc3, Gamepad2, Layers2 } from 'lucide-react'
import { systems, type DownloadJob, type System } from '../types.ts'
import { JobProgress, ShopBag } from './Ui.tsx'

const names: Record<System,string> = {
  NES:'Nintendo Entertainment System', SNES:'Super Nintendo', N64:'Nintendo 64',
  GameCube:'Nintendo GameCube', Wii:'Nintendo Wii', GBA:'Game Boy Advance',
  DS:'Nintendo DS', '3DS':'Nintendo 3DS',
}

export function ShopMark() {
  return <span className="shop-mark" aria-hidden>
    <span className="shop-mark-orbit"/>
    <span className="shop-mark-tile"><ShopBag/></span>
  </span>
}

export function Home({browse, downloads, jobs}: {
  browse:(system?:System)=>void; downloads:()=>void; jobs:DownloadJob[]
}) {
  const recent = jobs.slice(-3).reverse()
  return <div className="shop-home">
    <section className="home-banner" aria-labelledby="home-title">
      <div className="home-banner-copy">
        <h1 id="home-title" className="view-title">Internet Archive downloads</h1>
        <p>Find public files, browse an item, and save the files you choose.</p>
        <div className="row-actions">
          <button className="primary" onClick={() => browse()}>Open Archive <ArrowRight aria-hidden /></button>
        </div>
      </div>
      <ShopMark/>
    </section>
    <section aria-labelledby="systems-title">
      <div className="section-heading"><h2 id="systems-title">Browse by system</h2></div>
      <div className="home-systems">
        {systems.map(system => {
          const Icon = system === 'Wii' || system === 'GameCube' ? Disc3 : system === 'DS' || system === '3DS' ? Layers2 : Gamepad2
          return <button className="home-system" key={system} aria-label={'Browse ' + names[system]} onClick={() => browse(system)}>
            <span className="tile-icon"><Icon aria-hidden /></span>
            <span className="home-system-copy"><strong>{system}</strong></span>
          </button>
        })}
      </div>
    </section>
    {recent.length > 0 && <section aria-labelledby="recent-title">
      <div className="section-heading"><h2 id="recent-title">Recent downloads</h2></div>
      <div className="home-jobs">
        {recent.map(job => <button className="job" key={job.id} onClick={downloads}>
          <strong>{job.title}</strong><JobProgress job={job}/>
        </button>)}
      </div>
    </section>}
  </div>
}
