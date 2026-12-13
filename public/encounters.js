import { shaderPalette } from './stream.js'
import { channel, junction, sky, water, travel } from './branches.js'
import { mod, sectionAt, sides, smooth, tau } from './math.js'
import { instance } from './instance.js'
import { unitRing, vectorAt } from './mesh.js'

// Mantle and photophores. The skin shader and the trailing plankton use
// the same colours, even when the time between crossings spans a lap.
const pigments = [
  [0x0557c8, 0x47fff7],
  [0xc51648, 0xffc437],
  [0x5311a9, 0x49f6ff],
  [0x214bc5, 0x67ffbf],
  [0xab133d, 0xffa022],
  [0x006b62, 0xffc35a],
]
const { sin, cos, PI } = Math
const white = 0xffffff

// Each wing has a continuous map on both surfaces. Markings
// therefore bend with the membrane, including along the leading edge.
export const rayMaterial = `
// @glsl
vec3 raySurface(vec3 base,out vec3 emission){
  ${shaderPalette('glow', pigments, 1)}
  vec3 light=glow[circuit];
  float u=uv.x,v=abs(uv.y)-.01;
  float flank=smoothstep(.09,.33,u);
  vec3 n=normalize(normal);
  float rim=1.-saturate(abs(dot(n,normalize(view))));
  float scallop=sin(19.*u+3.*v);
  float p=clock*.04+12.*u+5.*v;
  float flow=v+.047*scallop+.035*sin(10.*v+12.*u);
  float dull=length(fwidth(uv));
  vec3 iridescence=.48+.49*cos(vec3(1.,3.,5.)+9.*rim+6.*flow);
  vec3 c=base*(.36+.56*v+.28*flank);
  c+=iridescence*(.11+.28*rim+.063*sin(p));
  if (uv.y<0.) {
    // Pearl belly, five curved pairs of gills and a band of dark velvet.
    float pearl=1.-smoothstep(.10,.54,u-.083*sin(v*3.7));
    float gills=abs(fract(14.*v+11.*sq(u-.09))-.5);
    float groove=(1.-smoothstep(.067,.145+dull*3.,gills))*smoothstep(.037,.068,u)*(1.-smoothstep(.16,.18,u));
    c=mix(c,vec3(.92,.94,.97)+.17*iridescence,pearl*.93);
    if(v>.143 && v<.5)c*=1.-.69*groove;
  }
  // Two undulating rows of luminous freckles, with long pinstripes on
  // the mechanical variant. Fade sub-pixel details before distant haze.
  float line=abs(flow-.68);
  vec2 cell=vec2(u*18.,flow*8.);
  vec2 dotUV=fract(cell)-.5;
  float bead=1.-smoothstep(.095,.21+5.*dull,length(dotUV));
  float ink=exp(-122.*sq(line-.091));
  float vein=abs(flow-.69+.018*sin(24.*u));
  float border=min(v,1.-v);
  float trim=1.-smoothstep(.014,.036+dull,border);
  float pattern=bead*ink*flank;
  if(circuit==0){
    float ripple=texture(weatherField,uv*vec2(2.,.68)+clock*.00091).r;
    c+=light*flank*.38*smoothstep(.47,.73,ripple);
  }else if(circuit==1){
    float firebird=sin(32.*u+6.*flow);
    pattern+=.54*pow(saturate(flow+.14*firebird),5.)*flank;
    c+=light*flank*sq(firebird)*.25;
  }else if(circuit==2){
    pattern+=.73*(1.-smoothstep(.015,.029+dull,vein))*flank;
    pattern+=.51*flank*step(.5,fract(20.*u))*exp(-890.*sq(flow-.28));
  }else if(circuit==3){
    c+=.32*flank*light*(1.+sin(16.*u+7.*flow+clock*.024));
  }else if(circuit==4){
    pattern+=pow(saturate(flow+.11*sin(34.*u-clock*.08)),5.);
    c*=.45+flow*.41;
  }else{
    float eye=length(vec2((u-.598)*1.74,(flow-.38)*.73));
    c=mix(c,vec3(.03,.23,.28),1.-smoothstep(.08,.124,eye));
    pattern+=.76*exp(-7800.*sq(eye-.103))+.91*exp(-900.*sq(eye));
  }
  emission=light*flank*(.085+.07*sin(p))*exp(-24.*sq(vein));
  emission+=light*((.7+.6*rim)*trim+.19*rim*rim);
  emission+=(.89*light+.31)*pattern*(1.-smoothstep(.018,.095,dull));
  return c;
}
// @endglsl
`

