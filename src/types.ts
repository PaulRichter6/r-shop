export const systems = ['NES', 'SNES', 'N64', 'GameCube', 'Wii', 'GBA', 'DS', '3DS', 'Switch'] as const
export type System = typeof systems[number]
export const folders: Record<System, string> = { NES:'nes', SNES:'snes', N64:'n64', GameCube:'gc', Wii:'wii', GBA:'gba', DS:'nds', '3DS':'3ds', Switch:'switch' }
export const romExtensions: Record<System, string[]> = {
  NES:['nes', 'fds', 'unf', 'unif'], SNES:['sfc', 'smc'], N64:['z64', 'v64', 'n64'],
  GameCube:['iso', 'gcm', 'rvz', 'gcz'], Wii:['iso', 'wbfs', 'rvz', 'wia'],
  GBA:['gba'], DS:['nds', 'dsi'], '3DS':['3ds', 'cci', 'cxi', 'cia'], Switch:['nsp','xci','nro','nsz','xcz'],
}
export const regions = ['Europe', 'USA', 'World', 'Japan'] as const
export type Region = typeof regions[number]
export type ProviderName = 'TorBox' | 'Real-Debrid' | 'AllDebrid'
export type TorrentSource = { kind: 'torrent'; url: string } | { kind: 'magnet'; uri: string }

export interface RomVersion {
  path: string
  size?: number
  region: string
  languages: string[]
}
export interface Game {
  id: string
  title: string
  system?: System
  genre?: string
  developer?: string
  year?: string
  description: string
  artwork?: string
  openArchiveCover?: boolean
  screenshots?: string[]
  video?: string
  archive?: { identifier: string; versions: RomVersion[]; source?: TorrentSource }
}
export interface Settings {
  provider: ProviderName
  keySaved: boolean
  directory: string
  askDownloadFolder?: boolean
  regionOrder: Region[]
  theme: 'light' | 'dark'
  music: boolean
  sounds: boolean
  musicVolume: number
  sfxVolume: number
  extract: boolean
  dualDisplay?: boolean
}
export type AudioSettings = Pick<Settings, 'music'|'sounds'|'musicVolume'|'sfxVolume'>
export const defaults: Settings = {
  provider:'TorBox', keySaved:false, directory:'', regionOrder:[...regions], theme:'light',
  music:false, sounds:false, musicVolume:72, sfxVolume:65, extract:true, dualDisplay:true,
}
export function volumePercent(value:unknown, fallback:number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100,value))) : fallback
}
export interface DownloadJob {
  id: string
  title: string
  status: 'queued' | 'caching' | 'downloading' | 'extracting' | 'complete' | 'failed' | 'cancelled'
  progress?: number
  speed?: number
  message?: string
}
export interface ArchiveCollection {
  identifier: string
  system?: System
}
export interface ArchiveSearch {
  query: string
  system?: System
  page?: number
  general?: boolean
  collections?: ArchiveCollection[]
}
export interface ArchiveResult {
  games: Game[]
  hasNext: boolean
  page: number
  pageSize: number
  unavailable: number
}
export interface ArchiveItem {
  identifier: string
  title: string
  mediaType?: string
}
export interface ArchiveFileEntry {
  path: string
  size?: number
}
export interface ArchiveItemsPage {
  items: ArchiveItem[]
  more: boolean
}
export interface DesktopApi {
  archiveItems?(query: string, page: number, enabled: boolean, signal: AbortSignal, extensions?:string[]): Promise<ArchiveItemsPage>
  archiveFiles?(identifier: string, signal: AbortSignal): Promise<ArchiveFileEntry[]>
  enqueueArchive?(identifier: string, path: string): Promise<string | undefined>
  resume?(id: string): Promise<void>
  search(input: ArchiveSearch, progress?:(result:ArchiveResult)=>void): Promise<ArchiveResult>
  cover?(game:Game): Promise<string | undefined>
  artworkKeySaved?(): Promise<boolean>
  saveArtworkKey?(key:string): Promise<boolean>
  detail(game: Game): Promise<Game>
  getSettings(): Promise<Settings>
  saveSettings(settings: Settings, newKey?: string): Promise<Settings>
  pickDirectory(): Promise<string | undefined>
  pickAddon?(): Promise<string | undefined>
  testConnection(key?: string): Promise<void>
  enqueue(identifier: string, system: System, path: string): Promise<string | undefined>
  cancel(id: string): Promise<void>
  listJobs(): Promise<DownloadJob[]>
  onJob(callback: (job: DownloadJob) => void): () => void
}
declare global { interface Window { cartridge?: DesktopApi } }
