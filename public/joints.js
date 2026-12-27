import {gripSpan,wheelHub,wheelNormal,glove,palmAxis,wristPitch,wristReach} from './mittens.js'
import {bones} from './sculpt.js'
import {eyeCenter,eyeSquash,eyeTilt} from './eyes.js'
import { clamp, cross, dot, smooth, sides } from './math.js'

const magnitude=v=>Math.hypot(v[0],v[1],v[2])
const unit=(a)=>times(a,1/(magnitude(a)||1))
const times=(v,t)=>[v[0]*t,v[1]*t,v[2]*t]
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const blend=(a,b,t)=>add(a,times(sub(b,a),t))
const shift=([x,y,z])=>[1,0,0,0,0,1,0,0,0,0,1,0,x,y,z,1]
const scale=(x,y,z)=>[x,0,0,0,0,y,0,0,0,0,z,0,0,0,0,1]
const turn=(axis,angle)=>{
  const x=axis[0],y=axis[1],z=axis[2]
  const c=Math.cos(angle),s=Math.sin(angle),v=1-c
  return [c+x*x*v,y*x*v+z*s,z*x*v-y*s,0,
    x*y*v-z*s,c+y*y*v,z*y*v+x*s,0,x*z*v+y*s,y*z*v-x*s,c+z*z*v,0,0,0,0,1]
}
const xAxis=[1,0,0], yAxis=[0,1,0], zAxis=[0,0,1]
const X=a=>turn(xAxis,a)
const Y=a=>turn(yAxis,a)
const Z=a=>turn(zAxis,a)

export function transform(m,v) {
  const x=v[0],y=v[1],z=v[2]
  return [m[0]*x+m[4]*y+m[8]*z+m[12],m[1]*x+m[5]*y+m[9]*z+m[13],m[2]*x+m[6]*y+m[10]*z+m[14]]
}
// Affine matrices in column order, ready for direct upload.
function writeProduct(a,b,out,offset){
  for(let i=0;i<16;i+=4) {
    const x=b[i],y=b[i+1],z=b[i+2],w=b[i+3]
    out[offset+i]=a[0]*x+a[4]*y+a[8]*z+w*a[12]
    out[offset+i+1]=a[1]*x+a[5]*y+a[9]*z+w*a[13]
    out[offset+i+2]=a[2]*x+a[6]*y+a[10]*z+w*a[14]
    out[offset+i+3]=w
  }
  return out
}
// Each column of the right matrix is read before it is written.
// Local transforms are consumed once. Copy a shared right operand.
const prepend=(a,b)=>writeProduct(a,b,b,0)
const chain=(...ms)=>ms.reduce(prepend)
// A local transform around a joint changes the translation column only.
function place(a,b,m){
  for(let i=0;i<3;i++)m[12+i]=-a[0]*m[i]-a[1]*m[i+4]-a[2]*m[i+8]+(m[12+i]+b[i])
  return m
}
const pivot=(a,...ms)=>place(a,a,ms.reduce(prepend))

// Map both ends of a sleeve, stretching only along its own seam if a
// very sharp steering angle takes the grip beyond a straight elbow.
function segment(a,b){
  const rest=sub(b,a),length=magnitude(rest),f=times(rest,1/length)
  return (p,q,width=1)=>{
    const span=sub(q,p),reach=magnitude(span),t=times(span,1/(reach||1))
    const n=cross(f,t),normal=magnitude(n)
    const m=turn(times(n,1/(normal||1)),Math.atan2(normal,dot(f,t)))
    const k=reach/length-width
    for(let i=0;i<3;i++)for(let j=0;j<3;j++)m[i*4+j]=width*m[i*4+j]+k*f[i]*t[j]
    return place(a,p,m)
  }
}
const neck=[0,-.68,0]
const fingerAxis=[0,palmAxis[2],-palmAxis[1]]
const cuff=prepend(X(wristPitch),scale(glove,glove,glove))
// Resolve each side once in palette order, alongside the fixed anchors
// of its joints. Only the moving end of a limb changes between frames.
const skeleton={}, paired={L:{},R:{}}
for(const [i,name] of bones.entries()){
  const side=paired[name.at(-1)]
  if(side)side[name.slice(0,-1)]=i
  else skeleton[name]=i
}
const limbs=sides.map(s=>{
  const shoulder=[s*.50,-.948,-.03],joint=[s*.60,-1.31,.05],wrist=[s*.60,-1.616,.26]
  const grip=add([s*gripSpan,wheelHub[1],wheelHub[2]],times(wheelNormal,wristReach))
  const hip=[s*.249,-1.54,-.04], sole=[s*.25,-2.06,0], ankle=[s*.307,-2.06,0]
  // Legs stay planted against the pedals through every race pose.
  const leg=pivot(hip,X(-1.27),Y(.08*s))
  return {
    s, side:s<0?paired.L:paired.R, shoulder, wrist, grip, upper:segment(shoulder,joint), fore:segment(joint,wrist),
    eye:prepend(Y(s*eyeTilt),scale(1,1,eyeSquash)), gaze:Y(-s*eyeTilt),
    hip, ankle, standing:segment(hip,sole), foot:place(sole,ankle,Y(.18*s)),
    leg, boot:prepend(leg,pivot(sole,X(.82))),
  }
})

