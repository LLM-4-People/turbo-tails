import {clearCoat} from './illumination.js'
import {coordinates,clipDepth} from './lighting.js'
import {bones, vertexStride, surfaceBits, surfaceMask, meshIndices, jointOf} from './sculpt.js'

const project=`#version 300 es
// @glsl
layout(location=0) in vec4 coords;
layout(location=1) in vec3 direction;
layout(location=2) in vec3 dye;
uniform mat4 joints[${bones.length}];
uniform vec4 lens;
uniform vec3 lamp;
uniform bool falling;
uniform int pass;
out vec3 N;
out vec3 P;
out vec3 local;
out vec3 base;
flat out int part;
${coordinates}
void main(){
  int code=int(coords.w);
  mat4 B=joints[code>>${surfaceBits}];
  vec3 p=(B*vec4(coords.xyz,1.)).xyz;
  N=mat3(B)*direction;
  local=coords.xyz;
  part=code&${surfaceMask};
  base=dye;
  P=p;
  if(pass==1){
    gl_Position=vec4(shadowCoord(p,lamp)*2.-1.,1.);
    return;
  }
  if(pass==2)P.y=reflectPoint(p,falling);
  vec2 screen=vec2(p.x-lens.w*p.y,p.y+lens.w*p.x);
  gl_Position=vec4(screen*lens.xy+vec2(0.,lens.z*p.z),${clipDepth('p.z')},p.z);
// @endglsl
}`

// Track paint reflects the same sky colour and moving light as the
// scenery. Keep the studio light tent exclusive to gallery renders.
const raceCoat=`
// @glsl
  if(part==1||part==2)color+=fog*(.046+.18*rim)*sky;
  if(part==4){
    float level=R.y+.12*dot(R.xz,L.xz);
    vec3 horizon=mix(fog*.16+.042,fog*.52+vec3(.28,.32,.385),smoothstep(-.22,.21,level));
    color=mix(color*1.12,horizon,.063+.39*rim);
    color+=halo*.57+finishLight(R,L,fog)+vec3(1.,.947,.81)*(.78*sheen(Hn,92.)+.15*sheen(Hn,12.));
// @endglsl
  }else `
const lacquer=`if(mood.w>0. && part==4){
// @glsl
    float gloss=pow(max(0.,1.-nv),3.);
    float track=R.y+.15*R.x;
    float bright=1.-smoothstep(.04,.143,abs(track-.42));
    float rimLight=1.-smoothstep(.003,.035,abs(track-.51));
    float far=1.-smoothstep(.02,.26,abs(R.x-.26*R.z-.003));
    vec3 studio=mix(vec3(.16,.12,.24),vec3(.62,.79,1.),smoothstep(-.11,.24,track));
    studio+=bright*vec3(.39,.52,.78)+far*max(R.y,0.)+rimLight*.59;
    float ceiling=(1.-smoothstep(.11,.22,abs(R.z+.27)))*smoothstep(.46,.68,track);
    float wall=(1.-smoothstep(.08,.21,abs(abs(R.x)-.38)))*smoothstep(.1,.42,R.z);
    float stripe=1.-smoothstep(.018,.054,abs(R.x-.39*R.y+.352));
    color=mix(base*hemi*hemi*1.035,studio,.049+.44*gloss)+halo*.171;
    color+=studio*(.27*ceiling+.21*wall)+stripe*vec3(.14,.17,.26)*step(-.13,track);
    color+=vec3(1.,.936,.823)*(.92*sheen(Hn,75.)+.34*bright+.17*rimLight+far*max(R.y,0.)*.48);
  }else if(mood.w>0.&&part==7){
    color=base*(.57+.52*direct)+vec3(.039,.036,.04)*(.56*rim+.31*sky)+vec3(.35,.34,.48)*sheen(Hn,22.)*.15;
// @endglsl
  }else `
