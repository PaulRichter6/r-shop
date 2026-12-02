import { Archive, ArrowDownToLine, ArrowLeft, ArrowRight, House, LibraryBig, MonitorUp, LoaderCircle, Moon, PackagePlus, Search, Settings2, Star, Sun, UserRound, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GameCard } from './components/Storefront.tsx'
import { Downloads, GameDetail } from './components/Panels.tsx'
import { Preferences, type SettingsTab } from './components/Settings.tsx'
import { readDeviceProfile, writeDeviceProfile } from './components/Profile.tsx'
import { ProfileAvatar } from './components/ProfileAvatar.tsx'
import { useController } from './hooks/use-controller.ts'
import { useAudio } from './hooks/use-audio.ts'
import { useAppUpdates } from './hooks/use-app-updates.ts'
import { favoriteForSync, useLibrarySync } from './hooks/use-library-sync.ts'
import { Home, readPersonalTags, readSearchTags, searchTagStorage } from './components/Home.tsx'
import { Addons } from './components/Addons.tsx'
import { ArchiveFiles } from './components/ArchiveFiles.tsx'
import { Favorites, favoritesStorage, Library, libraryCover, LibraryConnection, LibraryDetail, readFavorites, type Favorite } from './components/Library.tsx'
import { StartupIntro } from './components/StartupIntro.tsx'
import { Brand, isActiveJob } from './components/Ui.tsx'
import { isAndroid, setSecondDisplay } from './platform/android.ts'
import { InternetArchiveService } from './services/internet-archive.ts'
import { activeCollections, activeLists, activeSearchTags, archiveSources, readAddons, writeAddons, type AddonSettings } from './services/addons.ts'
import { defaults, romExtensions, systems, type ArchiveFileSearch, type ArchiveItem, type ArchiveResult, type ArchiveSort, type ArchiveSource, type AudioSettings, type AvatarProfile, type DownloadJob, type Game, type LibraryEntry, type LibrarySort, type ProfileAction, type ProfileResult, type Settings } from './types.ts'
import { aliases, normalize } from './services/names.ts'
import { parseSearchTag, type SearchTag } from './services/search-tags.ts'

