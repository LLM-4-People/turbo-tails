import { tau as turn } from './math.js'
// Colour keys are shared by the wardrobe, expression rig and race models.
const colours = [
  [0xf37820,0x4e2a31,0xffefd9,0xb35310,0x2156b5,0xffb71d,0x2253a4],
  [0xfff6fa,0xe78aa6,0xfffafa,0x009f94,0xe12778,0xef2270,0xef528e],
  [0xfff5ed,0x302334,0xfffcf1,0x804128,0xf47719,0xd81132,0xb0172a],
  [0xaa65dd,0x633282,0xf6dde9,0x6bba0c,0xaad216,0xb1d518,0x743ea3],
  [0xffa11b,0x372332,0xfff0da,0xc36d0f,0x1e5bbf,0x03abde,0xee901a],
  [0x5fc8b4,0x306d72,0xffeed9,0x69331e,0xe96b1b,0xff4857,0x099e9d],
  [0xf12537,0x920f26,0xfff6ea,0x68a20e,0xffb80a,0x2151dd,0xf1342d],
  [0xb9bbd5,0x47455f,0xfaf6ff,0x227fd9,0x7936bd,0xe52381,0x344ba3],
  [0xff89ab,0xd62161,0xffefea,0x047f9c,0x0bbab0,0xffba24,0x007d99],
  [0xc5763d,0x592936,0xffedcb,0x176347,0xd48819,0xeba123,0x07633f],
  [0x297fdd,0x103878,0xe2f8ff,0x078fcb,0xfb6517,0x152969,0xf55312],
  [0x84cf32,0x187333,0xfff4a7,0xf38b01,0x7534a2,0xf64658,0x592289]
].map(([fur,shade,cream,iris,band,scarf,suit])=>({fur,shade,cream,iris,band,scarf,suit}))

// xyz, joint + material, normal and RGB are shared by all mesh consumers.
export const vertexStride = 10
export const driverCount = colours.length
export const driverColor = skin => colours[skin].fur
export const bones = ['body','head','earL','earR','eyeL','eyeR','irisL','irisR','browL','browR','jaw','crest','scarf','upperL','upperR','foreL','foreR','pawL','pawR','legL','legR','bootL','bootR','wheel','indexL','indexR','middleL','middleR','trophy']
export const materials = ['fur','velvet','leather','eye','gloss','metal','lens','rubber','light']

// Joint and material IDs are small integers. Both fit exactly in the
// fourth coordinate, leaving every position, normal and dye a full float.
export const surfaceBits = Math.ceil(Math.log2(materials.length))
export const surfaceMask = (1 << surfaceBits) - 1
export const jointOf = code => code >> surfaceBits
export const surfaceOf = code => code & surfaceMask

export function vertex(v, i, x, y, z, code, nx, ny, nz, c) {
  v[i] = x
  v[i+1] = y
  v[i+2] = z
  v[i+3] = code
  v[i+4] = nx
  v[i+5] = ny
  v[i+6] = nz
  v[i+7] = (c >> 16 & 255) / 255
  v[i+8] = (c >> 8 & 255) / 255
  v[i+9] = (c & 255) / 255
}

// A grid only needs its dimensions. Any independent quads from the
// rolling chassis follow the grids, with one index per corner.
export function meshFaces({ topology, gridEnd }, face) {
  let start = 0
  for (let i = 0; i < gridEnd; i += 2) {
    const w = topology[i], h = topology[i+1], nx = w + 1
    for (let j = 0; j < h; j++) {
      const row = start + j * nx
      for (let k = row; k < row + w; k++) face(k, k+1, k+1+nx, k+nx)
    }
    start += nx * (h + 1)
  }
  for (let i = gridEnd; i < topology.length; i += 4)
    face(start+topology[i], start+topology[i+1], start+topology[i+2], start+topology[i+3])
}

export function meshIndices(mesh) {
  const indices = new Uint16Array(mesh.indexCount)
  let i = 0
  meshFaces(mesh, (a, b, c, d) => {
    indices[i++] = a
    indices[i++] = b
    indices[i++] = c
    indices[i++] = a
    indices[i++] = c
    indices[i++] = d
  })
  return indices
}

