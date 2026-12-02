import { normalize } from './names.ts'
import type { LibraryArtworkResult, LibraryArtworkVariant } from '../types.ts'

interface Match {id:number; name:string}
interface Grid {url:string; thumb?:string; width:number; height:number; score:number}
const allowedImage = (url:unknown,kind:'grid'|'hero') => typeof url==='string' &&
  new RegExp('^https://cdn2?\\.steamgriddb\\.com/(?:file/sgdb-cdn/)?'+kind+'/[a-z0-9_.-]+\\.(?:png|jpe?g|webp)$','i').test(url)

export async function withDeviceArtwork(
  server:()=>Promise<LibraryArtworkResult>, device:()=>Promise<LibraryArtworkResult | undefined>
) {
  let result:LibraryArtworkResult
  try {result=await server()}
  catch (error) {
    if (!(error instanceof Error) || !/^(?:Choose and save a provider|Set up an artwork provider) in Settings/.test(error.message))
      throw error
    const fallback=await device()
    if (fallback) return fallback
    throw error
  }
  return result.choices.length ? result : await device() ?? result
}

export class SteamGridArtwork {
  private readonly covers = new Map<string,Promise<string | undefined>>()
  private pending = Promise.resolve()
  private unavailableUntil = 0
  private readonly request: <T>(path:string)=>Promise<T[]>

  constructor(request: <T>(path:string)=>Promise<T[]>) { this.request = request }

  clear() {this.covers.clear();this.unavailableUntil = 0}

  async search(title:string,variant:LibraryArtworkVariant):Promise<LibraryArtworkResult> {
    const query=title.trim().slice(0,120)
    const term=normalize(query)
    if (!term) return {query,choices:[],provider:'steamgriddb'}
    const matches=(await this.request<Match>('search/autocomplete/'+encodeURIComponent(term)))
      .filter(game=>Number.isSafeInteger(game.id) && game.id>0 && typeof game.name==='string')
    matches.sort((a,b)=>Number(normalize(b.name)===term)-Number(normalize(a.name)===term))
    const kind=variant==='wide' ? 'hero' : 'grid'
    const alternate=kind==='hero' ? 'grid' : 'hero'
    const choices:LibraryArtworkResult['choices']=[]
    for (const game of [...new Map(matches.map(game=>[game.id,game])).values()].slice(0,3)) {
      const load = async (type:'grid'|'hero') => {
        const rows=await this.request<Grid>((type==='hero' ? 'heroes' : 'grids')+'/game/'+game.id)
        const fits=(row:Grid) => variant==='wide' ? row.width>row.height : row.height>row.width
        return rows.filter(row=>allowedImage(row.url,type))
          .sort((a,b)=>Number(fits(b))-Number(fits(a))||(b.score || 0)-(a.score || 0))
          .map(row=>({url:row.url,thumb:allowedImage(row.thumb,type) ? row.thumb! : row.url,title:game.name}))
      }
      const preferred=await load(kind)
      const options=preferred.length < 4 ? [...preferred,...await load(alternate)] : preferred
      for (const choice of options.slice(0,18)) {
        if (!choices.some(existing=>existing.url===choice.url)) choices.push(choice)
      }
    }
    return {query,choices,provider:'steamgriddb',
      ...(!choices.length ? {emptyReason:matches.length ? 'images' as const : 'title' as const} : {})}
  }

  cover(title:string):Promise<string | undefined> {
    const key = normalize(title)
    if (!key || Date.now() < this.unavailableUntil) return Promise.resolve(undefined)
    const cached = this.covers.get(key)
    if (cached) return cached
    const task = this.pending.then(async () => {
      if (Date.now() < this.unavailableUntil) return undefined
      const matches = (await this.request<Match>('search/autocomplete/' + encodeURIComponent(key.slice(0,120).trimEnd())))
        .filter(match => typeof match.name === 'string' && normalize(match.name) === key && Number.isSafeInteger(match.id) && match.id > 0)
      const ids = [...new Set(matches.map(match => match.id))]
      if (ids.length !== 1) return undefined
      const covers = await this.request<Grid>('grids/game/' + ids[0])
      const best=covers.filter(grid => grid.height >= grid.width && allowedImage(grid.url,'grid'))
        .sort((a,b) => Number(b.width === 600 && b.height === 900) - Number(a.width === 600 && a.height === 900) ||
          (b.score || 0) - (a.score || 0))[0]
      return best && (allowedImage(best.thumb,'grid') ? best.thumb : best.url)
    }).catch(() => {
      this.unavailableUntil = Date.now() + 60_000
      this.covers.delete(key)
      return undefined
    })
    this.pending = task.then(() => {})
    if (this.covers.size >= 250) this.covers.delete(this.covers.keys().next().value!)
    this.covers.set(key,task)
    return task
  }
}
