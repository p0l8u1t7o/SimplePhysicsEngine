// 設備配置（照 .studio/plan/layout2d.json）：地坪與分區、圍籬與門、光柵、電控區（電控櫃、手臂控制器、HMI）、
// A 站（台車定位座、層架台車、升降拉出機構）、滾筒線、B1（置中、開把手、讀碼、影像複判）、B2 取料台、NG 排料口。
// 和伺服器接觸的面都是軟材質（已拍板第 3 項）：滾筒與承接台滾輪 ESD PU、拉板軟爪 ESD PU、B2 與 NG 口支撐條 ESD UHMW-PE。
import * as THREE from 'three';
import { motor } from '@core/geom/hardware.js';
import { block, cylinder, meshPanel, floorText, plate, decal, rod } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { floor } from '@core/geom/environment.js';
import { create as createConveyor } from '@core/models/conveyor.js';
import { stopper } from '@core/models/transport.js';
import { airCylinder, linearAxis, doorSwitch } from '@core/models/motion.js';
import { lightCurtain, boxSensor } from '@core/models/sensors.js';
import { signalTower, hmi, estop } from '@core/models/indicators.js';
import { codeReader } from '@core/models/vision.js';
import { barLight } from '@core/models/lights.js';
import { create as createCamera } from '@core/models/camera.js';
import { ionizer, teachPendant } from '@core/models/equipment.js';
import { tagPart } from '@core/models/parts.js';
import {
  CART, cartBottom, DOCK, LIFT, CONV, B1, B2, NG, FENCE, OPENINGS, CAB, RC, HMI_AT, SERVER,
  FENCE_HALF, CURTAIN_H, INNER_FENCE, TOWER_PANEL,
} from './layout.js';

// 軟材質（ESD）：顏色只為辨識（實際 ESD 材質多為黑色）：POM 米白、UHMW-PE 綠、PU 橘黃，和金屬件（灰、深灰、黑）分得開。
// userData.soft：tools/verify.mjs 查「和伺服器接觸的零件一定是軟材質」用
export const SOFT = {
  pom: new THREE.MeshStandardMaterial({ color: 0xe8e2cf, roughness: .4, metalness: 0 }),
  uhmw: new THREE.MeshStandardMaterial({ color: 0x3fa45e, roughness: .55, metalness: 0 }),
  pu: new THREE.MeshStandardMaterial({ color: 0xeaa21a, roughness: .85, metalness: 0 }),
};
export const ROLLER = new THREE.MeshStandardMaterial({ color: 0xd8921c, roughness: .8, metalness: .05 });   // ESD PU 包覆滾筒（同 PU 色系）
export const SOFT_LEGEND = [
  { key: 'pom', color: '#e8e2cf', name: 'ESD POM', use: '推墊、基準側側夾墊（定位基準）' },
  { key: 'uhmw', color: '#3fa45e', name: 'ESD UHMW-PE', use: '托板、B2／NG 口支撐條、拉板面（低摩擦）' },
  { key: 'pu', color: '#eaa21a', name: '靜電消散 PU', use: '活動側夾墊、支撐梁尖端、撥爪、撥銷、拉鉤指、軟爪、置中墊、止擋、滾筒包覆' },
];
for (const m of [...Object.values(SOFT), ROLLER]) { m.userData.surface = 'none'; m.userData.soft = true; }
const D2R = Math.PI / 180;
const G = (scene, name) => { const g = new THREE.Group(); g.name = name; scene.add(g); return g; };

// ---------------------------------------------------------------- 地坪、分區、圍籬、門
export function createFloor(scene) {
  const g = G(scene, 'floor area');
  floor(g, { size: [13400, 5800], center: [3500, 0], cell: 250 });
  // 地面文字一律從 +Z 側（操作員側）往 −Z 看是正的（floorText 預設朝向：字頂朝 −Z、由 −X 往 +X 讀）
  // 「台車進出」在 x −800～−100：待命台車（x −1450、腳輪到 x −935）往 z −950 推時不壓過
  floorText(g, ['台車進出'], -450, -350, 700, 220);
  floorText(g, ['機櫃進出'], 8350, -900, 800, 220);
  floorText(g, ['NG 取出作業'], 5275, 2050, 1000, 240);
  floorText(g, ['維修空間'], 1175, 100, 700, 200);
  floorText(g, ['電控區（圍籬外）'], 1050, 1660, 900, 160);
  // 黃色地面標線：設備邊界 3.0 × 7.5 m（畫在圍籬外側）
  const line = new THREE.MeshBasicMaterial({ color: 0xd8b23a }); line.userData = { sceneLight: { color: 0xb08a10 } };
  for (const [x, z, w, d] of [[3750, -1560, 7620, 30], [3750, 1560, 7620, 30], [-60, 0, 30, 3150], [7560, 0, 30, 3150]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), line); m.rotation.x = -Math.PI / 2; m.position.set(x, 1, z); m.name = 'floor boundary line'; g.add(m);
  }
  return g;
}

