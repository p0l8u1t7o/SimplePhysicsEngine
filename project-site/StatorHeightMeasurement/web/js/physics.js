// core/physics（Rapier 決定性版）用在本站的兩段：滑道落料（整列單元排隊、擋銷放料）與擺盒（SCARA 離底 1 mm 釋放）。
// 烘焙一次、apply(t) 只取樣；project.physics 交給 core 的 physics 檢查（再烘焙比雜湊、穿透、烘焙時間）。
//
// 近似與假設（數字寫在 README「物理模擬」）：
//   - 工件：滑道段定子用外框方塊 22 × 45.5 × 22（比 T 形保守：方塊轉一點就比通道寬），轉子用圓柱 Ø42 × 45.8；
//     擺盒段定子用 19.5 × 45.5 × 22 方塊（軛 22 與齒靴 17 的平均寬，同列交錯擺放的鄰件間隙 1.5 mm 和實物相同）。
//     質量照 spec（定子 0.075 kg、轉子 0.42 kg）換算密度。摩擦：疊片（有沖壓油）對鋼 0.12、對鐵盒 0.2，恢復係數 0.05。
//   - 滑道段：每列的週期都一樣（手臂每 20 s 回來取一次），所以只烘焙「一個補料週期」的片段：擋銷放下 → 等待的工件滑進定位座 →
//     定位座光纖檢到料（lane.js DETECT）→ 擋銷升起、側推靠基準壁 → 沖壓機出一顆、從滑道頭滑下排到擋銷前；
//     六列同時烘焙、各列落料的偏位與偏擺不同（亂數由 seed 決定）。
//     顯示時每列每個週期重播該列的片段（片段開頭的等待件＝上一個片段結尾的姿態，先烘焙一次暖身取得）。
//     擋銷升起時刻由模擬結果決定：先用「放下到逾時才升起」烘焙一次找出各列檢到料的時刻，再用這個時刻正式烘焙
//     （檢到料之前兩次的擋銷姿態相同，所以等待件的軌跡、檢到料的時刻也相同）。
//   - 擺盒段：每顆用 holds 吸在吸盤上、離盒底 1 mm 時放開（吸盤停止後的殘留振動 ±0.15 mm、12 Hz）；
//     放置點加上 ±0.3 mm、±0.5° 的偏差（盒子定位殘差＋手臂重複精度），落定後量位移、傾倒與鄰件間隙。
//     每顆之間沒有事情發生（3.33 s 裡只有前 0.3 s 在動），所以烘焙時把每顆壓縮成 0.6 s 的視窗，顯示時再把時間對回去。
import { bake, loadRapier, sampler } from '@core/physics/physics.js';
import { speedAt } from '@core/physics/analysis.js';
import { sin as dsin, cos as dcos, exp as dexp, atan2 as datan2, asin as dasin } from '@core/math/dmath.js';
import { rng } from '@core/physics/collide.js';
import { LAYOUT, BOX } from './spec.js';
import { TILT, laneX, nestZ, pinZ, seatZ, toWorld, PIN, DETECT, riseOf, pusherX, escapement } from './lane.js';

const LN = LAYOUT.lane;
const MU = { part: .12, steel: .12, box: .2 }, REST = .05;

// ---------------------------------------------------------------- 站內暫代：Rapier 的長度單位
// core/physics 用預設 lengthUnit＝1 m：接觸預測距離 20 mm、允許穿透 1 mm，對 20～50 mm 的工件在 0.75 mm 間隙的通道裡會產生
// 假接觸（工件在導正板末端、通道入口憑空停住）。改成 0.02（預測距離 0.4 mm）後同一組幾何可以順利通過。
// core 的 bake() 沒有開放這個設定，先在 World 的 timestep setter 上補（core 每個 World 建好後第一件事就是設 timestep）；
// 只影響載入本站的頁面與行程，physics 檢查的再烘焙也走同一條路，雜湊一致。已建議 core 開放 spec.lengthUnit。
export const LENGTH_UNIT = .02;
let patched = null;
export function useLengthUnit() {
  return patched ||= loadRapier().then(R => {
    const pr = R.World.prototype, d = Object.getOwnPropertyDescriptor(pr, 'timestep');
    if (!d?.set || d.set.stationLU) return;
    const set = function (v) { if (!this.stationLU) { this.stationLU = true; this.lengthUnit = LENGTH_UNIT; } d.set.call(this, v); };
    set.stationLU = true;
    Object.defineProperty(pr, 'timestep', { ...d, set });
  });
}

