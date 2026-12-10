// 후처리: ACES 톤 매핑과 블룸. 블룸 원천은 장면 패스의 GLOW 출력(materials.js)이다.
// WebGPURenderer 가 아니면(WebGLRenderer) 후처리 없이 톤 매핑만 렌더러에 맡긴다.

import * as THREE from 'three'
import { PostProcessing } from 'three/webgpu'
import { pass, vec4, mrt, output } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { GLOW } from './materials.js'

/* three 의 ACESFilmicToneMapping 과 같은 계산(순수 함수). 선형 rgb -> 선형 rgb(0..1) */
export function aces(c, exposure = 1) {
  const IN = [[0.59719, 0.35458, 0.04823], [0.076, 0.90834, 0.01566], [0.0284, 0.13383, 0.83777]]
  const OUT = [[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]]
  const mul = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2])
  const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081)
  return mul(OUT, mul(IN, c.map((x) => (x * exposure) / 0.6)).map(fit)).map((x) => Math.max(0, Math.min(1, x)))
}

/* aces 를 거친 뒤 want(선형 rgb)가 되는 선형 rgb(순수 함수). 무대를 지우는 색이 톤 매핑 뒤 페이지 바탕색과 같게 할 때 쓴다 */
export function preToneMapped(want, exposure = 1) {
  let v = want.slice()
  for (let k = 0; k < 24; k++) {
    const got = aces(v, exposure)
    v = v.map((x, i) => (got[i] > 1e-6 ? x * Math.min(4, Math.max(0.25, want[i] / got[i])) : x + 1e-3))
  }
  return v
}

/*
 * renderer 에 톤 매핑(ACES, exposure)과 블룸({ strength, radius })을 붙인다.
 * 반환: { render(), dispose() }. render 는 장면 패스, 블룸, 톤 매핑을 거쳐 화면에 그린다
 */
export function createPost(renderer, scene, camera, { exposure = 1, strength, radius }) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = exposure
  if (!renderer.isWebGPURenderer) return { render() { renderer.render(scene, camera) }, dispose() {} }
  const post = new PostProcessing(renderer)
  const scenePass = pass(scene, camera)
  scenePass.setMRT(mrt({ output, [GLOW]: vec4(0, 0, 0, 0) }))
  post.outputNode = scenePass.getTextureNode('output').add(bloom(scenePass.getTextureNode(GLOW), strength, radius, 0))
  return { render() { post.render() }, dispose() { post.dispose() } }
}
