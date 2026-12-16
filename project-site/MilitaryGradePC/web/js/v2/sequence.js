// 修訂方案 v2 的動作時間軸（core createTimeline，四條平行軌：取放軸、取像門、轉台、手臂）。
// 一個循環＝穩態節拍：t = 0 時 N 剛放上轉台、取放軸下層叉還拿著 N−1；循環結束時 N+1 放上轉台、下層叉拿著 N，狀態與起點相同（往後挪一格）。
//   取放軸：N−1 放回料車 A 第 5 格 → 取第 7 格的 N+1 → 取像門頂視／底視 → 到轉台旁等 → 雙層叉換盤（下層取 N、上層放 N+1）
//   手臂＋轉台：N 的四面（0° 後側 B、90° 右側 R、180° 前側 F、270° 左側 L）逐面拍照；轉台轉動時手臂退到待命位
// 托盤歸屬（A＝N−1、B＝N、C＝N+1）：'cart:<格>'、'up'（上層叉）、'lo'（下層叉）、'nest'（轉台）。
// 歸屬只在叉齒頂面剛好貼齊托盤底面時切換（先上升 15 mm 貼齊、切換、再上升 15 mm），畫面不跳動。
import * as THREE from 'three';
import { createTimeline, linear } from '@core/anim/track.js';
import { timelineEvents } from '@core/anim/sequence.js';
import { NB } from '../notebook.js';
import { L2, slotY, nestTrayY, TRAY_TO_PRODUCT } from './cell.js';
import { WD } from './robot.js';

const H = L2.handler, D2R = Math.PI / 180;
// 驅動規格（示意）：X 軸 1000 mm/s、3000 mm/s²；Z 軸 600 mm/s、2500 mm/s²；伸縮叉 800 mm/s、3000 mm/s²
const axisTime = (d, v, a) => { d = Math.abs(d); if (d < 1e-6) return 0; return d < v * v / a ? 2 * Math.sqrt(d / a) : d / v + v / a; };
const xTime = d => axisTime(d, 1000, 3000), yTime = d => axisTime(d, 600, 2500), forkTime = d => axisTime(d, 800, 3000);
const MIN_STEP = .3;
// 取像：每張穩定 0.3 s ＋曝光 0.1 s；取像門擴散光 0.4 s ＋四向光 4 × 0.2 s；轉台 90° 1.0 s
export const SHOT = .4, GATE_DIFFUSE = .4, GATE_PS = .8, TABLE_90 = 1.0;
// 托盤離支撐面的間隙（叉齒進出時）
const GAP = 15;
// 料車 A 的三格：N−1 放回 5、N 原本在 6、N+1 在 7
export const SLOTS = { A: 5, B: 6, C: 7 };

