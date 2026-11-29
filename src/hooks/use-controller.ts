import { useEffect } from 'react'

function move(direction: string) {
  const root: ParentNode = document.querySelector('dialog[open]') ?? document
  const controls = [...root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], video[controls]')]
    .filter(element => element.getClientRects().length && !element.closest('[inert]'))
  const focused = document.activeElement
  if (!controls.includes(focused as HTMLElement)) { controls[0]?.focus(); return }
  const current = focused!.getBoundingClientRect()
  const x = current.left + current.width / 2
  const y = current.top + current.height / 2
  const horizontal = ['ArrowLeft','ArrowRight'].includes(direction)
  const sign = ['ArrowLeft','ArrowUp'].includes(direction) ? -1 : 1
  let best: HTMLElement | undefined
  let score = Infinity
  for (const element of controls) {
    if (element === focused) continue
    const rect = element.getBoundingClientRect()
    const dx = rect.left + rect.width / 2 - x
    const dy = rect.top + rect.height / 2 - y
    const primary = (horizontal ? dx : dy) * sign
    const cross = Math.abs(horizontal ? dy : dx)
    if (primary < 8) continue
    const candidate = primary + cross * 3 + (cross > primary ? 100 : 0)
    if (candidate < score) { best = element; score = candidate }
  }
  best?.focus({preventScroll:true})
  best?.scrollIntoView({block:'nearest',inline:'nearest'})
}

function accept() {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) {
    move('ArrowDown')
    return
  }
  if (active instanceof HTMLSelectElement) {
    const options = [...active.options]
    const next = [...options.slice(active.selectedIndex + 1), ...options.slice(0, active.selectedIndex)]
      .find(option => !option.disabled)
    if (next) {
      active.value = next.value
      active.dispatchEvent(new Event('change', {bubbles:true}))
    }
  } else active.click()
}

export function useController(back: () => void, menu: () => void) {
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === '/' && !(event.target instanceof HTMLInputElement) && !document.querySelector('dialog[open]')) {
        event.preventDefault()
        document.querySelector<HTMLInputElement>('#global-search')?.focus()
      }
      if (!event.key.startsWith('Arrow') || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || event.target instanceof HTMLVideoElement) return
      event.preventDefault()
      move(event.key)
    }
    const clear = () => document.querySelector('.pad-focus')?.classList.remove('pad-focus')
    const moveWithFocus = (direction:string) => {
      const active = document.activeElement
      if (active instanceof HTMLInputElement && active.type === 'range' &&
          (direction === 'ArrowLeft' || direction === 'ArrowRight')) {
        const change = direction === 'ArrowLeft' ? -5 : 5
        const value = Math.max(Number(active.min), Math.min(Number(active.max), active.valueAsNumber + change))
        if (value !== active.valueAsNumber) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set?.call(active,String(value))
          active.dispatchEvent(new Event('input',{bubbles:true}))
        }
        return
      }
      clear()
      move(direction)
      const focused = document.activeElement
      if (focused instanceof HTMLElement && focused !== document.body) focused.classList.add('pad-focus')
    }
    const command = (event: Event) => {
      const value = (event as CustomEvent<string>).detail
      if (value.startsWith('Arrow')) {
        moveWithFocus(value)
      } else if (value === 'accept') accept()
      else if (value === 'back') back()
      else if (value === 'menu') menu()
      else if (value === 'search' && !document.querySelector('dialog[open]'))
        document.querySelector<HTMLInputElement>('#global-search')?.focus()
      else if (value === 'previous' || value === 'next') {
        const current = document.activeElement?.closest('.media')
        const target = current?.querySelector<HTMLButtonElement>('[data-pad-slide="' + value + '"]') ??
          document.querySelector<HTMLButtonElement>('main [data-pad-slide="' + value + '"]')
        if (target && target.getClientRects().length) target.click()
        else moveWithFocus(value === 'previous' ? 'ArrowLeft' : 'ArrowRight')
      }
    }
    document.addEventListener('keydown', keys)

    window.addEventListener('cartridge-controller', command)

    document.addEventListener('pointerdown',clear)
    let frame = 0
    let previous = new Set<string>()
    let nextMove = 0
    const poll = (time: number) => {
      const pad = Array.from(navigator.getGamepads?.() ?? []).find(Boolean)
      const presses = new Set<string>()
      if (pad) {
        const directions = [pad.buttons[12]?.pressed || pad.axes[1] < -.55, pad.buttons[13]?.pressed || pad.axes[1] > .55, pad.buttons[14]?.pressed || pad.axes[0] < -.55, pad.buttons[15]?.pressed || pad.axes[0] > .55]
        const direction = ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'][directions.findIndex(Boolean)]
        if (direction) {
          presses.add(direction)
          if (!previous.has(direction) || time >= nextMove) {
            moveWithFocus(direction)
            nextMove = time + (previous.has(direction) ? 125 : 280)
          }
        }
        if (pad.buttons[0]?.pressed) {
          presses.add('accept')
          if (!previous.has('accept')) accept()
        }
        if (pad.buttons[1]?.pressed) {
          presses.add('back')
          if (!previous.has('back')) back()
        }
      }
      previous = presses
      frame = requestAnimationFrame(poll)
    }
    if (!window.CartridgeNative) frame = requestAnimationFrame(poll)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown',keys)
      document.removeEventListener('pointerdown',clear)
      window.removeEventListener('cartridge-controller',command)
    }
  }, [back,menu])
}
