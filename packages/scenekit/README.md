# @allgomath/scenekit

실행 중인 프로그램의 이름 붙은 값을 기록하고, 그 기록을 구성한 장면으로 다시 재생한다. 장면은 2차원 캔버스나 3차원 WebGPU 무대로 그린다. 알고리즘별 코드는 없다. 무엇을 어떻게 볼지는 구성 줄(예: `kit.grid('dist', { height: 'dist' })`)이 정한다.

이 패키지는 `front_allgo` 안에 있고 `@allgomath/scenekit/<층>/<파일>.js` 로 가져온다(`vite.config.js`, `vitest.config.js` 의 alias).

## 층

```
trace -> scene -> render -> gfx
```

| 층 | 하는 일 |
|---|---|
| `trace/` | 풀이에 기록 호출을 넣어 실행하고, 기록된 값을 시간 순으로 재생한다. `trace/stepLine.js` 의 `createStepLines(code, insertions)` 는 프레임의 기록 줄을 그 단계가 기록한 값을 쓴 줄로 바꾸는 `lineOf(line, names)` 를 돌려준다(재생 화면의 코드 줄 강조). `trace/stepChanges.js` 의 `stepChanges(frame, prev)` 는 rec 프레임이 바꾼 칸과 값(`{ name, at, from, to }`)의 목록을 돌려주고, 렌더러의 `stat(view).changes` 로 나간다(재생 화면의 바뀐 값 줄). `__t.rec` 객체의 `__why`(문장)와 `__from`(`{ 기록 이름: [색인 경로, ...] }`)은 값으로 기록하지 않고 그 프레임의 `why: { text, from? }` 로 붙는다(`trace/schema.js` 의 `normalizeWhy`). 문장은 `stat(view).why` 로 나가고, 근거 칸은 `scene/emphasis.js` 의 `applyWhy` 가 테두리와 바뀐 칸으로 가는 화살표로 그린다 |
| `scene/` | 구성 요소(`scene/components/*`, 목록은 `scene/registry.js`)가 기록 값을 장면 노드(`rect`, `circle`, `text`, `line`, `arrow`, `path`, `box`, `ball`)로 바꾼다. `scene/node.js` 가 노드 필드를 검사하고 `scene/compose.js` 가 구성 줄을 읽는다 |
| `render/` | 장면 노드를 그린다. `render/kitRenderer.js` 가 2차원 렌더러와 3차원 무대(`render/stage3d/stageRenderer.js`) 중 하나를 고른다 |
| `gfx/` | 장면 노드와 기록 값을 모르는 그래픽 기본 요소 |

import 규칙(`__tests__/boundary.spec.js` 가 검사한다):

- 층은 자기 왼쪽 층과 `three`, `acorn` 만 가져온다.
- `gfx/` 는 `render/` 만 가져온다. `gfx/` 는 `three` 와 `gfx/` 안의 파일만 가져온다.
- 패키지 밖 파일과 `import.meta` 를 쓰지 않는다.

## gfx

### 엔진 `gfx/engine.js`

`createEngine(canvas)` 은 렌더러, 장면, 프레임 루프를 만든다. 렌더러는 `WebGPURenderer` 이고 WebGPU 가 없으면 WebGL2 백엔드로 그린다. 모듈을 읽을 때 `probeCanvasPresent()` 가 WebGPU 로 작은 캔버스에 한 색을 그려 읽어 보고, 결과가 `'ok'` 가 아니면(캔버스가 비는 환경 `'blank'`, 확인이 끝나기 전에 엔진을 만든 경우) WebGL2 백엔드를 쓴다.

