import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const directory = resolve(process.env.LIBRARY_STATE_DIR ?? '.rshop-state')
export async function stateStore(name, defaults) {
  const file = join(directory,name+'.json')
  let current = defaults
  try { current = {...defaults,...JSON.parse(await readFile(file,'utf8'))} }
  catch (error) {if (error.code !== 'ENOENT') throw error}
  let pending = Promise.resolve()
  return {
    get: () => current,
    change(update) {
      const job = pending.catch(()=>{}).then(async () => {
        const next = update(current)
        await mkdir(directory,{recursive:true,mode:0o700})
        await writeFile(file+'.tmp',JSON.stringify(next),{mode:0o600})
        await rename(file+'.tmp',file)
        current = next
        return next
      })
      pending = job
      return job
    },
  }
}

const credentials = ['steamKey','screenDevId','screenDevPassword','screenUser','screenPassword']
const store = await stateStore('settings',{
  provider:process.env.STEAMGRIDDB_API_KEY ? 'steamgriddb' : 'off',
  automatic:process.env.LIBRARY_AUTO_ARTWORK !== 'false',
  steamKey:process.env.STEAMGRIDDB_API_KEY ?? '',
  screenDevId:process.env.SCREENSCRAPER_DEV_ID ?? '',
  screenDevPassword:process.env.SCREENSCRAPER_DEV_PASSWORD ?? '',
  screenUser:process.env.SCREENSCRAPER_USER ?? '',
  screenPassword:process.env.SCREENSCRAPER_PASSWORD ?? '',
})
export const config = store.get
export function configured(provider) {
  const s = config()
  return provider === 'steamgriddb' ? !!s.steamKey :
    provider === 'screenscraper' && !!(s.screenDevId && s.screenDevPassword && s.screenUser && s.screenPassword)
}
export function publicConfig() {
  const {provider,automatic} = config()
  return {provider,automatic,steamReady:configured('steamgriddb'),screenReady:configured('screenscraper')}
}
export async function changeConfig(input) {
  const {provider,automatic,...fields} = input ?? {}
  if (!['off','steamgriddb','screenscraper'].includes(provider) || typeof automatic !== 'boolean')
    throw new Error('Choose an artwork provider.')
  for (const [field,value] of Object.entries(fields))
    if (!credentials.includes(field) || typeof value !== 'string' || value.length > 256 || /[\u0000-\u001f]/.test(value))
      throw new Error('Invalid artwork credentials.')
  await store.change(previous => ({...previous,provider,automatic,...fields}))
  return publicConfig()
}
