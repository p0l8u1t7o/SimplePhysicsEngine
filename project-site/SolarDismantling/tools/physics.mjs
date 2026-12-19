// 鋁框落料的物理數字（core/physics）：網頁用的兩片烘焙（正常、拆框機故障）逐支量落點、反彈、翻轉、靜止時間、端樑淨空，
// 再用同一份幾何連續落 N 片（加小量、固定亂數種子的擾動）量料箱／料車的堆高與換箱時機。結果寫入 review/physics.json。
//   node --import ../../core/tools/register.mjs tools/physics.mjs
// 失敗條件（網頁那份烘焙）：鋁框沒有進料車／料箱、第 1 片在壓縮的間隔內沒有靜止、輸送帶停的時候長框還在帶上。
// 長框在帶尾翻落時後段上翹碰到端樑底面只列警告（仍會滑出落進料車；數字見 beamClear，負值＝模擬裡壓進端樑的深度）。
// 容量評估只記數字，不判失敗（換箱時機要和現場的料箱、料車規格一起決定）。
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { rng } from '@core/physics/physics.js';
import { speedAt, landings } from '@core/physics/analysis.js';
import { createProject, PHYS_GAP } from '../web/js/project.js';
import { MACHINE, SCRAP, PANEL } from '../web/js/layout.js';
import * as P from '../web/js/scrap-physics.js';

const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;
const pose = (b, x, f) => { const i = Math.max(0, Math.min(b.frames - 1, f)) * 7, F = x.frames; return { p: [F[i], F[i + 1], F[i + 2]], q: [F[i + 3], F[i + 4], F[i + 5], F[i + 6]] }; };
const idx = id => { const [k, , i] = id.split(' '); return { k: +k.slice(1), i: +i }; };
const inside = (x, s, e = 3) => { const c = P.CONTAINERS[P.containerOf(idx(x.id).i)]; return P.corners(x.size, s.p, s.q).every(v => v.every((u, k) => u >= c.min[k] - e && u <= c.max[k] + e)); };
const topOf = (x, s) => s.p[1] + P.halfHeight(x.size, s.q);
// 長軸和水平面的夾角、繞長軸轉了幾度（0／90／180…：落下時翻了幾面）
function attitude(x, q) {
  const long = idx(x.id).i < 2 ? [1, 0, 0] : [0, 0, 1], side = [0, 1, 0];
  const rot = v => { const [a, b, c, w] = q, ix = w * v[0] + b * v[2] - c * v[1], iy = w * v[1] + c * v[0] - a * v[2], iz = w * v[2] + a * v[1] - b * v[0], iw = -a * v[0] - b * v[1] - c * v[2];
    return [ix * w + iw * -a + iy * -c - iz * -b, iy * w + iw * -b + iz * -a - ix * -c, iz * w + iw * -c + ix * -b - iy * -a]; };
  const L = rot(long), U = rot(side);
  return { tilt: Math.asin(Math.min(1, Math.abs(L[1]))) * 180 / Math.PI, roll: Math.acos(Math.max(-1, Math.min(1, U[1]))) * 180 / Math.PI };
}