| 멤버 | 뜻 |
|---|---|
| `renderer`, `scene`, `canvas` | three 객체 |
| `ready`, `isReady()` | 초기화가 끝나면 true 로 풀리는 Promise 와 지금 상태. 끝나기 전에는 그리지 않는다 |
| `backend()` | 실제로 그리는 백엔드 `'webgpu' \| 'webgl2'`(초기화 전 null) |
| `size()` | 캔버스의 CSS 크기 `{ W, H }` |
| `invalidate()` | 다음 프레임에 그리게 한다. 바뀐 것이 없으면 그리지 않는다 |
| `onUpdate(fn)` | 매 프레임 `fn(dt 초, now ms)` 를 등록 순서대로 부른다. true 를 돌려주면 그 프레임을 그린다 |
| `onResize(fn)`, `onAfterRender(fn)` | 크기가 바뀌면 `fn(W, H)`, 그린 뒤 `fn()`. 셋 다 해제 함수를 돌려준다 |
| `setCamera(camera)`, `setRender(fn)`, `setDriver(fn)` | 기본 그리기의 카메라, `renderer.render` 대신 부를 그리기(후처리), 그리기를 맡을 쪽(HTML-in-Canvas 의 paint) |
| `maxAnisotropy()`, `pixelStep()` | 텍스처 이방성 상한, 지금 해상도 단계 |
| `dispose()` | 루프를 멈추고 GPU 자원을 놓는다. WebGPU 장치는 three 가 놓지 않으므로 `releaseDevice(renderer)` 로 직접 놓는다(초기화 중에 지우면 초기화가 끝난 뒤 놓는다) |

해상도 단계는 `PIXEL_STEPS`(1, 0.82, 0.68, 0.55)다. 처음 2초와 120ms 를 넘는 한 번의 멈춤을 빼고 30ms 를 넘는 프레임이 12번 연달아 오면 한 단계 내리고, 400ms 동안 그리지 않으면 1 로 올려 한 번 더 그린다.

### 카메라 `gfx/camera.js`

`createOrbitCamera(engine, { fov, fitAspect, distance, yaw, pitch, target, maxAzimuth, maxPolar })` 은 원근 카메라와 궤도 조작을 엔진에 붙이고 `{ camera, controls, fit(spec, { reset }), setFov(v), fov(), setFitAspect(v), lookAt(target), dispose() }` 를 돌려준다. 궤도 조작이 카메라를 옮기면(휠 확대 포함) 다시 그린다.

- `fit(spec)`: `spec = { width, height, depth, yaw, pitch, margin, target, points, reframe }`(세계 단위). 너비·높이가 화면에 다 드는 거리로 카메라를 옮기고, 화면 비율이 바뀌면 다시 맞춘다. `points`(세계 좌표 꼭짓점)가 있으면 모두 화면에 드는 거리를 하한으로 쓴다. `reframe` 이면 바라보는 점과 좌우 방향을 꼭짓점에 맞춰 다시 고른다. `reset` 이면 방향을 `yaw`, `pitch` 로 되돌린다. 캔버스 크기가 정해지기 전에 부르면 첫 크기에서 적용한다.
- `setFov(v)`: 세로 화각(도)을 바꾼다. 범위가 있으면 그 범위가 다 드는 거리로 다시 맞춘다.
- 순수 함수 `fitDistance(points, dir, target, tanHalfFov, aspect, margin, up)`, `centerOfPoints(points)`.

### 화면 공간 글자

면에 속하지 않는 글자(노드 이름, 공중 간선의 가중치, 축 눈금)는 3차원 무대 위에 겹친 2차원 캔버스에 그린다. 늘 정면을 보고 장치 픽셀에 맞춰 그리며, 글꼴 제약이 없다(한글 포함).

`gfx/labels.js` 는 순수 함수다. 행렬은 열 우선 16개 수(`THREE.Matrix4.elements`)다.

| 함수 | 반환 |
|---|---|
| `project(p, m, W, H)` | 세계 좌표 `p` 의 `{ x, y, depth, inside }`. `x`, `y` 는 왼쪽 위가 원점인 화면 px, `depth` 는 정규화 깊이(작을수록 가깝다). 카메라 뒤나 화면 밖이면 `inside` 가 false |
| `screenLength(a, b, m, W, H)` | 두 세계 좌표가 화면에서 떨어진 px. 하나라도 카메라 뒤면 0 |
| `detailLevel(px, { small = 14, full = 56 })` | 기준 길이가 화면에서 `px` 일 때 0(글자 없음), 1(값만), 2(이름까지) |
| `labelBox(item, pad)` | `anchor`(`'center'`, `'above'`, `'below'`), `dy`, `align`(`'center'`, `'left'`, `'right'`)을 반영한 글자의 화면 상자 |
| `placeLabels(items, { pad, W, H })` | 그릴 글자. `priority` 가 높은 것, 같으면 `depth` 가 작은 것, 같으면 `id` 순으로 놓고, 이미 놓인 글자와 겹치거나 화면을 벗어나면 뺀다 |

