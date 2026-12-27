import { routes } from './catalog.js'

// Resolve the integer shader selector from the actual catalogue. Reordering
// the picker also reorders the matching road, horizon and reflection.
export const courseOfName = name => routes.findIndex(route => route.world === name)

// Course-space enamel, paper, timber and alloy. Reuse the asphalt grain
// and filter joints on the actual projected footprint to avoid moiré.
export const worldFloor = `
// @glsl
vec3 worldDeck(vec2 p, bool edge, float grain, float fade, vec2 width, vec2 key){
  float x=abs(p.x);
  float t=p.y;
  vec3 base=edge ? vergeTone : roadTone;
  vec2 scale=vec2(.5,.16);
  float cut=.18,join=0.;
  bool alloy=false;
  vec3 accent=trimLight;
  if(course==${courseOfName('tiny')}){
    if(edge){
      scale=vec2(.19);
      vec2 tiles=p*scale;
      float parity=mod(dot(floor(tiles),vec2(1.)),2.);
      vec2 coverage=smoothstep(vec2(0.),.002+width*scale*.55,.5-abs(fract(tiles)-.5));
      parity=mix(.5,parity,coverage.x*coverage.y);
      base=mix(vec3(1.,.91,.67),vec3(.83,.31,.16),mix(parity,.5,fade));
      join=.67;
    }else{
      float grainLine=sin(p.x*33.+sin(t*.48)+grain*8.)*(1.-smoothstep(.036,.11,width.x));
      base+=vec3(.026,.022,.016)*grainLine*(1.-fade);
      scale=vec2(.74,.038);
      p.y+=floor(p.x*scale.x)*8.42;
      join=.53;
    }
  }else if(course==${courseOfName('atlas')} || course==${courseOfName('paint')}){
    // Vellum ends and fold lines.
    bool atlas=course==${courseOfName('atlas')};
    scale=atlas ? vec2(.33) : vec2(.067,.105);
    if(edge)base=mix(base,vec3(1.,.86,.61),atlas?.61:.38);
    else if(atlas)base=mix(base,vec3(.88,.62,.34),.31);
    join=edge?.42:.15;
    if(atlas)accent=vec3(.06,.2,.39);
  }else if(course==${courseOfName('vinyl')}){
    float grooves=cos(22.*x+sin(t*.13))*(1.-smoothstep(.061,.17,width.x));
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
    float fiber=sin(t*21.+grain*7.+sin(.82*x+t*.28));
    base*=1.+.074*fiber*(1.-smoothstep(.06,.17,width.y))*(1.-fade);
    if(edge)base=mix(base,accent,.27*smoothstep(-.12,.12,sin(t*1.13))*(1.-fade));
    join=.42;
  }else if(course==${courseOfName('orbit')}){
    scale=vec2(.22,.095);
    float rock=tile(7,p*.057).r-.43;
    base+=edge ? rock*vec3(.48,.41,.63) : vec3(rock*.09);
    join=.34;
  }else if(course==${courseOfName('clock')} || course==${courseOfName('time')}){
    scale=vec2(.21,.08);
    float tooth=smoothstep(.16,.33,abs(fract(t*scale.y*4.)-.5));
    float arc=edge ? .094 : .36*smoothstep(5.62,6.6,x);
    base+=accent*tooth*arc*(1.-fade);
    join=.43;
    alloy=true;
  }else{
    scale=vec2(.41,.126);
    float lead=abs(x-6.39-.28*clamp(6.*sin(t*.4),-1.,1.));
    float trace=1.-smoothstep(.03,.09,lead);
    float socket=1.-smoothstep(.11,.16,length(vec2(lead,mod(t,9.)-4.5)));
    base+=accent*(trace*.37+socket*.62)*(1.-fade);
    join=.32;
    alloy=true;
  }
  // Distances in metres keep plank end cuts as narrow as their
  // longitudinal seams. Fade bevels before they become subpixel.
  vec2 grid=p*scale;
  vec2 f=fract(grid)-.5;
  vec2 gap=(.5-abs(f))/scale;
  float u=min(gap.x,gap.y);
  float w=gap.x<gap.y?width.x:width.y;
  float light=gap.x<gap.y?key.x*sign(f.x):key.y*sign(f.y);
  float filterWidth=.013+.52*w;
  float joint=1.-smoothstep(.018-filterWidth,.018+filterWidth,u);
  float rim=(1.-smoothstep(.037,.089+filterWidth,u))*(1.-joint);
  float dye=fract(dot(floor(grid),vec2(.44,.73)))-.5;
  float amount=(1.-fade)*(1.-smoothstep(.046,.22,w));
  float closeup=(1.-fade)*(1.-smoothstep(.041,.19,max(width.x,width.y)));
  base*=1.+.34*join*dye*closeup-amount*(join*joint-.24*rim*light);
  if(alloy){
    // Countersunk heads and a dark retaining ring at each plate corner.
    vec2 head=gap-.19;
    float r=dot(head,head);
    float nut=1.-smoothstep(.003,.012,r);
    base+=closeup*(sun*(.19-1.6*dot(head,key*sign(f)))*nut-
      base*.39*(1.-smoothstep(.012,.023,r)));
  }
  return base+accent*cut*rim*(.58+.51*light)*amount+grain*(edge?.54:.76);
}
// @endglsl
`
