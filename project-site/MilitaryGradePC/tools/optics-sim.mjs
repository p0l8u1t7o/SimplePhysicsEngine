// 修訂方案 v2 的 AOI 光學模擬與瑕疵檢出評估（2026-12-16，使用者選「射線渲染＋瑕疵量化」）
//   場景直接取 v2 專案（?layout=v2）的網格、相機位姿與燈具位置：
//     - 取像門頂視／底視：托盤 C 停在取像門（擴散光取像那一刻），相機 IMX183＋16 mm（GATE_CAM），光源＝擴散環光（上／下）＋四向低角度條光（各 4 支）
//     - 手臂近拍：托盤 B 在轉台上、手臂在拍照位姿（時間軸取像那一刻），相機 IMX226＋12 mm（ARM_CAM），光源＝鏡頭環形光
//   射線渲染（core/solar/shading.js 的 BVH）：每個像素一條主射線（超取樣 2×2），交點對每個光源取樣點做陰影射線，
//     漫射＋鏡面瓣（材質依產品網格的材料分類，SURF），光源是朗伯發光面（擴散環、條光發光面、環形光）。
//   G-buffer：先存交點、法向量、材質與每個光源點的可見性，瑕疵只改交點的著色（法向量、反照率、光澤），所以同一位置的各種瑕疵共用一次幾何計算；
//     螺絲浮高／缺件會改幾何，另建 BVH。
//   瑕疵：異物（0.1～1.0 mm，白／灰／黑，圓頂）、刮傷（V 溝＋輕微白化，寬 0.05～0.2 mm、長 5 mm）、凹痕（Ø3 mm，深 0.2／0.4／0.6）、
//     髒污（淺色薄膜）、油污指紋（光澤變化）、螺絲浮高 0.2／0.4／0.6 mm、螺絲缺件。
//   量化（同 MotorBodyAOI-1st 的做法）：曝光＝該張全視野裡受檢材質的第 99 百分位到 85% 滿刻度；模糊＝繞射＋拜耳去馬賽克（彩色相機）；1% 雜訊。
//     ΔGL＝缺陷區平均灰階變化 × 255；CNR＝ΔGL ÷ 周圍（同材質、扣掉大尺度背景）的起伏；尺寸 px＝缺陷尺寸（刮傷取寬）÷ mm/px。
//     判定：ΔGL ≥ 25 且 CNR ≥ 3 且 ≥ 3 px → 可檢出；ΔGL ≥ 12 且 CNR ≥ 2 且 ≥ 2 px → 需打樣確認；其餘 → 不足。
//     取像門另算光度立體（四向光四張解法向量）：傾角變化 Δθ 與 CNR（Δθ ≥ 4° 且 CNR ≥ 3 且 ≥ 3 px → 可檢出；≥ 2°、2、2 px → 需打樣）。
//   這是幾何光學近似（無多次反射、材質是單一參數、黑色件的反射率是估計值），用來比較各相機／光源／瑕疵的難易與找出風險；試拍時用實品校正。
//   輸出：review/optics-sim.json（數值，進版控）；docs/optics-sim/*.png（模擬影像與特寫，只留本機；簡報用）
//   node core/tools/run.mjs MilitaryGradePC tools/optics-sim.mjs   （約 1 分鐘）
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createProject } from '../web/js/project.js';
import { createTriangleList, buildBVH } from '@core/solar/shading.js';
import { evaluate } from '@core/optics/optics.js';
import { encodePng } from '@core/tools/png.mjs';
import { GATE_CAM, L2 } from '../web/js/v2/cell.js';
import { NB } from '../web/js/notebook.js';
import { ARM_CAM, WD as ARM_WD } from '../web/js/v2/robot.js';
import { SHOT } from '../web/js/v2/sequence.js';

const SITE = fileURLToPath(new URL('..', import.meta.url)), OUT = join(SITE, 'docs', 'optics-sim');
mkdirSync(join(OUT, 'crops'), { recursive: true });
const GL_OK = 25, GL_WARN = 12, NOISE = .01, LAMBDA = 550e-6;   // mm
const r2 = v => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- 材質（灰階；黑色件的反射率是估計值，試拍時校正）
const SURF = {
  case: { label: '黑色霧面機殼', kd: .07, ks: .035, lobe: 18 },
  lid: { label: '上蓋（深灰霧面塗裝）', kd: .10, ks: .05, lobe: 14 },
  door: { label: '護蓋（黑色霧面）', kd: .07, ks: .035, lobe: 18 },
  rubber: { label: '橡膠護角／腳墊', kd: .035, ks: .012, lobe: 30 },
  insul: { label: '連接器絕緣座（黑）', kd: .05, ks: .06, lobe: 10 },
  blue: { label: 'USB 3 絕緣片（藍）', kd: .25, ks: .06, lobe: 10 },
  metal: { label: '金屬殼、螺絲', kd: .25, ks: .65, lobe: 6 },
  gold: { label: '鍍金端子', kd: .35, ks: .6, lobe: 5 },
  tray: { label: '托盤（陽極鋁）', kd: .45, ks: .25, lobe: 12 },
  steel: { label: '叉齒、轉台（鋼／鋁）', kd: .3, ks: .4, lobe: 10 },
  pu: { label: 'PU 墊', kd: .4, ks: .05, lobe: 25 },
  other: { label: '其他', kd: .2, ks: .1, lobe: 15 },
};
const BY_COLOR = { '242829': 'case', '393e3e': 'lid', '252a2b': 'door', '111416': 'rubber', '080b0d': 'insul', '1476a3': 'blue', '8b9294': 'metal', 'd0aa53': 'gold' };
const CLS = Object.keys(SURF), CLS_ID = Object.fromEntries(CLS.map((k, i) => [k, i]));
function classOf(mesh, inTray) {
  const hex = mesh.material?.color?.getHexString?.();
  if (inTray === 'notebook' && BY_COLOR[hex]) return BY_COLOR[hex];
  const n = mesh.name || '';
  if (/pad|PU/i.test(n) && hex === 'd9a441') return 'pu';
  if (inTray === 'tray') return /pad/.test(n) ? 'pu' : 'tray';
  if (inTray === 'notebook') return 'other';
  return 'steel';
}

// ---------------------------------------------------------------- 場景
const scene = new THREE.Scene(), P = await createProject({ scene, headless: true, layout: 'v2' });
const { timeline: tl, trays, cell, robot } = P;
const solidMesh = o => o.isMesh && o.visible !== false && !(o.material?.transparent) && o.geometry;
const isUnder = (o, root) => { for (let p = o; p; p = p.parent) if (p === root) return true; return false; };

