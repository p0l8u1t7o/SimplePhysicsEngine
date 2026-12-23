// 物理（core/physics 烘焙）：載入時烘焙一次，之後只取樣。對應 .studio/plan/physics.json 標 use:true 的項目：
//   1. 物料流（滾筒線同時 3 台：升降台、B1、B2）：止擋撞擊後的回彈、相鄰件最小間距、每台通過時間（flowStats＋自算）
//   2. 夾持滑移：#2 從 B2 夾起、PTP 到插入起點、推入 1～3 段（撥爪放開前），伺服器在夾具座標裡的滑移（analysis.slip）
//   3. 推墊防竄：撥爪、側夾放開後（推入 4、滑座收回、推入 5），推墊減速時伺服器會不會和推墊分離
//   4. 懸垂線：閥島（前臂）→ 夾具 I/O 盒 JB5 的氣管與訊號線束（rope.js），整段排程的伸長率、下垂、離機櫃前緣的距離
// 剛體 1～3 只做分析（不放進畫面，畫面上的伺服器照排程動）；懸垂線放進畫面。
// 近似與假設（數值待量測，都是示意）：
//   - 伺服器當成 900 × 高（2U 88.9／1U 44.45）× 485 的實心方塊、40 kg；滾筒當成定速皮帶（摩擦帶動，300 mm/s，和排程同一個上限）；升降台滾輪停止時當成固定面。
//   - 托板 ESD UHMW-PE 摩擦 0.25、側夾 POM 0.3、推墊 POM 0.3；側夾每側 150 N（AirTAC 缸徑 20、0.5 MPa 約 157 N）。
//   - 推入時滑軌的拖曳力用等效摩擦 0.03（約 12 N）代表（待量測）。
// 時間函式只用排程取樣（多項式與內插），沒有 Math.random 或時間（決定性：重烘雜湊相同）。
import { bake, bodySampler } from '@core/physics/physics.js';
import { flowStats } from '@core/physics/analysis.js';
import { bakeRope, ropeStats, ropeSampler } from '@core/physics/rope.js';
import * as THREE from 'three';
import { K } from '@core/models/robots/nachi-sra166.js';
import { SERVER, CONV, B1, B2, LIFT, RACK_X, GRIP, JB5 } from './layout.js';
import { VCAP } from './sequence.js';

const KG = 40;
const density = () => KG / (SERVER.L * SERVER.H * SERVER.W * 1e-9);           // kg/m³（2U 約 1031）
const serverItem = (friction = .3) => ({ name: '伺服器', shape: 'box', size: [SERVER.L, SERVER.H, SERVER.W], density: density(), friction, restitution: 0, color: 0x3a4048 });
export const BELT_V = VCAP.roller;                                             // 滾筒線速度 mm/s（示意，和排程同一個上限）
export const CLAMP_N = GRIP.clampN, DRAG_MU = .03;
const STOP1 = B1.front + SERVER.L + 8, STOP2 = B2.front + SERVER.L + 8;       // 止擋片前緣（伺服器尾端停在這裡前 8 mm 內）
// B1 止擋放行 S1_DOWN～S1_UP；第 2 台在止擋升起後才進 B1（300 mm/s 時第 1 台要約 3.3 s 才完全通過止擋）
const S1_DOWN = 1.2, S1_UP = 4.6, S2_T = 5.1, S3_T = 6, FLOW_S = 10;