// ---------------------------------------------------------------- 1. 網頁用的烘焙（兩個情境）
const report = { model: {
  frame: '鋁框 L 形斷面以外框 35×35 方塊近似；長邊 1650 mm、短邊 922 mm', kg: { long: P.FRAME_KG[0], short: P.FRAME_KG[2] }, density: r1(P.FRAME_DENSITY),
  friction: P.FRAME_FRICTION, restitution: P.FRAME_RESTITUTION, beltSpeed: P.BELT_V, dt: r2(1 / P.DT), prediction: P.PREDICTION,
  release: `承板內緣退過鋁框重心 ${P.RELEASE_PAST} mm（夾爪外移 ${P.RELEASE_OUT} mm）時開始翻落；承板以固定邊緣代替`,
}, scenarios: {} };
let ok = true;
const BEAM = { x: [MACHINE.L / 2 - MACHINE.post, MACHINE.L / 2], bottom: 780 };
for (const fault of [false, true]) {
  const scene = new THREE.Scene(), project = await createProject({ scene, fault }), b = project.physics, failures = [], warnings = [];
  const steps = project.sequence.steps, beltStop = steps.filter(s => s.action === '長邊鋁框落入料車').map(s => s.start + s.dur);
  const rows = [];
  for (const x of b.bodies) {
    const { k, i } = idx(x.id), f0 = Math.round(x.born * b.hz), last = pose(b, x, b.frames - 1);
    // 第一次撞擊：往下速度由 > 300 mm/s 轉成 < 50 mm/s 的那一格；之後 0.5 s 內中心的最大回彈高度
    let impact = null, bounce = 0;
    for (let f = f0 + 1; f < b.frames - 1; f++) {
      const vy = (pose(b, x, f + 1).p[1] - pose(b, x, f).p[1]) * b.hz, vp = (pose(b, x, f).p[1] - pose(b, x, f - 1).p[1]) * b.hz;
      if (vp < -300 && vy > -50) { impact = f; break; }
    }
    if (impact != null) { const y0 = pose(b, x, impact).p[1]; for (let f = impact; f < Math.min(b.frames, impact + b.hz / 2); f++) bounce = Math.max(bounce, pose(b, x, f).p[1] - y0); }
    // 落點：中心第一次進入料車／料箱內部的時間與位置（core landings）
    const land = landings({ ...b, bodies: [x] }, { region: P.CONTAINERS[P.containerOf(i)] })[0];
    // 靜止：之後連續 0.5 s 都慢於 5 mm/s 的第一刻（只看自己這一片；後一片落下時被碰到不算）
    let settle = null;
    for (let f = f0; f < b.frames && settle == null; f += 2) {
      let still = true;
      for (let g = f; g < Math.min(b.frames - 1, f + b.hz / 2) && still; g += 2) if (speedAt(b, x, g / b.hz) >= 5) still = false;
      if (still) settle = f / b.hz;
    }
    // 通過端樑：方塊的 x 範圍和端樑重疊、而且還在帶面高度時，頂面最高點
    let beamTop = null;
    if (i < 2) for (let f = f0; f < b.frames; f++) {
      const s = pose(b, x, f), cs = P.corners(x.size, s.p, s.q), xs = cs.map(c => c[0]);
      if (s.p[1] > SCRAP.conveyor.top - 60 && Math.max(...xs) > BEAM.x[0] && Math.min(...xs) < BEAM.x[1]) beamTop = Math.max(beamTop ?? -Infinity, ...cs.map(c => c[1]));
    }
    const att = attitude(x, last.q), inBox = inside(x, last);
    const row = { id: x.id, kind: i < 2 ? '長邊' : '短邊', into: P.CONTAINERS[P.containerOf(i)].name,
      firstImpact: impact != null ? r2(impact / b.hz - x.born) : null, bounce: r1(bounce), entered: land.t != null ? r2(land.t - x.born) : null, landedAt: land.pos?.map(r1) ?? null,
      settle: settle != null ? r2(settle - x.born) : null,
      final: last.p.map(r1), tilt: r1(att.tilt), roll: Math.round(att.roll), inside: inBox, beamClear: beamTop != null ? r1(BEAM.bottom - beamTop) : null };
    rows.push(row);
    if (!inBox) failures.push(`${x.id} 最後不在${row.into}內（${row.final.join(', ')}）`);
    if (beamTop != null && beamTop > BEAM.bottom) warnings.push(`${x.id} 帶尾翻落時後段上翹碰到端樑底面（模擬壓進 ${r1(beamTop - BEAM.bottom)} mm）`);
    // 輸送帶在「長邊鋁框落入料車」結束時停：那時長框要已經離開帶面（中心低於料車壁頂）
    if (i < 2) { const s = pose(b, x, Math.round(project.physicsTime(beltStop[k]) * b.hz)); if (s.p[1] > SCRAP.cart.h) failures.push(`${x.id} 輸送帶停止時還在帶上（中心高 ${r1(s.p[1])}）`); }
  }
  // 第 1 片在壓縮的間隔結束前要全部靜止（畫面上兩片之間是靜止期）
  const fGap = Math.round((PHYS_GAP - .1) * b.hz), moving = b.bodies.filter(x => idx(x.id).k === 0).map(x => [x.id, speedAt(b, x, fGap / b.hz)]).filter(([, v]) => v > 5);
  if (moving.length) failures.push(`第 1 片在 ${PHYS_GAP} s 內沒有靜止：${moving.map(([id, v]) => `${id} ${r1(v)} mm/s`).join('、')}`);
  report.scenarios[fault ? '拆框機故障' : '正常'] = { ok: !failures.length, bodies: b.stats.bodies, maxPenetration: b.stats.maxPenetration, peakPenetration: b.stats.peakPenetration, hash: b.stats.hash,
    release: project.release.map(r2), frames: rows, failures, warnings };
  ok &&= !failures.length;
}

