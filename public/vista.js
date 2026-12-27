import { routes } from './catalog.js'
import { courseOfName } from './world-material.js'
import {outerShore, visibility, visibleSites} from './environment.js'
import {junction} from './branches.js'
import {gapAt} from './gaps.js'
import { fromSeed, mod, sides, smooth, tau } from './math.js'
import { instance } from './instance.js'
import { vectorAt } from './mesh.js'

// Haze, key light, driver balance and, for the evening routes, the
// track lights, asphalt and verge. The last three vectors control sky
// exposure, the light scattered in the air and local foliage lighting.
const classic = [
  [0xb9eaff, 0xffecc1, 0xfff9f7],
  [0xffb27b, 0xffb256, 0xffeee1],
  [0x6955bb, 0x70ceff, 0xddd6ff],
  [0x95bfff, 0x9bdffa, 0xe8f6ff],
  [0xf27958, 0xff802a, 0xffddd3],
  [0x86e6bc, 0xffec92, 0xfdfdff],
  [0xffb5b9,0xffb089,0xffe9e1,0xff7886,0x765f6f,0x48b9b9,[1.04,.74,.8],[.21,.08,.073],[1.1,.82,.87]],
  [0xf0c58b,0xffdc91,0xfff8df,0xffcf51,0x806041,0xe7aa5c,[.85,.94,.61],[.27,.38,.08],[1.07,1.12,.89]],
  [0x4d337d,0xffba62,0xf3dafe,0xffb536,0x271740,0x392159,[.65,.39,.83],[.092,.027,.054],[.89,.59,.93]],
  [0x51c7cc,0x83ffed,0xe2ffff,0x74fff4,0x24496b,0x8edeed,[.53,.83,.91],[.01,.32,.03],[.69,1.09,1]],
  [0xc95856,0xff9429,0xffd9c1,0xff7932,0x311d32,0x6d2b45,[.81,.65,.92],[.31,.093,.03],[1,.81,.87]],
  [0x7453a2,0xb2a2ff,0xded8ff,0xc2fc4f,0x33284b,0x342555,[.37,.23,.66],[.056,.061,.23],[.46,.35,.79]],
]

