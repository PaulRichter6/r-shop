import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { titleKey } from './classify.mjs'

import { config, configured, stateStore } from './state.mjs'
import { isScreenMedia, screenChoices, screenGames, screenImage, testScreenScraper } from './screenscraper.mjs'

const store = await stateStore('artwork',{})
const maxBytes = 4*1024*1024
const validImage = url => typeof url === 'string' &&
  /^https:\/\/cdn2?\.steamgriddb\.com\/(?:file\/sgdb-cdn\/)?(?:grid|hero)\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(url)
const validRef = url => validImage(url) || isScreenMedia(url)
const state = id => store.get()[id]
const save = (id,update) => store.change(records => ({...records,[id]:update(records[id] ?? {})}))
let availableAfter = 0
async function api(path) {
  const token = config().steamKey
  if (!token) throw new Error('Add your SteamGridDB API key in Sources.')
  if (Date.now() < availableAfter) throw new Error('SteamGridDB is temporarily rate limited. Try again later.')
  let response
  try {
    response = await fetch('https://www.steamgriddb.com/api/v2/'+path,{
      headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(7000),
    })
  } catch {throw new Error('The library server could not reach SteamGridDB. Check its internet connection and DNS.')}
  if (response.status === 429) availableAfter = Date.now()+60_000
  if (response.status === 404 && /^(?:heroes|grids)\/game\//.test(path)) return []
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? 'SteamGridDB rejected the server API key.' : 'SteamGridDB returned status '+response.status+'.')
  const payload = await response.json()
  if (!payload.success || !Array.isArray(payload.data)) throw new Error('SteamGridDB did not return artwork.')
  return payload.data
}
const stem = title => title.replace(/\([^)]*\)|\[[^\]]*\]/g,'').replace(/_/g,' ').replace(/\s+/g,' ').trim()
async function ids(query) {
  const terms = query.replace(/[^\p{L}\p{M}\p{N} .'-]/gu,' ').trim().slice(0,120)
  return (await api('search/autocomplete/'+encodeURIComponent(terms))).filter(item =>
    Number.isSafeInteger(item.id) && item.id>0 && typeof item.name === 'string')
}
async function images(gameId, variant, endpoint, manual) {
  const fits = item => variant === 'wide' ? item.width>item.height : item.height>item.width
  return (await api(endpoint+'/game/'+gameId+'?types=static&nsfw=false&humor=false&epilepsy=false'))
    .filter(item => validImage(item.url) && (manual || fits(item) || variant === 'portrait' && item.height===item.width))
    .sort((a,b) => Number(fits(b))-Number(fits(a))||(b.score ?? 0)-(a.score ?? 0)).map(item=>({
      url:item.url,thumb:validImage(item.thumb) ? item.thumb : item.url,
    }))
}

export const artworkAvailable = () => configured(config().provider)
export const artworkProviders = () => ['steamgriddb','screenscraper'].filter(configured)
  .sort((a,b)=>Number(b===config().provider)-Number(a===config().provider))
export async function testArtwork() {
  const {provider} = config()
  if (!configured(provider)) throw new Error('Add credentials for the selected artwork provider.')
  if (provider === 'screenscraper') await testScreenScraper()
  else await ids('Super Mario')
}
export const artworkFor = id => {
  const {portrait,wide,query,review} = state(id) ?? {}
  return {portrait:validRef(portrait) ? portrait : undefined,wide:validRef(wide) ? wide : undefined,
    query:typeof query === 'string' ? query : undefined,review:Array.isArray(review) ? review : []}
}
const gamesFor = (provider,term,entry) => provider === 'screenscraper' ? screenGames(term,entry.system) : ids(term)
async function choicesFor(provider,game,variant,manual=false) {
  if (provider === 'screenscraper') return screenChoices(game,variant)
  const endpoint = variant === 'wide' ? 'heroes' : 'grids'
  const primary = await images(game.id,variant,endpoint,manual)
  const options = manual && primary.length < 4
    ? [...primary,...await images(game.id,variant, endpoint === 'heroes' ? 'grids' : 'heroes',true)] : primary
  return [...new Map(options.map(image => [image.url,image])).values()].slice(0,manual ? 18 : 1)
    .map(image => ({...image,title:game.name}))
}
export async function artworkCandidates(entry,query,variant,requested) {
  const available = artworkProviders()
  const provider = requested || available[0]
  if (!provider || !available.includes(provider))
    throw new Error('Choose and save a provider in Settings → Sources → Library server → Library artwork.')
  const term = query.trim() || artworkFor(entry.id).query || stem(entry.title)
  const games = (await gamesFor(provider,term,entry)).slice(0,3)
  const choices = []
  for (const game of games) choices.push(...await choicesFor(provider,game,variant,true))
  return {query:term,choices,provider}
}
export async function setArtwork(entry,query,variant,url) {
  const steam = validImage(url)
  if (!steam && !isScreenMedia(url,variant)) throw new Error('Select artwork from the search results.')
  if (isScreenMedia(url) && !await cachedScreenImage(url,true)) throw new Error('Could not download the selected artwork.')
  await save(entry.id,previous=>({...previous,[variant]:url,query:query.trim().slice(0,120),manual:true,
    review:(previous.review ?? []).filter(value=>value!==variant)}))
}
export async function reviewArtwork(id,variant,flagged) {
  await save(id,previous=>{
    const review=new Set(previous.review ?? [])
    if (flagged) review.add(variant)
    else review.delete(variant)
    return {...previous,review:[...review]}
  })
}

async function downloadImage(image,limit=maxBytes) {
  const mime = image?.headers.get('content-type')?.split(';')[0]
  if (!image?.ok || !['image/png','image/jpeg','image/webp'].includes(mime) ||
      Number(image.headers.get('content-length')) > limit || !image.body) {
    await image?.body?.cancel()
    return undefined
  }
  const reader = image.body.getReader()
  const chunks = []
  let bytes = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      bytes += part.value.length
      if (bytes > limit) return undefined
      chunks.push(part.value)
    }
    return bytes ? {mime,body:Buffer.concat(chunks,bytes)} : undefined
  } finally {await reader.cancel().catch(() => {})}
}

