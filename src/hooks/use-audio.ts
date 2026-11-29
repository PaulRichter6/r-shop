import { useEffect, useRef } from 'react'
import { defaults, volumePercent, type AudioSettings } from '../types.ts'

const eighth = .3125
const song = [
  {bass:45, chord:[57,60,64,67], melody:[76,0,79,81,0,79,76,0]},
  {bass:41, chord:[57,60,64,69], melody:[77,0,76,72,0,0,74,76]},
  {bass:48, chord:[55,59,64,67], melody:[79,0,76,0,74,72,0,0]},
  {bass:43, chord:[57,62,67,71], melody:[74,0,76,79,0,74,71,0]},
  {bass:45, chord:[57,60,64,67], melody:[72,0,76,79,0,81,84,0]},
  {bass:41, chord:[57,60,64,69], melody:[81,0,79,76,0,0,72,0]},
  {bass:50, chord:[57,60,65,69], melody:[74,0,77,81,0,79,77,0]},
  {bass:43, chord:[55,62,65,71], melody:[79,0,74,71,0,72,0,0]},
]
const pitch = (note:number) => 440 * 2 ** ((note - 69) / 12)

interface Mixer {
  context: AudioContext
  music: GainNode
  sfx: GainNode
}

function tone(mixer:Mixer, bus:GainNode, note:number, start:number, duration:number, volume:number, type:OscillatorType = 'sine', attack = .018) {
  const voice = mixer.context.createOscillator()
  const gain = mixer.context.createGain()
  voice.type = type
  voice.frequency.value = pitch(note)
  gain.gain.setValueAtTime(.0001,start)
  gain.gain.exponentialRampToValueAtTime(volume,start + attack)
  gain.gain.exponentialRampToValueAtTime(.0001,start + duration)
  voice.connect(gain).connect(bus)
  voice.onended = () => {voice.disconnect();gain.disconnect()}
  voice.start(start)
  voice.stop(start + duration)
}

function playStep(mixer:Mixer, step:number, start:number) {
  const bar = song[Math.floor(step / 8) % song.length]
  const beat = step % 8
  if (beat === 0) {
    bar.chord.forEach((note,index) => tone(mixer,mixer.music,note,start + index * .034,2.2,.048,'sine',.10))
    tone(mixer,mixer.music,bar.bass,start,1.05,.14,'sine',.04)
  }
  if (beat === 4) tone(mixer,mixer.music,bar.bass + 12,start,.64,.082,'sine',.04)
  if (beat === 2 || beat === 6) tone(mixer,mixer.music,bar.chord[beat === 2 ? 0 : 2],start,.46,.065,'triangle')
  const note = bar.melody[beat]
  if (note) {
    tone(mixer,mixer.music,note,start,.47,.11,'triangle')
    tone(mixer,mixer.music,note,start + .16,.44,.023)
  }
}

export function useAudio(settings:AudioSettings, complete:number, startup = false) {
  const mixer = useRef<Mixer | undefined>(undefined)
  const current = useRef(settings)
  const starting = useRef(startup)
  const lastComplete = useRef(complete)

  useEffect(() => {
    const ensureAudio = () => {
      if (!current.current.music && !current.current.sounds || typeof AudioContext === 'undefined') return
      if (!mixer.current) {
        const context = new AudioContext()
        const music = context.createGain()
        const sfx = context.createGain()
        const output = context.createDynamicsCompressor()
        music.gain.value = 0
        sfx.gain.value = 0
        music.connect(output)
        sfx.connect(output)
        output.connect(context.destination)
        mixer.current = {context,music,sfx}
      }
      const live = mixer.current
      if (live.context.state === 'suspended') void live.context.resume().catch(() => {})
    }
    const click = (event:MouseEvent) => {
      if (event.target instanceof Element && !event.target.closest('button')) return
      ensureAudio()
      const live = mixer.current
      if (!current.current.sounds || live?.context.state !== 'running') return
      const start = live.context.currentTime
      tone(live,live.sfx,78,start,.09,.105)
      tone(live,live.sfx,83,start + .02,.14,.063)
    }
    let step = 0
    let next = 0
    let startupPlayed = false
    const tick = () => {
      if (window.CartridgeNative && !document.hidden) ensureAudio()
      const live = mixer.current
      if (!live) return
      const {context,music,sfx} = live
      const time = context.currentTime
      const prefs = current.current
      const musicLevel = prefs.music && !document.hidden ? volumePercent(prefs.musicVolume,defaults.musicVolume) / 100 : 0
      const sfxLevel = prefs.sounds && !document.hidden ? volumePercent(prefs.sfxVolume,defaults.sfxVolume) / 100 : 0
      music.gain.setTargetAtTime(musicLevel,time,.035)
      sfx.gain.setTargetAtTime(sfxLevel,time,.035)
      if (!startupPlayed && starting.current && sfxLevel > 0 && context.state === 'running') {
        startupPlayed = true
        ;[62,69,76,81].forEach((note,index) => tone(live,sfx,note,time + index * .10,.40,.12,'triangle'))
      }
      if (context.state !== 'running' || musicLevel === 0) {next = 0;return}
      if (next < time) next = time + .04
      while (next < time + .16) {
        playStep(live,step++,next)
        next += eighth
      }
    }
    document.addEventListener('pointerdown',ensureAudio)
    document.addEventListener('keydown',ensureAudio)
    document.addEventListener('click',click)
    const clock = window.setInterval(tick,80)
    return () => {
      window.clearInterval(clock)
      document.removeEventListener('pointerdown',ensureAudio)
      document.removeEventListener('keydown',ensureAudio)
      document.removeEventListener('click',click)
      if (mixer.current) void mixer.current.context.close().catch(() => {})
      mixer.current = undefined
    }
  }, [])

  useEffect(() => {current.current = settings}, [settings])
  useEffect(() => {starting.current = startup}, [startup])
  useEffect(() => {
    const live = mixer.current
    if (settings.sounds && live?.context.state === 'running' && complete > lastComplete.current) {
      const start = live.context.currentTime
      ;[72,76,79,84].forEach((note,index) => tone(live,live.sfx,note,start + index * .09,.48,.13,'triangle'))
    }
    lastComplete.current = complete
  }, [complete,settings.sounds])
}
