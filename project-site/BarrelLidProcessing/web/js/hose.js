// 熱風焊槍管束（熱風管＋加熱器電源＋送條機訊號，Ø25 護套）：core/physics/rope.js（XPBD）預先烘焙，apply(t) 只取樣。
// 走線：從工具架後方的平衡器吊臂（彈簧平衡器吊點 LAYOUT.hosePick）垂下，接到焊槍工具送條機上方的接頭（tools.js 的 WELD_INLET）。
// 焊槍不論在工具架上或裝在手臂上，管束都跟著焊槍（接頭最後兩個節點釘在工具座標上）；環焊時 J6 轉 380°，第 2 道反轉回來，管束不會一直纏。
// 碰撞：地面＋手臂上臂、前臂、手腕三段膠囊（會動，依排程每秒 30 次取樣、線性內插）；管束和工件、工具的距離由 project.js 逐節點量。
// 決定性：錨點與碰撞體只由排程決定（同一份排程兩次烘焙逐位元相同）；取樣表用 three.js 矩陣運算，Node 與瀏覽器之間可能差 1 ulp。
import * as THREE from 'three';
import { bakeRope, createRopeView, ropeStats } from '@core/physics/rope.js';
import { block, cylinder } from '@core/geom/shapes.js';
import { MAT, std } from '@core/geom/materials.js';
import { tagPart } from '@core/models/parts.js';
import { LAYOUT } from './spec.js';
import { WELD_INLET } from './tools.js';

export const HOSE = {
  radius: 12.5, seg: 40, slack: 1.12,
  dt: 1 / 60, substeps: 8, iterations: 4, hz: 30, table: 30,
  bend: 0.02, damping: 3, friction: 0.4, color: 0x2e353c,
  post: { x: -470, z: -930, h: 2520 },                       // 平衡器立柱（工具架左後方）
};
const CACHE = new Map();

// 吊臂與平衡器（固定件；配置代號 HB1）
// BOM：算進 1-04 手臂外部走線套件（P-00033，彈簧回拉＋護套，含焊槍管束的立柱、懸臂與彈簧平衡器）
export function createHoseBoom(scene) {
  const g = new THREE.Group(); g.name = 'hose-boom'; scene.add(g);
  g.userData.coreModel = 'hose-boom'; tagPart(g, 'P-00033');      // 本站暫代模型；bom 檢查用料號比對
  const P = HOSE.post, [hx, hy, hz] = LAYOUT.hosePick;
  block(g, [200, 16, 200], [P.x, 8, P.z], MAT.steelDark).name = 'boom-foot';
  block(g, [80, P.h - 16, 80], [P.x, 16 + (P.h - 16) / 2, P.z], MAT.frame).name = 'boom-post';
  const L = Math.hypot(hx - P.x, hz - P.z), a = Math.atan2(hz - P.z, hx - P.x);
  const arm = block(g, [L + 60, 60, 60], [(P.x + hx) / 2 + Math.cos(a) * 30, P.h - 30, (P.z + hz) / 2 + Math.sin(a) * 30], MAT.frame); arm.rotation.y = -a; arm.name = 'boom-arm';
  block(g, [70, 80, 70], [hx, P.h - 100, hz], std(0x2f6fb0, .5, .3)).name = 'spring-balancer';
  cylinder(g, 3, P.h - 140 - hy - 10, [hx, (P.h - 140 + hy + 10) / 2, hz], MAT.steelDark, 'y', 8).name = 'balancer-wire';
  cylinder(g, 18, 20, [hx, hy + 10, hz], MAT.steelDark, 'y', 16).name = 'hose-hanger';
  return { root: g };
}

// sampler(t) → { inlet: [Vector3, Vector3]（接頭與上方一點）, links: [[a, b], …]（上臂、前臂、手腕的線段端點） }；key：快取鍵
export function createHose({ scene, total, key, sampler }) {
  let cached = CACHE.get(key);
  if (!cached) {
    const RATE = HOSE.table, K = Math.ceil(total * RATE) + 1, NP = 2, NL = 3;
    const pin = new Float64Array(K * NP * 3), cap = new Float64Array(K * NL * 6);
    const pick = LAYOUT.hosePick;
    let dmax = 0;
    for (let k = 0; k < K; k++) {
      const s = sampler(Math.min(total, k / RATE));
      s.inlet.forEach((v, i) => { const o = (k * NP + i) * 3; pin[o] = v.x; pin[o + 1] = v.y; pin[o + 2] = v.z; });
      s.links.forEach(([a, b], i) => { const o = (k * NL + i) * 6; cap[o] = a.x; cap[o + 1] = a.y; cap[o + 2] = a.z; cap[o + 3] = b.x; cap[o + 4] = b.y; cap[o + 5] = b.z; });
      const v = s.inlet[1]; dmax = Math.max(dmax, Math.hypot(v.x - pick[0], v.y - pick[1], v.z - pick[2]));
    }
    const lerp = (arr, stride, off) => t => {
      const f = Math.max(0, Math.min(K - 1, t * RATE)), a = Math.floor(f), b = Math.min(K - 1, a + 1), u = f - a, oa = a * stride + off, ob = b * stride + off;
      return [arr[oa] + (arr[ob] - arr[oa]) * u, arr[oa + 1] + (arr[ob + 1] - arr[oa + 1]) * u, arr[oa + 2] + (arr[ob + 2] - arr[oa + 2]) * u];
    };
    const S = HOSE.seg, n = Math.ceil(dmax * HOSE.slack / S) + 1;     // 自由段＋接頭上方一節
    const R = [70, 62, 52];                                            // 上臂、前臂、手腕膠囊半徑（比手臂外殼略小）
    const spec = {
      name: '熱風焊槍管束', length: n * S, segments: n, radius: HOSE.radius, duration: total,
      dt: HOSE.dt, substeps: HOSE.substeps, iterations: HOSE.iterations, hz: HOSE.hz, bend: HOSE.bend, damping: HOSE.damping, friction: HOSE.friction,
      anchors: [
        { at: 0, pos: [...pick] },
        { at: (n - 1) / n, pos: lerp(pin, NP * 3, 3) },
        { at: 1, pos: lerp(pin, NP * 3, 0) },
      ],
      colliders: [
        { shape: 'plane', y: 0 },
        ...R.map((r, i) => ({ shape: 'capsule', r, a: lerp(cap, NL * 6, i * 6), b: lerp(cap, NL * 6, i * 6 + 3) })),
      ],
    };
    const rope = bakeRope(spec);
    cached = { rope, info: { length: n * S, segments: n, maxSpan: Math.round(dmax), ...ropeStats(rope) } };
    CACHE.set(key, cached);
  }
  const view = createRopeView(cached.rope, { color: HOSE.color, name: 'weld-hose' });
  view.mesh.castShadow = false; scene.add(view.root);
  return { rope: cached.rope, info: cached.info, view, apply: t => view.apply(t) };
}

// 管束在工具座標的兩個釘點：接頭頂端與上方一節
export const INLET_PINS = [new THREE.Vector3(...WELD_INLET), new THREE.Vector3(WELD_INLET[0], WELD_INLET[1], WELD_INLET[2] - HOSE.seg)];
