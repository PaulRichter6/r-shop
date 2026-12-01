import { romExtensions, systems, type ArchiveCollection, type ArchiveFileEntry, type ArchiveFileSearch, type ArchiveItem, type ArchiveItemsPage, type ArchiveResult, type ArchiveSearch, type Game, type System, type TorrentSource } from '../types.ts'
import { aliases, extension, identifySystem, normalize, parseFilename } from './names.ts'
import { validateCollections } from './addons.ts'
import { matchesExtension } from './search-tags.ts'

const origin = 'https://archive.org'
const approvedCollections = ['gutenberg','librivoxaudio'] as const
const approvedScope = '(' + approvedCollections.map(id => 'collection:' + id).join(' OR ') + ')'
const pageSize = 12
const validIdentifier = /^[a-z\d][a-z\d._-]{0,199}$/i
const artworkExtensions = ['jpg','jpeg','png','webp']
const videoExtensions = ['mp4','webm']
const packs = /\b(?:collection|rom\s?set|complete set|pack|no intro|redump)\b/
type TextField = string | string[]
interface ArchiveFile { name: string; size?: string | number; source?: string; private?: string | boolean; licenseurl?: TextField }
interface ArchiveMetadata {
  collection?: TextField
  licenseurl?: TextField
  title?: string
  mediatype?: string
  description?: TextField
  creator?: TextField
  date?: string
  subject?: TextField
  magnet?: TextField
  magnetlink?: TextField
  torrent?: TextField
  publicdate?: string
}
interface ItemRecord { metadata?: ArchiveMetadata & { 'access-restricted-item'?: string | boolean }; files?: ArchiveFile[]; is_dark?: boolean }
interface SearchResponse { response?: { docs: { identifier: string; title?: string; mediatype?: string }[]; numFound: number } }
const list = (value?: TextField): string[] => Array.isArray(value) ? value.filter(item => typeof item === 'string') : typeof value === 'string' ? [value] : []
function approvedItem(data:ItemRecord) {
  const metadata = data.metadata
  if (!metadata || data.is_dark || isPrivate(metadata['access-restricted-item'])) return false
  if (list(metadata.collection).some(id => approvedCollections.some(source => id === source))) return true
  const licenses = list(metadata.licenseurl)
  return licenses.length > 0 && licenses.every(value =>
    /^https?:\/\/creativecommons\.org\/(?:publicdomain\/(?:zero|mark)\/1\.0|licenses\/(?:by|by-sa|by-nc|by-nc-sa)\/[1-4]\.0)\/?$/i.test(value.trim()))
}
const clean = (value = '') => value.replace(/<br\s*\/?>|<\/p>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&(?:amp|lt|gt|quot|apos|#39|nbsp);/g, entity => ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&#39;':"'",'&nbsp;':' '}[entity] ?? entity)).replace(/\s+/g, ' ').trim()
const isPrivate = (value?: string | boolean) => value === true || value === 'true' || value === '1'
function publicFile(file:ArchiveFile) {
  return typeof file?.name === 'string' && !isPrivate(file.private) && !/[\\\u0000-\u001f\u007f]/.test(file.name) &&
    file.name.split('/').every(segment => segment && segment !== '.' && segment !== '..')
}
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
  const terms = query.split(' ')
  if (terms.every(word => words.has(word))) return 2
  const last = terms.at(-1)!
  return last.length > 2 && terms.slice(0,-1).every(word => words.has(word)) &&
    [...words].some(word => word.startsWith(last)) ? 3 : Infinity
}

function gameRank(game:Game, query:string) {
  const rank = titleRank(game.title,query)
  if (Number.isFinite(rank)) return rank
  for (const version of game.archive?.versions ?? []) {
    const match = titleRank(parseFilename(version.path).title,query)
    if (Number.isFinite(match)) return match
  }
  return Infinity
}

function retain<T>(cache:Map<string,{data:T;expires:number}>, key:string, data:T, max:number, ttl:number) {
  cache.delete(key)
  if (cache.size >= max) cache.delete(cache.keys().next().value!)
  cache.set(key,{data,expires:Date.now()+ttl})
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
  private readonly approvedOnly:boolean
  private catalog?: {
    key:string; games:Game[]; seen:Set<string>; indexPage:number; more:boolean;
    importsDone:boolean; unavailable:number; expression?:string
  }
  private readonly items = new Map<string, {data:ItemRecord; expires:number}>()
  private readonly searches = new Map<string,{data:SearchResponse; expires:number}>()
  constructor(fetcher: typeof fetch = (...args) => globalThis.fetch(...args), approvedOnly = false) {
    this.fetcher = fetcher
    this.approvedOnly = approvedOnly
  }

  async searchItems(query: string, page: number, enabled: boolean, signal?: AbortSignal,
    extensions:string[] = [], collections:ArchiveCollection[] = [], options:ArchiveFileSearch = {},
    progress?:(value:ArchiveItemsPage)=>void): Promise<ArchiveItemsPage> {
    const input = query.trim()
    if (/^https:\/\//i.test(input)) {
      const url = new URL(input)
      const id = url.pathname.match(/^\/(?:details|download)\/([^/]+)/)?.[1]
      if (url.host !== 'archive.org' || !id || !validIdentifier.test(id) || url.username || url.password)
        throw new Error('Paste an Internet Archive item link.')
      const data = await this.getItem(id,signal)
      if (this.approvedOnly && !approvedItem(data)) throw new Error('This item is outside the approved Archive sources and declares no recognized open license.')
      const {metadata} = data
      const matches = !extensions.length || (await this.listItemFiles(id,signal)).some(file => matchesExtension(file.path,extensions))
      return {items:metadata && matches ? [{identifier:id,title:clean(list(metadata.title)[0]) || id,mediaType:metadata.mediatype}] : [],more:false}
    }
    if (!enabled || (!this.approvedOnly && !input && !extensions.length)) return {items:[],more:false}
    const terms = input.slice(0,150).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
    if (!this.approvedOnly && !terms.length && !extensions.length) return {items:[],more:false}
    const sources = validateCollections(collections)
    if (options.onlyItems) {
      const {items,unavailable} = await this.matchImported(sources,input,extensions,options.sort,signal,
        found => progress?.({items:found,more:false}))
      return {items,more:false,...(unavailable ? {unavailable} : {})}
    }

    // Keep imported filename matches independent from the upstream page boundaries.
    const base = this.searchIndex(input,terms,page,extensions,options,signal)
    if (!sources.length || options.source || page !== 1) return base
    let indexResult:ArchiveItemsPage | undefined
    let imported:ArchiveItem[] = []
    const publish = () => progress?.({items:indexResult?.items.filter(item => !imported.some(match => match.identifier === item.identifier)) ?? [],
      more:indexResult?.more ?? false,...(imported.length ? {imported} : {})})
    const [index, extra] = await Promise.allSettled([
      base.then(value => {indexResult=value;publish();return value}),
      this.matchImported(sources,input,extensions,'relevance',signal,items => {imported=items;publish()}),
    ])
    signal?.throwIfAborted()
    if (index.status === 'rejected' && (extra.status === 'rejected' || !extra.value.items.length)) throw index.reason
    if (extra.status === 'rejected') throw extra.reason
    imported = extra.value.items
    const unavailable = extra.value.unavailable + (index.status === 'rejected' ? 1 : 0)
    return {items:indexResult?.items.filter(item => !imported.some(match => match.identifier === item.identifier)) ?? [],
      more:indexResult?.more ?? false,...(imported.length ? {imported} : {}),...(unavailable ? {unavailable} : {})}
  }

  private async searchIndex(input:string, terms:string[], page:number, extensions:string[], options:ArchiveFileSearch, signal?:AbortSignal):Promise<ArchiveItemsPage> {
    const rows = 24
    const url = new URL('/advancedsearch.php',origin)
    const titleQuery = terms.map(quote).join(' AND ')
    const scope = approvedCollections.some(source => source === options.source) ? 'collection:'+options.source : approvedScope
    const last = terms.at(-1)
    const prefix = last && last.length >= 3 && terms.length > 0
      ? ' OR (' + [...terms.slice(0,-1).map(quote),'title:'+last+'*'].join(' AND ') + ')' : ''
    const expression = this.approvedOnly ? [scope,titleQuery ? '('+titleQuery+prefix+')' : ''].filter(Boolean).join(' AND ') : titleQuery || '*:*'
    url.search = new URLSearchParams({q:expression, rows:String(rows), page:String(page), output:'json'}).toString()
    for (const field of ['identifier','title','mediatype']) url.searchParams.append('fl[]',field)
    const order = options.sort ?? (this.approvedOnly && !terms.length ? 'popular' : 'relevance')
    if (order === 'popular') url.searchParams.append('sort[]','downloads desc')
    if (order === 'recent') url.searchParams.append('sort[]','publicdate desc')
    if (order === 'title') url.searchParams.append('sort[]','titleSorter asc')
    if (order === 'popular' || order === 'recent' || order === 'title') url.searchParams.append('sort[]','identifier asc')
    const {response} = await this.searchJson(url,signal)
    if (!response || !Array.isArray(response.docs)) throw new Error('Internet Archive returned no search listing.')
    const items = response.docs.filter(item => typeof item.identifier === 'string' && validIdentifier.test(item.identifier))
      .map(item => ({identifier:item.identifier,title:clean(list(item.title)[0]) || item.identifier,mediaType:item.mediatype}))
    if (order === 'relevance' && this.approvedOnly)
      items.sort((a,b) => titleRank(a.title,normalize(input)) - titleRank(b.title,normalize(input)))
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

  private async matchImported(sources:ArchiveCollection[], input:string, extensions:string[], order:ArchiveFileSearch['sort'],
    signal?:AbortSignal, progress?:(items:ArchiveItem[])=>void) {
    const query = normalize(input)
    const matches:{item:ArchiveItem;rank:number;date:string}[] = []
    let unavailable = 0
    const sorted = () => [...matches].sort((a,b) => order === 'title' ? a.item.title.localeCompare(b.item.title) :
      order === 'recent' ? b.date.localeCompare(a.date) : order === 'listed' ? 0 : a.rank-b.rank).map(match => match.item)
    for (let start=0; start<sources.length; start+=4) {
      signal?.throwIfAborted()
      const batch = await Promise.all(sources.slice(start,start+4).map(async ({identifier}) => {
        try {
          const data = await this.getItem(identifier,signal)
          const metadata = data.metadata
          if (!metadata || data.is_dark || isPrivate(metadata['access-restricted-item']) ||
              (this.approvedOnly && !approvedItem(data))) {unavailable++;return undefined}
          const title = clean(list(metadata.title)[0]) || identifier
          let rank = titleRank(title,query)
          let matchedPath:string | undefined
          if (query || extensions.length) {
            let fileRank = Infinity
            let firstFile:string | undefined
            for (const file of Array.isArray(data.files) ? data.files : []) {
              if (!publicFile(file) || !matchesExtension(file.name,extensions)) continue
              firstFile ??= file.name
              const candidate = titleRank(parseFilename(file.name).title,query)
              if (candidate < fileRank) {matchedPath=file.name;fileRank=candidate}
              if (fileRank === 0 || !query) break
            }
            if ((extensions.length && !firstFile) || (!matchedPath && !Number.isFinite(rank))) return undefined
            rank = Math.min(rank,fileRank+1)
          }
          return {item:{identifier,title,mediaType:metadata.mediatype,
            ...(matchedPath && {matchedPath})},rank,date:metadata.publicdate ?? metadata.date ?? ''}
        } catch {
          signal?.throwIfAborted()
          unavailable++
          return undefined
        }
      }))
      const found = batch.filter(match => match !== undefined)
      matches.push(...found)
      if (found.length) progress?.(sorted())
    }
    return {items:sorted(),unavailable}
  }

  async listItemFiles(identifier: string, signal?: AbortSignal): Promise<ArchiveFileEntry[]> {
    const data = await this.getItem(identifier,signal)
    if (this.approvedOnly && !approvedItem(data)) return []
    if (!data.metadata || data.is_dark || isPrivate(data.metadata['access-restricted-item']) || !Array.isArray(data.files)) return []
    return data.files.flatMap(file => {
      if (!publicFile(file)) return []
      const size = file.size === undefined ? undefined : Number(file.size)
      return [{path:file.name,size:Number.isSafeInteger(size) && Number(size) >= 0 ? size : undefined}]
    })
  }

  async search({ query, system, page = 1, general = true, collections, extensions = [], sort = 'relevance' }: ArchiveSearch, signal?: AbortSignal,
    progress?:(result:ArchiveResult)=>void): Promise<ArchiveResult> {
    const current = Math.max(1, Math.floor(page))
    const direct = query.trim().match(/^https:\/\/archive\.org\/(?:details|download)\/([a-z\d._-]+)\/?$/i)
    const offset = (current-1)*pageSize
    const end = offset + pageSize
    const filterVersions = (game:Game):Game[] => {
      if (!extensions.length) return [game]
      const versions = game.archive?.versions.filter(file => matchesExtension(file.path,extensions))
      return game.archive && versions?.length ? [{...game,archive:{...game.archive,versions}}] : []
    }
    if (direct) {
      const games = (await this.getGames(direct[1],system,signal)).flatMap(filterVersions)
      return {games:games.slice(offset,end),hasNext:games.length>end,page:current,pageSize,unavailable:0}
    }
    const target = searchTitle(query,system)
    if (this.approvedOnly) general = false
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
      return this.searchJson(request,signal)
    }
    const titleQuery = 'title:' + quote(target.title)
    const platformHints = target.system ? [
      ...consoleTerms.flatMap(name => ['subject:' + quote(name), 'title:' + quote(name)]),
      ...romExtensions[target.system].filter(ext => ext !== 'iso').map(ext => 'title:' + quote(ext)),
    ] : []
    const key = JSON.stringify([target.title,target.system,general,imported,extensions,sort])
    const state = this.catalog?.key === key ? this.catalog : {
      key,games:[],seen:new Set<string>(),indexPage:1,more:general,importsDone:false,unavailable:0,expression:undefined,
    }
    this.catalog = state
    const snapshot = (additional:Game[] = []):ArchiveResult => {
      let games = additional.length ? [...state.games,...additional] : state.games
      if (!general && sort !== 'listed') {
        games = [...games].sort((a,b) => sort === 'recent' ? (b.year ?? '').localeCompare(a.year ?? '') || a.title.localeCompare(b.title) :
          sort === 'title' ? a.title.localeCompare(b.title) : gameRank(a,target.title)-gameRank(b,target.title))
      }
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
            if (this.approvedOnly && !approvedItem(await this.getItem(identifier,signal))) {
              failures++
              return []
            }
            return (await this.getGames(identifier,target.system ?? hint,signal,hint)).flatMap(filterVersions)
          } catch {
            signal?.throwIfAborted()
            failures++
            return []
          }
        }))
        signal?.throwIfAborted()
        const matches = listings.flat().map(game => ({game,rank:gameRank(game,target.title)}))
          .filter(match => Number.isFinite(match.rank))
        if (sort === 'relevance') matches.sort((a,b) => a.rank-b.rank)
        additions.push(...matches.map(match => match.game))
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
      throw new Error('None of the selected Archive items could be opened. Check the sources in Add-ons.')
    return snapshot()
  }

  private async getItem(identifier:string, signal?:AbortSignal) {
    if (!validIdentifier.test(identifier)) throw new Error('Invalid Internet Archive item identifier.')
    signal?.throwIfAborted()
    const cached = this.items.get(identifier)
    const data = cached && cached.expires > Date.now() ? cached.data :
      await this.json<ItemRecord>(new URL('/metadata/' + encodeURIComponent(identifier), origin), signal)
    if (data !== cached?.data) retain(this.items,identifier,data,64,60_000)
    return data
  }

  async getGames(identifier: string, filter?: System, signal?: AbortSignal, sourceSystem?:System): Promise<Game[]> {
    const data = await this.getItem(identifier,signal)
    if (this.approvedOnly && !approvedItem(data)) return []
    if (!data.metadata || !Array.isArray(data.files)) return []
    if (data.is_dark || isPrivate(data.metadata['access-restricted-item'])) return []
    const metadata = data.metadata
    const files = data.files.filter(publicFile)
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
      if (!parsed.normalized || (compressed && (packs.test(parsed.normalized) || /\b(?:src|source(?: code)?)$/.test(parsed.normalized)))) continue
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
    const results = [...games.values()]
    if (results.length === 1) {
      const [game] = results
      const taggedTitle = itemTitle.match(/^(.*?)\s*\[([^\[\]]+)\]$/)
      if (taggedTitle && identifySystem(taggedTitle[2]) === game.system && !packs.test(normalize(taggedTitle[1]))) {
        const words = normalize(taggedTitle[1]).split(' ').slice(0,2).join(' ')
        if (words && Number.isFinite(titleRank(game.title,words))) game.title = taggedTitle[1]
      }
    }
    return results
  }

  private async json<T>(url: URL, signal?: AbortSignal): Promise<T> {
    const timeout = AbortSignal.timeout(20_000)
    const reply = await this.fetcher(url, { signal:signal ? AbortSignal.any([signal, timeout]) : timeout })
    if (!reply.ok) throw new Error('Internet Archive returned HTTP ' + reply.status + '.')
    return await reply.json() as T
  }

  private async searchJson(url:URL, signal?:AbortSignal) {
    signal?.throwIfAborted()
    const key = url.href
    const cached = this.searches.get(key)
    if (cached && cached.expires > Date.now()) return cached.data
    const data = await this.json<SearchResponse>(url,signal)
    signal?.throwIfAborted()
    if (Array.isArray(data?.response?.docs)) retain(this.searches,key,data,64,120_000)
    return data
  }
}
