import { test } from 'node:test'
import assert from 'node:assert/strict'
import { InternetArchiveService } from '../src/services/internet-archive.ts'
import { activeCollections, activeLists, activeSearchTags, createAddon, installAddon, parseAddon, replaceAddon, toggleAddon } from '../src/services/addons.ts'
import { systems } from '../src/types.ts'
import { TorboxService, TorboxTransportError, selectTorrentFile } from '../src/services/torbox.ts'
import { SteamGridArtwork, withDeviceArtwork } from '../src/services/steamgriddb.ts'
import { matchesExtension, parseSearchTag } from '../src/services/search-tags.ts'

const target = {path:'Games/Sample (USA) (En,Fr).gba', region:'USA', languages:['En','Fr'], size:24}
const torrentUrl = 'https://archive.org/download/sample/sample_archive.torrent'

test('Public Archive client scopes discovery and gates pasted links, files and torrents by source or declared license', async () => {
  const service = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/advancedsearch.php') {
      assert.match(url.searchParams.get('q') ?? '',/collection:gutenberg OR collection:librivoxaudio/)
      return Response.json({response:{numFound:1,docs:[{identifier:'approved'}]}})
    }
    const id = url.pathname.split('/').at(-1)
    return Response.json({metadata:{title:'Fixture',...(id === 'approved' ? {collection:['gutenberg']} :
      id === 'licensed' ? {licenseurl:'https://creativecommons.org/publicdomain/zero/1.0/'} : {})},
      files:[{name:'Neutral.gba'},{name:'fixture_archive.torrent'}]})
  },true)
  assert.equal((await service.searchItems('fixture',1,true)).items[0].identifier,'approved')
  assert.deepEqual(await service.listItemFiles('unknown'),[])
  await assert.rejects(service.searchItems('https://archive.org/details/unknown',1,true),/approved Archive sources/)
  assert.deepEqual(await service.getGames('unknown'),[])
  assert.equal((await service.getGames('licensed'))[0].archive?.source?.kind,'torrent')
  assert.deepEqual((await service.search({query:'Fixture',general:true})).games,[])
})

test('Extension tags retain an independent name and match only final suffixes', () => {
  const tag = parseSearchTag({name:' My downloads ',extensions:['nsp','.XCI','NSP']})
  assert.deepEqual(tag,{name:'My downloads',extensions:['nsp','xci']})
  assert.deepEqual(parseSearchTag('Legacy shortcut'),{name:'Legacy shortcut'})
  assert.equal(matchesExtension('games/title.NSP',tag.extensions!),true)
  assert.equal(matchesExtension('games/title.nsp.zip',tag.extensions!),false)
  assert.equal(matchesExtension('games.nsp/README',tag.extensions!),false)
  assert.throws(() => parseSearchTag({name:'Invalid',extensions:['*.nsp']}))
  const pack = parseAddon(JSON.stringify({schemaVersion:1,id:'extensions',name:'Extension tags',tags:[tag,'Old tag']}))
  assert.deepEqual(pack.tags,[tag,'Old tag'])
})

test('Archive checks file listings for extension tags, including pasted item links', async () => {
  const archive = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/advancedsearch.php')
      return Response.json({response:{numFound:2,docs:[{identifier:'sample'},{identifier:'other'}]}})
    const mixed = url.pathname === '/metadata/sample'
    return Response.json({metadata:{title:'Sample'},files:mixed
      ? [{name:'nested/document.PDF'},{name:'document.epub'}] : [{name:'document.pdf.zip'},{name:'private.pdf',private:true}]})
  })
  assert.deepEqual((await archive.searchItems('sample',1,true,undefined,['pdf'])).items.map(item => item.identifier),['sample'])
  assert.equal((await archive.searchItems('https://archive.org/details/other',1,false,undefined,['pdf'])).items.length,0)
})

