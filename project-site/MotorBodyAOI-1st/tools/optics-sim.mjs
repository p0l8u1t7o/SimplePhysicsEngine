// 光學模擬與瑕疵辨識評估（2026-12-01，使用者要求「加上光學模擬，評估影像瑕疵辨識可行性」）
//   每個拍攝姿態（7 個）用本體 STEP 網格做射線渲染（工件座標、第 0 張）：
//     - 相機：針孔模型，視野與工作距離同 optics-plan.js 的 derive；設計光圈與物方模糊 b 取 coverage.js 的設計值（景深內模糊 ≤ b）
//     - 光源：該支架的發光取樣點（lightPoints，同軸、鏡頭環形、條形、扇區條形），漫射＋鏡面瓣（加工鋁：kd 0.45、ks 0.45、瓣寬 8°），
//       每個發光點都算陰影（工件本身＋夾爪）
//     - 瑕疵：每個負責的面放門檻尺寸的砂孔（凹坑，直徑＝判定門檻：外側 0.8、杯內與孔內 1.5 mm）與刮傷（長＝門檻、寬 0.15 mm 的 V 溝），
//       位置取第 0 張看得到、最靠近影像中心的點
//   原解析度特寫（每像素＝相機 mm/px，邊長取缺陷長度的 3 倍；圖上縮放到同一格大小）加上模糊（繞射＋離焦，取該點的距離）、1% 雜訊後量：
//     灰階差 ΔGL = 缺陷造成的平均灰階變化 × 255（曝光：該面在視野裡的第 99 百分位＝85% 滿刻度，對應每張換亮度）；CNR = |缺陷 − 周圍| ÷ 周圍的標準差（含表面明暗起伏與雜訊）；缺陷佔的像素
//   判定：ΔGL ≥ 25 且 CNR ≥ 3 且直徑（刮傷取寬）≥ 3 px → 可辨識；ΔGL ≥ 12 且 CNR ≥ 2 且 ≥ 2 px → 需打樣確認；其餘 → 不足。
//   局部反光、刀紋亮帶、運動模糊 > 1 px、面深度超過設計景深，把可辨識降為需打樣。
//   另用 core/optics 的 L1 計算（evaluate）列景深、運動模糊（J6 等速 × 面半徑、頻閃 30 µs）、頻寬。
//   這是幾何光學近似（沒有多次反射、材質是單一參數），用來比較各面難易與找出風險；打樣用實品校正。
//   輸出：review/optics-sim.json（數值，進版控）；docs/optics-sim/sim-st3.png、sim-st4.png（模擬影像，只留本機；評估簡報會放）
//   每面一頁（評估簡報）：docs/optics-sim/faces/face-NN-body.png（本體圖，檢測面橘色）、-sim.png（該面的模擬成像）、
//     -hole.png／-scratch.png（原解析度特寫，框色＝判定）、clips/<姿態>.gif（拍攝動畫，tools/face-clips.mjs 產生），加上 docs/optics-sim/faces.json（相機、鏡頭、光源、拍攝方式）
//   算圖最花時間又不用亂數：每個姿態一個執行緒先算好，主執行緒再照原順序組合（雜訊的亂數順序不變，結果和單執行緒逐位元相同）
//   node core/tools/run.mjs MotorBodyAOI-1st tools/optics-sim.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { evaluate } from '@core/optics/optics.js';
import { encodePng } from '@core/tools/png.mjs';
import { bodyData, faceTriangles, FACES } from '../web/js/body.js';
import { derive, lightPoints, jawBoxes, SENSORS, LAMBDA } from '../web/js/optics-plan.js';
import { boxTriangles } from '@core/optics/raycast.js';
import { BODY_CAMERAS, SEGMENTS, RIGS, segmentTiming, CAMERA_PART } from '../web/js/body-optics.js';
import { brightnessPlan, strobeSequence } from '../web/js/brightness.js';
import { coverageReport } from '../web/js/coverage.js';

const SITE = fileURLToPath(new URL('..', import.meta.url));
const LIMIT = { 外側: .8, 杯內: 1.5, 孔內: 1.5 };                // 判定門檻（同 MotorBodyAOI-2nd 的定案）
const MAT = { kd: .45, ks: .45, lobe: 8 };                         // 加工鋁（霧面）
const GL_OK = 25, GL_WARN = 12;                                   // 灰階差門檻（8 位元）：≥ 25 可辨識、≥ 12 需打樣確認
const SCRATCH_W = .15, STROBE_US = 30, NOISE = .01, FULL_W = 400, CROP = 72;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const r2 = v => Math.round(v * 100) / 100;

