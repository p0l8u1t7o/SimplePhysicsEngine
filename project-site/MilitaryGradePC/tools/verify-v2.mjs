// 修訂方案 v2（?layout=v2）的站內檢查：手臂可達、節拍、托盤交接不跳動、動作先後條件、取像時的鏡頭淨空與取景、
// 物理合理性（驅動規格、防滑、伸縮叉撓度、手臂關節速度）。
// 由 project.json 的 checks.quick 執行（core/tools/run.mjs 會加上 register）。結果寫到 review/verify-v2.json。
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';
import { minimumGap } from '@core/verify/clearance.mjs';
import { createProject } from '../web/js/project.js';
import { READY_POSE, SHOT, DRIVE } from '../web/js/v2/sequence.js';
import { L2, LOAD } from '../web/js/v2/cell.js';
import { NB } from '../web/js/notebook.js';
import { JOINTS, JOINT_SPEED } from '@core/models/robots/denso-vs068.js';

const scene = new THREE.Scene(), p = await createProject({ scene, headless: true, layout: 'v2' });
const { sequence: seq, timeline: tl, robot, trays } = p;
const failures = [], report = {};
const fail = (what, info = {}) => failures.push({ what, ...info });

// 1. 每個拍照位姿都解得到（位置 < 0.5 mm、姿態 < 0.2°）
let worst = { position: 0, angle: 0, name: '' };
for (const pose of seq.allPoses) { const c = robot.solve(pose); if (c.position > worst.position) worst = { position: c.position, angle: c.angle, name: pose.name }; if (c.position > .5 || c.angle > .2) fail('位姿解不到', { pose: pose.name, position: c.position, angle: c.angle }); }
report.reach = { poses: seq.allPoses.length, worst };

// 2. 節拍在設計目標內（規劃書 ≤ 75 s）
report.cycle = { takt: +seq.total.toFixed(2), inspected: +seq.inspected.toFixed(2), handlerReady: +seq.handlerReady.toFixed(2), shots: seq.shots };
if (seq.total > 75) fail('節拍超過 75 s', report.cycle);

// 3. 托盤歸屬切換的前後，托盤位置不跳動（< 0.5 mm）；任何時刻托盤都有支撐（料車、叉、轉台）
const hs = tl.tracks.handler.steps, pos = k => trays[k].group.getWorldPosition(new THREE.Vector3());
let switches = 0;
for (let i = 1; i < hs.length; i++) for (const k of ['A', 'B', 'C']) {
  if (hs[i].end[k] === hs[i - 1].end[k]) continue;
  switches++;
  const t = hs[i].start; p.apply(t - 1e-4); const a = pos(k); p.apply(t + 1e-4); const b = pos(k);
  if (a.distanceTo(b) > .5) fail('托盤交接跳動', { tray: k, t, jump: a.distanceTo(b) });
}
report.handoffs = switches;
if (switches !== 4) fail('托盤交接次數不是 4（N−1 放回、N+1 取出、N 取下、N+1 放上）', { switches });

// 4. 動作先後：換盤（下層叉伸入）要在轉台回正、手臂回待命位之後；轉台轉動時手臂在待命位；取像時手臂靜止
const swap = hs.find(s => s.action.startsWith('換盤'));
if (!(swap.start >= seq.inspected - 1e-6)) fail('轉台未回正就換盤', { swap: swap.start, inspected: seq.inspected });
const rs = tl.tracks.robot.steps;
for (const ts of tl.tracks.table.steps) for (const t of [ts.start, ts.start + ts.dur / 2, ts.start + ts.dur - 1e-6]) {
  const r = tl.sample(t).robot; if (r.to !== READY_POSE || r.from !== READY_POSE && r.u < 1 - 1e-6) fail('轉台轉動時手臂不在待命位', { t });
}
for (const s of rs) if (s.end.flash && s.end.from !== s.end.to) fail('移動中取像', { action: s.action, t: s.start });
const swapEnd = seq.total;
for (let t = swap.start; t <= swapEnd; t += .1) { const r = tl.sample(t).robot; if (r.to !== READY_POSE) fail('換盤時手臂不在待命位', { t }); }

