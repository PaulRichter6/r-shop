import { systems, type ArchiveCollection, type System } from '../types.ts'
import { parseSearchTag, type SearchTag } from './search-tags.ts'

export interface AddonPack {
  schemaVersion: 1
  id: string
  name: string
  collections: ArchiveCollection[]
  tags?: (string | SearchTag)[]
}
export interface InstalledAddon {
  pack: AddonPack
  enabled: boolean
}
export interface AddonSettings {
  archiveEnabled: boolean
  artworkEnabled?: boolean
  installed: InstalledAddon[]
}

export const MAX_ACTIVE_COLLECTIONS = 32
const MAX_PACK_SIZE = 16
const MAX_INSTALLED_PACKS = 16
const MAX_JSON_BYTES = 64 * 1024
const storageKey = 'rshop-addons-v1'
const idPattern = /^[a-z\d][a-z\d._-]{0,199}$/i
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
  if (!name || name.length > 60 || !/^[a-z\d][a-z\d-]{0,47}$/.test(id))
    throw new Error('Use a name up to 60 characters and an id with lowercase letters, digits or hyphens.')
  const items = value.collections === undefined ? [] : value.collections
  if (!Array.isArray(items) || items.length > MAX_PACK_SIZE)
    throw new Error('A package can contain up to 16 Archive items.')
  const tagsInput = value.tags === undefined ? [] : value.tags
  if (!Array.isArray(tagsInput) || tagsInput.length > 32) throw new Error('Include up to 32 search tags.')
  const parsedTags = tagsInput.map(parseSearchTag)
  const tags = parsedTags.map((tag,index) => typeof tagsInput[index] === 'string' ? tag.name : tag)
  if (new Set(parsedTags.map(tag => tag.name.toLowerCase())).size !== tags.length) throw new Error('Each search tag can appear once per package.')
  if (!items.length && !tags.length) throw new Error('Include at least one Archive item or search tag.')
  const entries = items.map(collection)
  if (entries.some(entry => !entry)) throw new Error('Use an Archive item identifier or HTTPS Archive item link. System codes are optional.')
  const collections = validateCollections(entries)
  if (collections.length !== entries.length) throw new Error('Each Archive item can appear once per package.')
  return {schemaVersion:1,id,name,collections,...(tags.length ? {tags} : {})}
}

export function createAddon(name:string, lines:string, system?:System, tagLines = ''): AddonPack {
  const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,48) || 'collection'
  const collections = lines.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(identifier => ({identifier,system}))
  const tags = tagLines.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const [name,extensions] = line.split('|',2)
    return extensions === undefined ? name : {name,extensions:extensions.split(/[ ,;]+/).filter(Boolean)}
  })
  return parseAddon(JSON.stringify({schemaVersion:1,id,name,collections,tags}))
}

export function readAddons(): AddonSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<AddonSettings> | null
    if (!stored || !Array.isArray(stored.installed)) return defaults
    const installed = stored.installed.slice(0,MAX_INSTALLED_PACKS).flatMap(entry => {
      try {return [{pack:parseAddon(JSON.stringify(entry.pack)),enabled:entry.enabled === true}]}
      catch {return []}
    })
    return {archiveEnabled:stored.archiveEnabled !== false,artworkEnabled:stored.artworkEnabled !== false,installed}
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

export function installAddon(settings:AddonSettings, pack:AddonPack) {
  const tagsOnly = pack.collections.length === 0 && !!pack.tags?.length
  if (settings.installed.some(entry => entry.pack.id === pack.id)) {
    if (!tagsOnly || settings.installed.some(entry => entry.pack.id === pack.id && entry.pack.collections.length))
      throw new Error('This package ID is already installed.')
    return {...settings,installed:settings.installed.filter(entry => entry.pack.id !== pack.id).concat({pack,enabled:true})}
  }
  if (settings.installed.length >= MAX_INSTALLED_PACKS) throw new Error('Remove a package before installing another.')
  return {...settings,installed:[...settings.installed,{pack,enabled:tagsOnly}]}
}

export function toggleAddon(settings:AddonSettings, id:string) {
  const installed = settings.installed.map(entry => entry.pack.id === id ? {...entry,enabled:!entry.enabled} : entry)
  const count = new Set(installed.flatMap(entry => entry.enabled ? entry.pack.collections.map(source => source.identifier) : [])).size
  if (count > MAX_ACTIVE_COLLECTIONS) throw new Error('Up to 32 distinct Archive items can be enabled at once.')
  return {...settings,installed}
}