// Profiles are (height, radius) pairs. The first ring is buried under
// the actual shoreline, even where a cliff straddles a change of grade.
const ranges = [
  [0xb1b89c, 31, [[0,1],[.1,.86],[.68,.66],[.94,.38],[1,0]]],
  [0xe7874b, 39, [[0,1],[.26,.61],[.84,.43],[.94,.45],[1,0]]],
  [0x294196, 54, [[0,1],[.76,1],[.93,.74],[1,.74],[1,0]]],
  [0x629bd5, 48, [[0,1],[.36,.74],[.78,.29],[1,0]]],
  [0x4f304d, 34, [[0,1],[.31,.73],[.85,.27],[1,0]]],
  [0x578e53, 31, [[0,1],[.14,.83],[.64,.91],[.92,.63],[1,0]]],
  [0xe3867e, 21, [[0,1],[.16,.69],[.65,.61],[.87,.69],[1,0]]],
  [0xf8bc58, 15, [[0,1],[.28,.63],[.81,.28],[1,0]]],
  [0x43227f, 68, [[0,1],[.58,1],[.59,.74],[.91,.74],[.92,.35],[1,0]]],
  [0x35ffdd, 53, [[0,1],[.12,.61],[.76,.46],[1,0]]],
  [0x2c183d, 49, [[0,1],[.15,.68],[.84,.52],[.92,.41],[1,.22],[.92,0]]],
  [0x582578, 48, [[0,1],[.15,.58],[.52,.35],[.73,.96],[.94,.83],[1,0]]],
]
// Keep each world's lighting, distant silhouette and sub-zero ice basin
// together. The catalogue determines ordering, including in the picker.
const backdrops = {
  tiny: {
    light: [0xcbbfab,0xffe899,0xfff4e9,0xff5937,0xa36b49,0xe3ac61,[1.14,.95,.63],[.29,.12,.11],[1.04,.92,.71]],
    ridge: [0xe99864,31,[[0,1],[.19,.99],[.22,.74],[.91,.68],[.97,.63],[1,0]]],
    ice: [0x2b71a6,0x5ee1e7,0xff8e54,4,16],
  },
  orbit: {
    light: [0x573875,0xffdb94,0xffe2c8,0xffb566,0x322f53,0x796093,[.34,.22,.67],[.04,.05,.18],[.74,.63,.92]],
    ridge: [0x462c72,49,[[0,1],[.21,.66],[.64,.87],[.9,.69],[1,.45],[.95,0]]],
    ice: [0x422f91,0x779bff,0xffd479,3,25],
  },
  atlas: {
    light: [0xffd796,0xffc864,0xfff4cf,0xffc332,0x846853,0x57ab95,[1.13,.89,.57],[.43,.3,.14],[1,.91,.78]],
    ridge: [0xd5825c,37,[[0,1],[.21,.88],[.41,.88],[.43,.51],[.73,.5],[1,0]]],
    ice: [0x12718e,0x5fc9d6,0xffc274,4,19],
  },
  paint: {
    light: [0xfbbfec,0xffd39b,0xffedfa,0xff4eb9,0x706e89,0x11c4b7,[.95,.78,1.08],[.23,.08,.17],[1.08,.86,.95]],
    ridge: [0x83adc6,28,[[0,1],[.08,.57],[.67,.66],[.83,.74],[1,0]]],
    ice: [0x4a588e,0x5ee7ec,0xff63c4,4,16],
  },
  vinyl: {
    light: [0x6a326c,0xff9873,0xffdfeb,0xff418e,0x281e3e,0x944077,[.74,.42,.91],[.14,.006,.088],[.9,.65,.84]],
    ridge: [0x3f214e,57,[[0,1],[.15,.87],[.18,.6],[.77,.55],[.8,.83],[.95,.83],[1,0]]],
    ice: [0x481b64,0xc97df2,0xff499b,3,22],
  },
  time: {
    light: [0xf0a178,0xffd069,0xffeedc,0x69ffea,0x684660,0x667099,[.93,.61,.84],[.35,.13,.035],[.97,.86,.82]],
    ridge: [0x694772,45,[[0,1],[.24,.51],[.63,.43],[.71,.67],[.92,.24],[1,0]]],
    ice: [0x265d91,0x78f8dc,0xffcd82,4,21],
  },
  magnetic: {
    light: [0x314e95,0x6cd7ff,0xe1edff,0x42fcff,0x202d4b,0x274f72,[.38,.47,.87],[.01,.059,.27],[.64,.71,1.03]],
    ridge: [0x203676,55,[[0,1],[.23,.87],[.34,.43],[.87,.32],[1,0]]],
    ice: [0x1c337c,0x39c2fc,0xff564f,3,24],
  },
  park: {
    light: [0xb07787,0xffc76a,0xffdece,0xffad32,0x63414c,0x77553a,[.85,.43,.73],[.11,.037,.14],[.99,.67,.74]],
    ridge: [0x963c50,32,[[0,1],[.52,1],[.56,1.11],[.87,.27],[1,0]]],
    ice: [0x483567,0x6dd5f1,0xffc951,3,18],
  },
  clock: {
    light: [0xa56646,0xffac56,0xffe7c1,0xffb13f,0x553741,0x473a48,[.89,.57,.39],[.37,.18,.047],[1.1,.78,.54]],
    ridge: [0x703953,48,[[0,1],[.31,1],[.33,.68],[.64,.67],[.66,.39],[1,.39],[1,0]]],
    ice: [0x284170,0x899de9,0xffb153,3,23],
  },
  garden: {
    light: [0xc3f4cb,0xfff6ad,0xfff9f3,0xff955c,0x84574e,0x6fba3f,[.79,1,.71],[.11,.19,.05],[.85,1.11,.76]],
    ridge: [0x5da273,30,[[0,1],[.18,.67],[.56,.94],[.83,.76],[.95,.45],[1,0]]],
    ice: [0x176e82,0x49dabe,0xd1ff56,4,17],
  },
  nested: {
    light: [0x8557be,0xef96ff,0xf1e4ff,0x50fbe4,0x392657,0x56418d,[.59,.49,.94],[.09,.06,.3],[.92,.76,1]],
    ridge: [0x483464,53,[[0,1],[.26,.46],[.49,.84],[.68,.47],[.9,.61],[1,0]]],
    ice: [0x433472,0xb68aff,0x54ffdd,3,20],
  },
}
export const daylight = routes.map(({ world }, i) => {
  const set = backdrops[world]
  const [haze, sun, grade, trim, road, verge, skyTone, scatter, flora] = set?.light ?? classic[i]
  return { haze, sun, grade, trim, road, verge, skyTone, scatter, flora, ice: set?.ice }
})
const hex = color => '#' + color.toString(16).padStart(6, '0')
export const skyLights = daylight.map(({ haze, trim, verge, sun }) => trim && ({
  haze: hex(haze), verge: hex(verge), sun: hex(sun), trim: hex(trim),
}))

