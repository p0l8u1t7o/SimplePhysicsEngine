// 修訂方案 v2（?layout=v2）的站內檢查：手臂可達、節拍、托盤交接不跳動、動作先後條件、取像時的鏡頭淨空與取景。
// 由 project.json 的 checks.quick 執行（core/tools/run.mjs 會加上 register）。結果寫到 review/verify-v2.json。
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync } from 'node:fs';
import { minimumGap } from '@core/verify/clearance.mjs';
import { createProject } from '../web/js/project.js';
import { READY_POSE, SHOT } from '../web/js/v2/sequence.js';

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

// 6. 倒序取樣一致（任意跳播得到同一狀態）
const snap = t => { p.apply(t); return JSON.stringify([robot.q, ...['A', 'B', 'C'].map(k => pos(k).toArray().map(x => +x.toFixed(4)))]); };
for (const t of [3.3, 12.1, 27.7]) { const a = snap(t); p.apply(seq.total); p.apply(0); if (snap(t) !== a) fail('跳播後狀態不同', { t }); }

const ok = failures.length === 0;
writeFileSync(new URL('../review/verify-v2.json', import.meta.url), JSON.stringify({ ok, report, failures }, null, 2) + '\n');
console.log(JSON.stringify({ ok, report, failures: failures.slice(0, 20) }, null, 2));
if (!ok) process.exitCode = 1;
