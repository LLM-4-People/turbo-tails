import { tau } from './math.js'
import { horizonAspect, skyFrames } from './world-sky.js'

// Bearings are centred panorama coordinates. For diffuse skies, use the
// brightest cloud opening. The later scenes have a painted source already.
export const canyon = { left:.15, rise:.8, fall:.68, shift:.16 }
export const canyonCuts = [canyon.left, canyon.left+canyon.shift/canyon.rise, 1-canyon.shift/canyon.fall]
export const canyonSample = u => u + Math.max(0, Math.min(canyon.rise*(u-canyon.left), canyon.fall*(1-u), canyon.shift))
const lamps = [
  [.012,.36], [.395-canyon.shift,.462], [.35,.21], [-.21,.17], [.284,.31], [.33,.08],
  [-.133,.346], [.24,.38], [.17,.28], [-.21,.23], [.284,.32], [-.25,.36],
]
export const sources = skyFrames.map((row,i) => lamps[i] ?? [row[1]/horizonAspect,row[2]])
export const skyTravel = .066, skyScale = 175
export const skyOffset = turn => skyTravel * (4 / tau) * Math.atan(turn * (tau / (4 * skyScale)))
export const hazeDepth = .000029, hazeMix = .93

// Keep elevation independent of screen shape and the half-width split
// lens. Even low suns need to clear the shadow projector's grazing angle.
export function lightDirection({ sin, cos }, course, offset, out) {
  const source = sources[course]
  const x = (source[0] - offset) * horizonAspect
  const y = 1.3 - 1.75 * source[1]
  const z = 1 / Math.sqrt((1+x*x)*(1+y*y))
  out[0] = (x*cos - sin) * z
  out[1] = y / Math.sqrt(1+y*y)
  out[2] = (x*sin + cos) * z
  return out
}

// Two broad sky panels and the narrow warm ridge where they meet. A
// rolling normal carries the reflection continuously from body to wing.
// Preserve the energy of fine lines when a moving panel is a pixel wide.
export const clearCoat = `
// @glsl
vec3 finishLight(vec3 ray,vec3 light,vec3 sky){
  float h=ray.y+.12*dot(ray.xz,light.xz);
  float w=min(.34,fwidth(h));
  float ridge=abs(h-.38);
  float line=(1.-smoothstep(.012,.061+w,ridge))*.055/(.055+w);
  float panel=1.-smoothstep(.036,.225,abs(h-.29));
  float edge=abs(ray.x-.23*ray.z+.18*h-.53*light.x);
  float side=(1.-smoothstep(.03,.18,edge))*smoothstep(-.07,.47,h);
  return (.345*panel+.29*side)*(vec3(.56,.68,.81)+sky*.29)+vec3(.51,.438,.35)*line;
}
// @endglsl
`
