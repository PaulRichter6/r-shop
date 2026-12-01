import { config } from './state.mjs'

const origin = 'https://api.screenscraper.fr'
const systems = {'Mega Drive':1,'Master System':2,SNES:4,'Game Boy':9,GBC:10,GBA:12,
  GameCube:13,N64:14,DS:15,'Wii U':18,'3DS':17,Saturn:22,NES:3,Dreamcast:23,'Game Gear':21,
  'Sega CD':20,PlayStation:57,'PlayStation 2':58,PSP:61,'PS Vita':62,Wii:16,'TurboGrafx-16':31,
  'Atari 2600':26,Arcade:75,'Neo Geo':142,Amiga:64,'Commodore 64':66,'MS-DOS':135,Switch:225,'PICO-8':234}
const format = {portrait:['box-2d','box-2d-side','box-3d'],wide:['fanart','ss','sstitle','screenmarquee','marquee']}
const mediaId = /^ss:([1-9]\d{0,7}):([1-9]\d{0,9}):([a-z0-9_()-]{1,60})$/i
const mediaType = /^([a-z0-9-]+)(?:\([a-z0-9_-]{1,20}\))?$/i
export function isScreenMedia(value,variant) {
  const reference = typeof value === 'string' && value.match(mediaId)
  const type = reference && reference[3].match(mediaType)?.[1].toLowerCase()
  return !!type && (variant ? format[variant] : Object.values(format).flat()).includes(type)
}
let availableAfter = 0

async function request(path,params = {}) {
  const s = config()
  if (!(s.screenDevId && s.screenDevPassword && s.screenUser && s.screenPassword))
    throw new Error('Add your ScreenScraper developer and account credentials in Sources.')
  if (Date.now() < availableAfter) throw new Error('ScreenScraper rate limit reached. Try again later.')
  const url = new URL('/api2/'+path+'.php',origin)
  url.search = new URLSearchParams({devid:s.screenDevId,devpassword:s.screenDevPassword,softname:'rShop',
    ssid:s.screenUser,sspassword:s.screenPassword,output:'json',...params})
  let response
  try {response = await fetch(url,{headers:{Accept:path === 'mediaJeu' ? 'image/*' : 'application/json'},
    redirect:'error',signal:AbortSignal.timeout(8000)})}
  catch {throw new Error('Could not reach ScreenScraper.')}
  if ([429,430,431].includes(response.status)) availableAfter = Date.now()+(response.status === 429 ? 60_000 : 60*60_000)
  if (response.status === 404) {await response.body?.cancel();return undefined}
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error([401,403].includes(response.status) ? 'ScreenScraper rejected the credentials or account access.' :
      'ScreenScraper returned status '+response.status+'.')
  }
  return response
}

export async function testScreenScraper() {
  availableAfter = 0
  const result = await (await request('ssuserInfos'))?.json()
  if (!result?.response?.ssuser?.id) throw new Error('ScreenScraper did not recognize this account.')
}
export async function screenGames(query,system) {
  const systemId = systems[system]
  const response = await request('jeuRecherche',{recherche:query,...(systemId ? {systemeid:String(systemId)} : {})})
  const payload = (await response?.json())?.response?.jeux
  if (!Array.isArray(payload)) return []
  return payload.flatMap(game => {
    const id = Number(game.id)
    const group = Number(game.systeme?.id ?? systemId)
    const names = Array.isArray(game.noms) ? game.noms.map(name => name.text).filter(name => typeof name === 'string') : []
    if (!Number.isSafeInteger(id) || id<1 || !Number.isSafeInteger(group) || group<1 ||
      (systemId && group!==systemId) || !names.length) return []
    return [{id,group,name:names[0],names,media:game.medias}]
  })
}
export async function screenChoices(game,variant) {
  if (!Array.isArray(game.media) || !game.media.length) {
    const response = await request('jeuInfos',{gameid:String(game.id),systemeid:String(game.group)})
    game.media = (await response?.json())?.response?.jeu?.medias ?? []
  }
  const rows = game.media
  if (!Array.isArray(rows)) return []
  const choices = new Map()
  for (const row of rows) {
    const type = String(row.type).toLowerCase()
    if (!format[variant].includes(type)) continue
    let media = type
    try {
      const url = new URL(row.url)
      if (url.protocol==='https:' && ['api.screenscraper.fr','www.screenscraper.fr','screenscraper.fr'].includes(url.hostname))
        media = url.searchParams.get('media') || type
    } catch {}
    const id = 'ss:'+game.group+':'+game.id+':'+media
    if (!isScreenMedia(id,variant)) continue
    const region = /^[a-z0-9]{2,5}$/i.test(row.region ?? '') ? row.region : ''
    choices.set(id,{url:id,rank:format[variant].indexOf(type),region})
  }
  return [...choices.values()].sort((a,b)=>a.rank-b.rank || Number(b.region==='wor')-Number(a.region==='wor')).slice(0,6)
    .map(({url,region})=>({url,thumb:'/library-artwork-preview/'+encodeURIComponent(url),title:game.name+(region ? ' · '+region.toUpperCase() : '')}))
}
export function screenImage(reference) {
  const [,systemeid,jeuid,media] = reference.match(mediaId) ?? []
  return media ? request('mediaJeu',{systemeid,jeuid,media}) : undefined
}
