// Tray 平台、SCARA 架台與上視相機、後段製程設備（示意）。座標與尺寸來自 spec.js 的 layoutOf()。
import * as THREE from 'three';
import { block, cylinder, decal, bevelBox } from '@core/geom/shapes.js';
import { MAT, finished } from '@core/geom/materials.js';
import { visionCamera } from '@core/models/vision.js';
import { ringLight } from '@core/models/lights.js';
import { signalTower } from '@core/models/indicators.js';
import { tagPart } from '@core/models/parts.js';
import { SPEC, val, optics } from './spec.js';

const named = (m, n) => { m.name = n; return m; };
const group = (parent, name) => { const g = new THREE.Group(); g.name = name; parent.add(g); return g; };
const SKIN = finished(new THREE.MeshStandardMaterial({ color: 0xe6eaec, roughness: .5, metalness: .1 }), 'polymer');
const TOOL_SKIN = finished(new THREE.MeshStandardMaterial({ color: 0xcfd6da, roughness: .5, metalness: .12 }), 'polymer'), TOOL_DARK = finished(new THREE.MeshStandardMaterial({ color: 0x33414b, roughness: .5, metalness: .2 }), 'polymer');
const CLEAR = new THREE.MeshStandardMaterial({ color: 0xb6dce0, roughness: .14, transparent: true, opacity: .1, depthWrite: false, side: THREE.DoubleSide });
CLEAR.userData.sceneLight = { color: 0x8fb9be, opacity: .14 };

// ---------------------------------------------------------------- Tray 平台：四支支撐墊＋中央真空吸盤，沒有機構對位（偏差由下視相機量）
export function createStage(scene, L) {
  const root = group(scene, 'tray stage'), A = L.stage, D = L.panel.panelD, y = A.y; root.position.set(A.x, 0, A.z); root.rotation.y = -Math.PI / 2;
  const b = (size, pos, m, n) => named(block(root, size, pos, m), n);
  b([520, 40, 520], [0, 80, 0], MAT.alu, 'stage base'); for (const sx of [-1, 1]) for (const sz of [-1, 1]) named(cylinder(root, 26, 60, [sx * 215, 30, sz * 215], MAT.black, 'y', 24), 'stage foot');
  b([300, 780, 300], [0, 490, 0], SKIN, 'stage column'); b([340, 24, 340], [0, 892, 0], MAT.steelDark, 'stage column cap');
  named(cylinder(root, 60, y - 904 - 79, [0, (904 + y - 79) / 2, 0], MAT.alu, 'y', 32), 'stage spindle');
  const ax = 205; b([2 * ax + 50, 22, 60], [0, y - 90, 0], MAT.alu, 'stage cross');
  for (const s of [-1, 1]) { b([40, 22, D * .62], [s * ax, y - 67.5, 0], MAT.alu, 'stage arm'); for (const k of [-1, 1]) { named(cylinder(root, 9, 8, [s * ax, y - 4.7, k * D * .27], MAT.black, 'y', 20), 'stage pad'); named(cylinder(root, 6, 48, [s * ax, y - 32.6, k * D * .27], MAT.steel, 'y', 16), 'stage pin'); } }
  named(cylinder(root, 46, 12, [0, y - 6.7, 0], MAT.black, 'y', 40), 'stage chuck pad'); named(cylinder(root, 24, 66, [0, y - 45.8, 0], MAT.steel, 'y', 28), 'stage chuck stem');
  const lamp = b([60, 10, 4], [0, 820, -152.6], MAT.green.clone(), 'stage vacuum lamp');
  return { root, set: v => { lamp.material.emissiveIntensity = v > .5 ? .9 : .08; } };
}

