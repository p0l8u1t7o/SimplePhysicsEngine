// 手臂（DENSO VS-068，舊機既有）＋自動快換（機器人側）＋兩種工具（本體三爪夾爪、端蓋平行夾爪），以及 IK 求解。
// 工具座標：手臂法蘭 arm.tool 的 +Z 是工具前進方向；快換機器人側 30 mm，工具側快換盤 20 mm，接頸 40 mm，之後才是夾爪。
// 批次換線：換線時手臂到換爪區把目前的爪放回爪座、取另一支（爪座只往上下取放，見 machine.js buildDocks）。
import * as THREE from 'three';
import { block, cylinder } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { parallelGripper } from '@core/models/motion.js';
import { JAWS } from './optics-plan.js';
import { NO_BOM } from './layout.js';

const rad = d => d * Math.PI / 180, D2R = Math.PI / 180;
export const J = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6'];
export const QC = { robot: 30, plate: 20, plateR: 52, neck: 40 };
// 端蓋平行夾爪（core 平行夾爪、標準手指）：夾端蓋短邊 104.7，手指中段（安裝面前 170）＝端蓋中心
export const COVER_GRIP = { tcp: 170, closed: 105, open: 140 };
const TOOL0 = QC.robot;                                  // 工具根（快換盤上面）離法蘭的距離
const G0 = QC.robot + QC.plate + QC.neck;                // 夾爪安裝面離法蘭的距離
// 本體三爪夾爪（同 MotorBodyAOI-2nd 手臂方案）：本體 Ø180×38、爪頭中心在夾爪安裝面前 135.5
export const BODY_GRIP = { hubR: 90, hubL: 38, plate: 10, jawZ: 135.5 };
// TCP（夾持帶中心）離法蘭：從法蘭側夾（O）爪頭比帶中心偏開口側 7.5；從開口側夾（F）相反
export const TCP = { bodyO: G0 + BODY_GRIP.jawZ - 7.5, bodyF: G0 + BODY_GRIP.jawZ + 7.5, cover: G0 + COVER_GRIP.tcp, qc: TOOL0 };

// 工具：tool root 原點在快換盤上面（接到機器人側快換的面），+Z 往夾爪
export function buildBodyTool(name) {
  const t = new THREE.Group(); t.name = name; Object.assign(t.userData, { noBom: NO_BOM, cableHost: false });
  const G = BODY_GRIP;
  cylinder(t, QC.plateR, QC.plate, [0, 0, QC.plate / 2], MAT.steel, 'z', 32);                    // 工具側快換盤
  cylinder(t, 28, QC.neck, [0, 0, QC.plate + QC.neck / 2], MAT.steelDark, 'z', 24);            // 接頸
  const z0 = QC.plate + QC.neck;
  cylinder(t, 40, G.plate, [0, 0, z0 + G.plate / 2], MAT.steelDark, 'z', 24);
  cylinder(t, G.hubR, G.hubL, [0, 0, z0 + G.plate + G.hubL / 2], MAT.alu, 'z', 40);
  const hubEnd = z0 + G.plate + G.hubL, jc = z0 + G.jawZ, jh = (JAWS.z[1] - JAWS.z[0]) / 2;
  const jaws = [];
  for (const a of JAWS.angles) {
    const j = new THREE.Group(); j.rotation.z = rad(a); t.add(j);
    const slide = new THREE.Group(); slide.name = `${name}-jaw`; j.add(slide); jaws.push(slide);
    block(slide, [10, JAWS.width, jc - jh - hubEnd - .5], [69, 0, (hubEnd + .5 + jc - jh) / 2], MAT.steelBlue);   // 爪柱（r 64–74）
    Object.assign(block(slide, [24, JAWS.width, jh * 2], [62, 0, jc], MAT.steelBlue).userData, { contact: true });   // 爪頭（內面 r 50）
  }
  return { root: t, kind: 'body', setOpen: o => { for (const s of jaws) s.position.x = o * JAWS.stroke; } };
}
export function buildCoverTool(name) {
  const t = new THREE.Group(); t.name = name; Object.assign(t.userData, { noBom: NO_BOM, cableHost: false });
  cylinder(t, QC.plateR, QC.plate, [0, 0, QC.plate / 2], MAT.steel, 'z', 32);
  cylinder(t, 28, QC.neck, [0, 0, QC.plate + QC.neck / 2], MAT.steelDark, 'z', 24);
  const grip = parallelGripper.create({ name: `${name}-gripper` });
  // 平行夾爪安裝座 +Z 朝工具；放在接頸前端
  grip.root.position.z = QC.plate + QC.neck; t.add(grip.root);
  return { root: t, kind: 'cover', grip, setOpen: o => grip.set({ width: COVER_GRIP.closed + o * (COVER_GRIP.open - COVER_GRIP.closed) }) };
}

// 機器人側快換（接在法蘭上）
export function buildQuickChange(name) { const qc = new THREE.Group(); qc.name = name; cylinder(qc, 36, QC.robot, [0, 0, QC.robot / 2], MAT.steelDark, 'z', 28); return qc; }
