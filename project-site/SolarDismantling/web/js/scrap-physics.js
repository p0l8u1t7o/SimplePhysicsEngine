// 鋁框落料的剛體模擬（core/physics，Rapier 決定性版；3D工作室產品化 B5 物理示範站）。
// 範圍：承板退開 → 鋁框失去支撐翻落 → 長邊落到南北輸送帶、被帶到尾端翻進東側長框料車；短邊落進東西兩個抽屜料箱。
// 網頁（project.js）烘焙兩片示範板的 8 支鋁框；容量評估（tools/physics.mjs）用同一份幾何連續落 N 片，量堆高與換箱時機。
//
// 近似：
//   - 鋁框是 L 形斷面（上緣蓋玻璃＋槽外壁＋下方本體），模擬用斷面外框 35×35 的方塊（長邊 1650、短邊 922）；
//     質量照 PANEL.frameKg 依長度分（長邊約 0.83 kg、短邊約 0.47 kg），慣量是實心方塊的，比 L 形斷面略小。
//     畫面上的鋁框比方塊高 1.5 mm（VISUAL_LIFT），不和帶面重合閃爍。
//   - 承板外退到內緣過鋁框重心 2 mm 的那一刻開始模擬（鋁框靜止、外側還壓在承板邊緣上），之後鋁框繞承板邊緣翻落——
//     翻轉、反彈、落點由模擬決定。承板當成停在那個位置的固定邊緣（原因見 shelfLedges 的說明）；鋁框沒有跟著承板外移（假設有壓指或擋塊擋住）。
//   - 輸送帶是 core 的定速皮帶（摩擦帶動）；畫面上的皮帶只在落料到入料車這段跑（沒有鋁框在上面時停不停看不出差別）。
//   - 固定物：輸送帶擋邊、機台東西端樑（鋁框從下方 5 mm 穿過）、夾爪無桿缸、抽屜料箱與料車（薄壁往外加厚到 20 mm，內面位置不變）。
//   - 接觸預測距離改成 2 mm（站內暫代，見 bakeFrames）。
// 時間函式只用多項式（smooth）與二分法，沒有 Math.sin／Math.random（決定性：Node 與瀏覽器雜湊相同）。
import { bake, loadRapier } from '@core/physics/physics.js';
import { smooth } from '@core/anim/track.js';
import { PANEL, MACHINE, SCRAP } from './layout.js';

export const BELT_V = 600;                     // 長框輸送帶速度 mm/s（假設；落到料車的時間和原排程的「長框輸送＋落入料車」相符）
const E = PANEL.edge, H = PANEL.T;             // 斷面外框 35 × 35
const SHORT = PANEL.W - 2 * E;                 // 短邊夾在兩支長邊之間：922
const LEN = [PANEL.L, PANEL.L, SHORT, SHORT];
export const FRAME_DENSITY = PANEL.frameKg / ((2 * PANEL.L + 2 * SHORT) * E * H * 1e-9);   // kg/m³（四支合計 frameKg）
export const FRAME_KG = LEN.map(l => +(l * E * H * 1e-9 * FRAME_DENSITY).toFixed(3));
// 方塊尺寸（世界座標，板長邊沿 X）與方塊中心在「板座標」的位置（板原點＝玻璃面中心；panel.js 的 bar()）
export const FRAME_BOX = [[PANEL.L, H, E], [PANEL.L, H, E], [E, H, SHORT], [E, H, SHORT]];
// 畫面上抬：方塊貼在帶面上時穿透約 0.5 mm（Rapier 預設容許誤差 1 mm），畫面上鋁框的面就和帶面重合閃爍（scene 檢查，距離 < 0.6 mm）。
// 物理驅動的鋁框在畫面上往上提 1.5 mm（翻落開始後 0.1 s 內漸進，見 project.js），離帶面約 1 mm，看不出來。
// 不用加大碰撞方塊的做法：試過每邊加 1～2 mm 外皮，落點整個重排（2 mm 時長框卡在端樑下、1.5 mm 時 core 的靜止穿透被假接觸撐到 33 mm），
// 也試過把容許誤差降到 0.2 mm（撞擊穿透變 41 mm），都比原本差。
export const VISUAL_LIFT = 1.5, VISUAL_LIFT_RAMP = .1;
const CY = (PANEL.lip - (PANEL.T - PANEL.lip)) / 2;                 // 斷面中心高度（相對玻璃面）：−14
const CN = [PANEL.W / 2 - E / 2, PANEL.L / 2 - E / 2];              // 長邊、短邊斷面中心到板中心
export const FRAME_OFFSET = [[0, CY, CN[0]], [0, CY, -CN[0]], [CN[1], CY, 0], [-CN[1], CY, 0]];
export const FRAME_FRICTION = .4, FRAME_RESTITUTION = .25;          // 鋁對鋼（概略）

