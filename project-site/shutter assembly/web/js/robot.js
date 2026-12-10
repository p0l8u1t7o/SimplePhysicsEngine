// DENSO HSR065 SCARA ＋三工具頭與下視相機。手臂本體與解析逆解在共用模型庫（core/models/robots/denso-hsr065.js），
// 這裡只裝本站的工具頭、TCP、作業姿態追蹤與手臂安裝高度。
// 世界座標：x 向右、y 向上、z 朝作業員。工具本地：原點在花鍵軸法蘭，y 向上（工具在 −y），隨 J4 轉動。單位 mm。
import * as THREE from 'three';
import { cable, CABLE } from '@core/electrical/cable-routing.js';
import { block, cylinder, decal, screw, tube } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { createHSR065, HSR065, HSR065_MAT, JOINTS, wrapPi, fk as armFk, ik as armIk } from '@core/models/robots/denso-hsr065.js';
import { visionCamera } from '@core/models/vision.js';
import { slideTable, loadCell, parallelGripper } from '@core/models/motion.js';
import { PART } from './product.js';

const D2R = Math.PI / 180;
const { armDark: matArmD, joint: matJoint, shaft: matShaft } = HSR065_MAT;
const matPad = new THREE.MeshStandardMaterial({ color: 0x3a3f33, roughness: 0.95 });         // 導電 PU／多孔陶瓷吸盤面
const matESD = new THREE.MeshStandardMaterial({ color: 0x2c2c2c, roughness: 0.85 });         // ESD PEEK 夾指
const matGlass = new THREE.MeshPhysicalMaterial({ color: 0x8fb8ff, roughness: 0.05, transmission: 0.6, transparent: true, opacity: 0.8 });

/** 機型參數（臂長、行程、限制、速度）取自共用模型；Y0＝Z=0（最上）時法蘭的世界高度（手臂裝在 900 mm 台面上：900 + HSR065.flange0） */
export const SCARA = { ...HSR065, Y0: 1170 };
/** 工具頭：三支氣動滑台（行程 12 mm，只有使用中的那支伸出）＋固定的下視相機 */
export const TOOL = {
  stroke: 12, tip: -110,
  T1: { x: 0, z: 0, name: '葉片吸嘴' },               // 多孔吸盤 1.4 × 5 mm，吸葉片長邊中段
  T2: { x: 36, z: 0, name: '遮光板吸盤（含荷重元）' },   // 外框吸盤，壓合時量測力值
  T3: { x: -36, z: 0, name: '本體夾爪' },              // 平行夾爪夾本體前後側面，TCP＝本體頂面
  cam: { x: 0, z: -46, y: -115, name: '下視相機' },    // 5MP＋16 mm 微距定焦（F5.6），物距 62（鏡頭前緣約 57）mm，倍率 0.35×、視野 24.3 × 20.3 mm、9.9 µm/px、景深約 0.86 mm
  gripZ: PART.base.d / 2, fingerT: 1.5, fingerOpen: 0.9,   // 夾本體 ±z 側面；張開 0.9 mm（客戶料盤格距 24，杯孔 23）
};
export const TCP_OFFSET = {
  T1: new THREE.Vector3(TOOL.T1.x, TOOL.tip, TOOL.T1.z),
  T2: new THREE.Vector3(TOOL.T2.x, TOOL.tip, TOOL.T2.z),
  T3: new THREE.Vector3(TOOL.T3.x, TOOL.tip + 3, TOOL.T3.z),
  cam: new THREE.Vector3(TOOL.cam.x, TOOL.cam.y, TOOL.cam.z),
};