`gfx/labelLayer.js`:

- `viewProjection(camera)`: 위 함수에 넘길 행렬.
- `createLabelLayer(host, { font, color, halo })`: `host` 위에 글자 캔버스를 겹치고 `{ canvas, draw(items, frame), clear(), dispose() }` 를 돌려준다.
  - `items`: `[{ id, at: [x, y, z], text, size, weight, color, halo, alpha, priority, anchor, dy, align }]`. `alpha` 는 그 글자의 불투명도다.
  - `frame`: `{ matrix, W, H, dpr, occluded(item), fade }`. `occluded` 가 true 인 글자는 흐리게 그린다. `fade` 는 모든 글자에 곱하는 불투명도다(카메라를 끄는 동안 등).
  - `draw` 는 그린 글자를 돌려준다.

### 선, 입체, 점

색은 모두 sRGB 0..1 의 `[r, g, b]` 로 받고, 도형을 만들 때 선형 색으로 바꾼다. 재질은 부르는 쪽이 준다(`points.js` 만 기본 재질이 있다). 좌표는 부르는 쪽의 좌표계를 그대로 쓰고, 입체의 바닥은 `z = 0`, 위는 `+z` 다.

`gfx/vertexColor.js`:

| 함수 | 반환 |
|---|---|
| `srgbToLinear(c)` | sRGB 성분 하나의 선형 값(three 의 `SRGBToLinear` 와 같은 식) |
| `linearRgb(list, gains)` | `r, g, b` 반복 목록을 선형 색 `Float32Array` 로. `gains` 가 있으면 색마다 배수를 곱한다 |

`gfx/lines.js`(굵은 선분, `LineSegments2` + 부르는 쪽의 `Line2NodeMaterial`):

| 함수 | 반환 |
|---|---|
| `createSegments()` | `{ add(a, b, rgb, alpha = 1, gain = 1), data() }`. `data()` 는 `{ position, color, glow }`(선분마다 점 둘, `glow` 는 점마다 밝기 배수) |
| `headPoints(tip, tail, len, spread = 0.45)` | 평면 좌표 `tail -> tip` 선의 화살촉 끝점 둘 |
| `segmentColors(d)` | 선분 자료의 선형 정점 색(밝기 배수를 곱한 것) |
| `lineMesh(d, material)` | 선분 자료로 만든 `LineSegments2` |
| `createLines(material, capacity = 64)` | `{ object, set(d), dispose() }`. `set` 은 인스턴스 버퍼에 제자리로 쓰고 `instanceCount` 로 그릴 선분 수를 정한다. 용량이 모자랄 때만 두 배 크기의 도형으로 바꾼다. 메시와 재질은 그대로다. `dispose` 는 도형만 지운다 |
| `pointOnEdge(a, b, t)` | 선분 위 진행도 `t`(0..1 로 자른다)의 점 |
| `createEdgeRunner(parent, radius, material)` | 간선 위를 가는 구 하나. `{ set(a, b, t), hide(), dispose() }` |

`gfx/solids.js`(모서리가 둥근 상자, 구, 상자, 원판, 기둥):

