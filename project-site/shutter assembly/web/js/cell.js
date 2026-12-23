import {robotController,controllerLeads,electricalDevice} from '@core/electrical/electrical-components.js';
// 單站組裝設備（客戶放料規劃 2026-12-09，方案 A 2026-12-10）：機台 1200 × 1000（台面 900 mm）、左右兩列料盤（每列本體／小葉片／大葉片／遮光板／成品各一盤，
// 抽屜各往外 30 mm、成品盤往後 40 mm，每列 50 套）、組裝治具、上視遠心相機、電測治具、電測 NG 盤、離子風嘴、疊片 NG 盒、外罩、三色燈、HMI。
// 座標：x 向右、y 向上、z 朝作業員（前方）；手臂在後方中央（離後緣 450、前緣 550）。單位 mm。
import * as THREE from 'three';
import {controlPanel,entryGland,panelFeed} from '@core/electrical/electrical-cabinet.js';
import { cable, cableTray, support, CABLE } from '@core/electrical/cable-routing.js';
import { block, cylinder, decal, screw } from '@core/geom/shapes.js';
import { MAT, finished } from '@core/geom/materials.js';
import { batchStatic } from '@core/geom/surfaces.js';
import { floor } from '@core/geom/environment.js';
import { signalTower, hmi, estop } from '@core/models/indicators.js';
import { visionCamera } from '@core/models/vision.js';
import { airCylinder, drawerSlide, doorSwitch } from '@core/models/motion.js';
import { ionizer } from '@core/models/equipment.js';
import { tagPart } from '@core/models/parts.js';
import { PART, GOLD_FINGER, createBase, createBlade, createCover, createAssembly, bladeCenter } from './product.js';

export const LAYOUT = {
  table: 900,
  robot: [0, 900, -300],
  nest: { x: 0, z: 100, floor: 925, top: 928 },       // 治具槽底＝本體底面（客戶圖：手臂前方 400）
  upCam: { x: 0, z: 0, focus: 985 },                  // 上視相機焦平面＝移動高度（客戶圖的 CCD：手臂前方 300）
  travel: 985,                                        // 使用中工具尖端的移動高度
  tester: { x: 155, z: 30, floor: 925, top: 928 },    // 電測治具（組裝位右側空位）：治具面＝本體底面
  ngTray: { x: -155, z: 95, cols: 2, rows: 3, px: 26, pz: 26 },   // 電測 NG 盤（組裝位左側，前門可取出）
  ngBin: { x: -150, z: -45, top: 935 },               // 疊片 NG 盒（吹落的葉片）
  thkSensor: { x: 0, z: -52, tilt: 0.56 },            // 料厚感測器：上視相機 −z 側，朝 +z 斜上約 32° 對準吸嘴上的葉片
  ionBar: { x: 585, z: -260, len: 720, y: 1832 },     // 取料區離子風棒：吊在外罩頂框左右側樑下（2026-12-10 客戶指定位置），斜向對準料盤列中心；y 為風棒中心高度
  drawerX: 375, drawer: { w: 270, z0: -620, z1: 130 },
  encl: { x: 600, z0: -750, z1: 250, h: 1900 },
};
const DZ = 30;   // 電盤與後側配線隨機台縮短（原後緣 −780 → −750）往前移
const bc = { small: bladeCenter('small'), large: bladeCenter('large') };
/**
 * 吸塑盤（客戶圖）：格數、格距、列 A 的格點中心 (cx, cz)（列 B 以 x 鏡射）；pocket 為杯孔尺寸、offset 為杯孔中心相對零件原點，
 * jitter 為料在格內的自然偏移上限（mm、rad）。本體／成品格點＝本體中心；葉片格點＝外形中心（零件原點是吸取點）。
 */
export const TRAYS = {
  base:     { name: '本體盤', cols: 10, rows: 5, px: 24, pz: 24, cx: -374.84, cz: -545.2, pocket: [23.3, 23], offset: { x: -2.46, z: 0 }, floor: 909, jitter: [.18, .015] },
  small:    { name: '小葉片盤', cols: 20, rows: 5, px: 12, pz: 24, cx: -372.61, cz: -409.42, pocket: [10.6, 16.6], offset: bc.small, floor: 913.5, jitter: [.35, .03] },
  large:    { name: '大葉片盤', cols: 20, rows: 5, px: 12, pz: 24, cx: -372.25, cz: -274.8, pocket: [11.3, 17.4], offset: bc.large, floor: 913.5, jitter: [.35, .03] },
  cover:    { name: '遮光板盤', cols: 10, rows: 5, px: 24, pz: 24, cx: -374.85, cz: -140.2, pocket: [19.4, 19.4], offset: { x: 0, z: 0 }, floor: 912, jitter: [.35, .03] },
  finished: { name: '成品盤', cols: 10, rows: 5, px: 24, pz: 24, cx: -374.84, cz: 19.8, pocket: [23.3, 23], offset: { x: -2.46, z: 0 }, floor: 909, jitter: [.18, .015] },
};
export const TRAY_SIZE = [250, 125];
export const TRAY_TOP = 915;
/** 治具中本體的定位（夾緊後靠 −x／−z 基準邊）；推塊接觸面 */
export const NEST_SEAT = { x: LAYOUT.nest.x - 0.15, y: LAYOUT.nest.floor + PART.base.h, z: LAYOUT.nest.z - 0.15 };
const NEST_PUSH = { x: PART.base.w / 2 - 0.15, z: PART.base.d / 2 - 0.15 };
/** 電測治具上本體的位置（頂面中心） */
export const TESTER_SEAT = { x: LAYOUT.tester.x, y: LAYOUT.tester.floor + PART.base.h, z: LAYOUT.tester.z };
/** 零件在格內的頂面高度（本體與遮光板的原點在頂面） */
const PART_TOP = { base: 909 + PART.base.h, finished: 909 + PART.base.h, cover: 912 + 1.45, small: 913.5 + PART.blade.t, large: 913.5 + PART.blade.t };
/** 第 i 格的零件原點（世界座標，y＝零件頂面） */
export function pocket(kind, i, drawer = 'A') {
  const T = TRAYS[kind], c = i % T.cols, r = Math.floor(i / T.cols), s = drawer === 'A' ? 1 : -1;
  return new THREE.Vector3(s * T.cx + (c - (T.cols - 1) / 2) * T.px - T.offset.x, PART_TOP[kind], T.cz + (r - (T.rows - 1) / 2) * T.pz - T.offset.z);
}
export const pocketCount = kind => TRAYS[kind].cols * TRAYS[kind].rows;
/**
 * 盤內使用規則：2026-12-10 客戶採用方案 A（兩列抽屜各往外 30 mm、成品盤往後 40 mm），每盤全部使用、每列 50 套。
 * 保留 SKIP_INNER（靠手臂側的內側欄留空，方案 B 用）以便比較；tools/verify.mjs 對使用中的格逐格做保守判定
 * （J1／J2 離極限 ≥ 10°、料格 ±10 mm 誤差）。
 */
