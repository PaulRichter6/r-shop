import { titleKey } from './classify.mjs'
import { dirname, extname, isAbsolute, resolve } from 'node:path'
import { open, realpath } from 'node:fs/promises'

const versionInfo = /\s*\((?:Disc|Disk|CD|DVD|Side)\s*([0-9]+|[a-z])\)\s*/i
const primary = new Set(['cue','gdi','m3u'])
const component = new Set(['bin','raw','wav'])
export async function connectDiscFiles(entries) {
  const index = new Map(entries.filter(item=>item.kind==='Game').map(item=>[item.path,item]))
  for (const entry of index.values()) {
    const type = extname(entry.name).slice(1).toLowerCase()
    if (!primary.has(type) || entry.size>64*1024 || await realpath(entry.path).catch(()=>undefined)!==entry.path) continue
    try {
      const read = await open(entry.path,'r')
      let text
      try {
        const buffer=Buffer.alloc(entry.size)
        const {bytesRead}=await read.read(buffer)
        text=buffer.subarray(0,bytesRead).toString('utf8').replace(/^\uFEFF/,'')
      } finally {await read.close()}
      for (const line of text.split(/\r?\n/)) {
        const filename=type==='cue' ? line.match(/^\s*FILE\s+(?:"([^"]+)"|([^\s]+))/i)?.slice(1).find(Boolean) :
          type==='gdi' ? line.match(/^\s*\d+\s+\d+\s+\d+\s+\d+\s+(?:"([^"]+)"|([^\s]+))/)?.slice(1).find(Boolean) :
          !line.trim().startsWith('#') ? line.trim() : undefined
        if (!filename || isAbsolute(filename) || filename.replace(/\\/g,'/').split('/').includes('..')) continue
        const other=index.get(resolve(dirname(entry.path),filename))
        if (other && !primary.has(extname(other.name).slice(1).toLowerCase()) && other.system===entry.system && !other.discOwner)
          other.discOwner=entry.title
      }
    } catch {}
  }
}
export function grouped(entries, options) {
  const groups = new Map()
  for (const file of entries) {
    if (file.kind!=='Game') {groups.set(file.id,[file]);continue}
    const title = file.discOwner ?? file.title
    const basename = title.replace(/\s*\((?:USA|Europe|Japan|Germany|France|Italy|Spain|Korea|China|World|Australia|Canada|Asia)(?:, [^)]*)?\)/gi,'')
      .replace(/\s*\((?:Rev(?:ision)?\s+[^)]+|v\d[\d.]*|[A-Z]{2}(?:,[A-Z]{2})+)\)/gi,'')
      .replace(versionInfo,' ').trim()
    const key = file.system+'|'+titleKey(basename)+(title.match(/\((?:hack|demo|beta|unl|proto)[^)]*\)/i)?.[0] ?? '').toLowerCase()
    const candidate = {...file,groupTitle:basename || file.title}
    const records = groups.get(key) ?? []
    records.push(candidate)
    groups.set(key,records)
  }
  return [...groups.values()].map(records=>{
    const rank = item => {
      const type = extname(item.name).slice(1).toLowerCase()
      const region = options.indexOf(item.title.match(/\((USA|Europe|World|Japan)(?:,|\))/i)?.[1] ?? '')
      return (primary.has(type) ? 0 : component.has(type) ? 30 : 10) +(region<0 ? 8 : region)
    }
    records.sort((a,b)=>rank(a)-rank(b)||a.title.localeCompare(b.title))
    const [main]=records
    return {...main,title:main.groupTitle ?? main.title,versions:records.length>1 ? records.slice(0,80) : undefined}
  }).sort((a,b)=>a.title.localeCompare(b.title)||a.id.localeCompare(b.id))
}