| 함수 | 반환 |
|---|---|
| `roundedRect({ x0, y0, x1, y1, r }, steps = 2)` | 둥근 사각형 윤곽 `[{ x, y, nx, ny }]`(반시계, 모서리마다 `steps + 1` 점) |
| `blockCap(b, ring, vert, list, steps = 2)` | 상자 `b`(`z`: 윗면 높이, `rb`: 위 모서리를 깎는 반경)의 깎은 위 모서리와 윗면. `vert(x, y, z, nx, ny, nz)` 는 정점을 더하고 번호를 돌려준다. 삼각형 번호는 `list` 에 더한다 |
| `blockWall(b, ring, vert, list)` | 옆면 띠(`z = 0` 에서 `z - rb` 까지) |
| `band(index, a, b, m)`, `joinGroups(lists)` | 두 고리를 잇는 삼각형, 재질 칸별 번호 목록을 하나로 잇고 `groups` 를 만든 것 |
| `solidGeometry(d, { color })` | `{ position, normal, uv, index, groups?, flash?, color? }` 로 만든 `BufferGeometry`. `color` 가 true 면 정점 색을 넣는다 |
| `createDynamicGeometry(layout, { index = true, vertices = 64, indices = 192 })` | 내용을 바꿔 쓰는 도형 `{ geometry, set(d), capacity(), dispose() }`. `layout` 은 속성 이름과 성분 수(예: `{ position: 3, normal: 3, uv: 2 }`), `d` 는 속성별 수 배열과 `index`, `groups`(`color` 는 sRGB). 용량 안이면 버퍼에 제자리로 쓰고 `drawRange`, `groups`, 경계 구를 고친다. 모자라면 두 배 이상의 용량으로 새 도형을 만들고 `set` 이 true 를 돌려준다(부르는 쪽이 메시의 `geometry` 를 바꾼다) |
| `boundingSphereOf(position, n)` | 위치 목록의 앞 `n` 점을 담는 경계 구 |
| `createShapes()` | `{ ball(material, center, r), box(material, center, [w, h, d]), foot(material, center, r), stem(material, from, to), dispose() }`. 단위 구·상자·원판을 함께 쓴다. `stem` 은 `{ object, geometry }` 이고 그 도형은 부르는 쪽이 지운다 |
| `createBallInstances(material, capacity)` | 구가 많을 때 인스턴스 하나로 그리는 경로(`createPoints` 의 구 모양) |
| `stemPositions(pairs)`, `createStems(material)` | 기둥 목록 `[[from, to], ...]` 의 선분 정점, 그 목록을 `LineSegments` 하나로 그리는 `{ object, set(pairs), count(), dispose() }`(정점 버퍼에 제자리로 쓰고 `drawRange` 로 범위를 정한다) |

`gfx/points.js`(점 묶음, 인스턴스 메시 하나). 점 하나는 `{ at: [x, y, z], size(반지름), rgb }` 다.

| 함수 | 반환 |
|---|---|
| `pointMatrices(points)` | 점마다 위치와 크기의 4x4 행렬(열 우선)을 이은 `Float32Array` |
| `pointColors(points)` | 점마다 선형 색. 색이 없으면 흰색 |
| `unitShape(shape, segments)` | `'sphere'` 또는 `'disc'`(+z 를 향한다) 단위 도형 |
| `emptyMatrices(capacity)` | 크기 0 이고 동차 성분이 1 인 행렬 `capacity` 개 |
| `createPoints({ shape, material, capacity = 256, segments })` | `{ object(InstancedMesh), set(points), count(), dispose() }`. `set` 은 앞에서부터 `capacity` 개까지만 그린다. WebGPU 렌더러가 처음 그릴 때의 `object.count` 로 행렬 버퍼 크기를 정하므로 `object.count` 는 늘 `capacity` 이고 남는 칸은 `emptyMatrices` 로 채운다. 실제 점 수는 `count()` 다 |

3차원 무대(`render/stage3d`)가 화면 공간으로 보내는 글자: billboard 글자 노드(그래프의 노드 이름, 공중 간선의 가중치), 공과 상자에 붙는 값, 판에서 떠 있지만 떠오른 칸 위에 있지 않은 글자(축 눈금). 떠오른 칸 위의 값과 판 위의 글자는 판 그림에 남는다. 표시 수준은 칸 한 변(공이 있는 판은 공의 지름, 없으면 글자 크기의 두 배)이 화면에서 8px 미만이면 글자 없음, 16px 미만이면 값만, 그 이상이면 이름까지다.

### 빛

`gfx/lights.js`. 반구광, 그림자를 만드는 방향광, 그림자만 그리는 바닥면이다.

