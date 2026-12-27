import { biomeFor, routes } from './catalog.js'
import { link } from './programs.js'
import { courseGround } from './shaders.js'

// A single optional program per context. Compilation and the real draw are
// separate steps: only a preview frame may start either, or adopt the result.
// Call this once before the first seat. Neither seat waits on the GPU.
export function groundProgram(gl, approved, yieldFrame, warm) {
  let current, busy, parallel
  async function prepare(job) {
    busy = true
    let frames = 90
    async function wait() {
      await yieldFrame()
      if (current !== job || !--frames) throw Error()
    }
    try {
      if (!job.loc) {
        const [loc] = await link(gl, [courseGround(job.course)], wait)
        if (current === job) job.loc = loc
        else gl.deleteProgram(loc.program)
      } else {
        job.ready = await warm(job.loc, wait)
      }
    } catch {
      if (!job.loc && current === job) gl.getError()
      job.ready = false
    } finally {
      if (current === job && (!job.loc || job.ready === false)) {
        if (job.loc) gl.deleteProgram(job.loc.program)
        job.loc = null
      }
      busy = false
    }
  }
  return (track, preview, now) => {
    const course = track?.circuit
    const valid = track && approved(course) && track.id === biomeFor(course) &&
      !!track.world === !!routes[course].world
    if (!valid || current?.course !== course) {
      if (current?.loc) gl.deleteProgram(current.loc.program)
      current = valid ? { course, after: now + 240 } : null
    }
    if (current && preview && !busy && now >= current.after) {
      if (current.ready) current.active = current.loc
      else if (current.loc !== null && (parallel ??= !!gl.getExtension('KHR_parallel_shader_compile'))) {
        prepare(current)
      }
    }
    return current?.active
  }
}
