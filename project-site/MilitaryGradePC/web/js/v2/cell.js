// 修訂方案 v2（2026-12-16 規劃書）的設備：雙料車（15 格 ×2）＋取放軸（X＋Z＋雙層取放叉）＋取像門（頂視／底視）＋伺服轉台檢測位＋NG 料格＋圍籬。
// 手臂（VS-068）在 robot.js。單位 mm，+Y 朝上；取放軸沿 X、在 z = 0，料車與 NG 料格在前側（+z、人員側），取像門與轉台在後側（−z），手臂在轉台後方。
// 尺寸都是示意值（托盤、料車、取放叉、壓條），待機構設計；以 V110（300 × 210 × 36）為示範機種。
import * as THREE from 'three';
import { NB } from '../notebook.js';
import { block, cylinder, decal } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { floor } from '@core/geom/environment.js';
import { signalTower, hmi, estop } from '@core/models/indicators.js';
import { lightCurtain, boxSensor } from '@core/models/sensors.js';
import { barLight } from '@core/models/lights.js';
import { linearAxis } from '@core/models/motion.js';
import { visionCamera, codeReader } from '@core/models/vision.js';
import { tagPart } from '@core/models/parts.js';

export const L2 = {
  // 托盤：外框 520 × 420 × 10、中央開孔 400 × 300（底視相機由下往上拍），四角支撐架＋PU 墊撐住產品護角
  tray: { w: 520, d: 420, t: 10, openW: 400, openD: 300, bracketT: 6, padH: 10 },
  // 料車：15 格、節距 85 mm（最厚機種以 60 mm 計），最下層托盤底面離地 300 mm
  cart: { slots: 15, pitch: 85, y0: 300, w: 600, d: 470, z: 560 },
  cartX: [-1150, -500],
  // 取放軸：X 行程、雙層叉的上下間距、伸縮叉伸出量（前 560 到料車、後 620 到取像門與轉台）、叉齒位置（托盤框底下，避開料車導軌與產品）、
  // 立柱在托盤中心 +x 側 480 mm。叉子縮回時叉齒佔 z ±300，取像門與轉台都在 z −320 以後，X 向移動不會掃到。
  // 伸縮叉是三段式（固定段＋中段＋叉齒，各厚 stageT，中段走一半行程）：伸出 620 mm 時叉齒仍有 290 mm 搭在中段上；
  // 叉齒頂面貼 PU 防滑條（μ ≈ 0.6）。撓度與防滑的計算在 tools/verify-v2.mjs
  handler: { x0: -1150, x1: 250, home: -200, forkDY: 120, reachF: 560, reachB: 620, prongX: 215, prongW: 26, stageT: 12, prongL: 600, columnX: 480 },
  // 後側：取像門與轉台的中心（z = −620）
  gateX: -800, nestX: 250, backZ: -620,
  // 轉台：台面頂 820、四支柱撐托盤四角（柱頂 890；三段叉在托盤下方要 15 ＋ 36 mm 的空間）；台面四角有 L 形定位擋塊（單邊間隙 2 mm）
  nest: { tableTop: 820, postH: 70, postX: 245, postZ: 180, guideGap: 2, guideUp: 10 },
  // 取像門：托盤停在叉上取像的高度（托盤底面）
  gateY: 900,
  // NG 料格（前側、人員可從機外取件）：3 格
  ng: { x: 120, slots: 3, y0: 600, pitch: 120 },
  // 手臂：轉台中心後方 780 mm，基座底面比產品底面低 200 mm（可達性檢查的條件）
  robotZ: -620 - 780,
  // 圍籬
  fence: { x0: -1560, x1: 1100, z0: -1900, z1: 880, h: 1800 },
};
// 托盤頂面到產品底面（腳墊底）的高度：支撐架 6 ＋ PU 墊 10
export const TRAY_TO_PRODUCT = L2.tray.t + L2.tray.bracketT + L2.tray.padH;
// 托盤頂面到產品頂面
export const TRAY_TO_TOP = TRAY_TO_PRODUCT + NB.H + 3.25;
export const slotY = i => L2.cart.y0 + i * L2.cart.pitch;            // 料車第 i 格的托盤底面高度
export const ngY = i => L2.ng.y0 + i * L2.ng.pitch;
export const nestTrayY = L2.nest.tableTop + L2.nest.postH;           // 轉台上托盤底面高度
// 搬運負載（示意，待機構設計與實秤）：托盤（鋁框＋支撐架＋壓條）3.2 kg、產品 2.6 kg（V110 以較重的配置估）
export const LOAD = { tray: 3.2, product: 2.6 };
// 托盤 ID（2D 碼）貼在托盤 −z 側框的 +x 端頂面；取像門的讀碼器在托盤伸入時讀取
export const TRAY_ID = { x: 240, z: -180 };

