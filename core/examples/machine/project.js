// 用 machine.json 描述的單機：輸送帶把工件送到相機下方取像，再由六軸手臂夾到出料台。
// 設備、位置、動作都在 machine.json；這裡只有站內自有零件（ref 是 local:…）的外形。
// 網頁（main.js）、core 檢查（check.mjs）用同一份。
import * as THREE from 'three';
import { block, cylinder } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { floor } from '@core/geom/environment.js';
import { compileMachine } from '@core/machine/compile.js';
import machine from './machine.json' with { type: 'json' };

const UP = [0, 1, 0], group = name => { const g = new THREE.Group(); g.name = name; return g; };
export const LOCAL = {
  pedestal: { create() {
    const root = group('pedestal'); block(root, [320, 20, 320], [0, 10, 0], MAT.steelDark); block(root, [240, 740, 240], [0, 390, 0], MAT.steelBlue); block(root, [280, 20, 280], [0, 770, 0], MAT.steelDark);
    return { root, ports: [{ id: 'top', kind: 'mount', pos: [0, 780, 0], dir: UP }] };
  } },
  'camera-post': { create() {
    const root = group('camera post'); block(root, [160, 16, 120], [0, 8, 0], MAT.steelDark); block(root, [40, 1218, 40], [0, 625, 0], MAT.frame); block(root, [36, 30, 198], [0, 1214, 119], MAT.steelDark);
    return { root, ports: [{ id: 'arm', kind: 'mount', pos: [0, 1214, 218], dir: [0, 0, 1] }] };
  } },
  tray: { create() {
    const root = group('tray'); block(root, [300, 20, 360], [0, 790, 0], MAT.steelBlue); for (const x of [-120, 120]) for (const z of [-150, 150]) block(root, [40, 780, 40], [x, 390, z], MAT.steelDark);
    return { root, ports: [{ id: 'a', kind: 'place', pos: [0, 800, -90], dir: UP }, { id: 'b', kind: 'place', pos: [0, 800, 90], dir: UP }] };
  } },
  block: { create(p, { id }) {
    const root = group(id); block(root, [60, 80, 50], [0, 40, 0], MAT.pu); cylinder(root, 18, 10, [0, 85, 0], MAT.steelDark);
    return { root, ports: [{ id: 'grip', kind: 'pick', pos: [0, 60, 0], dir: UP }] };
  } },
};
export const RECIPES = machine.recipes, STATIONS = machine.stations.map(s => s.name);

export function createProject({ scene, recipe } = {}) {
  floor(scene, { size: [4000, 3000], cell: 200 });
  return compileMachine(machine, { scene, recipe, local: LOCAL });
}
