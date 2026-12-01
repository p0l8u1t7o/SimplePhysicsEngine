// 舊機本體（既有設備，全部標 noBom）：機架與台面、後方電控櫃、雙入料＋龍門 CCD、分度台、翻轉站、換爪＆校正區、Pass／NG 出料、
// 既有端蓋手臂檢測模組、三色燈與 HMI。配置在 layout.js；形狀依 10_CAD 圖面示意。不碰 DOM。
import * as THREE from 'three';
import { block, cylinder } from '@core/geom/shapes.js';
import { MAT, std } from '@core/geom/materials.js';
import { linearAxis } from '@core/models/motion.js';
import { beltConveyor } from '@core/models/transport.js';
import { visionCamera, codeReader } from '@core/models/vision.js';
import { signalTower, hmi } from '@core/models/indicators.js';
import { HOLES, WELL_FLOOR, FRAME, TABLE, INPUT, INDEX, INDEX_POS, FLIP, OUT, DOCK, COVER_MODULE, NO_BOM, nestPos } from './layout.js';

const rad = d => d * Math.PI / 180;
const glass = std(0x9fc7e6, .1, 0, { transparent: true, opacity: .1, depthWrite: false });
const group = (scene, name) => { const g = new THREE.Group(); g.name = name; Object.assign(g.userData, { noBom: NO_BOM }); scene.add(g); return g; };

// ---------------------------------------------------------------- 機架、台面、電控櫃、上罩
export function buildFrame(scene) {
  const g = group(scene, 'frame');
  const [x0, x1] = FRAME.x, [z0, z1] = FRAME.z, T = TABLE, P = FRAME.plate, H = FRAME.h;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, W = x1 - x0, D = z1 - z0;
  // 下櫃：四角＋中間立柱、底板、側封板（深色鈑金）
  for (const x of [x0 + 30, 0, x1 - 30]) for (const z of [z0 + 30, z1 - 30]) block(g, [60, T - P - 100, 60], [x, 100 + (T - P - 100) / 2, z], MAT.frame);
  for (const z of [z0 + 30, z1 - 30]) block(g, [W, 60, 60], [cx, 130, z], MAT.frame);
  for (const x of [x0 + 30, x1 - 30]) block(g, [60, 60, D - 120], [x, 130, cz], MAT.frame);
  block(g, [W - 40, 4, 4], [cx, T - P - 30, z1 - 2], MAT.frame);
  for (const s of [-1, 1]) block(g, [W / 2 - 80, T - P - 260, 3], [s * (W / 4 + 10), 160 + (T - P - 260) / 2 + 20, z1 + 2], MAT.cabinet);   // 前門板（下櫃）
  for (const x of [x0 + 30, x1 - 30]) for (const z of [z0 + 30, z1 - 30]) {
    block(g, [80, 60, 80], [x, 70, z], MAT.steelDark); cylinder(g, 40, 40, [x, 20, z], MAT.black, 'y', 20);              // 腳座
  }
  // 台面（鋁板）：本體相機井兩處挖口（站 3、站 4 下方相機往上看）用四塊拼板留空
  const top = new THREE.Group(); top.name = 'table'; g.add(top);
  const holes = HOLES;
  const tz0 = z0, tz1 = z1, yT = T - P / 2;
  // 依挖口切成條帶：z 方向 [z0, 挖口前緣]、[挖口]、[挖口後緣, z1]；中段在挖口之間補板（兩個挖口 z 範圍相同）
  const [, hz0, , hz1] = holes[0];
  if (hz0 - tz0 > 1) block(top, [W, P, hz0 - tz0], [cx, yT, (tz0 + hz0) / 2], MAT.alu);
  block(top, [W, P, tz1 - hz1], [cx, yT, (tz1 + hz1) / 2], MAT.alu);
  const mid = [[x0, holes[0][0]], [holes[0][2], holes[1][0]], [holes[1][2], x1]];
  for (const [a, b] of mid) block(top, [b - a, P, hz1 - hz0], [(a + b) / 2, yT, (hz0 + hz1) / 2], MAT.alu);
  // 相機井底板（下櫃內，相機立柱鎖在這裡）
  for (const [a, b0, c, d] of holes) block(g, [c - a, 12, d - b0], [(a + c) / 2, WELL_FLOOR - 6, (b0 + d) / 2], MAT.steelDark);
  // 後方電控櫃（全高、封閉）
  const [c0, c1] = FRAME.cabinetZ;
  block(g, [W, H - 100, c1 - c0], [cx, 100 + (H - 100) / 2, (c0 + c1) / 2], MAT.cabinet);
  for (const s of [-1, 1]) block(g, [W / 2 - 300, 6, 60], [s * W / 4, H + 3, (c0 + c1) / 2], MAT.steelDark);          // 頂部散熱窗
  // 上框（鋁擠型）＋透明門板＋頂板
  for (const x of [x0 + 20, -400, 400, x1 - 20]) for (const z of [z0 + 20, z1 - 20]) block(g, [40, H - T - 40, 40], [x, T + (H - T - 40) / 2, z], MAT.frame);
  for (const z of [z0 + 20, z1 - 20]) block(g, [W, 40, 40], [cx, H - 40, z], MAT.frame);
  for (const x of [x0 + 20, -400, 400, x1 - 20]) block(g, [40, 40, D - 80], [x, H - 40, cz], MAT.frame);
  block(g, [W, 6, D], [cx, H - 17, cz], glass);                                                                   // 頂板（透明壓克力）
  // 前門（透明，三扇）＋左右側板（入料、出料開口處留空）
  for (const [a, b] of [[x0 + 40, -420], [-380, 380], [420, x1 - 40]]) block(g, [b - a, H - T - 100, 4], [(a + b) / 2, T + (H - T - 60) / 2, z1 - 20], glass);
  // 側板：左側留入料開口（z 120 以前）、右側留出料開口（z −60 以前）
  for (const x of [x0 + 20, x1 - 20]) {
    const len = x < 0 ? 120 - z0 : -60 - z0;
    block(g, [4, H - T - 100, len], [x, T + (H - T - 60) / 2, z0 + len / 2], glass);
    if (x > 0) block(g, [4, H - T - 400, 640], [x, T + 300 + (H - T - 400) / 2, z1 - 340], glass);   // 左側（入料段）整面開口
  }
  return g;
}

