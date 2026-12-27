import { surfaceInputs } from './stream.js'
// The camera uses the same clip coordinates for every surface. Round
// the constant sky Z like its float32 vertices before mapping to [0, 1].
const depthScale = 1.001, depthOffset = .55
export const clipDepth = z => `${z}*${depthScale}-${depthOffset}`
export const skyDistance = 494
const skyZ = Math.fround(skyDistance * Math.fround(depthScale) - depthOffset)
const skyDepth = .5 + .5 * skyZ / skyDistance

// Cast in camera space. Each split viewport reuses the same depth and
// reflection targets, so lights and reflections never leak across the seam.
const shadowCoordinates = `
// @glsl
vec3 shadowCoord(vec3 p,vec3 light){
  vec2 q=p.xz-p.y*light.xz/light.y;
  return vec3((q-vec2(0.,29.))/vec2(67.,84.)+.5,.68-p.y/62.);
}
// @endglsl
`
// Clip only falling vehicles against the mirror. Its local road plane
// does not describe the surrounding hills or a neighbouring deck.
export const coordinates = shadowCoordinates + `
// @glsl
uniform vec3 plane;
float reflectPoint(inout vec3 p,bool falling){
  // Reflect about the inclined surface normal so tyre contact is fixed.
  vec3 n=vec3(-plane.y,1.,-plane.z);
  float h=dot(n,p)-plane.x;
  p-=n*(2.*h/dot(n,n));
  return falling?h:0.;
}
// @endglsl
`
export const artSampling = grid => `
// @glsl
uniform sampler2D atlas;
${grid?'uniform sampler2D grid2;':''}
uniform sampler2D wilds;
vec4 coverage(vec4 tint){
  if(tint.a>=0.)return tint;
  float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  if(noise>=-tint.a)discard;
  return vec4(tint.rgb,1.);
}
vec4 sprite(int m,vec2 uv){
  ${grid?'if(m==-7 && uv.y>948./2048.)return texture(grid2,uv*(2048./948.)-vec2(0.,1.));':''}
  if(m==-10 && uv.x>1.)return texture(wilds,uv-vec2(1.,0.));
  return texture(atlas,uv);
}
// @endglsl
`
export const lighting = `
// @glsl
${shadowCoordinates}
uniform highp sampler2DShadow shade;
uniform sampler2D bounce;
uniform vec4 lens;
uniform float skyOffset;
uniform bool reflection;
float sunlight(vec3 p){
  vec3 s=shadowCoord(p,lightDir);
  vec2 edge=abs(s.xy-.5);
  float fade=1.-smoothstep(.35,.497,max(edge.x,edge.y));
  if(fade<=0.)return 1.;
  // Linear depth comparisons fold a separable tent into four taps.
  // Keeping the weights continuous at cell edges avoids crawling shadows.
  vec2 size=vec2(textureSize(shade,0));
  vec2 f=fract(s.xy*size-.5);
  vec2 w=1.+2.*f;
  vec2 lo=s.xy+((f-1.)/(4.-w)-f)/size;
  vec2 hi=s.xy+(1.+f/w-f)/size;
  float z=s.z-.00028;
  vec2 row=mix(vec2(texture(shade,vec3(lo,z)),texture(shade,vec3(lo.x,hi.y,z))),
               vec2(texture(shade,vec3(hi.x,lo.y,z)),texture(shade,vec3(hi,z))),w.x*.25);
  return mix(1.,mix(row.x,row.y,w.y*.25),fade);
}
vec3 reflected(float ripple,vec3 sky){
  if(!reflection)return sky;
  vec2 p=vec2(view.x-lens.w*view.y,view.y+lens.w*view.x);
  vec2 uv=.5+.5*(p*lens.xy/view.z+vec2(0.,lens.z));
  uv+=vec2(.28,1.)*(ripple/(1.+.014*view.z));
  vec4 c=texture(bounce,uv);
  // The filtered mirror already contains premultiplied edge coverage.
  // Fade clamped borders into sky and retain the local colour of the light.
  vec2 edge=abs(uv-.5);
  float weight=1.-smoothstep(.46,.5,max(edge.x,edge.y));
  vec3 tint=vec3(.77,.8,.85)+.14*sky+.14*sun*lightDir.y;
  return sky+weight*(c.rgb*tint-sky*c.a);
}
// @endglsl
`