// 圍籬（P-00083，網板式）：沿 FENCE.pts，開口與門依 OPENINGS
export function createFence(scene) {
  const g = G(scene, 'fence'), H = FENCE.h, post = (x, z) => block(g, [50, H, 50], [x, H / 2, z], MAT.yellow).name = 'fence post';
  // 網目 40 mm（ISO 13857：開口 ≤ 40 時的安全距離較短；圍籬、門、內隔柵一致）
  const panel = (a, b) => {
    // FRL1 的新增中間柱由 electrical.js 建立，這裡只把原網板分成兩片。
    if(a[0]===2100&&b[0]===2100&&a[1]<1000&&b[1]>1000) {
      panel(a,[2100,970]);panel([2100,1030],b);return;
    }
    return meshPanel(g,[a[0],120,a[1]],[b[0],H-40,b[1]],{cell:FENCE.mesh,thickness:6,name:'fence panel'});
  };
  const run = (a, b, gaps = []) => {          // a→b 直線，gaps：沿線的 [起, 迄]（座標值）不裝網板
    const along = a[0] === b[0] ? 1 : 0, s0 = Math.min(a[along], b[along]), s1 = Math.max(a[along], b[along]), fixed = a[1 - along];
    const at = v => along ? [fixed, v] : [v, fixed];
    let segs = [[s0, s1]];
    for (const [u, v] of gaps) segs = segs.flatMap(([p, q]) => v <= p || u >= q ? [[p, q]] : [[p, u], [v, q]].filter(([m, n]) => n - m > 1));
    for (const [p, q] of segs) {
      const n = Math.max(1, Math.ceil((q - p) / 1400));
      for (let i = 0; i < n; i++) {
        const u = p + (q - p) * i / n, v = p + (q - p) * (i + 1) / n;
        panel(at(u + 30), at(v - 30)); post(...at(u)); if (i === n - 1) post(...at(v));
        block(g, along ? [30, 40, v - u - 60] : [v - u - 60, 40, 30], [...(along ? [fixed, H - 20, (u + v) / 2] : [(u + v) / 2, H - 20, fixed])], MAT.yellow).name = 'fence rail';
      }
    }
  };
  const O = OPENINGS;
  run([0, -1500], [7500, -1500]);
  run([7500, -1500], [7500, 1500], [O.rack.z]);
  run([2100, 1500], [7500, 1500], [O.md2.x, O.ngDoor.x]);
  run([2100, 750], [2100, 1500]);
  run([0, 750], [2100, 750]);
  run([0, -1500], [0, 750], [O.cart.z, O.md1.z]);
  // 門（關閉狀態）：維修門 1、維修門 2、NG 取出門，各有門鎖開關（P-00082）
  const doors = [];
  const door = (name, a, b) => {
    const dg = new THREE.Group(); dg.name = name; g.add(dg);
    const along = a[0] === b[0] ? 1 : 0, fixed = a[1 - along], u = Math.min(a[along], b[along]), v = Math.max(a[along], b[along]);
    const P = (s, y, o = 0) => along ? [fixed + o, y, s] : [s, y, fixed + o];
    const screen = (lo, hi) => meshPanel(dg, P(u + 58, lo), P(v - 58, hi), { cell: FENCE.mesh, thickness: 6, name: 'door panel' });
    if (name === 'ng door') {
      screen(120, 690); screen(1390, H - 96);
      const mid = (u + v) / 2, width = v - u - 116;
      for (const y of [705, 1375]) block(dg, [width, 30, 32], P(mid, y), MAT.yellow).name = 'window channel';
      const glass = new THREE.MeshStandardMaterial({ color: 0xbadce8, transparent: true, opacity: .09, depthWrite: false });
      block(dg, [width, 640, 6], P(mid, 1040), glass).castShadow = false;
      for (const y of [895, 1045]) block(dg, [26, 20, 50], P(v - 40, y, 43), MAT.steelDark).name = 'door handle mount';
      cylinder(dg, 12, 170, P(v - 40, 970, 80), MAT.black, 'y', 16).name = 'door grip';
      block(dg, [72, 68, 7], P(v - 86, 1100, 21.5), MAT.steelDark).name = 'interlock mount';
      block(dg, [11, 20, 3], P(v - 110, 1100, 56.5), MAT.yellow).name = 'interlock stripe';
    } else {
      meshPanel(dg, P(u + 40, 120), P(v - 40, H - 60), { cell: FENCE.mesh, thickness: 6, name: 'door panel' });
    }
    for (const s of [u + 40, v - 40]) block(dg, along ? [36, H - 140, 36] : [36, H - 140, 36], P(s, 60 + (H - 140) / 2), MAT.yellow).name = 'door frame';
    block(dg, along ? [36, 36, v - u - 116] : [v - u - 116, 36, 36], P((u + v) / 2, H - 78), MAT.yellow).name = 'door frame';
    block(dg, along ? [36, 36, v - u - 116] : [v - u - 116, 36, 36], P((u + v) / 2, 102), MAT.yellow).name = 'door frame';
    const out = along ? -1 : 1;               // 門鎖裝在圍籬外側
    const sw = doorSwitch.create({ w: 60, h: 30, d: 30 });
    sw.root.position.set(...P(v - 90, 1100, out * 40)); dg.add(sw.root); tagPart(sw, 'P-00082');
    doors.push(dg); return dg;
  };
  door('maintenance door 1', [0, O.md1.z[0]], [0, O.md1.z[1]]);
  door('maintenance door 2', [O.md2.x[0], 1500], [O.md2.x[1], 1500]);
  door('ng door', [O.ngDoor.x[0], 1500], [O.ngDoor.x[1], 1500]);
  plate(g, ['維修門 1'], 300, 70, [-30, 1650, 150], -Math.PI / 2);
  plate(g, ['維修門 2'], 300, 70, [2700, 1650, 1530], 0);
  plate(g, ['NG 取出門'], 360, 70, [5275, 1650, 1530], 0);
  // 內隔柵（P-00083，同圍籬網板，網目 40、高 2000）：z −450 沿 x 100～1200，接到升降塔（塔的實心板在 createLift）。
  //   把台車區（z < −450）和手臂區隔開：換台車時只停 A 站升降與拉板，手臂繼續上機。x 0～100 是台車口光柵的立柱
  const IF = INNER_FENCE;
  panel([IF.x[0] + 30, IF.z], [IF.x[1] - 30, IF.z]);
  post(IF.x[0], IF.z);
  // 端柱：z −497～−425（不壓到台車定位座底板 z ≤ −500），在塔側實心板（z −499～−493）的前端，兩者接成封閉
  block(g, [50, H, 72], [IF.x[1], H / 2, -461], MAT.yellow).name = 'fence post';
  block(g, [IF.x[1] - IF.x[0] - 60, 40, 30], [(IF.x[0] + IF.x[1]) / 2, H - 20, IF.z], MAT.yellow).name = 'fence rail';
  // 光柵（P-00081）：台車口、機櫃口；上緣 2400（台車與機櫃最高層的危險點在 2250～2300，ISO 13855 不能從上方伸入）
  // 在席感測（示意：對照式光電 × 2／口）：確認台車／機櫃在位，配合「換車模式」「換櫃模式」
  // 台車口光柵在 x 36（立柱 x 18～54）：加高後要穿過圍籬頂橫桿（x −15～15）的高度，不能貼著
  const curtain = (id, span, x, z) => {
    const root = G(g,id), sections=[]; root.position.set(x,0,z);
    for(const y of [300,1350]) {
      const c=lightCurtain.create({span,height:1050,axis:'z',name:`${id} ${y}–${y+1050} mm`});
      c.root.position.y=y;root.add(c.root);tagPart(c,'P-00081');sections.push(c);
    }
    for(const side of [-1,1]) block(root,[36,300,40],[0,150,side*span/2],MAT.steelDark).name='curtain pedestal';
    return {root,sections,set: state=>sections.forEach(c=>c.set(state))};
  };
  const lc1 = curtain('LC1',1000,36,-950), lc2 = curtain('LC2',1300,7470,0);
  for (const [x, z] of [[-60, -1440], [-60, -460], [7560, -640], [7560, 640]]) block(g, [30, 50, 30], [x, 500, z], MAT.black).name = 'presence sensor';
  return { root: g, lc1, lc2, doors };
}

