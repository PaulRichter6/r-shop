import { romExtensions, systems, type ArchiveCollection, type ArchiveFileEntry, type ArchiveItemsPage, type ArchiveResult, type ArchiveSearch, type Game, type System, type TorrentSource } from '../types.ts'
import { aliases, extension, identifySystem, normalize, parseFilename } from './names.ts'
import { validateCollections } from './addons.ts'
import { matchesExtension } from './search-tags.ts'

const origin = 'https://archive.org'
const pageSize = 12
const validIdentifier = /^[a-z\d][a-z\d._-]{0,199}$/i
const artworkExtensions = ['jpg','jpeg','png','webp']
const videoExtensions = ['mp4','webm']
const packs = /\b(?:collection|rom\s?set|complete set|pack|no intro|redump)\b/
type TextField = string | string[]
interface ArchiveFile { name: string; size?: string | number; source?: string; private?: string | boolean; licenseurl?: TextField }
interface ArchiveMetadata {
  title?: string
  mediatype?: string
  description?: TextField
  creator?: TextField
  date?: string
  subject?: TextField
  magnet?: TextField
  magnetlink?: TextField
  torrent?: TextField
}
interface ItemRecord { metadata?: ArchiveMetadata & { 'access-restricted-item'?: string | boolean }; files?: ArchiveFile[]; is_dark?: boolean }
interface SearchResponse { response?: { docs: { identifier: string; title?: string; mediatype?: string }[]; numFound: number } }
const list = (value?: TextField): string[] => Array.isArray(value) ? value.filter(item => typeof item === 'string') : typeof value === 'string' ? [value] : []
const clean = (value = '') => value.replace(/<br\s*\/?>|<\/p>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|apos|#39|nbsp);/g, entity => ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' '}[entity] ?? entity)).replace(/\s+/g, ' ').trim()
const isPrivate = (value?: string | boolean) => value === true || value === 'true' || value === '1'
export const assetUrl = (id: string, path: string) => origin + '/download/' + encodeURIComponent(id) + '/' + path.split('/').map(encodeURIComponent).join('/')
const quote = (term: string) => '"' + term.replace(/["\\]/g, '') + '"'
const consoleAliases = systems.flatMap(system => aliases[system].map(name => ({system,name})))
  .sort((a,b) => b.name.length - a.name.length)

function searchTitle(query:string, system?:System) {
  let title = normalize(query.slice(0,120))
  const console = consoleAliases.find(({name}) => title.startsWith(name + ' ') || title.endsWith(' ' + name))
  if (console) {
    title = title.startsWith(console.name + ' ')
      ? title.slice(console.name.length + 1)
      : title.slice(0,-console.name.length - 1)
  }
  return {title, system:system ?? console?.system}
}

function titleRank(title:string, query:string) {
  if (!query) return 0
  const candidate = normalize(title)
  if (candidate === query || candidate.replaceAll(' ','') === query.replaceAll(' ','')) return 0
  if ((' ' + candidate + ' ').includes(' ' + query + ' ')) return 1
  const words = new Set(candidate.split(' '))
  return query.split(' ').every(word => words.has(word)) ? 2 : Infinity
}

function cc0CoverIndex(files: ArchiveFile[]) {
  const covers = new Map<string, string[]>()
  for (const file of files) {
    const licenses = list(file.licenseurl)
    if (licenses.length !== 1 || !/^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?$/i.test(licenses[0].trim())) continue
    if (!artworkExtensions.includes(extension(file.name))) continue
    const path = file.name.split('/')
    if (path.some(segment => !segment || segment === '.' || segment === '..')) continue
    if (!path.slice(0,-1).some(segment => /^(?:covers?|boxarts?|named_boxarts)$/i.test(segment))) continue
    const title = parseFilename(file.name).normalized
    if (!title) continue
    const matches = covers.get(title) ?? []
    matches.push(file.name)
    covers.set(title,matches)
  }
  return covers
}

export class InternetArchiveService {
  private readonly fetcher: typeof fetch
  private catalog?: {
    key:string; games:Game[]; seen:Set<string>; indexPage:number; more:boolean;
    importsDone:boolean; unavailable:number; expression?:string
  }
  private readonly items = new Map<string, {data:ItemRecord; expires:number}>()
  constructor(fetcher: typeof fetch = (...args) => globalThis.fetch(...args)) { this.fetcher = fetcher }

  async searchItems(query: string, page: number, enabled: boolean, signal?: AbortSignal, extensions:string[] = []): Promise<ArchiveItemsPage> {
    const input = query.trim()
    if (/^https:\/\//i.test(input)) {
      const url = new URL(input)
      const id = url.pathname.match(/^\/(?:details|download)\/([^/]+)/)?.[1]
      if (url.host !== 'archive.org' || !id || !validIdentifier.test(id) || url.username || url.password)
        throw new Error('Paste an Internet Archive item link.')
      const {metadata} = await this.getItem(id,signal)
      const matches = !extensions.length || (await this.listItemFiles(id,signal)).some(file => matchesExtension(file.path,extensions))
      return {items:metadata && matches ? [{identifier:id,title:clean(list(metadata.title)[0]) || id,mediaType:metadata.mediatype}] : [],more:false}
    }
    if (!enabled || (!input && !extensions.length)) return {items:[],more:false}
    const terms = input.slice(0,150).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
    if (!terms.length && !extensions.length) return {items:[],more:false}
    const rows = 24
    const url = new URL('/advancedsearch.php',origin)
    url.search = new URLSearchParams({q:terms.length ? terms.map(quote).join(' AND ') : '*:*', rows:String(rows), page:String(page), output:'json'}).toString()
    for (const field of ['identifier','title','mediatype']) url.searchParams.append('fl[]',field)
    const {response} = await this.json<SearchResponse>(url,signal)
    if (!response || !Array.isArray(response.docs)) throw new Error('Internet Archive returned no search listing.')
    const items = response.docs.filter(item => typeof item.identifier === 'string' && validIdentifier.test(item.identifier))
      .map(item => ({identifier:item.identifier,title:clean(list(item.title)[0]) || item.identifier,mediaType:item.mediatype}))
    const more = page * rows < response.numFound
    if (!extensions.length) return {items,more}
    const matching:typeof items = []
    let failures = 0
    for (let start = 0; start < items.length; start += 4) {
      signal?.throwIfAborted()
      const checked = await Promise.all(items.slice(start,start+4).map(async item => {
        try {
          const files = await this.listItemFiles(item.identifier,signal)
          return files.some(file => matchesExtension(file.path,extensions)) ? item : undefined
        } catch {
          signal?.throwIfAborted()
          failures++
          return undefined
        }
      }))
      for (const item of checked) if (item) matching.push(item)
    }
    if (items.length && failures === items.length) throw new Error('The Archive file listings could not be checked.')
    return {items:matching,more}
  }

  async listItemFiles(identifier: string, signal?: AbortSignal): Promise<ArchiveFileEntry[]> {
    const data = await this.getItem(identifier,signal)
    if (!data.metadata || data.is_dark || isPrivate(data.metadata['access-restricted-item']) || !Array.isArray(data.files)) return []
    return data.files.flatMap(file => {
      if (typeof file?.name !== 'string' || isPrivate(file.private) || /[\\\u0000-\u001f\u007f]/.test(file.name) ||
          file.name.split('/').some(segment => !segment || segment === '.' || segment === '..')) return []
      const size = file.size === undefined ? undefined : Number(file.size)
      return [{path:file.name,size:Number.isSafeInteger(size) && Number(size) >= 0 ? size : undefined}]
    })
  }

  async search({ query, system, page = 1, general = true, collections }: ArchiveSearch, signal?: AbortSignal,
    progress?:(result:ArchiveResult)=>void): Promise<ArchiveResult> {
    const current = Math.max(1, Math.floor(page))
    const direct = query.trim().match(/^https:\/\/archive\.org\/(?:details|download)\/([a-z\d._-]+)\/?$/i)
    const offset = (current-1)*pageSize
    const end = offset + pageSize
    if (direct) {
      const games = await this.getGames(direct[1],system,signal)
      return {games:games.slice(offset,end),hasNext:games.length>end,page:current,pageSize,unavailable:0}
    }
    const target = searchTitle(query,system)
    const imported = validateCollections(collections).filter(entry => !target.system || !entry.system || entry.system === target.system)
    const hints = new Map(imported.map(entry => [entry.identifier,entry.system]))
    const terms = target.title.split(' ').filter(Boolean)
    const consoleTerms = target.system ? aliases[target.system] : Object.values(aliases).flat()
    const scope = '(collection:softwarelibrary_console OR collection:consolelivingroom OR subject:homebrew OR subject:"public domain" OR (' + consoleTerms.map(name => 'subject:' + quote(name) + ' OR title:' + quote(name)).join(' OR ') + '))'
    const url = new URL('/advancedsearch.php', origin)
    const fetchPage = (expression:string, at:number, rows = pageSize) => {
      const request = new URL(url)
      request.search = new URLSearchParams({q:'mediatype:software AND ' + expression, output:'json',
        rows:String(rows), page:String(at), 'fl[]':'identifier'}).toString()
      return this.json<SearchResponse>(request,signal)
    }
    const titleQuery = 'title:' + quote(target.title)
    const platformHints = target.system ? [
      ...consoleTerms.flatMap(name => ['subject:' + quote(name), 'title:' + quote(name)]),
      ...romExtensions[target.system].filter(ext => ext !== 'iso').map(ext => 'title:' + quote(ext)),
    ] : []
    const key = JSON.stringify([target.title,target.system,general,imported])
    const state = this.catalog?.key === key ? this.catalog : {
      key,games:[],seen:new Set<string>(),indexPage:1,more:general,importsDone:false,unavailable:0,expression:undefined,
    }
    this.catalog = state
    const snapshot = (additional:Game[] = []):ArchiveResult => {
      const games = additional.length ? [...state.games,...additional] : state.games
      return {games:games.slice(offset,end),hasNext:games.length>end,page:current,pageSize,unavailable:state.unavailable}
    }
    const scan = async (sources:ArchiveCollection[]) => {
      const pending = new Set<string>()
      const additions:Game[] = []
      let failures = 0
      for (let start = 0; start < sources.length; start += 4) {
        signal?.throwIfAborted()
        const batch = sources.slice(start,start+4).filter(({identifier}) => {
          if (state.seen.has(identifier) || pending.has(identifier)) return false
          pending.add(identifier)
          return true
        })
        const listings = await Promise.all(batch.map(async ({identifier,system:sourceSystem}) => {
          try {
            const hint = sourceSystem ?? hints.get(identifier)
            return await this.getGames(identifier,target.system ?? hint,signal,hint)
          } catch {
            signal?.throwIfAborted()
            failures++
            return []
          }
        }))
        signal?.throwIfAborted()
        const matches = listings.flat().map(game => ({game,rank:titleRank(game.title,target.title)}))
          .filter(match => Number.isFinite(match.rank)).sort((a,b) => a.rank-b.rank).map(match => match.game)
        additions.push(...matches)
        if (matches.length && additions.length > Math.max(0,offset-state.games.length)) progress?.(snapshot(additions))
      }
      signal?.throwIfAborted()
      for (const identifier of pending) state.seen.add(identifier)
      for (const game of additions) state.games.push(game)
      state.unavailable += failures
    }
    const fetchIndex = async () => {
      let expression = state.expression ?? (target.title && platformHints.length
        ? titleQuery + ' AND (' + platformHints.join(' OR ') + ')'
        : target.title ? titleQuery : scope)
      let payload = await fetchPage(expression,state.indexPage)
      if (!state.expression && target.title && platformHints.length && payload.response?.numFound === 0) {
        expression = titleQuery
        payload = await fetchPage(expression,1)
      }
      if (!state.expression && target.title && payload.response?.numFound === 0) {
        expression = [scope,...terms.map(quote)].join(' AND ')
        payload = await fetchPage(expression,1)
      }
      if (!Array.isArray(payload.response?.docs)) throw new Error('Internet Archive returned an unexpected search response.')
      await scan(payload.response.docs.map(doc => ({identifier:doc.identifier})))
      state.more = payload.response.docs.length > 0 && state.indexPage * pageSize < payload.response.numFound
      state.indexPage++
      state.expression = expression
    }
    if (!state.importsDone) {
      if (state.more && state.indexPage === 1) {
        try { await fetchIndex() }
        catch (error) {
          signal?.throwIfAborted()
          if (!imported.length) throw error
          await scan(imported)
          if (state.games.length) return {...snapshot(),unavailable:state.unavailable+1}
          throw error
        }
      }
      await scan(imported)
      state.importsDone = true
    }
    while (state.more && state.games.length <= end) await fetchIndex()
    signal?.throwIfAborted()
    if (!state.games.length && state.unavailable && state.unavailable >= state.seen.size)
      throw new Error('Internet Archive could not load these item listings.')
    return snapshot()
  }

  private async getItem(identifier:string, signal?:AbortSignal) {
    if (!validIdentifier.test(identifier)) throw new Error('Invalid Internet Archive item identifier.')
    signal?.throwIfAborted()
    const cached = this.items.get(identifier)
    const data = cached && cached.expires > Date.now() ? cached.data :
      await this.json<ItemRecord>(new URL('/metadata/' + encodeURIComponent(identifier), origin), signal)
    if (data !== cached?.data) {
      this.items.delete(identifier)
      if (this.items.size >= 64) this.items.delete(this.items.keys().next().value!)
      this.items.set(identifier,{data,expires:Date.now() + 60_000})
    }
    return data
  }

  async getGames(identifier: string, filter?: System, signal?: AbortSignal, sourceSystem?:System): Promise<Game[]> {
    const data = await this.getItem(identifier,signal)
    if (!data.metadata || !Array.isArray(data.files)) return []
    if (data.is_dark || isPrivate(data.metadata['access-restricted-item'])) return []
    const metadata = data.metadata
    const files = data.files.filter(file => typeof file.name === 'string' && !isPrivate(file.private))
    const torrent = files.find(file => file.name.endsWith('_archive.torrent')) ?? files.find(file => extension(file.name) === 'torrent')
    const magnet = [...list(metadata.magnet), ...list(metadata.magnetlink), ...list(metadata.torrent)].find(link => /^magnet:\?xt=urn:btih:[a-z\d]{32,40}(?:&|$)/i.test(link))
    const source: TorrentSource | undefined = magnet ? {kind:'magnet', uri:magnet} : torrent ? {kind:'torrent', url:assetUrl(identifier, torrent.name)} : undefined
    const itemTitle = clean(metadata.title ?? identifier)
    const itemContext = [itemTitle, identifier, ...list(metadata.subject)].join(' ')
    const itemSystem = sourceSystem ?? identifySystem(itemContext)
    const screenshots = files.filter(file => artworkExtensions.includes(extension(file.name)) && !file.name.includes('__ia_thumb')).slice(0, 8).map(file => assetUrl(identifier, file.name))
    const video = files.find(file => videoExtensions.includes(extension(file.name)))
    const covers = cc0CoverIndex(files)
    const games = new Map<string, Game>()
    for (const file of files) {
      const ext = extension(file.name)
      const sameExt = systems.filter(system => romExtensions[system].includes(ext))
      const contextualSystem = identifySystem(file.name) ?? itemSystem
      const compressed = ext === 'zip' || ext === '7z'
      const system = sameExt.length === 1 ? sameExt[0] : contextualSystem
      if (!system || (filter && system !== filter) || (!sameExt.includes(system) && !compressed)) continue
      const parsed = parseFilename(file.name)
      if (!parsed.normalized || (compressed && packs.test(parsed.normalized))) continue
      const key = system + ':' + parsed.normalized
      let game = games.get(key)
      if (!game) {
        const matches = covers.get(parsed.normalized)
        const cover = matches?.length === 1 ? assetUrl(identifier, matches[0]) : undefined
        game = {
          id:identifier + ':' + key, title:parsed.title, system,
          developer:clean(list(metadata.creator)[0]) || undefined, year:metadata.date?.match(/^\d{4}/)?.[0],
          description:clean(list(metadata.description).join(' ')).slice(0, 850) || 'Archived in ' + itemTitle + '.',
          artwork:cover ?? new URL('/services/img/' + identifier, origin).href,
          openArchiveCover:cover ? true : undefined,
          screenshots, video:video ? assetUrl(identifier, video.name) : undefined,
          archive:{ identifier, source, versions:[] },
        }
        games.set(key, game)
      }
      const size = file.size === undefined ? undefined : Number(file.size)
      game.archive?.versions.push({ path:file.name, size:Number.isSafeInteger(size) && (size ?? 0) >= 0 ? size : undefined, region:parsed.region, languages:parsed.languages })
    }
    return [...games.values()]
  }

  private async json<T>(url: URL, signal?: AbortSignal): Promise<T> {
    const timeout = AbortSignal.timeout(20_000)
    const reply = await this.fetcher(url, { signal:signal ? AbortSignal.any([signal, timeout]) : timeout })
    if (!reply.ok) throw new Error('Internet Archive returned HTTP ' + reply.status + '.')
    return await reply.json() as T
  }
}
