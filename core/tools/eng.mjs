// 工程計算工具（core 1.25.0，3D工作室內部產品化 B2）：把 core 既有的計算包成命令列，輸入輸出都是 JSON、決定性、不需要瀏覽器。
// 給規劃角色在寫提案與可行性分析時取得數值依據（不必等寫完程式、跑檢查才知道到不到得了、節拍夠不夠）；VS Code 裡直接開發的站也能用。
//
//   node core/tools/eng.mjs <工具> <輸入.json | -> [--out 結果.json]       （- 從 stdin 讀；不用另外加 --import，本檔自己註冊 loader）
//   node core/tools/eng.mjs robots                                         列出支援的手臂與能用的工具
//
//   reach    手臂可達：core/robot/reach.js（DENSO 六軸用 IK、FANUC 用模型自己的解算器、SCARA 與 envelope 用包絡）
//   motion   節拍分項：core/robot/motion.js（PTP 用 IK 解出的關節角＋型錄速度×使用率、直線、單軸梯形、等待），每步秒數與總和
//            NACHI SRA166 有型錄手腕容許值，只算手腕靜態力矩與慣量（1.45.0）
//   payload  負載：core/robot/dynamics.js（手腕靜態力矩與慣量；給了路徑再沿 PTP 軌跡做 MuJoCo 逆動力學，峰值扭矩）；目前只有 VS-068 有參數
//   physics  剛體物料流：core/physics（烘焙）＋analysis.js（通過件數與產能、靜止時間、落點、料箱堆積、夾取滑移）
//
// 輸入格式在各工具的函式上方；輸出一律有 { tool, version, inputHash, ok, … }。inputHash 是輸入 JSON（鍵排序後）的 SHA-1，
// 可行性分析引用結果時用它核對依據是否對應同一份輸入。座標：世界座標 mm、y 朝上（和各站相同）；角度：度。
import './register.mjs';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const VERSION = 1;
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;

// 鍵排序後的 JSON：雜湊與輸出都不受鍵順序影響
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
export const inputHash = input => createHash('sha1').update(JSON.stringify(canon(input))).digest('hex');

let THREE = null;
async function three() {
  if (!THREE) { await import('../verify/dom-stub.mjs'); THREE = await import('three'); }
  return THREE;
}

// ---------------------------------------------------------------- 手臂
// kind：ik6（DENSO 六軸，arm.ik.solve）、fanuc（大型六軸 FANUC／NACHI，arm.createSolver）、scara（包絡）
// wrist：沒有動力學參數，但型錄的手腕容許力矩／慣量齊全（模組的 RATING），payload 只算手腕靜態負載
const SIX = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6'];
export const ROBOTS = {
  'denso-vs068': { kind: 'ik6', file: 'denso-vs068.js', make: m => m.createVS068(), mount: a => a.tool, dynamics: 'denso-vs068.js' },
  'denso-vm60b1': { kind: 'ik6', file: 'denso-vm60b1.js', make: m => m.createVM60B1(), mount: a => a.tool },
  'denso-cobotta-pro900': { kind: 'ik6', file: 'denso-cobotta-pro900.js', make: m => m.createCobottaPro900(), mount: a => a.mount },
  'fanuc-m710ic': { kind: 'fanuc', file: 'fanuc-m710ic.js', make: m => m.createArm() },
  'fanuc-r2000ic': { kind: 'fanuc', file: 'fanuc-r2000ic.js', make: m => m.createArm() },
  'nachi-sra166': { kind: 'fanuc', file: 'nachi-sra166.js', make: m => m.createArm(), wrist: true },
  'denso-hsr065': { kind: 'scara', file: 'denso-hsr065.js' },
};

