import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, House, MonitorUp, LoaderCircle, Moon, PackagePlus, Search, Settings2, Sun, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GameCard } from './components/Storefront.tsx'
import { Downloads, GameDetail, Preferences } from './components/Panels.tsx'
import { useController } from './hooks/use-controller.ts'
import { useAudio } from './hooks/use-audio.ts'
import { Home, readPersonalTags, readSearchTags, searchTagStorage } from './components/Home.tsx'
import { Addons } from './components/Addons.tsx'
import { ArchiveFiles } from './components/ArchiveFiles.tsx'
import { StartupIntro } from './components/StartupIntro.tsx'
import { Brand, isActiveJob } from './components/Ui.tsx'
import { isAndroid, setSecondDisplay } from './platform/android.ts'
import { InternetArchiveService } from './services/internet-archive.ts'
import { activeCollections, activeSearchTags, readAddons, writeAddons, type AddonSettings } from './services/addons.ts'
import { defaults, systems, type ArchiveItem, type ArchiveResult, type AudioSettings, type DownloadJob, type Game, type Settings } from './types.ts'
import { aliases, normalize } from './services/names.ts'
import { parseSearchTag, type SearchTag } from './services/search-tags.ts'

const archive = new InternetArchiveService()
const hiddenTagStorage = 'r-shop-hidden-addon-tags-v1'
const noExtensions:string[] = []
const systemForTag = (tag:string | undefined) => tag ? systems.find(system =>
  normalize(system) === normalize(tag) || aliases[system].includes(normalize(tag))) : undefined
const getSettings = (): Settings => {
  if (window.cartridge) return defaults
  try { return {...defaults,...JSON.parse(localStorage.getItem('cartridge-preferences') ?? '{}')} }
  catch { return defaults }
}

