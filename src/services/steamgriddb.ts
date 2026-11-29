import { normalize } from './names.ts'

interface Match {id:number; name:string}
interface Grid {url:string; width:number; height:number; score:number}

export class SteamGridArtwork {
  private readonly covers = new Map<string,Promise<string | undefined>>()
  private pending = Promise.resolve()
  private unavailableUntil = 0
  private readonly request: <T>(path:string)=>Promise<T[]>

  constructor(request: <T>(path:string)=>Promise<T[]>) { this.request = request }

  clear() {this.covers.clear();this.unavailableUntil = 0}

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
      return covers.filter(grid => grid.height > grid.width && typeof grid.url === 'string' &&
        /^https:\/\/cdn\.steamgriddb\.com\/grid\/[a-z0-9_.-]+\.(?:png|jpe?g|webp)$/i.test(grid.url))
        .sort((a,b) => Number(b.width === 600 && b.height === 900) - Number(a.width === 600 && a.height === 900) ||
          (b.score || 0) - (a.score || 0))[0]?.url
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