// ---------------------------------------------------------------- 1. 物料流
export function flowSpec() {
  const top = CONV.top, z = CONV.z, H2 = SERVER.H / 2, blade = () => ({ shape: 'box', size: [20, 60, 300], friction: .6 });
  // B1 止擋放行 S1_DOWN～S1_UP（第 1 台往 B2）。B1 停留只取 0.9 s：Rapier 靜止約 2 s 的物體會休眠，止擋降下也不會再被滾筒帶動；
  // 停留長短不影響撞擊、間距與輸送時間
  const s1Down = S1_DOWN, s1Up = S1_UP;
  return {
    name: '物料流（滾筒線 3 台）', duration: FLOW_S, seed: 1, prediction: 2,
    statics: [
      { id: '升降台（滾輪停止）', size: [1040, 30, 600], pos: [(LIFT.plateHome + 2190) / 2 - 20, top - 15, z], friction: .6 },
      { id: 'B2 止擋', ...blade(), pos: [STOP2 + 10, top + 30, z] },
    ],
    conveyors: [
      { id: 'B1 區滾筒', size: [STOP1 + 12 - CONV.x0, 30, CONV.width], pos: [(CONV.x0 + STOP1 + 12) / 2, top - 15, z], speed: BELT_V, friction: .6 },
      { id: 'B2 區滾筒', size: [CONV.x1 - STOP1 - 12, 30, CONV.width], pos: [(STOP1 + 12 + CONV.x1) / 2, top - 15, z], speed: BELT_V, friction: .6 },
    ],
    kinematics: [{
      id: 'B1 止擋', shape: 'box', size: [20, 60, 300], friction: .6,
      // 放行時下降 70 mm、同時往前退 200 mm（0.25 s，比滾筒快）：只往下抽時 Rapier 會沿用舊接觸點，伺服器停在原地不走
      // （core README「已知行為」）；升起前先在低位退回原位，再升起擋下一台
      pose: t => {
        let dx = 0, dy = 0;
        if (t >= s1Down && t < s1Up) { const u = Math.min(1, (t - s1Down) / .25); dx = 200 * u; dy = 70 * u; }
        else if (t >= s1Up && t < s1Up + .5) { const u = (t - s1Up) / .25; dx = u < 1 ? 200 * (1 - u) : 0; dy = u < 1 ? 70 : 70 * (1 - (u - 1)); }
        return { pos: [STOP1 + 10 + dx, top + 30 - dy, z], rot: [0, 0, 0] };
      },
    }],
    // 進 B1 的那一刻（整台已離開升降台）以線速度投入；第 3 台停在升降台上等 B1 空出
    drops: [
      { id: 's1', t: 0, pos: [CONV.x0 + 10 + SERVER.L / 2, top + H2 + .5, z], velocity: [BELT_V, 0, 0], item: serverItem(.5) },
      { id: 's2', t: S2_T, pos: [CONV.x0 + 10 + SERVER.L / 2, top + H2 + .5, z], velocity: [BELT_V, 0, 0], item: serverItem(.5) },
      { id: 's3', t: S3_T, pos: [LIFT.plateHome + 1.5 + SERVER.L / 2, top + H2 + .5, z], velocity: [0, 0, 0], item: serverItem(.5) },
    ],
  };
}
export function flowResult(b) {
  const at = id => bodySampler(b, id), dt = 1 / b.hz, n = Math.round(b.duration * b.hz);
  const tail = (s, t) => { const p = s(t); return p.visible ? p.pos[0] + SERVER.L / 2 : NaN; };
  // 回彈：尾端到止擋後的最大後退量；停止位置：結束時尾端離止擋片的距離；最小間距：相鄰兩台前後緣
  const S = ['s1', 's2', 's3'].map(at);
  let bounce1 = 0, bounce2 = 0, gap = Infinity, arrive = null;
  let peak1 = -Infinity, peak2 = -Infinity;
  for (let f = 0; f <= n; f++) {
    const t = f * dt, a = tail(S[0], t), c = tail(S[1], t), d = tail(S[2], t);
    if (t < S1_DOWN) { peak1 = Math.max(peak1, a); bounce1 = Math.max(bounce1, peak1 - a); }
    if (t > S2_T && t < FLOW_S) { peak2 = Math.max(peak2, c); bounce2 = Math.max(bounce2, peak2 - c); }
    if (arrive === null && t > S1_DOWN && a >= STOP2 - 12) arrive = t;
    if (!isNaN(a) && !isNaN(c)) gap = Math.min(gap, (a - SERVER.L) - c);
    if (!isNaN(c) && !isNaN(d)) gap = Math.min(gap, (c - SERVER.L) - d);
  }
  const end = b.duration, fs = flowStats(b, { axis: 'x', at: STOP1 + 100 });
  return {
    bounceB1: +bounce1.toFixed(2), bounceB2: +Math.max(bounce2, 0).toFixed(2),
    restB1: +(STOP1 - tail(S[1], end)).toFixed(2), restB2: +(STOP2 - tail(S[0], end)).toFixed(2),
    minGap: +gap.toFixed(0), b1ToB2: arrive === null ? null : +(arrive - S1_DOWN).toFixed(2), passed: fs?.count ?? null,
  };
}

