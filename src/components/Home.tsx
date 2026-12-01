import { Archive, ArrowDownToLine, ArrowRight, PackagePlus, Plus, Star, Tag, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { DownloadJob } from '../types.ts'
import { JobProgress, ShopBag } from './Ui.tsx'
import { parseSearchTag, type SearchTag as TagDefinition } from '../services/search-tags.ts'

export const searchTagStorage = 'r-shop-search-tags-v1'
export function readPersonalTags(): TagDefinition[] {
  try {
    const saved:unknown = JSON.parse(localStorage.getItem(searchTagStorage) ?? '[]')
    return Array.isArray(saved) ? saved.slice(0,24).flatMap(entry => {
      try {return [parseSearchTag(entry)]} catch {return []}
    }) : []
  } catch {return []}
}
export function readSearchTags(key = searchTagStorage, limit = 24): string[] {
  try {
    const saved:unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved.filter((tag):tag is string =>
      typeof tag === 'string' && tag.trim() === tag && tag.length > 0 && tag.length <= 40).slice(0,limit) : []
  } catch {return []}
}

export function ShopMark() {
  return <span className="shop-mark" aria-hidden>
    <span className="shop-mark-tile"><ShopBag/></span>
  </span>
}

function SearchTag({tag,open,remove}: {tag:string;open:()=>void;remove:()=>void}) {
  const [armed,setArmed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const press = useRef<{id:number;x:number;y:number} | undefined>(undefined)
  const held = useRef(false)
  const release = () => {clearTimeout(timer.current);press.current = undefined}
  useEffect(() => () => clearTimeout(timer.current), [])

  return <button type="button" className="soft-button search-tag" data-remove={armed || undefined}
    aria-label={armed ? 'Remove tag '+tag : tag} title={armed ? 'Tap to remove' : 'Hold to remove'}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return
      held.current = false
      if (armed) return
      press.current = {id:event.pointerId,x:event.clientX,y:event.clientY}
      timer.current = setTimeout(() => {held.current = true;setArmed(true)},500)
    }}
    onPointerMove={event => {
      const start = press.current
      if (start?.id === event.pointerId && Math.hypot(event.clientX-start.x,event.clientY-start.y) > 10) release()
    }}
    onPointerUp={release} onPointerCancel={release} onPointerLeave={release}
    onContextMenu={event => event.preventDefault()}
    onBlur={() => {release();setArmed(false);held.current = false}}
    onKeyDown={event => {
      if (event.key === 'Delete') {event.preventDefault();setArmed(true)}
      if (event.key === 'Escape' && armed) {event.preventDefault();setArmed(false)}
    }}
    onClick={event => {
      if (held.current && event.detail > 0) {held.current = false;return}
      if (armed) remove()
      else open()
    }}>
    {armed ? <X aria-hidden/> : <Tag aria-hidden/>}{tag}
  </button>
}

export function Home({browse, downloads, jobs, tags, personalCount, addTag, removeTag, library, archive, favorites, addons}: {
  browse:(tag?:string)=>void; downloads:()=>void; jobs:DownloadJob[]
  tags:string[]; personalCount:number; addTag:(tag:TagDefinition)=>void; removeTag:(tag:string)=>void
  library:()=>void; archive?:()=>void; favorites:()=>void; addons:()=>void
}) {
  const recent = jobs.slice(-3).reverse()
  const [editing,setEditing] = useState(false)
  const [name,setName] = useState('')
  const [extensions,setExtensions] = useState('')
  const [error,setError] = useState('')
  const add = (event:FormEvent) => {
    event.preventDefault()
    try {
      const tag = parseSearchTag({name,extensions:extensions.split(/[\s,;]+/).filter(Boolean)})
      if (tags.some(entry => entry.toLowerCase() === tag.name.toLowerCase())) throw new Error('This tag already exists.')
      addTag(tag)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this tag.')
      return
    }
    setName('')
    setExtensions('')
    setError('')
    setEditing(false)
  }
  return <div className="shop-home">
    <section className="home-banner" aria-labelledby="home-title">
      <div className="home-banner-copy">
        <h1 id="home-title" className="view-title">Your collection</h1>
        <p>Browse your own library and save files to this device.</p>
        <div className="row-actions">
          <button className="primary" onClick={library}>Open library <ArrowRight aria-hidden /></button>
        </div>
      </div>
      <ShopMark/>
    </section>
    <nav className="feature-shelf" aria-label="Browse r Shop">
      {archive && <button className="soft-button" onClick={archive}><Archive aria-hidden/>Internet Archive</button>}
      <button className="soft-button" onClick={favorites}><Star aria-hidden/>Favorites</button>
      <button className="soft-button" onClick={downloads}><ArrowDownToLine aria-hidden/>Downloads</button>
      <button className="soft-button" onClick={addons}><PackagePlus aria-hidden/>Add-ons</button>
    </nav>
    <section aria-labelledby="tags-title">
      <div className="section-heading"><h2 id="tags-title">Search tags</h2>
        <button className="icon-button" aria-label="Add search tag" aria-expanded={editing} disabled={personalCount >= 24}
          onClick={() => {setEditing(!editing);setError('')}}><Plus aria-hidden /></button>
      </div>
      {editing && <form className="addon-form" onSubmit={add}>
        <label className="field"><span>Tag name</span>
          <input autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={40} required/>
        </label>
        <label className="field"><span>File extensions (optional)</span>
          <input value={extensions} onChange={event => setExtensions(event.target.value)} placeholder="nsp, xci …" maxLength={285}/>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row-actions"><button className="primary" type="submit">Save tag</button>
          <button className="soft-button" type="button" onClick={() => setEditing(false)}>Cancel</button></div>
      </form>}
      {!tags.length && !editing && <p className="muted">Add a tag to save a search or filter your results.</p>}
      {!!tags.length && <div className="row-actions">
        {tags.map(tag => <SearchTag key={tag} tag={tag} open={() => browse(tag)} remove={() => removeTag(tag)}/>)}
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
