import { smooth, fromSeed, mod, sides } from './math.js'
import { amount, blizzard, fire, fog, frost, rain, sandstorm, weatherLine, weatherTypes } from './weather.js'
import { roadHalfWidth } from './track.js'

// A small periodic field for cloud banks, fine spray and turbulent flames.
// Red and green carry independent scales. Blue stores the distance to the
// nearest raindrop and alpha carries a stable phase per drop.
export function atmosphereField(n=256) {
  const rand=fromSeed(0x8ee991)
  const pixels=new Uint8Array(n*n*4)
  const values=Float32Array.from({length:n*n},rand)
  const noise=(x,y,w)=>{
    const i=Math.floor(x),j=Math.floor(y),u=smooth(x-i),v=smooth(y-j)
    const a=(j%w)*n, b=((j+1)%w)*n
    const l=i%w,r=(i+1)%w
    return (values[a+l]*(1-u)+values[a+r]*u)*(1-v)+(values[b+l]*(1-u)+values[b+r]*u)*v
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let f=0,g=0
    for(let w=4,k=.47;w<=128;w*=2,k*=.57){
      f+=k*noise(x*w/n,y*w/n,w)
      g+=k*noise((y+n/2)*w/n,x*w/n,w)
    }
    const o=(y*n+x)*4
    pixels[o]=Math.min(255,238*f)
    pixels[o+1]=Math.min(255,238*g)
    const u=x*8/n,v=y*8/n
    const j=(Math.floor(u)*8+Math.floor(v))*3
    pixels[o+2]=Math.min(255,Math.hypot(u%1-.29-.42*values[j],v%1-.29-.42*values[j+1])*535)
    pixels[o+3]=values[j+2]*255
  }
  return {pixels,width:n,height:n}
}