const skylineKey = Symbol('skyline')
const podium = [[0,1],[1,1]]

// One chain per side, with runs of secondary summits and gaps for the
// painted skyline. Seed the mesh once and keep both local views in sync.
function plan(layout,{track:{id,circuit=id,length,gaps},seed}){
  const skyline=fromSeed(seed^0x82dfb71e)
  const theme=routes[circuit].world
  const city=id===2,blocks=city&&!theme,park=theme==='park'
  const [color,peak,ridge]=backdrops[theme]?.ridge ?? ranges[circuit]
  const list=[]
  const count=Math.round(length/(city?149:162))
  const extra=blocks?count*4:0
  for(const side of sides){
    let random=skyline
    for(let i=0;i<count+extra;i++){
      // The lower street wall uses its own seed and a staggered cadence.
      // Keep the distant towers in the same places on both sides.
      const low=i>=count
      if(i===count)random=fromSeed(seed^side*0x361359)
      const profile=low?podium:ridge
      const site=low?(i-count+.4+side*.19+random()*.2)*length/extra:(i+.16+random()*.68)*length/count
      const group=low?1:1+Math.floor(random()*(city?2.31:1.75))
      for(let j=0;j<group;j++){
        const d=mod(Math.round(site+j*(city?25:35)),length)
        const h=low?11+random()*15:peak*(.63+random()*.5)*(j?.59:1)
        const width=low?7.3+random()*1.2:(city?8:circuit===7?23:circuit===9?11:17)*(1+random()*.34)*(j?.81:1)
        const depth=city&&!low?width:width*1.54
        const center=low?59.3+random():62+width*1.15+random()*6
        const shift=city?0:(random()-.5)*depth*.61
        const n=blocks?(j||low?4:6):city||j?8:12
        const phase=random()
        // Leave space for the whole footing through every version of
        // the street. A gap can be on a different lap of this course.
        if(low && gaps?.some(g=>d+depth>g.start%length && d-depth<g.end%length))continue
        // Keep one light axis and relief scale per column. Natural walls
        // follow the actual azimuth, city windows keep their fixed phase.
        const vertices=Array(profile.length*n),rim=[]
        for(let k=0;k<n;k++){
          const u=low?(k+.5)/n:(k+(city?.5:random()*.52))/n+phase
          const x=Math.cos(tau*u),z=Math.sin(tau*u)
          const spread=city?1:park?.96+random()*.08:.70+random()*.45,rise=city?1:park?.99+random()*.02:.77+random()*.37
          rim.push({u:city?phase+k/n:u,axis:[side*x,1/h,z]})
          let index=k
          for(const [v,r] of profile){
            vertices[index]={
              x:side*(center+width*x*r*spread),
              dz:Math.round(depth*z*r*spread+shift*v),
              y:h*v*(1+(rise-1)*r),v
            }
            index+=n
          }
        }
        list.push({side,d,depth:depth*1.15,color,vertices,rim,low})
      }
    }
  }
  return {sites:list.sort((a,b)=>a.d-b.d)}
}

