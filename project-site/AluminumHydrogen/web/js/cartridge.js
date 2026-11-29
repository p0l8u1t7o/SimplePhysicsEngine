// 燃料匣（簡報：標準化 1.5 kg、30 片快抽換、單手操作）：不鏽鋼四柱框＋上下框＋提把，30 片鋁板。
// 反應時鋁板逐漸變薄、表面變成白色氫氧化鋁殼（setFuel：剩餘比例 1 → 0）。原點在匣底中心。
import * as THREE from 'three';
import { CART as C } from './layout.js';
import { M, block, cylinder } from './parts.js';

export function createCartridge(name) {
  const g = new THREE.Group(); g.name = name; g.userData.cableHost = false;
  const H = C.plateH, y0 = 10, top = y0 + H + 4;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cylinder(g, 4, top + 12, [sx * C.rodX, (top + 12) / 2 + .5, sz * C.rodZ], M.ss, 'y', 10).name = name + ' corner rod';
  for (const sx of [-1, 1]) {
    block(g, [10, 8, 2 * C.rodZ + 8], [sx * 92, 5, 0], M.ss).name = name + ' bottom bar';          // 鋁板下緣坐在這兩支上（留 1 mm）
    block(g, [10, 8, 2 * C.rodZ + 8], [sx * 92, top + 4 + 4, 0], M.ss).name = name + ' top bar';
  }
  for (const sz of [-1, 1]) block(g, [2 * C.rodX + 8, 8, 8], [0, top + 8, sz * C.rodZ], M.ss).name = name + ' top rail';
  // 提把（U 形）
  for (const sx of [-1, 1]) cylinder(g, 5, 62, [sx * 58, top + 12 + 31, 0], M.ss, 'y', 10);
  cylinder(g, 11, 132, [0, top + 12 + 66, 0], M.black, 'x', 14).name = name + ' handle grip';
  // 30 片鋁板（每片自己的網格，變薄時以中心縮放）
  const mat = M.plateAl.clone(), plates = [];
  const span = (C.plates - 1) * C.pitch;
  for (let i = 0; i < C.plates; i++) {
    const p = block(g, [C.plateW, H, C.plateT], [0, y0 + H / 2, -span / 2 + i * C.pitch], mat); p.name = name + ' Al plate'; plates.push(p);
  }
  const fresh = new THREE.Color(0xb9c3cb), spent = new THREE.Color(0xe6e3d8);
  let last = -1;
  function setFuel(f) {
    f = Math.max(0, Math.min(1, f)); if (Math.abs(f - last) < 1e-4) return; last = f;
    const k = .22 + .78 * f;
    for (const p of plates) { p.scale.z = k; p.scale.y = .9 + .1 * f; p.position.y = y0 + H * (.9 + .1 * f) / 2; }
    mat.color.copy(spent).lerp(fresh, Math.pow(f, .7)); mat.roughness = .3 + .55 * (1 - f); mat.metalness = .75 * f;
  }
  setFuel(1);
  return { root: g, setFuel, handleY: top + 12 + 66 };
}
