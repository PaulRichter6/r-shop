import { useCallback, useEffect, useRef, useState } from 'react'
import type { Favorite } from '../components/Library.tsx'
import type { LibraryShared, LibrarySyncOperation } from '../types.ts'
import type { SearchTag } from '../services/search-tags.ts'

const keyFor = (operation:LibrarySyncOperation,value:unknown) => {
  const item=value as Favorite & SearchTag
  return operation.collection==='favorites' ? item?.key : item?.name?.toLowerCase()
}
function combine(previous:LibrarySyncOperation[],current:LibrarySyncOperation[]) {
  const result = new Map<string,LibrarySyncOperation>()
  for (const operation of [...previous,...current]) {
    const saved=result.get(operation.collection)
    const remove=new Set(saved?.remove)
    const put=new Map(saved?.put.map(value=>[keyFor(operation,value),value]))
    for (const key of operation.remove) {put.delete(key);remove.add(key)}
    for (const value of operation.put) {
      const key=keyFor(operation,value)
      remove.delete(key);put.set(key,value)
    }
    const limit=operation.collection==='favorites' ? 64 : 32
    result.set(operation.collection,{...operation,remove:[...remove].slice(-limit),put:[...put.values()].slice(-limit)})
  }
  return [...result.values()]
}
export function favoriteForSync(item:Favorite,address:string) {
  if (item.kind==='library') {
    if (item.address!==address) return undefined
    const {id,title,name,size,system,cover,wideCover,kind}=item.entry
    return {...item,entry:{id,title,name,size,system,cover,wideCover,kind,versions:item.entry.versions?.slice(0,5).map(file=>({
      id:file.id,title:file.title,name:file.name,size:file.size,system:file.system,kind:file.kind,
    }))}}
  }
  if (item.kind==='game') {
    const {id,title,system,genre,description,artwork,archive}=item.entry
    return {...item,entry:{id,title,system,genre,description:description.slice(0,240),artwork,
      archive:archive ? {identifier:archive.identifier,versions:archive.versions.slice(0,3)} : undefined}}
  }
  return item
}
const bounded = (items:unknown[]) => items.filter(value=>value && JSON.stringify(value).length<=2048)
export function useLibrarySync({address,username,apply}:{
  address:string;username?:string;apply:(data:LibraryShared)=>void
}) {
  const scope=address && username ? 'rshop-sync:'+address+':'+username : ''
  const [enabled,setEnabled]=useState(false)
  const [status,setStatus]=useState('')
  const active=useRef(new Set<string>())
  const current=useRef({scope,apply})
  current.current={scope,apply}
  const outbox=scope+':outbox'
  const run = useCallback(async () => {
    if (!scope || localStorage.getItem(scope)!=='enabled' || active.current.has(scope)) return
    const api=window.cartridge?.libraryProfile
    if (!api) return
    active.current.add(scope)
    setStatus('Syncing…')
    const sent=localStorage.getItem(outbox)
    try {
      const operations:LibrarySyncOperation[]=sent ? JSON.parse(sent) : []
      const result=await api(address,{action:'sync',operations})
      if (!result.shared) throw new Error('Sign in again or update the companion.')
      if (current.current.scope!==scope || localStorage.getItem(scope)!=='enabled') return
      if (localStorage.getItem(outbox)===sent) {
        localStorage.removeItem(outbox)
        current.current.apply(result.shared)
        setStatus('Synced')
      }
    } catch (error) {
      if (current.current.scope===scope)
        setStatus(error instanceof Error ? error.message : 'Sync will retry when the server is available.')
    } finally {
      active.current.delete(scope)
      if (current.current.scope===scope && localStorage.getItem(outbox)!==sent && localStorage.getItem(outbox))
        void run()
    }
  },[address,scope,outbox])
  useEffect(()=>{
    const next=!!scope && localStorage.getItem(scope)==='enabled'
    setEnabled(next);setStatus('')
    if (!next) return
    void run()
    const timer=setInterval(()=>void run(),30_000)
    const refresh=()=>{if(document.visibilityState==='visible') void run()}
    document.addEventListener('visibilitychange',refresh)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[scope,enabled,run])
  function enqueue(operations:LibrarySyncOperation[]) {
    if (!scope || localStorage.getItem(scope)!=='enabled' || !operations.length) return
    const previous:LibrarySyncOperation[] = JSON.parse(localStorage.getItem(outbox) ?? '[]')
    localStorage.setItem(outbox,JSON.stringify(combine(previous,operations.map(operation=>({...operation,put:bounded(operation.put)})))))
    void run()
  }
  function toggle(value:boolean,favorites:Favorite[],tags:SearchTag[]) {
    if (!scope) return
    if (value) {
      localStorage.setItem(scope,'enabled')
      enqueue([
        {collection:'favorites',remove:[],put:favorites.map(item=>favoriteForSync(item,address)).reverse().slice(-64)},
        {collection:'tags',remove:[],put:tags.slice(0,32)},
      ])
    } else {
      localStorage.removeItem(scope);setStatus('')
    }
    setEnabled(value)
  }
  return {enabled,status,toggle,enqueue,run}
}
