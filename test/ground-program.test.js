import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as settle } from 'node:timers/promises'
import { biomeFor, routes } from '../public/catalog.js'
import { cameraFor } from '../public/camera.js'
import { createGame } from '../public/game.js'
import { courseApproved } from '../public/ground-approval.js'
import { groundProgram } from '../public/ground-program.js'
import { recipeFor } from '../public/ground-recipe.js'
import { renderTarget } from './render-target.js'

const course = circuit => ({ circuit, id: biomeFor(circuit), world: routes[circuit].world })
const room = course(12), forest = course(5)

function trial(mode) {
  const live = new Set()
  const state = { compiled: 0, warmed: 0, polls: 0, extensions: 0, live }
  const gl = new Proxy({
    getExtension(){
      state.extensions++
      return mode === 'sync' ? null : { COMPLETION_STATUS_KHR: 2 }
    },
    createShader: () => ({}),
    createProgram() {
      const handle = ++state.compiled
      live.add(handle)
      return handle
    },
    deleteProgram(handle) { assert(live.delete(handle)) },
    LINK_STATUS: 1,
    getProgramParameter: (_, flag) => flag === 2 ? mode !== 'slow' : mode !== 'bad',
    isContextLost: () => mode === 'lost',
  }, { get: (target,key) => target[key] ?? (() => {}) })
  const warm = async (loc,wait) => {
    assert(live.has(loc.program))
    state.warmed++
    do { await wait() } while(mode === 'fence')
    if (mode === 'error') throw Error('Rejected warmup')
    return mode !== 'precision'
  }
  state.pick = groundProgram(gl, id => id === 5 || id === 12, async () => { state.polls++ }, warm)
  return state
}

test('course ground warms only after a stable eligible preview and promotes before both seats', async () => {
  const state = trial()
  const pick = state.pick
  for (const t of [0,400]) for (const invalid of [course(7), { ...room, id:2 }, { ...room, world:null }])
    assert.equal(pick(invalid,true,t), undefined)
  assert.equal(state.extensions, 0)
  for (const t of [500,900]) assert.equal(pick(room,false,t), undefined)
  assert.equal(state.compiled, 0)
  pick(forest,true,920)
  pick(room,true,1000)
  pick(room,true,1150)
  assert.equal(state.compiled,0)
  assert.equal(pick(room,true,1300),undefined)
  await settle()
  assert.equal(state.compiled,1)
  assert.equal(pick(room,false,1400),undefined)
  assert.equal(state.warmed,0)
  assert.equal(pick(room,true,1450),undefined)
  await settle()
  assert.equal(pick(room,false,1600),undefined,'no promotion while driving')
  const loc = pick(room,true,1700)
  assert.equal(loc.program,1)
  for (let i=0;i<50;i++) assert.equal(pick(room,false,2000+i),loc)
  assert.equal(state.warmed,1)
  assert.equal(pick(null,false,2500),undefined)
  assert.equal(state.live.size,0)
})

test('stale programs cannot be warmed or adopted after switching course or disposal', async () => {
  for(const stop of ['link','warm','ready']) {
    const {pick,live} = trial()
    pick(room,true,0)
    pick(room,true,400)
    if (stop !== 'link') {
      await settle()
      pick(room,true,450)
      if (stop === 'ready') {
        await settle()
        assert.equal(pick(room,true,500).program,1)
      }
    }
    assert.equal(pick(forest,true,600),undefined)
    await settle()
    assert.equal(live.size,0)
    for(const t of [900,950]){
      pick(forest,true,t)
      await settle()
    }
    assert.equal(pick(forest,true,1050).program,2)
    pick()
    assert.equal(live.size,0)
  }
})

test('unsupported, rejected, stalled or lost graphics jobs stay on standard ground without retries', async () => {
  for(const mode of ['sync','slow','fence','lost','bad','error','precision']){
    const state = trial(mode)
    for (let t=0;t<4000;t+=300) {
      assert.equal(state.pick(room,true,t),undefined,mode)
      await settle()
    }
    assert.equal(state.live.size,0,mode)
    assert.equal(state.compiled,mode==='sync'?0:1,mode)
    assert(state.warmed<=1 && state.polls<=91)
    if(mode==='sync')assert.equal(state.extensions,1)
  }
})

test('release program gate, scissored prewarm, palette switch and resize agree across seats', async t => {
  const approved = [...routes.keys()].filter(courseApproved)
  const circuit = approved.find(id => recipeFor(id) !== 7) ?? approved[0] ?? -1
  const w=createGame(255,{ circuit:circuit<0?12:circuit, racers:4 },[{},{}])
  let now=0, links=0, current, testing=false, scissored=false, probes=0, trialDraws=0, palette=0
  const target = await renderTarget({
    SCISSOR_TEST: 59, QUERY_RESULT_AVAILABLE: 60, QUERY_RESULT:61,
    getExtension: name => name==='KHR_parallel_shader_compile'?{COMPLETION_STATUS_KHR:99}:null,
    createQuery: () => ({}),
    getQueryParameter: (_,p)=> p===60?true:false,
    createProgram: () => ++links,
    useProgram: p => {current=p},
    beginQuery() { testing=true; probes++ },
    endQuery() { testing=false },
    enable(cap) { if(cap===59)scissored=true },
    disable(cap) { if(cap===59)scissored=false },
  },{ now:()=>now })
  t.after(()=>target.dispose())
  const {gl,gpu,canvas} = target
  const candidate=links+1
  const selectors = { course:circuit, circuit:biomeFor(circuit), themed:!!w.track.world }
  const supplied = {}
  gl.uniform1i=(key,value)=>{
    if(current===candidate && Object.hasOwn(selectors,key))supplied[key]=value
  }
  gl.drawElements=()=>{
    assert.equal(testing,scissored)
    if(current===candidate&&!testing)trialDraws++
  }
  gl.uniform3fv=loc=>{if(current===candidate&&loc==='haze')palette++}
  for (now=0;now<1000;now+=100){
    assert(gpu.frame(canvas.width,canvas.height,w.track,2,true,true))
    assert(!scissored)
    await settle()
  }
  const extra=Number(circuit>=0)
  assert.equal(probes,1+extra)
  assert.equal(links,candidate-1+extra)
  const draw = enabled => {
    assert(gpu.frame(canvas.width,canvas.height,w.track,2,enabled,false))
    for (const p of w.players.slice(0,2)) {
      trialDraws=0
      gpu.view(p.id,true,false,w,p,640,cameraFor(w.track,p))
      assert.equal(trialDraws>0,enabled&&!!extra)
    }
  }
  draw(true)
  canvas.width=1024
  draw(true)
  draw(false)
  assert.equal(palette,extra)
  // Unlike a real GL compiler this mock exposes a location for every
  // selector, allowing us to check all remaining uniforms at the same time.
  if (extra) assert.deepEqual(supplied, selectors)
})