// A front is evaluated in world coordinates. Snow, dust and spray move
// past the camera, including when the kart stops or the shot cuts away.
export function weatherScene({billboard,quad,distance}, world,w,p,t,f,lightning = flash(f,t)) {
  const {type,start,end,phase,side}=f
  const {at,compact,orbit,cos=1}=world
  const behind = orbit ? world.behind : 0
  const hot=type===fire,wet=type===rain,dry=type===sandstorm
  const cold=type===blizzard||type===frost
  const color=weatherTypes[type].haze
  const storm=amount(f,p.d)
  if (storm>0 && (type===fog || wet || cold)) {
    // Beams originate at the moving headlamps. Project both pools onto
    // the road in short sections so the light wraps over the crest.
    for(const r of w.players){
      if(r.d<p.d-Math.min(52,behind || 1) || r.d>p.d+31 || r.jump || r.finish || r.route || r.rescue)continue
      for(const side of sides){
        const fan=(z,u)=>at(r.d+z,r.x*roadHalfWidth+side*.93+r.steer*z*.18+u*(.7+.215*z),.066)
        for(let z=1;z<=19;z+=3){
          distance(0)
          quad(fan(z,-1),fan(z,1),fan(z+3,1),fan(z+3,-1),0xfff1ac,-19,[0,(z-1)/21,1,(z+2)/21],storm*.61)
        }
      }
    }
  }
  const origin=start+phase%36+57
  for(let z=origin,i=0;z<end-22;z+=96+phase%29,i++){
    const sign=side*(i%2?-1:1)
    const gap=z-p.d
    if(gap < -(behind || 20) || gap>168 || !distance(gap,168))continue
    const fade = smooth((gap * cos + 20) / 22)
    if (!fade) continue
    if(dry||wet||hot)tornado({billboard,quad},at,t,z,sign,type,fade,compact)
    if(cold||type===fog)curtain({billboard,quad},at,t,z,sign,type,fade)
  }
  const bolt=wet && lightning>.028
  if(bolt && (!orbit || world.ahead > 102)){
    const z=p.d+102
    const n=mod(Math.floor((t+phase)/207),3)
    const pt=(i,v)=>at(z, (n-1)*31+Math.sin(i*24.9)*7+Math.sin(32*i)*3+v, 2+i*2.2)
    distance(0)
    for(let i=0;i<21;i++){
      quad(pt(i,0),pt(i,.4),pt(i+1,.49),pt(i+1,0),0xe1faff,-1,undefined,.8)
      billboard(pt(i,0),11,8,undefined,0x87d9ff,.57,-9)
    }
  }

  // Reflector lamps trace the bend through the mist.
  for(let d=Math.max(Math.ceil((start-6)/9),Math.ceil((p.d-Math.min(119,behind || 3))/9))*9;d<Math.min(end,p.d+120);d+=9) {
    if(!distance(d-p.d,119))continue
    const k=amount(f,d)
    for(const s of sides){
      const light=at(d,s*9.19,1)
      billboard(light,.27,.21,undefined,0xfff5b0,.96*k,-4)
      billboard(light,3.5,2.4,undefined,cold?0xff9f41:0xffdf76,.85*k,-9)
      if(hot) {
        const flame=at(d, s*10.56,2.3)
        billboard(flame,7.8,7.5,undefined,color,k,-18)
        billboard(flame,11,12,undefined,0xff5715,.84*k,-9)
      }
    }
    if(hot || type===frost) {
      const line=weatherLine(f,d)
      for(let j=0;j<4;j++){
        const h=mod(t*.019+j*.41+d*.28,1)
        const pos=at(d+j*1.8, (line+.13+.1*Math.sin(29*j+d))*side*roadHalfWidth,.28+h*(hot?1.7:.62))
        billboard(pos,.088,.42,undefined,hot?0xffea53:0xbffaff,k*(1-h),-4,.5*side)
        billboard(pos,1.6,1.6,undefined,hot?0xff840f:0x75dfff,.88*k*(1-h),-9)
      }
    }
  }
  // Keep the existing particle budget. Slide its window around the
  // kart as the view turns, preserving the phase of each snowflake.
  const range=52
  const tail=6+20*(1-cos)
  const count=(compact?120:wet||type===blizzard?560:224)
  for(let j=0;j<count;j++) {
    if(type===fog && j>=44)break
    const a=mod(j*.61803398875+phase,1)
    const b=mod(j*.323868172+phase,1)
    const z=p.d-tail+mod(j*18.8724+tail-p.d, range)
    if(z<start || z>end || !distance(z-p.d,range-6))continue
    const fall=wet?.42:hot?-.109:dry?.018:.054
    const y=mod(22.71*j-t*fall*(.73+a*.54),11)
    const u=mod(21.937*j+side*t*(dry?.35:hot?.041:.078)+Math.sin(.06*t+17*j)*.38,30)-15
    const q=at(z,u,y)
    if(q[2]<.81 || Math.abs(q[0])>q[2]*world.sideLimit+1)continue
    const fade=amount(f,z)*smooth(q[2]/3)*smooth((11-y)*.44)*smooth((15-Math.abs(u))*.43)
    const r=.039+.087*b
    if (wet){
      const near=(.4+a*.7)
      const theta=side*.23*cos
      billboard(q,.037,near,undefined,0xe5fbff,.76*fade,-4,theta)
    } else if(hot){
      billboard(q,r*.89,r*2.6,undefined,j%2?0xffe99b:0xff894a,fade,-4,-side*.28)
      if(j%4===0) billboard(q,.9,.9,undefined,0xff4719,.83*fade,-9)
    } else if(dry) {
      billboard(q,r*3.21,r*.59,undefined,j%2?0xffdb93:0x8d4937,fade*.56,-4,Math.sin(.04*t+j)*.23)
    } else{
      billboard(q,r,r*1.2,undefined,0xf8ffff,.94*fade,-4,side*.46)
    }
  }
  // Low clouds slide across the ground. Keep the near field readable.
  const bankStart=p.d-60.5*(1-cos)
  for(let i=0;i<(compact?10:23);i++){
    const z=bankStart+mod(i*37.424-bankStart,121)
    if(z<start || z>end || !distance(z-p.d,119))continue
    const a=amount(f,z)*smooth(Math.abs(z-p.d)/15)
    const u=mod(i*27.73+t*side*(dry?.19:.046),65)-32.5
    const r=(dry||type===fog?21:14)+8*Math.sin(i*19)
    const high=1+2*Math.cos(i*5.2)
    const h=(dry||type===fog?10:4)+Math.cos(i*73)*2
    billboard(at(z,u,high),r*1.43,h,undefined,color,a*(dry?.71:type===fog?.47:.36),-17,.08*Math.cos(i))
  }
  if(!storm)return
  for(const r of w.players) {
    if(r.jump || r.v<15 || r.d<p.d-Math.min(46,behind || 2) || r.d>p.d+46 || r.finish || !distance(r.d-p.d,50))continue
    const fade=Math.min(1,r.v/48)*amount(f,r.d)
    for(const s of sides){
      for(let i=0;i<9;i++){
        const age=mod(i*.1651+t*.048+r.id*.175,1)
        const pos=at(r.d-1.1-age*4.3, r.x*roadHalfWidth+s*(1.26+age*.8),.08+age*(1.29+.43*Math.cos(4*i)))
        const rad=.23+1.19*age
        billboard(pos,rad*1.9,rad*1.25,undefined,wet||cold?0xe7f8ff:color,fade*.55*(1-age),-17,-s*.47)
      }
    }
  }
}
// Spiral material coordinates wrap a flared three-dimensional funnel.
// The centreline bends with the wind, leaving the actual track open.
function tornado({billboard,quad},at,t,z,s,type,fade,compact){
  const hot=type===fire, dry=type===sandstorm
  const sweep=t*.022+z
  const count=compact?14:25
  const rows=compact?12:19
  const span=hot?16:dry?38:30
  const ground=at(z,s*(hot?12.3:17.8),-.7)
  const point=(u,h,r)=>{
    const a=u*6.28318
    const amp=hot?2.8:6.2
    const lean=Math.sin(4*h+sweep)*amp*h-s*h*h*(hot?14:17)
    return [ground[0]+lean+Math.sin(a)*r,ground[1]+h*span,ground[2]+Math.cos(a)*r+Math.sin(5*h+sweep*.48)*h*4]
  }
  const radius=h=> (hot?1.3:2.19)+Math.pow(h,2.1)*(hot?3.5:15.4)+Math.pow(1-h,9)*3.6
  let prev
  for(let j=0;j<=rows;j++){
    const h=j/rows
    const row=[]
    for(let i=0;i<=count;i++){
      const u=i/count
      const r=radius(h)*(1+.063*Math.cos(sweep+u*Math.PI*6+j*.72))
      row.push(point(u,h,r))
      if(i && j)quad(prev[i-1],prev[i],row[i],row[i-1],0xffffff,-21,[(i-1)/count,(j-1)/rows,u,h],fade)
    }
    prev=row
  }
  const hue=hot?0xff5a14:dry?0xf7be69:0xbeefff
  for(let j=0;j<(compact?26:89);j++){
    const h=mod(.017*j+t*(hot?.012:.005),1)
    const r=radius(h)+.9+3.5*Math.sin(j*1.1)**2
    const a=j*.41+h*.43+t*(.003+.001*Math.cos(j))
    const k=fade*Math.sin(h*Math.PI)
    const q=point(a,h,r)
    const scale=1+2.51*Math.sin(j*.82)**2
    if(!(j%3))billboard(q,scale*4.3,scale*1.2,undefined,hue,k*.68,-17,s*.44)
    else{
      const left=point(a-.068,h-.025,r)
      const edge=q=>[q[0],q[1]+(hot?.15:.08),q[2]]
      quad(q,edge(q),edge(left),left,hot?0xffea71:hue,-1,undefined,k*.56)
    }
  }
  if(hot){
    for(let j=0;j<25;j++){
      const h=j/24
      const pos=at(z+7*h,s*12*(1-2*h),.41+Math.sin(h*Math.PI)*(13+1.6*Math.sin(sweep+h*4)))
      const size=4.4+Math.cos(h*38+t*.083)*1.32
      billboard(pos,size,size*1.8,undefined,hue,fade,-18,s*(.5-h))
      if(j%3===0)billboard(pos,size*2,size*1.6,undefined,hue,fade*.72,-9)
    }
  }
}