// ---------------------------------------------------------------- 工件形狀
const vol = (shape, s) => shape === 'cylinder' ? Math.PI * s.r * s.r * s.h : s[0] * s[1] * s[2];
function item(part, seg, mu = MU.part) {
  const shape = part.key === 'rotor' ? 'cylinder' : 'box';
  const size = part.key === 'rotor' ? { r: part.d / 2, h: part.h } : [seg === 'box' ? (part.yoke[0] + part.tip[0]) / 2 : part.w, part.h, part.len];
  return { name: part.key, shape, size, density: part.mass / (vol(shape, size) * 1e-9), friction: mu, restitution: REST };
}

// 四元數 → 歐拉角（度，XYZ；drops 的 rot 只收歐拉角）：用 dmath，Node 與瀏覽器逐位元相同
function eulerOf([x, y, z, w]) {
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w), m23 = 2 * (y * z - x * w), m33 = 1 - 2 * (x * x + y * y);
  const ry = dasin(Math.max(-1, Math.min(1, m13))), d = 180 / Math.PI;
  return Math.abs(m13) < .9999999 ? [datan2(-m23, m33) * d, ry * d, datan2(-m12, m11) * d] : [datan2(2 * (y * z + x * w), 1 - 2 * (x * x + z * z)) * d, ry * d, 0];
}
const frameOf = (b, x, f) => { const i = Math.max(0, Math.min(b.frames - 1, f)) * 7, F = x.frames; return { p: [F[i], F[i + 1], F[i + 2]], q: [F[i + 3], F[i + 4], F[i + 5], F[i + 6]] }; };

