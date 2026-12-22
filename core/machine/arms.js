// 手臂轉接（平台升級 W08）：把 core 的各型手臂包成同一種介面，給 machine 的動作排程用。
//   const arm = armAdapter('denso-vs068', createVS068());
//   arm.set({ j1: 0, … });                                  // 度；直動軸 mm
//   arm.solve(marker, pos, quat, seed, { elbow, wrist });   // 逆解：回傳 { ok, q, err, ang }；q 是度
// marker 是掛在工具安裝座底下的工作點（+Z＝工具前進方向）；pos、quat 是工作點的世界位置與姿態。
// 支援逆解的型號列在 ARMS；其他手臂（FANUC、ABB）沒有逆解，步驟的目標只能用 joints。
import * as THREE from 'three';
import * as vs068 from '../models/robots/denso-vs068.js';
import * as vm60b1 from '../models/robots/denso-vm60b1.js';
import * as cobotta from '../models/robots/denso-cobotta-pro900.js';
import * as hsr065 from '../models/robots/denso-hsr065.js';

const R2D = 180 / Math.PI, D2R = Math.PI / 180;
export const POS_TOL = .5, ANG_TOL = .3;              // 逆解的容許誤差：mm、度

// 六軸：tool 是工具安裝座（+Z 向外）；ready 是預設姿態（度）
const six = (m, { tool, set, ready }) => ({
  joints: m.JOINTS, ready: { j1: 0, j2: 0, j3: 0, j4: 0, j5: 0, j6: 0, ...ready }, tool, dir: [0, 0, 1], limits: m.LIMITS, rating: m.RATING,
  setDeg: set, kind: 'six',
});
export const ARMS = {
  'denso-vs068': { ...six(vs068, { tool: a => a.tool, set: (a, q) => a.set(q), ready: vs068.READY }), dynamics: 'denso-vs068' },
  'denso-vm60b1': six(vm60b1, { tool: a => a.tool, set: (a, q) => a.set(q), ready: vm60b1.READY }),
  'denso-cobotta-pro900': six(cobotta, { tool: a => a.mount, set: (a, q) => a.setDegrees(q), ready: { j2: -20, j3: 70, j5: -50 } }),
  'denso-hsr065': {
    joints: hsr065.JOINTS, ready: { j1: 0, j2: 0, d3: 0, j4: 0 }, tool: a => a.flange, dir: [0, -1, 0], limits: hsr065.HSR065.limits, rating: hsr065.RATING, linear: ['d3'], kind: 'scara',
    setDeg: (a, q) => a.setJoints({ j1: q.j1 * D2R, j2: q.j2 * D2R, d3: q.d3, j4: q.j4 * D2R }),
  },
};

const _p = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();