// ---------------------------------------------------------------- 雙入料：X1／X2 載具線＋龍門（Y1、Y2 各帶一支 Z 軸與 CCD）＋讀碼器
export function buildInput(scene) {
  const g = group(scene, 'input');
  const I = INPUT, len = I.pick - I.load + 260, cx = (I.load + I.pick) / 2;
  const lanes = I.lanes.map((z, k) => {
    // 機外段的支架（左側伸出 260）
    const ax = linearAxis.create({ length: len, width: 150, height: 60, carL: 160, carH: 30, name: `input-X${k + 1}` });
    ax.root.position.set(cx, I.nestTop - 120, z); g.add(ax.root);
    block(g, [len, 20, 150], [cx, I.nestTop - 130, z], MAT.steelDark);
    if (k === 0) block(g, [120, I.nestTop - 240, 300], [-1360, 100 + (I.nestTop - 240) / 2, (I.lanes[0] + I.lanes[1]) / 2], MAT.frame);
    // 載具：底板＋PU 墊；兩種料共用一個載具，換線時不必換（CCD1 判角後由手臂對正，不靠定位銷）
    const car = new THREE.Group(); car.name = `carrier-${k + 1}`; ax.carriage.add(car);
    // 載具頂面＝治具面 INPUT.nestTop（滑座頂在 root 上方 94）
    block(car, [150, 14, 150], [0, 101, 0], MAT.alu);
    cylinder(car, 46, 12, [0, 114, 0], MAT.pu, 'y', 32);
    return { ax, car };
  });
  // 龍門：前側（操作側）一支立柱＋往後懸臂的橫樑（後側是 Robot-1 的動作範圍，不放立柱）；Y1（−X 面）帶 Z1＋CCD1、Y2（+X 面）帶 Z2＋CCD2
  const [gz0, gz1] = I.gantryZ, gy = I.gantryY;
  block(g, [110, gy - TABLE, 110], [I.gantryX, TABLE + (gy - TABLE) / 2, gz1 + 15], MAT.frame);
  block(g, [90, 90, gz1 - gz0 + 80], [I.gantryX, gy + 45, (gz0 + gz1) / 2], MAT.frame);
  const ys = [-1, 1].map((s, k) => {
    const y = linearAxis.create({ axis: 'z', length: gz1 - gz0 - 60, width: 70, height: 30, carL: 110, carH: 24, name: `gantry-Y${k + 1}` });
    y.root.position.set(I.gantryX + s * 60, gy + 45, (gz0 + gz1) / 2); y.root.rotation.z = -s * Math.PI / 2; g.add(y.root);   // 滑座朝外
    const zc = new THREE.Group(); zc.name = `gantry-Z${k + 1}`; Object.assign(zc.userData, { cableHost: false }); g.add(zc);
    block(zc, [50, 260, 60], [0, 130, 0], MAT.steelBlue);                                     // Z 軸本體（隨 Y 移動）
    const zSlide = new THREE.Group(); zSlide.name = `gantry-Z${k + 1}-slide`; zc.add(zSlide);
    block(zSlide, [30, 220, 40], [0, 40, 0], MAT.alu);
    const cam = visionCamera.create({ name: `ccd-${k + 1}`, bodyW: 44, bodyD: 44, bodyL: 52, lensR: 19, lensL: 50, ringR: k ? 0 : 62, fov: 28 });
    cam.root.position.set(0, -160, 0); zSlide.add(cam.root);                                    // 相機在 Z 軸正下方（INPUT.ccd1／ccd2）
    return { y, zc, zSlide, cam, x: k ? I.ccd2 : I.ccd1 };
  });
  // 讀碼器：龍門前立柱上，斜看經過的載具
  const reader = codeReader.create({ name: 'barcode-reader' });
  reader.root.position.set(I.gantryX, I.nestTop + 300, gz1 - 80); reader.root.rotation.x = rad(30); g.add(reader.root);
  block(g, [20, 20, 70], [I.gantryX, I.nestTop + 300, gz1 - 45], MAT.alu);
  return { group: g, lanes, ys, reader };
}