export function createRobot() {
  // ---- 手臂本體（共用模型）：基座、J1、J2、花鍵軸、臂上線材、法蘭 ----
  // 工具線穿過中空 Z 軸、由花鍵軸下端出線（DENSO 軸頂軸承止擋選配），不外掛側邊拖鏈：
  // 外掛拖鏈往第二臂 +x 側凸出約 140 mm，A 列手肘朝外時會凸出前板與側板（2026-12-09 全料格掃掠）
  const arm = createHSR065({ zCarrier: false });
  const { root } = arm; root.name = 'robot';
  const armParts = arm.armParts;
  // ---- 工具頭（隨 J4 旋轉，裝在法蘭下）----
  const tool = arm.flange; tool.name = 'tool';
  const plate = block(tool, [108, 8, 100], [0, -14, -18], MAT.steel); plate.name = 'tool-plate';
  for (const x of [-46, 46]) for (const z of [-60, 24]) screw(tool, [x, -9.7, z], 2.2);
  decal(tool, 40, 10, [0, -9.3, 20], [-Math.PI / 2, 0, 0], 'EOAT', { color: '#2b3540', center: true });
  const slides = {}, contact = [];
  // 氣動滑台用 core 共用模型（core 1.10.0）：本體 20 × 40 × 22，工具直接裝在會伸縮的 table 群組（不畫端板）。
  // 模型放在站原本的定位群組 g 裡（不直接掛在 tool）：這樣 cable(tool, …) 不會拿滑台本體當線夾固定面（直接掛時 3 條氣管的夾腳會改夾到本體上），
  // 全場檢查「直接相連」的放行範圍也仍然只有這一支滑台的本體（直接掛時會擴大到整個工具頭）。
  function slide(key, bodyColor = MAT.steelBlue) {
    const { x, z } = TOOL[key], g = new THREE.Group(); g.position.set(x, 0, z); tool.add(g);
    const st = slideTable.create({ bodyAt: [0, -38, 0], bodyMaterial: bodyColor, table: false, stroke: TOOL.stroke }); g.add(st.root);
    slides[key] = st.table;
    return st.table;
  }
  // T1 葉片吸嘴：真空管、軟性緩衝、多孔吸盤（長 5 mm、寬 1.4 mm）
  const t1 = slide('T1');
  cylinder(t1, 4, 24, [0, -66, 0], MAT.steel, 'y', 16);
  const t1shaft = cylinder(t1, 1.8, 10, [0, -83, 0], matShaft, 'y', 16);
  const t1body = cylinder(t1, 2.6, 6, [0, -85, 0], MAT.steelDark, 'y', 16);
  // Below the white plate, only a narrow vacuum stem fits behind the blade.
  // The former 5.2 mm collar obscured the real contour in the up-camera image.
  const t1stem = cylinder(t1, .45, 8.8, [0, -92.4, 0], matShaft, 'y', 16);
  t1stem.name = 'T1-vacuum-stem';
  const t1tip = block(t1, [1.4, 1.2, 5.0], [0, -97.4, 0], matPad); t1tip.name = 'T1-pad';
  tube(t1, [[4, -60, 0], [9, -52, 4], [12, -30, 8]], .9, matGlass, 12);
  // 白色背景板：上視相機拍葉片時形成剪影（黑色葉片對白底），同時遮住上方的工具頭
  const backdrop = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 0.8, 48), new THREE.MeshStandardMaterial({ color: 0xf4f6f7, roughness: 0.9, emissive: 0xffffff, emissiveIntensity: 0.25 }));
  backdrop.name = 'T1-camera-backdrop';
  backdrop.position.y = -89.6; backdrop.castShadow = true; t1.add(backdrop);
  contact.push(t1tip, t1stem, t1shaft, t1body);
  // T2：外框均壓背板＋四個真空接觸墊，避開上蓋的沖孔。
  const t2 = slide('T2');
  const lc = loadCell.create({ r: 9, h: 6, segments: 24, material: MAT.steelDark, button: false });   // 荷重元（core 共用模型）
  lc.root.position.set(0, -61, 0); t2.add(lc.root);
  decal(t2, 10, 3, [0, -61, 9.05], [0, 0, 0], 'LOAD', { color: '#d6e1ea', center: true });
  cylinder(t2, 3, 16, [0, -72, 0], matShaft, 'y', 12);
  const t2springs = [];
  for (const [sx, sz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) { const s = cylinder(t2, 1.3, 10, [sx, -83, sz], MAT.steel, 'y', 10); t2springs.push(s); }
  const frame = new THREE.Group(); t2.add(frame);
  block(frame, [20, 3, 19], [0, -89.5, 0], MAT.steelDark);
  const fw = PART.cover.w, fd = PART.cover.d, band = 2.6, fy = -96.5, fh = 3;
  for (const [w, d, x, z] of [[fw, band, 0, -(fd - band) / 2], [fw, band, 0, (fd - band) / 2], [band, fd - 2 * band, -(fw - band) / 2, 0], [band, fd - 2 * band, (fw - band) / 2, 0]]) {
    block(frame, [w, 1, d], [x, fy + 1, z], MAT.steelDark);
  }
  for(const x of PART.coverPads.x) for(const z of PART.coverPads.z) {
    const pad = block(frame, [PART.coverPads.w, fh, PART.coverPads.d], [x, fy, z], matPad);
    pad.name = 'T2-vacuum-pad'; contact.push(pad);
  }
  block(frame, [4, 4, 4], [0, -93, 0], MAT.steelDark);
  function setCompliance(mm) {
    frame.position.y=mm;
    for(const spring of t2springs) { spring.scale.y=(10-mm)/10;spring.position.y=-83+mm/2; }
  }
  // T3 本體夾爪：平行夾爪，ESD 夾指夾本體 ±z 側面
  const t3 = slide('T3', MAT.steelDark);
  // 夾爪本體（26 × 14 × 18）與兩個爪座（8 × 4 × 3）用 core 共用模型：工具方向 −y、開合方向 z；不畫導軌與標準手指
  const grip = parallelGripper.create({ axis: '-y', open: 'z', bodyU: 18, bodyV: 26, bodyW: 14, bodyOffset: 58, bodyMaterial: MAT.steelBlue,
    rail: false, jawU: 3, jawV: 8, jawW: 4, jaw: { w: 73 }, finger: false });
  t3.add(grip.root);
  decal(t3, 16, 5, [0, -65, 9.7], [0, 0, 0], 'GRIP', { color: '#d6e1ea', center: true });
  // 爪座群組掛回 t3（開合位置由下面的 setTools 決定，不呼叫 grip.set）；ESD 夾指是自製件，加在爪座群組裡
  const fingers = [];
  for (const f of grip.fingers) {
    t3.add(f);
    const tip = block(f, [6, 26, TOOL.fingerT], [0, -85, 0], matESD); contact.push(tip);
    fingers.push({ group: f, side: f.userData.side });
  }
  // 下視相機：5MP 相機＋16 mm 微距定焦＋鏡頭端環形光（固定，不伸縮；光學參數見 README「相機與打光」）
  // 機身、鏡頭、環形光、保護玻璃、閃光與子畫面相機用 core 共用模型（core 1.10.0，參數照 core/migrations/1.10.0-vision.md）。
  // root 在法蘭面，各件的 at 是往工具 −y 的距離：機身 32、鏡頭 52、環形光 58、保護玻璃 58.8（凸出鏡頭端面 1.1 mm）、閃光 60。
  // 子畫面用相機：IMX264 2/3"（8.45 × 7.07 mm）；針孔近似以 20 mm、距離 57 換算出與 16 mm 薄透鏡（物距 62）相同的視野；光軸朝工具 −y，畫面上方＝工具 −z（原本沒有名稱，所以 name: ''）
  const dcam = visionCamera.create({
    body: { size: [29, 29], length: 29, at: 32, material: matArmD }, lens: { r: 9, length: 12, at: 52, segments: 20, material: matJoint },
    ring: { r: 12, tube: 2.2, at: 58, segments: [10, 36] }, glass: { r: 7, length: .6, at: 58.8, segments: 20, material: matGlass },
    label: { lines: '5 MP', w: 22, h: 8, pos: [0, -32, 15.2], options: { color: '#c5d0d8', center: true } },
    spot: { distance: 300, penumbra: .6, at: 60, target: 200, power: 60 },
    view: { fov: 2 * Math.atan(7.07 / 2 / 20) / D2R, aspect: 2448 / 2048, near: .5, far: 600, at: 59.2, name: '' },
  });
  const cam = dcam.root; cam.position.set(TOOL.cam.x, 0, TOOL.cam.z); tool.add(cam);
  // 相機原本是站內的群組，不是線夾固定面；換成模型後照舊不當固定面（否則 CAM / rear connector 的夾腳會改夾到機身上）
  cam.userData.cableHost = false;
  tube(cam, [[0, -20, -12], [0, -14, -24], [10, -8, -40]], 2, matJoint, 12);   // 相機尾線留在站內
  const camBody = dcam.body, pipCam = dcam.camera;
  const cameraParts = [camBody];
  // TCP 物件
  const tcps = {};
  for (const key of ['T1', 'T2', 'T3', 'cam']) { const o = new THREE.Object3D(); o.position.copy(TCP_OFFSET[key]); tool.add(o); tcps[key] = o; }
  for (const part of contact) part.traverse(o => { o.userData.contact = true; });

  cable(tool,'CAM / rear connector',[[40,-10,-64],[40,-23,-75],[20,-32,-72],[0,-32,-60.5]],{radius:1.8,color:CABLE.signal});
  for(const x of [-36,0,36])cable(tool,'AIR / slide '+x,[[x,-18,18],[x,-29,27],[x,-44,26],[x,-48,11]],{radius:1.4,color:CABLE.air,clips:1});

  // ---- 關節狀態 ----
  const q = { j1: -1.5, j2: 1.9, d3: 60, j4: 0 };
  const home = { ...q };
  // 法蘭高度以底座為基準（共用模型）；底座裝在 LAYOUT.robot 的 900 mm 台面上，與 SCARA.Y0 一致
  const apply = () => arm.setJoints(q);
  apply();
  let ext = { T1: 0, T2: 0, T3: 0 };
  function setTools({ T1 = 0, T2 = 0, T3 = 0, open = 1 } = {}) {
    ext = { T1, T2, T3 };
    for (const k of ['T1', 'T2', 'T3']) slides[k].position.y = -ext[k] * TOOL.stroke;
    for (const f of fingers) f.group.position.z = f.side * (TOOL.gripZ + TOOL.fingerT / 2 + open * TOOL.fingerOpen);
  }
  setTools({});

  // ---- 運動學 ----
  const base = () => root.position;
  /** 正解：關節 → 某 TCP 的世界座標與 yaw（工具頭以伸出狀態計） */
  const fk = (c, key = 'T1') => armFk(c, TCP_OFFSET[key], base());
  /** 逆解：兩組肘部解中取離參考最近者；J4 取 ±360° 內最接近參考的等價角 */
  // 固定手肘：客戶配置的料盤靠近外罩，取最近解時（例如疊片 NG 後由內列移往上視相機）會翻肘，
  // 前臂在關節插值中掃到外罩側板。用 A 列料盤時整個循環 J2 < 0，用 B 列時是鏡像程式 J2 > 0（換列時在中央翻一次）；
  // 參考 J2 取極大值，只有該手肘超出限位時才退回另一側。
  let elbow = -1;
  const setElbow = s => { elbow = s < 0 ? -1 : 1; };
  const ik = (key, target, yaw, ref = q) => armIk(target, yaw, { ...ref, j2: elbow * 1e6 }, TCP_OFFSET[key], base());

  // ---- 目標與追蹤 ----
  const goal = { target: new THREE.Vector3(), yaw: 0, tcp: 'T1', speed: 800, joints: null };
  const cur = { target: new THREE.Vector3(), yaw: 0, tcp: 'T1' };
  const jointCache = new WeakMap();
  function solveJoints(pose, ref = null) {
    let c = jointCache.get(pose); if (c) return c;
    c = ik(pose.tcp, pose.target, pose.yaw, ref || q) || { ...q, unreachable: true };
    jointCache.set(pose, c); return c;
  }
  function plan(poses) { let ref = null; for (const p of poses) ref = solveJoints(p, ref); }
  function ptpTime(a, b) { const ja = solveJoints(a), jb = solveJoints(b); return 1.875 * Math.max(...JOINTS.map(n => Math.abs(jb[n] - ja[n]) / SCARA.speed[n])); }
  function poseFor(tcp, target, yaw = 0) { return { tcp, target: target.clone(), yaw }; }
  function setGoal(pose) { goal.joints = null; goal.tcp = pose.tcp; goal.target.copy(pose.target); goal.yaw = pose.yaw; goal.ref = pose.ref || null; }
  function setPose(p) {
    if (!p.ptp) return setGoal(p);
    const a = solveJoints(p.ptp.from), b = solveJoints(p.ptp.to), joints = {};
    for (const n of JOINTS) joints[n] = THREE.MathUtils.lerp(a[n], b[n], p.ptp.e);
    const f = fk(joints, p.ptp.to.tcp); goal.tcp = p.ptp.to.tcp; goal.target.copy(f.p); goal.yaw = f.yaw; goal.joints = joints;
  }
  function syncCur() { const f = fk(q, goal.tcp); cur.tcp = goal.tcp; cur.target.copy(f.p); cur.yaw = f.yaw; }
  const _d = new THREE.Vector3();
  function update(dt) {
    if (dt <= 0) return;
    let want;
    if (goal.joints) want = goal.joints;
    else {
      if (cur.tcp !== goal.tcp) syncCur();
      const d = _d.copy(goal.target).sub(cur.target), dist = d.length(), step = goal.speed * dt;
      if (dist > step) cur.target.addScaledVector(d.normalize(), step); else cur.target.copy(goal.target);
      const dy = wrapPi(goal.yaw - cur.yaw), ys = 8 * dt; cur.yaw += Math.abs(dy) > ys ? Math.sign(dy) * ys : dy;
      want = ik(goal.tcp, cur.target, cur.yaw, q) || q;
    }
    for (const n of JOINTS) q[n] += THREE.MathUtils.clamp(want[n] - q[n], -SCARA.speed[n] * dt, SCARA.speed[n] * dt);
    apply(); if (goal.joints) syncCur();
  }
  function snap() {
    const c = goal.joints || ik(goal.tcp, goal.target, goal.yaw, goal.ref ? solveJoints(goal.ref) : q);
    if (c) Object.assign(q, { j1: c.j1, j2: c.j2, d3: c.d3, j4: c.j4 });
    apply(); syncCur();
  }
  function error() {
    const f = fk(q, goal.tcp);
    return { position: f.p.distanceTo(goal.target), angle: Math.abs(wrapPi(f.yaw - goal.yaw)) / D2R };
  }
  function reach(pose) { const c = solveJoints(pose); if (c.unreachable) return { position: Infinity, angle: Infinity }; const f = fk(c, pose.tcp); return { position: f.p.distanceTo(pose.target), angle: Math.abs(wrapPi(f.yaw - pose.yaw)) / D2R }; }
  function getTcpWorld(key, out = new THREE.Vector3()) { return tcps[key].getWorldPosition(out); }
  function getTcpYaw() { return q.j1 + q.j2 + q.j4; }
  function setFlash(on) { dcam.set(on); }   // 閃光 60／0、環形光 emissive 1.4／0.05

  return { root, q, home, goal, cur, update, apply, snap, error, reach, plan, ptpTime, poseFor, setPose, fk, ik, setElbow, solveJoints,
    getTcpWorld, getTcpYaw, setTools, setFlash, setCompliance, tcps, tool, pipCam, get ext() { return ext; }, get compliance() { return frame.position.y; },
    clearanceParts: { arm: armParts, camera: cameraParts } };
}