let geoId = 0;
// 幾何：托盤（含產品）＋周邊零件 → BVH；owner＝網格編號，cls[owner]＝材質
function buildGeometry(tray, extras) {
  scene.updateMatrixWorld(true);
  const list = createTriangleList(), meshes = [], cls = [];
  const nbRoot = tray.nb.root;
  const add = (root, kind) => root.traverse(o => {
    if (!solidMesh(o)) return;
    let vis = true; for (let p = o; p; p = p.parent) if (p.visible === false) vis = false; if (!vis) return;
    const k = meshes.length; meshes.push(o); cls.push(CLS_ID[classOf(o, kind === 'tray' ? (isUnder(o, nbRoot) ? 'notebook' : 'tray') : kind)]);
    list.addGeometry(o.geometry, o.matrixWorld, k);
  });
  add(tray.group, 'tray');
  for (const e of extras) add(e, 'steel');
  const bvh = buildBVH(list.positions, list.owners);
  return { id: 'G' + (++geoId), bvh, pos: list.positions, owners: list.owners, meshes, cls };
}
const triNormal = (G, t) => {
  const p = G.pos, b = t * 9, ax = p[b + 3] - p[b], ay = p[b + 4] - p[b + 1], az = p[b + 5] - p[b + 2], bx = p[b + 6] - p[b], by = p[b + 7] - p[b + 1], bz = p[b + 8] - p[b + 2];
  const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz) || 1; return [nx / l, ny / l, nz / l];
};

// ---------------------------------------------------------------- 相機（three 的 PerspectiveCamera＋感光元件解析度）
function camModel(cam3, spec) {
  cam3.updateMatrixWorld(true);
  const e = cam3.matrixWorld.elements, o = [e[12], e[13], e[14]], right = [e[0], e[1], e[2]], up = [e[4], e[5], e[6]], fwd = [-e[8], -e[9], -e[10]];
  const tv = Math.tan(cam3.fov * Math.PI / 360), asp = cam3.aspect, [W, H] = spec.res;
  return {
    o, right, up, fwd, W, H, spec,
    ray(u, v) { const x = (2 * u / W - 1) * tv * asp, y = (1 - 2 * v / H) * tv; const d = [fwd[0] + x * right[0] + y * up[0], fwd[1] + x * right[1] + y * up[1], fwd[2] + x * right[2] + y * up[2]]; const l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l]; },
    project(p) { const q = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], z = q[0] * fwd[0] + q[1] * fwd[1] + q[2] * fwd[2]; const x = (q[0] * right[0] + q[1] * right[1] + q[2] * right[2]) / (z * tv * asp), y = (q[0] * up[0] + q[1] * up[1] + q[2] * up[2]) / (z * tv); return { u: (x + 1) / 2 * W, v: (1 - y) / 2 * H, z }; },
    mmpx(z) { return z * 2 * tv / H; },
  };
}

// ---------------------------------------------------------------- 光源取樣點：{ p, n（發光方向）, w }，依群組
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function barPoints(bar, n = 7) {
  const geo = bar.lens.geometry; geo.computeBoundingBox(); const bb = geo.boundingBox, len = bar.lens.scale.z * (bb.max.z - bb.min.z), lenX = bb.max.x - bb.min.x;
  const alongZ = (bb.max.z - bb.min.z) >= lenX, L = alongZ ? bb.max.z - bb.min.z : lenX, m = bar.lens.matrixWorld, pts = [];
  const nW = V3(0, -1, 0).transformDirection(m);
  for (let i = 0; i < n; i++) { const s = (i + .5) / n * L - L / 2, p = (alongZ ? V3(0, bb.min.y, s) : V3(s, bb.min.y, 0)).applyMatrix4(m); pts.push({ p: p.toArray(), n: nW.toArray(), w: 1 / n }); }
  void len; return pts;
}
function ringPanelPoints(mesh, r0, r1, nr = 4, na = 16) {
  const m = mesh.matrixWorld, nW = mesh.userData.emit, pts = [];
  let wsum = 0;
  for (let i = 0; i < nr; i++) for (let j = 0; j < na; j++) {
    const r = r0 + (i + .5) / nr * (r1 - r0), a = (j + (i % 2) * .5) / na * 2 * Math.PI, p = V3(r * Math.cos(a), r * Math.sin(a), 0).applyMatrix4(m);
    pts.push({ p: p.toArray(), n: nW, w: r }); wsum += r;
  }
  for (const q of pts) q.w /= wsum; return pts;
}
function armRingPoints(n = 20) {
  const ring = robot.cam.ring, m = ring.matrixWorld, R = ring.geometry.parameters.radius, nW = V3(0, 0, 1).transformDirection(m).toArray(), pts = [];
  for (let j = 0; j < n; j++) { const a = j / n * 2 * Math.PI, p = V3(R * Math.cos(a), R * Math.sin(a), 0).applyMatrix4(m); pts.push({ p: p.toArray(), n: nW, w: 1 / n }); }
  return pts;
}

// ---------------------------------------------------------------- G-buffer 與著色
// lights：[{ name, pts }]，全部取樣點串起來（vis 依序）
function gbuffer(G, cam, lights, u0, v0, w, h, step = 1, ss = 2) {
  const all = lights.flatMap(l => l.pts), n = w * h * ss * ss, L = all.length;
  const gb = { w, h, ss, L, lights, all, holeShade: G.holeShade ?? null, hit: new Uint8Array(n), p: new Float32Array(n * 3), nrm: new Float32Array(n * 3), view: new Float32Array(n * 3), cls: new Int16Array(n).fill(-1), z: new Float32Array(n), vis: new Uint8Array(n * L) };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let b = 0; b < ss; b++) for (let a = 0; a < ss; a++) {
    const k = ((j * w + i) * ss + b) * ss + a, u = u0 + (i + (a + .5) / ss) * step, v = v0 + (j + (b + .5) / ss) * step, d = cam.ray(u, v);
    const r = G.bvh.raycast(cam.o[0], cam.o[1], cam.o[2], d[0], d[1], d[2], 5000);
    if (!r) continue;
    let nn = triNormal(G, r.tri); if (nn[0] * d[0] + nn[1] * d[1] + nn[2] * d[2] > 0) nn = nn.map(x => -x);
    const p = [cam.o[0] + d[0] * r.t, cam.o[1] + d[1] * r.t, cam.o[2] + d[2] * r.t];
    gb.hit[k] = 1; gb.cls[k] = G.cls[r.owner]; gb.z[k] = r.t * (d[0] * cam.fwd[0] + d[1] * cam.fwd[1] + d[2] * cam.fwd[2]);
    gb.p.set(p, k * 3); gb.nrm.set(nn, k * 3); gb.view.set([-d[0], -d[1], -d[2]], k * 3);
    const ox = p[0] + nn[0] * .03, oy = p[1] + nn[1] * .03, oz = p[2] + nn[2] * .03;
    for (let q = 0; q < L; q++) {
      const lp = all[q].p, lx = lp[0] - ox, ly = lp[1] - oy, lz = lp[2] - oz, dist = Math.hypot(lx, ly, lz);
      if (nn[0] * lx + nn[1] * ly + nn[2] * lz <= 0) continue;
      if (!G.bvh.anyHit(ox, oy, oz, lx / dist, ly / dist, lz / dist, dist - 2)) gb.vis[k * L + q] = 1;
    }
  }
  return gb;
}
// 著色：groups＝要點亮的光源群組名稱；defect（可選）改交點的法向量與材質；回傳每個輸出像素的平均（超取樣）
function shade(gb, groups, defect = null) {
  const { w, h, ss, L, all } = gb, on = new Uint8Array(L);
  defect = defect ?? gb.holeShade;   // 螺絲缺件：隱藏螺絲後的幾何＋原處暗孔
  let off = 0; for (const l of gb.lights) { if (groups.includes(l.name)) on.fill(1, off, off + l.pts.length); off += l.pts.length; }
  const img = new Float32Array(w * h), mask = new Uint8Array(w * h);
  for (let px = 0; px < w * h; px++) {
    let sum = 0, inDef = 0;
    for (let s = 0; s < ss * ss; s++) {
      const k = px * ss * ss + s; if (!gb.hit[k]) { sum += .002; continue; }
      const p = [gb.p[k * 3], gb.p[k * 3 + 1], gb.p[k * 3 + 2]], V = [gb.view[k * 3], gb.view[k * 3 + 1], gb.view[k * 3 + 2]];
      let n = [gb.nrm[k * 3], gb.nrm[k * 3 + 1], gb.nrm[k * 3 + 2]], S = SURF[CLS[gb.cls[k]]], kd = S.kd, ks = S.ks, lobe = S.lobe;
      if (defect) { const m = defect.shade(p, n, S); if (m) { inDef++; if (m.n) n = m.n; if (m.kd != null) kd = m.kd; if (m.ks != null) ks = m.ks; if (m.lobe != null) lobe = m.lobe; } }
      let I = 0;
      for (let q = 0; q < L; q++) {
        if (!on[q] || !gb.vis[k * L + q]) continue;
        const Lp = all[q], lx = Lp.p[0] - p[0], ly = Lp.p[1] - p[1], lz = Lp.p[2] - p[2], dist = Math.hypot(lx, ly, lz), l = [lx / dist, ly / dist, lz / dist];
        const cl = n[0] * l[0] + n[1] * l[1] + n[2] * l[2]; if (cl <= 0) continue;
        const ce = -(Lp.n[0] * l[0] + Lp.n[1] * l[1] + Lp.n[2] * l[2]); if (ce <= 0) continue;
        const r = [2 * cl * n[0] - l[0], 2 * cl * n[1] - l[1], 2 * cl * n[2] - l[2]], ang = Math.acos(Math.min(1, Math.max(-1, r[0] * V[0] + r[1] * V[1] + r[2] * V[2]))) * 180 / Math.PI;
        I += Lp.w * ce * 1e5 / (dist * dist) * (kd * cl + ks * Math.exp(-.5 * (ang / lobe) ** 2));
      }
      sum += I;
    }
    img[px] = sum / (ss * ss); mask[px] = inDef * 2 >= ss * ss ? 1 : 0;
  }
  return { img, mask };
}
const centerClass = gb => { const c = ((Math.floor(gb.h / 2) * gb.w + Math.floor(gb.w / 2)) * gb.ss) * gb.ss; return gb.cls[c]; };
const classMap = gb => Int16Array.from({ length: gb.w * gb.h }, (_, px) => gb.cls[px * gb.ss * gb.ss]);