// ---------------------------------------------------------------- 分度台（分割器 4 工位）：每工位一個本體治具＋一個端蓋治具
export function buildIndex(scene) {
  const g = group(scene, 'index');
  const [cx, cz] = INDEX.c;
  block(g, [360, INDEX.top - TABLE - 40, 360], [cx, TABLE + (INDEX.top - TABLE - 40) / 2, cz], MAT.steelBlue);   // 分割器
  cylinder(g, 70, 20, [cx, INDEX.top - 30, cz], MAT.steelDark, 'y', 32);
  const plate = new THREE.Group(); plate.name = 'index-plate'; plate.position.set(cx, 0, cz); Object.assign(plate.userData, { cableHost: false }); g.add(plate);
  cylinder(plate, INDEX.plateR, 16, [0, INDEX.top - 12, 0], MAT.alu, 'y', 64);
  cylinder(plate, 50, 20, [0, INDEX.top + 6, 0], MAT.steelDark, 'y', 32);
  for (const slot of Object.values(INDEX_POS)) for (const kind of ['body', 'cover']) {
    const p = nestPos(slot, kind, 0);
    const nx = p.x - cx, nz = p.z - cz, h = INDEX.nestTop - INDEX.top;
    if (kind === 'body') {
      cylinder(plate, 50, h, [nx, INDEX.top + h / 2, nz], MAT.ppDark, 'y', 32);                 // 本體治具（墊環，雙向放置都靠外緣）
      for (let j = 0; j < 3; j++) { const a = rad(j * 120); cylinder(plate, 4, 12, [nx + Math.cos(a) * 54, INDEX.nestTop + 4, nz + Math.sin(a) * 54], MAT.steel, 'y', 10); }
    } else {
      block(plate, [96, h, 96], [nx, INDEX.top + h / 2, nz], MAT.ppDark);                      // 端蓋治具
      for (const [sx, sz] of [[-1, -1], [1, 1]]) cylinder(plate, 4, 12, [nx + sx * 40, INDEX.nestTop + 4, nz + sz * 40], MAT.steel, 'y', 10);
    }
  }
  return { group: g, plate };
}

