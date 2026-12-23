// NACHI SRA166 六軸手臂本體（不含工具），core 1.45.0。
// 型錄 R7201E-3（2024-04）：負載 166 kg、最大伸展 2654 mm（到 J5 中心）、重複精度 ±0.06 mm、本體 960 kg、落地安裝；
// 手腕容許靜態力矩 J4／J5 951 N·m、J6 490 N·m，容許慣量 J4／J5 88.9、J6 45 kg·m²。
// 臂長取型錄外形圖：J1–J2 偏移 305、J2 高 640、上臂 1190、前臂偏移 200、前臂 1160、J5 至法蘭 225。
//   驗算：305＋1190·sin80°＋√(1160²＋200²)＝2654；最高 640＋1190＋1177＝3007；最低 −331；背側 1830，都和型錄相符（core/models/test/nachi-sra166.test.mjs）。
// 型錄的 J3（＋150～−146.5°）是前臂對水平面的角度，和 J2 連動：模型的 j3 是相對上臂，J3＝j2＋j3，限位寫在 J3_ABS，用 limitHits 檢查。
// j3 相對上臂的下限型錄沒有寫，取 −75°（再折前臂會碰到上臂），採用前要以 NACHI CAD 核對；外形是示意，不能拿來做干涉的最終確認。
// 局部座標：原點在底座底面中心，+Y 向上；零位時上臂垂直、前臂與法蘭面朝 +X。關節：j1 繞 Y，j2／j3／j5 繞 Z，j4／j6 繞 X。
// 工具掛在 arm.flange（法蘭面中心，軸向 +X）；IK 解算器見 arm.createSolver（介面和 fanuc-m710ic.js 相同）。
import * as THREE from 'three';
import { armRating, tagArm, sixAxisReader } from '../../robot/motion.js';
import { offsetSolver } from '../../robot/offset-solver.js';
import { D2R, block, cylinder, decal, tube } from '../../geom/shapes.js';
import { MAT } from '../../geom/materials.js';
import { bolts, housing } from '../../geom/hardware.js';

export const K = { j2h: 640, j1x: 305, upper: 1190, foreOff: 200, fore: 1160, wrist: 185, flange: 40 };
// 模型座標的關節範圍（度）：j2 後仰為正（型錄 J2 ＋60～−80）；j3 相對上臂
export const LIMITS = { j1: [-180, 180], j2: [-80, 60], j3: [-75, 180], j4: [-360, 360], j5: [-135, 135], j6: [-360, 360] };
export const J3_ABS = [-146.5, 150];                                              // 型錄 J3：前臂對水平面（＝j2＋j3）
export const SPEED = { j1: 125, j2: 115, j3: 121, j4: 180, j5: 173, j6: 260 };   // deg/s，型錄最高速度
export const RATING = { payload: 166, reach: 2654, weight: 960, repeatability: .06, moment: { j4: 951, j5: 951, j6: 490 }, inertia: { j4: 88.9, j5: 88.9, j6: 45 },
  ...armRating({ max: SPEED, deg: true, basis: 'catalog', source: 'NACHI 型錄 R7201E-3（2024-04）' }) };
export const JOINTS = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6'];
export const IK_OPTIONS = { weight: 400, iterations: 30, lambda: [20, 4], step: .2, tol: [.05, .0005] };

/** 超出範圍的關節名稱（q 是 rad）：各軸範圍加上 J2／J3 連動限位；tol 是容許的度數 */
export function limitHits(q, tol = .5) {
  const deg = n => q[n] / D2R, out = JOINTS.filter(n => deg(n) < LIMITS[n][0] - tol || deg(n) > LIMITS[n][1] + tol), abs = deg('j2') + deg('j3');
  if (abs < J3_ABS[0] - tol || abs > J3_ABS[1] + tol) out.push('j2＋j3');
  return out;
}