// Sweep a tapered leading fin or tail filament along a local axis.
function spine(quad, point, axis, count, section, profile, pigment, light, lining = white) {
  const rings = section.length - 1
  let last
  for (let i = 0; i <= count; i++) {
    const u = i / count
    const [x, y, z, radius] = profile(u)
    const row = []
    for (let j = 0; j <= rings; j++) {
      const [c, s] = section[j]
      const q = point(x + s * radius, y + c * radius, z)
      const n = axis(s, c, u < 0.2 ? -0.36 : 0.19)
      row.push([q, n])
      if (i && j) {
        const [a, b] = last[j - 1],
          [g, h] = last[j],
          [e, f] = row[j - 1]
        quad(
          a,
          g,
          q,
          e,
          i === count - 1 ? light : j > rings * 0.61 ? lining : pigment,
          -5,
          undefined,
          1,
          b,
          h,
          n,
          f
        )
      }
    }
    last = row
  }
}

// All animals share four rest meshes. Keep static curvature, thickness
// and skin coordinates out of the animation loop.
const mantaKey = Symbol('manta')
const templates = () => []
function membrane(meshes, large, compact) {
  const level = (large ? 0 : 1) + (compact ? 2 : 0)
  if (meshes[level]) return meshes[level]
  const span = [14, 8, 9, 5][level]
  const chord = [9, 6, 6, 4][level]
  return (meshes[level] = Array.from({ length: span + 1 }, (_, i) => {
    const u = i / span,
      t = (i - 0.5) / span
    const bow =
      0.285 +
      0.047 * Math.exp(-((u - 0.149) ** 2) * 129) -
      0.184 * smooth((u - 0.132) / 0.363) -
      0.442 * u ** 1.65
    const edge = -0.478 + 0.247 * sin(PI * 0.57 * u) + 0.047 * sin(PI * 1.65 * u) - 0.07 * u
    const thickness = (0.022 + 0.109 * Math.exp(-u * u * 18)) * (1 - u ** 3)
    const slope = 1.8 * u * Math.exp(-u * u * 11) + 0.22 * u * u
    const ribs = Array.from({ length: chord + 1 }, (_, j) => {
      const v = j / chord
      const z = bow + (edge - bow) * v
      const curve = sin(PI * v)
      const h = thickness * curve ** 0.72
      const nose = (1 - v * 2) * (0.18 + 1.4 * (1 - curve))
      const uv = (sign) => [(i - 1) / span, ((j - 1) / chord + 0.01) * sign, u, (v + 0.01) * sign]
      const flex = (bow - edge) * 0.38 * u * v
      return {
        z,
        h,
        nose,
        camber: 0.061 * (bow - edge) * curve,
        bend: flex * cos(0.41 * v),
        trail: flex * sin(0.41 * v),
        upper: uv(1),
        lower: uv(-1),
      }
    })
    return { bow, edge, ribs, slope, delay: 1.54 * t, weight: smooth(t * 1.18) }
  }))
}

// Articulate each strip from the previous one, rotating its radius so a
// downstroke cannot stretch the wings. The trailing margin lags the spar.
function spar(mesh, beat, bank) {
  let width = 0,
    lift = 0
  const span = mesh.length - 1
  return mesh.map((rib, i) => {
    const lag = beat - rib.delay
    const stroke = sin(lag)
    // The wing on the inside of a turn recovers earlier.
    const angle = (0.14 + 0.87 * stroke + Math.min(0, bank) * Math.min(0, stroke) * 1.32) * rib.weight
    const s = sin(angle),
      c = cos(angle)
    if (i) {
      width += c / span
      lift += s / span
    }
    return { rib, width, lift, s, c, stroke, recovery: cos(lag) }
  })
}