// ---------------------------------------------------------------- 電控區：電控櫃（P-00076）、手臂控制器、HMI（P-00400）、急停、三色燈
export function createControls(scene) {
  const g = G(scene, 'controls');
  const cab = (C, mat, label) => {
    const x0 = C.x - C.size[0] / 2, z0 = C.z - C.size[1] / 2;
    block(g, [C.size[0], 100, C.size[1]], [C.x, 50, C.z], MAT.steelDark).name = 'cabinet plinth';
    block(g, [C.size[0], C.h - 100, C.size[1]], [C.x, 100 + (C.h - 100) / 2, C.z], mat).name = 'cabinet body';
    const zf = z0 + C.size[1];                                                     // 櫃門朝 +Z（設備邊界外）
    for (let i = 0; i < Math.round(C.size[0] / 500); i++) {
      const n = Math.round(C.size[0] / 500), w = C.size[0] / n;
      block(g, [w - 16, C.h - 160, 3], [x0 + w * (i + .5), 100 + (C.h - 100) / 2, zf + 1.5], mat).name = 'cabinet door';
      block(g, [16, 120, 20], [x0 + w * (i + 1) - 50, 100 + (C.h - 100) * .55, zf + 11], MAT.black).name = 'cabinet handle';
    }
    plate(g, [label], Math.min(420, C.size[0] - 120), 80, [C.x, C.h - 160, zf + 5], 0);
    return zf;
  };
  const zf = cab(CAB, MAT.cabinet, '電控櫃（三菱 PLC）');
  cab(RC, new THREE.MeshStandardMaterial({ color: 0xd9dcd6, roughness: .6 }), 'NACHI 手臂控制器');
  // 電控櫃頂的主三色燈（P-00084）、櫃門急停（P-00080）
  const tower = signalTower.create({ poleH: 220 }); tower.root.position.set(CAB.x + 380, CAB.h, CAB.z); g.add(tower.root); tagPart(tower, 'P-00084');
  const e1 = estop.create({ box: { size: [70, 90, 40] } }); e1.root.position.set(CAB.x - 300, 1350, zf + 3); g.add(e1.root); tagPart(e1, 'P-00080');
  // 教導器掛在手臂控制器側面（手臂套裝的一部分，P-00370）
  const tp = teachPendant.create(); tp.root.position.set(RC.x + 200, RC.h, RC.z + 150); g.add(tp.root); tagPart(tp, 'P-00370');
  // HMI 立柱（z 1360～1480）：面板朝 +Z，操作員站在設備邊界外。螢幕中心高 1460；面板下緣 1307（前傾 0.25 rad 後的外框），
  //   高過手臂控制器櫃頂（y 1300，面板 x 1665～2065 和櫃體 x 1100～1700 平面上重疊）與櫃門頂（y 1270），櫃門（x 1108～1692）打得開
  const HMI_Y = 1460;
  block(g, [300, 40, 120], [HMI_AT.x, 20, HMI_AT.z], MAT.steelDark).name = 'hmi base';
  block(g, [80, 1250, 80], [HMI_AT.x, 40 + 625, HMI_AT.z - 10], MAT.steelDark).name = 'hmi stand';
  const panel = hmi.create({ w: 400, h: 300, d: 60, text: { lines: ['伺服器自動上機', '待命'] } });
  panel.root.position.set(HMI_AT.x, HMI_Y, HMI_AT.z + 30); panel.root.rotation.x = -.25; g.add(panel.root); tagPart(panel, 'P-00400');
  const e2 = estop.create({ box: { size: [70, 90, 40] } }); e2.root.position.set(HMI_AT.x + 140, HMI_Y - 210, HMI_AT.z + 32); g.add(e2.root); tagPart(e2, 'P-00080');
  plate(g, ['HMI（GOT2000）'], 260, 60, [HMI_AT.x, HMI_Y + 200, HMI_AT.z + 40], 0);
  return { root: g, tower, panel };
}

// 急停（P-00080）：台車口、機櫃口、NG 門（電控櫃與 HMI 在 createControls）
export function createEstops(scene) {
  const g = G(scene, 'estops'), list = [];
  for (const [x, z, ry] of [[-60, -350, -Math.PI / 2], [7560, 780, Math.PI / 2], [5900, 1560, 0]]) {
    block(g, [60, 1200, 60], [x, 600, z], MAT.steelDark).name = 'estop post';
    const e = estop.create({ box: { size: [70, 90, 40] } });
    const d = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    e.root.position.set(x + d.x * 52, 1100, z + d.z * 52); e.root.rotation.y = ry; g.add(e.root); tagPart(e, 'P-00080'); list.push(e);
  }
  return { root: g, list };
}

