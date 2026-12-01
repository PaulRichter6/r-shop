import { ArrowDownToLine, ArrowRight, FileText, LoaderCircle, Star } from 'lucide-react'
import { useEffect, useState } from 'react'
import { assetUrl, InternetArchiveService } from '../services/internet-archive.ts'
import type { ArchiveCollection, ArchiveFileEntry, ArchiveFileSearch, ArchiveItem, ArchiveItemsPage } from '../types.ts'
import { matchesExtension } from '../services/search-tags.ts'
import { Overlay } from './Overlay.tsx'
import { PanelHeading } from './Ui.tsx'

const archive = new InternetArchiveService(undefined,true)
const limit = 40
const formatSize = new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1})

export function ArchiveFiles({query,extensions,collections,options,tagName,enabled,item,selectItem,hasFolder,configure,queued,progress,isFavorite,toggleFavorite}: {
  item?:ArchiveItem; selectItem:(item:ArchiveItem | undefined)=>void
  query:string; extensions:string[]; tagName?:string; enabled:boolean; hasFolder:boolean; configure:()=>void; queued:()=>void; progress:(loading:boolean)=>void
  isFavorite:(entry:ArchiveItem)=>boolean; toggleFavorite:(entry:ArchiveItem)=>void
  collections:ArchiveCollection[]
  options:ArchiveFileSearch
}) {
  const [page,setPage] = useState(1)
  const [result,setResult] = useState<ArchiveItemsPage>()
  const [files,setFiles] = useState<ArchiveFileEntry[]>()
  const [filter,setFilter] = useState('')
  const [filePage,setFilePage] = useState(1)
  const [loading,setLoading] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [retry,setRetry] = useState(0)
  const api = window.cartridge
  const searching = Boolean(enabled || query.trim() || extensions.length)
  useEffect(() => {
    const controller = new AbortController()
    const {signal} = controller
    setError('')
    setFiles(undefined)
    if (!item) setResult(undefined)
    setLoading(Boolean(item || searching))
    const timer = setTimeout(() => {
      const publish = (value:ArchiveItemsPage) => {if (!signal.aborted) setResult(value)}
      const request = item
        ? (api?.archiveFiles?.(item.identifier,signal) ?? archive.listItemFiles(item.identifier,signal))
          .then(value => {if (!signal.aborted) setFiles(value)})
        : (api?.archiveItems?.(query,page,enabled,signal,extensions,collections,options,publish) ??
          archive.searchItems(query,page,enabled,signal,extensions,collections,options,publish)).then(publish)
      void request.catch(reason => {if (!signal.aborted) setError(reason instanceof Error ? reason.message : 'The Archive is unavailable.')})
        .finally(() => {if (!signal.aborted) setLoading(false)})
    }, item || !query.trim() ? 0 : 120)
    return () => {controller.abort();clearTimeout(timer)}
  }, [api,enabled,item,page,query,extensions,collections,options,searching,retry])
  useEffect(() => {progress(loading && !item);return () => progress(false)}, [loading,item,progress])

  const visible = files?.filter(file => matchesExtension(file.path,extensions) && file.path.toLowerCase().includes(filter.trim().toLowerCase()))
  if (visible && item?.matchedPath) {
    const match = visible.findIndex(file => file.path === item.matchedPath)
    if (match > 0) visible.unshift(...visible.splice(match,1))
  }
  async function download(file:ArchiveFileEntry) {
    if (!item || !api?.enqueueArchive) return
    if (!hasFolder) {configure();return}
    setBusy(true)
    setError('')
    try {if (await api.enqueueArchive(item.identifier,file.path)) queued()}
    catch (reason) {setError(reason instanceof Error ? reason.message : 'Could not queue this file.')}
    finally {setBusy(false)}
  }

  const status = <>
    {loading && (item || !result?.items.length && !result?.imported?.length) &&
      <p className="feedback" role="status"><LoaderCircle className="spin" aria-hidden/> {item ? 'Loading file list…' : 'Searching the Archive…'}</p>}
    {error && <div className="feedback" role="alert"><p className="error">{error}</p>
      {!files && <button className="soft-button" onClick={() => setRetry(value => value+1)}>Try again</button>}
    </div>}
  </>
  const renderRows = (items:ArchiveItem[]) => <div className="archive-list">
    {items.map(entry => <button className="job archive-row" key={entry.identifier}
      onClick={() => {selectItem(entry);setFilter('');setFilePage(1)}}>
      <FileText aria-hidden/><span><strong>{entry.title}</strong><small>{entry.matchedPath ?? entry.mediaType ?? entry.identifier}</small></span><ArrowRight aria-hidden/>
    </button>)}
  </div>
  return <section className="results" aria-label="Internet Archive files">
    <header className="results-heading">
      <h1 className="view-title">{query.trim() ? '“' + query.trim() + '”' : tagName ?? 'Internet Archive'}</h1>
      {!!extensions.length && <span className="results-count">{extensions.map(extension => '.'+extension).join(' · ')}</span>}
    </header>
    {!item && status}
    {!item && !searching && <p className="feedback">Search for a title or paste an Internet Archive item link.</p>}
    {searching && result && <>
      {!!result.imported?.length && <section className="archive-imported">
        <div className="section-heading"><h2>From your add-ons</h2></div>
        {renderRows(result.imported)}
      </section>}
      {result.items.length ? renderRows(result.items) : !loading && !result.imported?.length && <p className="feedback">{enabled ?
        extensions.length ? 'No matching files in these Archive items. Add a search term to narrow the results.' : 'No Archive items found.' :
        'Built-in search is disabled. You can still paste an Archive item link.'}</p>}
      {!loading && !!result.unavailable && <p className="results-count" role="status">Some Archive sources could not be opened.</p>}
      {!loading && (page > 1 || result.more) && <div className="pagination">
        <button className="soft-button" disabled={page === 1} onClick={() => setPage(value => value-1)}>Previous</button>
        <span>Page {page}</span>
        <button className="soft-button" disabled={!result.more} onClick={() => setPage(value => value+1)}>Next</button>
      </div>}
    </>}
    {item && <Overlay close={() => selectItem(undefined)} label={item.title}>
      <PanelHeading title={item.title} icon={FileText} close={() => selectItem(undefined)}/>
      <div className="panel-body detail-stack">
      <div className="row-actions"><button className="soft-button" aria-pressed={isFavorite(item)} onClick={() => toggleFavorite(item)}>
        <Star aria-hidden/>{isFavorite(item) ? 'Saved' : 'Save favorite'}</button></div>
      {status}
      {visible && <>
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
      </div>
    </Overlay>}
  </section>
}
