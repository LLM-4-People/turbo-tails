import { routes } from './catalog.js'

// Resolve the integer shader selector from the actual catalogue. Reordering
// the picker also reorders the matching road, horizon and reflection.
export const courseOfName = name => routes.findIndex(route => route.world === name)

// Course-space enamel, paper, timber and alloy. Reuse the asphalt grain
// and filter joints on the actual projected footprint to avoid moiré.
export const worldFloor = `
// @glsl
vec3 worldDeck(vec2 p, bool edge, float grain, float fade){
  float x=abs(p.x);
  float t=p.y;
  vec3 base=edge ? vergeTone : roadTone;
  vec2 scale=vec2(.5,.16);
  float cut=.24,join=0.;
  vec3 accent=trimLight;
  if(course==${courseOfName('tiny')}){
    if(edge){
      scale=vec2(.19);
      vec2 tileId=floor(p*scale);
      float parity=mod(tileId.x+tileId.y,2.);
      base=mix(vec3(1.,.91,.67),vec3(.83,.31,.16),parity*(1.-fade));
      join=.67;
    }else{
      float grainLine=sin(p.x*33.+sin(t*.48)+grain*8.);
      base+=vec3(.026,.022,.016)*grainLine*(1.-fade);
      scale=vec2(.74,.038);
      join=.34;
    }
  }else if(course==${courseOfName('atlas')} || course==${courseOfName('paint')}){
    // Vellum ends and fine printed registration crosses at the page folds.
    bool atlas=course==${courseOfName('atlas')};
    scale=atlas ? vec2(.33) : vec2(.067,.105);
    if(edge)base=mix(base,vec3(1.,.86,.61),atlas?.61:.38);
    else if(atlas)base=mix(base,vec3(.88,.62,.34),.31);
    join=edge?.42:.15;
    if(atlas)accent=vec3(.06,.2,.39);
  }else if(course==${courseOfName('vinyl')}){
    float grooves=cos(22.*x+sin(t*.13));
    base*=.95+.17*grooves*(1.-fade);
    if(edge)base+=trimLight*.14*cos(t*.36);
    else base+=trimLight*.27*exp(-1.6*abs(x-6.2));
    scale=vec2(.27,.06);
    cut=.04;
  }else if(course==${courseOfName('garden')}){
    vec2 leaf=tile(6,p*.16).rg-.42;
    base=edge ? base*(.89+.93*leaf.g)+vec3(.48,.23,.07)*leaf.r :
      base*(.92+.37*leaf.r)+vec3(.06,.03,0.);
    return base+grain*(edge?.49:.81);
  }else if(course==${courseOfName('park')}){
    // Striped midway planks, alternating weathered paint along the apron.
    scale=vec2(.17,.67);
    if(edge)base=mix(base,accent,.27*step(.5,fract(t*.18))*(1.-fade));
    join=.42;
  }else if(course==${courseOfName('orbit')}){
    scale=vec2(.22,.095);
    float rock=tile(7,p*.057).r-.43;
    base+=edge ? rock*vec3(.48,.41,.63) : vec3(rock*.09);
    join=.34;
  }else if(course==${courseOfName('clock')} || course==${courseOfName('time')}){
    scale=vec2(.21,.08);
    float tooth=smoothstep(.22,.29,abs(fract(t*.69)-.5));
    float arc=edge ? .094 : .36*smoothstep(5.62,6.6,x);
    base+=accent*tooth*arc*(1.-fade);
    join=.43;
  }else{
    scale=vec2(.41,.126);
    float lead=abs(x-6.39-.28*clamp(6.*sin(t*.4),-1.,1.));
    float trace=1.-smoothstep(.03,.09,lead);
    float socket=1.-smoothstep(.11,.16,length(vec2(lead,mod(t,9.)-4.5)));
    base+=accent*(trace*.37+socket*.62)*(1.-fade);
    join=.32;
  }
  vec2 f=abs(fract(p*scale)-.5);
  float u=max(f.x,f.y);
  float crack=smoothstep(.476,.5,u);
  float rim=smoothstep(.45,.48,u)*(1.-crack);
  return base*(1.-join*crack*(1.-fade))+
    accent*rim*cut*(1.-fade)+grain*(edge?.54:.76);
}
// @endglsl
`
