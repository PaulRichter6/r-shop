import { useEffect, useState } from 'react'
import type { AppUpdateStatus } from '../types.ts'

export function useAppUpdates() {
  const api=window.cartridge
  const [status,setStatus]=useState<AppUpdateStatus>()
  const [busy,setBusy]=useState<'check'|'install'>()
  const [notice,setNotice]=useState('')
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let active=true
    void api?.checkUpdates?.().then(result=>{if(active)setStatus(result)}).catch(()=>{})
    return ()=>{active=false}
  },[api])

  async function check() {
    if(busy || !api?.checkUpdates) return
    setBusy('check');setNotice('');setFailed(false)
    try {
      const result=await api.checkUpdates(true)
      setStatus(result)
      if(!result.available)setNotice('r Shop is up to date.')
    } catch (error) {
      setFailed(true);setNotice(error instanceof Error ? error.message : 'Update check failed.')
    } finally {setBusy(undefined)}
  }
  async function install() {
    if(busy || !api?.installUpdate) return
    setBusy('install');setNotice('');setFailed(false)
    try {
      const next=await api.installUpdate()
      setNotice(next==='permission' ? 'Allow installs from r Shop in Android, then return and tap Install update again.' :
        'Confirm the update in Android’s installer.')
    } catch (error) {
      setFailed(true);setNotice(error instanceof Error ? error.message : 'Could not open the update.')
    } finally {setBusy(undefined)}
  }
  return {enabled:!!api?.checkUpdates,status,busy,notice,failed,check,install}
}

export type AppUpdates = ReturnType<typeof useAppUpdates>