// 5. 取像時：鏡頭（環形光、鏡頭、保護玻璃）與托盤、產品的淨空 ≥ 10 mm；面上的取像點落在畫面中央 20% 內
const optics = robot.toolParts, solid = [];
for (const k of ['B']) trays[k].group.traverse(o => { if (o.isMesh && !(o.material?.transparent && o.material.depthWrite === false)) solid.push(o); });
let minGap = Infinity, minAt = '', maxOff = 0;
const cam = robot.inspectionCam, v = new THREE.Vector3();
for (const s of rs.filter(s => s.end.flash)) {
  p.apply(s.start + SHOT / 2);
  const g = minimumGap(optics, solid).gap; if (g < minGap) { minGap = g; minAt = s.end.to.name; }
  cam.updateMatrixWorld(true); cam.updateProjectionMatrix?.();
  v.copy(s.end.to.point).project(cam); const off = Math.max(Math.abs(v.x), Math.abs(v.y)); maxOff = Math.max(maxOff, off);
  if (off > .2 || v.z > 1) fail('取像點不在畫面中央', { shot: s.end.to.name, ndc: [v.x, v.y, v.z] });
}
report.optics = { minGap: +minGap.toFixed(1), at: minAt, maxCenterOffset: +maxOff.toFixed(3) };
if (minGap < 10) fail('鏡頭與托盤／產品淨空不足 10 mm', report.optics);

