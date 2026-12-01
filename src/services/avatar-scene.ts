import type { AvatarProfile } from '../types.ts'

export const avatarPalettes = {
  skin:[['Ivory','#f4cbaa'],['Peach','#dca073'],['Golden','#bc8252'],['Copper','#955737'],['Deep','#6e422f']],
  shirt:[['Tangerine','#ee692f'],['Lagoon','#328a88'],['Berry','#aa4470'],['Indigo','#5a64ac'],['Moss','#617b44'],['Slate','#4c5363']],
  hairColor:[['Espresso','#322522'],['Chestnut','#684231'],['Ginger','#a85134'],['Honey','#b38343'],['Silver','#86838b']],
}

type Point = [number,number,number]
type Color = [number,number,number]
type Triangle = {points:[Point,Point,Point];normal:Point;color:Color}
type Ring = [y:number,width:number,depth:number]
const tau = Math.PI*2
const pigment = (hex:string):Color => [1,3,5].map(start=>parseInt(hex.slice(start,start+2),16)) as Color
const mix = (a:Color,b:Color,weight:number):Color =>
  a.map((value,index)=>value*(1-weight)+b[index]*weight) as Color
const ink = pigment('#312532')
const cream = pigment('#fff0d5')

export function buildAvatar(profile:AvatarProfile) {
  const mesh:Triangle[] = []
  const skin = pigment(avatarPalettes.skin[profile.skin]?.[1] ?? avatarPalettes.skin[1][1])
  const shirt = pigment(avatarPalettes.shirt[profile.shirt]?.[1] ?? avatarPalettes.shirt[0][1])
  const hair = pigment(avatarPalettes.hairColor[profile.hairColor]?.[1] ?? avatarPalettes.hairColor[0][1])
  const shoe = pigment('#364055')
  const pants = pigment('#51576d')
  const trim = mix(shirt,cream,.62)
  const build = [.84,1,1.17][profile.shape] ?? 1
  const stature = [.87,1,1.12][profile.height ?? 1] ?? 1
  const headY = 2.53*stature
  const [headWidth,headHeight,headDepth] = [[.64,.64,.52],[.57,.70,.50],[.68,.59,.53]][profile.faceShape ?? 0] ?? [.64,.64,.52]

  function triangle(a:Point,b:Point,c:Point,color:Color) {
    const [x,y,z] = b.map((value,i)=>value-a[i])
    const [u,v,w] = c.map((value,i)=>value-a[i])
    const normal:Point = [y*w-z*v,z*u-x*w,x*v-y*u]
    const length = Math.hypot(...normal)
    if (length > .000001) mesh.push({points:[a,b,c],color,normal:normal.map(value=>value/length) as Point})
  }
  function grid(rows:number,columns:number,at:(row:number,angle:number)=>Point,color:Color) {
    let top = Array.from({length:columns},(_,i)=>at(0,i*tau/columns))
    for (let row=1;row<=rows;row++) {
      const bottom = Array.from({length:columns},(_,i)=>at(row/rows,i*tau/columns))
      for (let i=0;i<columns;i++) {
        const next = (i+1)%columns
        triangle(top[i],bottom[i],bottom[next],color)
        triangle(top[i],bottom[next],top[next],color)
      }
      top = bottom
    }
  }
  function oval(center:Point,radius:Point,color:Color,detail=10,tilt=0) {
    const sin = Math.sin(tilt), cos = Math.cos(tilt)
    grid(Math.max(5,Math.round(detail*.64)),detail,(row,angle)=>{
      const ring = Math.sin(row*Math.PI)
      const x = radius[0]*ring*Math.sin(angle)
      const y = radius[1]*Math.cos(row*Math.PI)
      return [center[0]+x*cos-y*sin,center[1]+x*sin+y*cos,center[2]+radius[2]*ring*Math.cos(angle)]
    },color)
  }
  function ringSection(top:Ring,bottom:Ring,color:Color) {
    grid(1,14,(row,a)=>{
      const width = top[1]+(bottom[1]-top[1])*row
      const depth = top[2]+(bottom[2]-top[2])*row
      return [width*Math.sin(a),stature*(top[0]+(bottom[0]-top[0])*row),depth*Math.cos(a)]
    },color)
  }

  for (const side of [-1,1]) {
    oval([side*.21*build,.54*stature,-.02],[.145,.43*stature,.155],pants,10,-side*.085)
    oval([side*.24*build,.134*stature,.09],[.19,.116*stature,.255],shoe,12)
    oval([side*.24*build,.078*stature,.10],[.193,.052*stature,.257],mix(shoe,cream,.25),12)
    oval([side*.61*build,1.47*stature,.015],[.142,.39*stature,.156],shirt,10,side*.63)
    oval([side*.81*build,1.15*stature,.032],[.15,.17*stature,.15],skin,10,side*.5)
    oval([side*.735*build,1.18*stature,.125],[.083,.11*stature,.08],skin,8,side*.55)
  }
  oval([0,1.11*stature,-.018],[.40*build,.22*stature,.24],pants,14)
  const collar:Ring = [1.98,.225*build,.185]
  const shoulders:Ring = [1.84,.48*build,.30]
  const waist:Ring = [1.29,.418*build,.265]
  const hem:Ring = [1.20,.45*build,.284]
  const base:Ring = [1.17,.39*build,.242]
  ringSection(collar,shoulders,shirt)
  ringSection(shoulders,waist,shirt)
  ringSection(waist,hem,mix(shirt,ink,.18))
  ringSection(hem,base,mix(shirt,ink,.24))
  oval([0,1.965*stature,0],[.239*build,.052,.202],trim,12)
  oval([0,2.03*stature,0],[.218*build,.185*stature,.182],skin,12)
  oval([-.17*build,1.67*stature,.28],[.075,.074,.023],trim,10)
  oval([0,headY,0],[headWidth,headHeight,headDepth],skin,24)
  for (const side of [-1,1]) {
    oval([side*headWidth*.948,headY-.08,.015],[.125,.163,.125],skin,12,side*.16)
    oval([side*headWidth*1.03,headY-.085,.105],[.072,.093,.037],mix(skin,pigment('#b46360'),.28),10)
  }

  const surface = (x:number,y:number,depth=.022):Point =>
    [x,headY+y,headDepth*Math.sqrt(Math.max(.015,1-(x/headWidth)**2-(y/headHeight)**2))+depth]
  function patch(x:number,y:number,width:number,height:number,color:Color,angle=0,depth=.025) {
    const center = surface(x,y,depth)
    const edge = Array.from({length:12},(_,i)=>{
      const phase = tau*i/12
      const dx = Math.cos(phase)*width, dy = Math.sin(phase)*height
      return surface(x+dx*Math.cos(angle)-dy*Math.sin(angle),y+dx*Math.sin(angle)+dy*Math.cos(angle),depth)
    })
    edge.forEach((point,i)=>triangle(center,point,edge[(i+1)%edge.length],color))
  }
  function stroke(points:[number,number][],width:number,color:Color,depth=.032) {
    points.forEach(([x,y],i)=>{
      patch(x,y,width,width,color,0,depth)
      if (!i) return
      const [fromX,fromY] = points[i-1]
      const distance = Math.hypot(x-fromX,y-fromY)
      const dx=(y-fromY)*width/distance,dy=(fromX-x)*width/distance
      const a=surface(fromX+dx,fromY+dy,depth)
      const b=surface(x+dx,y+dy,depth)
      const c=surface(x-dx,y-dy,depth)
      const d=surface(fromX-dx,fromY-dy,depth)
      triangle(a,b,c,color);triangle(a,c,d,color)
    })
  }
  const grin = profile.expression === 1
  const calm = profile.expression === 2
  for (const side of [-1,1]) {
    const x = side*headWidth*.37
    const eyeShape = profile.eyes ?? 0
    patch(side*headWidth*.60,-.172,.093,.045,mix(skin,pigment('#cd666c'),.46),side*.12)
    stroke([[x-.092,.158-side*.009],[x,.182],[x+.088,.154+side*.009]],.016,mix(hair,ink,.4))
    if (profile.expression === 3 && side === 1) {
      stroke([[x-.088,.017],[x-.045,.067],[x,.084],[x+.05,.068],[x+.084,.018]],.018,ink)
    } else {
      const eyeHeight = [.083,.087,.054][eyeShape] ?? .08
      const eyeWidth = [.065,.082,.09][eyeShape] ?? .065
      patch(x,.041,eyeWidth,eyeHeight,ink,-side*.14)
      patch(x-.019,.065,.018,.019,cream,0,.042)
    }
  }
  oval(surface(0,-.091,.006),[.092,.097,.106],mix(skin,cream,.18),12)
  const mouth:[number,number][] = calm ? [[-.089,-.255],[0,-.26],[.089,-.254]] :
    [[-.127,-.222],[-.072,-.266],[0,-.278],[.074,-.265],[.127,-.217]]
  if (grin) {
    patch(0,-.252,.155,.084,ink,.05)
    patch(0,-.226,.111,.028,cream,.05,.042)
  } else stroke(mouth,.016,ink)

  if (profile.hair !== 4) {
    const length = (a:number) => {
      const front = Math.max(0,Math.cos(a))
      const back = Math.max(0,-Math.cos(a))
      if (profile.hair === 1) return 1.49-.44*front+.12*back
      if (profile.hair === 2) return 1.55-.47*front+.08*Math.cos(7*a)
      if (profile.hair === 3) return 1.78-.88*front+.62*back+.28*Math.sin(a)*front
      return 1.68-.85*front+.17*back+.31*Math.sin(a)*front
    }
    grid(10,24,(row,a)=>{
      const p = row*length(a)
      return [Math.sin(p)*Math.sin(a)*(headWidth+.05),headY+.037+Math.cos(p)*(headHeight+.045),
        Math.sin(p)*Math.cos(a)*(headDepth+.058)]
    },hair)
    if (profile.hair === 2) {
      for (const [x,y,z] of [[-.36,.47,.25],[-.16,.61,.24],[.10,.62,.23],[.34,.51,.24],[-.42,.40,-.17],[.37,.48,-.12]]) {
        oval([x,headY+y,z],[.245,.216,.217],hair,12)
      }
    }
    if (profile.hair === 3) {
      for (const side of [-1,1])
        oval([side*headWidth*.77,headY-.30,-.21],[.255,.53,.264],hair,12,side*.16)
    }
  }

  if (profile.accessory === 1 || profile.accessory === 2) {
    const frame = pigment('#584752')
    for (const side of [-1,1]) {
      const x = side*headWidth*.37
      const points = profile.accessory === 1
        ? Array.from({length:13},(_,i)=>[x+Math.cos(i*tau/12)*.136,.032+Math.sin(i*tau/12)*.131] as [number,number])
        : ([[-.135,-.103],[.135,-.103],[.135,.103],[-.135,.103],[-.135,-.103]] as const)
          .map(([dx,y])=>[x+dx,y+.035] as [number,number])
      stroke(points,.016,frame,.060)
    }
    stroke([[-.102,.047],[0,.07],[.102,.047]],.018,frame,.063)
  }
  if (profile.accessory === 3) {
    grid(1,24,(row,a)=>{
      const h = .29+row*-.10+.038*Math.sin(a)
      const r = Math.sqrt(1-(h/(headHeight+.065))**2)
      return [r*Math.sin(a)*(headWidth+.076),headY+h,r*Math.cos(a)*(headDepth+.081)]
    },pigment('#be4a66'))
  }
  if (profile.accessory === 4) {
    const band = pigment('#3d546d')
    grid(16,8,(row,a)=>{
      const across = Math.PI*(row-.5)
      const padding = .049*Math.cos(a)
      return [Math.sin(across)*(headWidth+.118+padding),headY+Math.cos(across)*(headHeight+.14+padding),
        -.026-.068*Math.sin(a)]
    },band)
    for (const side of [-1,1]) {
      oval([side*(headWidth+.08),headY-.04,.008],[.113,.223,.202],band,12)
      oval([side*(headWidth+.154),headY-.04,.008],[.071,.155,.143],pigment('#6f95aa'),10)
    }
  }
  return {mesh,headY}
}

