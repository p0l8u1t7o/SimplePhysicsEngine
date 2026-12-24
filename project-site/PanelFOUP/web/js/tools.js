// 六支手臂與夾爪：R1、R3 與 R6 用吸盤夾爪（M-710iC/45M；R6 搬包裝好的成品，用 R-2000iC/165F）；R2、R4、R5 是 VM-60B1（門用吸盤、齒排夾爪＋鎖附軸、合門工具）。
import * as THREE from 'three';
import { createArm, RATING as F_RATING } from '@core/models/robots/fanuc-m710ic.js';
import { createArm as createR2000, RATING as R2_SPEED, LIMITS as R2_LIMITS } from '@core/models/robots/fanuc-r2000ic.js';
import { createVM60B1, RATING as D_RATING } from '@core/models/robots/denso-vm60b1.js';
import { suctionCup, vacuumEjector } from '@core/models/motion.js';
import { tagPart } from '@core/models/parts.js';
import { block, cylinder } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { SPEC, val } from './spec.js';
import { wrapArm } from './kit.js';

export { F_RATING, D_RATING };
// R-2000iC/165F 的負載與手腕容許力矩：型錄概略值（core 模型沒有這兩項），採購前以原廠資料核對
export const R2_RATING = { ...R2_SPEED, payload: 165, reach: 2655, moment: { j4: 921, j5: 921, j6: 461 } };
export const ARMS = {
  R1: { model: 'M-710iC/45M', part: 'P-00449', fanuc: true, carry: ['殼體', 'shell'], tool: 'toolBig', cups: [[-200, -105], [200, -105], [-200, 105], [200, 105]], r: 34 },
  R2: { model: 'VM-60B1', part: 'P-00027', carry: ['門', 'door'], tool: 'toolDoor', cups: [[-205, -85], [205, -85], [-205, 85], [205, 85]], r: 25 },
  R3: { model: 'M-710iC/45M', part: 'P-00449', fanuc: true, carry: ['殼體', 'shell'], tool: 'toolBig', cups: [[-200, -105], [200, -105], [-200, 105], [200, 105]], r: 34 },
  R4: { model: 'VM-60B1', part: 'P-00027', carry: ['齒排', 'comb'], tool: 'toolComb' },
  R5: { model: 'VM-60B1', part: 'P-00027', carry: ['門', 'door'], tool: 'toolDoor', cups: [[-205, -85], [205, -85], [-205, 85], [205, 85]], r: 25, keys: true },
  R6: { model: 'R-2000iC/165F', part: 'P-00450', fanuc: true, big: true, carry: ['成品＋包裝箱', 'packed'], tool: 'toolBig', cups: [[-82, -82], [82, -82], [-82, 82], [82, 82]], r: 48 },
};
const LEN = { big: 200, door: 130, comb: 230 };