function arm(r,limb,pose,wave,glovePose,stage) {
  const {s,side,shoulder,wrist,upper,fore}=limb
  const body=r[skeleton.body]
  const {lift=0,sign=1,hand}=pose
  const amount=!pose.cup&&(sign===s||pose.both)?lift:0
  // The clavicle rolls forward to keep the outside arm within reach
  // while the torso twists to follow a passing rival.
  const reachTurn=stage?0:clamp(s*(pose.shoulder||0)-.12,0,.65)*(1-amount)
  const anchor=transform(body,reachTurn?
    [s*.50*Math.cos(reachTurn),-.948,-.03+.411*Math.sin(reachTurn)]:shoulder)
  let goal,tilt
  if(pose.cup) {
    const {grip,wrist}=pose.cup
    goal=transform(r[skeleton.trophy],[s*grip[0],grip[1],grip[2]])
    tilt=prepend(r[skeleton.trophy],X(wrist))
  }else if(stage) {
    const relax=[s*(.718+.045*wave),-1.535+.05*wave,.20]
    goal=transform(body,blend(relax,[s*.48,-1.34,.222],s!==sign&&!pose.both?(pose.rock??0):0))
    tilt=chain(body,Z(s*.24),X(-.48))
  }else {
    // The wrist and the grip are on the same rotating wheel. Aim the
    // curled fingers along its rim, including when the shoulders lean.
    goal=transform(r[skeleton.wheel],limb.grip)
    tilt=glovePose.slice()
  }
  const peace=hand==='peace',hello=hand==='wave',thumb=hand==='thumb'
  const fan=hand==='fan',bow=hand==='bow',fin=hand==='fin',spring=hand==='spring'
  if(amount>0){
    const punch=hand==='punch', sweep=hand==='sweep',salute=hand==='salute'
    const sway=peace?.18*wave:hello?1.35*wave:wave
    const target=fan?[s*(1.104+.079*wave),-.628+.118*s*wave,.414]:
      bow?[s*.644,-.878+.058*wave,.534]:
      fin?[s*1.117,-.688-.098*wave,.318]:
      spring?[s*(.903+.063*s*wave),-.352-.081*s*wave,.288]:
      peace||hello?[s*(1.172+.038*sway),-.571+.058*sway,.254]:
      thumb?[s*1.092,-.588+.025*wave,.343]:
      salute?[s*.82,-.49,.59]:
      sweep?[s*1.221,-.89-.11*wave,.14]:
      [s*(punch?.957:1.047+.091*sway),punch?-.313:-.48+.074*sway,.285+.081*sway]
    // Move clear of cheek and visor in the middle of the gesture.
    goal=blend(goal,transform(body,target),amount)
    const arc=4*amount*(1-amount)
    goal[0]+=s*.206*arc
    goal[2]+=.133*arc
    if(fan||bow){
      // Open fan palms in counterphase. Érable folds one back over
      // the chest and rolls it outward while returning from the bow.
      const angle=(fan?.52+s*.41*wave:-.93+.11*wave)*amount
      tilt=chain(tilt,X((stage?-2.01:-2.31)*amount),turn(palmAxis,s*1.46*amount),X(angle))
    }else if(fin){
      tilt=chain(tilt,X(-1.76*amount),Z(-s*(1.12+.24*wave)*amount),Y(.38*s*amount))
    }else if(spring){
      tilt=chain(tilt,X(-1.94*amount),Z(-s*(.166+.107*s*wave)*amount))
    }else if(peace||hello){
      // Roll the palm towards the camera. The wave rocks from the wrist,
      // while the peace sign holds its two fingers steady.
      const upright=(stage?-2.03:-2.33)*amount
      const rock=(.37+(hello?.43:.05)*wave)*amount
      tilt=chain(tilt,X(upright),turn(palmAxis,s*1.51*amount),X(rock))
    }else if(thumb){
      tilt=chain(tilt,X((stage?-.486:-.785)*amount),Z(-s*.295*amount),Y(s*.22*amount))
    }else tilt=chain(tilt,X(-1.85*amount),Z(-s*amount*(sweep?1.36:.35+.31*wave)))
  }
  if(stage&&!pose.cup){
    const reach=sub(goal,anchor)
    goal=add(anchor,times(reach,Math.min(1,.79/magnitude(reach))))
  }
  const line=sub(goal,anchor)
  let d=Math.max(1e-6,magnitude(line))
  const dir=times(line,1/d)
  // Let the shoulder follow a long reach. Only a released hand may
  // shorten its gesture, so a latched glove cannot slip off the wheel.
  if(!stage&&d>.71){
    const lead=Math.min(.105,(d-.71)*.66)
    for(let i=0;i<3;i++)anchor[i]+=lead*dir[i]
    d-=lead
    if(amount&&d>.794){
      const shorten=Math.min(1,amount*3)*(d-.794)
      for(let i=0;i<3;i++)goal[i]-=shorten*dir[i]
      d-=shorten
    }
  }
  const bias=stage?[s*(.55+.73*amount),-.88,-.32]:[s*.95,.154+1.5*Math.max(0,pose.duck||0),-.877]
  const normal=unit(sub(bias,times(dir,dot(bias,dir))))
  const a=.384,b=.374,along=d>a+b?d*a/(a+b):.5*(d+(a*a-b*b)/d)
  const reach=Math.sqrt(Math.max(0,a*a-along*along))
  const elbow=add(anchor,add(times(dir,along),times(normal,reach)))
  r[side.upper]=upper(anchor,elbow,stage?1:1.068)
  r[side.fore]=fore(elbow,goal,stage?1:1.105)
  const x=tilt[12],y=tilt[13],z=tilt[14]
  const paw=r[side.paw]=place(wrist,goal,tilt)
  // Only the orientation of the wrist belongs in this transform.
  paw[12]-=x;paw[13]-=y;paw[14]-=z
  r[side.index]=r[side.middle]=paw
  if(!amount)return
  const open=peace||hello||hand==='salute'||fan||bow||fin
  if(!open&&!thumb&&!spring&&hand!=='paw')return
  const spread=peace?.415:hello?.034:fin?.011:fan?.18:bow?.063:.23
  const bend=turn(fingerAxis,s*(hello||peace||fan||bow?1.71:1.95)*amount)
  // With the fist turned sideways the top knuckle hinges up. The other
  // gestures unfold along the grip and then spread across the palm.
  const index=[s*.658,-1.721,.432]
  r[side.index]=prepend(paw,thumb||spring?
    pivot(index,turn(palmAxis,-s*1.61*amount)):pivot(index,X(-spread*amount),bend.slice()))
  if(open)r[side.middle]=prepend(paw,pivot([s*.658,-1.767,.364],X(spread*amount),bend))
}