export function armAdapter(model, arm) {
  const S = ARMS[model];
  if (!S) throw new Error(`armAdapter：不支援的手臂 ${model}（可用：${Object.keys(ARMS).join('、')}）`);
  const joints = [...S.joints], linear = new Set(S.linear || []), tool = S.tool(arm), root = arm.root;
  const set = q => S.setDeg(arm, q);
  const top = Object.fromEntries(joints.map(n => [n, linear.has(n) ? S.rating.max[n] : S.rating.max[n] * R2D]));       // 最高速度：°/s、mm/s
  const within = q => joints.every(n => q[n] >= S.limits[n][0] - 1e-6 && q[n] <= S.limits[n][1] + 1e-6);
  // 移動代價：最慢那一軸要多久（秒，只比大小）
  const cost = (q, ref) => joints.reduce((m, n) => Math.max(m, Math.abs(q[n] - ref[n]) / top[n]), 0);
  // 可轉超過一圈的軸平移整數圈，取最靠近參考值的一組（姿態相同）
  const unwrap = (q, ref) => {
    for (const n of joints) if (!linear.has(n)) for (const k of [-720, -360, 360, 720]) { const v = q[n] + k; if (v >= S.limits[n][0] && v <= S.limits[n][1] && Math.abs(v - ref[n]) < Math.abs(q[n] - ref[n]) - 1e-9) q[n] = v; }
    return q;
  };
  // 手肘在肩到腕連線的上方是 +1、下方是 −1（SCARA 看 J2 的正負）；手腕看 J5 的正負；
  // 肩部：手腕在 J1 朝向的前方是 +1、上臂往後翻過頭頂是 −1。套用目前姿態判斷
  function posture(q) {
    if (S.kind === 'scara') return { elbow: q.j2 >= 0 ? 1 : -1, wrist: 0, shoulder: 0 };
    const o = arm.j.j2.getWorldPosition(_p); arm.j.j3.getWorldPosition(_a).sub(o); arm.j.j5.getWorldPosition(_b).sub(o);
    const side = _a.y - _b.y * (_a.dot(_b) / Math.max(1e-9, _b.lengthSq()));
    const ahead = _a.set(1, 0, 0).applyQuaternion(arm.j.j1.getWorldQuaternion(_q)).dot(arm.j.j5.getWorldPosition(_b).sub(arm.j.j1.getWorldPosition(_p)));
    return { elbow: side >= 0 ? 1 : -1, wrist: q.j5 >= 0 ? 1 : -1, shoulder: ahead >= 0 ? 1 : -1 };
  }
  const error = (marker, pos, quat) => ({ err: marker.getWorldPosition(_p).distanceTo(pos), ang: 2 * Math.acos(Math.min(1, Math.abs(marker.getWorldQuaternion(_q).dot(quat)))) * R2D });

  // 六軸：幾何初值逐組用阻尼最小平方法收斂
  function candidatesSix(marker, pos, quat, seed, follow) {
    root.updateMatrixWorld(true);
    const rel = tool.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(marker.getWorldQuaternion(new THREE.Quaternion()));      // 工具安裝座 → 工作點
    const want = quat.clone().multiply(rel.invert()), offset = tool.worldToLocal(marker.getWorldPosition(new THREE.Vector3()));
    const rad = Object.fromEntries(joints.map(n => [n, seed[n] * D2R])), list = [rad];
    if (!follow) {
      // 幾何解的公式假設底座不旋轉、用 root.position 當基準：先換到底座座標，再加回 root.position
      const flange = root.worldToLocal(pos.clone().sub(offset.applyQuaternion(want))).add(root.position), q = root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(want);
      list.push(...(arm.seeds ? arm.seeds(flange, q) : arm.seedJoints(flange, q, { elbowDown: true })));
    }
    return list.map(s => { Object.assign(arm.q, s); arm.ik.solve(marker, pos, want, follow ? 60 : 150); return Object.fromEntries(joints.map(n => [n, arm.q[n] * R2D])); });
  }
  // SCARA：解析解，左右兩種手肘
  function candidatesScara(marker, pos, quat, seed) {
    root.updateMatrixWorld(true);
    const rel = tool.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(marker.getWorldQuaternion(new THREE.Quaternion()));
    const want = root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(quat).multiply(rel.invert()), x = new THREE.Vector3(1, 0, 0).applyQuaternion(want);
    const yaw = Math.atan2(-x.z, x.x), offset = tool.worldToLocal(marker.getWorldPosition(new THREE.Vector3())), target = root.worldToLocal(pos.clone());
    return [1, -1].map(s => hsr065.ik(target, yaw, { j1: seed.j1 * D2R, j2: s * Math.PI / 2, d3: seed.d3, j4: seed.j4 * D2R }, offset)).filter(Boolean)
      .map(c => ({ j1: c.j1 * R2D, j2: c.j2 * R2D, d3: c.d3, j4: c.j4 * R2D }));
  }

  /**
   * 逆解。follow：沿直線追點用，只從 seed 收斂、不換姿態
   * 沒指定 posture 時：肩部優先朝前（不翻過頭頂），再維持 seed 的手肘方向，最後取各軸移動時間最短的一組
   * @returns {{ ok, q, err, ang, why }}  到不了時 ok 是 false，q 是最接近的一組
   */
  function solve(marker, pos, quat, seed, { elbow = 0, wrist = 0, shoulder = 0, follow = false } = {}) {
    set(seed); const now = posture(seed); let best = null, near = null;
    for (const c of (S.kind === 'scara' ? candidatesScara : candidatesSix)(marker, pos, quat, seed, follow)) {
      const q = unwrap(c, seed); set(q);
      const { err, ang } = error(marker, pos, quat), p = posture(q), hit = err <= POS_TOL && ang <= ANG_TOL && within(q);
      if (!near || err + ang < near.err + near.ang) near = { ok: false, q, err, ang, why: err > POS_TOL || ang > ANG_TOL ? `差 ${err.toFixed(1)} mm、${ang.toFixed(1)}°` : '關節超出可動範圍' };
      if (!hit || (elbow && p.elbow !== elbow) || (wrist && p.wrist !== wrist) || (shoulder && p.shoulder !== shoulder)) { if (hit) near = { ok: false, q, err, ang, why: '到得了，但沒有符合指定姿態（posture）的解' }; continue; }
      const score = cost(q, seed) + (!elbow && p.elbow !== now.elbow ? 100 : 0) + (!shoulder && p.shoulder < 0 ? 1000 : 0);
      if (!best || score < best.score) best = { ok: true, q, err, ang, score };
    }
    set(seed);
    return best || near || { ok: false, q: { ...seed }, err: Infinity, ang: 0, why: '超出工作範圍' };
  }
  return { model, arm, root, tool, dir: S.dir, joints, linear, limits: S.limits, rating: S.rating, ready: { ...S.ready }, dynamics: S.dynamics || null, set, solve, within };
}
