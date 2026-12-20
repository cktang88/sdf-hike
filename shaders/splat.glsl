in vec4 conic;
in vec4 rgba;
in vec3 delta;
out vec4 fragColor;
uniform bool uPhoto;
void main(){
  vec2 p=gl_PointCoord-.5;
  float e=dot(conic.xyz,p.xxy*p.xyy)*conic.w;
  if(e>4.)discard;
  float a=min(.998,rgba.a*exp(-e));
  if(uPhoto){fragColor=vec4(rgba.rgb,a);return;}
  // Vary the transmittance across the projected crown at leaf scale.
  vec2 q=p*sqrt(conic.w*conic.x)*4.+delta.xz*.12;
  float leaves=noise(q*1.17)*.54+noise(q*4.36)*.46;
  float crown=step(.004,rgba.g-rgba.r)*step(.06,rgba.g)+step(.15,rgba.r);
  a*=mix(1.,smoothstep(.18,.63,leaves),min(1.,crown));
  vec3 c=rgba.rgb*(skyLight()*.69+uSunCol*(.19+1.17*leaves));
  fragColor=vec4(grade(haze(c,normalize(delta),length(delta))),a);
}
