precision highp float;
uniform vec2 uRes,uShift;
uniform mat3 uRot;
uniform vec3 uCam;
uniform float uFocal,uMaxSize;
layout(location=0) in vec3 center;
layout(location=1) in vec3 axis;
layout(location=2) in float radius;
layout(location=3) in vec4 color;
out vec4 conic;
out vec4 rgba;
out vec3 delta;
void main(){
  delta=center-uCam;
  vec3 q=delta*uRot;
  if(q.z<.1){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
  vec2 xy=q.xy/q.z;
  vec2 clip=(xy*uFocal+uShift)*vec2(uRes.y/uRes.x,1.);
  float t=length(delta);
  gl_Position=vec4(clip,2.*t/(t+8.)-1.,1.);
  // World covariance r² I + a aᵀ projected by the perspective Jacobian.
  vec3 a=axis*uRot;
  vec2 v=a.xy-xy*a.z;
  float s=uRes.y*uFocal*.5/q.z;
  vec3 cov=(radius*radius*(vec3(1,0,1)+xy.xxy*xy.xyy)+v.xxy*v.xyy)*s*s;
  float det=cov.x*cov.z-cov.y*cov.y;
  cov.xz+=vec2(.23);
  float area=cov.x*cov.z-cov.y*cov.y;
  float size=min(uMaxSize,ceil(5.*sqrt(max(cov.x,cov.z))));
  gl_PointSize=size;
  // gl_PointCoord has its y axis pointing down, which flips the cross term.
  conic=vec4(cov.z,2.*cov.y,cov.x,size*size*.5/area);
  rgba=vec4(color.rgb,color.a*sqrt(max(0.,det/area)));
}
