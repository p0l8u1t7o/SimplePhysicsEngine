// 外觀加工：把已經建好的場景換上倒角與表面細節，只影響網頁畫面。
// project.js、統一檢查、干涉與 CAD 都看不到這一步（尺寸、位置、材質顏色不變），不要在 project.js 裡呼叫。
//
//   const project = createProject({ scene });
//   dressScene(scene);                                   // 站的 main.js，場景建好之後呼叫一次
//
// 倒角：BoxGeometry、CylinderGeometry 換成外框尺寸相同、稜線有倒角的版本。盒子的頂點數和原本一樣（24 個），
//   只多 32 個三角形，所以遠看不必另外換成沒有倒角的版本。
// 表面：六種材質組（SURFACES），細節圖由程式算出來（沒有外部貼圖、沒有授權與下載量），
//   以零件自己的座標、實際尺寸（mm）貼上，不需要 UV，跟著零件移動。
//   預設依金屬度、粗糙度、深淺判斷；要指定時在材質寫 material.userData.surface = 'paint'，不要加工寫 'none'。
// 網址 ?dress=0 關閉（比對用）。
import * as THREE from 'three';

// tile：細節圖一格的實際尺寸（mm）；grain：細紋的法線強度；wear：粗糙度的濃淡差；stretch：拉絲方向放大倍數；
// rough／metal：[下限, 上限]，把原材質的數值收進這個範圍
export const SURFACES = {
  aluminium: { label: '鋁擠型、鋁加工件', tile: 24, grain: .05, wear: .18, metal: [.72, 1], rough: [.34, .5] },
  anodized: { label: '深色陽極鋁', tile: 24, grain: .06, wear: .14, rough: [.42, .62] },
  stainless: { label: '不鏽鋼、鍍鉻', tile: 70, grain: .05, wear: .3, stretch: 14, metal: [.95, 1] },
  paint: { label: '烤漆、塑膠外殼', tile: 26, grain: .045, wear: .12, rough: [.3, .75] },
  acrylic: { label: '壓克力、玻璃', tile: 400, grain: .004, wear: 0, rough: [.03, .12] },
  epoxy: { label: '環氧地坪', tile: 260, grain: .035, wear: .3, rough: [.42, .5] },
};