// ---------------------------------------------------------------- A 站：台車定位座（3-07）＋夾緊與在席（P-00388）
export function createDock(scene) {
  const g = G(scene, 'cart dock'), x0 = DOCK.x - DOCK.size[0] / 2, x1 = DOCK.x + DOCK.size[0] / 2, z = DOCK.z;
  for (const s of [-1, 1]) {
    block(g, [x1 - x0, 20, 120], [DOCK.x, 10, z + s * 390], MAT.steelDark).name = 'dock plate';          // 只鋪在導引下（腳輪走地面）
    block(g, [x1 - x0 - 80, 60, 30], [DOCK.x + 40, 50, z + s * 395], MAT.steelBlue).name = 'dock v guide';
    block(g, [200, 60, 30], [x0 + 60, 50, z + s * 420], MAT.steelBlue).rotation.y = s * .35;
  }
  block(g, [30, 180, 500], [x1 - 10, 110, z], MAT.yellow).name = 'dock end stop';                     // x 1175～1205：台車底框頂到這裡
  const clamps = [-1, 1].map(s => {
    const c = airCylinder.create({ w: 50, h: 50, d: 70, rodR: 8, rodL: 20, stroke: 15, axis: 'z', dir: -s });
    c.root.position.set(900, 150, z + s * 445); g.add(c.root); tagPart(c, 'P-00388'); return c;
  });
  for (const s of [-1, 1]) block(g, [80, 40, 40], [900, 150, z + s * 400], MAT.steelDark).name = 'dock clamp bracket';
  const sensors = [400, 1000].map(x => { const sn = boxSensor.create({ w: 30, h: 40, d: 40 }); sn.root.position.set(x, 120, z + 430); g.add(sn.root); tagPart(sn, 'P-00388'); return sn; });
  return { root: g, clamps, sensors };
}

// 層架台車（對方提供，不列 BOM）：四角立柱、每層兩側角鋼承接伺服器、腳輪、推把
export function createCart(scene, name) {
  const g = G(scene, name); g.userData.noBom = '對方提供的無動力層架台車';
  const [L, W] = CART.foot, x0 = -L / 2, x1 = L / 2, top = cartBottom(CART.levels) + 150;
  const frame = new THREE.MeshStandardMaterial({ color: 0x4f6f8f, metalness: .45, roughness: .5 });
  for (const x of [x0 + 20, x1 - 20]) for (const s of [-1, 1]) block(g, [40, top - 140, 40], [x, 140 + (top - 140) / 2, s * 278], frame).name = 'cart post';
  for (const s of [-1, 1]) block(g, [L, 40, 40], [0, 160, s * 278], frame).name = 'cart base rail';
  for (const x of [x0 + 20, x1 - 20]) block(g, [40, 40, 516], [x, 160, 0], frame).name = 'cart base cross';
  for (const s of [-1, 1]) block(g, [L, 30, 40], [0, top + 15, s * 278], frame).name = 'cart top rail';
  for (let k = 1; k <= CART.levels; k++) {
    const y = cartBottom(k);
    for (const s of [-1, 1]) {
      block(g, [L - 80, 4, 39], [0, y - 2, s * 234.5], frame).name = 'cart shelf angle';        // 水平邊 z 215～254（伺服器兩側邊緣坐在上面）
      block(g, [L - 80, 22, 4], [0, y + 9, s * 256], frame).name = 'cart shelf angle';
    }
  }
  for (const x of [x0 + 60, x1 - 60]) for (const s of [-1, 1]) {
    cylinder(g, 50, 36, [x, 50, s * 278], MAT.black, 'z', 18).name = 'cart caster';
    block(g, [70, 40, 60], [x, 120, s * 278], MAT.steelDark).name = 'cart caster fork';
  }
  rod(g, [x0 - 70, 950, -250], [x0 - 70, 950, 250], 14, MAT.steelDark).name = 'cart handle';
  for (const s of [-1, 1]) block(g, [70, 24, 24], [x0 - 35, 950, s * 250], MAT.steelDark).name = 'cart handle arm';
  g.position.set(CART.x, 0, CART.z);
  return g;
}

