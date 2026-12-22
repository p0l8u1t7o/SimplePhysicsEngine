// 站層的手臂動作檢查（check.mjs 的 motion，core 1.24.0；1.29.0 改用最高速度判定）：沿整個週期取樣，讀回每支手臂的關節值，
// 檢查每軸峰值速度對最高速度的比例、關節角是否超出可動範圍、有沒有姿態跳換（一瞬間換到另一個姿態）。預設只警告：超過的列標 warn，整體 ok 仍是 true。
// 站的 project.json 有 "gates": ["motion"] 時（1.30.0，新站範本預設開），有任何一列警告就不通過、擋下發布。
//
// 判定：
//   超過最高速度（RATING.max）  警告。超過多少都算超速，不會因為太快就改列成跳動
//   只超過規劃速度（RATING.plan） 不警告，說明裡註明
//   姿態跳換                     警告。把取樣間隔縮到約 0.02 ms，位移仍然不縮小的才算；不計入峰值速度
//   最高速度是假設值（basis 'assumed'）時，說明裡註明
//
// 取樣：先每 dt 取一次；那一格的平均速度超過最高速度 30% 的，再切成 REFINE 段重取。
// 短動作（0.1 s 左右）只看 0.05 s 的平均會低估峰值，也分不出「很快」與「跳換」。
//
// 手臂來源：
//   1. 場景裡 core 手臂模型自動標記的 userData.robot（core/robot/motion.js 的 tagArm；有 read() 讀回目前關節值）
//   2. project.verify.motion.arms 另外宣告的手臂（站自己做的手臂或滑台）：
//        { name, read: () => ({ j1, … }), max: { j1: rad/s | 直動 mm/s }, speed?: 規劃速度, basis?, limits: { j1: [最小, 最大] 度 | 直動 mm }, linear: ['d3'] }
//        只給 speed 時把它當成最高速度
//
//   project.verify.motion = {
//     dt = 0.05,             // 第一輪的取樣間隔（s）
//     ignore: ['名稱'],      // 不檢查的手臂（root.name 或 arms 的 name）
//     arms: [ … ],
//     clock: (t, 手臂名稱) => 製程時間,   // 播放有快轉、慢動作或凍結時給（1.30.0）：速度＝關節位移 ÷ 製程時間差。沒給時當成實時播放
//   }
//   project.verify.motion = false   // 整站不做這項檢查
// 場景沒有標記的手臂、也沒宣告 arms 時略過（applicable: false）。
const DEG = 180 / Math.PI;
const REFINE = 10, REFINE_FROM = .3;       // 細取樣的段數；平均速度達最高速度幾成才細取樣
const REFINE_MAX = 20;                      // 快轉時細取樣的段數上限（依倍率加密）
const JUMP_SPLITS = 8;                      // 跳換判定：把可疑的一段對半切幾次（5 ms → 約 0.02 ms）
const JUMP_MIN = { deg: .5, mm: .5 };       // 小於這個位移不算跳換

function discover(scene) {
  const found = [];
  scene.traverse(o => { const r = o.userData?.robot; if (r && typeof r.read === 'function') found.push({ root: o, info: r }); });
  // 同型號多支時用場景名稱區分；沒名稱的加序號
  const count = {};
  return found.map(({ root, info }) => {
    const base = root.name || info.model || '手臂';
    count[base] = (count[base] || 0) + 1;
    return { name: base, model: info.model, read: info.read, speed: info.speed || {}, max: info.max || info.speed || {}, basis: info.basis || null, limits: info.limits || {}, linear: info.linear || [], visible: () => { for (let o = root; o; o = o.parent) if (!o.visible) return false; return true; } };
  }).map((a, i, all) => (count[a.name] > 1 ? { ...a, name: `${a.name} #${all.slice(0, i + 1).filter(b => b.name === a.name).length}` } : a));
}

const fmt = (v, d = 2) => +v.toFixed(d);

