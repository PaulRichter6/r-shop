import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { ArchiveResult, DesktopApi, DownloadJob } from '../src/types.ts'

let searchSequence = 0
const api: DesktopApi = {
  search: async (input,progress) => {
    if (!progress) return ipcRenderer.invoke('archive:search',input)
    const requestId = ++searchSequence
    const listener = (_event:IpcRendererEvent, id:number, result:ArchiveResult) => {
      if (id === requestId) progress(result)
    }
    ipcRenderer.on('archive:progress',listener)
    try {return await ipcRenderer.invoke('archive:search',input,requestId)}
    finally {ipcRenderer.removeListener('archive:progress',listener)}
  },
  cover: game => ipcRenderer.invoke('archive:cover',game),
  detail: game => ipcRenderer.invoke('archive:detail', game),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings, key) => ipcRenderer.invoke('settings:save', settings, key),
  pickDirectory: () => ipcRenderer.invoke('settings:pick'),
  testConnection: key => ipcRenderer.invoke('settings:test', key),
  enqueue: (id, system, path) => ipcRenderer.invoke('job:enqueue', id, system, path),
  cancel: id => ipcRenderer.invoke('job:cancel', id),
  listJobs: () => ipcRenderer.invoke('job:list'),
  onJob: callback => {
    const handler = (_event: IpcRendererEvent, job: DownloadJob) => callback(job)
    ipcRenderer.on('job:update', handler)
    return () => { ipcRenderer.removeListener('job:update', handler) }
  },
}
contextBridge.exposeInMainWorld('cartridge', api)
