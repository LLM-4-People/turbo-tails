import { tau } from './math.js'

// Cross sections are fixed model data. A repeated end point closes
// each strip and keeps the texture seam on the same two triangles.
const rings = Object.fromEntries([3, 4, 5, 6, 7, 8, 10, 11, 12, 14, 16, 18, 20, 24, 36].map(steps => [
  steps, Object.freeze(Array.from({ length: steps + 1 }, (_, i) => {
    const angle = (i * tau) / steps
    return Object.freeze([Math.cos(angle), Math.sin(angle)])
  })),
]))
export const unitRing = steps => rings[steps]

// Only immediate renderers lend their scratch storage. Retained meshes
// and oversized components always receive independent coordinates.
const vectorLimit = 4096
export function vectorAt(vectors, index) {
  if (!vectors || index >= vectorLimit) return [0, 0, 0]
  return vectors[index] ??= [0, 0, 0]
}
