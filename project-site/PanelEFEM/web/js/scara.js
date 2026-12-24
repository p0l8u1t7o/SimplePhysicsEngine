// 取放手臂：DENSO HSR065（core 模型）＋四點真空吸嘴＋下視相機。這裡只裝本站的工具、TCP，以及底座轉 180° 的座標換算。
// 法蘭本地：原點在法蘭端面、工具往 −Y；料件長邊沿法蘭本地 Z。作業時 yaw 固定 −90°（料件長邊沿世界 X），J4 只補角度偏差。
import * as THREE from 'three';
import { block, cylinder, tube } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { createHSR065, HSR065, JOINTS, RATING, withinLimits, wrapPi, fk as armFk } from '@core/models/robots/denso-hsr065.js';
import { ptpTime } from '@core/robot/motion.js';
import { suctionCup } from '@core/models/motion.js';
import { visionCamera } from '@core/models/vision.js';
import { ringLight } from '@core/models/lights.js';
import { tagPart } from '@core/models/parts.js';
import { SPEC, val, optics } from './spec.js';

export { JOINTS, RATING, ptpTime };
export const YAW = -Math.PI / 2;
// 吸嘴 TCP＝吸盤底面（料件上表面）；下視相機 TCP＝鏡頭前緣，偏在吸嘴的 −Z 側（世界 +X 側），拍照時手臂不必伸更遠
export const TOOL = { nozzle: -110, camY: -45, camZ: -95, cups: [[-40, -55], [40, -55], [-40, 55], [40, 55]] };
export const OFF = { noz: { x: 0, y: TOOL.nozzle, z: 0 }, cam: { x: 0, y: TOOL.camY, z: TOOL.camZ } };
const { L1, L2 } = HSR065;

/** 世界座標逆解：底座繞 Y 轉 180°（J1＝0 朝 −Z）。整段作業固定同一個肘向（J2 > 0），點到點移動才不會大幅甩臂；到不了回傳 null */
export function ikWorld(R, key, p, y, ref = null) {
  const o = OFF[key], yl = p.r - Math.PI, lx = -(p.x - R.x), lz = -(p.z - R.z), c = Math.cos(yl), s = Math.sin(yl);
  const fx = lx - (o.x * c + o.z * s), fz = lz - (-o.x * s + o.z * c), c2 = (fx * fx + fz * fz - L1 * L1 - L2 * L2) / (2 * L1 * L2);
  if (Math.abs(c2) > 1) return null;
  const j2 = Math.acos(c2), j1 = wrapPi(Math.atan2(fx, fz) - Math.atan2(L2 * Math.sin(j2), L1 + L2 * Math.cos(j2))), d3 = R.y + HSR065.flange0 - (y - o.y), w = wrapPi(yl - j1 - j2);
  let best = null, near = Infinity;
  for (const k of [0, 2 * Math.PI, -2 * Math.PI]) { const q = { j1, j2, d3, j4: w + k }, d = Math.abs(q.j4 - (ref?.j4 ?? 0)); if (withinLimits(q) && d < near) { near = d; best = q; } }
  return best;
}
/** 正解：法蘭中心（＝吸嘴中心）的平面姿態與吸嘴底面高度 */
export function nozzleAt(R, q) {
  const f = armFk(q, OFF.noz), r = q.j1 + q.j2 + q.j4 + Math.PI;
  return { x: R.x - f.p.x, z: R.z - f.p.z, y: R.y + f.p.y, r: Math.atan2(Math.sin(r), Math.cos(r)) };
}
export const reachOf = (R, q) => ({ r: Math.hypot(L1 + L2 * Math.cos(q.j2), L2 * Math.sin(q.j2)), max: L1 + L2 });

export function createScara(scene, L) {
  // 工具線穿過中空 Z 軸、由花鍵軸下端出線，不外掛側邊拖鏈（拖鏈往第二臂側邊凸出約 140 mm，肘部收摺時會碰底座）
  const arm = createHSR065({ zCarrier: false }), root = arm.root, R = L.scara; root.name = 'scara'; root.position.set(R.x, R.y, R.z); root.rotation.y = Math.PI; scene.add(root); root.userData.coreModel = 'denso-hsr065'; tagPart(arm, 'P-00205');
  const tool = arm.flange, box = (size, pos, m, n) => { const b = block(tool, size, pos, m); b.name = n; return b; };
  // 轉接板 → 吸嘴立柱 → 真空歧管板 → 四顆吸盤
  box([70, 8, 107], [0, -14, -18.5], MAT.alu, 'tool adapter'); box([44, 40, 8], [0, 2, -75.5], MAT.steelDark, 'camera bracket');
  cylinder(tool, 13, 62, [0, -49, 0], MAT.steel, 'y', 24).name = 'nozzle stem'; box([96, 10, 126], [0, -87, 0], MAT.alu, 'nozzle manifold'); box([34, 16, 34], [0, -74, 0], MAT.steelDark, 'nozzle block');
  const cups = suctionCup.create({ r: 9, h: 14, topR: 6, at: TOOL.cups.map(([x, z]) => [x, TOOL.nozzle + 7.1, z]), cupName: 'nozzle cup' }); tool.add(cups.root); cups.root.userData.noBom = '併入自製件「料件真空吸嘴」'; 
  for (const [x, z] of TOOL.cups) cylinder(tool, 5, 6, [x, -94, z], MAT.steel, 'y', 16).name = 'cup fitting';
  for (const s of [-1, 1]) tube(tool, [[s * 12, -78, 18], [s * 26, -62, 26], [s * 24, -30, 24], [s * 20, -18, 20]], 2.5, MAT.black).name = 'vacuum tube';
  // 下視相機（20MP＋12 mm）：機身在轉接板旁邊，鏡頭前緣在法蘭下 45 mm
  const o = optics(val(SPEC.cam.downF)), cam = visionCamera.create({ name: 'down camera', bodyW: 29, bodyD: 29, bodyL: 38, lensR: 15, lensL: 32, ringR: 0, fov: o.vfov, spot: false, view: { fov: o.vfov, aspect: 1.5, near: 1.5, far: 700, up: [1, 0, 0] } });
  cam.root.position.set(0, TOOL.camY, TOOL.camZ); tool.add(cam.root); tagPart(cam, 'P-00035');
  const ring = ringLight.create({ diameter: 50, bore: 36, height: 6, name: 'down ring light' }); ring.root.position.set(0, TOOL.camY + 1, TOOL.camZ); tool.add(ring.root); tagPart(ring, 'P-00269');
  function set(q, shot = 0) { arm.setJoints(q); cam.set(shot); ring.set({ light: shot }); }
  return { root, arm, tool, cam, ring, cups, set };
}