// ---------------------------------------------------------------- A 站：升降拉出機構（塔架 3-01、升降模組 P-00384、拉板 3-03、承接台 3-10）
// 承接台面 y＝table.top；拉板（兩段伸縮示意）在承接台中央通道、比台面低 1.5 mm；端部 ESD PU 軟爪翻起勾前面板下緣。
export function createLift(scene) {
  const g = G(scene, 'lift'), z = LIFT.z, H = LIFT.height;
  // 塔架：兩支立柱在 Z ±(390～450)、頂部橫樑
  for (const s of [-1, 1]) {
    block(g, [120, H - 20, 60], [1700, (H - 20) / 2 + 20, z + s * 420], MAT.steelBlue).name = 'lift column';
    block(g, [300, 20, 160], [1700, 10, z + s * 420], MAT.steelDark).name = 'lift column foot';
  }
  block(g, [120, 100, 900], [1700, H - 50, z], MAT.steelBlue).name = 'lift top beam';
  // 升降模組（每支立柱一組，滑座朝承接台）：axis 'y'，滑座在 +Z（前柱轉 180°）
  const axes = [-1, 1].map(s => {
    const a = linearAxis.create({ axis: 'y', length: 2300, width: 100, height: 40, carL: 200, carH: 30 });
    a.root.position.set(1700, 1200, z + s * 390); a.root.rotation.y = s > 0 ? Math.PI : 0; g.add(a.root); tagPart(a, 'P-00384'); return a;
  });
  // 升降伺服（MR-J5 2 kW 附煞車，P-00385，示意）：掛在 −Z 立柱的 +X 側、頂樑以下（Y 2150～2330），軸朝 −X，
  //   經時規皮帶往上折到頂樑的驅動軸（Y 約 2490）；皮帶輪罩 X 1765～1800、Y 2150～2540。整座塔含馬達 ≤ 2550（頂樑頂）。
  //   Z −1480～−1300：避開升降台架（|z+950| ≤ 316，最高到 Y 約 2160）與升降模組（X 1680～1720）
  block(g, [35, 390, 180], [1782.5, 2345, z - 440], MAT.yellow).name = 'lift belt cover';
  motor(g, 1871.4, 2240, z - 440, .42, Math.PI / 2).name = 'lift servo motor';
  cylinder(g, 32, 26, [1990.66, 2240, z - 440], MAT.steelDark, 'x').name = 'lift brake';
  cylinder(g, 29, 5, [2006.16, 2240, z - 440], MAT.yellow, 'x').name = 'brake cap';
  // 塔架封板（無開口的實心板，用透明 PC 板：看得到升降與拉板動作；和內隔柵一起把台車區與手臂區隔開，高 2000）：
  //   朝手臂側 z −500（x 1225～2196，接內隔柵端柱）；朝輸送線側 x 2196（z −1484～−499），只留伺服器通過的開口
  const TP = TOWER_PANEL, ph = FENCE.h;
  const sheet = new THREE.MeshStandardMaterial({ color: 0xb9cfe0, transparent: true, opacity: .3, roughness: .15, metalness: 0, depthWrite: false });
  block(g, [TP.x[1] - TP.x[0], ph - 40, 6], [(TP.x[0] + TP.x[1]) / 2, 40 + (ph - 40) / 2, TP.z], sheet).name = 'lift tower guard';
  const ox = TP.x[1], [oz0, oz1] = TP.open.z, [oy0, oy1] = TP.open.y, zf = -FENCE_HALF + 16, zt = TP.z - 3;   // −Z 端停在圍籬頂橫桿（z ±15）內側
  block(g, [6, oy0 - 40, zt - zf], [ox, 40 + (oy0 - 40) / 2, (zf + zt) / 2], sheet).name = 'lift tower guard';            // 開口下方
  block(g, [6, ph - oy1, zt - zf], [ox, oy1 + (ph - oy1) / 2, (zf + zt) / 2], sheet).name = 'lift tower guard';            // 開口上方
  block(g, [6, oy1 - oy0, oz0 - zf], [ox, (oy0 + oy1) / 2, (zf + oz0) / 2], sheet).name = 'lift tower guard';              // 開口 −Z 側
  block(g, [6, oy1 - oy0, zt - oz1], [ox, (oy0 + oy1) / 2, (oz1 + zt) / 2], sheet).name = 'lift tower guard';              // 開口 +Z 側
  // 升降台（跟著 y 動）
  const car = new THREE.Group(); car.name = 'lift carriage'; car.userData.cableHost = false; g.add(car);
  const t0 = LIFT.table[0], t1 = LIFT.table[1], tl = t1 - t0, tc = (t0 + t1) / 2;
  const tooth = block(null, [8, 22, 34], [0, 0, 0], MAT.steel); tooth.name = 'catch tooth';
  // 升降模組滑座的內側面在 Z ±316：承接台的零件都在 ±316 以內
  for (const s of [-1, 1]) {
    block(car, [tl, 40, 20], [tc, -48, z + s * 300], MAT.steelDark).name = 'lift table frame';
    block(car, [160, 160, 30], [1700, -70, z + s * 301], MAT.steelDark).name = 'lift carriage plate';
    // 導軌側緣護蓋、止落齒條與隨台移動的防墜爪（示意，保持脫離）。
    block(g, [24, 2300, 24], [1628, 1200, z + s * 410], MAT.frame).name = 'lift guide cover';
    block(g, [20, 2300, 46], [1630, 1200, z + s * 375], MAT.steelDark).name = 'catch rail';
    for (let y = 75; y < 2350; y += 75) {
      const pin = tooth.clone(); pin.position.set(1616, y, z + s * 375); g.add(pin);
    }
    block(car, [46, 82, 24], [1597, -70, z + s * 301], MAT.steelBlue).name = 'catch mount';
    block(car, [18, 32, 72], [1598, -70, z + s * 349], MAT.yellow).name = 'fall arrest pawl';
    cylinder(car, 10, 6, [1586, -70, z + s * 338], MAT.chrome, 'x', 12).name = 'pawl pin';
  }
  for (const x of [t0 + 20, t1 - 20, 1700]) block(car, [40, 30, 600], [x, -83, z], MAT.steelDark).name = 'lift table cross';
  // 兩側 ESD PU 包覆滾輪（Z ±200～300；中央留拉板通道）
  for (let x = t0 + 45; x < t1 - 20; x += 95) for (const s of [-1, 1]) cylinder(car, 22, 100, [x, -22, z + s * 250], ROLLER, 'z', 16).name = 'lift roller';
  block(car, [60, 50, 20], [t0 + 160, -60, z - 280], MAT.steelBlue).name = 'lift roller motor';       // 承接台滾輪驅動（P-00390，示意）
  // 雷射（P-00281）：每層量台車層板高度；層位有料光電（P-00388）
  const laser = boxSensor.create({ w: 40, h: 40, d: 30 }); laser.root.position.set(t0 + 25, -46, z - 300); car.add(laser.root); tagPart(laser, 'P-00281');
  const pres = boxSensor.create({ w: 30, h: 30, d: 30 }); pres.root.position.set(t0 + 20, -48, z + 300); car.add(pres.root); tagPart(pres, 'P-00388');
  // 拉板：外段（兩側導條）走一半行程、內段（中央拉板）走全程；軟爪在拉板尖端前方，放平時不和拉板重疊
  const stage1 = new THREE.Group(); stage1.name = 'pull plate stage'; stage1.userData.cableHost = false; car.add(stage1);
  for (const s of [-1, 1]) block(stage1, [LIFT.plateLen, LIFT.plateT, 12], [LIFT.plateLen / 2, -1.5 - LIFT.plateT / 2, z + s * 188], MAT.steelDark).name = 'pull plate guide';
  const plateG = new THREE.Group(); plateG.name = 'pull plate'; plateG.userData.cableHost = false; car.add(plateG);
  block(plateG, [LIFT.plateLen, 6, LIFT.plateW], [LIFT.plateLen / 2, -1.5 - 2 - 3, z], new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: .4, metalness: .2 })).name = 'pull plate carbon';
  block(plateG, [LIFT.plateLen - 30, 2, LIFT.plateW], [(LIFT.plateLen + 30) / 2, -1.5 - 1, z], SOFT.uhmw).name = 'pull plate uhmw face';
  const claws = [-1, 1].map(s => {
    const c = new THREE.Group(); c.name = 'pull claw'; c.userData.cableHost = false; c.position.set(-2, -5.5, z + s * 150); plateG.add(c);
    block(c, [22, 7, 30], [-11, 0, 0], SOFT.pu).name = 'pull claw pu';
    return c;
  });
  plate(car, ['承接台'], 200, 50, [t0 + 150, -50, z - 311], Math.PI);
  function set({ top, tip, claw = 0 }) {
    car.position.y = top;
    for (const a of axes) a.set({ pos: top - 1200 - 70 });
    plateG.position.x = tip;
    stage1.position.x = (tip + LIFT.plateHome) / 2;
    for (const c of claws) c.rotation.z = -claw * Math.PI / 2;
  }
  set({ top: LIFT.low, tip: LIFT.plateHome });
  return { root: g, car, set };
}

