import { instance } from './instance.js'
import { clamp, mix, smooth, tau, fromSeed, shuffle, sectionAt, lapVariants, indexSections } from './math.js'
import { frozenLane, glacierTerrain } from './glacier.js'

// Steering stays in [-1, 1] on every path. A fork has two real roads.
// A voyage changes the vehicle and environment across the full road.
export const sky=1, water=-1, glacier=3, express=2, scenic=-2
export const roadHalfWidth=7.52
const roads=[express,scenic], lanes={[sky]:[sky],[water]:[water],[glacier]:[glacier]}
export const paths=f=>lanes[f.kind]??roads
export const rescueTicks=96
export const reformTick=49
export const fallOffset = remaining => smooth((remaining - reformTick) / (rescueTicks - reformTick))
export const streamGoal=46
export const jetRadius=.34
const snap=d=>Math.round(d/3)*3
const minForkSpan=276
function makeFork(start,span,shape,rand) {
  const side=rand()<.5?-1:1
  return {kind:0,start,end:start+span,side,exit:side,shape,phase:rand()*tau,peak:14+rand()*3}
}
export function crossings(length,seed,laps=3) {
  const rand=fromSeed(seed^0xdc3915)
  const extra=length-1600
  const locations=shuffle([219+rand()*(84+extra*.18),length*(.604+.036*rand())],rand)
  // Alternate early and late forks in pairs. A final merge always gives
  // both lanes a short, uninterrupted sprint to the finish line.
  if(laps>3) locations.push(...shuffle([
    345+extra*.2+rand()*(33+extra*.14), length*.69+rand()*(length*.029+extra*.14)
  ],rand))
  locations.length=laps-1
  locations.push(null)
  const forms=lapVariants(laps,rand)
  return locations.map((offset,i)=>{
    const span=minForkSpan+3*Math.floor(rand()*19)
    const start=snap(i*length+(offset??length-span-36-rand()*18))
    return makeFork(start,span,forms[i],rand)
  })
}

function makeVoyage(kind,start,span,shape,rand) {
  const side=rand()<.5?-1:1
  // Scale both transition lengths with elevation and the sweep
  // with their square to preserve the grade and turn limits.
  const ramp=kind===water?60:78
  const floor=kind===water?6:10, top=kind===water?8:14
  const peak=mix(floor,top,rand())
  const room=1-peak/top
  const rise=ramp*(1-room*rand()),fall=ramp*(1-room*rand())
  const sway=(6+rand()*3)*(Math.min(rise,fall)/ramp)**2
  const relief=(peak-floor)*(.25+.75*rand())
  return {kind,start,end:start+span,side,exit:side,shape,phase:rand()*tau,peak,rise,fall,sway,relief}
}

// A new deck for every race, including the one- and two-lap formats.
// On lap four the two pairs of forks let us replay a passage at the
// opposite end of the track. Never draw the same kind twice in a row.
export function voyages(length,seed,forks) {
  const rand=fromSeed(Math.imul(seed,0x9e3779b9)^0x9c35df41)
  const kinds=shuffle([glacier,sky,water],rand)
  const early=lap=>forks[lap].start<(lap+.5)*length
  if(forks.length===5)kinds.push(kinds[early(3)===early(0)?1:0])
  if(forks.length>3){
    const choices=kinds.slice(0,3).filter(kind=>kind!==kinds.at(-1))
    kinds.push(choices[Math.floor(rand()*choices.length)])
  }
  const forms=lapVariants(forks.length,rand)
  const starts=[],spans=[]
  const maxSpan=Math.min(780,snap(450+(length-1600)*.09))
  return forks.map((fork,lap)=>{
    const base=lap*length, finish=base+length
    const kind=kinds[lap]
    const sprint=lap===forks.length-1
    const gatesFirst=sprint&&rand()<.5
    // 519 m fits three launch choices and a tunnel plus the longest
    // jump, even at Hyper speed. A free run after the fork can carry
    // the jump instead. In the sprint the gates can also go first.
    const divide=snap(base+length*.56)
    const clearance=gatesFirst?126:finish-fork.end>=234?375:519
    const low=early(lap)?Math.max(divide,fork.end+519):snap(base+(gatesFirst?630:216))
    const high=early(lap)?snap(finish-102):Math.min(sprint?finish:divide,fork.start-clearance)
    const limit=Math.min(maxSpan,high-low)
    let span=234+3*Math.floor(rand()*(1+(limit-234)/3))
    for(let i=0;i<lap&&spans.includes(span);i++)span=span===limit?234:span+3
    spans.push(span)
    let start=snap(low+rand()*(high-low-span))
    const previous=kinds.indexOf(kind)
    // The two sprint entrances are 414 m apart, so at most one can
    // fall within 180 m of a previous visit to the same realm.
    if(sprint&&previous<lap&&Math.abs(start-base-starts[previous])<180){
      start=Math.abs(low-base-starts[previous])>=180?low:snap(base+(gatesFirst?216:630))
    }
    starts.push(start-base)
    return makeVoyage(kind,start,span,forms[lap],rand)
  })
}

