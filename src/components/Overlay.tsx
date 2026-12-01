import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { panelEase } from './Ui.tsx'

export function Overlay({children, close, label, drawer = false, wide = false, className = ''}: {
  children:ReactNode; close:()=>void; label:string; drawer?:boolean; wide?:boolean; className?:string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const element = dialog.current!
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    element.showModal()
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = original
      if (element.open) element.close()
      trigger?.focus({preventScroll:true})
    }
  }, [])
  const layout = drawer ? 'drawer-overlay' : wide ? 'overlay-wide' : ''
  return <dialog ref={dialog} className={['overlay',layout,className].filter(Boolean).join(' ')} aria-label={label}
    onCancel={event => {event.preventDefault(); close()}} onClick={event => {if (event.target === event.currentTarget) close()}}>
    <motion.div className="panel"
      initial={reduced ? false : {opacity:0,x:drawer ? 24 : 0,y:drawer ? 0 : 8}}
      animate={{opacity:1,x:0,y:0}} transition={{duration:.22,ease:panelEase}}>
      {children}
    </motion.div>
  </dialog>
}
