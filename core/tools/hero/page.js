// 離線主圖的網頁端：hero.mjs 在站的頁面裡載入這個檔。站的場景、視角、時間都用網頁上現成的，這裡只換成光線追蹤的畫法。
import * as THREE from 'three';
import { WebGLPathTracer } from './vendor/three-gpu-pathtracer.module.js';
import { FullScreenQuad } from './vendor/Pass.js';
import { plantEnvironment } from '../../ui/plant-environment.js';

// 光線追蹤只認得一般網格：線條、標籤、相機光錐（半透明的 MeshBasicMaterial）不畫；大量重複件（InstancedMesh）展開
function collect(scene, { beams, studio }) {
  const out = new THREE.Scene(), skipped = {}, mats = new Map(), matrix = new THREE.Matrix4();
  const skip = why => { skipped[why] = (skipped[why] || 0) + 1; };
  const convert = m => {
    if (mats.has(m)) return mats.get(m);
    let r = m;
    if (!m.isMeshStandardMaterial) {                                                        // 螢幕、燈面、標示：自發光
      const flat = m.isMeshBasicMaterial;
      r = new THREE.MeshStandardMaterial({ color: flat ? 0x000000 : m.color ?? 0xffffff, map: flat ? null : m.map ?? null, roughness: .8, metalness: 0, transparent: m.transparent, opacity: m.opacity, side: m.side });
      if (flat) { r.emissive.copy(m.color); r.emissiveMap = m.map ?? null; r.emissiveIntensity = 1; if (m.map && m.transparent) r.alphaMap = null; }
    }
    mats.set(m, r); return r;
  };
  // 依材質合併：每種材質一個網格（座標換成世界座標）。網格上萬個時套件自己合併會把材質對錯，而且慢
  const parts = new Map(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let meshes = 0;
  function add(geometry, material, world, tint = null) {
    const g = geometry, p = g.attributes.position; if (!p) return skip('沒有面');
    const total = g.index ? g.index.count : p.count, from = g.drawRange.start, to = Math.min(total, from + g.drawRange.count); if (to - from < 3) return skip('沒有面');
    const flip = world.determinant() < 0; nm.getNormalMatrix(world); meshes++;
    let n = g.attributes.normal; if (!n) { const c = g.clone(); c.computeVertexNormals(); n = c.attributes.normal; }
    const groups = Array.isArray(material) ? g.groups.map(q => [q.start, q.count, material[q.materialIndex]]) : [[from, to - from, material]];
    for (const [start, count, m0] of groups) {
      if (!m0?.visible) continue;
      const m = tint ? tinted(m0, tint) : m0, key = parts.get(m) ?? parts.set(m, { pos: [], nor: [], uv: [] }).get(m), end = Math.min(to, start + count);
      for (let t = Math.max(from, start); t + 2 < end; t += 3) for (const k of flip ? [0, 2, 1] : [0, 1, 2]) {
        const i = g.index ? g.index.getX(t + k) : t + k;
        v.fromBufferAttribute(p, i).applyMatrix4(world); key.pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); key.nor.push(v.x, v.y, v.z);
        if (g.attributes.uv) key.uv.push(g.attributes.uv.getX(i), g.attributes.uv.getY(i)); else key.uv.push(0, 0);
      }
    }
  }
  // 重複件的個別顏色（instanceColor）：同色共用一份材質
  const tints = new Map();
  function tinted(m, c) { const k = m.uuid + c.getHexString(); if (!tints.has(k)) { const r = m.clone(); r.color.multiply(c); tints.set(k, r); } return tints.get(k); }
  scene.updateMatrixWorld(true);
  scene.traverseVisible(o => {
    if (o.isLine || o.isPoints || o.isSprite) return skip('線條與標籤');
    if (o.isLight) { if (o.isDirectionalLight) { const l = new THREE.DirectionalLight(o.color, o.intensity); l.position.setFromMatrixPosition(o.matrixWorld); l.target.position.setFromMatrixPosition(o.target.matrixWorld); out.add(l, l.target); } return; }
    if (!o.isMesh) return;
    if (studio && o.name === 'floor') return skip('原本的地面');
    const list = [o.material].flat(); if (list.every(m => !m.visible)) return;
    if (!beams && list.every(m => m.isMeshBasicMaterial && m.transparent && !m.map)) return skip('光錐與光束');
    const material = Array.isArray(o.material) ? list.map(convert) : convert(o.material);
    if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, matrix); const c = o.instanceColor ? new THREE.Color().fromBufferAttribute(o.instanceColor, i) : null; add(o.geometry, material, matrix.clone().premultiply(o.matrixWorld), c); }
    else add(o.geometry, material, o.matrixWorld);
  });
  let triangles = 0;
  for (const [m, q] of parts) {
    const g = new THREE.BufferGeometry(); for (const [k, list, n] of [['position', q.pos, 3], ['normal', q.nor, 3], ['uv', q.uv, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(list, n));
    triangles += q.pos.length / 9; out.add(new THREE.Mesh(g, m));
  }
  out.updateMatrixWorld(true); return { scene: out, skipped, meshes, triangles, materials: parts.size };
}

let job = null;
export async function start({ width, height, bounces, tiles, exposure, background, beams, studio, env }) {
  const stage = globalThis.__coreStages?.[0]; if (!stage) throw new Error('頁面沒有 stage（這個站沒有用 core/ui/stage.js）');
  stage.stop();
  const canvas = document.createElement('canvas'), renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(width, height, false);
  renderer.toneMapping = stage.renderer.toneMapping; renderer.toneMappingExposure = exposure ?? Math.min(stage.renderer.toneMappingExposure, studio ? .8 : 9);   // 攝影棚的淺色地面會反光，白色機台要壓低曝光
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const { scene, ...info } = collect(stage.scene, { beams, studio });
  if (studio) {                                                                              // 攝影棚：淺色大地面接淺色背景，看不到地面邊緣
    const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()).length(), floor = new THREE.Mesh(new THREE.CircleGeometry(size * 40, 64), new THREE.MeshStandardMaterial({ color: 0xaab1b8, roughness: .55, metalness: 0 }));
    floor.rotation.x = -Math.PI / 2; box.getCenter(floor.position); floor.position.y = Math.min(0, box.min.y) - .5; scene.add(floor); scene.updateMatrixWorld(true);
  }
  scene.background = background ? new THREE.Color(background) : studio ? new THREE.Color(0xc2c9d0) : stage.scene.background?.isColor ? stage.scene.background.clone() : new THREE.Color(0x0d1117);
  // 環境光：廠房長條燈畫成立方體貼圖；半球光光線追蹤不支援，折算成環境光的一點加成
  const cube = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), room = plantEnvironment();
  new THREE.CubeCamera(.1, 100, cube).update(renderer, room); scene.environment = cube.texture; scene.environmentIntensity = env * (stage.scene.environmentIntensity ?? 1) + (stage.lights.hemi?.intensity ?? 0) * .3;
  const camera = stage.camera.clone(); camera.aspect = width / height; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  // 套件的雜訊圖用 Math.random 產生：這個頁面只拿來算這張圖，直接換成固定種子，重跑才會得到同一張
  let seed = 20261223; Math.random = () => { seed = seed + 0x6d2b79f5 | 0; let v = Math.imul(seed ^ seed >>> 15, 1 | seed); v = v + Math.imul(v ^ v >>> 7, 61 | v) ^ v; return ((v ^ v >>> 14) >>> 0) / 4294967296; };
  const tracer = new WebGLPathTracer(renderer);
  Object.assign(tracer, { bounces, transmissiveBounces: 8, filterGlossyFactor: .5, stableNoise: true, renderDelay: 0, minSamples: 0, fadeDuration: 0, rasterizeScene: false, renderToCanvas: false, dynamicLowRes: false });
  tracer.tiles.set(tiles, tiles); tracer.setScene(scene, camera);
  job = { renderer, tracer, canvas };
  return info;
}
// 一次算到指定的取樣數或時間到為止，分段呼叫才看得到進度
export async function advance(samples, budgetMs = 5000) {
  const { tracer, renderer } = job, gl = renderer.getContext(), px = new Uint8Array(4), t0 = performance.now();
  while (tracer.samples < samples - 1e-6 && performance.now() - t0 < budgetMs) {
    tracer.renderSample(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);             // 等 GPU 做完，時間才準，也不會排太多工作
    if (tracer.isCompiling) await new Promise(r => setTimeout(r, 50));
  }
  return { samples: tracer.samples, compiling: tracer.isCompiling, error: gl.getError(), lost: gl.isContextLost() };
}
// 輸出：保留邊緣的降噪（只平均差異在 strength 以內的鄰近像素；0 不降噪），再套色調映射。
// 差異用壓縮過的亮度比較，暗部的細節才不會被當成雜訊抹掉（套件內附的降噪用線性亮度，深色零件會糊）
const DENOISE = `varying vec2 vUv; uniform sampler2D map; uniform float strength;
  vec3 eye( vec3 c ) { return sqrt( c / ( 1.0 + c ) ); }
  // 光線追蹤偶爾會有無效值（NaN、無限大）的像素：權重 0，由鄰近像素補上
  vec4 at( ivec2 p ) { vec3 c = texelFetch( map, clamp( p, ivec2( 0 ), textureSize( map, 0 ) - 1 ), 0 ).rgb; bool bad = any( isnan( c ) ) || any( isinf( c ) ); return bad ? vec4( 0.0 ) : vec4( max( c, 0.0 ), 1.0 ); }
  void main() {
    ivec2 p = ivec2( vUv * vec2( textureSize( map, 0 ) ) ); vec4 center = at( p ); vec3 mid = center.rgb;
    if ( strength > 0.0 || center.a == 0.0 ) {
      // 先取 3 × 3 平均當比較基準，單一亮點才不會自成一格
      vec4 base = vec4( 0.0 ); for ( int j = - 1; j <= 1; j ++ ) for ( int i = - 1; i <= 1; i ++ ) { vec4 c = at( p + ivec2( i, j ) ); base += vec4( eye( c.rgb ), 1.0 ) * c.a; }
      base /= max( base.a, 1.0 ); vec3 ref = center.a > 0.0 ? mix( eye( mid ), base.rgb, .5 ) : base.rgb, sum = vec3( 0.0 ); float weight = 0.0;
      for ( int j = - 4; j <= 4; j ++ ) for ( int i = - 4; i <= 4; i ++ ) {
        vec4 c = at( p + ivec2( i, j ) ); vec3 d = ( eye( c.rgb ) - ref ) / max( strength, .02 ); float w = c.a * exp( - dot( d, d ) * .5 - float( i * i + j * j ) / 10.0 );
        sum += c.rgb * w; weight += w;
      }
      if ( weight > 0.0 ) mid = sum / weight;
    }
    gl_FragColor = vec4( mid, 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
export function finish(strength) {
  const { tracer, canvas, renderer } = job, material = new THREE.ShaderMaterial({ uniforms: { map: { value: tracer.target.texture }, strength: { value: strength } }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader: DENOISE, depthTest: false, depthWrite: false });
  renderer.setRenderTarget(null); new FullScreenQuad(material).render(renderer); return canvas.toDataURL('image/png');
}
