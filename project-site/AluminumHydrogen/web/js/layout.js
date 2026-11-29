// 配置與製程常數（單位 mm；X 往東、Y 往上、Z 往南＝機台正面）。
// 來源：報價單（產氫桶 ID 309.5 × IH 760、緩衝桶 ID 309.5 × IH 630、機架 W1100 × L1670 × H2100、控制箱 W1200 × H700 × D240）、
// 燃料電池規格表（AGS-5000：H650 × W480 × D750、75 kg、53.5 V、氫氣 4～7 barg、78 L/min @ 5 kW）、系統簡報（雙槽交替、黃金 60 秒）。
// 報價單沒寫的尺寸（錐底角度、噴嘴位置、燃料匣外形、管路走向）都是示意值。

// ---------------------------------------------------------------- 機架（橇座）：長邊沿 Z，正面（+Z）1100 寬
export const SKID = {
  x0: -550, x1: 550, z0: -835, z1: 835, top: 2100,
  deck: 253,             // 底板上面（腳輪 150＋底座槽鋼 100＋花紋板 3）
  post: 50,              // 立柱方管
  doorSplit: 1160,       // 正面上、下門的分界高度
};
// ---------------------------------------------------------------- 產氫桶（兩座，報價單規格 ×2）
export const RX = {
  A: { x: -262, z: 400, side: -1 },        // side：外側方向（A 在西、B 在東）
  B: { x: 262, z: 400, side: 1 },
};
export const VESSEL = {
  rIn: 154.75, rOut: 159.75,               // 內徑 309.5（壁厚 5，示意）
  jacketR: 195,                            // 水冷套外徑 390（示意）
  coneTip: 395, shell0: 672, shell1: 1432, // 60° 倒錐底（錐高 = 160·tan60° ≈ 277）＋直段 IH 760
  jacket0: 730, jacket1: 1330,
  nozzleY: 1378,                           // 頂部噴嘴環（水冷套上方、法蘭下方）
  flange0: 1432, flange1: 1456,            // 筒身法蘭（卡榫環座）
  lid0: 1462, lid1: 1486,                  // 槽蓋法蘭
  ringY0: 1418, ringY1: 1500,              // 卡榫鎖環（下唇在法蘭下、上爪在槽蓋凸耳上）
  ringR0: 230, ringR1: 242,
  hingeW: -262, hingeY: 1476,              // 槽蓋鉸鏈（槽軸後方；槽蓋往後翻 95°，最高約 1930，低於頂框 2050）
  lidOpen: 95,
  waterMax: 1320, waterRun: 1120,          // 液面：上限、運轉液位
  levelLo: 860, levelHi: 1240,             // 光學液位開關（夾在 PTFE 液位管上）
  sightR: 236,                             // PTFE 液位管離槽軸
  volume: 60,                              // L
};
// 燃料匣（簡報：1.5 kg、30 片、單手抽換、30 秒內換匣）
export const CART = {
  plates: 30, plateW: 200, plateH: 260, plateT: 2.6, pitch: 6,
  bottom: 692,                             // 匣底（坐在槽內支撐環上）
  rodX: 106, rodZ: 96,                     // 四角支柱（對角半徑 143 < 內半徑 154.75）
  handleTop: 1046,
  liftTo: 1512,                            // 抽出時匣底的最高點（高過卡榫環頂 1500，人員再往前取出）
  massKg: 1.5,
};
// ---------------------------------------------------------------- 緩衝桶（兩座，串聯）、氣液分離器、真空泵、排液泵、純水槽
export const BUF = [
  { id: 'BT-1', x: -322, z: -560 },
  { id: 'BT-2', x: -322, z: -178 },
];
export const BUFV = { r: 159.75, leg: 200, head: 70, shell0: 523, shell1: 1153, volume: 50 };
export const SEP = { x: -30, z: -330, y0: 1080, y1: 1440, r: 57 };        // 氣液分離器（鋁、1"、耐 6 kg）
export const VAC = { x: 104, z: -650, size: [340, 230, 160] };          // 油式真空泵（排量 120 L/min）
export const DRAIN = { x: 392, z: -600 };                              // 產氫桶出水泵（220 V，1/2 HP）
export const WATER = { x: 340, z: -168, r: 185, h: 560 };              // 純水槽（約 60 L，示意）
export const PERI = { x: 455, z: 700 };                                // 蠕動泵（定量注水，前下方台座上，示意）
export const MFC = { x: -252, z: -640, y: 1720 };                       // 質量流量控制器 200 L/min（流向 −Z，示意）
// ---------------------------------------------------------------- 控制箱（W1200 × H700 × D240，掛在機架東側面）
export const CTRL = { x: SKID.x1, y: 1560, z: 0, w: 1200, h: 700, d: 240 };
// ---------------------------------------------------------------- 發電端：19 吋機櫃（燃料電池 15U、電子負載 3U、48 V 啟動電池 3U）
export const RACK = { x: -1400, z: 40, w: 600, d: 1000, h: 1400, base: 80 };
export const FC = { w: 480, h: 650, d: 750, kg: 75, vNom: 53.5, kwPeak: 5, kwCont: 4, h2Lpm: 78, pMin: 4, pMax: 7 };
// ---------------------------------------------------------------- 廢液桶（中古 1000 L IBC）、燃料匣台車、排氣管
export const IBC = { x: 300, z: -1640, w: 1200, d: 1000, h: 1160 };
export const CARTDOLLY = { x: 980, z: 1400 };
export const VENT = { x: -470, z: -680, top: 2950 };
// 操作員站位
export const OP = {
  home: [1500, -700], ctrl: [1110, 320], via: [1050, 950], front: (k) => [RX[k].x, 1130],
};

// ---------------------------------------------------------------- 製程參數（示意，待實機確認）
export const PROC = {
  pBuf: 5.0,             // 緩衝桶設定壓力 barg（燃料電池入口 4～7 barg；槽體額定 6 kg/cm²）
  pBand: [4.6, 5.4],     // 緩衝壓力允許區間
  mergeDp: 0.2,          // 待命槽併入前的壓差上限（≤ 0.2 bar；簡報的 0.4 bar 預加壓是低壓版，本機改以壓力匹配）
  tSet: 60, tTol: 2,     // 反應溫度 60 ± 2 °C（PID 控制比例閥）
  vac: -0.9,             // 換匣後抽真空（除氧）barg
  h2PerKg: 1245,         // 1 kg 鋁理論產氫 NL（2Al + 6H2O → 2Al(OH)3 + 3H2；1000/27×1.5×22.4）
  loadKw: 4.0,           // 穩態負載（燃料電池淨連續 4 kW、尖峰 5 kW）
  h2Lpm4k: 62,           // 4 kW 時耗氫約 62 L/min（規格 78 L/min @ 5 kW 等比，示意）
};
export const KG_PER_CART = CART.massKg;
export const NL_PER_CART = Math.round(PROC.h2PerKg * KG_PER_CART);      // ≈ 1868 NL
export const MIN_PER_CART = NL_PER_CART / PROC.h2Lpm4k;                // ≈ 30 min @ 4 kW
