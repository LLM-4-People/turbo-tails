import { browserSession } from './browser-session.js'

// Exercise the very same packed fixture on the browser's WebGL2 path.
// Use its normal program linker and vertex layout, but no game session.
export async function browserProof({ id, data }) {
  const { browser, url, close } = await browserSession()
  try {
    const page = await browser.newPage()
    await page.route(url + '/', route => route.fulfill({ contentType:'text/html', body:'<!doctype html>' }))
    await page.goto(url)
    const rows = await page.evaluate(async job => {
      const { link, releaseContext } = await import('/programs.js')
      const { bindSurface } = await import('/stream.js')
      const canvas = document.createElement('canvas')
      const gl = canvas.getContext('webgl2', { depth:false, antialias:false })
      if (!gl) throw Error('WebGL2 unavailable')
      const bytes = text => Uint8Array.from(atob(text), char => char.charCodeAt(0))
      const weather = bytes(job.weather)
      const tex = gl.TEXTURE_2D
      function texture(unit, size, data, mipmap = false) {
        gl.activeTexture(gl.TEXTURE0 + unit)
        const handle = gl.createTexture()
        gl.bindTexture(tex, handle)
        const depth = unit === 1
        gl.texImage2D(tex, 0, depth ? gl.DEPTH_COMPONENT24 : gl.RGBA8, size.width, size.height, 0,
          depth ? gl.DEPTH_COMPONENT : gl.RGBA, depth ? gl.UNSIGNED_INT : gl.UNSIGNED_BYTE, data)
        gl.texParameteri(tex, gl.TEXTURE_MIN_FILTER, mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
        if (unit !== 0) {
          gl.texParameteri(tex, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
          gl.texParameteri(tex, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        }
        if (depth) gl.texParameteri(tex, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
        if (mipmap) gl.generateMipmap(tex)
        return handle
      }
      const count = job.poses.reduce((n,p) => n + p.width*p.height, 0)
      const buffers = Array.from({length:3}, () => new Uint8Array(count * 4))
      async function fingerprint(data) {
        const sum = await crypto.subtle.digest('SHA-256', data)
        return Array.from(new Uint8Array(sum), n => n.toString(16).padStart(2,'0')).join('')
      }
      function render(loc, course, pose, output) {
        const route = job.courses[course]
        loc.use()
        const ints = { course, circuit:route.circuit, themed:+!!route.world, reflection:+!!pose.front[0],
          shade:1, bounce:3, skies:4, vistas:4, surfaces:4, tempest:4 }
        for (const [key, value] of Object.entries(ints)) gl.uniform1i(loc(key), value)
        for (const [key, value] of Object.entries({ ...route.vectors, ...pose }))
          if (Array.isArray(value)) gl['uniform' + value.length + 'fv'](loc(key), value)
        gl.viewport(0,0,pose.width,pose.height)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.drawElements(gl.TRIANGLES,96,gl.UNSIGNED_SHORT,0)
        gl.readPixels(0,0,pose.width,pose.height,gl.RGBA,gl.UNSIGNED_BYTE,output)
        if (gl.getError() || gl.isContextLost()) throw Error('Ground readback failed')
      }
      try {
        const size = { width:256, height:256 }
        texture(0,size,weather,true)
        texture(1,{width:16,height:16},Uint32Array.from({length:256}, (_,i) => (i%17)*0x0fffffff))
        texture(3,size,weather)
        texture(4,size,weather,true)
        gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, texture(2,job.poses.at(-1),null), 0)
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
          throw Error('Incomplete ground framebuffer')
        const indices = Uint16Array.from({length:96}, (_,i) => 4*Math.floor(i/6)+[0,1,2,0,2,3][i%6])
        for (const [type, data] of [[gl.ARRAY_BUFFER,bytes(job.vertices)], [gl.ELEMENT_ARRAY_BUFFER,indices]]) {
          gl.bindBuffer(type, gl.createBuffer())
          gl.bufferData(type, data, gl.STATIC_DRAW)
        }
        bindSurface(gl)
        const rows = job.courses.map(() => [])
        for (const [form, baseline] of job.forms.entries()) {
          const [base] = await link(gl,[baseline])
          const common = gl.getParameter(gl.CURRENT_PROGRAM)
          for (const [course, route] of job.courses.entries()) {
            const [trial] = await link(gl,[[baseline[0],route.sources[form]]])
            const candidate = gl.getParameter(gl.CURRENT_PROGRAM)
            let offset = 0, changed = 0
            for (const pose of job.poses) {
              const end = offset + 4*pose.width*pose.height
              for (const [i, program] of [base,base,trial].entries())
                render(program,course,pose,buffers[i].subarray(offset,end))
              const [a,,b] = buffers
              let lo = 255, hi = 0
              for (let i = offset; i < end; i += 4) {
                if (!a[i+3]) throw Error('Incomplete control')
                lo = Math.min(lo,a[i])
                hi = Math.max(hi,a[i])
                if (a[i]!==b[i] || a[i+1]!==b[i+1] || a[i+2]!==b[i+2] || a[i+3]!==b[i+3]) changed++
              }
              if (hi-lo <= 20) throw Error('Blank control')
              offset = end
            }
            gl.useProgram(null)
            gl.deleteProgram(candidate)
            const [reference,control,variant] = await Promise.all(buffers.map(fingerprint))
            rows[course].push({ course, form, draws:3*job.poses.length, pixels:count, changed,
              reference, control, trial:variant })
          }
          gl.deleteProgram(common)
        }
        return rows
      } finally {
        releaseContext(gl)
      }
    }, data)
    return { id, renderer:'WebGL2', rows }
  } finally {
    await close()
  }
}