export function createRobots(scene, L) {
  const out = {}, use = val(SPEC.robot.use);
  for (const [id, A] of Object.entries(ARMS)) {
    const P = L.R[id], ped = new THREE.Group(), s = A.fanuc ? 820 : 420; ped.name = `${id} pedestal`; ped.userData.noBom = '手臂底座併入整線機構加工'; ped.position.set(P.pos[0], 0, P.pos[2]); scene.add(ped);
    block(ped, [s, P.pos[1] - 40, s], [0, (P.pos[1] - 40) / 2 + 20, 0], MAT.steelDark).name = 'pedestal column'; block(ped, [s + 100, 20, s + 100], [0, 10, 0], MAT.frame).name = 'pedestal foot'; block(ped, [s + 20, 20, s + 20], [0, P.pos[1] - 10, 0], MAT.frame).name = 'pedestal top';
    const arm = A.big ? createR2000({ name: `${id} arm` }) : A.fanuc ? createArm({ name: `${id} arm` }) : createVM60B1({ name: `${id} arm` }); arm.root.position.set(...P.pos); arm.root.rotation.y = P.yaw * Math.PI / 180; scene.add(arm.root); tagPart(arm.root, A.part); if (!A.fanuc) arm.root.userData.coreModel ||= 'denso-vm60b1';
    // 工具群組：−Y 是前進方向
    const tool = new THREE.Group(), tcp = new THREE.Object3D(), D = A.fanuc ? LEN.big : id === 'R4' ? LEN.comb : LEN.door; tool.name = `${id} tool`; tcp.name = 'tcp';
    if (A.fanuc) { tool.rotation.z = Math.PI / 2; arm.flange.add(tool); tcp.position.set(0, -D, 0); tool.add(tcp); } else { tool.rotation.x = -Math.PI / 2; arm.tool.add(tool); tcp.position.set(0, 0, D); arm.tool.add(tcp); }
    tool.userData.noBom = '夾爪併入末端工具一式'; const hold = new THREE.Object3D(); hold.position.y = -D; tool.add(hold);
    const r0 = A.fanuc ? 78 : 44, extra = {};
    cylinder(tool, r0, 18, [0, -9, 0], MAT.steelDark, 'y', 32).name = 'tool plate';
    if (id === 'R4') {                                                      // 齒排夾爪：細長夾持座伸進殼體；旁邊的鎖附軸可伸縮
      block(tool, [150, 22, 90], [0, -29, 0], MAT.alu).name = 'tool bracket'; block(tool, [24, 170, 40], [0, -130, 0], MAT.alu).name = 'comb gripper bar'; block(tool, [22, 10, 130], [0, -D + 5, 0], MAT.steelDark).name = 'comb gripper face';
      for (const x of [-1, 1]) block(tool, [8, 16, 90], [x * 17.5, -D + 1, 0], MAT.steelBlue).name = 'comb gripper jaw';
      const drv = new THREE.Group(); drv.name = 'screwdriver'; tool.add(drv); cylinder(drv, 19, 110, [-56, -95, 0], MAT.steelBlue, 'y', 24).name = 'driver body'; cylinder(drv, 6, 26, [-56, -163, 0], MAT.steel, 'y', 14).name = 'driver bit'; extra.driver = drv; extra.tip = [-56, -176]; extra.stroke = D + 40 - 176;
    } else {
      const xs = A.cups.map(c => c[0]), X = Math.max(...xs), Z = Math.max(...A.cups.map(c => c[1])), cupH = A.fanuc ? 46 : 32, railY = -D + cupH + 20;
      block(tool, [A.fanuc ? 150 : 80, -railY - 38, A.fanuc ? 150 : 70], [0, -18 - (-railY - 38) / 2, 0], MAT.alu).name = 'tool hub';
      block(tool, [2 * X + 70, 20, 60], [0, railY + 10, 0], MAT.alu).name = 'tool beam'; for (const s of [-1, 1]) block(tool, [50, 20, 2 * Z + 60], [s * X, railY - 10, 0], MAT.alu).name = 'tool rail';
      const cups = suctionCup.create({ r: A.r, h: cupH, topR: A.r * .55, at: A.cups.map(([x, z]) => [x, -D + cupH / 2, z]) }); tool.add(cups.root);
      if (A.fanuc) for (const s of [-1, 1]) { const e = vacuumEjector.create({ w: 80, h: 34, d: 46 }); e.root.position.set(s * 112, railY + 37, 0); e.root.rotation.y = Math.PI / 2; tool.add(e.root); }
      if (A.keys) extra.keys = L.F.latch.map(x => { const k = new THREE.Group(); k.name = 'latch driver'; k.position.set(x, -D + 4, 0); tool.add(k); cylinder(k, 9, 24, [0, 14, 0], MAT.steelDark, 'y', 16).name = 'latch driver body'; block(k, [24, 4, 5], [0, 0, 0], MAT.chrome).name = 'latch driver blade'; return k; });
    }
    const w = wrapArm({ arm, tcp, toolGroup: tool, rating: A.big ? R2_RATING : A.fanuc ? F_RATING : D_RATING, fanuc: A.fanuc, use, limits: A.big ? R2_LIMITS : null, unyaw: !!A.big });
    out[id] = Object.assign(w, { id, spec: A, hold, D, base: P, ...extra });
  }
  return out;
}