// ---------------------------------------------------------------- 滑道段：一個補料週期的片段
// u＝0：手臂剛把定位座的工件吸起（擋銷開始放下）；B＝等在擋銷前的工件、C＝這個週期沖壓機出的工件
export const CLIP = { end: 5, drop: 1, v0: 150 };
export const GRIP_TO_LIFT = .17;                                  // pickPlace：吸住（grip 標記）到上升完成（lifted）的時間
// 選項：mu（工件與鋼的摩擦，敏感度試算用）、v0（出模後沿斜面的初速 mm/s）
// rise：各列擋銷開始升起的時刻（片段時間；預設全部到逾時才升起）
function laneSpec(part, { seed = 7, init = null, name = '滑道落料與整列', mu = MU.steel, v0 = CLIP.v0, rise = null } = {}) {
  const rot = [TILT, 0, 0], W = (x, y, z) => toWorld(part, x, y, z), T = 10, statics = [], kinematics = [], drops = [];
  const [G0, G1] = LN.guide, ch = part.channel, R = rng(seed + (part.key === 'rotor' ? 100 : 0));
  const plate = (id, x0, x1, za, zb, yb, yt) => statics.push({ id, size: [x1 - x0, yt - yb, zb - za], pos: W((x0 + x1) / 2, (yb + yt) / 2, (za + zb) / 2), rot, friction: mu, restitution: REST });
  const it = item(part, 'lane', mu);
  for (let k = 0; k < LN.n; k++) {
    const x = laneX(k), L = `第 ${k + 1} 列`;
    plate(`${L}底板`, x - 40, x + 40, LN.z0, LN.z1 + 20, LN.y - 12, LN.y);        // 滑道板與整列底板同一個斜面：物理用一整塊（接縫會讓工件絆到）
    plate(`${L}擋塊`, x - 40, x + 40, LN.z1, LN.z1 + 20, LN.y, LN.y + 40);
    for (const s of [-1, 1]) {
      const side = s < 0 ? '西' : '東';
      // 固定物至少 10 mm 厚：內面對齊網頁的 4 mm 板，往外加厚
      plate(`${L}${side}隔板`, s < 0 ? x - 38 - T : x + 38, s < 0 ? x - 38 : x + 38 + T, LN.z0, G0 + 2, LN.y, LN.y + LN.wall);
      const xa = x + s * 38, xb = x + s * ch / 2, len = Math.hypot(xb - xa, G1 - G0 - 2), a = Math.atan2(xb - xa, G1 - G0 - 2);
      const ux = (xb - xa) / len, uz = (G1 - G0 - 2) / len;
      // 收斂導正板：上游多 6 mm 埋進隔板、下游端剛好接到通道壁
      statics.push({ id: `${L}${side}導正板`, size: [T, 30, len + 6], pos: W((xa + xb) / 2 - ux * 3 + s * T / 2 * Math.cos(a), LN.y + 15, (G0 + 2 + G1) / 2 - uz * 3 - s * T / 2 * Math.sin(a)),
        rot: [TILT, a * 180 / Math.PI, 0], friction: mu, restitution: REST });
      plate(`${L}${side}通道壁`, s < 0 ? x - ch / 2 - T : x + ch / 2, s < 0 ? x - ch / 2 : x + ch / 2 + T, G1, LN.z1, LN.y, LN.y + 30);
    }
    const rk = rise?.[k] ?? DETECT.timeout, esc = u => escapement(u, -GRIP_TO_LIFT, 0, rk);
    // 擋銷：只放上游半邊（擋住排隊件的那一面不變）。整支 6 mm 時，Rapier 圓柱對方塊的接觸在擋銷升起時會碰到
    // 已經靠到擋塊的轉子（實際離它 1.75 mm），把它頂歪；下游面對物理沒有作用，畫面上仍是 Ø6 的銷
    kinematics.push({ id: `${L}擋銷`, shape: 'box', size: [6, 18, 3], friction: mu, pose: u => ({ pos: W(x, PIN.up + (PIN.down - PIN.up) * esc(u).pin, pinZ(part) - 1.5), rot }) });
    kinematics.push({ id: `${L}側推墊`, shape: 'box', size: [4, 16, 16], friction: mu, pose: u => ({ pos: W(pusherX(part, k, esc(u).retract), LN.y + 14, seatZ(part) - .25), rot }) });
    // B：靠在擋銷前（暖身前用理想姿態）；C：從滑道頭落下（出模方向固定，偏位 ±20 mm、偏擺 ±8°），沿斜面初速 150 mm/s
    const b = init?.[k] || { pos: W(x, LN.y + part.h / 2, pinZ(part) - 3 - part.len / 2), rot };
    drops.push({ id: `L${k + 1}-B`, t: 0, pos: b.pos, rot: b.rot, velocity: [0, 0, 0], item: it });
    const off = (R() - .5) * 40, yaw = (R() - .5) * 16, v = v0;
    drops.push({ id: `L${k + 1}-C`, t: CLIP.drop, pos: W(x + off, LN.y + part.h / 2 + 2, LN.z0 + 40), rot: [TILT, yaw, 0], velocity: [0, -v * dsin(TILT * Math.PI / 180), v * dcos(TILT * Math.PI / 180)], item: it });
  }
  return { name, duration: CLIP.end, seed, statics, kinematics, drops };
}
// 定位座光纖：等待件（B）中心離定位點 ≤ tol 且速度 < v 的第一個取樣時刻（片段時間），沒檢到回 null
export function detectAt(b, part, k) {
  const B = b.bodies.find(o => o.id === `L${k + 1}-B`);
  for (let f = 1; f < b.frames; f++) {
    const fr = frameOf(b, B, f), s = planePose(part, fr.p, fr.q);
    if (s.z >= seatZ(part) - DETECT.tol && speedAt(b, B, f / b.hz) < DETECT.v) return f / b.hz;
  }
  return null;
}
export async function bakeLane(part, opts = {}) {
  await useLengthUnit();
  // 1. 暖身：理想姿態的等待件，取每列 C 落定的姿態當 B 的起點（片段首尾接得起來；C 在擋銷升起後才到，升起時刻不影響它）
  const warm = await bake(laneSpec(part, opts)), last = warm.frames - 1;
  // 轉子是圓柱：繞自身軸的轉角沒有意義，歸零
  const init = Array.from({ length: LN.n }, (_, k) => {
    const c = warm.bodies.find(o => o.id === `L${k + 1}-C`), f = frameOf(warm, c, last), r = eulerOf(f.q).map(v => +v.toFixed(4));
    if (part.key === 'rotor') r[1] = 0;
    return { pos: f.p.map(v => +v.toFixed(3)), rot: r };
  });
  // 2. 找光纖檢到料的時刻（擋銷放下到逾時才升起）
  const probe = await bake(laneSpec(part, { ...opts, init }));
  const trig = Array.from({ length: LN.n }, (_, k) => { const d = detectAt(probe, part, k); return { detect: d, ...riseOf(d) }; });
  // 3. 正式烘焙：各列在檢到料＋延遲時升起擋銷（逾時就在逾時升起、報警）
  const b = await bake(laneSpec(part, { ...opts, init, rise: trig.map(o => o.rise) }));
  b.trigger = trig;                                                // 網頁與檢查共用的擋銷時刻（片段時間）
  return b;
}