async function loadRobot(id, { base = {}, tcp = [0, 0, 0] } = {}) {
  const def = ROBOTS[id];
  if (!def) throw new Error(`不支援的手臂 ${id}；支援：${Object.keys(ROBOTS).join('、')}（其他型號用 envelope 包絡）`);
  const T = await three(), mod = await import(new URL(`../models/robots/${def.file}`, import.meta.url).href);
  if (def.kind === 'scara') return { id, def, mod, T };
  const arm = def.make(mod), at = base.at || [0, 0, 0];
  if (id === 'fanuc-r2000ic' && base.rotY) throw new Error('fanuc-r2000ic 的底座不能旋轉（解算器假設底座朝向不變），把工作點換到底座座標再算');
  arm.root.position.set(...at); arm.root.rotation.y = (base.rotY || 0) * D2R; arm.root.updateMatrixWorld(true);
  const tcpObj = new T.Object3D(), t = Array.isArray(tcp) ? tcp : [0, 0, Number(tcp) || 0];
  let solver = null;
  if (def.kind === 'ik6') { def.mount(arm).add(tcpObj); tcpObj.position.set(...t); }
  else {   // FANUC：工具掛在法蘭，法蘭 +X 為工具軸；tcp 給 [0,0,L] 時沿工具軸（x）
    const tool = new T.Group(); arm.flange.add(tool); tool.add(tcpObj); tcpObj.position.set(t[2] || 0, t[1] || 0, -(t[0] || 0));
    arm.root.updateMatrixWorld(true); solver = arm.createSolver({ tool, tcp: tcpObj });
  }
  arm.root.updateMatrixWorld(true);
  return { id, def, mod, T, arm, tcp: tcpObj, solver, speed: mod.RATING?.speed, limits: def.kind === 'ik6' ? arm.limits : mod.LIMITS };
}

// 工具姿態：'down'（預設，工具軸朝下）、{ quaternion: [x,y,z,w] }、{ euler: [rx,ry,rz]（度，XYZ） }
function toolQuat(R, p) {
  const T = R.T, spec = p.tool ?? 'down';
  if (spec === 'down') return R.def.kind === 'fanuc' ? new T.Quaternion().setFromUnitVectors(new T.Vector3(1, 0, 0), new T.Vector3(0, -1, 0)) : new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, 0));
  if (spec.quaternion) return new T.Quaternion(...spec.quaternion);
  if (spec.euler) return new T.Quaternion().setFromEuler(new T.Euler(...spec.euler.map(v => v * D2R)));
  throw new Error(`點「${p.name}」的 tool 格式不對（'down'、{ quaternion }、{ euler }）`);
}

// 解一個點：回傳 { q（rad）, err（mm）}；ref 是上一個點的解（PTP 鏈接時選最近的解，避免手腕翻轉）
function solvePoint(R, p, ref = null, { tol = 1, iters = 120 } = {}) {
  const T = R.T, target = new T.Vector3(...p.pos), quat = toolQuat(R, p), got = new T.Vector3();
  if (R.def.kind === 'fanuc') {
    const c = R.solver.solve({ target, rot: quat }, ref);
    R.arm.setJoints?.(c);
    return { q: Object.fromEntries(SIX.map(n => [n, c[n]])), err: c.err.position, angle: c.err.angle };
  }
  const arm = R.arm, save = { ...arm.q };
  const geo = arm.seeds ? arm.seeds(target, quat) : arm.seedJoints ? [...(arm.seedJoints(target, quat, { elbowDown: true }) || []), ...(arm.seedJoints(target, quat, { elbowDown: false }) || [])] : [];
  let best = null;
  for (const s of [...(ref ? [ref] : []), ...geo, save]) {
    Object.assign(arm.q, s); arm.ik.solve(R.tcp, target, quat, iters); arm.apply(); arm.root.updateMatrixWorld(true);
    const e = R.tcp.getWorldPosition(got).distanceTo(target), d = ref ? SIX.reduce((a, n) => a + Math.abs(arm.q[n] - ref[n]), 0) : 0;
    // 先比誤差（到得了的都算同一級），到得了時再比和上一個解的距離
    const score = (e <= tol ? 0 : 1e6 + e) + d;
    if (!best || score < best.score) best = { score, q: { ...arm.q }, err: e };
    if (!ref && e <= tol) break;
  }
  Object.assign(arm.q, save); arm.apply();
  return { q: best.q, err: best.err };
}

const degs = q => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, r1(v * R2D)]));
const limitHits = (R, q) => R.mod.limitHits ? R.mod.limitHits(q) : SIX.filter(n => R.limits?.[n] && (q[n] * R2D < R.limits[n][0] - 0.5 || q[n] * R2D > R.limits[n][1] + 0.5));

function envelopeOf(id, R) {
  if (id === 'denso-hsr065') {
    const H = R.mod.HSR065, j2 = Math.max(...H.limits.j2.map(Math.abs)) * D2R;
    // J2 轉到極限時兩臂最靠近：|L1 + L2∠j2|
    return { rMin: r1(Math.sqrt(H.L1 ** 2 + H.L2 ** 2 + 2 * H.L1 * H.L2 * Math.cos(j2))),
      rMax: H.L1 + H.L2, yMin: H.flange0 - H.limits.d3[1], yMax: H.flange0, note: `J1 ${H.limits.j1.join('～')}° 的死區沒有算進包絡` };
  }
  return null;
}

