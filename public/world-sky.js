import { routes } from './catalog.js'
import { hz } from './chassis.js'
import { shaderPalette } from './stream.js'
import { courseOfName } from './world-material.js'

// Zenith and the centre and radius of each scene's main light source.
// One survey in units of panorama height for the lens, glass and fallback.
const framing = {
  tiny:     [0xa05d57,  .36, .32, .35],
  orbit:    [0x090f32, -.19, .34, .228],
  atlas:    [0x2d96ae,  .49, .36, .13],
  paint:    [0x776ad4, -.57, .34, .17],
  vinyl:    [0x1b143f,  .43, .45, .24],
  time:     [0x343b84, -.47, .46, .19],
  magnetic: [0x091534,  .62, .35, .07],
  park:     [0x482769, -.49, .42, .17],
  clock:    [0x3b2941,  .62, .35, .22],
  garden:   [0x58bfe5, -.36, .27, .16],
  nested:   [0x211049,  .31, .43, .29],
}
const aspect = 4.5
export { aspect as horizonAspect, frames as skyFrames }
const frames = routes.map(({ world }) => framing[world] ?? [0, 0, 0, 1])
const themed = name => 'course==' + courseOfName(name)

// A uniform branch selects one scene. Reflections sample its broad light
// and colour at the same bearing. Only the sky program needs fine detail.
const bearing = `
// @glsl
${shaderPalette('zenith', frames, 0)}
const vec3 beacon[${frames.length}]=vec3[${frames.length}](${frames.map(f => 'vec3(' + f.slice(1) + ')')});

vec3 horizonArt(vec2 t, bool full){
  vec2 p=vec2((mirror(1.+t.x)-.5)*${aspect},t.y);
  vec3 key=beacon[course];
  vec2 q=(p-key.xy)/key.z;
  float r2=dot(q,q);
  vec3 c=mix(zenith[course],haze,smoothstep(.01,.84,p.y));
  float glare=1./(1.+1.7*r2);
  c+=sun*glare*.24*(1.-c);
  float fall=smoothstep(.74,1.1,p.y);
// @endglsl
`

export const worldGlass = `${bearing}
  return mix(c+sun*.21*glare,vergeTone,fall);
}
`