function wing(quad, point, axis, side, spar, color) {
  let upper, lower
  for (let i = 0; i < spar.length; i++) {
    const {
      rib: { ribs, slope },
      width,
      lift,
      s,
      c,
      stroke,
      recovery,
    } = spar[i]
    const above = [],
      below = []
    for (let j = 0; j < ribs.length; j++) {
      const { z, h, nose, camber, bend, trail } = ribs[j]
      const twist = camber - bend * recovery - trail * stroke
      const y = lift + c * twist
      const x = width - s * twist
      above.push([
        point(side * (x - h * s), y + h * c, z),
        axis(side * (slope * c - s), c + slope * s, nose),
      ])
      below.push([
        point(side * (x + h * s), y - h * c, z),
        axis(side * (slope * c + s), -c + slope * s, nose),
      ])
      if (!i || !j) continue
      for (const surface of sides) {
        const front = surface === 1 ? above : below
        const rear = surface === 1 ? upper : lower
        const a = rear[j - 1],
          b = front[j - 1],
          e = front[j],
          f = rear[j]
        const uv = surface === 1 ? ribs[j].upper : ribs[j].lower
        quad(a[0], b[0], e[0], f[0], color, -28, uv, 1, a[1], b[1], e[1], f[1])
      }
    }
    upper = above
    lower = below
  }
  const tip = spar.at(-1)
  return [side * tip.width, tip.lift, tip.rib.edge]
}