// ---------------------------------------------------------------- 架台：SCARA 立座與上視相機（裝在同一塊檯面，兩者的相對位置固定）
export function createBench(scene, L) {
  const root = group(scene, 'process bench'), T = L.table, cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2, R = L.scara, b = (size, pos, m, n) => named(block(root, size, pos, m), n);
  b([T.x1 - T.x0, 16, T.z1 - T.z0], [cx, T.y - 8, cz], MAT.alu, 'bench top');
  for (const x of [T.x0 + 30, T.x1 - 30]) { for (const z of [T.z0 + 30, T.z1 - 30]) { b([60, T.y - 16 - 40, 60], [x, (T.y - 16 + 40) / 2, z], finished(MAT.frame), 'bench leg'); named(cylinder(root, 30, 40, [x, 20, z], MAT.black, 'y', 24), 'bench foot'); } b([60, 60, T.z1 - T.z0 - 120], [x, T.y - 46, cz], finished(MAT.frame), 'bench rail'); }
  // SCARA 立座
  b([230, R.y - T.y - 30, 250], [R.x, (R.y + T.y) / 2, R.z + 30], SKIN, 'scara pedestal'); for (const y of [T.y + 7.5, R.y - 7.5]) b([250, 15, 290], [R.x, y, R.z + 30], MAT.steelDark, 'scara pedestal plate');
  // 上視相機：20MP＋16 mm，鏡頭前緣到料件底面＝工作距離
  const U = L.up, o = optics(val(SPEC.cam.upF)), lens = U.lens, bodyL = 38, lensL = 40;
  const cam = visionCamera.create({ axis: '+y', name: 'up camera', bodyW: 29, bodyD: 29, bodyL, lensR: 16, lensL, ringR: 0, fov: o.vfov, spot: false, view: { fov: o.vfov, aspect: 1.5, near: 1.5, far: 700, up: [0, 0, 1] } });
  cam.root.position.set(U.x, lens, U.z); root.add(cam.root); tagPart(cam, 'P-00035');
  const ring = ringLight.create({ diameter: 120, bore: 84, height: 10, name: 'up ring light' }); ring.root.position.set(U.x, lens - 4, U.z); root.add(ring.root); tagPart(ring, 'P-00269');
  const base = lens - lensL - bodyL; b([90, base - T.y - .5, 90], [U.x, (base + T.y) / 2, U.z], MAT.steelDark, 'up camera stand');
  for (const s of [-1, 1]) { b([8, lens - 4 - T.y, 30], [U.x + s * 64.5, (lens - 4 + T.y) / 2, U.z], MAT.alu, 'ring light post'); }
  return { root, cam, ring, set: v => { cam.set(v); ring.set({ light: v }); } };
}