export const worldSky = `
// @glsl
float softEdge(float d,float blur){
  return 1.-smoothstep(-blur,blur,d);
}
${bearing}

  float s=clock/${hz}.;
  vec4 mist=texture(weatherField,p*vec2(.72,1.3)+vec2(s*.009+p.y*.13,p.x*.066));
  float n=mist.g-.5;
  float r=sqrt(r2);
  float disk=softEdge(r-1.,.025);
  float dust=(1.-smoothstep(.02,.26,mist.b))*smoothstep(.26,.83,mist.a);

  if(${themed('tiny')}){
    // A close hedge against a cooler treeline beyond the window.
    // Reuse the two cloud fields to give each a separate silhouette.
    float pane=abs(fract((p.x+.06)/.61)-.5);
    float reveal=min((.35-pane)*.61,abs(p.y-.395)-.028);
    float bevel=softEdge(abs(reveal+.017)-.005,.008);
    float grove=p.y+n*.39;
    float hedge=p.y+.29*mist.r;
    vec3 garden=mix(vec3(.15,.55,.82),vec3(.99,.86,.61),smoothstep(.14,.54,p.y+n*.13));
    garden=mix(garden,vec3(.25,.49,.43)+.19*mist.r,smoothstep(.44,.52,grove));
    garden=mix(garden,vec3(.24,.43,.16)+sun*(.13+n*.4+softEdge(hedge-.74,.044)*.29),smoothstep(.68,.73,hedge));
    c=mix(c*.61+sun*(.14*bevel+.04),garden,smoothstep(-.01,.012,reveal));
    c+=sun*(.51*glare+dust*mist.a*.31)*(1.-c);
  }else if(${themed('orbit')}){
    // Ring ellipses pass behind the upper limb and across the near one.
    vec2 ring=vec2(q.x-.22*q.y,(q.y+.22*q.x)*4.);
    float band=length(ring);
    float plane=softEdge(abs(band-1.47)-.28,.035);
    float belt=.28+.27*smoothstep(1.31,1.35,band)+.31*softEdge(abs(band-1.63)-.025,.019);
    float rim=softEdge(abs(r-1.)-.035,.095);
    float cloud=sin(24.*q.y+5.*q.x+mist.r*3.+s*.23);
    vec3 gas=mix(vec3(.87,.31,.29),sun,.48+.26*cloud+n*.52);
    float depth=sqrt(max(0.,1.-r2));
    float light=smoothstep(-.08,.57,-q.x*.64-q.y*.51+depth*.34);
    vec4 stars=texture(weatherField,p*1.83);
    c+=vec3(.55,.39,1.)*mist.r*mist.r*.28;
    c+=vec3(.98,.97,1.)*(1.-smoothstep(.03,.13,stars.b))*(.58+.4*sin(s+stars.a*45.));
    c=mix(c,mix(vec3(.24,.13,.36),gas,light),disk);
    c+=sun*rim*(.15+.24*light);
    c=mix(c,sun,plane*belt*max(1.-disk,smoothstep(-.02,.02,ring.y)));
  }else if(${themed('atlas')}){
    // Each face catches a different amount of warm reflected paper.
    c+=sun*(.18*smoothstep(.46,.66,mist.r)+disk*.64);
    float fold=fract(p.x*2.65+.06);
    float tip=abs(fold-.5);
    float far=.39+tip*.52+.077*sin(floor(p.x*2.65+.06)*2.3);
    c=mix(c,mix(vec3(.56,.67,.63),vec3(.99,.84,.61),smoothstep(.49,.51,fold)),smoothstep(-.005,.005,p.y-far));
    float nearFold=fract(p.x*1.72+.51);
    float ridge=.51+abs(nearFold-.5)*.39;
    c=mix(c,mix(vec3(.23,.54,.54),vec3(.54,.74,.59),smoothstep(.48,.51,nearFold)),smoothstep(-.006,.006,p.y-ridge));
    c*=.94+.08*abs(fract(p.x*3.45)-.5)+.061*n;
  }else if(${themed('paint')}){
    // The existing paper wash removes pigment at the start of the race.
    float stroke=p.y+.085*sin(4.6*p.x+s*.23)+n*.11;
    c=mix(c,vec3(.27,.85,.94),.78*softEdge(abs(stroke-.27)-.057,.049));
    c=mix(c,vec3(1.,.51,.27),.85*softEdge(abs(stroke-.51)-.096,.037));
    c+=sun*softEdge(r-1.+n*.25,.06)*.61;
    c=mix(c,trimLight,smoothstep(.56,.72,stroke)*.63);
    c+=vec3(.35,.17,.39)*(n*.41+dust*.84);
  }else if(${themed('vinyl')}){
    // A lacquer sun with a travelling highlight and lit amplifier stacks.
    float groove=sin(103.*r+s*2.);
    float ray=sin(s*.67+q.x*1.7-q.y);
    vec3 record=mix(sun,trimLight,smoothstep(-.68,.84,q.y))*(.83+.065*groove+.27*ray*ray);
    c+=vec3(.69,.17,.48)*mist.g*.32;
    c=mix(c,record,disk);
    c=mix(c,vec3(.24,.12,.34),softEdge(r-.21,.023)*.93);
    float bar=p.x*14.5;
    float beat=.64-.064*sin(floor(bar)*7.4+s*3.2)-.058*mist.g;
    float level=smoothstep(beat-.02,beat,p.y);
    c=mix(c,vec3(.16,.09,.3),level*.67);
    c+=trimLight*.55*level*softEdge(abs(fract(bar)-.5)-.33,.05)*smoothstep(.32,.51,fract(p.y*43.));
  }else if(${themed('time')}){
    // Adjacent panes reveal different instants of the same sunset.
    float cut=(p.x+.4*p.y)*3.85;
    float phase=sin(floor(cut)*4.57+s*.4);
    float arc=length(q+vec2(0.,phase*.24));
    c=mix(c,mix(vec3(.23,.21,.46),vec3(.42,.92,.88),p.y),.27+.27*phase);
    c+=sun*(.43*softEdge(arc-1.,.02)+.27*softEdge(abs(arc-1.38)-.02,.015));
    c+=trimLight*(.48*softEdge(.489-abs(fract(cut)-.5),.009)+.11*phase);
    c+=mist.g*vec3(.15,.08,.07);
  }else if(${themed('magnetic')}){
    float fold=.46+.09*sin(p.x*4.6+s*.28)+.05*sin(p.x*9.2-s*.38)+n*.06-p.y;
    float rays=texture(weatherField,vec2(p.x*4.+s*.03,p.y*.12)).r;
    float veil=smoothstep(-.032,.02,fold)*softEdge(fold-.11,.18);
    c+=mix(vec3(.56,.23,1.),trimLight,smoothstep(-.38,.4,p.x))*veil*(.28+rays*.76);
    c+=trimLight*softEdge(abs(fold)-.012,.019)*.39;
    c+=sun*(disk*.76+dust*.31);
  }else if(${themed('park')}){
    // A running chain of bulbs traces the distant wooden coaster.
    float cloud=mist.r+n*.45+p.y*.31;
    c=mix(c,vec3(.98,.47,.31),.46*smoothstep(.51,.73,cloud));
    c=mix(c,vec3(.32,.16,.39),.73*smoothstep(.69,.84,cloud));
    c=mix(c,sun*(1.17-.54*p.y),disk*softEdge(cloud-.84,.16));
    float rail=p.y-.53-.108*sin(p.x*5.3)-.062*sin(10.*p.x);
    float brace=abs(fract(11.*p.x)-.5);
    float post=step(0.,rail)*softEdge(brace-.066,.031);
    c=mix(c,vec3(.28,.15,.39),max(post,softEdge(abs(rail)-.014,.006))*.81);
    c+=sun*softEdge(abs(rail+.012)-.006,.008)*smoothstep(.34,.75,fract(p.x*21.+s*.9));
    // The drapes fan from different peaks to a shared eave. Mirror
    // the stripe edges to avoid a hard, shimmering wrap in the folds.
    float tent=p.x*3.45;
    float side=fract(tent)-.5;
    float peak=.54+.13*fract(floor(tent)*.618);
    float fold=abs(fract(side*(9.-7.*p.y))-.5);
    vec3 cloth=mix(trimLight,vec3(.81,.16,.22),smoothstep(.16,.34,fold));
    cloth*=.99-.41*side-.32*smoothstep(.723,.737,p.y+.048*fold);
    c=mix(c,cloth,.86*smoothstep(0.,.01,p.y-mix(peak,.758,abs(side)*2.)));
  }else if(${themed('clock')}){
    // A warm dial through an arch, with independently moving hands.
    float bay=abs(fract(p.x*1.72)-.5);
    float arch=length(vec2(bay,max(0.,.47-p.y)*1.54));
    c=mix(c*.69,vec3(.98,.56,.18),softEdge(arch-.41,.042)*(.41+.44*mist.r));
    c=mix(c,vec3(.37,.13,.08),softEdge(r-1.12,.02));
    c=mix(c,sun*(.88+.27*n),disk);
    vec2 hand=vec2(sin(s*.44),-cos(s*.44));
    vec2 arm=q-hand*clamp(dot(q,hand),-.08,.84);
    vec2 shortArm=q-vec2(.8,.6)*clamp(dot(q,vec2(.8,.6)),0.,.57);
    float lines=min(length(arm),length(shortArm));
    c=mix(c,vec3(.29,.12,.14),softEdge(min(lines-.04,abs(r-.92)-.017),.021)*disk);
    c+=sun*(dust*.56+.17*glare);
  }else if(${themed('garden')}){
    // Waving leaves break the sun into fine discs of defocused light.
    float swaying=p.x+.025*sin(s*.83+p.y*6.);
    vec4 leaves=texture(weatherField,vec2(swaying*.54,p.y*.76));
    float canopy=leaves.g+.31*p.y-.21*glare;
    c=mix(c,mix(vec3(.11,.42,.33),vec3(.71,.88,.37),mist.r),smoothstep(.46,.69,canopy));
    c+=sun*(.24*glare+.22*softEdge(leaves.b-.31,.16)*leaves.a+dust*.19);
  }else if(${themed('nested')}){
    // The same aperture recedes through a sequence of shrinking rooms.
    float box=max(abs(q.x),abs(q.y));
    float rim=abs(fract(2.6*box-s*.24)-.5);
    c=mix(c,vec3(.1,.09,.34),softEdge(box-1.52,.31)*.81);
    c+=mix(sun,trimLight,mist.g)*softEdge(rim-.041,.06)*softEdge(box-1.46,.14)*(.36+.48*mist.r);
    c+=trimLight*(glare*.55+.6*dust);
  }
  return mix(c,mix(haze,vergeTone,fall),smoothstep(.65,.91,p.y));
}
// @endglsl
`

