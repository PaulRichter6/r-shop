import type { RomVersion, TorrentSource } from '../types.ts'
import { basename } from './names.ts'

export interface DebridFile { id: number; name: string; size?: number }
export interface DebridTorrent {
  id: number
  files: DebridFile[]
  ready: boolean
  progress?: number
  speed?: number
  state?: string
}
export interface DebridProvider {
  testConnection(signal?: AbortSignal): Promise<void>
  add(source: TorrentSource, signal?: AbortSignal): Promise<number>
  inspect(id: number, signal?: AbortSignal): Promise<DebridTorrent>
  requestFile(id: number, fileId: number, signal?: AbortSignal): Promise<URL>
}

export class TorboxTransportError extends Error {}
type ArchiveUpload = (url:URL, signal:AbortSignal) => Promise<Response>

interface TorboxEnvelope<T> { success: boolean; data: T; detail?: string; error?: string }
interface TorboxFile { id: number; name: string; short_name?: string; size?: number }
interface TorboxTorrent {
  id: number
  files?: TorboxFile[] | null
  download_finished?: boolean
  download_present?: boolean
  download_state?: string
  progress?: number
  download_speed?: number
}
const torbox = 'https://api.torbox.app/v1/api/'
const normalizePath = (path: string) => path.replaceAll('\\', '/').replace(/^\.\//, '').normalize('NFC')
const safeId = (id: number) => Number.isSafeInteger(id) && id >= 0
const archiveHost = (host: string) => host === 'archive.org' || host.endsWith('.archive.org')

export function selectTorrentFile(files: DebridFile[], target: RomVersion): DebridFile {
  const desired = normalizePath(target.path)
  // Keep region, revision, and extension identity intact when selecting a payload.
  const eligible = files.filter(file => safeId(file.id) && (target.size === undefined || file.size === undefined || file.size === target.size))
  const scopes = [
    (name: string) => name === desired,
    (name: string) => desired.includes('/') && name.endsWith('/' + desired),
    (name: string) => basename(name) === basename(desired),
    (name: string) => name.toLowerCase() === desired.toLowerCase(),
    (name: string) => basename(name).toLowerCase() === basename(desired).toLowerCase(),
  ]
  for (const scope of scopes) {
    const found = eligible.filter(file => scope(normalizePath(file.name)))
    if (found.length === 1) return found[0]
    if (found.length > 1) throw new Error('Multiple files match the chosen version in this torrent.')
  }
  throw new Error('The chosen version was not found in this torrent.')
}

export class TorboxService implements DebridProvider {
  private readonly apiKey: string
  private readonly fetcher: typeof fetch
  private readonly uploadArchive: ArchiveUpload | undefined
  constructor(apiKey: string, fetcher: typeof fetch = (...args) => globalThis.fetch(...args), uploadArchive?:ArchiveUpload) {
    this.apiKey = apiKey.trim()
    this.fetcher = fetcher
    this.uploadArchive = uploadArchive
    if (!apiKey.trim()) throw new Error('Enter your TorBox API key in Settings.')
  }

  async testConnection(signal?: AbortSignal) { await this.api<unknown>('user/me', 'Connection check', {}, signal) }

  async add(source: TorrentSource, signal?: AbortSignal): Promise<number> {
    const body = new FormData()
    body.set('seed', '3')
    body.set('allow_zip', 'false')
    if (source.kind === 'magnet') {
      if (!/^magnet:\?xt=urn:btih:[a-z\d]{32,40}(?:&|$)/i.test(source.uri)) throw new Error('Invalid magnet link.')
      body.set('magnet', source.uri)
    } else {
      const url = new URL(source.url)
      if (url.protocol !== 'https:' || !archiveHost(url.hostname)) throw new Error('Invalid Internet Archive torrent URL.')
      if (this.uploadArchive) {
        const upload = this.uploadArchive
        const data = await this.api<{torrent_id:number}>('torrents/createtorrent', 'Add torrent', {}, signal, true,
          requestSignal => upload(url,requestSignal))
        return this.torrentId(data)
      }
      const result = await this.fetcher(url, { signal:this.timeout(signal) })
      if (!result.ok || !result.body || new URL(result.url || url).protocol !== 'https:' || !archiveHost(new URL(result.url || url).hostname)) throw new Error('Internet Archive could not supply the torrent.')
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let size = 0
      const reader = result.body.getReader()
      try {
        while (true) {
          const {done, value} = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > 16 * 1024 * 1024) throw new Error('The torrent manifest exceeds 16 MB.')
          chunks.push(new Uint8Array(value))
        }
      } finally {
        await reader.cancel()
      }
      if (!size) throw new Error('Internet Archive supplied an empty torrent manifest.')
      body.set('file', new Blob(chunks, {type:'application/x-bittorrent'}), 'archive.torrent')
    }
    const data = await this.api<{torrent_id: number}>('torrents/createtorrent', 'Add torrent', {method:'POST', body}, signal)
    return this.torrentId(data)
  }

  private torrentId(data:{torrent_id:number}) {
    if (!safeId(data?.torrent_id)) throw new Error('TorBox did not return a torrent ID.')
    return data.torrent_id
  }

  async inspect(id: number, signal?: AbortSignal): Promise<DebridTorrent> {
    if (!safeId(id)) throw new Error('Invalid TorBox torrent ID.')
    const args = new URLSearchParams({id:String(id), bypass_cache:'true', files:'true'})
    const row = await this.api<TorboxTorrent>('torrents/mylist?' + args, 'Check torrent', {}, signal)
    if (!row || row.id !== id) throw new Error('TorBox did not return the requested torrent.')
    return {
      id, files:Array.isArray(row.files) ? row.files.filter(file => safeId(file.id) && !!(file.name || file.short_name)).map(file => ({
        id:file.id, name:file.name || file.short_name || '', size:file.size,
      })) : [],
      ready:row.download_finished === true || row.download_present === true || ['cached','completed'].includes(row.download_state ?? ''),
      progress:typeof row.progress === 'number' ? Math.max(0, Math.min(1, row.progress)) : undefined,
      speed:row.download_speed, state:row.download_state,
    }
  }

  async requestFile(id: number, fileId: number, signal?: AbortSignal): Promise<URL> {
    if (!safeId(id) || !safeId(fileId)) throw new Error('A specific TorBox file is required.')
    const args = new URLSearchParams({token:this.apiKey, torrent_id:String(id), file_id:String(fileId), zip_link:'false', redirect:'false'})
    const data = await this.api<string>('torrents/requestdl?' + args, 'Get download link', {}, signal, false)
    let url: URL
    try { url = new URL(data) } catch { throw new Error('TorBox did not return a valid download link.') }
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('TorBox returned an invalid HTTPS link.')
    return url
  }

  private timeout(signal?: AbortSignal, ms = 45_000) {
    const timeout = AbortSignal.timeout(ms)
    return signal ? AbortSignal.any([signal, timeout]) : timeout
  }

  private async api<T>(path:string, stage:string, options:RequestInit, signal?:AbortSignal, useBearer = true,
    send?:(signal:AbortSignal)=>Promise<Response>): Promise<T> {
    const requestSignal = this.timeout(signal,send ? 90_000 : 45_000)
    let reply: Response
    try {
      reply = send ? await send(requestSignal) : await this.fetcher(new URL(path, torbox), {
        ...options, signal:requestSignal, redirect:'error',
        headers:useBearer ? {Authorization:'Bearer ' + this.apiKey} : undefined,
      })
    } catch (error) {
      signal?.throwIfAborted()
      if (requestSignal.aborted) throw new Error(stage + ': The request timed out.')
      if (error instanceof TorboxTransportError) throw new Error(stage + ': ' + error.message)
      throw new Error(stage + ': Could not connect to TorBox.')
    }
    const payload = await reply.json().catch(() => null) as TorboxEnvelope<T> | null
    if (!reply.ok || !payload?.success) {
      const code = payload?.error && /^[A-Z0-9_]+$/.test(payload.error) ? ' ' + payload.error : ''
      if (reply.status === 401 || payload?.error === 'BAD_TOKEN')
        throw new Error(stage + ': TorBox rejected the API key. Check it in Settings.')
      if (reply.status === 429) throw new Error(stage + ': TorBox rate or account limit reached (' + reply.status + code + ').')
      throw new Error(stage + ': TorBox returned HTTP ' + reply.status + code + '.')
    }
    return payload.data
  }
}