const matFrame = MAT.frame, matAlu = MAT.alu, matDark = MAT.black, matPU = MAT.pu, matSteel = MAT.steel;
const matTray = new THREE.MeshStandardMaterial({ color: 0x8d969e, roughness: .45, metalness: .6 });
const matBar = new THREE.MeshStandardMaterial({ color: 0x2f6fb0, roughness: .5, metalness: .3 });
const matCart = MAT.steelBlue;
const matCase = new THREE.MeshStandardMaterial({ color: 0x242829, roughness: .7, metalness: .2 });
const matLid = new THREE.MeshStandardMaterial({ color: 0x393e3e, roughness: .7, metalness: .2 });
const matRubber = new THREE.MeshStandardMaterial({ color: 0x111416, roughness: .94, metalness: 0 });

const named = (m, n) => { m.name = n; return m; };
// 取像門相機：IMX183（13.13 × 8.76 mm）＋16 mm 鏡頭 → 垂直視角 30.6°、長寬比 1.5
export const GATE_CAM = { sensor: [13.13, 8.76], px: 2.4e-3, res: [5472, 3648], focal: 16, wd: 600, vfov: 2 * Math.atan(8.76 / 2 / 16) * 180 / Math.PI, aspect: 13.13 / 8.76 };

// ---------------------------------------------------------------- 托盤
// 回傳 { group, notebookMount }：notebookMount 的原點在產品底面（腳墊底）中心，產品放在這裡。
// lite：料車裡的其他托盤（只畫外框、支撐架、PU 墊與壓條本體），減少網格數
export function createTray(name = 'tray', { lite = false } = {}) {
  const T = L2.tray, g = new THREE.Group(); g.name = name;
  const fw = (T.w - T.openW) / 2, fd = (T.d - T.openD) / 2;
  // 外框四邊（中央開孔）
  named(block(g, [T.w, T.t, fd], [0, T.t / 2, T.d / 2 - fd / 2], matTray), 'tray frame');
  named(block(g, [T.w, T.t, fd], [0, T.t / 2, -T.d / 2 + fd / 2], matTray), 'tray frame');
  named(block(g, [fw, T.t, T.openD], [T.w / 2 - fw / 2, T.t / 2, 0], matTray), 'tray frame');
  named(block(g, [fw, T.t, T.openD], [-T.w / 2 + fw / 2, T.t / 2, 0], matTray), 'tray frame');
  // 四角支撐架（可調；V110 設定）：從外框內角伸到產品護角下方，上面是 PU 墊與 L 形擋塊
  const cx = NB.W / 2 - 11, cz = NB.D / 2 - 11;   // 護角中心（±139, ±94）
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x0 = cx - 18, x1 = T.openW / 2 + 15, z0 = cz - 16, z1 = T.openD / 2 + 15;
    named(block(g, [x1 - x0, T.bracketT, z1 - z0], [sx * (x0 + x1) / 2, T.t + T.bracketT / 2, sz * (z0 + z1) / 2], matAlu), 'tray corner bracket');
    named(block(g, [30, T.padH, 30], [sx * cx, T.t + T.bracketT + T.padH / 2, sz * cz], matPU), 'tray corner pad');
    // L 形擋塊：在護角外側 5 mm（護角外緣 x ±151.5、z ±108.5）
    if (lite) continue;
    named(block(g, [6, 22, 34], [sx * (NB.W / 2 + 7), T.t + T.bracketT + 11, sz * cz], matDark), 'tray corner stop');
    named(block(g, [34, 22, 8], [sx * cx, T.t + T.bracketT + 11, sz * (NB.D / 2 + 9)], matDark), 'tray corner stop');
  }
  // 護蓋壓條（翻下狀態）：壓在開啟護蓋的端緣，把護蓋壓到全開止點；V110 是左、右、後三側
  // 開啟 100° 的護蓋端緣在側面外 20 mm：鉸鏈在產品底面上 6.25 mm，端緣下垂約 7.6 mm（產品底面下 1.35 mm），
  // 門板上緣再高 2.4 mm；PU 條（2 mm）壓在門板上緣，壓條本體 6 mm
  const base = T.t + T.bracketT + T.padH;          // 產品底面（腳墊底）高度
  const barY = base + 6.05;                        // 壓條中心
  const bar = (len, pos, axis, label) => {
    const b = new THREE.Group(); b.name = 'cover retainer bar'; b.position.set(...pos); g.add(b);
    const sizes = axis === 'z' ? [10, 6, len] : [len, 6, 10];
    named(block(b, sizes, [0, 0, 0], matBar), 'retainer bar');
    if (lite) return b;
    named(block(b, axis === 'z' ? [8, 2, len - 6] : [len - 6, 2, 8], [0, -4, 0], matPU), 'retainer pad');
    // 兩端鉸鏈座（立在支撐架或外框上）
    for (const s of [-1, 1]) {
      const p = axis === 'z' ? [0, 0, s * (len / 2 + 6)] : [s * (len / 2 + 6), 0, 0];
      const y0 = T.t + T.bracketT, h = pos[1] - y0;   // 鉸鏈座立在四角支撐架上
      named(block(g, [12, h, 12], [pos[0] + p[0], y0 + h / 2, pos[2] + p[2]], matDark), 'retainer hinge post');
    }
    return b;
  };
  const bars = [
    bar(160, [-(NB.W / 2 + 20), barY, 0], 'z', 'L'),
    bar(160, [NB.W / 2 + 20, barY, 0], 'z', 'R'),
    bar(250, [0, barY, -(NB.D / 2 + 20)], 'x', 'B'),
  ];
  // 托盤 ID 標籤（2D 碼，貼紙；人員裝車時已綁定 SN）
  if (!lite) decal(g, 22, 22, [TRAY_ID.x, T.t + 1.2, TRAY_ID.z], [-Math.PI / 2, 0, 0], ['ID'], { center: true, color: '#111111', bg: '#f2f2f2' });
  const notebookMount = new THREE.Group(); notebookMount.position.y = base; g.add(notebookMount);
  return { group: g, notebookMount, bars };
}