// ---------------------------------------------------------------- 瑕疵（世界座標的面上點 c、法向量 nf、切線 a、b）
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subv = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addv = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const nz = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const crossv = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function frameAt(c, nf, hint = [1, 0, 0]) { let a = subv(hint, nf.map(x => x * dot(hint, nf))); if (Math.hypot(...a) < 1e-3) a = subv([0, 0, 1], nf.map(x => x * nf[2])); a = nz(a); return { c, nf, a, b: crossv(nf, a) }; }
const local = (F, p) => { const q = subv(p, F.c); return Math.abs(dot(q, F.nf)) > 1.5 ? null : [dot(q, F.a), dot(q, F.b)]; };
const COLORS = { 白: .8, 灰: .3, 黑: .03 };
const DEFECTS = {
  // 異物：圓頂（法向量往外傾到 60°）＋顏色
  particle: (F, size, color) => ({ kind: '異物', size, color, label: `異物 ${size} mm（${color}）`, shade(p, n) { const q = local(F, p); if (!q) return null; const r = Math.hypot(...q), R = size / 2; if (r > R) return null; const s = Math.tan(Math.asin(Math.min(.866, r / R))); const dir = r > 1e-6 ? addv(F.a.map(v => v * q[0] / r), F.b, q[1] / r) : [0, 0, 0]; return { n: nz(addv(F.nf, dir, s)), kd: COLORS[color], ks: .03, lobe: 25 }; } }),
  // 刮傷：V 溝（兩側往溝心傾 30°）＋輕微白化（反射率 ×1.5）
  scratch: (F, width, len = 5) => ({ kind: '刮傷', size: width, label: `刮傷 寬 ${width} × 長 ${len} mm`, shade(p, n, S) { const q = local(F, p); if (!q || Math.abs(q[0]) > len / 2 || Math.abs(q[1]) > width / 2) return null; return { n: nz(addv(F.nf, F.b, -Math.sign(q[1] || 1) * .58)), kd: S.kd * 1.5 }; } }),
  // 凹痕：Ø3 mm 拋物面，深 h（斜率 atan(2hr/R²)）
  dent: (F, depth, D = 3) => ({ kind: '凹痕', size: D, depth, label: `凹痕 Ø${D} 深 ${depth} mm`, shade(p) { const q = local(F, p); if (!q) return null; const r = Math.hypot(...q), R = D / 2; if (r > R) return null; const s = 2 * depth * r / (R * R), dir = r > 1e-6 ? addv(F.a.map(v => v * q[0] / r), F.b, q[1] / r) : [0, 0, 0]; return { n: nz(addv(F.nf, dir, -s)) }; } }),
  // 髒污：Ø3 mm 淺色薄膜（反射率 ×1.6、光澤減半）
  dirt: (F, D = 3) => ({ kind: '髒污', size: D, label: `髒污 Ø${D} mm（淺色膜）`, shade(p, n, S) { const q = local(F, p); if (!q || Math.hypot(...q) > D / 2) return null; return { kd: S.kd * 1.6, ks: S.ks * .5 }; } }),
  // 油污／指紋：Ø6 mm 光澤增加（ks ×3、瓣寬減半）
  oil: (F, D = 6) => ({ kind: '油污', size: D, label: `油污指紋 Ø${D} mm`, shade(p, n, S) { const q = local(F, p); if (!q || Math.hypot(...q) > D / 2) return null; return { ks: S.ks * 3, lobe: S.lobe * .5, kd: S.kd * 1.05 }; } }),
  // 螺絲缺件：螺絲孔（暗，Ø3 mm）
  hole: (F, D) => ({ kind: '螺絲缺件', size: D, label: `螺絲缺件（孔 Ø${D} mm）`, shade(p) { const q = local(F, p); if (!q || Math.hypot(...q) > D / 2) return null; return { kd: .01, ks: .005, n: F.nf }; } }),
};