export const SKIP_INNER = { base: 0, small: 0, large: 0, cover: 0, finished: 0 };
export const SETS_PER_DRAWER = 50;
/** 第 i 格從手臂側數來是第幾欄（1＝最內側；列 A 在 −x，欄號大的靠內） */
export const innerColumn = (kind, i, drawer = 'A') => { const c = i % TRAYS[kind].cols; return drawer === 'A' ? TRAYS[kind].cols - c : c + 1; };
export const pocketUsed = (kind, i, drawer = 'A') => innerColumn(kind, i, drawer) > SKIP_INNER[kind];
/** 使用中的第 n 格（0 起，照格號順序）的格號；usedOrder 為反查（不使用的格回傳 −1） */
export function usedIndex(kind, n, drawer = 'A') {
  for (let i = 0, m = 0; i < pocketCount(kind); i++) if (pocketUsed(kind, i, drawer) && m++ === n) return i;
  throw new Error(`${kind} 使用中的格只有 ${usedCount(kind)} 格（要第 ${n + 1} 格）`);
}
export function usedOrder(kind, i, drawer = 'A') {
  if (!pocketUsed(kind, i, drawer)) return -1;
  let m = 0; for (let j = 0; j < i; j++) if (pocketUsed(kind, j, drawer)) m++; return m;
}
export const usedCount = kind => Array.from({ length: pocketCount(kind) }, (_, i) => i).filter(i => pocketUsed(kind, i)).length;
/** 電測 NG 盤第 i 格的本體中心 */
export function ngPocket(i) {
  const N = LAYOUT.ngTray, c = i % N.cols, r = Math.floor(i / N.cols);
  return new THREE.Vector3(N.x + (c - (N.cols - 1) / 2) * N.px, 909 + PART.base.h, N.z + (r - (N.rows - 1) / 2) * N.pz);
}
/** 離子風棒噴口朝料盤列中心的傾角（rad，離垂直；列 A 在 −x） */
export function ionTilt() { const I = LAYOUT.ionBar; return Math.atan2(I.x - LAYOUT.drawerX, I.y - TRAY_TOP); }
/**
 * 離子風棒有效範圍估算（幾何）：噴口吹出的離子氣流以半角 spread 擴散（棒型離子風的常見設計值 25～30°，取 25° 保守），
 * 料盤面上的涵蓋寬度＝2 × 距離 × tan(spread)；長度方向＝風棒長＋兩端各擴散 距離 × tan(spread)。
 * 回傳料盤面上的涵蓋矩形（x0～x1、z0～z1，列 A）、到料盤面的距離，以及料盤列是否全部在內。
 */
export function ionCoverage(spreadDeg = 25) {
  const I = LAYOUT.ionBar, t = Math.tan(spreadDeg * Math.PI / 180), dist = Math.hypot(I.x - LAYOUT.drawerX, I.y - TRAY_TOP);
  const cx = -LAYOUT.drawerX, half = dist * t / Math.cos(ionTilt());
  const box = { x0: cx - half, x1: cx + half, z0: I.z - I.len / 2 - dist * t, z1: I.z + I.len / 2 + dist * t };
  const trays = Object.values(TRAYS).map(T => ({ x0: T.cx - TRAY_SIZE[0] / 2, x1: T.cx + TRAY_SIZE[0] / 2, z0: T.cz - TRAY_SIZE[1] / 2, z1: T.cz + TRAY_SIZE[1] / 2 }));
  const covered = trays.every(r => r.x0 >= box.x0 && r.x1 <= box.x1 && r.z0 >= box.z0 && r.z1 <= box.z1);
  return { dist: +dist.toFixed(0), tiltDeg: +(ionTilt() * 180 / Math.PI).toFixed(1), spreadDeg, box, covered };
}
/** 決定性的擺放偏移（料在格內的自然偏差），顯示用；本循環用到的格子另由 sequence 指定 */
function jitter(i, k) { const h = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return (h - Math.floor(h)) * 2 - 1; }