// ---------------------------------------------------------------- 後段製程設備（示意）：箱體、自動門、載台滑軌、真空載台、加工頭。機型與介面待確認，不列入本機成本
export function createTool(scene, L) {
  const root = group(scene, 'process tool'), T = L.tool, O = T.open, cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2, W = T.x1 - T.x0, Dp = T.z1 - T.z0, w = 12, base = 90; root.userData.noBom = '後段製程設備由製程設備商提供（示意），不列入本機成本';
  const b = (parent, size, pos, m, n) => named(block(parent, size, pos, m), n);
  // 箱體：前面板留開口、左側是大視窗（看得到加工）、其餘封閉
  const px = O.w / 2, y1 = T.h, zf = T.z0 + w / 2, side = (T.x1 - T.x - px);
  b(root, [T.x - px - T.x0, y1 - base, w], [(T.x0 + T.x - px) / 2, (y1 + base) / 2, zf], TOOL_SKIN, 'tool front'); b(root, [side, y1 - base, w], [(T.x1 + T.x + px) / 2, (y1 + base) / 2, zf], TOOL_SKIN, 'tool front');
  b(root, [O.w, O.y0 - base, w], [T.x, (O.y0 + base) / 2, zf], TOOL_SKIN, 'tool front'); b(root, [O.w, y1 - O.y1, w], [T.x, (y1 + O.y1) / 2, zf], TOOL_SKIN, 'tool front');
  const zi0 = T.z0 + w, zi1 = T.z1 - w, zm = (zi0 + zi1) / 2, zl = zi1 - zi0;
  b(root, [W, y1 - base, w], [cx, (y1 + base) / 2, T.z1 - w / 2], TOOL_SKIN, 'tool back'); b(root, [w, y1 - base, zl], [T.x1 - w / 2, (y1 + base) / 2, zm], TOOL_SKIN, 'tool side');
  b(root, [w, 850 - base, zl], [T.x0 + w / 2, (850 + base) / 2, zm], TOOL_SKIN, 'tool side'); b(root, [w, y1 - 1650, zl], [T.x0 + w / 2, (y1 + 1650) / 2, zm], TOOL_SKIN, 'tool side'); b(root, [6, 800, zl - 4], [T.x0 + w / 2, 1250, zm], CLEAR, 'tool window');
  b(root, [W, w, Dp], [cx, y1 + w / 2, cz], TOOL_DARK, 'tool roof'); b(root, [W, 60, Dp], [cx, base - 30, cz], TOOL_DARK, 'tool plinth');
  for (const x of [T.x0 + 90, T.x1 - 90]) for (const z of [T.z0 + 90, T.z1 - 90]) named(cylinder(root, 34, 30, [x, 15, z], MAT.black, 'y', 24), 'tool foot');
  b(root, [W - 2 * w, 850 - 110, zl - 40], [cx, (850 + 110) / 2, zm + 20], TOOL_DARK, 'tool bed');
  b(root, [4, 26, Dp - 80], [T.x0 - 2, 820, cz], MAT.steelBlue, 'tool stripe'); b(root, [4, 26, Dp - 80], [T.x1 + 2, 1650, cz], MAT.steelBlue, 'tool stripe');
  for (const [x, r] of [[T.x0 - 1.2, -Math.PI / 2], [T.x1 + 1.2, Math.PI / 2]]) decal(root, 460, 112, [x, 1820, cz], [0, r, 0], ['製程設備（示意）'], { color: '#22303a', bold: true, center: true });
  decal(root, 460, 112, [cx, 1500, T.z1 + 1.2], [0, 0, 0], ['製程設備（示意）'], { color: '#22303a', bold: true, center: true });
  const tower = signalTower.create({ poleH: 120 }); tower.root.position.set(T.x1 - 90, y1 + w, T.z0 + 90); root.add(tower.root); tower.root.userData.noBom = root.userData.noBom;
  // EFEM 與設備之間的介面套框
  const e1 = L.efem.z1 + L.efem.wallT, gl = T.z0 - e1, gz = e1 + gl / 2;
  for (const s of [-1, 1]) { b(root, [14, O.y1 - O.y0 + 28, gl], [T.x + s * (px + 7), (O.y0 + O.y1) / 2, gz], MAT.steelDark, 'tool duct'); b(root, [O.w, 14, gl], [T.x, s > 0 ? O.y1 + 7 : O.y0 - 7, gz], MAT.steelDark, 'tool duct'); }
  // 自動門：在前面板內側往下滑
  const door = group(root, 'tool door'), dh = O.y1 - O.y0 + 24; b(door, [O.w + 30, dh, 10], [T.x, (O.y0 + O.y1) / 2, zi0 + 8], MAT.steelBlue, 'tool door plate');
  for (const s of [-1, 1]) b(root, [14, 2 * dh + 10, 22], [T.x + s * (px + 24), O.y1 + 12 - dh, zi0 + 12], MAT.steelDark, 'tool door rail');
  // 載台：滑軌固定在設備內，懸臂把真空載台送到 EFEM 內收料
  const ry = 960; b(root, [150, ry - 850, 900], [T.x, (ry + 850) / 2, 2090], SKIN, 'tool slide bed');
  for (const s of [-1, 1]) { const r = b(root, [18, 22, 880], [T.x + s * 48, ry + 11, 2090], MAT.steel, 'tool slide rail'); r.userData.guide = 'tool-slide'; }
  const sh = group(root, 'tool shuttle'); sh.userData.cableHost = false; sh.userData.on = 'tool-slide';
  b(sh, [150, 36, 140], [T.x, ry + 42, T.work + 400], MAT.steelDark, 'shuttle carriage'); b(sh, [110, 18, 520], [T.x, ry + 69, T.work + 210], MAT.alu, 'shuttle arm');
  b(sh, [170, T.y - ry - 78.1, 124], [T.x, (T.y + ry + 78) / 2 - .05, T.work], MAT.steelDark, 'chuck plate');
  // 加工頭與發光（示意）
  b(root, [260, 300, 260], [T.x, 1400, T.work], SKIN, 'process head'); named(cylinder(root, 74, 60, [T.x, 1220, T.work], MAT.steelDark, 'y', 40), 'process nozzle'); b(root, [120, 400, 120], [T.x, 1750, T.work], MAT.frame, 'process column');
  const glowM = new THREE.MeshBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: .32, depthWrite: false, side: THREE.DoubleSide }), glow = new THREE.Mesh(new THREE.CylinderGeometry(60, 84, 124, 32, 1, true), glowM); glow.name = 'process glow'; glow.position.set(T.x, 1127, T.work); glow.userData.fx = true; glow.castShadow = false; root.add(glow);
  function set({ door: d = 0, out = 0, run = 0 } = {}) { door.position.y = -d * (dh + 2); sh.position.z = -out * (T.work - T.load); glow.visible = run > .5; tower.setLamps({ green: run > .5, amber: run <= .5, red: false }); }
  set();
  return { root, door, shuttle: sh, set };
}
