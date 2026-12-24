// Tray 盤與料件（自製件與客戶工件，只有本站用）。
// Tray 盤局部座標：原點在盤中心、底面；X 沿 510 邊、Z 沿 515 邊。底板＋肋條圍成 3 欄 × 2 列凹槽，槽壁是真實幾何，擦到槽邊會被全場干涉檢查抓到。
import * as THREE from 'three';
import { block, cylinder, decal } from '@core/geom/shapes.js';
import { MAT, finished } from '@core/geom/materials.js';
import { SPEC, val, TRAY } from './spec.js';

const FLOOR = finished(new THREE.MeshStandardMaterial({ color: 0x2f3a42, roughness: .62, metalness: .05 }), 'polymer');
const RIB = finished(new THREE.MeshStandardMaterial({ color: 0x5c6b75, roughness: .55, metalness: .05 }), 'polymer');
const MARK = new THREE.MeshStandardMaterial({ color: 0xf4f7f8, roughness: .7 });
const RAW = new THREE.MeshStandardMaterial({ color: 0xc9b274, roughness: .28, metalness: .35 }), DONE = new THREE.MeshStandardMaterial({ color: 0x4fb7a5, roughness: .2, metalness: .35 }), BAD = new THREE.MeshStandardMaterial({ color: 0xe0523d, roughness: .35, metalness: .1 });
const GRID = new THREE.MeshStandardMaterial({ color: 0x24313a, roughness: .5, metalness: .2 });

export function createTray(parent, i) {
  const g = new THREE.Group(), T = TRAY, rib = T.h - T.floor, y = T.h - rib / 2; g.name = `tray ${i + 1}`; g.userData.noBom = 'Tray 盤隨載具由客戶提供（展示用），不列入本機成本'; parent.add(g);
  const add = (size, pos, m, n) => { const b = block(g, size, pos, m); b.name = n; return b; };
  add([T.W, T.floor, T.D], [0, T.floor / 2, 0], FLOOR, 'tray base');
  // 肋條：沿 Z 的長條（欄與欄之間、兩側），再補每一欄裡的橫條
  const xs = [...new Set(T.pockets.map(p => p.x))].sort((a, b) => a - b), zs = [...new Set(T.pockets.map(p => p.z))].sort((a, b) => a - b);
  const edge = (list, half, size) => [-size / 2, ...list.flatMap(v => [v - half, v + half]), size / 2];
  const ex = edge(xs, T.pw / 2, T.W), ez = edge(zs, T.pl / 2, T.D);
  for (let k = 0; k < ex.length; k += 2) add([ex[k + 1] - ex[k], rib, T.D], [(ex[k] + ex[k + 1]) / 2, y, 0], RIB, 'tray rib');
  for (const x of xs) for (let k = 0; k < ez.length; k += 2) add([T.pw, rib, ez[k + 1] - ez[k]], [x, y, (ez[k] + ez[k + 1]) / 2], RIB, 'tray rib');
  // 基準點與 ID 碼（貼在肋條上的薄標記）
  for (const m of T.marks) { const c = cylinder(g, 5, .3, [m.x, T.h + .25, m.z], MARK, 'y', 28); c.name = 'tray mark'; const d = cylinder(g, 1.6, .3, [m.x, T.h + .7, m.z], MAT.black, 'y', 20); d.name = 'tray mark'; c.userData.fx = d.userData.fx = true; }
  decal(g, 26, 14, [T.marks[0].x, T.h + .75, T.marks[0].z - 24], [-Math.PI / 2, 0, 0], [`T-0${i + 1}`], { bg: '#f4f7f8', color: '#14191d', bold: true, center: true });
  return g;
}

// 料件：薄板＋上表面的示意圖樣（只供辨識）；加工前是銅色、加工後是綠色
export function createPiece(parent, name) {
  const g = new THREE.Group(), W = val(SPEC.piece.w), l = val(SPEC.piece.l), t = val(SPEC.piece.t); g.name = name; parent.add(g);
  const body = block(g, [W, t, l], [0, t / 2, 0], RAW); body.name = 'piece body';
  for (const s of [-1, 0, 1]) { const m = block(g, [W - 24, .2, 26], [0, t + .15, s * 52], GRID); m.name = 'piece pattern'; m.userData.fx = true; m.castShadow = false; }
  return { root: g, body, set: (done, bad = false) => { body.material = bad ? BAD : done ? DONE : RAW; } };
}