const surface=coat=>`#version 300 es
// @glsl
precision highp float;
precision highp int;
in vec3 N;
in vec3 P;
in vec3 local;
in vec3 base;
flat in int part;
uniform int pass;
uniform vec3 lamp;
uniform vec3 fog;
uniform vec4 mood;
uniform vec3 grade;
uniform float opacity;
out vec4 pixel;

float sheen(float n,float exponent){
  return pow(clamp(n,0.,1.),exponent);
}

// Comb the pile in the original mesh coordinates. Joining the four
// corners continuously keeps individual fibres attached through a turn.
float pile(vec2 uv,float width){
  uv.x=uv.x*width;
  vec2 cell=floor(uv);
  vec2 f=fract(uv);
  f=f*f*(3.-2.*f);
  vec4 seed=fract(mod(cell.x+vec4(0.,1.,0.,1.),width)*.1031+(cell.y+vec4(0.,0.,1.,1.))*.1277);
  seed*=seed+21.31;
  vec4 a=fract(seed*(seed+.17));
  return mix(mix(a.x,a.y,f.x),mix(a.z,a.w,f.x),f.y)-.5;
}

${coat===raceCoat?clearCoat:''}
vec3 rolloff(vec3 c){
  vec3 d=max(vec3(0.),c-.77);
  return min(c,.77)+d/(1.+3.9*d);
}

void main(){
  if(opacity<1.&&fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))>=opacity)discard;
  if(pass==1){pixel=vec4(1.);return;}
  if(pass==2){if(P.y<0.)discard;pixel=vec4(base,1.);return;}
  vec3 V=normalize(-P);
  vec3 n=normalize(N);
  if(dot(n,V)<0.)n=-n;
  vec3 L=normalize(lamp);
  vec3 R=reflect(-V,n);
  float nv=clamp(dot(n,V),0.,1.),nl=dot(n,L);
  float Hn=dot(normalize(V+L),n);
  float direct=smoothstep(-.63,1.,nl);
  float edge=1.-nv;
  float rim=edge*edge;
  float fill=max(0.,dot(n,vec3(-.29,.23,-.93)));
  float sky=smoothstep(-.73,.96,n.y);
  float bounce=max(0.,dot(n,vec3(-.17,-.91,-.33)));
  float foot=max(length(dFdx(local)),length(dFdy(local)));
  float detail=1.-smoothstep(.003,.017,foot);

  // Warm key, cool overhead fill and a narrow rim from the other side.
  vec3 hemi=vec3(.31,.256,.417)+vec3(.262,.286,.36)*sky+
    vec3(.566,.471,.353)*direct+vec3(.132,.147,.164)*fill+
    vec3(.176,.111,.085)*bounce;
  vec3 back=vec3(.38,.68,1.)*sheen(dot(n,vec3(.91,.28,.284)),3.);
  vec3 halo=(back+vec3(1.,.77,.46)*(.10+.54*direct))*(.053+rim);
  vec3 color=base*hemi;
  ${coat}if(part==0){
    float nap=0.;
    if(foot<.03){
      vec2 q=local.xz;
      float y=local.y;
      float u;
      if(y>.635&&abs(q.x)>.39){
        // Long velour on the ears runs from root to tip.
        u=.21*(q.x*(1.-.21*y)+.315*q.y);
      }else{
        // Wrap the skull without a seam at the back. The lighter
        // undercoat fans away from the muzzle and across each cheek.
        float a=atan(q.x,q.y==0.?.00001:q.y);
        float slope=q.x*(.26*y+.42*smoothstep(-.42,.05,y)*smoothstep(-.14,.73,q.y));
        u=.5+(a+slope+.017*sin(y*13.+6.*q.x))*.159154943;
      }
      float v=y+.16*q.y-.018*sin(q.x*14.-y*9.);
      float fibre=pile(vec2(u,v*14.),207.);
      float fine=pile(vec2(u,v*38.)+fibre*vec2(.0013,.22),647.);
      float weight=smoothstep(.09,.56,length(q))*(1.-smoothstep(.55,.9,y)*.34);
      nap=(fibre*.12*(1.-smoothstep(.006,.03,foot))+fine*.182*detail)*weight;
    }
    color*=1.+nap;
    color+=vec3(1.,.76,.54)*base*(.13*(1.-abs(nl))+.05)*rim;
    color+=halo*(.48+.57*base)*(1.+nap*3.);
    color+=vec3(.078,.059,.048)*sheen(Hn,8.);
  }else if(part==1||part==2){
    float twill=sin(dot(local,vec3(393.,242.,291.)))*sin(dot(local,vec3(-104.,450.,207.)));
    color*=1.+twill*.065*detail;
    color+=halo*(part==1?.63:.39);
    color+=vec3(.92,.88,1.)*(part==1?.09*sheen(Hn,9.):.24*sheen(Hn,34.));
  }else if(part==3){
    // The cornea already carries two modelled catchlights. Add only a
    // broad sky reflection, leaving the pupil clear as the gaze shifts.
    color=base*mix(hemi,vec3(1.),.62)+vec3(.092,.14,.236)*smoothstep(.24,1.,R.y);
    color+=base*vec3(.49,.39,.157)*max(0.,-R.y);
  }else if(part==5||part==6){
    bool lens=part==6;
    float horizon=R.y+.13*R.x;
    vec3 studio=mix(vec3(.115,.052,.143),vec3(.63,.785,1.),smoothstep(.05,.25,horizon));
    studio+=vec3(1.,.54,.24)*(1.-smoothstep(.018,.092,abs(horizon+.035)))*.72;
    studio+=vec3(.17,.05,.04)*max(.0,-R.y);
    float streak=(1.-smoothstep(.018,.21,abs(R.x+.32*R.y+.235)))*smoothstep(.16,.74,R.y);
    if(lens) {
      color=base*(.42+.83*smoothstep(.32,.97,R.y))+.06*studio;
      color+=vec3(.25,.334,.403)*sheen(nv,13.)+vec3(.26,.36,.52)*sheen(dot(R,vec3(.48,.87,.09)),11.);
      color+=vec3(.105,.146,.24)*rim+streak*vec3(.71,.81,1.16);
    }else{
      color=studio*(.37+.49*base)+color*.31;
      color+=streak*.78+sheen(Hn,96.)*.56;
    }
  }else if(part!=8){
    color+=halo*(part==4?.56:.15);
    color+=vec3(.97,.96,1.)*(part==4?.52*sheen(Hn,76.)+.117*sheen(Hn,8.):.043*sheen(Hn,12.));
  }
  color=part==8?base:rolloff(color);
  float distanceFog=smoothstep(26.,98.,P.z);
  color*=grade;
  color=mix(color,vec3(.051,.238,.45)+color*vec3(.286,.67,.74),mood.y*.76);
  color=mix(color,color*vec3(.27,.35,.58)+vec3(.022,.065,.12)*rim,mood.x);
  color=mix(color,fog,clamp(distanceFog*.83+mood.z*smoothstep(9.,40.,P.z),0.,.95));
  pixel=vec4(color,1.);
// @endglsl
}`
export const driverProgram=[project,surface(raceCoat)]
export const studioProgram=[project,surface(lacquer)]

