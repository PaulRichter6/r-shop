import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import type { LibraryCatalog, ProfileResult, SaveVersion } from '../src/types.ts'

test('Companion groups disc tracks, restores versioned saves, and shares account lists',async()=>{
  const temp=resolve(tmpdir())
  const fixture=await mkdtemp(join(temp,'rshop-companion-test-'))
  const library=join(fixture,'library')
  const listener=createServer().listen(0,'127.0.0.1')
  await once(listener,'listening')
  const {port}=listener.address() as {port:number}
  await new Promise<void>(done=>listener.close(()=>done()))
  const token=randomBytes(32).toString('hex')
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
  let processServer:ReturnType<typeof spawn>|undefined
  const send = async (path:string,body?:object,session?:string) => fetch('http://127.0.0.1:'+port+path,{
    headers:{...headers,...(session ? {'X-Profile-Session':session} : {})},method:body ? 'POST' : 'GET',
    body:body ? JSON.stringify(body) : undefined,signal:AbortSignal.timeout(6000),
  })
  const json=async <T>(path:string,body?:object,session?:string) => {
    const response=await send(path,body,session)
    assert.equal(response.status,200,await response.clone().text())
    return await response.json() as T
  }
  try {
    await mkdir(join(library,'PSX'),{recursive:true})
    await mkdir(join(library,'saves'))
    await writeFile(join(library,'PSX','Moon (Disc 1).cue'),'FILE "track.bin" BINARY\n TRACK 01 MODE1/2352')
    await writeFile(join(library,'PSX','track.bin'),'test disc track')
    const savePath=join(library,'saves','Custom.state1')
    await writeFile(savePath,'first version')
    const artworkFixture = `
      const request=globalThis.fetch
      globalThis.fetch=async (input,options) => {
        const url=new URL(input)
        if (url.hostname!=='www.steamgriddb.com') return request(input,options)
        if (options.headers.Authorization!=='Bearer fixture-steam-key')
          return new Response(null,{status:401})
        const data=url.pathname.includes('/autocomplete/')
          ? [{id:15,name:'Moon'}]
          : [{url:'https://cdn.steamgriddb.com/hero/moon.png',width:1000,height:500}]
        return Response.json({success:true,data})
      }
    `
    processServer=spawn(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(artworkFixture),'companion/server.mjs'],{env:{...process.env,BIND_HOST:'127.0.0.1',
      PORT:String(port),LIBRARY_DIR:library,LIBRARY_STATE_DIR:join(fixture,'state'),LIBRARY_TOKEN:token,
      LIBRARY_ADMIN_TOKEN:token,STEAMGRIDDB_API_KEY:'',LIBRARY_AUTO_ARTWORK:'false'}})
    for (let attempt=0;attempt<80;attempt++) {
      if ((await send('/v1/catalog').catch(()=>undefined))?.ok) break
      await delay(50)
    }
    const games=()=>json<LibraryCatalog>('/v1/catalog?kind=Game&group=1')
    const [game]=(await games()).items
    assert.deepEqual(game.versions?.map(file=>file.name),['Moon (Disc 1).cue','track.bin'])
    const artwork='/v1/artwork/'+game.id+'?variant=wide'
    assert.equal((await send(artwork)).status,400)
    await json('/v1/settings',{action:'configure',provider:'off',automatic:false,steamKey:'fixture-steam-key'})
    const choices=await json<{provider:string;choices:unknown[]}>(artwork)
    assert.equal(choices.provider,'steamgriddb')
    assert.equal(choices.choices.length,1)
    await json(artwork,{review:true})
    const reviews=()=>json<LibraryCatalog>('/v1/catalog?kind=Game&group=1&missing=review')
    assert.deepEqual((await reviews()).items[0].artworkReview,['wide'])
    await json(artwork,{review:false})
    assert.deepEqual((await reviews()).items,[])
    const [save]=(await json<LibraryCatalog>('/v1/catalog?kind=Save')).items
    const action='/v1/saves/'+save.id
    await json(action,{action:'assign',gameId:game.id})
    assert.equal((await games()).items[0].saves?.[0].id,save.id)
    const backup=()=>json<{versions:SaveVersion[]}>(action,{action:'backup'})
    const first=(await backup()).versions[0]
    assert.equal((await backup()).versions.length,1)
    await writeFile(savePath,'second version')
    assert.equal((await backup()).versions.length,2)
    assert.equal(await (await send('/v1/save-backups/'+first.id)).text(),'first version')
    assert.equal(await (await send('/v1/files/'+save.id)).text(),'second version')

    const account='/v1/profile'
    const login={username:'testpilot',password:randomBytes(18).toString('hex')}
    const profile={name:'Test Pilot',shape:1,skin:0,shirt:0,expression:0,hair:0,hairColor:0,accessory:0}
    const register=await json<ProfileResult & {session:string}>(account,{action:'register',...login,profile})
    const second=await json<ProfileResult & {session:string}>(account,{action:'login',...login})
    const tag={name:'Discs',extensions:['cue']}
    await json(account,{action:'sync',operations:[{collection:'tags',remove:[],put:[tag]}]},register.session)
    assert.deepEqual((await json<ProfileResult>(account,{action:'sync'},second.session)).shared?.tags,[tag])
    await json(account,{action:'sync',operations:[{collection:'tags',remove:['discs'],put:[]}]},second.session)
    assert.deepEqual((await json<ProfileResult>(account,{action:'sync'},register.session)).shared?.tags,[])

    const files=[['Nintendo DS','Kart-Tour DS.nds'],['3DS','Kart Tour 7 (Europe).7z'],['Wii-U','Fixture.wua'],
      ['Original Xbox','Fixture.xiso'],['Xbox 360','Fixture.xex'],['Playstation 3','Fixture.pkg'],['Windows Games','Fixture.exe'],
      ['PortMaster','Fixture.sh']]
    for (const [folder,name] of files) {
      await mkdir(join(library,folder),{recursive:true})
      await writeFile(join(library,folder,name),'catalog fixture')
    }
    await utimes(join(library,'Nintendo DS','Kart-Tour DS.nds'),new Date(),new Date('2025-01-01'))
    await json('/v1/settings',{action:'rescan'})
    const racing=(await json<LibraryCatalog>('/v1/catalog?kind=Game&group=1&sort=recent&q=Kart%20Tour')).items
    assert.deepEqual(racing.map(entry=>entry.system),['3DS','DS'])
    const ds=(await json<LibraryCatalog>('/v1/catalog?kind=Game&q=nds%20Kart%20Tou')).items
    assert.equal(ds[0]?.name,'Kart-Tour DS.nds')
    const systems=(await games()).systems
    for (const value of ['Wii U','Xbox','Xbox 360','PlayStation 3','PC']) assert.ok(systems.includes(value))
    assert.equal((await json<LibraryCatalog>('/v1/catalog?kind=Port')).items[0]?.name,'Fixture.sh')
  } finally {
    if (processServer && processServer.exitCode===null && processServer.signalCode===null) {
      const stopped=once(processServer,'exit')
      processServer.kill()
      await stopped
    }
    if (dirname(fixture)===temp && basename(fixture).startsWith('rshop-companion-test-'))
      await rm(fixture,{recursive:true,force:true})
  }
})
