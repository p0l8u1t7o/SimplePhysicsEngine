// 本站自有檢查：流程去向、等待關係、在站時間、關節速度、節拍換算與對照組。通用的干涉、閃爍、倒序一致由 core 統一檢查負責。
//   node core/tools/run.mjs PanelFOUP tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { verifyScene } from '@core/verify/scene.mjs';
import { createArrivalGate } from '@core/anim/arrival.js';
import { createProject } from '../web/js/project.js';
import { ARRIVAL, INTERLOCKS } from '../web/js/sequence.js';
import { SPEC, val, UNITS } from '../web/js/spec.js';
import { JOINTS } from '../web/js/kit.js';

const CASES = [['510', {}], ['600x600', { size: '600' }], ['ng-dim', { ng: 'dim' }], ['ng-leak', { ng: 'leak' }], ['ng-aoi', { ng: 'aoi' }]];
const failures = [], cases = [], D = 180 / Math.PI;
// 每條互鎖的反例：把設備改成沒到位，規則一定要擋得下來（沒擋到代表規則沒有作用）
const BREAK = [s => s.immS.o = .5, s => s.immD.o = .5, s => s.lift0.y = s.L.low, s => s.measS.slide = 1, null, null, null, s => s.liftU.y = s.L.low, s => [0, 1, 2].forEach(k => s['tray' + k].x += 300), s => [0, 1, 2].forEach(k => s['tray' + k].x += 300), s => s.lp.dock = .5, s => s.lp.clamp = 0, s => s.R6.zone = '', s => [0, 1, 2].forEach(k => s['tray' + k].x += 300), s => s.turn.r = .5];

