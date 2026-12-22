// 本站自有檢查（完整檢查會跑）：手臂動作合理性與空間餘裕（本體模式）
//   1. 關節速度：時間軸取樣（5 ms）微分，每軸峰值 ÷ 型錄最高速度（VS-068，core/robot/dynamics/denso-vs068.js）≤ 100%；
//      超過 80% 列提醒（排程是示意值，實機要留速度餘裕）。也列每軸峰值角加速度（型錄沒有上限，只當資訊）。
//   2. 手腕奇異：直線送進／退開與等速飛拍時 |J5| ≥ 5°（J4、J6 共軸時直線插補會不穩）。
//   3. 可達餘裕：每個拍攝姿態 J2 軸心到 J5 軸心的距離 ÷ 上臂＋前臂長（680 mm）≤ 98%。
//   4. 空間餘裕：每個拍攝姿態（送進前 0.9 s 到退開後 0.2 s）手臂、夾爪、工件和其他物件（台面支撐架相機、光源、翻轉站、
//      電控櫃、另一支手臂…）的最小間隙；用旋轉包圍盒算（core/verify/clearance.mjs，是保守的下限）。≥ 10 mm 通過，
//      0～10 mm 列提醒（只是包圍盒碰到，實際網格的干涉由統一檢查的 scene 把關）。其他移動（取放、換爪、轉站）也算整體最小值。
//   5. 2026-12-02 合理性審查：J6 全程在 ±240°（夾爪氣管走手臂外部，防纏）；拍攝姿態 |J5| 離限位（±120°）≥ 8°；
//      拍攝姿態與其他移動的網格間隙 < 10 mm、工具／工件到自己手臂 < 10 mm 改成失敗（原本只提醒，曾有 3.8 mm、7.5 mm）。
//   結果寫 review/motion.json。
//   第 3、4 項最花時間：每個拍攝姿態、每段其他移動互不相依，分給子行程平行算（MOTION_JOBS 改行程數，預設最多 4）。
//   node core/tools/run.mjs MotorBodyAOI-1st tools/motion-check.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { meshBounds, separatingGap } from '@core/verify/clearance.mjs';
import { VS068_DYNAMICS } from '@core/robot/dynamics/denso-vs068.js';
import { LINKS } from '@core/models/robots/denso-vs068.js';
import { createProject } from '../web/js/project.js';
import { SEGMENTS } from '../web/js/body-optics.js';
import { J } from '../web/js/robots.js';
import { meshGap } from '../web/js/mesh-gap.js';

const SITE = fileURLToPath(new URL('..', import.meta.url));
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const GAP_OK = 10, GAP_PLACE = 5, PLACE_RE = /放件|取件|夾爪張開|夾爪閉合|夾緊/, SPEED_WARN = .8, J5_MIN = 5, REACH_MAX = .98, J6_HOSE = 240, J5_MARGIN = 8;
const scene = new THREE.Scene(), p = createProject({ scene, mode: 'body' }), tl = p.timeline;
const failures = [], warnings = [], out = { ok: false, speed: {}, wrist: {}, poses: [], other: {}, failures, warnings };
const r1 = v => Math.round(v * 10) / 10;

// ---------------------------------------------------------------- 1. 關節速度、角加速度
const DT = .005, N = Math.floor(p.total / DT);
for (const rn of ['R1', 'R2']) {
  const q = J.map(() => new Float64Array(N + 1));
  for (let i = 0; i <= N; i++) { const s = tl.tracks[rn].sample(i * DT); J.forEach((n, j) => { q[j][i] = s[n]; }); }
  const rows = {};
  J.forEach((n, j) => {
    let vmax = 0, tv = 0, amax = 0;
    for (let i = 1; i <= N; i++) {
      const v = Math.abs(q[j][i] - q[j][i - 1]) / DT; if (v > vmax) { vmax = v; tv = i * DT; }
      if (i >= 2) { const a = Math.abs(q[j][i] - 2 * q[j][i - 1] + q[j][i - 2]) / DT / DT; if (a > amax) amax = a; }
    }
    const lim = VS068_DYNAMICS.rating.speed[n] * R2D, ratio = vmax / lim;
    const step = tl.tracks[rn].steps[tl.tracks[rn].find(tv)];
    if (n === 'j6') { let m = 0; for (let i = 0; i <= N; i++) m = Math.max(m, Math.abs(q[j][i])); out.j6max = { ...(out.j6max || {}), [rn]: Math.round(m) }; if (m > J6_HOSE + .5) failures.push(`${rn} J6 到 ${Math.round(m)}°（管線範圍 ±${J6_HOSE}°）`); }
    rows[n] = { peak: Math.round(vmax), limit: Math.round(lim), ratio: +ratio.toFixed(2), accel: Math.round(amax), at: r1(tv), action: step?.action || '' };
    if (ratio > 1) failures.push(`${rn} ${n.toUpperCase()} 峰值 ${Math.round(vmax)}°/s 超過型錄 ${Math.round(lim)}°/s（t=${r1(tv)} s ${step?.action || ''}）`);
    else if (ratio > SPEED_WARN) warnings.push(`${rn} ${n.toUpperCase()} 峰值 ${Math.round(vmax)}°/s 是型錄的 ${Math.round(ratio * 100)}%（t=${r1(tv)} s ${step?.action || ''}）`);
  });
  out.speed[rn] = rows;
}