export function vista({quad,vectors=[]},world,w,p,alpha=1){
  if(alpha<.008)return
  const {length}=w.track
  const edge=world.layout.edge
  const skyline=instance(world.layout,skylineKey,plan,w)
  const floor=(q,s)=>edge.seaLevel?world.sea:q.y+edge.shelf-s*10*q.slope
  const visible=[]
  visibleSites(skyline,length,world.start,world.end,(site,z)=>{
    const {depth,side}=site
    const gap=z-p.d
    const span=gap < 0 ? gap-depth : gap+depth
    const range=world.orbit ? world.at(z,side*outerShore)[2] : gap+12
    const reach=42+(world.orbit ? outerShore*Math.abs(world.sin) : 0)
    const fade=alpha*visibility(span,undefined,world)*smooth(range/reach)
    if(fade<.008 || !site.low && gapAt(w.track,z))return
    // Leave the long outside road unobstructed. Voyages remove the floor
    // beneath both shores, so omit any outcrop rooted across their edge.
    const fork=junction(w.track,z,depth,depth)
    if(fork && (fork.kind || side===-fork.side))return
    visible.push({site,z,fade,range})
  })
  if(world.orbit)visible.sort((a,b)=>a.range-b.range)
  // A draw consumes each site immediately. Reuse the renderer's vectors
  // for the next one without storing any view coordinates on the track.
  const clip=[],uv=[0,0,0,0]
  for(let i=visible.length-1;i>=0;i--){
    const {site,z,fade}=visible[i]
    const {side,vertices,rim,color}=site
    const ground=floor(world.frame(z),side)
    uv[1]=uv[3]=ground
    for(let index=0;index<vertices.length;index++){
      const {x,y,dz,v}=vertices[index]
      const point=vectorAt(vectors,index)
      const q=world.frame(z+dz)
      // Rotate around the shoulder on tight inside turns. At the summit
      // the hill can be wider than the turn radius.
      const offset=side*52+x*.1
      world.offset(q,x,offset,point)
      point[1]=floor(q,side)*(1-v)+ground*v+y-(v?0:2.5)
      const limit=world.sideLimit*Math.max(0,point[2])+.1*Math.abs(point[1])+1
      clip[index]=point[0]>limit?1:point[0]<-limit?2:0
    }
    // Walk the ring strips directly. Only the closing edge wraps.
    const n=rim.length
    // Square podiums have a level roof. It only faces the eye on a
    // downhill or a flyover, where one quad closes all four walls.
    if(site.low && vectors[n][1]<0 && !(clip[4]&clip[5]&clip[6]&clip[7])){
      uv[0]=rim[0].u
      uv[2]=rim[1].u
      quad(vectors[4],vectors[5],vectors[6],vectors[7],
        color,-47,uv,fade,rim[0].axis,rim[1].axis,rim[2].axis,rim[3].axis)
    }
    for(let row=0;row+n<vertices.length;row+=n)for(let k=0;k<n;k++){
      const l=k+1===n?0:k+1
      const a=row+k,b=row+l
      if(clip[a]&clip[b]&clip[b+n]&clip[a+n])continue
      const left=rim[k],right=rim[l]
      uv[0]=left.u
      uv[2]=right.u+(l?0:1)
      quad(vectors[a],vectors[b],vectors[b+n],vectors[a+n],
        color,-47,uv,fade,left.axis,right.axis,right.axis,left.axis)
    }
  }
}