function mix(a,b,t) {
  const f=Math.min(1,Math.max(0,t))
  const lerp=k=>Math.round(((a>>k)&255)*(1-f)+((b>>k)&255)*f)
  return lerp(16)<<16|lerp(8)<<8|lerp(0)
}

// One indexed mesh per driver per detail level. Open and wrapped surfaces
// share the same tangent builder so even a closed tip has a smooth normal.
function unit(x, y, z, out = []) {
  const l = 1 / (Math.hypot(x, y, z) || 1)
  out[0] = x*l
  out[1] = y*l
  out[2] = z*l
  return out
}
const cross=(a,b,out)=>unit(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0],out)

function delta(out, a, b) {
  out[0] = a[0]-b[0]
  out[1] = a[1]-b[1]
  out[2] = a[2]-b[2]
}

export function sculpt(id, detail, features, chassis) {
  const grids = []
  let countVertices = 0, indexCount = 0
  const factor=[.32,.65,1][detail]
  const count=(n,o,min=1)=>Math.max(min,Math.round(n*(o.fixed?1:factor)))
  function grid(part,mat,color,w,h,point,opts) {
    const bone=bones.indexOf(part),surface=materials.indexOf(mat)
    if(bone<0||surface<0)throw Error('Unknown driver component '+part+'/'+mat)
    grids.push({ code: bone << surfaceBits | surface, color, w, h, point, opts })
    countVertices += (w+1)*(h+1)
    indexCount += w*h*6
  }
  const du = [], dv = [], normal = [], coords = []
  function write({code,color,w,h,point,opts}){
    const nx=w+1
    const varying=typeof color==='function'
    for(let j=0;j<=h;j++)for(let i=0;i<=w;i++)coords[j*nx+i]=point(i/w,j/h)
    const sign=opts.flip?-1:1
    for(let j=0;j<=h;j++){
      const top=j===h?(opts.wrapV?1:h):j+1,base=j===0?(opts.wrapV?h-1:0):j-1
      for(let i=0;i<=w;i++){
        const right=i===w?(opts.wrapU?1:w):i+1,left=i===0?(opts.wrapU?w-1:0):i-1
        const k=j*nx+i
        const [x,y,z]=coords[k]
        delta(du,coords[j*nx+right],coords[j*nx+left])
        delta(dv,coords[top*nx+i],coords[base*nx+i])
        // Tangent at a collapsed ring follows its nearest full neighbour.
        if(Math.abs(du[0])+Math.abs(du[1])+Math.abs(du[2])<1e-8){
          const a=(j?base:top)*nx
          delta(du,coords[a+right],coords[a+left])
        }
        if(Math.abs(dv[0])+Math.abs(dv[1])+Math.abs(dv[2])<1e-8){
          const a=i?left:right
          delta(dv,coords[top*nx+a],coords[base*nx+a])
        }
        let [ax,ay,az]=cross(du,dv,normal)
        if(!ax&&!ay&&!az)ay=1
        if(opts.normal) [ax,ay,az]=unit(...opts.normal(i/w,j/h,x,y,z,ax,ay,az))
        const c=varying?color(i/w,j/h,x,y,z):color
        vertex(vertices,offset,x,y,z,code,ax*sign,ay*sign,az*sign,c)
        offset+=vertexStride
      }
    }
  }
  function patch(part,mat,color,cols,rows,point,o={}){
    grid(part,mat,color,count(cols,o,o.wrapU?3:1),count(rows,o,o.wrapV?3:1),point,o)
  }
  function ball(part,mat,color,[x,y,z],[rx,ry,rz],o={}){
    const [a,b,c]=o.rot||[0,0,0]
    const sx=Math.sin(a),cx=Math.cos(a),sy=Math.sin(b),cy=Math.cos(b),sz=Math.sin(c),cz=Math.cos(c)
    grid(part,mat,color,count(o.cols||20,o,3),count(o.rows||12,o,2),(u,v)=>{
      const lat=(v-.5)*Math.PI,r=Math.cos(lat)
      const X=rx*Math.sin(turn*u)*r,Y=ry*Math.sin(lat),Z=rz*Math.cos(turn*u)*r
      const y1=Y*cx-Z*sx,z1=Z*cx+Y*sx,x1=X*cy+z1*sy
      return [x+x1*cz-y1*sz,y+x1*sz+y1*cz,z+z1*cy-X*sy]
    },{wrapU:true,flip:o.flip,normal:o.normal})
  }
  function tube(part,mat,color,pts,o={}){
    const n=pts.length,loop=o.closed
    const point=i=>pts[loop?(i+n)%n:Math.min(n-1,Math.max(0,i))]
    const steps=count(o.steps||3,o)
    const segments=(n-(loop?0:1))*steps
    const path=[]
    for(let i=0;i<=segments;i++){
      const s=Math.floor(i/steps),t=i%steps/steps
      const a=point(s-1),b=point(s),c=point(s+1),d=point(s+2)
      const f=k=>b[k]+.5*t*(c[k]-a[k]+t*(2*a[k]-5*b[k]+4*c[k]-d[k]+t*(3*(b[k]-c[k])-a[k]+d[k])))
      path.push([f(0),f(1),f(2),Math.max(0,f(3))])
    }
    // Transport a transverse frame along a curved centreline. The frame
    // follows the bend instead of rolling around a world-up singularity.
    let axis
    const rings=path.map((p,i)=>{
      const a=path[i?i-1:loop?segments-1:0],b=path[i<segments?i+1:loop?1:segments]
      const t=unit(b[0]-a[0],b[1]-a[1],b[2]-a[2])
      if (!axis || Math.abs(axis[0]*t[0]+axis[1]*t[1]+axis[2]*t[2])>.999)
        axis=Math.abs(t[1])<.87?[0,1,0]:[1,0,0]
      const up=cross(t,axis)
      axis=cross(up,t)
      return [axis,up]
    })
    let correction=0
    if(loop) {
      const [x,y]=rings[segments]
      const [u]=rings[0]
      const dot=b=>u[0]*b[0]+u[1]*b[1]+u[2]*b[2]
      correction=Math.atan2(dot(y),dot(x))
    }
    grid(part,mat,color,count(o.cols||10,o,3),segments,(u,v)=>{
      const i=Math.round(v*segments),p=path[i],[x,y]=rings[i]
      const angle=turn*u+v*correction
      const a=p[3]*Math.cos(angle),b=p[3]*Math.sin(angle)
      return [p[0]+a*x[0]+b*y[0],p[1]+a*x[1]+b*y[1],p[2]+a*x[2]+b*y[2]]
    },{wrapU:true,wrapV:loop,flip:o.flip,normal:o.normal})
  }
  const model={id,detail,p:colours[id],mix,ball,tube,patch}
  for(const feature of features)feature(model)

  // Plan the patches first so each finished mesh has one right-sized
  // vertex buffer, including any rigid chassis below a showroom shell.
  countVertices += chassis?.points.length ?? 0
  if (countVertices > 65535) throw Error('Mesh exceeds index capacity')
  const gridEnd = grids.length * 2
  const words = countVertices * vertexStride
  const corners = gridEnd + (chassis?.quads.length ?? 0)
  // Transfer one allocation. The GPU receives only the vertex view.
  const storage = new ArrayBuffer(words * Float32Array.BYTES_PER_ELEMENT + corners * Uint16Array.BYTES_PER_ELEMENT)
  const vertices = new Float32Array(storage, 0, words)
  const topology = new Uint16Array(storage, vertices.byteLength)
  let offset = 0
  for (let i = 0; i < grids.length; i++) {
    const patch = grids[i]
    topology[2*i] = patch.w
    topology[2*i+1] = patch.h
    write(patch)
  }
  if (chassis) {
    for (let i = 1; i < offset; i += vertexStride) vertices[i] += chassis.lift
    for (const { p, n, mat, color } of chassis.points) {
      const f = 1 / (Math.hypot(n[0], n[1], n[2]) || 1)
      vertex(vertices, offset, p[0], p[1], p[2], mat, n[0]*f, n[1]*f, n[2]*f, color)
      offset += vertexStride
    }
    topology.set(chassis.quads, gridEnd)
    indexCount += chassis.quads.length / 4 * 6
  }
  return { vertices, topology, gridEnd, indexCount }
}