function manta(draw, { at, frame, compact }, id, t, pose) {
  const { quad, billboard, vectors } = draw
  const meshes = instance(draw.renderer ?? draw, mantaKey, templates)
  const { d, x, q, radius, yaw, bank, pitch, phase } = pose
  let altitude = pose.altitude
  const [color, light] = pigments[id]
  const large = radius > 6
  const f = frame(d)
  const wave = phase + t * (large ? 0.052 : 0.077)
  const heading = yaw + Math.atan2(f.s, f.c)
  const s = sin(heading),
    c = cos(heading)
  const sr = sin(bank),
    cr = cos(bank)
  const sp = sin(pitch),
    cp = cos(pitch)
  const section = unitRing(compact ? 3 : large ? 7 : 4)
  const mesh = membrane(meshes, large, compact)
  const wings = sides.map((side) => spar(mesh, wave, bank * side))
  // Bank on the upstroke. On the downstroke the whole animal rises so
  // the lower wing never enters the glider or its chase camera.
  if (q.y > 0) {
    for (let j = 0; j < sides.length; j++)
      for (const {
        width,
        lift,
        rib: { bow, edge },
      } of wings[j]) {
        const low = (lift * cr + sides[j] * width * sr) * cp + Math.min(bow * sp, edge * sp)
        altitude = Math.max(altitude, 9.94 - radius * low)
      }
  }
  const center = at(d, x, q.y + altitude)
  const grade = q.slope + (at(d + 3, x, 0)[1] - at(d - 3, x, 0)[1]) / 6
  let cursor = 0
  const axis = (a, b, h) => {
    const u = a * cr - b * sr,
      v = a * sr + b * cr
    const z = h * cp - v * sp
    const out = vectorAt(vectors, cursor++)
    out[0] = u * c + z * s
    out[1] = v * cp + h * sp
    out[2] = z * c - u * s
    return out
  }
  const point = (a, b, h) => {
    const out = axis(a, b, h)
    const height = out[1] + grade * (out[0] * f.s + out[2] * f.c)
    out[0] = center[0] + radius * out[0]
    out[1] = center[1] + radius * height
    out[2] = center[2] + radius * out[2]
    return out
  }
  for (const [j, side] of sides.entries()) {
    const [u, v, z] = wing(quad, point, axis, side, wings[j], color)
    billboard(point(u, v, z), radius * 0.24, radius * 0.24, undefined, light, 0.91, -9)
    if (large) {
      // The wake curls opposite the fin stroke and thins out in the air.
      const n = compact ? 5 : 10
      const edge = (k, s) =>
        point(
          u - side * k * 0.061 * sin(wave - k),
          v - k * 0.24 * cos(wave - 1.25 - k) + s * 0.052 * (1 - k),
          z - 0.68 * k
        )
      let a = edge(0, -1),
        b = edge(0, 1)
      for (let i = 1; i <= n; i++) {
        const k = i / n
        const c = edge(k, 1),
          e = edge(k, -1)
        quad(a, b, c, e, light, -19, [0, (i - 1) / n, 1, k], 0.54)
        const r = (1 - k) * 0.28
        billboard(e, r, r, undefined, i % 3 ? light : white, (1 - k) * 0.82, -9)
        a = e
        b = c
      }
    }
    // The paired curled cephalic fins are open above the mouth.
    spine(
      quad,
      point,
      axis,
      compact ? 3 : 5,
      section,
      (u) => [
        side * (0.14 + 0.043 * sin(PI * u) - 0.018 * u),
        0.026 + 0.026 * sin(wave - u) * u - 0.092 * sin(PI * u),
        0.217 + 0.235 * u,
        0.056 * (1 - u * 0.94),
      ],
      color,
      light
    )
    if (!compact || large) {
      spine(
        quad,
        point,
        axis,
        large && !compact ? 6 : 4,
        section,
        (u) => [side * 0.19, 0.038, 0.211 + 0.087 * u, 0.039 * sin(PI * u)],
        0x0d1530,
        0x020722,
        0x040e21
      )
      const eye = point(side * 0.222, 0.054, 0.276)
      billboard(eye, 0.021 * radius, 0.021 * radius, undefined, white, 0.96, -4)
    }
  }
  const tail = (u) => [
    0.114 * u * sin(wave * 0.49 - u * 5.7),
    -0.021 + 0.086 * u * sin(wave * 0.72 - u * 5.2),
    -0.4 - u * 0.78,
    0.034 * (1 - u * 0.89),
  ]
  spine(quad, point, axis, large ? 10 : 6, compact ? section : unitRing(5), tail, color, light)
  // A pulse travels down the whip and peels off into drifting motes.
  const n = compact ? 5 : large ? 19 : 8
  for (let i = 0; i < n; i++) {
    const f = mod(t * 0.012 + phase + i * 0.618, 1)
    const [a, b, h] = tail(0.8 + f * 0.62)
    const q = point(a + 0.061 * f * sin(i * 4), b + 0.085 * f * cos(i), h)
    const r = radius * (1 - f) * 0.06
    billboard(q, r, r, undefined, i % 3 ? light : white, 1 - f, -4)
    if (!(i % 3)) billboard(q, r * 5, r * 5, undefined, light, 1 - f, -9)
  }
}

function spray({ quad, billboard }, { at, compact }, f, side, d, u, phase) {
  const n = compact ? 11 : 26
  const y = channel(f, d, water).y - 0.32
  if (u < 1) {
    const steps = compact ? 8 : 16
    const radius = 0.49 + 4.8 * Math.sqrt(u)
    const rim = (a, r) => {
      const z = d + r * cos(a)
      return at(z, side * 28 + r * sin(a), channel(f, z, water).y - 0.23)
    }
    for (let i = 0; i < steps; i++) {
      const a = (tau * i) / steps,
        b = (tau * (i + 1)) / steps
      quad(
        rim(a, radius),
        rim(a, radius + 0.26),
        rim(b, radius + 0.26),
        rim(b, radius),
        white,
        -1,
        undefined,
        0.54 * (1 - u)
      )
    }
  }
  for (let i = 0; i < n; i++) {
    const k = u - 0.18 * Math.abs(sin(5 * i))
    if (k <= 0 || k >= 1) continue
    const a = i * 2.4 + phase
    const x = side * 28 + (1.4 + k * 4.2) * cos(a)
    const h = y + (1.2 + sin(i * 7)) * k * (1 - k) * 6
    const size = 0.15 + 0.84 * Math.abs(cos(i)) * (1 - k)
    billboard(
      at(d + 4.5 * k * sin(a), x, h),
      size,
      size * 1.82,
      undefined,
      i % 3 ? white : 0xaaffff,
      (1 - k) * 0.84,
      -4,
      -cos(a) * 0.63
    )
  }
}

