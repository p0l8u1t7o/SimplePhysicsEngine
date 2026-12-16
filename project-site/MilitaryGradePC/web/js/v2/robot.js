// 修訂方案 v2 的手臂：DENSO VS-068（共用模型 @core/models/robots/denso-vs068.js，P-00151）固定在轉台後方的立座上，
// 末端只有取像頭（IDS GV-5890FA，P-00040）＋環形光，不帶鉤爪與力覺（護蓋由人員在機外開好、托盤壓條固定）。
// 本檔放立座、工具、TCP 與關節規劃（位姿快取、逆解選解、關節空間插值與時間估算）。單位 mm、角度 rad。
import * as THREE from 'three';
import { createVS068, JOINTS, JOINT_SPEED } from '@core/models/robots/denso-vs068.js';
import { block } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { visionCamera } from '@core/models/vision.js';
import { tagPart } from '@core/models/parts.js';

const D2R = Math.PI / 180;
// 立座高度：手臂基座底面比轉台上的產品底面低約 200 mm（可達性評估的條件，見規劃書 3.6）
export const ARM_Y = 700;
// 取像頭：鏡頭前緣在法蘭面前 121 mm，工作距離 150 mm → TCP 在法蘭面前 271 mm
export const LENS_FRONT = 121, WD = 150, TCP_Z = LENS_FRONT + WD;
// 手臂相機：IDS GV-5890FA（IMX226，4000 × 3000、1.85 µm、7.4 × 5.55 mm）＋12 mm 鏡頭 → 垂直視角 26.0°、4:3；
// 工作距離 150 mm 的視野約 92 × 69 mm（0.023 mm/px）
export const ARM_CAM = { sensor: [7.4, 5.55], px: 1.85e-3, res: [4000, 3000], focal: 12, wd: WD, vfov: 2 * Math.atan(5.55 / 2 / 12) * 180 / Math.PI, aspect: 4 / 3 };
// 末端負載（示意）：轉接板 0.15 kg ＋相機 0.09 kg ＋ 12 mm 鏡頭 0.12 kg ＋環形光 0.25 kg ＋線材 0.15 kg，取 0.8 kg、重心在法蘭前 70 mm
export const TOOL_PAYLOAD = { mass: .8, com: [0, 0, 70] };
// 關節速度取型錄值的 50%（共用模型的 JOINT_SPEED）；加減速以梯形速度、平均係數 1.6 估算
const ACCEL_FACTOR = 1.6, MIN_MOVE = .5;