// ---------------------------------------------------------------- 拍照位姿
// 產品座標（notebook root：原點在機身底面上 3.25 mm 的中心，y 朝上）→ 世界座標：轉台中心、轉角 θ
export const PRODUCT_Y = nestTrayY + TRAY_TO_PRODUCT + 3.25;
const FACES = [
  { id: 'B', theta: 0, n: [0, 0, -1], half: NB.D / 2 + .5, label: '後側 B 面' },
  { id: 'R', theta: 90, n: [1, 0, 0], half: NB.W / 2 + .5, label: '右側 R 面' },
  { id: 'F', theta: 180, n: [0, 0, 1], half: NB.D / 2 + 8, label: '前側 F 面' },
  { id: 'L', theta: 270, n: [-1, 0, 0], half: NB.W / 2 + .5, label: '左側 L 面' },
];
export { FACES };
// 每一面的取像清單：u 是沿面的位置（產品座標，L/R 面是 z、B/F 面是 x）、y 是高度（產品座標）、
// d 是保護玻璃到面的距離（150 ＝ 工作距離；總覽拉遠）、pitch 由上往下俯角、yaw 左右斜拍
function shotsOf(face, doors) {
  // 總覽由上方 30° 俯拍、玻璃離面 260 mm（視野寬約 286 mm）：水平拉遠會太靠近手臂基座（內側死區）
  const list = [{ name: `${face.label} 總覽`, u: 0, y: 18, d: 260, pitch: 30, yaw: 0 }];
  if (face.id === 'F') for (const u of [-75, 75]) list.push({ name: `${face.label} ${u < 0 ? '左' : '右'}半近拍`, u, y: 18, d: 220, pitch: 15, yaw: 0 });
  for (const d of doors.filter(d => d.side === face.id)) {
    list.push({ name: `${d.id} ${d.sealed || d.id === 'HDD' ? '外觀／封印' : '連接器正視'}`, u: d.u, y: 14.5, d: WD, pitch: 15, yaw: 0, door: d.id });
    if (!d.sealed && d.id !== 'HDD') for (const yaw of [25, -25]) list.push({ name: `${d.id} 連接器斜拍 ${yaw > 0 ? '+' : '−'}25°`, u: d.u, y: 14.5, d: WD, pitch: 15, yaw, door: d.id });
  }
  return list;
}
const rotY = (v, th) => v.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), th);
function poseOf(face, s) {
  const n = new THREE.Vector3(...face.n), th = face.theta * D2R;
  // 面上的點（產品座標）：L/R 面沿 z、B/F 面沿 x
  const p = n.clone().multiplyScalar(face.half); if (Math.abs(n.x) > .5) p.z = s.u; else p.x = s.u; p.y = s.y;
  // 光軸：朝向面（−n），左右轉 yaw、再往下俯 pitch
  const h = rotY(n.clone().negate(), s.yaw * D2R);
  const dirL = h.multiplyScalar(Math.cos(s.pitch * D2R)).add(new THREE.Vector3(0, -Math.sin(s.pitch * D2R), 0));
  const C = new THREE.Vector3(L2.nestX, PRODUCT_Y, L2.backZ);
  const point = rotY(p, th).add(C), dir = rotY(dirL, th).normalize();
  // TCP 在鏡頭前工作距離處：面到玻璃 d → TCP ＝ 面上的點 − (d − WD) × 光軸
  return { target: point.clone().addScaledVector(dir, -(s.d - WD)), dir, name: s.name, face: face.id, door: s.door, point };
}
// 待命位（轉台轉動、換盤時）：TCP 在轉台中心後方 340 mm、高 1100，光軸斜向下看轉台；鏡頭離托盤掃掠圓（半徑 334）夠遠
export const READY_POSE = { target: new THREE.Vector3(L2.nestX, 1100, L2.backZ - 340), dir: new THREE.Vector3(0, -.45, 1).normalize(), name: '待命位', fresh: true };