// All vertices attached to one joint share its affine transform. Keep
// a local box for each joint including protruding ears, fingers and fins.
function jointBoxes(vertices) {
  const boxes = []
  for (let i = 0; i < vertices.length; i += vertexStride) {
    const j = jointOf(vertices[i + 3])
    const box = boxes[j] ??= [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let k = 0; k < 3; k++) {
      box[k] = Math.min(box[k], vertices[i + k])
      box[k + 3] = Math.max(box[k + 3], vertices[i + k])
    }
  }
  return boxes
}

// Pull a clip plane back through the optional road reflection and each
// pose matrix. Its minimum on a local box occurs at the corner selected
// by the signs of the three coefficients. Reject only if every joint
// is beyond this same plane, with a margin for shader rounding.
function beyond(boxes, m, plane, x, y, z) {
  let offset = 0
  if (plane) {
    const a = plane[1], b = plane[2]
    const t = 2 * (y - x * a - z * b) / (1 + a * a + b * b)
    x += t * a
    y -= t
    z += t * b
    offset = t * plane[0]
  }
  for (let j = 0; j < boxes.length; j++) {
    const box = boxes[j]
    if (!box) continue
    const i = j * 16
    let d = offset + x * m[i + 12] + y * m[i + 13] + z * m[i + 14]
    for (let k = 0; k < 3; k++) {
      const p = i + 4 * k
      const n = x * m[p] + y * m[p + 1] + z * m[p + 2]
      d += n * box[n < 0 ? k + 3 : k]
    }
    if (!(d > .02)) return false
  }
  return true
}