for (const [name, params] of CASES) {
  const p = await createProject({ scene: new THREE.Scene(), ...params }), { plan: Q, timeline: tl, layout: L, robots } = p, fail = m => failures.push(`${name}：${m}`), S = t => Object.assign(tl.sample(t), { L });
  // ---- 去向：好的成品上棧板，NG 進 NG 料車或返修台；門跟著同一顆殼體
  const end = S(p.total), idx = [0, 1, 2], bad = params.ng ? 1 : null, want = i => i !== bad ? /^pal\d$/ : params.ng === 'dim' ? /^ngS$/ : /^repair$/;
  for (const i of idx) if (!want(i).test(end['s' + i].on)) fail(`殼體 ${i + 1} 最後在 ${end['s' + i].on}`);
  const out = idx.filter(i => /^pal/.test(end['s' + i].on)); if (out.length < 2 || out.length !== Q.lastOut.length) fail(`出貨 ${out.length} 顆`);
  for (const k of idx) if (Q.prod[k].si !== null && end['d' + k].on !== `S${Q.prod[k].si}.door`) fail(`第 ${k + 1} 扇門最後在 ${end['d' + k].on}`);
  if (tl.stationStart.length !== 4) fail('步驟沒有涵蓋四個區段');
  // NG 件經過的座：尺寸 NG 不進清洗載具，氣密 NG 不進包裝台與棧板
  if (bad !== null) { const seen = new Set(tl.tracks['s' + bad].steps.map(x => x.end.on)); const no = params.ng === 'dim' ? /^(car|tray)/ : params.ng === 'aoi' ? /^(pack|pal)/ : /^(lp|pack|pal)/; for (const on of seen) if (no.test(on)) fail(`NG 件經過 ${on}`); }
  // ---- 長時間的站不剪接：動畫裡的在站時間＝spec.js 的設定值
  const dwell = (re, sec, what, n) => { const e = tl.events.filter(x => re.test(x.action)); if (e.length < n || e.some(x => Math.abs(x.dur - sec) > 1e-6)) fail(`${what}的時間不等於設定值 ${sec} s（${e.map(x => x.dur).join('、')}）`); };
  dwell(/^殼體 \d：冷卻整形/, val(SPEC.z1.cool), '殼體冷卻整形', 3); dwell(/^門 \d：冷卻整形/, val(SPEC.z1.cool), '門冷卻整形', 3); dwell(/真空乾燥 \d+ s$/, val(SPEC.z2.dry), '真空乾燥', out.length); dwell(/：濕洗 \d+ s$/, val(SPEC.z2.wash), '濕洗', out.length); dwell(/裝門框墊圈/, val(SPEC.z3.gasket), '墊圈安裝', out.length); dwell(/裝濾網與 purge 接頭/, val(SPEC.z3.filter), '濾網安裝', out.length); dwell(/：外觀檢測，/, val(SPEC.z1.aoi) / 2, '殼體與門外觀檢測', 12); dwell(/成品 AOI 第 \d 面取像/, val(SPEC.z4.aoiShot), '成品 AOI 取像', 4 * out.length); dwell(/轉 180°，背面朝作業員|轉回原方向/, val(SPEC.z3.turn), '濾網站轉盤', 2 * out.length);
  // ---- 等待關係：到位閘門逐步走完全程，任何互鎖沒解除就會停住；每條規則都要真的用到，改成沒到位時要擋得下來
  let st = S(0), time = 0; const used = INTERLOCKS.map(() => null);
  const gate = createArrivalGate({ ...ARRIVAL, total: p.total, error: () => ({ interlock: p.interlocks(st).length }), blocked: e => e.interlock > 0, step: () => ({ start: 0, dur: p.total }), sample: t => { st = S(t); INTERLOCKS.forEach((r, i) => { if (used[i] === null && r.when(st)) used[i] = t; }); } });
  while (time < p.total) { const n = gate.step(time, .1); if (n === null) { fail(`${time.toFixed(1)} s 互鎖未解除：${p.interlocks(st).map(r => r.why).join('、')}`); break; } time = n; }
  if (!params.ng) INTERLOCKS.forEach((r, i) => { if (used[i] === null) return fail(`互鎖沒有用到：${r.why}`); if (!BREAK[i]) return; const s = S(used[i]); BREAK[i](s); if (r.ok(s)) fail(`互鎖反例沒擋下：${r.why}`); });
  // ---- 關節速度：手臂動作期間 10 ms 差分，不超過型錄最高速度
  const speed = {};
  for (const [id, R] of Object.entries(robots)) { let k = 0; for (const s of tl.tracks[id].steps) { if (!(s.dur > 0)) continue; let a = tl.tracks[id].sample(s.start); for (let t = s.start + .01; t <= s.start + s.dur; t += .01) { const b = tl.tracks[id].sample(t); for (const n of JOINTS) k = Math.max(k, Math.abs(b[n] - a[n]) / .01 / R.rating.max[n]); a = b; } } speed[id] = +(k * 100).toFixed(0); if (k > 1.001) fail(`${id} 關節速度是型錄最高的 ${(k * 100).toFixed(0)}%`); }
  // ---- 節拍、產能換算、需求未定
  if (Math.abs(p.cycleTime - Q.takt) > 1e-9 || Q.report.bottleneck !== Q.bottleneck || Q.rows.find(r => r.key === Q.bottleneck).per < Q.takt - 1e-6) fail('瓶頸與節拍不一致');
  if (SPEC.demand.daily.v !== null || SPEC.demand.hours.v !== null) fail('日產量或工時不該有數字：客戶尚未提供');
  const checks = p.layoutChecks(), cap = checks.find(c => c.group === '產能'); if (Math.abs(parseFloat(cap.value) - 3600 / p.cycleTime) > .06) fail('產能和節拍換算不一致');
  for (const c of checks) if (!c.ok) fail(`${c.name}：${c.value}`);
  // ---- 物理：載具上的殼體；沒有擋塊的對照組一定要滑得比擋塊間隙多
  const sl = p.physicsResults; if (sl.normal > 1 || sl.estop > sl.gap + 1) fail(`殼體在載具上滑移 ${sl.normal}／${sl.estop} mm`); if (sl.control < 3 * sl.gap) fail(`滑移對照組只滑 ${sl.control} mm：模擬沒有鑑別力`);
  cases.push({ name, slip: sl, total: +p.total.toFixed(1), takt: +Q.takt.toFixed(1), bottleneck: `${UNITS[Q.bottleneck].id} ${UNITS[Q.bottleneck].name}`, perHour: +(3600 / Q.takt).toFixed(1), lineOut: +Q.lineOut.toFixed(1), shipped: out.length, ngAt: bad === null ? null : end['s' + bad].on, jointSpeed: speed, units: Object.fromEntries(Q.rows.filter(r => r.per > 0).map(r => [r.id, +r.per.toFixed(1)])), checks: checks.filter(c => /負載|手腕|夾持/.test(c.group)).map(c => `${c.name} ${c.value}`) });
}
// ---- 對照組：R1 進模具取件時把模具合上，場景檢查一定要抓到手臂或殼體與射出機的穿插；抓不到代表 allow 放水
{
  const scene = new THREE.Scene(), p = await createProject({ scene, physics: false }), a = p.apply, win = p.verify.sampleTimes.filter(t => t < 25);
  const r = verifyScene({ ...p, apply: t => { const s = a(t); if (s.R1.zone === 'mould') p.z1.immS.set(0); return s; }, verify: { ...p.verify, dt: 1e4, sampleTimes: win } }, scene, { strict: true }), hits = r.dynamic.filter(d => /imm/.test(d.a + d.b) && /R1 arm|shell 1/.test(d.a + d.b));
  if (!hits.length) failures.push('對照組（R1 在模具內合模）沒有抓到穿插：檢查放水'); cases.push({ name: '對照組：R1 在模具內合模', hits: hits.length, worst: hits.length ? +Math.min(...hits.map(d => d.worst)).toFixed(1) : null });
}
// ---- 文字：日產量未定，畫面不能出現和需求比較的說法
for (const f of ['../web/js/main.js', '../web/js/project.js', '../web/index.html']) if (/達成率|滿足需求/.test(readFileSync(new URL(f, import.meta.url), 'utf8'))) failures.push(`${f} 有和需求比較的文字`);

const result = { ok: !failures.length, cases, failures };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2));
for (const c of cases) console.log(JSON.stringify(c));
console.log(result.ok ? 'OK' : failures.join('\n'));
process.exit(result.ok ? 0 : 1);
