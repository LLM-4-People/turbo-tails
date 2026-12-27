import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lighting, pipeline, shadowEdge } from '../public/lighting.js'

test('slope bias is confined to the caster pass and reset for the next seat', () => {
  const calls = []
  const ignore = () => {}
  let width, offset = false, slope
  const gl = new Proxy({
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    polygonOffset(factor) { slope = factor },
    enable(key) { if (key === gl.POLYGON_OFFSET_FILL) offset = true },
    disable(key) { if (key === gl.POLYGON_OFFSET_FILL) offset = false },
    viewport(x,y,w) { width = w },
  }, { get: (state,key) => state[key] ?? (/^[A-Z_0-9]+$/.test(key) ? key : ignore) })
  const program = Object.assign(key => key, { use: ignore })
  const log = stage => calls.push([stage,width,offset])
  const run = pipeline(gl,[program,program,program],() => log('geometry'))
  const seat = {
    count: 12, total: 18, rect: [0,0,960,540], sunPosition: [0,0,0],
    light: [0,1,0], lens: [1,1,0,0], exposure: [0,0], racers: log, drawBatch: () => log('scene'),
  }
  run({ ...seat, reflects: true })
  run({ ...seat, compact: true, reflects: false })
  assert.ok(slope > 0 && !offset)
  assert.deepEqual(calls,[
    ['geometry',shadowEdge,true],[1,shadowEdge,true],
    ['geometry',320,false],[2,320,false],
    ['scene',960,false],[0,960,false],['scene',960,false],
    ['geometry',shadowEdge/2,true],[1,shadowEdge/2,true],
    ['scene',960,false],[0,960,false],['scene',960,false],
  ])
})

test('all shadow and reflection materials stay within the shared sampler budget', () => {
  assert.equal(lighting.match(/texture(?!Size)\w*\(shade,/g)?.length,4)
  assert.equal(lighting.match(/texture(?!Size)\w*\(bounce,/g)?.length,1)
})