test('Archive shows the public index before slower imported filename hits and reuses both responses', async () => {
  let release:() => void = () => {}
  const pending = new Promise<void>(resolve => {release=resolve})
  const requests:string[] = []
  const service = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    requests.push(url.pathname)
    if (url.pathname === '/advancedsearch.php') {
      assert.match(url.searchParams.get('q') ?? '',/collection:gutenberg OR collection:librivoxaudio/)
      assert.match(url.searchParams.get('q') ?? '',/title:tour\*/)
      return Response.json({response:{numFound:1,docs:[{identifier:'book',title:'Kart Tour'}]}})
    }
    await pending
    return Response.json({metadata:{title:'Homebrew compilation',licenseurl:'https://creativecommons.org/publicdomain/zero/1.0/'},
      files:[{name:'Cart/Kart Tour 7 (Europe).gba'}]})
  },true)
  let readIndex:() => void = () => {}
  const indexVisible = new Promise<void>(resolve => {readIndex=resolve})
  const progress:string[][] = []
  const sources = [{identifier:'compilation'}]
  const search = service.searchItems('kart tour',1,true,undefined,[],sources,{},result => {
    progress.push(result.items.map(item => item.identifier))
    if (result.items.length) readIndex()
  })
  await indexVisible
  assert.deepEqual(progress,[['book']])
  release()
  const result = await search
  assert.equal(result.imported?.[0].matchedPath,'Cart/Kart Tour 7 (Europe).gba')
  assert.deepEqual(await service.searchItems('kart tour',1,true,undefined,[],sources),result)
  assert.deepEqual(requests,['/advancedsearch.php','/metadata/compilation'])
})

test('Scoped lists preserve manual game order, filter versions and never expose blocked archive items', async () => {
  const service = new InternetArchiveService(async input => {
    const id = new URL(String(input)).pathname.split('/').at(-1)
    return Response.json({
      metadata:{title:id,...(id === 'blocked' ? {} : {licenseurl:'https://creativecommons.org/licenses/by/4.0/'})},
      files:[{name:id+'.gba'},{name:id+'.nes'}],
    })
  },true)
  const collections = [{identifier:'zulu'},{identifier:'alpha'},{identifier:'blocked'}]
  const listing = await service.searchItems('',1,true,undefined,['gba'],collections,{onlyItems:true,sort:'title'})
  assert.deepEqual(listing.items.map(item => item.identifier),['alpha','zulu'])
  assert.equal(listing.unavailable,1)
  const result = await service.search({query:'',collections,sort:'listed',extensions:['gba']})
  assert.deepEqual(result.games.map(game => game.archive?.versions[0].path),['zulu.gba','alpha.gba'])
})

test('Built-in quick lists stay scoped and use a stable explicit Archive sort', async () => {
  const service = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    assert.equal(url.searchParams.get('q'),'collection:librivoxaudio')
    assert.deepEqual(url.searchParams.getAll('sort[]'),['publicdate desc','identifier asc'])
    return Response.json({response:{numFound:1,docs:[{identifier:'book',title:'Audiobook'}]}})
  },true)
  const result = await service.searchItems('',1,true,undefined,[],[],{source:'librivoxaudio',sort:'recent'})
  assert.equal(result.items[0].title,'Audiobook')
})

test('Game pages combine Archive listings and expose a next page only when another game exists', async () => {
  const searches:number[] = []
  const archive = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/advancedsearch.php') {
      const page = Number(url.searchParams.get('page'))
      searches.push(page)
      return Response.json({response:{numFound:25,docs:[{identifier:'batch-'+page}]}})
    }
    const group = Number(url.pathname.at(-1))
    const counts = [4,13,10]
    return Response.json({metadata:{title:'3DS games'},files:Array.from({length:counts[group-1]},(_,i) => (
      {name:'Game '+group+'-'+i+'.cia'}
    ))})
  })
  const search = (page:number) => archive.search({query:'',system:'3DS',page})
  const [first,second,third] = [await search(1),await search(2),await search(3)]
  assert.deepEqual([first,second,third].map(result => [result.games.length,result.hasNext]),[[12,true],[12,true],[3,false]])
  assert.equal(new Set([...first.games,...second.games,...third.games].map(game => game.id)).size,27)
  assert.deepEqual(await search(1),first)
  assert.deepEqual(searches,[1,2,3])
})