// ---------------------------------------------------------------- 固定物與治具的尺寸（和 machine.js 的幾何一致）
const SHELF_IN = { x: PANEL.L / 2 - 30, z: PANEL.W / 2 - 30 };      // 承板內緣（machine.js 同名常數）
const HX = MACHINE.L / 2 - MACHINE.post / 2, HZ = MACHINE.W / 2 - MACHINE.post / 2;
const C = SCRAP.conveyor, B = SCRAP.bin, K = SCRAP.cart;
const steel = { friction: .4, restitution: .1 };

export function scrapStatics() {
  const s = [{ id: '地面', size: [9000, 40, 7000], pos: [1000, -20, 0], ...steel }];
  for (const sg of [-1, 1]) {
    // 輸送帶擋邊（machine.js：高 20、厚 8、x −860 起 2050 長；往外加厚到 12）
    for (const side of [-1, 1]) s.push({ id: `擋邊 ${sg}${side}`, size: [2050, 20, 12], pos: [C.x[0] + 1025, C.top + 10, sg * C.z + side * (C.width / 2 + 6)], ...steel });
    // 機台東西端樑（y 780～880，鋁框平躺在帶面上時頂 775，從下方穿過）
    s.push({ id: `端樑 ${sg}`, size: [MACHINE.post, 100, MACHINE.W - 2 * MACHINE.post], pos: [sg * HX, 830, 0], ...steel });
    // 夾爪無桿缸缸體（長邊：x ±880、z 560～850；短邊：z ±520、x 889～1300）
    for (const sx of [-1, 1]) {
      const z0 = SHELF_IN.z + 94, z1 = HZ - 50, x0 = SHELF_IN.x + 94, x1 = HX - 50;
      s.push({ id: `長邊缸 ${sg}${sx}`, size: [40, 30, z1 - z0], pos: [sx * 880, 805, sg * (z0 + z1) / 2], ...steel });
      s.push({ id: `短邊缸 ${sg}${sx}`, size: [x1 - x0, 30, 40], pos: [sg * (x0 + x1) / 2, 805, sx * 520], ...steel });
    }
    // 抽屜料箱（底板頂 110、壁頂 600、內面 x 866～1274、z ±494）
    const xc = sg * (B.x[0] + B.x[1]) / 2, w = B.x[1] - B.x[0], d = B.z[1] - B.z[0];
    s.push({ id: `料箱底 ${sg}`, size: [w, 40, d], pos: [xc, B.y[0] + 10 - 20, 0], ...steel });
    for (const sz of [-1, 1]) s.push({ id: `料箱長壁 ${sg}${sz}`, size: [w + 40, B.y[1] - B.y[0], 20], pos: [xc, (B.y[0] + B.y[1]) / 2, sz * (d / 2 - 6 + 10)], ...steel });
    for (const sx of [-1, 1]) s.push({ id: `料箱短壁 ${sg}${sx}`, size: [20, B.y[1] - B.y[0] - 10, d - 12], pos: [xc + sx * (w / 2 - 6 + 10), (B.y[0] + 10 + B.y[1]) / 2, 0], ...steel });
  }
  // 長框料車（底板頂 152、壁頂 640、內面 x 1508～3292、z ±842）
  const kx = (K.x[0] + K.x[1]) / 2, kw = K.x[1] - K.x[0], kd = K.z[1] - K.z[0], y0 = 152;
  s.push({ id: '料車底', size: [kw, 40, kd], pos: [kx, y0 - 20, 0], ...steel });
  for (const sz of [-1, 1]) s.push({ id: `料車長壁 ${sz}`, size: [kw + 40, K.h - 140, 20], pos: [kx, (140 + K.h) / 2, sz * (kd / 2 - 8 + 10)], ...steel });
  for (const sx of [-1, 1]) s.push({ id: `料車短壁 ${sx}`, size: [20, K.h - y0, kd - 16], pos: [kx + sx * (kw / 2 - 8 + 10), (y0 + K.h) / 2, 0], ...steel });
  return s;
}
// 長框輸送帶（南北各一）：帶面頂 740，x −860～1800
export const scrapConveyors = () => [-1, 1].map(sg => ({ id: `輸送帶 ${sg}`, size: [C.x[1] - C.x[0], 30, C.width], pos: [(C.x[0] + C.x[1]) / 2, C.top - 15, sg * C.z], speed: BELT_V, dir: [1, 0, 0], friction: .9 }));

