// 外觀檢測（AOI）：清洗前併在尺寸量測站的外觀模組，以及包裝前由 R6 持件、轉四面取像的成品 AOI。
// 外形、相機數與視野是示意；最小瑕疵要用樣品試拍確認。座標在 spec.js 的 layoutOf。
import * as THREE from 'three';
import { MAT } from '@core/geom/materials.js';
import { visionCamera } from '@core/models/vision.js';
import { barLight } from '@core/models/lights.js';
import { group, box, sign, R90, MACHINE } from './front.js';

const DARK = MAT.steelDark;

// 清洗前：滑台來回通過時，左右兩支立柱上的相機看殼體側面（頂面與前後面沿用量測頭的相機與條光）
export function shellAppearance(parent, { x, z, half, y }) {
  const g = group(parent, 'shell appearance module', x, z, { partRef: 'P-00479' }), lights = [], cams = [];
  for (const s of [-1, 1]) {
    const pz = s * (half + 470), H = y + 190; box(g, [60, H - 12, 60], [0, H / 2 + 6, pz], MAT.frame, 'appearance post'); box(g, [170, 12, 150], [0, 6, pz], DARK, 'appearance foot');
    const cam = visionCamera.create({ ringR: 0, spot: false, fov: 60 }); cam.root.rotation.x = s * R90; cam.root.position.set(0, y, pz - s * 116); g.add(cam.root); cams.push(cam); box(g, [50, 60, 14], [0, y, pz - s * 35], DARK, 'camera bracket');
    for (const q of [-1, 1]) { const b = barLight.create({ length: 340 }); b.root.rotation.x = s * R90; b.root.position.set(q * 130, y, pz - s * 80); g.add(b.root); lights.push(b); }
    for (const h of [-1, 1]) box(g, [340, 24, 16], [0, y + h * 110, pz - s * 40], DARK, 'light bracket');
  }
  return { root: g, cams, set: on => { for (const b of lights) b.set({ light: on ? 1 : 0 }); } };
}

// 包裝前：立柱在 R6 作業區的西側，水平相機看側面、斜向相機看頂面，地面相機由下往上看底板
export function createFinalAoi(parent, L) {
  const A = L.aoi, g = group(parent, 'final aoi station', 0, 0, { partRef: 'P-00481' }), [x, y0, z] = A.pos, my = y0 + L.h / 2, mx = A.mastX, top = 2560, lights = [];
  box(g, [90, top - 12, 120], [mx, top / 2 + 6, z], MACHINE, 'aoi mast'); box(g, [170, 12, 140], [mx, 6, z], DARK, 'aoi foot');
  const cam = visionCamera.create({ ringR: 0, spot: false, fov: 42, view: { up: [1, 0, 0] } }); cam.root.rotation.z = R90; cam.root.position.set(mx + 140, my, z); g.add(cam.root); box(g, [16, 70, 60], [mx + 53, my, z], DARK, 'camera bracket');
  const tilt = visionCamera.create({ ringR: 0, spot: false, fov: 42, view: false }), arm = new THREE.Group(); arm.position.set(mx + 60, top - 70, z); arm.rotation.z = R90 * .56; arm.name = 'aoi tilt arm'; g.add(arm); tilt.root.position.y = -150; arm.add(tilt.root); box(g, [60, 60, 60], [mx + 75, top - 80, z], DARK, 'camera bracket'); box(arm, [60, 70, 60], [0, -32, 0], DARK, 'camera bracket');
  for (const s of [-1, 1]) { const b = barLight.create({ length: 560 }); b.root.rotation.z = R90; b.root.position.set(mx + 130, my + s * 210, z); g.add(b.root); lights.push(b); box(g, [62, 24, 60], [mx + 75, my + s * 210, z], DARK, 'light bracket'); }
  // 底面相機：立在氣密台與門功能台之間的空隙
  const up = visionCamera.create({ ringR: 60, spot: false, fov: 50, view: false }); up.root.rotation.z = Math.PI; up.root.position.set(x, A.lowY, z); g.add(up.root); const b0 = A.lowY - 83; box(g, [60, b0 - 12, 60], [x, b0 / 2 + 6, z], MAT.frame, 'aoi low post'); box(g, [110, 12, 110], [x, 6, z], DARK, 'aoi foot');
  sign(g, '成品 AOI', [mx + 46, my - 420, z], [0, R90, 0], 110, 60);
  const lamp = box(g, [40, 60, 60], [mx, top + 30, z], DARK, 'aoi lamp');
  return { root: g, cam, set({ shot = 0, ok = 0, ng = 0 }) { for (const b of lights) b.set({ light: shot }); up.set({ light: shot }); lamp.material = ng ? MAT.red : shot ? MAT.amber : ok ? MAT.green : DARK; } };
}