// ---------------------------------------------------------------- 2. 容量：連續落 N 片，看料箱與料車幾片後滿
// 擾動（固定種子）：每支鋁框的投入位置往內 0～3 mm（承板退過重心 2～5 mm 才開始翻）、繞垂直軸 ±0.5°（長框兩端前後差約 ±7 mm）。
// 不加繞長軸的傾斜：承板是固定邊緣，往外傾的鋁框會一直躺在邊緣上（實機承板還在退，會掉下去），是模型的限制。
function jitter(spec, seed) {
  const r = rng(seed);
  for (const d of spec.drops) {
    const { i } = idx(d.id), n = r() * 3, a = (r() - .5);
    if (i < 2) d.pos[2] -= Math.sign(d.pos[2]) * n; else d.pos[0] -= Math.sign(d.pos[0]) * n;
    d.rot = [0, a, 0];
  }
  return spec;
}
// 掉出或卡在箱口：中心在容器內面圍起來的範圍外，或中心高過壁頂減半個斷面（躺在箱口上）。
// 不用「角超出內面」：堆疊壓力下鋁框和箱壁有 5～10 mm 的接觸穿透，會誤判
const spilled = (x, s) => { const c = P.CONTAINERS[P.containerOf(idx(x.id).i)]; return s.p[0] < c.min[0] || s.p[0] > c.max[0] || s.p[2] < c.min[2] || s.p[2] > c.max[2] || s.p[1] < c.min[1] - 20 || s.p[1] > c.max[1] - 17.5; };
async function capacity({ name, keep, period, count, wall }) {
  const spec = jitter(P.frameDropSpec({ name, releases: Array.from({ length: count }, (_, k) => k * period), duration: count * period + .5 }), 11);
  spec.drops = spec.drops.filter(d => keep.includes(idx(d.id).i));
  const t0 = Date.now(), b = await P.bakeFrames(spec), ms = Date.now() - t0;
  const keys = [...new Set(keep.map(P.containerOf))], perCycle = [];
  let full = null, warn = null, spill = null;
  for (let k = 0; k < count; k++) {
    const f = Math.round(((k + 1) * period - .02) * b.hz), row = { n: k + 1 };
    for (const key of keys) {
      const list = b.bodies.filter(x => idx(x.id).k <= k && P.containerOf(idx(x.id).i) === key).map(x => ({ x, s: pose(b, x, f) }));
      const out = list.filter(o => spilled(o.x, o.s));
      row[key] = { top: r1(Math.max(...list.map(o => topOf(o.x, o.s)))), outside: out.map(o => o.x.id) };
      if (out.length) row[key].where = out.map(o => ({ id: o.x.id, pos: o.s.p.map(r1), tilt: r1(attitude(o.x, o.s.q).tilt) }));
      if (warn == null && row[key].top > wall - 35) warn = k + 1;      // 再落一支就可能高出箱口（一個斷面 35 mm）
      if (full == null && row[key].top > wall) full = k + 1;
      if (spill == null && row[key].outside.length) spill = { n: k + 1, ids: row[key].outside };
    }
    perCycle.push(row);
  }
  return { name, period, count, wall, warn, full, spill, maxPenetration: b.stats.maxPenetration, peakPenetration: b.stats.peakPenetration, bodies: b.stats.bodies,
    every5: perCycle.filter(r => r.n % 5 === 0 || r.n === count), _ms: ms };
}
const caps = [
  await capacity({ name: '短框抽屜料箱（東西各一，每片各進 1 支）', keep: [2, 3], period: 1.5, count: +(process.env.BIN_N || 90), wall: SCRAP.bin.y[1] }),
  await capacity({ name: '長框料車（每片 2 支）', keep: [0, 1], period: 5, count: +(process.env.CART_N || 80), wall: SCRAP.cart.h }),
];
report.capacity = caps.map(({ _ms, ...c }) => c);
report.ok = ok;
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/physics.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ok, scenarios: Object.fromEntries(Object.entries(report.scenarios).map(([k, v]) => [k, { ok: v.ok, failures: v.failures, warnings: v.warnings, maxPenetration: v.maxPenetration }])),
  capacity: caps.map(c => ({ name: c.name, warn: c.warn, full: c.full, spill: c.spill, ms: c._ms, last: c.every5.at(-1) })) }, null, 1));
process.exit(ok ? 0 : 1);