// A glider flight needs a launch, two more gates and an open landing.
export const skyRoutesPerLap = length => Math.max(1, Math.round(length / 1800))

// Find the closest deck joint that does not repeat an earlier entrance.
// The visits are ordered by distance from the grid. A single walk in
// each direction clears even a group of neighbouring entrances.
function entrance(visits,base,target,low,high,clearance) {
  let left=target,right=target
  for(let i=0;i<visits.length;i++){
    const a=base+visits[visits.length-1-i], b=base+visits[i]
    if(Math.abs(left-a)<clearance)left=3*Math.floor((a-clearance)/3)
    if(Math.abs(right-b)<clearance)right=3*Math.ceil((b+clearance)/3)
  }
  if(left>=low && (right>high || target-left<=right-target))return left
  return right<=high?right:null
}

function longRoutes(length,seed,forks,passages,count) {
  const rand=fromSeed(Math.imul(seed,0x85ebca6b)^0x632be59b)
  const bias=rand()<.5?0:1
  const flights=skyRoutesPerLap(length)
  const roads=[],legs=[]
  // Reserve the sprint approach before placing the earlier laps.
  const visits={0:[forks.at(-1).start%length],[sky]:[],[water]:[],[glacier]:[]}
  const forms=f=>shuffle([0,1,2,3,4].filter(x=>x!==f.shape),rand)
  for(let lap=0;lap<forks.length;lap++){
    const fork=forks[lap], leg=passages[lap]
    const sprint=lap===forks.length-1
    const base=lap*length
    const splitCount=count===5 ? 2+((lap+bias)%2) : Math.ceil(count/2)
    const choices=[leg]
    const cuts=forms(fork),styles=forms(leg)
    const kinds=shuffle([sky,water,glacier].filter(k=>k!==leg.kind),rand)
    for(let i=1;i<splitCount;i++)
      choices.push(makeFork(0,minForkSpan+3*Math.floor(rand()*19),cuts.pop(),rand))
    for(let i=1;i<count-splitCount;i++)
      choices.push(makeVoyage(kinds.pop(),0,234+3*Math.floor(rand()*103),styles.pop(),rand))
    if(!sprint)choices.push(fork)

    // Reserve enough long straights for every flight, tunnel and jump.
    // Distribute the spare metres across the approaches in a new order
    // each lap. Keep a final sprint's merge fixed on the finish straight.
    const runs=Array.from({length:count-1},(_,i)=>i<flights?585:126)
    const grid=snap(base+216)
    const limit=sprint?fork.start:snap(base+length-102)
    const slack=limit-grid-runs.reduce((a,b)=>a+b,0)-choices.reduce((s,f)=>s+f.end-f.start,0)
    const weights=Array(count+Number(!sprint))
    for(let turn=0;turn<24;turn++){
      shuffle(choices,rand)
      const first=choices.findIndex(f=>f.kind)
      if(choices[first].kind===legs.at(-1)?.kind){
        const next=choices.findIndex(f=>f.kind && f!==choices[first])
        ;[choices[first],choices[next]]=[choices[next],choices[first]]
      }
      shuffle(runs,rand)
      let total=0, share=0, offset=grid, low=grid, clear=true
      for(let i=0;i<weights.length;i++)total+=weights[i]=.05+rand()**2
      for(let i=0;i<choices.length;i++){
        const f=choices[i]
        const span=f.end-f.start
        share+=weights[i]
        const target=Math.max(low,offset+snap(slack*share/total))
        const start=entrance(visits[f.kind],base,target,low,offset+slack,f.kind?180:24)
        if(start===null)clear=false
        f.start=start??target
        f.end=f.start+span
        low=f.end+(runs[i]??0)
        offset+=span+(runs[i]??0)
      }
      if(clear)break
    }
    for(const f of choices){
      const seen=visits[f.kind]
      seen.push(f.start-base)
      seen.sort((a,b)=>a-b)
      if(f.kind)legs.push(f)
      else roads.push(f)
    }
    if(sprint)roads.push(fork)
  }
  return {forks:roads,passages:legs}
}

