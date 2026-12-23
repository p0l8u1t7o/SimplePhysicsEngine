// L11 機櫃（對方提供，不列 BOM）＋三段式滑軌，與 D 機櫃定位座。
// 機櫃座標：原點在前緣中心地面（世界 x＝6000、z＝0），+X 往機櫃深處。Type A 寬 600 × 深 1380 × 高 2400；Type B 寬 900 × 深 1066 × 高 2300。
// 19 吋前後立柱在 Z ±(258～276)；每層外軌固定在立柱上、中軌可拉出 600 mm（待量測），內軌在伺服器上。
// 中軌：伺服器推入 900 mm 以前中軌不動（內軌滑進中軌），之後中軌跟著伺服器退回機櫃（MID_LEN）。
import { railPattern, rackHoles } from './finish.js';
import * as THREE from 'three';
import { block, cylinder, decal } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { airCylinder } from '@core/models/motion.js';
import { boxSensor } from '@core/models/sensors.js';
import { tagPart } from '@core/models/parts.js';
import { RACK_TYPES, LEVELS, levelY, RAIL_EXT, MID_LEN, RACK_X, RD } from './layout.js';
import { createServer } from './server.js';

const M = {
  frame: new THREE.MeshStandardMaterial({ color: 0x23272d, metalness: .5, roughness: .5 }),
  post: new THREE.MeshStandardMaterial({ color: 0x637386, metalness: .6, roughness: .4 }),
  panel: new THREE.MeshStandardMaterial({ color: 0x687d90, metalness: .24, roughness: .55, transparent: true, opacity: .32, depthWrite: false }),
  outer: new THREE.MeshStandardMaterial({ color: 0xa0b3c3, metalness: .52, roughness: .35 }),
  mid: new THREE.MeshStandardMaterial({ color: 0xc5ccd2, metalness: .85, roughness: .28 }),
  hook: new THREE.MeshStandardMaterial({ color: 0xffc15b, metalness: .36, roughness: .32 }),
  caster: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: .7 }),
};
const POST = [258, 276], OUTER = [249, 254.5], MIDZ = [243, 248.5], OUTER_X = [10, MID_LEN], REAR_POST = MID_LEN, FRONT_CLEAR = 60;

/** 中軌伸出量（mm）：伺服器推入量 s（尾端碰到中軌前端起算）的函式 */
export const railExtFor = s => s <= MID_LEN ? RAIL_EXT : Math.max(0, RAIL_EXT - (s - MID_LEN));

/**
 * 建立機櫃：filled（已上機的層，靜態伺服器）、hidden（之後才出現的層，例如快轉）
 * 回傳 { root, type, mids[k], set({ ext: {k: mm}, show: {k: 0～1} }) }
 */
export function createRack({ type = 'A', name = 'rack', filled = [], later = [] } = {}) {
  const T = RACK_TYPES[type], root = new THREE.Group(); root.name = name;
  root.userData.noBom = '對方提供的 L11 機櫃（現場既有，不在採購範圍）';
  const W2 = T.W / 2, D = T.D, H = T.H;
  // 底座與腳輪（拖板車推入）
  block(root, [D, 50, T.W], [D / 2, 85, 0], M.frame).name = 'rack base';
  for (const x of [80, D - 80]) for (const s of [-1, 1]) {
    cylinder(root, 26, 24, [x, 26, s * (W2 - 60)], M.caster, 'z', 18).name = 'rack caster';          // 輪底 y 0（走地面）、輪頂 52 貼腳輪座板
    block(root, [50, 8, 50], [x, 56, s * (W2 - 60)], MAT.steelDark).name = 'rack caster plate';
  }
  // 外框：四角立柱、頂框、側板（半透明，看得到滑軌）
  for (const x of [20, D - 20]) for (const s of [-1, 1]) block(root, [40, H - 110, 20], [x, 110 + (H - 110) / 2, s * (W2 - 10)], M.frame).name = 'rack corner';
  // 頂框與立柱橫撐退到前緣後 FRONT_CLEAR 以外（示意，待對方提供機櫃內部圖）：拉中軌時夾具會伸進前緣——
  //   抬起的拉鉤指 15 mm（高到該層中心 +133）、張開的側夾臂 47 mm（Z ±(312～370)，只有 Type B 在機櫃寬度內）
  block(root, [D - FRONT_CLEAR, 40, T.W], [(D + FRONT_CLEAR) / 2, H - 20, 0], M.frame).name = 'rack top';
  for (const s of [-1, 1]) {
    block(root, [D - 80, H - 170, 4], [D / 2, 110 + (H - 170) / 2, s * (W2 - 2)], M.panel).name = 'rack side panel';
    // 19 吋立柱（前、後）＋連到外框的橫撐
    for (const x of [22.5, REAR_POST + 22.5]) {
      const part = block(root, [55, H - 170, POST[1] - POST[0]], [x + 5, 110 + (H - 170) / 2, s * (POST[0] + POST[1]) / 2], M.post); part.name = 'rack post';
      rackHoles(part);
      for (const y of [140, H - 70]) block(root, [30, 30, W2 - 20 - POST[1]], [x + 47.5, y, s * (POST[1] + (W2 - 20)) / 2], M.frame).name = 'rack post tie';
    }
  }
  // 每層滑軌：外軌（固定）＋中軌（可拉出），層號標在前立柱
  const mids = {}, servers = {};
  for (let k = 1; k <= LEVELS; k++) {
    const y = levelY(type, k), g = new THREE.Group(); g.name = `rack level ${k}`; root.add(g);
    for (const s of [-1, 1]) {
      const part = block(g, [OUTER_X[1] - OUTER_X[0], 40, OUTER[1] - OUTER[0]], [(OUTER_X[0] + OUTER_X[1]) / 2, y, s * (OUTER[0] + OUTER[1]) / 2], M.outer); part.name = 'rack outer rail';
      railPattern(part);
      for (const x of [OUTER_X[0] + 18, OUTER_X[1] - 18]) block(g, [36, 30, POST[0] - OUTER[1]], [x, y, s * (POST[0] + OUTER[1]) / 2], M.outer).name = 'rack rail bracket';
    }
    const mid = new THREE.Group(); mid.name = `rack mid rail ${k}`; mid.userData.cableHost = false; g.add(mid);
    for (const s of [-1, 1]) {
      block(mid, [MID_LEN, 36, MIDZ[1] - MIDZ[0]], [MID_LEN / 2, y, s * (MIDZ[0] + MIDZ[1]) / 2], M.mid).name = 'rack mid rail';
      // 前端勾片：中軌前端立起、在伺服器頂面以上往內折（夾具拉鉤從內側勾它的後緣；示意，待量測）
      block(mid, [10, 38, 2.5], [5, y + 37, s * 247.25], M.hook).name = 'rack mid rail tab';
      block(mid, [10, 10, 9], [5, y + 51, s * 241.5], M.hook).name = 'rack mid rail tab';
    }
    mids[k] = mid;
    decal(root, 36, 16, [-0.6, y + 34, -(POST[0] + POST[1]) / 2], [0, -Math.PI / 2, 0], [`L${String(k).padStart(2, '0')}`], { color: '#e8edf2', center: true, bold: true });
    if (filled.includes(k) || later.includes(k)) {
      const sv = createServer({ name: `rack server ${k}`, label: `SN-${String(k).padStart(2, '0')}`, parent: root });
      sv.root.position.set(0, y, 0); servers[k] = sv;
    }
  }
  root.position.x = RACK_X;
  function set({ ext = {}, show = {} } = {}) {
    for (let k = 1; k <= LEVELS; k++) mids[k].position.x = -(ext[k] ?? 0);
    for (const k of later) {
      const v = show[k] ?? 0, sv = servers[k];
      sv.root.visible = v > 0;
      sv.root.position.x = (1 - Math.min(1, v)) * -1500;          // 快轉：從插入起點滑進來（示意）
      sv.set({ handle: v >= 1 ? 0 : 90 });
    }
  }
  set({});
  return { root, type, T, mids, servers, set };
}

