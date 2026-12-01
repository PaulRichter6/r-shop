import { systems, type ArchiveCollection, type ArchiveSort, type ArchiveSource, type LibraryArtworkProvider, type LibraryKind, type System } from '../types.ts'
import { parseSearchTag, type SearchTag } from './search-tags.ts'

export interface AddonPack {
  schemaVersion: 1
  id: string
  name: string
  collections: ArchiveCollection[]
  tags?: (string | SearchTag)[]
  lists?: AddonList[]
}
export interface AddonList {
  id:string
  name:string
  mode:'files'|'games'|'library'|'favorites'
  sort:ArchiveSort
  items?:string[]
  source?:ArchiveSource
  system?:System
  query?:string
  extensions?:string[]
  librarySystem?:string
  libraryKind?:LibraryKind
}
export const archiveSources = {gutenberg:'Books',librivoxaudio:'Audiobooks'} as const
export const archiveSorts:ArchiveSort[] = ['relevance','popular','recent','title','listed']
export interface InstalledAddon {
  pack: AddonPack
  enabled: boolean
}
export interface AddonSettings {
  archiveEnabled: boolean
  artworkEnabled?: boolean
  artworkProvider?: LibraryArtworkProvider
  archiveBrowseEnabled?: boolean
  installed: InstalledAddon[]
}

export const MAX_ACTIVE_COLLECTIONS = 32
const MAX_PACK_SIZE = 16
const MAX_INSTALLED_PACKS = 16
const MAX_JSON_BYTES = 64 * 1024
const storageKey = 'rshop-addons-v1'
const idPattern = /^[a-z\d][a-z\d._-]{0,199}$/i
const packId = /^[a-z\d][a-z\d-]{0,47}$/
const archiveLink = /^https:\/\/archive\.org\/(?:details|download)\/([a-z\d._-]+)\/?$/i
const defaults: AddonSettings = {archiveEnabled:true,installed:[]}

export function archiveIdentifier(value: string): string | undefined {
  const clean = value.trim()
  const identifier = clean.match(archiveLink)?.[1] ?? clean
  return idPattern.test(identifier) ? identifier : undefined
}

function collection(value: unknown): ArchiveCollection | undefined {
  if (!value || typeof value !== 'object') return undefined
  const {identifier,system} = value as Partial<ArchiveCollection>
  if (typeof identifier !== 'string' || (system !== undefined && !systems.includes(system))) return undefined
  const clean = archiveIdentifier(identifier)
  if (!clean) return undefined
  return system ? {identifier:clean,system} : {identifier:clean}
}

function parseList(value:unknown, collections:ArchiveCollection[]):AddonList {
  const list = value as Partial<AddonList> | null
  if (!list || typeof list.id !== 'string' || !packId.test(list.id) ||
      typeof list.name !== 'string' || !list.name.trim() || list.name.trim().length > 40 ||
      !['files','games','library','favorites'].includes(list.mode ?? '')) throw new Error('Each list needs an id, a name and a supported mode.')
  const mode=list.mode!
  const sort = list.sort ?? (list.mode === 'games' ? 'listed' : 'relevance')
  if (!archiveSorts.includes(sort)) throw new Error('Choose a supported list sort.')
  const items = list.items
  if (items !== undefined && (!Array.isArray(items) || !items.length || items.length > MAX_PACK_SIZE ||
      new Set(items).size !== items.length || items.some(id => !collections.some(entry => entry.identifier === id))))
    throw new Error('Each list item must reference a unique Archive identifier declared in this package.')
  const source = list.source
  const {name,system,query,extensions,librarySystem,libraryKind} = parseSearchTag(list)
  if (mode === 'library' || mode === 'favorites') {
    if (items !== undefined || source !== undefined || system !== undefined || sort==='listed' || sort==='popular')
      throw new Error('Library and favorites lists use local filters and sorting.')
    if (mode === 'favorites' && (extensions || librarySystem || libraryKind))
      throw new Error('Favorites lists filter by title.')
    return {id:list.id,name,mode,sort,...(query ? {query} : {}),...(extensions ? {extensions} : {}),
      ...(librarySystem ? {librarySystem} : {}),...(libraryKind ? {libraryKind} : {})}
  }
  if (librarySystem || libraryKind) throw new Error('Library filters require a library quick list.')
  if (source !== undefined && source !== 'gutenberg' && source !== 'librivoxaudio') throw new Error('Choose a built-in Archive source or list item IDs.')
  if (Boolean(items) === Boolean(source) || (list.mode === 'games' && !items))
    throw new Error('Each list needs one source. Games lists use Archive item IDs.')
  if ((sort === 'listed' && !items) || (sort === 'popular' && items))
    throw new Error('Use listed order for item lists and Archive popularity for built-in sources.')
  return {id:list.id,name,mode,sort,...(items ? {items} : {source}),
    ...(system ? {system} : {}),...(query ? {query} : {}),...(extensions ? {extensions} : {})}
}