// ---------------------------------------------------------------- 網格、平滑法向量、射線格點（最近交點）
const B = bodyData(), FT = faceTriangles();
const triFace = new Int16Array(B.nt).fill(-1); for (const [f, v] of Object.entries(FT)) for (const t of v.tris) triFace[t] = +f;   // 三角形 → 面號（雜訊只取同一面）
const vNor = new Float32Array(B.positions.length);                  // 頂點法向量（面積加權）
for (let t = 0; t < B.nt; t++) for (let k = 0; k < 3; k++) { const v = B.index[t * 3 + k] * 3; for (let i = 0; i < 3; i++) vNor[v + i] += B.nor[t * 3 + i] * B.area[t]; }
function grid(tri, nBody, cell = 2.5) {
  const n = tri.length / 9, min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], tri[i + k]); max[k] = Math.max(max[k], tri[i + k]); }
  for (let k = 0; k < 3; k++) { min[k] -= .01; max[k] += .01; }
  const dim = [0, 1, 2].map(k => Math.max(1, Math.ceil((max[k] - min[k]) / cell))), cellOf = (v, k) => Math.min(dim[k] - 1, Math.max(0, Math.floor((v - min[k]) / cell)));
  const lists = new Map();
  for (let t = 0; t < n; t++) {
    const o = t * 9, lo = [0, 1, 2].map(k => cellOf(Math.min(tri[o + k], tri[o + 3 + k], tri[o + 6 + k]), k)), hi = [0, 1, 2].map(k => cellOf(Math.max(tri[o + k], tri[o + 3 + k], tri[o + 6 + k]), k));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const key = (x * dim[1] + y) * dim[2] + z; let l = lists.get(key); if (!l) lists.set(key, l = []); l.push(t); }
  }
  const hit = { t: 0, u: 0, v: 0 };
  function hitTri(t, o, d, tMax) {
    const b = t * 9, e1x = tri[b + 3] - tri[b], e1y = tri[b + 4] - tri[b + 1], e1z = tri[b + 5] - tri[b + 2], e2x = tri[b + 6] - tri[b], e2y = tri[b + 7] - tri[b + 1], e2z = tri[b + 8] - tri[b + 2];
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return Infinity;
    const inv = 1 / det, sx = o[0] - tri[b], sy = o[1] - tri[b + 1], sz = o[2] - tri[b + 2], u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) return Infinity;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (v < 0 || u + v > 1) return Infinity;
    const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (tt > 1e-6 && tt < tMax) { hit.u = u; hit.v = v; return tt; }
    return Infinity;
  }
  // first：true＝回傳最近交點（{ t, tri, u, v }），false＝只問有沒有擋到
  function trace(o, d, len, first) {
    let t0 = 0, t1 = len;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-12) { if (o[k] < min[k] || o[k] > max[k]) return null; continue; }
      let a = (min[k] - o[k]) / d[k], b = (max[k] - o[k]) / d[k]; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return null;
    }
    const p = [0, 1, 2].map(k => o[k] + d[k] * t0), c = [0, 1, 2].map(k => cellOf(p[k], k)), step = d.map(v => v > 0 ? 1 : v < 0 ? -1 : 0);
    const tNext = [0, 1, 2].map(k => step[k] === 0 ? Infinity : (min[k] + (c[k] + (step[k] > 0 ? 1 : 0)) * cell - o[k]) / d[k]), tDelta = [0, 1, 2].map(k => step[k] === 0 ? Infinity : cell / Math.abs(d[k]));
    let best = null, bt = len;
    for (let guard = 0; guard < 20000; guard++) {
      const l = lists.get((c[0] * dim[1] + c[1]) * dim[2] + c[2]);
      if (l) for (const t of l) { const tt = hitTri(t, o, d, bt); if (tt < bt) { if (!first) return true; bt = tt; best = { t: tt, tri: t, u: hit.u, v: hit.v }; } }
      const k = tNext[0] < tNext[1] ? (tNext[0] < tNext[2] ? 0 : 2) : (tNext[1] < tNext[2] ? 1 : 2);
      if (best && best.t <= tNext[k]) return best;
      if (tNext[k] > t1) return best;
      c[k] += step[k]; if (c[k] < 0 || c[k] >= dim[k]) return best;
      tNext[k] += tDelta[k];
    }
    return best;
  }
  return { first: (o, d, len) => trace(o, d, len, true), blocked: (o, d, len) => !!trace(o, d, len, false), nBody };
}
const grids = {};
function bodySoup() {
  const soup = new Float32Array(B.nt * 9);
  for (let t = 0; t < B.nt; t++) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) soup[t * 9 + k * 3 + a] = B.positions[B.index[t * 3 + k] * 3 + a];
  return soup;
}
// 只有工件（每面一頁的本體圖用，不畫夾爪）
function bodyGrid() { return grids.body || (grids.body = (s => ({ ...grid(s, B.nt), tri: s }))(bodySoup())); }
function stationGrid(st) {
  if (grids[st]) return grids[st];
  const soup = bodySoup();
  const extra = jawBoxes(st).flatMap(b => boxTriangles(b.center, b.ax, b.ay, b.az)), all = new Float32Array(soup.length + extra.length);
  all.set(soup); all.set(extra, soup.length);
  return (grids[st] = { ...grid(all, B.nt), tri: all });
}
// 交點的法向量：工件用頂點法向量內插（和三角形法向量差 > 35° 的頂點用三角形法向量，保留稜線），夾爪用三角形法向量
function normalAt(G, h) {
  if (h.tri >= G.nBody) { const b = h.tri * 9, T = G.tri; return norm(cross([T[b + 3] - T[b], T[b + 4] - T[b + 1], T[b + 5] - T[b + 2]], [T[b + 6] - T[b], T[b + 7] - T[b + 1], T[b + 8] - T[b + 2]])); }
  const fn = [B.nor[h.tri * 3], B.nor[h.tri * 3 + 1], B.nor[h.tri * 3 + 2]], w = [1 - h.u - h.v, h.u, h.v], n = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const v = B.index[h.tri * 3 + k] * 3; let vn = norm([vNor[v], vNor[v + 1], vNor[v + 2]]); if (dot(vn, fn) < .82) vn = fn; for (let i = 0; i < 3; i++) n[i] += vn[i] * w[k]; }
  return norm(n);
}

