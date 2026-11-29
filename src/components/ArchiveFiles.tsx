import { ArrowDownToLine, ArrowLeft, ArrowRight, FileText, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { assetUrl, InternetArchiveService } from '../services/internet-archive.ts'
import type { ArchiveFileEntry, ArchiveItem, ArchiveItemsPage } from '../types.ts'
import { matchesExtension } from '../services/search-tags.ts'

const archive = new InternetArchiveService()
const limit = 40
const formatSize = new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1})

export function ArchiveFiles({query,extensions,tagName,enabled,item,selectItem,hasFolder,configure,queued,progress}: {
  item?:ArchiveItem; selectItem:(item:ArchiveItem | undefined)=>void
  query:string; extensions:string[]; tagName?:string; enabled:boolean; hasFolder:boolean; configure:()=>void; queued:()=>void; progress:(loading:boolean)=>void
}) {
  const [page,setPage] = useState(1)
  const backButton = useRef<HTMLButtonElement>(null)
  const [result,setResult] = useState<ArchiveItemsPage>()
  const [files,setFiles] = useState<ArchiveFileEntry[]>()
  const [filter,setFilter] = useState('')
  const [filePage,setFilePage] = useState(1)
  const [loading,setLoading] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [retry,setRetry] = useState(0)
  const api = window.cartridge
  const searching = Boolean(query.trim() || extensions.length)
  useEffect(() => {if (item) backButton.current?.focus({preventScroll:true})}, [item])
  useEffect(() => {
    const controller = new AbortController()
    const {signal} = controller
    setError('')
    setFiles(undefined)
    setLoading(Boolean(item || searching))
    if (!item) setResult(undefined)
    const timer = setTimeout(() => {
      const request = item
        ? (api?.archiveFiles?.(item.identifier,signal) ?? archive.listItemFiles(item.identifier,signal))
          .then(value => {if (!signal.aborted) setFiles(value)})
        : (api?.archiveItems?.(query,page,enabled,signal,extensions) ?? archive.searchItems(query,page,enabled,signal,extensions))
          .then(value => {if (!signal.aborted) setResult(value)})
      void request.catch(reason => {if (!signal.aborted) setError(reason instanceof Error ? reason.message : 'The Archive is unavailable.')})
        .finally(() => {if (!signal.aborted) setLoading(false)})
    }, item ? 0 : 160)
    return () => {controller.abort();clearTimeout(timer)}
  }, [api,enabled,item,page,query,extensions,searching,retry])
  useEffect(() => {progress(loading);return () => progress(false)}, [loading,progress])

  const visible = files?.filter(file => matchesExtension(file.path,extensions) && file.path.toLowerCase().includes(filter.trim().toLowerCase()))
  async function download(file:ArchiveFileEntry) {
    if (!item || !api?.enqueueArchive) return
    if (!hasFolder) {configure();return}
    setBusy(true)
    setError('')
    try {if (await api.enqueueArchive(item.identifier,file.path)) queued()}
    catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not queue this file.')}
    finally {setBusy(false)}
  }

  return <section className="results" aria-label="Internet Archive files">
    {item && <button className="soft-button" ref={backButton} onClick={() => selectItem(undefined)}><ArrowLeft aria-hidden/>Back to results</button>}
    <header className="results-heading">
      <h1 className="view-title">{item?.title ?? (query.trim() ? '“' + query.trim() + '”' : tagName ?? 'Internet Archive')}</h1>
      {!!extensions.length && <span className="results-count">{extensions.map(extension => '.'+extension).join(' · ')}</span>}
    </header>
    {loading && <p className="feedback" role="status"><LoaderCircle className="spin" aria-hidden/> {item ? 'Loading file list…' : 'Searching the Archive…'}</p>}
    {error && <div className="feedback" role="alert"><p className="error">{error}</p>
      {!files && <button className="soft-button" onClick={() => setRetry(value => value+1)}>Try again</button>}
    </div>}
    {!item && !searching && <p className="feedback">Search for a title or paste an Internet Archive item link.</p>}
    {!item && searching && result && <>
      {result.items.length ? <div className="archive-list">
        {result.items.map(entry => <button className="job archive-row" key={entry.identifier}
          onClick={() => {selectItem(entry);setFilter('');setFilePage(1);window.scrollTo({top:0})}}>
          <FileText aria-hidden/><span><strong>{entry.title}</strong><small>{entry.mediaType ?? entry.identifier}</small></span><ArrowRight aria-hidden/>
        </button>)}
      </div> : !loading && <p className="feedback">{enabled ?
        extensions.length ? 'No matching files in these Archive items. Add a search term to narrow the results.' : 'No Archive items found.' :
        'Built-in search is disabled. You can still paste an Archive item link.'}</p>}
      {(page > 1 || result.more) && <div className="pagination">
        <button className="soft-button" disabled={page === 1} onClick={() => setPage(value => value-1)}>Previous</button>
        <span>Page {page}</span>
        <button className="soft-button" disabled={!result.more} onClick={() => setPage(value => value+1)}>Next</button>
      </div>}
    </>}
    {item && visible && <>
      {!!files?.length && <label className="search archive-file-filter">
        <span className="sr-only">Filter files</span>
        <input placeholder="Filter files" value={filter} onChange={event => {setFilter(event.target.value);setFilePage(1)}}/>
      </label>}
      {visible.length ? <div className="archive-list">
        {visible.slice((filePage-1)*limit,filePage*limit).map(file => {
          const content = <><FileText aria-hidden/><span><strong>{file.path}</strong>
            {file.size !== undefined && <small>{formatSize.format(file.size)}B</small>}</span><ArrowDownToLine aria-hidden/></>
          return api?.enqueueArchive
            ? <button className="job archive-row" key={file.path} disabled={busy} onClick={() => void download(file)}>{content}</button>
            : <a className="job archive-row" key={file.path} href={assetUrl(item.identifier,file.path)} target="_blank" rel="noreferrer">{content}</a>
        })}
      </div> : <p className="feedback">{files?.length ? 'No files match your filter.' : 'This item lists no public files.'}</p>}
      {visible.length > limit && <div className="pagination">
        <button className="soft-button" disabled={filePage === 1} onClick={() => {setFilePage(value => value-1);window.scrollTo({top:0})}}>Previous</button>
        <span>Page {filePage}</span>
        <button className="soft-button" disabled={filePage*limit >= visible.length} onClick={() => {setFilePage(value => value+1);window.scrollTo({top:0})}}>Next</button>
      </div>}
    </>}
  </section>
}