// 鋁擠型框架、拉絲鋁件（治具座、抽屜）與台面板用 core 共用材質；台面板取較深的 MAT.steel，維持與吸塑盤的對比
const matFrame = MAT.frame, matAlu = finished(MAT.alu, 'metal'), matPlate = finished(MAT.steel, 'metal');
const matESDmat = new THREE.MeshStandardMaterial({ color: 0x2d6b56, roughness: 0.9 });
const matNest = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.35, metalness: 0.55 });
const matPOM = new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.6 });
const matTray = new THREE.MeshPhysicalMaterial({ color: 0xcfe6f2, roughness: 0.15, transmission: 0.2, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
const matTrayEdge = new THREE.MeshStandardMaterial({ color: 0x9fc4d6, roughness: 0.3, transparent: true, opacity: 0.55 });
const matNgEdge = new THREE.MeshStandardMaterial({ color: 0xc8463c, roughness: 0.4, transparent: true, opacity: 0.7 });
const matPC = new THREE.MeshPhysicalMaterial({ color: 0xcfe3ff, roughness: 0.1, transmission: 0.3, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, userData: { sceneLight: { color: 0x9aa6ae, opacity: .13 } } });   // sceneLight：淺色主題的顏色，只影響網頁
const matGold = new THREE.MeshStandardMaterial({ color: 0xd4a84a, roughness: 0.25, metalness: 0.9 });

/**
 * @param k 本循環使用的本體格號（0 起算）；ng 示意疊片時大葉片多用一格；eng 示意前一顆電測 NG
 */
export function createCell(scene, { k = 9, ng = false, eng = false } = {}) {
  const g = new THREE.Group(); g.name = 'cell'; scene.add(g);
  const { table: top } = LAYOUT, keepout = [], trayBoxes = [], traySolids = [];
  const ko = (m, name) => { m.name = name; keepout.push(m); return m; };

  floor(g, { size: [9000, 6000], cell: 200 });       // 9 × 6 m 深色地坪＋200 mm 格線（core 共用）
  for (const z of [1000, -1000]) block(g, [3600, 1, 40], [0, 1, z], MAT.yellow).userData.sceneLight = { color: 0x9a6b00 };   // sceneLight：淺色主題換深一點

  // ---- 機台：底櫃（RC8A／PLC／視覺 IPC／電測電源）＋ 20 mm 台面 ----
  const { x: ex, z0, z1, h } = LAYOUT.encl;
  g.userData.electricalEnclosure={min:[-ex+4,4,z0+4],max:[ex-4,top-20,z1-4]};
  // Cabinet is a shell: leave physical volume for the camera and controller.
  for(const x of [-ex+2,ex-2])block(g,[4,top-20,z1-z0],[x,(top-20)/2,(z0+z1)/2],MAT.cabinet).userData.electricalCover=true;
  for(const z of [z0+2,z1-2]){const wall=block(g,[2*ex-8,top-20,4],[0,(top-20)/2,z],MAT.cabinet);if(z>0)wall.userData.electricalCover=true;}
  block(g,[2*ex,4,z1-z0],[0,2,(z0+z1)/2],MAT.cabinet);
  const SERVICE_PORTS = [[0,-650+DZ,16],[135,-208,10],[110,210,12],[175,120,8]];
  const portPlate=(w,d,y,h,cx,cz,r,mat)=>{
    const s=new THREE.Shape();s.moveTo(-w/2,-d/2);s.lineTo(w/2,-d/2);s.lineTo(w/2,d/2);s.lineTo(-w/2,d/2);s.closePath();
    const hole=new THREE.Path();hole.absarc(LAYOUT.upCam.x-cx,-(LAYOUT.upCam.z-cz),r,0,Math.PI*2,true);s.holes.push(hole);
    const servicePorts=SERVICE_PORTS.filter(([x,z,r])=>Math.abs(x-cx)+r<w/2&&Math.abs(z-cz)+r<d/2);
    for(const [x,z,r] of servicePorts){const service=new THREE.Path();service.absarc(x-cx,cz-z,r,0,Math.PI*2,true);s.holes.push(service);}
    const geo=new THREE.ExtrudeGeometry(s,{depth:h,bevelEnabled:false,curveSegments:32});geo.rotateX(-Math.PI/2);
    const m=new THREE.Mesh(geo,mat);m.position.set(cx,y,cz);m.castShadow=m.receiveShadow=true;
    m.userData.serviceBores=[[LAYOUT.upCam.x-cx,LAYOUT.upCam.z-cz,r]];
    m.userData.serviceBores.push(...servicePorts.map(([x,z,r])=>[x-cx,z-cz,r]));m.userData.entryPlate=true;
    g.add(m);return m;
  };
  portPlate(2*ex,z1-z0,top-20,20,0,(z0+z1)/2,21,matPlate).name='table-optical-port';
  const doorDetails=new THREE.Group();doorDetails.userData.electricalCover=true;g.add(doorDetails);
  const DOORS = [-435, -145, 145, 435];
  for (const x of DOORS) block(doorDetails, [280, 640, 2], [x, 400, z1 + 1], MAT.cabinet);
  for (const x of DOORS) {
    // Cabinet seams, flush latches and ventilation below the moving workspace.
    // 縫條前緣離門板 1 mm（< 0.6 mm 會與門板面深度互搶而閃爍）
    for(const side of [-1,1]) block(doorDetails,[1.5,640,1],[x+side*140,400,z1+2.5],MAT.black);
    block(doorDetails,[9,64,8],[x+110,455,z1+6],MAT.black);
    for(let i=0;i<7;i++) block(doorDetails,[95,3,.7],[x,180+i*12,z1+2.3],MAT.black);
  }
  decal(doorDetails,520,80,[0,700,z1+3.7],[0,0,0],['RC8A 手臂控制器 · KV-X PLC · 視覺 IPC · 電測電源','SIMULATION'],{bg:'#102635',color:'#65d7b8'});
  // 中央 ESD 墊（組裝治具與上視相機區，客戶圖 200 × 300）
  // 墊面仍在 top+1.2；底面埋入台面 0.8 mm，避免與立在台面上的零件底面重合（閃爍）
  portPlate(200,300,top-0.8,2.0,0,50,31,matESDmat).name='esd-optical-port';

  // ---- 組裝治具：精密槽（−x／−z 為基準邊）、側推夾緊、金手指座避讓槽、夾指避讓槽、真空 ----
  const N = LAYOUT.nest, nest = new THREE.Group(); nest.name = 'nest'; nest.position.set(N.x, 0, N.z); g.add(nest);
  ko(block(nest, [110, N.floor - top - 1.2, 90], [0, (N.floor + top + 1.2) / 2, 0], matAlu), '治具座');
  for(const x of [-43,43]) for(const z of [-32,32]) ko(screw(nest,[x,N.floor+.25,z],2.2),'治具固定螺絲');
  const bw = PART.base.w + 0.3, bd = PART.base.d + 0.3, wallH = N.top - N.floor, wy = (N.floor + N.top) / 2, W = 12;
  // 槽壁（x 範圍、z 範圍）：−x 側留金手指座避讓槽（z −8～9.5）、+x 側留推塊孔、±z 側中央留夾指避讓槽
  const X0 = -bw / 2, X1 = bw / 2, Z0 = -bd / 2, Z1 = bd / 2;
  const wall = (parent, x0, x1, z0w, z1w, name, y0 = N.floor, y1 = N.top) => ko(block(parent, [x1 - x0, y1 - y0, z1w - z0w], [(x0 + x1) / 2, (y0 + y1) / 2, (z0w + z1w) / 2], matNest), name);
  wall(nest, X0 - W, X0, Z0 - W, -8, '治具基準壁 −x'); wall(nest, X0 - W, X0, 9.5, Z1 + W, '治具基準壁 −x');
  wall(nest, X1, X1 + W, Z0 - W, -6.5, '治具壁 +x'); wall(nest, X1, X1 + W, 0.5, Z1 + W, '治具壁 +x');
  wall(nest, X0, -4, Z0 - W, Z0, '治具基準壁 −z'); wall(nest, 4, X1, Z0 - W, Z0, '治具基準壁 −z');
  wall(nest, X0, -4, Z1, Z1 + W, '治具壁 +z'); wall(nest, 7.5, X1, Z1, Z1 + W, '治具壁 +z');
  void wallH; void wy;
  decal(nest, 40, 9, [0, (N.floor + top) / 2, 45.7], [0, 0, 0], 'NEST-01 · 快門治具', { color: '#2c5f86', center: true });
  // 側推夾緊：+x、+z 兩支微型氣缸＋POM 推塊，把本體推靠 −x／−z 基準邊
  const clampX = new THREE.Group(), clampZ = new THREE.Group(); nest.add(clampX, clampZ);
  // 氣缸底面埋入治具座 0.5 mm：與推塊底面錯開 0.8 mm，避免重合面閃爍
  // 微型氣缸本體用 core 共用模型（core 1.10.0；只畫本體，推塊是加工件留在站內）
  const cylX = airCylinder.create({ w: 16, h: 6, d: 10, rod: false, bodyMaterial: MAT.steelBlue });
  cylX.root.position.set(X1 + W + 8, N.floor + 2.5, -3); nest.add(cylX.root); ko(cylX.body, '夾緊氣缸 X');
  const cylZ = airCylinder.create({ w: 10, h: 6, d: 16, rod: false, bodyMaterial: MAT.steelBlue });
  cylZ.root.position.set(4.5, N.floor + 2.5, Z1 + W + 8); nest.add(cylZ.root); ko(cylZ.body, '夾緊氣缸 Z');
  // 推塊頂面須低於遮光板 +x 側卡勾放到底時的底端（本體高 3.70 時卡勾底約在治具槽底上 2.45 mm，推塊高 1.8）
  ko(block(clampX, [6 + W, 1.8, 5.4], [NEST_PUSH.x + (6 + W) / 2, N.floor + 1.2, -3], matPOM),'推塊 X');
  ko(block(clampZ, [5.4, 1.8, 6 + W], [4.5, N.floor + 1.2, NEST_PUSH.z + (6 + W) / 2], matPOM),'推塊 Z');
  const vacLed = cylinder(nest, 1.5, 1.2, [-40, N.top + 0.6, -30], new THREE.MeshStandardMaterial({ color: 0x1b4f3d, emissive: 0x32d49b, emissiveIntensity: 0 }));
  decal(nest, 18, 6, [-40, N.top + 0.02, -24], [-Math.PI / 2, 0, 0], 'VAC', { color: '#9fd8ff', center: true });

  // ---- 電測治具（PIN 治具）：本體槽＋座底兩支彈簧針頂住金手指供電＋橫移壓爪＋透過型光纖（下投光、上受光）量光量 ----
  // SU-1046 不含電源線（2026-12-10 客戶確認，取代原本的治具內整線機構）：本體 −x 側的金手指座底有兩片金手指（GOLD_FINGER），
  // 放入治具時落在兩支彈簧針上；橫移壓爪蓋上金手指座頂面，確保接觸力（彈簧針行程與接觸力待選型）。
  // 治具座分左右兩塊，中間留光路槽，投光頭在槽內朝上；受光頭裝在 +x 側的橫移氣缸上，放料時退開、測試時移到光圈正上方。
  const TT = LAYOUT.tester, tester = new THREE.Group(); tester.name = 'tester'; tester.position.set(TT.x, 0, TT.z); g.add(tester);
  const F = TT.floor, GF = GOLD_FINGER, SX0 = -34;
  const seatBlock = (x0, x1, z0b, z1b, y0, y1, name = '電測治具座', mat = matAlu) => ko(block(tester, [x1 - x0, y1 - y0, z1b - z0b], [(x0 + x1) / 2, (y0 + y1) / 2, (z0b + z1b) / 2], mat), name);
  // 彈簧針座窗口（金手指正下方）：x PW0～PW1、z PZ0～PZ1，窗口內是 PIN 座，針由 PIN 座頂面伸出
  const PW0 = GF.x - 1.75, PW1 = GF.x + 1.75, PZ0 = GF.z[0] - 1.35, PZ1 = GF.z[1] + 1.35;
  seatBlock(5, 45, -55, 55, top, F);                                  // +x 座
  seatBlock(SX0, -5, -55, PZ0, top, F); seatBlock(SX0, -5, PZ1, 55, top, F);   // −x 座（窗口兩側）
  seatBlock(SX0, PW0, PZ0, PZ1, top, F); seatBlock(PW1, -5, PZ0, PZ1, top, F);
  seatBlock(PW0, PW1, PZ0, PZ1, top, F - .5, 'PIN 座', matPOM);
  for (const x of [-28, 38]) for (const z of [-46, 46]) ko(screw(tester, [x, F + .25, z], 2.2), '電測治具固定螺絲');
  // 彈簧針：套筒（PIN 座內）＋針頭，針頭頂端離金手指底面 0.01（實機為彈簧預壓接觸，示意）
  const pinTip = F + PART.base.h + GF.y - .01;
  for (const z of GF.z) {
    cylinder(tester, .45, .4, [GF.x, F - .32, z], matGold, 'y', 12).name = '彈簧針套筒';   // 套筒底埋進 PIN 座 0.02、針頭根部埋進套筒，不留重合面
    const tip = cylinder(tester, .22, pinTip - (F - .2), [GF.x, (pinTip + F - .2) / 2, z], matGold, 'y', 10); tip.name = '彈簧針';
  }
  // 本體槽：+x 壁、±z 壁（中央留夾指避讓）；−x 側是金手指座，不設壁
  wall(tester, X1, X1 + 6, Z0 - 6, Z1 + 6, '電測槽壁 +x', F, TT.top);
  wall(tester, X0, -4, Z0 - 6, Z0, '電測槽壁 −z', F, TT.top); wall(tester, 4, X1, Z0 - 6, Z0, '電測槽壁 −z', F, TT.top);
  wall(tester, X0, -4, Z1, Z1 + 6, '電測槽壁 +z', F, TT.top); wall(tester, 4, X1, Z1, Z1 + 6, '電測槽壁 +z', F, TT.top);
  // 壓爪：橫移氣缸（−x 側）帶壓臂，伸出時壓爪蓋在金手指座頂面（斜面導入，避開遮光板卡勾 z 4.1～6.3）；
  // press 0 時往 −x 退 PRESS_BACK，讓本體由上方放入時金手指座不會碰到壓爪
  const PRESS_BACK = 3.2, holdTop = F + PART.base.h - 1.48, hold = new THREE.Group(); hold.name = 'pin-hold'; tester.add(hold);
  ko(block(hold, [1.1, 1.5, 2.7], [GF.x - .2, holdTop + .76, 2.65], matPOM), '壓制塊');   // 壓下時離金手指座頂面 0.01（實機為接觸壓緊，示意）
  ko(block(hold, [11.7, 1.5, 2.7], [GF.x - .65 - 5.85, holdTop + .76, 2.65], matAlu), '壓臂');   // 壓臂伸入壓制塊 0.1（同一組件，不留重合面）
  const cylH = airCylinder.create({ w: 10, h: 6, d: 12, rod: false, bodyMaterial: MAT.steelBlue });
  cylH.root.position.set(GF.x - .65 - 11.7 - PRESS_BACK - .3 - 5, F + 2.5, 2.65); tester.add(cylH.root); ko(cylH.body, '壓制氣缸');
  // 投光頭（光纖，槽內朝上）
  const emitter = cylinder(tester, 3, 12, [0, top + 9, 0], MAT.black, 'y', 16); emitter.name = '光纖投光頭';
  const emitLens = cylinder(tester, 2.2, .4, [0, top + 15.2, 0], new THREE.MeshStandardMaterial({ color: 0x3b1010, emissive: 0xff3a2a, emissiveIntensity: 0 }), 'y', 16);
  // 受光頭：橫移氣缸（本體在 +x 側）帶著支架，伸出時受光頭在光圈正上方 2.5 mm
  const cylR = airCylinder.create({ w: 30, h: 6, d: 10, rod: false, bodyMaterial: MAT.steelBlue });
  cylR.root.position.set(45, TT.floor + 2.5, 0); tester.add(cylR.root); ko(cylR.body, '受光頭橫移氣缸');
  const recv = new THREE.Group(); recv.name = 'receiver'; tester.add(recv);
  const headY = TT.floor + PART.base.h + PART.cover.t + 2.5;
  ko(block(recv, [8, 5, 8], [0, headY + 2.5, 0], MAT.black), '光纖受光頭');
  const recvLens = cylinder(recv, 2.2, .3, [0, headY - .15, 0], new THREE.MeshStandardMaterial({ color: 0x102030, emissive: 0x4ad0ff, emissiveIntensity: 0 }), 'y', 16);
  ko(block(recv, [31.5, 2.5, 6], [19.25, headY + 3.75, 0], matAlu), '受光頭支架');
  ko(block(recv, [5, headY + 2.5 - (TT.floor + 5.6), 6], [36.5, (headY + 2.5 + TT.floor + 5.6) / 2, 0], matAlu), '受光頭支架');
  // 光纖放大器與判定燈（治具前緣）
  const amp = block(tester, [26, 10, 9], [-20, TT.floor + 5, 50], MAT.cabinet); amp.name = '光纖放大器';
  const testLed = cylinder(tester, 2, 1, [-20, TT.floor + 10.5, 50], new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x3dd68c, emissiveIntensity: 0 }), 'y', 16);
  decal(tester, 36, 8, [15, TT.floor + .7, 47], [-Math.PI / 2, 0, 0], 'E-TEST', { color: '#9fd8ff', center: true });

  // ---- 上視遠心相機（台面下，經玻璃窗朝上）＋同軸環形光 ----
  // 相機、遠心鏡筒、環形光（含外殼）、保護玻璃、閃光與虛擬相機用 core 共用模型（core 1.10.0，參數照 core/migrations/1.10.0-vision.md）。
  // root 放在台面高度，各件的 at 是離台面的高度（朝上為正）：環形光外殼 0～12、鏡筒 −115～−25、機身中心 −140（Y 向 44、Z 向 50）。
  // 遠心鏡頭：正交投影，視野 24 × 20 mm（2448 × 2048、約 9.8 µm/px）；畫面上方＝−z（虛擬相機原本沒有名稱，所以 name: ''）
  const U = LAYOUT.upCam;
  const upc = visionCamera.create({
    name: 'up-camera', axis: '+y',
    body: { size: [44, 50], length: 44, at: -140 },
    lens: { r: 20, bore: 16, length: 90, at: -70, shadow: false, name: 'telecentric-barrel' },
    ring: { r: 24, tube: 2, at: 12.2, segments: [8, 40], on: 1.6, housing: { r: 30, bore: 18, length: 12, at: 6, shadow: false, name: '上視環形光' } },
    glass: { r: 18, length: 1, at: 12.3, material: MAT.glass },
    spot: { type: 'point', distance: 120, decay: 1.5, at: 30, power: 40 },
    view: { type: 'orthographic', size: [24, 20], near: 1, far: 400, at: 13, up: [0, 0, -1], name: '' },
  });
  const uc = upc.root; uc.position.set(U.x, top, U.z); g.add(uc);
  ko(upc.ringHousing, '上視環形光'); const upCam = upc.camera;
  // 相機托架、UP-CAM 貼紙是站內的加工件與標示
  for(const side of [-1,1]){
    support(g,'UPCAM / camera cradle',[U.x+side*22,top-140,U.z],[U.x+side*50,top-140,U.z],4);
    support(g,'UPCAM / cradle hanger',[U.x+side*50,top-140,U.z],[U.x+side*50,top-20,U.z],4);
  }
  decal(g, 60, 12, [U.x + 48, top + 1.9, U.z], [-Math.PI / 2, 0, 0], 'UP-CAM', { color: '#9fd8ff', center: true });
  // 離子風嘴：對準相機上方的吸嘴，消除葉片靜電（core 共用模型，預設值就是本站的尺寸；root 名稱 ionizer）
  const ion = ionizer.create(); ion.root.position.set(U.x - 75, top, U.z); g.add(ion.root);
  ko(ion.body, '離子風嘴'); ko(ion.nozzle, '離子風嘴噴頭');
  // 料厚位移感測器（P-00281，雷射位移計）：上視相機 −z 側，斜向（約 32°）量吸嘴上葉片的下表面，
  // 單片 0.06、雙片 0.12 mm；補上視 2D 剪影抓不到的「完全重疊」雙片。core 沒有點位移感測器模型，站內暫代（已登記 core/REQUESTS.md）
  const TS = LAYOUT.thkSensor, thk = new THREE.Group(); thk.name = 'thickness-sensor'; thk.position.set(TS.x, top, TS.z); g.add(thk);
  tagPart(thk, 'P-00281');
  ko(block(thk, [30, 6, 26], [0, 3, 0], matAlu), '測厚感測器座');
  const head = new THREE.Group(); head.position.set(0, 6, 0); head.rotation.x = TS.tilt; thk.add(head);
  ko(block(head, [24, 30, 20], [0, 15, 0], MAT.cabinet), '測厚感測器');
  cylinder(head, 3.2, 0.6, [0, 31.4, 4], new THREE.MeshStandardMaterial({ color: 0x5a1010, emissive: 0xff2a2a, emissiveIntensity: 0.35, roughness: 0.3 }), 'y', 16);
  cylinder(head, 2.6, 0.6, [0, 31.4, -4], MAT.black, 'y', 16);
  decal(head, 18, 6, [0, 16, 10.8], [0, 0, 0], 'THK', { color: '#2c5f86', center: true });

  // ---- 取料區離子風棒（P-00323，新元件待報價）：吊在外罩頂框左右側樑下，斜向下吹向料盤列（2026-12-10 客戶指定位置） ----
  // 風棒長 720 mm 涵蓋整列 5 盤（z −600～+82）；風棒中心離料盤面約 920 mm，噴口朝料盤列中心（x ±375）傾斜約 13°。
  // 有效範圍估算見 ionCoverage()；衰減時間（1000 → 100 V）依選定型號的型錄曲線確認。core 沒有離子風棒模型，站內暫代（已登記 core/REQUESTS.md）
  for (const [name, s] of [['A', 1], ['B', -1]]) {
    const I = LAYOUT.ionBar, bar = new THREE.Group(); bar.name = 'ion-bar-' + name; bar.position.set(-s * I.x, I.y, I.z); g.add(bar);
    tagPart(bar, 'P-00323');
    // 吊架：由風棒頂面往上伸進頂框側樑 2 mm（側樑底面 h − 40）
    const railBottom = h - 40 - I.y;
    for (const z of [-I.len / 2 + 60, I.len / 2 - 60]) ko(block(bar, [12, railBottom - 9, 30], [0, 9 + (railBottom - 9) / 2 + 1, z], matFrame), `離子風棒吊架 ${name}`);
    const head = new THREE.Group(); head.rotation.z = s * ionTilt(); bar.add(head);   // 噴口朝料盤列中心
    ko(block(head, [16, 22, I.len], [0, 0, 0], MAT.cabinet), `離子風棒 ${name}`);
    for (let i = 0; i < 15; i++) cylinder(head, 1.2, 3, [0, -12, -I.len / 2 + 20 + i * (I.len - 40) / 14], MAT.black, 'y', 8);
  }
  // ---- 疊片 NG 盒 ----
  const B = LAYOUT.ngBin, bin = new THREE.Group(); bin.name = 'ng-bin'; bin.position.set(B.x, top, B.z); g.add(bin);
  const matRed = new THREE.MeshStandardMaterial({ color: 0xb8322a, roughness: 0.6 });
  for (const [s, p] of [[[54, B.top - top, 3], [0, (B.top - top) / 2, -18]], [[54, B.top - top, 3], [0, (B.top - top) / 2, 18]], [[3, B.top - top, 36], [-26, (B.top - top) / 2, 0]], [[3, B.top - top, 36], [26, (B.top - top) / 2, 0]]]) ko(block(bin, s, p, matRed), 'NG 盒');
  block(bin, [54, 2, 36], [0, 1, 0], matRed);
  decal(bin, 24, 10, [0, (B.top - top) / 2, 20.2], [0, 0, 0], 'NG', { color: '#fff', center: true, bold: true });

  // ---- 吸塑盤（杯孔開口）：料盤列與電測 NG 盤共用 ----
  function trayCups(parent, content, label, centers, [pw, pd], off, floorY, edge, boxName) {
    const xs = centers.map(p => p.x + off.x), zs = centers.map(p => p.z + off.z);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const sw = Math.max(...xs) - Math.min(...xs) + pw + 6, sd = Math.max(...zs) - Math.min(...zs) + pd + 6;
    const sheet = new THREE.Shape(); sheet.moveTo(-sw / 2, -sd / 2); sheet.lineTo(sw / 2, -sd / 2); sheet.lineTo(sw / 2, sd / 2); sheet.lineTo(-sw / 2, sd / 2); sheet.closePath();
    for (const p of centers) {
      const hx = p.x + off.x - cx, hz = -(p.z + off.z - cz), hole = new THREE.Path();
      hole.moveTo(hx - pw / 2, hz - pd / 2); hole.lineTo(hx + pw / 2, hz - pd / 2); hole.lineTo(hx + pw / 2, hz + pd / 2); hole.lineTo(hx - pw / 2, hz + pd / 2); hole.closePath(); sheet.holes.push(hole);
    }
    const sg = new THREE.ExtrudeGeometry(sheet, { depth: 0.6, bevelEnabled: false }); sg.rotateX(-Math.PI / 2); sg.translate(cx, TRAY_TOP - 0.6, cz);
    const sheetMesh = new THREE.Mesh(sg, matTray); sheetMesh.name = 'tray-sheet'; parent.add(sheetMesh);   // 頂面片材（格孔是開口）
    for (const [bw2, bd2, ox, oz] of [[sw, 2, 0, -sd / 2], [sw, 2, 0, sd / 2], [2, sd, -sw / 2, 0], [2, sd, sw / 2, 0]]) block(parent, [bw2, TRAY_TOP - 905, bd2], [cx + ox, (TRAY_TOP + 905) / 2, cz + oz], edge);
    const box = new THREE.Box3(new THREE.Vector3(cx - sw / 2, 905, cz - sd / 2), new THREE.Vector3(cx + sw / 2, TRAY_TOP, cz + sd / 2)); box.name = boxName; trayBoxes.push(box);
    decal(parent, 60, 9, [cx, TRAY_TOP + 0.7, cz + sd / 2 - 5], [-Math.PI / 2, 0, 0], label, { color: '#274b60', center: true });
    centers.forEach((p, i) => {
      const cupX = p.x + off.x, cupZ = p.z + off.z, ch = TRAY_TOP - floorY, yc = (TRAY_TOP + floorY) / 2;
      for (const [w, hh, d, x, y, z] of [[pw, 0.3, pd, cupX, floorY - 0.15, cupZ], [pw, ch, 0.3, cupX, yc, cupZ - pd / 2], [pw, ch, 0.3, cupX, yc, cupZ + pd / 2], [0.3, ch, pd, cupX - pw / 2, yc, cupZ], [0.3, ch, pd, cupX + pw / 2, yc, cupZ]]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), matTray); m.position.set(x, y, z); content.add(m);
        m.updateMatrixWorld(true);traySolids.push({name:`${boxName}/${i}`,box:new THREE.Box3().setFromObject(m)});
      }
    });
  }

  // ---- 兩列料盤（客戶圖：每列 5 盤）：裝在全伸縮滑軌的抽屜上，往前拉出換盤 ----
  const statusLamps = {};
  for (const [name, s] of [['A', 1], ['B', -1]]) {
    const dg = new THREE.Group(); dg.name = 'drawer-' + name; g.add(dg);
    const X = -s * LAYOUT.drawerX, { w, z0: dz0, z1: dz1 } = LAYOUT.drawer, len = dz1 - dz0;
    block(dg, [w, 5, len], [X, top + 2.5, (dz0 + dz1) / 2], matAlu);
    // 側壁與後壁低於料盤面 3 mm：客戶的料盤擺到抽屜邊，T1 背景板與 T2 吸墊取邊列時會掃過壁頂
    const wallH = TRAY_TOP - 3 - top;
    for (const side of [-1, 1]) ko(block(dg, [6, wallH, len], [X + side * (w / 2 - 3), top + wallH / 2, (dz0 + dz1) / 2], matAlu), `抽屜 ${name} 側壁`);
    // 滑軌一對（core 共用模型，只畫外軌；頂面高出台面 1 mm：原本與台面同高而閃爍）
    const rails = drawerSlide.create({ length: len + 40, span: w + 16, inner: false });
    rails.root.position.set(X, top - 6, (dz0 + dz1) / 2 - 20); dg.add(rails.root);
    ko(block(dg, [w, wallH, 6], [X, top + wallH / 2, dz0 + 3], matAlu), `抽屜 ${name} 後壁`);
    const front = block(dg, [w + 20, 90, 18], [X, top + 20, dz1 + 9], MAT.cabinet); front.name = `抽屜 ${name} 面板`; keepout.push(front);
    block(dg, [140, 12, 14], [X, top + 30, dz1 + 26], matFrame);
    decal(dg, 120, 26, [X - 40, top + 52, dz1 + 18.8], [0, 0, 0], `料盤列 ${name}`, { bg: '#102635', color: '#9fd8ff', center: true });
    const lamp = cylinder(dg, 6, 4, [X + 90, top + 52, dz1 + 19], new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x3dd68c, emissiveIntensity: 0 }), 'z', 18);
    statusLamps[name] = lamp;
    for (const x of [X - 110, X + 110]) screw(dg, [x, top + 5.3, dz1 - 20], 3);
    const content = new THREE.Group(); content.name = 'tray-content-' + name;
    for (const [kind, T] of Object.entries(TRAYS)) {
      const centers = Array.from({ length: pocketCount(kind) }, (_, i) => pocket(kind, i, name));
      trayCups(dg, content, `${T.name} ${name}`, centers, T.pocket, T.offset, T.floor, matTrayEdge, `${T.name}（${name}）`);
      // 料況：列 A 已用到第 k 套（成品放在使用中的第 1～k−1 格，第 k 套在電測治具上），本循環用到的格子由 station 以動態零件表示；
      // 列 B 滿料待命。留空的內側欄（SKIP_INNER）不放料。以下 n 為「使用中的第幾格」（usedOrder）
      const used = name === 'A' ? { base: [k], cover: [k], small: [2 * k, 2 * k + 1], large: ng ? [2 * k, 2 * k + 1, 2 * k + 2] : [2 * k, 2 * k + 1], finished: [k - 1] }[kind] : [];
      centers.forEach((p, i) => {
        const n = usedOrder(kind, i, name);
        if (n < 0 || used.includes(n)) return;
        let part = null;
        if (kind === 'finished') part = name === 'A' && n < k - 1 ? createAssembly() : null;
        else if (name === 'B' || n > used[used.length - 1]) part = kind === 'base' ? createBase() : kind === 'cover' ? createCover() : createBlade(kind);
        if (!part) return;
        const [jx, ja] = T.jitter;
        part.position.set(p.x + jitter(i, 1) * jx, p.y, p.z + jitter(i, 2) * jx); part.rotation.y = jitter(i, 3) * ja;
        content.add(part);
      });
    }
    dg.add(content); batchStatic(content);
  }

  // ---- 電測 NG 盤（2 × 3 格，紅框）：電測不良品隔離，前門開啟後取出 ----
  const ngTray = new THREE.Group(); ngTray.name = 'ng-tray'; g.add(ngTray);
  const NT = LAYOUT.ngTray, ngCenters = Array.from({ length: NT.cols * NT.rows }, (_, i) => ngPocket(i));
  const ngContent = new THREE.Group(); ngContent.name = 'ng-tray-content'; ngTray.add(ngContent);
  trayCups(ngTray, ngContent, '電測 NG', ngCenters, TRAYS.base.pocket, TRAYS.base.offset, TRAYS.base.floor, matNgEdge, '電測 NG 盤');
  block(ngTray, [80, 4, 100], [NT.x - 2.46, top + 2, NT.z], matAlu);

  // ---- 外罩：鋁擠型框＋壓克力（可隱藏）、前門互鎖、三色燈、HMI、急停 ----
  const occ = new THREE.Group(); occ.name = 'occluders'; g.add(occ);
  for (const x of [-ex, ex]) for (const z of [z0, z1]) ko(block(occ, [40, h - top, 40], [x, (h + top) / 2, z], matFrame), '外罩立柱');
  for (const z of [z0, z1]) block(occ, [2 * ex, 40, 40], [0, h - 20, z], matFrame);
  for (const x of [-ex, ex]) block(occ, [40, 40, z1 - z0], [x, h - 20, (z0 + z1) / 2], matFrame);
  block(occ, [2 * ex, 40, 30], [0, top + 110, z1], matFrame);
  block(occ, [2 * ex, 2, z1 - z0], [0, h, (z0 + z1) / 2], matPC);
  block(occ, [2 * ex, h - top, 2], [0, (h + top) / 2, z0], matPC);
  block(occ, [2 * ex, h - top - 130, 2], [0, (h + top + 130) / 2, z1], matPC);
  for (const x of [-ex, ex]) block(occ, [2, h - top, z1 - z0], [x, (h + top) / 2, (z0 + z1) / 2], matPC);
  // 前門互鎖開關（core 共用模型，只畫本體）；貼紙留在站內
  const doorSw = doorSwitch.create({ actuator: false }); doorSw.root.position.set(0, 1500, z1 + 18); occ.add(doorSw.root);
  decal(occ, 70, 14, [0, 1525, z1 + 34], [0, 0, 0], '前門互鎖', { center: true });
  // HMI、急停、三色燈用 core 共用模型（core 1.9.0；參數照 core/MIGRATION.md 的換用對照，外觀與原本自己畫的相同）
  // HMI：整塊機身就是螢幕（不另裝面板），固定文字貼紙在機身前 1 mm
  const panelHmi = hmi.create({ w: 210, h: 150, d: 16, bevel: 0, bodyMaterial: MAT.screen, panel: false,
    text: { lines: ['快門組裝＋電測站', 'HSR065 · 兩列料盤', 'SIMULATION'], w: 190, h: 125, options: { bg: '#102635', color: '#65d7b8' } } });
  panelHmi.root.position.set(ex - 150, 1250, z1 + 12); g.add(panelHmi.root);
  // 急停：原點在前門框面上，底座環中心在面前 10 mm、按鈕頭中心在面前 20 mm
  const stopButton = estop.create({ collarZ: 10, capZ: 20 });
  stopButton.root.position.set(ex - 150, 1110, z1); g.add(stopButton.root);
  // 三色燈：燈桿中心在安裝點（上下各 40 mm），燈節由下而上 y＝40／75／110；燈罩半透明、不投影
  const tower = signalTower.create({ base: 40, colors: { red: 0xff3b3b, yellow: 0xffb020, green: 0x3dd68c }, lens: { opacity: .85 }, pole: { y: 0 }, shadow: { lamps: false } });
  tower.root.position.set(ex - 80, h + 40, z0 + 80); g.add(tower.root);

  cableTray(g,'CTRL / cabinet distribution',[-540,760,-650+DZ],[540,760,-650+DZ]);
  // 中間吊桿避開 x=0 的穿板接頭與上行線束
  for(const x of [-500,-60,500])support(g,'CTRL / tray hanger',[x,880,-650+DZ],[x,749,-650+DZ],5);
  cable(g,'UPCAM / data behind optical barrel',[[18,810,0],[40,810,-25],[70,780,-110],[100,760,-638+DZ]],{radius:2.4,color:CABLE.signal,clips:4,backing:{offset:[15,0,0],feet:[[1,[55,880,-25]],[3,[115,880,-638+DZ]]]}});
  // 環形光線的穿板接頭在手臂底板（x ±115）外側，不壓在底板下
  cable(g,'UPCAM / ring-light lead',[[28,906,0],[48,906,-5],[62,905,-35],[100,905,-120],[135,920,-208]],{radius:1.5,color:CABLE.power,clips:4});
  cable(g,'FIXTURE / pneumatic service',[[55,918,118],[70,918,128],[80,910,160],[100,915,190],[110,940,210],[110,920,210]],{radius:2,color:CABLE.air,clips:3});
  // 電測治具：彈簧針、光纖、氣管集中由治具前緣往前走到穿板接頭
  cable(g,'ETEST / pins, fiber and air',[[TT.x-20,TT.floor+5,TT.z+55],[TT.x-5,TT.floor+3,TT.z+70],[175,912,100],[175,925,120],[175,920,120]],{radius:2,color:CABLE.signal,clips:2});
  for(const [x,z,hole,wire] of [[0,-650+DZ,16,8],[135,-208,10,1.5],[110,210,12,2],[175,120,8,2]])entryGland(g,'TABLE / bulkhead '+x,{at:[x,top,z],hole,wire,thickness:20});
  cable(g,'CTRL / rear riser',[[0,760,-650+DZ],[0,920,-650+DZ],[0,930,-600+DZ],[0,930,-580+DZ]],{radius:8,color:CABLE.sleeve,clips:3});
  const panel=controlPanel(g,'CTRL / RC8A and machine IO',{center:[0,435,-710+DZ],width:1060,height:620,backZ:z0+4,profile:'shutter'});
  const controller=robotController(g,{at:[-250,63,-600+DZ],floor:4});controllerLeads(g,controller,panel);
  panelFeed(g,'CTRL / robot to terminals',[[0,760,-650+DZ],[0,700,-650+DZ],[panel.ports[0][0],700,-650+DZ],panel.ports[0]],{radius:8,color:CABLE.power});
  panelFeed(g,'CTRL / up-camera to terminals',[[100,760,-638+DZ],[100,700,-630+DZ],[panel.ports[5][0],700,-630+DZ],panel.ports[5]],{radius:2.4});
  panelFeed(g,'CTRL / lighting bulkhead to terminals',[[135,920,-208],[135,840,-208],[135,745,-640+DZ],[panel.ports[8][0],745,-640+DZ],panel.ports[8]],{radius:1.5,color:CABLE.power});
  // 電測：彈簧針、光纖放大器、可程式電源線由穿板接頭往下接到端子台（氣管在閥島）
  panelFeed(g,'CTRL / test-station bulkhead to terminals',[[175,920,120],[175,840,120],[175,752,-625+DZ],[panel.ports[9][0],752,-625+DZ],panel.ports[9]],{radius:2});
  // 閥島直接卡在 DIN 軌上（背面貼齊軌唇前緣），不另加背板支架；原本軌道穿入閥島本體
  const valve=electricalDevice(g,{id:'YV1',kind:'valve',title:'工具／治具電磁閥島',size:[140,50,55],role:'vacuum',description:'分配 T1/T2 真空及破真空、T3 夾爪、工具滑台、治具夾緊與電測壓制、受光頭橫移；I/O 線圈控制與氣管分開接入。',source:'IO1',category:'signal',model:'閥島功能包絡；閥數與流量待選型'},[300,620,-697.5+DZ]);
  valve.children.find(m=>m.name==='mounting shoe').visible=false;
  panelFeed(g,'AIR / bulkhead to valve manifold',[[110,920,210],[110,840,210],[110,760,-590+DZ],[300,700,-655+DZ],[300,646,-655+DZ]],{radius:2,color:CABLE.air});
  panelFeed(g,'IO / valve solenoid',[panel.ports[11],[180,600,-695+DZ],[225,610,-679+DZ],[230,620,-679+DZ]],{radius:1.5});
  const ringFlash = on => upc.set(on);   // 環形光 emissive 1.6／0.05、閃光 40／0
  return {
    group: g, occluders: occ, keepout, trayBoxes, traySolids, upCam,
    tower: { set(key) { tower.set(key); }, root: tower.root },   // 亮哪一顆：'red'／'yellow'／'green'（其餘熄燈）；root 給視角取景
    setUpFlash: ringFlash,
    setClamp(v) { clampX.position.x = (1 - v) * 3; clampZ.position.z = (1 - v) * 3; },
    setVacuum(on) { vacLed.material.emissiveIntensity = on ? 1.4 : 0; },
    setDrawers(a, b) { statusLamps.A.material.emissive.setHex(a); statusLamps.A.material.emissiveIntensity = 1.2; statusLamps.B.material.emissive.setHex(b); statusLamps.B.material.emissiveIntensity = 1.2; },
    /** 電測治具：clamp 0～1（受光頭到位）；press 0～1 壓制塊壓下（彈簧針接觸金手指）；light 0～1 受光量（投光中才有）；result 1 OK／−1 NG／0 未判定 */
    setTester({ clamp = 0, press = 0, emit = 0, light = 0, result = 0 } = {}) {
      recv.position.x = 24 * (1 - clamp);
      hold.position.x = -PRESS_BACK * (1 - press);
      emitLens.material.emissiveIntensity = emit ? 1.6 : 0; recvLens.material.emissiveIntensity = emit ? 1.8 * light : 0;
      testLed.material.emissive.setHex(result < 0 ? 0xff3b3b : 0x3dd68c); testLed.material.emissiveIntensity = result ? 1.6 : 0;
    },
  };
}