test('SteamGridDB selects an exact, unambiguous title and caches a portrait cover', async () => {
  const requests:string[] = []
  const cover = 'https://cdn.steamgriddb.com/grid/test.png'
  const artwork = new SteamGridArtwork(async <T,>(path:string) => {
    requests.push(path)
    return (path.startsWith('search/') ? [
      {id:7,name:'Kart Tour 7'},{id:8,name:'Kart Tour 8'},
    ] : [
      {url:'https://invalid.example/grid.png',width:600,height:900,score:100},
      {url:cover,width:600,height:900,score:0},
    ]) as T[]
  })
  assert.equal(await artwork.cover('Kart Tour 7'),cover)
  assert.equal(await artwork.cover('Kart Tour 7'),cover)
  assert.deepEqual(requests,['search/autocomplete/kart%20tour%207','grids/game/7'])
})

test('Library artwork reuses the device key when the server has no artwork provider', async () => {
  const requests:string[]=[]
  const artwork=new SteamGridArtwork(async <T,>(path:string)=>{
    requests.push(path)
    if (path.includes('autocomplete')) return [{id:42,name:'Test Strategy'}] as T[]
    return [{url:'https://cdn.steamgriddb.com/hero/test.webp',width:1280,height:720,score:5},
      {url:'https://example.test/hero/test.webp',width:1280,height:720,score:10}] as T[]
  })
  const result=await withDeviceArtwork(async ()=>{throw new Error('Choose and save a provider in Settings → Sources.')},
    ()=>artwork.search('Test Strategy','wide'))
  assert.deepEqual(requests,['search/autocomplete/test%20strategy','heroes/game/42','grids/game/42'])
  assert.deepEqual(result.choices,[{url:'https://cdn.steamgriddb.com/hero/test.webp',
    thumb:'https://cdn.steamgriddb.com/hero/test.webp',title:'Test Strategy'}])
  await assert.rejects(withDeviceArtwork(async ()=>{throw new Error('Library request returned status 401.')},
    ()=>artwork.search('Test Strategy','wide')),/401/)
  assert.equal(requests.length,3)
})

test('Library artwork accepts square covers on the alternate SteamGridDB CDN after an empty server search',async()=>{
  const service=new SteamGridArtwork(async <T,>(path:string)=>path.includes('autocomplete')
    ? [{id:42,name:'Test Strategy'}] as T[]
    : [{url:'https://cdn2.steamgriddb.com/grid/example.webp',width:1024,height:1024}] as T[])
  const result=await withDeviceArtwork(async()=>({query:'Test Strategy',choices:[]}),
    ()=>service.search('Test Strategy','portrait'))
  assert.equal(result.choices[0]?.url,'https://cdn2.steamgriddb.com/grid/example.webp')
})

test('Manual wide artwork search falls back to grids and keeps extra sizes', async () => {
  const grids = Array.from({length:10}, (_,index)=>({
    url:'https://cdn2.steamgriddb.com/grid/cover-'+index+'.webp', width:600, height:index===0 ? 300 : 900,
  }))
  const service = new SteamGridArtwork(async <T,>(path:string) => {
    if (path.startsWith('search/')) return [{id:42,name:'Test Strategy'}] as T[]
    if (path.startsWith('heroes/')) return []
    return grids as T[]
  })
  const result = await service.search('Test Strategy','wide')
  assert.equal(result.choices.length, 10)
  assert.equal(result.choices[0]?.url, grids[0].url)
})