// ---------------------------------------------------------------- 2.／3. 夾持滑移、推墊防竄（夾具軌跡取自排程的 TCP 位置）
const ev = (tl, re, after) => tl.events.find(e => e.track === 'robot' && e.start >= after - 1e-6 && re.test(e.action));
function tcpPath(seq, t0) {
  const rt = seq.rt, P0 = rt.sample(t0);
  return t => { const R = rt.sample(t0 + t); return { p: [R.tx - P0.tx, R.ty - P0.ty, R.tz - P0.tz], R }; };
}
// 夾持的拘束方式（提案）：X 由推墊（−X）與拉扣撥爪（扣住藍色拉扣後緣，+X）正向卡住；Z 由基準側 POM 墊（−Z，剛性）與活動側 PU 墊；
// Y 由托板＋支撐梁托住。模擬用剛性的治具（kinematics）代表這些面，伺服器帶左右拉扣凸塊（複合形狀）；拉扣行程（撥爪往前拉 15 mm）不模擬。
// 活動側（+Z）其實是氣缸力控：伺服器往 +Z 加速時只靠缸力壓住，所以另外由軌跡算橫向最大加速度與需要的夾持力（gripNeed）。
// 範圍：夾起（取料台降下後）→ PTP 到插入起點 → 推入 1 段，到支撐梁收回前（之後尾段由機櫃中軌托住，不再是夾持問題）。
const serverWithLatch = friction => ({ ...serverItem(friction), shape: 'compound', parts: [
  { shape: 'box', size: [SERVER.L, SERVER.H, SERVER.W], pos: [0, 0, 0] },
  ...[-1, 1].map(s => ({ shape: 'box', size: [SERVER.latchW, 14, 2], pos: [SERVER.latchX - SERVER.L / 2, 0, s * (SERVER.W / 2 + 1)] })),
] });
function gripSpec(seq) {
  const { tl, marks } = seq, g = ev(tl, /^C 夾持/, marks.start2), end = ev(tl, /^C 支撐梁收回/, g.start);
  const t0 = g.start + g.dur + .8, D = +(end.start - t0).toFixed(3), P = tcpPath(seq, t0);
  const at = (t, dx, dy, dz = 0) => { const { p } = P(t); return [p[0] + dx, p[1] + dy, p[2] + dz]; };
  const off = t => -400 * (1 - P(t).R.slide), open = t => 40 * P(t).R.clamp;
  const box = (id, size, friction, f) => ({ id, shape: 'box', size, friction, pose: t => ({ pos: f(t), rot: [0, 0, 0] }) });
  return {
    spec: {
      name: '夾持滑移（B2 → 插入 1 段）', duration: D, seed: 2, prediction: 2,
      kinematics: [
        box('托板（UHMW）', [200, 10, 400], .25, t => at(t, 100 + off(t), -SERVER.H / 2 - 5)),
        box('支撐梁尖端（PU）', [28, 10, 52], .6, t => at(t, 216 + 400 * P(t).R.beam + off(t), -SERVER.H / 2 - 5)),
        box('推墊（POM）', [8, 30, 370], .3, t => at(t, -4, 10)),
        box('基準側夾墊（POM）', [90, 60, 9.5], .3, t => at(t, 65 + off(t), 0, -(SERVER.W / 2 + 4.75 + open(t)))),
        box('活動側夾墊（PU）', [90, 60, 9.5], .6, t => at(t, 65 + off(t), 0, SERVER.W / 2 + 4.75 + open(t))),
        // 撥爪貼住拉扣後緣（實機是撥爪往前拉住拉扣，X 方向有預壓；拉扣行程本身不模擬）
        ...[-1, 1].map(s => box(`拉扣撥爪 ${s}`, [14, 20, 32], .6, t => at(t, SERVER.latchX + SERVER.latchW / 2 + 7 + off(t), 0, s * (259 + 25 * (1 - P(t).R.claw))))),
      ],
      drops: [{ id: 'server', t: 0, pos: at(0, SERVER.L / 2, .2), velocity: [0, 0, 0], item: serverWithLatch(.25) }],
    },
    window: [t0, end.start], P,
  };
}
// 橫向（夾持方向 Z）最大加速度與需要的活動側夾持力（m·a，不含安全係數）
function gripNeed(P, D) {
  const h = .01; let az = 0, ax = 0;
  for (let t = h; t < D - h; t += h) {
    const a = P(t - h).p, b = P(t).p, c = P(t + h).p;
    az = Math.max(az, Math.abs((a[2] - 2 * b[2] + c[2]) / (h * h)) / 1000);
    ax = Math.max(ax, Math.abs((a[0] - 2 * b[0] + c[0]) / (h * h)) / 1000);
  }
  return { az: +az.toFixed(2), ax: +ax.toFixed(2), needN: Math.round(KG * az) };
}
// 滑移：伺服器相對托板（夾具）的位移；夾具全程不轉，直接用位置差（analysis.slip 對夾爪載具算出異常大的值，改自己算）
export function gripResult(b, w) {
  const s = bodySampler(b, 'server'), k = bodySampler(b, '推墊（POM）'), dt = 1 / b.hz, n = Math.round(b.duration * b.hz), f0 = Math.round(.6 * b.hz);
  const rel = t => { const a = s(t).pos, c = k(t).pos; return [a[0] - c[0], a[1] - c[1], a[2] - c[2]]; };
  const r0 = rel(f0 * dt); let max = 0, last = 0;
  for (let f = f0; f <= n; f++) { const r = rel(f * dt); last = Math.hypot(r[0] - r0[0], r[1] - r0[1], r[2] - r0[2]); max = Math.max(max, last); }
  return { max: +max.toFixed(3), final: +last.toFixed(3), window: w.map(v => +v.toFixed(1)) };
}