// ---------------------------------------------------------------- 擺盒段
// placements：[{ id, c: [x, y, z]（格位底面中心，世界座標）, yaw（弧度）}]；statics：預先擺好的鄰件 [{ c, yaw }]；boxes：[[x, y, z] 盒子外底面中心]
export const WIN = .6, T0 = .2, HOLD = .04;
export const tauOf = n => T0 + n * WIN;                           // 第 n 顆在壓縮時間裡的釋放時刻
function boxSpec(part, { placements, statics: pre = [], boxes, seed = 11 }) {
  const it = item(part, 'box'), h = part.h, R = rng(seed), statics = [];
  const [bw, bh, bd] = BOX.size, inner = { x: bw / 2 - BOX.wall - 3, z: bd / 2 - BOX.wall - 3 };      // 盒壁底緣內收 3 mm
  boxes.forEach((o, j) => {
    const fy = o[1] + BOX.bottom, S = (id, size, pos) => statics.push({ id: `盒 ${j + 1} ${id}`, size, pos, friction: MU.box, restitution: REST });
    S('底', [bw, 10, bd], [o[0], fy - 5, o[2]]);
    for (const s of [-1, 1]) {
      S(`${s < 0 ? '西' : '東'}壁`, [10, bh, bd], [o[0] + s * (inner.x + 5), o[1] + bh / 2, o[2]]);
      S(`${s < 0 ? '北' : '南'}壁`, [bw, bh, 10], [o[0], o[1] + bh / 2, o[2] + s * (inner.z + 5)]);
    }
  });
  for (const [i, o] of pre.entries()) statics.push({ id: `已擺 ${i + 1}`, shape: it.shape, size: it.size, pos: [o.c[0], o.c[1] + h / 2, o.c[2]], rot: [0, o.yaw * 180 / Math.PI, 0], friction: MU.part, restitution: REST });
  // 每顆：放置偏差（±0.3 mm、±0.5°）與吸盤殘留振動；吸盤載具在工件頂面上方 30 mm（不碰到鄰件），放開時把載具速度給工件
  const P = placements.map((o, n) => ({ ...o, n, tau: tauOf(n), ex: (R() - .5) * .6, ez: (R() - .5) * .6, eyaw: (R() - .5) * 1 }));
  const center = p => [p.c[0] + p.ex, p.c[1] + 1 + h / 2, p.c[2] + p.ez];
  const vib = (u, ph) => u <= 0 ? 0 : .15 * dexp(-u / .08) * dsin(2 * Math.PI * 12 * u + ph);
  const park = [boxes[0][0], 2000, boxes[0][2]];
  const pose = tau => {
    const n = Math.floor((tau - T0 + .08) / WIN), p = P[n];
    if (!p || tau < p.tau - .08 || tau > p.tau + .25) return { pos: park };
    const c = center(p), u = tau - (p.tau - .05);                  // 放開前 0.05 s 吸盤剛停（下降段結束）
    return { pos: [c[0] + vib(u, 0), c[1] + h / 2 + 30, c[2] + vib(u, Math.PI / 2)], rot: [0, p.yaw * 180 / Math.PI + p.eyaw, 0] };
  };
  return {
    name: '擺盒（離底 1 mm 釋放）', duration: tauOf(P.length - 1) + WIN, seed, statics,
    kinematics: [{ id: '吸盤', shape: 'sphere', size: { r: 1.5 }, pose }],
    drops: P.map(p => ({ id: p.id, t: p.tau - HOLD, pos: center(p), rot: [0, p.yaw * 180 / Math.PI + p.eyaw, 0], velocity: [0, 0, 0], item: it })),
    holds: P.map(p => ({ by: '吸盤', from: p.tau - HOLD, to: p.tau, radius: 70 })),
  };
}
export async function bakeBox(part, opts) { await useLengthUnit(); return bake(boxSpec(part, opts)); }

