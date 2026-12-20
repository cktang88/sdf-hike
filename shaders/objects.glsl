// Each instance has an oriented bounding box. A primitive is a tapered
// capsule, an ellipsoid or a weathered block in that local frame.
uniform vec4 uParts[96];
uniform vec3 uOrigin,uExtent;
uniform vec2 uAngle;
uniform int uCount;
out vec4 fragColor;

float map(vec3 p,out float mat){
  float result=10000.;
  mat=0.;
  for(int i=0;i<48;i++){
    if(i==uCount)break;
    vec4 a=uParts[2*i],b=uParts[2*i+1];
    vec3 v=p-a.xyz;
    float m=floor(a.w);
    float d;
    if(b.w<0.){
      if(m<1.5){
        // The noise is evaluated only close to the block boundary.
        vec3 q=abs(v)-b.xyz;
        float roundness=min(.22,min(b.y,b.x)*.28);
        q+=roundness;
        d=length(max(q,0.))+min(0.,max(max(q.x,q.y),q.z))-roundness;
        if(d<.4){
          vec2 uv=vec2(p.x+.63*p.z,p.y+.41*p.z)+uOrigin.xz;
          d+=.20*(noise(uv*1.6)-.5)+.088*(noise(uv*5.2)-.5)+.026*(noise(uv*16.)-.5);
        }else d-=.16;
      }else{
        float k=length(v/b.xyz);
        d=k*(k-1.)/max(.00001,length(v/(b.xyz*b.xyz)));
      }
    }else{
      vec3 ab=b.xyz-a.xyz;
      float h=sat(dot(v,ab)/max(dot(ab,ab),.000001));
      d=length(v-h*ab)-mix(fract(a.w),b.w,h);
    }
    if(d<result)mat=m;
    float blend=m>=3.?min(.075,.18*min(abs(b.w),1.)):0.;
    float k=max(blend-abs(result-d),0.);
    result=min(d,result)-.25*k*k/max(.0001,blend);
  }
  return result;
}
float sdf(vec3 p){float m;return map(p,m);}
vec3 local(vec3 d){d.xz=mat2(uAngle.x,-uAngle.y,uAngle.y,uAngle.x)*d.xz;return d;}
void main(){
  vec3 rd=ray(),o=local(uCam-uOrigin),d=local(rd);
  vec3 inv=1./(d+vec3(1e-8));
  vec3 a=(-uExtent-o)*inv,b=(uExtent-o)*inv;
  vec3 near=min(a,b),far=max(a,b);
  float t=max(.02,max(max(near.x,near.y),near.z)),end=min(min(far.x,far.y),far.z);
  float m=0.;
  bool hit=false;
  for(int i=0;i<85 && t<end;i++){
    float s=map(o+d*t,m);
    if(s<.33*pixel(t)){hit=true;break;}
    t+=s*.82;
  }
  if(!hit)discard;
  vec3 p=o+d*t;
  float fp=pixel(t),e=max(.002,fp*.54);
  vec2 k=vec2(1,-1);
  vec3 n=normalize(k.xyy*sdf(p+k.xyy*e)+k.yyx*sdf(p+k.yyx*e)+k.yxy*sdf(p+k.yxy*e)+k.xxx*sdf(p+k.xxx*e));
  float ao=.55+.25*sat(sdf(p+n*.14)/.14)+.2*sat(sdf(p+n*.5)/.5);
  n.xz=mat2(uAngle.x,uAngle.y,-uAngle.y,uAngle.x)*n.xz;
  vec3 c;
  if(m<1.5){
    vec3 rock=stone(uOrigin+p,n,fp,3.5);
#ifdef MEADOW
    float moss=fbm(vec2(p.x+p.z,p.y)*1.8+uOrigin.xz);
    c=mix(rock*vec3(1.05,1.27,1.54),vec3(.38,.39,.23),smoothstep(.54,.68,moss)*.66);
    c*=.74+.52*noise(vec2(p.x+p.z,p.y*.3)*6.);
#else
    c=rock*vec3(.77,.68,.54);
#endif
  }else if(m<2.5)c=vec3(.048,.028,.017);
  else if(m<3.5){
    c=vec3(.219,.17,.123)*(.65+.64*fbm(p.xy*4.+p.z));
    c*=.7+.39*noise(vec2(p.x+p.z,p.y)*vec2(42.,19.));
  }else if(m<4.5)c=vec3(.91,.80,.61);
  else if(m<5.5){
    // A warped cellular pattern leaves pale seams between the giraffe's patches.
    vec2 v=vec2(p.x+p.z*.7,p.y)*4.2;
    v+=.31*vec2(noise(v),noise(v+25.));
    vec2 f=fract(v),dist=vec2(5.);
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 g=vec2(x,y),id=floor(v)+g;
      float r=length(g+.18+.64*vec2(hash(id),hash(id+41.))-f);
      dist=r<dist.x?vec2(r,dist.x):vec2(dist.x,min(r,dist.y));
    }
    c=mix(vec3(.91,.65,.33),vec3(.41,.137,.047),smoothstep(.07,.13,dist.y-dist.x));
  }else if(m<6.5){
    float phase=p.x*35.+3.*sin(p.y*4.+p.x*1.6)+2.*noise(p.xy*4.);
    c=mix(vec3(.032,.023,.019),vec3(.86,.82,.73),smoothstep(-.24,.24,sin(phase)));
  }else c=vec3(.93,.25,.026);
  vec3 color=light(c,n,1.,ao);
  fragColor=vec4(grade(haze(color,rd,t)),1.);
  gl_FragDepth=depth(t);
}