test('Archive file browsing searches multiple media types and hides restricted or unsafe files', async () => {
  const requests: URL[] = []
  const fetcher: typeof fetch = async input => {
    const url = new URL(String(input))
    requests.push(url)
    if (url.pathname === '/advancedsearch.php')
      return Response.json({response:{numFound:25,docs:[{identifier:'sample',title:'A &amp; B',mediatype:'texts'}]}})
    if (url.pathname === '/metadata/restricted')
      return Response.json({metadata:{'access-restricted-item':'true'},files:[{name:'book.pdf'}]})
    assert.equal(url.pathname,'/metadata/sample')
    return Response.json({metadata:{title:'A &amp; B',mediatype:'texts'},files:[
      {name:'edition/book.pdf',size:'200'},
      {name:'zero.txt',size:'0'},
      {name:'restricted.pdf',private:true},
      {name:'../invalid.pdf'},
      {name:'a//invalid.pdf'},
    ]})
  }
  const archive = new InternetArchiveService(fetcher)
  assert.deepEqual(await archive.searchItems('Sample OR media',1,false),{items:[],more:false})
  assert.equal(requests.length,0)
  const result = await archive.searchItems('Sample OR media',1,true)
  assert.equal(requests[0].searchParams.get('q'),'"Sample" AND "OR" AND "media"')
  assert.deepEqual(result,{items:[{identifier:'sample',title:'A & B',mediaType:'texts'}],more:true})
  assert.deepEqual(await archive.searchItems('https://archive.org/download/sample/book.pdf',1,false),{...result,more:false})
  assert.deepEqual(await archive.listItemFiles('sample'),[{path:'edition/book.pdf',size:200},{path:'zero.txt',size:0}])
  assert.deepEqual(await archive.listItemFiles('restricted'),[])
  assert.equal(requests.length,3)
})

test('Archive search resolves public ROM versions, a torrent and related media', async () => {
  const fetcher: typeof fetch = async input => {
    const url = new URL(String(input))
    if (url.pathname === '/advancedsearch.php') {
      assert.match(url.searchParams.get('q') ?? '', /title:"sample"/)
      assert.equal(url.searchParams.get('fl[]'),'identifier')
      return Response.json({response:{numFound:1,docs:[{identifier:'sample'}]}})
    }
    assert.equal(url.pathname,'/metadata/sample')
    return Response.json({
      metadata:{title:'GBA Sample Collection', creator:'Example Studio', date:'2008-01-01', description:'<p>Example &amp; test</p>'},
      files:[
        {name:target.path,size:'24'},
        {name:'Games/Sample (Europe).gba',size:'36'},
        {name:'Games/Sample (Japan).gba',private:'true'},
        {name:'sample_archive.torrent'},
        {name:'shots/example.png'},
        {name:'preview.mp4'},
      ],
    })
  }
  const result = await new InternetArchiveService(fetcher).search({query:'Sample',system:'GBA'})
  assert.equal(result.games.length,1)
  const game = result.games[0]
  assert.equal(game.title,'Sample')
  assert.equal(game.description,'Example & test')
  assert.equal(game.developer,'Example Studio')
  assert.deepEqual(game.archive?.source,{kind:'torrent',url:torrentUrl})
  assert.deepEqual(game.archive?.versions[0],target)
  assert.equal(game.archive?.versions.length,2)
  assert.equal(game.screenshots?.length,1)
  assert.ok(game.video?.endsWith('preview.mp4'))
})

test('Title search recognizes a platform prefix and ignores unrelated files and other installments', async () => {
  let metadataReads = 0
  const archive = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/advancedsearch.php') {
      assert.match(url.searchParams.get('q') ?? '', /^mediatype:software AND title:"kart tour 7" AND \(subject:"3ds"/)
      return Response.json({response:{numFound:1,docs:[{identifier:'mixed'}]}})
    }
    metadataReads++
    return Response.json({metadata:{title:'Mixed collection'},files:[
      {name:'Kart Tour 70.cia'},
      {name:'Kart Tour 7 (USA).nds'},
      {name:'GBA Racing.gba'},
      {name:'[MOD] Kart Tour 7.cia'},
      {name:'Kart Tour 7 (Europe).cia'},
    ]})
  })
  const results = await archive.search({query:'3DS Kart Tour 7'})
  assert.deepEqual(results.games.map(({title,system}) => ({title,system})),[
    {title:'Kart Tour 7',system:'3DS'},
    {title:'[MOD] Kart Tour 7',system:'3DS'},
  ])
  await archive.search({query:'Kart Tour 7',system:'3DS'})
  assert.equal(metadataReads,1)
})

test('Restricted Archive items never expose payloads', async () => {
  const service = new InternetArchiveService(async () => Response.json({
    metadata:{'access-restricted-item':'true'}, files:[{name:'Private.gba'}],
  }))
  assert.deepEqual(await service.getGames('restricted'),[])
})