// ---------------------------------------------------------------- 時間軸
export function createSequenceV2({ robot, doors }) {
  const tl = createTimeline();
  // 取放軸：t = 0 剛放完 N（上層叉縮回、叉座在 735），下層叉拿著 N−1
  const yPlaced = nestTrayY - GAP - H.forkDY;             // 上層叉放完後的叉座高度（上層叉齒頂面在支柱頂下 15 mm）
  const hd = tl.track('handler', { x: L2.nestX, y: yPlaced, fu: 0, fl: 0, A: 'lo', B: 'nest', C: 'cart:' + SLOTS.C });
  const gate = tl.track('gate', { mode: 'off' });
  const table = tl.track('table', { theta: 0 });
  const arm = tl.track('robot', { from: READY_POSE, to: READY_POSE, u: 1, flash: false });

  // 取放軸的動作：同時動 X 與 Z 的移動、伸縮叉、升降（含歸屬切換）
  let cur = { ...hd.base };
  const add = (dur, values, o) => { const s = hd.add(Math.max(MIN_STEP, dur), values, o); cur = { ...cur, ...values }; return s; };
  const move = (x, y, o) => add(Math.max(xTime(x - cur.x), yTime(y - cur.y)), { x, y }, o);
  const fork = (key, z, o) => add(forkTime(z - cur[key]), { [key]: z }, o);
  const lift = (dy, change, o) => {   // 先移動 GAP 貼齊、切換歸屬、再移動 GAP
    add(yTime(GAP), { y: cur.y + Math.sign(dy) * GAP }, o);
    add(yTime(GAP), { y: cur.y + Math.sign(dy) * GAP, ...change }, { ...o, action: '' });
  };
  const cartX = L2.cartX[0];
  // 1. N−1 放回料車 A 第 5 格（下層叉）
  move(cartX, slotY(SLOTS.A) + GAP, { action: 'N−1 送回料車 A 第 5 格', sub: '下層叉載已檢托盤', station: 3 });
  fork('fl', H.reachF, { action: '下層叉伸入料車', station: 3 });
  lift(-1, { A: 'cart:' + SLOTS.A }, { action: '放下托盤到導軌', station: 3 });
  fork('fl', 0, { action: '下層叉縮回', station: 3 });
  // 2. 取第 7 格的 N+1（上層叉）
  move(cartX, slotY(SLOTS.C) - GAP - H.forkDY, { action: '取 N+1：料車 A 第 7 格', sub: '上層叉對準托盤底下 15 mm', station: 0 });
  fork('fu', H.reachF, { action: '上層叉伸入料車', station: 0 });
  lift(1, { C: 'up' }, { action: '上層叉托起托盤', station: 0 });
  fork('fu', 0, { action: '上層叉縮回', station: 0 });
  // 3. 取像門：頂視＋底視（擴散光、四向光）
  move(L2.gateX, L2.gateY - H.forkDY, { action: '送到取像門', sub: '托盤底面 900', station: 1 });
  fork('fu', -H.reachB, { action: '托盤伸入取像門', station: 1 });
  gate.add(GATE_DIFFUSE, { mode: 'diffuse' }, { at: hd.t, action: '頂視＋底視：擴散光取像', station: 1, ease: linear });
  gate.add(GATE_PS, { mode: 'ps' }, { action: '頂視＋底視：四向光（光度立體）', station: 1, ease: linear });
  gate.add(0, { mode: 'off' });
  hd.hold(gate.t);
  fork('fu', 0, { action: '托盤退出取像門', station: 1 });
  // 4. 到轉台旁等（下層叉齒在 N 的托盤底下 15 mm）
  move(L2.nestX, nestTrayY - GAP, { action: '到轉台旁待換盤', sub: '上層叉載 N+1', station: 3 });
  const handlerReady = hd.t;

  // ---- 手臂＋轉台：四面拍照 ----
  const allPoses = [READY_POSE];
  const faces = FACES.map(f => ({ face: f, poses: shotsOf(f, doors).map(s => poseOf(f, s)) }));
  for (const f of faces) allPoses.push(...f.poses, READY_POSE);
  robot.plan(allPoses);
  let last = READY_POSE;
  const go = (to, o = {}) => { const d = robot.moveTime(last, to); arm.add(d, { from: last, to, flash: false }, { ...o, motion: e => ({ u: e }) }); last = to; };
  const shoot = (p, o = {}) => arm.add(SHOT, { from: p, to: p, flash: true }, { ...o, motion: () => ({ u: 1 }), ease: linear });
  faces.forEach(({ face, poses }, i) => {
    if (i > 0) {
      // 退到待命位後轉台才轉
      go(READY_POSE, { action: '手臂退到待命位', station: 2 });
      table.add(TABLE_90, { theta: face.theta * D2R }, { at: arm.t, action: `轉台轉到 ${face.theta}°：${face.label}朝向手臂`, station: 2 });
      arm.hold(table.t);
    }
    for (const p of poses) { go(p, { action: p.name, sub: `${face.label} · 移動`, station: 2 }); shoot(p, { action: '', sub: `${face.label} · 取像` }); }
  });
  go(READY_POSE, { action: '手臂退到待命位', station: 2 });
  table.add(TABLE_90, { theta: 2 * Math.PI }, { at: arm.t, action: '轉台回到 0°（換盤方向）', station: 2 });
  const inspected = table.t;

  // ---- 5. 換盤：等轉台回正、手臂退開 ----
  hd.hold(Math.max(handlerReady, inspected));
  fork('fl', -H.reachB, { action: '換盤：下層叉伸到 N 底下', station: 3 });
  lift(1, { B: 'lo' }, { action: '下層叉托起 N', station: 3 });
  fork('fl', 0, { action: '下層叉縮回（N 出檢測位）', station: 3 });
  move(L2.nestX, nestTrayY + GAP - H.forkDY, { action: '叉座下降：N+1 對準轉台支柱', station: 3 });
  fork('fu', -H.reachB, { action: '上層叉伸入：N+1 到轉台上方', station: 3 });
  lift(-1, { C: 'nest' }, { action: '放下 N+1 到轉台支柱', station: 3 });
  const placed = hd.t;
  fork('fu', 0, { action: '上層叉縮回，下一台開始檢測', station: 3 });

  const total = tl.total;
  return { tl, total, placed, handlerReady, inspected, faces, allPoses, events: timelineEvents(tl), stationStart: tl.stationStart,
    shots: faces.reduce((n, f) => n + f.poses.length, 0) };
}
