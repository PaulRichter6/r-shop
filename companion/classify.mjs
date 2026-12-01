import { basename, extname } from 'node:path'

const groups = {
  BIOS:/^(?:bios|firmware|systembios)(?:\d+)?$/,
  Save:/^(?:save|saves|savestates|states|savedata)(?:\d+)?$/,
  Port:/^(?:port|ports|portmaster)$/,
  Recomp:/^(?:recomp|recomps|recompiledgames|recompilations)$/,
}
const savePattern = /\.(?:srm|sav|save|dsv|eep|fla|rtc|mcr|mcd|vmp|state\d*|st\d+|ss\d+|m64p|ssav)$/i
const assets = /^(?:images?|covers?|boxarts?|screenshots?|snaps?|videos?|artwork|manuals?|media)$/
const documents = /\.(?:txt|md|nfo|dat|xml|json|log|pdf|mp4|mkv|avi|bmp|jpe?g|webp|png)$/i
export const folderKey = name => name.toLowerCase().replace(/[^a-z0-9]/g,'')
export const systemAliases = name => {
  const key = folderKey(name)
  if (/^switch(?:\d{2,})?$/.test(key)) return 'Switch'
  return undefined
}
export function folderCategory(name) {
  const key = folderKey(name)
  return Object.entries(groups).find(([,pattern]) => pattern.test(key))?.[0]
}
export function isMediaFolder(name) {return assets.test(folderKey(name))}
export function biosSystem(name) {
  const value = name.toLowerCase()
  if (/^bios_cd_[eju]/.test(value)) return 'Sega CD'
  if (/^scph\d+/.test(value)) return 'PlayStation'
  if (/^gba_bios/.test(value)) return 'GBA'
  if (/^gbc_bios/.test(value)) return 'GBC'
  if (/^gb_bios/.test(value)) return 'Game Boy'
  if (/^syscard\d/.test(value)) return 'TurboGrafx-16'
  if (/^(mpr-|sega_)/.test(value)) return 'Saturn'
  if (/^dc_(?:boot|flash)/.test(value)) return 'Dreamcast'
  if (/^neogeo\./.test(value)) return 'Neo Geo'
  if (/^psp2updat\./.test(value)) return 'PS Vita'
  if (/^firmware[._ -]\d.*\.zip$/.test(value)) return 'Switch'
}
export function classifyFile(name,system,group,inSystemFormats) {
  if (/\.(?:keys|pem|key|pfx|p12)$/i.test(name)) return undefined
  if (savePattern.test(name)) return 'Save'
  if (/\.p8\.png$/i.test(name) && system === 'PICO-8') return 'Game'
  if (group === 'BIOS') return documents.test(name) ? undefined : 'BIOS'
  if (group === 'Save') return documents.test(name) ? undefined : 'Save'
  if (group === 'Port' || group === 'Recomp') return documents.test(name) ? undefined : group
  if (/\.(?:exe|msi|appimage)$/i.test(name) && system !== 'PC') return undefined
  return system && inSystemFormats.has(extname(name).slice(1).toLowerCase()) ? 'Game' : undefined
}
export const fileTitle = name => basename(name,/\.p8\.png$/i.test(name) ? name.slice(-7) : extname(name))
export function mediaTitle(name) {
  const stem = fileTitle(name)
  const wide = /[-_ ](?:marquee|hero|banner|fanart|wide)$/i.test(stem)
  const title = stem.replace(/[-_ ](?:image|cover|boxart|marquee|hero|banner|fanart|wide)$/i,'')
    .replace(/\.p8$/i,'')
  return {title,wide}
}
export const exactTitle = name => name.toLowerCase().replace(/[\s_]+/g,' ').trim()
export const titleKey = name => exactTitle(name)
  .replace(/\([^)]*\)|\[[^\]]*\]/g,'')
  .replace(/,\s*the\s*(?:-|$)/g,' ')
  .replace(/^the\s+/,'')
  .normalize('NFKD').replace(/\p{M}/gu,'')
  .replace(/[^\p{L}\p{N}]/gu,'')
const region = name => name.match(/\((USA|Europe|Japan|Germany|France|Italy|Spain|Korea|China|Australia|Canada|Asia)\)/i)?.[1].toLowerCase()
export function saveMatcher(games) {
  const exact = new Map()
  const loose = new Map()
  const add = (map,system,title,game) => {
    if (!title) return
    const key = system+'|'+title
    map.set(key,map.has(key) ? null : game)
  }
  for (const game of games) {
    for (const system of new Set(['',game.system])) {
      add(exact,system,exactTitle(game.title),game)
      add(loose,system,titleKey(game.title),game)
    }
  }
  return save => {
    const system = save.system === 'Unknown' ? '' : save.system ?? ''
    const match = exact.get(system+'|'+exactTitle(save.title)) ?? loose.get(system+'|'+titleKey(save.title))
    if (!match) return undefined
    const savedRegion = region(save.title)
    const gameRegion = region(match.title)
    return savedRegion && gameRegion && savedRegion !== gameRegion ? undefined : match
  }
}