// ---------------------------------------------------------------- reach
// { robot, base: { at, rotY }, tcp: [x,y,z] | 長度, tol = 1, points: [{ name, pos, tool }] }
// 或 { envelope: { base, rMin, rMax, yMin, yMax }, points }
export async function reach(input) {
  const points = input.points || [];
  if (!points.length) throw new Error('reach 要給 points');
  const { reachByEnvelope } = await import('../robot/reach.js');
  if (input.envelope || ROBOTS[input.robot]?.kind === 'scara') {
    let env = input.envelope, note = '';
    if (!env) {
      const R = await loadRobot(input.robot), e = envelopeOf(input.robot, R), at = input.base?.at || [0, 0, 0];
      const L = Array.isArray(input.tcp) ? (input.tcp[2] || 0) : Number(input.tcp) || 0;   // 工具朝下，TCP 比法蘭低 L
      env = { base: at, rMin: e.rMin, rMax: e.rMax, yMin: at[1] + e.yMin - L, yMax: at[1] + e.yMax - L }; note = e.note + (L ? `；高度已扣工具長 ${L} mm` : '');
    }
    const rows = reachByEnvelope(env, points);
    return { method: 'envelope', envelope: env, ...(note ? { note } : {}), ok: rows.every(r => r.ok), rows };
  }
  const R = await loadRobot(input.robot, input), tol = input.tol ?? 1, joints = {};
  const rows = points.map(p => {
    const s = solvePoint(R, p, null, { tol }), ok = s.err <= tol && !(s.angle > 1), hits = ok ? limitHits(R, s.q) : [];
    if (ok) joints[p.name] = degs(s.q);
    return { group: '可達', name: p.name, ok: ok && !hits.length, value: ok ? `誤差 ${r1(s.err)} mm` : s.err <= tol ? `姿態差 ${r1(s.angle)}°` : `差 ${r1(s.err)} mm`,
      note: !ok ? '工作點超出手臂範圍或姿態到不了（換位置、加高或換臂長）' : hits.length ? `關節超出範圍：${hits.join('、')}` : '' };
  });
  return { method: R.def.kind === 'fanuc' ? 'model-solver' : 'ik', robot: input.robot, ok: rows.every(r => r.ok), rows, joints };
}

// ---------------------------------------------------------------- motion
// { robot, base, tcp, use = 1（型錄速度使用率）, accel（各軸 rad/s²，選填）, points: [...同 reach],
//   steps: [{ name, ptp: ['A','B'] } | { name, ptpJ: [{ j1… 度 }, { … }] } | { name, lin: { dist | from/to（點名稱）, v, accel } } |
//           { name, axis: { dist, v, a } } | { name, wait: 秒 }], target（目標節拍，選填） }
export async function motion(input) {
  const { ptpTime, linTime, trapezoid } = await import('../robot/motion.js');
  const steps = input.steps || [];
  if (!steps.length) throw new Error('motion 要給 steps');
  const use = input.use ?? 1;
  let R = null, last = null;
  const solved = {};
  const need = () => R || (() => { throw new Error('有 ptp 步驟時要給 robot'); })();
  if (input.robot && ROBOTS[input.robot]?.kind !== 'scara') R = await loadRobot(input.robot, input);
  const pt = name => { const p = (input.points || []).find(x => x.name === name); if (!p) throw new Error(`找不到點「${name}」`); return p; };
  const rows = [];
  for (const s of steps) {
    let seconds, basis;
    if (s.ptp || s.ptpJ) {
      need();
      let qa, qb;
      if (s.ptpJ) [qa, qb] = s.ptpJ.map(j => Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v * D2R])));
      else {
        const get = name => { if (!solved[name]) { const r = solvePoint(R, pt(name), last); if (r.err > (input.tol ?? 1)) throw new Error(`點「${name}」到不了（差 ${r1(r.err)} mm），先用 reach 調整位置`); solved[name] = r.q; } last = solved[name]; return solved[name]; };
        qa = get(s.ptp[0]); qb = get(s.ptp[1]);
      }
      seconds = ptpTime(qa, qb, R.speed, { use, accel: input.accel || null, min: s.min || 0 });
      const slow = SIX.reduce((m, n) => qa[n] == null ? m : (Math.abs(qb[n] - qa[n]) / R.speed[n] > Math.abs(qb[m] - qa[m]) / R.speed[m] ? n : m), 'j1');
      basis = `PTP 五次 S 曲線，最慢軸 ${slow.toUpperCase()} 轉 ${r1(Math.abs(qb[slow] - qa[slow]) * R2D)}°，型錄速度 ×${use}`;
    } else if (s.lin) {
      const d = s.lin.dist ?? Math.hypot(...pt(s.lin.from).pos.map((v, i) => v - pt(s.lin.to).pos[i]));
      seconds = linTime(d, s.lin.v, { accel: s.lin.accel || 0, min: s.min || 0 });
      basis = `直線 ${r1(d)} mm、${s.lin.v} mm/s${s.lin.accel ? `、加速度 ${s.lin.accel} mm/s²` : ''}（五次 S 曲線）`;
    } else if (s.axis) {
      seconds = Math.max(s.min || 0, trapezoid(s.axis.dist, s.axis.v, s.axis.a).T);
      basis = `單軸梯形 ${s.axis.dist} mm、${s.axis.v} mm/s、${s.axis.a} mm/s²`;
    } else if (s.wait != null) { seconds = Number(s.wait); basis = s.basis || '等待／動作時間（輸入值）'; }
    else throw new Error(`步驟「${s.name}」要有 ptp、ptpJ、lin、axis 或 wait`);
    rows.push({ name: s.name, seconds: r3(seconds), basis });
  }
  const total = r3(rows.reduce((a, r) => a + r.seconds, 0)), target = input.target ?? null;
  return { robot: input.robot || null, use, steps: rows, total, target, ok: target == null || total <= target, ...(Object.keys(solved).length ? { joints: Object.fromEntries(Object.entries(solved).map(([k, q]) => [k, degs(q)])) } : {}) };
}