export function routes(length,seed,laps=3) {
  let forks=crossings(length,seed,laps)
  let passages=voyages(length,seed,forks)
  const count=Math.min(6,Math.floor((length-1200)/720))
  if(count>2)({forks,passages}=longRoutes(length,seed,forks,passages,count))
  return {forks:indexSections(forks,length),voyages:indexSections(passages,length)}
}

export function junction(track,d,lead=0,tail=0) {
  const fork=sectionAt(track.forks,track.length,d,lead,tail)
  const voyage=sectionAt(track.voyages,track.length,d,lead,tail)
  if(!fork || !voyage)return fork||voyage
  return depth(fork,d)>=depth(voyage,d)?fork:voyage
}
export function depth(f,d) {return Math.min(d-f.start,f.end-d)}
// The glider settles onto an apron. A submerged kart floats farther
// before the tyres pick up the shelf in the last few centimetres of water.
export const contactDepth = route => route === sky ? 7 : route === water ? 3 : 0
export const airborne = (fork,d) => fork.kind===glacier?0:smooth((depth(fork,d) - contactDepth(sky)) / 31)
export const wetting = (f,d) => smooth(depth(f,d) / 16)
export const seabedBlend = metres => smooth(metres / 36)
export const seabedDepth = (f,d,k=seabedBlend(depth(f,d))) =>
  (3.65 + .17 * Math.sin((d-f.start) * .22)) * k
export const openEdge=(fork,d)=>depth(fork,d)>40
export const streamActive=(fork,d)=>airborne(fork,d)>.2
export const jetHeight=2.3
// Additional arches and currents use intermediate steering frequencies.
// Keep the same maximum steering and vertical force at every race length.
const sweep=[0,1,2,.5,1.5]
export const skyLift=(f,d)=>4.6*airborne(f,d)
export function jetLift(f,d,tick) {
  const z=d-f.start
  return airborne(f,d)*(2.64*Math.sin(z*.029+f.phase+Math.sin(tick*.021)*.19)+.71*Math.cos(z*.061-tick*.008+f.phase))
}
export function jet(f,d,tick){
  const z=d-f.start
  const style=sweep[f.shape]
  return (.545+style*.045)*Math.sin(z*(.032+.003*style)+f.phase+.19*Math.sin(tick*.027))+
    .115*Math.sin(z*.061+tick*.015)
}
// Two waves travel in opposite directions. A broad following swell
// carries a sideways eddy, while reflected chop rocks the hull sooner.
const longWave = .162, backWave = .276
const followingRate = .015, reflectedRate = .019, eddyRate = .018
const swellHeight=.112, eddySpeed=.174, crossSpeed=.48*swellHeight
const following = (f,d,tick) => (d - f.start)*longWave - tick*followingRate + f.phase
const eddy = (f,d,tick) => (d - f.start)*.048 + tick*eddyRate + f.phase
const chop = (f,d,tick) => .032*Math.sin((d-f.start)*backWave + tick*reflectedRate - 1.37*f.phase)
const swell = phase => swellHeight*Math.sin(phase)