function pushSpec(seq) {
  const { tl, marks } = seq, a = ev(tl, /^C 推入 4/, marks.start2), b = ev(tl, /^C 推入 5/, a.start);
  const t0 = a.start, D = +(b.start + b.dur + .5 - t0).toFixed(3), P = tcpPath(seq, t0);
  const at = (t, dx, dy) => { const { p } = P(t); return [p[0] + dx, p[1] + dy, p[2]]; };
  return {
    spec: {
      name: '推墊防竄（推入 4、5 段）', duration: D, seed: 3,
      statics: [{ id: '中軌（等效拖曳）', size: [3000, 20, SERVER.W], pos: [1000, -SERVER.H / 2 - 10, 0], friction: DRAG_MU, frictionCombine: 'min' }],
      kinematics: [{ id: '推墊', shape: 'box', size: [8, 30, 370], friction: .3, pose: t => ({ pos: at(t, -4, 10), rot: [0, 0, 0] }) }],
      drops: [{ id: 'server', t: 0, pos: at(0, SERVER.L / 2 + .3, .3), velocity: [0, 0, 0], item: serverItem(DRAG_MU) }],
    },
    window: [t0, t0 + D],
  };
}
export function pushResult(b, w) {
  const s = bodySampler(b, 'server'), k = bodySampler(b, '推墊'), dt = 1 / b.hz, n = Math.round(b.duration * b.hz);
  let gap = 0, gapAt = 0, peakDec = 0, v0 = null, x0 = null;
  for (let f = 1; f <= n; f++) {
    const t = f * dt, sx = s(t).pos[0] - SERVER.L / 2, kx = k(t).pos[0] + 4, g = sx - kx;
    if (g > gap) { gap = g; gapAt = t; }
    const v = x0 === null ? 0 : (kx - x0) / dt;
    if (v0 !== null) peakDec = Math.max(peakDec, (v0 - v) / dt);
    v0 = x0 === null ? null : v; x0 = kx;
  }
  return { maxGap: +gap.toFixed(2), at: +(w[0] + gapAt).toFixed(1), padDecel: +(peakDec / 1000).toFixed(3), window: w.map(v => +v.toFixed(1)) };
}

