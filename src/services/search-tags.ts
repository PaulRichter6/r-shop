import { systems, type LibraryKind, type System } from '../types.ts'

export interface SearchTag {
  name:string
  extensions?:string[]
  query?:string
  system?:System
  librarySystem?:string
  libraryKind?:LibraryKind
}

export function parseSearchTag(value:unknown):SearchTag {
  const tag = typeof value === 'string' ? {name:value} : value as Partial<SearchTag> | null
  if (!tag || typeof tag.name !== 'string' || tag.name.trim().length > 40 || !/[\p{L}\p{N}]/u.test(tag.name))
    throw new Error('Enter a tag name of up to 40 characters.')
  const name = tag.name.trim().replace(/\s+/g,' ')
  const input = tag.extensions ?? []
  if (!Array.isArray(input) || input.length > 16 || input.some(value => typeof value !== 'string' || !/^\.?[a-z0-9]{1,16}$/i.test(value.trim())))
    throw new Error('Enter up to 16 file extensions, such as nsp or pdf.')
  const extensions = [...new Set(input.map(value => value.trim().toLowerCase().replace(/^\./,'')))]
  if (tag.query !== undefined && (typeof tag.query !== 'string' || tag.query.trim().length > 120))
    throw new Error('A tag search term can contain up to 120 characters.')
  const query = tag.query?.trim()
  if (tag.system !== undefined && !systems.includes(tag.system)) throw new Error('Choose a supported system.')
  const librarySystem = tag.librarySystem
  const libraryKind = tag.libraryKind
  if (librarySystem !== undefined && (typeof librarySystem !== 'string' || !/^[\p{L}\d ._+-]{1,40}$/u.test(librarySystem.trim())))
    throw new Error('Enter a library system of up to 40 characters.')
  if (libraryKind !== undefined && !['Game','Port','Recomp','Save','BIOS'].includes(libraryKind))
    throw new Error('Choose a supported library file type.')
  return {name,...(extensions.length ? {extensions} : {}),...(query ? {query} : {}),...(tag.system ? {system:tag.system} : {}),
    ...(librarySystem ? {librarySystem:librarySystem.trim()} : {}),...(libraryKind ? {libraryKind} : {})}
}

export function matchesExtension(path:string, extensions:readonly string[]) {
  if (!extensions.length) return true
  const name = path.split('/').at(-1)!
  const dot = name.lastIndexOf('.')
  return dot > 0 && extensions.includes(name.slice(dot+1).toLowerCase())
}