const archive = new InternetArchiveService(undefined,true)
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
  const updates = useAppUpdates()
  const [settings,setSettings] = useState(getSettings)
  const [settingsReady,setSettingsReady] = useState(()=>!window.cartridge)
  const [audioDraft,setAudioDraft] = useState<AudioSettings>()
  const [view,setView] = useState<'home'|'archive'|'addons'|'library'|'favorites'>('home')
  const [address,setAddress] = useState('')
  const [settingsTab,setSettingsTab] = useState<SettingsTab>('sources')
  const [fromSettings,setFromSettings] = useState(false)
  const [deviceProfile,setDeviceProfile] = useState(readDeviceProfile)
  const [account,setAccount] = useState<ProfileResult|null>(null)
  const profile = account?.profile ?? deviceProfile
  const [accountLoading,setAccountLoading] = useState(false)
  const [accountError,setAccountError] = useState('')
  const [libraryEntry,setLibraryEntry] = useState<LibraryEntry>()
  const [libraryRevision,setLibraryRevision] = useState(0)
  const [favorites,setFavorites] = useState(readFavorites)
  const [archiveMode,setArchiveMode] = useState<'files'|'games'>('files')
  const [archiveItem,setArchiveItem] = useState<ArchiveItem>()
  const [filesLoading,setFilesLoading] = useState(false)
  const [addonSettings,setAddonSettings] = useState(readAddons)
  const [intro,setIntro] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [personalTags,setPersonalTags] = useState(readPersonalTags)
  const sync = useLibrarySync({address,username:account?.username,apply:data=>{
    const synced = data.favorites.filter((item):item is Favorite=>{
      if (!item || typeof item!=='object') return false
      const entry = item as Favorite
      return typeof entry.key==='string' && typeof entry.title==='string' && !!entry.entry &&
        (entry.kind==='library' ? entry.address===address && /^[a-f0-9]{32}$/.test(entry.entry.id) :
          entry.kind==='item' ? typeof entry.entry.identifier==='string' : entry.kind==='game' && typeof entry.entry.id==='string')
    }).reverse()
    const originals = new Map(favorites.map(entry=>[entry.key,entry]))
    const outside = favorites.filter((entry,index)=>{
      const portable = favoriteForSync(entry,address)
      return !portable || JSON.stringify(portable).length>2048 || (index>=64 && !synced.some(item=>item.key===entry.key))
    })
    const next = [...synced.map(entry=>originals.get(entry.key) ?? entry),...outside.filter(entry=>!synced.some(item=>item.key===entry.key))]
    const tags = data.tags.flatMap(value=>{try {return [parseSearchTag(value)]} catch {return []}})
    localStorage.setItem(favoritesStorage,JSON.stringify(next));setFavorites(next)
    localStorage.setItem(searchTagStorage,JSON.stringify(tags));setPersonalTags(tags)
  }})
  const [hiddenTags,setHiddenTags] = useState(() => readSearchTags(hiddenTagStorage,512))
  const tagMap = useMemo(() => {
    const imported = activeSearchTags(addonSettings).map(parseSearchTag).filter(entry => !hiddenTags.includes(entry.name.toLowerCase()))
    const ownTags = new Map(personalTags.map(entry => [entry.name.toLowerCase(),entry]))
    const combined = new Map(ownTags)
    for (const entry of imported) {
      const key = entry.name.toLowerCase()
      const previous = combined.get(key)
      const own = ownTags.get(key)
      if (own?.extensions?.length || own?.query || own?.system || own?.librarySystem || own?.libraryKind) continue
      if (!previous || entry.extensions?.length || entry.query || entry.system || entry.librarySystem || entry.libraryKind ||
          (!previous.extensions?.length && !previous.query && !previous.system && !previous.librarySystem && !previous.libraryKind))
        combined.set(key,entry)
    }
    return combined
  }, [addonSettings,hiddenTags,personalTags])
  const tags = [...tagMap.values()].map(entry => entry.name)
  const [tag,setTag] = useState<string>()
  const [listKey,setListKey] = useState('')
  const [browseSource,setBrowseSource] = useState<ArchiveSource>()
  const [sortOverride,setSortOverride] = useState<ArchiveSort>()
  const quickLists = useMemo(() => activeLists(addonSettings),[addonSettings])
  const quickList = quickLists.find(entry => entry.key === listKey)
  const libraryList = quickList?.mode === 'library' ? quickList : undefined
  const favoritesList = quickList?.mode === 'favorites' ? quickList : undefined
  const archiveLists = quickLists.filter(({mode})=>mode==='files' || mode==='games')
  const localLists = quickLists.filter(({mode})=>mode==='library' || mode==='favorites')
  const selectedTag = tag ? tagMap.get(tag.toLowerCase()) : undefined
  const [query,setQuery] = useState('')
  const [page,setPage] = useState(1)
  const [result,setResult] = useState<ArchiveResult>()
  const [loading,setLoading] = useState(false)
  const [searchError,setSearchError] = useState('')
  const [retry,setRetry] = useState(0)
  const [panel,setPanel] = useState<'settings'|'downloads'|'game'|'library'|'connection'>()
  const [game,setGame] = useState<Game>()
  const [preview,setPreview] = useState<Game>()
  const [dual,setDual] = useState(Boolean(window.cartridgeSecondDisplay))
  const [jobs,setJobs] = useState<DownloadJob[]>([])
  const search = useRef<HTMLInputElement>(null)
  const isArchive = addonSettings.archiveEnabled && (view === 'archive' || (view === 'home' && (query.trim().length > 0 || !!tag)))
  const isLibrary = view === 'library'
  const directLink = /^https:\/\//i.test(query.trim())
  const activeTag = selectedTag?.name
  const tagSystem = selectedTag?.system ?? (!selectedTag?.extensions?.length ? systemForTag(activeTag) : undefined)
  const system = tagSystem ?? quickList?.system
  const tagExtensions = selectedTag?.extensions ?? noExtensions
  const extensions = useMemo(() => quickList?.extensions && tagExtensions.length
    ? quickList.extensions.filter(value => tagExtensions.includes(value)) : quickList?.extensions ?? tagExtensions,[quickList,tagExtensions])
  const incompatible = !!quickList?.extensions && !!tagExtensions.length && !extensions.length
  const fileExtensions = extensions.length ? extensions : system ? romExtensions[system] : noExtensions
  const tagTerm = selectedTag?.query ?? (tagExtensions.length || tagSystem || selectedTag?.librarySystem || selectedTag?.libraryKind ? undefined : activeTag)
  const archiveQuery = directLink ? query : [quickList?.query,tagTerm,query].filter(Boolean).join(' ')
  const librarySystem = selectedTag?.librarySystem ?? selectedTag?.system ?? systemForTag(activeTag) ?? libraryList?.librarySystem
  const libraryKind = selectedTag?.libraryKind ?? libraryList?.libraryKind
  const libraryQuery = [libraryList?.query,!librarySystem && !tagExtensions.length ? tagTerm : selectedTag?.query,query].filter(Boolean).join(' ')
  const archiveTags = [...tagMap.values()].filter(entry=>entry.extensions?.length || entry.system || entry.query || !entry.libraryKind && !entry.librarySystem)
    .map(entry=>entry.name)
  const collections = useMemo(() => activeCollections(addonSettings),[addonSettings])
  const scopedCollections = quickList?.collections ?? collections
  const source = quickList?.source ?? (addonSettings.archiveBrowseEnabled !== false ? browseSource : undefined)
  const hasGameSources = scopedCollections.length > 0 && !source
  const gameSearch = isArchive && archiveMode === 'games' && hasGameSources
  const sort = sortOverride ?? (archiveQuery.trim() ? 'relevance' : quickList?.sort) ?? (gameSearch ? 'relevance' : 'popular')
  const fileOptions = useMemo<ArchiveFileSearch>(() => ({source,onlyItems:!!quickList?.items,sort}),[source,quickList,sort])
  const close = useCallback(() => setPanel(panel==='connection' && fromSettings ? 'settings' : undefined), [panel,fromSettings])
  const finishIntro = useCallback(() => setIntro(false), [])
  const back = useCallback(() => {
    if (intro) finishIntro()
    else if (panel) close()
    else if (isArchive && archiveMode === 'files' && archiveItem) setArchiveItem(undefined)
    else if (query) {setQuery('');setPage(1)}
    else if (tag) {setTag(undefined);setPage(1)}
    else if (listKey || browseSource) {setListKey('');setBrowseSource(undefined);setArchiveMode('files');setSortOverride(undefined);setPage(1)}
    else if (view !== 'home') {setView('home');setPage(1)}
  }, [intro,finishIntro,panel,isArchive,archiveMode,archiveItem,query,tag,view,close,listKey,browseSource])
  const menu = useCallback(() => {
    if (intro) finishIntro()
    else setPanel(current => current === 'settings' ? undefined : 'settings')
  }, [intro,finishIntro])
  useController(back, menu)
  const highlight = useCallback((entry:Game) => setPreview(entry), [])
  const highlightLibrary = useCallback((entry:LibraryEntry) =>
    setPreview({id:entry.id,title:entry.title,description:entry.name,genre:entry.system,
      artwork:libraryCover(entry,true,libraryRevision),openArchiveCover:true}),[libraryRevision])
  useEffect(() => {
    const display = (event:Event) => setDual((event as CustomEvent<boolean>).detail)
    window.addEventListener('cartridge-display',display)
    if (window.cartridgeSecondDisplay !== undefined) setDual(window.cartridgeSecondDisplay)
    return () => window.removeEventListener('cartridge-display',display)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.dual = String(dual)
    const job = [...jobs].reverse().find(entry => ['caching','downloading','extracting'].includes(entry.status))
    setSecondDisplay({game:panel === 'game' ? game : (gameSearch || isLibrary) && panel !== 'downloads' ? preview : undefined,
      job:panel === 'downloads' ? job ?? jobs.at(-1) : undefined, theme:settings.theme,
      avatar:settings.dualAvatar ? profile ?? undefined : undefined})
  }, [preview,game,jobs,panel,settings.theme,settings.dualAvatar,profile,dual,gameSearch,isLibrary])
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
      .finally(()=>{if(active) setSettingsReady(true)})
    void desktop.libraryAddress?.().then(value => {
      if (active) {
        setAddress(value)
        if (value) setView(current => current === 'home' ? 'library' : current)
      }
    }).catch(() => {})
    void desktop.listJobs().then(value => {if (active) setJobs(current => current.reduce(merge,value))}).catch(() => {})
    return () => {active = false; unsubscribe()}
  }, [])
  useEffect(() => {document.documentElement.dataset.theme = settings.theme}, [settings.theme])
  useEffect(()=>{
    setAccount(null);setAccountError('');setAccountLoading(false)
    if (!address || !window.cartridge?.libraryProfile) return
    let active = true
    setAccountLoading(true)
    void window.cartridge.libraryProfile(address,{action:'get'}).then(result=>{
      if (active) setAccount(result)
    }).catch(error=>{
      if (active) setAccountError(error instanceof Error ? error.message : 'Could not load your library profile.')
    }).finally(()=>{if(active) setAccountLoading(false)})
    return ()=>{active=false}
  },[address])
  useEffect(() => {
    if (!gameSearch || incompatible) return
    const controller = new AbortController()
    setLoading(true)
    setResult(undefined)
    setSearchError('')
    const timer = setTimeout(() => {
      const input = {query:archiveQuery,system,page,general:false,collections:scopedCollections,extensions,sort}
      const progress = (value:ArchiveResult) => {if (!controller.signal.aborted) setResult(value)}
      const request = window.cartridge ? window.cartridge.search(input,progress,isAndroid() ? controller.signal : undefined) :
        archive.search(input,controller.signal,progress)
      void request.then(value => {if (!controller.signal.aborted) setResult(value)}).catch(error => {
        if (!controller.signal.aborted) setSearchError(error instanceof Error ? error.message : 'The Internet Archive listing could not be loaded.')
      }).finally(() => {if (!controller.signal.aborted) setLoading(false)})
    }, archiveQuery.trim() ? 120 : 0)
    return () => {clearTimeout(timer);controller.abort()}
  }, [gameSearch,archiveQuery,extensions,system,page,retry,scopedCollections,sort,incompatible])
  const settingsWrites = useRef(Promise.resolve())
  const save = (value:Settings,key?:string) => {
    const operation = settingsWrites.current.catch(()=>{}).then(async ()=>{
      if (window.cartridge) setSettings(await window.cartridge.saveSettings(value,key))
      else {localStorage.setItem('cartridge-preferences',JSON.stringify(value));setSettings(value)}
    })
    settingsWrites.current=operation
    return operation
  }
  const openSettings = (tab:SettingsTab) => {setSettingsTab(tab);setPanel('settings')}
  const editConnection = (fromPreferences:boolean) => {setFromSettings(fromPreferences);setPanel('connection')}
  const updateAccount = async (request:ProfileAction) => {
    const api = window.cartridge?.libraryProfile
    if (!address || !api) throw new Error('Connect a library server first.')
    const result = await api(address,request)
    if (request.action==='update' && !result.profile) throw new Error('Your session expired. Sign out and sign in again.')
    setAccount(result);setAccountError('')
    return result
  }
  const saveProfile = async (updated:AvatarProfile) => {
    if (account?.profile) await updateAccount({action:'update',profile:updated})
    else {writeDeviceProfile(updated);setDeviceProfile(updated)}
  }
  const open = (selected:Game) => {setGame(selected);setPreview(selected);setPanel('game')}
  const openLibrary = (entry:LibraryEntry) => {setLibraryEntry(entry);highlightLibrary(entry);setPanel('library')}
  const navigate = (target: typeof view, selected?:string) => {
    setView(target);setQuery('');setTag(selected);setPage(1);setPreview(undefined)
    setArchiveItem(undefined)
    setListKey('');setBrowseSource(undefined);setSortOverride(undefined)
    const definition = selected ? tagMap.get(selected.toLowerCase()) : undefined
    setArchiveMode(collections.length && (definition?.system || (!definition?.extensions?.length && systemForTag(selected))) ? 'games' : 'files')
    window.scrollTo({top:0})
  }
  const changeQuery = (value:string) => {
    if (/^https:\/\/archive\.org\//i.test(value.trim()) && addonSettings.archiveEnabled) {
      setView('archive');setArchiveMode('files');setListKey('');setBrowseSource(undefined);setSortOverride(undefined)
    } else if ((view === 'home' || view === 'addons' || view === 'favorites' && !favoritesList) && value.trim()) {
      setView(address || !addonSettings.archiveEnabled ? 'library' : 'archive')
    }
    setArchiveItem(undefined)
    setQuery(value);setPage(1)
  }
  const switchSource = (target:'library'|'archive') => {
    setView(target);setPage(1);setArchiveItem(undefined);setPreview(undefined)
    setListKey('');setBrowseSource(undefined);setSortOverride(undefined)
    if (target === 'archive') setArchiveMode('files')
    if (target === 'library' && directLink) setQuery('')
    window.scrollTo({top:0})
  }
  const saveAddons = (value:AddonSettings) => {
    writeAddons(value);setAddonSettings(value)
    if (!value.archiveEnabled && view === 'archive') navigate('library')
  }
  const pickList = (key:string, builtIn?:ArchiveSource) => {
    const list = quickLists.find(entry => entry.key === key)
    setListKey(key);setBrowseSource(builtIn);setArchiveMode(list?.mode === 'games' ? 'games' : 'files');setSortOverride(undefined)
    setTag(undefined);setPage(1);setArchiveItem(undefined);setPreview(undefined)
    setQuery('')
  }
  const openAddonList = (key:string) => {
    const list=quickLists.find(entry=>entry.key===key)
    setView(list?.mode === 'library' ? 'library' : list?.mode === 'favorites' ? 'favorites' : 'archive')
    pickList(key);window.scrollTo({top:0})
  }
  const openTag = (selected?:string) => {
    const definition = selected ? tagMap.get(selected.toLowerCase()) : undefined
    navigate(address || !addonSettings.archiveEnabled || !!definition?.libraryKind && !definition.extensions?.length
      ? 'library' : 'archive',selected)
  }
  const saveFavorite = (favorite:Favorite, remove = false) => {
    const previous = favorites.find(entry => entry.key === favorite.key)
    const next = previous || remove ? favorites.filter(entry => entry.key !== favorite.key) : [favorite,...favorites]
    localStorage.setItem(favoritesStorage,JSON.stringify(next));setFavorites(next)
    const portable=favoriteForSync(favorite,address)
    if (portable) sync.enqueue([{collection:'favorites',remove:previous || remove ? [favorite.key] : [],
      put:previous || remove ? [] : [portable]}])
  }
  const itemFavorite = (entry:ArchiveItem):Favorite => ({kind:'item',key:'item:'+entry.identifier,title:entry.title,entry})
  const gameFavorite = (entry:Game):Favorite => ({kind:'game',key:'game:'+entry.id,title:entry.title,entry})
  const libraryFavorite = (entry:LibraryEntry):Favorite => ({kind:'library',key:'library:'+address+':'+entry.id,title:entry.title,entry,address})
  const isFavorite = (entry:Favorite) => favorites.some(favorite => favorite.key === entry.key)
  const openFavorite = (entry:Favorite) => {
    if (entry.kind === 'library') {
      if (address === entry.address) openLibrary(entry.entry)
      else editConnection(false)
    } else if (!addonSettings.archiveEnabled) openSettings('sources')
    else if (entry.kind === 'game') open(entry.entry)
    else {navigate('archive');setArchiveItem(entry.entry)}
  }
  const restoreTags = (tags:(string | SearchTag)[]) => {
    const keys = new Set(tags.map(tag => parseSearchTag(tag).name.toLowerCase()))
    const next = hiddenTags.filter(key => !keys.has(key))
    localStorage.setItem(hiddenTagStorage,JSON.stringify(next));setHiddenTags(next)
  }
  const saveTags = (value:SearchTag[]) => {
    localStorage.setItem(searchTagStorage,JSON.stringify(value));setPersonalTags(value)
    const key=(tag:SearchTag)=>tag.name.toLowerCase()
    const previous=new Map(personalTags.map(tag=>[key(tag),JSON.stringify(tag)]))
    const next=new Set(value.map(key))
    sync.enqueue([{collection:'tags',remove:[...previous.keys()].filter(name=>!next.has(name)),
      put:value.filter(tag=>previous.get(key(tag))!==JSON.stringify(tag))}])
  }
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
          <input id="global-search" ref={search} placeholder={isLibrary || !addonSettings.archiveEnabled ? 'Search your library' : 'Search or paste an Archive link'}
            aria-label="Search library and Archive" value={query} onChange={event => changeQuery(event.target.value)}/>
          {isArchive && !incompatible && (gameSearch ? loading : filesLoading) && <span className="search-progress" role="status" aria-label="Searching Archive file lists"><span/></span>}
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
          <button className="soft-button settings-button" onClick={() => openSettings('sources')}
            aria-label={settings.keySaved ? 'Settings, TorBox key saved' : 'Settings, TorBox key needed'}>
            <Settings2 aria-hidden /><span className="settings-label">Settings</span>
            <span className={'status-dot' + (settings.keySaved ? ' ready' : '')} aria-hidden/>
          </button>
          <button className="icon-button profile-button" aria-label={profile ? 'Profile, '+profile.name : 'Profile'}
            onClick={()=>openSettings('profile')}>{profile ? <ProfileAvatar value={profile}/> : <UserRound aria-hidden/>}</button>
        </div>
      </div>
    </header>

    <main className="shell storefront">
      {updates.status?.available && <div className="update-banner">
        <span>Alpha {updates.status.available} is available</span>
        <button type="button" className="soft-button" onClick={()=>openSettings('sources')}>View update</button>
      </div>}
      <div className="navigation" data-archive={isArchive || undefined}>
        <nav className="tabs" aria-label="Storefront">
          <button aria-current={!isArchive && view === 'home' ? 'page' : undefined} onClick={() => navigate('home')}><House aria-hidden />Home</button>
          <button aria-current={isLibrary ? 'page' : undefined} onClick={() => switchSource('library')}><LibraryBig aria-hidden />Library</button>
          {addonSettings.archiveEnabled && <button aria-current={isArchive ? 'page' : undefined} onClick={() => switchSource('archive')}><Archive aria-hidden />Archive</button>}
          <button aria-current={view === 'favorites' ? 'page' : undefined} onClick={() => navigate('favorites')}><Star aria-hidden />Favorites</button>
          <button aria-current={view === 'addons' ? 'page' : undefined} onClick={() => navigate('addons')}><PackagePlus aria-hidden />Add-ons</button>
        </nav>
        {(isLibrary || view==='favorites') && localLists.length>0 && <div className="filters" role="group" aria-label="Library quick lists">
          <button aria-pressed={!libraryList && !favoritesList} onClick={()=>switchSource('library')}>All library files</button>
          {localLists.map(list=><button key={list.key} title={list.pack} aria-pressed={quickList?.key===list.key}
            onClick={()=>openAddonList(list.key)}>{list.name}</button>)}
        </div>}
        {isArchive && <>
          {(addonSettings.archiveBrowseEnabled !== false || archiveLists.length > 0) && <div className="filters" role="group" aria-label="Archive quick lists">
            <button aria-pressed={!quickList && !source} onClick={() => pickList('')}>All sources</button>
            {addonSettings.archiveBrowseEnabled !== false && (Object.entries(archiveSources) as [ArchiveSource,string][]).map(([id,label]) =>
              <button key={id} aria-pressed={!quickList && source === id} onClick={() => pickList('',id)}>{label}</button>)}
            {archiveLists.map(list => <button key={list.key} title={list.pack} aria-pressed={quickList?.key === list.key}
              onClick={() => pickList(list.key)}>{list.name}</button>)}
          </div>}
          <div className="archive-tools">
            <div className="filters" role="group" aria-label="Archive search mode">
              <button aria-pressed={!gameSearch} onClick={() => {setArchiveMode('files');setSortOverride(undefined);setPage(1)}}>Files</button>
              {hasGameSources && <button aria-pressed={gameSearch} onClick={() => {
                setArchiveMode('games');setSortOverride(undefined);setArchiveItem(undefined);setPage(1)
              }}>Games</button>}
            </div>
            {!directLink && <select aria-label="Sort Archive results" value={sort} onChange={event => {
              setSortOverride(event.target.value as ArchiveSort);setPage(1)
            }}>
              <option value="relevance">Relevance</option>
              {!gameSearch && !quickList?.items && <option value="popular">Most downloaded</option>}
              <option value="recent">Newest</option>
              <option value="title">Title A–Z</option>
              {quickList?.items && <option value="listed">List order</option>}
            </select>}
          </div>
        </>}
        {(isArchive ? archiveTags.length>0 : isLibrary && tags.length>0) && <div className="filters" role="group" aria-label="Filter by search tag">
          <button aria-pressed={!tag} onClick={() => {setTag(undefined);setArchiveItem(undefined);setPage(1)}}>All results</button>
          {(isArchive ? archiveTags : tags).map(entry => <button aria-pressed={tag === entry} key={entry}
            onClick={() => {
              const next = tag === entry ? undefined : entry
              const definition = next ? tagMap.get(next.toLowerCase()) : undefined
              if (next && hasGameSources && (definition?.system || (!definition?.extensions?.length && systemForTag(next)))) {
                setArchiveMode('games');setSortOverride(undefined)
              }
              setTag(next);setArchiveItem(undefined);setPage(1)
            }}>{entry}</button>)}
        </div>}
      </div>

      {view === 'home' && !isArchive && <Home browse={openTag} tags={tags}
        personalCount={personalTags.length} addTag={name => saveTags([...personalTags,name])} removeTag={removeTag}
        library={() => navigate('library')} archive={addonSettings.archiveEnabled ? () => navigate('archive') : undefined}
        favorites={() => navigate('favorites')} addons={() => navigate('addons')} downloads={() => setPanel('downloads')} jobs={jobs}/>}
      {view === 'addons' && <Addons settings={addonSettings} save={saveAddons} restoreTags={restoreTags} openList={openAddonList}/>}
      {isLibrary && <Library key={address+'|'+(libraryList?.key ?? '')} address={address}
        artworkEnabled={addonSettings.artworkEnabled !== false}
        query={libraryQuery} initialSystem={librarySystem ?? ''} initialKind={libraryKind}
        initialSort={libraryList?.sort as LibrarySort | undefined} heading={libraryList?.name}
        extensions={tagExtensions.length ? tagExtensions : libraryList?.extensions ?? noExtensions} revision={libraryRevision}
        configure={() => editConnection(false)} configureStorage={()=>openSettings('downloads')}
        open={openLibrary} preview={dual ? highlightLibrary : undefined}/>}
      {view === 'favorites' && <Favorites key={favoritesList?.key ?? 'favorites'}
        entries={favoritesList ? favorites.filter(entry=>entry.kind!=='item' &&
          normalize(entry.title).includes(normalize([favoritesList.query,query].filter(Boolean).join(' ')))) : favorites}
        heading={favoritesList?.name} initialSort={favoritesList?.sort==='title' ? 'title' : undefined}
        open={openFavorite} remove={entry => saveFavorite(entry,true)}/>}

      {isArchive && incompatible && <p className="feedback">This tag and list have no file formats in common.</p>}
      {isArchive && !incompatible && !gameSearch && <ArchiveFiles key={JSON.stringify([archiveQuery.trim(),fileExtensions,listKey,source,sort])} query={archiveQuery}
        extensions={fileExtensions} collections={scopedCollections} options={fileOptions}
        tagName={activeTag ?? quickList?.name ?? (source && archiveSources[source])} enabled={addonSettings.archiveEnabled}
        item={archiveItem} selectItem={setArchiveItem} isFavorite={entry => isFavorite(itemFavorite(entry))}
        toggleFavorite={entry => saveFavorite(itemFavorite(entry))}
        progress={setFilesLoading} hasFolder={!!settings.directory || settings.askDownloadFolder === true}
        configure={() => {setArchiveItem(undefined);openSettings('downloads')}}
        queued={() => {setArchiveItem(undefined);setPanel('downloads')}}/>}
      {gameSearch && !incompatible && <section className="results">
        <header className="results-heading">
          <div>
            {(query.trim() || system) && <p className="eyebrow">Internet Archive</p>}
            <h1 className="view-title">{query.trim() ? '“' + query.trim() + '”' : activeTag ?? quickList?.name ?? 'Archive games'}</h1>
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
              {result.games.map(entry => <GameCard key={entry.id} game={entry} open={open} preview={dual ? highlight : undefined}
                artworkEnabled={addonSettings.artworkEnabled !== false} artworkProvider={addonSettings.artworkProvider}/>)}
            </div> : !loading && (hasGameSources
              ? <div className="feedback"><p>{query.trim() ? 'No matching games in the selected Archive items.' : 'No supported games found in the selected Archive items.'}</p>
                  {address && <button className="soft-button" onClick={()=>switchSource('library')}>Search your library</button>}
                  <button className="soft-button" onClick={() => navigate('addons')}>Check Archive sources</button>
                </div>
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
      artworkEnabled={addonSettings.artworkEnabled !== false} artworkProvider={addonSettings.artworkProvider}
      favorite={isFavorite(gameFavorite(game))} toggleFavorite={() => saveFavorite(gameFavorite(game))}
      configure={() => openSettings('downloads')} queued={() => setPanel('downloads')}/>}
    {panel === 'library' && libraryEntry && <LibraryDetail key={libraryEntry.id} entry={libraryEntry} close={close}
      artworkEnabled={addonSettings.artworkEnabled !== false}
      configure={() => openSettings('downloads')} queued={() => setPanel('downloads')}
      onSaveChange={()=>setLibraryRevision(value=>value+1)}
      revision={libraryRevision} onArtwork={entry => {
        setLibraryEntry(entry);setLibraryRevision(value=>value+1)
        setPreview({id:entry.id,title:entry.title,description:entry.name,genre:entry.system,
          artwork:libraryCover(entry,true,libraryRevision+1),openArchiveCover:true})
      }}
      favorite={isFavorite(libraryFavorite(libraryEntry))} toggle={() => saveFavorite(libraryFavorite(libraryEntry))}/>}
    {panel === 'connection' && <LibraryConnection address={address} close={close} connected={setAddress}/>}
    {panel === 'settings' && settingsReady && <Preferences value={settings} close={close} save={save} previewAudio={setAudioDraft} updates={updates}
      initialTab={settingsTab} address={address} refreshLibrary={()=>setLibraryRevision(value=>value+1)}
      profile={profile} account={account} accountLoading={accountLoading} accountError={accountError}
      sharedFavorites={sync.enabled} syncStatus={sync.status}
      changeSharedFavorites={value=>sync.toggle(value,favorites,personalTags)} syncNow={()=>void sync.run()}
      onAccount={updateAccount} onProfile={saveProfile}
      archiveEnabled={addonSettings.archiveEnabled} toggleArchive={archiveEnabled => saveAddons({...addonSettings,archiveEnabled})}
      connectLibrary={window.cartridge?.connectLibrary ? () => editConnection(true) : undefined}/>}
    {panel === 'downloads' && <Downloads jobs={jobs} close={close} settings={() => openSettings('downloads')}/>}
    </div>
  </>
}
