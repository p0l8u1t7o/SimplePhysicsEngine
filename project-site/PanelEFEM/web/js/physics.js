// 物理（core/physics 烘焙，Rapier 決定性版）：對應 .studio/plan/physics.json 標 use:true 的「夾持滑移」。
//   滿載的 Tray 盤只靠摩擦放在 fork 上（沒有真空，等於真空失效的情況），fork 照排程裡同一盤的實際軌跡走，看 Tray 盤相對 fork 滑了多少。
//     1. 上手：來源盒抬起 → 退出 → 移到 Tray 平台 → 伸進平台
//     2. 下手：平台抬起 → 退出 → 轉向 → 伸進目的盒
//     3. 對照組：第 1 段的時間壓縮成 1/1.6（加速度 2.56 倍，超過摩擦上限），一定要滑掉；沒滑代表模型沒有意義
// 只做分析，不放進畫面。近似：Tray 盤（含料件）是等質量的實心平板、fork 是同尺寸的平板、摩擦係數取 spec.js 的 μ（示意），沒有算撓曲、氣流與料件在凹槽內的滑動。
// 三角函數用 core/math/dmath（Node 與瀏覽器逐位元相同）。
import { bake } from '@core/physics/physics.js';
import { slip } from '@core/physics/analysis.js';
import { sin, cos } from '@core/math/dmath.js';
import { SPEC, val, G0, TRAY, loadedMass } from './spec.js';

// 步長 1/960 s：預設 1/240 s 時求解器的摩擦有柔性，位移會隨速度來回（1.27 mm），步長減半位移也減半（0.64 → 0.36）；再縮到 1/1920 s 停在 0.4～0.7 mm，
// 所以這個模擬的解析度約 0.7 mm，低於它的差異不要解讀（收斂資料在 .studio/plan/evidence/slip-convergence.json）。
const DT = 1 / 960, SETTLE = .3, INDEX = 1;                                              // 先靜置 0.3 s；取第 2 盤（兩手同時有事的那一段）
export const CONTROL_SPEED = 1.6;

// 一盤從離開支撐到要放下為止的時間區間
function span(tl, id) {
  const pn = tl.tracks['p' + (INDEX + 1)], hand = tl.tracks.robot.steps, on = t => pn.sample(t).loc === id;
  const S = hand.filter(s => on(s.start + s.dur / 2) && s.dur > 0), last = [...S].reverse().find(s => Math.abs(s.end[id] - s.initial[id]) > 1);
  return [S[0].start, last.start + last.dur];
}
function spec(tl, L, id, k, name) {
  const [t0, t1] = span(tl, id), T = TRAY.h, dur = (t1 - t0) / k, mu = val(SPEC.robot.mu), { panelW: W, panelD: D } = L.panel;
  const pose = t => {
    const s = tl.tracks.robot.sample(Math.min(t1, t0 + Math.max(0, t - SETTLE) * k)), a = s.th * Math.PI / 180, r = s[id];
    return { pos: [s.x + sin(a) * r, s.y + L.hands[id] - 4, L.robotZ - cos(a) * r], rot: [0, -s.th, 0] };
  }, p0 = pose(0);
  return {
    name, duration: SETTLE + dur + .4, dt: DT, seed: 1, prediction: 2,
    kinematics: [{ id: 'fork', shape: 'box', size: [W * .7, 8, D], friction: mu, pose }],
    drops: [{ id: 'panel', t: 0, pos: [p0.pos[0], p0.pos[1] + 4 + T / 2 + .1, p0.pos[2]], rot: p0.rot, velocity: [0, 0, 0], item: { name: 'Tray 盤', shape: 'box', size: [W, T, D], density: loadedMass() / (W * T * D * 1e-9), friction: mu, restitution: 0, frictionCombine: 'min', color: 0x8fd0e6 } }],
  };
}
export async function bakeSlip(tl, L) {
  const list = [
    [await bake(spec(tl, L, 'A', 1, '上手持盤：來源盒到 Tray 平台（無真空）')), 'pick'],
    [await bake(spec(tl, L, 'B', 1, '下手持盤：Tray 平台到目的盒（無真空）')), 'place'],
    [await bake(spec(tl, L, 'A', CONTROL_SPEED, `對照組：速度 ${CONTROL_SPEED} 倍（應該滑掉）`)), 'control'],
  ];
  // 滑掉的對照組會離開 fork 自由落下，位移沒有意義：超過盤寬就記成盤寬
  const cap = v => Math.min(v, L.panel.panelW);
  const results = Object.fromEntries(list.map(([b, key]) => [key, +cap(slip(b, 'panel', 'fork', { from: SETTLE - .05, to: b.duration }).max).toFixed(2)]));
  return { list: list.map(r => r[0]), results: { ...results, limit: val(SPEC.robot.mu) * G0 } };
}