test('Progressive search publishes direct hits before an imported collection arrives', async () => {
  const collection = 'test-handheld-collection'
  let release!:()=>void
  const wait = new Promise<void>(resolve => {release=resolve})
  const archive = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/advancedsearch.php') {
      return Response.json({response:{numFound:1,docs:[{identifier:'direct'}]}})
    }
    if (url.pathname.endsWith(collection)) {
      await wait
      return Response.json({metadata:{title:'3DS individual games'},files:[{name:'Kart Tour 7 (Europe).zip'}]})
    }
    return Response.json({metadata:{title:'Direct listing'},files:[{name:'Kart Tour 7.cia'}]})
  })
  const progress:string[][] = []
  const results = await archive.search({query:'3DS Kart Tour 7',collections:[{identifier:collection,system:'3DS'}]},undefined,snapshot => {
    progress.push(snapshot.games.map(game => game.archive!.identifier))
    if (progress.length === 1) release()
  })
  assert.deepEqual(progress, [['direct'],['direct',collection]])
  assert.equal(results.games[1].archive?.versions[0].path,'Kart Tour 7 (Europe).zip')
})

test('Disabled general search uses only explicitly selected Archive collections', async () => {
  const sources = systems.map((system,index) => ({identifier:'fixture-' + index,system}))
  const requested = new Set<string>()
  const archive = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    assert.notEqual(url.pathname,'/advancedsearch.php')
    const id = url.pathname.split('/').at(-1)!
    requested.add(id)
    return Response.json({metadata:{title:'Individual games'},files:[{name:'Fixture Game.zip'}]})
  })
  const result = await archive.search({query:'Fixture Game',general:false,collections:sources},undefined,() => {})
  const second = await archive.search({query:'Fixture Game',general:false,collections:sources,page:2})
  assert.deepEqual(requested,new Set(sources.map(source => source.identifier)))
  const games=[...result.games,...second.games]
  assert.equal(games.length,sources.length)
  assert.equal(new Set(games.map(game => game.system)).size,systems.length)
})

test('Default title search does not request any bundled collections', async () => {
  const requested:string[] = []
  const archive = new InternetArchiveService(async input => {
    const url = new URL(String(input))
    requested.push(url.pathname)
    return Response.json({response:{numFound:0,docs:[]}})
  })
  const result = await archive.search({query:'Fixture Game'},undefined,() => {})
  assert.equal(result.games.length,0)
  assert.ok(requested.every(path => path === '/advancedsearch.php'))
})

test('Community packages round-trip as local JSON and require explicit activation', () => {
  const pack = createAddon('Homebrew example','https://archive.org/details/example-homebrew','GBA')
  assert.deepEqual(parseAddon(JSON.stringify(pack)),pack)
  const installed = installAddon({archiveEnabled:true,installed:[]},pack)
  assert.deepEqual(activeCollections(installed),[])
  assert.deepEqual(activeCollections(toggleAddon(installed,pack.id)),[{identifier:'example-homebrew',system:'GBA'}])
  assert.throws(() => createAddon('Invalid host','https://example.com/details/work'),/Archive item identifier/)
  assert.throws(() => createAddon('Bad paths','https://archive.org/download/item/file.gba'),/Archive item identifier/)
  assert.throws(() => installAddon(installed,pack),/already installed/)
})

test('Installing or reimporting a tag-only add-on activates its tags', () => {
  const pack = createAddon('Retro tags','',undefined,'NES\nSwitch')
  assert.deepEqual(pack.collections,[])
  assert.deepEqual(pack.tags,['NES','Switch'])
  const installed = installAddon({archiveEnabled:true,installed:[]},pack)
  assert.deepEqual(activeSearchTags(installed),['NES','Switch'])
  assert.deepEqual(activeCollections(installed),[])
  const disabled = toggleAddon(installed,pack.id)
  assert.deepEqual(activeSearchTags(disabled),[])
  const revised = {...pack,tags:[{name:'Switch',extensions:['nsp']}]}
  const reinstalled = installAddon(disabled,revised)
  assert.equal(reinstalled.installed.length,1)
  assert.deepEqual(activeSearchTags(reinstalled),revised.tags)
  assert.throws(() => createAddon('Duplicates','',undefined,'NES\nnes'))
})