// Continue into the lower part of the painted panorama without ever
// pinning a row of texels to the bottom of the screen. A little moving
// refraction breaks up the reflected lights below the waterline.
export const vistaMaterial = `
// @glsl
// A second, slower cloud layer sits behind the skyline. Reuse the
// weather atlas so no new panorama needs to load at a course change.
vec3 evening(vec3 land,vec2 p){
  float u=p.x,v=p.y;
  vec2 drift=vec2(u+clock*.000026,v);
  if(course==8){
    float beam=abs(mod(u*4.8+(.64-v)*sin(.006*clock)*.6,1.)-.5);
    float shine=.36*(1.-smoothstep(.0,.16,beam))*smoothstep(.12,.61,v)*(1.-smoothstep(.58,.65,v));
    return land+shine*trimLight+vec3(.055,.012,.15)*(1.-smoothstep(.36,.84,v));
  }
  if(course==11){
    float light=texture(weatherField,vec2((u+v*.13)*3.,clock*.00022)).g;
    vec4 sparks=texture(weatherField,drift*vec2(5.,1.36));
    float firefly=(1.-smoothstep(.0,.14,sparks.b))*(.52+.48*sin(sparks.a*26.+clock*.036));
    return land+vec3(.22,.09,.34)*light*light+trimLight*firefly;
  }
  vec2 n=texture(weatherField,drift*vec2(2.,1.)).rg-.5;
  float row=course==6?4.:course==7?2.:course==9?3.:0.;
  vec2 sky=vec2(mirror(1.+drift.x),clamp(v*(course==7?.63:1.24)+.02*n.r,.016,.96));
  vec3 cloud=texture(tempest,vec2(sky.x,(row+sky.y)/6.)).rgb;
  float period=11.*u;
  if(course==9){
    float fold=v-.28-.17*sin(period+clock*.0043)-n.g*.19;
    float rays=texture(weatherField,vec2(u*9.+clock*.00026,v*.17)).g;
    vec3 veil=trimLight*exp(-8.*abs(fold))*rays;
    return mix(cloud,land,smoothstep(.27,.56,v+.18*n.g))+veil;
  }
  if(course==6){
    float sunbeam=length((p-vec2(.367,.346))*vec2(3.8,1.));
    vec3 pink=cloud*vec3(.93,.68,.62)+vec3(.36,.095,.085);
    pink+=sun*(.39*exp(-3.45*sunbeam)+.59*(1.-smoothstep(.058,.062,sunbeam)));
    return mix(pink,land,smoothstep(.29,.59,v+.27*n.g));
  }
  if(course==7){
    float dune=v+.075*sin(19.*u+.34)+.029*sin(33.*u)+.024*n.r;
    float crest=v+.078*sin(period)+.039*sin(22.*u)+.04*n.g;
    float slope=.51+.47*cos(19.*u+.34);
    vec3 ridge=mix(vec3(.64,.27,.087),sun*.95,slope);
    vec3 sand=mix(ridge,land,smoothstep(.61,.84,dune)*.53);
    vec3 farBank=mix(cloud*vec3(.79,1.03,1.07),haze*.93,smoothstep(.48,.50,crest));
    return mix(farBank,sand,smoothstep(.564,.573,dune));
  }
  float plume=abs(u-.784);
  float ridge=v+.29*n.r+.32*exp(-12.*plume);
  return mix(cloud*vec3(.89,.67,.93),land,smoothstep(.24,.59,ridge));
}

vec3 panorama(vec2 p){
  float y=max(0.,p.y-.78);
  float depth=smoothstep(.01,.42,y);
  vec2 q=p;
  q.y+=y/(1.+5.4*y)-y;
  if(y>.01 && circuit!=1 && !themed){
    vec2 wave=texture(weatherField,p*vec2(3.,5.)+clock*vec2(.0004,.0008)).rg-.5;
    q+=wave*vec2(.009,.021)*depth;
  }
  vec3 art=skyline(q);
  if(course>=6 && !themed)art=evening(art,q);
  return mix(art,haze,depth*.31);
}

// @endglsl
`

