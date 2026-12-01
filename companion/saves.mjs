import { createHash, randomUUID } from 'node:crypto'
import { open, mkdir, realpath, stat, unlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { stateStore } from './state.mjs'

const store = await stateStore('saves',{links:{},versions:{}})
const directory = resolve(process.env.LIBRARY_STATE_DIR ?? '.rshop-state','save-backups')
const limit = 64*1024*1024
const variants = 8
let active = 0
export const linkedGame = id => store.get().links[id]
export const saveVersions = id => store.get().versions[id] ?? []

export async function assignSave(save,game) {
  await store.change(state=>({...state,links:{...state.links,[save.id]:game?.id ?? null}}))
}

export async function backupSave(save) {
  if (await realpath(save.path) !== save.path) throw new Error('Refresh the library before backing up this file.')
  if (active>=2) throw new Error('Two backups are already running. Try again shortly.')
  active++
  let source
  let created
  try {
    source = await open(save.path,'r')
    const info = await source.stat()
    if (!info.isFile() || info.size>limit) throw new Error('Save backups support files up to 64 MB.')
    const data = Buffer.alloc(info.size)
    let offset = 0
    while (offset<data.length) {
      const chunk = await source.read(data,offset,data.length-offset,offset)
      if (!chunk.bytesRead) throw new Error('The save changed during backup. Try again.')
      offset += chunk.bytesRead
    }
    const after = await source.stat()
    if (after.size!==info.size || after.mtimeMs!==info.mtimeMs) throw new Error('The save changed during backup. Try again.')
    const digest = createHash('sha256').update(data).digest('hex')
    const backup = {id:randomUUID().replaceAll('-',''),name:save.name,size:data.length,date:Date.now(),digest}
    const path = backupPath(backup.id)
    await mkdir(dirname(path),{recursive:true,mode:0o700})
    const dest = await open(path,'wx',0o600)
    created = path
    try {await dest.writeFile(data)} finally {await dest.close()}
    let removed
    let retained = true
    const result = await store.change(state=>{
      const current = state.versions[save.id] ?? []
      if (current[0]?.digest===digest) {retained=false;return state}
      removed = current.slice(variants-1)
      return {...state,versions:{...state.versions,[save.id]:[backup,...current.slice(0,variants-1)]}}
    })
    if (!retained) await unlink(path).catch(()=>{})
    created = undefined
    for (const old of removed ?? []) await unlink(backupPath(old.id)).catch(()=>{})
    return result.versions[save.id]
  } finally {
    active--
    await source?.close()
    if (created) await unlink(created).catch(()=>{})
  }
}
const backupPath = id => join(directory,id+'.bak')
export async function findBackup(id) {
  const record = Object.values(store.get().versions).flat().find(item=>item.id===id)
  const root = record && await realpath(directory).catch(()=>undefined)
  const path = root && join(root,record.id+'.bak')
  if (!path || !(await stat(path).catch(()=>undefined))?.isFile()) return undefined
  return {record,path}
}