test('Add-on quick lists validate their sources, preserve order and only appear after activation', () => {
  const pack = parseAddon(JSON.stringify({schemaVersion:1,id:'my-lists',name:'My lists',
    collections:[{identifier:'first'},{identifier:'second'}],
    tags:[{name:'Advance',system:'GBA',extensions:['.gba']}],
    lists:[{id:'picks',name:'Picks',mode:'games',items:['second','first'],system:'GBA'},
      {id:'books',name:'Books',mode:'files',sort:'popular',source:'gutenberg'}]}))
  assert.deepEqual(parseAddon(JSON.stringify(pack)),pack)
  const installed = installAddon({archiveEnabled:true,installed:[]},pack)
  assert.deepEqual(activeLists(installed),[])
  const enabled = toggleAddon(installed,pack.id)
  assert.deepEqual(activeLists(enabled)[0].collections.map(item => item.identifier),['second','first'])
  assert.equal(activeLists(enabled)[1].source,'gutenberg')
  assert.equal(replaceAddon(enabled,pack).installed[0].enabled,true)
  assert.equal(replaceAddon(enabled,{...pack,collections:[...pack.collections,{identifier:'new'}]}).installed[0].enabled,false)
  const broken = {...pack,lists:[{id:'bad',name:'Bad',mode:'games',items:['not-declared']}]}
  assert.throws(() => parseAddon(JSON.stringify(broken)),/declared in this package/)
})

test('Add-ons can open local catalog and favorite lists without Archive sources', () => {
  const input={schemaVersion:1,id:'local-lists',name:'Local lists',
    tags:[{name:'PS3',system:'PlayStation 3',libraryKind:'Game'},{name:'Ports',libraryKind:'Port'}],
    lists:[{id:'kart-tour',name:'Kart Tour',mode:'library',query:'Kart Tour',libraryKind:'Game'},
      {id:'top',name:'My top games',mode:'favorites',sort:'recent'}]}
  const pack=parseAddon(JSON.stringify(input))
  const installed=installAddon({archiveEnabled:false,installed:[]},pack)
  assert.equal(activeLists(installed)[0].query,'Kart Tour')
  assert.equal(activeLists(installed)[1].mode,'favorites')
  assert.deepEqual(activeSearchTags(installed),pack.tags)
  assert.throws(()=>parseAddon(JSON.stringify({...input,lists:[{...input.lists[0],source:'gutenberg'}]})),/local filters/)
})

test('Archive finds Switch-format files only under the matching system filter', async () => {
  const archive = new InternetArchiveService(async () => Response.json({
    metadata:{title:'Homebrew sample'},files:[{name:'Fixture.nro'},{name:'Fixture.gba'}],
  }))
  const [game] = await archive.getGames('sample','Switch')
  assert.equal(game.system,'Switch')
  assert.equal(game.archive?.versions[0].path,'Fixture.nro')
})

test('Archive turns Game Boy and Master System files into game cards without a platform hint', async () => {
  const service = new InternetArchiveService(async () => Response.json({
    metadata:{title:'Homebrew shelf',licenseurl:'https://creativecommons.org/licenses/by/4.0/'},
    files:[{name:'Handheld Garden.gb'},{name:'Handheld Garden Color.gbc'},{name:'Moggy Master.sms'}],
  }),true)
  const collections = [{identifier:'homebrew-shelf'}]
  const games = await service.search({query:'',collections,sort:'title'})
  assert.deepEqual(games.games.map(game=>game.system),['Game Boy','GBC','Master System'])
  const result = await service.search({query:'moggy',collections,system:'Master System'})
  assert.equal(result.games[0]?.archive?.versions[0].path,'Moggy Master.sms')
})