// 承板內緣（固定物）：外拉到位後承板外退，內緣退過鋁框重心 RELEASE_PAST mm 的那一刻鋁框開始翻落。
// 不用照排程移動的治具：Rapier（parry）在「支撐物從靜止的物體下方抽走」時沿用舊的接觸點，
// 實測方塊要到承板完全離開再多 22 mm 才掉、而且完全不翻（TEMP 測試，見 README「物理模擬」）。所以改成在那一刻生成鋁框、
// 承板以「停在那個位置的固定邊緣」代替，鋁框繞邊緣翻落。實機承板還在往外退，支撐消失得比模擬快，翻轉角是偏大的估計。
export const RELEASE_PAST = 2;
export const RELEASE_OUT = CN[0] + MACHINE.pull + RELEASE_PAST - SHELF_IN.z;      // 夾爪外移量 134.5 mm（長短邊相同）
export function shelfLedges() {
  const zs = CN[0] + MACHINE.pull + RELEASE_PAST, xs = CN[1] + MACHINE.pull + RELEASE_PAST;
  return [-1, 1].flatMap(sg => [
    { id: `長邊承板 ${sg}`, size: [1500, 30, 100], pos: [0, MACHINE.tableY - 15, sg * (zs + 50)], friction: .4 },
    { id: `短邊承板 ${sg}`, size: [100, 30, 840], pos: [sg * (xs + 50), MACHINE.tableY - 15, 0], friction: .4 },
  ]);
}
// 排程裡「壓指翻開、承板退開」這一步（open 0 → 1，五次 S 曲線）中，外移量到 RELEASE_OUT 的時間（二分法，只用四則運算）
export function releaseTime(step) {
  const target = (RELEASE_OUT - MACHINE.pull) / MACHINE.open;
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (smooth(m) < target) lo = m; else hi = m; }
  return step.start + step.dur * (lo + hi) / 2;
}

// 第 k 片的四支鋁框在 t 時投入：外拉到位（out = MACHINE.pull）、平放、靜止；外側 15.5 mm 壓在承板邊緣上，重心已經懸空
export function frameDrops(k, t) {
  return FRAME_BOX.map((size, i) => {
    const o = FRAME_OFFSET[i], n = i < 2 ? [0, 0, o[2] > 0 ? 1 : -1] : [o[0] > 0 ? 1 : -1, 0, 0];
    const pos = [MACHINE.x + o[0] + n[0] * MACHINE.pull, MACHINE.tableY + H / 2, MACHINE.z + o[2] + n[2] * MACHINE.pull];
    return { id: frameId(k, i), t, pos, rot: [0, 0, 0], velocity: [0, 0, 0],
      item: { name: i < 2 ? '長邊鋁框' : '短邊鋁框', shape: 'box', size, density: FRAME_DENSITY, friction: FRAME_FRICTION, restitution: FRAME_RESTITUTION, angularDamping: .5 } };
  });
}
export const frameId = (k, i) => `p${k} frame ${i}`;