// ---------------------------------------------------------------- 分析
const RAD = TILT * Math.PI / 180;
// 世界姿態 → 平面座標（扣掉斜面）：位置與偏擺、相對斜面法向的傾角
function planePose(part, p, q) {
  const zpv = nestZ(part), c = Math.cos(RAD), s = Math.sin(RAD), Y = LN.y;   // 樞紐（定位座中心）
  const dy = p[1] - Y, dz = p[2] - zpv, ly = dy * c + dz * s, lz = -dy * s + dz * c;   // 反轉 Rx(θ)
  const [x, y, z, w] = q, up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], fx = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
  const upl = [up[0], up[1] * c + up[2] * s, -up[1] * s + up[2] * c], fxl = [fx[0], fx[1] * c + fx[2] * s, -fx[1] * s + fx[2] * c];
  return { x: p[0], y: Y + ly, z: zpv + lz, tilt: Math.acos(Math.min(1, Math.max(-1, upl[1]))) * 180 / Math.PI, yaw: Math.atan2(-fxl[2], fxl[0]) * 180 / Math.PI };
}
export function laneStats(b, part) {
  const [G0] = LN.guide, rows = [];
  for (let k = 0; k < LN.n; k++) {
    const B = b.bodies.find(o => o.id === `L${k + 1}-B`), C = b.bodies.find(o => o.id === `L${k + 1}-C`), x = laneX(k);
    const pp = (o, f) => { const fr = frameOf(b, o, f); return planePose(part, fr.p, fr.q); };
    // B：擋銷放下後滑進定位座（靠到擋塊 1 mm 內且慢於 5 mm/s）
    let feed = null;
    for (let f = 1; f < b.frames; f++) { const s = pp(B, f); if (s.z >= seatZ(part) - 1 && speedAt(b, B, f / b.hz) < 5) { feed = f / b.hz; break; } }
    // C：過滑道出口（整列底板起點 G0）的速度與姿態、到達擋銷前的速度、排好（靠到擋銷 1 mm 內且慢於 5 mm/s）的時間
    const f0 = Math.round(C.born * b.hz); let exit = null, vmax = 0, queued = null, impact = 0;
    const qz = pinZ(part) - 3 - part.len / 2;
    for (let f = f0 + 1; f < b.frames; f++) {
      const s = pp(C, f), v = speedAt(b, C, f / b.hz);
      if (!exit && s.z >= G0) exit = { t: f / b.hz - C.born, v, dx: s.x - x, yaw: s.yaw, tilt: s.tilt };
      if (s.z < qz - 2) impact = Math.max(impact, v);
      vmax = Math.max(vmax, v);
      if (queued == null && s.z >= qz - 1 && v < 5) queued = f / b.hz - C.born;
    }
    const end = pp(C, b.frames - 1), endB = pp(B, b.frames - 1);
    let maxTilt = 0; for (let f = f0; f < b.frames; f++) maxTilt = Math.max(maxTilt, pp(C, f).tilt, pp(B, f).tilt);
    const tr = b.trigger?.[k] || { detect: detectAt(b, part, k), ...riseOf(detectAt(b, part, k)) };
    rows.push({ lane: k + 1, feed, ...tr, exit, impact, vmax, queued, maxTilt, end: { dx: end.x - x, dz: end.z - qz, yaw: end.yaw, tilt: end.tilt }, nest: { dx: endB.x - x, dz: endB.z - seatZ(part), tilt: endB.tilt } });
  }
  const val = (f, agg = Math.max) => agg(...rows.map(f));
  return {
    rows,
    exitSpeed: [val(r => r.exit?.v ?? 0, Math.min), val(r => r.exit?.v ?? 0)], exitDx: [val(r => r.exit?.dx ?? 0, Math.min), val(r => r.exit?.dx ?? 0)],
    exitYaw: val(r => Math.abs(r.exit?.yaw ?? 0)), impact: val(r => r.impact), feed: val(r => r.feed ?? Infinity), queued: val(r => r.queued ?? Infinity),
    maxTilt: val(r => r.maxTilt), endYaw: val(r => Math.abs(r.end.yaw)), allQueued: rows.every(r => r.queued != null && Math.abs(r.end.dz) < 2),
    allSeated: rows.every(r => r.feed != null), endTilt: val(r => Math.max(r.end.tilt, r.nest.tilt)),
    detect: val(r => r.detect ?? Infinity), rise: val(r => r.rise), alarms: rows.filter(r => r.alarm).length,
    // 頂歪：定位座工件落定後傾角 > 5°，或檢到料了卻沒靠到擋塊（擋銷升起時頂到工件）；逾時（沒檢到料）另外算 alarms
    pinched: rows.filter(r => r.nest.tilt > 5 || (!r.alarm && r.nest.dz < -1.5)).length, nestTilt: val(r => r.nest.tilt),
    flipped: rows.filter(r => r.end.tilt > 20 || r.nest.tilt > 20).length,                    // 翻倒＝落定後傾角 > 20°（撞擋銷時的暫時搖擺另外看 maxTilt）
  };
}

