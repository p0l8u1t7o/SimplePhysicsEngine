// 本站的全部參數：尺寸、質量、時間、軸速度都從這裡取，其他檔案不寫數字常數（場景細部造型除外）。
// 每一項 { v 值, unit, src 來源, note }。來源只有四種標籤：公開規格／試算／示意／待確認；v 是 null 就是待確認，畫面顯示「待確認」，不可當成 0。
import { PANEL_SIZES, LOAD_PORT, foupGeometry } from '@core/models/panel.js';

const pub = (v, unit, note = '') => ({ v, unit, src: '公開規格', note });
const est = (v, unit, note = '') => ({ v, unit, src: '示意', note });
const calc = (v, unit, note = '') => ({ v, unit, src: '試算', note });
const tbd = (unit = '', note = '') => ({ v: null, unit, src: '待確認', note });
export const G0 = 9810;                                                   // 重力加速度 mm/s²

export const SPEC = {
  panel: {
    thickness: est(1.1, 'mm', '玻璃載板'),
    density: est(2.5, 'g/cm³', '玻璃，未含晶片與模封'),
    warpLimit: pub(12, 'mm', '公開 EFEM 規格的翹曲處理上限（±12 mm，經銷商網站轉述，待原廠確認）'),
    maxMass: tbd('kg', '單片最大質量（含模封、晶片）'),
  },
  foup: {
    empty12: pub(25, 'kg', '12 槽空盒'), empty6: pub(22, 'kg', '6 槽空盒（公開範圍 19～22 kg 取上限）'),
    size600: tbd('mm', '600×600 用 FOUP 外形：無公開尺寸，畫面由 510 用外形等比放大（示意）'),
    interface: tbd('mm', '門、kinematic coupling、支撐排除體積：待 SEMI E181／E182 本文，畫面為示意'),
    thickGlass: est(3.2, 'mm', '載重上限試算用的厚玻璃'),
  },
  loadPort: {
    width: pub(LOAD_PORT.width, 'mm', '型錄寬度'), height: pub(LOAD_PORT.height, 'mm', '型錄高度'),
    open: pub(20, 's', '開門（含 mapping）'), close: pub(15, 's', '關門'),
    rated: est(60, 'kg', '載台額定載重（依滿載試算上限 59.6 kg 取整）'),
    pitch: est(850, 'mm', '兩台中心距（寬 793 mm 並排留 57 mm）'),
  },
  robot: {
    repeat: pub(0.1, 'mm', '重複精度目標 ±0.1 mm（公開競品的共同水準）'),
    rated: est(10, 'kg', '每臂額定負載（公開競品上限）'), forkMass: est(3.5, 'kg', '碳纖 fork＋手腕座'),
    forkT: est(8, 'mm', 'fork 厚度（含吸附墊）'), clearance: est(3, 'mm', 'fork 與面板、支撐的單邊安全間隙'),
    mu: est(0.3, '', '無真空時的摩擦係數'),
    x: est({ v: 1200, a: 2000 }, 'mm/s、mm/s²', '走行軸最高速度、加速度'),
    z: est({ v: 500, a: 1500 }, 'mm/s、mm/s²', '升降軸'),
    th: est({ v: 200, a: 500 }, '°/s、°/s²', '旋轉軸'),
    r: est({ v: 1300, a: 2400 }, 'mm/s、mm/s²', '手臂伸縮（面板直線速度）'),
    under: est(6, 'mm', '進槽時 fork 頂面低於面板底面'), lift: est(8, 'mm', '取片後抬離支撐的高度'),
    slow: est({ v: 40, a: 400 }, 'mm/s、mm/s²', '接觸面板前後的慢速升降'),
  },
  aligner: {
    time: est(5, 's', '角落取像、XYθ 修正、讀面板 ID'),
    dx: est(1.6, 'mm', '示範的 X 偏差'), dz: est(-1.1, 'mm', '示範的 Y 偏差'), rot: est(0.35, '°', '示範的角度偏差'),
    planeH: est(1060, 'mm', '對位時面板底面高度'),
  },
  agv: { v: est({ v: 900, a: 500 }, 'mm/s、mm/s²', 'AGV 行走'), slide: est({ v: 300, a: 300 }, 'mm/s、mm/s²', '移載叉伸縮'), lift: est({ v: 20, a: 60 }, 'mm/s、mm/s²', '移載叉升降'), hand: est(0.6, 's', '每一步交握訊號') },
  dock: { move: est(3, 's', '載台前進 70 mm'), clamp: est(1.5, 's', '夾持'), latch: est(1.5, 's', '開鎖（含在開門 20 s 內）'), pull: est(1.5, 's', '門往內拉（含在開門 20 s 內）') },
  gap: { swing: est(20, 'mm', '面板迴轉時對框架、門機構的最小間隙門檻') },
  efem: { depth: est(1500, 'mm', '整機深度'), height: est(2400, 'mm', '含 FFU'), iso: est('ISO Class 4', '', '潔淨度目標') },
  site: { area: tbd('m²', '示範線可用面積、樓高、AGV 走道寬') },
};
export const val = o => o?.v;
const S = SPEC;