// 料車裡的簡化產品（只有本循環用到的兩台用完整模型）：機身、上蓋、護角、開啟的護蓋
export function createStandIn() {
  const g = new THREE.Group(); g.name = 'notebook stand-in';
  named(block(g, [NB.W - 8, 23, NB.D - 8], [0, 3.25 + 11.5, 0], matCase), 'stand-in body');
  named(block(g, [NB.W - 7, 12, NB.D - 7], [0, 3.25 + 29.4, 0], matLid), 'stand-in lid');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) named(block(g, [25, 38, 29], [sx * 139, 3.25 + 18, sz * 94], matRubber), 'stand-in guard');
  // 開啟的護蓋（左 D1、D2，右 D3、D4，後 D5）：水平伸出 20 mm
  for (const [x, z, w, d] of [[-160, -39, 20, 70], [-160, 15, 20, 32], [160, -5, 20, 40], [160, -51, 20, 46], [-75, -115, 96, 20]])
    named(block(g, [w, 2.4, d], [x, -1.6, z], matCase), 'stand-in open cover');
  return g;
}

// ---------------------------------------------------------------- 料車（15 格，托盤沿 z 推入；兩側 L 形導軌）
function createCart(name) {
  const C = L2.cart, g = new THREE.Group(); g.name = name;
  const hw = C.w / 2, hd = C.d / 2, top = slotY(C.slots - 1) + 110;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    named(block(g, [30, top - 120, 30], [sx * (hw - 15), 120 + (top - 120) / 2, sz * (hd - 15)], matCart), 'cart post');
    named(cylinder(g, 32, 28, [sx * (hw - 40), 32, sz * (hd - 40)], matDark, 'x', 20), 'cart caster');
    named(block(g, [24, 50, 24], [sx * (hw - 40), 75, sz * (hd - 40)], matSteel), 'cart caster fork');
  }
  named(block(g, [C.w, 20, C.d], [0, 110, 0], matCart), 'cart base');
  named(block(g, [C.w, 16, C.d], [0, top + 8, 0], matCart), 'cart top');
  // 每格兩支導軌：托盤邊緣搭在 x ±(245～260) 的凸緣上；叉齒（x ±202～228）從中間進出
  for (let i = 0; i < C.slots; i++) {
    const y = slotY(i);
    for (const sx of [-1, 1]) {
      named(block(g, [32, 4, C.d - 30], [sx * (L2.tray.w / 2 - 8 + 16 - 8), y - 2, 0], matAlu), 'cart rail');
      named(block(g, [4, 22, C.d - 30], [sx * (hw - 32), y + 7, 0], matAlu), 'cart rail web');
    }
  }
  // 推把（人員側 +z）與車號
  named(block(g, [C.w - 80, 24, 24], [0, 1050, hd + 40], matSteel), 'cart handle');
  for (const sx of [-1, 1]) named(block(g, [24, 24, 40], [sx * (hw - 60), 1050, hd + 20], matSteel), 'cart handle arm');
  decal(g, 120, 40, [0, top - 60, hd + 1], [0, 0, 0], [name.endsWith('A') ? '料車 A' : name.endsWith('B') ? '料車 B' : '備用料車', '15 格'], { center: true, color: '#ffffff' });
  return g;
}

