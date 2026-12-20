// (east, south, base altitude, half side). Intersect the four sloping
// half-spaces and the truncated summit. Small pyramids use the same model.
const vec4 bases[9]=vec4[](
 vec4(322,-340,60,115.17),vec4(0,0,70,107.63),vec4(-241,402,74,51.5),
 vec4(-278,498,74,18),vec4(-239,498,74,17),vec4(-200,498,74,20),
 vec4(469,-385,60,24),vec4(469,-330,60,24),vec4(469,-275,60,23));
vec3 center(int i){return vec3(bases[i].x+2048.,bases[i].z-uHmin,bases[i].y+2048.);}
float slope(int i){return i==1?1.333:i<3?1.272:1.12;}
float top(int i){return i==0?138.5:i==1?136.4:i==2?61.:bases[i].w*.79;}
float sdPyramid(vec3 p,int i){
  float k=slope(i);
  float wall=(max(abs(p.x),abs(p.z))-bases[i].w)*k+p.y;
  return max(max(wall*inversesqrt(1.+k*k),p.y-top(i)),-p.y-1.);
}
float intersect(vec3 p,vec3 d,int i){
  vec3 r=p-center(i);
  float t=0.;
  for(int j=0;j<42;j++){
    vec3 q=r+t*d;
    float dist=sdPyramid(q,i);
    if(dist<.018+t*.000025)return t;
    t+=dist;
    if(t>length(r)+bases[i].w*1.8)break;
  }
  return -1.;
}
float pyramidShadow(vec3 p){
  for(int i=0;i<9;i++){
    vec3 v=center(i)-p;
    if(length(v.xz)>bases[i].w*9.)continue;
    if(intersect(p+uSun*.16,uSun,i)>=0.)return .06;
  }
  return 1.;
}
float castPyramids(vec3 rd,float limit,out vec3 col){
  float t=limit<0.?1e6:limit;
  int id=-1;
  for(int i=0;i<9;i++){
    vec3 v=center(i)+vec3(0.,top(i)*.37,0.)-uCam;
    if(length(cross(v,rd))>bases[i].w*1.58)continue;
    float d=intersect(uCam,rd,i);
    if(d>=0. && d<t){id=i;t=d;}
  }
  if(id<0)return -1.;
  vec3 p=uCam+t*rd,q=p-center(id);
  float fp=pixel(t);
  bool east=abs(q.x)>abs(q.z);
  vec3 n=normalize(vec3(east?sign(q.x):0.,1./slope(id),east?0.:sign(q.z)));
  if(q.y>=top(id)-.06-t*.00003)n=vec3(0,1,0);
  float u=east?q.z:q.x;
  float h=q.y+.055*noise(p.xz*2.);
  float row=h*1.44;
  float block=u/(1.08+.42*hash(vec2(floor(row),13.)))+hash(vec2(floor(row),8.))*9.;
  vec2 cell=vec2(block,row);
  vec2 edge=.5-abs(fract(cell)-.5);
  float casing=id==1?smoothstep(102.,106.,h+4.*noise(p.xz*.5)):0.;
  float fade=1.-smoothstep(.37,1.8,fp);
  float seam=(1.-smoothstep(.0,.07+fp*.29,min(edge.x,edge.y)))*fade;
  vec3 albedo=vec3(.61,.412,.238);
  if(id==2 && h<12.)albedo=vec3(.34,.175,.115);
  albedo*=mix(vec3(1.),stone(p,n,fp,13.)*vec3(1.86,2.45,4.),.55);
  float variation=hash(floor(cell));
  albedo*=.78+.29*fbm(vec2(u,h)*.07)+.32*(variation-.42)*fade;
  albedo*=.62+.55*noise(vec2(u*.043,h*.68))+.18*noise(vec2(u*.36,h*.2));
  albedo=mix(albedo,vec3(.84,.74,.53),casing*.9);
  float riser=(1.-smoothstep(.01,.25,fract(row)))*fade*(1.-casing);
  n=normalize(n+vec3(0.,riser*.75,0.));
  float ao=1.-seam*.57-.27*(1.-smoothstep(0.,3.,h));
  col=light(albedo,n,1.,ao);
  return t;
}