// ---------------------------------------------------------------- payload
// 只有型錄手腕容許值的手臂：靜態力矩與慣量（工具座標：+Z 是工具軸，原點在法蘭面；dynamicFactor 是加減速的放大係數，預設 1）
async function wristPayload(input, def) {
  const mod = await import(new URL(`../models/robots/${def.file}`, import.meta.url).href), { payloadWrist } = await import('../robot/dynamics.js');
  const pl = input.payload, rating = mod.RATING, f = input.dynamicFactor ?? 1, rows = [];
  if (!(pl?.mass > 0)) throw new Error('payload.mass 要大於 0（kg）');
  if (input.path) throw new Error(`${input.robot} 沒有動力學參數，不能算路徑扭矩（拿掉 path，只算手腕靜態負載）`);
  // j6 座標：x 是法蘭軸；工具 +Z → j6 +X
  const spec = { tool: { pos: [mod.K.flange, 0, 0], quat: [Math.SQRT1_2, 0, Math.SQRT1_2, 0] }, links: [{ pos: [mod.K.wrist, 0, 0] }] }, w = payloadWrist(spec, pl);
  rows.push({ group: '負載', name: '負載質量', ok: pl.mass <= rating.payload, value: pl.mass, note: `型錄最大可搬重量 ${rating.payload} kg` });
  for (const k of ['j4', 'j5', 'j6']) {
    const m = w.moment[k] * f;
    rows.push({ group: '負載', name: `${k.toUpperCase()} 負載力矩`, ok: m <= rating.moment[k], value: r3(m), note: `容許 ${rating.moment[k]} N·m（${Math.round(m / rating.moment[k] * 100)}%，${rating.source}${f !== 1 ? `；含動態係數 ${f}` : ''}）` });
    rows.push({ group: '負載', name: `${k.toUpperCase()} 負載慣量`, ok: w.inertia[k] <= rating.inertia[k], value: +w.inertia[k].toFixed(4), note: `容許 ${rating.inertia[k]} kg·m²（${Math.round(w.inertia[k] / rating.inertia[k] * 100)}%）` });
  }
  return { robot: input.robot, estimated: false, note: '手腕靜態負載對照型錄容許值；沒有這一型的動力學參數，關節扭矩要請原廠用負載資料確認', dynamicFactor: f,
    wrist: { moment: Object.fromEntries(Object.entries(w.moment).map(([k, v]) => [k, r3(v)])), distance: Object.fromEntries(Object.entries(w.distance).map(([k, v]) => [k, r1(v)])) }, ok: rows.every(r => r.ok), rows };
}
// { robot: 'denso-vs068', payload: { mass, com: [x,y,z]（工具座標 mm）, inertia? }, path?: { base, tcp, points, sequence: ['A','B',…], use = 1, hz = 100 } }
export async function payload(input) {
  const def = ROBOTS[input.robot];
  if (def?.wrist) return wristPayload(input, def);
  if (!def?.dynamics) throw new Error(`${input.robot} 還沒有動力學參數（目前只有 ${Object.entries(ROBOTS).filter(([, d]) => d.dynamics).map(([k]) => k).join('、')}；其他型號見 PENDING B4）`);
  const dyn = await import(new URL(`../robot/dynamics/${def.dynamics}`, import.meta.url).href), spec = Object.values(dyn).find(v => v?.joints && v?.links);
  const { payloadWrist, inverseDynamics } = await import('../robot/dynamics.js');
  const pl = input.payload;
  if (!(pl?.mass > 0)) throw new Error('payload.mass 要大於 0（kg）');
  const w = payloadWrist(spec, pl), rating = spec.rating || {}, rows = [];
  if (rating.payload) rows.push({ group: '負載', name: '負載質量', ok: pl.mass <= rating.payload, value: pl.mass, note: `型錄最大可搬重量 ${rating.payload} kg` });
  for (const k of ['j4', 'j5', 'j6']) {
    if (rating.moment?.[k]) rows.push({ group: '負載', name: `${k.toUpperCase()} 負載力矩`, ok: w.moment[k] <= rating.moment[k], value: r3(w.moment[k]), note: `容許 ${rating.moment[k]} N·m（${Math.round(w.moment[k] / rating.moment[k] * 100)}%，型錄值需核對）` });
    if (rating.inertia?.[k]) rows.push({ group: '負載', name: `${k.toUpperCase()} 負載慣量`, ok: w.inertia[k] <= rating.inertia[k], value: +w.inertia[k].toFixed(4), note: `容許 ${rating.inertia[k]} kg·m²（${Math.round(w.inertia[k] / rating.inertia[k] * 100)}%）` });
  }
  let dynamics = null;
  if (input.path?.sequence?.length > 1) {
    const { ptpTime, sCurve } = await import('../robot/motion.js');
    const P = input.path, R = await loadRobot(input.robot, P), hz = P.hz || 100;
    const pt = name => { const p = (P.points || []).find(x => x.name === name); if (!p) throw new Error(`找不到點「${name}」`); return p; };
    let last = null;
    const qs = P.sequence.map(n => { const r = solvePoint(R, pt(n), last); if (r.err > 1) throw new Error(`點「${n}」到不了（差 ${r1(r.err)} mm）`); last = r.q; return r.q; });
    const samples = []; let t = 0;
    for (let i = 1; i < qs.length; i++) {
      const T = ptpTime(qs[i - 1], qs[i], R.speed, { use: P.use ?? 1 }), n = Math.max(2, Math.ceil(T * hz));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) { const s = sCurve(k / n); samples.push({ t: t + k / n * T, q: Object.fromEntries(SIX.map(j => [j, qs[i - 1][j] + (qs[i][j] - qs[i - 1][j]) * s])) }); }
      t += T;
    }
    const r = await inverseDynamics(spec, samples, { payload: pl });
    rows.push(...r.rows.filter(x => /峰值扭矩|連續/.test(x.name)));
    dynamics = { seconds: r3(t), hash: r.hash, peak: Object.fromEntries(Object.entries(r.peak).map(([k, v]) => [k, { tau: r3(v.tau), limit: v.limit, ratio: v.ratio == null ? null : r3(v.ratio) }])) };
  }
  return { robot: input.robot, estimated: true, note: '動力學參數與關節扭矩上限是估計值（只做量級評估），正式評估要用廠商資料', wrist: { moment: Object.fromEntries(Object.entries(w.moment).map(([k, v]) => [k, r3(v)])), distance: Object.fromEntries(Object.entries(w.distance).map(([k, v]) => [k, r1(v)])) }, ...(dynamics ? { dynamics } : {}), ok: rows.every(r => r.ok), rows };
}

