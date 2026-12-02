import { InternetArchiveService } from '../services/internet-archive.ts'
import { LibretroArtwork } from '../services/libretro.ts'
import { SteamGridArtwork, withDeviceArtwork } from '../services/steamgriddb.ts'
import { normalize } from '../services/names.ts'
import type { LibraryArtworkProvider } from '../types.ts'
import { TorboxService, TorboxTransportError, selectTorrentFile } from '../services/torbox.ts'
import { defaults, folders, romExtensions, type AvatarProfile, type DesktopApi, type DownloadJob, type Game, type LibraryArtworkResult, type LibraryCatalog, type LibraryEntry, type Settings, type System } from '../types.ts'

declare global {
  interface Window {
    CartridgeNative?: {
      call(id: string, operation: string, data: string): void
      preview(data: string): void
      cancelArchive?(id:string):void
    }
    cartridgeNativeReply?: (id:string, error:string | null, output:unknown) => void
    cartridgePreview?: PreviewState
    cartridgeSecondDisplay?: boolean
  }
}
export interface PreviewState {
  game?: Pick<Game,'title'|'system'|'genre'|'description'|'artwork'|'openArchiveCover'|'year'>
  job?: DownloadJob
  theme?: Settings['theme']
  avatar?:AvatarProfile
}
type Listener = (job: DownloadJob) => void
type DownloadSource = {identifier:string; path:string; system?:System; extract?:boolean; destination?:string;
  library?:{address:string;entry:LibraryEntry}}
const queueKey = 'r-shop-download-queue-v1'

export const isAndroid = () => Boolean(window.CartridgeNative)
export const secondDisplayPage = () => new URLSearchParams(location.search).get('display') === 'preview'
const ticketId = () => crypto.randomUUID()

export function setSecondDisplay(state: PreviewState) {
  if (!window.CartridgeNative) return
  const game = state.game
  window.CartridgeNative.preview(JSON.stringify({
    ...state, game:game ? {title:game.title,system:game.system,genre:game.genre,description:game.description,artwork:game.artwork,openArchiveCover:game.openArchiveCover,year:game.year} : undefined,
  }))
}

