import assert from 'node:assert/strict'

// Read the actual ground shader on a controlled strip of neutral aggregate.
// Isolating it from course fog, post-processing and moving actors lets us
// compare lighting directions without relaxing the dry-road mirror check.
export async function checkPavement(page) {
  const result = await page.evaluate(async () => {
    const { link, releaseContext } = await import('/programs.js')
    const { family, materials } = await import('/shaders.js')
    const { courseOfName } = await import('/world-material.js')
    const [,ground] = materials[Math.log2(family(0))]
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 4
    const gl = canvas.getContext('webgl2', { antialias: false })
    const vertex = `#version 300 es
      out vec2 uv;
      out vec3 view;
      out vec3 normal;
      uniform float bank;
      uniform float distanceToEye;
      void main(){
        vec2 q=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
        uv=vec2(.24*q.x,7.+.06*q.y);
        view=vec3(uv.x,-3.+bank*uv.x,uv.y+distanceToEye);
        normal=vec3(0.);
        gl_Position=vec4(q,0.,1.);
      }`
    const fragment = ground.slice(0,ground.lastIndexOf('void main()')) + `
      uniform float rainStrength;
      void main(){
        pixel=vec4(floorColor(0,vec3(0.),false,vec3(1.),rainStrength),1.);
      }`
    try {
      const [loc] = await link(gl,[[vertex,fragment]])
      gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([96,96,96,255]))
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
      gl.uniform3f(loc('sun'),1,1,1)
      gl.uniform3f(loc('trimLight'),1,.3,.1)
      gl.uniform3f(loc('roadTone'),.5,.4,.3)
      const strip = new Uint8Array(canvas.width*4)
      function paint(x,z,wet = 0) {
        gl.uniform3f(loc('lightDir'),x,Math.sqrt(1-x*x-z*z),z)
        gl.uniform1f(loc('rainStrength'),wet)
        gl.drawArrays(gl.TRIANGLES,0,3)
        gl.readPixels(0,1,canvas.width,1,gl.RGBA,gl.UNSIGNED_BYTE,strip)
        if (gl.getError()) throw Error('Pavement readback failed')
        return strip.filter((_,i) => i%4 === 0)
      }
      function delta(first,last,from=0,to=first.length) {
        let sum=0
        for(let i=from;i<to;i++) sum += first[i]-last[i]
        return sum/(to-from)
      }
      const dry=delta(paint(0,.9),paint(0,-.9))
      const wet=delta(paint(0,.9,1),paint(0,-.9,1))
      gl.uniform1f(loc('bank'),.32)
      const slope=delta(paint(-.8,0),paint(.8,0))
      gl.uniform1f(loc('bank'),0)
      gl.uniform1i(loc('course'),courseOfName('tiny'))
      gl.uniform1i(loc('themed'),1)
      // The plank cut is at x=0. Opposite lips catch opposite light.
      const left=paint(-.8,0), right=paint(.8,0)
      const west=delta(left,right,30,40), east=delta(left,right,56,66)
      gl.uniform1f(loc('distanceToEye'),60)
      const far=delta(paint(-.8,0),paint(.8,0),30,40)
      return { dry, wet, slope, west, east, far }
    } finally {
      releaseContext(gl)
    }
  })
  assert.ok(Math.abs(result.dry)<1, 'Flat dry pavement must stay matte')
  assert.ok(result.wet>15, 'Standing rainwater catches the sun')
  assert.ok(result.slope>8, 'The bank facing the light must brighten')
  assert.ok(result.west < -6 && result.east > 6, 'Plank bevels face in opposite directions')
  assert.ok(Math.abs(result.far)<1, 'Distant panel edges must stop flashing')
}