test('Archive uses a uniquely matched cover with an explicit file-level CC0 declaration', async () => {
  const cc0 = 'https://creativecommons.org/publicdomain/zero/1.0/'
  const fetcher: typeof fetch = async () => Response.json({
    metadata:{title:'GBA example collection',licenseurl:cc0},
    files:[
      {name:'Example (USA).gba'},
      {name:'Unmarked.gba'},
      {name:'Ambiguous.gba'},
      {name:'covers/Example (USA).png',licenseurl:cc0},
      {name:'covers/Unmarked.png'},
      {name:'covers/Ambiguous (USA).png',licenseurl:cc0},
      {name:'covers/Ambiguous (Japan).png',licenseurl:cc0},
    ],
  })
  const games = await new InternetArchiveService(fetcher).getGames('sample')
  assert.equal(games[0].artwork,'https://archive.org/download/sample/covers/Example%20(USA).png')
  assert.equal(games[0].openArchiveCover,true)
  assert.ok(games.slice(1).every(game => game.artwork === 'https://archive.org/services/img/sample' && !game.openArchiveCover))
})

test('Native torrent upload receives only the Archive URL and preserves the failure stage', async () => {
  const source = {kind:'torrent' as const,url:torrentUrl}
  const service = new TorboxService('native',async () => assert.fail('Native upload must handle the manifest'),async (url,signal) => {
    assert.equal(url.href,torrentUrl)
    assert.equal(signal.aborted,false)
    return Response.json({success:true,data:{torrent_id:42}})
  })
  assert.equal(await service.add(source),42)
  const dns = new TorboxService('native',undefined,async () => {
    throw new TorboxTransportError('Android could not resolve TorBox (DNS).')
  })
  await assert.rejects(dns.add(source),/^Error: Add torrent: Android could not resolve TorBox \(DNS\)\.$/)
  const invalidKey = new TorboxService('native',undefined,async () => new Response('',{status:401}))
  await assert.rejects(invalidKey.add(source),/Add torrent: TorBox rejected the API key/)
})

test('File selection preserves the full path, region and size', () => {
  const other = {id:1,name:'Root/Games/Sample (Europe).gba',size:24}
  const selected = {id:0,name:'Root/Games/Sample (USA) (En,Fr).gba',size:24}
  assert.equal(selectTorrentFile([other,selected],target),selected)
  assert.throws(() => selectTorrentFile([other],target),/not found/)
  assert.throws(() => selectTorrentFile([{...selected,size:25}],target),/not found/)
  assert.throws(() => selectTorrentFile([selected,{...selected,id:2,name:'Two/Games/Sample (USA) (En,Fr).gba'}],target),/Multiple/)
})

test('TorBox uploads a torrent and requests exactly one file, including ID zero', async () => {
  const paths:string[] = []
  const envelope = (data:unknown) => Response.json({success:true,data})
  const service = new TorboxService('test-key', async (input, init) => {
    const url = new URL(String(input))
    paths.push(url.pathname)
    if (url.origin === 'https://archive.org') return new Response(new Uint8Array([100,101]))
    if (url.pathname.endsWith('createtorrent')) {
      assert.equal(init?.method,'POST')
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-key')
      assert.ok(init.body instanceof FormData)
      assert.ok(init.body.get('file') instanceof Blob)
      assert.equal(init.body.get('allow_zip'),'false')
      return envelope({torrent_id:42})
    }
    if (url.pathname.endsWith('mylist')) {
      assert.equal(url.searchParams.get('id'),'42')
      assert.equal(url.searchParams.get('files'),'true')
      return envelope({id:42,download_finished:true,files:[{id:0,name:target.path,size:24}]})
    }
    assert.equal(url.searchParams.get('torrent_id'),'42')
    assert.equal(url.searchParams.get('file_id'),'0')
    assert.equal(url.searchParams.get('zip_link'),'false')
    assert.equal(url.searchParams.get('token'),'test-key')
    assert.equal(new Headers(init?.headers).has('authorization'),false)
    return envelope('https://example.com/download')
  })
  const id = await service.add({kind:'torrent',url:torrentUrl})
  const item = await service.inspect(id)
  assert.equal(item.ready,true)
  const file = selectTorrentFile(item.files,target)
  assert.equal((await service.requestFile(id,file.id)).href,'https://example.com/download')
  assert.deepEqual(paths, ['/download/sample/sample_archive.torrent','/v1/api/torrents/createtorrent','/v1/api/torrents/mylist','/v1/api/torrents/requestdl'])
})
