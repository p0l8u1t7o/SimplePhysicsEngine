// SCARA 取放動作：吸盤中心點（pad）的目標 → 關節角（core 的 ik），點與點之間在關節空間內插。
// 每段時間依關節行程與型錄最高速度算（CYCLE.use＝70%）：下料用五次 S 曲線，逐顆量測用梯形加減速（加、減速各占 25%）。
// 取放循環寫成時間的純函式（cycle(φ)），倒播、跳播結果相同。
import * as THREE from 'three';
import { ik, HSR065, RATING, withinLimits, wrapPi } from '@core/models/robots/denso-hsr065.js';
import { ptpTime, S_PEAK_V, trapEase } from '@core/robot/motion.js';
import { smooth } from '@core/anim/track.js';
import { CYCLE } from './spec.js';
import { TOOL, padOffset } from './unloader.js';

const O = { x: 0, y: -TOOL, z: 0 };
export const lerpQ = (a, b, e) => ({ j1: a.j1 + (b.j1 - a.j1) * e, j2: a.j2 + (b.j2 - a.j2) * e, d3: a.d3 + (b.d3 - a.d3) * e, j4: a.j4 + (b.j4 - a.j4) * e });

// 吸盤中心：工件中心（底面中心 c）＋ Ry(yaw)·(0, h, pad)
export function padAt(part, c, yaw) {
  const pz = padOffset(part);
  return new THREE.Vector3(c.x + pz * Math.sin(yaw), c.y + part.h, c.z + pz * Math.cos(yaw));
}
// 速度曲線：S＝五次 S 曲線（峰值速度 1.875 倍平均）、TRAP＝梯形（4/3 倍）
export const CURVE = { S: { ease: smooth, peak: S_PEAK_V }, TRAP: { ease: trapEase(.25), peak: 4 / 3 } };
/** 兩個姿態之間的移動時間（四軸同時起訖，取最慢的一軸） */
export const moveTime = (a, b, curve = CURVE.S) => Math.max(.04, ptpTime(a, b, RATING.max, { use: CYCLE.use }) * curve.peak / S_PEAK_V);

// 同一個位置的另一組肘部（J2 變號），J4 取離 ref 最近的一圈；超出可動範圍回傳 null
function mirror(q, dx, dz, ref) {
  const j1 = wrapPi(2 * Math.atan2(dx, dz) - q.j1), j2 = -q.j2, j4 = wrapPi(q.j1 + q.j2 + q.j4 - j1 - j2);
  return [0, 2 * Math.PI, -2 * Math.PI].map(k => ({ j1, j2, d3: q.d3, j4: j4 + k })).filter(withinLimits).sort((a, b) => Math.abs(a.j4 - ref.j4) - Math.abs(b.j4 - ref.j4))[0] || null;
}
// 解出關節角：兩組肘部取從 ref 移過去比較快的那組。base：底座底面中心，base.yaw＝底座轉角（目標先換到底座座標）
export function solve(base, target, yaw, ref) {
  const by = base.yaw || 0, c = Math.cos(by), s = Math.sin(by), dx = target.x - base.x, dz = target.z - base.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c, q = ik({ x: base.x + lx, y: target.y, z: base.z + lz }, yaw - by, ref, O, base);
  if (!q) throw new Error(`SCARA 到不了 (${target.x.toFixed(0)}, ${target.y.toFixed(0)}, ${target.z.toFixed(0)})`);
  const m = mirror(q, lx, lz, ref);
  return m && moveTime(ref, m) < moveTime(ref, q) - 1e-9 ? m : q;
}
// 同一個水平位置換高度（只動 d3）
export const atHeight = (q, base, y) => ({ ...q, d3: base.y + HSR065.flange0 - (y - O.y) });

// 段落表 → 依 φ 取關節角與吸附狀態。segs：[{ t0, t1, a, b, hold }]（a、b 為關節角；hold 為該段結束後是否吸住）
export function evalSegs(segs, phi, start, curve = CURVE.S) {
  let q = start.q, hold = start.hold;
  for (const s of segs) {
    if (phi < s.t0) break;
    const e = s.t1 > s.t0 ? Math.min(1, (phi - s.t0) / (s.t1 - s.t0)) : 1;
    q = lerpQ(s.a, s.b, curve.ease(e)); if (e >= .5 && s.hold !== undefined) hold = s.hold;
  }
  return { q, hold };
}

// 一次取放（上方 → 下降 → 吸 → 上升 → 移到放置點上方 → 下降 → 放 → 上升）的段落；grip：吸、放各停多久
export function pickPlace({ from, pick, place, travel, base, grip }) {
  const pa = atHeight(pick, base, travel), pl = atHeight(place, base, travel);
  let t = 0; const segs = [], seg = (dur, a, b, hold) => { segs.push({ t0: t, t1: t + dur, a, b, hold }); t += dur; }, go = (a, b) => seg(moveTime(a, b), a, b);
  go(from, pa); go(pa, pick); seg(grip, pick, pick, true); go(pick, pa);
  go(pa, pl); go(pl, place); seg(grip, place, place, false); go(place, pl);
  return { segs, end: t, last: pl, marks: { grip: segs[2].t0 + grip / 2, release: segs[6].t0 + grip / 2, lifted: segs[3].t1 } };
}