// ---------------------------------------------------------------- 取放軸（X 軸在地面；立柱偏在托盤側邊；Z 軸；雙層叉）
function createHandler() {
  const H = L2.handler, g = new THREE.Group(); g.name = 'handler';
  // X 軸：滑座跟著立柱底板（托盤中心 +x 440），行程涵蓋 x0～x1
  const CX = H.columnX - 40, a0 = H.x0 + CX - 260, a1 = H.x1 + CX + 260, len = a1 - a0, mid = (a0 + a1) / 2;
  const ax = linearAxis.create({ length: len, base: { size: [len, 90, 300], at: [0, 45, 0], material: MAT.steelDark },
    rails: { size: [len - 40, 22, 22], at: [[0, 101, -100], [0, 101, 100]] }, carriage: { size: [360, 40, 300], at: [0, 132, 0] }, name: 'handler X axis' });
  ax.root.position.x = mid; g.add(ax.root);
  // 隨 X 移動的群組：立柱、Z 軸、叉座（相對托盤中心 x = 0）
  const xCar = new THREE.Group(); xCar.name = 'handler X carriage'; xCar.userData.cableHost = false; g.add(xCar);
  named(block(xCar, [420, 30, 320], [CX, 167, 0], MAT.steelDark), 'handler base plate');
  const colH = 1900;
  named(block(xCar, [160, colH, 160], [H.columnX, 182 + colH / 2, 0], matFrame), 'handler column');
  const zAx = linearAxis.create({ axis: 'y', length: colH - 160, width: 120, height: 50,
    base: { size: [50, colH - 160, 120], at: [-25, 0, 0], material: MAT.steelDark },
    rails: { size: [16, colH - 200, 16], at: [[-58, 0, -40], [-58, 0, 40]] }, carriage: { size: [30, 200, 140], at: [-81, 0, 0] }, name: 'handler Z axis' });
  zAx.root.position.set(H.columnX - 80, 182 + colH / 2, 0); xCar.add(zAx.root);
  // 叉座：y 是下層叉齒頂面高度（＝下層叉載托盤時的托盤底面）
  const fork = new THREE.Group(); fork.name = 'handler fork carriage'; fork.userData.cableHost = false; xCar.add(fork);
  // 叉座在 Z 軸滑座外側（x 270～304），離托盤邊緣（260）10 mm
  named(block(fork, [34, H.forkDY + 40, 120], [287, H.forkDY / 2 - 8, 0], MAT.steelDark), 'fork carriage block');
  // 兩層叉：每層一支橫梁＋兩組三段式伸縮叉（固定段、中段走一半行程、叉齒），沿 z 伸縮（正：往料車；負：往取像門與轉台）
  // 托盤存在感測器（反射型，裝在叉臂上往上看托盤框）
  const T3 = H.stageT, presence = [];
  const levels = [0, H.forkDY].map((dy, k) => {
    const lv = new THREE.Group(); lv.name = k ? 'upper fork' : 'lower fork'; lv.position.y = dy; fork.add(lv);
    named(block(lv, [H.prongX * 2 + H.prongW + 10, 14, 60], [0, -3 * T3 - 7, 0], MAT.steelDark), 'fork beam');
    named(block(lv, [42, 14, 50], [249, -3 * T3 - 7, 0], MAT.steelDark), 'fork arm');
    for (const s of [-1, 1]) named(block(lv, [H.prongW, T3, H.prongL], [s * H.prongX, -2.5 * T3, 0], MAT.steelDark), 'fork base stage');
    const mid = new THREE.Group(); mid.name = (k ? 'upper' : 'lower') + ' fork middle stage'; mid.userData.cableHost = false; lv.add(mid);
    for (const s of [-1, 1]) named(block(mid, [H.prongW, T3, H.prongL], [s * H.prongX, -1.5 * T3, 0], matSteel), 'fork middle stage');
    const slide = new THREE.Group(); slide.name = (k ? 'upper' : 'lower') + ' fork slide'; slide.userData.cableHost = false; lv.add(slide);
    for (const s of [-1, 1]) {
      named(block(slide, [H.prongW, T3 - 1.5, H.prongL], [s * H.prongX, -T3 / 2 - .75, 0], matSteel), 'fork prong');
      named(block(slide, [H.prongW - 4, 1.5, H.prongL - 20], [s * H.prongX, -.75, 0], matPU), 'fork anti-slip pad');
    }
    const sen = boxSensor.create({ w: 16, h: 14, d: 20 }); sen.root.position.set(249, -3 * T3 + 7, 0); sen.root.name = 'tray presence sensor'; lv.add(sen.root);
    presence.push(sen);
    return { group: lv, slide, mid };
  });
  return { group: g, axis: ax, zAxis: zAx, xCar, fork, levels, presence,
    set({ x, y, fu, fl }) {
      xCar.position.x = x; ax.set({ pos: x + CX - mid });
      fork.position.y = y; zAx.set({ pos: y - (182 + colH / 2) });
      levels[1].slide.position.z = fu; levels[0].slide.position.z = fl;
      levels[1].mid.position.z = fu / 2; levels[0].mid.position.z = fl / 2;
    } };
}