export function current(f,d,tick) {
  const cross = crossSpeed*Math.sin(following(f,d,tick))*f.side
  return airborne(f,d)*(eddySpeed*Math.sin(eddy(f,d,tick)) + cross)
}
// Integrate the current analytically so the floating foam stays in
// phase even when the replay clock jumps or runs in slow motion.
export function waterSample(f,d,tick,hz) {
  const k = airborne(f,d)
  const a = following(f,d,tick), b = eddy(f,d,tick)
  const offset = crossSpeed*f.side*Math.cos(a)/followingRate - eddySpeed*Math.cos(b)/eddyRate
  return { rise: k*(swell(a)+chop(f,d,tick)), offset: k*offset/hz }
}
// Vertical acceleration along the moving hull is -height × encounter
// frequency squared. At high speed the hull planes over the short waves.
export function waveLoad(f,d,tick,speed,hz) {
  const a = swell(following(f,d,tick))*(speed*longWave - followingRate*hz)**2 +
    chop(f,d,tick)*(speed*backWave + reflectedRate*hz)**2
  return -airborne(f,d)*a/Math.sqrt(1+(a/14)**2)
}
// The driver, steering controller and line planner use the same turn
// loading. Wind and water can push only while the kart is moving.
export function pathPull(f,d,tick,path,turn,wind,speed){
  const flow=path===water&&f?current(f,d,tick):0
  const wing = path === sky && f ? airborne(f,d) : 0
  return turn * (1 - .49 * wing) - (wind + flow) * clamp(speed / 24, 0, 1)
}
// Two cuts climb above the low road. The other three run through a
// ravine while the wide road climbs around the ridge.
export const cutBridge=f=>!f.kind && (f.shape===1 || f.shape===3)
export const cutRamp=f=>!f.kind && (f.shape===2 || f.shape===4)
const apexShift=[0,-4,6,-9,9]
function ridge(f,d,span){
  // Move the apex towards one gate, leaving a shorter, sharper
  // approach from that side. Both legs meet on a horizontal tangent.
  const skew=apexShift[f.shape]*(1+(span-minForkSpan)/100)
  const apex=span*.5+skew
  const short=span*.5-Math.abs(skew)
  const leg=d<apex?apex:span-apex
  const z=d<apex?d:span-d
  const ramp=Math.min(68,short*.5)
  const run=leg-ramp
  // Limit the diagonal to 50 degrees. On a shorter ramp reduce it
  // further so the tightest turn still has a radius of at least 64 m.
  const reach=(short-ramp)*Math.min(1.18,.0177*ramp)
  // A pair of reflected turns joined by an oblique straight. At t=1
  // the polynomial has value 1/2, unit slope and zero curvature.
  const t=Math.min(z,leg-z)/ramp
  if(t>=1)return reach*(z-ramp*.5)/run
  const s=t*t
  const arc=ramp*s*(7+s*(1+s*(1-s)))/16
  return reach*(z<leg*.5?arc:run-arc)/run
}

function writePoint(out,center,y,scale,k){
  out.center=center
  out.y=y
  out.scale=scale
  out.k=k
  return out
}

