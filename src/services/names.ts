import type { System } from '../types.ts'

export const basename = (path: string) => path.replaceAll('\\', '/').split('/').at(-1) ?? ''
export const extension = (path: string) => basename(path).match(/\.([^.]*)$/)?.[1].toLowerCase() ?? ''
export const normalize = (title: string) => title.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const languageCodes = /^(?:En|Fr|De|Es|It|Ja|Pt|Nl|Sv|No|Da|Fi|Ko|Zh|Ru|Pl|Cs|Hu|Ar|Tr|He|Uk)(?:\s*,\s*(?:En|Fr|De|Es|It|Ja|Pt|Nl|Sv|No|Da|Fi|Ko|Zh|Ru|Pl|Cs|Hu|Ar|Tr|He|Uk))*$/i
const regionNames = /\b(?:USA|Europe|World|Japan|Asia|Australia|Canada|Brazil|Korea|China|France|Germany|Spain|Italy|United Kingdom)\b/gi
export function parseFilename(path: string) {
  let stem = basename(path).replace(/\.[^.]+$/, '')
  const languages: string[] = []
  const regions: string[] = []
  stem = stem.replace(/\(([^()]*)\)|\[([^\[\]]*)\]/g, (tag, round: string, square: string) => {
    const value = (round ?? square).trim()
    if (languageCodes.test(value)) {
      languages.push(...value.split(',').map(code => code.trim()))
      return ''
    }
    const named = value.match(regionNames)
    if (named) {
      regions.push(...named.map(name => name.toUpperCase() === 'USA' ? 'USA' : name))
      return ''
    }
    return /^(?:rev\b|v\d|beta\b|proto\b|demo\b|unl\b|!$)/i.test(value) ? '' : tag
  })
  const title = stem.replace(/\s+/g, ' ').trim()
  return { title, normalized: normalize(title), region: regions.join(', ') || 'Unspecified', languages }
}

const platformNames: Record<System, string[]> = {
  NES: ['nes', 'nintendo entertainment system', 'famicom'],
  SNES: ['snes', 'super nintendo', 'super famicom'],
  N64: ['n64', 'nintendo 64'],
  GameCube: ['gamecube', 'game cube'],
  Wii: ['wii'], GBA: ['gba', 'game boy advance', 'gameboy advance'],
  DS: ['nds', 'nintendo ds'], '3DS': ['3ds', 'nintendo 3ds'], Switch: ['nintendo switch', 'switch'],
  'Game Boy':['game boy','gameboy','gb'], GBC:['game boy color','gameboy color','gbc'],
  'Master System':['master system','sms'],
  'Wii U':['wii u','wiiu'], Xbox:['original xbox','microsoft xbox','xbox'], 'Xbox 360':['xbox 360','xbox360','x360'],
  PSP:['playstation portable','psp'], PlayStation:['playstation 1','playstation','psx','ps1'],
  'PlayStation 2':['playstation 2','ps2'], 'PlayStation 3':['playstation 3','ps3'], PC:['windows games','pc games','ms dos','windows','pc'],
}
export const aliases = platformNames
export function identifySystem(value: string) {
  const haystack = ' ' + normalize(value) + ' '
  const matches = (Object.keys(platformNames) as System[]).filter(system =>
    platformNames[system].some(name => haystack.includes(' ' + name + ' ')),
  )
  const specific = matches.filter(system => !(system === 'NES' && haystack.includes(' super famicom ')) &&
    !(system === 'Game Boy' && (matches.includes('GBA') || matches.includes('GBC'))) &&
    !(system === 'Xbox' && matches.includes('Xbox 360')) &&
    !(system === 'PlayStation' && (matches.includes('PlayStation 2') || matches.includes('PlayStation 3') || matches.includes('PSP'))) &&
    !(system === 'Wii' && haystack.includes(' wii u ')) &&
    !(system === 'Switch' && haystack.includes(' switch 2 ')))
  return specific.length === 1 ? specific[0] : undefined
}
