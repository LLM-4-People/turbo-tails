import assert from 'node:assert/strict'

// Render a sub-texel sweep against a sharp, half-lit depth field. The
// expected result is the analytic integral of a translating tent.
export async function checkLighting(page) {
  const pixels = await page.evaluate(async () => {
    const { coordinates, lighting } = await import('/lighting.js')
    const { link, releaseContext } = await import('/programs.js')
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 1
    const gl = canvas.getContext('webgl2',{ antialias: false })
    const vertex = `#version 300 es
${coordinates}
flat out float valid;
void main(){
  vec3 v=vec3(2.,1.,4.);
  vec3 n=vec3(-plane.y,1.,-plane.z);
  float h=dot(n,v)-plane.x;
  vec3 p=v;
  float above=reflectPoint(p,true);
  float below=reflectPoint(p,true);
  vec3 contact=v-vec3(0.,h,0.);
  vec3 q=contact;
  reflectPoint(q,false);
  float error=abs(above-h)+abs(below+h)+length(p-v)+length(contact-q);
  vec3 mirrored=v;
  reflectPoint(mirrored,false);
  error+=length(cross(mirrored-v,n));
  valid=float(error<.0001);
  gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);
}`
    const fragment = `#version 300 es
precision highp float;
vec3 lightDir=vec3(0.,1.,0.),sun=vec3(1.),view;
${lighting}
flat in float valid;
out vec4 pixel;
void main(){
  float x=gl_FragCoord.x/8.-2.;
  float lit=sunlight(vec3(x*67./8.,0.,29.));
  vec3 sky=vec3(.3);
  view=vec3(-.5,0.,1.);
  vec3 solid=reflected(0.,sky);
  view.x=.5;
  vec3 clear=reflected(0.,sky);
  view.x=0.;
  vec3 seam=reflected(0.,sky);
  float clean=float(length(clear-sky)<.001 && length(seam-(solid+sky)*.5)<.01 && length(solid-sky)>.2);
  pixel=vec4(lit,valid,clean,1.);
}`
    try {
      const [loc] = await link(gl,[[vertex,fragment]])
      gl.uniform3f(loc('plane'),-2,.18,-.13)
      gl.uniform4fv(loc('lens'),[1,1,0,0])
      gl.uniform1i(loc('reflection'),1)
      const tex = gl.TEXTURE_2D
      for (const slot of [0,1]) {
        gl.activeTexture(gl.TEXTURE0+slot)
        gl.bindTexture(tex,gl.createTexture())
        gl.texParameteri(tex,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
        gl.texParameteri(tex,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
        if (slot) {
          gl.uniform1i(loc('bounce'),slot)
          gl.texImage2D(tex,0,gl.RGBA,2,1,0,gl.RGBA,gl.UNSIGNED_BYTE,
            new Uint8Array([255,255,255,255,0,0,0,0]))
        } else {
          gl.uniform1i(loc('shade'),slot)
          gl.texParameteri(tex,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
          gl.texImage2D(tex,0,gl.DEPTH_COMPONENT24,8,8,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,
            Uint32Array.from({length:64},(_,i) => (i%8)>=4 ? 0xffffffff : 0))
        }
      }
      gl.drawArrays(gl.TRIANGLES,0,3)
      const out = new Uint8Array(128)
      gl.readPixels(0,0,32,1,gl.RGBA,gl.UNSIGNED_BYTE,out)
      if (gl.getError()) throw Error('Shadow and mirror readback failed')
      return [...out]
    } finally {
      releaseContext(gl)
    }
  })
  const edge = x => Math.max(0,Math.min(1,x))
  for (let i = 0; i < pixels.length; i += 4) {
    const x = (i/4+.5)/8 - 1.5
    const lit = (edge(x+1)+2*edge(x)+edge(x-1))*.25
    assert.ok(Math.abs(pixels[i]-255*lit)<4,'Shadow step '+i/4+' returned '+pixels[i]+' expected '+255*lit)
    assert.equal(pixels[i+1],255,'Inclined mirror preserves contact, height and reflection axis')
    assert.equal(pixels[i+2],255,'Half-covered reflection must preserve reflected colour')
  }
  await checkGrade(page)
}

// Hold the bloom and shaft mask constant across a warm sky. A visible
// sun must dazzle the centre without bleaching the rest of the panorama.
async function checkGrade(page) {
  const [sky, glare, exit] = await page.evaluate(async () => {
    const { passes } = await import('/lighting.js')
    const { link, releaseContext } = await import('/programs.js')
    const canvas = document.createElement('canvas')
    canvas.width = 17
    canvas.height = 1
    const gl = canvas.getContext('webgl2', { antialias: false })
    try {
      const [loc] = await link(gl, [passes.at(-1)])
      const tex = gl.TEXTURE_2D
      function sample(slot, name, color) {
        gl.activeTexture(gl.TEXTURE0 + slot)
        gl.bindTexture(tex, gl.createTexture())
        gl.texParameteri(tex, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
        gl.texImage2D(tex, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(color))
        gl.uniform1i(loc(name), slot)
      }
      sample(0, 'scene', [218,204,133,255])
      sample(1, 'glow', [171,140,53,255])
      gl.uniform4f(loc('weather'), 0, 0, 0, 16/9)
      function frame(visible, film) {
        gl.uniform3f(loc('sunPosition'), .5, .5, visible)
        gl.uniform3f(loc('exposure'), 0, film, 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        const row = new Uint8Array(canvas.width * 4)
        gl.readPixels(0, 0, canvas.width, 1, gl.RGBA, gl.UNSIGNED_BYTE, row)
        if (gl.getError()) throw Error('Grade readback failed')
        return { center: [...row.slice(32,35)], side: [...row.slice(8,11)] }
      }
      return [frame(0,0), frame(1,0), frame(0,1)]
    } finally {
      releaseContext(gl)
    }
  })
  assert.ok(sky.center[0] < 251 && sky.center[0] > sky.center[1] + 4, 'Sunlit sky lost its warm highlights')
  assert.ok(glare.center.every(channel => channel > 230), 'Missing direct sun glare')
  assert.ok(glare.side.every((channel,i) => Math.abs(channel - sky.side[i]) < 12), 'Glare washed out the opposite side')
  assert.ok(exit.center.every(channel => channel > 230), 'Missing tunnel exit flash')
}