// Cameras keep independent samples. The chassis can supply its previous
// record, while a null destination requests just the centre for steering.
export function channel(f,d,path,out) {
  const span=f.end-f.start
  const u=clamp((d-f.start)/span,0,1)
  const z=depth(f,d)
  if(f.kind){
    if(z<=0){
      if(out===null)return 0
      return out?writePoint(out,0,0,1,0):{center:0,y:0,scale:1,k:0}
    }
    const ramp=(u<.5?f.rise:f.fall)??(f.kind===water?60:78)
    const k=smooth(z/ramp)
    const wave=(d-f.start)*Math.PI*(1+sweep[f.shape]*.33)/Math.min(span,360)+f.phase
    const center=f.side*k*(f.sway??9)*Math.sin(wave)
    if(out===null)return center
    // Keep each apron tangent to the road and to the rolling shelf.
    // Ridges sit closer together on the snow than in the air.
    let height=f.peak
    if(k===1&&f.relief){
      const shelf=span-f.rise-f.fall
      const bowls=1+Math.floor(shelf/(f.kind===glacier?126:225))
      height-=f.relief*Math.sin((d-f.start-f.rise)*Math.PI*bowls/shelf)**2
    }
    const y=(f.kind===water?-height:height)*k
    return out?writePoint(out,center,y,1,k):{center,y,scale:1,k}
  }
  const fast=path===express
  const side=fast?f.side:-f.side
  if(z<=0){
    const center=side*roadHalfWidth*.5
    if(out===null)return center
    return out?writePoint(out,center,0,.5,0):{center,y:0,scale:.5,k:0}
  }
  const k=smooth(z/81)
  const h=Math.sin(u*Math.PI)**2
  // Keep the pavement nearly level while the gap is narrower than a
  // kart. The inner tyres can still reach the other deck at full lock.
  const apron=h*h/(h*h+.009)
  const bridge=cutBridge(f)
  if(fast){
    // The narrow line snakes between the piers on the two short
    // bridges and cuts a different chicane through each valley.
    const wave=Math.sin((2+sweep[f.shape])*Math.PI*u+f.phase)
    const scale=.5+k*(.24-.03*wave)
    const offset=(cutRamp(f)?5.4:7.8)*h*(1+wave)
    const center=side*(roadHalfWidth*scale+offset)
    if(out===null)return center
    const y=(bridge?f.peak:-8)*h*apron
    return out?writePoint(out,center,y,scale,k):{center,y,scale,k}
  }
  const center=side*(roadHalfWidth*.5+ridge(f,d-f.start,span))
  if(out===null)return center
  const crest=Math.sin((u+(sweep[f.shape]-1)*.045*h)*Math.PI)**2
  const y=(bridge?-6:f.peak)*crest*apron
  const scale=.5+.5*k
  return out?writePoint(out,center,y,scale,k):{center,y,scale,k}
}

const shortcutLength = Symbol('shortcut length')
const detourLength = Symbol('detour length')
// Store the extra metres at each three-metre deck joint. Accumulating
// chords of the actual road mesh gives signs and drivers one odometer.
function survey(f,path) {
  const extra=new Float64Array((f.end-f.start)/3+1)
  let a=channel(f,f.start,path)
  for(let j=1;j<extra.length;j++){
    const b=channel(f,f.start+3*j,path)
    extra[j]=extra[j-1]+Math.hypot(3,b.center-a.center,b.y-a.y)-3
    a=b
  }
  return extra
}
function odometer(extra,d){
  if(d<=0)return d
  const u=d/3,i=Math.floor(u)
  if(i>=extra.length-1)return d+extra[extra.length-1]
  return d+extra[i]+(extra[i+1]-extra[i])*(u-i)
}
export function routeLength(f,path,start=f.start,end=f.end){
  if(!path)return end-start
  const extra = instance(f, path === express ? shortcutLength : detourLength, survey, path)
  return odometer(extra,end-f.start)-odometer(extra,start-f.start)
}

// Steering follows heading change per horizontal metre.
function bendAt(f,a,b,center,yaw){
  return (a+b-2*center)/.048/(f.kind?1:(1+yaw*yaw)**1.5)
}
// Consume each adjacent sample immediately and leave the centre of the
// road and its derivatives in the caller's own motion record.
export function travel(f,d,path,out){
  const q=out??{center:0,y:0,scale:1,k:0,slope:0,yaw:0,bend:0,curvature:0,stretch:1}
  channel(f,d-2,path,q)
  const a=q.center, ay=q.y
  channel(f,d+2,path,q)
  const b=q.center, by=q.y
  channel(f,d,path,q)
  q.slope=(by-ay)*.25
  q.yaw=(b-a)*.25
  q.bend=bendAt(f,a,b,q.center,q.yaw)
  q.curvature=(ay+by-2*q.y)*.25
  // A metre of progress on an oblique road spans more than a metre of asphalt.
  q.stretch=Math.hypot(1,q.slope,q.yaw)
  return q
}
const steeringBend=(base,k,bend)=>clamp(base*(1-k*.44)+.64*bend,-1.28,1.28)
// Tyres can use the current motion sample. A pilot steering ahead can
// reuse a separate point without overwriting the chassis derivatives.
export function pathCurve(track,d,path,base,section,out) {
  if(!path)return base
  if(section)return steeringBend(base,section.k,section.bend)
  const f=junction(track,d)
  if(!f)return base
  const q=channel(f,d,path,out)
  const a=channel(f,d-2,path,null)
  const b=channel(f,d+2,path,null)
  return steeringBend(base,q.k,bendAt(f,a,b,q.center,(b-a)*.25))
}