// The polar lights and sunlit mist have two separate moving folds and
// thin luminous filaments. The lights fade towards the base of the folds.
function curtain({billboard,quad},at,t,z,s,type,fade){
  const forest=type===fog
  const hue=forest?0xffce6d:type===frost?0x38e8ff:0x35ffce
  for(let j=0;j<2;j++){
    const offset=z*2.3+t*.019+j*1.57
    const pos=(a,h)=>at(z+Math.cos(a*6+offset*.53)*10+j*17, (a-.5)*88*s-5*h, 13+16*h+j*4.7+Math.sin(8*a+offset)*3.3)
    let a=pos(0,0),b=pos(0,1)
    for(let k=1;k<=46;k++){
      const u=k/46
      const d=pos(u,0),c=pos(u,1)
      quad(a,d,c,b,hue,-22,[(k-1)/46,0,u,1],fade)
      a=d;b=c
    }
  }
  for(let k=0;k<56;k++){
    const f=mod(t*.0041+k*.63,1)
    const x=s*(11+Math.cos(61*k+f*1.9)*4)
    const q=at(z+19*Math.sin(k*2.9),x,1+f*(8+k%4))
    const glow=fade*Math.sin(f*Math.PI)
    billboard(q,.24,.24,undefined,0xfffedc,glow,-4)
    billboard(q,2.71,2.71,undefined,hue,glow,-9)
  }
}

