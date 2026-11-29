import { ArrowRight, Plus, Tag, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import type { DownloadJob } from '../types.ts'
import { JobProgress, ShopBag } from './Ui.tsx'

export const searchTagStorage = 'r-shop-search-tags-v1'
export function readSearchTags(): string[] {
  try {
    const saved:unknown = JSON.parse(localStorage.getItem(searchTagStorage) ?? '[]')
    return Array.isArray(saved) ? saved.filter((tag):tag is string =>
      typeof tag === 'string' && tag.trim() === tag && tag.length > 0 && tag.length <= 40).slice(0,24) : []
  } catch {return []}
}

export function ShopMark() {
  return <span className="shop-mark" aria-hidden>
    <span className="shop-mark-tile"><ShopBag/></span>
  </span>
}

export function Home({browse, downloads, jobs, tags, saveTags}: {
  browse:(tag?:string)=>void; downloads:()=>void; jobs:DownloadJob[]
  tags:string[]; saveTags:(tags:string[])=>void
}) {
  const recent = jobs.slice(-3).reverse()
  const [editing,setEditing] = useState(false)
  const [name,setName] = useState('')
  const [error,setError] = useState('')
  const add = (event:FormEvent) => {
    event.preventDefault()
    const tag = name.trim().replace(/\s+/g,' ')
    if (!tag || !/[\p{L}\p{N}]/u.test(tag)) {setError('Enter a tag with at least one letter or number.');return}
    if (tags.some(entry => entry.toLowerCase() === tag.toLowerCase())) {setError('This tag already exists.');return}
    saveTags([...tags,tag])
    setName('')
    setError('')
    setEditing(false)
  }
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
    <section aria-labelledby="tags-title">
      <div className="section-heading"><h2 id="tags-title">Search tags</h2>
        <button className="icon-button" aria-label="Add search tag" aria-expanded={editing} disabled={tags.length >= 24}
          onClick={() => {setEditing(!editing);setError('')}}><Plus aria-hidden /></button>
      </div>
      {editing && <form className="addon-form" onSubmit={add}>
        <label className="field"><span>Tag name</span>
          <input autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={40} required/>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row-actions"><button className="primary" type="submit">Save tag</button>
          <button className="soft-button" type="button" onClick={() => setEditing(false)}>Cancel</button></div>
      </form>}
      {!tags.length && !editing && <p className="muted">Add a tag to save a search or filter your results.</p>}
      {!!tags.length && <div className="row-actions">
        {tags.map(tag => <div className="row-actions search-tag" key={tag}>
          <button className="soft-button" onClick={() => browse(tag)}><Tag aria-hidden/>{tag}</button>
          <button className="icon-button" aria-label={'Remove tag '+tag} onClick={() => saveTags(tags.filter(entry => entry !== tag))}><X aria-hidden/></button>
        </div>)}
      </div>}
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