// 2D：兩個轉了 yaw 的矩形（中心、半寬、yaw）之間的最短距離（重疊時 0）；圓用半徑
function rectPts(o) { const c = Math.cos(o.yaw), s = Math.sin(o.yaw); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [o.x + a * o.hx * c + b * o.hz * s, o.z - a * o.hx * s + b * o.hz * c]); }
function segDist(p, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dz); }
function inside(p, poly) { let s = 0; for (let i = 0; i < 4; i++) { const a = poly[i], b = poly[(i + 1) % 4], c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); if (c !== 0) { if (s && Math.sign(c) !== s) return false; s = Math.sign(c); } } return true; }
function gap2(a, b) {
  if (a.r) return Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
  const A = rectPts(a), B = rectPts(b);
  if (A.some(p => inside(p, B)) || B.some(p => inside(p, A))) return 0;
  let d = Infinity;
  for (let i = 0; i < 4; i++) for (const p of B) d = Math.min(d, segDist(p, A[i], A[(i + 1) % 4]));
  for (let i = 0; i < 4; i++) for (const p of A) d = Math.min(d, segDist(p, B[i], B[(i + 1) % 4]));
  return d;
}
// placements 同 bakeBox；pre：已擺好的鄰件；neighbors(i, j)：兩顆是不是同列相鄰
export function boxStats(b, part, { placements, statics: pre = [] }) {
  const it = item(part, 'box'), sz = it.size, f1 = b.frames - 1;
  const shape = (p, q) => { const yaw = 2 * Math.atan2(q[1], q[3]); return part.key === 'rotor' ? { x: p[0], z: p[2], r: sz.r } : { x: p[0], z: p[2], hx: sz[0] / 2, hz: sz[2] / 2, yaw }; };
  const rows = placements.map((o, n) => {
    const x = b.bodies.find(q => q.id === o.id), fr = Math.round(tauOf(n) * b.hz), f2 = Math.min(f1, Math.round((tauOf(n) + WIN - .02) * b.hz));
    const r0 = frameOf(b, x, fr).p;
    let maxD = 0, tilt = 0, settle = null;
    for (let f = fr; f <= f2; f++) {
      const { p, q } = frameOf(b, x, f), up = 1 - 2 * (q[0] * q[0] + q[2] * q[2]);
      maxD = Math.max(maxD, Math.hypot(p[0] - r0[0], p[2] - r0[2])); tilt = Math.max(tilt, Math.acos(Math.min(1, Math.max(-1, up))) * 180 / Math.PI);
      if (settle == null && f > fr && speedAt(b, x, f / b.hz) < 5) { let ok = true; for (let g = f; g <= f2; g += 3) if (speedAt(b, x, g / b.hz) >= 5) { ok = false; break; } if (ok) settle = (f - fr) / b.hz; }
    }
    const end = frameOf(b, x, f1);
    return { id: o.id, maxDisp: maxD, finalDisp: Math.hypot(end.p[0] - o.c[0], end.p[2] - o.c[2]), tilt, settle, shape: shape(end.p, end.q), i: o.i, box: o.box };
  });
  // 鄰件間隙：同一盒、中心距離小於 1.5 個格距的兩顆（含預先擺好的鄰件）
  const all = [...rows.map(r => ({ s: r.shape, box: r.box, phys: true })), ...pre.map(o => ({ s: part.key === 'rotor' ? { x: o.c[0], z: o.c[2], r: sz.r } : { x: o.c[0], z: o.c[2], hx: sz[0] / 2, hz: sz[2] / 2, yaw: o.yaw }, box: o.box, phys: false }))];
  let minGap = Infinity, minRowGap = Infinity;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const A = all[i], B = all[j]; if (A.box !== B.box || (!A.phys && !B.phys)) continue;
    const dx = Math.abs(A.s.x - B.s.x), dz = Math.abs(A.s.z - B.s.z);
    if (dz < part.grid.rowPitch / 2 && dx < part.grid.pitch * 1.5) minGap = Math.min(minGap, gap2(A.s, B.s));
    else if (dx < part.grid.pitch / 2 && dz < part.grid.rowPitch * 1.5) minRowGap = Math.min(minRowGap, gap2(A.s, B.s));
  }
  const settles = rows.map(r => r.settle ?? WIN);
  return { rows, maxDisp: Math.max(...rows.map(r => r.maxDisp)), finalDisp: Math.max(...rows.map(r => r.finalDisp)), maxTilt: Math.max(...rows.map(r => r.tilt)),
    settle: Math.max(...settles), minGap, minRowGap };
}
// 單一物體的取樣（同 core sampler 的內插；顯示每格要取 52 個物體在不同時間的姿態，逐一取樣比整份 sampler 省）
export function bodySampler(b, id) {
  const x = b.bodies.find(o => o.id === id), F = x.frames, born = Math.round(x.born * b.hz), last = x.died === Infinity ? b.frames - 1 : Math.round(x.died * b.hz) - 1;
  const q = [0, 0, 0, 0], pos = [0, 0, 0], out = { visible: false, pos, quat: q };
  return t => {
    out.visible = t >= x.born - 1e-9 && t < x.died - 1e-9;
    const f = Math.max(0, Math.min(b.frames - 1, t * b.hz)), i = Math.floor(f), j = Math.min(b.frames - 1, i + 1);
    const lo = Math.max(i, born), hi = Math.min(j, Math.max(lo, last)), a = Math.min(lo, hi) * 7, c = hi * 7, w = lo === hi ? 0 : f - i;
    const dot = F[a + 3] * F[c + 3] + F[a + 4] * F[c + 4] + F[a + 5] * F[c + 5] + F[a + 6] * F[c + 6], sg = dot < 0 ? -1 : 1;
    for (let k = 0; k < 3; k++) pos[k] = F[a + k] * (1 - w) + F[c + k] * w;
    for (let k = 0; k < 4; k++) q[k] = F[a + 3 + k] * (1 - w) + sg * F[c + 3 + k] * w;
    const l = Math.hypot(...q) || 1; for (let k = 0; k < 4; k++) q[k] /= l;
    return out;
  };
}