// ---------------------------------------------------------------- 影像處理：模糊、雜訊、量測
function gauss(img, w, h, sig) {
  if (sig < .3) return Float32Array.from(img);
  const R = Math.ceil(sig * 2.5), k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-.5 * ((i - R) / sig) ** 2)), ks = k.reduce((a, b) => a + b, 0);
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let s = 0; for (let q = -R; q <= R; q++) s += img[j * w + Math.min(w - 1, Math.max(0, i + q))] * k[q + R]; tmp[j * w + i] = s / ks; }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let s = 0; for (let q = -R; q <= R; q++) s += tmp[Math.min(h - 1, Math.max(0, j + q)) * w + i] * k[q + R]; out[j * w + i] = s / ks; }
  return out;
}
let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
const noise = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
const finish = (img, gain, sig, w, h) => gauss(img, w, h, sig).map(v => Math.max(0, Math.min(1, v * gain + NOISE * noise())));
const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
// 量測：A／A0 有無瑕疵（已模糊、曝光、雜訊）；DA／DB 無雜訊版；same＝與瑕疵中心同材質的像素
function measure({ A, A0, DA, DB, same, w, h, sizePx, scale }) {
  const bgR = Math.max(3, scale), wS = gauss(same, w, h, bgR), bg = gauss(A0.map((v, k) => v * same[k]), w, h, bgR).map((v, k) => v / Math.max(1e-6, wS[k]));
  const sg = [], hp = []; let dark = 0;
  for (let k = 0; k < w * h; k++) {
    const df = DA[k] - DB[k];
    if (Math.abs(df) > .02) { sg.push(Math.abs(df)); dark += df < 0; } else if (Math.abs(df) < .005 && same[k] && wS[k] > .5) hp.push(A0[k] - bg[k]);
  }
  const sd = Math.sqrt(mean(hp.map(v => v * v))), dGL = mean(sg) * 255, cnr = sg.length ? mean(sg) / Math.max(sd, NOISE) : 0;
  const bgGL = mean(DB.filter((_, k) => same[k])) * 255;
  const verdict = dGL >= GL_OK && cnr >= 3 && sizePx >= 3 ? 'ok' : dGL >= GL_WARN && cnr >= 2 && sizePx >= 2 ? 'warn' : 'fail';
  return { dGL: Math.round(dGL), bgGL: Math.round(bgGL), cnr: r2(cnr), px: r2(sizePx), area: sg.length, polarity: dark > sg.length / 2 ? '暗' : '亮', verdict };
}
const VORDER = ['ok', 'warn', 'fail'], worse = (a, b) => VORDER[Math.max(VORDER.indexOf(a), VORDER.indexOf(b))], better = (a, b) => VORDER[Math.min(VORDER.indexOf(a), VORDER.indexOf(b))];

// 光度立體：四向光 4 張（同曝光）→ 每個像素最小平方解 ρn → 法向量傾角（相對面的名目法向量）
function psTilt(imgs, gb, lightNames) {
  const { w, h, ss, all } = gb, centers = lightNames.map(nm => { const l = gb.lights.find(x => x.name === nm); const c = [0, 0, 0]; for (const q of l.pts) for (let i = 0; i < 3; i++) c[i] += q.p[i] / l.pts.length; return c; });
  const tilt = new Float32Array(w * h), alb = new Float32Array(w * h);
  for (let px = 0; px < w * h; px++) {
    const k = px * ss * ss; if (!gb.hit[k]) continue;
    const p = [gb.p[k * 3], gb.p[k * 3 + 1], gb.p[k * 3 + 2]], n0 = [gb.nrm[k * 3], gb.nrm[k * 3 + 1], gb.nrm[k * 3 + 2]];
    const Ls = centers.map(c => nz(subv(c, p)));
    // 正規方程 (LᵀL) g = Lᵀ I
    const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bvec = [0, 0, 0];
    Ls.forEach((l, i) => { for (let r = 0; r < 3; r++) { bvec[r] += l[r] * imgs[i][px]; for (let c = 0; c < 3; c++) M[r][c] += l[r] * l[c]; } });
    const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    if (Math.abs(det) < 1e-9) continue;
    const inv = [
      [(M[1][1] * M[2][2] - M[1][2] * M[2][1]) / det, (M[0][2] * M[2][1] - M[0][1] * M[2][2]) / det, (M[0][1] * M[1][2] - M[0][2] * M[1][1]) / det],
      [(M[1][2] * M[2][0] - M[1][0] * M[2][2]) / det, (M[0][0] * M[2][2] - M[0][2] * M[2][0]) / det, (M[0][2] * M[1][0] - M[0][0] * M[1][2]) / det],
      [(M[1][0] * M[2][1] - M[1][1] * M[2][0]) / det, (M[0][1] * M[2][0] - M[0][0] * M[2][1]) / det, (M[0][0] * M[1][1] - M[0][1] * M[1][0]) / det]];
    const g = inv.map(r => r[0] * bvec[0] + r[1] * bvec[1] + r[2] * bvec[2]), rho = Math.hypot(...g);
    if (rho < 1e-6) continue;
    alb[px] = rho; tilt[px] = Math.acos(Math.min(1, Math.max(-1, dot(g, n0) / rho))) * 180 / Math.PI;
  }
  void all; return { tilt, alb };
}
function measurePs({ T, T0, same, w, h, sizePx, scale }) {
  const bgR = Math.max(3, scale), wS = gauss(same, w, h, bgR), bg = gauss(T0.map((v, k) => v * same[k]), w, h, bgR).map((v, k) => v / Math.max(1e-6, wS[k]));
  const sg = [], hp = [];
  for (let k = 0; k < w * h; k++) { const df = T[k] - T0[k]; if (Math.abs(df) > 1.5 && same[k]) sg.push(Math.abs(df)); else if (same[k] && wS[k] > .5) hp.push(T0[k] - bg[k]); }
  const sd = Math.sqrt(mean(hp.map(v => v * v))), dT = mean(sg), cnr = sg.length ? dT / Math.max(sd, .2) : 0;
  const verdict = dT >= 4 && cnr >= 3 && sizePx >= 3 && sg.length >= 4 ? 'ok' : dT >= 2 && cnr >= 2 && sizePx >= 2 && sg.length >= 2 ? 'warn' : 'fail';
  return { dTilt: r2(dT), noise: r2(sd), cnr: r2(cnr), area: sg.length, verdict };
}

// ---------------------------------------------------------------- PNG
function png(w, h, fn) {
  const px = Buffer.alloc(w * h * 4, 255);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = fn(i, j), k = (j * w + i) * 4; px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; }
  return encodePng({ width: w, height: h, data: px });
}
const VCOL = { ok: [33, 115, 70], warn: [220, 150, 0], fail: [200, 40, 40] };
function grayPng(file, img, w, h, { scale = 1, frame = null, boxes = [] } = {}) {
  const W = w * scale, H = h * scale;
  writeFileSync(join(OUT, file), png(W, H, (i, j) => {
    if (frame && (i < 3 || j < 3 || i >= W - 3 || j >= H - 3)) return frame;
    for (const [bx, by, bw, bh, col] of boxes) { const x0 = bx * scale, y0 = by * scale, x1 = (bx + bw) * scale, y1 = (by + bh) * scale; if (i >= x0 - 1 && i <= x1 + 1 && j >= y0 - 1 && j <= y1 + 1 && (i < x0 + 1 || i > x1 - 1 || j < y0 + 1 || j > y1 - 1)) return col; }
    const g = Math.round(Math.max(0, Math.min(1, img[Math.floor(j / scale) * w + Math.floor(i / scale)])) * 255); return [g, g, g];
  }));
  return file;
}
function tiltPng(file, T, w, h, scale, maxDeg = 15) {
  writeFileSync(join(OUT, file), png(w * scale, h * scale, (i, j) => { const t = Math.min(1, T[Math.floor(j / scale) * w + Math.floor(i / scale)] / maxDeg); return [Math.round(255 * t), Math.round(255 * (1 - Math.abs(t - .5) * 2) * .8), Math.round(255 * (1 - t))]; }));
  return file;
}