export default function App() {
  const [settings,setSettings] = useState(getSettings)
  const [audioDraft,setAudioDraft] = useState<AudioSettings>()
  const [view,setView] = useState<'home'|'archive'|'addons'>('home')
  const [archiveMode,setArchiveMode] = useState<'files'|'games'>('files')
  const [archiveItem,setArchiveItem] = useState<ArchiveItem>()
  const [filesLoading,setFilesLoading] = useState(false)
  const [addonSettings,setAddonSettings] = useState(readAddons)
  const [intro,setIntro] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [personalTags,setPersonalTags] = useState(readPersonalTags)
  const [hiddenTags,setHiddenTags] = useState(() => readSearchTags(hiddenTagStorage,512))
  const tagMap = useMemo(() => {
    const imported = activeSearchTags(addonSettings).map(parseSearchTag).filter(entry => !hiddenTags.includes(entry.name.toLowerCase()))
    const ownTags = new Map(personalTags.map(entry => [entry.name.toLowerCase(),entry]))
    const combined = new Map(ownTags)
    for (const entry of imported) {
      const key = entry.name.toLowerCase()
      const previous = combined.get(key)
      const own = ownTags.get(key)
      if (own?.extensions?.length || own?.query) continue
      if (!previous || entry.extensions?.length || entry.query || (!previous.extensions?.length && !previous.query))
        combined.set(key,entry)
    }
    return combined
  }, [addonSettings,hiddenTags,personalTags])
  const tags = [...tagMap.values()].map(entry => entry.name)
  const [tag,setTag] = useState<string>()
  const selectedTag = tag ? tagMap.get(tag.toLowerCase()) : undefined
  const [query,setQuery] = useState('')
  const [page,setPage] = useState(1)
  const [result,setResult] = useState<ArchiveResult>()
  const [loading,setLoading] = useState(false)
  const [searchError,setSearchError] = useState('')
  const [retry,setRetry] = useState(0)
  const [panel,setPanel] = useState<'settings'|'downloads'|'game'>()
  const [game,setGame] = useState<Game>()
  const [preview,setPreview] = useState<Game>()
  const [dual,setDual] = useState(Boolean(window.cartridgeSecondDisplay))
  const [jobs,setJobs] = useState<DownloadJob[]>([])
  const search = useRef<HTMLInputElement>(null)
  const isArchive = view === 'archive' || (view === 'home' && (query.trim().length > 0 || !!tag))
  const gameSearch = isArchive && archiveMode === 'games'
  const directLink = /^https:\/\//i.test(query.trim())
  const activeTag = selectedTag?.name
  const extensions = selectedTag?.extensions ?? noExtensions
  const system = !extensions.length ? systemForTag(activeTag) : undefined
  const tagTerm = selectedTag?.query ?? (extensions.length ? undefined : activeTag)
  const fileQuery = directLink ? query : [tagTerm,query].filter(Boolean).join(' ')
  const gameQuery = directLink ? query : [system ? undefined : tagTerm,query].filter(Boolean).join(' ')
  const hasSearchSources = addonSettings.archiveEnabled || addonSettings.installed.some(entry => entry.enabled)
  const close = useCallback(() => setPanel(undefined), [])
  const finishIntro = useCallback(() => setIntro(false), [])
  const back = useCallback(() => {
    if (intro) finishIntro()
    else if (panel) close()
    else if (isArchive && archiveMode === 'files' && archiveItem) setArchiveItem(undefined)
    else if (query) {setQuery('');setPage(1)}
    else if (tag) {setTag(undefined);setPage(1)}
    else if (view !== 'home') {setView('home');setPage(1)}
  }, [intro,finishIntro,panel,isArchive,archiveMode,archiveItem,query,tag,view,close])
  const menu = useCallback(() => {
    if (intro) finishIntro()
    else setPanel(current => current === 'settings' ? undefined : 'settings')
  }, [intro,finishIntro])
  useController(back, menu)
  const highlight = useCallback((entry:Game) => setPreview(entry), [])
  useEffect(() => {
    const display = (event:Event) => setDual((event as CustomEvent<boolean>).detail)
    window.addEventListener('cartridge-display',display)
    if (window.cartridgeSecondDisplay !== undefined) setDual(window.cartridgeSecondDisplay)
    return () => window.removeEventListener('cartridge-display',display)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.dual = String(dual)
    const job = [...jobs].reverse().find(entry => ['caching','downloading','extracting'].includes(entry.status))
    setSecondDisplay({game:panel === 'game' ? game : gameSearch && panel !== 'downloads' ? preview : undefined,
      job:panel === 'downloads' ? job ?? jobs.at(-1) : undefined, theme:settings.theme})
  }, [preview,game,jobs,panel,settings.theme,dual,gameSearch])
  useAudio(audioDraft ?? settings,jobs.filter(job => job.status === 'complete').length,intro)
  useEffect(() => {
    const desktop = window.cartridge
    if (!desktop) return
    let active = true
    const merge = (current:DownloadJob[], job:DownloadJob) => {
      const index = current.findIndex(entry => entry.id === job.id)
      return index < 0 ? [...current,job] : current.map(entry => entry.id === job.id ? job : entry)
    }
    const unsubscribe = desktop.onJob(job => setJobs(current => merge(current,job)))
    void desktop.getSettings().then(value => {if (active) setSettings(value)}).catch(() => {})
    void desktop.listJobs().then(value => {if (active) setJobs(current => current.reduce(merge,value))}).catch(() => {})
    return () => {active = false; unsubscribe()}
  }, [])
  useEffect(() => {document.documentElement.dataset.theme = settings.theme}, [settings.theme])
  useEffect(() => {
    if (!gameSearch) return
    const controller = new AbortController()
    setLoading(true)
    setResult(undefined)
    setSearchError('')
    const timer = setTimeout(() => {
      const input = {query:gameQuery,system,page,general:addonSettings.archiveEnabled,collections:activeCollections(addonSettings)}
      const progress = (value:ArchiveResult) => {if (!controller.signal.aborted) setResult(value)}
      const request = window.cartridge ? window.cartridge.search(input,progress) : archive.search(input,controller.signal,progress)
      void request.then(value => {if (!controller.signal.aborted) setResult(value)}).catch(() => {
        if (!controller.signal.aborted) setSearchError('The Internet Archive listing could not be loaded.')
      }).finally(() => {if (!controller.signal.aborted) setLoading(false)})
    }, 160)
    return () => {clearTimeout(timer);controller.abort()}
  }, [gameSearch,gameQuery,extensions,system,page,retry,addonSettings])
  const save = async (value:Settings, key?:string) => {
    if (window.cartridge) setSettings(await window.cartridge.saveSettings(value,key))
    else {localStorage.setItem('cartridge-preferences',JSON.stringify(value));setSettings(value)}
  }
  const open = (selected:Game) => {setGame(selected);setPreview(selected);setPanel('game')}
  const navigate = (target: typeof view, selected?:string) => {
    setView(target);setQuery('');setTag(selected);setPage(1);setPreview(undefined)
    setArchiveItem(undefined)
    setArchiveMode(selected && !tagMap.get(selected.toLowerCase())?.extensions?.length && systemForTag(selected) ? 'games' : 'files')
    window.scrollTo({top:0})
  }
  const changeQuery = (value:string) => {
    if (view === 'addons') setView('archive')
    setArchiveItem(undefined)
    setQuery(value);setPage(1)
  }
  const saveAddons = (value:AddonSettings) => {writeAddons(value);setAddonSettings(value)}
  const restoreTags = (tags:(string | SearchTag)[]) => {
    const keys = new Set(tags.map(tag => parseSearchTag(tag).name.toLowerCase()))
    const next = hiddenTags.filter(key => !keys.has(key))
    localStorage.setItem(hiddenTagStorage,JSON.stringify(next));setHiddenTags(next)
  }
  const saveTags = (value:SearchTag[]) => {localStorage.setItem(searchTagStorage,JSON.stringify(value));setPersonalTags(value)}
  const removeTag = (name:string) => {
    const key = name.toLowerCase()
    saveTags(personalTags.filter(entry => entry.name.toLowerCase() !== key))
    if (activeSearchTags(addonSettings).some(entry => parseSearchTag(entry).name.toLowerCase() === key) && !hiddenTags.includes(key)) {
      const updated = [...hiddenTags,key]
      localStorage.setItem(hiddenTagStorage,JSON.stringify(updated))
      setHiddenTags(updated)
    }
  }
  const activeJobs = jobs.filter(isActiveJob).length
  return <>
    {intro && <StartupIntro close={finishIntro}/>}
    <div inert={intro}>
    <header className="top">
      <div className="top-wrap shell">
        <Brand onClick={() => navigate('home')}/>
        <div className="search">
          <Search aria-hidden />
          <input id="global-search" ref={search} placeholder={gameSearch ? 'Search games or paste an Archive link' : 'Search or paste an Archive link'}
            aria-label="Search Internet Archive" value={query} onChange={event => changeQuery(event.target.value)}/>
          {isArchive && (gameSearch ? loading : filesLoading) && <span className="search-progress" role="status" aria-label="Searching Archive file lists"><span/></span>}
          {query ? <button className="search-clear" aria-label="Clear search"
            onClick={() => {changeQuery('');search.current?.focus()}}><X aria-hidden /></button> : <kbd>/</kbd>}
        </div>
        <div className="top-actions">
          {isAndroid() && dual && <span className="dual-badge" role="status" aria-label="Second screen active"><MonitorUp aria-hidden /></span>}
          <button className="icon-button theme-button" aria-label={'Switch to ' + (settings.theme === 'dark' ? 'light' : 'dark') + ' mode'}
            onClick={() => {void save({...settings,theme:settings.theme === 'dark' ? 'light' : 'dark'}).catch(() => setPanel('settings'))}}>
            {settings.theme === 'dark' ? <Sun aria-hidden /> : <Moon aria-hidden />}
          </button>
          <button className="icon-button download-button" aria-label="Downloads" onClick={() => setPanel('downloads')}>
            <ArrowDownToLine aria-hidden />
            {activeJobs > 0 && <span className="download-count">{activeJobs}</span>}
          </button>
          <button className="soft-button settings-button" onClick={() => setPanel('settings')}
            aria-label={settings.keySaved ? 'Settings, TorBox key saved' : 'Settings, TorBox key needed'}>
            <Settings2 aria-hidden /><span className="settings-label">Settings</span>
            <span className={'status-dot' + (settings.keySaved ? ' ready' : '')} aria-hidden/>
          </button>
        </div>
      </div>
    </header>

    <main className="shell storefront">
      <div className="navigation">
        <nav className="tabs" aria-label="Storefront">
          <button aria-current={!isArchive && view === 'home' ? 'page' : undefined} onClick={() => navigate('home')}><House aria-hidden />Home</button>
          <button aria-current={isArchive ? 'page' : undefined} onClick={() => navigate('archive')}><Archive aria-hidden />Archive</button>
          <button aria-current={view === 'addons' ? 'page' : undefined} onClick={() => navigate('addons')}><PackagePlus aria-hidden />Add-ons</button>
        </nav>
        {isArchive && <div className="filters" role="group" aria-label="Archive search mode">
          <button aria-pressed={archiveMode === 'files'} onClick={() => {setArchiveMode('files');setPage(1)}}>Files</button>
          {!extensions.length && <button aria-pressed={archiveMode === 'games'} onClick={() => {setArchiveMode('games');setArchiveItem(undefined);setPage(1)}}>Games</button>}
        </div>}
        {isArchive && tags.length > 0 && <div className="filters" role="group" aria-label="Filter by search tag">
          <button aria-pressed={!tag} onClick={() => {setTag(undefined);setArchiveItem(undefined);setPage(1)}}>All results</button>
          {tags.map(entry => <button aria-pressed={tag === entry} key={entry}
            onClick={() => {
              const next = tag === entry ? undefined : entry
              if (next && tagMap.get(next.toLowerCase())?.extensions?.length) setArchiveMode('files')
              setTag(next);setArchiveItem(undefined);setPage(1)
            }}>{entry}</button>)}
        </div>}
      </div>

      {view === 'home' && !isArchive && <Home browse={selected => navigate('archive',selected)} tags={tags}
        personalCount={personalTags.length} addTag={name => saveTags([...personalTags,name])} removeTag={removeTag}
        downloads={() => setPanel('downloads')} jobs={jobs}/>}
      {view === 'addons' && <Addons settings={addonSettings} save={saveAddons} restoreTags={restoreTags}/>}

      {isArchive && !gameSearch && <ArchiveFiles key={JSON.stringify([fileQuery.trim(),extensions])} query={fileQuery}
        extensions={extensions} tagName={activeTag} enabled={addonSettings.archiveEnabled}
        item={archiveItem} selectItem={setArchiveItem}
        progress={setFilesLoading} hasFolder={!!settings.directory || settings.askDownloadFolder === true}
        configure={() => setPanel('settings')} queued={() => setPanel('downloads')}/>}
      {gameSearch && <section className="results">
        <header className="results-heading">
          <div>
            {(query.trim() || system) && <p className="eyebrow">Internet Archive</p>}
            <h1 className="view-title">{query.trim() ? '“' + query.trim() + '”' : activeTag ?? 'Internet Archive'}</h1>
          </div>
          {!loading && !!result?.games.length && <p className="results-count">
            Games {(page-1)*result.pageSize+1}–{(page-1)*result.pageSize+result.games.length}
          </p>}
        </header>
        <section className="result-group" aria-label="Internet Archive results">
          {loading && !result?.games.length && <p className="feedback"><LoaderCircle className="spin" aria-hidden />Searching the Archive…</p>}
          {searchError && <div className="feedback" role="alert">
            <p className="error">{searchError}</p>
            <button className="soft-button" onClick={() => setRetry(value => value + 1)}>Try again</button>
          </div>}
          {result && <>
            {result.games.length > 0 ? <div className="results-grid">
              {result.games.map(entry => <GameCard key={entry.id} game={entry} open={open} preview={highlight}
                artworkEnabled={addonSettings.artworkEnabled !== false}/>)}
            </div> : !loading && (hasSearchSources
              ? <p className="feedback">{query.trim() ? 'No matching games found.' : 'No supported games found.'}</p>
              : <div className="feedback">Enable a source to search by game title.
                  <button className="soft-button" onClick={() => navigate('addons')}>Open Add-ons</button>
                </div>)}
            {!loading && result.unavailable > 0 && <p className="results-count">{result.unavailable} item listings could not be opened</p>}
          </>}
          {!loading && (page > 1 || result?.hasNext) && <div className="pagination" aria-label="Game pages">
            <button className="soft-button" disabled={page === 1} onClick={() => {setPage(value => value-1);window.scrollTo({top:0})}}><ArrowLeft aria-hidden />Previous</button>
            <span>Page {page}</span>
            <button className="soft-button" disabled={!result?.hasNext || !!searchError}
              onClick={() => {setPage(value => value+1);window.scrollTo({top:0})}}>Next <ArrowRight aria-hidden /></button>
          </div>}
        </section>
      </section>}
    </main>
    {panel === 'game' && game && <GameDetail key={game.id} game={game} settings={settings} close={close}
      artworkEnabled={addonSettings.artworkEnabled !== false}
      configure={() => setPanel('settings')} queued={() => setPanel('downloads')}/>}
    {panel === 'settings' && <Preferences value={settings} close={close} save={save} previewAudio={setAudioDraft}/>}
    {panel === 'downloads' && <Downloads jobs={jobs} close={close} settings={() => setPanel('settings')}/>}
    </div>
  </>
}