// ---------------------------------------------------------------- 翻轉站：立柱＋懸臂＋X 滑台（切換本體位／端蓋位）＋升降軸＋旋轉缸（軸沿 Z）＋夾持缸
// 樞軸（旋轉軸中心＝夾持點）在世界 (FLIP.base[0] + x, py, B 工位 z)；兩夾指沿 Z 前後夾工件，升降缸與旋轉缸在後方（立柱側），
// U 形框在工件 −X 側；手臂經過的 +X 側與上方都空著
export const FLIP_PAD = 55;           // 夾指墊內面離樞軸（本體夾持帶半徑 50；開 15 mm）
export function buildFlip(scene) {
  const g = group(scene, 'flip');
  const [bx, bz] = FLIP.base, B = nestPos(INDEX_POS.B, 'body', 0), y = FLIP.beamY;
  block(g, [140, y - TABLE, 140], [FLIP.colX, TABLE + (y - TABLE) / 2, bz], MAT.frame);          // 立柱
  block(g, [120, 90, B.z - bz + 70], [FLIP.colX, y + 45, (bz + B.z) / 2], MAT.frame);           // 懸臂（往前伸到 B 工位上方）
  block(g, [360, 24, 90], [bx, y - 12, B.z - 190], MAT.steelDark);                               // X 滑台導軌座（在樞軸後方）
  const carriage = new THREE.Group(); carriage.name = 'flip-carriage'; Object.assign(carriage.userData, { cableHost: false }); g.add(carriage);
  block(carriage, [110, 40, 100], [0, y - 44, B.z - 190], MAT.steelBlue);                        // X 滑座
  const cy0 = FLIP.park + 60;                                                                    // 升降缸下緣（在待命時的旋轉缸上方）
  block(carriage, [60, y - 64 - cy0, 60], [0, (y - 64 + cy0) / 2, B.z - 190], MAT.steelBlue);   // 升降缸本體
  const lift = new THREE.Group(); lift.name = 'flip-lift'; Object.assign(lift.userData, { cableHost: false }); carriage.add(lift);
  // lift 原點＝樞軸；升降桿往上伸進升降缸
  block(lift, [24, 210, 24], [0, 155, -190], MAT.chrome);
  block(lift, [100, 100, 70], [0, 0, -185], MAT.black);                                          // 旋轉缸（軸沿 Z）
  const rotor = new THREE.Group(); rotor.name = 'flip-rotor'; Object.assign(rotor.userData, { cableHost: false }); lift.add(rotor);
  for (const s of [-1, 1]) {
    block(rotor, [46, 36, 40], [0, 0, s * 120], MAT.alu);                                        // 夾指氣缸（前、後）
    block(rotor, [130, 16, 16], [-82, 0, s * 120], MAT.steelBlue);                               // U 形框側臂
  }
  block(rotor, [16, 16, 256], [-148, 0, 0], MAT.steelBlue);                                      // U 形框橫樑
  const fingers = [-1, 1].map(s => {
    const f = new THREE.Group(); f.name = 'flip-finger'; Object.assign(f.userData, { cableHost: false }); rotor.add(f);
    block(f, [14, 8, 42], [0, 0, s * (FLIP_PAD + 5 + 21)], MAT.alu);                              // 指桿（伸進氣缸）
    Object.assign(block(f, [18, 14, 10], [0, 0, s * (FLIP_PAD + 5)], MAT.pu).userData, { contact: true });   // 指墊
    return { f, s };
  });
  // x：滑座相對立柱的 X 位移；py：樞軸高度；rot：翻轉角（°，繞 Z）；open：0 夾、1 開；grip：夾持時夾指內面離樞軸（本體 50、端蓋 52.4）
  function set({ x = 0, py = 1150, rot = 0, open = 1, grip = 50 }) {
    carriage.position.x = bx + x; lift.position.set(0, py, B.z); rotor.rotation.z = rot * Math.PI / 180;
    const d = (grip - FLIP_PAD) * (1 - open) + 15 * open;
    for (const { f, s } of fingers) f.position.z = s * d;
  }
  set({});
  return { group: g, carriage, lift, rotor, set, pivotZ: B.z };
}