export function installAndroidApi() {
  const bridge = window.CartridgeNative
  if (!bridge || window.cartridge) return
  document.documentElement.dataset.platform = 'android'
  const pending = new Map<string, {resolve:(data:unknown)=>void;reject:(error:Error)=>void}>()
  window.cartridgeNativeReply = (id,error,output) => {
    const request = pending.get(id)
    if (!request) return
    pending.delete(id)
    if (error) request.reject(new Error(error))
    else request.resolve(output)
  }
  function call<T>(operation:string, payload:object|string = {}, signal?:AbortSignal) {
    return new Promise<T>((resolve,reject) => {
      signal?.throwIfAborted()
      const id = ticketId()
      const finish = () => {
        pending.delete(id)
        signal?.removeEventListener('abort',abort)
      }
      const abort = () => {
        finish()
        if (operation === 'archive') bridge?.cancelArchive?.(id)
        reject(signal?.reason)
      }
      const fail = (error:Error) => {finish();reject(error)}
      pending.set(id, {resolve:data => {finish();resolve(data as T)},reject:fail})
      signal?.addEventListener('abort',abort,{once:true})
      try {
        bridge!.call(id,operation,typeof payload === 'string' ? payload : JSON.stringify(payload))
      } catch {
        fail(new Error('Could not send the request to Android.'))
      }
    })
  }

  const nativeTorbox = async (path:string, form?:{magnet?:string;archiveUrl?:string}, signal?:AbortSignal | null) => {
    try {
      const {status,text} = await call<{status:number;text:string}>('torbox',{path,form},signal ?? undefined)
      return new Response([204,205,304].includes(status) ? null : text,{status})
    } catch (error) {
      signal?.throwIfAborted()
      throw new TorboxTransportError(error instanceof Error ? error.message : 'Android could not complete the TorBox request.')
    }
  }

  const transport: typeof fetch = async (value, init) => {
    const url = new URL(String(value))
    const magnet = init?.body instanceof FormData ? init.body.get('magnet') : undefined
    return nativeTorbox(url.pathname.replace(/^\/v1\/api\//,'') + url.search,
      typeof magnet === 'string' ? {magnet} : undefined,init?.signal)
  }

  const archive = new InternetArchiveService(async (url,init) => {
    init?.signal?.throwIfAborted()
    const {status,text} = await call<{status:number;text:string}>('archive',{url:String(url)},init?.signal ?? undefined)
    init?.signal?.throwIfAborted()
    return new Response(text,{status})
  },true)
  const client = new TorboxService('android',transport,
    (url,signal) => nativeTorbox('torrents/createtorrent',{archiveUrl:url.href},signal))
  const artwork = new LibretroArtwork()
  let artworkKey:Promise<boolean> | undefined
  const artworkKeySaved = () => artworkKey ??= call<boolean>('artwork-key-saved').catch(error => {
    artworkKey = undefined
    throw error
  })
  const steam = new SteamGridArtwork(async <T,>(path:string) => {
    const result = await call<{data?:T[];success?:boolean} | null>('artwork-steam',{path})
    if (!result) return []
    if (!result.success || !Array.isArray(result.data)) throw new Error('SteamGridDB is unavailable.')
    return result.data
  })
  let screenReady:Promise<boolean> | undefined
  const screenArtworkSaved = () => screenReady ??= call<boolean>('artwork-screen-saved').catch(error => {
    screenReady=undefined
    throw error
  })
  const screenSystems:Partial<Record<System,number>> = {NES:3,SNES:4,N64:14,GameCube:13,Wii:16,GBA:12,DS:15,'3DS':17,Switch:225,
    'Game Boy':9,GBC:10,'Master System':2,'Wii U':18,PSP:61,PlayStation:57,'PlayStation 2':58}
  type ScreenArt = {artwork?:string;screenshot?:string}
  const screenResults = new Map<string,Promise<ScreenArt>>()
  function screen(game:Game):Promise<ScreenArt> {
    if (!game.system || !game.archive) return Promise.resolve({})
    const system = screenSystems[game.system]
    if (!system) return Promise.resolve({})
    const title = game.title.trim().slice(0,120)
    const id = system+':'+normalize(title)
    const saved = screenResults.get(id)
    if (saved) return saved
    const result = screenArtworkSaved().then(active => active ? call<ScreenArt>('artwork-screen',{system,title}) : {})
      .catch(()=>{ screenResults.delete(id); return {} })
    if (screenResults.size>=250) screenResults.delete(screenResults.keys().next().value!)
    screenResults.set(id,result)
    return result
  }
  const cover = async (game:Game,provider:LibraryArtworkProvider='steamgriddb') => {
    if (game.openArchiveCover || !game.archive || !game.system) return undefined
    const selected = provider === 'screenscraper' ? (await screen(game)).artwork :
      await artworkKeySaved().catch(()=>false) ? await steam.cover(game.title) : undefined
    return selected ?? artwork.cover(game)
  }
  const listeners = new Set<Listener>()
  const jobs = new Map<string, DownloadJob>()
  const sources = new Map<string, DownloadSource>()
  try {
    const saved = JSON.parse(localStorage.getItem(queueKey) ?? '[]') as {job:DownloadJob;source:DownloadSource}[]
    for (const {job,source} of saved) {
      if (!job?.id || !source?.identifier || !source.path) continue
      sources.set(job.id,source)
      jobs.set(job.id,{...job,status:'failed',message:job.message ?? 'Interrupted. Resume to continue.'})
    }
  } catch {}
  const cancellations = new Map<string, AbortController>()
  const transfers = new Set<string>()
  let currentSearch: AbortController | undefined
  let queue = Promise.resolve()
  const persistQueue = () => localStorage.setItem(queueKey,JSON.stringify(
    [...sources].map(([id,source]) => ({job:jobs.get(id),source}))))
  const getSettings = async (): Promise<Settings> => ({...defaults,...await call<Partial<Settings>>('get')})
  const update = (job:DownloadJob, changes:Partial<DownloadJob>) => {
    Object.assign(job,changes)
    for (const listen of listeners) listen({...job})
  }
  for (const [id] of sources) {
    const recover = async () => {
      try {
        const state = await call<{status?:string}>('transfer-status',{id})
        const job = jobs.get(id)
        if (!job || cancellations.has(id)) return
        if (state.status==='downloading') {
          transfers.add(id)
          update(job,{status:'downloading',message:undefined})
          setTimeout(()=>void recover(),1500)
        } else {
          transfers.delete(id)
          if (state.status==='complete') {
            update(job,{status:'complete',progress:1,message:undefined})
            sources.delete(id);persistQueue()
            void call('transfer-ack',{id}).catch(()=>{})
            window.dispatchEvent(new Event('cartridge-device'))
          } else update(job,{status:'failed',message:'Interrupted. Resume to continue.'})
        }
      } catch {}
    }
    void recover()
  }
  window.addEventListener('cartridge-transfer', event => {
    const {id,status,progress,speed} = (event as CustomEvent<DownloadJob>).detail
    const job = jobs.get(id)
    if (job && transfers.has(id)) update(job,{status,progress,speed})
  })
  async function enqueue(identifier:string, system:System, path:string, existing?:{id:string; source:DownloadSource}) {
    const settings = await getSettings()
    if (settings.provider !== 'TorBox' || !settings.keySaved) throw new Error('Save a TorBox key first.')
    const destination = existing ? existing.source.destination :
      settings.askDownloadFolder ? await call<string | null>('pick-download') : undefined
    if (destination === null) return
    if (!destination && !settings.directory) throw new Error('Choose a download folder in Settings.')
    const games = await archive.getGames(identifier,system,undefined,system)
    const game = games.find(entry => entry.archive?.versions.some(version => version.path === path))
    const source = game?.archive?.source
    const version = game?.archive?.versions.find(entry => entry.path === path)
    if (!game || !source || !version) throw new Error('This version has no public torrent.')
    const shouldExtract = existing?.source.extract ?? settings.extract
    return schedule(game.title,{identifier,path,system,extract:shouldExtract,destination},existing?.id,async (id, signal, job) => {
      update(job,{status:'caching'})
      const torrentId = await client.add(source,signal)
      const deadline = Date.now() + 2 * 60 * 60 * 1000
      let torrent = await client.inspect(torrentId,signal)
      while (!torrent.ready || !torrent.files.length) {
        if (Date.now() >= deadline) throw new Error('TorBox caching exceeded two hours.')
        update(job,{progress:torrent.progress,speed:torrent.speed,message:torrent.state})
        await delay(12_000,signal)
        torrent = await client.inspect(torrentId,signal)
      }
      const file = selectTorrentFile(torrent.files,version)
      const url = await client.requestFile(torrentId,file.id,signal)
      signal.throwIfAborted()
      update(job,{status:'downloading',progress:undefined,speed:undefined,message:undefined})
      transfers.add(id)
      await call('transfer',{ticket:url.pathname.slice(1),id,folder:folders[system],system,name:version.path,size:file.size ?? version.size,
        extract:shouldExtract,extensions:romExtensions[system],destination})
    })
  }
  function schedule(title:string, source:DownloadSource, existingId:string | undefined,
    transfer:(id:string, signal:AbortSignal, job:DownloadJob)=>Promise<void>) {
    const id = existingId ?? ticketId()
    if (cancellations.has(id)) return id
    const job:DownloadJob = {id,title,status:'queued'}
    const controller = new AbortController()
    const {signal} = controller
    jobs.set(id,job)
    sources.set(id,source)
    persistQueue()
    cancellations.set(id,controller)
    update(job,{})
    queue = queue.then(async () => {
      try {
        signal.throwIfAborted()
        await transfer(id,signal,job)
        update(job,{status:'complete',progress:1,speed:undefined})
        window.dispatchEvent(new Event('cartridge-device'))
      } catch (error) {
        update(job,{status:signal.aborted ? 'cancelled' : 'failed',progress:undefined,speed:undefined,
          message:signal.aborted ? undefined : error instanceof Error ? error.message : 'Download failed.'})
      } finally {
        transfers.delete(id)
        cancellations.delete(id)
        if (job.status === 'complete' || job.status === 'cancelled') sources.delete(id)
        persistQueue()
        void call('transfer-ack',{id}).catch(()=>{})
      }
    })
    return id
  }
  async function enqueueArchive(identifier:string,path:string,existing?:{id:string; source:DownloadSource}) {
      const settings = await getSettings()
      const destination = existing ? existing.source.destination :
        settings.askDownloadFolder ? await call<string | null>('pick-download') : undefined
      if (destination === null) return
      if (!destination && !settings.directory) throw new Error('Choose a download folder in Settings.')
      const file = (await archive.listItemFiles(identifier)).find(entry => entry.path === path)
      if (!file) throw new Error('This file is no longer available.')
      return schedule(path.split('/').at(-1)!,{identifier,path,destination},existing?.id,async (id,signal,job) => {
        signal.throwIfAborted()
        update(job,{status:'downloading'})
        transfers.add(id)
        await call('transfer-archive',{id,identifier,path,size:file.size,destination})
      })
  }
  const libraryAddress = () => call<string>('library-address')
  async function enqueueLibrary(entry:LibraryEntry, existing?:{id:string;source:DownloadSource}, shared?:{destination?:string}) {
    const address = await libraryAddress()
    if (!address || (existing && existing.source.library?.address !== address))
      throw new Error('Reconnect the original library server to resume this download.')
    const settings = await getSettings()
    const destination = shared ? shared.destination : existing ? existing.source.destination :
      settings.askDownloadFolder ? await call<string | null>('pick-download') : undefined
    if (destination === null) return
    if (!destination && !settings.directory) throw new Error('Choose a download folder in Settings.')
    return schedule(entry.title,{identifier:entry.id,path:entry.name,destination,library:{address,entry}},existing?.id,async (id,signal,job) => {
      signal.throwIfAborted()
      update(job,{status:'downloading'})
      transfers.add(id)
      await call('transfer-library',{id,address,entry:entry.id,name:entry.name,size:entry.size,system:entry.system,
        backup:entry.backup===true,destination})
    })
  }
  const api: DesktopApi = {
    libraryAddress,
    connectLibrary:(address,token) => call<string>('library-connect',{address,token}),
    libraryCatalog:async (query,system,page,extensions,signal,kind,missing,sort) => {
      const {regionOrder} = await getSettings()
      const result = await call<LibraryCatalog>('library-catalog',{query:query.slice(0,160),system,page,extensions:extensions.join(','),
        kind,missing,sort,regions:regionOrder.join(',')},signal)
      if (!Array.isArray(result.items) || !Array.isArray(result.systems) || !Number.isSafeInteger(result.total) || result.total < 0)
        throw new Error('Invalid library catalog.')
      return {...result,items:result.items.filter(entry => entry && /^[a-f0-9]{32}$/.test(entry.id) && typeof entry.title === 'string' &&
        typeof entry.name === 'string' && typeof entry.system === 'string' && Number.isSafeInteger(entry.size) && entry.size >= 0),
        systems:result.systems.filter(system => typeof system === 'string')}
    },
    libraryArtwork:(id,query,variant,provider) => withDeviceArtwork(
      ()=>call<LibraryArtworkResult>('library-artwork',{id,query,variant,provider}),
      async ()=>provider!=='screenscraper' && await artworkKeySaved() ? steam.search(query,variant) : undefined),
    deviceLibraryCover:async title=>await artworkKeySaved() ? steam.cover(title) : undefined,
    saveLibraryArtwork:async (id,query,variant,url) => {await call('library-artwork',{id,query,variant,url})},
    flagLibraryArtwork:async (id,variant,review) => {await call('library-artwork',{id,query:'',variant,review})},
    librarySettings:(address,body) => call('library-settings',{address,body}),
    libraryProfile:(address,body) => call('library-profile',{address,body}),
    libraryDiagnostics:(address,token) => call('library-diagnostics',{address,token}),
    librarySave:(id,body) => call('library-save',{id,body}),
    deviceLibrary:()=>call('device-library'),
    openDeviceGame:async id=>{await call('device-open',{id})},
    enableNotifications:()=>call('download-notifications'),
    enqueueLibrary,
    enqueueLibraryBatch:async entries=>{
      const settings = await getSettings()
      const destination = settings.askDownloadFolder ? await call<string|null>('pick-download') : undefined
      if (destination===null) return []
      const ids:string[]=[]
      for (const entry of entries) {
        const id=await enqueueLibrary(entry,undefined,{destination})
        if (id) ids.push(id)
      }
      return ids
    },
    archiveItems:(query,page,enabled,signal,extensions,collections,options,progress) =>
      archive.searchItems(query,page,enabled,signal,extensions,collections,options,progress),
    archiveFiles:(identifier,signal) => archive.listItemFiles(identifier,signal),
    enqueueArchive,
    resume:async id => {
      const source = sources.get(id)
      if (!source || jobs.get(id)?.status !== 'failed' || cancellations.has(id)) return
      if (source.library) await enqueueLibrary(source.library.entry,{id,source})
      else if (source.system) await enqueue(source.identifier,source.system,source.path,{id,source})
      else await enqueueArchive(source.identifier,source.path,{id,source})
    },
    search:(input,progress,signal) => {
      currentSearch?.abort()
      currentSearch = new AbortController()
      return archive.search(input,signal ? AbortSignal.any([signal,currentSearch.signal]) : currentSearch.signal,progress)
    },
    cover,
    artworkKeySaved,
    screenArtworkSaved,
    saveScreenArtwork:async credentials => {
      const saved = await call<boolean>('artwork-screen-save',{credentials})
      screenReady=Promise.resolve(saved)
      screenResults.clear()
      return saved
    },
    checkUpdates:force=>call('updates-check',{force}),
    installUpdate:()=>call('updates-install'),
    saveArtworkKey:async key => {
      const saved = await call<boolean>('artwork-key-save',{key})
      artworkKey = Promise.resolve(saved)
      steam.clear()
      return saved
    },
    detail:async (game,provider) => {
      const [detail,image,scanned] = await Promise.all([artwork.enrich(game),cover(game,provider),
        provider==='screenscraper' ? screen(game) : undefined])
      return {...detail,artwork:image ?? detail.artwork,
        screenshots:scanned?.screenshot ? [scanned.screenshot,...(detail.screenshots ?? [])] : detail.screenshots}
    },
    getSettings,
    saveSettings:async (settings,key) => ({...defaults,...await call<Partial<Settings>>('save',{settings,key})}),
    pickDirectory:async () => (await call<string | null>('pick')) ?? undefined,
    pickAddon:async () => (await call<string | null>('pick-addon')) ?? undefined,
    testConnection:async key => {await call('test',{key})},
    enqueue,
    cancel:async id => {
      const job = jobs.get(id)
      cancellations.get(id)?.abort()
      if (job?.status === 'queued') update(job,{status:'cancelled'})
      if (transfers.has(id)) await call('cancel',id)
    },
    listJobs:async () => [...jobs.values()].map(job => ({...job})),
    onJob:callback => {listeners.add(callback);return () => {listeners.delete(callback)}},
  }
  window.cartridge = api
}

function delay(ms:number, signal:AbortSignal) {
  return new Promise<void>((resolve,reject) => {
    if (signal.aborted) {reject(signal.reason);return}
    const stop = () => {clearTimeout(timer);reject(signal.reason)}
    const timer = setTimeout(() => {signal.removeEventListener('abort',stop);resolve()}, ms)
    signal.addEventListener('abort',stop,{once:true})
  })
}