// ---------------------------------------------------------------- 滾筒線（P-00391）＋ B1（4-04、P-00048、P-00132、P-00394、P-00323）＋ B2（4-08）
export function createConveyorLine(scene) {
  const g = G(scene, 'conveyor line'), C = CONV, L = C.x1 - C.x0, cx = (C.x0 + C.x1) / 2;
  // 滾筒相位：止擋面在 x 3200（B1）、4900（B2），兩處相差 1700＝14 × 120＋20，所以滾筒中心取 ≡ 38（mod 120）：
  //   B1 止擋落在 3188～3248 間隙（間隙中心 3218）、B2 止擋落在 4868～4928 間隙（中心 4898），擋板與缸體都不碰滾筒
  const ROLLER_X0 = 2318;                                          // 第一支滾筒中心（世界 x）；B1 前面板 2300 在它上面
  const conv = createConveyor({ length: L, width: C.width, height: C.top, pitch: C.pitch, roller: C.roller, rollers: { material: ROLLER, from: ROLLER_X0 - cx } });
  conv.root.position.set(cx, 0, C.z); g.add(conv.root); tagPart(conv, 'P-00391');
  for (const x of [C.x0 + 450, cx, C.x1 - 450]) {
    motor(g, x, 569.6, C.z - 442, .34, Math.PI).name = 'conveyor gear motor';
    block(g, [260, 92, 28], [x, 696, C.z - 364], MAT.steelBlue).name = 'sprocket guard';
    for (const dx of [-96, 96]) cylinder(g, 24, 5, [x + dx, 696, C.z - 380.5], MAT.steelDark, 'z', 16).name = 'guard cap';
  }
  for (const x of [C.x0 + 450, cx, C.x1 - 450]) block(g, [60, 60, 60], [x, 620, C.z - 395], MAT.steelDark).name = 'conveyor motor bracket';
  // 止擋（P-00393）：B1、B2 尾端；ESD PU 軟墊頭
  // 擋板 16 mm 厚：前面貼伺服器尾端。擋板與缸體都放在兩支滾筒的間隙裡（缸體 40 寬、中心對準間隙中心：B1 +10、B2 −10）
  // 升起時擋板 Y 782～812；行程 36：降下時 746～776，頂面低於滾筒面（780）4 mm，伺服器通過不擦到；缸體 Y 684～744，和降下的擋板留 2 mm
  const stopAt = [[B1.front + SERVER.L + 8, 10], [B2.front + SERVER.L + 8, -10]];
  const stops = stopAt.map(([x, bodyX]) => {
    const st = stopper.create({ stroke: 36, blade: { size: [16, 30, 120], material: SOFT.pu }, body: { size: [40, 60, 40], pos: [bodyX, -66, 0] } });
    st.root.position.set(x, C.top, C.z); g.add(st.root); tagPart(st, 'P-00393');
    cylinder(st.root, 17, 42, [bodyX, -117, 0], MAT.frame, 'y', 16).name = 'stop barrel';
    cylinder(st.root, 19, 6, [bodyX, -141, 0], MAT.steelBlue, 'y', 16).name = 'stop end cap';
    cylinder(st.slide, 5, 38, [0, -17, 0], MAT.chrome, 'y', 12).name = 'stop piston';
    return st;
  });
  // ---- B1 門型架：讀碼器、相機、條形光、離子風棒、開把手機構
  const b1 = new THREE.Group(); b1.name = 'b1 station'; g.add(b1);
  // 單側懸臂門架：立柱只在外側（−Z），內側留給手臂底座旋轉（J2 馬達掃到 z −559）
  const bx0 = B1.front + 40, bx1 = B1.front + SERVER.L - 40, bz = 470, zin = C.z + 300;
  for (const x of [bx0, bx1]) block(b1, [60, 1560, 60], [x, 780, C.z - bz], MAT.frame).name = 'b1 portal post';
  for (const z of [C.z - bz, zin]) block(b1, [bx1 - bx0 + 60, 60, 60], [(bx0 + bx1) / 2, 1590, z], MAT.frame).name = 'b1 portal beam';
  for (const x of [bx0, bx1]) block(b1, [60, 60, zin - (C.z - bz) - 60], [x, 1590, (zin + C.z - bz) / 2], MAT.frame).name = 'b1 portal cross';
  block(b1, [bx1 - bx0 - 60, 40, 80], [(bx0 + bx1) / 2, 1540, C.z], MAT.frame).name = 'b1 sensor beam';
  // 讀碼器正對頂面 SN 標籤中心（伺服器局部 (70, H/2＋1.2, 120)＝世界 (2370, 頂面＋1.2, −830)）；光束從機身前緣（Y 1445）打到標籤面
  const labelY = C.top + SERVER.H + 1.2, reader = codeReader.create({ axis: '-y', beamL: 1480 - 35 - labelY });
  reader.root.position.set(B1.front + 70, 1480, C.z + 120); b1.add(reader.root); tagPart(reader, 'P-00048');
  // 影像複判相機（P-00132）：朝下、鏡頭往 −X 斜 12°，鏡頭前緣在 (2440, 1480, −1040)；長邊沿 Z（f 6 mm、2/3"：工作距離約 625 時視野 Z 約 917，
  //   X 約 1910～2620、Z −1500～−580）：兩側全開把手（端部 x 2173、z −1185／−715）、頂面 SN 標籤（x 2353～2387、z −890～−770）與前緣都在畫面內。
  //   視線在開把手橫樑（x 2253～2333、Y 1280～1320）的 +X 側通過（到把手端部的視線在 Y 1320 時 x 約 2380）。吊架接感測樑 −Z 面
  const cam = createCamera({ sensorW: 8.45, sensorH: 7.07, focal: 6, ring: 0 }); cam.root.position.set(B1.front + 140, 1480, C.z - 90); cam.root.rotation.set(0, Math.PI / 2, -12 * D2R, 'ZYX'); b1.add(cam.root); tagPart(cam, 'P-00132');
  block(b1, [30, 50, 28], [B1.front + 140, 1545, C.z - 54], MAT.steelDark).name = 'b1 camera bracket';   // Z −1018～−990（感測樑 −Z 面）
  block(b1, [30, 40, 80], [B1.front + 85, 1540, C.z + 80], MAT.steelDark).name = 'reader bracket';
  for (const [dx, dz] of [[85, 80], [140, -54]]) {
    block(b1, [2, 30, 9], [B1.front + dx + 16, 1540, C.z + dz], MAT.black).name = 'adjustment slot';
    cylinder(b1, 6, 4, [B1.front + dx + 19, 1536, C.z + dz], MAT.chrome, 'x', 6).name = 'adjustment screw';
  }
  // 條形光 × 2（P-00394）：跟相機同在 X 2440（長邊沿 X，2290～2590）、Z −950 ± 230，往內斜 0.5 rad；
  //   吊桿從門架 X 2340 那支橫樑（沿 Z、Y 1560～1620）垂直吊下來接外殼頂。離置中桿（X 2735～2765）約 145
  const bars = [-1, 1].map(s => {
    const b = barLight.create({ length: 300, axis: 'x' }); b.root.position.set(B1.front + 140, 1440, C.z + s * 230); b.root.rotation.x = s * .5; b1.add(b.root); tagPart(b, 'P-00394'); return b;
  });
  for (const s of [-1, 1]) block(b1, [20, 86, 20], [bx0, 1517, C.z + s * 230], MAT.steelDark).name = 'b1 bar light hanger';   // Y 1474～1560（外殼斜頂面在吊桿下最高 1473.9）
  const ion = ionizer.create({ w: 30, h: 60, nozzleR: 6, nozzleL: 24 }); ion.root.position.set(B1.front + 620, 1460, C.z); ion.root.rotation.x = Math.PI; b1.add(ion.root); tagPart(ion, 'P-00323');
  plate(b1, ['B1 置中・開把手・SN 讀碼'], 520, 70, [(bx0 + bx1) / 2, 1700, zin + 31], 0);
  // 置中軟墊推塊（左右 ESD PU）：吊在門架上（吊桿＋橫移缸），往內推到伺服器側面
  const centers = [-1, 1].map(s => {
    const c = new THREE.Group(); c.name = 'b1 centering pad'; c.userData.cableHost = false; b1.add(c);
    block(c, [300, 50, 20], [B1.front + 450, C.top + 45, 0], SOFT.pu).name = 'b1 centering pu';
    block(c, [30, 640, 30], [B1.front + 450, C.top + 70 + 320, s * 25], MAT.steelDark).name = 'b1 centering rod';
    block(b1, [80, 50, 260], [B1.front + 450, 1535, C.z + s * 340], MAT.black).name = 'b1 centering cylinder';
    return { c, s };
  });
  // 開把手機構：擺動軸與把手樞軸同軸、平時抬高 100 mm。先由推銷按把手釋放鈕（把手彈開約 20°，待量測），
  // 撥指放下到彈開的把手後方（落後把手 6.3°、半徑 100），再擺到 90° 把把手推到全開。
  const openers = [-1, 1].map(s => {
    const o = new THREE.Group(); o.name = 'b1 handle opener'; o.userData.cableHost = false; b1.add(o);
    o.position.set(B1.front + SERVER.handle.pivotX, 0, C.z + s * SERVER.handle.pivotZ);
    const arm = new THREE.Group(); arm.name = 'b1 opener arm'; arm.userData.cableHost = false; o.add(arm);
    cylinder(o, 20, 40, [0, 120, 0], MAT.black, 'y', 16).name = 'b1 opener actuator';
    block(o, [16, 210, 16], [0, 245, 0], MAT.chrome || MAT.steel).name = 'b1 opener guide rod';
    cylinder(arm, 8, 36, [0, 82, 0], MAT.steelDark, 'y', 12).name = 'b1 opener shaft';
    block(arm, [10, 6, 100], [0, 61, -s * 50], MAT.steelDark).name = 'b1 opener arm bar';
    const fLo = -SERVER.H / 2 + 2;                                                     // 撥指下端在伺服器底面上 2 mm（1U 不碰滾筒）
    block(arm, [10, 58 - fLo, 10], [0, (58 + fLo) / 2, -s * 100], SOFT.pu).name = 'b1 opener finger';
    return { o, arm, s };
  });
  block(b1, [80, 40, zin - (C.z - bz)], [B1.front - 7, 1300, (zin + C.z - bz) / 2], MAT.frame).name = 'b1 opener beam';
  block(b1, [60, 1280, 60], [B1.front - 7, 640, C.z - bz], MAT.frame).name = 'b1 opener post';
  // ---- B2 取料台：ESD UHMW-PE 支撐條（梳狀，從滾筒間隙升起 120 mm），避開托板（Z ±130～190）與支撐梁（Z ±40）
  const b2 = new THREE.Group(); b2.name = 'b2 table'; g.add(b2);
  const comb = new THREE.Group(); comb.name = 'b2 comb'; comb.userData.cableHost = false; b2.add(comb);
  const gaps = conv.positions.map(x => x + cx + C.pitch / 2).filter(x => x > B2.front + 30 && x < B2.front + SERVER.L - 30);
  for (const zr of [-220, -95, 95, 220]) {
    block(comb, [SERVER.L - 60, 20, 30], [B2.front + SERVER.L / 2, C.top - 195, C.z + zr], MAT.steelDark).name = 'b2 comb bar';   // 頂升後仍低於滾筒底 5 mm
    for (const x of gaps) {
      block(comb, [24, 175, 24], [x, C.top - 97.5, C.z + zr], MAT.steelDark).name = 'b2 comb post';
      block(comb, [36, 10, 30], [x, C.top - 120 + 115, C.z + zr], SOFT.uhmw).name = 'b2 comb pad';
    }
  }
  block(b2, [120, 280, 120], [B2.front + SERVER.L / 2, 420, C.z], MAT.black).name = 'b2 lift cylinder';
  block(b2, [500, 20, 320], [B2.front + SERVER.L / 2, 270, C.z], MAT.steelDark).name = 'b2 lift base';
  plate(b2, ['B2 取料台（頂升 120）'], 420, 70, [B2.front + SERVER.L / 2, 1150, C.z - 420], Math.PI);
  function set({ s = 0, stop1 = 1, stop2 = 1, center = 0, opener = { lift: 1, angle: 0 }, comb: up = 0 }) {
    conv.set({ s });
    stops[0].set(stop1); stops[1].set(stop2);
    // 置中墊退回時離側面 60 mm（內側墊在 z −627～−647，避開手臂底座 J2 馬達掃到的 z −559）
    for (const { c, s: sd } of centers) c.position.z = C.z + sd * (SERVER.W / 2 + 10 + 60 * (1 - center));
    for (const { o, arm, s: sd } of openers) { o.position.y = C.top + SERVER.H / 2 + 100 * opener.lift; arm.rotation.y = sd * opener.angle * D2R; }
    comb.position.y = up;
  }
  set({});
  return { root: g, conv, stops, reader, cam, bars, set };
}