// ---------------------------------------------------------------- 取像門（頂視＋底視，各四向低角度條光；托盤停在叉上取像）
function createGate() {
  const g = new THREE.Group(); g.name = 'gate'; g.position.set(L2.gateX, 0, L2.backZ);
  const y = L2.gateY, topY = y + TRAY_TO_TOP;
  // 前側立柱在 z +270（世界 −350），叉子縮回時的叉齒（z ±300）掃不到；後側立柱在 −330
  const hw = 380, zf = 270, zb = -330;
  // 門型框：四支立柱（托盤從 +z 側兩支前立柱之間進出）＋上下各層框（前側只有頂框）
  for (const sx of [-1, 1]) for (const z of [zf, zb]) named(block(g, [50, 1850, 50], [sx * hw, 925, z], matFrame), 'gate post');
  for (const yy of [1800, 100, topY + 70, y - 90]) {
    named(block(g, [hw * 2 + 50, 50, 50], [0, yy, zb], matFrame), 'gate beam');
    for (const sx of [-1, 1]) named(block(g, [50, 50, zf - zb - 50], [sx * hw, yy, (zf + zb) / 2], matFrame), 'gate beam');
  }
  named(block(g, [hw * 2 + 50, 50, 50], [0, 1800, zf], matFrame), 'gate beam');
  named(block(g, [hw * 2 - 50, 40, 60], [0, 1800, 0], matFrame), 'gate camera beam');
  named(block(g, [hw * 2 - 50, 40, 60], [0, 100, 0], matFrame), 'gate camera beam');
  // 頂視相機（20MP 彩色 IMX183，13.13 × 8.76 mm、16 mm 鏡頭）：工作距離約 600 mm（視野約 492 × 328 mm）；底視相機在托盤下方 600 mm
  const camOpts = { bodyW: 60, bodyD: 60, bodyL: 70, lensR: 22, lensL: 60, ringR: 0, fov: 30 };
  const VIEW = { fov: GATE_CAM.vfov, aspect: GATE_CAM.aspect, near: 50, far: 3000 };
  const top = visionCamera.create({ ...camOpts, axis: '-y', view: VIEW });
  top.root.position.set(0, topY + 600, 0); g.add(top.root); tagPart(top, 'P-00035');
  named(block(g, [40, 1780 - (topY + 730), 40], [0, (1780 + topY + 730) / 2, 0], matFrame), 'gate camera mount');
  const bottom = visionCamera.create({ ...camOpts, axis: '+y', view: VIEW });
  bottom.root.position.set(0, y - 600, 0); g.add(bottom.root); tagPart(bottom, 'P-00035');
  named(block(g, [40, (y - 730) - 120, 40], [0, (y - 730 + 120) / 2, 0], matFrame), 'gate camera mount');
  // 四向低角度條光：上方在產品頂面上 70 mm、下方在托盤底下 90 mm，前側（+z，叉子進出側）的下方條光放低避開叉齒。
  // 發光面（條光的 −y 面）對準產品頂面／底面中心（上方仰角約 10°，低角度打光；下方穿過托盤開孔）
  const bars = [], prodBottom = y + TRAY_TO_PRODUCT;
  const addBar = (len, pos, axis, aimY, name) => {
    const b = barLight.create({ length: len, w: 40, h: 30, lensW: 34, axis, name }); b.root.position.set(...pos);
    const off = axis === 'z' ? pos[0] : pos[2], h = Math.abs(off), sg = Math.sign(off), up = pos[1] - aimY;
    if (axis === 'z') b.root.rotation.z = Math.atan2(-sg * h, up); else b.root.rotation.x = Math.atan2(sg * h, up);
    b.root.userData.dir = name.includes('top') ? 'top' : 'bottom'; b.root.userData.side = axis === 'z' ? (sg > 0 ? '+x' : '−x') : (sg > 0 ? '+z' : '−z');
    g.add(b.root); tagPart(b, 'P-00038'); bars.push(b); return b;
  };
  for (const s of [-1, 1]) {
    addBar(360, [s * 320, topY + 70, 0], 'z', topY, 'gate top bar');
    addBar(440, [0, topY + 70, s * 265], 'x', topY, 'gate top bar');
    addBar(360, [s * 320, y - 90, 0], 'z', prodBottom, 'gate bottom bar');
    addBar(440, [0, y - (s > 0 ? 170 : 90), s * 265], 'x', prodBottom, 'gate bottom bar');
  }
  // 條光支架（從側邊橫梁伸出）
  for (const s of [-1, 1]) for (const yy of [topY + 70, y - 90])
    named(block(g, [hw - 25 - 340, 16, 16], [s * (340 + (hw - 25 - 340) / 2), yy, 0], matFrame), 'gate bar bracket');
  // 頂視／底視大面擴散光（中央開孔讓相機看過去）：開孔半徑 ≥ 視野錐在該高度的半對角線（約 108 mm）＋餘量
  const DIFF = { r0: 115, r1: 260, up: 380 };
  const diffMat = () => new THREE.MeshStandardMaterial({ color: 0xf4f4f0, emissive: 0xffffff, emissiveIntensity: .05, side: THREE.DoubleSide, roughness: .9 });
  const diffuser = new THREE.Mesh(new THREE.RingGeometry(DIFF.r0, DIFF.r1, 48), diffMat());
  diffuser.rotation.x = Math.PI / 2; diffuser.position.y = topY + DIFF.up; diffuser.name = 'gate diffuse panel'; diffuser.userData.emit = [0, -1, 0]; g.add(diffuser);
  for (const s of [-1, 1]) named(block(g, [20, 1780 - topY - DIFF.up - 1, 20], [s * 250, (1780 + topY + DIFF.up + 1) / 2, 0], matFrame), 'gate diffuser hanger');
  // 底視擴散光：托盤底下 300 mm（底視相機與托盤的中點），開孔 160 mm
  const diffuserB = new THREE.Mesh(new THREE.RingGeometry(160, 300, 48), diffMat());
  diffuserB.rotation.x = Math.PI / 2; diffuserB.position.y = y - 300; diffuserB.name = 'gate diffuse panel bottom'; diffuserB.userData.emit = [0, 1, 0]; g.add(diffuserB);
  for (const s of [-1, 1]) named(block(g, [20, y - 300 - 121, 20], [s * 250, (y - 300 + 120) / 2 - .5, 0], matFrame), 'gate diffuser post');
  const flashTop = new THREE.SpotLight(0xffffff, 0, 1600, .9, .6, 1); flashTop.position.set(0, topY + 400, 0); flashTop.target.position.set(0, topY, 0); g.add(flashTop, flashTop.target);
  const flashBottom = new THREE.SpotLight(0xffffff, 0, 1600, .9, .6, 1); flashBottom.position.set(0, y - 300, 0); flashBottom.target.position.set(0, y, 0); g.add(flashBottom, flashBottom.target);
  decal(g, 200, 50, [0, 1700, zf + 26], [0, 0, 0], ['取像門', '頂視＋底視 20MP'], { center: true, color: '#e8f0f2' });
  // 托盤 ID 讀碼器（P-00048）：在托盤停妥位置的 ID 標籤正上方 105 mm，支架接到 +x 側橫梁；在頂視相機視野外
  const reader = codeReader.create({ w: 40, h: 40, length: 50, axis: '-y', beamW: 30, beamL: 90, beam: false });
  reader.root.position.set(TRAY_ID.x, y + L2.tray.t + 130, TRAY_ID.z); g.add(reader.root); tagPart(reader, 'P-00048');
  named(block(g, [hw - 25 - (TRAY_ID.x - 20), 16, 16], [(hw - 25 + TRAY_ID.x - 20) / 2, y + L2.tray.t + 163, TRAY_ID.z], matFrame), 'gate reader bracket');
  return { group: g, top, bottom, bars, diffuser, diffuserB, diffuse: DIFF, reader,
    set(mode) {   // mode：0 熄燈、1 擴散光、2 四向光（光度立體）
      top.set(mode > 0); bottom.set(mode > 0); reader.set(mode === 1);
      for (const b of bars) b.set({ light: mode === 2 ? 1 : mode === 1 ? .25 : 0 });
      diffuser.material.emissiveIntensity = diffuserB.material.emissiveIntensity = mode === 1 ? .9 : .05;
      flashTop.intensity = flashBottom.intensity = mode ? 1800 : 0;
    } };
}

