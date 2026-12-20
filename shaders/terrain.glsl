out vec4 fragColor;
uniform sampler2D uH,uHF,uT,uF,uShade;
uniform vec4 uFar,uTB,uShadowBox;
uniform float uMpp,uWidth,uTop,uProg,uFloor;
uniform vec3 uLay;

vec4 sampleGrid(sampler2D tex,vec2 uv){
#ifdef HWLIN
  return textureLod(tex,uv,0.);
#else
  ivec2 size=textureSize(tex,0);
  vec2 t=clamp(uv*vec2(size)-.5,vec2(0.),vec2(size)-1.001);
  ivec2 i=ivec2(t);
  vec2 f=fract(t);
  return mix(mix(texelFetch(tex,i,0),texelFetch(tex,i+ivec2(1,0),0),f.x),
             mix(texelFetch(tex,i+ivec2(0,1),0),texelFetch(tex,i+1,0),f.x),f.y);
#endif
}
vec4 terrain(vec2 x){
  vec2 e=min(x,uWidth-x);
  float edge=min(e.x,e.y);
  if(edge>=280.) return sampleGrid(uH,x/uWidth);
  vec4 f=sampleGrid(uHF,(x-uFar.xy)/uFar.z);
  if(edge<=0.) return f;
  vec4 a=sampleGrid(uH,x/uWidth);
  return vec4(mix(f.x,a.x,smoothstep(0.,280.,edge)),max(a.y,f.y)+abs(a.x-f.x)*.006,max(a.zw,f.zw));
}
vec4 trail(vec2 x){
  vec2 uv=(x-uTB.xy)/uTB.zw;
  if(any(greaterThan(abs(uv-.5),vec2(.5))))return vec4(60.,0.,0.,0.);
  return textureLod(uT,uv,0.);
}
vec2 ways(vec2 x){
#ifdef CANYON
  return textureLod(uF,x/uWidth,0.).rg;
#else
  return vec2(999.);
#endif
}
float surface(vec3 p,vec4 h,float fp){
  float y=p.y-h.x;
  vec2 x=p.xz;
#ifdef CANYON
  vec4 tr=trail(x);
  float bench=1.-smoothstep(.98,2.8,tr.x);
  y-=bench*tr.y;
  y+=1.35*(1.-smoothstep(5.,11.,ways(x).x));
  // A 3D signed displacement at cliffs. Suppress it at the walking path.
  float cliff=smoothstep(.6,2.2,h.y)*uLay.y*smoothstep(3.,9.,tr.x);
  vec2 q=vec2(x.x+x.y*.71,p.y)*vec2(.046,.19);
  float ledges=noise(q+noise(x*.08)*.47)+.37*noise(q*3.8)-.685;
  y+=(1.-bench)*(.38*(noise(x*.28)-.5)+cliff*ledges*3.);
#elif defined(HENGE)
  float r=length(x-2048.);
  y-=.48*exp(-sq((r-48.)/2.4))-.65*exp(-sq((r-53.)/2.6));
#elif defined(DESERT)
  y+=.28*(noise(x*.12)-.5);
#endif
  return y;
}
float field(vec3 p,float fp){return surface(p,terrain(p.xz),fp);}
// Layered jointing on steep rock. Sample the profile at the ray footprint
// to avoid replacing distant surfaces with subpixel grooves.
float relief(vec3 p){
  vec2 v=vec2(p.x-.61*p.z,p.y);
  vec2 q=v*vec2(.063,.034)+noise(v*.024);
  float crack=abs(fbm(q)-.52);
  return (.37*noise(q*1.7)+.34*crack+.21*noise(q*5.3)+.08*noise(q*13.));
}
vec3 roughNormal(vec3 p,vec3 n,float fp){
  float e=clamp(fp*.62,.38,3.);
  vec3 u=vec3(e,0,0),v=u.yxz;
  float x=relief(p+u)-relief(p-u);
  float y=relief(p+v)-relief(p-v);
  vec3 g=vec3(x,y,-.61*x);
  return normalize(n+(g-n*dot(n,g))*(1.-smoothstep(.51,1.,n.y))*1.83/e);
}
vec3 normalAt(vec3 p,float fp){
  float e=max(.08,min(18.,fp*.64));
  vec3 x=vec3(e,0,0),z=x.zyx;
  return normalize(vec3(field(p+x,fp)-field(p-x,fp),2.*e,field(p+z,fp)-field(p-z,fp)));
}
// Skip empty air using two dilated elevation envelopes. Use the local slope
// bound for the final approach and bracket the sign change before shading.
float march(vec3 ro,vec3 rd){
  float t=.045;
  if(ro.y>uTop) {
    if(rd.y>=0.)return -1.;
    t=max(t,(ro.y-uTop)/(-rd.y));
  }
  float prev=0.;
  for(int i=0;i<360;i++){
    vec3 p=ro+rd*t;
    if(t>18000. || (p.y>uTop && rd.y>=0.))break;
    vec4 h=terrain(p.xz);
    vec2 b=min(p.xz,uWidth-p.xz);
    float m=min(b.x,b.y)<-uFar.w*3. ? uFar.w : uMpp;
    float gap=p.y-h.x;
    float fp=pixel(t);
#ifdef CANYON
    float margin=6.6;
#else
    float margin=.8;
#endif
    if(gap>margin){
      float jump=max(min(8.*m,p.y-h.z-margin),min(48.*m,p.y-h.w-margin));
      float safe=min(2.5*m,(gap-margin)*inversesqrt(1.+h.y*h.y));
      prev=t;
      t+=max(max(jump,safe),max(.55,t*.005));
      continue;
    }
    float d=surface(p,h,fp);
    if(d<=0.){
      for(int j=0;j<6;j++) {
        float mid=(prev+t)*.5;
        if(field(ro+rd*mid,fp)>0.)prev=mid; else t=mid;
      }
      return t;
    }
    prev=t;
    float dt=d*inversesqrt(1.+h.y*h.y);
    // Once well beyond the local objects, accelerate grazing rays across plains.
    float minStep=max(.065,t*mix(.0042,.015,smoothstep(190.,1200.,t)*(1.-smoothstep(.08,.32,h.y))));
    t+=max(minStep,min(2.5*m,dt*.82));
  }
  return -1.;
}