// ---------------------------------------------------------------- 模糊（繞射＋拜耳）與 L1 計算
// 繞射艾瑞斑 FWHM ≈ 1.03 λN（像方）；彩色相機去馬賽克約再加 1 px FWHM；兩者平方和 → 高斯 σ
const blurSigma = (spec, N) => Math.hypot(1.03 * LAMBDA * N / spec.px, 1.0) / 2.355;
const CAMS = {
  gate: { spec: GATE_CAM, fNumber: 5.6, part: 'IDS 20MP 彩色（IMX183）＋16 mm 鏡頭', wd: GATE_CAM.wd },
  arm: { spec: ARM_CAM, fNumber: 8, part: 'IDS GV-5890FA-C-HQ（IMX226，彩色）＋12 mm 鏡頭', wd: ARM_WD },
};
function l1(c, defect) {
  const s = c.spec;
  return evaluate({ camera: { pixel: s.px * 1000, hPx: s.res[0], vPx: s.res[1], color: '彩色', bayer: true }, lens: { focal: s.focal, fNumber: c.fNumber }, scene: { wd: c.wd, defect, pxPerDefect: 3, cocPx: 2, speed: 0, exposureUs: 100 } });
}

// ---------------------------------------------------------------- 一個情境：相機＋光源＋受檢面，跑全視野與各瑕疵
const result = { note: '幾何光學近似（射線渲染＋鏡面瓣，無多次反射）；黑色件反射率為估計值，試拍時用實品校正', glOk: GL_OK, glWarn: GL_WARN, noise: NOISE, surfaces: SURF, cameras: {}, scenarios: [] };
for (const [k, c] of Object.entries(CAMS)) {
  const ev = l1(c, .1), d = ev.derived;
  result.cameras[k] = { part: c.part, fNumber: c.fNumber, wd: c.wd, res: c.spec.res, pixelUm: c.spec.px * 1000, fov: d.fov?.map(r2), mmpx: d.mmPerPx ? +d.mmPerPx.toFixed(4) : null, dof: d.dof ? r2(d.dof) : null, blurPxFWHM: r2(blurSigma(c.spec, c.fNumber) * 2.355),
    l1: ev.results.map(r => ({ key: r.key, label: r.label, value: r.value, unit: r.unit, status: r.status, note: r.note })) };
}
const FULL_W = 560;
function fullView(name, G, cam, lights, groups, sets, ss = 1) {
  const w = FULL_W, h = Math.round(FULL_W * cam.H / cam.W), step = cam.W / w;
  const gb = gbuffer(G, cam, lights, 0, 0, w, h, step, ss), cm = classMap(gb), out = {};
  for (const [label, gs] of Object.entries(sets)) out[label] = shade(gb, gs).img;
  void groups; return { gb, w, h, step, cm, imgs: out };
}
// 曝光：受檢材質在全視野的第 99 百分位 → 0.85
function gainOf(img, cm, clsIds) {
  const v = [...img].filter((_, k) => clsIds.includes(cm[k])).sort((a, b) => a - b);
  return .85 / Math.max(1e-9, v[Math.floor(v.length * .99)] || 1e-9);
}
const saturated = (img, gain, cm, ids) => { let s = 0, n = 0; for (let k = 0; k < img.length; k++) if (ids.includes(cm[k])) { n++; if (img[k] * gain >= 1) s++; } return n ? r2(100 * s / n) : 0; };

// 在影像座標 (u, v) 找面上的點（給瑕疵位置）
function surfaceAt(G, cam, u, v) {
  const d = cam.ray(u, v), r = G.bvh.raycast(cam.o[0], cam.o[1], cam.o[2], d[0], d[1], d[2], 5000); if (!r) return null;
  let nn = triNormal(G, r.tri); if (dot(nn, d) > 0) nn = nn.map(x => -x);
  return { p: [cam.o[0] + d[0] * r.t, cam.o[1] + d[1] * r.t, cam.o[2] + d[2] * r.t], n: nn, cls: CLS[G.cls[r.owner]], z: r.t * dot(d, cam.fwd), owner: r.owner };
}

// 單一瑕疵的特寫：bases＝[{ label, groups }]（各打光），回傳各打光的量測與特寫圖
const gbCache = new Map();
function cachedGb(G, cam, lights, u0, v0, N, ss) {
  const key = [G.id, cam.o.map(v => v.toFixed(3)), u0.toFixed(2), v0.toFixed(2), N, ss].join('|');
  if (!gbCache.has(key)) { if (gbCache.size > 6) gbCache.delete(gbCache.keys().next().value); gbCache.set(key, gbuffer(G, cam, lights, u0, v0, N, N, 1, ss)); }
  return gbCache.get(key);
}
function cropDefect({ sc, G, cam, lights, F, defect, bases, gains, sig, ps, id, sizeMm, G2 = null, F2 = null, sameIds = null, surface = null }) {
  const pr = cam.project(F.c), mm = cam.mmpx(pr.z), N = Math.max(40, Math.min(150, Math.ceil(sizeMm / mm * 3.2))), ss = N > 100 ? 1 : 2;
  const u0 = pr.u - N / 2, v0 = pr.v - N / 2;
  const gb0 = cachedGb(G, cam, lights, u0, v0, N, ss), gb1 = G2 ? cachedGb(G2, cam, lights, u0, v0, N, ss) : gb0;
  const cm = classMap(gb0), c0 = centerClass(gb0), ref = sameIds ?? [c0], same = Float32Array.from(cm, v => ref.includes(v) ? 1 : 0);
  const sizePx = defect.size / mm;   // 刮傷取寬、凹痕與孔取直徑、螺絲浮高取螺絲頭直徑（判定看陰影與亮環）
  const rows = {}, imgs = {};
  for (const b of bases) {
    const R0 = shade(gb0, b.groups), R1 = G2 ? shade(gb1, b.groups) : shade(gb0, b.groups, defect);
    const g = gains[b.label], DA = gauss(R1.img, N, N, sig).map(v => Math.min(1, v * g)), DB = gauss(R0.img, N, N, sig).map(v => Math.min(1, v * g));
    const A = finish(R1.img, g, sig, N, N), A0 = finish(R0.img, g, sig, N, N);
    rows[b.label] = measure({ A, A0, DA, DB, same, w: N, h: N, sizePx, scale: Math.max(3, defect.size / mm) });
    imgs[b.label] = A;
  }
  let psRow = null;
  if (ps) {
    const fin = (gb, def) => ps.names.map(nm => finish(shade(gb, [nm], def).img, gains[ps.gainKey], sig, N, N));
    const I1 = G2 ? fin(gb1, null) : fin(gb0, defect), I0 = fin(gb0, null);
    const T = psTilt(I1, gb1, ps.names).tilt, T0 = psTilt(I0, gb0, ps.names).tilt;
    psRow = measurePs({ T, T0, same, w: N, h: N, sizePx, scale: Math.max(3, defect.size / mm) });
    tiltPng(`crops/${id}-ps.png`, T, N, N, Math.max(1, Math.floor(240 / N)));
    // 四向光中最好的一張（單張 ΔGL 最大）
    let best = null;
    ps.names.forEach((nm, i) => {
      const DA = gauss(shade(gb1, [nm], G2 ? null : defect).img, N, N, sig).map(v => Math.min(1, v * gains[ps.gainKey])), DB = gauss(shade(gb0, [nm]).img, N, N, sig).map(v => Math.min(1, v * gains[ps.gainKey]));
      const m = measure({ A: I1[i], A0: I0[i], DA, DB, same, w: N, h: N, sizePx, scale: Math.max(3, defect.size / mm) });
      if (!best || VORDER.indexOf(m.verdict) < VORDER.indexOf(best.verdict) || (m.verdict === best.verdict && m.cnr > best.cnr)) best = { ...m, light: nm };
    });
    rows['四向光單張（最佳）'] = best;
  }
  const scale = Math.max(1, Math.floor(240 / N));
  const verdicts = [...Object.values(rows).map(r => r.verdict), ...(psRow ? [psRow.verdict] : [])], best = verdicts.reduce(better, 'fail');
  const files = {};
  for (const [lb, A] of Object.entries(imgs)) files[lb] = grayPng(`crops/${id}-${bases.findIndex(b => b.label === lb)}.png`, A, N, N, { scale, frame: VCOL[rows[lb].verdict] });
  void sc; void F2;
  return { id, defect: defect.label, kind: defect.kind, size: defect.size, depth: defect.depth, color: defect.color, surface: surface ?? SURF[CLS[c0]]?.label, mmpx: +mm.toFixed(4), cropPx: N, rows, ps: psRow, best, files };
}