// 步長 1/480 s：短框落 790 mm（約 4 m/s）撞料箱底時，1/240 s 的一步就走 16 mm，角先插進底板 30～40 mm 再慢慢推回（core 的靜止穿透會算到）
export const DT = 1 / 480;
// 一份落料模擬：releases = 每片投入（翻落開始）的時間（模擬時間）
export function frameDropSpec({ name, releases, duration }) {
  return { name, duration, dt: DT, seed: 1, iterations: 8, statics: [...scrapStatics(), ...shelfLedges()], conveyors: scrapConveyors(), drops: releases.flatMap((t, k) => frameDrops(k, t)) };
}

// 烘焙：Rapier 預設的接觸預測距離是 20 mm（normalizedPredictionDistance 0.02 × lengthUnit 1 m），只平移、不轉的滑動接觸會一直沿用
// 第一次算出的接觸點與法向；長框從端樑下方 5 mm 穿過時，斜向的舊接觸把鋁框卡在端樑前（實測 d = 7 mm 仍擋住）。改成 2 mm 後正常穿過。
// core 的 bake(spec) 還不能設這個值（已在回報建議加 spec.prediction），先在本站把 World 的 timestep 設定順便改掉預測距離：
// 同一個行程（網頁、check 的重烘）都經過這裡，所以雜湊一致。只影響載入了本模組的行程。
export const PREDICTION = 2;                   // mm
let patched = false;
async function usePrediction() {
  if (patched) return;
  const R = await loadRapier(), d = Object.getOwnPropertyDescriptor(R.World.prototype, 'timestep');
  if (d?.set) Object.defineProperty(R.World.prototype, 'timestep', { ...d, set(v) { d.set.call(this, v); this.integrationParameters.normalizedPredictionDistance = PREDICTION / 1000; } });
  patched = true;
}
export async function bakeFrames(spec) { await usePrediction(); return bake(spec); }

// ---------------------------------------------------------------- 分析：每支鋁框的落點、反彈、翻轉、靜止時間；容器內堆高
// 方塊在世界 y 的半高（依姿態）
export function halfHeight(size, q) {
  const [x, y, z, w] = q;
  // 旋轉矩陣第二列（世界 y 分量）
  const r10 = 2 * (x * y + w * z), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - w * x);
  return (Math.abs(r10) * size[0] + Math.abs(r11) * size[1] + Math.abs(r12) * size[2]) / 2;
}
// 方塊八個角的世界座標
export function corners(size, p, q) {
  const [x, y, z, w] = q, out = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const v = [sx * size[0] / 2, sy * size[1] / 2, sz * size[2] / 2];
    const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
    out.push([p[0] + ix * w + iw * -x + iy * -z - iz * -y, p[1] + iy * w + iw * -y + iz * -x - ix * -z, p[2] + iz * w + iw * -z + ix * -y - iy * -x]);
  }
  return out;
}
// 容器內部（世界座標）：料箱東 / 西、料車
export const CONTAINERS = {
  binE: { name: '東側短框料箱', min: [B.x[0] + 6, B.y[0] + 10, B.z[0] + 6], max: [B.x[1] - 6, B.y[1], B.z[1] - 6] },
  binW: { name: '西側短框料箱', min: [-B.x[1] + 6, B.y[0] + 10, B.z[0] + 6], max: [-B.x[0] - 6, B.y[1], B.z[1] - 6] },
  cart: { name: '長框料車', min: [K.x[0] + 8, 152, K.z[0] + 8], max: [K.x[1] - 8, K.h, K.z[1] - 8] },
};
export const containerOf = i => i === 0 || i === 1 ? 'cart' : i === 2 ? 'binE' : 'binW';