export function validateCollections(input: unknown): ArchiveCollection[] {
  if (!Array.isArray(input)) return []
  const unique = new Map<string,ArchiveCollection>()
  for (const value of input.slice(0,MAX_ACTIVE_COLLECTIONS)) {
    const entry = collection(value)
    if (entry) unique.set(entry.identifier,entry)
  }
  return [...unique.values()]
}

export function parseAddon(text: string): AddonPack {
  if (new TextEncoder().encode(text).length > MAX_JSON_BYTES) throw new Error('JSON packages can be up to 64 KB.')
  let value: Partial<AddonPack> | null
  try {value = JSON.parse(text)} catch {throw new Error('This file does not contain valid JSON.')}
  if (!value || value.schemaVersion !== 1 || typeof value.name !== 'string' || typeof value.id !== 'string')
    throw new Error('A package needs schemaVersion 1, an id, and a name.')
  const name = value.name.trim()
  const id = value.id.trim()
  if (!name || name.length > 60 || !packId.test(id))
    throw new Error('Use a name up to 60 characters and an id with lowercase letters, digits or hyphens.')
  const items = value.collections === undefined ? [] : value.collections
  if (!Array.isArray(items) || items.length > MAX_PACK_SIZE)
    throw new Error('A package can contain up to 16 Archive items.')
  const tagsInput = value.tags === undefined ? [] : value.tags
  if (!Array.isArray(tagsInput) || tagsInput.length > 32) throw new Error('Include up to 32 search tags.')
  const parsedTags = tagsInput.map(parseSearchTag)
  const tags = parsedTags.map((tag,index) => typeof tagsInput[index] === 'string' ? tag.name : tag)
  if (new Set(parsedTags.map(tag => tag.name.toLowerCase())).size !== tags.length) throw new Error('Each search tag can appear once per package.')
  const entries = items.map(collection)
  if (entries.some(entry => !entry)) throw new Error('Use an Archive item identifier or HTTPS Archive item link. System codes are optional.')
  const collections = validateCollections(entries)
  if (collections.length !== entries.length) throw new Error('Each Archive item can appear once per package.')
  const listsInput = value.lists ?? []
  if (!Array.isArray(listsInput) || listsInput.length > 12) throw new Error('Include up to 12 quick lists.')
  const lists = listsInput.map(list => parseList(list,collections))
  if (new Set(lists.map(list => list.id)).size !== lists.length) throw new Error('Each list ID can appear once per package.')
  if (!collections.length && !tags.length && !lists.length) throw new Error('Include at least one Archive item, search tag or quick list.')
  return {schemaVersion:1,id,name,collections,...(tags.length ? {tags} : {}),...(lists.length ? {lists} : {})}
}