function outside(bounds, m, lens, plane) {
  const x = lens[0], y = lens[1], horizon = lens[2], roll = lens[3]
  return beyond(bounds, m, plane, -roll * y, -y, -1 - horizon) ||
    beyond(bounds, m, plane, roll * y, y, horizon - 1) ||
    beyond(bounds, m, plane, x, -roll * x, -1) ||
    beyond(bounds, m, plane, -x, roll * x, -1)
}

export function players(gl, loc, cast, raceShell) {
  const saved=new WeakMap()
  function buffer(mesh){
    const existing=saved.get(mesh)
    if(existing){
      if(mesh.streamVertices){
        // Animated landmarks share one studio buffer. Replace only the
        // live prefix and keep every static driver and kart resident.
        gl.bindBuffer(gl.ARRAY_BUFFER,existing.vbo)
        gl.bufferSubData(gl.ARRAY_BUFFER,0,mesh.vertices,0,mesh.streamVertices*vertexStride)
      }
      return existing
    }
    const vao=gl.createVertexArray()
    gl.bindVertexArray(vao)
    const vbo=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,vbo)
    gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,mesh.streamVertices?gl.DYNAMIC_DRAW:gl.STATIC_DRAW)
    const bytes = Float32Array.BYTES_PER_ELEMENT
    let offset = 0
    for (let i = 0; i < 3; i++) {
      const fields = i ? 3 : 4
      gl.enableVertexAttribArray(i)
      gl.vertexAttribPointer(i, fields, gl.FLOAT, false, vertexStride * bytes, offset)
      offset += fields * bytes
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,meshIndices(mesh),gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    const bounds = raceShell && !mesh.streamVertices && jointBoxes(mesh.vertices)
    const item={vao,vbo,count:mesh.indexCount,bounds}
    saved.set(mesh,item)
    return item
  }
  const clipLocation = loc?.('falling')
  const draw=(list,pass,lens,light,plane,shade,water,fog,haze,grade)=>{
    if(!list.length)return
    loc.use()
    gl.uniform1i(loc('pass'),pass)
    gl.uniform4fv(loc('lens'),lens)
    gl.uniform3fv(loc('lamp'),light)
    if(plane)gl.uniform3fv(loc('plane'),plane)
    if(!pass){
      gl.uniform3fv(loc('fog'),haze)
      gl.uniform3fv(loc('grade'),grade)
      gl.uniform4f(loc('mood'),shade,water,fog,list[0].asset?1:0)
    }
    const matrices = loc('joints[0]'), opacity = loc('opacity')
    let previous, clip=false
    for(const {skin,detail,bones,alpha,asset,falling=false} of list) {
      if(pass===2 && clip!==falling)gl.uniform1i(clipLocation,clip=falling)
      const mesh=buffer(asset??cast.model(skin,pass?0:detail))
      if (!falling && pass !== 1 && mesh.bounds && outside(mesh.bounds, bones, lens, pass === 2 && plane)) continue
      gl.bindVertexArray(mesh.vao)
      gl.uniformMatrix4fv(matrices,false,bones)
      if (previous !== alpha) {
        gl.uniform1f(opacity,alpha)
        previous = alpha
      }
      gl.drawElements(gl.TRIANGLES,asset?.streamVertices?asset.streamVertices*1.5:mesh.count,gl.UNSIGNED_SHORT,0)
    }
    if(clip)gl.uniform1i(clipLocation,false)
    gl.bindVertexArray(null)
  }
  if (!raceShell) return draw
  // Prepare at most one missing mesh per flyover frame. If a finer
  // shell is in flight the next pass will pick it up when it arrives.
  function prepare(p, detail) {
    const pilot = cast.model(p.skin, detail)
    if (!saved.has(pilot)) return buffer(pilot)
    const shell = raceShell(p.car, detail)
    if (!saved.has(shell)) return buffer(shell)
  }
  draw.prepare = (list, seats) => {
    for (const seat of seats) if (list[seat] && prepare(list[seat], 2)) return
    for (let detail = 0; detail < 2; detail++)
      for (const p of list) if (prepare(p, detail)) return
  }
  return draw
}