const cast = `#version 300 es
// @glsl
${surfaceInputs}
out vec2 uv;
out vec4 color;
out float clearance;
flat out int material;
uniform vec3 lightDir;
uniform vec4 lens;
uniform bool mirrorView;
${coordinates}
void main(){
  vec3 p=point;
  clearance=0.;
  bool falling=readSurface(material,uv,color);
  int m=material;
  if(m==-3 || m>=0 || m==-47 || (m<=-60 && m!=-65) || (color.a>=0. && color.a<.65)){
    gl_Position=vec4(3.,3.,3.,1.);
  }else if(mirrorView){
    clearance=reflectPoint(p,falling);
    vec2 screen=vec2(p.x-lens.w*p.y,p.y+lens.w*p.x);
    gl_Position=vec4(screen*lens.xy+vec2(0.,lens.z*p.z),${clipDepth('p.z')},p.z);
  }else{
    gl_Position=vec4(shadowCoord(p,lightDir)*2.-1.,1.);
  }
// @endglsl
}`
const cutout = `#version 300 es
// @glsl
precision highp float;
in vec2 uv;
in vec4 color;
in float clearance;
flat in int material;
${artSampling(true)}
out vec4 pixel;
void main(){
  if(clearance<0.)discard;
  int m=material;
  vec4 c=coverage(color);
  if(m==-10||m==-7||m==-2){
    c*=sprite(m,uv);
    if(c.a<.44)discard;
  }
  pixel=vec4(c.rgb,1.);
// @endglsl
}`
const screen = `#version 300 es
// @glsl
out vec2 uv;
void cover(){
  vec2 pt=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  uv=pt;
  gl_Position=vec4(pt*2.-1.,0.,1.);
// @endglsl
}`
const extractScreen = screen + `
void main(){cover();}`
// Every pixel in a view shares the texel size and the sunlight at the
// sun's position. Compute both at the three vertices of the screen triangle.
const gradeScreen = screen + `
// @glsl
uniform sampler2D scene;
uniform sampler2D glow;
uniform vec3 sunPosition;
flat out vec2 unit;
flat out float veil;
void main(){
  cover();
  unit=1./vec2(textureSize(scene,0));
  veil=0.;
  if(sunPosition.z>0.){
    float shine=textureLod(glow,sunPosition.xy,1.8).a;
    veil=sunPosition.z*smoothstep(.03,.56,shine);
  }
// @endglsl
}`
// Quarter-scale highlights retain their own hue. Filter only these small
// buffers for the wide, soft halo around tracks and lights.
const extract = `#version 300 es
// @glsl
precision highp float;
uniform sampler2D scene;
uniform highp sampler2D depthMap;
uniform vec2 source;
in vec2 uv;
out vec4 pixel;
void main(){
  vec3 c=(textureOffset(scene,uv,ivec2(-1,-1)).rgb+textureOffset(scene,uv,ivec2(1,1)).rgb+
          textureOffset(scene,uv,ivec2(-1,1)).rgb+textureOffset(scene,uv,ivec2(1,-1)).rgb)*.25;
  float power=smoothstep(.58,1.,max(max(c.r,c.g),c.b));
  // The unused highlight alpha carries sunlight. March toward the sun
  // from this pixel and let nearby scenery break the light into shafts.
  float rays=0.;
  if(uv.y>.28 && source.y>0.){
    vec2 ray=source-uv;
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
    for(int i=0;i<12;i++){
      vec2 q=uv+ray*((float(i)+jitter)*.071);
      rays+=smoothstep(.995,.999,textureLod(depthMap,q,0.).r);
    }
    rays*=smoothstep(.28,.72,uv.y)*exp(-4.7*dot(ray,ray))*.0833;
  }
  pixel=vec4(c*c*power,rays);
// @endglsl
}`
// The tunnel scatter is the widest bloom tap. Stop the per-view mip
// chain here instead of reducing highlights all the way to one pixel.
const scatterLevel = 3
const grade = `#version 300 es
// @glsl
precision highp float;
uniform sampler2D scene;
uniform sampler2D glow;
uniform int circuit;
uniform float speed;
uniform vec3 sunPosition;
uniform vec4 weather;
uniform vec3 exposure;
uniform sampler2D field;
flat in vec2 unit;
flat in float veil;
in vec2 uv;
out vec4 pixel;
float luma(vec3 c){return dot(c,vec3(.27,.6,.13));}
vec3 fetchColor(vec2 p){return texture(scene,p).rgb;}
vec3 bloom(vec2 d,float level){
  return (textureLod(glow,uv+d,level).rgb+textureLod(glow,uv-d,level).rgb+
    textureLod(glow,uv+vec2(-d.y,d.x),level).rgb+textureLod(glow,uv+vec2(d.y,-d.x),level).rgb)*.25;
}
void main(){
  vec2 d=uv-.5;
  vec3 c=fetchColor(uv);
  // Search along high-contrast edges and keep detail on flat surfaces.
  vec2 a=unit*.63;
  float tl=luma(fetchColor(uv+vec2(-a.x,a.y))),br=luma(fetchColor(uv-vec2(-a.x,a.y)));
  float tr=luma(fetchColor(uv+a)),bl=luma(fetchColor(uv-a));
  vec2 edge=vec2(tl+tr-bl-br,tl+bl-tr-br);
  float contrast=max(abs(edge.x),abs(edge.y));
  if(contrast>.078){
    vec2 along=edge*unit/(min(abs(edge.x),abs(edge.y))+.085);
    along=clamp(along,-unit*3.,unit*3.);
    vec3 aa=.5*(fetchColor(uv+along*.38)+fetchColor(uv-along*.38));
    c=mix(c,aa,.73*smoothstep(.078,.32,contrast));
  }
  vec2 trail=uv-vec2(.5,.62);
  float blur=speed*smoothstep(.20,.47,abs(d.x));
  if(blur>.01){
    vec2 delta=trail*.011*blur;
    c=mix(c,(fetchColor(uv-delta)+fetchColor(uv+delta))*.5,blur*.67);
  }
  vec3 halo=bloom(unit*3.,.52)*.56+bloom(unit*13.,2.25)*.44;
  bool dusk=circuit==1 || circuit==7;
  bool city=circuit==2 || circuit==8;
  // Scatter into the available headroom of each channel. A broad
  // sunlit surface can then keep its hue and its fine tonal detail.
  c+=halo*(city?.65:.29)*(1.-c);
  if(exposure.x<1.){
    float shafts=textureLod(glow,uv,1.42).a;
    vec3 tint=city?vec3(.11,.08,.24):circuit==3?vec3(.12,.26,.34):
      dusk||circuit==4?vec3(.55,.24,.06):vec3(.41,.33,.15);
    if(circuit==6)tint=vec3(.55,.25,.18);
    if(circuit==7)tint=vec3(.22,.17,.076);
    if(circuit==9)tint=vec3(.07,.24,.25);
    if(circuit==10)tint=vec3(.47,.12,.02);
    if(circuit==11)tint=vec3(.16,.07,.29);
    c+=tint*shafts*(1.-c)*(1.-exposure.x);
  }
  // The shaft mask lets a bridge, ridge or canopy block the entire flare.
  if (veil>0.) {
    vec2 delta=(uv-sunPosition.xy)*vec2(weather.w,1.);
    float r=length(delta);
    float peak=1.08*exp(-142.*r*r)+.54*exp(-5.8*r);
    float flare=.13*exp(-122.*abs(delta.y)-2.1*abs(delta.x));
    float arc=r*.84;
    float ring=exp(-1950.*(arc-.24)*(arc-.24));
    vec3 colour=(circuit==11?vec3(.59,.71,1.):vec3(1.,.76,.38))*(peak+flare);
    if(ring>.001)colour+=.065*ring*(1.+cos(vec3(2.,4.,6.)+arc*84.));
    c+=veil*(colour+.025)*(1.-.89*c);
  }
  // The free surface crosses the camera. Refract the rendered scene
  // through the curls of the draining film, leaving the line legible.
  float wet=exposure.z;
  if(wet>0. && wet<1.){
    vec2 q=uv*vec2(weather.w*.67,1.21)+vec2(.0,weather.z*.0029-wet*.24);
    vec2 flow=texture(field,q).rg-.51;
    float rim=smoothstep(.12,.42,abs(d.x));
    float sheet=4.*wet*(1.-wet);
    float ridge=1.-smoothstep(.02,.38,abs(uv.y-wet-.43*flow.y));
    float wash=sheet*(.12+.53*rim+.29*ridge);
    vec2 offset=(flow+vec2(.0,.08))*vec2(.074/weather.w,.11)*wash;
    vec3 bent=fetchColor(uv+offset);
    c=mix(c,bent+halo*.57,wash);
  }
  // Wind-blown droplets cling to the lens perimeter, free of the racing
  // line and interface. The same field gives ice its crystalline edges.
  float amount=weather.y;
  if(amount>.01){
    float mask=smoothstep(.25,.54,max(abs(d.x),abs(d.y)));
    if(weather.x==1. && mask>.01) {
      vec2 q=uv*vec2(weather.w*1.91,1.48)+vec2(.0,weather.z*.00047);
      q+=.032*sin(q.yx*15.);
      vec4 bead=texture(field,q);
      bead.b*=.36+.76*bead.a+.67*bead.g;
      float cycle=fract(bead.a+weather.z*.0063);
      float lens=smoothstep(.0,.21,cycle)*smoothstep(.0,.29,1.-cycle);
      float a=mask*amount*lens*(1.-smoothstep(.22,.32,bead.b));
      if(a>.002){
        vec2 center=fract(q*8.)-.5;
        vec3 bent=fetchColor(uv+vec2(.015,-.022)-center*.18);
        c=mix(c,bent*.83+(.25+center.y)*smoothstep(.16,.3,bead.b),a*.79);
      }
    }else if((weather.x==4.||weather.x==5.)&&mask>.07) {
      float frost=texture(field,uv*vec2(weather.w,1.)*1.7).r;
      c+=amount*mask*mask*vec3(.37,.58,.73)*smoothstep(.39,.76,frost)*(1.-.63*c);
    }else if(weather.x==6. && mask>.04){
      float shimmer=texture(field,uv*vec2(2.,4.)-vec2(.0,weather.z*.006)).g;
      vec3 hot=fetchColor(uv+vec2(.015,.003)*(shimmer-.5)*mask);
      c=mix(c,hot,amount*mask*.49);
    }
  }
  vec3 mid=c*max(vec3(0.),1.-c);
  c+=mid*(c-.42)*.47;
  c+=mid*(dusk?vec3(.11,.01,-.03):city?vec3(.01,-.025,.17):vec3(.01,.065,.065));
  c*=1.-.29*dot(d,d);
  if(exposure.y>.001) {
    // Bright detail blooms into its neighbours when leaving the dark,
    // washing out first the horizon, then the periphery. The HUD is drawn
    // after this pass, so the driver can always read a hazard warning.
    vec2 optical=(uv-vec2(.5,.63))*vec2(weather.w,1.);
    float cone=exp(-3.72*dot(optical,optical));
    float film=exposure.y;
    vec3 scatter=bloom(vec2(.029,.009)*film,${scatterLevel}.0);
    float strength=.38+.36*cone+.17*min(1.,luma(scatter)+luma(halo));
    vec3 tint=mix(vec3(.84,.94,1.), vec3(1.,.952,.84),city||circuit==3||circuit==9||circuit==11?.2:.96);
    float sun=film*(.42+.58*film);
    c=mix(c,tint,sun*strength)+sun*(.27*scatter+.22*halo+.084*cone*tint);
  }
  pixel=vec4(c+vec3(.009,.006,.017),1.);
// @endglsl
}`