export function drawAvatar(canvas:HTMLCanvasElement, scene:ReturnType<typeof buildAvatar>, angle:number, fullBody:boolean) {
  const context = canvas.getContext('2d')
  if (!context) return
  const width = canvas.width, height = canvas.height
  const frame = context.createImageData(width,height)
  const depth = new Float32Array(width*height).fill(-Infinity)
  const phase = angle*Math.PI/180
  const cos = Math.cos(phase), sin = Math.sin(phase)
  const pitch = fullBody ? .11 : .045
  const scale = fullBody ? height*.242 : height*.535
  const originY = fullBody ? height*.91 : height*.515
  const project = ([x,sourceY,z]:Point):Point => {
    const y = sourceY-(fullBody ? 0 : scene.headY)
    const viewZ = x*sin+z*cos
    return [width*.5+(x*cos-z*sin)*scale,originY-(y-pitch*viewZ)*scale,viewZ+pitch*y]
  }
  for (const {points,normal:[x,y,z],color} of scene.mesh) {
    const viewZ = x*sin+z*cos
    if (viewZ+pitch*y < 0) continue
    const [a,b,c] = points.map(project)
    const area = (b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1])
    if (area >= -.00001) continue
    const left = Math.max(0,Math.floor(Math.min(a[0],b[0],c[0])))
    const right = Math.min(width-1,Math.ceil(Math.max(a[0],b[0],c[0])))
    const top = Math.max(0,Math.floor(Math.min(a[1],b[1],c[1])))
    const bottom = Math.min(height-1,Math.ceil(Math.max(a[1],b[1],c[1])))
    const light = Math.max(0,-.43*(x*cos-z*sin)+.62*y+.65*viewZ)
    const shade = .68+.40*light
    const highlight = 22*light**7
    const rgb = color.map(channel=>Math.min(255,Math.round(channel*shade+highlight)))
    for (let py=top;py<=bottom;py++) {
      for (let px=left;px<=right;px++) {
        const wx = px+.5-c[0], wy = py+.5-c[1]
        const wa = ((b[1]-c[1])*wx+(c[0]-b[0])*wy)/area
        const wb = ((c[1]-a[1])*wx+(a[0]-c[0])*wy)/area
        const wc = 1-wa-wb
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue
        const index = py*width+px
        const distance = wa*a[2]+wb*b[2]+wc*c[2]
        if (distance <= depth[index]) continue
        depth[index] = distance
        const offset = index*4
        frame.data[offset]=rgb[0]
        frame.data[offset+1]=rgb[1]
        frame.data[offset+2]=rgb[2]
        frame.data[offset+3]=255
      }
    }
  }
  context.putImageData(frame,0,0)
}
