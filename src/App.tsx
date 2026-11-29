import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, House, MonitorUp, Grid2X2, LoaderCircle, Moon, PackagePlus, Search, Settings2, Sun, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { GameCard } from './components/Storefront.tsx'
import { Downloads, GameDetail, Preferences } from './components/Panels.tsx'
import { useController } from './hooks/use-controller.ts'
import { useAudio } from './hooks/use-audio.ts'
import { Home } from './components/Home.tsx'
import { Addons } from './components/Addons.tsx'
import { ArchiveFiles } from './components/ArchiveFiles.tsx'
import { StartupIntro } from './components/StartupIntro.tsx'
import { Brand, isActiveJob } from './components/Ui.tsx'
import { isAndroid, setSecondDisplay } from './platform/android.ts'
import { InternetArchiveService } from './services/internet-archive.ts'
import { activeCollections, readAddons, writeAddons, type AddonSettings } from './services/addons.ts'
import { defaults, systems, type ArchiveItem, type ArchiveResult, type AudioSettings, type DownloadJob, type Game, type Settings, type System } from './types.ts'

const archive = new InternetArchiveService()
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
  const [system,setSystem] = useState<System>()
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
  const isArchive = view === 'archive' || (view === 'home' && (query.trim().length > 0 || !!system))
  const gameSearch = isArchive && archiveMode === 'games'
  const hasSearchSources = addonSettings.archiveEnabled || addonSettings.installed.some(entry => entry.enabled)
  const close = useCallback(() => setPanel(undefined), [])
  const finishIntro = useCallback(() => setIntro(false), [])
  const back = useCallback(() => {
    if (intro) finishIntro()
    else if (panel) close()
    else if (isArchive && archiveMode === 'files' && archiveItem) setArchiveItem(undefined)
    else if (query) {setQuery('');setPage(1)}
    else if (system) setSystem(undefined)
    else if (view !== 'home') {setView('home');setPage(1)}
  }, [intro,finishIntro,panel,isArchive,archiveMode,archiveItem,query,system,view,close])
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
      const input = {query,system,page,general:addonSettings.archiveEnabled,collections:activeCollections(addonSettings)}
      const progress = (value:ArchiveResult) => {if (!controller.signal.aborted) setResult(value)}
      const request = window.cartridge ? window.cartridge.search(input,progress) : archive.search(input,controller.signal,progress)
      void request.then(value => {if (!controller.signal.aborted) setResult(value)}).catch(() => {
        if (!controller.signal.aborted) setSearchError('The Internet Archive listing could not be loaded.')
      }).finally(() => {if (!controller.signal.aborted) setLoading(false)})
    }, 160)
    return () => {clearTimeout(timer);controller.abort()}
  }, [gameSearch,query,system,page,retry,addonSettings])
  const save = async (value:Settings, key?:string) => {
    if (window.cartridge) setSettings(await window.cartridge.saveSettings(value,key))
    else {localStorage.setItem('cartridge-preferences',JSON.stringify(value));setSettings(value)}
  }
  const open = (selected:Game) => {setGame(selected);setPreview(selected);setPanel('game')}
  const navigate = (target: typeof view, selected?:System) => {
    setView(target);setQuery('');setSystem(selected);setPage(1);setPreview(undefined)
    setArchiveItem(undefined)
    setArchiveMode(selected ? 'games' : 'files')
    window.scrollTo({top:0})
  }
  const changeQuery = (value:string) => {
    if (view === 'addons') setView('archive')
    setArchiveItem(undefined)
    setQuery(value);setPage(1)
  }
  const saveAddons = (value:AddonSettings) => {writeAddons(value);setAddonSettings(value)}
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
          <button aria-pressed={archiveMode === 'files'} onClick={() => {setArchiveMode('files');setSystem(undefined);setPage(1)}}>Files</button>
          <button aria-pressed={archiveMode === 'games'} onClick={() => {setArchiveMode('games');setArchiveItem(undefined);setPage(1)}}>Games</button>
        </div>}
        {gameSearch && <div className="filters" role="group" aria-label="Filter by system">
          <button aria-pressed={!system} onClick={() => {setSystem(undefined);setPage(1)}}><Grid2X2 aria-hidden />All systems</button>
          {systems.map(entry => <button aria-pressed={system === entry} key={entry}
            onClick={() => {setSystem(entry);setPage(1)}}>{entry}</button>)}
        </div>}
      </div>

      {view === 'home' && !isArchive && <Home browse={selected => navigate('archive',selected)}
        downloads={() => setPanel('downloads')} jobs={jobs}/>}
      {view === 'addons' && <Addons settings={addonSettings} save={saveAddons}/>}

      {isArchive && !gameSearch && <ArchiveFiles key={query.trim()} query={query} enabled={addonSettings.archiveEnabled}
        item={archiveItem} selectItem={setArchiveItem}
        progress={setFilesLoading} hasFolder={!!settings.directory} configure={() => setPanel('settings')} queued={() => setPanel('downloads')}/>}
      {gameSearch && <section className="results">
        <header className="results-heading">
          <div>
            {(query.trim() || system) && <p className="eyebrow">Internet Archive</p>}
            <h1 className="view-title">{query.trim() ? '“' + query.trim() + '”' : system ? system + ' games' : 'Internet Archive'}</h1>
          </div>
          {!loading && !!result?.games.length && <p className="results-count">
            {result.games.length} {result.games.length === 1 ? 'result' : 'results'} on this page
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
              {result.games.map(entry => <GameCard key={entry.id} game={entry} open={open} preview={highlight}/>)}
            </div> : !loading && (hasSearchSources
              ? <p className="feedback">{query.trim() ? 'No matching ROM files on this page.' : 'No supported ROM files on this page.'}</p>
              : <div className="feedback">Enable a source to search by game title.
                  <button className="soft-button" onClick={() => navigate('addons')}>Open Add-ons</button>
                </div>)}
            {!loading && result.unavailable > 0 && <p className="results-count">{result.unavailable} item listings could not be opened</p>}
            {!loading && (page > 1 || page * result.pageSize < result.totalItems) && <div className="pagination">
              <button className="soft-button" disabled={page === 1} onClick={() => setPage(value => value-1)}><ArrowLeft aria-hidden />Previous</button>
              <span>Page {page}</span>
              <button className="soft-button" disabled={page * result.pageSize >= result.totalItems}
                onClick={() => setPage(value => value+1)}>Next <ArrowRight aria-hidden /></button>
            </div>}
          </>}
        </section>
      </section>}
    </main>
    {panel === 'game' && game && <GameDetail key={game.id} game={game} settings={settings} close={close}
      configure={() => setPanel('settings')} queued={() => setPanel('downloads')}/>}
    {panel === 'settings' && <Preferences value={settings} close={close} save={save} previewAudio={setAudioDraft}/>}
    {panel === 'downloads' && <Downloads jobs={jobs} close={close} settings={() => setPanel('settings')}/>}
    </div>
  </>
}