| 함수 | 반환 |
|---|---|
| `shadowFit(bounds, floor, { dirStand, dirFloor, gap })` | 순수 함수. `bounds` 는 `{ min: [x, y, z], max: [x, y, z] }`. `{ center, radius, sun, extent, near, far, ground: { position, rotation, size } }`. 광원은 가운데에서 빛이 오는 쪽(`floor` 면 `dirFloor`, 아니면 `dirStand`)으로 반경의 3배 떨어진다. 바닥면은 `floor` 면 범위 아래 `gap` 에 눕고, 아니면 범위 뒤(-z) `gap` 에 선다 |
| `createLights(renderer, scene, opts)` | `{ hemi, sun, ground, touch(), dirty(), fit(bounds, { floor }), setDirection({ stand, floor }), dispose() }`. `setDirection` 은 빛이 오는 쪽을 바꾸고 다음 `fit` 에서 반영한다. `opts`: `{ sky, groundColor(THREE.Color), hemi, sun(세기), shadowSize, shadowBias, normalBias, groundShadow(바닥면 그림자 진하기), gap, dirStand, dirFloor }` |

- 그림자 맵은 자동으로 다시 그리지 않는다. 그림자를 드리우는 물체가 바뀌면 `touch()` 를 부르고, 그리기 전에 `dirty()` 이면 `fit(bounds)`(THREE.Box3)를 부른다. `fit` 이 그림자 맵을 한 번 다시 그리게 한다.
- 렌더러의 그림자를 켠다(PCFSoft).

### 후처리

`gfx/post.js`. ACES 톤 매핑과 블룸이다.

| 함수 | 반환 |
|---|---|
| `aces(rgb, exposure = 1)` | 순수 함수. three 의 `ACESFilmicToneMapping` 과 같은 계산. 선형 rgb -> 0..1 선형 rgb |
| `preToneMapped(want, exposure = 1)` | 순수 함수. `aces` 를 거친 뒤 `want`(선형 rgb)가 되는 선형 rgb. 캔버스를 지우는 색이 톤 매핑 뒤 페이지 바탕색과 같게 할 때 쓴다 |
| `createPost(renderer, scene, camera, { exposure, strength, radius })` | `{ render(), dispose() }`. 렌더러의 톤 매핑을 ACES 로 둔다. 장면 패스에 `glow` 출력을 더하고 그것만 블룸 원천으로 쓴다 |

- `glow` 출력을 쓰는 재질(`gfx/materials.js` 의 `withGlow`)은 `createPost` 없이 `renderer.render` 로 그려도 된다. 그때는 블룸만 빠진다.

### 재질

`gfx/materials.js`. 색과 세기는 인자로 받는다(`THREE.Color` 는 선형).

| 함수 | 반환 |
|---|---|
| `textSurfaceMaterial(map, { emit, lit, roughness, offset, transparent, double, depthWrite, alpha, glass, flash })` | 글자 면. 그림 `map` 을 발광(`emit` 배)과 조명 몫(회색 `lit`)으로 같이 쓴다. `flash: { color, gain }` 이면 정점 속성 `flash` 만큼 발광을 더한다 |
| `matteMaterial({ color, roughness })` | 무광 입체(슬래브 등) |
| `wallMaterial({ roughness, glow, flash, alpha, glass, tint })` | 상자 옆면. 색은 정점 색. `glow: { color, intensity, share }` 는 늘 내는 발광이고 그중 `share`(기본 1) 몫만 `glow` 출력에 써서 블룸으로 번진다. `flash` 발광은 전부 `glow` 출력에 쓴다. `glass` 면 `alpha` 의 반투명이고 깊이는 쓴다. `tint` 가 0 보다 크면 정점 색 x `tint` 만큼 발광한다(`glow` 출력에는 쓰지 않는다) |
| `lineMaterial({ width })` | 굵은 선(정점 색). 1 을 넘는 정점 색의 몫만 `glow` 출력에 쓴다 |
| `fadeState({ alpha, glass, depthWrite }, op)` | 순수 함수. 불투명도 `op` 로 그릴 때의 `{ opacity, transparent, depthWrite }`. `alpha * op` 가 1 보다 낮거나 `glass` 면 투명하게 그린다. 깊이는 재질이 원래 쓰고 `op` 가 1 일 때만 쓴다(유리도 판이 흐려지지 않았으면 깊이를 쓴다) |
| `fadeMeshes(meshes, op, { shadowMin, inkMin })` | 메시들에 `fadeState` 를 적용한다. `userData.caster` 인 메시는 `op >= shadowMin` 일 때만 그림자를 드리우고, `userData.ink` 인 메시는 `op >= inkMin` 일 때만 보인다 |
| `tagged(m, alpha, glass)` | 재질에 기본 불투명도와 늘 투명하게 그릴지를 적는다 |

