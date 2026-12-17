// 점 무대의 셰이더. 정점마다 두 그림의 좌표(a, b)를 함께 읽어 m(0~1)만큼 옮겨 간 자리에 그린다.
// a, b 는 x, y, z, 밝기이고 as, bs 는 선 위의 자리나 켜지는 순서다(-1 이면 늘 켜져 있다).

// 그림마다 켜지는 방식(ma.x, ma.y): 0 선을 따라 빛이 흐름, 1 세대가 바뀜, 2 순서대로 켜짐, 3 켜졌다가 되돌아 나오면 어두워짐, 4 켜지면서 솟음
export const MODE = { flow: 0, generation: 1, order: 2, backtrack: 3, rise: 4 }

export const VERTEX = `#version 300 es
layout(location=0) in vec4 a; layout(location=1) in float as; layout(location=2) in vec4 b; layout(location=3) in float bs;
uniform float m, time, aspect, px, fade, total, sway; uniform vec4 va, vb, ma; uniform vec2 ca, cb, mouse; uniform vec3 hit; uniform float ps;
out float lum; out float soft; out float warm; out float mk;
float h(float n){ return fract(sin(n*12.9898)*43758.5453); }
vec3 cam(vec3 p, vec4 v){ float y=v.x+mouse.x*.22+sin(time*.13)*.16*sway, x=v.y+mouse.y*.14+sin(time*.17)*.04*sway; p.xz=mat2(cos(y),sin(y),-sin(y),cos(y))*p.xz; p.yz=mat2(cos(x),sin(x),-sin(x),cos(x))*p.yz; return p*v.z; }
// 그림마다 켜지는 방식. 0 선을 따라 빛이 흐름, 1 세대가 바뀜, 2 순서대로 켜짐, 3 켜졌다가 되돌아 나오면 어두워짐, 4 켜지면서 솟음
vec2 lit(inout vec3 p, float w, float s, float mode, float T){
  if(mode<.5){ float r=fract(s-time*.055); return vec2(w, exp(-r*26.)+.25*exp(-fract(r+.5)*30.)); }
  if(s<-.5) return vec2(w,0.);
  if(mode<1.5){ float g=T*5., f=fract(g), age=mod(floor(g)-floor(s*30.+.5),30.); if(age<.5) return vec2(w,.22*(1.-f)); float q=age-1.+f; p.y-=q*.085; return vec2(age>9.?-.05:.4*pow(.74,q)*(1.-q/9.),0.); }
  float c=T<0.?-T-1.:fract(T/11.)*1.75, on=step(s,c), out_=(T<0.?1.:smoothstep(1.75,1.66,c)), v=w, e=exp(-max(c-s,0.)*(s>1.?9.:24.))*on;
  if(mode>2.5&&mode<3.5){ float o=floor(w)/200.; v=mix(fract(w),.2,smoothstep(o,o+.015,c)); }
  if(mode>3.5&&s<1.) p.y*=1.-pow(1.-clamp((c-s)*9.,0.,1.),3.);
  return vec2(mix(s>1.?-.05:.13,v,on*out_), e*out_);
}
void main(){
  vec3 A=a.xyz, B=b.xyz; vec2 la=lit(A,a.w,as,ma.x,ma.z), lb=lit(B,b.w,bs,ma.y,ma.w);
  float id=float(gl_VertexID), r=h(id), k=clamp(m*1.62-id/total*.5-fract(id/750.)*.1-r*.02,0.,1.); k=k*k*k*(k*(k*6.-15.)+10.); mk=k;
  vec3 p=mix(cam(A,va),cam(B,vb),k); vec2 c=mix(ca,cb,k); float e=sin(3.14159*k);
  vec3 q=p*1.15+time*.1; p+=e*.3*vec3(sin(q.y*1.6+q.z),sin(q.z*1.3+q.x*1.5),sin(q.x*1.4+q.y))*(.9+r*.12);
  float v=mix(la.x,lb.x,k), pulse=mix(la.y,lb.y,k), z=3.4-p.z;
  vec2 o=p.xy*3.4/z; vec2 d=o*vec2(1.,1.)+c*vec2(aspect,1.)-hit.xy; float near=exp(-dot(d,d)*9.)*hit.z; o+=d*near*.16;
  gl_Position=vec4((o.x+c.x*aspect)/aspect,o.y+c.y,0.,1.);
  float blur=abs(p.z-.25)*1.5; soft=clamp(blur,0.,1.);
  float gain=mix(va.w,vb.w,k); lum=max(0.,v*.95+.05+pulse*(.2+v)*.8+near*.4)*(1.-.2*e)*gain; warm=clamp(v*.95+pulse*.5+near*.3,0.,1.2);
  float cell=mix(step(.5,ma.x)*step(-.5,as),step(.5,ma.y)*step(-.5,bs),k); gl_PointSize=px*ps*(1.+cell*.75)*(1.15+v*.7+pulse*1.1+blur*1.5+e*.5)*3.4/z; lum*=fade*mix(1.,.34,soft)*smoothstep(0.6,1.2,z);
}`

export const FRAGMENT = `#version 300 es
precision highp float; in float lum, soft, warm, mk; uniform vec3 pa, pb, ha, hb; out vec4 f;
void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; float g=mix(smoothstep(1.,.25,d),smoothstep(1.,.72,d),soft);
  vec3 c=mix(vec3(.10,.34,.36),mix(pa,pb,mk),smoothstep(.16,.72,warm)); c=mix(c,mix(ha,hb,mk),smoothstep(.82,1.15,warm)); f=vec4(c*g*lum*.62,1.); }`