export function createAddon(name:string, lines:string, system?:System, tagLines = '',
  list?:{name:string;mode:'files'|'games'}): AddonPack {
  const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48) || 'collection'
  const collections = lines.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(identifier => ({identifier,system}))
  const tags = tagLines.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const [name,extensions] = line.split('|',2)
    return extensions === undefined ? name : {name,extensions:extensions.split(/[ ,;]+/).filter(Boolean)}
  })
  const lists = list?.name.trim() ? [{id:'collection',name:list.name,mode:list.mode,sort:'listed',items:collections.map(entry =>
    archiveIdentifier(entry.identifier) ?? entry.identifier)}] : undefined
  return parseAddon(JSON.stringify({schemaVersion:1,id,name,collections,tags,lists}))
}

export function readAddons(): AddonSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<AddonSettings> | null
    if (!stored || !Array.isArray(stored.installed)) return defaults
    const installed = stored.installed.slice(0,MAX_INSTALLED_PACKS).flatMap(entry => {
      try {return [{pack:parseAddon(JSON.stringify(entry.pack)),enabled:entry.enabled === true}]}
      catch {return []}
    })
    return {archiveEnabled:stored.archiveEnabled !== false,artworkEnabled:stored.artworkEnabled !== false,
      artworkProvider:stored.artworkProvider === 'screenscraper' ? 'screenscraper' : 'steamgriddb',
      archiveBrowseEnabled:stored.archiveBrowseEnabled !== false,installed}
  } catch {return defaults}
}

export function writeAddons(settings: AddonSettings) {
  localStorage.setItem(storageKey,JSON.stringify(settings))
}

export function activeCollections(settings: AddonSettings) {
  return validateCollections(settings.installed.flatMap(entry => entry.enabled ? entry.pack.collections : []))
}

export function activeSearchTags(settings: AddonSettings): (string | SearchTag)[] {
  return settings.installed.flatMap(entry => entry.enabled ? entry.pack.tags ?? [] : [])
}

export function activeLists(settings:AddonSettings) {
  return settings.installed.flatMap(({pack,enabled}) => enabled ? (pack.lists ?? []).map(list => ({
    ...list, key:pack.id+'/'+list.id, pack:pack.name,
    collections:list.items?.flatMap(id => pack.collections.filter(entry => entry.identifier === id)) ?? [],
  })) : [])
}

export function installAddon(settings:AddonSettings, pack:AddonPack) {
  const tagsOnly = pack.collections.length === 0
  if (settings.installed.some(entry => entry.pack.id === pack.id)) {
    if (!tagsOnly || settings.installed.some(entry => entry.pack.id === pack.id && entry.pack.collections.length))
      throw new Error('This package ID is already installed.')
    return {...settings,installed:settings.installed.filter(entry => entry.pack.id !== pack.id).concat({pack,enabled:true})}
  }
  if (settings.installed.length >= MAX_INSTALLED_PACKS) throw new Error('Remove a package before installing another.')
  return {...settings,installed:[...settings.installed,{pack,enabled:tagsOnly}]}
}

export function replaceAddon(settings:AddonSettings, pack:AddonPack) {
  const previous = settings.installed.find(entry => entry.pack.id === pack.id)
  if (!previous) throw new Error('Install this package first.')
  const sameSources = pack.collections.every(entry =>
    previous.pack.collections.some(source => source.identifier === entry.identifier))
  const installed = settings.installed.map(entry => entry.pack.id === pack.id
    ? {pack,enabled:!pack.collections.length || (entry.enabled && sameSources)} : entry)
  return {...settings,installed}
}

export function toggleAddon(settings:AddonSettings, id:string) {
  const installed = settings.installed.map(entry => entry.pack.id === id ? {...entry,enabled:!entry.enabled} : entry)
  const count = new Set(installed.flatMap(entry => entry.enabled ? entry.pack.collections.map(source => source.identifier) : [])).size
  if (count > MAX_ACTIVE_COLLECTIONS) throw new Error('Up to 32 distinct Archive items can be enabled at once.')
  return {...settings,installed}
}
