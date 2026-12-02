export const systems = ['NES', 'SNES', 'N64', 'GameCube', 'Wii', 'GBA', 'DS', '3DS', 'Switch', 'Game Boy', 'GBC', 'Master System',
  'Wii U','Xbox','Xbox 360','PSP','PlayStation','PlayStation 2','PlayStation 3','PC'] as const
export type System = typeof systems[number]
export const folders: Record<System, string> = { NES:'nes', SNES:'snes', N64:'n64', GameCube:'gc', Wii:'wii', GBA:'gba', DS:'nds', '3DS':'3ds', Switch:'switch',
  'Game Boy':'gb', GBC:'gbc', 'Master System':'mastersystem', 'Wii U':'wiiu', Xbox:'xbox', 'Xbox 360':'xbox360',
  PSP:'psp', PlayStation:'psx', 'PlayStation 2':'ps2', 'PlayStation 3':'ps3', PC:'pc' }
export const romExtensions: Record<System, string[]> = {
  NES:['nes', 'fds', 'unf', 'unif'], SNES:['sfc', 'smc'], N64:['z64', 'v64', 'n64'],
  GameCube:['iso', 'gcm', 'rvz', 'gcz'], Wii:['iso', 'wbfs', 'rvz', 'wia'],
  GBA:['gba'], DS:['nds', 'dsi'], '3DS':['3ds', 'cci', 'cxi', 'cia'], Switch:['nsp','xci','nro','nsz','xcz'],
  'Game Boy':['gb'], GBC:['gbc'], 'Master System':['sms'],
  'Wii U':['wua','wud','wux','rpx'], Xbox:['xbe','iso','xiso'], 'Xbox 360':['xex','iso','xiso'],
  PSP:['iso','cso','zso','pbp','chd'], PlayStation:['bin','cue','chd','pbp','iso','m3u'],
  'PlayStation 2':['iso','chd','cso','zso','elf'], 'PlayStation 3':['iso','pkg','self'], PC:['exe','msi','appimage','iso'],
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
  dualAvatar?: boolean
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
export type ArchiveSort = 'relevance' | 'popular' | 'recent' | 'title' | 'listed'
export type ArchiveSource = 'gutenberg' | 'librivoxaudio'
export interface ArchiveFileSearch {
  source?: ArchiveSource
  onlyItems?: boolean
  sort?: ArchiveSort
}
export interface ArchiveSearch {
  query: string
  system?: System
  page?: number
  general?: boolean
  collections?: ArchiveCollection[]
  extensions?: string[]
  sort?: ArchiveSort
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
  matchedPath?: string
}
export interface ArchiveFileEntry {
  path: string
  size?: number
}
export interface LibraryEntry {
  id:string
  title:string
  name:string
  size:number
  system:string
  cover?:boolean
  wideCover?:boolean
  artworkQuery?:string
  artworkProviders?:LibraryArtworkProvider[]
  artworkReview?:LibraryArtworkVariant[]
  kind?:LibraryKind
  saves?:LibraryEntry[]
  versions?:LibraryEntry[]
  backup?:boolean
}
export interface DeviceGame {id:string;name:string;system:string;serverId?:string}
export interface DeviceCatalog {items:DeviceGame[];limited:boolean}
export interface SaveVersion {id:string;name:string;size:number;date:number}
export interface LibraryDiagnostics {version:string;games:number;systems:number}
export type LibraryKind = 'Game'|'Port'|'Recomp'|'Save'|'BIOS'
export type LibrarySort = 'relevance'|'recent'|'title'
export type LibraryArtworkVariant = 'portrait'|'wide'
export type LibraryArtworkProvider = 'steamgriddb'|'screenscraper'
export interface ScreenScraperCredentials {devid:string;devpassword:string;ssid:string;sspassword:string}
export interface AppUpdateStatus {installed:string;available?:string}
export interface LibraryArtworkResult {
  query:string
  choices:{url:string;thumb:string;title:string}[]
  provider?:LibraryArtworkProvider
  emptyReason?:'title'|'images'
}
export interface LibrarySettings {
  provider:'off'|LibraryArtworkProvider
  automatic:boolean
  steamReady:boolean
  screenReady:boolean
}
export type LibrarySecrets = Partial<Record<'steamKey'|'screenDevId'|'screenDevPassword'|'screenUser'|'screenPassword',string>>
export type LibrarySettingsAction = {action:'configure';provider:LibrarySettings['provider'];automatic:boolean} & LibrarySecrets |
  {action:'test'|'rescan'}
export interface AvatarProfile {
  name:string
  shape:number
  skin:number
  shirt:number
  expression:number
  hair:number
  hairColor:number
  accessory:number
  height?:number
  faceShape?:number
  eyes?:number
}
export interface LibrarySyncOperation {collection:'favorites'|'tags';remove:string[];put:unknown[]}
export interface LibraryShared {favorites:unknown[];tags:unknown[]}
export type ProfileAction = {action:'get'|'logout'} | {action:'update';profile:AvatarProfile} |
  {action:'sync';operations?:LibrarySyncOperation[]} |
  {action:'login';username:string;password:string} | {action:'register';username:string;password:string;profile:AvatarProfile}
export interface ProfileResult {username?:string;profile:AvatarProfile|null;shared?:LibraryShared}
export interface LibraryCatalog {
  version:1
  items:LibraryEntry[]
  systems:string[]
  total:number
  artworkAvailable?:boolean
}
export interface ArchiveItemsPage {
  items: ArchiveItem[]
  more: boolean
  imported?: ArchiveItem[]
  unavailable?: number
}
export interface DesktopApi {
  libraryAddress?(): Promise<string>
  connectLibrary?(address:string, token:string): Promise<string>
  libraryCatalog?(query:string, system:string, page:number, extensions:string[], signal:AbortSignal, kind?:LibraryKind, missing?:string, sort?:LibrarySort): Promise<LibraryCatalog>
  libraryArtwork?(id:string,query:string,variant:LibraryArtworkVariant,provider?:LibraryArtworkProvider):Promise<LibraryArtworkResult>
  deviceLibraryCover?(title:string):Promise<string | undefined>
  saveLibraryArtwork?(id:string,query:string,variant:LibraryArtworkVariant,url:string):Promise<void>
  flagLibraryArtwork?(id:string,variant:LibraryArtworkVariant,review:boolean):Promise<void>
  librarySettings?(address:string,body?:LibrarySettingsAction):Promise<LibrarySettings>
  libraryProfile?(address:string,body:ProfileAction):Promise<ProfileResult>
  libraryDiagnostics?(address?:string,token?:string):Promise<LibraryDiagnostics>
  librarySave?(id:string,action?:{action:'backup'}|{action:'assign';gameId:string|null}):Promise<{versions:SaveVersion[]}>
  enqueueLibrary?(entry:LibraryEntry): Promise<string | undefined>
  enqueueLibraryBatch?(entries:LibraryEntry[]):Promise<string[]>
  deviceLibrary?():Promise<DeviceCatalog>
  openDeviceGame?(id:string):Promise<void>
  enableNotifications?():Promise<boolean>
  archiveItems?(query: string, page: number, enabled: boolean, signal: AbortSignal, extensions?:string[],
    collections?:ArchiveCollection[], options?:ArchiveFileSearch, progress?:(value:ArchiveItemsPage)=>void): Promise<ArchiveItemsPage>
  archiveFiles?(identifier: string, signal: AbortSignal): Promise<ArchiveFileEntry[]>
  enqueueArchive?(identifier: string, path: string): Promise<string | undefined>
  resume?(id: string): Promise<void>
  search(input: ArchiveSearch, progress?:(result:ArchiveResult)=>void, signal?:AbortSignal): Promise<ArchiveResult>
  cover?(game:Game,provider?:LibraryArtworkProvider): Promise<string | undefined>
  artworkKeySaved?(): Promise<boolean>
  screenArtworkSaved?():Promise<boolean>
  saveScreenArtwork?(credentials?:ScreenScraperCredentials):Promise<boolean>
  checkUpdates?(force?:boolean):Promise<AppUpdateStatus>
  installUpdate?():Promise<'permission'|'installer'>
  saveArtworkKey?(key:string): Promise<boolean>
  detail(game: Game,provider?:LibraryArtworkProvider): Promise<Game>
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