float shadow(vec3 p,float fp){
  if(uSun.y<=0.) return 0.;
  float sh=1.;
  float t=max(.7,fp*1.6);
  for(int i=0;i<40;i++){
    vec3 q=p+t*uSun;
    if(q.y>uTop)break;
    vec4 h=terrain(q.xz);
    float d=q.y-h.x;
    sh=min(sh,(d+.72+fp*.59)*17./t);
    if(sh<.01)return 0.;
    t+=max(.72+t*.105,min(620.,d*.64/(.75+h.y)));
  }
  return smoothstep(0.,1.,sh);
}

float occlusion(vec3 p,vec3 n){
  float oc=0.;
  for(int i=0;i<5;i++){
    float a=float(i)*1.25664;
    vec2 v=vec2(sin(a),cos(a));
    float elev=0.;
    for(float d=5.;d<400.;d*=8.){
      float h=(terrain(p.xz+v*d).x-p.y)/d;
      elev=max(elev,(dot(n.xz,v)+n.y*h)*inversesqrt(1.+h*h));
    }
    oc+=sat(elev);
  }
  return 1.-.155*oc;
}

vec3 material(vec3 p,vec3 n,float fp,vec2 ft,vec4 tr){
  vec2 x=p.xz;
  float E=p.y+uHmin;
  float broad=fbm(x*.009);
  vec3 soil=textureLod(uSoil,x/5.,max(0.,log2(fp*190.))).rgb;
  float scatter=fbm(x*.4);
#ifdef CANYON
  float relative=p.y-uFloor;
  float e=relative+(broad-.5)*94.+(noise(x*.047)-.5)*9.;
  vec3 c=mix(vec3(.27,.111,.063),vec3(.49,.18,.084),smoothstep(80.,240.,e));
  c=mix(c,vec3(.73,.42,.235),smoothstep(275.,375.,e));
  c=mix(c,vec3(.81,.66,.47),smoothstep(410.,510.,e));
  vec3 stoneA=stone(p,n,fp,120.)*vec3(2.66,3.64,4.94);
  vec3 stoneB=stone(p+82.,n,fp,10.)*vec3(2.66,3.64,4.94);
  float s=x.x*.83+x.y*.56;
  float strata=E+4.*broad+1.3*noise(x*.035)+.45*noise(x*.215);
  float band=fbm(vec2(s*.021,strata*.285));
  float seam=1.-smoothstep(.025,.16+min(.5,fp*.22),abs(fract(strata*.22)-.5));
  float stain=smoothstep(.44,.73,fbm(vec2(s*.078,E*.0065)+broad));
  c*=mix(vec3(1.),stoneA,.94)*mix(vec3(1.),stoneB,.64);
  c*=.73+.44*band+.15*noise(vec2(s*.7,E*.52))-.16*seam*(1.-smoothstep(.55,3.,fp));
  c=mix(c,c*vec3(.26,.29,.34),stain*(1.-sat(n.y)));
  float meadow=smoothstep(.55,.92,n.y)*max(1.-smoothstep(20.,80.,relative),.48);
  float green=sat((noise(x*.053)*.5+scatter*.5-.2)*1.8);
  vec3 grass=mix(vec3(.18,.205,.065),vec3(.33,.242,.075),step(1.5,uSeason));
  vec3 dirt=mix(vec3(.36,.205,.125),grass,green);
  c=mix(c,dirt*(.52+soil*.85),meadow);
  float can=smoothstep(.44,.65,.46*noise(x*.031)+.54*noise(x*.39));
  c=mix(c,vec3(.045,.060,.023),smoothstep(.44,.94,n.y)*can*smoothstep(140.,440.,length(p-uCam))*.74*uLay.x);
  c=mix(c,vec3(.13,.067,.047),1.-smoothstep(3.,4.,ft.y));
  return mix(c,soil*soil*vec3(1.45,1.15,1.),1.-smoothstep(.78,1.15,tr.x+.26*(scatter-.5)));
#elif defined(DESERT)
  float ripple=noise(x*vec2(.34,2.6)+broad*4.);
  return vec3(.58,.361,.156)*(.35+.75*broad+.17*ripple+.36*scatter)*mix(vec3(1.),soil*vec3(2.,2.85,3.68),.75);
#elif defined(MEADOW)
  float line=noise(x*.07);
  vec3 grass=mix(vec3(.046,.084,.025),vec3(.174,.234,.07),broad*.8+line*.2);
  return grass*(.51+soil*vec3(1.65,2.,3.8))*(.8+.36*scatter);
#else
  vec3 grass=mix(vec3(.134,.103,.034),vec3(.48,.268,.074),smoothstep(.28,.72,broad));
  if(uSeason<.5)grass*=vec3(.62,1.14,.91);
  float track=(1.-smoothstep(.18,.34,abs(tr.x-.88)))*.34;
  return mix(grass*(.4+soil)*(.68+.64*scatter),vec3(.46,.21,.085),track);
#endif
}
#ifdef PYRAMIDS
#include pyramids
#endif
void main(){
  vec3 rd=ray();
  float t=march(uCam,rd);
  vec3 col;
#ifdef PYRAMIDS
  vec3 pyramid;
  float hit=castPyramids(rd,t,pyramid);
  if(hit>0.){
    fragColor=vec4(grade(haze(pyramid,rd,hit)),1.);
    gl_FragDepth=depth(hit);
    return;
  }
#endif
  if(t<0.){
    col=sky(rd); gl_FragDepth=.99999;
  }else{
    vec3 p=uCam+rd*t;
    float fp=pixel(t);
    vec3 n=normalAt(p,fp);
#ifdef CANYON
    n=roughNormal(p,n,fp);
#endif
    vec2 ft=ways(p.xz);
    vec4 tr=trail(p.xz);
    vec3 c=material(p,n,fp,ft,tr);
    float sh=shadow(p+n*(.38+fp*.52),fp);
    float ao=occlusion(p,n);
#ifdef PYRAMIDS
    sh*=pyramidShadow(p);
#endif
    vec2 uv=(p.xz-uShadowBox.xy)/uShadowBox.zw;
    float local=0.;
    if(all(lessThan(abs(uv-.5),vec2(.5)))) local=textureLod(uShade,uv,0.).a;
    sh*=1.-local*.94;
    ao*=1.-local*.5;
    col=light(c,n,sh,ao);
    if(ft.x<8.){
      vec3 wn=normalize(vec3(noise(p.xz*.9)-.5,8.,noise(p.xz*1.3)-.5));
      float f=.07+.85*pow(sat(1.+dot(rd,wn)),4.);
      vec3 water=vec3(.024,.115,.117)*(skyLight()+uSunCol*sh)+horizon(reflect(rd,wn))*f*.7;
      col=mix(col,water,1.-smoothstep(5.8,7.9,ft.x));
    }
    col=haze(col,rd,t);
    if(uLay.z>.5 && tr.x<15.){
      float line=1.-smoothstep(.26,.5, tr.x/(1.+fp*3.));
      col=mix(col,tr.z<uProg?vec3(.89,.74,.4):vec3(1.,.46,.025),line*.88*smoothstep(4.,14.,t));
    }
    gl_FragDepth=depth(t);
  }
  fragColor=vec4(grade(col),1.);
}
