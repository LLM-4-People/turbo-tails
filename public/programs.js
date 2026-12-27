// Concurrent shader, texture and portrait jobs can wait for the same
// animation frame. Cancelling the session also settles every waiter.
export function createSchedule(window = globalThis, signal) {
  let pending, frame, cancel
  signal?.addEventListener('abort', () => {
    if (!pending) return
    window.cancelAnimationFrame(frame)
    cancel(signal.reason)
    pending = cancel = undefined
  }, { once: true })
  return function yieldFrame() {
    if (signal?.aborted) return Promise.reject(signal.reason)
    return pending ??= new Promise((resolve, reject) => {
      cancel = reject
      frame = window.requestAnimationFrame(time => {
        pending = cancel = undefined
        resolve(time)
      })
    })
  }
}

// Average real render callbacks over the last complete second and the
// current partial one. No history buffer and no layout work during a race.
export function raceRate() {
  let start, last, count, previous, span
  return {
    reset() { start = undefined },
    draw(now) {
      if (start === undefined || now < last) {
        start = last = now
        count = previous = span = 0
        return
      }
      last = now
      count++
      if (now - start >= 1000) {
        previous = count
        span = now - start
        start = now
        count = 0
      }
    },
    read() {
      if (start !== undefined && span) return 1000 * (previous + count) / (span + last - start)
    },
  }
}

// Each dimension assignment can resize a live backing store. Apply the
// smaller intermediate rectangle first, so a portrait-to-landscape turn
// never asks for a temporary square. Preserve pixels if nothing changed.
export function resizeCanvas(canvas, width, height = width) {
  const w = canvas.width, h = canvas.height
  if (width === w && height === h) return
  const first = width * h < height * w
  if (first && width !== w) canvas.width = width
  if (height !== h) canvas.height = height
  if (!first && width !== w) canvas.width = width
}

export function matchesBuffer(gl) {
  return gl.canvas.width === gl.drawingBufferWidth && gl.canvas.height === gl.drawingBufferHeight
}

export function releaseContext(gl) {
  if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext()
}

function shader(gl, cache, type, source) {
  if (cache.has(source)) return cache.get(source)
  const stage = gl.createShader(type)
  if (!stage) throw Error('Shader unavailable')
  cache.set(source, stage)
  gl.shaderSource(stage, source)
  gl.compileShader(stage)
  return stage
}

function finishLink(gl,{program,vs,fs}) {
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw Error(
      [gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs), gl.getProgramInfoLog(program)].join(' ')
    )
  }
  gl.detachShader(program, vs)
  gl.detachShader(program, fs)
  const vars = new Map()
  const uniform = (key) => {
    if (!vars.has(key)) vars.set(key, gl.getUniformLocation(program, key))
    return vars.get(key)
  }
  uniform.program = program
  uniform.use = () => gl.useProgram(program)
  return uniform
}

export async function link(gl, sources, yieldFrame = createSchedule()) {
  // The terrain programs share one vertex shader. Compile each stage once
  // within this context, then keep only the linked programs for the race.
  const ext = gl.getExtension('KHR_parallel_shader_compile')
  const vertices = new Map(), fragments = new Map()
  const jobs = [], linked = []
  try {
    for (const [v, f] of sources) {
      const vs = shader(gl, vertices, gl.VERTEX_SHADER, v)
      const fs = shader(gl, fragments, gl.FRAGMENT_SHADER, f)
      const program = gl.createProgram()
      if (!program) throw Error('Program unavailable')
      const job = { program, vs, fs }
      jobs.push(job)
      gl.attachShader(program, vs)
      gl.attachShader(program, fs)
      gl.linkProgram(program)
      if (!ext) {
        // A synchronous status query can drain the graphics queue.
        // Allow only one outstanding link per paint on this path.
        await yieldFrame()
        linked.push(finishLink(gl, job))
      }
    }
    if (ext) {
      do {
        await yieldFrame()
        if (gl.isContextLost()) throw Error('WebGL context lost on startup')
      } while (jobs.some(({ program }) => !gl.getProgramParameter(program, ext.COMPLETION_STATUS_KHR)))
      for (const job of jobs) linked.push(finishLink(gl, job))
    }
    linked.at(-1)?.use()
    return linked
  } catch (error) {
    for (const { program } of jobs) gl.deleteProgram(program)
    throw error
  } finally {
    for (const cache of [vertices, fragments])
      for (const stage of cache.values()) gl.deleteShader(stage)
  }
}