// ---------------------------------------------------------------- 瑕疵：中心、面法向量、圓周切線；kind 砂孔（凹坑）／刮傷（V 溝，沿圓周）
function makeDefect(kind, face, t) {
  const c = [B.cen[t * 3], B.cen[t * 3 + 1], B.cen[t * 3 + 2]], n = [B.nor[t * 3], B.nor[t * 3 + 1], B.nor[t * 3 + 2]];
  let a = cross([0, 0, 1], c); if (Math.hypot(...a) < 1e-6) a = [1, 0, 0];
  a = norm(sub(a, n.map(x => x * dot(a, n)))); const b = cross(n, a);
  const size = LIMIT[FACES.find(f => f.no === face).zone];
  return { kind, face, tri: t, c, n, a, b, size };
}
// 點 p（在面上）是否在瑕疵內：回傳修改後的法向量與反照率倍率，或 null
function defectShade(defs, p, n) {
  for (const d of defs) {
    const q = sub(p, d.c); if (Math.abs(dot(q, d.n)) > 1) continue;
    const x = dot(q, d.a), y = dot(q, d.b);
    if (d.kind === '砂孔') {
      const r = Math.hypot(x, y), R = d.size / 2; if (r > R) continue;
      const s = 1.2 * r / R, dir = r > 1e-6 ? add(d.a.map(v => v * x / r), d.b, y / r) : [0, 0, 0];     // 凹坑：法向量往中心傾（坡度到 50°）
      return { n: norm(add(n, dir, -s)), albedo: .6 };
    }
    if (Math.abs(x) > d.size / 2 || Math.abs(y) > SCRATCH_W / 2) continue;
    return { n: norm(add(n, d.b, -Math.sign(y || 1) * .58)), albedo: .85 };                             // V 溝：兩側往溝心傾 30°
  }
  return null;
}

// ---------------------------------------------------------------- 渲染一個視野（物方網格：中心 (cx, cy)、每格 step mm、w × h）
function renderView(cam, dv, G, L, defs, cx, cy, step, w, h, ss = 1) {
  const img = new Float32Array(w * h), depth = new Float32Array(w * h), face = new Int16Array(w * h).fill(-1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let sum = 0, zs = 0;
    for (let a = 0; a < ss; a++) for (let b = 0; b < ss; b++) {
      const x = cx + ((i + (a + .5) / ss) - w / 2) * step, y = cy + (h / 2 - (j + (b + .5) / ss)) * step;
      const d = norm(add(add(dv.fwd.map(v => v * dv.wd), dv.right, x), dv.up, y)), hh = G.first(dv.pos, d, dv.wd * 3);
      if (!hh) { sum += .02; zs += dv.wd; continue; }
      const p = add(dv.pos, d, hh.t), body = hh.tri < G.nBody;
      if (a === 0 && b === 0) face[j * w + i] = body ? triFace[hh.tri] : -1;
      let n = normalAt(G, hh); if (dot(n, d) > 0) n = n.map(v => -v);
      let albedo = body ? 1 : .25;
      if (body && defs.length) { const s = defectShade(defs, p, n); if (s) { n = s.n; albedo = s.albedo; } }
      const V = d.map(v => -v), o = add(p, n, .03);
      let I = 0;
      for (const Lp of L.pts) {
        const ld = sub(Lp, p), dist = Math.hypot(...ld), l = ld.map(v => v / dist), cl = dot(n, l);
        if (cl <= 0 || G.blocked(o, l, dist - 1)) continue;
        const E = (dv.wd * dv.wd) / (dist * dist) / L.pts.length;
        const r = sub(n.map(v => v * 2 * cl), l), ang = Math.acos(Math.min(1, Math.max(-1, dot(r, V)))) * 180 / Math.PI;
        I += E * (MAT.kd * albedo * cl + MAT.ks * albedo * Math.exp(-.5 * (ang / (L.lobe ?? MAT.lobe)) ** 2));
      }
      sum += I; zs += dot(sub(p, dv.pos), dv.fwd);
    }
    img[j * w + i] = sum / (ss * ss); depth[j * w + i] = zs / (ss * ss);
  }
  return { img, depth, face, w, h };
}
// 執行緒：只跑自己那個姿態、依呼叫順序記下每張圖；主執行緒：依同樣的順序取用
const drawn = new Map(), mine = isMainThread ? null : workerData.cam, record = [];
function render(cam, ...a) {
  if (mine) { const r = renderView(cam, ...a); record.push(r); return r; }
  return drawn.get(cam.id).shift();
}
// 模糊（高斯，σ 像素）＋雜訊
function gauss(img, w, h, sig) {
  if (sig < .3) return Float32Array.from(img);
  const R = Math.ceil(sig * 2.5), k = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-.5 * ((i - R) / sig) ** 2)), ks = k.reduce((a, b) => a + b, 0);
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let s = 0; for (let q = -R; q <= R; q++) s += img[j * w + Math.min(w - 1, Math.max(0, i + q))] * k[q + R]; tmp[j * w + i] = s / ks; }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let s = 0; for (let q = -R; q <= R; q++) s += tmp[Math.min(h - 1, Math.max(0, j + q)) * w + i] * k[q + R]; out[j * w + i] = s / ks; }
  return out;
}
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };
const noise = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());