- `GLOW`: 블룸 원천 MRT 출력의 이름(`'glow'`).
- `withGlow(m, node)`: 재질 `m` 이 `GLOW` 출력에 `node` 를 쓰게 한다. 그리는 패스에 MRT 가 있을 때(`createPost` 의 장면 패스)만 붙고, MRT 가 없는 패스(`renderer.render`)에서는 붙지 않는다. three 는 MRT 없는 렌더 타깃에 재질의 MRT 만 넘기면 색 출력 없는 출력 구조를 만들어 셰이더가 깨진다(WGSL `structures must have at least one member`). 그래서 계약으로 막지 않고 재질이 두 경로에서 다 그려지게 했다. `wallMaterial`, `lineMaterial` 이 이것을 쓴다
- `OFFSET`: 같은 평면에 놓인 면의 깊이 당김 `{ plate: -1, cap: -2, label: -3 }`. 판 그림, 상자 윗면, 글자 사각형 순으로 앞에 그린다.

`render/stage3d/look.js` 가 테마 색(`--panel`, `--fg`, `--st-<tag>`, `--acc`)을 읽어 위 모듈에 넘긴다.

### 면 `gfx/surfaces.js`

그림을 붙인 판(그림 면 + 두께 있는 슬래브)과 그 그림의 원천(2차원 캔버스, DOM 요소)이다. 그림을 언제 다시 그릴지(서명 비교)는 부르는 쪽이 정한다.

| 함수 | 반환 |
|---|---|
| `pictureScale(w, h, { pixelRatio = 2, max = 4096 })` | 순수 함수. 논리 크기 `w x h` 그림의 `{ pr, width, height }`. `pr` 은 `pixelRatio` 를 넘지 않고 긴 변이 `max` px 를 넘지 않게 줄이며 1 아래로는 내리지 않는다 |
| `poseOf({ x, y, offset, up, lay })` | 순수 함수. 판의 `{ rotationX, position }`. `lay`(0..1)는 x 축으로 눕힌 비율이고, 없으면 `up` 이면 1, 아니면 0. `offset` 은 판 법선 방향 벌림이다 |
| `flipV(uv)` | 순수 함수. uv 배열의 v 를 뒤집은 새 배열 |
| `faceGeometry(width, height, { flipY })` | 평면 도형. `flipY` 면 v 를 뒤집는다(위쪽 줄부터 올라오는 DOM 요소 그림용) |
| `canvasPicture(w, h, { pixelRatio, max, anisotropy, bold })` | 캔버스 그림 `{ canvas, ctx, texture, pr, w, h, draw(fn), dispose() }`. `draw(fn)` 은 변환을 논리 px 로 맞추고 지운 뒤 `fn(ctx, w, h)` 를 부르고 텍스처를 다시 올리게 한다. `bold` 가 0 보다 크면 `fillText` 가 같은 색 외곽선(그 폭)을 한 번 더 그린다 |
| `domPicture(renderer, kind, { anisotropy })` | DOM 요소 그림 텍스처(HTML-in-Canvas) `{ create(w, h) -> rec, upload(rec, el) -> 성공 여부, destroy(rec) }`. `kind` 가 `'webgpu'` 면 `drawElementImageToTexture`, `'webgl2'` 면 `texElementSubImage2D` 로 그린다. `rec.texture` 가 three 텍스처다 |
| `createSurface({ width, height, thickness, faceMaterial, slabMaterial, flipY, fade })` | 판 `{ group, face, slab, setPose({ x, y, offset, up, lay, opacity }), opacity(), dispose() }` |

- `face` 는 판 좌표 z = 0 의 그림 면이고 그림자를 받는다. `userData.ink` 라 흐린 판에서 숨는다. `slab` 은 그 아래 두께 `thickness` 의 상자로 그림자를 드리우고 받는다.
- `setPose` 는 `poseOf` 로 자세를 놓고, `fade`(`gfx/materials.js` 의 `fadeMeshes` 옵션)로 두 메시의 불투명도를 맞춘다. 불투명도가 0.01 이하면 `group` 을 숨긴다. 자세나 불투명도가 바뀌었으면 true 를 돌려준다(그림자를 다시 그릴지 정할 때 쓴다).
- 판에 더 붙일 메시(떠오른 칸, 선)는 `group` 에 넣는다. `dispose` 는 `face`, `slab` 의 도형과 재질만 버리고 `group` 을 부모에서 뗀다. 그림 텍스처는 그림을 만든 쪽이 버린다.
- `render/stage3d/plateView.js` 가 장면 노드를 `canvasPicture` 에 그려 `createSurface` 에 붙이고, `render/stage3d/liveDom.js` 가 `domPicture` 로 요소 그림을 올린다.