// ================================================================ 情境 1：取像門頂視／底視
function gateTime(mode) { const s = tl.tracks.gate.steps.find(x => x.end.mode === mode); return s.start + s.dur / 2; }
const tGate = gateTime('diffuse');
P.apply(tGate);
const G_gate = buildGeometry(trays.C, [cell.handler.fork]);
const gate = cell.gate, sig = { gate: blurSigma(GATE_CAM, CAMS.gate.fNumber), arm: blurSigma(ARM_CAM, CAMS.arm.fNumber) };
const lightsFor = dir => {
  const L = [{ name: '擴散環光', pts: ringPanelPoints(dir === 'top' ? gate.diffuser : gate.diffuserB, dir === 'top' ? gate.diffuse.r0 : 160, dir === 'top' ? gate.diffuse.r1 : 300) }];
  for (const b of gate.bars.filter(b => b.root.userData.dir === dir)) L.push({ name: `條光 ${b.root.userData.side}`, pts: barPoints(b) });
  return L;
};
const PS_NAMES = ['條光 +x', '條光 −x', '條光 +z', '條光 −z'];
const progress = (...a) => console.error('[optics]', ...a);

function runGate(dir, { focal = null, tag = '', sizes = null } = {}) {
  let cam3 = dir === 'top' ? gate.top.camera : gate.bottom.camera;
  if (focal) { cam3 = cam3.clone(); cam3.fov = 2 * Math.atan(GATE_CAM.sensor[1] / 2 / focal) * 180 / Math.PI; cam3.updateProjectionMatrix(); cam3.matrixAutoUpdate = false; cam3.matrix.copy((dir === "top" ? gate.top.camera : gate.bottom.camera).matrixWorld); }
  const cam = camModel(cam3, GATE_CAM), lights = lightsFor(dir);
  const target = dir === 'top' ? ['lid'] : ['case'], targetIds = target.map(t => CLS_ID[t]);
  progress(`gate ${dir}: 全視野`);
  const fv = fullView(dir, G_gate, cam, lights, null, { 擴散光: ['擴散環光'], ...Object.fromEntries(PS_NAMES.map(n => [n, [n]])) });
  const gains = { 擴散光: gainOf(fv.imgs['擴散光'], fv.cm, targetIds) };
  // 四向光共用一個曝光（光度立體需要同一曝光）：取四張的最大值
  gains['四向光'] = Math.min(...PS_NAMES.map(n => gainOf(fv.imgs[n], fv.cm, targetIds)));
  for (const n of PS_NAMES) gains[n] = gains['四向光'];
  const name = (dir === 'top' ? '取像門頂視' : '取像門底視') + (focal ? `（${focal} mm 鏡頭試算）` : '');
  const sc = { id: `gate-${dir}${tag}`, name, focal: focal ?? GATE_CAM.focal, mmpxCenter: null, camera: 'gate', target: target.map(t => SURF[t].label), light: '擴散環光＋四向低角度條光（光度立體）', gains: Object.fromEntries(Object.entries(gains).map(([k, v]) => [k, r2(v)])), defects: [], images: {} };
  // 全視野圖
  const fsig = sig.gate / fv.step;
  sc.images.diffuse = grayPng(`gate-${dir}${tag}-diffuse.png`, finish(fv.imgs['擴散光'], gains['擴散光'], fsig, fv.w, fv.h), fv.w, fv.h);
  sc.images.ps = PS_NAMES.map((n, i) => grayPng(`gate-${dir}${tag}-ps${i}.png`, finish(fv.imgs[n], gains['四向光'], fsig, fv.w, fv.h), fv.w, fv.h));
  const psFull = psTilt(PS_NAMES.map(n => fv.imgs[n].map(v => v * gains['四向光'])), fv.gb, PS_NAMES);
  // 全視野的傾角圖：扣掉大尺度漸層（近距條光的方向誤差，演算法以背景平坦化處理），只顯示局部傾角 ±5°（藍＝負、紅＝正），沒打到產品的地方灰色
  {
    const onNb = Float32Array.from(fv.cm, c => c >= 0 && c <= CLS_ID.gold ? 1 : 0), wN = gauss(onNb, fv.w, fv.h, 6), bgT = gauss(psFull.tilt.map((v, k) => v * onNb[k]), fv.w, fv.h, 6).map((v, k) => v / Math.max(1e-6, wN[k]));
    const hp = psFull.tilt.map((v, k) => onNb[k] ? v - bgT[k] : NaN);
    writeFileSync(join(OUT, `gate-${dir}${tag}-tilt.png`), png(fv.w, fv.h, (i, j) => { const v = hp[j * fv.w + i]; if (Number.isNaN(v)) return [200, 200, 200]; const t = Math.max(-1, Math.min(1, v / 5)); return t >= 0 ? [255, Math.round(255 * (1 - t)), Math.round(255 * (1 - t))] : [Math.round(255 * (1 + t)), Math.round(255 * (1 + t)), 255]; }));
    sc.images.tilt = `gate-${dir}${tag}-tilt.png`;
  }
  sc.saturationPct = { 擴散光: saturated(fv.imgs['擴散光'], gains['擴散光'], fv.cm, [CLS_ID.metal, CLS_ID.gold]), note: '金屬件（螺絲、端子）過曝比例；受檢材質曝光到 85%' };
  // 受檢面可見比例（被托盤、支撐架、叉擋住的比例；底視才有意義）
  // 受檢面（機身投影範圍內）看得到的比例：在機身頂面／底面取 40 × 40 點，射線先打到托盤、支撐架、叉齒就算看不到
  {
    const nb = trays.C.nb.root, y = dir === 'top' ? 36 : -1, n = 40; let seen = 0;
    const blocked = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = -NB.W / 2 + 4 + (i + .5) / n * (NB.W - 8), z = -NB.D / 2 + 4 + (j + .5) / n * (NB.D - 8);
      const w = nb.localToWorld(new THREE.Vector3(x, y, z)).toArray(), pr = cam.project(w), s = surfaceAt(G_gate, cam, pr.u, pr.v);
      if (s && isUnder(G_gate.meshes[s.owner], nb)) seen++; else blocked.push([r2(x), r2(z), s ? G_gate.meshes[s.owner].name || CLS[G_gate.cls[s.owner]] : '—']);
    }
    sc.visibleFraction = r2(seen / (n * n));
    const by = {}; for (const b of blocked) by[b[2]] = (by[b[2]] || 0) + 1;
    sc.blockedBy = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, r2(v / (n * n))]));
  }
  // 瑕疵位置：受檢材質上、離影像中心約 (0.12, 0.10) 視野的點
  const spot = (fx, fy) => { for (let t = 0; t < 40; t++) { const s = surfaceAt(G_gate, cam, cam.W * (.5 + fx + t * .01), cam.H * (.5 + fy)); if (s && target.includes(s.cls)) return s; } return null; };
  const s0 = spot(.12, .10); if (!s0) throw new Error(`gate ${dir}: 找不到受檢面`);
  const F = frameAt(s0.p, s0.n);
  const bases = [{ label: '擴散光', groups: ['擴散環光'] }];
  const ps = { names: PS_NAMES, gainKey: '四向光' };
  let n = 0;
  sc.mmpxCenter = +cam.mmpx(s0.z).toFixed(4);
  const run = (defect, extra = {}) => { const id = `gate-${dir}${tag}-${String(++n).padStart(2, '0')}`; progress(id, defect.label); sc.defects.push(cropDefect({ sc, G: G_gate, cam, lights, F, defect, bases, gains, sig: sig.gate, ps, id, sizeMm: Math.max(defect.size, 1.2), ...extra })); };
  for (const size of sizes ?? [.1, .2, .3, .5, 1]) for (const color of ['白', '灰', '黑']) run(DEFECTS.particle(F, size, color));
  for (const w of [.1, .2]) run(DEFECTS.scratch(F, w));
  if (focal) return sc;   // 鏡頭試算只比異物與刮傷
  for (const dpt of [.2, .4, .6]) run(DEFECTS.dent(F, dpt));
  run(DEFECTS.dirt(F)); run(DEFECTS.oil(F));
  // 螺絲浮高／缺件：受檢面上最靠近影像中心的螺絲（金屬、直徑 < 5 mm 的圓柱），浮高時往外移、缺件時隱藏並在原處放暗孔
  const screws = [];
  trays.C.nb.root.traverse(o => { if (o.isMesh && o.material?.color?.getHexString() === '8b9294' && o.geometry.type === 'CylinderGeometry' && o.geometry.parameters.radiusTop < 2.5 && o.geometry.parameters.height < 1) screws.push(o); });
  const outward = dir === 'top' ? 1 : -1;
  // 機身座標的高度判斷朝向：頂面螺絲 y ≈ 36、底面 y ≈ −1～−2（notebook root 原點在腳墊底上 3.25 mm）
  const facing = screws.filter(o => { const y = trays.C.nb.root.worldToLocal(o.getWorldPosition(new THREE.Vector3())).y; return dir === 'top' ? y > 30 : y < 2; });
  // 螺絲頭（含十字槽小網格）：射線打到螺絲頭半徑內、離頭面 1 mm 內就算看得到
  const headParts = o => { const c = o.getWorldPosition(new THREE.Vector3()), r = o.geometry.parameters.radiusTop, out = [o]; trays.C.nb.root.traverse(m => { if (m === o || !m.isMesh) return; const b = new THREE.Box3().setFromObject(m), mc = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()); if (Math.max(sz.x, sz.y, sz.z) < 2 * r + .2 && Math.hypot(mc.x - c.x, mc.z - c.z) < r && Math.abs(mc.y - c.y) < 1) out.push(m); }); return out; };
  const visible = facing.map(o => { const p = o.getWorldPosition(new THREE.Vector3()), pr = cam.project(p.toArray()), s = surfaceAt(G_gate, cam, pr.u, pr.v), r = o.geometry.parameters.radiusTop; return { o, p, d: Math.hypot(pr.u / cam.W - .5, pr.v / cam.H - .5), ok: s && Math.hypot(s.p[0] - p.x, s.p[2] - p.z) < r && Math.abs(s.p[1] - p.y) < 1 }; }).filter(x => x.ok).sort((a, b) => a.d - b.d);
  sc.screws = { onFace: facing.length, visible: visible.length, note: visible.length ? '' : '受檢面沒有看得到的螺絲' };
  if (visible.length) {
    const sw = visible[0].o, parts = headParts(sw), p0 = parts.map(m => m.position.clone()), D = sw.geometry.parameters.radiusTop * 2;
    sc.screws.at = trays.C.nb.root.worldToLocal(visible[0].p.clone()).toArray().map(r2);
    // 螺絲頭頂面中心
    const pTop = visible[0].p.clone(); pTop.y += outward * sw.geometry.parameters.height / 2;
    const Fs = frameAt(pTop.toArray(), [0, outward, 0]);
    for (const h of [.2, .4, .6]) {
      parts.forEach((m, i) => { m.position.copy(p0[i]); m.position.y += h * outward / (m.parent.matrixWorld.elements[5] || 1); });
      const G2 = buildGeometry(trays.C, [cell.handler.fork]);
      parts.forEach((m, i) => m.position.copy(p0[i]));
      const id = `gate-${dir}${tag}-${String(++n).padStart(2, '0')}`; progress(id, `螺絲浮高 ${h}`);
      sc.defects.push(cropDefect({ sc, G: G_gate, cam, lights, F: Fs, surface: '螺絲頭（金屬）與周圍', defect: { kind: '螺絲浮高', size: D, depth: h, label: `螺絲浮高 ${h} mm（Ø${D.toFixed(1)}）` }, bases, gains, sig: sig.gate, ps, id, sizeMm: D * 2.2, G2, sameIds: targetIds }));
    }
    parts.forEach(m => { m.visible = false; });
    const G3 = buildGeometry(trays.C, [cell.handler.fork]);
    parts.forEach(m => { m.visible = true; });
    const Fh = frameAt(addv(pTop.toArray(), [0, -outward * sw.geometry.parameters.height, 0]), [0, outward, 0]);
    const hole = DEFECTS.hole(Fh, D);
    // 缺件：隱藏螺絲的幾何＋原處暗孔（同一個 G-buffer 著色）
    const id = `gate-${dir}${tag}-${String(++n).padStart(2, '0')}`; progress(id, '螺絲缺件');
    sc.defects.push(cropDefect({ sc, G: G_gate, cam, lights, F: Fh, surface: '螺絲孔與周圍', defect: { ...hole, shade: null }, bases, gains, sig: sig.gate, ps, id, sizeMm: D * 2.2, G2: holeGeometry(G3, hole), sameIds: targetIds }));
  }
  // 全視野上標出瑕疵位置
  const pr = cam.project(F.c), bx = pr.u / fv.step, by = pr.v / fv.step;
  sc.images.marked = grayPng(`gate-${dir}${tag}-diffuse-marked.png`, finish(fv.imgs['擴散光'], gains['擴散光'], fsig, fv.w, fv.h), fv.w, fv.h, { boxes: [[bx - 10, by - 10, 20, 20, [237, 125, 49]]] });
  sc.defectAt = { u: r2(pr.u), v: r2(pr.v), surface: SURF[s0.cls].label };
  return sc;
}
// 缺件：用隱藏螺絲後的幾何，著色時在孔的位置換成暗孔材質
function holeGeometry(G3, hole) { return { ...G3, id: G3.id + 'h', holeShade: hole }; }