const mediaDir = resolve(process.env.LIBRARY_STATE_DIR ?? '.rshop-state','media')
const recent = new Map()
const requests = new Map()
async function cachedScreenImage(reference,persist = false) {
  const path = join(mediaDir,createHash('sha256').update(reference).digest('hex'))
  const saved = await readFile(path).catch(error=>{if(error.code!=='ENOENT') throw error})
  if (saved) {
    const boundary = saved.indexOf(10)
    const mime = saved.subarray(0,boundary).toString()
    if (['image/png','image/jpeg','image/webp'].includes(mime) && saved.length <= maxBytes+20)
      return {mime,body:saved.subarray(boundary+1)}
  }
  if (!recent.has(reference) && !requests.has(reference)) {
    if (requests.size >= 24) return undefined
    const job = queueScreenMedia(reference)
    requests.set(reference,job)
  }
  const result = recent.get(reference) ?? await requests.get(reference)
  if (result && persist) {
    await mkdir(mediaDir,{recursive:true})
    await writeFile(path,Buffer.concat([Buffer.from(result.mime+'\n'),result.body]),{mode:0o600})
  }
  return result
}
let mediaQueue = Promise.resolve()
function queueScreenMedia(reference) {
  const job = mediaQueue.catch(()=>{}).then(async () => {
    const result = await downloadImage(await screenImage(reference))
    if (result) {
      recent.set(reference,result)
      if (recent.size > 12) recent.delete(recent.keys().next().value)
    }
    return result
  }).finally(()=>requests.delete(reference))
  mediaQueue = job
  return job
}

async function steamImage(url) {
  const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(8000)})
  const target=response.headers.get('location')
  if (response.status>=300 && response.status<400 && validImage(target)) {
    await response.body?.cancel()
    return fetch(target,{redirect:'error',signal:AbortSignal.timeout(8000)})
  }
  return response
}
export async function serveRemoteArtwork(res,url) {
  const image = isScreenMedia(url) ? await cachedScreenImage(url) :
    validImage(url) ? await downloadImage(await steamImage(url),32*1024*1024) : undefined
  if (!image) return false
  res.writeHead(200,{'Content-Type':image.mime,'Content-Length':image.body.length}).end(image.body)
  return true
}

let scanning = false
let retryAt = 0
export function scheduleArtwork(entries) {
  const {provider,automatic} = config()
  if (!automatic || !artworkAvailable() || scanning || Date.now() < retryAt) return
  const missing = entries.filter(entry => {
    const saved = state(entry.id)
    return !saved?.manual && ((!entry.cover && !saved?.portrait) || (!entry.wideCover && !saved?.wide)) &&
      (saved?.checkedProvider !== provider || Date.now()-(saved?.checked ?? 0)>7*86400_000)
  }).slice(0,12)
  if (!missing.length) return
  scanning = true
  void (async () => {
    for (const entry of missing) {
      if (provider !== config().provider || !config().automatic) break
      const previous = state(entry.id)
      if (previous?.manual) continue
      const query = previous?.query || stem(entry.title)
      if (!query) continue
      const matches = (await gamesFor(provider,query,entry)).filter(game =>
        (game.names ?? [game.name]).some(name=>titleKey(name)===titleKey(query)))
      const unique = [...new Map(matches.map(game=>[game.id,game])).values()]
      let portrait,wide
      if (unique.length === 1) {
        if (!entry.cover && !previous?.portrait) portrait = (await choicesFor(provider,unique[0],'portrait'))[0]?.url
        if (!entry.wideCover && !previous?.wide) wide = (await choicesFor(provider,unique[0],'wide'))[0]?.url
        if (isScreenMedia(portrait) && !await cachedScreenImage(portrait,true)) portrait = undefined
        if (isScreenMedia(wide) && !await cachedScreenImage(wide,true)) wide = undefined
      }
      if (provider !== config().provider || !config().automatic) break
      await save(entry.id,value=>value.manual ? value : {...value,query,checked:Date.now(),checkedProvider:provider,
        portrait:value.portrait ?? portrait,wide:value.wide ?? wide})
      await delay(350)
    }
  })().catch(() => {retryAt=Date.now()+60_000}).finally(() => {scanning=false})
}