// ---------------------------------------------------------------- 檢測位：伺服轉台（中空旋轉平台，附煞車）＋四支柱撐托盤
function createNest() {
  const N = L2.nest, g = new THREE.Group(); g.name = 'nest'; g.position.set(L2.nestX, 0, L2.backZ);
  named(block(g, [420, N.tableTop - 160, 420], [0, (N.tableTop - 160) / 2, 0], matFrame), 'nest pedestal');
  named(cylinder(g, 150, 70, [0, N.tableTop - 160 + 35, 0], MAT.steelDark, 'y', 40), 'rotary stage body');
  named(block(g, [120, 110, 120], [0, N.tableTop - 160 + 35, 200], MAT.steelBlue), 'rotary stage motor');
  const rot = new THREE.Group(); rot.name = 'turntable'; rot.position.y = N.tableTop - 90; rot.userData.cableHost = false; g.add(rot);
  named(cylinder(rot, 140, 70, [0, 35, 0], matAlu, 'y', 40), 'turntable hub');
  named(block(rot, [540, 16, 440], [0, 82, 0], matAlu), 'turntable plate');
  // 支柱撐在托盤前後框底下（離叉齒 4 mm）；四角 L 形定位擋塊高出托盤底面 10 mm，轉動時托盤不會滑動（轉台的加速度檢查在 verify-v2）
  const T = L2.tray, gx = T.w / 2 + N.guideGap, gz = T.d / 2 + N.guideGap, gh = N.postH + N.guideUp;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    named(block(rot, [26, N.postH, 26], [sx * N.postX, 90 + N.postH / 2, sz * N.postZ], MAT.steelDark), 'tray support post');
    named(block(rot, [8, gh, 30], [sx * (gx + 4), 90 + gh / 2, sz * (gz - 15)], MAT.ppSolid), 'tray corner locator');
    named(block(rot, [30, gh, 8], [sx * (gx - 15 - 2), 90 + gh / 2, sz * (gz + 4)], MAT.ppSolid), 'tray corner locator');
  }
  // 原點感測器（近接開關＋轉台下緣的感應片）
  const home = boxSensor.create({ w: 16, h: 16, d: 24 }); home.root.position.set(0, N.tableTop - 160 + 35, -170); home.root.name = 'turntable home sensor'; g.add(home.root);
  decal(g, 160, 40, [0, N.tableTop - 260, 211], [0, 0, 0], ['伺服轉台', '0／90／180／270°'], { center: true, color: '#e8f0f2' });
  return { group: g, rot, set(theta) { rot.rotation.y = theta; } };
}

