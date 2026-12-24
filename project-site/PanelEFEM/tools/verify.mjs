// 本站自有檢查：流程、等待關係、軸速度與行程、料件對槽邊的間隙、相機補償的對照組。通用的干涉、閃爍、倒序一致由 core 統一檢查負責。
//   node core/tools/run.mjs PanelEFEM tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { verifyScene } from '@core/verify/scene.mjs';
import { createArrivalGate } from '@core/anim/arrival.js';
import { createProject, STATIONS } from '../web/js/project.js';
import { ARRIVAL } from '../web/js/sequence.js';
import { JOINTS, RATING } from '../web/js/scara.js';
import { SPEC, val, TRAY, budget } from '../web/js/spec.js';

const CASES = [['2 盤、加工 20 s', {}], ['2 盤、加工 40 s', { process: 40 }]];
const failures = [], cases = [];
for (const [name, params] of CASES) {
  const project = await createProject({ scene: new THREE.Scene(), ...params }), { plan: Q, timeline: tl, layout: L, robot } = project, fail = m => failures.push(`${name}：${m}`);
  // ---- 流程：每一站都有步驟；每盤由來源盒到目的盒同一槽；每一塊料件都加工過，而且回到原本的盤、原本的凹槽
  if (tl.stationStart.length !== STATIONS.length || new Set(tl.events.map(e => e.station)).size !== STATIONS.length) fail(`步驟沒有涵蓋全部 ${STATIONS.length} 站`);
  const end = project.apply(project.total);
  for (let i = 0; i < Q.trays; i++) {
    if (end['p' + (i + 1)].loc !== 'dst') fail(`第 ${i + 1} 盤最後在 ${end['p' + (i + 1)].loc}，應在目的盒`);
    for (let k = 0; k < TRAY.n; k++) {
      const w = end[`w${i + 1}_${k + 1}`], locs = tl.tracks[`w${i + 1}_${k + 1}`].steps.map(s => s.end.loc).filter((v, j, a) => v !== a[j - 1]).join('→');
      if (w.loc !== 'tray' || w.done !== 1) fail(`第 ${i + 1} 盤第 ${k + 1} 塊沒有加工完放回（${w.loc}、done ${w.done}）`);
      if (locs !== 'noz→chuck→noz→tray') fail(`第 ${i + 1} 盤第 ${k + 1} 塊的路徑是 ${locs}`);
    }
  }
  if (Q.log.some((r, k) => r.i !== k)) fail('放盤順序和取盤順序不同');
  // 後段設備一次一塊：加工時載台上剛好一塊
  for (const st of tl.tracks.mc.steps.filter(s => s.end.run > .5 && s.dur > 0)) {
    const s = project.apply(st.start + st.dur / 2), on = Object.entries(s).filter(([k, v]) => /^w\d/.test(k) && v.loc === 'chuck').length; if (on !== 1) fail(`${st.start.toFixed(1)} s 加工時載台上有 ${on} 塊`);
    if (Math.abs(st.dur - L.process) > 1e-6) fail(`加工時間 ${st.dur} s 和設定 ${L.process} s 不同`);
  }
  // 料件被拿起前都有下視拍照，放進設備與放回凹槽前都有上視拍照
  const kinds = tl.events.filter(e => e.event).map(e => e.event), up = kinds.filter(e => e.kind === 'up').length, down = kinds.filter(e => e.kind === 'pocket').length;
  if (up !== 2 * TRAY.n * Q.trays) fail(`上視取像 ${up} 次，應為每塊 2 次`);
  if (down !== 3 * TRAY.n * Q.trays) fail(`下視取像 ${down} 次，應為每塊 3 次（取料前、放回前、複檢）`);
  // ---- 等待關係
  const R = tl.tracks.robot.steps, reachIn = id => R.find(s => s.end[id] > L.home + 100 && s.end.th < 45).start;
  if (reachIn('A') < Q.ready[0].open - 1e-6) fail('機器人在 LP1 開門完成前就伸進來源盒');
  if (reachIn('B') < Q.ready[1].open - 1e-6) fail('機器人在 LP2 開門完成前就伸進目的盒');
  // ---- 軸速度、行程、連續性：10 ms 取樣，差分速度不超過上限
  const lim = { x: val(SPEC.robot.x).v, y: val(SPEC.robot.z).v, th: val(SPEC.robot.th).v, A: val(SPEC.robot.r).v, B: val(SPEC.robot.r).v }, peak = Object.fromEntries([...Object.keys(lim), ...JOINTS].map(k => [k, 0])), h = .01;
  let a = tl.tracks.robot.sample(0), q = tl.tracks.scara.sample(0), stops = 0;
  for (let t = h; t <= project.total + 1e-9; t += h) {
    const b = tl.tracks.robot.sample(t), r = tl.tracks.scara.sample(t);
    for (const k in lim) peak[k] = Math.max(peak[k], Math.abs(b[k] - a[k]) / h);
    for (const k of JOINTS) peak[k] = Math.max(peak[k], Math.abs(r[k] - q[k]) / h);
    if (b.x < robot.limits.x[0] || b.x > robot.limits.x[1] || b.y < robot.limits.y[0] || b.y > robot.limits.y[1] || b.th < robot.limits.th[0] || b.th > robot.limits.th[1] || Math.max(b.A, b.B) > robot.limits.rMax || Math.min(b.A, b.B) < robot.limits.rMin - 1e-6) stops++;
    a = b; q = r;
  }
  if (stops) fail(`面板機器人 ${stops} 個取樣點超出軸行程`);
  for (const k in lim) if (peak[k] > lim[k] * 1.01) fail(`${k} 軸 ${peak[k].toFixed(0)} 超過上限 ${lim[k]}`);
  for (const k of JOINTS) if (peak[k] > RATING.max[k] * val(SPEC.scara.use) * 1.01) fail(`SCARA ${k} ${peak[k].toFixed(2)} 超過規劃上限`);
  // ---- 到位閘門逐子步走完整段：任何互鎖沒解除就會停住
  let st = project.apply(0), time = 0;
  const gate = createArrivalGate({ ...ARRIVAL, total: project.total, error: () => ({ interlock: project.interlocks(st).length }), blocked: e => e.interlock > 0, step: () => ({ start: 0, dur: project.total }), sample: t => { st = project.apply(t); } });
  while (time < project.total) { const n = gate.step(time, .2); if (n === null) { fail(`${time.toFixed(1)} s 互鎖未解除：${project.interlocks(st).map(r => r.why).join('、')}`); break; } time = n; }
  // ---- 間隙：fork 對 Tray 盤、料件對槽邊
  const f = project.forkGaps(), need = val(SPEC.robot.clearance), e = project.edgeGaps(), keep = val(SPEC.err.margin);
  if (Math.min(f.up, f.down) < need) fail(`fork 最小間隙 ${Math.min(f.up, f.down).toFixed(1)} mm < ${need} mm`);
  if (e.rows.some(r => !Number.isFinite(r.gap))) fail('有一次取放沒有量到槽邊間隙');
  if (e.min < keep) fail(`料件對槽邊的最小間隙 ${e.min.toFixed(3)} mm < ${keep} mm`);
  // 示範誤差要落在誤差預算之內：實際間隙不能比最壞情況還小
  if (e.min < budget().left - 1e-6) fail(`沿排程的最小間隙 ${e.min.toFixed(3)} mm 小於誤差預算的最壞值 ${budget().left.toFixed(3)} mm：預算漏算了誤差來源`);
  // ---- 物理：沒有真空時的滑移，對照組一定要滑掉
  const sl = project.physicsResults;
  if (Math.max(sl.pick, sl.place) > 1) fail(`持盤滑移 ${sl.pick}／${sl.place} mm 超過 1 mm`);
  if (sl.control < 10) fail(`滑移對照組只滑 ${sl.control} mm：模擬沒有鑑別力`);
  cases.push({ name, total: +project.total.toFixed(1), cycle: +Q.cycle.toFixed(2), exchange: +Q.exchange.toFixed(2), perHour: Math.round(3600 * TRAY.n / Q.trayTime), trayTime: +Q.trayTime.toFixed(1), boxMin: +(Q.boxTime / 60).toFixed(1), edgeMin: +e.min.toFixed(3), budgetWorst: +budget().worst.toFixed(3), budgetRss: +budget().rss.toFixed(3), forkUp: +f.up.toFixed(1), forkDown: +f.down.toFixed(1), carryAcc: +(Q.carry / 1000).toFixed(2), foupFull: +project.full.toFixed(1), peak: Object.fromEntries(Object.entries(peak).map(([k, v]) => [k, +v.toFixed(v < 100 ? 2 : 0)])), slip: { pick: sl.pick, place: sl.place, control: sl.control } });
}
// ---- 對照組：關掉相機定位與補償，幾何計算與場景檢查都一定要抓到「料件擦到槽邊」；抓不到代表門檻或 allow 放水
{
  const scene = new THREE.Scene(), p = await createProject({ scene, vision: '0', physics: false }), e = p.edgeGaps(), r = verifyScene({ ...p, verify: { ...p.verify, dt: .5 } }, scene, { strict: true });
  const hits = r.dynamic.filter(d => /tray rib/.test(d.a + d.b) && /piece body/.test(d.a + d.b));
  if (e.min >= 0) failures.push('對照組（沒有相機補償）的槽邊間隙沒有變成負值：示範誤差沒有鑑別力');
  if (!hits.length) failures.push('對照組（沒有相機補償）沒有抓到料件穿進槽壁：檢查放水');
  cases.push({ name: '對照組：沒有相機補償', edgeMin: +e.min.toFixed(3), scraped: p.scraped.size, hits: hits.length, worst: hits.length ? Math.min(...hits.map(d => d.worst)) : null });
}
const result = { ok: !failures.length, cases, failures };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2));
for (const c of cases) console.log(JSON.stringify(c));
console.log(result.ok ? 'OK' : failures.join('\n'));
process.exit(result.ok ? 0 : 1);
