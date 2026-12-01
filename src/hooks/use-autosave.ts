import { useRef, useState } from 'react'

export function useAutosave<T>(persist:(value:T)=>Promise<void>) {
  const [status,setStatus] = useState('')
  const [failed,setFailed] = useState(false)
  const pending = useRef<{value:T;save:(value:T)=>Promise<void>}>(undefined)
  const last = useRef<T>(undefined)
  const running = useRef(false)
  function save(value:T) {
    last.current = value
    pending.current = {value,save:persist}
    if (running.current) return
    running.current = true
    setFailed(false)
    setStatus('Saving…')
    void (async () => {
      while (pending.current) {
        const job = pending.current
        pending.current = undefined
        try {
          await job.save(job.value)
          if (!pending.current) {setStatus('Saved');setFailed(false)}
        } catch (error) {
          if (!pending.current) {
            setStatus(error instanceof Error ? error.message : 'Could not save your changes.')
            setFailed(true)
          }
        }
      }
      running.current = false
    })()
  }
  return {save,status,failed,retry:()=> {if (last.current !== undefined) save(last.current)}}
}