// ---------------------------------------------------------------- 每面一頁的圖（評估簡報用，2026-12-01 使用者要求每一面做一頁）
// PNG：fn(i, j) 回傳 [r, g, b]
function png(w, h, fn) {
  const px = Buffer.alloc(w * h * 4, 255);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = fn(i, j), k = (j * w + i) * 4; px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; }
  return encodePng({ width: w, height: h, data: px });
}
// 本體圖：從相機方向（第 0 張）正投影看整顆工件，檢測面塗橘色、外框加深；不畫夾爪
const VIEW = 480, HL = [237, 125, 49], BODY_GRAY = [206, 209, 214];
function bodyView(dv, faceNo) {
  const G = bodyGrid(), half = 74, step = 2 * half / VIEW, c0 = [0, 0, -33], key = norm(add(dv.up, dv.fwd, -1));
  const id = new Int16Array(VIEW * VIEW).fill(-2), sh = new Float32Array(VIEW * VIEW);
  for (let j = 0; j < VIEW; j++) for (let i = 0; i < VIEW; i++) {
    const x = (i + .5 - VIEW / 2) * step, y = (VIEW / 2 - j - .5) * step, o = add(add(add(c0, dv.right, x), dv.up, y), dv.fwd, -400), h = G.first(o, dv.fwd, 800);
    if (!h) continue;
    let n = normalAt(G, h); if (dot(n, dv.fwd) > 0) n = n.map(v => -v);
    const k = j * VIEW + i; id[k] = triFace[h.tri]; sh[k] = .3 + .5 * Math.max(0, -dot(n, dv.fwd)) + .25 * Math.max(0, dot(n, key));
  }
  return png(VIEW, VIEW, (i, j) => {
    const k = j * VIEW + i, me = id[k];
    if (me === -2) return [255, 255, 255];
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => { const x = i + a, y = j + b; return x < 0 || y < 0 || x >= VIEW || y >= VIEW ? -2 : id[y * VIEW + x]; });
    if (nb.some(v => v !== me && (v === faceNo || me === faceNo))) return [150, 60, 0];          // 檢測面的邊界
    if (nb.includes(-2)) return [90, 90, 90];                                                     // 外輪廓
    const c = me === faceNo ? HL : BODY_GRAY;
    return c.map(v => Math.round(Math.min(255, v * Math.min(1.15, sh[k]))));
  });
}
// 灰階影像（0～1）＋框（[x, y, 邊長, 顏色]）；scale 整數倍放大（最近點，保留像素感）
function grayPng(img, w, h, { scale = 1, boxes = [], frame = null } = {}) {
  const W = w * scale, H = h * scale;
  return png(W, H, (i, j) => {
    if (frame && (i < 3 || j < 3 || i >= W - 3 || j >= H - 3)) return frame;
    for (const [bx, by, bs, col] of boxes) { const x0 = bx * scale - bs / 2, y0 = by * scale - bs / 2; if (i >= x0 && i <= x0 + bs && j >= y0 && j <= y0 + bs && (i - x0 < 2 || x0 + bs - i < 2 || j - y0 < 2 || y0 + bs - j < 2)) return col; }
    const g = Math.round(Math.max(0, Math.min(1, img[Math.floor(j / scale) * w + Math.floor(i / scale)])) * 255); return [g, g, g];
  });
}
const VERDICT_COLOR = { ok: [33, 115, 70], warn: [220, 150, 0], fail: [200, 40, 40] }, VERDICT_TXT = { ok: '可辨識', warn: '需打樣', fail: '不足' };
// 拍攝方式的文字（姿態）：手臂把工件轉到哪個方向給相機看
const POSE = {
  'P3-1': '開口朝下、工件軸對準相機（軸向），從杯口正看杯底',
  'P3-2': '把工件傾 50°，從杯口斜看對側的杯內壁',
  'P3-3': '把工件傾 40°，從杯口斜看杯底凸台的 Ø28 孔壁',
  'P3-4': '把工件傾 45°，斜看凸緣外側與開口端面',
  'P4-1': '法蘭面朝下、工件軸對準相機（軸向），正看法蘭面與凸轂端面',
  'P4-2': '把工件傾 60°，從斜下方看 Ø80 止口外圓',
  'P4-3': '把工件傾 40°，從斜下方看 Ø22 軸孔內壁',
};
// 元件編號（同 BOM）：鏡頭依焦距、光源依支架
const LENS_PART = { 25: 'P-00336 ICL-OG2519-2U', 16: 'P-00337 ICL-OG1619-2U' };   // 1.2″（2026-12-10 採購定案）
const LIGHT_PARTS = { 'B3-1': '同軸光 OPT CO60（P-00347）', 'B3-2': '環形光 OPT RI9015（P-00348）＋條形光 OPT LI8332（P-00350）×2', 'B4-1': '條形光 OPT LI6132（P-00349）×2（扇區切向）＋×1（徑向，第二道影像）', 'B4-2': '環形光 OPT RI9015（P-00348）＋條形光 OPT LI8332（P-00350）' };
const FACE_PAGES = [];

