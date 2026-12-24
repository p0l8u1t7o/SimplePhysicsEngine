// 本站的兩個工具：離散事件模擬（排程）與手臂包裝（IK、直線與點到點的動作時間）。不含站位與流程。
import * as THREE from 'three';
import { ptpTime, chainPath, linTime, S_PEAK_V } from '@core/robot/motion.js';
import { JOINTS, LIMITS as F_LIMITS } from '@core/models/robots/fanuc-m710ic.js';

// ---------------------------------------------------------------- 離散事件模擬：流程寫成 generator，yield 秒數＝等待、yield 資源.get()＝排隊取得、yield 訊號.wait＝等訊號
export function createSim() {
  const heap = []; let seq = 0;
  const sim = {
    now: 0,
    start(gen) { push(sim.now, gen); },
    run() {
      while (heap.length) {
        let k = 0; for (let i = 1; i < heap.length; i++) if (heap[i].t < heap[k].t || heap[i].t === heap[k].t && heap[i].n < heap[k].n) k = i;
        const e = heap.splice(k, 1)[0]; sim.now = e.t; const r = e.gen.next(); if (r.done) continue;
        if (typeof r.value === 'number') push(sim.now + r.value, e.gen); else r.value(e.gen);
      }
    },
    // 資源：同時最多 n 個使用者，先到先用。get() 取得；free() 歸還
    res(name, n = 1) {
      const q = []; let used = 0, peak = 0;
      return { name, n, get peak() { return peak; }, get: () => gen => { if (used < n) { used++; peak = Math.max(peak, used); push(sim.now, gen); } else q.push(gen); }, free() { const g = q.shift(); if (g) push(sim.now, g); else used--; } };
    },
    signal() { const q = []; let on = false; return { get on() { return on; }, fire() { on = true; for (const g of q.splice(0)) push(sim.now, g); }, wait: gen => { if (on) push(sim.now, gen); else q.push(gen); } }; },
  };
  const push = (t, gen) => heap.push({ t, n: seq++, gen });
  return sim;
}

// ---------------------------------------------------------------- 手臂包裝：兩種手臂同一個介面。工具座標：−Y 是工具前進方向，tcp 在吸盤面
const D2R = Math.PI / 180, dist = (a, b) => JOINTS.reduce((s, n) => s + Math.abs(a[n] - b[n]), 0);
export function wrapArm({ arm, tcp, rating, fanuc, use, toolGroup, limits = null, unyaw = false }) {
  const lim = limits ?? arm.limits ?? null, root = arm.root, pick = q => Object.fromEntries(JOINTS.map(n => [n, q[n]]));
  const solver = fanuc ? arm.createSolver({ tool: toolGroup, tcp, approach: new THREE.Vector3(0, -1, 0), toFlange: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2) }) : null;
  const toMount = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);    // 工具（−Y 向前）→ DENSO 工具安裝座（+Z 向前）
  const p = new THREE.Vector3(), set = q => { for (const n of JOINTS) arm.q[n] = q[n]; arm.apply(); };
  const err = pose => { tcp.getWorldPosition(p); toolGroup.getWorldQuaternion(_q); return { position: p.distanceTo(pose.target), angle: _q.angleTo(pose.rot) / D2R }; }, _q = new THREE.Quaternion();
  const wraps = (q, ref) => {                                                // 手腕翻轉與多圈的等價解：取離參考姿態最近的
    let best = q, bd = dist(q, ref);
    for (const [a, s, b] of [[0, 1, 0], [Math.PI, -1, Math.PI], [Math.PI, -1, -Math.PI], [-Math.PI, -1, Math.PI], [-Math.PI, -1, -Math.PI]]) for (const k of [0, 2 * Math.PI, -2 * Math.PI]) for (const m of [0, 2 * Math.PI, -2 * Math.PI]) {
      const c = { ...q, j4: q.j4 + a + k, j5: s * q.j5, j6: q.j6 + b + m }; if (JOINTS.every(n => c[n] >= lims[n][0] * D2R && c[n] <= lims[n][1] * D2R) && dist(c, ref) < bd - 1e-9) { bd = dist(c, ref); best = c; }
    }
    return best;
  };
  // 幾何初值只用「朝前、肘在上」的兩組（手腕翻或不翻）：直線進出時不會落到伸不直的分支；都解不出來才試其他分支
  const lims = lim ?? F_LIMITS;
  function solve(pose, ref) {
    const inv = root.quaternion.clone().invert(), rot = pose.rot.clone().multiply(toMount);
    // R-2000iC 的幾何初值沒有考慮底座轉角：先把目標轉回底座座標再求
    const local = unyaw ? { target: pose.target.clone().sub(root.position).applyQuaternion(inv).add(root.position), rot: inv.clone().multiply(pose.rot) } : pose;
    const list = fanuc ? solver.seeds(local) : arm.seeds(pose.target.clone().sub(tcp.position.clone().applyQuaternion(rot)).sub(root.position).applyQuaternion(inv), inv.clone().multiply(rot), new THREE.Vector3());
    for (const part of [list.slice(0, 2), [ref, ...list]]) {
      let best = null, bs = Infinity;
      for (const s of part) {
        set(s); if (fanuc) solver.ik.solve(tcp, pose.target, pose.rot, 120); else arm.ik.solve(tcp, pose.target, rot, 120); arm.apply();
        const e = err(pose), q = pick(arm.q), bad = e.position + 10 * e.angle, w = bad < .3 ? wraps(q, ref) : q, sc = bad < .3 ? dist(w, ref) : 1e3 + bad; if (sc < bs) { bs = sc; best = { q: w, err: e }; }
      }
      if (bs < 1e3 || part.length > 2) { set(best.q); return best; }
    }
  }
  function track(pose, seed) {
    if (fanuc) { const r = solver.track(pose, seed); return { q: pick(r), err: r.err }; }
    set(seed); arm.ik.solve(tcp, pose.target, pose.rot.clone().multiply(toMount), 40); arm.apply(); return { q: pick(arm.q), err: err(pose) };
  }
  const speed = Object.fromEntries(JOINTS.map(n => [n, rating.max[n] * use]));
  return {
    arm, root, tcp, tool: toolGroup, rating, solve, set, speed, peak: { err: 0 },
    // 點到點：各軸同時起訖
    ptp(q, pose) { const r = solve(pose, q); return { q: r.q, err: r.err, T: Math.max(.5, ptpTime(q, r.q, rating.max, { use })), motion: null }; },
    // 直線：每 60 mm 取一個 IK 子點連續走過去；時間同時滿足關節速度與直線速度
    line(q, from, to, v) {
      const L = from.target.distanceTo(to.target), n = Math.max(2, Math.ceil(L / 60)), pts = [q]; let e = { position: 0, angle: 0 };
      for (let i = 1; i <= n; i++) { const r = track({ target: from.target.clone().lerp(to.target, i / n), rot: from.rot.clone().slerp(to.rot, i / n) }, pts[i - 1]); pts.push(r.q); if (r.err.position > e.position) e = r.err; }
      const path = chainPath(pts, speed, { min: Math.max(.3, linTime(L, v)) }); return { q: pts[n], err: e, T: path.T, motion: e => path.at(e) };
    },
    // reachByIK 用的介面（FANUC 沒有 arm.ik，這裡用同一個解算器包一層）
    reach: { root, q: arm.q, apply: arm.apply, seeds: () => [], ik: { solve: (_t, target, rot) => { solve({ target: target.clone(), rot: rot.clone() }, pick(arm.q)); } } },
  };
}
export { JOINTS, S_PEAK_V };
