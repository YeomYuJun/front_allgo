// 화면을 가득 채우는 많은 선분을 WebGL2 로 그린다. 결과 캔버스를 2D 캔버스에 옮겨 그려 쓴다.
import { rgb01 } from '../../lib/palette.js'

export const STRIDE = 7 // 선분 하나의 값: x0, y0, x1, y1, 자취에서의 자리 u0, u1, 바람을 맞은 정도

const VERTEX = `#version 300 es
layout(location=0) in vec4 ends; layout(location=1) in vec3 u; uniform vec2 size; uniform float unit, heavy;
out vec2 at; flat out vec4 seg; flat out vec2 wide; out float pos; flat out float gust;
void main(){
  vec2 corner=vec2(gl_VertexID%2, gl_VertexID/2), d=ends.zw-ends.xy; float l=length(d); vec2 t=l>0.?d/l:vec2(1.,0.), n=vec2(-t.y,t.x);
  wide=(mix(vec2(.5),vec2(heavy),u.xy*u.xy)+u.z*.9)*unit; float r=max(wide.x,wide.y)+1.;
  at=mix(ends.xy-t*r,ends.zw+t*r,corner.x)+n*r*(corner.y*2.-1.); seg=ends; pos=mix(u.x,u.y,corner.x); gust=u.z;
  gl_Position=vec4(at.x/size.x*2.-1.,1.-at.y/size.y*2.,0.,1.);
}`
const FRAGMENT = `#version 300 es
precision highp float; in vec2 at; flat in vec4 seg; flat in vec2 wide; in float pos; flat in float gust; uniform vec3 dark, acc, hot; out vec4 f;
void main(){
  vec2 d=seg.zw-seg.xy; float k=clamp(dot(at-seg.xy,d)/max(dot(d,d),1e-6),0.,1.), p=clamp(pos,0.,1.);
  float a=clamp(mix(wide.x,wide.y,k)+.5-distance(at,seg.xy+d*k),0.,1.)*mix(.4,1.,p);
  f=vec4(mix(mix(dark,acc,.06+.94*p*p),hot,gust)*a,a);
}`

/* WebGL2 가 없으면 null */
export function createLines() {
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type)
    gl.shaderSource(s, source)
    gl.compileShader(s)
    gl.attachShader(program, s)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.error('line shader failed:', gl.getProgramInfoLog(program)); return null }
  gl.useProgram(program)
  const U = (name) => gl.getUniformLocation(program, name)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  for (const [loc, count, offset] of [[0, 4, 0], [1, 3, 16]]) {
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, count, gl.FLOAT, false, STRIDE * 4, offset)
    gl.vertexAttribDivisor(loc, 1)
  }
  // 겹친 선은 더 밝은 쪽만 남아 이음매가 보이지 않는다
  gl.enable(gl.BLEND)
  gl.blendEquation(gl.MAX)

  return {
    /* data 의 앞에서부터 선분 count 개를 w x h(화소)에 그리고 캔버스를 돌려준다. unit 은 1px 의 화소 수, heavy 는 머리 쪽 굵기의 절반(px) */
    draw(data, count, w, h, { unit, heavy, dark, acc, hot }) {
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (!count) return canvas
      gl.uniform2f(U('size'), w, h)
      gl.uniform1f(U('unit'), unit)
      gl.uniform1f(U('heavy'), heavy)
      for (const [name, hex] of [['dark', dark], ['acc', acc], ['hot', hot]]) gl.uniform3f(U(name), ...rgb01(hex))
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
      return canvas
    },
    dispose() { gl.getExtension('WEBGL_lose_context')?.loseContext() },
  }
}
