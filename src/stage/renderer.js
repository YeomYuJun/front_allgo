// WebGL2 로 점 N개를 그린다. 그림마다 정점 버퍼 하나를 두고, 두 버퍼를 함께 읽어 사이를 섞는다.
import { FRAGMENT, VERTEX } from './shaders.js'

const UNIFORMS = ['total', 'sway', 'm', 'time', 'aspect', 'px', 'fade', 'va', 'vb', 'ma', 'ca', 'cb', 'mouse', 'hit', 'ps', 'pa', 'pb', 'ha', 'hb']
const STRIDE = 20 // 점 하나가 float 5개
const CLEAR = [12 / 255, 22 / 255, 24 / 255, 1] // --panel

/* 캔버스에 렌더러를 만든다. WebGL2 가 없으면 null */
export function createRenderer(canvas, N) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
  if (!gl) return null
  let buffers = new Map(), U = {}, width = 0, height = 0

  function compile(type, source) {
    const o = gl.createShader(type)
    gl.shaderSource(o, source)
    gl.compileShader(o)
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o))
    return o
  }

  function setup() {
    const pr = gl.createProgram()
    gl.attachShader(pr, compile(gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(pr, compile(gl.FRAGMENT_SHADER, FRAGMENT))
    gl.linkProgram(pr)
    gl.useProgram(pr)
    U = {}
    for (const n of UNIFORMS) U[n] = gl.getUniformLocation(pr, n)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    buffers = new Map()
    width = height = 0
  }
  setup()

  function bind(key, loc) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers.get(key))
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE, 0)
    gl.enableVertexAttribArray(loc + 1)
    gl.vertexAttribPointer(loc + 1, 1, gl.FLOAT, false, STRIDE, 16)
  }

  return {
    setup,
    has: (key) => buffers.has(key),
    put(key, data) {
      if (!buffers.has(key)) buffers.set(key, gl.createBuffer())
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers.get(key))
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
    },
    /* 버퍼의 앞부분만 바꾼다 */
    patch(key, data) {
      if (!buffers.has(key)) return
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers.get(key))
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data)
    },
    /* 캔버스 버퍼 크기를 맞추고 왼쪽 위의 w x h 만 그리기 영역으로 둔다 */
    resize(bw, bh, w, h) {
      if (bw !== width || bh !== height) { canvas.width = width = bw; canvas.height = height = bh }
      gl.viewport(0, bh - h, w, h)
    },
    /* u 는 유니폼 이름과 값(숫자나 배열)의 묶음 */
    draw(a, b, u) {
      gl.clearColor(...CLEAR)
      gl.clear(gl.COLOR_BUFFER_BIT)
      bind(a, 0)
      bind(b, 2)
      gl.uniform1f(U.total, N)
      for (const k in u) {
        const v = u[k]
        if (typeof v === 'number') gl.uniform1f(U[k], v)
        else gl[`uniform${v.length}f`](U[k], ...v)
      }
      gl.drawArrays(gl.POINTS, 0, N)
    },
  }
}
