// 本站自有檢查：製程規則（雙槽交替、壓力匹配、有壓不可開、燃料電池入口壓力、溫度控制、供電連續）。
// 干涉、閃爍、倒序一致由 core 統一檢查負責。  node --import ../../core/tools/register.mjs tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createProject } from '../web/js/project.js';
import { PROC, FC, VESSEL as VS } from '../web/js/layout.js';

const scene = new THREE.Scene(), project = createProject({ scene }), tl = project.timeline;
const failures = [], notes = [];
const dt = .05, T = project.total;
let prev = null, bufMin = Infinity, bufMax = -Infinity, tMin = Infinity, tMax = -Infinity, kwMin = Infinity;
const { t4, t5, t6 } = project.t, tTake = project.T0 + 60;
for (let t = 0; t <= T + 1e-9; t += dt) {
  const st = project.apply(t), v = st.val;
  for (const k of ['A', 'B']) {
    const r = st[k];
    if (prev && !prev[k].out && r.out) {
      const dp = Math.abs(v[k].P - v.buf.P2);
      if (dp > PROC.mergeDp + 1e-6) failures.push(`${k} 槽併入時壓差 ${dp.toFixed(2)} bar > ${PROC.mergeDp}`);
      else notes.push(`${k} 槽併入 t=${t.toFixed(2)} s 壓差 ${dp.toFixed(2)} bar`);
    }
    if (r.ring > .01 && v[k].P > .05) failures.push(`${k} 槽有壓（${v[k].P.toFixed(2)} barg）時鎖環解鎖 t=${t.toFixed(2)}`);
    if (r.lid > .01 && (r.ring < .99 || r.level > VS.coneTip + 30)) failures.push(`${k} 槽蓋在未解鎖或有液時打開 t=${t.toFixed(2)}`);
    if (r.level > VS.waterMax + 1) failures.push(`${k} 槽液位超過上限 t=${t.toFixed(2)}`);
    if (v[k].P > 5.88) failures.push(`${k} 槽壓力 ${v[k].P.toFixed(2)} barg 超過額定 6 kg/cm² t=${t.toFixed(2)}`);
    if (r.pid > .99 && Math.abs(v[k].T - PROC.tSet) > PROC.tTol) failures.push(`${k} 槽溫度 ${v[k].T.toFixed(1)} °C 超出 60 ± 2 t=${t.toFixed(2)}`);
    if (r.out && r.vent) failures.push(`${k} 槽出口與排放同時開 t=${t.toFixed(2)}`);
    if (r.vac && (r.out || r.vent || r.win)) failures.push(`${k} 槽抽真空時其他閥未關 t=${t.toFixed(2)}`);
  }
  if (st.fc.kw > .01 && (v.buf.Pfc < FC.pMin || v.buf.Pfc > FC.pMax)) failures.push(`燃料電池入口 ${v.buf.Pfc.toFixed(2)} barg 超出 ${FC.pMin}～${FC.pMax} t=${t.toFixed(2)}`);
  if (t >= tTake) { kwMin = Math.min(kwMin, st.fc.kw); }
  if (t >= t4 - 2 && t <= t6) { bufMin = Math.min(bufMin, v.buf.P2); bufMax = Math.max(bufMax, v.buf.P2); }
  if (!st.A.out && !st.B.out && st.fc.kw > .1 && t > tTake) failures.push(`兩槽都沒有供氣但燃料電池在輸出 t=${t.toFixed(2)}`);
  prev = st;
}
const wave = (bufMax - bufMin) / PROC.pBuf;
if (wave >= .05) failures.push(`交棒期間緩衝壓力波動 ${(wave * 100).toFixed(1)} % ≥ 5 %`);
if (kwMin < PROC.loadKw - .01) failures.push(`燃料電池接管後輸出最低 ${kwMin.toFixed(2)} kW < ${PROC.loadKw} kW`);
const end = project.apply(T);
if (end.val.A.P > PROC.vac + .05) failures.push(`結束時 A 槽未抽真空（${end.val.A.P.toFixed(2)} barg）`);
if (end.A.lamp !== 'yellow') failures.push('結束時 A 槽狀態燈不是黃燈（待命）');
if (Math.abs(end.cA1.y - (project.R.A.cartAt[1])) > 1) failures.push('新燃料匣沒有坐回 A 槽支撐環');
const swap = tl.events.filter(e => e.station === 6), swapDur = swap.at(-1).start - swap[0].start;
notes.push(`換匣作業 ${swapDur.toFixed(1)} s（作業員到位到按復歸）`);
const result = { ok: !failures.length, total: +T.toFixed(2), handoffPressureWavePct: +(wave * 100).toFixed(2), fcMinKwAfterTakeover: +kwMin.toFixed(2), notes, failures: [...new Set(failures)].slice(0, 40) };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 1));
process.exit(result.ok ? 0 : 1);
