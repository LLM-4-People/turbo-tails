import { sides, tau } from './math.js'
import { grin, smoothSkin } from './grin.js'

// The upper muzzle wraps over the articulated lower lip. Sweep every layer
// along the same smile so the opening reads in profile as well as head-on.
export function smile(m) {
  const {id, detail, p} = m
  if(smoothSkin(id))return grin(m)
  const bird = id === 6
  const width = [.327, .211, .299, .255, .315, .222, .293, .296, 0, .239][id]
  const depth = [.043, -.004, .004, -.012, .028, .019, .025, .031, 0, .083][id]
  const gap = [.109, .147, .185, .006, .118, .185, .208, .094, 0, .142][id]
  const teeth = [.104, 0, .045, 0, .113, 0, 0, .09, 0, .038][id]
  const rows = [4, 8, 12][detail], cols = [8, 18, 32][detail]
  // Ease face normals into the skull at the cheek, with a soft highlight
  // along the lip where it curls inward.
  const blend = chin => (u,v,x,y,z,nx,ny,nz) => {
    const f = Math.max(0,1-2.86*(2*u-1)**2)*(chin ? v**3 : Math.min(1,3*(1-v)))
    return [.71*x*(1-f)+nx*f,(.78+Math.max(0,-4*(y+.448)))*y*(1-f)+(ny+(chin ? .51*v**8 : 0))*f,z*(1-f)+nz*f]
  }
  function profile(t) {
      const k = t*t, d = Math.max(0, 1-k)
      const lip = -.262 - .111*d + (id === 3 ? .053 : id === 1 || id === 5 ? .042 : .012)*d**12 + (id===3?.046*(1-d)**2:0)
      const z = .844 + depth*d - .103*k - .157*Math.max(0,k-.9)
      return [lip,z,d,k]
  }
  const sweep = (part, material, color, span, n, fn, normal) =>
    m.patch(part, material, color, cols, n, (u, v) => {
      const t = (2*u-1)*span
      const [y,dist,flare=1]=fn(v,...profile(t))
      return [t*width*flare, y, dist]
    }, {fixed:true,normal})
  const lower = (lip, d) => id === 3 ? lip-.022 : -.276 - (.111+gap)*d + .008*d**4
  const cream = bird ? 0x402634 : (u,v)=>m.mix(p.cream,p.scarf,.084*(1-v))
  sweep('jaw', bird ? 'rubber' : 'fur', cream, 1.28, rows, (v,lip,z,d,k) => {
    const high=lower(lip,d)
    if(bird){
      const a=(1-v)*2.7
      return [high-.197*Math.sin(a)+.076*d*(1-Math.cos(a)),z-.041*d-.30*(1-Math.cos(a))]
    }
    const low=-.478-.239*d
    const flare = 1 + (1.14 - width*2.27) * (1-v) * (1.1-.48*k)
    const y=low + (high-low)*v
    const surface=(y,f)=>.765*Math.sqrt(Math.max(0,1-(y/.815)**2-(width*f/.97)**2*k))
    const bulge=z-.041*d-surface(high,1)
    return [y,surface(y,flare)+bulge*v*v*(3-2*v)-.081*(1-v)**2,flare]
  },bird ? undefined : blend(true))
  const rise = d => (bird ? .084 : .035*Math.min(1,4*d)) + (.082+gap)*d
  const roof = (z,d,v) => z - .041*d - (.022+.015*d)*v
  sweep('jaw', 'velvet', (u,v) => m.mix(0x72213c,0x200c1b,Math.sqrt(v)+.63*(1-v)**8), 1.28, rows, (v,lip,z,d) =>
    [lower(lip,d) + v*rise(d), roof(z,d,v)])
  if (id !== 3 && detail) {
    sweep('jaw', 'rubber', (u,v)=>m.mix(0xe34970,0xff8896,v), .46, 6, (v,lip,z,d,k) => {
      const edge=1-k/.46**2
      const h = (teeth>.05?.018:.002) + (.096-.41*teeth)*v*edge
      return [lower(lip,d)+h,roof(z,d,h/rise(d))+.005*edge+.001]
    })
  }
  if (bird) {
    // Ivory upper bill arches forward and curls back over the lower mandible.
    sweep('head','gloss',0xffdcac,1.1,rows*2,(v,lip,z,d,k) => {
      const a = Math.PI*(2*v-1)
      const y = Math.sin(a)
      const b = -.357-.12*d**5 + .094*k
      const h=.149-.4*k-b
      return [b + .5*h*(1+y), .67-.32*Math.max(0,k-.61)+(.117+.023*y)*Math.cos(a) + d*(.162*(1-y) + .138*Math.cos(a))]
    })
    return
  }
  function muzzle(v,lip,z,d,k){
    const a = Math.PI*(2*v-1)
    const c = Math.cos(a)
    return [lip+(.022+.073*d)*(1+Math.sin(a)),z+c*(c>0?.111/(1+3*k):.238)]
  }
  sweep('head','fur',p.cream,1.47,rows*2,muzzle,blend(false))
  if(teeth) {
    const span = id===2 ? .71 : .88
    sweep('head','gloss',0xfff7eb,span,4,(v,lip,z,d,k) =>
      [lip-.009-(1-v)*teeth*(1-k/(span*span)), z-.014-.014*(1-v)**2])
  }
  for(const side of sides){
    if(id===1)
      m.ball('head','gloss',0xfff8ec,[side*.04,-.363,.824],[.04,.061,.03],{cols:12,rows:8})
    if(detail && (id===3 || id===5)){
      for(const i of [-1,0,1]){
        const t = .62 + i*.041
        const [y,z] = muzzle(.5+i*.061,...profile(t))
        if(detail===2)
          m.ball('head','rubber',m.mix(p.cream,p.shade,.32),[side*t*width,y,z-.005],[.011,.009,.009],{cols:8,rows:5})
        m.tube('head','velvet',0xffebdc,[
          [side*t*width,y,z-.015,.005],
          [side*.291,-.25+i*.044,.884,.005],
          [side*.505,-.233+i*.078,.852,.004],
          [side*.722,-.261+i*.126,.761,0],
        ], {cols:5,steps:3})
      }
    }
  }
  const nose = [0x422929,0xeb7392,0x403032,0xd5647b,0x9e4533,0x63312a,0,0x382735,0,0x3d1a27][id]
  const size = id===9 ? .157 : id===3 || id===1 ? .084 : .133
  if(detail && size>.09)
    for(const s of sides){
      m.ball('head','rubber',m.mix(nose,0x160a13,.69),[s*.072,-.21,.995+depth],[.019,.011,.008],{cols:9,rows:6,rot:[.25,s*.48,s*.42]})
    }
  m.patch('head','gloss',nose,22,12,(u,v) => {
    const a = u*tau, b=(v-.5)*Math.PI
    const y = Math.sin(b), r=Math.cos(b)
    return [size*(.89+.42*y)*r*Math.sin(a),-.208+size*.613*y,.933+depth+size*.601*r*Math.cos(a)]
  },{wrapU:true})
}