// ---------------------------------------------------------------- NG 排料口（4-09）：2 層、開口餘隙 40 mm、ESD UHMW-PE 支撐條、在席感測、三色燈（P-00084）
export function createNgPort(scene) {
  const g = G(scene, 'ng port'), x0 = NG.x0, x1 = NG.x1, z0 = NG.z - NG.depth / 2, z1 = NG.z + NG.depth / 2, h = SERVER.H2U;   // 開口照 2U 設計（1U 餘隙更大）
  const top = NG.bottoms[1] + h + NG.gap;
  for (const x of [x0 + 25, x1 - 25]) for (const z of [z0 + 25, z1 - 25]) block(g, [40, top + 10, 40], [x, (top + 10) / 2, z], MAT.steelBlue).name = 'ng post';
  for (const [i, b] of NG.bottoms.entries()) {
    block(g, [x1 - x0 - 80, 61, NG.depth - 80], [(x0 + x1) / 2, b - 40.5, NG.z], MAT.steelDark).name = 'ng shelf';   // 上層層板底面＝下層伺服器頂面＋40
    for (const zr of [-200, -110, 110, 200]) block(g, [x1 - x0 - 130, 10, 30], [(x0 + x1) / 2 + 25, b - 5, NG.z + zr], SOFT.uhmw).name = 'ng support strip';
    for (const s of [-1, 1]) block(g, [x1 - x0 - 130, 50, 10], [(x0 + x1) / 2 + 25, b + 30, NG.z + s * 258], SOFT.uhmw).name = 'ng side guide';
    const sn = boxSensor.create({ w: 30, h: 30, d: 30 }); sn.root.position.set(x1 - 60, b + 20, z1 - 40); g.add(sn.root); tagPart(sn, 'P-00393');
    plate(g, [i ? 'NG 上層' : 'NG 下層'], 200, 50, [x1 + 2, b + h / 2, NG.z], Math.PI / 2);
    block(g, [38, 65, 5], [x1 - 65, b - 12.5, z1 - 22.5], MAT.frame).name = 'ng sensor stay';
    block(g, [38, 5, 15], [x1 - 65, b - 27, z1 - 32.5], MAT.steelBlue).name = 'ng sensor foot';
    plate(g, ['NG-' + (i + 1)], 135, 44, [x0 + 150, b - 40, z1 - 38], 0,
      { bg: '#123950', fg: '#ffffff', w: 384, h: 128, font: 'bold 82px Arial' });
  }
  block(g, [x1 - x0, 20, NG.depth], [(x0 + x1) / 2, top + 10, NG.z], MAT.steelDark).name = 'ng top';
  block(g, [x1 - x0 - 80, 300, 10], [(x0 + x1) / 2, top - 150, z0 + 5], MAT.steelDark).name = 'ng back guard';
  const tower = signalTower.create({ poleH: 160 }); tower.root.position.set(x1 - 60, top + 20, z1 - 60); g.add(tower.root); tagPart(tower, 'P-00084');
  plate(g, ['NG 排料口（2 層）'], 360, 70, [(x0 + x1) / 2, top + 120, z0 + 4], Math.PI);
  return { root: g, tower };
}