// ---------------------------------------------------------------- physics
// { spec: core/physics 的 bake spec（函式欄位改成關鍵格：kinematics／grippers 的 keys: [{ t, pos, rot }]，之間線性內插）,
//   analyze: { flow: { axis, at, from, to, region }, settle: { speed, ids }, landings: { region }, pile: { t, region, approachDeg, clearance }, slip: [{ body, by, from, to }] } }
const keyed = keys => t => {
  const k = [...keys].sort((a, b) => a.t - b.t);
  if (t <= k[0].t) return { pos: k[0].pos, rot: k[0].rot || [0, 0, 0] };
  for (let i = 1; i < k.length; i++) if (t <= k[i].t) { const u = (t - k[i - 1].t) / (k[i].t - k[i - 1].t), L = (a, b) => a.map((v, j) => v + (b[j] - v) * u); return { pos: L(k[i - 1].pos, k[i].pos), rot: L(k[i - 1].rot || [0, 0, 0], k[i].rot || [0, 0, 0]) }; }
  return { pos: k.at(-1).pos, rot: k.at(-1).rot || [0, 0, 0] };
};
export async function physics(input) {
  const { bake, hashBaked } = await import('../physics/physics.js'), A = await import('../physics/analysis.js');
  const s = structuredClone(input.spec || {});
  for (const list of [s.kinematics, s.grippers]) for (const k of list || []) { if (!Array.isArray(k.keys) || !k.keys.length) throw new Error(`${k.id} 要給 keys（關鍵格 [{ t, pos, rot }]）`); k.pose = keyed(k.keys); delete k.keys; }
  const b = await bake(s), a = input.analyze || {}, out = {};
  if (a.flow) { const f = A.flowStats(b, a.flow); out.flow = { count: f.count, perMinute: r1(f.perMinute), gap: f.gap && { min: r3(f.gap.min), mean: r3(f.gap.mean) }, density: f.density == null ? null : r3(f.density), times: f.times.slice(0, 50).map(r3) }; }
  if (a.settle) { const t = A.settleTime(b, a.settle); out.settle = { seconds: t == null ? null : r3(t) }; }
  if (a.landings) out.landings = A.landings(b, a.landings).map(l => ({ id: l.id, t: l.t == null ? null : r3(l.t), pos: l.pos && Array.from(l.pos, r1) }));
  if (a.pile) { const p = A.pileStats(b, a.pile.t ?? b.duration, a.pile); out.pile = { count: p.count, height: r1(p.height), graspable: p.graspable.length, ids: p.graspable.map(g => g.id) }; }
  if (a.slip) out.slip = a.slip.map(x => { const r = A.slip(b, x.body, x.by, x); return { body: x.body, by: x.by, max: r ? r1(r.max) : null, final: r ? r1(r.final) : null }; });
  const { ms, ...stats } = b.stats;      // 計時不進輸出（決定性）
  return { hash: hashBaked(b), duration: b.duration, stats, ok: true, analysis: out };
}