// ---------------------------------------------------------------- 主流程
const cov = coverageReport({ cameras: BODY_CAMERAS }), camRep = Object.fromEntries(cov.cameras.map(c => [c.id, c]));
const result = { note: '幾何光學近似（射線渲染＋鏡面瓣），打樣時用實品校正', material: MAT, strobeUs: STROBE_US, scratchWidth: SCRATCH_W, limit: LIMIT, glOk: GL_OK, glWarn: GL_WARN, segments: [], faces: [] };
const figures = { 3: [], 4: [] };
if (isMainThread) await Promise.all(BODY_CAMERAS.map(cam => new Promise((ok, fail) => {
  const w = new Worker(new URL(import.meta.url), { workerData: { cam: cam.id } });
  w.once('message', r => { drawn.set(cam.id, r); }); w.once('error', fail); w.once('exit', () => drawn.has(cam.id) ? ok() : fail(new Error(`${cam.id} 算圖失敗`)));
})));
for (const cam of BODY_CAMERAS) {
  if (mine && cam.id !== mine) continue;
  const seg = SEGMENTS.find(s => s.id === cam.seg), rig = RIGS[cam.rig], rep = camRep[cam.id], dv = derive(cam), G = stationGrid(cam.station), tm = segmentTiming(seg);
  const S = SENSORS[cam.sensor], bObj = rep.bDesign, sigObj = bObj / 2.355;                       // 設計模糊 b 當作 FWHM
  const L = { pts: lightPoints(cam, dv), lobe: rig.light.kind === 'coaxial' ? 4 : MAT.lobe };
  // 瑕疵位置：每個面取第 0 張看得到、投影最靠近影像中心的三角形
  const fp = cov.cov.cameras[cam.id], seen = new Set(fp.tris.filter((t, i) => fp.masks[i] & 1));
  const proj = t => { const q = sub([B.cen[t * 3], B.cen[t * 3 + 1], B.cen[t * 3 + 2]], dv.pos), z = dot(q, dv.fwd); return [dot(q, dv.right) * dv.wd / z, dot(q, dv.up) * dv.wd / z, z]; };
  const spots = cam.faces.map(f => { let best = null, bd = Infinity; for (const t of FT[f].tris) { if (!seen.has(t)) continue; const [x, y] = proj(t), d = Math.hypot(x, y); if (d < bd) { bd = d; best = t; } } return { face: f, tri: best }; }).filter(s => s.tri != null);
  // 全視野影像（瑕疵：每面一個砂孔；第一個面另加一道刮傷，放在砂孔旁 3 mm）
  const W = FULL_W, Hh = Math.round(W * dv.fovH / dv.fovW), stepF = dv.fovW / W;
  const shown = spots.map(s => makeDefect('砂孔', s.face, s.tri));
  const full = render(cam, dv, G, L, shown, 0, 0, stepF, W, Hh, 1);
  // 特寫：原解析度（每像素＝dv.mmpx，在工作距離上；實際投影依距離）
  const faceRows = [];
  const crops = [];
  for (const s of spots) {
    const [x0, y0, z0] = proj(s.tri), f = FACES.find(x => x.no === s.face), pxScale = dv.mmpx * z0 / dv.wd;    // 該點的物方 mm/px（未含斜看）
    // 曝光：每張依 brightness.js 換亮度，所以用該面在全視野裡的第 99 百分位＝85% 滿刻度（該面太小時用整個視野）
    const fv = [...full.img].filter((v, k) => full.face[k] === s.face).sort((a, b) => a - b), all = [...full.img].sort((a, b) => a - b);
    const gain = .85 / Math.max(1e-6, fv.length >= 50 ? fv[Math.floor(fv.length * .99)] : all[Math.floor(all.length * .99)]);
    const rowOut = { seg: cam.seg, rig: cam.rig, face: s.face, name: f.name, zone: f.zone, limit: LIMIT[f.zone], defects: {} }, faceImg = {};
    for (const kind of ['砂孔', '刮傷']) {
      // 特寫邊長：缺陷長度的 2.2 倍（至少 72 px、最多 180 px），大的不做超取樣
      const d = makeDefect(kind, s.face, s.tri), N = Math.min(180, Math.max(CROP, Math.ceil(d.size / pxScale * 2.2))), ss = N > 110 ? 1 : 2;
      const C = render(cam, dv, G, L, [d], x0, y0, dv.mmpx, N, N, ss), C0 = render(cam, dv, G, L, [], x0, y0, dv.mmpx, N, N, ss);
      // 模糊：設計 b（繞射＋景深內離焦）；超出設計景深的距離再依比例加大
      const dz = Math.abs(z0 - dv.wd), defocus = dz > rep.dofDesign / 2 ? bObj * dz / (rep.dofDesign / 2) : bObj;
      const sig = Math.hypot(sigObj, defocus / 2.355 * (dz > rep.dofDesign / 2 ? 1 : 0)) / pxScale;
      const A = gauss(C.img, N, N, sig).map(v => Math.min(1, v * gain + NOISE * noise())), A0 = gauss(C0.img, N, N, sig).map(v => Math.min(1, v * gain + NOISE * noise()));
      // 訊號：缺陷區（有無瑕疵兩張差 > 2% 的像素）的平均灰階變化（取絕對值，V 溝兩側一亮一暗不互相抵消）
      // 雜訊：缺陷周圍（沒受影響、離中心 1.5 倍缺陷長度內）扣掉大尺度背景（σ＝缺陷長度）後的起伏，含表面明暗與感測器雜訊
      //   ——演算法會先做背景平坦化，所以周圍的大片明暗變化不算雜訊
      //   ——只取同一面的像素（演算法按面切 ROI），背景用同一面的加權模糊估（不被台階邊緣帶偏）
      const same = Float32Array.from(C0.face, f => f === s.face ? 1 : 0), bgR = Math.max(3, d.size / pxScale / 2);
      const DA = gauss(C.img, N, N, sig), DB = gauss(C0.img, N, N, sig), wS = gauss(same, N, N, bgR), bgS = gauss(A0.map((v, k) => v * same[k]), N, N, bgR).map((v, k) => v / Math.max(1e-6, wS[k]));
      const half = N / 2, Rn = d.size / pxScale * 1.5, sig_ = [], hp = []; let dark = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const k = j * N + i, df = (DA[k] - DB[k]) * gain, r = Math.hypot(i + .5 - half, j + .5 - half);
        if (Math.abs(df) > .02) { sig_.push(Math.abs(df)); dark += df < 0; } else if (Math.abs(df) < .005 && r < Rn && same[k] && wS[k] > .5) hp.push(A0[k] - bgS[k]);
      }
      const mean = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
      const sd = Math.sqrt(mean(hp.map(v => v * v))), dGL = mean(sig_) * 255, cnr = sig_.length ? mean(sig_) / Math.max(sd, NOISE) : 0, mb = mean(DB.map(v => Math.min(1, v * gain)));
      const sizePx = (kind === '刮傷' ? SCRATCH_W : d.size) / pxScale;
      const verdict = dGL >= GL_OK && cnr >= 3 && sizePx >= 3 ? 'ok' : dGL >= GL_WARN && cnr >= 2 && sizePx >= 2 ? 'warn' : 'fail';
      rowOut.defects[kind] = { dGL: Math.round(dGL), bgGL: Math.round(mb * 255), cnr: r2(cnr), px: r2(sizePx), polarity: dark > sig_.length / 2 ? '暗' : '亮', blurPx: r2(sig * 2.355), verdict };
      if (kind === '砂孔' || s === spots[0]) crops.push({ kind, face: s.face, img: A, n: N, verdict });
      faceImg[kind] = { img: A, n: N, verdict, px: sizePx };
    }
    // 運動模糊（飛拍：J6 等速 × 面半徑；靜態張為 0）與景深
    const rMean = (f.r[0] + f.r[1]) / 2, v = tm.spin ? seg.speed * Math.PI / 180 * rMean : 0;
    rowOut.motionBlurPx = r2(v * STROBE_US * 1e-6 / pxScale);
    const pf = rep.perFace[s.face];
    Object.assign(rowOut, { mmpx: pf.mmpx, depth: pf.depth, dof: rep.dofDesign, glare: pf.glare, groove: pf.groove, coverage: pf.coverage });
    const worst = ['ok', 'warn', 'fail'][Math.max(...Object.values(rowOut.defects).map(x => ['ok', 'warn', 'fail'].indexOf(x.verdict)))];
    // 反光與刀紋：局部反光或刀紋亮帶（設計值）列為需打樣
    rowOut.risk = [pf.glare === '局部反光' && '局部反光', pf.groove === '刀紋亮帶' && pf.groove, rowOut.motionBlurPx > 1 && '運動模糊 > 1 px', pf.depth > rep.dofDesign && '面深度超過設計景深（分區對焦）'].filter(Boolean);
    rowOut.verdict = worst === 'ok' && rowOut.risk.length ? 'warn' : worst;
    faceRows.push(rowOut);
    // 每面一頁：本體圖、該面的模擬成像（放大到面的範圍，曝光依該面）、砂孔與刮傷的原解析度特寫
    let bx0 = 1e9, bx1 = -1e9, by0 = 1e9, by1 = -1e9;
    for (let k = 0; k < full.face.length; k++) if (full.face[k] === s.face) { const i = k % W, j = Math.floor(k / W); bx0 = Math.min(bx0, i); bx1 = Math.max(bx1, i); by0 = Math.min(by0, j); by1 = Math.max(by1, j); }
    if (bx0 > bx1) { bx0 = 0; bx1 = W - 1; by0 = 0; by1 = Hh - 1; }
    let ww = Math.max((bx1 - bx0 + 1) * stepF * 1.2, LIMIT[f.zone] * 16), hh = Math.max((by1 - by0 + 1) * stepF * 1.2, ww * .75 * .5);
    if (ww / hh < 4 / 3) ww = hh * 4 / 3; else hh = ww * .75;
    if (ww > dv.fovW) { ww = dv.fovW; hh = ww * .75; }
    const ZW = 400, ZH = 300, zs = ww / ZW, zcx = ((bx0 + bx1 + 1) / 2 - W / 2) * stepF, zcy = (Hh / 2 - (by0 + by1 + 1) / 2) * stepF;
    const Zr = render(cam, dv, G, L, shown.filter(d => d.face === s.face), zcx, zcy, zs, ZW, ZH, 1);
    const zv = [...Zr.img].filter((v, k) => Zr.face[k] === s.face).sort((a, b) => a - b), zg = .85 / Math.max(1e-6, zv.length >= 50 ? zv[Math.floor(zv.length * .99)] : Math.max(...Zr.img));
    const hx = ZW / 2 + (x0 - zcx) / zs, hy = ZH / 2 - (y0 - zcy) / zs, holePx = LIMIT[f.zone] / (zs * z0 / dv.wd);
    const dir = join(SITE, 'docs', 'optics-sim', 'faces'), nn = String(s.face).padStart(2, '0'); mkdirSync(dir, { recursive: true });
    if (mine) continue;
    writeFileSync(join(dir, `face-${nn}-body.png`), bodyView(dv, s.face));
    writeFileSync(join(dir, `face-${nn}-sim.png`), grayPng(Zr.img.map(v => v * zg), ZW, ZH, { scale: 2, boxes: [[hx, hy, Math.max(24, holePx * 2 * 3), [220, 40, 40]]] }));
    for (const [kind, key] of [['砂孔', 'hole'], ['刮傷', 'scratch']]) { const c = faceImg[kind]; writeFileSync(join(dir, `face-${nn}-${key}.png`), grayPng(c.img, c.n, c.n, { scale: Math.max(1, Math.ceil(240 / c.n)), frame: VERDICT_COLOR[c.verdict] })); }
    FACE_PAGES.push({ face: s.face, rig: cam.rig, seg: cam.seg, row: rowOut, view: { zoomW: r2(ww), zoomMmpx: r2(zs * z0 / dv.wd * 1000) / 1000 }, faceImg: Object.fromEntries(Object.entries(faceImg).map(([k, c]) => [k, { n: c.n, verdict: c.verdict }])),
      cam: { wd: Math.round(dv.wd), fov: [Math.round(dv.fovW), Math.round(dv.fovH)], N: rep.Ndesign, dof: Math.round(rep.dofDesign), sensor: cam.sensor, f: cam.f } });
  }
  if (mine) { parentPort.postMessage(record); process.exit(0); }
  // L1：core/optics（景深、運動模糊、頻寬、取像時間）
  const fastest = Math.max(...cam.faces.map(n => { const f = FACES.find(x => x.no === n); return (f.r[0] + f.r[1]) / 2; }));
  const ev = evaluate({ camera: { pixel: S.pitch * 1000, hPx: S.px[0], vPx: S.px[1], fps: rig.fps, interface: 'USB3' }, lens: { focal: cam.f, fNumber: Math.round(rep.Ndesign * 10) / 10 },
    scene: { wd: dv.wd, defect: Math.min(...cam.faces.map(n => LIMIT[FACES.find(f => f.no === n).zone])), pxPerDefect: 3, cocPx: bObj / dv.mmpx, target: { heightRange: Math.max(...cam.faces.map(n => rep.perFace[n].depth)) },
      speed: tm.spin ? seg.speed * Math.PI / 180 * fastest : 0, exposureUs: STROBE_US, imagesPerCycle: (seg.frames || 0) * (seg.perPos || 1) + (seg.statics || 0), taktS: 15 } });
  result.segments.push({ seg: cam.seg, rig: cam.rig, sensor: cam.sensor, f: cam.f, wd: r2(dv.wd), fov: [r2(dv.fovW), r2(dv.fovH)], mmpx: r2(dv.mmpx * 1000) / 1000, N: rep.Ndesign, bDesign: bObj, dof: rep.dofDesign,
    l1: ev.results.filter(x => ['dof', 'blur', 'bandwidth', 'acquire', 'defect'].includes(x.key)).map(x => ({ key: x.key, label: x.label, value: x.value, unit: x.unit, status: x.status })) });
  result.faces.push(...faceRows);
  figures[seg.st].push({ seg: cam.seg, full, gainSrc: full.img, crops, spots: shown.map(d => { const [x, y] = proj(d.tri); return [W / 2 + x / stepF, Hh / 2 - y / stepF]; }) });
  console.log(cam.seg, faceRows.map(r => `面${r.face} 砂孔 ΔGL ${r.defects['砂孔'].dGL}/CNR ${r.defects['砂孔'].cnr} 刮傷 ΔGL ${r.defects['刮傷'].dGL}/CNR ${r.defects['刮傷'].cnr} → ${r.verdict}`).join('；'));
}
result.faces.sort((a, b) => a.face - b.face);