// The CPU renderer draws in the same panorama coordinates. Reuse the
// caller's roll transform and panel intervals, including the orbit seam.
export function paintHorizon(c, name, light, panel, width, yaw, tick, panels) {
  const scale = (panel.bottom - panel.top) / (panel.v1 - panel.v0)
  const top = panel.top - panel.v0 * scale
  const [zenith, x, y, radius] = framing[name]
  const s = tick / hz
  const { haze, verge, sun, trim } = light
  const fill = (color, x, y, w, h) => {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  const disk = (color, cx, cy, r) => {
    c.fillStyle = color
    c.beginPath()
    c.arc(cx, cy, r, 0, Math.PI * 2)
    c.fill()
  }
  const stripe = (color, w, x1, y1, x2, y2) => {
    c.beginPath()
    c.moveTo(x1, y1)
    c.lineTo(x2, y2)
    c.lineWidth = w
    c.strokeStyle = color
    c.stroke()
  }
  const gradient = (a, b, start, end) => {
    const sky = c.createLinearGradient(0, a, 0, b)
    sky.addColorStop(0, start)
    sky.addColorStop(1, end)
    return sky
  }
  function ridge(style, contour, dy) {
    c.beginPath()
    for (let i = -96; i <= 96; i++) c.lineTo(i / 42, contour(i / 42))
    if (dy) {
      c.strokeStyle = style
      c.lineWidth = dy
      c.stroke()
    } else {
      c.lineTo(2.3, 1)
      c.lineTo(-2.3, 1)
      c.fillStyle = style
      c.fill()
    }
  }
  panels(panel, yaw, (a, b, u) => {
    c.save()
    c.beginPath()
    c.rect(width / 2 + a, panel.top, b - a, panel.bottom - panel.top)
    c.clip()
    c.translate(width / 2 + a - (u - .5) * panel.span, top)
    c.scale(panel.span / aspect, scale)
    fill(gradient(0, .84, '#' + zenith.toString(16).padStart(6, '0'), haze), -2.3, -.1, 4.6, 1.1)
    if (name === 'tiny') {
      // Clip the garden once across the whole row of window panes.
      const window = gradient(.04, .52, '#268cd1', '#5b9080')
      window.addColorStop(.82, '#f8da99')
      c.save()
      c.beginPath()
      for (let i = -4; i < 4; i++) {
        const start = i * .61 + .03
        c.rect(start, -.1, .43, .467)
        c.rect(start, .423, .43, .31)
      }
      c.strokeStyle = sun + '65'
      c.lineWidth = .022
      c.stroke()
      c.fillStyle = window
      c.fill()
      c.clip()
      ridge(gradient(.5, .66, '#c3ca65', '#4b7428'), u => .56 + .037 * Math.sin(12 * u) + .024 * Math.sin(39 * u))
      c.restore()
      for (let i = 1; i <= 4; i++) disk(sun + '29', x, y, radius * i / 2)
    } else if (name === 'orbit') {
      c.save()
      c.translate(x, y)
      c.rotate(-.22)
      const ring = start => {
        c.beginPath()
        c.ellipse(0, 0, radius * 1.47, radius * .37, 0, start, start + Math.PI)
        c.strokeStyle = sun + 'ac'
        c.lineWidth = radius * .12
        c.stroke()
      }
      ring(Math.PI)
      disk(gradient(-radius, radius, '#ffcf90', '#582156'), 0, 0, radius)
      for (let k = -4; k <= 4; k++) {
        const dy = radius * k / 5
        const half = Math.sqrt(radius * radius - dy * dy)
        stripe('#fe87524a', .013, -half, dy, half, dy)
      }
      ring(0)
      c.restore()
    } else if (name === 'clock') {
      for (let k = -4; k <= 4; k++) {
        const mid = (k + .5) / 1.72
        disk('#ffb35483', mid, .48, .22)
        fill('#ffb35483', mid - .22, .48, .44, .36)
      }
      disk('#612721', x, y, radius * 1.12)
      disk(sun, x, y, radius)
      stripe('#472022', .015, x, y, x + radius * .84 * Math.sin(.44 * s), y - radius * .84 * Math.cos(.44 * s))
      stripe('#472022', .021, x, y, x + radius * .48, y + radius * .34)
    } else if (name === 'nested') {
      c.lineWidth = .013
      for (let k = 0; k < 4; k++) {
        const r = radius * (k + .5 + (s * .24 % 1)) / 2.6
        c.strokeStyle = k % 2 ? trim + '95' : sun + 'ac'
        c.strokeRect(x - r, y - r, 2 * r, 2 * r)
      }
    } else if (name === 'vinyl') {
      disk(gradient(y - radius, y + radius, sun, trim), x, y, radius)
      disk('#351e4e', x, y, radius * .21)
      const glow = gradient(.53, .76, trim, '#310e47')
      for (let k = -33; k < 33; k++) {
        const level = .6 - .064 * Math.sin(k * 7.4 + s * 3.2)
        fill(glow, (k + .1) / 14.5, level, .8 / 14.5, .31)
      }
    } else {
      disk(sun, x, y, radius)
      if (name === 'atlas') {
        ridge('#d8c793', u => .39 + .52 * Math.abs(Math.round(u * 2.65 - .44) - (u * 2.65 - .44)))
        ridge('#6aab89', u => .51 + .39 * Math.abs(Math.round(u * 1.72) - u * 1.72))
      } else if (name === 'magnetic') {
        const fold = u => .46 + .09 * Math.sin(u * 4.6 + s * .28) + .05 * Math.sin(u * 9.2 - s * .38)
        ridge('#5794ec70', u => fold(u) - .075, .15)
        ridge(trim + 'd4', fold, .021)
      } else if (name === 'time') {
        for (let k = -9; k <= 10; k++) {
          stripe('#4fddd034', .21, k / 3.85, 0, k / 3.85 - .32, .8)
          stripe(trim + '92', .005, k / 3.85, 0, k / 3.85 - .32, .8)
        }
      } else if (name === 'paint') {
        const wave = u => Math.sin(u * 4.6 + s * .23) * .085
        ridge('#46d9f1be', u => .27 - wave(u), .11)
        ridge('#ff9756c2', u => .51 - wave(u), .15)
      } else if (name === 'park') {
        const rail = u => .53 + .108 * Math.sin(u * 5.3) + .062 * Math.sin(u * 10)
        for (let k = -25; k < 26; k++) {
          const u = k / 11
          stripe('#63264a', .009, u, rail(u), u, .8)
          const lamp = u - (s * .45 % 1) / 11
          disk(sun, lamp, rail(lamp) - .014, .011)
        }
        ridge('#512858', rail, .02)
      } else if (name === 'garden') {
        for (let k = 0; k < 48; k++) {
          const u = 2.1 * Math.sin(17 * k) + .025 * Math.sin(s * .83 + k)
          disk(k % 2 ? '#c9ed5c7a' : '#16896d77', u, .58 + .21 * Math.sin(k), .18 + .08 * Math.sin(11 * k))
        }
      }
    }
    // Drifting dust and slow glints are tied to the race clock so a replay
    // also rewinds their motion. Stars remain fixed as the camera pans.
    for (let i = 0; i < 45; i++) {
      const phase = 1.83 * i
      const z = name === 'orbit' ? 0 : .051 * Math.sin(.23 * s + phase)
      disk('#ffffff88', 2.15 * Math.sin(phase) + z, .39 + .31 * Math.sin(13.4 * i), .005 + .004 * Math.sin(s + phase))
    }
    fill(gradient(.65, .88, haze + '00', haze), -2.3, .65, 4.6, .23)
    fill(gradient(.88, 1.49, haze, verge), -2.3, .88, 4.6, panel.v1)
    c.restore()
  })
}
