precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 uRes,uShift;
uniform vec3 uCam,uSun,uSunCol;
uniform mat3 uRot;
uniform float uFocal,uSeason,uHmin;
uniform sampler2D uNoise,uStone,uSoil;

float sat(float x){return clamp(x,0.,1.);}
float sq(float x){return x*x;}
float hash(vec2 p) {
  vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
  a+=dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){return textureLod(uNoise,(p+.5)/256.,0.).r;}
float fbm(vec2 p){
  mat2 r=mat2(1.61,1.23,-1.23,1.61);
  return .51*noise(p)+.26*noise(r*p)+.14*noise(r*r*p)+.09*noise(r*r*r*p);
}
vec3 ray(){
  return normalize(uRot*vec3((2.*gl_FragCoord.xy-uRes)/uRes.y-uShift,uFocal));
}
float pixel(float t){return max(.0008,2.*t/(uRes.y*uFocal));}
float depth(float t){return t/(t+8.);}
float day(){return smoothstep(-.16,.13,uSun.y);}
vec3 skyLight(){return mix(vec3(.025,.026,.047),vec3(.21,.30,.42),day());}
vec3 horizon(vec3 d){
  float h=max(0.,d.y),a=pow(max(0.,dot(d,uSun)),5.);
  float eve=1.-smoothstep(.01,.43,uSun.y);
  vec3 low=mix(vec3(.40,.58,.83),vec3(1.05,.51,.23),eve*(.55+.45*a));
  vec3 high=mix(vec3(.012,.114,.343),vec3(.053,.103,.26),eve);
  return mix(low,high,1.-exp(-h*5.6))*(.055+day()*.945)+uSunCol*a*.26;
}
vec3 sky(vec3 rd){
  vec3 c=horizon(rd);
  float h=max(.02,rd.y);
  float mu=max(0.,dot(rd,uSun));
  float glow=pow(mu,60.);
  c+=uSunCol*(glow*.52+pow(mu,800.)*.83+smoothstep(.99994,.99999,mu)*25.);
  // Two frequencies of wind-sheared cloud cover on a layer at 3 km.
  vec2 q=(rd.xz/h+uCam.xz/3000.)*vec2(2.2,3.1);
  float v=fbm(q+fbm(q*2.)*.38)*.72+fbm(q*7.2)*.28;
  float border=fbm(q*21.)*.09;
  float dens=smoothstep(.519,.75,v+border)*smoothstep(.015,.20,h);
#ifdef DESERT
  dens*=.24;
#endif
  float edge=1.-smoothstep(.55,.78,v);
  vec3 clouds=skyLight()*1.1+uSunCol*(.38+edge*.82+glow*2.);
  return mix(c,clouds,dens*.94);
}
vec3 haze(vec3 col,vec3 rd,float t) {
#ifdef DESERT
  vec3 fog=vec3(.000153,.000211,.000254);
#elif defined(CANYON)
  vec3 fog=vec3(.000063,.000094,.000137);
#else
  vec3 fog=vec3(.00028,.00033,.00042);
#endif
  vec3 tr=exp(-fog*t);
  return col*tr+horizon(normalize(vec3(rd.x,.095,rd.z)))*(1.-tr);
}
vec3 grade(vec3 x){
  // Filmic shoulder with a little colour retained in the highlights.
  x=max(x,vec3(.0))*.74;
  vec3 a=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14);
  vec2 uv=gl_FragCoord.xy/uRes-.5;
  a*=1.-.38*dot(uv,uv);
  a=mix(vec3(dot(a,vec3(.21,.72,.07))),a,1.08);
  return pow(clamp(a,0.,1.),vec3(.4545))+(hash(gl_FragCoord.xy)-.5)*.004;
}
vec3 light(vec3 albedo,vec3 n,float sh,float ao){
  vec3 sun=uSunCol*max(dot(n,uSun),0.)*sh*2.1;
  vec3 ambient=skyLight()*(.52+.45*n.y);
  vec3 bounce=uSunCol*vec3(.30,.12,.054)*(.7-.6*n.y);
  return albedo*(sun+(ambient+bounce)*ao);
}
// Triplanar material with an explicit footprint so derivatives stay valid at silhouettes.
vec3 stone(vec3 p,vec3 n,float fp,float scale){
  vec3 w=n*n; w*=w; w/=max(dot(w,vec3(1)),.0001);
  p/=scale;
  float lod=max(0.,log2(fp*870./scale));
  return textureLod(uStone,p.zy,lod).rgb*w.x+
         textureLod(uStone,p.xz,lod).rgb*w.y+
         textureLod(uStone,p.xy,lod).rgb*w.z;
}