// 每面一頁的資料（docs/optics-sim/faces.json，評估簡報讀取；圖片路徑相對 docs/optics-sim/）
const BR = brightnessPlan(), SEQ = strobeSequence(BR);
const pages = FACE_PAGES.sort((a, b) => a.face - b.face).map(p => {
  const seg = SEGMENTS.find(x => x.id === p.seg), R = RIGS[p.rig], r = p.row, c = p.cam, tm = segmentTiming(seg), nn = String(p.face).padStart(2, '0');
  const br = BR.find(x => x.seg === p.seg && x.face === p.face), steps = SEQ.find(x => x.seg === p.seg).steps, own = steps.length > 1;
  const robot = seg.st === 3 ? 'Robot-1' : 'Robot-2', grip = seg.side === 'O' ? '從法蘭側夾住' : '從開口側夾住';
  const shots = tm.spin
    ? `J6 以 ${seg.speed}°/s 等速轉一圈，每 30° 頻閃 ${STROBE_US} µs 飛拍，共 12 停` + (seg.perPos > 1 ? `、每停 ${seg.perPos} 張（左右條形光＋環形光，光度立體）` : '') + (seg.statics ? `；旋轉前先靜態拍 ${seg.statics} 張` : '')
    : `工件停住靜態拍 ${seg.statics} 張` + (seg.boost?.[p.face] ? '（這一面用提亮的那一張）' : '');
  const d = r.defects, txt = k => `${VERDICT_TXT[d[k].verdict]}（ΔGL ${d[k].dGL}）`;
  return {
    face: p.face, name: r.name, zone: r.zone, seg: p.seg, station: seg.st, robot, rig: p.rig, verdict: r.verdict, verdictText: VERDICT_TXT[r.verdict],
    camera: `${p.rig}：${SENSORS[c.sensor].label.replace(/（.*$/, '')}（${CAMERA_PART[c.sensor]}）`,
    lens: `${c.f} mm 定焦，F${c.N}（${LENS_PART[c.f]}）`,
    light: `${R.light.type.replace(/（.*?）/g, '')}（${LIGHT_PARTS[p.rig]}）`,
    strobe: `光源控制器 OPT DPA2024E-8（P-00351，可程式觸發），這一面亮度 ${br.bright}%` + (own ? `（這個姿態分 ${steps.length} 種亮度拍）` : ''),
    how: [
      `${robot} ${grip}，${POSE[p.seg]}；${p.rig} 在台面支撐架上、鏡頭朝上。`,
      `${shots}。`,
      `工作距離 ${c.wd} mm、視野 ${c.fov[0]} × ${c.fov[1]} mm、${r.mmpx[0] === r.mmpx[1] ? r.mmpx[0] : r.mmpx[0] + '～' + r.mmpx[1]} mm/px；景深 ${c.dof} mm（面深度 ${Math.round(r.depth * 10) / 10} mm）。`,
      `判定：砂孔 Ø${r.limit} ${txt('砂孔')}；刮傷 ${SCRATCH_W} ${txt('刮傷')}。`,
      ...(r.risk.length ? [`風險：${r.risk.join('、')}，打樣確認。`] : []),
    ].map(x => x.replace(/。$/, '')),
    images: { body: `faces/face-${nn}-body.png`, sim: `faces/face-${nn}-sim.png`, hole: `faces/face-${nn}-hole.png`, scratch: `faces/face-${nn}-scratch.png`, clip: `clips/${p.seg}.gif` },
    captions: {
      clip: `拍攝動畫（${p.seg}，${robot}，實際速度；同姿態的面共用）`,
      body: `本體（橘色＝面 ${p.face}，從相機方向看）`,
      sim: `模擬成像（面 ${p.face} 的範圍約 ${Math.round(p.view.zoomW)} mm 寬，曝光依這一面；紅框＝門檻砂孔；左下為原解析度特寫）`,
      hole: `砂孔 Ø${r.limit}：${VERDICT_TXT[d['砂孔'].verdict]}`,
      scratch: `刮傷 ${SCRATCH_W}：${VERDICT_TXT[d['刮傷'].verdict]}`,
    },
  };
});
mkdirSync(join(SITE, 'docs', 'optics-sim'), { recursive: true });
writeFileSync(join(SITE, 'docs', 'optics-sim', 'faces.json'), JSON.stringify({ note: result.note, pages }, null, 1) + '\n');
result.summary = { ok: result.faces.filter(f => f.verdict === 'ok').length, warn: result.faces.filter(f => f.verdict === 'warn').length, fail: result.faces.filter(f => f.verdict === 'fail').length };
mkdirSync(join(SITE, 'review'), { recursive: true });
writeFileSync(join(SITE, 'review/optics-sim.json'), JSON.stringify(result, null, 1) + '\n');

