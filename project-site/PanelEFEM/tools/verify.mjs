// 本站自有檢查：流程、等待關係、軸速度與行程、間隙結論與對照組。通用的干涉、閃爍、倒序一致由 core 統一檢查負責。
//   node core/tools/run.mjs PanelEFEM tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { verifyScene } from '@core/verify/scene.mjs';
import { createArrivalGate } from '@core/anim/arrival.js';
import { cycleReport } from '@core/anim/cycle.js';
import { createProject } from '../web/js/project.js';
import { ARRIVAL } from '../web/js/sequence.js';
import { SPEC, val, warpAllow } from '../web/js/spec.js';

const CASES = [['510x515', {}], ['600x600', { size: '600' }], ['warp3', { warp: 3 }], ['warp12-12slots', { warp: 12 }], ['warp12-6slots', { warp: 12, slots: 6 }]];
const failures = [], cases = [];
for (const [name, params] of CASES) {
  const project = await createProject({ scene: new THREE.Scene(), ...params }), { plan: Q, timeline: tl, layout: L, robot } = project, fail = m => failures.push(`${name}：${m}`);
  // ---- 流程：每一站都有步驟；取的片都由來源盒搬到目的盒同一槽，超限的留在原位
  if (tl.stationStart.length !== 7 || new Set(tl.events.map(e => e.station)).size !== 7) fail('步驟沒有涵蓋全部 7 站');
  const end = project.apply(project.total);
  Q.warps.forEach((_, i) => { const loc = end['p' + (i + 1)].loc, want = Q.reject[i] ? 'src' : 'dst'; if (loc !== want) fail(`第 ${i + 1} 片最後在 ${loc}，應為 ${want}`); });
  if (Q.log.some((r, k) => r.i !== Q.picks[k])) fail('放片順序和取片順序不同');
  // ---- 等待關係
  const R = tl.tracks.robot.steps, reachIn = id => R.find(s => s.end[id] > L.home + 100 && s.end.th < 45).start;
  if (reachIn('A') < Q.ready[0].open - 1e-6) fail('機器人在 LP1 開門完成前就伸進來源盒');
  if (reachIn('B') < Q.ready[1].open - 1e-6) fail('機器人在 LP2 開門完成前就伸進目的盒');
  if (Math.abs(Q.ready[0].open - Q.ready[0].from - val(SPEC.loadPort.open)) > 1e-6) fail('開門時間和型錄值不同');
  // ---- 軸速度、行程、連續性：10 ms 取樣，差分速度不超過 spec.js 的上限
  const lim = { x: val(SPEC.robot.x).v, y: val(SPEC.robot.z).v, th: val(SPEC.robot.th).v, A: val(SPEC.robot.r).v, B: val(SPEC.robot.r).v }, peak = { x: 0, y: 0, th: 0, A: 0, B: 0 }, h = .01;
  let a = tl.tracks.robot.sample(0), stops = 0;
  for (let t = h; t <= project.total + 1e-9; t += h) {
    const b = tl.tracks.robot.sample(t);
    for (const k in lim) peak[k] = Math.max(peak[k], Math.abs(b[k] - a[k]) / h);
    if (b.x < robot.limits.x[0] || b.x > robot.limits.x[1] || b.y < robot.limits.y[0] || b.y > robot.limits.y[1] || b.th < robot.limits.th[0] || b.th > robot.limits.th[1] || Math.max(b.A, b.B) > robot.limits.rMax || Math.min(b.A, b.B) < robot.limits.rMin - 1e-6) stops++;
    a = b;
  }
  if (stops) fail(`${stops} 個取樣點超出軸行程`);
  for (const k in lim) if (peak[k] > lim[k] * 1.01) fail(`${k} 軸 ${peak[k].toFixed(0)} 超過上限 ${lim[k]}`);
  // ---- 到位閘門逐子步走完整段：任何互鎖沒解除就會停住
  let st = project.apply(0), time = 0;
  const gate = createArrivalGate({ ...ARRIVAL, total: project.total, error: () => ({ interlock: project.interlocks(st).length }), blocked: e => e.interlock > 0, step: () => ({ start: 0, dur: project.total }), sample: t => { st = project.apply(t); } });
  while (time < project.total) { const n = gate.step(time, .2); if (n === null) { fail(`${time.toFixed(1)} s 互鎖未解除：${project.interlocks(st).map(r => r.why).join('、')}`); break; } time = n; }
  // ---- 間隙
  const g = project.minGaps(), min = Math.min(g.up, g.down), need = val(SPEC.robot.clearance);
  if (min < need) fail(`取放的片子最小間隙 ${min.toFixed(1)} mm < ${need} mm`);
  const rejected = Q.reject.flatMap((r, i) => r ? [i + 1] : []);
  if (name === 'warp12-12slots' ? rejected.join() !== '5,6' : rejected.length) fail(`判超限的槽位不符：${rejected.join() || '無'}`);
  // ---- 物理：沒有真空時的滑移，對照組一定要滑掉
  const sl = project.physicsResults;
  if (Math.max(sl.pick, sl.place) > 1) fail(`持片滑移 ${sl.pick}／${sl.place} mm 超過 1 mm`);
  if (sl.control < 10) fail(`滑移對照組只滑 ${sl.control} mm：模擬沒有鑑別力`);
  const cy = cycleReport(project);
  cases.push({ name, total: +project.total.toFixed(1), cycle: +Q.cycle.toFixed(2), uph: Math.round(3600 / Q.cycle), box: +Q.box.toFixed(1), moved: Q.picks.length, rejected, gapUp: +g.up.toFixed(1), gapDown: +g.down.toFixed(1), warpAllow: +warpAllow(L.foup.pitch).toFixed(2), carryAcc: +(Q.carry / 1000).toFixed(2), foupFull: +project.full.toFixed(1), peak: Object.fromEntries(Object.entries(peak).map(([k, v]) => [k, Math.round(v)])), slip: { pick: sl.pick, place: sl.place, control: sl.control }, bottleneck: cy.bottleneck });
}
// ---- 對照組：超限的片子照取，場景檢查一定要抓到 fork 或面板的穿插；抓不到代表 allow 放水
{
  const scene = new THREE.Scene(), p = await createProject({ scene, warp: 12, control: 'take-rejected', physics: false }), r = verifyScene({ ...p, verify: { ...p.verify, dt: .25 } }, scene, { strict: true });
  const hits = r.dynamic.filter(d => /panel glass/.test(d.a + d.b) && /tine|pad|panel glass.*panel glass/.test(d.a + '|' + d.b));
  if (!hits.length) failures.push('對照組（超限照取）沒有抓到穿插：檢查放水');
  cases.push({ name: '對照組：超限照取', hits: hits.length, worst: hits.length ? Math.min(...hits.map(d => d.worst)) : null });
}
const result = { ok: !failures.length, cases, failures };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2));
for (const c of cases) console.log(JSON.stringify(c));
console.log(result.ok ? 'OK' : failures.join('\n'));
process.exit(result.ok ? 0 : 1);