// ---------------------------------------------------------------- 配置（mm；原點＝地面、兩台 Load Port 的介面板前表面中央；+X 往對位站，+Y 上，−Z 是 AGV 走道，+Z 是 EFEM 內側）
export function layoutOf({ size = '510', slots = 12 } = {}) {
  const P = PANEL_SIZES[size], foup = foupGeometry({ size, slots, pitch: slots === 6 ? 50 : 25 }), pitch = val(S.loadPort.pitch);
  const lpX = [-pitch / 2, pitch / 2], robotZ = 640;
  // 手臂：手腕到面板中心 palm；縮回時面板中心在旋轉軸前方 home（前角與手腕後緣的迴轉半徑大約相等）
  const palm = P.panelD / 2 + 185, home = 60, dockZ = -foup.d / 2;
  const reachLP = robotZ - (dockZ + foup.panelZ), reachAL = 800;
  const front = Math.hypot(P.panelW / 2, home + P.panelD / 2), rear = palm - home + 45;
  return {
    size, slots, panel: P, foup, lpX, lpH: LOAD_PORT.loadH, lpDepth: P.lpDepth, robotZ, palm, home, reachLP, reachAL,
    swing: Math.max(front, rear), mast: 592,
    aligner: { x: lpX[1] + reachAL, z: robotZ, y: val(S.aligner.planeH) },
    efem: { x0: -880, x1: 1620, z0: 0, z1: val(S.efem.depth), h: val(S.efem.height), post: 60, wallT: 6 },
    hands: { A: 187, B: 0 },                                             // 上手（取片）與下手（放片）的吸附面高度差
    agvZ: -(P.lpDepth - 119) - 416, park: [-2500, 2500], robotHomeX: 0,
  };
}
// 單片質量（kg）
export const panelMass = (size, t = val(S.panel.thickness)) => PANEL_SIZES[size].panelW * PANEL_SIZES[size].panelD * t * 1e-3 * val(S.panel.density) * 1e-3;

// ---------------------------------------------------------------- 翹曲：面板兩側由支撐承托，中央上拱（＋）或下垂（−）
// 沿 X 是拋物線：y(x) = w·(1 − (x/xs)²)，xs 為支撐接觸點；沿 Z 視為等高（示意）
export const warpAt = (w, x, panelW) => { const xs = panelW / 2 - 9; return w * (1 - (x / xs) ** 2); };
export const TINE = { x: 130, w: 50, pad: 20 };                            // fork 兩指的中心、寬度、吸附墊寬
// 每片的翹曲（mm）。±12 mm／12 槽情境：只有第 5、6 片超限且反向（最壞情況），其餘平整
export function warpsOf({ warp = 0, slots = 12 }) {
  if (warp >= 12 && slots === 12) return Array.from({ length: slots }, (_, i) => i === 4 ? warp : i === 5 ? -warp : 0);
  return Array.from({ length: slots }, (_, i) => warp * (i % 2 ? -1 : 1));
}
// 可容許的單片翹曲（相鄰兩片反向、各差同樣的量）：槽距 − 厚度 − fork − 兩側安全間隙，再由兩片平分
export const freeGap = pitch => pitch - val(S.panel.thickness);
export const need = () => val(S.robot.forkT) + 2 * val(S.robot.clearance);
export const warpAllow = pitch => (freeGap(pitch) - need()) / 2;
// 三種相鄰狀況扣掉 fork 與安全間隙後的餘裕（mm，≥ 0 才進得去）
export const warpCases = (pitch, w) => ({
  opposite: freeGap(pitch) - 2 * w - need(),                                // 反向：下片上拱、上片下垂（最壞）
  same: freeGap(pitch) - need(),                                            // 同向同量：間距不變
  skip: freeGap(2 * pitch) - 2 * w - need(),                                // 隔槽放片：間距變兩倍，仍用反向算
});

// ---------------------------------------------------------------- 軸的移動時間：五次 S 曲線（core/anim/track.js 的 smooth），峰值速度 1.875·d/T、峰值加速度 5.774·d/T²
export const PEAK = { v: 1.875, a: 10 / Math.sqrt(3) };
export const moveTime = (d, { v, a }) => d < 1e-9 ? 0 : Math.max(PEAK.v * d / v, Math.sqrt(PEAK.a * d / a));
export const peakAcc = (d, t) => t > 0 ? PEAK.a * d / t ** 2 : 0;
export const peakVel = (d, t) => t > 0 ? PEAK.v * d / t : 0;

// 側欄參數表
export const PARAM_ROWS = [
  ['面板尺寸', L => pub(`${L.panel.panelW}×${L.panel.panelD}`, 'mm')], ['面板厚度', () => S.panel.thickness],
  ['單片質量', L => calc(+panelMass(L.size).toFixed(2), 'kg')], ['單片最大質量', () => S.panel.maxMass],
  ['FOUP 外形', L => L.size === '510' ? pub(`${L.foup.w}×${L.foup.d}×${L.foup.h}`, 'mm') : { v: `${L.foup.w}×${L.foup.d}×${L.foup.h}`, unit: 'mm', src: '示意', note: S.foup.size600.note }],
  ['槽數／槽距', L => pub(`${L.slots} 槽／${L.foup.pitch}`, 'mm')], ['FOUP 空盒', L => L.slots === 6 ? S.foup.empty6 : S.foup.empty12],
  ['FOUP 介面尺寸', () => S.foup.interface], ['Load Port 開門／關門', () => pub(`${val(S.loadPort.open)}／${val(S.loadPort.close)}`, 's')],
  ['Load Port 額定', () => S.loadPort.rated], ['機器人重複精度', () => ({ ...S.robot.repeat, v: '±' + val(S.robot.repeat) })], ['每臂額定負載', () => S.robot.rated],
  ['fork 厚度', () => S.robot.forkT], ['單邊安全間隙', () => S.robot.clearance], ['對位＋讀 ID', () => S.aligner.time],
  ['走行軸速度', () => ({ ...S.robot.x, v: val(S.robot.x).v, unit: 'mm/s' })], ['伸縮速度', () => ({ ...S.robot.r, v: val(S.robot.r).v, unit: 'mm/s' })],
  ['潔淨度目標', () => S.efem.iso], ['場地面積、走道', () => S.site.area],
];
