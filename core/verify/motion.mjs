// 站層的手臂動作檢查（check.mjs 的 motion，core 1.24.0）：沿整個週期取樣，讀回每支手臂的關節值，
// 檢查每軸峰值速度對型錄額定速度的比例、關節角是否超出可動範圍、有沒有瞬間跳動（瞬移）。只警告：超過的列標 warn，整體 ok 仍是 true。
//
// 手臂來源：
//   1. 場景裡 core 手臂模型自動標記的 userData.robot（core/robot/motion.js 的 tagArm；有 read() 讀回目前關節值）
//   2. project.verify.motion.arms 另外宣告的手臂（站自己做的手臂或滑台）：
//        { name, read: () => ({ j1, … }), speed: { j1: rad/s | 直動 mm/s }, limits: { j1: [最小, 最大] 度 | 直動 mm }, linear: ['d3'] }
//
//   project.verify.motion = {
//     dt = 0.05,             // 取樣間隔（s）
//     jump = 3,              // 速度超過額定的幾倍算「跳動」（站直接把關節設到新值、沒有插值）；跳動不計入峰值速度
//     ignore: ['名稱'],      // 不檢查的手臂（root.name 或 arms 的 name）
//     arms: [ … ],
//   }
//   project.verify.motion = false   // 整站不做這項檢查
// 場景沒有標記的手臂、也沒宣告 arms 時略過（applicable: false）。
const DEG = 180 / Math.PI;

function discover(scene) {
  const found = [];
  scene.traverse(o => { const r = o.userData?.robot; if (r && typeof r.read === 'function') found.push({ root: o, info: r }); });
  // 同型號多支時用場景名稱區分；沒名稱的加序號
  const count = {};
  return found.map(({ root, info }) => {
    const base = root.name || info.model || '手臂';
    count[base] = (count[base] || 0) + 1;
    return { name: base, model: info.model, read: info.read, speed: info.speed || {}, limits: info.limits || {}, linear: info.linear || [], visible: () => { for (let o = root; o; o = o.parent) if (!o.visible) return false; return true; } };
  }).map((a, i, all) => (count[a.name] > 1 ? { ...a, name: `${a.name} #${all.slice(0, i + 1).filter(b => b.name === a.name).length}` } : a));
}

const fmt = (v, d = 2) => +v.toFixed(d);

export function verifyMotion(project, scene) {
  const cfg = project.verify?.motion;
  if (cfg === false) return { ok: true, applicable: false };
  const ignore = new Set(cfg?.ignore || []);
  const arms = [...discover(scene), ...(cfg?.arms || []).map(a => ({ linear: [], speed: {}, limits: {}, ...a, model: a.model || '站宣告', visible: () => true }))].filter(a => !ignore.has(a.name));
  if (!arms.length) return { ok: true, applicable: false };
  const total = project.total, dt = cfg?.dt ?? 0.05, jumpRatio = cfg?.jump ?? 3;
  const st = arms.map(a => ({ prev: null, peak: {}, min: {}, max: {}, jumps: {}, seen: false }));
  let samples = 0;
  for (let i = 0, t = 0; t <= total + 1e-9; i++, t = i * dt) {
    project.apply(t); samples++;
    arms.forEach((a, k) => {
      const s = st[k], q = a.read();
      if (!q) { s.prev = null; return; }
      // 看不見的手臂（情境切換藏起來的）不計範圍與速度
      if (!a.visible()) { s.prev = null; return; }
      s.seen = true;
      for (const [j, v] of Object.entries(q)) {
        if (!Number.isFinite(v)) continue;
        const lin = a.linear.includes(j), val = lin ? v : v * DEG;
        if (!(j in s.min) || val < s.min[j].v) s.min[j] = { v: val, t };
        if (!(j in s.max) || val > s.max[j].v) s.max[j] = { v: val, t };
        if (s.prev && Number.isFinite(s.prev[j])) {
          const sp = Math.abs(v - s.prev[j]) / dt, rated = a.speed[j];
          if (rated > 0 && sp > rated * jumpRatio) { const J = (s.jumps[j] ||= { n: 0, t, d: 0 }); J.n++; const d = lin ? Math.abs(v - s.prev[j]) : Math.abs(v - s.prev[j]) * DEG; if (d > J.d) { J.d = d; J.t = t; } }
          else if (!s.peak[j] || sp > s.peak[j].v) s.peak[j] = { v: sp, t };
        }
      }
      s.prev = q;
    });
  }
  const rows = [], report = [];
  arms.forEach((a, k) => {
    const s = st[k], g = a.name;
    if (!s.seen) { rows.push({ group: g, name: '取樣', ok: true, warn: false, value: '整個週期都看不見', note: '略過' }); return; }
    const joints = Object.keys(s.max);
    const peak = {}, range = {};
    for (const j of joints) {
      const lin = a.linear.includes(j), unit = lin ? 'mm' : '°', rated = a.speed[j], p = s.peak[j]?.v ?? 0;
      const ratio = rated > 0 ? p / rated : null;
      peak[j] = { v: fmt(lin ? p : p * DEG, 1), t: fmt(s.peak[j]?.t ?? 0), ratio: ratio == null ? null : fmt(ratio, 3) };
      range[j] = [fmt(s.min[j].v, 1), fmt(s.max[j].v, 1)];
      if (ratio != null && ratio > 1) rows.push({ group: g, name: `${j.toUpperCase()} 速度`, ok: true, warn: true, value: `${peak[j].v} ${unit}/s（額定 ${fmt(lin ? rated : rated * DEG, 0)}，${fmt(ratio * 100, 0)}%）`, note: `t=${peak[j].t} s 超過額定速度；放慢這段動作或拉長時間` });
      const lim = a.limits[j];
      if (lim) {
        const over = [s.min[j].v < lim[0] - 1e-6 ? `${range[j][0]}${unit} < ${lim[0]}（t=${fmt(s.min[j].t)} s）` : '', s.max[j].v > lim[1] + 1e-6 ? `${range[j][1]}${unit} > ${lim[1]}（t=${fmt(s.max[j].t)} s）` : ''].filter(Boolean);
        if (over.length) rows.push({ group: g, name: `${j.toUpperCase()} 範圍`, ok: true, warn: true, value: over.join('；'), note: `超出可動範圍 ${lim[0]}～${lim[1]}${unit}` });
      }
      const J = s.jumps[j];
      if (J) rows.push({ group: g, name: `${j.toUpperCase()} 跳動`, ok: true, warn: true, value: `${J.n} 次，最大 ${fmt(J.d, 1)}${unit}（t=${fmt(J.t)} s）`, note: `兩個取樣點之間超過額定速度 ${jumpRatio} 倍：關節直接設到新值、沒有插值` });
    }
    if (!rows.some(x => x.group === g)) {
      const top = joints.filter(j => peak[j].ratio != null).sort((x, y) => peak[y].ratio - peak[x].ratio)[0];
      rows.push({ group: g, name: '速度與範圍', ok: true, warn: false, value: top ? `最高 ${top.toUpperCase()} ${fmt(peak[top].ratio * 100, 0)}%` : `${joints.length} 軸`, note: '都在額定速度與可動範圍內' });
    }
    report.push({ name: g, model: a.model, peak, range, jumps: Object.fromEntries(Object.entries(s.jumps).map(([j, J]) => [j, J.n])) });
  });
  return { ok: true, applicable: true, samples, dt, rows, arms: report, warnings: rows.filter(x => x.warn).map(x => `${x.group} ${x.name}：${x.value}（${x.note}）`), failures: [] };
}