// 建立手臂本體。root 可平移（地軌），也可繞 Y 旋轉（底座水平）。
export function createArm({ name = 'robot' } = {}) {
  const root = new THREE.Group(); root.name = name;
  const j = {}, body = MAT.nachi, dark = MAT.fanucDark;
  // 底座：底板 915 × 700，錨栓 8-φ22；後方接線箱
  block(root, [915, 40, 700], [-37, 20, 0], dark);
  cylinder(root, 330, 230, [0, 155, 0], body, 'y', 40);
  housing(root, 210, 190, 420, body, -385, 140, 0, 16);
  j.j1 = new THREE.Group(); root.add(j.j1);
  cylinder(j.j1, 345, 60, [0, 302, 0], dark, 'y', 40);                                              // J1 減速機環
  housing(j.j1, 640, 190, 470, body, 60, 428, 0, 40);                                              // J1 轉座
  for (const s of [-1, 1]) housing(j.j1, 330, 330, 90, body, K.j1x - 20, 610, s * 205, 40);         // J2 兩側支架
  cylinder(j.j1, 95, 200, [K.j1x, K.j2h, -350], dark, 'z', 24);                                     // J2 馬達
  cylinder(j.j1, 95, 210, [-150, 628, 120], dark, 'y', 24);                                         // J1 馬達
  j.j2 = new THREE.Group(); j.j2.position.set(K.j1x, K.j2h, 0); j.j1.add(j.j2);
  cylinder(j.j2, 185, 300, [0, 0, 0], body, 'z', 36);
  housing(j.j2, 270, K.upper - 150, 200, body, 0, K.upper / 2, 0, 40);                              // 上臂
  cylinder(j.j2, 160, 230, [0, K.upper, 0], body, 'z', 36);
  j.j3 = new THREE.Group(); j.j3.position.set(0, K.upper, 0); j.j2.add(j.j3);
  for (const s of [-1, 1]) housing(j.j3, 300, 330, 60, body, 0, 90, s * 155, 40);                   // J3 殼體（夾在上臂兩側）
  housing(j.j3, 430, 200, 370, body, -30, 258, 0, 34);
  cylinder(j.j3, 85, 190, [0, 0, -280], dark, 'z', 24);                                            // J3 馬達
  for (const z of [-105, 0, 105]) cylinder(j.j3, 48, 150, [-318, 235, z], dark, 'x', 20);           // J4／J5／J6 馬達
  cylinder(j.j3, 128, 90, [225, K.foreOff, 0], body, 'x', 32);
  cylinder(j.j3, 118, K.fore - 270 - 290, [270 + (K.fore - 560) / 2, K.foreOff, 0], body, 'x', 32, 98);   // 前臂（往手腕漸縮）
  j.j4 = new THREE.Group(); j.j4.position.set(K.fore - 290, K.foreOff, 0); j.j3.add(j.j4);
  cylinder(j.j4, 125, 110, [55, 0, 0], body, 'x', 32);
  for (const s of [-1, 1]) housing(j.j4, 270, 205, 38, body, 235, 0, s * 105, 40);                  // 手腕叉
  j.j5 = new THREE.Group(); j.j5.position.set(290, 0, 0); j.j4.add(j.j5);
  cylinder(j.j5, 98, 168, [0, 0, 0], body, 'z', 32);
  cylinder(j.j5, 84, 125, [118, 0, 0], body, 'x', 32);
  j.j6 = new THREE.Group(); j.j6.position.set(K.wrist, 0, 0); j.j5.add(j.j6);
  cylinder(j.j6, 71, K.flange - 6, [(K.flange - 6) / 2, 0, 0], MAT.steelDark, 'x', 32);             // 法蘭 φ142
  cylinder(j.j6, 25, 6, [K.flange - 3, 0, 0], MAT.steel, 'x', 24);                                  // φ50 H7 定位凸緣（示意）
  const flange = new THREE.Object3D(); flange.name = 'flange'; flange.position.x = K.flange; j.j6.add(flange);

  // 平衡缸：J1 轉座到上臂根部（示意，跟著 J1 轉，不隨 J2 伸縮）
  cylinder(j.j1, 52, 360, [-205, 610, -150], MAT.steelDark, 'y', 24);
  // 錨栓、減速機端蓋與螺栓，跟隨各自關節
  bolts(root, [-300, -210, 210, 300].flatMap(x => [-1, 1].map(z => [x, 46, z * 310])), 15);
  for (const [parent, y, z, radius] of [[j.j1, K.j2h, 252, 125], [j.j2, K.upper, 118, 118], [j.j4, 0, 126, 66]]) {
    const x = parent === j.j1 ? K.j1x : parent === j.j4 ? 290 : 0;
    if (parent === j.j2) continue;                                                                  // 這一處被 J3 殼體蓋住
    cylinder(parent, radius, 10, [x, y, z], MAT.steelDark, 'z', 32);
    bolts(parent, Array.from({ length: 8 }, (_, k) => [x + Math.cos(k * Math.PI / 4) * radius * .78, y + Math.sin(k * Math.PI / 4) * radius * .78, z + 9]), 8, 'z');
  }
  cylinder(j.j3, 112, 10, [0, 0, 188], MAT.steelDark, 'z', 32);
  bolts(j.j3, Array.from({ length: 8 }, (_, k) => [Math.cos(k * Math.PI / 4) * 88, Math.sin(k * Math.PI / 4) * 88, 197]), 8, 'z');
  // 本體線束：沿上臂後側（固定在各自連桿上，跨關節處留斷點，由站的外部管線接續）
  tube(j.j2, [[-152, 190, 60], [-168, 420, 60], [-168, 760, 60], [-152, K.upper - 190, 60]], 26, MAT.hose);
  for (const y of [300, 600, 900]) block(j.j2, [30, 34, 80], [-150, y, 60], dark);
  decal(j.j3, 240, 52, [520, K.foreOff, 119], [0, 0, 0], 'NACHI', { color: '#c8102e', center: true, bold: true });
  decal(j.j2, 130, 40, [0, K.upper * .62, 101], [0, 0, 0], 'SRA166', { color: '#4a525b', center: true, bold: true });

  const q = { j1: 0, j2: 0, j3: 0, j4: 0, j5: 0, j6: 0 };   // rad
  function apply() {
    j.j1.rotation.set(0, q.j1, 0); j.j2.rotation.set(0, 0, q.j2); j.j3.rotation.set(0, 0, q.j3);
    j.j4.rotation.set(q.j4, 0, 0); j.j5.rotation.set(0, 0, q.j5); j.j6.rotation.set(q.j6, 0, 0);
    root.updateMatrixWorld(true);
  }
  apply();
  function setJoints(c) { for (const n of JOINTS) q[n] = c[n]; apply(); }

  // 各連桿中心線（碰撞檢查用）：[起點, 終點, 半徑]；給 toolEnd 時再加一段法蘭→工具端（回傳的向量會重複使用）
  const pts = ['j2', 'j3', 'j4', 'j5', 'j6'].map(() => new THREE.Vector3());
  function links(toolEnd = null, toolRadius = 250) {
    ['j2', 'j3', 'j4', 'j5', 'j6'].forEach((n, i) => j[n].getWorldPosition(pts[i]));
    const elbowOff = j.j3.localToWorld(new THREE.Vector3(0, K.foreOff, 0));
    const out = [[pts[0], pts[1], 170], [pts[1], elbowOff, 200], [elbowOff, pts[2], 130], [pts[2], pts[3], 130], [pts[3], pts[4], 110]];
    if (toolEnd) out.push([pts[4], toolEnd, toolRadius]);
    return out;
  }
  const createSolver = offsetSolver({ root, j, q, apply, K, limits: LIMITS, options: IK_OPTIONS, valid: c => !limitHits(c).length });

  tagArm(root, { model: 'nachi-sra166', joints: JOINTS, limits: LIMITS, rating: RATING, read: sixAxisReader(j) });   // motion 檢查用
  return { root, j, flange, q, apply, setJoints, links, createSolver };
}

