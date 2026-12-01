import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { stateStore } from './state.mjs'

const store = await stateStore('profiles',{accounts:{}})
const derive = promisify(scrypt)
const hash = (password,salt) => derive(password,salt,32)
const digest = value => createHash('sha256').update(value).digest('hex')
const life = 30*86400_000
const fields = {shape:3,skin:5,shirt:6,expression:4,hair:5,hairColor:5,accessory:5}
const optional = {height:3,faceShape:3,eyes:3}
const attempts = new Map()
let authenticating = 0
const syncLimit = {favorites:64,tags:32}
const shared = value => value?.shared ?? {favorites:[],tags:[]}

function syncRecords(current, operation) {
  const {collection,remove,put} = operation ?? {}
  if (!Object.hasOwn(syncLimit,collection) || !Array.isArray(remove) || !Array.isArray(put) ||
      remove.length>syncLimit[collection] || put.length>syncLimit[collection]) throw new Error('Invalid sync request.')
  const keyOf = value => collection==='favorites' ? value?.key : value?.name?.toLowerCase()
  const validKey = key => typeof key==='string' && key.length>0 && key.length<=384
  const records = new Map(current[collection].map(value=>[keyOf(value),value]))
  for (const key of remove) {
    if (!validKey(key)) throw new Error('Invalid sync key.')
    records.delete(key)
  }
  for (const value of put) {
    const key = keyOf(value)
    if (!validKey(key) || JSON.stringify(value).length>2048 ||
        (collection==='favorites' && (!['item','game','library'].includes(value.kind) || typeof value.title!=='string' || !value.entry)))
      throw new Error('Invalid synced entry.')
    records.delete(key)
    records.set(key,value)
  }
  return {...current,[collection]:[...records.values()].slice(-syncLimit[collection])}
}

function profile(input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (typeof name !== 'string' || name.length<1 || name.length>28 || /[\u0000-\u001f]/.test(name))
    throw new Error('Enter a profile name of 1–28 characters.')
  const next = {name}
  for (const [key,limit] of Object.entries(fields)) {
    const value = input[key]
    if (!Number.isInteger(value) || value<0 || value>=limit) throw new Error('Invalid avatar option.')
    next[key]=value
  }
  for (const [key,limit] of Object.entries(optional)) {
    if (!Object.hasOwn(input,key)) continue
    const value = input[key]
    if (!Number.isInteger(value) || value<0 || value>=limit) throw new Error('Invalid avatar option.')
    next[key]=value
  }
  return next
}
export async function account(action,input,session) {
  if (action === 'register' || action === 'login') {
    const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : ''
    const password = input.password
    if (!/^[a-z0-9][a-z0-9._-]{2,27}$/.test(username) || typeof password !== 'string' || password.length<10 || password.length>128)
      throw new Error('Use 3–28 letters, numbers, dots, underscores or hyphens and a password of at least 10 characters.')
    const now = Date.now()
    const previous = attempts.get(username)
    for (const [key,entry] of attempts) if (now-entry.time>=60_000) attempts.delete(key)
    const count = previous && now-previous.time<60_000 ? previous.count+1 : 1
    if (count>6 || attempts.size>=128 || authenticating>=3) throw new Error('Too many sign-in attempts. Try again shortly.')
    attempts.set(username,{time:now,count})
    const accounts = store.get().accounts
    const saved = Object.hasOwn(accounts,username) ? accounts[username] : undefined
    const registering = action==='register'
    if (registering && saved) throw new Error('That username is already taken.')
    const selected = registering ? profile(input.profile) : saved?.profile
    const salt = saved?.salt ?? randomBytes(16).toString('hex')
    const sessionToken = randomBytes(32).toString('hex')
    authenticating++
    try {
      const key = await hash(password,salt)
      if (!registering && (!saved || !timingSafeEqual(key,Buffer.from(saved.passwordHash,'hex'))))
        throw new Error('Username or password is incorrect.')
      await store.change(state => {
        const current = Object.hasOwn(state.accounts,username) ? state.accounts[username] : undefined
        if (registering && (current || Object.keys(state.accounts).length>=50))
          throw new Error(current ? 'That username is already taken.' : 'This server has reached its account limit.')
        const sessions = (current?.sessions ?? []).filter(entry=>entry.expires>now).slice(-7)
        sessions.push({hash:digest(sessionToken),expires:now+life})
        return {accounts:{...state.accounts,[username]:{...current,salt,passwordHash:key.toString('hex'),profile:current?.profile ?? selected,sessions}}}
      })
      attempts.delete(username)
      return {username,profile:store.get().accounts[username].profile,session:sessionToken}
    } finally {authenticating--}
  }
  if (!/^[a-f0-9]{64}$/.test(session ?? '')) return {profile:null}
  const fingerprint = digest(session)
  const match = Object.entries(store.get().accounts).find(([,value])=>
    value.sessions.some(entry=>entry.expires>Date.now() && entry.hash===fingerprint))
  if (!match) return {profile:null}
  const [username,saved] = match
  if (action==='get') return {username,profile:saved.profile}
  if (action==='sync') {
    const result = Array.isArray(input.operations) && input.operations.length ? await store.change(state=>{
      if (input.operations.length>2) throw new Error('Invalid sync request.')
      const current = state.accounts[username]
      if (!current.sessions.some(entry=>entry.expires>Date.now() && entry.hash===fingerprint)) throw new Error('Sign in again.')
      const values = input.operations.reduce(syncRecords,shared(current))
      return {accounts:{...state.accounts,[username]:{...current,shared:values}}}
    }) : store.get()
    return {username,profile:result.accounts[username].profile,shared:shared(result.accounts[username])}
  }
  if (!['update','logout'].includes(action)) throw new Error('Invalid account action.')
  const updated = action==='update' ? profile(input.profile) : saved.profile
  await store.change(state => {
    const current = state.accounts[username]
    if (!current.sessions.some(entry=>entry.expires>Date.now() && entry.hash===fingerprint))
      throw new Error('Sign in again.')
    const next = action==='logout' ? {...current,sessions:current.sessions.filter(entry=>entry.hash!==fingerprint)} :
      {...current,profile:updated}
    return {accounts:{...state.accounts,[username]:next}}
  })
  return action==='logout' ? {profile:null} : {username,profile:updated}
}
