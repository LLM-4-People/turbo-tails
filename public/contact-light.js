import {bones,materials,vertexStride,jointOf,surfaceOf,meshFaces} from './sculpt.js'

const wheel=bones.indexOf('wheel'),jaw=bones.indexOf('jaw')
const eye=materials.indexOf('eye'),light=materials.indexOf('light'),fur=materials.indexOf('fur')

// Bake contact shadows into the existing dyes once, before mesh transfer.
// Exclude the moving steering wheel and preserve the painted eye highlights.
export function occlude(mesh,detail) {
  const {vertices:v}=mesh
  const skip=i=>jointOf(v[i+3])===wheel||surfaceOf(v[i+3])===light||surfaceOf(v[i+3])===eye
  const scale=[11,16,19][detail]
  let x0=0,x1=0,y0=0,y1=0,z0=0,z1=0
  for(let i=0;i<v.length;i+=vertexStride){
    if(skip(i))continue
    x0=Math.min(x0,v[i]);x1=Math.max(x1,v[i])
    y0=Math.min(y0,v[i+1]);y1=Math.max(y1,v[i+1])
    z0=Math.min(z0,v[i+2]);z1=Math.max(z1,v[i+2])
  }
  // Empty border for the normal offsets, trilinear taps and filter kernel.
  const row=Math.ceil((x1-x0)*scale)+8
  const slab=row*(Math.ceil((y1-y0)*scale)+8)
  const size=slab*(Math.ceil((z1-z0)*scale)+8)
  const field=new Float32Array(size)
  function add(x,y,z,a){
    const i=(x|0)+(y|0)*row+(z|0)*slab
    x-=x|0;y-=y|0;z-=z|0
    const u=a*(1-y),w=a*y
    field[i]+=u*(1-x)*(1-z)
    field[i+1]+=u*x*(1-z)
    field[i+row]+=w*(1-x)*(1-z)
    field[i+row+1]+=w*x*(1-z)
    field[i+slab]+=u*(1-x)*z
    field[i+slab+1]+=u*x*z
    field[i+slab+row]+=w*(1-x)*z
    field[i+slab+row+1]+=w*x*z
  }

  // Deposit area independently of vertex density. Split large faces into
  // n² triangles and sample their centres, even on the coarsest mesh.
  function deposit(a,b,c){
    const x=(v[a]-x0)*scale+3,y=(v[a+1]-y0)*scale+3,z=(v[a+2]-z0)*scale+3
    const ux=(v[b]-v[a])*scale,uy=(v[b+1]-v[a+1])*scale,uz=(v[b+2]-v[a+2])*scale
    const wx=(v[c]-v[a])*scale,wy=(v[c+1]-v[a+1])*scale,wz=(v[c+2]-v[a+2])*scale
    const area=.5*Math.sqrt((uy*wz-uz*wy)**2+(uz*wx-ux*wz)**2+(ux*wy-uy*wx)**2)
    if(!area)return
    const n=Math.ceil(.6*Math.sqrt(Math.max(ux*ux+uy*uy+uz*uz,wx*wx+wy*wy+wz*wz)))
    // The lower lip blends into the cheek and overlaps it during a smile.
    const mass=area/(n*n)*(jointOf(v[a+3])===jaw&&surfaceOf(v[a+3])===fur ? .12 : 1)
    for(let j=0;j<n;j++)for(let k=0;k<n-j;k++){
      const r=(j+1/3)/n,h=(k+1/3)/n
      add(x+r*ux+h*wx,y+r*uy+h*wy,z+r*uz+h*wz,mass)
      if(k+j<n-1){
        const r=(j+2/3)/n,h=(k+2/3)/n
        add(x+r*ux+h*wx,y+r*uy+h*wy,z+r*uz+h*wz,mass)
      }
    }
  }

  meshFaces(mesh,(i,j,k,l)=>{
    const a=i*vertexStride,c=k*vertexStride
    if(skip(a))return
    deposit(a,j*vertexStride,c)
    deposit(a,c,l*vertexStride)
  })

  // Limit overlapping shells, then blur in place using one slice of history.
  for(let i=0;i<size;i++)field[i]=Math.min(1.18,field[i])
  const history=new Float32Array(slab)
  for(const d of [1,row,slab]){
    history.fill(0,0,d)
    let k=0
    for(let i=d;i<size-d;i++){
      const here=field[i]
      field[i]=.25*(history[k]+2*here+field[i+d])
      history[k]=here
      if(++k===d)k=0
    }
  }

  function sample(x,y,z){
    const i=(x|0)+(y|0)*row+(z|0)*slab
    x-=x|0;y-=y|0;z-=z|0
    return (1-z)*((1-y)*((1-x)*field[i]+x*field[i+1])+y*((1-x)*field[i+row]+x*field[i+row+1]))+
      z*((1-y)*((1-x)*field[i+slab]+x*field[i+slab+1])+y*((1-x)*field[i+slab+row]+x*field[i+slab+row+1]))
  }

  // Two probes above the surface pick up nearby folds and larger overhangs.
  // Subtract the density of a flat surface and ease into cool shadow.
  for(let i=0;i<v.length;i+=vertexStride){
    if(skip(i))continue
    const x=(v[i]-x0)*scale+3,y=(v[i+1]-y0)*scale+3,z=(v[i+2]-z0)*scale+3
    const nx=v[i+4]*1.53,ny=v[i+5]*1.53,nz=v[i+6]*1.53
    const near=sample(x+nx,y+ny,z+nz),far=sample(x+1.5*nx,y+1.5*ny,z+1.5*nz)
    const contact=Math.max(0,near*.64+far*.36-.091)
    const shade=.56*contact/(.23+contact)
    v[i+7]*=1-shade
    v[i+8]*=1-shade*1.08
    v[i+9]*=1-shade*.87
  }
  return mesh
}
