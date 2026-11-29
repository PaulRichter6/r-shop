import { useEffect, useRef } from 'react'
import { ShopMark } from './Home.tsx'

export function StartupIntro({close}: {close:()=>void}) {
  const skip = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    skip.current?.focus({preventScroll:true})
    const timer = window.setTimeout(close,1550)
    return () => window.clearTimeout(timer)
  },[close])
  return <button ref={skip} type="button" className="startup-intro" aria-label="Skip startup intro" onClick={close}>
    <span className="startup-stage">
      <ShopMark/>
      <span className="startup-title">R Shop</span>
    </span>
  </button>
}