// ---------------------------------------------------------------- NG 料格（3 格，前側，人員從機外的小門取件）
function createNgRack() {
  const g = new THREE.Group(); g.name = 'ng rack'; g.position.set(L2.ng.x, 0, L2.cart.z);
  const hw = L2.cart.w / 2, hd = L2.cart.d / 2, top = ngY(L2.ng.slots - 1) + 150;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) named(block(g, [40, top, 40], [sx * (hw - 20), top / 2, sz * (hd - 20)], matFrame), 'ng post');
  named(block(g, [L2.cart.w, 16, L2.cart.d], [0, top + 8, 0], matFrame), 'ng top');
  for (let i = 0; i < L2.ng.slots; i++) for (const sx of [-1, 1])
    named(block(g, [32, 4, L2.cart.d - 50], [sx * (L2.tray.w / 2 - 8 + 8), ngY(i) - 2, 0], matAlu), 'ng rail');
  const panel = new THREE.MeshStandardMaterial({ color: 0xc03838, roughness: .6, metalness: .2 });
  named(block(g, [L2.cart.w - 40, 40, 6], [0, top - 40, hd + 3], panel), 'ng sign');
  decal(g, 200, 34, [0, top - 40, hd + 7], [0, 0, 0], 'NG 料格 · 3 格', { center: true, color: '#ffffff', bold: true });
  return { group: g };
}