export const rate=[.081,.103,.066,.088,.076,.106,.128,.056,.097,.063,.086,.117]
export const signatures = ['peace','wave','wave','paw','punch','thumb','sweep','salute','fan','bow','fin','spring']
const limbMotion=[.86,1.47,.63,1.08,.91,.79,1.21,.67,1.33,.73,1.02,1.28]
// The same two joints carry ears, frills, fins or padded ear cups.
export function earCenter(skin,s) {
  if(skin===8)return [s*.69,.14,-.058]
  if(skin===10)return [s*.71,-.05,-.12]
  if(skin===11)return [s*.82,.05,-.132]
  return [s*.545,.525,-.028]
}
const heartbeat=(t,period)=>1-smooth(Math.abs((t%period+period)%period-period/2)/4.45)

// Local expressive pose, sampled with the race clock in both viewports
// and in replays. The caller supplies the rigid frame of the moving kart.
export function joints(base,p,t,pose,stage=false,out=new Float32Array(16*bones.length)) {
  const {skin,id=0}=p
  const {focus=0,shoulder=0,duck=0,tilt=0,flutter=0,lift=0,ride=0}=pose
  const steer=p.steer||0
  const phase=t*rate[skin]+id*2.4+skin*.5
  const flutterAmp=limbMotion[skin]
  const wave=Math.sin(phase*1.48)*flutterAmp
  // Studio badges use the first pose with open eyes. A racing driver
  // can already be blinking when the countdown reaches zero.
  const blink=stage&&t===0?0:Math.max(heartbeat(t+id*23,137+skin*7),heartbeat(t+86+skin*37,233+skin*3))
  const r=Array(bones.length)
  const seat=stage?shift(pose.hip??[0,0,0]):shift([0,-.19*duck,.13*duck+.033])
  const roll=tilt*.68
  const turnBody=clamp(shoulder,-.77,.77)
  const body=r[skeleton.body]=prepend(seat,pivot([0,-1.495,0],Z(-roll),X(.24*duck),Y(turnBody)))
  const head=r[skeleton.head]=prepend(body,pivot(neck,Z(roll-tilt),Y(focus-turnBody),X(.42*duck+.12*flutter)))
  const speed=clamp(ride,0,1)
  // Spring velocities keep the ears and crest moving after turn-in,
  // without any extra animation state when a replay seeks backwards.
  const lag=stage?0:clamp(.12*(p.rollRate||0),-.18,.18)
  const jolt=stage?0:clamp(.08*(p.heaveRate||0)-.12*(p.pitchRate||0),-.24,.24)
  // The scarf streams past the left bolster as the shoulders rotate.
  const wind=stage?steer*.42:1.02-turnBody+.13*steer+lag
  r[skeleton.scarf]=prepend(body,pivot([0,-.747,-.46],Y(wind+.13*wave),X((stage?-.42:.17+.37*speed-jolt)+.11*wave+flutter)))
  r[skeleton.crest]=prepend(head,pivot([0,.71,0],X(-.05*wave-.15*speed+jolt),Z(.28*flutter+lag)))
  const smile=stage?.10+lift*.11:.016+.14*lift+.08*Math.max(0,-duck)+(p.stun?.16:0)
  r[skeleton.jaw]=prepend(head,pivot([0,-.36,.59],X(smile)))
  r[skeleton.trophy]=body
  if(pose.cup){
    const [x,y,z]=pose.cup.angle
    r[skeleton.trophy]=chain(body,shift(pose.cup.center),Z(z),Y(y),X(x))
  }
  r[skeleton.wheel]=stage?scale(0,0,0):pivot(wheelHub,turn(wheelNormal,steer*.243))
  const glovePose=stage||pose.cup?null:prepend(r[skeleton.wheel],cuff.slice())
  const watch=pose.gazeX??clamp(steer*.075+focus*.073+Math.sin(phase*.59)*.016,-.176,.176)
  const look=pose.gazeY??clamp(-duck*.19+.016*wave,-.10,.10)
  for(const limb of limbs){
    const {s,side}=limb
    const twitch=flutter+Math.sin(phase*1.75+s)*.036+jolt+s*lag
    let splay=-s*(.045*lift+.075*twitch)-.37*tilt
    let fold=clamp((twitch-.12*speed)*flutterAmp,-.34,.28)
    if(skin===8)splay+=.13*wave+s*.15*lift
    if(skin===9)splay-=s*.21*duck
    if(skin===10)splay+=.26*steer-.19*s*duck
    if(skin===11){splay*=.41;fold*=.38}
    r[side.ear]=prepend(head,pivot(earCenter(skin,s),Z(splay),X(fold)))
    const center=eyeCenter(skin,s)
    const lid=Math.max(blink,pose.squint||0,s<0?pose.wink||0:0)
    // Draw the cornea back into the socket on a full blink, uncovering
    // the curved lash on the lid and hiding the iris catchlights.
    const close=skin>=8?smooth((lid-.52)/.41):0
    const aperture=lid===0?null:close?
      pivot(center,Y(s*eyeTilt),scale(skin===11?1-.86*close:1,1-.974*lid,1-.93*close),limb.gaze.slice()):
      pivot(center,scale(1,1-.974*lid,1))
    const eye=r[side.eye]=aperture?prepend(head,aperture):head
    r[side.iris]=prepend(eye,pivot(center,limb.eye,Y(watch),X(-look),scale(1,1,1/eyeSquash),limb.gaze.slice()))
    const brow=skin===11?[s*.449,.665,.52]:[s*.34,.257,.724]
    r[side.brow]=chain(head,pivot(brow,Z(s*(.105*duck-.107*lift))),shift([0,.025*lift-.014*lid+.006*s*wave,0]))
    arm(r,limb,pose,wave,glovePose,stage)
    const {hip,ankle,standing,foot,leg,boot}=limb
    r[side.leg]=stage?standing(transform(body,hip),ankle):leg
    r[side.boot]=stage?foot:boot
  }
  for(let i=0;i<bones.length;i++)writeProduct(base,r[i],out,i*16)
  return out
}

// Driver and shell share the sprung axes, each sampled at its own
// origin and scale. Write the basis without three temporary vectors.
function localFrame(body,y,z,scale) {
  const o=body(0,y,z),x=body(scale,y,z),h=body(0,y+scale,z),d=body(0,y,z+scale)
  return [x[0]-o[0],x[1]-o[1],x[2]-o[2],0,h[0]-o[0],h[1]-o[1],h[2]-o[2],0,
    d[0]-o[0],d[1]-o[1],d[2]-o[2],0,o[0],o[1],o[2],1]
}
export const bodyFrame=body=>localFrame(body,0,0,1)
export const seatFrame=(body,scale=.943)=>localFrame(body,2.065,.146,scale)
export function studioFrame(yaw,y=0,d=6,pitch=0) {
  return chain(shift([0,y,d]),scale(1,1,-1),X(pitch),Y(yaw))
}