// ---------------------------------------------------------------- 模擬影像（每站一張：每個姿態一格＝全視野＋右邊的特寫）
const Z = 2, CW = CROP * Z, GAP = 8;
function figure(list) {
  // 每格：全視野＋右邊 2 欄的特寫（最多 2 × 2）；每站 2 格一列（橫向，放簡報不會太小）
  const cellW = FULL_W + GAP + 2 * (CW + 4), cellH = Math.max(...list.map(c => Math.max(c.full.h, Math.ceil(c.crops.length / 2) * (CW + 4)))), cols = 2, rows = Math.ceil(list.length / cols);
  const Wt = cols * cellW + (cols + 1) * 16, Ht = rows * cellH + (rows + 1) * 16, px = Buffer.alloc(Wt * Ht * 4, 255);
  const put = (x, y, r, g, b) => { if (x < 0 || y < 0 || x >= Wt || y >= Ht) return; const k = (y * Wt + x) * 4; px[k] = r; px[k + 1] = g; px[k + 2] = b; px[k + 3] = 255; };
  const frame = (x0, y0, w, h, c) => { for (let i = 0; i < w; i++) { put(x0 + i, y0, ...c); put(x0 + i, y0 + h - 1, ...c); } for (let j = 0; j < h; j++) { put(x0, y0 + j, ...c); put(x0 + w - 1, y0 + j, ...c); } };
  list.forEach((c, n) => {
    const ox = 16 + (n % 2) * (cellW + 16), oy = 16 + Math.floor(n / 2) * (cellH + 16), I = c.full.img, s = [...I].sort((a, b) => a - b), gain = .85 / Math.max(1e-6, s[Math.floor(s.length * .99)]);
    for (let j = 0; j < c.full.h; j++) for (let i = 0; i < c.full.w; i++) { const g = Math.round(Math.min(1, I[j * c.full.w + i] * gain) * 255); put(ox + i, oy + j, g, g, g); }
    for (const [x, y] of c.spots) frame(ox + Math.round(x) - 7, oy + Math.round(y) - 7, 15, 15, [220, 40, 40]);
    c.crops.forEach((k, m) => {
      const x0 = ox + FULL_W + GAP + (m % 2) * (CW + 4), y0 = oy + Math.floor(m / 2) * (CW + 4), col = k.verdict === 'ok' ? [33, 115, 70] : k.verdict === 'warn' ? [220, 150, 0] : [200, 40, 40];
      for (let j = 0; j < CW; j++) for (let i = 0; i < CW; i++) { const g = Math.round(k.img[Math.floor(j * k.n / CW) * k.n + Math.floor(i * k.n / CW)] * 255); put(x0 + i, y0 + j, g, g, g); }
      frame(x0, y0, CW, CW, col); frame(x0 + 1, y0 + 1, CW - 2, CW - 2, col);
    });
  });
  return encodePng({ width: Wt, height: Ht, data: px });
}
const out = join(SITE, 'docs', 'optics-sim');
mkdirSync(out, { recursive: true });
for (const st of [3, 4]) writeFileSync(join(out, `sim-st${st}.png`), figure(figures[st]));
console.log(JSON.stringify(result.summary), '→ review/optics-sim.json、docs/optics-sim/');
