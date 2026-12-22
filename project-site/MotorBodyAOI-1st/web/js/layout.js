// 舊機配置（依 10_CAD 2025-12-11 版總圖與 2025-12-25 設備規劃簡報；尺寸讀自 PDF 圖面，機構細節為示意）。
// 世界座標（mm）：X 往右（入料 → 出料）、Y 往上、Z 往前（操作側）；原點在機台中心地面。
// 機台 2400 × 1800 × 1850：主框 1540 深＋後方電控櫃 260 深；入料段伸出左側 260、出料輸送伸出右側 471。
import * as THREE from 'three';
import { BAND_CENTER } from './optics-plan.js';
import machine from '../machine.json' with { type: 'json' };

// 設備的位置與尺寸寫在 web/machine.json（core/machine 的設計資料）；這裡換算成各模組用的世界座標，改位置請改 machine.json。
// 掛在台面上的項目：offset 的高度從台面算起
export { machine };
const item = id => machine.items.find(i => i.id === id), P = id => item(id).params || {};
const at = id => { const [x, y, z] = item(id).offset; return [x, TABLE + y, z]; }, yawOf = id => item(id).rot?.[1] ?? 0;

const F = P('FRAME');
export const FRAME = { x: [F.x0, F.x1], z: [F.z0, F.z1], cabinetZ: [F.cabinetZ0, F.z0], h: F.height, table: F.table, plate: F.plate };
export const TABLE = FRAME.table;
export const H_PRESENT = 1250;                // 本體拍攝時夾持帶中心的大約高度（相機裝在台面上的支撐架，往上看）
// 台面挖口：2026-12-01 第二版不挖台面（改機成本高），相機全部裝在台面上的支撐架；保留空陣列給舊介面
export const HOLES = [];   // 第二版不挖台面（verify 檢查保持空）

// 元件編號：新增的相機與光源用元件庫的編號；舊機既有設備在根群組標 noBom（不在本次擴充的成本內）
export const PART = { cam12MP: 'P-00335', LI6132: 'P-00349', LI8332: 'P-00350' };   // 相機 JAI GOX-12401M-USB；條形光 OPT LI6132／LI8332（2026-12-10 採購定案）
export const NO_BOM = '舊機既有設備（本次擴充不採購）';

