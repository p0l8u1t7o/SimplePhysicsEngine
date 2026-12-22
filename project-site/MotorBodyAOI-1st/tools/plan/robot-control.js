// 規劃用的手臂控制：給工作點名稱、世界位置與工具姿態，解出關節角（度）。網頁不需要（姿態已寫在 machine.json 的步驟裡）。
import * as THREE from 'three';
import { TCP, J } from '../../web/js/robots.js';
import { NO_BOM } from '../../web/js/layout.js';
export { J };

const D2R = Math.PI / 180;
// 手臂的控制：items 是 machine.json 建好的零件；id 是 'R1'、'R2'
export function robotControl(scene, items, id) {
  const k = id.slice(1), arm = items.get(id).inst.arm, mount = arm.root, qc = items.get(`QC${k}`).root;
  mount.name = `robot-${id}`; Object.assign(mount.userData, { noBom: NO_BOM });
  const markers = {};
  for (const [k, z] of Object.entries(TCP)) { const m = new THREE.Object3D(); m.name = `tcp-${k}`; m.position.z = z; arm.tool.add(m); markers[k] = m; }
  const tools = { body: items.get(`T${k}B`).inst, cover: items.get(`T${k}C`).inst };
  for (const t of Object.values(tools)) { t.root.matrixAutoUpdate = false; scene.add(t.root); t.setOpen(1); }

  // ---------------------------------------------------------------- IK：給 TCP 名稱、世界位置與工具姿態 → 關節角（度）
  const deg = () => Object.fromEntries(J.map(n => [n, arm.q[n] / D2R]));
  const setDeg = p => { for (const n of J) arm.q[n] = THREE.MathUtils.clamp(p[n], ...arm.limits[n]) * D2R; arm.apply(); };
  const log = [];
  // seeds 以「root 沒有旋轉」為前提、會扣掉 root 的位置；這裡給的已經是 root 本地座標，先把位置當成 0 再算
  const localSeeds = (origin, quat) => { const at = mount.position.clone(); mount.position.set(0, 0, 0); const list = arm.seeds(origin, quat); mount.position.copy(at); return list; };
  scene.updateMatrixWorld(true);
  // keep：直線送進／退開用，強烈偏好接近 seed 的解（不換分支）
  function solve(tcp, pos, quat, seed, label, keep = false) {
    const marker = markers[tcp], L = TCP[tcp];
    const flange = pos.clone().addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(quat), -L);
    const mqi = mount.getWorldQuaternion(new THREE.Quaternion()).invert();
    const geo = localSeeds(mount.worldToLocal(flange.clone()), mqi.clone().multiply(quat)).map(s => Object.fromEntries(J.map(n => [n, s[n] / D2R])));
    let best = null;
    for (const s of [seed, ...geo].filter(Boolean)) {
      setDeg(s); arm.ik.solve(marker, pos, quat, 400);
      const e = marker.getWorldPosition(new THREE.Vector3()).distanceTo(pos);
      const a = 2 * Math.acos(Math.min(1, Math.abs(arm.tool.getWorldQuaternion(new THREE.Quaternion()).dot(quat)))) / D2R;
      const p = deg(), dist = seed ? J.slice(0, 5).reduce((m, n) => m + Math.abs(p[n] - seed[n]), 0) : 0;
      // 肘部朝上（j3 > 0）優先；j3 > 130° 是前臂往後折、從肩膀上方反手伸過去，關節插值時手臂會往上掃到頂框，避開
      const score = e + a * 5 + dist * (keep ? .2 : .004) + (p.j3 < 0 ? 5 : 0) + (p.j3 > 130 ? 40 : 0);
      if (!best || score < best.score) best = { score, err: e, ang: a, pose: p };
    }
    if (label) log.push({ label: `${id} ${label}`, err: best.err, ang: best.ang });   // label 空白＝試算，不記錄
    return best.pose;
  }
  // J4、J6 取與參考最接近的等價角（±360°）
  const near = (p, ref, keys = ['j4', 'j6']) => { const o = { ...p }; for (const n of keys) for (const k of [-720, -360, 360, 720]) { const v = o[n] + k; if (v >= arm.limits[n][0] && v <= arm.limits[n][1] && Math.abs(v - ref[n]) < Math.abs(o[n] - ref[n])) o[n] = v; } return o; };
  return { id, mount, arm, qc, markers, tools, solve, near, setDeg, log };
}

// 工具姿態：工具 +Z 朝下（世界 −Y），工具 +X 朝水平方向 yaw（0＝世界 +Z）
export function downQuat(yawDeg = 0) {
  const y = yawDeg * D2R, X = new THREE.Vector3(Math.sin(y), 0, Math.cos(y)), Z = new THREE.Vector3(0, -1, 0), Y = Z.clone().cross(X);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}
// 工具 +Z 水平朝 dir（端蓋送到既有檢測模組前）；工具 +X 朝上
export function sideQuat(dir) {
  const Z = new THREE.Vector3(...dir).normalize(), X = new THREE.Vector3(0, 1, 0), Y = Z.clone().cross(X);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
}
