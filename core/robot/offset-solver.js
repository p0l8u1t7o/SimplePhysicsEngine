// 大型六軸手臂的逆解（core 1.45.0）：J1→J2 有水平偏移、前臂有垂直偏移、J4／J5／J6 三軸交於一點的構型（NACHI SRA、FANUC M／R 系列）。
// 由 fanuc-m710ic.js 的 createSolver 抽出，新的大型手臂模型用這一份；多了 valid（J2／J3 連動限位）。
//   const solve = offsetSolver({ root, j, q, apply, K, limits, options, valid });   // 模型建立時呼叫一次
//   const s = solve({ tool, tcp });  const c = s.solve({ target, rot }, ref);        // c = { j1…j6（rad）, err: { position, angle } }
// K：{ j2h, j1x, upper, foreOff, fore, wrist, flange }（mm）；limits：度；底座水平，可平移、可繞 Y 旋轉。
import * as THREE from 'three';
import { createIK } from './kinematics.js';

const D2R = Math.PI / 180, JOINTS = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6'], TURN = 2 * Math.PI;

export function offsetSolver({ root, j, q, apply, K, limits, options = {}, valid = () => true }) {
  const set = c => { for (const n of JOINTS) q[n] = c[n]; apply(); };
  const dist = (a, b) => JOINTS.reduce((s, n) => s + Math.abs(a[n] - b[n]), 0);
  const inLimits = c => JOINTS.every(n => c[n] >= limits[n][0] * D2R - 1e-9 && c[n] <= limits[n][1] * D2R + 1e-9);
  const wrap = (n, v) => { const [lo, hi] = limits[n].map(x => x * D2R); for (const k of [0, TURN, -TURN]) if (v + k >= lo && v + k <= hi) return v + k; return THREE.MathUtils.clamp(v, lo, hi); };

  // tool：掛在 flange 下的工具座標（姿態目標）；tcp：tool 的直接子物件（位置目標）。
  // approach：tool 局部座標中與法蘭軸（flange +X）同向的單位向量；toFlange：tool → flange 的旋轉。預設由 tool.quaternion 推得。
  return function createSolver({ tool, tcp, approach = null, toFlange = null }) {
    toFlange = toFlange || tool.quaternion.clone().invert();
    approach = approach || new THREE.Vector3(1, 0, 0).applyQuaternion(toFlange);
    const ik = createIK({ q, j, tool, apply, limits, ...options });
    const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

    // 幾何初始解：肩部前後 × 肘上／肘下 × 手腕翻轉共八組（肩部朝前的四組在前）
    function seeds(pose) {
      const dir = approach.clone().applyQuaternion(pose.rot);
      const origin = pose.target.clone().sub(tcp.position.clone().applyQuaternion(pose.rot));
      const base = root.quaternion.clone(), unbase = base.clone().invert();   // 底座只繞 Y 旋轉
      const w = origin.addScaledVector(dir, -(K.wrist + K.flange)).sub(root.position).applyQuaternion(unbase).sub(new THREE.Vector3(0, K.j2h, 0));
      const a = K.upper, b = Math.hypot(K.fore, K.foreOff), phi = Math.atan2(K.foreOff, K.fore), reach = Math.hypot(w.x, w.z), j1f = Math.atan2(-w.z, w.x), out = [];
      for (const [j1, radial] of [[j1f, reach - K.j1x], [j1f + Math.PI, -reach - K.j1x]]) {
        const elbow = Math.acos(THREE.MathUtils.clamp((radial * radial + w.y * w.y - a * a - b * b) / (2 * a * b), -1, 1));
        for (const beta of [-elbow, elbow]) {
          const j2 = Math.atan2(w.y, radial) - Math.atan2(b * Math.sin(beta), a + b * Math.cos(beta)) - Math.PI / 2, j3 = beta + Math.PI / 2 - phi;
          const shoulder = base.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Y, j1)).multiply(new THREE.Quaternion().setFromAxisAngle(Z, j2 + j3));
          const m = new THREE.Matrix4().makeRotationFromQuaternion(shoulder.invert().multiply(pose.rot).multiply(toFlange)).elements;
          const j5 = Math.acos(THREE.MathUtils.clamp(m[0], -1, 1));
          let j4 = 0, j6 = Math.atan2(m[6], m[5]); if (Math.sin(j5) > 1e-5) { j4 = Math.atan2(m[2], m[1]); j6 = Math.atan2(m[8], -m[4]); }
          for (const [w4, w5, w6] of [[j4, j5, j6], [j4 + Math.PI, -j5, j6 + Math.PI]]) {
            const c = { j1, j2, j3, j4: w4, j5: w5, j6: w6 }; for (const n of JOINTS) c[n] = wrap(n, c[n]); out.push(c);
          }
        }
      }
      return out;
    }
    const _p = new THREE.Vector3(), _r = new THREE.Quaternion();
    function error(pose) {
      tcp.getWorldPosition(_p); tool.getWorldQuaternion(_r);
      return { position: _p.distanceTo(pose.target), angle: _r.angleTo(pose.rot) / D2R };
    }
    const cache = new WeakMap();
    // 位姿 → 關節角。結果快取在位姿物件上：底座會移動（地軌）時，每個底座位置要用新的位姿物件。
    // 有參考解時取最接近的等價解（避免手腕多轉一圈）；違反連動限位的解只在沒有別的解時才會回傳，由呼叫端用模型的 limitHits 查出來
    function solve(pose, ref = null) {
      const hit = cache.get(pose); if (hit) return hit;
      let best = null, score = Infinity, near = null, nearD = Infinity;
      for (const c of ref ? [ref, ...seeds(pose)] : seeds(pose)) {
        set(c); ik.solve(tcp, pose.target, pose.rot, 120);
        const e = error(pose), good = valid(q), v = e.position + e.angle * 10 + (good ? 0 : 50);
        if (v < score) { score = v; best = { ...q }; }
        if (v < .1) { if (!ref) break; const d = dist(q, ref); if (d < nearD) { nearD = d; near = { ...q }; } }
      }
      set(near || best);
      if (ref) {
        let pick = { ...q }, pickD = dist(q, ref);
        for (const [d4, s5, d6] of [[0, 1, 0], [Math.PI, -1, Math.PI], [Math.PI, -1, -Math.PI], [-Math.PI, -1, Math.PI], [-Math.PI, -1, -Math.PI]])
          for (const k4 of [0, TURN, -TURN]) for (const k6 of [0, TURN, -TURN]) {
            const c = { ...q, j4: q.j4 + d4 + k4, j5: s5 * q.j5, j6: q.j6 + d6 + k6 };
            if (inLimits(c)) { const d = dist(c, ref); if (d < pickD - 1e-9) { pickD = d; pick = c; } }
          }
        set(pick);
      }
      const out = { ...q, err: error(pose) };
      cache.set(pose, out); return out;
    }
    // 從鄰近種子追蹤直線／擺動路徑上的中間位姿（不快取）
    function track(pose, seed) {
      set(seed); ik.solve(tcp, pose.target, pose.rot, 40);
      return { ...q, err: error(pose) };
    }
    return { ik, seeds, solve, track, error };
  };
}