// ================================================================ 情境 2：手臂近拍（轉台上的托盤 B）
function runArm(shotName, defectsFn, label, prefer) {
  const s = tl.tracks.robot.steps.find(x => x.end.flash && x.end.to.name === shotName); if (!s) throw new Error('找不到取像：' + shotName);
  P.apply(s.start + SHOT / 2);
  const G = buildGeometry(trays.B, [cell.nest.rot]), cam = camModel(robot.inspectionCam, ARM_CAM), lights = [{ name: '環形光', pts: armRingPoints() }];
  const center = surfaceAt(G, cam, cam.W / 2, cam.H / 2), ids = [CLS_ID[center.cls]];
  progress(`arm ${shotName}: 全視野（中心 ${center.cls}）`);
  const fv = fullView(shotName, G, cam, lights, null, { 環形光: ['環形光'] });
  // 曝光：受檢材質（prefer；連接器取像以黑色絕緣座為準，金屬會過曝）
  const expo = prefer.map(c => CLS_ID[c]); void ids;
  const gains = { 環形光: gainOf(fv.imgs['環形光'], fv.cm, expo) };
  const id0 = `arm-${label}`;
  const sc = { id: id0, name: shotName, camera: 'arm', pose: { target: s.end.to.target.toArray().map(r2), dir: s.end.to.dir.toArray().map(r2) }, light: '環形光（鏡頭同軸附近，明場）', target: prefer.map(c => SURF[c].label).join('、'), centerSurface: SURF[center.cls].label, gains: { 環形光: r2(gains['環形光']) }, defects: [], images: {} };
  const fsig = sig.arm / fv.step;
  sc.images.full = grayPng(`${id0}.png`, finish(fv.imgs['環形光'], gains['環形光'], fsig, fv.w, fv.h), fv.w, fv.h);
  sc.saturationPct = { 環形光: saturated(fv.imgs['環形光'], gains['環形光'], fv.cm, [CLS_ID.metal, CLS_ID.gold]) };
  let n = 0;
  for (const { defect, at } of defectsFn(G, cam, center)) {
    const F = defect.F, id = `${id0}-${String(++n).padStart(2, '0')}`; progress(id, defect.label);
    sc.defects.push({ ...cropDefect({ sc, G, cam, lights, F, defect, bases: [{ label: '環形光', groups: ['環形光'] }], gains, sig: sig.arm, ps: null, id, sizeMm: Math.max(defect.size, .6) }), at });
  }
  return sc;
}
const withF = (F, d) => Object.assign(d, { F });
// prefer：瑕疵放在影像中心附近、屬於這些材質的點（由中心往外找）
function armDefects(kindList, prefer) {
  return (G, cam) => {
    let at = null;
    for (let r = 0; r < 60 && !at; r++) for (let k = 0; k < Math.max(1, r * 6) && !at; k++) {
      const a = k / Math.max(1, r * 6) * 2 * Math.PI, s = surfaceAt(G, cam, cam.W / 2 + Math.cos(a) * r * 20, cam.H / 2 + Math.sin(a) * r * 20);
      if (s && prefer.includes(s.cls) && Math.abs(dot(s.n, cam.fwd)) > .5) at = s;
    }
    if (!at) throw new Error('找不到受檢材質：' + prefer);
    const F = frameAt(at.p, at.n);
    return kindList.map(k => ({ defect: withF(F, k(F)), at: SURF[at.cls].label }));
  };
}