export const outcropMaterial = `
// @glsl
// Project local fragments of the same painted rock, water and glass
// onto the relief. Keep the light direction independent of the texture.
vec3 outcrop(vec3 base){
  // A single datum per site keeps courses of stone and glass level
  // even where neighbouring vertices rise by different amounts.
  vec2 st=vec2(uv.x,(view.y-uv.y)*normal.y);
  vec2 grain=texture(weatherField,st).rg-.5;
  float key=.81+.37*dot(normal.xz,lightDir.xz)+.24*st.y;
  if(themed){
    if(course==${courseOfName('park')}){
      float stripe=smoothstep(.23,.27,abs(fract(st.x*10.)-.5));
      float pleat=abs(fract(st.x*20.+.5)-.5);
      float rim=1.-smoothstep(.012,.028,abs(st.y-.48-.21*pleat*pleat));
      float booth=1.-smoothstep(.062,.08,max(abs(st.y-.26),.24*pleat));
      vec3 cloth=mix(base,vec3(1.,.74,.38),stripe);
      return cloth*key*(.42+.58*smoothstep(.43,.52,st.y))+(rim+.67*booth)*trimLight;
    }
    float shoulder=smoothstep(.74,1.,st.y);
    vec3 top=mix(base,haze,.26*shoulder);
    return top*(key+.13*grain.x)+trimLight*.08*shoulder;
  }
  if(course==7)return base*key*(.86+.12*grain.y);
  // Pick clean rock, ice and bark from the painted skyline. Narrow
  // patches wrap more often to preserve the scale of the brushwork.
  vec4 zone=circuit==0 ? vec4(.011,.514,.058,.255):
            circuit==1 ? vec4(.061,.414,.058,.178):
            circuit==2 ? vec4(.321,.071,.039,.235):
            circuit==3 ? vec4(.765,.121,.118,.234):
            circuit==4 ? vec4(.713,.441,.163,.159):
                         vec4(.16,.184,.106,.435);
  vec2 sampleAt=vec2(mirror(st.x*(circuit==0||circuit==5?4.:2.)),1.-st.y);
  if(circuit!=2)sampleAt+=grain*(circuit==1?.097:circuit==4?.18:.056);
  vec3 art=skyline(zone.xy+sampleAt*zone.zw);
  vec3 rock=mix(art,base,circuit==1?.27+.5*smoothstep(.82,1.,st.y):.19)*key;
  if(course==9){
    float plane=abs(fract(st.x*8.)-.5);
    return mix(rock,base,.48)*key+trimLight*(.3*smoothstep(.4,.5,plane)+.57*pow(max(0.,st.y),4.));
  }
  if(circuit==2){
    vec2 grid=st*vec2(normal.y>.038?24.:48.,floor(.48/normal.y));
    vec2 panel=abs(fract(grid)-.5),width=fwidth(grid);
    // Stable occupancy in facade space. A distant window resolves to
    // its mean coverage instead of changing as it crosses pixel centres.
    vec2 room=floor(grid);
    float lit=fract(dot(room,vec2(.351,.113))*dot(room+4.,vec2(.22,.251)));
    float pane=(1.-smoothstep(.21,.38,max(panel.x,panel.y)))*(.08+.92*smoothstep(.19,.71,lit));
    float window=mix(pane,.19,smoothstep(.31,.93,max(width.x,width.y)));
    float crown=1.-smoothstep(.009,.026,abs(st.y-.96));
    vec3 lamp=mix(vec3(.19,.75,1.),mix(sun,vec3(1.,.32,.56),.5+grain.x),smoothstep(.16,.79,fract(133.*normal.y)));
    rock=.69*mix(rock,base,.27)+lamp*(window+crown*.84);
  }else{
    float grit=texture(weatherField,st*vec2(5.,2.7)+grain*.34).r-.5;
    rock*=1.+.66*grit+.36*grain.y;
    if(circuit==1)rock+=vec3(.032,.038,.022)*sin(77.*(st.y+.084*grain.y+.026*grit));
    if(circuit==3)rock+=vec3(.67,.51,.6)*smoothstep(.61,.95,st.y+grit*.42);
    if(circuit==4)rock+=art*art*.55*(.86+.14*sin(clock*.037+grain.y*8.));
  }
  return mix(rock,haze,.067+.18*(1.-smoothstep(.0,.31,st.y)));
}
// @endglsl
`