// ---------------------------------------------------------------- 拍攝姿態的時間窗（tShot 開關前後）
const windows = [['R1', 'shot3'], ['R2', 'shot4']].flatMap(([rn, name]) => {
  const steps = tl.tracks[name].steps;
  return steps.filter(s => s.end.seg).map(s => {
    const off = steps.find(x => x.start >= s.start && !x.end.seg && x !== s)?.start ?? s.start;
    return { seg: s.end.seg, rn, on: s.start, off, from: s.start - .9, to: off + .2 };
  });
}).filter(w => SEGMENTS.some(s => s.id === w.seg)).sort((a, b) => a.on - b.on);
// 前後兩個同一手臂的窗不重疊
for (const w of windows) { const prev = windows.filter(x => x.rn === w.rn && x.off <= w.on).at(-1); if (prev) w.from = Math.max(w.from, prev.to); }

// ---------------------------------------------------------------- 2. 手腕奇異（直線送進／退開、飛拍）
const LINEAR = /送進|退開|飛拍|J6 預轉/;
for (const rn of ['R1', 'R2']) {
  let min = Infinity, at = null;
  for (const s of tl.tracks[rn].steps) {
    if (!LINEAR.test(s.action) && !(s.action === '' && s.ease?.name === 'linear')) continue;
    if (!windows.some(w => w.rn === rn && s.start >= w.from - 1e-6 && s.start <= w.to)) continue;
    for (let k = 0; k <= 10; k++) { const v = Math.abs(tl.tracks[rn].sample(s.start + s.dur * k / 10).j5); if (v < min) { min = v; at = s; } }
  }
  out.wrist[rn] = { minJ5: r1(min), action: at?.action || '' };
  if (min < J5_MIN) failures.push(`${rn} 直線移動時 |J5| 最小 ${r1(min)}°（< ${J5_MIN}°，手腕奇異）：${at?.action || ''}`);
}

