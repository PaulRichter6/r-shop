import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { biosSystem, classifyFile, fileTitle, folderCategory, folderKey, isMediaFolder, mediaTitle, saveMatcher, systemAliases, titleKey } from './classify.mjs'
import { artworkAvailable, artworkCandidates, artworkFor, artworkProviders, reviewArtwork, scheduleArtwork, serveRemoteArtwork, setArtwork, testArtwork } from './artwork.mjs'

import { changeConfig, publicConfig } from './state.mjs'
import { account } from './profiles.mjs'
import { isScreenMedia } from './screenscraper.mjs'
import { assignSave, backupSave, findBackup, linkedGame, saveVersions } from './saves.mjs'
import { connectDiscFiles, grouped } from './grouping.mjs'

const aliases = {
  NES:['nes','famicom'], SNES:['snes','sfc','super nintendo'], N64:['n64','nintendo 64'],
  GameCube:['gc','ngc','gamecube','game cube'], Wii:['wii'], 'Wii U':['wiiu','wii u'],
  'Game Boy':['gb','gameboy','game boy'], GBC:['gbc','game boy color'], GBA:['gba','game boy advance'],
  DS:['ds','nds','nintendo ds'], '3DS':['3ds','n3ds','nintendo 3ds'], Switch:['switch','nintendo switch'],
  Arcade:['arcade','mame','fbneo'], 'Master System':['mastersystem','sms','master system'],
  'Mega Drive':['megadrive','genesis','mega drive'], 'Game Gear':['gamegear','game gear','gg'],
  'Sega CD':['segacd','mega cd','sega cd'], Saturn:['saturn','sega saturn'], Dreamcast:['dreamcast','dc'],
  PlayStation:['psx','ps1','playstation','playstation 1'], 'PlayStation 2':['ps2','playstation 2'],
  'PlayStation 3':['ps3','playstation 3','sony playstation 3'], PSP:['psp','playstation portable'], 'PS Vita':['vita','psvita','ps vita'],
  Xbox:['xbox','original xbox','microsoft xbox'], 'Xbox 360':['xbox 360','xbox360','x360','microsoft xbox 360'],
  PC:['pc','pc games','windows','windows games','win','win64'],
  'Neo Geo':['neogeo','neo geo'], 'Atari 2600':['atari2600','atari 2600'], 'TurboGrafx-16':['tg16','pcengine','turbografx16'],
  'PICO-8':['pico8','pico-8'], Amiga:['amiga'], 'Commodore 64':['c64','commodore 64'], 'MS-DOS':['dos','msdos'],
}
const systems = new Map(Object.entries(aliases).flatMap(([system,names]) => names.map(name => [folderKey(name),system])))
const extensions = new Set('nes fds unf unif sfc smc n64 z64 v64 iso gcm gcz rvz wbfs wia wua wud wux rpx gb gbc gba nds dsi 3ds cia cci cxi nsp xci nro nsz xcz zip 7z chd cue bin pbp cso zso gdi cdi vpk sms md gen smd gg a26 lnx neo pce adf hdf lha d64 t64 prg tap p8 rar wav raw m3u xbe xex xiso pkg self elf exe msi appimage'.split(' '))
const searchWords = text => text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const images = new Map([['.png','image/png'],['.jpg','image/jpeg'],['.jpeg','image/jpeg'],['.webp','image/webp']])
const abs = process.env.LIBRARY_DIR
const token = process.env.LIBRARY_TOKEN
if (!abs || !token || !/^[!-~]{24,256}$/.test(token)) throw new Error('Set LIBRARY_DIR and a LIBRARY_TOKEN with 24–256 visible ASCII characters.')
const root = await realpath(abs)
if (!(await stat(root)).isDirectory()) throw new Error('LIBRARY_DIR must be a directory.')
const digest = text => createHash('sha256').update(text).digest('hex')
const tokenHash = Buffer.from(digest('Bearer '+token),'hex')
const adminToken = process.env.LIBRARY_ADMIN_TOKEN || token
if (!/^[!-~]{24,256}$/.test(adminToken)) throw new Error('LIBRARY_ADMIN_TOKEN must use 24–256 visible ASCII characters.')
const adminHash = Buffer.from(digest('Bearer '+adminToken),'hex')
const json = (res,status,value) => res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(value))
async function readJson(req, limit = 4096) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new Error('Send a JSON request.')
  let bytes = 0
  const chunks = []
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > limit) throw new Error('Request is too large.')
    chunks.push(chunk)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString())
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {}
  throw new Error('Invalid JSON request.')
}
const within = path => {
  const part = relative(root,path)
  return !!part && !isAbsolute(part) && part !== '..' && !part.startsWith('..'+sep)
}
let index
let expires = 0
let refresh
async function catalog() {
  if (index && Date.now() < expires) return index
  if (refresh) return refresh
  refresh = (async () => {
    const next = new Map()
    const media = new Map()
    async function crawl(folder, system, group, depth) {
      if (depth > 12) return
      const entries = (await readdir(folder,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
        const path = join(folder,entry.name)
        if (entry.isDirectory()) {
          const nextSystem = system ?? systems.get(folderKey(entry.name)) ?? systemAliases(entry.name)
          await crawl(path,nextSystem,folderCategory(entry.name) ?? group,depth+1)
          continue
        }
        if (!entry.isFile()) continue
        const image = images.has(extname(entry.name).toLowerCase())
        if (image && !/\.p8\.png$/i.test(entry.name)) {
          const title = fileTitle(entry.name)
          media.set(folder+'|'+title.toLowerCase(),path)
          if (system && isMediaFolder(basename(folder))) {
            const artwork = mediaTitle(entry.name)
            const key = system+'|'+(artwork.wide ? 'wide|' : '')+titleKey(artwork.title)
            if (!media.has(key)) media.set(key,path)
          }
          continue
        }
        const kind = classifyFile(entry.name,system,group,extensions)
        if (!kind) continue
        const id = digest(relative(root,path).split(sep).join('/')).slice(0,32)
        const info = await stat(path)
        next.set(id,{id,path,system:system ?? (kind === 'BIOS' ? biosSystem(entry.name) : undefined) ?? 'Unknown',
          name:entry.name,size:info.size,title:fileTitle(entry.name),kind,updated:info.mtimeMs,saves:[]})
      }
    }
    await crawl(root,undefined,undefined,0)
    await connectDiscFiles([...next.values()])
    const games = [...next.values()].filter(entry => ['Game','Port','Recomp'].includes(entry.kind))
    const matchSave = saveMatcher(games)
    for (const entry of next.values()) {
      entry.search = searchWords([entry.title,entry.discOwner,entry.system,...(aliases[entry.system] ?? [])].filter(Boolean).join(' '))
      const coverName = entry.kind === 'Save' ? entry.name : entry.title
      const artKey = titleKey(entry.title)
      const playable = ['Game','Port','Recomp'].includes(entry.kind)
      entry.cover = media.get(join(entry.path,'..')+'|'+coverName.toLowerCase()) ??
        (playable ? media.get(entry.system+'|'+artKey) : undefined) ??
        (/\.p8\.png$/i.test(entry.name) ? entry.path : undefined)
      if (playable) entry.wideCover = media.get(entry.system+'|wide|'+artKey)
      if (entry.kind === 'Save') {
        const override = linkedGame(entry.id)
        const game = override === undefined ? matchSave(entry) : next.get(override)
        if (game) {entry.system = game.system;game.saves.push(entry)}
      }
    }
    index = next
    expires = Date.now() + 15_000
    scheduleArtwork(games)
    return index
  })().finally(() => {refresh = undefined})
  return refresh
}

const server = createServer(async (req,res) => {
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  try {
    const supplied = Buffer.from(digest(req.headers.authorization ?? ''),'hex')
    const admin = timingSafeEqual(supplied,adminHash)
    if (!admin && !timingSafeEqual(supplied,tokenHash)) {res.writeHead(401).end();return}
    const url = new URL(req.url,'http://localhost')
    if (url.pathname === '/v1/settings' && ['GET','POST'].includes(req.method)) {
      if (!admin) {json(res,403,{error:'Connect using the library administrator token to change server settings.'});return}
      if (req.method === 'GET') {json(res,200,publicConfig());return}
      try {
        const {action,...values} = await readJson(req)
        if (action === 'test') await testArtwork()
        else if (action === 'rescan') {
          expires = 0
          await catalog()
        } else if (action === 'configure') await changeConfig(values)
        else throw new Error('Unknown settings action.')
        json(res,200,publicConfig())
      } catch (error) {json(res,400,{error:error.message})}
      return
    }
    if (url.pathname === '/v1/profile' && req.method === 'POST') {
      try {
        const body = await readJson(req,256*1024)
        json(res,200,await account(body.action,body,req.headers['x-profile-session']))
      } catch (error) {json(res,400,{error:error.message})}
      return
    }
    const saveId = url.pathname.match(/^\/v1\/saves\/([a-f0-9]{32})$/)?.[1]
    if (saveId && ['GET','POST'].includes(req.method)) {
      try {
        const all = await catalog()
        const save = all.get(saveId)
        if (save?.kind!=='Save') {json(res,404,{error:'Save file no longer exists.'});return}
        if (req.method==='POST') {
          if (!admin) {json(res,403,{error:'Use the library administrator token to manage saves.'});return}
          const {action,gameId} = await readJson(req)
          if (action==='backup') await backupSave(save)
          else if (action==='assign') {
            const game = all.get(gameId)
            if (gameId!==null && !['Game','Port','Recomp'].includes(game?.kind)) throw new Error('Choose a game in your library.')
            await assignSave(save,game)
            expires=0
          } else throw new Error('Unknown save action.')
        }
        json(res,200,{versions:saveVersions(saveId).map(({digest,...file})=>file)})
      } catch (error) {json(res,400,{error:error.message})}
      return
    }
    if (url.pathname === '/v1/artwork-preview' && req.method === 'GET') {
      const reference = url.searchParams.get('id')
      if (!isScreenMedia(reference) || !await serveRemoteArtwork(res,reference).catch(()=>false)) res.writeHead(404).end()
      return
    }
    const artworkId = url.pathname.match(/^\/v1\/artwork\/([a-f0-9]{32})$/)?.[1]
    if (artworkId && (req.method === 'GET' || req.method === 'POST')) {
      const entry = (await catalog()).get(artworkId)
      if (!entry || !['Game','Port','Recomp'].includes(entry.kind)) {res.writeHead(404).end();return}
      const variant = url.searchParams.get('variant') === 'wide' ? 'wide' : 'portrait'
      const query = (url.searchParams.get('q') ?? '').slice(0,120)
      let data
      try {
        if (req.method === 'POST') {
          if (req.headers['content-type']?.split(';')[0] !== 'application/json') {res.writeHead(415).end();return}
          let bytes = 0
          const chunks = []
          for await (const chunk of req) {
            bytes += chunk.length
            if (bytes > 4096) {res.writeHead(413).end();return}
            chunks.push(chunk)
          }
          const body = JSON.parse(Buffer.concat(chunks).toString())
          if (typeof body.review==='boolean') await reviewArtwork(entry.id,variant,body.review)
          else await setArtwork(entry,query,variant,body.url)
          data = {ok:true}
        } else {
          data = await artworkCandidates(entry,query,variant,url.searchParams.get('provider'))
        }
      } catch (error) {
        res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:error.message}))
        return
      }
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(data))
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {res.writeHead(405,{Allow:'GET, HEAD'}).end();return}
    if (url.pathname === '/v1/catalog') {
      const terms = searchWords((url.searchParams.get('q') ?? '').slice(0,160))
      const query = terms.join(' ')
      const sort = url.searchParams.get('sort')
      const page = Math.max(1,Math.min(100000,Number.parseInt(url.searchParams.get('page') ?? '',10) || 1))
      const system = url.searchParams.get('system')
      const kind = url.searchParams.get('kind')
      const suffixes = (url.searchParams.get('extensions') ?? '').split(',').filter(value=>/^[a-z0-9]{1,16}$/.test(value))
      const all = [...(await catalog()).values()]
      scheduleArtwork(all.filter(entry => ['Game','Port','Recomp'].includes(entry.kind)))
      const missing = url.searchParams.get('missing')
      const matches = all.filter(entry => {
        const art = artworkFor(entry.id)
        if (missing && (!['Game','Port','Recomp'].includes(entry.kind) ||
          (missing==='portrait' && (entry.cover || art.portrait)) ||
          (missing==='wide' && (entry.wideCover || art.wide)) ||
          (missing==='review' && !art.review.length))) return false
        if ((kind && kind !== entry.kind) || (system && system !== entry.system) ||
            (suffixes.length && !suffixes.includes(extname(entry.name).slice(1).toLowerCase()))) return false
        if (!terms.length) return true
        return terms.every(term => entry.search.some(word => word===term || !/^\d+$/.test(term) && word.startsWith(term)))
      })
      const items = url.searchParams.get('group')==='1' ?
        grouped(matches,(url.searchParams.get('regions') ?? 'Europe,USA,World,Japan').split(',').slice(0,8)) : matches
      const rank = item => {
        const title=searchWords(item.title).join(' ')
        return title===query ? 0 : (' '+title+' ').includes(' '+query+' ') ? 1 : 2
      }
      const newest = item => item.versions?.reduce((latest,entry)=>Math.max(latest,entry.updated),item.updated) ?? item.updated
      items.sort((a,b)=>(sort==='recent' ? newest(b)-newest(a) : sort!=='title' && query ? rank(a)-rank(b) : 0) ||
        a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
      const publicRecord = ({id,title,name,size,system,cover,wideCover,kind,updated}) => {
        const art = artworkFor(id)
        return {id,title,name,size,system,kind,updated,cover:!!(cover || wideCover || art.portrait || art.wide),
          wideCover:!!(wideCover || art.wide),artworkQuery:art.query,artworkReview:art.review.length ? art.review : undefined}
      }
      const providers = artworkProviders()
      const record = entry => ({...publicRecord(entry),artworkProviders:providers,versions:entry.versions?.map(publicRecord),
        saves:[...new Map((entry.versions ?? [entry]).flatMap(file=>file.saves).map(save=>[save.id,save])).values()]
          .sort((a,b)=>b.updated-a.updated).slice(0,12).map(publicRecord)})
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
        version:1,companionVersion:'1.13',systems:[...new Set(all.map(entry=>entry.system))].sort(),total:items.length,artworkAvailable:artworkAvailable(),
        items:items.slice((page-1)*24,page*24).map(record),
      }))
      return
    }
    const route = url.pathname.match(/^\/v1\/(files|covers|save-backups)\/([a-f0-9]{32})$/)
    const id = route?.[2]
    const backup = id && route[1]==='save-backups' ? await findBackup(id) : undefined
    const entry = backup ?? (id && route[1]!=='save-backups' ? (await catalog()).get(id) : undefined)
    if (!entry) {res.writeHead(404).end();return}
    if (route[1] === 'covers') {
      const art = artworkFor(id)
      const remote = url.searchParams.get('wide') === '1' ? art.wide ?? art.portrait : art.portrait ?? (!entry.cover ? art.wide : undefined)
      if (remote && req.method === 'GET' && await serveRemoteArtwork(res,remote).catch(()=>false)) return
    }
    const requested = route[1] === 'covers' ?
      (url.searchParams.get('wide') === '1' ? entry.wideCover ?? entry.cover : entry.cover ?? entry.wideCover) : entry.path
    const path = requested && await realpath(requested).catch(() => undefined)
    if (!path || (!backup && !within(path)) || path !== requested) {res.writeHead(404).end();return}
    const info = await stat(path)
    const mime = route[1] === 'covers' ? images.get(extname(path).toLowerCase()) : 'application/octet-stream'
    if (!info.isFile() || !mime || (route[1] === 'covers' && info.size > 4 * 1024 * 1024)) {res.writeHead(404).end();return}
    const etag = '"' + digest(id+'|'+info.size+'|'+info.mtimeMs+'|'+info.ctimeMs) + '"'
    let start = 0
    let end = info.size - 1
    const range = req.headers.range
    let partial = false
    if (range && (!req.headers['if-range'] || req.headers['if-range'] === etag)) {
      const match = range.match(/^bytes=(\d+)-(\d*)$/)
      start = match ? Number(match[1]) : Infinity
      end = match?.[2] ? Math.min(Number(match[2]),end) : end
      if (!Number.isSafeInteger(start) || start > end) {
        res.writeHead(416,{'Content-Range':'bytes */'+info.size}).end();return
      }
      partial = true
      res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+info.size)
    }
    res.writeHead(partial ? 206 : 200,{'Content-Type':mime,'Content-Length':end-start+1,
      'Accept-Ranges':'bytes',ETag:etag})
    if (req.method === 'HEAD' || !info.size) {res.end();return}
    await pipeline(createReadStream(path,{start,end}),res)
  } catch {
    if (res.headersSent) res.destroy()
    else res.writeHead(503).end()
  }
})
server.listen(Number(process.env.PORT ?? '8787'),process.env.BIND_HOST ?? '127.0.0.1')
setInterval(() => {if (artworkAvailable()) void catalog().catch(() => {})},60_000).unref()