// ---------------------------------------------------------------- 4. 懸垂線（閥島 → 夾具 I/O 盒 JB5）
export const ROPE_R = 14;                                                      // 管線束半徑
export function ropeSpec(robot, seq, total) {
  const HZ = 20, N = Math.ceil(total * HZ) + 1, fy = K.foreOff + 118;
  const A = new Float64Array(N * 3), B = new Float64Array(N * 3), C = new Float64Array(N * 3), E = new Float64Array(N * 3), Gc = new Float64Array(N * 3);
  const v = new THREE.Vector3(), j3 = robot.arm.j.j3, j4 = robot.arm.j.j4, G = robot.G;
  const jb5Top = [JB5.at[0], JB5.at[1] + JB5.size[1] / 2, JB5.at[2]];         // 線尾端點：夾具 I/O 盒 JB5 頂面中心
  let maxD = 0;
  for (let i = 0; i < N; i++) {
    const R = seq.rt.sample(i / HZ);
    robot.setBase(R.bx); robot.setJoints(R);
    j3.updateWorldMatrix(true, false); G.updateWorldMatrix(true, false); j4.updateWorldMatrix(true, false);
    v.set(770, fy + 60, 0).applyMatrix4(j3.matrixWorld); A.set([v.x, v.y, v.z], i * 3);          // 閥島前端頂面出線口
    const ax = v.x, ay = v.y, az = v.z;
    v.set(...jb5Top).applyMatrix4(G.matrixWorld); B.set([v.x, v.y, v.z], i * 3);                 // JB5 頂面
    maxD = Math.max(maxD, Math.hypot(v.x - ax, v.y - ay, v.z - az));
    v.set(225, K.foreOff, 0).applyMatrix4(j3.matrixWorld); C.set([v.x, v.y, v.z], i * 3);        // 前臂根部
    v.set(0, 0, 0).applyMatrix4(j4.matrixWorld); E.set([v.x, v.y, v.z], i * 3);                  // 手腕 J4
    v.set(-175, 160, 0).applyMatrix4(G.matrixWorld); Gc.set([v.x, v.y, v.z], i * 3);             // 夾具本體中心
  }
  const lerpOf = arr => t => { const f = Math.max(0, Math.min(N - 1, t * HZ)), i = Math.min(N - 2, Math.floor(f)), u = f - i, o = i * 3; return [0, 1, 2].map(c => arr[o + c] * (1 - u) + arr[o + 3 + c] * u); };
  const length = Math.ceil(maxD * 1.45 / 50) * 50;                             // 兩端最遠距離 × 1.45（餘長：PTP 1.2 m/s 時線會甩、繞過前臂）
  return {
    name: '閥島→夾具 管線束', length, segments: 24, radius: ROPE_R, duration: total, dt: 1 / 120, iterations: 6, bend: .3, minBendRadius: 60,
    anchors: [{ at: 0, pos: lerpOf(A) }, { at: 1, pos: lerpOf(B) }],
    colliders: [
      { shape: 'plane', y: 0 },
      // 前臂（膠囊）。夾具本體不當碰撞體：線束出口就在本體頂面，1.2 m/s 的 PTP 時本體推擠節點會讓伸長率瞬間衝到 9～12%（假象）
      { shape: 'capsule', a: lerpOf(C), b: lerpOf(E), r: 130 },
    ],
  };
}
export function ropeResult(rope, total) {
  const st = ropeStats(rope), at = ropeSampler(rope);
  let maxX = -Infinity;
  for (let t = 0; t <= total; t += .25) for (const q of at(t)) maxX = Math.max(maxX, q[0]);
  return { length: rope.spec.length, stretch: +(st.maxStretch * 100).toFixed(2), sag: st.maxSag, minY: +st.minY.toFixed(0), rackClear: +(RACK_X - maxX).toFixed(0) };
}

// ---------------------------------------------------------------- 對外
export async function bakeAll({ robot, seq, total }) {
  const t0 = Date.now();
  const flow = await bake(flowSpec());
  const g = gripSpec(seq), grip = await bake(g.spec), need = gripNeed(g.P, g.spec.duration);
  const p = pushSpec(seq), push = await bake(p.spec);
  const rope = bakeRope(ropeSpec(robot, seq, total));
  const results = { flow: flowResult(flow), grip: { ...gripResult(grip, g.window), ...need }, push: pushResult(push, p.window), rope: ropeResult(rope, total), ms: Date.now() - t0 };
  return { list: [flow, grip, push, rope], rope, results };
}