export const weatherShader = `
// @glsl
uniform sampler2D weatherField;
uniform sampler2D tempest;
uniform vec4 front; // signed type, reached strength, opacity ahead and electrical light
uniform vec4 band; // start, end, power and phase
uniform vec3 mistColor;
float cyclone(){return abs(front.x);}
float localWeather(float d){
  return band.z*smoothstep(0.,1.,min((d-band.x)/84.,(band.y-d)/88.));
}
vec3 airLight(vec2 ray){
  float y=smoothstep(-.32,.85,ray.y);
  vec3 rim=vec3(.94,.94,1.);
  if(cyclone()==6.)rim=vec3(.78,.49,.51);
  if(cyclone()==2.)rim=vec3(.99,.79,.69);
  return rim*mistColor*(1.01-.28*y)+.054*sun*exp(-2.7*sq(ray.x-lightDir.x));
}
vec3 stormSky(vec2 p) {
  float type=cyclone();
  float s=sign(front.x)*clock*.00019;
  vec2 sampleAt=vec2(mirror(p.x+1.-s+.012*sin(band.w)),clamp((p.y-.12)*1.04,.019,.959));
  return texture(tempest,vec2(sampleAt.x,(type-1.+sampleAt.y)/6.)).rgb;
}
// @endglsl
`
export const stormBackdrop = `
// @glsl
vec3 cloudBank(vec3 sky,vec2 p){
  if(front.z<=.0)return sky;
  vec2 wind=vec2(sign(front.x)*clock*.0019,-clock*.00039);
  vec2 q=p*vec2(1.32,1.51);
  vec2 n=texture(weatherField,q-wind).rg;
  float rough=texture(weatherField,q*2.35-wind*.62+n*.29).g;
  float k=n.r*.56+n.g*.27+rough*.32;
  float lit=smoothstep(.27,.77,k);
  vec3 cloud=mistColor*(.36+.68*lit);
  if(cyclone()==6.)cloud*=vec3(.83,.51,.61);
  cloud+=vec3(.9,.77,.69)*pow(k,5.)*.28+front.w;
  float cover=smoothstep(.0,.72,k+.34*front.y);
  vec2 ray=view.xy/view.z;
  float lid=1.-smoothstep(-.06,.28,ray.y);
  vec3 vortex=stormSky(p);
  vec3 wash=mix(vortex,cloud,cover*.22)+front.w*vec3(.63,.87,1.);
  return mix(sky,mix(wash,airLight(ray)+vec3(front.w),lid*.9),smoothstep(.02,.85,front.z));
}
// @endglsl
`
export const weatherLayers = `
// @glsl
vec4 funnel(vec2 p,float alpha){
  float k=cyclone();
  bool hot=k==6.;
  float t=clock*.0035;
  vec2 q=vec2(p.x-p.y*.56-t*1.25,p.y*1.38-t);
  vec2 n=texture(weatherField,q).rg;
  float ridge=texture(weatherField,vec2(2.,3.7)*q+n*.37).r;
  float streak=texture(weatherField,q*vec2(2.,13.)+n*.71).r;
  float dust=n.r*.39+n.g*.14+ridge*.37+streak*.29;
  float rim=.5+.5*sin(p.x*6.283185);
  vec3 base=k==2.?vec3(.31,.11,.054):vec3(.059,.126,.24);
  vec3 lit=k==2.?vec3(1.,.72,.39):vec3(.8,.98,1.);
  vec3 c=mix(base,lit,smoothstep(.28,1.01,dust)*(.39+.61*rim));
  if(hot)c=mix(vec3(.87,.078,.013),vec3(1.,.96,.33),smoothstep(.34,.91,dust));
  float fade=smoothstep(.0,.22,1.-p.y)*smoothstep(0.,.093,p.y+.06);
  return vec4(c,alpha*fade*smoothstep(.11,.59,dust));
}
vec4 ribbon(vec2 p,vec4 col){
  float t=clock*.00083;
  float n=texture(weatherField,vec2(p.x*3.-t,p.y*.16+t)).g;
  float filaments=texture(weatherField,vec2(p.x*27.-t,p.y*.12)).r;
  float h=abs(p.y-.2-.104*n);
  float glow=exp(-h*(3.57+filaments*1.9))+.27*exp(-h*23.);
  vec3 top=cyclone()==3.?vec3(1.,.91,.64):vec3(.48,.32,.98);
  return vec4(mix(col.rgb,top,smoothstep(.2,.7,p.y)),col.a*glow*(.19+.82*n+.48*filaments)*smoothstep(.0,.16,p.y)*smoothstep(.0,.21,min(p.x,1.-p.x)));
}
vec4 vapor(vec4 c,vec2 p,bool flame){
  vec2 v=2.*p-1.;
  float t=clock*.0039;
  vec2 drift=vec2(sign(front.x)*t*.45,t);
  vec2 k=texture(weatherField,p*.78+drift).rg;
  float noise=texture(weatherField,p*vec2(1.2,1.43)+k*.45+drift*.84).r;
  if(flame){
    float h=1.-p.y;
    float x=v.x+(k.r-.5)*1.1*h;
    float plume=(1.-x*x)*p.y+noise*.72+k.g*.28;
    vec3 col=mix(vec3(1.,.19,.02),vec3(1.,.92,.21),smoothstep(1.,1.53,plume));
    c.rgb=mix(col,vec3(1.,.98,.83),smoothstep(1.32,1.65,plume));
    c.a*=smoothstep(.81,1.16,plume)*smoothstep(.03,.37,1.-abs(v.x))*smoothstep(.02,.11,h);
  }else{
    c.a*=smoothstep(.05,.89,1.-dot(v,v))*smoothstep(.19,.75,noise*.63+k.g*.37);
    c.rgb*=.75+.46*k.g;
  }
  return c;
}
// @endglsl
`
export const roadWeather=`
// @glsl
    {
      float a=film;
      vec4 grain=texture(weatherField,uv*vec2(.182,.093));
      if(kind==1.){
        // The aggregate darkens first. Pools then hold a sharper image
        // at grazing angles, broken by the expanding rings of raindrops.
        float pool=smoothstep(.32,.84,a*grain.r+grain.g*.51);
        vec2 ripple=texture(weatherField,uv*.185).ba;
        float time=fract(.049*clock+ripple.y);
        float ring=(1.-time)*exp(-72.*sq(ripple.x-time));
        vec3 cold=reflected((grain.r-.5)*(.054-.038*pool)+.072*ring,sky);
        road*=1.-.24*a;
        road=mix(road,cold*vec3(.81,.92,1.),a*(.052+pool*(.24+.45*grazing)));
        road+=ring*(.046+.11*pool)*a;
      }else if(kind==2.||kind==4.){
        float dust=texture(weatherField,uv*vec2(.034,.164)-vec2(sign(front.x)*clock*.0071,.0)).g;
        float cover=smoothstep(.37,.89,dust+grain.r*.24);
        vec3 powder=kind==2. ? vec3(.94,.64,.36) : vec3(.82,.91,1.);
        road=mix(road,powder*(.66+grain.r*.44),a*cover*(.54+.26*smoothstep(1.,8.,x)));
      }else{
        float line=.4+.19*sin(d*.046+band.w)+.085*sin(d*.092+band.w);
        float lane=coursePos.x*sign(front.x)-line*7.52;
        if(kind==5.){
          float edge=smoothstep(-.18,.38,lane+grain.r-.46);
          vec3 ice=mix(vec3(.04,.49,.76),reflected(.052*grain.r,sky),.58);
          float facet=smoothstep(.49,.9,grain.g+.25*grain.r);
          road=mix(road,ice+facet*.33,smoothstep(.016,.31,a)*edge);
          road+=vec3(.55,.92,1.)*exp(-6.*abs(lane+grain.r-.46))*a;
        }else if(kind==6.){
          float lineGlow=exp(-.96*abs(lane));
          float hot=smoothstep(-.14,.22,lane+.27*grain.g);
          float stream=pow(texture(weatherField,uv*vec2(.25,.037)+vec2(.0,clock*.006)).r,2.);
          float waves=.66+.34*sin(d*.49-clock*.19);
          road+=vec3(1.,.24,.019)*a*(hot*(stream+.31)*waves+lineGlow*.92+smoothstep(6.,8.,x)*.43);
        }
      }
    }
// @endglsl
`
export const airWeather=`
// @glsl
  if(front.z>0.){
    float kind=cyclone();
    float k=front.y;
    float bank=front.z*smoothstep(8.,72.,z);
    float scale=kind==3.?.00131:kind==2.?.00099:kind==4.?.00086:.00046;
    float curtain=1.-exp(-scale*sq(max(0.,z-6.)));
    vec3 tone=kind==6.?vec3(1.06,.66,.59):kind==2.?vec3(1.04,.88,.73):
        kind==1.?vec3(.71,.8,.93):vec3(.84,.92,1.02);
    vec3 mist=airLight(view.xy/max(.3,view.z));
    float fogAmount=curtain*(k*.57+bank*.41);
    if(m==-9 || m==-8 || m==-4 || m==-21 || m==-22)fogAmount*=.36;
    c.rgb*=mix(vec3(1.),tone,k);
    c.rgb=mix(c.rgb,mist,min(.965,fogAmount));
    c.rgb+=front.w*vec3(.68,.83,1.)*(.24+.76*curtain);
    if (z>53. && m!=-21 && m!=-22) {
      vec3 distant=mix(c.rgb,mist,smoothstep(53.,112.,z)*front.z);
      c.rgb=mix(c.rgb,distant, .78);
    }
  }
// @endglsl
`
export function flash(front,t) {
  if(front?.type!==rain)return 0
  const k=mod(t+front.phase,207)
  return k<16 ? Math.sin(k*Math.PI/16)**2*.24 : 0
}