// ---------------------------------------------------------------- 入口
export const TOOLS = { reach, motion, payload, physics };
export async function runTool(name, input) {
  const fn = TOOLS[name];
  if (!fn) throw new Error(`不認得的工具 ${name}；可以用 ${Object.keys(TOOLS).join('、')}`);
  return { tool: name, version: VERSION, inputHash: inputHash(input), ...(await fn(input)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2), outAt = args.indexOf('--out'), out = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
  const [name, src] = args;
  try {
    if (name === 'robots') {
      console.log(JSON.stringify(Object.fromEntries(Object.entries(ROBOTS).map(([k, d]) => [k, { reach: d.kind === 'scara' ? 'envelope' : d.kind === 'fanuc' ? 'solver' : 'ik', motion: d.kind !== 'scara', payload: d.dynamics ? true : d.wrist ? 'wrist' : false }])), null, 2));
      process.exit(0);
    }
    if (!name || !src) { console.error('用法：node core/tools/eng.mjs <reach|motion|payload|physics> <輸入.json|-> [--out 結果.json]；node core/tools/eng.mjs robots'); process.exit(2); }
    const text = src === '-' ? readFileSync(0, 'utf8') : readFileSync(src, 'utf8');
    const result = await runTool(name, JSON.parse(text.replace(/^\uFEFF/, '')));
    const json = JSON.stringify(result, null, 2) + '\n';
    if (out) { mkdirSync(dirname(resolve(out)), { recursive: true }); writeFileSync(out, json); console.log(`${result.ok ? '✓' : '✗'} ${name}：結果寫到 ${out}`); }
    else process.stdout.write(json);
    process.exit(result.ok ? 0 : 1);
  } catch (e) { console.error(`✗ ${e.message}`); process.exit(2); }
}
