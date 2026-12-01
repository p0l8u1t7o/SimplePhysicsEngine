// 舊機配置（依 10_CAD 2025-12-11 版總圖與 2025-12-25 設備規劃簡報；尺寸讀自 PDF 圖面，機構細節為示意）。
// 世界座標（mm）：X 往右（入料 → 出料）、Y 往上、Z 往前（操作側）；原點在機台中心地面。
// 機台 2400 × 1800 × 1850：主框 1540 深＋後方電控櫃 260 深；入料段伸出左側 260、出料輸送伸出右側 471。
import * as THREE from 'three';
import { BAND_CENTER } from './optics-plan.js';

export const FRAME = { x: [-1200, 1200], z: [-640, 900], cabinetZ: [-900, -640], h: 1850, table: 820, plate: 20 };
export const TABLE = FRAME.table;
export const H_PRESENT = 1150;
// 台面挖口（站 3、站 4 的相機井；下方相機往上看）[x0, z0, x1, z1]，井底板頂面高度 WELL_FLOOR
export const HOLES = [[-980, -640, -60, -230], [300, -640, 920, -230]];   // 後緣直接到電控櫃壁
export const WELL_FLOOR = 566;
export const inHole = (x, z, m = 0) => HOLES.some(([a, b, c, d]) => x > a - m && x < c + m && z > b - m && z < d + m);          // 本體拍攝段的夾持帶中心高度

// 元件編號：新增的相機與光源用元件庫的編號；舊機既有設備在根群組標 noBom（不在本次擴充的成本內）
export const PART = { cam5: 'P-00262', cam16: 'P-00263', bar: 'P-00270' };
export const NO_BOM = '舊機既有設備（本次擴充不採購）';

// 雙入料（X1／X2 兩條線各一個載具）＋龍門 Y1／Y2、Z1／Z2（CCD1、CCD2）＋讀碼器
export const INPUT = {
  lanes: [220, 420],                 // 兩條入料線的 Z（間距 200：兩顆 Ø180 本體並排）
  load: -1440, ccd1: -1143, ccd2: -857, pick: -610,   // 載具停點 X：上料（機外）、CCD1、CCD2、手臂取件
  nestTop: TABLE + 140,              // 載具治具面高度
  gantryX: -1000, gantryY: 1580, gantryZ: [90, 550],
};
// 手臂（DENSO VS-068，舊機既有）：基座底面中心（台面上）、基座轉向（°，J1 = 0 朝 +X 再轉 yaw）
export const ROBOT = {
  R1: { base: [-480, TABLE, -150], yaw: -60 },
  R2: { base: [450, TABLE, -150], yaw: -60 },          // J1 限位死區朝左（翻轉站側），站 4 與出料都在可轉範圍內
};
// 分度台（4 工位、每工位一個端蓋位＋一個本體位）：轉盤中心、工位半徑、兩個治具的切向間距
export const INDEX = { c: [-15, 280], r: 180, plateR: 270, top: TABLE + 130, nestTop: TABLE + 148, pitch: 70 };
// 工位方位（°，在 XZ 平面從 +X 量、往 −Z 為正）：L 左（Robot-1 放）、B 後（翻轉站）、R 右（Robot-2 取）、F 前（空位）
export const INDEX_POS = { L: 180, B: 90, R: 0, F: 270 };
export const FLIP = { base: [-15, -250], colX: 30, beamY: 1620, park: 1160, turn: 1140, xSlide: [-90, 90] };   // base[0]：滑台基準 X；colX：立柱 X（避開相機井）；park：樞軸待命高度；turn：翻轉時的樞軸高度   // park：樞軸待命高度；turn：翻轉時的樞軸高度
// 出料：Pass（OK）與 NG 兩條皮帶，從機內 X 640 伸出到 1670
export const OUT = { x: [640, 1670], pass: { z: 90, w: 260 }, ng: { z: 345, w: 200 }, top: TABLE + 120, placeX: 730 };
// 換爪＆校正區（後方兩角）：每區兩格爪座；換線時放回的爪掛前格（z[1]），要取的爪在後格（z[0]），進出都不經過另一支爪的上方
export const DOCK = {
  R1: { x: -860, z: [-540, -390], y: TABLE + 280 },
  R2: { x: 830, z: [-540, -390], y: TABLE + 280 },
};
// 既有的端蓋手臂檢測模組（示意）：相機水平、對著手臂送來的端蓋
export const COVER_MODULE = {
  M1: { cam: [-1110, 1150, -100], dir: [1, 0, 0], present: [-990, 1150, -100] },
  M2: { cam: [1110, 1150, -180], dir: [-1, 0, 0], present: [990, 1150, -180] },
};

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