// ---------------------------------------------------------------- 換櫃用手動油壓拖板車（客戶現場的，不列 BOM；低車身型，貨叉最低 56 mm，示意）
// 群組原點＝機櫃後緣（+X 端）中心地面：貨叉往 −X 伸到機櫃底下（避開腳輪，Z ±60～200），泵浦座與舵輪在後緣外，把手往 +X 斜上。
// set({ x, jack（0～1：壓把手頂起，把手擺動示意）, visible })
export function createPalletJack(scene, { grip = 1000 } = {}) {
  const g = G(scene, 'pallet jack'); g.userData.noBom = '客戶現場的拖板車';
  const red = new THREE.MeshStandardMaterial({ color: 0xc23a2b, metalness: .3, roughness: .5 });
  const lift = new THREE.Group(); lift.name = 'pallet jack frame'; g.add(lift);
  for (const s of [-1, 1]) {
    block(lift, [1000, 42, 140], [-500 + 40, 35, s * 130], red).name = 'pallet jack fork';                 // Y 14～56、X −960～40
    cylinder(lift, 20, 60, [-910, 34, s * 130], MAT.black, 'z', 14).name = 'pallet jack load roller';
  }
  block(lift, [160, 60, 420], [120, 56, 0], red).name = 'pallet jack fork yoke';
  block(lift, [150, 160, 200], [190, 160, 0], red).name = 'pallet jack pump';
  cylinder(lift, 79, 50, [200, 92, 0], MAT.black, 'z', 20).name = 'pallet jack steer wheel';              // 底緣 Y 13
  // 把手：樞軸在泵浦頂，往 +X 斜上，握把離後緣 grip mm、高約 950
  const pivot = new THREE.Vector3(200, 250, 0), tip = new THREE.Vector3(grip, 950, 0), len = pivot.distanceTo(tip);
  const hg = new THREE.Group(); hg.name = 'pallet jack handle'; hg.position.copy(pivot); lift.add(hg);
  const base = Math.atan2(tip.y - pivot.y, tip.x - pivot.x);
  block(hg, [len - 15, 30, 30], [(len - 15) / 2, 0, 0], red).name = 'pallet jack handle bar';
  block(hg, [30, 30, 420], [len, 0, 0], MAT.black).name = 'pallet jack handle grip';
  function set({ x = 0, jack = 0, visible = true } = {}) {
    g.visible = visible; g.position.x = x;
    hg.rotation.z = base + .5 * Math.sin(jack * Math.PI * 3) * (jack > 0 && jack < 1 ? 1 : 0);   // 壓把手示意（擺 3 次）
  }
  set({ visible: false });
  return { root: g, set, gripY: 950 };
}
