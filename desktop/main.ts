import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { InternetArchiveService } from '../src/services/internet-archive.ts'
import { LibretroArtwork } from '../src/services/libretro.ts'
import { TorboxService, selectTorrentFile } from '../src/services/torbox.ts'
import { defaults, regions, systems, volumePercent, type ArchiveSearch, type DownloadJob, type Game, type Settings, type System } from '../src/types.ts'
import { saveDownload } from './files.ts'

const archive = new InternetArchiveService(undefined,true)
const artwork = new LibretroArtwork()
const jobs = new Map<string, DownloadJob>()
const active = new Map<string, AbortController>()
const pending: Array<() => Promise<void>> = []
let draining = false
let window: BrowserWindow | null = null
let settings: Settings = defaults
let encryptedKey: string | undefined
let sessionKey: string | undefined
let saves = Promise.resolve()
const development = process.argv.includes('--dev')
const frontend = join(__dirname, '../dist/index.html')
const appUrl = development ? 'http://127.0.0.1:5173/' : pathToFileURL(frontend).href
const originalData = join(app.getPath('appData'),'Cartridge Club')
if (!process.argv.some(value => value.startsWith('--user-data-dir')) &&
    !existsSync(app.getPath('userData')) && existsSync(originalData)) {
  app.setPath('userData',originalData)
}
const config = () => join(app.getPath('userData'), 'settings.json')

function currentKey() {
  if (sessionKey) return sessionKey
  if (encryptedKey && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')) } catch { return undefined }
  }
}
function provider(newKey?: string) {
  if (settings.provider !== 'TorBox' && !newKey) throw new Error('Select TorBox in Settings.')
  return new TorboxService(newKey?.trim() || currentKey() || '')
}

function update(job: DownloadJob, changes: Partial<DownloadJob>) {
  Object.assign(job, changes)
  if (window && !window.isDestroyed()) window.webContents.send('job:update', {...job})
}
async function drain() {
  if (draining) return
  draining = true
  try {
    while (pending.length) await pending.shift()?.()
  } finally { draining = false }
}

async function enqueue(identifier: string, system: System, path: string) {
  if (!systems.includes(system) || typeof path !== 'string') throw new Error('Choose a valid ROM version.')
  const client = provider()
  const {directory, extract} = settings
  if (!directory) throw new Error('Choose a ROM directory in Settings.')
  const matches = await archive.getGames(identifier,system,undefined,system)
  const game = matches.find(entry => entry.archive?.versions.some(version => version.path === path))
  const source = game?.archive?.source
  const target = game?.archive?.versions.find(version => version.path === path)
  if (!source || !target || !game) throw new Error('This ROM version has no public torrent source.')
  const job: DownloadJob = {id:randomUUID(), title:game.title, status:'queued'}
  const controller = new AbortController()
  const {signal} = controller
  active.set(job.id, controller)
  jobs.set(job.id, job)
  update(job, {})
  pending.push(async () => {
    try {
      signal.throwIfAborted()
      update(job, {status:'caching', progress:undefined})
      const id = await client.add(source, signal)
      const expires = Date.now() + 2 * 60 * 60 * 1000
      let torrent = await client.inspect(id, signal)
      while (!torrent.ready || !torrent.files.length) {
        if (Date.now() >= expires) throw new Error('TorBox did not finish caching within two hours.')
        update(job, {progress:torrent.progress, speed:torrent.speed, message:torrent.state})
        await wait(12_000, undefined, {signal})
        torrent = await client.inspect(id, signal)
      }
      const file = selectTorrentFile(torrent.files, target)
      const url = await client.requestFile(id, file.id, signal)
      update(job, {status:'downloading', progress:undefined, speed:undefined, message:undefined})
      await saveDownload({url, base:directory, system, extract, signal, name:target.path, size:file.size ?? target.size,
        progress:(progress,speed) => update(job, {progress,speed}),
        extracting:() => update(job, {status:'extracting', progress:undefined,speed:undefined}),
      })
      update(job, {status:'complete', progress:1, speed:undefined})
    } catch (error) {
      update(job, {status:signal.aborted ? 'cancelled' : 'failed', speed:undefined,
        progress:undefined, message:signal.aborted ? undefined : error instanceof Error ? error.message : 'Download failed.'})
    } finally { active.delete(job.id) }
  })
  void drain()
  return job.id
}