// 雙入料（X1／X2 兩條線各一個載具）＋龍門 Y1／Y2、Z1／Z2（CCD1、CCD2）＋讀碼器
const I = P('IN'), [ix, iy] = at('IN'), G = P('GAN'), [gx, gyy, gz] = at('GAN');
export const INPUT = {
  lanes: [at('X1')[2], at('X2')[2]],                 // 兩條入料線的 Z（間距 200：兩顆 Ø180 本體並排）
  load: ix + I.load, ccd1: ix + I.ccd1, ccd2: ix + I.ccd2, pick: ix + I.pick,   // 載具停點 X：上料（機外）、CCD1、CCD2、手臂取件
  nestTop: iy + I.nestTop,              // 載具治具面高度
  gantryX: gx, gantryY: gyy + G.top, gantryZ: [gz + G.z0, gz + G.z1],
};
// 手臂（DENSO VS-068，舊機既有）：基座底面中心（台面上）、基座轉向（°，J1 = 0 朝 +X 再轉 yaw）
export const ROBOT = {
  R1: { base: at('R1'), yaw: yawOf('R1') },         // J1 限位死區朝右（翻轉站側，Robot-1 不去）：站 3 兩台相機、入料、換爪區、分度台 L 都在可轉範圍內（2026-12-01 動作檢查）
  R2: { base: at('R2'), yaw: yawOf('R2') },          // J1 限位死區朝左（翻轉站側），站 4 與出料都在可轉範圍內
};
// 分度台（4 工位、每工位一個端蓋位＋一個本體位）：轉盤中心、工位半徑、兩個治具的切向間距
const D = P('IDX'), [dx, dy, dz] = at('IDX');
export const INDEX = { c: [dx, dz], r: D.r, plateR: D.plateR, top: dy + D.top, nestTop: dy + D.nestTop, pitch: D.pitch };
// 工位方位（°，在 XZ 平面從 +X 量、往 −Z 為正）：L 左（Robot-1 放）、B 後（翻轉站）、R 右（Robot-2 取）、F 前（空位）
export const INDEX_POS = { L: 180, B: 90, R: 0, F: 270 };
const L = P('FLIP'), [lx, ly, lz] = at('FLIP');
export const FLIP = { base: [lx, lz], colX: lx + L.colX, beamY: ly + L.beamY, park: ly + L.park, turn: ly + L.turn, xSlide: [-L.stroke, L.stroke] };   // base[0]：滑台基準 X；colX：立柱 X（避開相機井）；park：樞軸待命高度；turn：翻轉時的樞軸高度
// 出料：Pass（OK）與 NG 兩條皮帶，從機內 X 640 伸出到 1670
const O = P('PASS'), [ox, oy, oz] = at('PASS');
export const OUT = { x: [ox, ox + O.length], pass: { z: oz, w: O.width }, ng: { z: at('NG')[2], w: P('NG').width }, top: oy + O.top, placeX: ox + O.place };
// 換爪＆校正區（後方兩角）：每區兩格爪座；換線時放回的爪掛前格（z[1]），要取的爪在後格（z[0]），進出都不經過另一支爪的上方
const dock = id => { const [x, y, z] = at(id); return { x, y, z: [z, z + P(id).pitch] }; };
export const DOCK = { R1: dock('DOCK1'), R2: dock('DOCK2') };
// 既有的端蓋手臂檢測模組（示意）：相機水平、對著手臂送來的端蓋
const cover = id => { const [x, y, z] = at(id), s = yawOf(id) === 180 ? -1 : 1; return { cam: [x, y, z], dir: [s, 0, 0], present: [x + s * P(id).present, y, z] }; };
export const COVER_MODULE = { M1: cover('M1'), M2: cover('M2') };
// 本體新增的 4 組相機：at 是對焦點的水平位置、focusY 是對焦高；lean 是往 Robot-2 傾斜的角度
export const RIG_AT = Object.fromEntries(['B3-1', 'B3-2', 'B4-1', 'B4-2'].map(id => { const [x, y, z] = at(id), deg = P(id).lean; return [id, { at: [x, z], focusY: y, rot: yawOf(id), ...(deg ? { lean: { deg, to: [ROBOT.R2.base[0], ROBOT.R2.base[2]] } } : {}) }]; }));

// ---------------------------------------------------------------- 工件姿態
// 本體：O＝開口朝下（工件 +Z → 世界 −Y），F＝法蘭朝下（工件 +Z → 世界 +Y）；yaw：工件 +X 的水平方向（0＝世界 +Z）
// at：夾持帶中心（工件 Z = BAND_CENTER）的世界位置
export function bodyPose(side, at, yawDeg = 0) {
  const y = yawDeg * Math.PI / 180, X = new THREE.Vector3(Math.sin(y), 0, Math.cos(y));
  const Z = new THREE.Vector3(0, side === 'O' ? -1 : 1, 0), Y = Z.clone().cross(X);
  const m = new THREE.Matrix4().makeBasis(X, Y, Z), o = new THREE.Vector3(...at).addScaledVector(Z, -BAND_CENTER);
  return m.setPosition(o);
}
// 本體放在平面上（高度 y）時夾持帶中心的高度：O 站在杯口凸緣（Z +1.5）、F 站在止口端（Z −69）
export const bandOnFlat = (side, y) => side === 'O' ? y + (1.5 - BAND_CENTER) : y + (BAND_CENTER + 69);
export const partPoint = (T, p) => new THREE.Vector3(...p).applyMatrix4(T);
export const partDir = (T, v) => new THREE.Vector3(...v).transformDirection(T);

// 分度台工位 slot（'L'、'B'、'R'、'F'）、治具 kind（'body'、'cover'）在轉角 θ（°）時的世界位置（治具面中心）
export function nestPos(slotAngle, kind, theta = 0) {
  const a = (slotAngle + theta) * Math.PI / 180, r = INDEX.r, t = kind === 'body' ? INDEX.pitch : -INDEX.pitch;
  const radial = [Math.cos(a), -Math.sin(a)], tang = [Math.sin(a), Math.cos(a)];
  return new THREE.Vector3(INDEX.c[0] + radial[0] * r + tang[0] * t, INDEX.nestTop, INDEX.c[1] + radial[1] * r + tang[1] * t);
}