// Test behind the near stretch (<47 m, depth <.995) but in front of
// the sky clear (>.9999). Preserve the original depth for light shafts.
export function skyDepthTest(gl, covered) {
  gl.depthRange(0, covered ? .999 : 1)
  gl.depthMask(!covered)
}

export const shadowEdge = 1024
export const passes = [[cast,cutout],[extractScreen,extract],[gradeScreen,grade]]
export function pipeline(gl, [shadow, bright, output], elements) {
  const fb = gl.FRAMEBUFFER,
    tex = gl.TEXTURE_2D
  function target(color, depth, mips = false) {
    const buffer = gl.createFramebuffer()
    let w = 0,
      h = 0
    gl.bindFramebuffer(fb, buffer)
    function attachment(unit, z) {
      const handle = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(tex, handle)
      const filter = z && color ? gl.NEAREST : gl.LINEAR
      gl.texParameteri(tex, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter)
      gl.texParameteri(tex, gl.TEXTURE_MAG_FILTER, filter)
      if (mips) gl.texParameteri(tex, gl.TEXTURE_MAX_LEVEL, scatterLevel)
      gl.texParameteri(tex, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(tex, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      if (!color && z) gl.texParameteri(tex, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
      gl.framebufferTexture2D(fb, z ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, tex, handle, 0)
      return () => {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(tex, handle)
        if (z)
          gl.texImage2D(tex, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null)
        else gl.texImage2D(tex, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      }
    }
    const resize = []
    if (color) resize.push(attachment(color, false))
    else {
      gl.drawBuffers([gl.NONE])
      gl.readBuffer(gl.NONE)
    }
    if (depth) resize.push(attachment(depth, true))
    return (width = w, height = h) => {
      gl.bindFramebuffer(fb, buffer)
      if (w !== width || h !== height) {
        w = width
        h = height
        for (const allocate of resize) allocate()
        // A rejected texImage2D can leave the previous smaller attachments
        // intact and complete. Check storage only when resizing a target.
        if (gl.checkFramebufferStatus(fb) !== gl.FRAMEBUFFER_COMPLETE || gl.getError())
          throw Error('Incomplete render target')
      }
      gl.viewport(0, 0, w, h)
      if (depth) gl.clear(gl.DEPTH_BUFFER_BIT | (color ? gl.COLOR_BUFFER_BIT : 0))
    }
  }
  const shadowMap = target(null, 3)
  const mirror = target(4, 5)
  const discardDepth = [gl.DEPTH_ATTACHMENT]
  const scene = target(6, 7)
  const radiance = target(8, null, true)
  // Prepare every attachment before any draw. Checking the completeness
  // of a new target half-way through a frame can wait for all older work.
  shadowMap(shadowEdge, shadowEdge)
  mirror(22,22)
  scene(64,64)
  radiance(16,16)
  gl.bindFramebuffer(fb, null)
  // Use the actual projected depth slope of each caster, including
  // split views whose texels have twice the footprint.
  gl.polygonOffset(1.35, 2)
  shadow.use()
  gl.uniform1i(shadow('grid2'), 9)
  gl.uniform1i(shadow('wilds'), 10)
  bright.use()
  gl.uniform1i(bright('scene'), 6)
  gl.uniform1i(bright('depthMap'), 7)
  output.use()
  gl.uniform1i(output('scene'), 6)
  gl.uniform1i(output('glow'), 8)
  gl.uniform1i(output('field'),12)
  return ({ racers, drawBatch, reflects, castStart = 0, sky = 0, cover = 0, count, total, rect, compact, id, speed, lens, light, plane, sunPosition, weather, exposure, probe }) => {
    // Exercise the real ground pipeline before either seat renders. Use a
    // small corner of the existing offscreen attachment without resizing it.
    if (probe) {
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(0,0,64,64)
      gl.enable(gl.DEPTH_TEST)
      gl.enable(gl.BLEND)
      try {
        scene()
        gl.viewport(0,0,64,64)
        probe(0)
      } finally {
        gl.disable(gl.SCISSOR_TEST)
        gl.disable(gl.DEPTH_TEST)
        gl.disable(gl.BLEND)
        gl.bindFramebuffer(fb,null)
      }
      return
    }
    const [x, y, width, height] = rect
    const size = compact ? shadowEdge / 2 : shadowEdge
    gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST)
    shadowMap(size, size)
    shadow.use()
    gl.uniform3fv(shadow('lightDir'), light)
    gl.uniform1i(shadow('mirrorView'), 0)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    if (castStart < count) elements(castStart, count)
    racers?.(1)
    gl.disable(gl.POLYGON_OFFSET_FILL)
    // Scale the mirror with the seat so compact views keep reflecting
    // the same karts and scenery when the frame budget changes.
    if (reflects) {
      shadow.use()
      mirror(Math.ceil(width / 3), Math.ceil(height / 3))
      gl.uniform1i(shadow('mirrorView'), 1)
      gl.uniform4fv(shadow('lens'), lens)
      gl.uniform3fv(shadow('plane'), plane)
      if (castStart < count) elements(castStart, count)
      racers?.(2)
      // Only the reflected colour leaves this pass on a tile renderer.
      gl.invalidateFramebuffer(fb, discardDepth)
    }
    // A single opaque panel covers the view at constant depth. Use
    // the existing clear to fill that depth for surfaces and light shafts.
    // Leave overlapping orbit panels on the normal depth and blend path.
    if (sky) gl.clearDepth(skyDepth)
    scene(width, height)
    if (sky) {
      gl.clearDepth(1)
      if (cover) {
        gl.enable(gl.BLEND)
        drawBatch(castStart, cover, reflects)
        gl.disable(gl.BLEND)
        skyDepthTest(gl, true)
      } else gl.disable(gl.DEPTH_TEST)
      drawBatch(0, sky, reflects)
      if (cover) skyDepthTest(gl, false)
      else gl.enable(gl.DEPTH_TEST)
    }
    gl.enable(gl.BLEND)
    if (cover) drawBatch(sky, castStart, reflects)
    drawBatch(cover || sky, count, reflects)
    if (racers) {
      // Cutouts discard a sample or write it fully opaque.
      gl.disable(gl.BLEND)
      racers(0)
      gl.enable(gl.BLEND)
    }
    gl.depthMask(false)
    drawBatch(count,total,reflects)
    gl.depthMask(true)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    // A compact view leaves the shaft channel black. A solid roof
    // obscures both its contributions to the final image.
    const shafts = !compact && (exposure[0] < 1 || sunPosition[2] > 0)
    if (!shafts) gl.invalidateFramebuffer(fb, discardDepth)
    radiance(Math.ceil(width / 4), Math.ceil(height / 4))
    bright.use()
    const day=Math.min(1,sunPosition[2]*2)
    gl.uniform2f(
      bright('source'),
      day*sunPosition[0]+(1-day)*(.41+.53*light[0]),
      shafts ? day*sunPosition[1]+(1-day)*(.5+.5*lens[2]+.31*light[1]) : 0
    )
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindFramebuffer(fb, null)
    gl.activeTexture(gl.TEXTURE0 + 8)
    gl.generateMipmap(tex)
    gl.viewport(x, y, width, height)
    output.use()
    gl.uniform1i(output('circuit'), id)
    gl.uniform1f(output('speed'), speed)
    gl.uniform3f(output('sunPosition'), sunPosition[0], sunPosition[1], shafts ? sunPosition[2] : 0)
    gl.uniform4fv(output('weather'),weather)
    gl.uniform3f(output('exposure'), shafts ? exposure[0] : 1, exposure[1], exposure[2]??0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