function getSettings() { return {...settings, keySaved:!!currentKey()} }
function validateSettings(incoming: Settings) {
  const order = incoming.regionOrder
  if (!Array.isArray(order) || order.length !== regions.length || new Set(order).size !== regions.length ||
      order.some(region => !regions.includes(region))) throw new Error('Invalid region priority.')
  if (typeof incoming.directory !== 'string' || !['TorBox','Real-Debrid','AllDebrid'].includes(incoming.provider)) throw new Error('Invalid settings.')
  if (incoming.directory && !selectedDirectories.has(incoming.directory) && incoming.directory !== settings.directory) throw new Error('Use the desktop folder picker.')
  return {...defaults, directory:incoming.directory, provider:incoming.provider, regionOrder:[...order],
    theme:incoming.theme === 'dark' ? 'dark' as const : 'light' as const,
    music:incoming.music === true, sounds:incoming.sounds === true,
    musicVolume:volumePercent(incoming.musicVolume,defaults.musicVolume),
    sfxVolume:volumePercent(incoming.sfxVolume,defaults.sfxVolume), extract:incoming.extract === true}
}
const selectedDirectories = new Set<string>()
function persist(incoming: Settings, newKey?: string) {
  const task = saves.then(async () => {
    const next = validateSettings(incoming)
    let cipher = encryptedKey
    let memory = sessionKey
    if (typeof newKey === 'string') {
      const key = newKey.trim()
      cipher = undefined
      memory = key || undefined
      if (key && safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
        cipher = safeStorage.encryptString(key).toString('base64')
      }
    }
    await writeFile(config() + '.tmp', JSON.stringify({settings:next, encryptedKey:cipher}), {mode:0o600})
    await rename(config() + '.tmp', config())
    settings = next
    encryptedKey = cipher
    sessionKey = memory
    return getSettings()
  })
  saves = task.then(() => {}, () => {})
  return task
}

function handlers() {
  let currentSearch: AbortController | undefined
  const register = <Args extends unknown[], T>(channel: string, fn: (...args: Args) => T) =>
    ipcMain.handle(channel, (event, ...args:Args) => {
      if (!window || event.sender !== window.webContents || event.senderFrame?.url !== appUrl) throw new Error('Untrusted application frame.')
      return fn(...args)
    })
  register('archive:search', (input: ArchiveSearch, requestId?:number) => {
    if (typeof input.query !== 'string' || (input.system !== undefined && !systems.includes(input.system))) throw new Error('Invalid search.')
    currentSearch?.abort()
    currentSearch = new AbortController()
    return archive.search({...input, page:Number.isSafeInteger(input.page) ? Math.min(1000,input.page!) : 1},currentSearch.signal,
      requestId === undefined ? undefined : result => {
        if (window && !window.isDestroyed()) window.webContents.send('archive:progress',requestId,result)
      })
  })
  register('archive:cover', (game:Game) => artwork.cover(game))
  register('archive:detail', (game: Game) => artwork.enrich(game))
  register('settings:get', getSettings)
  register('settings:save', persist)
  register('settings:pick', async () => {
    const response = await dialog.showOpenDialog(window!, {properties:['openDirectory','createDirectory']})
    const directory = response.canceled ? undefined : response.filePaths[0]
    if (directory) selectedDirectories.add(directory)
    return directory
  })
  register('settings:test', (key?: string) => provider(key).testConnection())
  register('job:enqueue', enqueue)
  register('job:list', () => [...jobs.values()])
  register('job:cancel', (id: string) => {
    active.get(id)?.abort()
    const job = jobs.get(id)
    if (job?.status === 'queued') update(job, {status:'cancelled'})
  })
}

function openWindow() {
  window = new BrowserWindow({
    width:1440,height:1000,minWidth:420,minHeight:540,backgroundColor:'#f7f2e9',
    webPreferences:{ preload:join(__dirname,'preload.cjs'), contextIsolation:true, nodeIntegration:false, sandbox:true },
  })
  window.removeMenu()
  window.webContents.setWindowOpenHandler(({url}) => {
    if (/^https:\/\/archive\.org\/details\/[a-z\d._-]+$/i.test(url)) void shell.openExternal(url)
    return {action:'deny'}
  })
  window.webContents.on('will-navigate', (event, url) => { if (url !== appUrl) event.preventDefault() })
  window.on('closed', () => { window = null })
  void window.loadURL(appUrl)
}

app.whenReady().then(async () => {
  try {
    const previous = JSON.parse(await readFile(config(), 'utf8')) as {settings?: Settings; encryptedKey?: string}
    if (previous.settings) {
      selectedDirectories.add(previous.settings.directory)
      settings = validateSettings(previous.settings)
    }
    encryptedKey = previous.encryptedKey
  } catch { /* A missing or invalid config starts with defaults. */ }
  handlers()
  openWindow()
  app.on('activate', () => { if (!window) openWindow() })
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
