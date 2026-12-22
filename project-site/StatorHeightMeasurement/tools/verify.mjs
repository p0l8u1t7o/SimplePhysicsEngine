// 本專案自有檢查：製程規則（四個量測方案 × 兩種工件）。通用的干涉、閃爍、倒序一致由 core 統一檢查負責。
//   node --import ../../core/tools/register.mjs tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createProject } from '../web/js/project.js';
import { RATE, BOX, LAYOUT, PARTS, slot, capacity } from '../web/js/spec.js';
import { QB } from '../web/js/qc-box.js';
import { padOffset } from '../web/js/unloader.js';
import { bakeLane, laneStats } from '../web/js/physics.js';

const failures = [], rows = [], physics = {};
const r3 = v => typeof v === 'number' ? +v.toFixed(3) : v;
const W = o => o.getWorldPosition(new THREE.Vector3());
for (const plan of ['box-laser', 'box-vision', 'piece-laser', 'piece-vision']) for (const partKey of ['stator', 'rotor']) {
  const scene = new THREE.Scene(), p = await createProject({ scene, plan, part: partKey }), part = p.part, tag = `${plan}/${partKey}`;
  const fail = m => failures.push(`${tag}：${m}`);
  // 1. 下料：每顆取放 ≤ 沖壓節拍；放下那一刻吸住的工件中心＝鐵盒格位上方 1 mm（±0.1 mm）
  const un = p.unloader, U = LAYOUT.unloader;
  let maxErr = 0;
  for (let n = 1; n < 12; n++) {
    // 放下前一刻（release 標記前 0.01 s）
    const cy = p.unloaderCycle(n), t = cy.t + cy.marks.release - .01;
    if (cy.end > RATE.cycle) fail(`第 ${n} 顆取放 ${cy.end.toFixed(2)} s，超過沖壓節拍 ${RATE.cycle.toFixed(2)} s`);
    p.apply(t); scene.updateMatrixWorld(true);
    if (!un.tool.carried.visible) { fail(`第 ${n} 顆放下時吸盤沒有吸住工件`); continue; }
    // 放下那一刻：水平位置＝格位，離盒底 1 mm（吸盤浮動、離底釋放）
    const s = slot(part, capacity(part) - 12 + n), want = new THREE.Vector3(U.slots[U.fill] + s.x, U.conveyor.top + BOX.bottom + 1, U.conveyor.z + s.z);
    maxErr = Math.max(maxErr, W(un.tool.carried).distanceTo(want));
  }
  if (maxErr > .1) fail(`下料放置誤差 ${maxErr.toFixed(2)} mm`);
  // 1b. 整列單元：手臂吸盤對準物理落定的定位座工件（頂面吸盤點差 ≤ 1 mm）；吸起那一刻顯示的工件不跳（位置 ≤ 1.5 mm、角度 ≤ 2°）
  const lane = p.physics[0], f1 = lane.frames - 1;
  let padErr = 0, jump = 0, turn = 0;
  for (let k = 0; k < LAYOUT.lane.n; k++) {
    const B = lane.bodies.find(o => o.id === `L${k + 1}-B`), F = B.frames.subarray(f1 * 7, f1 * 7 + 7);
    const q = new THREE.Quaternion(F[3], F[4], F[5], F[6]), l = Math.hypot(F[4], F[6]);
    if (part.key === 'rotor') q.multiply(new THREE.Quaternion(0, -F[4] / l, 0, F[6] / l));   // 轉子是圓柱：繞自身軸的轉角不算（同 project.js 顯示）
    const pad = new THREE.Vector3(0, part.h / 2, padOffset(part)).applyQuaternion(q).add(new THREE.Vector3(F[0], F[1], F[2]));
    padErr = Math.max(padErr, pad.distanceTo(p.press.pickPad(k, padOffset(part))));
  }
  if (padErr > 1) fail(`取料點離定位座工件的吸盤點 ${padErr.toFixed(2)} mm`);
  for (let n = 6; n < 12; n++) {
    const c = p.unloaderCycle(n), tg = c.t + c.marks.grip, nest = scene.getObjectByName(`lane ${n % LAYOUT.lane.n + 1} nest part`);
    p.apply(tg - .002); scene.updateMatrixWorld(true);
    if (!nest.visible) { fail(`第 ${n} 顆吸起前定位座沒有工件`); continue; }
    const a = W(nest), qa = nest.getWorldQuaternion(new THREE.Quaternion());
    p.apply(tg + .002); scene.updateMatrixWorld(true);
    if (nest.visible || !un.tool.carried.visible) { fail(`第 ${n} 顆吸起時定位座與吸盤的工件交接不對`); continue; }
    jump = Math.max(jump, W(un.tool.carried).distanceTo(a)); turn = Math.max(turn, un.tool.carried.getWorldQuaternion(new THREE.Quaternion()).angleTo(qa) * 180 / Math.PI);
  }
  if (jump > 1.5 || turn > 2) fail(`吸起時工件跳動 ${jump.toFixed(2)} mm／${turn.toFixed(2)}°`);
  // 1c. 物理檢核（layoutChecks 的「物理」組）全部通過；數字寫進 review（工件相同的方案只記一次）
  for (const c of p.layoutChecks().filter(c => c.group === '物理')) if (!c.ok) fail(`物理：${c.name}（${c.value}）`);
  if (!physics[partKey]) {
    const L = p.physStats.lane, Bx = p.physStats.box;
    physics[partKey] = {
      bakeMs: p.physics.map(b => Math.round(b.stats.ms)), maxPenetration: p.physics.map(b => r3(b.stats.maxPenetration)), hash: p.physics.map(b => b.stats.hash),
      lane: { detect: L.rows.map(r => r3(r.detect)), rise: L.rows.map(r => r3(r.rise)), alarms: L.alarms, pinched: L.pinched, nestTilt: r3(L.nestTilt), exitSpeed: L.exitSpeed.map(r3), exitDx: L.exitDx.map(r3), exitYaw: r3(L.exitYaw), impact: r3(L.impact), feed: r3(L.feed), queued: r3(L.queued), maxTilt: r3(L.maxTilt), endTilt: r3(L.endTilt), endYaw: r3(L.endYaw), flipped: L.flipped, allQueued: L.allQueued, allSeated: L.allSeated },
      box: { maxDisp: r3(Bx.maxDisp), finalDisp: r3(Bx.finalDisp), maxTilt: r3(Bx.maxTilt), settle: r3(Bx.settle), minGap: r3(Bx.minGap), minRowGap: r3(Bx.minRowGap), pre: p.physics[1].bodies.length },
      pickPadErr: r3(padErr), pickJump: r3(jump), pickTurn: r3(turn),
    };
  }
  // 2. 量測產能 ≥ 沖壓產出
  const rate = 60 / (p.cycleQc / p.cap);
  if (rate < RATE.perMin) fail(`量測產能 ${rate.toFixed(1)} 顆／分 < ${RATE.perMin}`);
  // 3. 整盒：基準板壓下時接觸面＝工件頂面；翻轉後基準板座框架落在定位墊上（905 mm）
  if (p.plan.mode === 'box') {
    const tl = p.timeline, fl = tl.tracks.flip.steps, st = p.station;
    const down = fl.find(s => /下降/.test(s.action) && s.end.pl === 0);
    p.apply(down.start + down.dur + .01); scene.updateMatrixWorld(true);
    const face = W(st.holder).y, top = QB.nest.top + BOX.bottom + part.h;
    if (Math.abs(face - top) > .5) fail(`基準板接觸面 ${face.toFixed(2)} ≠ 工件頂面 ${top.toFixed(2)}`);
    const land = fl.find(s => /解鎖/.test(s.action));
    p.apply(land.start + land.dur + .01); scene.updateMatrixWorld(true);
    const frameBottom = W(st.holder).y - 108;
    if (Math.abs(frameBottom - 905) > .5) fail(`基準板座框架底 ${frameBottom.toFixed(2)} mm，應落在 905 mm 定位墊上`);
  }
  // 4. 結束時：NG 全部在不良品盒，放行的盒子只剩良品
  p.apply(p.total); scene.updateMatrixWorld(true);
  const bin = p.station.binParts.filter(m => m.visible).length;
  if (bin !== p.ngs.length) fail(`不良品盒 ${bin} 顆，應為 ${p.ngs.length}`);
  rows.push({ plan, part: partKey, total: +p.total.toFixed(1), qcPerBox: +(p.cycleQc / 60).toFixed(2), rate: +rate.toFixed(1), ng: p.ngs.length, placeErr: +maxErr.toFixed(3) });
}

// 5. 物理敏感度（只記錄，不擋）：摩擦與出模速度改變時，滑道還能不能補料、擋銷（光纖觸發）會不會頂歪、會不會逾時報警、會不會翻倒
const cases = [];
for (const partKey of ['stator', 'rotor']) for (const o of [{ mu: .08 }, { mu: .15 }, { mu: .18 }, { v0: 400 }]) {
  const L = laneStats(await bakeLane(PARTS[partKey], o), PARTS[partKey]);
  cases.push({ part: partKey, ...o, detect: L.rows.map(r => r3(r.detect)), alarms: L.alarms, pinched: L.pinched, feed: L.allSeated ? r3(L.feed) : null, queued: L.allQueued ? r3(L.queued) : null, impact: r3(L.impact), maxTilt: r3(L.maxTilt), flipped: L.flipped });
}

const result = { ok: !failures.length, rows, physics, physicsCases: cases, failures };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