// A juvenile launches beyond the racing line, crosses under the upper
// deck and dives back into open water. The loop closes below the surface.
function breach(draw, world, id, p, f, s, phase, t) {
  const u = mod(phase + t * 0.00321, 1)
  const d = f.start + 25 + 158 * u
  if ((!world.orbit && d < p.d - 11) || !draw.distance(d - p.d, 184)) return
  const side = u < 0.5 ? -f.side : -f.exit
  const q = travel(f, d, water)
  const k = Math.min(u, 1 - u)
  const h = -5 + 14.2 * smooth(k / 0.24)
  const cross = (k - 0.153) / 0.235
  const tween = smooth(cross)
  const drift = q.center + s * 1.3 - side * 28
  const x = side * 28 + drift * tween
  const slope = u < 0.5 ? 1 : -1
  const turn = Math.max(0, 6 * cross * (1 - cross)) / (0.235 * 158)
  const yaw = Math.atan(q.yaw * tween + slope * drift * turn)
  const pitch = slope * 0.55 * (1 - smooth((k - 0.12) / 0.14)) + 0.07 * cos(PI * u)
  if (h > -4.5)
    manta(draw, world, id, t, {
      d,
      x,
      q,
      altitude: h,
      radius: 4.26,
      yaw,
      bank: 0.25 * sin(phase + 12 * u),
      pitch,
      phase,
    })
  if (u > 0.079 && u < 0.25) spray(draw, world, f, side, f.start + 40, (u - 0.079) * 7, phase)
  if (u > 0.872) spray(draw, world, f, side, f.start + 168, (u - 0.872) * 9.4, phase)
}

export function encounters(draw, world, w, p, t) {
  const f = world.orbit
    ? sectionAt(w.track.voyages, w.track.length, p.d, world.ahead, world.behind)
    : junction(w.track, p.d, 161)
  if ((f?.kind !== sky && f?.kind !== water) || (!world.orbit && p.d > f.start + 195)) return
  if(f.kind===water){
    breach(draw,world,w.track.id,p,f,1,f.phase,t)
    if(f.shape===1) breach(draw,world,w.track.id,p,f,-1,f.phase+.5,t)
    return
  }
  const { id } = w.track
  // Figure-eight flight and currents use only the race clock and seed.
  // Both cameras see the same family, even in a split-screen replay.
  const a = f.phase + t * 0.0136
  const d = f.start + 118 + 34 * sin(a)
  const q = travel(f, d, sky)
  const sweep = 2 * a + 0.35 * sin(f.phase)
  const x = q.center + 9.7 * sin(sweep)
  const dx = q.yaw * 34 * cos(a) + 19.4 * cos(sweep)
  const yaw = Math.atan2(dx, 34 * cos(a))
  const bank = 0.44 * sin(a) + 0.083 * sin(a * 3)
  const y = 17.72 + 1.53 * sin(2 * a)
  if ((world.orbit || d >= p.d - 15) && draw.distance(d - p.d, 210))
    manta(draw, world, id, t, {
      d,
      x,
      q,
      altitude: y,
      radius: 10.3,
      yaw,
      bank,
      pitch: 0.113 * sin(a * 3),
      phase: f.phase,
    })
  if (f.shape !== 1) {
    const far = d + 15.5 * f.side * sin(yaw)
    if ((world.orbit || far >= p.d - 8) && draw.distance(far - p.d, 184))
      manta(draw, world, id, t, {
        d: far,
        x: x - f.side * 15.5 * cos(yaw),
        q: travel(f, far, sky),
        altitude: 16.46 + sin(a * 2),
        radius: 4.7,
        yaw: yaw + 0.25 * sin(a),
        bank,
        pitch: 0.12 * cos(a),
        phase: f.phase + 1.4,
      })
  }
}
