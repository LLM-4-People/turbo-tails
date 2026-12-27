import { biomeFor, routes } from './catalog.js'
import { recipeFor } from './ground-recipe.js'
import { canyon, clearCoat, hazeDepth, hazeMix } from './illumination.js'
import { bevelU } from './world-model.js'
import { worldFloor } from './world-material.js'
import { worldGlass, worldSky } from './world-sky.js'
import { surfaceInputs } from './stream.js'
import {rayMaterial} from './encounters.js'
import { portalMaterial, tunnelMaterial } from './tunnels.js'
import { vistaMaterial, outcropMaterial } from './vista.js'
import { glacierBackdrop, glacierMaterial } from './blizzard.js'
import { dashLength, dashSpacing, divideMaterial, laneMark } from './divide.js'
import { stratosphereMaterial, cloudMaterial } from './stratosphere.js'
import { underwater, diveBackdrop, diveFog, submergeMaterial, surfMaterial } from './submerge.js'
import { weatherShader, weatherLayers, stormBackdrop, roadWeather, airWeather } from './atmosphere.js'
import { expansionMaterial } from './expansion.js'
import { monumentMaterial } from './monuments.js'
import { lighting, artSampling, clipDepth } from './lighting.js'
// Positive Z points away from the lens. The sky and road share the same lens.
const surfaceVertex = pearls => `#version 300 es
// @glsl
${surfaceInputs}
uniform vec4 lens;
out vec2 uv;
out vec4 paint;
out vec3 normal;
out vec3 view;
flat out int material;
void main(){
  view=point;
  readSurface(material,uv,paint);
  normal=axis;${pearls ? `
  // Cool light through the crown, violet towards the edge. Interpolate
  // the tint under the existing lacquer reflection and specular strip.
  if(material==-5 && uv.x<0.){
    float edge=1.+dot(axis,normalize(point));
    paint.rgb*=vec3(1.14,1.38,1.76)+axis.y*vec3(-.28,.19,-.22)+edge*vec3(.95,.1,.26);
  }` : ''}
  float z=point.z;
  vec2 screen=vec2(point.x-lens.w*point.y, point.y+lens.w*point.x);
  gl_Position=vec4(screen*lens.xy+vec2(0.,lens.z*z),${clipDepth('z')},z);
// @endglsl
}`
export const vertex = surfaceVertex(false)

// One bit per program that can shade a material. Shared effects allow
// adjacent geometry to stay in order without switching for each quad.
// Transparent effects always run together with depth writes disabled.
// Keep their code out of the corresponding solid programs so the driver
// never specializes a second pipeline on entering air or water.
const ground=1, layers=2, sky=4, voyage=8, scenery=16, objects=32
export {layers as translucentFamily}
// Keep the backdrop independent of lit architecture and object surfaces.
// Flight and dive sections use the same solid program and depth state.
const architecture=ground|scenery
const surface=ground|objects
const solid=surface|voyage
const basic=solid|layers
const masks=new Uint8Array(68)
for (const [mask, ...codes] of [
  [basic, 1, 4],
  [solid, 10],
  [layers, 8, 9, 17, 18, 19, 21, 22, 60, 62, 66, 67],
  [surface, 2, 16],
  [architecture, 31, 32, 33, 34, 35, 41, 42, 43, 44, 45, 46],
  [ground, 11, 20, 48, 49, 50],
  [objects, 5, 6, 7, 14, 28],
  [sky, 3],
  [scenery, 26, 27, 47],
  [voyage, 61, 63, 64, 65],
])for (const code of codes)masks[code] = mask

export function family(m) {
  return m>=0 ? ground : masks[-m]
}
export const panoramaOverlap = .068, shoreFade = 56
export const materials = [ground,layers,sky,voyage,scenery,objects].map(type =>
  [type === objects ? surfaceVertex(true) : vertex,program(type)])

// Each recipe folds a verified subset of course (1), biome (2) and theme (4).
// A live selector keeps the generic compiler path for sensitive arithmetic.
// The release comparison can exercise alternatives using this same template.
export function courseGround(course, mask = recipeFor(course)) {
  if (!Number.isInteger(course) || !routes[course] || !Number.isInteger(mask) || mask < 1 || mask > 7) return null
  const selectors = { mask, course, circuit: biomeFor(course), themed: !!routes[course].world }
  return [vertex, program(ground, selectors)]
}