// 6. 物理合理性：取放軸各軸與轉台的峰值速度、加速度不超過驅動規格；手臂各軸峰值速度不超過型錄值；
//    叉上托盤、轉台上產品的慣性力不超過摩擦（PU μ 0.6、安全係數 1.5）；三段伸縮叉伸到最遠時的撓度
const MU_PU = .6, SF = 1.5, G = 9.81, slipLimit = MU_PU * G / SF;       // m/s²
const dt = .002, N = Math.floor(seq.total / dt);
const series = [];
for (let i = 0; i <= N; i++) { const st = tl.sample(i * dt); series.push({ h: st.handler, th: st.table.theta, q: robot.jointsAt(st.robot) }); }
const diff = (get, i) => [(get(i + 1) - get(i - 1)) / (2 * dt), (get(i + 1) - 2 * get(i) + get(i - 1)) / (dt * dt)];
const axes = { x: DRIVE.x, y: DRIVE.y, fu: DRIVE.fork, fl: DRIVE.fork };
const peak = Object.fromEntries(Object.keys(axes).map(k => [k, { v: 0, a: 0 }])), tablePeak = { w: 0, a: 0 };
let trayAcc = 0, trayAt = null, prodAcc = 0;
const qPeak = Object.fromEntries(JOINTS.map(n => [n, 0]));
const rProduct = Math.hypot(NB.W / 2, NB.D / 2) / 1000, rTray = Math.hypot(L2.tray.w / 2, L2.tray.d / 2) / 1000;
for (let i = 1; i < N; i++) {
  const acc = {};
  for (const k of Object.keys(axes)) {
    const [v, a] = diff(j => series[j].h[k], i); acc[k] = a;
    peak[k].v = Math.max(peak[k].v, Math.abs(v)); peak[k].a = Math.max(peak[k].a, Math.abs(a));
  }
  // 托盤在叉上：水平加速度（X 軸＋叉伸縮）
  for (const k of ['A', 'B', 'C']) {
    const own = series[i].h[k]; if (own !== 'up' && own !== 'lo' || series[i - 1].h[k] !== own || series[i + 1].h[k] !== own) continue;
    const ah = Math.hypot(acc.x, acc[own === 'up' ? 'fu' : 'fl']) / 1000; if (ah > trayAcc) { trayAcc = ah; trayAt = +(i * dt).toFixed(2); }
  }
  const [w, al] = diff(j => series[j].th, i);
  tablePeak.w = Math.max(tablePeak.w, Math.abs(w)); tablePeak.a = Math.max(tablePeak.a, Math.abs(al));
  prodAcc = Math.max(prodAcc, rProduct * Math.hypot(al, w * w));
  for (const n of JOINTS) qPeak[n] = Math.max(qPeak[n], Math.abs(diff(j => series[j].q[n], i)[0]));
}
const tol = 1.02;
for (const [k, spec] of Object.entries(axes)) if (peak[k].v > spec.v * tol || peak[k].a > spec.a * tol) fail('取放軸超過驅動規格', { axis: k, ...peak[k], spec });
if (tablePeak.w > DRIVE.table.v * tol || tablePeak.a > DRIVE.table.a * tol) fail('轉台超過驅動規格', { ...tablePeak, spec: DRIVE.table });
if (trayAcc > slipLimit) fail('叉上托盤的水平加速度超過防滑上限', { trayAcc, slipLimit, t: trayAt });
if (prodAcc > slipLimit) fail('轉台上產品的加速度超過防滑上限', { prodAcc, slipLimit });
// 手臂：共用模型的 JOINT_SPEED 是型錄值的 50%
const catalog = n => JOINT_SPEED[n] / .5, qRatio = Object.fromEntries(JOINTS.map(n => [n, +(qPeak[n] / catalog(n)).toFixed(3)]));
for (const n of JOINTS) if (qRatio[n] > 1) fail('手臂關節速度超過型錄值', { joint: n, ratio: qRatio[n] });
// 三段伸縮叉撓度（懸臂、集中負載在托盤中心；叉齒＋中段兩層疊合、只算各自的慣性矩，保守）
const H = L2.handler, E = 210000, b = H.prongW, t3 = H.stageT, I = 2 * b * t3 ** 3 / 12;
const F = (LOAD.tray + LOAD.product) * G / 2, Lc = H.reachB;
const deflection = F * Lc ** 3 / (3 * E * I);
if (deflection > 2) fail('伸縮叉撓度超過 2 mm', { deflection });
report.physics = {
  drive: Object.fromEntries(Object.entries(peak).map(([k, p]) => [k, { v: +p.v.toFixed(1), a: +p.a.toFixed(0), spec: axes[k] }])),
  table: { w: +tablePeak.w.toFixed(3), a: +tablePeak.a.toFixed(2), spec: DRIVE.table, productCornerAcc: +prodAcc.toFixed(2), trayCornerAcc: +(rTray * Math.hypot(DRIVE.table.a, DRIVE.table.v ** 2)).toFixed(2), locatorForceN: +((LOAD.tray + LOAD.product) * rTray * Math.hypot(DRIVE.table.a, DRIVE.table.v ** 2)).toFixed(1) },
  trayOnFork: { acc: +trayAcc.toFixed(2), slipLimit: +slipLimit.toFixed(2), safety: +(MU_PU * G / trayAcc).toFixed(2), t: trayAt },
  forkDeflection: { mm: +deflection.toFixed(2), loadN: +F.toFixed(1), reach: Lc, stageT: t3 },
  armJointSpeedRatio: qRatio,
};

// 7. 倒序取樣一致（任意跳播得到同一狀態）
const snap = t => { p.apply(t); return JSON.stringify([robot.q, ...['A', 'B', 'C'].map(k => pos(k).toArray().map(x => +x.toFixed(4)))]); };
for (const t of [3.3, 12.1, 27.7]) { const a = snap(t); p.apply(seq.total); p.apply(0); if (snap(t) !== a) fail('跳播後狀態不同', { t }); }

const ok = failures.length === 0;
writeFileSync(new URL('../review/verify-v2.json', import.meta.url), JSON.stringify({ ok, report, failures }, null, 2) + '\n');
console.log(JSON.stringify({ ok, report, failures: failures.slice(0, 20) }, null, 2));
if (!ok) process.exitCode = 1;