// ---------------------------------------------------------------- 換爪＆校正區：爪座（兩格，叉臂托住工具側快換盤，手臂只上下取放）＋校正塊
// 工具掛在爪座時：工具根（快換盤上面）在 (D.x, D.y − 10, 格位 z)，快換盤底面落在叉臂頂面 D.y − 30
export function buildDocks(scene) {
  const out = {};
  for (const [id, D] of Object.entries(DOCK)) {
    const g = group(scene, `dock-${id}`), [za, zb] = D.z, s = D.x < 0 ? -1 : 1, yA = D.y - 36;
    block(g, [50, yA - 6 - TABLE, 50], [D.x + s * 115, TABLE + (yA - 6 - TABLE) / 2, (za + zb) / 2], MAT.frame);   // 立柱
    block(g, [30, 12, zb - za + 140], [D.x + s * 85, yA, (za + zb) / 2], MAT.steelDark);                       // 橫桿
    block(g, [60, 12, 40], [D.x + s * 110, yA, (za + zb) / 2], MAT.steelDark);
    for (const z of [za, zb]) for (const dz of [-55, 55]) block(g, [140, 12, 20], [D.x, yA, z + dz], MAT.steelDark);   // 叉臂
    block(g, [80, 40, 80], [D.x - s * 30, TABLE + 20, zb + 200], MAT.steelBlue);                               // 校正塊（示意）
    out[id] = g;
  }
  return out;
}

// ---------------------------------------------------------------- Pass／NG 出料皮帶
export function buildOutfeed(scene) {
  const g = group(scene, 'outfeed');
  const len = OUT.x[1] - OUT.x[0], cx = (OUT.x[0] + OUT.x[1]) / 2;
  const mk = (lane, name) => {
    const b = beltConveyor.create({ length: len, width: lane.w, top: OUT.top, name, legs: { x: [len / 2 - 160], z: [0], size: [50, OUT.top - 100, 50] } });
    b.root.position.set(cx, 0, lane.z); g.add(b.root);
    block(g, [60, OUT.top - 60 - TABLE, lane.w - 40], [OUT.x[0] + 120, TABLE + (OUT.top - 60 - TABLE) / 2, lane.z], MAT.frame);   // 機內支架
    return b;
  };
  return { group: g, pass: mk(OUT.pass, 'pass-belt'), ng: mk(OUT.ng, 'ng-belt') };
}

// ---------------------------------------------------------------- 既有的端蓋手臂檢測模組（示意）：立柱＋相機（水平）＋偏光環形光
export function buildCoverModules(scene) {
  const out = {};
  for (const [id, M] of Object.entries(COVER_MODULE)) {
    const g = group(scene, `cover-module-${id}`), [x, y, z] = M.cam, s = M.dir[0];
    block(g, [30, y - TABLE + 80, 60], [x - s * 40, TABLE + (y - TABLE + 80) / 2, z], MAT.frame);
    block(g, [36, 62, 84], [x - s * 40, y, z], MAT.alu);
    const cam = visionCamera.create({ name: `cover-cam-${id}`, bodyW: 44, bodyD: 44, bodyL: 34, lensR: 20, lensL: 30, ringR: 55, fov: 26 });
    cam.root.position.set(x + s * 40, y, z); cam.root.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(...M.dir)); g.add(cam.root);
    out[id] = { group: g, cam };
  }
  return out;
}

export function buildIndicators(scene) {
  const g = group(scene, 'indicators');
  const tower = signalTower.create({ poleH: 260 }); tower.root.position.set(FRAME.x[1] - 80, FRAME.h, FRAME.z[0] + 40); g.add(tower.root);
  // HMI：前門右側外面（懸臂座）
  const panel = hmi.create({ display: true }); panel.root.position.set(FRAME.x[1] - 260, 1350, FRAME.z[1] + 70); g.add(panel.root);
  block(g, [40, 1350 - 120, 40], [FRAME.x[1] - 60, (1350 - 120) / 2, FRAME.z[1] + 40], MAT.frame);
  return { group: g, tower, panel };
}