function program(type, selectors) {
  const selector = (bit, kind, name) => selectors?.mask & bit
    ? `const ${kind} ${name}=${selectors[name]};`
    : `uniform ${kind} ${name};`
  // A ground draw mixes pavement, architecture and sprites. Its flat
  // material selects exactly one of these blocks per primitive.
  const match = type === ground ? 'else if' : 'if'
  // Only the object program uses the second atlas for the grid.
  const grid = !!(type & family(-7))
  const curbStart = 6.9
  const header = `#version 300 es
// @glsl
precision highp float;
in vec2 uv;
in vec4 paint;
in vec3 normal;
in vec3 view;
flat in int material;
out vec4 pixel;
${type === sky ? '' : artSampling(grid)}
uniform sampler2D vistas;
uniform sampler2D skies;
uniform sampler2D surfaces;
${selector(2, 'int', 'circuit')}
${selector(1, 'int', 'course')}
uniform float clock;
uniform vec3 haze;
uniform vec3 sun;
uniform vec3 trimLight;
uniform vec3 roadTone;
uniform vec3 vergeTone;
${selector(4, 'bool', 'themed')}
uniform vec3 skyTone;
uniform vec3 scatter;
uniform vec3 flora;
uniform float paper;
uniform vec3 lightDir;
uniform vec4 passage;
uniform vec4 beam;
uniform vec3 trackForward;
${type === sky ? '' : lighting}

float sq(float x){return x*x;}
float saturate(float x){return clamp(x,0.,1.);}
float mirror(float t){return abs(1.-mod(t,2.));}

// The inset protects adjacent cells. Mip gradients follow the unwrapped
// coordinates to keep the distant road stable as the camera advances.
vec3 tile(int id,vec2 p){
  vec2 base=vec2(id%3,id/3);
  vec2 t=abs(1.-mod(p,2.));
  return textureGrad(surfaces,(base+.024+.952*t)/3.,dFdx(p)*.317,dFdy(p)*.317).rgb;
}
${weatherShader}
${type & architecture ? portalMaterial + monumentMaterial + expansionMaterial : ''}
${type === objects ? rayMaterial + clearCoat : ''}
${type === scenery ? tunnelMaterial : ''}
vec3 paperTone(vec3 value){
  if(paper<=0.)return value;
  return mix(value,vec3(dot(value,vec3(.2126,.7152,.0722))),paper);
}
${type === sky ? worldSky : worldGlass}
vec3 skyline(vec2 t){
  if(themed)return horizonArt(t,${type === sky ? 'true' : 'false'});
  vec2 pos=vec2(mirror(t.x+1.),(float(circuit%3)+clamp(t.y,.013,.97))/3.);
  // Reframe the painted sunset. Keep its disc round, and leave the
  // wrap boundaries and the left strip used by sandstone unchanged.
  if(course==1)pos.x+=clamp(min(${canyon.rise}*(pos.x-${canyon.left}),${canyon.fall}*(1.-pos.x)),0.,${canyon.shift});
  vec3 art=circuit<3 ? texture(skies,pos).rgb : texture(vistas,pos).rgb;
  // Apply the same lighting to the horizon, panels and water.
  return course>=6 ? art*skyTone+max(max(art.r,art.g),art.b)*scatter : art;
}
${underwater}
// @endglsl
`
  if (type === sky) return `${header}
// @glsl
${stormBackdrop}
${diveBackdrop}
${vistaMaterial}
${glacierBackdrop}
void main(){
  vec3 clouds=vec3(0.);
  if(dive.x<.999){
    vec3 c=panorama(uv);
    c=mix(c,haze,(circuit==2?.08:.11)+.04*smoothstep(.37,.76,uv.y));
    clouds=paperTone(polarSky(cloudBank(c,uv)));
  }
  float edge=max(paint.r,smoothstep(0.,${panoramaOverlap},uv.x));
  pixel=vec4(dive.x>0.?diveSky(clouds):clouds,edge);
}
// @endglsl
`
  // Only opaque geometry can request screen-door coverage. Blended
  // quads carry direct opacity, including the decoded rescue fade.
  const opaque = code => type === layers ? '' : code
  const cutoff = 'if(c.a<.008)discard;'
  const night = 'bool night=circuit==2||course==11;'
  const radial = `    vec2 v=uv*2.-1.;
    float r=dot(v,v);
    if(r>1.) discard;
    if(m==-4) c.a*=1.-smoothstep(.18,1.,r);
${type === layers ? `    else if(m==-9) c.a*=sq(1.-sqrt(r));
    else c.a*=.045+.42*r*r*r+.45*smoothstep(.95,.99,r);` : ''}`
  const tint = `  if(m==-1) {
    c.rgb=mix(c.rgb,haze,.057)*(.78+.17*smoothstep(-4.,1.,view.y));
    c.rgb+=sun*.06*smoothstep(-3.,0.,view.y);
  }`
  const shade = `    float lit=sunlight(${opaque('m==-10?view+lightDir*.29:')}view);
    // Shadowed surfaces retain the local sky, while a storm broadens
    // the source and softens its contrast on every material.
    vec3 shadeTone=vec3(.33,.42,.58)+haze*.19;
    float strength=${opaque('m>=0||m==-11||m<=-31?1.:')}.69;
${type===objects?'    if(m==-5||m==-7)strength=.39;':''}
    c.rgb*=mix(vec3(1.),shadeTone,(1.-lit)*strength*(1.-.64*front.y));`
  return `${header}
// @glsl
${diveFog}
${type === scenery ? outcropMaterial : ''}
vec3 environmentMap(vec3 ray){
  vec2 q=vec2(.5+skyOffset+ray.x*.52+ray.z*.17,.765-.8*ray.y);
  vec3 c=skyline(q);
  if(front.y>.01)c=mix(c,stormSky(q),front.y*.86);
  return c;
}
${type === ground ? divideMaterial + glacierMaterial : ''}
${type === voyage ? stratosphereMaterial + submergeMaterial : ''}
${type & basic ? `float roofAt(float d){
  return smoothstep(0.,9.,d-passage.x)*smoothstep(0.,15.,passage.y-d);
}` : ''}
${type & ground ? `${worldFloor}
vec3 edgeShade(vec3 c,float x){
  // The two outer verges are lower than the racing surface.
  if(x>=8.) {
    // Soil close to the rail sits in the embankment's penumbra.
    c*=mix(vec3(.61,.59,.73),vec3(1.),smoothstep(8.,12.6,x));
    c*=.64+.36*smoothstep(8.,8.96,x);
    c=mix(c,haze,.55*smoothstep(22.,78.,x));
  } else {
    c*=1.-.32*smoothstep(7.25,8.,x);
  }
  return c;
}

// At grazing angles a pixel can span both edges of a painted stripe.
// Integrate both boundaries so widening the filter preserves its area.
float distantPaint(){return smoothstep(40.,80.,view.z);}
float paintBand(float offset,float lo,float hi){
  return 1.-smoothstep(lo,hi,offset)-smoothstep(lo,hi,-offset);
}

// A terrain patch is drawn only over a piece of asphalt. Reuse the
// off-track sample rather than re-entering the entire roadway shader.
vec3 floorColor(int materialID,vec3 sky,bool hasPatch,vec3 tint,float rain){
  bool city=circuit==2;
  bool sand=circuit==1 || circuit==4;
  bool water=circuit==0 || circuit==5;
  float x=abs(uv.x);
  float d=uv.y;
  float farFade=smoothstep(4.,45.,view.z);
  vec3 c;
  int id=materialID;

  // Reconstruct a local surface frame from the banked mesh. Sample
  // derivatives before adjacent fragments can take different paths.
  vec3 a=dFdx(view),b=dFdy(view);
  vec3 face=normalize(cross(b,a));
  if(face.y<0.)face=-face;
  float slope=clamp(dot(face,lightDir)-lightDir.y,-.46,.41);
  vec2 width=fwidth(uv);
  vec2 key;
  if(themed){
    vec3 right=normalize(a*dFdy(d)-b*dFdx(d));
    key=vec2(dot(lightDir,right),dot(lightDir,cross(right,face)));
  }

  if(themed && !hasPatch && x>8.){
    float grit=tile(0,uv*.14).g-.42;
    return edgeShade(worldDeck(uv,true,grit,farFade,width,key),x)*(1.+.56*slope);
  }
  if (id==9){
    vec3 snow=tile(0,uv*.21);
    if(course==9)return mix(vec3(.049,.32,.55),vec3(.81,1.,1.),smoothstep(.1,.74,snow.g+.12*sin(uv.x*.35+uv.y*.12)));
    return tint*(mix(vec3(.42,.56,.87),vec3(.97,.99,1.),.56+snow.g*.41+.14*sin(uv.x*.35+uv.y*.12)));
  }
  if (id==10){
    vec3 rock=tile(7,uv*.073);
    if(course==10){
      float seam=abs(rock.g-.382);
      float flow=.66+.19*sin(d*.24+clock*.016);
      float glow=exp(-57.*seam)*flow*smoothstep(10.,21.,x);
      return vec3(.06,.024,.092)+rock*.29+vec3(1.,.32,.023)*glow;
    }
    return tint*(vec3(.15,.084,.16)+rock*vec3(.29,.13,.24)+sun*.27*smoothstep(12.,46.,x));
  }
  if(id==11){
    vec2 q=uv*.06+vec2(0.,clock*.00072);
    vec3 hot=tile(3,q);
    return tint*(mix(vec3(.65,.06,.02),vec3(1.,.86,.08),smoothstep(.32,.87,.95*hot.g+hot.r*.32)));
  }
  if(id==7 && x>8.){
    vec3 pavement=tile(7,uv*.15)*vec3(.84,.92,1.);
    return tint*(pavement+vec3(.15,.22,.43)*exp(-.33*abs(x-9.)));
  }
  if(id==2 && x>8.) return tint*tile(2,uv*vec2(.16,.091));
  if(id==5 && x>8.) {
    if(course==7){
      vec3 ripples=tile(3,uv*.071+vec2(.00077*clock,0.));
      return mix(vec3(.01,.45,.48)+ripples*vec3(.28,.47,.31),sky,.16);
    }
    vec3 cityGround=tile(5,uv*.053);
    return tint*(mix(vec3(.016,.032,.154)+cityGround*vec3(.42,.38,.59),sky,.37));
  }
  vec3 terrain=vec3(0.);
  if(hasPatch || id==3 || id==4 || id==6 || id==8){
    if(hasPatch) id=water?3:(sand?4:8);
    float reflection=exp(-5.*sq(view.x/max(.3,view.z)-lightDir.x));
    if(id==3){
      vec2 flow=uv*.089;
      flow.x+=clock*.0008+.012*sin(d*.9+clock*.031);
      vec3 wave=tile(3,flow);
      c=mix(vec3(.004,.51,.61),wave,.53);
      vec3 glint=reflected((wave.g-.55)*.092,sky);
      c=mix(c,mix(glint,sky,.31),.28+.24*farFade);
      c+=sun*.33*smoothstep(.58,.83,wave.b*wave.g+wave.r*.39);
      c+=vec3(.29,.32,.37)*smoothstep(.63,.96,wave.r);
      float sparkle=(1.-farFade)*smoothstep(.65,.88,wave.g+.09*sin(uv.x*8.1+clock*.057+wave.r*9.));
      c+=reflection*(vec3(.14,.19,.23)+sun*sparkle*.42);
      if(x>8.)c=mix(c,haze,.31*smoothstep(15.,84.,x));
    } else {
      c=tile(id,uv*.13);
      if(id==8) c=mix(vec3(.06,.27,.46)+c*.59,reflected(c.b*.021,sky),.48)+reflection*.13;
      if(id==4){
        c=c*vec3(1.03,.94,.78)+vec3(.06,.018,0.);
        if(course==7){
          float ripple=sin(.85*d+uv.x*.34)+sin(.27*d+.18*uv.x);
          c+=vec3(-.051,.138,.047)+.047*sin(d*2.5+1.8*uv.x+ripple);
        }
      }
      if(id==6) c=c*vec3(.97,.96,.91);
      if(id==6||id==4) {
        vec3 speck=tile(id,uv*.46+.3);
        c=mix(c,c*(.65+speck.g*.68),.8);
        if(id==6){
          float grass=smoothstep(9.,14.,x)*smoothstep(.39,.7,c.g+.16*sin(.29*d+.61*x));
          c=mix(c,vec3(.73,.69,.25),.13*grass);
        }
      }
      // Beach coordinates run from the grass lip to the sea. As ground
      // gets steeper, the swash shortens and reveals more drift sand.
      if(circuit==0 && id==4 && x>8.){
        vec3 shell=vec3(.98,.834,.638)*(.702+.52*c.g);
        if(normal.y<.5){
          float u=normal.x;
          vec3 weed=tile(6,uv*.13)*vec3(.976,.945,.84);
          float clump=(weed.g-.43)*.29+(c.g-.48)*.17;
          shell=mix(weed,shell,smoothstep(.054,.215,u+clump));
          vec2 drift=uv*.089+vec2(clock*.0008+.012*sin(d*.9+clock*.031),0.);
          vec3 wave=tile(3,drift);
          float tide=.137+.052*sin(.41*d-clock*.046)+.025*sin(d*.94+clock*.027);
          float edge=u-1.+(tide+.084*(wave.g-.47))*face.y;
          vec3 water=mix(vec3(.014,.61,.68),wave,.51);
          shell=mix(shell,vec3(.56,.63,.57),.58*smoothstep(-.115,.025,edge));
          shell=mix(shell,water,smoothstep(-.016,.096,edge));
          float foam=1.-smoothstep(.001,.014+.068*wave.r,abs(edge));
          shell=mix(shell,vec3(.88,1.,1.),foam*(.49+.49*wave.g));
        }
        c=shell;
      }
      c*=.965+.49*slope;
    }
    if(course==11 && !hasPatch){
      c=c*vec3(.29,.31,.67)+vec3(.021,.027,.139)*c.g;
      if(id==6){
        float moss=texture(weatherField,uv*.052).r;
        c+=mix(vec3(.13,.013,.25),vec3(.22,.32,.058),moss)*smoothstep(.32,.78,moss)*c.g*3.;
      }
    }
    if(course==6 && id==6)c*=vec3(1.14,.75,1.14);
    terrain=edgeShade(c,x);
    if(!hasPatch) return tint*terrain;
    id=materialID;
  }
  const vec3 rates=vec3(.26,.029,1.27);
  vec2 grain=tile(0,uv*rates.x).rg;
  vec2 detail=vec2(tile(0,uv*rates.y*vec2(1.,.43)+.347).r,tile(0,uv*rates.z).g);
  float dx=width.x,dy=width.y,fade=distantPaint();
  if(fade>0.){
    // Large mip footprints reach beyond the inset into neighbouring art.
    // Resolve each frequency toward the asphalt tile's own mean instead.
    vec3 weight=fade*smoothstep(.03,.28,rates*max(dx,dy));
    grain=mix(grain,vec2(.38),weight.x);
    detail=mix(detail,vec2(.38),weight.yz);
  }
  float grit=grain.g-.42,stain=detail.x-.42,roadDust=detail.y-.42;
  // A diffuse aggregate, with fine gravel up close and broad variations
  // in the binder. All wear is fixed to the track, including on bends.
  float pore=stain+.04;
  float stone=.69*(grit+.04)+.72*pore+.56*(roadDust+.04)*(1.-farFade);
  float shoulder=smoothstep(5.54,7.96,x+grit*.91+stain*1.42);
  vec3 chalk=vec3(.98,.944,.845);
  if(themed){
    c=worldDeck(uv,false,stone,farFade,width,key);
    chalk=mix(sun,vec3(1.),.76);
  }else if(city){
    // The two rail lights spill onto dry tarmac. Keep the coloured
    // streaks from the canal texture off the driving surface.
    c=(course==8 ? roadTone : vec3(.206,.172,.344))+stone*.75;
    float spill=.78+.22*sin(.29*d);
    c+=(course==8 ? trimLight : vec3(.02,.51,.67))*exp(-1.43*abs(x-7.91))*(spill+grit);
    c+=vec3(.42,.053,.32)*exp(-1.12*abs(x-6.75))*(1.2-spill+grit);
    if(id==2)c+=tile(2,vec2(.16,.091)*uv)*.08;
    chalk=vec3(.63,.96,1.);
  } else {
    c=circuit==1 ? vec3(.481,.343,.304) : circuit==3 ? vec3(.351,.393,.463) :
      circuit==4 ? vec3(.291,.205,.237) : circuit==5 ? vec3(.387,.373,.325) : vec3(.426,.411,.406);
    if(course>=6)c=roadTone;
    c+=stone;
    if(id==7)c=mix(c,tile(7,uv*.13),.53);
    if(id==1)c=mix(c,tile(1,uv*vec2(.14,.174)),.79);
    // Sand, salt and windblown snow gather against the curbs.
    vec3 dust=circuit==1 ? vec3(.94,.619,.329) : circuit==3 ? vec3(.87,.94,1.) :
      circuit==4 ? vec3(.99,.347,.064) : circuit==5 ? vec3(.611,.612,.285) : vec3(.81,.717,.554);
    c=mix(c,dust,shoulder*(.28+stone+stain));
    if(circuit==4)c+=sun*vec3(.49,.24,.068)*smoothstep(4.,8.,x)*(grain.r+.23);
  }
  if(course>=8){
    float lamp=exp(-1.6*abs(x-7.56))*(.53+.15*cos(d*.52)+stone);
    c+=trimLight*lamp;
  }
  // Rubber builds up along the racing line. Break up the narrower
  // tyre marks and flake the paint with the same aggregate.
  float arc=uv.x-2.3*sin(d*.028)-.62*sin(d*.061);
  float rubber=exp(-1.4*sq(abs(arc)-1.32));
  float skid=abs(abs(arc+.5*sin(d*.034))-1.29);
  float dirt=saturate(.37+.62*sin(.095*d)+2.3*stone);
  c*=1.-rubber*.146-(1.-smoothstep(.09,.24,skid+grit*.4))*.21*dirt;
  if(!themed){
    float seam=abs(mod(d+.087*grain.r,24.)-12.);
    c*=1.-.23*(1.-smoothstep(.012,.036+dy,seam))*(1.-farFade);
  }
  float crossing=dx*.54,span=dy*.41;
  float spread=crossing*fade;
  float line=paintBand(x-${laneMark}+grit*.042,.059-spread,.078+crossing);
  // Solve the longitudinal pattern only inside the filtered paint band.
  if(line!=0.){
    float mark=abs(mod(d+${(dashSpacing - dashLength) / 2},${dashSpacing}.)-${dashSpacing / 2});
    float dash=1.-smoothstep(${dashLength / 2 - .08}-span*fade,${dashLength / 2}.+span,mark);
    dash=mix(dash,${dashLength}./${dashSpacing}.,fade*smoothstep(${dashLength}.,${dashSpacing}.,dy));
    c=mix(c,chalk,line*dash*saturate(.58+1.61*stone-.17*rubber));
  }
  // Include the pixel footprint before skipping all three edge treatments.
  if(x+spread>=${curbStart}){
    c*=1.-.21*smoothstep(${curbStart},8.,x);
    c=mix(c,chalk,smoothstep(7.76-spread,7.81+spread,x+grit*.091)*saturate(.94+stone));
    c=edgeShade(c,x);
  }
  // Dry aggregate scatters light diffusely. Only water in recessed
  // grain and compressed wheel tracks catches a direct solar reflection.
  c*=tint*(1.+.42*slope);
  if(rain>0.){
    float fill=rain*smoothstep(.04,.83,.49*rain+.23*rubber-5.4*pore);
    float hot=saturate(dot(reflect(normalize(view),face),lightDir));
    c=c*(1.-.17*fill)+.49*sun*fill*sq(sq(sq(sq(hot))));
  }
  if(!hasPatch)return c;
  // The contact edge comes directly from the moving physics patch.
  // Let the road grain break it into a wet fringe, a shallow transparent
  // layer and a deeper body. Preserve paint and tyre marks underneath.
  float across=(uv.x-normal.x)*normal.y;
  float fleck=grit*1.51+roadDust+stain*.67;
  float sheen=smoothstep(-.17,.13,stain+grit*.65);
  float rim=1.-smoothstep(6.18,7.5,abs(normal.x));
  vec3 old=c;
  if(water){
    float fold=sin(d*1.17-clock*.038+grain.r*2.2);
    float swash=across+.26*fold+.13*sin(d*2.84+clock*.057)+.54*fleck;
    float film=smoothstep(-2.25,.23,swash+fleck*1.67);
    float deep=smoothstep(-.4,3.74,swash);
    float body=smoothstep(-.85,.79,swash);
    c=mix(c,c*vec3(.37,.55,.61)+sky*(.09+.18*sheen),film);
    c=mix(c,terrain,body*.21+.63*deep);
    float lace=1.-smoothstep(.03,.6+.2*fold,abs(swash-.21));
    float foam=smoothstep(-.21,.34,fold*.32+1.53*fleck)*lace;
    c=mix(c,vec3(.73,.94,1.),foam*(.46+grain.g*.39));
  } else {
    float drift=across+fleck*1.37+.22*sin(d*.72+stain*7.);
    float dust=smoothstep(-2.19,.32,drift+1.63*fleck);
    if(circuit==4) terrain*=vec3(.72,.56,.81);
    vec3 frost=sand?terrain:vec3(.82,.96,1.);
    c=mix(c,frost,dust*(.19+.38*sheen));
    c=mix(c,terrain,smoothstep(-.52,1.76,drift)*.92);
  }
  return mix(old,c,rim);
}` : ''}
${type === layers ? weatherLayers + cloudMaterial + surfMaterial : ''}
${type & objects ? `// Panels, tyres and manta fins share one environment lookup and one
// specular model. Keep their individual detailing outside that common work.
vec3 lacquer(vec3 base,int m){
  float coat=1.;
  vec3 emission=vec3(0.);
  if(m==-28) base=raySurface(base,emission);
  if(m==-14){
    float band=abs(fract(uv.x*4.)-.5);
    float pole=min(uv.y,1.-uv.y);
    vec3 panel=band>.25 ? vec3(1.,.982,.89) : base;
    if(circuit==1)panel*=.72+.35*smoothstep(.35,.52,fract(uv.y*9.+uv.x*3.));
    if(circuit==2)panel=band>.25?vec3(.13,.91,1.):vec3(.29,.04,.58);
    if(pole<.115)panel=vec3(1.,.61,.025);
    float seam=abs(band-.25);
    base=panel;
    coat=.83+.17*smoothstep(.0,.018,seam);
    emission=.15*sun*smoothstep(.78,1.,normal.y);
  }
  vec3 n=normalize(normal);
  // Deflect the normal along the projected edge of a rigid panel.
  // Limit the highlight to a narrow lip and remove it below pixel size.
  if(m==-5 && uv.x>${bevelU - .5}){
    vec2 edge=.5-abs(uv-vec2(${bevelU + .5},.5));
    float gap=min(edge.x,edge.y);
    vec2 slope=vec2(dFdx(gap),dFdy(gap));
    float stepSize=max(.001,length(slope));
    float lip=1.-smoothstep(0.,.024+min(.03,stepSize),gap);
    vec3 bevel=vec3(-slope/stepSize,0.);
    n=normalize(n+(bevel-n*dot(n,bevel))*lip*(1.-smoothstep(.05,.19,stepSize)));
    coat*=.92;
  }
  vec3 eye=normalize(-view);
  vec3 ray=reflect(-eye,n);
  float rim=pow(1.-saturate(dot(n,eye)),3.);
  float shine=pow(saturate(dot(ray,lightDir)),48.);
  float diffuse=saturate(dot(n,lightDir));
  float strip=exp(-110.*sq(ray.y-.32));
  vec3 env=mix(haze*.16+.042,environmentMap(ray),smoothstep(-.22,.21,ray.y));
  if(m==-6){
    // Circumferential ribs stay sharp. Average the moving sipes into
    // the rubber as the tyre spins or their spacing drops below a pixel.
    float spin=floor(uv.x*.25+.5);
    float x=abs(uv.x-4.*spin);
    float wet=cyclone()==1.?front.y:0.;
    float rimEdge=smoothstep(.73,.98,x);
    float lines=abs(fract(x*2.18+.5)-.5);
    float filterWidth=fwidth(x)*1.6;
    float grooves=(1.-smoothstep(.025,.071+filterWidth,lines))*(1.-smoothstep(.08,.43,filterWidth));
    float pattern=abs(fract(uv.y+x*.84)-.5);
    float contrast=(1.-.18*spin)*(1.-smoothstep(.08,.71,fwidth(uv.y)));
    float tread=.16+contrast*(.84-smoothstep(.032,.125,pattern));
    float rubber=1.-.48*grooves-.34*tread-.13*rimEdge;
    float dust=tile(0,vec2(x*1.66,uv.y*.43)).g-.42;
    vec3 rubberLight=base*(.73+.87*diffuse+dust*.49)+env*(.107+.31*rim+.09*wet);
    return (rubberLight+sun*shine*(.14+.24*wet)+strip*.086)*rubber;
  }
  vec3 skyFill=vec3(.51,.53,.61)+(.084+.15*haze)*(.5+.5*n.y);
  vec3 body=base*(skyFill+diffuse*.73*sun+.14*sun*max(-n.y,0.));
  vec3 gloss=mix(body,env,.086+.52*rim)+sun*shine+strip*.136+env*env*.13;
  if(m==-5 && uv.x<${bevelU-.5})
    gloss+=finishLight(ray,lightDir,haze)*(1.-smoothstep(12.,39.,view.z));
  return gloss*coat+emission;
}` : ''}
void main(){
  vec4 c=${type === layers ? 'paint' : 'coverage(paint)'};
  int m=material;
  vec2 coursePos=uv;
  float z=view.z;
${type === voyage ? `  if (m==-61) {pixel=upperAir(c); return;}
  if (m<=-63 && m>=-65) {
    c=diveSurface(m,c);
    c.rgb=diveLight(c.rgb);
    pixel=c;
    return;
  }` : ''}

${type === scenery ? `  if (m==-27 || m==-26) { c.rgb=tunnelSurface(m,c.rgb); pixel=c; return; }
  if(m==-47)c.rgb=outcrop(c.rgb);` : ''}
${type & ground ? `  if(m==12){c=snowRun(c);
  }else if(m>=0){
    // Dry pavement, opaque verges, dust, fog and snow need no sky
    // lookup. Only the water, ice and rain films share a reflection.
    bool hasPatch=normal.z>.5;
    // Only split pavement has a separate odometer for paint and gravel.
    // Weather and tunnel lighting stay in the shared course coordinates.
    if(normal.z<0.)coursePos=normal.xy;
    float x=abs(uv.x),d=coursePos.y,kind=cyclone();
    float film=0.;
    if(kind!=0. && kind!=3. && x<8.01){
      film=localWeather(d);
      if(passage.w>0.)film*=1.-roofAt(d);
    }
    // Reflection mip levels need the neighbouring rays at a wet/dry
    // boundary. Extend only the sample footprint, never the water film.
    bool wet=(kind==1. || kind==5.) && film+fwidth(film)>0.;
    vec3 sky=vec3(0.);
    float grazing=0.;
    if(m==3 || m==8 || (m==5 && x>8.) || (hasPatch && circuit!=1 && circuit!=4) || wet){
      vec3 ray=normalize(view*vec3(1.,-1.,1.));
      sky=environmentMap(ray);
      grazing=sq(1.-abs(ray.y));
    }
    c.rgb=floorColor(m,sky,hasPatch,c.rgb,kind==1.?film:0.);
    c.a*=1.-smoothstep(${shoreFade}.,86.,x);
    if (film>0.) {
      vec3 road=c.rgb;
      ${roadWeather}
      c.rgb=road;
    }
  }else if(m==-49 || m==-50){c=iceCliff(c,m==-50);
  }else if(m==-48){c.rgb=divideWall(c.rgb);
  }else if(m==-11){
    float h=uv.x;
    float sideLight=.78+.14*sin(h*7.5)+.11*cos(h*14.);
    // Add the pixel footprint's variance to the two Gaussian highlights.
    // Their total light stays fixed as each narrows below a pixel.
    vec2 slope=vec2(dFdx(h),dFdy(h));
    float fade=distantPaint();
    const vec2 sharp=vec2(660.,1300.);
    vec2 scale=fade>0.?inversesqrt(1.+sharp*(dot(slope,slope)*fade/6.)):vec2(1.);
    vec2 offset=(h-vec2(.89,.71))*scale;
    vec2 shine=scale*exp(-sharp*(offset*offset));
    float specular=shine.x*.39,reflector=shine.y*.37;
    c.rgb=c.rgb*(sideLight+.13)+specular*sun+reflector*haze;
    float grain=tile(0,uv*vec2(1.2,.52)).g;
    float joint=abs(mod(uv.y+3.,6.)-3.);
    float bolt=length(vec2(joint-.16,h-.54));
    float mask=1.-smoothstep(13.,48.,view.z);
    c.rgb*=.91+.09*sin(uv.y*.11)+(grain-.42)*.29*mask;
    c.rgb*=1.-.47*mask*(1.-smoothstep(.012,.039,joint));
    c.rgb=mix(c.rgb,vec3(.15,.23,.30)+sun*(.61*smoothstep(.52,.55,h)),mask*(1.-smoothstep(.044,.079,bolt)));
    if(!themed){
      if(circuit==2)c.rgb+=vec3(.08,.08,.24)*smoothstep(.48,1.,h);
      if(circuit==3)c.rgb=mix(c.rgb,vec3(.73,.93,1.),.32);
      if(circuit==4)c.rgb=c.rgb*vec3(.63,.53,.66)+vec3(1.,.21,.014)*reflector*2.;
      if(circuit==5)c.rgb=mix(c.rgb,c.rgb.grb,.62)*vec3(.98,1.16,.71);
    }
    if(course>=6){
      float spread=(abs(slope.x)+abs(slope.y))*.54*fade;
      float strip=paintBand(h-.73,.044-spread,.062+spread);
      c.rgb=mix(c.rgb,trimLight,strip*.87)+trimLight*reflector;
    }
  }
  else if(m==-20){
    vec2 p=uv*vec2(.096,1.28);
    vec3 crest=tile(3,p+vec2(clock*.0023,-clock*.009));
    vec3 spray=tile(3,vec2(p.x*2.3,p.y*.82-clock*.014)+crest.rg*.31);
    float rim=smoothstep(.56,.93,uv.y+.18*spray.g-.11*crest.r);
    vec3 water=mix(vec3(.015,.27,.58),vec3(.02,.84,.89),.25*crest.r+spray.g*.74);
    vec3 mist=mix(vec3(.45,.92,1.),vec3(1.),spray.g);
    c.rgb=mix(water,mist,smoothstep(.78,1.31,rim+.22*spray.g+crest.r*.33));
    c.rgb+=sun*.17*pow(crest.g,4.)+skyline(vec2(uv.x*.018,.52))*.13;
  }` : ''}
${type & objects ? `  if(m==-28 || m==-14 || m==-5 || m==-6){
    c.rgb=lacquer(c.rgb,m);
  }` : ''}

${type & architecture ? `  ${match}(m<=-41&&m>=-46){c.rgb=formation(m,c.rgb);
  }else if(m<=-31 && m>=-35){c.rgb=landmark(m,c.rgb);
  }` : ''}

${type & solid ? `  ${match}(m==-10${type & surface?' || m==-2':''}${grid?' || m==-7':''}){
    c*=sprite(${type & surface?'m':'-10'},uv);
    if(c.a<.035) discard;
    if(m==-10){
      // The art supplies surface detail. Actual normals distinguish
      // foliage overhangs, steep rock, side walls and sunlit roofs.
      vec3 n=normalize(normal);
      float key=saturate(dot(n,lightDir));
      float sky=.5+.5*n.y;
      c.rgb*=vec3(.602,.64,.72)+(.14+.081*haze)*sky+sun*(.47*key+.05);
      c.rgb=mix(c.rgb,haze,.035);
      c.rgb*=circuit==1?vec3(1.09,.91,.79):circuit==2?vec3(.83,.84,1.):vec3(.99,1.,1.02);
    }
${type & surface ? `    else{
      vec3 n=${grid?'m==-7?normalize(normal):':''}vec3(0.,.7,.7);
      vec3 ray=reflect(normalize(view),n);
      float spec=pow(saturate(dot(ray,lightDir)),18.);
      float side=max(0.,dot(n,lightDir));
      c.rgb=c.rgb*(vec3(.93,.933,.98)+sun*.17*side)+sun*spec*.22;
      if(circuit==2) c.rgb+=vec3(.1,.18,.28)*abs(n.x);
      c.rgb+=sun*.32*pow(side,5.);
${grid?`      // The curved rear fascia carries its own paint atlas. A
      // second broad window above the road keeps the base colour readable.
      if(m==-7){
        float over=saturate(dot(n,vec3(lightDir.xy,-abs(lightDir.z))));
        c.rgb*=1.+.18*over;
        c.rgb+=.78*finishLight(ray,lightDir,haze)+.28*sq(over*over);
      }`:''}
    }` : ''}
  }` : ''}


${type & solid ? `  ${match}(m==-4){
${radial}
  }` : ''}
${type & surface ? `  ${match}(m==-16) {
    float key=saturate(dot(normalize(normal),lightDir));
    c.rgb*=vec3(.54,.55,.64)+sun*(.65*key+.18)+.26*(tile(0,uv*6.).g-.42);
  }` : ''}
${type === layers ? `  ${night}
  // Shadows, glows and shields share the fog and tunnel lighting below,
  // but skip the particle materials and the shadow-map lookup.
  if(m==-4 || m==-9 || m==-8){
    if(m==-8&&uv.y<0.){
      float d=sq(uv.x);
      float rim=1.-smoothstep(.014,.065,d);
      float glow=smoothstep(.69,.99,abs(dot(normalize(normal),vec3(-.61,.77,-.18))));
      c.rgb=mix(vec3(.04,.31,.76),c.rgb,rim);
      c.rgb+=vec3(.62,.35,.14)*glow*(1.-smoothstep(.06,.16,d));
      c.a*=.041+.61*rim+(.36+.26*glow)*(1.-smoothstep(.06,.26,d));
    }else{
${radial}
    }
    ${cutoff}
  }else{
    if(m==-17 || m==-18){
      if(m==-17 && dot(2.*uv-1.,2.*uv-1.)>=.95)discard;
      c=vapor(c,uv,m==-18);
    }else{
      if (m==-60 || m==-62) {pixel=cloudSurface(c,m);return;}
      if (m==-66 || m==-67) {
        c=surfLayer(m,c);
        if(m!=-67)c.rgb=diveLight(c.rgb);
        pixel=c;
        return;
      }
      if(m==-21){
        c=funnel(uv,c.a);
      }else if(m==-22){
        c=ribbon(uv,c);
      }
      if(m==-19){
        c.a*=exp(-6.*sq(uv.x-.5))*(1.-smoothstep(.04,1.,uv.y));
      }
    }
    ${cutoff}
${tint}
${shade}
  }` : `  ${cutoff}
  ${night}
${tint}
  if(m>=0 || (m!=-4 && m!=-9 && m!=-8)){
${shade}
  }
  if(course>=6 && (m==-10 || m==-16 || (m<=-31 && m>=-46))){
    if(course==11){
      float bloom=smoothstep(.28,.71,c.r-c.g*.68);
      c.rgb*=mix(flora,vec3(.93,.82,1.14),bloom);
      c.rgb+=vec3(.15,.06,.22)*bloom;
    }else c.rgb*=flora;
  }`}
  ${type & ground ? 'if(m>=0 || m==-11)c.rgb=paperTone(c.rgb);' : type === scenery ? 'if(m==-47)c.rgb=paperTone(c.rgb);' : ''}
  float mist=1.-exp(-(${opaque('m==-47?.000013:')}${hazeDepth})*sq(max(0.,z-6.)));
  vec3 air=haze+sun*(night?.055:.128)*exp(-7.*sq(view.x/z-lightDir.x));
  c.rgb=mix(c.rgb,air,mist*${hazeMix});
  c.rgb=mix(c.rgb,haze,(night?.04:.033)*smoothstep(4.,32.,z));
  ${airWeather}
${type & basic ? `  // The shell is already lit by its own guide lights. Shade pavement in
  // road coordinates. This keeps the lamps glued to the vehicle in turns.
  if(passage.w>0.${opaque(' && m>-31 && m!=-10')}){
    bool road=${type===ground?'m>=0 || m==-11':'false'};
    float at=road?coursePos.y:passage.z+dot(view.xz,trackForward.xy);
    float roof=roofAt(at);
    // The tunnel roof ends at its columns. Grass and plinths visible
    // beyond them remain in daylight, even on the same depth row.
    if(themed && road && m!=-11)roof*=1.-smoothstep(9.,14.,abs(coursePos.x));
    if(roof>.001){
      float gap=at-(passage.z+beam.z);
      float g=max(0.,gap);
      float reach=1.-smoothstep(8.,29.,g);
      float x=road&&m!=-11?coursePos.x-beam.x:dot(view.xz,vec2(trackForward.y,-trackForward.x))-trackForward.z;
      x-=beam.y*.135*g;
      float lensWidth=1.13+.19*g;
      float cone=exp(-1.53*sq((abs(x)-.99)/lensWidth))*reach*smoothstep(1.,3.6,g);
      float pulse=.5+.5*cos(1.0472*(at-passage.x));
      vec3 glow=circuit==4||circuit==1?vec3(.61,.26,.05):vec3(.098,.44,.63);
      vec3 light=vec3(.038,.04,.086)+glow*.17*pulse+vec3(.82,.82,.76)*cone;
      if(road){
        float wall=m==-11?1.:smoothstep(6.7,8.02,abs(coursePos.x));
        light+=glow*wall*(.18+.23*pulse);
        c.rgb+=vec3(.23,.22,.18)*cone;
      }else{
        float close=1.-smoothstep(9.,18.,z);
        light+=vec3(.28,.31,.38)*close;
        float flare=smoothstep(.58,.95,max(c.r,c.b));
        if(m==-9||m==-8) light+=.75;
        if(${opaque('m==-2||m==-7||m==-5||')}m==-1)
          light+=vec3(.55,.39,.32)*flare;
      }
      c.rgb*=mix(vec3(1.),light,roof);
    }
${type===ground?'    if (road) c.rgb=portalLight(c.rgb,coursePos,m==-11);':''}
  }` : ''}
  c.rgb=diveLight(c.rgb);
  pixel=c;
// @endglsl
}`

}