/** D 機櫃定位座（加工件 5-01）：地面導軌、導正輪、夾緊缸 × 4（P-00395）、防撞擋、雷射 × 3（P-00281）量機櫃前緣 */
export function createRackDock(scene, type = 'A') {
  const root = new THREE.Group(); root.name = 'rack dock'; scene.add(root);
  const W2 = RACK_TYPES[type].W / 2, x0 = RD.x - RD.size[0] / 2, x1 = RD.x + RD.size[0] / 2;
  // 底板只鋪在機櫃外側的導軌與夾緊缸座底下（|z| W2+10～W2+150）：機櫃腳輪（|z| W2−85～W2−35）走地面，機櫃高度與層位不變
  for (const s of [-1, 1]) block(root, [x1 - x0, 12, 140], [RD.x, 6, s * (W2 + 80)], MAT.steelDark).name = 'rack dock plate';
  // 導軌（Type A／B 換寬定位：導正輪座位置跟著機櫃寬度）
  // 導正輪（ESD PU，φ44 × 30，立軸）：輪面貼機櫃底座側面（底座 Y 60～110、Z ±W2；間隙 0.5 mm），輪軸座在導軌頂（Y 72）
  const clamps = [], WHEEL = { r: 22, gap: .5, y: 90 };
  for (const s of [-1, 1]) {
    block(root, [x1 - x0 - 100, 60, 30], [RD.x + 50, 42, s * (W2 + 40)], MAT.steelBlue).name = 'rack guide rail';
    for (const x of [x0 + 200, x1 - 150]) {
      cylinder(root, WHEEL.r, 30, [x, WHEEL.y, s * (W2 + WHEEL.gap + WHEEL.r)], MAT.pu, 'y', 16).name = 'rack guide wheel';
      block(root, [40, 3, 40], [x, 73.5, s * (W2 + 30)], MAT.steelDark).name = 'rack guide wheel bracket';   // Z W2+10～W2+50，跨在導軌頂
    }
    block(root, [60, 132, 40], [RACK_X - 32, 66, s * 230], MAT.yellow).name = 'rack stop bumper';      // 落地（底板不鋪到這裡）
    // 夾緊缸：從導軌外側伸出，夾住機櫃底座側面
    for (const x of [x0 + 400, x1 - 400]) {
      const c = airCylinder.create({ w: 50, h: 50, d: 70, rodR: 8, rodL: 30, stroke: 25, axis: 'z', dir: -s });
      c.root.position.set(x, 90, s * (W2 + 95)); root.add(c.root); tagPart(c, 'P-00395'); clamps.push(c);
    }
  }
  // 雷射 × 3：量機櫃底座前緣（左右）與底座側面（偏擺）；放在地面，高度 ≤ 80
  const lasers = [[RACK_X - 90, -(W2 + 120), 0], [RACK_X - 90, W2 + 120, 0], [RACK_X + 300, -(W2 + 130), -Math.PI / 2]].map(([x, z, ry]) => {
    const l = boxSensor.create({ w: 30, h: 50, d: 60 }); l.root.position.set(x, 40, z); l.root.rotation.y = ry; root.add(l.root); tagPart(l, 'P-00281'); return l;
  });
  return { root, lasers, clamps };
}