// ---------------------------------------------------------------- 模型目錄
// 目錄的關節範圍比 LIMITS 窄，避免任意組合時本體自撞或違反 J2／J3 連動限位。
export const meta = {
  id: 'nachi-sra166', name: 'NACHI SRA166 六軸手臂', category: '機械手臂', source: 'ServerMigration',
  params: {
    pedestal: { value: 0, min: 0, max: 1000, step: 10, unit: 'mm', label: '底座台高' },
  },
  states: {
    j1: { value: 0, min: LIMITS.j1[0], max: LIMITS.j1[1], unit: '°', label: 'J1 旋轉' },
    j2: { value: 0, min: -70, max: 45, unit: '°', label: 'J2 上臂（後仰為正）' },
    j3: { value: 0, min: -45, max: 100, unit: '°', label: 'J3 前臂（相對上臂）' },
    j4: { value: 0, min: -180, max: 180, unit: '°', label: 'J4 前臂旋轉' },
    j5: { value: 0, min: -90, max: 90, unit: '°', label: 'J5 手腕擺動' },
    j6: { value: 0, min: -180, max: 180, unit: '°', label: 'J6 法蘭旋轉' },
  },
  usage: "import { createArm, K, LIMITS, RATING, limitHits } from '@core/models/robots/nachi-sra166.js';\nconst arm = createArm({ name: 'robot' }); arm.root.position.set(x, 0, z); scene.add(arm.root);\nconst tool = new THREE.Group(); arm.flange.add(tool);   // 工具掛在法蘭（+X 為法蘭軸）\nconst tcp = new THREE.Object3D(); tool.add(tcp);\nconst s = arm.createSolver({ tool, tcp }); const c = s.solve({ target, rot }); arm.setJoints(c);   // 底座走地軌時每個位置用新的 pose 物件",
};

export function create(p = {}) {
  const P = { ...Object.fromEntries(Object.entries(meta.params).map(([k, v]) => [k, v.value])), ...p };
  const root = new THREE.Group(); root.name = 'nachi-sra166';
  if (P.pedestal > 0) block(root, [1000, P.pedestal, 800], [-37, P.pedestal / 2, 0], MAT.steelDark);
  const arm = createArm({ name: 'arm' }); arm.root.position.y = P.pedestal; root.add(arm.root); arm.apply();
  return {
    root, arm,
    set(s = {}) { arm.setJoints(Object.fromEntries(JOINTS.map(n => [n, (s[n] ?? meta.states[n].value) * D2R]))); },
  };
}