result.scenarios.push(runGate('top'));
result.scenarios.push(runGate('bottom'));
result.scenarios.push(runGate('top', { focal: 25, tag: '-25mm', sizes: [.1, .2, .3] }));
const P_ = (s, c) => F => DEFECTS.particle(F, s, c);
result.scenarios.push(runArm('後側 B 面 總覽 1／2', armDefects([P_(.1, '白'), P_(.1, '灰'), P_(.2, '灰'), P_(.2, '黑'), P_(.3, '黑'), P_(.5, '黑'), F => DEFECTS.scratch(F, .05), F => DEFECTS.scratch(F, .1), F => DEFECTS.dent(F, .2), F => DEFECTS.dent(F, .4), F => DEFECTS.dirt(F), F => DEFECTS.oil(F)], ['case', 'door']), 'b-overview', ['case', 'door']));
result.scenarios.push(runArm('D3 連接器正視', armDefects([P_(.1, '白'), P_(.1, '灰'), P_(.2, '灰'), P_(.2, '黑'), P_(.3, '黑'), P_(.5, '黑')], ['insul']), 'd3-straight', ['insul']));
result.scenarios.push(runArm('D3 連接器斜拍 +25°', armDefects([P_(.1, '灰'), P_(.2, '灰'), P_(.2, '黑'), P_(.3, '黑')], ['insul', 'gold']), 'd3-oblique', ['insul']));

// 摘要：每類瑕疵的最小可檢出尺寸（可檢出＝ok；需打樣＝warn）
const summary = [];
for (const sc of result.scenarios) {
  const groups = {};
  for (const d of sc.defects) { const key = d.kind + (d.color ? `（${d.color}）` : ''); (groups[key] ||= []).push(d); }
  for (const [key, list] of Object.entries(groups)) {
    const okMin = list.filter(d => d.best === 'ok').map(d => d.depth ?? d.size).sort((a, b) => a - b)[0] ?? null;
    const warnMin = list.filter(d => d.best !== 'fail').map(d => d.depth ?? d.size).sort((a, b) => a - b)[0] ?? null;
    summary.push({ scenario: sc.id, name: sc.name, defect: key, okMin, warnMin, tested: list.map(d => d.depth ?? d.size) });
  }
}
result.summary = summary;
writeFileSync(join(SITE, 'review', 'optics-sim.json'), JSON.stringify(result, null, 1) + '\n');
writeFileSync(join(OUT, 'optics-sim.json'), JSON.stringify(result, null, 1) + '\n');
console.log(JSON.stringify({ cameras: Object.fromEntries(Object.entries(result.cameras).map(([k, c]) => [k, { fov: c.fov, mmpx: c.mmpx, blurPxFWHM: c.blurPxFWHM }])), summary }, null, 1));
void L2;