export const gateSide=(x,split)=>Math.sign(x)||-split
export const laneX=(x,side)=>clamp(x*2-side,-.94,.94)
export const roadX=(x,side)=>(x+side)*.5

// A trap can land just across an entrance or a merge. Keep it on the
// lane behind its owner when the two points use different coordinates.
export function behind(track,p,d) {
  const f=junction(track,d)
  if (f) {
    if(f.kind)return {x:p.x,d,route:f.kind,altitude:p.altitude??0}
    if(p.route)return {x:p.x,d,route:p.route}
    const side=gateSide(p.x,f.exit)
    return {x:laneX(p.x,side),d,route:side===f.exit?express:scenic}
  }
  const entry=p.route&&junction(track,p.d)
  return {x:entry&&!entry.kind?roadX(p.x,Math.sign(p.route)*entry.side):p.x,d}
}
export function join(p,f,approach) {
  if(f.kind)p.route=f.kind
  else {
    const side=gateSide(approach,f.side)
    p.route=side===f.side?express:scenic
    p.x=laneX(p.x,side)
    p.lateral*=1.45
  }
  p.terrain=p.jump?-1:p.route===water?0:p.route===glacier?glacierTerrain(f,p.d??f.start,p.x):-1
  p.line=0
  p.stream=p.altitude=p.trim=p.climb=0
}
export function leave(p,f) {
  if(!f.kind){
    p.x=roadX(p.x,Math.sign(p.route)*f.exit)
    p.lateral*=.5
  }
  p.terrain=-1
  p.line=p.x
  p.route=0
  p.stream=p.altitude=p.trim=p.climb=0
  p.tether=false
}
export const samePath=(a,b)=>!a.rescue && !b.rescue && a.route===b.route
export function wreck(p,tick) {
  p.rescue=rescueTicks
  p.tether=p.route===sky||p.route===express
  if(p.tether)p.x=Math.sign(p.x)
  else p.altitude=0
  p.fx='fall'
  p.stamp=tick
  p.v=p.lateral=p.tire=p.charge=p.boost=p.draft=p.wake=p.slide=0
  p.jump=p.air=p.rings=p.stun=p.trail=p.lob=p.target=p.dizzy=0
  p.trim=p.climb=p.exposure=0
  p.steer=p.pitch=p.roll=p.heave=p.pitchRate=p.rollRate=p.heaveRate=0
  p.glide=-1
}
export function rescue(p,tick){
  p.rescue--
  // Ease the chase camera home from the actual flight height. Use the
  // ratio of successive offsets so a restored snapshot needs no extra
  // starting-height field and the tether still settles exactly on time.
  if (p.tether && p.rescue > reformTick)
    p.altitude *= fallOffset(p.rescue) / fallOffset(p.rescue + 1)
  if(p.rescue===reformTick){
    p.altitude=p.x=p.line=0
    p.fx='reform'
    p.stamp=tick
  }
  if(!p.rescue){
    p.immune=75
    p.landing=tick
    p.fx='return'
    p.stamp=tick
  }
}

// Live events and stationary rewards share a sector grid on every
// road. Keep the same clearance on both sides of each event row.
export const eventSpacing = 100
const eventOffset = 89
const rowClearance = 21
export const firstEventRow = start =>
  eventOffset + eventSpacing * Math.max(0, Math.floor((start - eventOffset) / eventSpacing) + 1)