export function createRobotV2({ position }) {
  const root = new THREE.Group(); root.name = 'robot cell';
  // 立座（鋼構焊接，地腳螺栓固定）＋頂板
  const riser = new THREE.Group(); riser.name = 'robot riser'; riser.position.set(position.x, 0, position.z); root.add(riser);
  block(riser, [380, 20, 380], [0, 10, 0], MAT.steelDark).name = 'riser foot plate';
  block(riser, [260, ARM_Y - 50, 260], [0, 20 + (ARM_Y - 50) / 2, 0], MAT.frame).name = 'riser column';
  block(riser, [320, 30, 320], [0, ARM_Y - 15, 0], MAT.steelDark).name = 'riser top plate';

  // 手臂本體：root 不旋轉、直接放在世界座標（共用模型的幾何初始解以 root.position 為基座）
  const arm = createVS068({ q: { j1: 90, j2: -10, j3: 100, j4: 0, j5: -90, j6: 0 }, name: 'VS-068' });
  arm.root.position.set(position.x, ARM_Y, position.z); root.add(arm.root);
  tagPart(arm, 'P-00151');
  const { q, limits, ik, tool } = arm;

  // 末端工具：轉接板＋相機（光軸 +Z，原點在鏡頭前緣）＋環形光
  const plate = block(tool, [70, 70, 10], [0, 0, 5], MAT.steelDark); plate.name = 'tool plate';
  const cam = visionCamera.create({
    axis: '+z', body: { size: [44, 44], length: 60, at: LENS_FRONT - 50 - 30 }, lens: { r: 16, length: 50, at: LENS_FRONT - 25 },
    glass: { r: 12, length: 1, at: LENS_FRONT + .5 }, ring: { r: 40, tube: 8, at: LENS_FRONT - 6, segments: [10, 48], on: .65 },
    spot: { distance: 600, at: LENS_FRONT - 6, target: 400, power: 360 }, view: { fov: ARM_CAM.vfov, aspect: ARM_CAM.aspect, near: .3, at: LENS_FRONT + 1.1 },
  });
  tool.add(cam.root); tagPart(cam, 'P-00040');
  const tcp = new THREE.Object3D(); tcp.position.z = TCP_Z; tool.add(tcp);
  const toolParts = [plate, ...cam.parts];

  // ---------------------------------------------------------------- 位姿 → 關節角（快取在位姿物件上）
  // 位姿：{ target: Vector3（TCP 世界座標）, dir: Vector3（光軸）, roll?（繞光軸，rad）}
  const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _up = new THREE.Vector3(), _m = new THREE.Matrix4();
  function quaternionOf(pose) {
    _z.copy(pose.dir).normalize();
    _up.set(0, 1, 0); if (Math.abs(_z.y) > .9) _up.set(0, 0, -1);
    _x.crossVectors(_up, _z).normalize(); _y.crossVectors(_z, _x).normalize();
    const qt = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    if (pose.roll) qt.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), pose.roll));
    return qt;
  }
  const within = c => JOINTS.every(n => c[n] >= limits[n][0] * D2R - 1e-9 && c[n] <= limits[n][1] * D2R + 1e-9);
  const jointDist = (a, b) => JOINTS.reduce((s, n) => s + Math.abs(a[n] - b[n]) / JOINT_SPEED[n], 0);
  const _w = new THREE.Vector3();
  function errorOf(target, qt) {
    const p = tcp.getWorldPosition(_w).distanceTo(target);
    const ax = new THREE.Vector3(0, 0, 1).applyQuaternion(tool.getWorldQuaternion(new THREE.Quaternion()));
    return { position: p, angle: ax.angleTo(new THREE.Vector3(0, 0, 1).applyQuaternion(qt)) / D2R };
  }
  const cache = new WeakMap();
  // ref：上一個位姿的解，選離它最近（以各軸時間計）的等價解，避免手腕繞圈
  function solve(pose, ref = null) {
    const hit = cache.get(pose); if (hit) return hit;
    const saved = { ...q }, qt = quaternionOf(pose);
    const origin = pose.target.clone().addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(qt), -TCP_Z);
    let best = null, bestScore = Infinity;
    for (const s of [...(ref ? [ref] : []), ...arm.seeds(origin, qt)]) {
      Object.assign(q, s); arm.apply(); ik.solve(tcp, pose.target, qt, 120); arm.apply();
      const e = errorOf(pose.target, qt);
      if (!within(q)) continue;
      const ok = e.position < .2 && e.angle < .1;
      const score = (ok ? 0 : 1e6 + e.position * 100 + e.angle * 100) + (ref ? jointDist(q, ref) : 0);
      if (score < bestScore) { bestScore = score; best = { ...q, position: e.position, angle: e.angle }; }
    }
    // 球形手腕的等價解（J4+π, −J5, J6+π）與 J4／J6 ±2π：取離參考最近、在限位內者
    if (best && ref) {
      let pick = best, d = jointDist(best, ref);
      for (const [d4, s5, d6] of [[0, 1, 0], [Math.PI, -1, Math.PI], [Math.PI, -1, -Math.PI], [-Math.PI, -1, Math.PI], [-Math.PI, -1, -Math.PI]])
        for (const k4 of [0, 2 * Math.PI, -2 * Math.PI]) for (const k6 of [0, 2 * Math.PI, -2 * Math.PI]) {
          const c = { ...best, j4: best.j4 + d4 + k4, j5: s5 * best.j5, j6: best.j6 + d6 + k6 };
          if (within(c)) { const dd = jointDist(c, ref); if (dd < d - 1e-9) { d = dd; pick = c; } }
        }
      best = pick;
    }
    Object.assign(q, saved); arm.apply();
    if (!best) best = { ...saved, position: Infinity, angle: Infinity };
    cache.set(pose, best);
    return best;
  }
  // 依序規劃一串位姿（每個以前一個為參考），回傳最大誤差
  function plan(poses) {
    let ref = null, worst = { position: 0, angle: 0, pose: null };
    for (const p of poses) {
      const c = solve(p, p.fresh ? null : ref); ref = c;
      if (c.position > worst.position || c.angle > worst.angle) worst = { position: Math.max(worst.position, c.position), angle: Math.max(worst.angle, c.angle), pose: p };
    }
    return worst;
  }
  // 兩個位姿之間的同步 PTP 時間（秒）：最慢的軸決定
  function moveTime(a, b) {
    const ja = solve(a), jb = solve(b);
    let t = 0; for (const n of JOINTS) t = Math.max(t, Math.abs(jb[n] - ja[n]) / JOINT_SPEED[n]);
    return Math.max(MIN_MOVE, t * ACCEL_FACTOR);
  }
  // 關節空間插值（e = 0～1，已含緩動）
  function setBetween(a, b, e) {
    const ja = solve(a), jb = solve(b);
    for (const n of JOINTS) q[n] = ja[n] + (jb[n] - ja[n]) * e;
    arm.apply();
  }
  function setPose(p) { const c = solve(p); for (const n of JOINTS) q[n] = c[n]; arm.apply(); }
  // 時間軸的手臂狀態 → 關節角（不動場景；給動力學檢查與速度檢查用）
  function jointsAt(r) {
    const jb = solve(r.to); if (r.from === r.to) return Object.fromEntries(JOINTS.map(n => [n, jb[n]]));
    const ja = solve(r.from); return Object.fromEntries(JOINTS.map(n => [n, ja[n] + (jb[n] - ja[n]) * r.u]));
  }

  return { root, arm, q, tool, tcp, cam, inspectionCam: cam.camera, toolParts, armParts: arm.parts, riser,
    quaternionOf, solve, plan, moveTime, setBetween, setPose, jointsAt, setFlash: on => cam.set(!!on) };
}
