import { Archive, AudioLines, Bell, ChevronDown, ChevronUp, FolderOpen, KeyRound, MonitorUp, Moon, RefreshCw, Server, Settings2, Sun, UserRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AudioSettings, AvatarProfile, ProfileAction, ProfileResult, Settings } from '../types.ts'
import { isAndroid } from '../platform/android.ts'
import { useAutosave } from '../hooks/use-autosave.ts'
import { Overlay } from './Overlay.tsx'
import { PanelHeading } from './Ui.tsx'
import { LibrarySettingsPanel } from './LibrarySettings.tsx'
import { ProfileEditor } from './Profile.tsx'
import type { AppUpdates } from '../hooks/use-app-updates.ts'

const tabs = [
  {id:'profile',text:'Profile',icon:UserRound},{id:'sources',text:'Sources',icon:Server},
  {id:'downloads',text:'Downloads',icon:FolderOpen},{id:'display',text:'Display & sound',icon:AudioLines},
] as const
export type SettingsTab = typeof tabs[number]['id']

export function Preferences({value,save,close,previewAudio,archiveEnabled,toggleArchive,connectLibrary,address,refreshLibrary,
  initialTab,profile,account,accountLoading,accountError,onAccount,onProfile,sharedFavorites,syncStatus,changeSharedFavorites,syncNow,updates}: {
  value:Settings;save:(value:Settings,key?:string)=>Promise<void>;close:()=>void
  previewAudio:(settings?:AudioSettings)=>void
  archiveEnabled:boolean;toggleArchive:(enabled:boolean)=>void;connectLibrary?:()=>void;address:string;refreshLibrary:()=>void
  initialTab:SettingsTab;profile:AvatarProfile|null;account:ProfileResult|null;accountLoading:boolean;accountError:string
  onAccount:(request:ProfileAction)=>Promise<ProfileResult>;onProfile:(profile:AvatarProfile)=>Promise<void>
  sharedFavorites:boolean;syncStatus:string;changeSharedFavorites:(value:boolean)=>void;syncNow:()=>void
  updates:AppUpdates
}) {
  const [tab,setTab] = useState(initialTab)
  const [draft,setDraft] = useState(value)
  const [key,setKey] = useState('')
  const [busy,setBusy] = useState(false)
  const [feedback,setFeedback] = useState<{text:string;error:boolean}>()
  const panel = useRef<HTMLDivElement>(null)
  const latest = useRef(value)
  const auto = useAutosave(save)
  const {music,sounds,musicVolume,sfxVolume} = draft
  useEffect(()=>{previewAudio({music,sounds,musicVolume,sfxVolume})},[previewAudio,music,sounds,musicVolume,sfxVolume])
  useEffect(()=>()=>previewAudio(undefined),[previewAudio])
  const modify = <K extends keyof Settings>(field:K,next:Settings[K]) => {
    const updated = {...latest.current,[field]:next}
    latest.current=updated
    setDraft(updated)
    auto.save(updated)
  }
  const order = (index:number,delta:number) => {
    const next = [...latest.current.regionOrder]
    ;[next[index],next[index+delta]]=[next[index+delta],next[index]]
    modify('regionOrder',next)
  }
  async function run(action:()=>Promise<void>) {
    setBusy(true);setFeedback(undefined)
    try {await action()}
    catch (error) {setFeedback({text:error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /,'') : 'Could not update settings.',error:true})}
    finally {setBusy(false)}
  }
  const keyAction = (newKey:string) => void run(async()=>{
    await save(latest.current,newKey)
    setKey('')
    setFeedback({text:newKey ? 'TorBox key saved' : 'TorBox key removed',error:false})
  })
  const test = () => void run(async()=>{
    await window.cartridge?.testConnection(key.trim() || undefined)
    setFeedback({text:'TorBox connection verified',error:false})
  })
  const pickFolder = () => void run(async()=>{
    const folder = await window.cartridge?.pickDirectory()
    if (folder) modify('directory',folder)
  })
  const working = busy || auto.status==='Saving…'
  return <Overlay close={close} label="Settings" wide className="settings-overlay">
    <PanelHeading title="Settings" icon={Settings2} close={close}/>
    <div className="preferences">
      <nav className="preferences-nav" aria-label="Settings sections" data-controller-nav>
        {tabs.map(({id,text,icon:Icon})=><button type="button" key={id} aria-current={tab===id ? 'page' : undefined}
          onClick={()=>{setTab(id);panel.current?.scrollTo({top:0});setFeedback(undefined)}}>
          <Icon aria-hidden/><span>{text}</span>
        </button>)}
      </nav>
      <div className="panel-body preferences-body" ref={panel}>
        {tab==='profile' && <><ProfileEditor key={address+'|'+(account?.username ?? '')} profile={profile} username={account?.username}
          loading={accountLoading} accountError={accountError} canConnect={!!address && !!window.cartridge?.libraryProfile}
          onAccount={onAccount} onSave={onProfile}/>
          {account?.username && <section className="setting-group">
            <h3><RefreshCw aria-hidden/>Library preferences</h3>
            <label className="toggle"><input checked={sharedFavorites} type="checkbox"
              onChange={event=>changeSharedFavorites(event.target.checked)}/>Sync favorites and search tags</label>
            {sharedFavorites && <div className="row-actions">
              <button type="button" className="soft-button" onClick={syncNow}>Sync now</button>
              <span className="muted" role="status">{syncStatus}</span>
            </div>}
          </section>}
        </>}
        {tab==='sources' && <>
          {updates.enabled && <section className="setting-group">
            <h3><RefreshCw aria-hidden/>App updates</h3>
            <p className="muted">{updates.status?.installed ? 'Installed version '+updates.status.installed : 'Updates from GitHub Releases'}
              {updates.status?.available && ' · Alpha '+updates.status.available+' available'}</p>
            <div className="row-actions">
              <button type="button" className="soft-button" disabled={!!updates.busy} onClick={()=>void updates.check()}>
                {updates.busy==='check' ? 'Checking…' : 'Check for updates'}
              </button>
              {updates.status?.available && <button type="button" className="primary" disabled={!!updates.busy} onClick={()=>void updates.install()}>
                {updates.busy==='install' ? 'Preparing update…' : 'Install update'}
              </button>}
            </div>
            {updates.notice && <p role="status" className={updates.failed ? 'error' : 'muted'}>{updates.notice}</p>}
          </section>}
          <section className="setting-group">
            <h3><Archive aria-hidden/>Internet Archive</h3>
            <label className="toggle"><input type="checkbox" checked={archiveEnabled}
              onChange={event=>toggleArchive(event.target.checked)}/>Search Internet Archive</label>
          </section>
          {connectLibrary && <LibrarySettingsPanel key={address} address={address} connect={connectLibrary} refresh={refreshLibrary}/>}
        </>}
        {tab==='downloads' && <>
          <section className="setting-group">
            <h3><FolderOpen aria-hidden/>Download storage</h3>
            <div className="field"><span>Destination folder</span>
              <p className="folder-label" title={draft.directory || undefined}>
                {draft.directory || (window.cartridge ? 'No folder selected' : 'Folder selection is available in the installed app')}
              </p>
            </div>
            <div className="row-actions"><button className="soft-button" type="button" disabled={!window.cartridge || busy}
              onClick={pickFolder}>Choose folder</button></div>
            {isAndroid() && <label className="toggle"><input type="checkbox" checked={draft.askDownloadFolder===true}
              onChange={event=>modify('askDownloadFolder',event.target.checked)}/>Ask where to save each download</label>}
            <label className="toggle"><input type="checkbox" checked={draft.extract}
              onChange={event=>modify('extract',event.target.checked)}/>Automatically extract ZIP and 7z files</label>
            {window.cartridge?.enableNotifications && <button className="soft-button" type="button" onClick={()=>void run(async()=>{
              const active=await window.cartridge?.enableNotifications?.()
              setFeedback({text:active ? 'Download notifications enabled' : 'Allow notifications in Android',error:false})
            })}><Bell aria-hidden/>Download notifications</button>}
          </section>
          <section className="setting-group">
            <h3><KeyRound aria-hidden/>TorBox</h3>
            <label className="field"><span>API key</span><input disabled={!window.cartridge || busy} type="password"
              autoComplete="off" placeholder={value.keySaved ? 'Key saved' : ''} value={key} onChange={event=>setKey(event.target.value)}/>
            </label>
            <div className="row-actions">
              <button className="soft-button" type="button" disabled={!window.cartridge || working || !key.trim()}
                onClick={()=>keyAction(key.trim())}>Save key</button>
              <button className="soft-button" type="button" disabled={!window.cartridge || working || (!key.trim() && !value.keySaved)}
                onClick={test}>Test connection</button>
              {value.keySaved && <button className="text-button" type="button" disabled={working} onClick={()=>keyAction('')}>Remove key</button>}
            </div>
          </section>
          <section className="setting-group">
            <h3><Archive aria-hidden/>Region priority</h3>
            <ol className="region-list">{draft.regionOrder.map((region,index)=><li key={region}>
              <span>{region}</span>
              <button type="button" className="icon-button" aria-label={'Move '+region+' up'} disabled={index===0}
                onClick={()=>order(index,-1)}><ChevronUp aria-hidden/></button>
              <button type="button" className="icon-button" aria-label={'Move '+region+' down'} disabled={index===draft.regionOrder.length-1}
                onClick={()=>order(index,1)}><ChevronDown aria-hidden/></button>
            </li>)}</ol>
          </section>
        </>}
        {tab==='display' && <>
          <section className="setting-group">
            <h3><Sun aria-hidden/>Appearance</h3>
            <div className="row-actions">
              <button type="button" className="soft-button" aria-pressed={draft.theme==='light'} onClick={()=>modify('theme','light')}><Sun aria-hidden/>Light</button>
              <button type="button" className="soft-button" aria-pressed={draft.theme==='dark'} onClick={()=>modify('theme','dark')}><Moon aria-hidden/>Dark</button>
            </div>
          </section>
          <section className="setting-group">
            <h3><AudioLines aria-hidden/>Sound</h3>
            <label className="toggle"><input type="checkbox" checked={music} onChange={event=>modify('music',event.target.checked)}/>Ambient music</label>
            <label className="volume-field"><span>Music volume <output>{musicVolume}%</output></span>
              <input type="range" min="0" max="100" step="1" value={musicVolume} aria-label="Music volume"
                onChange={event=>modify('musicVolume',event.target.valueAsNumber)}/></label>
            <label className="toggle"><input type="checkbox" checked={sounds} onChange={event=>modify('sounds',event.target.checked)}/>Interface sounds</label>
            <label className="volume-field"><span>SFX volume <output>{sfxVolume}%</output></span>
              <input type="range" min="0" max="100" step="1" value={sfxVolume} aria-label="SFX volume"
                onChange={event=>modify('sfxVolume',event.target.valueAsNumber)}/></label>
          </section>
          {isAndroid() && <section className="setting-group">
            <h3><MonitorUp aria-hidden/>Second screen</h3>
            <label className="toggle"><input type="checkbox" checked={draft.dualDisplay!==false}
              onChange={event=>modify('dualDisplay',event.target.checked)}/>Show artwork and download status on a connected display</label>
            <label className="toggle"><input type="checkbox" checked={draft.dualAvatar===true} disabled={draft.dualDisplay===false}
              onChange={event=>modify('dualAvatar',event.target.checked)}/>Show profile avatar on the second screen</label>
          </section>}
        </>}
      </div>
    </div>
    <footer className="preferences-footer">
      <span className={feedback?.error || auto.failed ? 'error' : 'muted'} role="status">
        {feedback?.text || auto.status || 'Preferences save automatically'}
      </span>
      {auto.failed && <button type="button" className="text-button" onClick={auto.retry}>Retry save</button>}
    </footer>
  </Overlay>
}