function slot(d, low = 0) {
  const next = firstEventRow(d)
  const last = next - rowClearance
  if (low > last) return next + rowClearance
  return clamp(d, Math.max(low, next - eventSpacing + rowClearance), last)
}
export const cutEdgeDepth=90
export const cutEdge=(f,d)=>cutBridge(f)&&d>=f.start+cutEdgeDepth&&d<f.end-cutEdgeDepth?f.side:0
export const scenicPads=3
export const padRadius = .24

// A pair either closes one half of the cut or frames a centre gate.
// Keep the bridge reward on the guarded half, away from the drop.
function shortcut(rows,f,turn) {
  const margin=Math.round(.3*(f.end-f.start))
  const gate=(d,side,boost=false)=>{
    // Both cones can become ramps. Share the exit clearance between
    // the turbo and the whole cone pair, keeping their spacing intact.
    const separation = boost ? (2 * padRadius + .01) / channel(f,d,express).scale : .58
    const inner = side ? .16 + (separation - .58) / 2 : separation
    for(const x of side?[inner*side,(inner+.52)*side]:[-inner,inner])rows.push({d,x,type:'cone',route:express})
    if (boost) rows.push({d,x:(inner-separation)*side,type:'boost',route:express})
  }
  const bridge=cutBridge(f)
  const side=bridge?f.side:turn
  gate(slot(f.start+margin),f.shape===4?0:side)
  const exit=f.shape===3?0:bridge?side:-side
  let d=f.end-margin
  if(cutRamp(f)){
    // A fast kart can vault the last cones. Snap the two ends together
    // around reserved event marks so the jump stays within 34–42 m.
    const run=34
    d=slot(slot(d-run)+run)
    rows.push({d:slot(d-run),x:exit*.25,type:'ramp',route:express})
  }else d=slot(d)
  gate(d,exit,true)
}

export function routeRows(forks,voyages,objects,seed) {
  const rand=fromSeed(seed^0xdd79)
  const sections=[...forks,...voyages]
  const rows=objects.filter(o=>sections.every(f=>depth(f,o.d)<=-16))
  for(const f of sections){
    if(f.kind===sky)continue
    const turn=rand()<.5?1:-1
    if(!f.kind)shortcut(rows,f,turn)
    // Vary the first supply stop. On the wider line a string of
    // turbos leads to a shielded run through the final box row.
    const firstBox=f.kind?0:cutRamp(f)?2:cutBridge(f)?1:0
    const margin=f.kind?45:48
    const span=f.end-f.start-2*margin
    // A reserved mark can displace each neighbour by 21 m. Keep even
    // the longest passage within 180 m between consecutive rewards.
    const points=f.kind?Math.max(f.kind===glacier?3:2,Math.ceil(span / (180 - 2 * rowClearance))):scenicPads+2
    let d=f.start
    const route=f.kind||scenic
    for(let i=0;i<=points;i++){
      d=slot(f.start+margin+Math.round(span*i/points),d+rowClearance)
      if(i===firstBox||i===points){
        for(const x of [-.58,0,.58])rows.push({d,x,type:'box',route})
      }else if(f.kind===glacier){
        // Chase the polished ribbon, or take a trick jump off the
        // wider snow shelf. Both lines lead to another ice pad.
        const {center}=frozenLane(f,d)
        rows.push({d,x:center,type:'boost',route})
        if(i%2 && i<points-1)rows.push({d,x:-.66*(Math.sign(center)||turn),type:'ramp',route})
      }else if(f.kind===water){
        rows.push({d,x:turn*(i%2?.62:-.62),type:'boost',route})
      }else{
        // Start near the centre, then fan out as the pavement widens.
        const u=(d-f.start)/(f.end-f.start)
        const x=channel(f,d,route).k*.44*turn*Math.sin((u-.5)*Math.PI*(1+sweep[f.shape]*.6))
        rows.push({d,x,type:i===points-1?'star':'boost',route})
      }
    }
  }
  return rows.sort((a,b)=>a.d-b.d)
}