// ---------------------------------------------------------------- 3、4. 可達與空間餘裕
const armOf = rn => p.robots[rn].arm;
const reachOf = rn => { const a = armOf(rn), w = a.j.j5.getWorldPosition(new THREE.Vector3()); return w.distanceTo(a.j.j2.getWorldPosition(new THREE.Vector3())) / (LINKS.upper + LINKS.fore); };
const anc = m => { const o = []; for (let x = m; x && x.type !== 'Scene'; x = x.parent) o.push(x.name); return o; };
const meshes = []; scene.traverse(o => { if (o.isMesh && o.geometry) meshes.push(o); });
const visible = m => { for (let x = m; x; x = x.parent) if (!x.visible) return false; return true; };
// 不算實體的：視野錐與標示、地面、光線示意、透明件
const NONSOLID = /^(body-optics-viz|viz-|floor|ground)/;
const solid = m => !anc(m).some(n => NONSOLID.test(n)) && !m.material?.transparent && !m.userData?.fx && !m.isSprite && m.geometry.type !== 'PlaneGeometry';
// 手臂的活動件：J1 以後的手臂本體（不含基座）、機器人側快換、手上的工具、夾著的工件
function movingSet(rn, st) {
  const a = armOf(rn), set = [];
  a.j.j1.traverse(o => { if (o.isMesh && solid(o)) set.push(o); });
  const tool = p.robots[rn].tools[st[rn].tool]; if (tool) tool.root.traverse(o => { if (o.isMesh && solid(o)) set.push(o); });
  p.parts.forEach((x, k) => { if (st[`part${k + 1}`].ref.startsWith(rn + ':') && x.mesh.visible) set.push(x.mesh); });
  return set;
}
function others(rn, st, moving) {
  const own = new Set(moving), base = armOf(rn).root, toolRoots = Object.values(p.robots[rn].tools).map(t => t.root);
  // 其他工件不算（取放時夾爪碰工件是預期的接觸，由 scene 檢查的 allow 規則管）
  return meshes.filter(m => !own.has(m) && visible(m) && solid(m) && !isPart(m) && !anc(m).includes(base.name) && !toolRoots.some(t => anc(m).includes(t.name)));
}
// 包圍盒間隙 < REFINE 時改用網格距離（web/js/mesh-gap.js）
const REFINE = 20, HOLDER = /index|carrier|flip-rotor|flip-finger|pass-belt|ng-belt|nest/;
const isPart = m => /^part-/.test(m.name);
// 物件名稱：網格名稱＋最近的具名上層（例：lens ← viz-B3-2）
const nameOf = m => { const a = anc(m).filter(Boolean); return [...new Set(a.slice(0, 2))].join(' ← ') || m.geometry.type; };
const box = new THREE.Box3(), mb = new THREE.Box3();
function clearance(rn, t) {
  const st = p.apply(t), mov = movingSet(rn, st);
  box.makeEmpty(); for (const m of mov) box.union(mb.setFromObject(m));
  box.expandByScalar(60);
  const near = others(rn, st, mov).filter(m => box.intersectsBox(mb.setFromObject(m)));
  if (!near.length) return { gap: 60, a: '', b: '（60 mm 內沒有其他物件）' };
  const A = mov.map(meshBounds), B = near.map(meshBounds);
  let best = { gap: Infinity };
  for (const x of A) for (const y of B) {
    if (isPart(x.mesh) && HOLDER.test(anc(y.mesh).join('/'))) continue;     // 工件放上治具、載具、翻轉夾指、皮帶是預期的接觸
    // 包圍盒間隙 < REFINE 時改用網格距離（頂點到三角形，兩個方向取小；圓柱、圓盤的包圍盒角落會誇大）
    let g = separatingGap(x, y);
    if (g < REFINE) g = meshGap(x.mesh, y.mesh);
    if (g < best.gap) best = { gap: g, a: nameOf(x.mesh), b: nameOf(y.mesh) };
  }
  // 自身間隙：工具與夾著的工件對自己手臂的基座、肩、上臂、手肘、前臂
  const links = armOf(rn).parts.filter(o => SELF.has(o.name)).map(meshBounds), held = A.filter(x => !anc(x.mesh).includes(armOf(rn).root.name));
  let self = Infinity;
  for (const x of held) for (const y of links) { let g = separatingGap(x, y); if (g < REFINE) g = meshGap(x.mesh, y.mesh); self = Math.min(self, g); }
  best.self = self;
  return best;
}
const SELF = new Set(['base', 'base-ring', 'shoulder', 'J2', 'upper-arm', 'elbow-cap', 'J3', 'forearm']);
const label = n => n;
const SAMPLE = .02;
function poseTask(w) {
  const failures = [];
  let best = { gap: Infinity }, reach = 0, self = Infinity;
  for (let t = w.from; t <= w.to + 1e-9; t += SAMPLE) { const c = clearance(w.rn, t); self = Math.min(self, c.self); if (c.gap < best.gap) best = { ...c, t }; }
  for (let t = w.on; t <= w.off + 1e-9; t += .1) { p.apply(t); reach = Math.max(reach, reachOf(w.rn)); }
  const row = { seg: w.seg, robot: w.rn, gap: r1(best.gap), with: label(best.b), part: best.a, at: r1(best.t), self: r1(self), reach: +reach.toFixed(3) };
  if (best.gap < 0) failures.push(`${w.seg} 包圍盒重疊 ${r1(best.gap)} mm（${best.a} ↔ ${best.b}，t=${r1(best.t)} s；網格干涉看 scene 檢查）`);
  else if (best.gap < GAP_OK) failures.push(`${w.seg} 最小間隙 ${r1(best.gap)} mm（${best.a} ↔ ${best.b}，< ${GAP_OK} mm）`);
  if (self < GAP_OK) failures.push(`${w.seg} 工具／工件與自己手臂的最小間隙 ${r1(self)} mm（< ${GAP_OK} mm）`);
  { let j5 = 0; for (let t = w.on; t <= w.off + 1e-9; t += .05) j5 = Math.max(j5, Math.abs(tl.tracks[w.rn].sample(t).j5)); row.j5Margin = r1(120 - j5); if (120 - j5 < J5_MARGIN) failures.push(`${w.seg} 拍攝時 |J5| ${r1(j5)}°，離限位 ${r1(120 - j5)}°（< ${J5_MARGIN}°）`); }
  if (reach > REACH_MAX) failures.push(`${w.seg} 可達 ${Math.round(reach * 100)}%（> ${REACH_MAX * 100}%）`);
  return { row, failures };
}
// 其他移動（第 2 顆的整個週期，排除拍攝窗）
const otherTimes = rn => {
  const ws = windows.filter(w => w.rn === rn), from = ws[0]?.to ?? 0, to = Math.min(p.total, (ws.find(w => w.from > from + 5)?.from ?? p.total));
  const times = []; for (let t = from; t <= to; t += .05) if (!ws.some(w => t >= w.from && t <= w.to)) times.push(t);
  return { from, to, times };
};
function otherTask(rn, times) {
  let best = { gap: Infinity };
  // 取放件（低速下降、夾爪開合）時夾爪本來就要靠近治具，門檻用 GAP_PLACE；其餘移動用 GAP_OK
  let place = { gap: Infinity };
  for (const t of times) {
    const c = clearance(rn, t), act = tl.activity(t).map(s => s.action).filter(Boolean).join('、');
    if (PLACE_RE.test(act)) { if (c.gap < place.gap) place = { ...c, t, act }; } else if (c.gap < best.gap) best = { ...c, t, act };
  }
  return { best, place };
}