// ---------------------------------------------------------------- 整體：地面、圍籬、光柵、電控櫃、操作台、三色燈
export function createCellV2(scene, { takt = null } = {}) {
  const g = new THREE.Group(); g.name = 'cell'; scene.add(g);
  floor(g, { size: [9000, 7000], cell: 200 });
  const carts = L2.cartX.map((x, i) => { const c = createCart('cart ' + 'AB'[i]); c.position.set(x, 0, L2.cart.z); g.add(c); return c; });
  const handler = createHandler(); g.add(handler.group);
  const gate = createGate(); g.add(gate.group);
  const nest = createNest(); g.add(nest.group);
  const ngRack = createNgRack(); g.add(ngRack.group);

  // 遮擋物（圍籬、光柵、電控櫃、操作台）：顯示選項可隱藏
  const occ = new THREE.Group(); occ.name = 'occluders'; g.add(occ);
  const F = L2.fence, matMesh = new THREE.MeshStandardMaterial({ color: 0x3a4047, roughness: .7, metalness: .3, transparent: true, opacity: .35, depthWrite: false });
  matMesh.userData.sceneLight = { opacity: .13 };   // 淺色主題調淡，不然圍籬裡整片變灰
  const panel = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rot = Math.atan2(z1 - z0, x1 - x0);
    const p = new THREE.Group(); p.position.set(cx, 0, cz); p.rotation.y = -rot; occ.add(p);
    named(block(p, [len, F.h - 120, 4], [0, 60 + (F.h - 120) / 2, 0], matMesh), 'fence mesh');
    for (const s of [-1, 1]) named(block(p, [40, F.h, 40], [s * (len / 2 - 20), F.h / 2, 0], matFrame), 'fence post');
    // 頂欄比立柱頂低 5 mm、兩端縮進立柱 10 mm（避免重合面）
    named(block(p, [len - 20, 30, 30], [0, F.h - 20, 0], MAT.yellow), 'fence rail');
  };
  // 側面兩端各縮 40 mm，轉角只留後側／前側的立柱（不重疊）
  panel(F.x0, F.z0, F.x1, F.z0); panel(F.x0, F.z0 + 40, F.x0, F.z1 - 40); panel(F.x1, F.z0 + 40, F.x1, F.z1 - 40);
  // 前側：兩個料車停靠口（光柵）＋NG 取件窗；其餘前側用圍籬
  const C = L2.cart, open = [...L2.cartX.map(x => [x - C.w / 2 - 30, x + C.w / 2 + 30]), [L2.ng.x - C.w / 2 - 20, L2.ng.x + C.w / 2 + 20]];
  let x = F.x0;
  // 短於 200 mm 的前側段不裝圍籬（開口直接延伸到相鄰立柱）
  for (const [a, b] of open) { if (a - x > 200) panel(x, F.z1, a, F.z1); x = b; }
  if (F.x1 - x > 200) panel(x, F.z1, F.x1, F.z1);
  // 兩個停靠口相鄰（車距 650、車寬 600，中間只有 50 mm）：B 口的光柵往外錯開 40 mm，相鄰兩支投受光器前後並排、不互相穿插，車子進出的淨寬不變
  const curtains = L2.cartX.map((cx, i) => {
    const lc = lightCurtain.create({ span: C.w + 60, height: 1500, w: 30, d: 30, material: MAT.yellow, window: false, beam: false });
    lc.root.position.set(cx, 0, F.z1 + i * 40); occ.add(lc.root); tagPart(lc, 'P-00081'); return lc;
  });
  // NG 取件窗：上下框＋窗門（互鎖）
  named(block(occ, [C.w + 40, 30, 30], [L2.ng.x, F.h - 15, F.z1], MAT.yellow), 'ng window frame');
  named(block(occ, [C.w + 40, 500, 4], [L2.ng.x, 1400, F.z1], matMesh), 'ng window upper');
  // 料車停靠定位塊（地面）
  // 料車停靠：地面導引、後擋＋定位銷座（插銷鎖定，人員推入到底）、在席感測器（兩顆，料車到位才解除光柵的停靠區靜音）
  const dockSensors = [];
  // 地面導軌是 16 mm 扁條、離車邊 2 mm：A／B 之間 50 mm 的縫放得下兩條，B 右側也放得進 NG 料架前的 20 mm 縫；
  // 在席感測器裝在車底（車中心 ±200 mm，避開腳輪），向上偵測車底板
  for (const cx of L2.cartX) {
    for (const s of [-1, 1]) named(block(g, [16, 30, C.d - 40], [cx + s * (C.w / 2 + 10), 15, C.z], MAT.yellow), 'cart dock guide');
    named(block(g, [300, 60, 20], [cx, 30, C.z - C.d / 2 - 15], MAT.steelDark), 'cart dock stop');
    for (const s of [-1, 1]) {
      const ds = boxSensor.create({ w: 16, h: 18, d: 24 }); ds.root.position.set(cx + s * 200, 39, C.z - C.d / 2 + 60); ds.root.name = 'cart dock sensor'; g.add(ds.root); dockSensors.push(ds);
    }
  }
  // 電控櫃（圍籬外右側）、操作 HMI、急停、三色燈
  const cab = named(block(occ, [600, 1800, 500], [F.x1 + 450, 900, -900], MAT.black), 'control cabinet');
  const screen = hmi.create({ w: 420, h: 260, d: 20, bevel: 0, bodyMaterial: MAT.screen, panel: false,
    text: { lines: ['OQA AOI CELL / v2', 'CART A 08 / 15  ·  CART B 15 / 15', `TACT  ${takt == null ? '--' : takt.toFixed(1)} s (SIM)`, 'SIMULATION'], w: 330, h: 190, z: 12, options: { bg: '#102635', color: '#65d7b8' } } });
  screen.root.position.set(F.x1 + 450, 1350, -900 + 262); occ.add(screen.root);
  const stop = estop.create({ collarR: 24, capH: 20, collarZ: 0, capZ: 10 }); stop.root.position.set(F.x1 - 100, 1100, F.z1 + 30); occ.add(stop.root);
  const tower = signalTower.create({ height: 36, base: 10, pitch: 40, colors: { red: 0xff3b3b, yellow: 0xffb020, green: 0x3dd68c }, lens: { opacity: .85 },
    pole: { r: 8, h: 300, y: -150, segments: 24 }, shadow: { lamps: false } });
  tower.root.position.set(F.x1 - 60, F.h + 320, F.z1 - 60); occ.add(tower.root);
  // 機外：裝車／卸車工作台（人員開蓋、裝托盤、關蓋、掃碼）＋第三台料車在工作台旁輪替
  // 備用料車轉 90° 擺在兩張工作台中間（推把朝卸車台）：外框 x −235～+287（車深 470＋推把），兩側各留約 110 mm
  const BENCH_Z = F.z1 + 900, LOAD_X = -1100, UNLOAD_X = 850, SPARE_X = -150;
  const bench = (bx, name, label) => {
    const b = new THREE.Group(); b.name = name; b.position.set(bx, 0, BENCH_Z); occ.add(b);
    named(block(b, [1200, 40, 700], [0, 880, 0], MAT.alu), 'bench top');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) named(block(b, [40, 860, 40], [sx * 560, 430, sz * 310], matFrame), 'bench leg');
    named(block(b, [180, 120, 30], [420, 960, -250], MAT.black), 'hand scanner cradle');
    decal(b, 280, 40, [0, 860, 351], [0, 0, 0], label, { center: true, color: '#e8f0f2' });
    return b;
  };
  bench(LOAD_X, 'operator bench load', '裝車工作台 · 開蓋＋壓條＋掃 SN');
  bench(UNLOAD_X, 'operator bench unload', '卸車工作台 · 關蓋＋掃 SN 確認');
  const spare = createCart('cart spare'); spare.position.set(SPARE_X, 0, BENCH_Z); spare.rotation.y = Math.PI / 2; occ.add(spare);
  return { group: g, carts, handler, gate, nest, ngRack, occluders: occ, curtains, tower, cabinet: cab, dockSensors };
}