### 스프링

`gfx/springs.js`: 감쇠 스프링 `v += (w^2 (goal - x) - 2 zeta w v) dt`. 1/240초 하위 단계로 적분한다.

| 함수 | 내용 |
|---|---|
| `stepSpring(s, goal, dt, w, zeta)` | `s = { x, v }` 를 한 단계 움직인다 |
| `advanceSpring(s, goal, dt, w, zeta, rest = 1e-3)` | `dt` 초 동안 움직인다. 목표와 `rest` 안에서 멈추면 목표에 붙이고 false, 아직 움직이면 true |
| `createVectorSpring(initial, { w, zeta, rest })` | 수 묶음 스프링 `{ value, set(goal), snap(goal), step(dt) }` |

장면 노드 단위의 스프링(맞바꿈, 등장 파동)은 `render/spring.js` 에 있고 위 함수를 쓴다. 노드의 글자가 바뀌면 중간 값 없이 새 글자로 바로 바꾸고 발광(`flash`)만 켠다.

### 광선 판정

`gfx/pick.js`:

- `toNdc(x, y, W, H)`: 화면 px 를 정규화 장치 좌표로.
- `createPicker()`: `{ set(list), add(object), remove(object), objects(), cast(camera, x, y, W, H, list), occluded(camera, p, { list, skip, eps }) }`.
  - `cast` 는 화면 px `(x, y)` 를 지나는 광선과 만나는 물체를 가까운 것부터 물체마다 하나씩 `{ object, part, uv, instanceId, point, distance }` 로 돌려준다. `part` 는 물체의 `userData.part`, `uv` 는 `[u, v]`, `point` 는 세계 좌표다.
  - `occluded` 는 카메라와 세계 좌표 `p` 사이에 물체가 있으면 true 다. `skip` 의 물체 또는 인스턴스 `{ object, instanceId }`(하나 또는 배열)는 빼고 본다. 가리는 물체를 하나 찾으면 바로 끝낸다. 인스턴스 묶음은 인스턴스별 경계 구로 거른 뒤 남은 인스턴스만 삼각형으로 판정한다.
- `raySphere(o, d, far, c, r)`: 원점 `o`, 단위 방향 `d` 의 광선이 거리 `far` 안에서 구(중심 `c`, 반지름 `r`)와 만나는지.
- `instanceSpheres(object)`: 인스턴스 묶음의 인스턴스마다 세계 좌표 경계 구 `[cx, cy, cz, r, ...]`(크기 0 인 칸은 `r` 이 0). 인스턴스 행렬 버전과 세계 행렬이 같으면 지난 계산을 쓴다.
- `createOcclusionCache({ budgetMs = 3, now })`: `{ frame(key), get(id, compute), pending(), clear() }`. `frame` 은 프레임마다 부르고 `key` 가 바뀌면 결과를 모두 낡은 것으로 표시한다. `get` 은 낡았거나 없는 결과를 그 프레임의 예산 안에서만 `compute()` 로 다시 구하고, 넘으면 지난 결과(없으면 false)를 돌려준다. `pending()` 은 다시 구하지 못한 것이 남았는지다.

`render/stage3d/screenText.js` 의 `screenOcclusion(picker, camera, objects, eps, again)` 이 무대의 글자층에 위 캐시를 쓴다. 키는 `occlusionKey(camera, objects)`(카메라의 세계·투영 행렬, 가리는 물체마다 세계 행렬, 도형, 인스턴스 행렬 버전)이고, 한 프레임에 `OCCLUDE_BUDGET_MS`(3ms) 안에 다 못 하면 남은 글자는 지난 결과로 그리고 `again()` 으로 다음 프레임을 부른다.

## 테스트

```powershell
npx vitest run packages/scenekit
```
