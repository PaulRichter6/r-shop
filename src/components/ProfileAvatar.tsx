import { RotateCcw } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { buildAvatar, drawAvatar } from '../services/avatar-scene.ts'
import type { AvatarProfile } from '../types.ts'

export function ProfileAvatar({value,fullBody=false,angle=0}: {value:AvatarProfile;fullBody?:boolean;angle?:number}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useMemo(()=>buildAvatar(value),[value])
  useLayoutEffect(()=>{
    if (canvas.current) drawAvatar(canvas.current,scene,angle,fullBody)
  },[angle,fullBody,scene])
  return <canvas ref={canvas} aria-hidden className={'profile-avatar'+(fullBody ? ' avatar-scene' : '')}
    width={fullBody ? 128 : 48} height={fullBody ? 160 : 48}/>
}

export function AvatarTurntable({value}:{value:AvatarProfile}) {
  const [angle,setAngle] = useState(0)
  const [dragging,setDragging] = useState(false)
  const drag = useRef<{id:number;start:number;angle:number}|null>(null)

  function start(event:PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    drag.current={id:event.pointerId,start:event.clientX,angle}
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  function move(event:PointerEvent<HTMLDivElement>) {
    const gesture = drag.current
    if (!gesture || gesture.id !== event.pointerId) return
    const degrees = Math.round((event.clientX-gesture.start)*360/event.currentTarget.clientWidth)
    setAngle(((gesture.angle+degrees)%360+360)%360)
  }

  function end(event:PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return
    drag.current=null
    setDragging(false)
  }

  return <>
    <div className="avatar-turntable" data-dragging={dragging || undefined}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <ProfileAvatar value={value} fullBody angle={angle}/>
    </div>
    <div className="avatar-orbit">
      <label className="field">
        <span>Rotate avatar</span>
        <input type="range" min="0" max="360" step="1" value={angle}
          aria-valuetext={angle===0 || angle===360 ? 'Front view' : angle===180 ? 'Back view' : angle+' degrees'}
          onChange={event=>setAngle(event.currentTarget.valueAsNumber)}/>
      </label>
      <button type="button" className="icon-button" aria-label="Reset avatar to front" title="Front view"
        onClick={()=>setAngle(0)}><RotateCcw aria-hidden/></button>
    </div>
  </>
}
