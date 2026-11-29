import { spawn } from 'node:child_process'
import { constants, createWriteStream, existsSync } from 'node:fs'
import { copyFile, link, mkdir, mkdtemp, realpath, rename, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { Readable, Transform, type TransformCallback } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { randomUUID } from 'node:crypto'
import { folders, romExtensions, type System } from '../src/types.ts'
import { basename, extension } from '../src/services/names.ts'

const safeFile = (path: string) => {
  const name = basename(path).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 180)
  if (!name || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw new Error('The payload contains an unsupported file name.')
  return name
}
const sevenZip = () => {
  const windows = join(process.env.ProgramFiles ?? 'C:\\Program Files', '7-Zip', '7z.exe')
  return process.platform === 'win32' && existsSync(windows) ? windows : '7z'
}

function archiveCommand(args: string[], signal: AbortSignal) {
  const child = spawn(sevenZip(), args, {windowsHide:true, stdio:['ignore','pipe','pipe'], signal})
  child.stderr.resume()
  const wait = new Promise<void>((resolve, reject) => {
    child.once('error', error => reject((error as NodeJS.ErrnoException).code === 'ENOENT' ? new Error('Install 7-Zip or turn off automatic extraction in Settings.') : error))
    child.once('close', code => code === 0 ? resolve() : reject(new Error('7-Zip could not read this archive.')))
  })
  return {child, wait}
}

async function unpack(path: string, directory: string, system: System, signal: AbortSignal) {
  const listing = archiveCommand(['l','-slt','-sccUTF-8','-ba','-p-','--',path], signal)
  let index = ''
  listing.child.stdout.setEncoding('utf8')
  listing.child.stdout.on('data', (chunk:string) => {
    if (index.length + chunk.length > 2_000_000) listing.child.kill()
    else index += chunk
  })
  await listing.wait
  const entries = index.split(/\r?\n\r?\n/).flatMap(block => {
    const name = block.match(/^Path = (.+)$/m)?.[1]?.trimEnd()
    const size = Number(block.match(/^Size = (\d+)$/m)?.[1])
    return name && Number.isSafeInteger(size) && size > 0 && romExtensions[system].includes(extension(name)) &&
      !/^(?:Folder = \+|Symbolic Link = |Hard Link = |Encrypted = \+)/m.test(block) ? [{name, size}] : []
  })
  if (!entries.length) throw new Error('This archive has no supported raw ROM files.')
  if (entries.length > 256 || entries.reduce((total, entry) => total + entry.size, 0) > 32 * 1024 ** 3) throw new Error('The archive exceeds the supported extraction size.')
  const names = new Set<string>()
  for (const entry of entries) {
    const name = safeFile(entry.name)
    if (names.has(name.toLowerCase()) || /^[@-]/.test(entry.name)) throw new Error('The archive contains conflicting or unsupported entry names.')
    names.add(name.toLowerCase())
    const extraction = archiveCommand(['x','-so','-spd','-p-','--',path,entry.name], signal)
    let bytes = 0
    const limit = new Transform({transform(chunk:Buffer, _encoding, callback:TransformCallback) {
      bytes += chunk.length
      if (bytes > entry.size) callback(new Error('An archive entry exceeded its reported size.'))
      else callback(null, chunk)
    }})
    try {
      await Promise.all([extraction.wait, pipeline(extraction.child.stdout, limit, createWriteStream(join(directory,name), {flags:'wx'}), {signal})])
    } catch (error) {
      extraction.child.kill()
      throw error
    }
    if (bytes !== entry.size) throw new Error('An archive entry did not match its reported size.')
  }
  return [...names].length
}

export async function saveDownload(options: {
  url: URL; base: string; system: System; name: string; extract: boolean; signal: AbortSignal; size?: number
  progress: (fraction?: number, speed?: number) => void; extracting: () => void
}) {
  const {url, base, system, signal, progress, extracting} = options
  const name = safeFile(options.name)
  const baseDirectory = await realpath(base)
  const directory = resolve(baseDirectory, folders[system])
  await mkdir(directory, {recursive:true})
  if (dirname(await realpath(directory)) !== baseDirectory || await realpath(directory) !== directory) throw new Error('The console directory points outside your ROM folder.')
  const staging = await mkdtemp(join(directory, '.cartridge-'))
  const path = join(staging, name)
  try {
    const reply = await fetch(url, {signal, redirect:'error'})
    if (!reply.ok || !reply.body) throw new Error('The HTTPS download returned HTTP ' + reply.status + '.')
    const length = Number(reply.headers.get('content-length')) || options.size || undefined
    let bytes = 0
    let lastBytes = 0
    let lastTime = performance.now()
    const meter = new Transform({transform(chunk:Buffer, _encoding, callback:TransformCallback) {
      bytes += chunk.length
      const now = performance.now()
      if (now - lastTime >= 250) {
        progress(length ? Math.min(1, bytes / length) : undefined, (bytes - lastBytes) * 1000 / (now - lastTime))
        lastTime = now
        lastBytes = bytes
      }
      callback(null, chunk)
    }})
    const reader = reply.body.getReader()
    async function* chunks() {
      try {
        while (true) {
          const next = await reader.read()
          if (next.done) return
          yield next.value
        }
      } finally {
        await reader.cancel()
      }
    }
    await pipeline(Readable.from(chunks()), meter, createWriteStream(path, {flags:'wx'}), {signal})
    if (!bytes || (length !== undefined && bytes !== length) || (options.size !== undefined && bytes !== options.size)) throw new Error('The payload size differs from the file listing.')
    signal.throwIfAborted()
    if (options.extract && ['zip','7z'].includes(extension(name))) {
      extracting()
      const payload = join(staging, 'payload')
      await mkdir(payload)
      await unpack(path, payload, system, signal)
      signal.throwIfAborted()
      await rename(payload, join(directory, name.replace(/\.[^.]+$/, '').slice(0, 130) + '-' + randomUUID().slice(0, 8)))
    } else {
      // A hard link commits the finished file and fails if a download already uses that name.
      const destination = join(directory, name)
      try { await link(path, destination) }
      catch (error) {
        if (!['EPERM','ENOTSUP','EOPNOTSUPP','ENOSYS','EXDEV'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
        await copyFile(path, destination, constants.COPYFILE_EXCL)
      }
    }
  } finally {
    await rm(staging, {recursive:true, force:true, maxRetries:3}).catch(() => {})
  }
}