// ---- 分工：子行程各自建一次場景，向主行程一件一件領工作；結果依原本的順序合併，和單行程逐一計算相同
const CHUNK = 24, segs = windows.filter((w, i) => windows.findIndex(x => x.seg === w.seg) === i);   // 每個姿態只算第一顆（之後幾顆姿態相同）
const tasks = [...segs.map((w, i) => ({ kind: 'pose', i })), ...['R1', 'R2'].flatMap(rn => { const n = otherTimes(rn).times.length; return Array.from({ length: Math.ceil(n / CHUNK) }, (_, c) => ({ kind: 'other', rn, c })); })];
const runTask = k => k.kind === 'pose' ? poseTask(segs[k.i]) : otherTask(k.rn, otherTimes(k.rn).times.slice(k.c * CHUNK, (k.c + 1) * CHUNK));
if (process.env.MOTION_WORKER) {
  process.on('message', n => { if (n < 0) process.exit(0); process.send({ n, r: runTask(tasks[n]) }); });
  process.send({ ready: true });
  await new Promise(() => { });
}
const results = await new Promise((ok, fail) => {
  const got = Array(tasks.length), jobs = Math.min(tasks.length, Math.max(1, +process.env.MOTION_JOBS || Math.min(4, availableParallelism() >> 1)));
  let next = 0, left = tasks.length;
  for (let k = 0; k < jobs; k++) {
    const c = fork(fileURLToPath(import.meta.url), [], { env: { ...process.env, MOTION_WORKER: '1' }, serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    c.on('message', m => { if (!m.ready) { got[m.n] = m.r; if (!--left) ok(got); } c.send(next < tasks.length ? next++ : -1); });
    c.on('error', fail); c.on('exit', code => { if (code) fail(new Error(`子行程結束碼 ${code}`)); });
  }
});
for (const [i] of segs.entries()) { out.poses.push(results[i].row); failures.push(...results[i].failures); }
for (const rn of ['R1', 'R2']) {
  const { from, to } = otherTimes(rn), parts = results.filter((_, i) => tasks[i].rn === rn), pick = k => parts.reduce((m, x) => x[k].gap < m.gap ? x[k] : m, { gap: Infinity }), best = pick('best'), place = pick('place');
  out.other[rn] = { gap: r1(best.gap), part: best.a, with: best.b, at: r1(best.t), range: [r1(from), r1(to)], place: { gap: r1(place.gap), part: place.a, with: place.b, at: r1(place.t) } };
  if (best.gap < GAP_OK) failures.push(`${rn} 其他移動最小間隙 ${r1(best.gap)} mm（${best.a} ↔ ${best.b}，t=${r1(best.t)} s ${best.act}）`);
  if (place.gap < GAP_PLACE) failures.push(`${rn} 取放件最小間隙 ${r1(place.gap)} mm（${place.a} ↔ ${place.b}，t=${r1(place.t)} s ${place.act}，< ${GAP_PLACE} mm）`);
}

out.ok = !failures.length;
mkdirSync(join(SITE, 'review'), { recursive: true });
writeFileSync(join(SITE, 'review/motion.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ ok: out.ok, speed: Object.fromEntries(Object.entries(out.speed).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([n, x]) => [n, `${x.peak}/${x.limit} ${x.accel}`]))])), wrist: out.wrist,
  poses: out.poses.map(x => `${x.seg} gap ${x.gap} (${x.part}↔${x.with}) self ${x.self} reach ${x.reach}`), other: out.other, failures, warnings }, null, 1));
process.exit(out.ok ? 0 : 1);
