import { SYSTEM_ART, type ArtRecord } from './systems-art.ts'
import type { Game } from '../types.ts'
import { normalize, parseFilename } from './names.ts'

interface GitTree { tree?: {path:string; sha:string; type:string}[]; truncated?: boolean }
const types = ['Named_Boxarts', 'Named_Snaps'] as const
type Kind = typeof types[number]

function distance(a: string, b: string): number {
  let previous = Array.from({length:b.length + 1}, (_, index) => index)
  for (let i = 0; i < a.length; i++) {
    const row = [i + 1]
    for (let j = 0; j < b.length; j++) row.push(Math.min(row[j] + 1, previous[j + 1] + 1, previous[j] + Number(a[i] !== b[j])))
    previous = row
  }
  return previous[b.length]
}

function closest(names: string[], game: Game): string | undefined {
  const title = normalize(game.title)
  const wanted = game.archive?.versions.map(version => version.region) ?? []
  const max = title.length < 8 ? 0 : Math.min(2, Math.floor(title.length * .12))
  let winner: string | undefined
  let best = Infinity
  let bestTitle: string | undefined
  let ambiguous = false
  for (const name of names) {
    const candidate = parseFilename(name)
    if (Math.abs(candidate.normalized.length - title.length) > max) continue
    const difference = distance(candidate.normalized, title)
    if (difference > max) continue
    const score = difference * 2 + Number(!wanted.includes(candidate.region))
    if (score < best) {
      winner = name
      best = score
      bestTitle = candidate.normalized
      ambiguous = false
    } else if (score === best && candidate.normalized !== bestTitle) {
      ambiguous = true
    }
  }
  return ambiguous ? undefined : winner
}

export class LibretroArtwork {
  private readonly indexes = new Map<string, Promise<Record<Kind,string[]>>>()

  async cover(game:Game): Promise<string | undefined> {
    if (game.openArchiveCover || !game.system || !game.archive) return undefined
    const art = SYSTEM_ART[game.system]
    if (!art) return undefined
    const names = await this.index(art,'Named_Boxarts').catch(() => [])
    const name = closest(names,game)
    return name ? 'https://thumbnails.libretro.com/' + [art.name,'Named_Boxarts',name].map(encodeURIComponent).join('/') : undefined
  }

  async enrich(game: Game): Promise<Game> {
    if (!game.system || !game.archive) return game
    const art = SYSTEM_ART[game.system]
    if (!art) return game
    const links = await Promise.all(types.map(async kind => {
      if (kind === 'Named_Boxarts' && game.openArchiveCover) return undefined
      const names = await this.index(art, kind).catch(() => [])
      const name = closest(names, game)
      return name ? 'https://thumbnails.libretro.com/' + [art.name, kind, name].map(encodeURIComponent).join('/') : undefined
    }))
    return {...game, artwork:links[0] ?? game.artwork, screenshots:links[1] ? [links[1], ...(game.screenshots ?? [])] : game.screenshots}
  }

  private async index(art: ArtRecord, kind: Kind) {
    const key = art.repository
    const cached = this.indexes.get(key)
    if (cached) return (await cached)[kind]
    const promise = this.load(art)
    this.indexes.set(key,promise)
    try {return (await promise)[kind]}
    catch (error) {this.indexes.delete(key);throw error}
  }

  private async load(art: ArtRecord): Promise<Record<Kind,string[]>> {
    const key = 'rshop-art-index-v1:' + art.repository
    let stored: {at:number; names:Record<Kind,string[]>} | undefined
    try {
      stored = JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null') ?? undefined
      if (stored && Date.now() - stored.at < 7*24*60*60_000) return stored.names
    } catch {}
    const base = 'https://api.github.com/repos/libretro-thumbnails/' + art.repository + '/git/trees/'
    const get = async (ref: string, recursive = false) => {
      const reply = await fetch(base + encodeURIComponent(ref) + (recursive ? '?recursive=1' : ''), {signal:AbortSignal.timeout(4500)})
      if (!reply.ok) throw new Error('Artwork index unavailable.')
      return await reply.json() as GitTree
    }
    try {
      const root = await get('master',true)
      const names:Record<Kind,string[]> = {Named_Boxarts:[],Named_Snaps:[]}
      if (!Array.isArray(root.tree)) throw new Error('Artwork index is invalid.')
      await Promise.all(types.map(async kind => {
        const prefix = kind + '/'
        const folder = root.tree!.find(entry => entry.path === kind)
        const files = root.truncated ? (folder ? (await get(folder.sha)).tree ?? [] : []) : root.tree!
        names[kind] = files.filter(entry => entry.type === 'blob' && entry.path.endsWith('.png') &&
          (root.truncated || entry.path.startsWith(prefix)))
          .map(entry => root.truncated ? entry.path : entry.path.slice(prefix.length))
      }))
      try {globalThis.localStorage?.setItem(key,JSON.stringify({at:Date.now(),names}))} catch {}
      return names
    } catch (error) {
      if (stored) return stored.names
      throw error
    }
  }
}