/** 依材質數值判斷材質組；null 代表不加工（自發光、光錐、已有貼圖的材質） */
export function surfaceOf(material, { floor = false } = {}) {
  const m = material, set = m.userData?.surface;
  if (set) return set === 'none' ? null : set;
  if (!m.isMeshStandardMaterial || m.map || m.normalMap || m.bumpMap || m.roughnessMap || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return null;
  if (floor) return 'epoxy';
  if (m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) return null;
  if (m.transparent || m.transmission > 0) return m.roughness <= .2 ? 'acrylic' : null;
  if (m.metalness >= .9) return 'stainless';
  const { r, g, b } = m.color, light = .2126 * r + .7152 * g + .0722 * b;
  if (m.metalness >= .5) return light > .16 ? 'aluminium' : 'anodized';
  return 'paint';
}

// ---------------------------------------------------------------- 倒角
/** 倒角盒：外框同 BoxGeometry(w, h, d)。面保留平的法線，倒角面的法線由相鄰兩面內插，看起來像小圓角 */
export function chamferBox(w, h, d, bevel) {
  const half = [w / 2, h / 2, d / 2], c = Math.min(bevel, Math.min(w, h, d) / 4), pos = [], nor = [], uv = [], idx = [];
  const at = (axis, s, u, v) => axis * 8 + (s > 0 ? 4 : 0) + (u > 0 ? 2 : 0) + (v > 0 ? 1 : 0);   // 軸 axis 的 ±面、另兩軸的正負 → 頂點編號
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) for (const u of [-1, 1]) for (const v of [-1, 1]) {
    const p = [0, 0, 0], n = [0, 0, 0], b = (a + 1) % 3, e = (a + 2) % 3;
    p[a] = s * half[a]; p[b] = u * (half[b] - c); p[e] = v * (half[e] - c); n[a] = s;
    pos.push(...p); nor.push(...n); uv.push(.5 + u * (.5 - c / (2 * half[b])), .5 + v * (.5 - c / (2 * half[e])));
  }
  // 三角形的繞向依「面朝外」決定，不必逐面推
  const tri = (i, j, k) => {
    const [A, B, C] = [i, j, k].map(q => pos.slice(q * 3, q * 3 + 3)), x = B.map((q, t) => q - A[t]), y = C.map((q, t) => q - A[t]);
    const out = (x[1] * y[2] - x[2] * y[1]) * (A[0] + B[0] + C[0]) / half[0] + (x[2] * y[0] - x[0] * y[2]) * (A[1] + B[1] + C[1]) / half[1] + (x[0] * y[1] - x[1] * y[0]) * (A[2] + B[2] + C[2]) / half[2];
    idx.push(...(out > 0 ? [i, j, k] : [i, k, j]));
  };
  const quad = (i, j, k, l) => { tri(i, j, k); tri(j, l, k); };                                  // i–j、k–l 為對邊
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) quad(at(a, s, -1, -1), at(a, s, 1, -1), at(a, s, -1, 1), at(a, s, 1, 1));
  // 稜線：a 面與 b 面（b 是 a 的下一軸）共用沿 e 軸的稜；a 面的 (u=b, v=e)、b 面的 (u=e, v=a)
  for (let a = 0; a < 3; a++) { const b = (a + 1) % 3; for (const s of [-1, 1]) for (const t of [-1, 1]) quad(at(a, s, t, -1), at(a, s, t, 1), at(b, t, -1, s), at(b, t, 1, s)); }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(at(0, x, y, z), at(1, y, z, x), at(2, z, x, y));
  return build(pos, nor, uv, idx);
}
/** 倒角圓柱：外框同 CylinderGeometry（上下半徑可不同；整圈、有上下蓋） */
export function chamferCylinder(rTop, rBottom, height, segments, bevel) {
  const c = Math.min(bevel, height / 4, ...[rTop, rBottom].filter(r => r > 0).map(r => r / 4)), h = height / 2, pos = [], nor = [], uv = [], idx = [];
  const slope = (rBottom - rTop) / height, k = Math.hypot(1, slope), radius = y => rTop + slope * (h - y);
  const ring = (r, y, side, v) => { const first = pos.length / 3; for (let i = 0; i <= segments; i++) { const t = i / segments * Math.PI * 2, s = Math.sin(t), q = Math.cos(t); pos.push(r * s, y, r * q); nor.push(...(side ? [s / k, slope / k, q / k] : [0, Math.sign(y), 0])); uv.push(i / segments, v); } return first; };
  // 尖頂（半徑 0）的那一側少一個三角形，才不會有面積為零的面
  const band = (up, low, tipUp = false, tipLow = false) => { for (let i = 0; i < segments; i++) { if (!tipUp) idx.push(up + i, low + i, up + i + 1); if (!tipLow) idx.push(low + i, low + i + 1, up + i + 1); } };
  const cap = (r, y) => {
    const edge = ring(r, y, false, y > 0 ? 1 : 0), mid = pos.length / 3; pos.push(0, y, 0); nor.push(0, Math.sign(y), 0); uv.push(.5, .5);
    for (let i = 0; i < segments; i++) idx.push(...(y > 0 ? [mid, edge + i, edge + i + 1] : [mid, edge + i + 1, edge + i])); return edge;
  };
  const top = rTop > 0 ? cap(rTop - c, h) : null, up = ring(radius(h - (rTop > 0 ? c : 0)), h - (rTop > 0 ? c : 0), true, 1);
  const low = ring(radius(-h + (rBottom > 0 ? c : 0)), -h + (rBottom > 0 ? c : 0), true, 0), bottom = rBottom > 0 ? cap(rBottom - c, -h) : null;
  if (top != null) band(top, up);
  band(up, low, !(rTop > 0), !(rBottom > 0));
  if (bottom != null) band(low, bottom);
  return build(pos, nor, uv, idx);
}
function build(pos, nor, uv, idx) {
  const g = new THREE.BufferGeometry(); g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
/** 原幾何 → 倒角版；不適用（其他形狀、分段或開口的圓柱）回傳 null */
export function chamfered(geometry, bevel) {
  const p = geometry.parameters; if (!p || !(bevel > 0)) return null;
  // 建好之後又改過頂點（translate、merge）的幾何，parameters 已經對不上，不能重建
  const same = () => { geometry.boundingBox ?? geometry.computeBoundingBox(); const b = geometry.boundingBox, r = Math.max(p.radiusTop ?? 0, p.radiusBottom ?? 0); const want = p.width != null ? [p.width, p.height, p.depth] : [2 * r, p.height, 2 * r]; return ['x', 'y', 'z'].every((k, i) => Math.abs(b.min[k] + b.max[k]) < 1e-3 + want[i] * .02 && Math.abs(b.max[k] - b.min[k] - want[i]) < 1e-3 + want[i] * .03); };
  if (geometry.type === 'BoxGeometry' && Math.min(p.width, p.height, p.depth) > 0 && same()) return chamferBox(p.width, p.height, p.depth, bevel);
  if (geometry.type === 'CylinderGeometry' && !p.openEnded && p.height > 0 && p.radialSegments >= 8 && p.thetaLength > Math.PI * 1.999 && same()) return chamferCylinder(p.radiusTop, p.radiusBottom, p.height, p.radialSegments, bevel);
  return null;
}

// ---------------------------------------------------------------- 表面細節
// 細節圖：R、G＝細紋的高低斜率，B＝粗糙度濃淡（大塊），A＝粗糙度濃淡（細）。四邊接得起來；有縮圖，遠看自動變平不閃
let detail = null;
function detailTexture() {
  if (detail) return detail;
  const n = 256, hash = (x, y, k) => { let v = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1274126177); v = Math.imul(v ^ v >>> 13, 1274126177); return ((v ^ v >>> 16) >>> 0) / 4294967296; };
  // 週期性的內插雜訊：cells 格一圈
  const noise = (x, y, cells, k) => { const u = x / n * cells, v = y / n * cells, i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, a = s * s * (3 - 2 * s), b = t * t * (3 - 2 * t), q = (p, r) => hash(p % cells, r % cells, k); return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; };
  const height = new Float32Array(n * n), data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) height[y * n + x] = noise(x, y, 64, 1) * .6 + noise(x, y, 128, 2) * .4;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const h = (i, j) => height[((y + j + n) % n) * n + (x + i + n) % n], i = (y * n + x) * 4, byte = v => Math.max(0, Math.min(255, Math.round(v * 255)));
    data[i] = byte(.5 + (h(1, 0) - h(-1, 0)) * .8); data[i + 1] = byte(.5 + (h(0, 1) - h(0, -1)) * .8);
    data[i + 2] = byte(noise(x, y, 3, 3) * .55 + noise(x, y, 7, 4) * .3 + noise(x, y, 17, 5) * .15); data[i + 3] = byte(noise(x, y, 48, 6));
  }
  detail = new THREE.DataTexture(data, n, n); detail.name = 'surface-detail'; detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  detail.magFilter = THREE.LinearFilter; detail.minFilter = THREE.LinearMipmapLinearFilter; detail.generateMipmaps = true; detail.anisotropy = 8; detail.needsUpdate = true;
  return detail;
}
const clampTo = (v, range) => range ? Math.min(range[1], Math.max(range[0], v)) : v;
const patch = (src, mark, code) => { if (!src.includes(mark)) throw new Error(`three.js 的著色器沒有 ${mark}（升級過？），core/ui/dress.js 要跟著改`); return src.replace(mark, `${mark}\n${code}`); };
function dressMaterial(m, kind) {
  const s = SURFACES[kind]; if (!s) throw new Error(`沒有這種材質組：${kind}（可用：${Object.keys(SURFACES).join('、')}）`);
  m.roughness = clampTo(m.roughness, s.rough); m.metalness = clampTo(m.metalness, s.metal);
  const uniforms = { dressMap: { value: detailTexture() }, dressScale: { value: new THREE.Vector4(1 / s.tile, 1 / (s.tile * (s.stretch ?? 1)), s.grain, s.wear) } };
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patch(patch(shader.vertexShader, '#include <common>', 'varying highp vec3 vDressP; varying highp vec3 vDressN;'), '#include <begin_vertex>', 'vDressP = position; vDressN = normal;');
    // 三個軸向各貼一次，依面的朝向混合；法線只加上細紋的斜率（切平面方向）
    shader.fragmentShader = patch(patch(patch(shader.fragmentShader, '#include <common>', `varying highp vec3 vDressP; varying highp vec3 vDressN; uniform highp mat3 normalMatrix; uniform sampler2D dressMap; uniform highp vec4 dressScale;
      vec3 dressSlope; float dressTone;
      void dressSample() {
        vec3 w = abs( normalize( vDressN ) ); w = pow( w, vec3( 6.0 ) ); w /= w.x + w.y + w.z;
        vec4 x = texture2D( dressMap, vDressP.yz * dressScale.xy ), y = texture2D( dressMap, vDressP.zx * dressScale.xy + .37 ), z = texture2D( dressMap, vDressP.yx * dressScale.xy + .71 );
        // 大塊的濃淡用 6 倍大的範圍再取一次，才不會看到一格一格重複
        vec3 b = vec3( texture2D( dressMap, vDressP.yz * dressScale.xy / 6.0 ).b, texture2D( dressMap, vDressP.zx * dressScale.xy / 6.0 ).b, texture2D( dressMap, vDressP.yx * dressScale.xy / 6.0 ).b );
        dressSlope = w.x * vec3( 0.0, x.xy - .5 ) + w.y * vec3( y.y - .5, 0.0, y.x - .5 ) + w.z * vec3( z.y - .5, z.x - .5, 0.0 );
        dressTone = dot( w, b ) * .7 + ( w.x * x.a + w.y * y.a + w.z * z.a ) * .3 - .5;
      }`), '#include <roughnessmap_fragment>', 'dressSample(); roughnessFactor = clamp( roughnessFactor * ( 1.0 + dressTone * 2.0 * dressScale.w ), 0.02, 1.0 );'),
    '#include <normal_fragment_maps>', 'normal = normalize( normal - normalMatrix * dressSlope * 2.0 * dressScale.z * faceDirection );');
  };
  m.customProgramCacheKey = () => 'dress'; m.userData.dressed = kind; m.needsUpdate = true;
}