export function verifyMotion(project, scene, { gate = false } = {}) {
  const cfg = project.verify?.motion;
  if (cfg === false) return { ok: true, applicable: false };
  const ignore = new Set(cfg?.ignore || []);
  const declared = (cfg?.arms || []).map(a => ({ linear: [], limits: {}, basis: null, ...a, speed: a.speed || a.max || {}, max: a.max || a.speed || {}, model: a.model || '站宣告', visible: () => true }));
  const arms = [...discover(scene), ...declared].filter(a => !ignore.has(a.name));
  if (!arms.length) return { ok: true, applicable: false };
  const total = project.total, dt = cfg?.dt ?? .05;
  // 看不見的手臂（情境切換藏起來的）不計速度與範圍，回傳 null
  // 兩個播放時間之間經過的製程時間（s）
  const clock = cfg?.clock, span = (a, t0, t1) => clock ? clock(t1, a.name) - clock(t0, a.name) : t1 - t0;
  let samples = 0;
  const readAll = t => { project.apply(t); samples++; return arms.map(a => { if (!a.visible()) return null; const q = a.read(); return q ? { ...q } : null; }); };
  // 凍結時（製程時間不動）關節也不該動；還在動就是無限快
  const speedOf = (d, h) => (d < 1e-9 ? 0 : h > 1e-9 ? d / h : Infinity);
  const ratioOf = (a, p, q, h) => { let m = 0; if (p && q) for (const n in q) if (a.max[n] > 0 && Number.isFinite(q[n]) && Number.isFinite(p[n])) m = Math.max(m, speedOf(Math.abs(q[n] - p[n]), h) / a.max[n]); return m; };

  // 取樣：[{ t, q: [每支手臂的關節值] }]
  const list = [{ t: 0, q: readAll(0) }];
  for (let i = 1; ; i++) {
    const t = Math.min(i * dt, total), prev = list[list.length - 1];
    if (t - prev.t < 1e-9) break;
    const q = readAll(t), h = t - prev.t;
    // 快轉的一格含很長的製程時間，可能來回動了好幾趟，一定要加密
    const fast = clock ? Math.max(...arms.map(a => span(a, prev.t, t) / h)) : 1;
    if (fast > 1.5 || arms.some((a, k) => ratioOf(a, prev.q[k], q[k], span(a, prev.t, t)) > REFINE_FROM)) {
      const N = Math.min(REFINE_MAX, Math.ceil(REFINE * Math.max(1, fast)));
      for (let n = 1; n < N; n++) { const tn = prev.t + h * n / N; list.push({ t: tn, q: readAll(tn) }); }
    }
    list.push({ t, q });
  }

  // 把 [t0, t1] 一直對半切、取位移較大的一半：連續運動的位移跟著縮小，跳換不會
  function isJump(k, n, t0, q0, t1, q1) {
    const d0 = Math.abs(q1 - q0); let d = d0;
    for (let i = 0; i < JUMP_SPLITS; i++) {
      const tm = (t0 + t1) / 2, qm = readAll(tm)[k]?.[n]; if (!Number.isFinite(qm)) return false;
      if (Math.abs(qm - q0) >= Math.abs(q1 - qm)) { t1 = tm; q1 = qm; } else { t0 = tm; q0 = qm; }
      d = Math.abs(q1 - q0); if (d < d0 / 4) return false;
    }
    return true;
  }

  const rows = [], report = [];
  arms.forEach((a, k) => {
    const g = a.name, peak = {}, min = {}, max = {}, jumps = {}; let seen = false;
    const speedAt = (i, n) => { const p = list[i - 1]?.q[k]?.[n], q = list[i]?.q[k]?.[n]; return Number.isFinite(p) && Number.isFinite(q) ? speedOf(Math.abs(q - p), span(a, list[i - 1].t, list[i].t)) : 0; };
    list.forEach(({ t, q: all }, i) => {
      const q = all[k]; if (!q) return; seen = true;
      for (const [n, v] of Object.entries(q)) {
        if (!Number.isFinite(v)) continue;
        const lin = a.linear.includes(n), val = lin ? v : v * DEG;
        if (!(n in min) || val < min[n].v) min[n] = { v: val, t };
        if (!(n in max) || val > max[n].v) max[n] = { v: val, t };
        const sp = speedAt(i, n), p = list[i - 1]?.q[k]?.[n];
        // 候選：超過最高速度，而且比前後兩段都快很多（連續的快動作前後差不多快）
        if (a.max[n] > 0 && sp > a.max[n] && sp > 3 * Math.max(speedAt(i - 1, n), speedAt(i + 1, n))) {
          const d = Math.abs(v - p) * (lin ? 1 : DEG);
          if (d > (lin ? JUMP_MIN.mm : JUMP_MIN.deg) && isJump(k, n, list[i - 1].t, p, t, v)) { const J = (jumps[n] ||= { n: 0, t, d: 0 }); J.n++; if (d > J.d) { J.d = d; J.t = t; } continue; }
        }
        if (!peak[n] || sp > peak[n].v) peak[n] = { v: sp, t };
      }
    });
    if (!seen) { rows.push({ group: g, name: '取樣', ok: true, warn: false, value: '整個週期都看不見', note: '略過' }); return; }
    const joints = Object.keys(max), out = {}, range = {}, guess = a.basis === 'assumed' ? '；最高速度是假設值' : '', first = rows.length;
    for (const n of joints) {
      const lin = a.linear.includes(n), unit = lin ? 'mm' : '°', top = a.max[n], p = peak[n]?.v ?? 0, ratio = top > 0 ? p / top : null;
      out[n] = { v: fmt(lin ? p : p * DEG, 1), t: fmt(peak[n]?.t ?? 0), ratio: ratio == null ? null : fmt(ratio, 3) };
      range[n] = [fmt(min[n].v, 1), fmt(max[n].v, 1)];
      if (ratio != null && ratio > 1.001) rows.push({ group: g, name: `${n.toUpperCase()} 速度`, ok: true, warn: true, value: `${out[n].v} ${unit}/s（最高 ${fmt(lin ? top : top * DEG, 0)}，${fmt(ratio * 100, 0)}%）`, note: `t=${out[n].t} s 超過最高速度；放慢這段動作或拉長時間${guess}` });
      const lim = a.limits[n];
      if (lim) {
        const over = [min[n].v < lim[0] - 1e-6 ? `${range[n][0]}${unit} < ${lim[0]}（t=${fmt(min[n].t)} s）` : '', max[n].v > lim[1] + 1e-6 ? `${range[n][1]}${unit} > ${lim[1]}（t=${fmt(max[n].t)} s）` : ''].filter(Boolean);
        if (over.length) rows.push({ group: g, name: `${n.toUpperCase()} 範圍`, ok: true, warn: true, value: over.join('；'), note: `超出可動範圍 ${lim[0]}～${lim[1]}${unit}` });
      }
      const J = jumps[n];
      if (J) rows.push({ group: g, name: `${n.toUpperCase()} 姿態跳換`, ok: true, warn: true, value: `${J.n} 次，最大 ${fmt(J.d, 1)}${unit}（t=${fmt(J.t)} s）`, note: '一瞬間換到另一個姿態、沒有插值' });
    }
    if (rows.length === first) {
      const top = joints.filter(n => out[n].ratio != null).sort((x, y) => out[y].ratio - out[x].ratio)[0];
      const above = joints.filter(n => a.speed[n] > 0 && (peak[n]?.v ?? 0) > a.speed[n] * 1.001);
      rows.push({ group: g, name: '速度與範圍', ok: true, warn: false, value: top ? `最高 ${top.toUpperCase()} ${fmt(out[top].ratio * 100, 0)}%` : `${joints.length} 軸`, note: `都在最高速度與可動範圍內${above.length ? `；${above.map(n => n.toUpperCase()).join('、')} 高於規劃速度` : ''}${guess}` });
    }
    report.push({ name: g, model: a.model, basis: a.basis, peak: out, range, jumps: Object.fromEntries(Object.entries(jumps).map(([n, J]) => [n, J.n])) });
  });
  const warnings = rows.filter(x => x.warn).map(x => `${x.group} ${x.name}：${x.value}（${x.note}）`);
  return { ok: !gate || !warnings.length, applicable: true, ...(gate ? { gate } : {}), samples, dt, rows, arms: report, warnings, failures: gate ? warnings : [] };
}
