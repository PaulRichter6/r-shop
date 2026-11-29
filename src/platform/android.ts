import { InternetArchiveService } from '../services/internet-archive.ts'
import { LibretroArtwork } from '../services/libretro.ts'
import { TorboxService, TorboxTransportError, selectTorrentFile } from '../services/torbox.ts'
import { defaults, folders, romExtensions, type DesktopApi, type DownloadJob, type Game, type Settings, type System } from '../types.ts'

declare global {
  interface Window {
    CartridgeNative?: {
      call(id: string, operation: string, data: string): void
      preview(data: string): void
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
}
type Listener = (job: DownloadJob) => void
type DownloadSource = {identifier:string; path:string; system?:System; extract?:boolean}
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
      const abort = () => {finish();reject(signal?.reason)}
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
  })
  const client = new TorboxService('android',transport,
    (url,signal) => nativeTorbox('torrents/createtorrent',{archiveUrl:url.href},signal))
  const artwork = new LibretroArtwork()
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
  window.addEventListener('cartridge-transfer', event => {
    const {id,status,progress,speed} = (event as CustomEvent<DownloadJob>).detail
    const job = jobs.get(id)
    if (job && transfers.has(id)) update(job,{status,progress,speed})
  })
  async function enqueue(identifier:string, system:System, path:string, existingId?:string, extract?:boolean) {
    const settings = await getSettings()
    if (settings.provider !== 'TorBox' || !settings.keySaved || !settings.directory) throw new Error('Save a TorBox key and ROM folder first.')
    const games = await archive.getGames(identifier,system,undefined,system)
    const game = games.find(entry => entry.archive?.versions.some(version => version.path === path))
    const source = game?.archive?.source
    const version = game?.archive?.versions.find(entry => entry.path === path)
    if (!game || !source || !version) throw new Error('This version has no public torrent.')
    const shouldExtract = extract ?? settings.extract
    return schedule(game.title,{identifier,path,system,extract:shouldExtract},existingId,async (id, signal, job) => {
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
      await call('transfer',{ticket:url.pathname.slice(1),id,folder:folders[system],name:version.path,size:file.size ?? version.size,
        extract:shouldExtract,extensions:romExtensions[system]})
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
      } catch (error) {
        update(job,{status:signal.aborted ? 'cancelled' : 'failed',progress:undefined,speed:undefined,
          message:signal.aborted ? undefined : error instanceof Error ? error.message : 'Download failed.'})
      } finally {
        transfers.delete(id)
        cancellations.delete(id)
        if (job.status === 'complete' || job.status === 'cancelled') sources.delete(id)
        persistQueue()
      }
    })
    return id
  }
  async function enqueueArchive(identifier:string,path:string,existingId?:string) {
      if (!(await getSettings()).directory) throw new Error('Choose a download folder in Settings.')
      const file = (await archive.listItemFiles(identifier)).find(entry => entry.path === path)
      if (!file) throw new Error('This file is no longer available.')
      return schedule(path.split('/').at(-1)!,{identifier,path},existingId,async (id,signal,job) => {
        signal.throwIfAborted()
        update(job,{status:'downloading'})
        transfers.add(id)
        await call('transfer-archive',{id,identifier,path,size:file.size})
      })
  }
  const api: DesktopApi = {
    archiveItems:(query,page,enabled,signal) => archive.searchItems(query,page,enabled,signal),
    archiveFiles:(identifier,signal) => archive.listItemFiles(identifier,signal),
    enqueueArchive,
    resume:async id => {
      const source = sources.get(id)
      if (!source || jobs.get(id)?.status !== 'failed' || cancellations.has(id)) return
      if (source.system) await enqueue(source.identifier,source.system,source.path,id,source.extract)
      else await enqueueArchive(source.identifier,source.path,id)
    },
    search:(input,progress) => {
      currentSearch?.abort()
      currentSearch = new AbortController()
      return archive.search(input,currentSearch.signal,progress)
    },
    cover:game => artwork.cover(game),
    detail:game => artwork.enrich(game),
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