/**
 * @param root         場景或任何一棵樹（可以重複呼叫：做過的不會再做一次）
 * @param o.bevel      倒角（mm），0 不做；太薄的零件自動縮到厚度的四分之一
 * @param o.surfaces   false：不加表面細節
 * @returns { chamfered, materials }：換了幾個零件、每種材質組幾個材質
 */
export function dressScene(root, { bevel = .8, surfaces = true, qp = new URLSearchParams(location.search) } = {}) {
  const done = { chamfered: 0, materials: {} }; if (qp.get('dress') === '0') return done;
  const shapes = new Map(), scale = new THREE.Vector3(); root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isMesh) return;
    const list = [o.material].flat(), solid = list.length === 1 && list[0].isMeshStandardMaterial && !list[0].transparent && !list[0].map && list[0].userData.surface !== 'none';
    scale.setFromMatrixScale(o.matrixWorld);
    if (solid && !o.isInstancedMesh && !o.isSkinnedMesh && !o.geometry.userData.dressed && [scale.x, scale.y, scale.z].every(v => Math.abs(v - 1) < 1e-3)) {
      if (!shapes.has(o.geometry)) { const g = chamfered(o.geometry, bevel); if (g) { g.name = o.geometry.name; g.parameters = o.geometry.parameters;   /* 有些模型會讀原本的尺寸 */ g.userData = { ...o.geometry.userData, dressed: true }; } shapes.set(o.geometry, g); }
      const g = shapes.get(o.geometry); if (g) { o.geometry = g; done.chamfered++; }
    }
    if (surfaces) for (const m of list) if (!m.userData.dressed) {
      const kind = surfaceOf(m, { floor: o.name === 'floor' }); if (!kind) continue;
      dressMaterial(m, kind); done.materials[kind] = (done.materials[kind] || 0) + 1;
    }
  });
  return done;
}
