// 本站的全部參數：尺寸、質量、時間、軸速度都從這裡取，其他檔案不寫數字常數（場景細部造型除外）。
// 每一項 { v 值, unit, src 來源, note }。來源只有四種標籤：公開規格／試算／示意／待確認；v 是 null 就是待確認，畫面顯示「待確認」，不可當成 0。
import { PANEL_SIZES, LOAD_PORT, foupGeometry } from '@core/models/panel.js';

const pub = (v, unit, note = '') => ({ v, unit, src: '公開規格', note });
const est = (v, unit, note = '') => ({ v, unit, src: '示意', note });
const calc = (v, unit, note = '') => ({ v, unit, src: '試算', note });
const tbd = (unit = '', note = '') => ({ v: null, unit, src: '待確認', note });
export const G0 = 9810;                                                   // 重力加速度 mm/s²
export const D2R = Math.PI / 180;

export const SPEC = {
  // Tray 盤：外形和 510×515 面板相同，沿用同一種 FOUP；盤上 3 欄 × 2 列凹槽，一槽一塊料件
  tray: {
    h: est(10, 'mm', '盤高；槽距 25 mm 放不下（扣掉 fork 與兩側間隙只剩 1 mm），所以用 6 槽、50 mm 槽距'),
    floor: est(7, 'mm', '凹槽底面的厚度'), cols: est(3, '欄'), rows: est(2, '列'), pitchX: est(160, 'mm', '凹槽中心距（沿 510 邊）'), pitchZ: est(220, 'mm', '凹槽中心距（沿 515 邊）'),
    gap: est(.5, 'mm', '料件在凹槽內的單邊間隙'), density: est(1.4, 'g/cm³', '抗靜電工程塑膠'), demo: est(2, '盤', '動畫示範的盤數；滿盒是 6 盤'),
    drawing: tbd('', 'Tray 盤圖面（盤高、凹槽尺寸、基準點、ID 位置）'),
  },
  piece: { w: est(130, 'mm'), l: est(180, 'mm'), t: est(2, 'mm'), density: est(2.5, 'g/cm³', '以玻璃計'), top: tbd('', '料件上表面可不可以吸、可吸的範圍') },
  foup: {
    empty6: pub(22, 'kg', '6 槽空盒（公開範圍 19～22 kg 取上限）'),
    interface: tbd('mm', '門、kinematic coupling、支撐排除體積：待 SEMI E181／E182 本文，畫面為示意'),
  },
  loadPort: {
    width: pub(LOAD_PORT.width, 'mm', '型錄寬度'), height: pub(LOAD_PORT.height, 'mm', '型錄高度'),
    open: pub(20, 's', '開門（含 mapping）'), close: pub(15, 's', '關門'),
    rated: est(60, 'kg', '載台額定載重'), pitch: est(850, 'mm', '兩台中心距（寬 793 mm 並排留 57 mm）'),
  },
  robot: {
    repeat: pub(0.1, 'mm', '重複精度目標 ±0.1 mm（公開競品的共同水準）'),
    rated: est(10, 'kg', '每臂額定負載（公開競品上限）'), forkMass: est(3.5, 'kg', '碳纖 fork＋手腕座'),
    forkT: est(8, 'mm', 'fork 厚度（含吸附墊）'), clearance: est(3, 'mm', 'fork 與 Tray 盤、支撐的單邊安全間隙'),
    mu: est(0.3, '', '無真空時的摩擦係數'),
    x: est({ v: 1200, a: 2000 }, 'mm/s、mm/s²', '走行軸最高速度、加速度'),
    z: est({ v: 500, a: 1500 }, 'mm/s、mm/s²', '升降軸'),
    th: est({ v: 200, a: 500 }, '°/s、°/s²', '旋轉軸'),
    r: est({ v: 1300, a: 2400 }, 'mm/s、mm/s²', '手臂伸縮（Tray 盤直線速度）'),
    under: est(6, 'mm', '進槽時 fork 頂面低於 Tray 盤底面'), lift: est(8, 'mm', '取盤後抬離支撐的高度'),
    slow: est({ v: 40, a: 400 }, 'mm/s、mm/s²', '接觸 Tray 盤前後的慢速升降'),
    waitY: est(1010, 'mm', '在 Tray 平台前轉向與等待時的下手高度：上手連同 Tray 盤都低於 SCARA 帶料的高度'),
  },
  stage: { planeH: est(1060, 'mm', 'Tray 平台承接高度（Tray 盤底面）'), vac: est(.4, 's', '平台真空建立或釋放') },
  scara: {
    use: est(.7, '', '空手移動用到型錄最高速度的比例'), useHeld: est(.5, '', '帶料件移動用到型錄最高速度的比例'),
    settle: est(.15, 's', '拍照前的停穩時間'), near: est(5, 'mm', '接觸前後改走慢速的距離'), slow: est(25, 'mm/s', '接觸前後的升降速度'),
    vacOn: est(.25, 's', '吸嘴建立真空'), vacOff: est(.2, 's', '吸嘴破真空'), micro: est(.4, 'mm', '微抬高度：離開槽底但還在凹槽內，先在這裡置中'),
    rated: est(8, 'kg', 'HSR065 最大可搬質量（待以型錄核對）'), tool: est(1.2, 'kg', '吸嘴＋下視相機'),
  },
  cam: {
    px: pub([5536, 3692], 'px', '下視、上視都用 20MP（IMX183）'), pitch: pub(2.4, 'µm', '像素尺寸'),
    fov: calc([210, 140], 'mm', '一張拍完整塊料件（180×130），四邊各留 5 mm 以上'),
    downF: est(12, 'mm', '下視鏡頭焦距'), upF: est(16, 'mm', '上視鏡頭焦距'),
    shot: est(.2, 's', '曝光＋取像'), calcT: est(.15, 's', '影像計算（邊緣擬合、算 ΔX／ΔY／Δθ）'), read: est(.3, 's', '讀 Tray ID'),
  },
  // 誤差（單邊、最大值；都是假設值，要用實際相機、鏡頭與料件做重複量測驗證）
  err: {
    tray: est(.5, 'mm', 'Tray 盤放上平台的位置偏差（機器人重複精度＋FOUP 內的鬆動）'), trayR: est(.12, '°', 'Tray 盤的角度偏差'),
    work: est(.3, 'mm', '料件在後段設備裡的位移（載台進出、加工造成；待設備商確認）'), workR: est(.1, '°', '料件在後段設備裡的角度變化'),
    slip: est(.05, 'mm', '吸取或釋放時的滑動'), down: est(.05, 'mm', '下視量測誤差（約 1.3 px）'), up: est(.05, 'mm', '上視量測誤差（約 1.3 px）'),
    calib: est(.05, 'mm', '兩支相機與手臂座標的校正殘差'), repeat: est(.02, 'mm', '手臂重複精度（型錄 ±0.01 mm 級，取 2 倍）'), ang: est(.03, '°', '角度補償後的殘差'),
    margin: est(.1, 'mm', '補償後要保留的最小餘裕'),
  },
  tool: { process: est(20, 's', '後段設備每塊加工時間'), door: est(.8, 's', '自動門開或關'), shuttle: est(1.5, 's', '載台進或出（行程 600 mm）'), iface: tbd('', '後段設備的機型、交握訊號、收料位置與環境需求') },
  agv: { v: est({ v: 900, a: 500 }, 'mm/s、mm/s²', 'AGV 行走'), slide: est({ v: 300, a: 300 }, 'mm/s、mm/s²', '移載叉伸縮'), lift: est({ v: 20, a: 60 }, 'mm/s、mm/s²', '移載叉升降'), hand: est(0.6, 's', '每一步交握訊號') },
  dock: { move: est(3, 's', '載台前進 70 mm'), clamp: est(1.5, 's', '夾持'), latch: est(1.5, 's', '開鎖（含在開門 20 s 內）'), pull: est(1.5, 's', '門往內拉（含在開門 20 s 內）') },
  gap: { swing: est(20, 'mm', 'Tray 盤迴轉時對框架、門機構的最小間隙門檻') },
  efem: { depth: est(1500, 'mm', '整機深度'), height: est(2400, 'mm', '含 FFU'), iso: est('ISO Class 4', '', '潔淨度目標') },
  site: { area: tbd('m²', '可用面積、樓高、AGV 走道寬') },
};
export const val = o => o?.v;
const S = SPEC;

// ---------------------------------------------------------------- 配置（mm；原點＝地面、兩台 Load Port 的介面板前表面中央；+X 往 Tray 平台，+Y 上，−Z 是 AGV 走道，+Z 是 EFEM 內側與後段設備）
export function layoutOf() {
  const size = '510', slots = 6, P = PANEL_SIZES[size], foup = foupGeometry({ size, slots, pitch: 50 }), pitch = val(S.loadPort.pitch);
  const lpX = [-pitch / 2, pitch / 2], robotZ = 640;
  // 手臂：手腕到盤中心 palm；縮回時盤中心在旋轉軸前方 home（前角與手腕後緣的迴轉半徑大約相等）
  const palm = P.panelD / 2 + 185, home = 60, dockZ = -foup.d / 2;
  const reachLP = robotZ - (dockZ + foup.panelZ), reachST = 800;
  const front = Math.hypot(P.panelW / 2, home + P.panelD / 2), rear = palm - home + 45;
  const stage = { x: lpX[1] + reachST, z: robotZ, y: val(S.stage.planeH) };
  return {
    size, slots, panel: P, foup, lpX, lpH: LOAD_PORT.loadH, lpDepth: P.lpDepth, robotZ, palm, home, reachLP, reachST,
    swing: Math.max(front, rear), mast: 592, stage,
    efem: { x0: -880, x1: 1620, z0: 0, z1: val(S.efem.depth), h: val(S.efem.height), post: 60, wallT: 6 },
    hands: { A: 187, B: 0 },                                             // 上手（取未加工盤）與下手（取完工盤）的吸附面高度差
    agvZ: -(P.lpDepth - 119) - 416, park: [-2500, 2500], robotHomeX: 0,
    // SCARA：底座在 Tray 平台與製程設備之間，零位朝 −Z；上視相機在底座左側，後段設備的載台伸到底座左後方收料
    scara: { x: 1150, y: 1075, z: 1060 }, up: { x: 800, z: 1080, lens: 1075 + 270 - 110 - val(S.piece.t) - optics(val(S.cam.upF)).wd }, table: { x0: 690, x1: 1380, z0: 965, z1: 1425, y: 760 },
    tool: { x: 1010, y: 1060, load: 1350, work: 1950, x0: 510, x1: 1510, z0: 1560, z1: 2760, h: 2000, open: { w: 230, y0: 985, y1: 1175 } },
  };
}
// Tray 盤座標：原點在盤中心、底面；X 沿 510 邊、Z 沿 515 邊。料件長邊沿 Z
export const TRAY = (() => {
  const t = S.tray, w = val(S.piece.w) + 2 * val(t.gap), l = val(S.piece.l) + 2 * val(t.gap), nc = val(t.cols), nr = val(t.rows), pockets = [];
  for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) pockets.push({ x: (c - (nc - 1) / 2) * val(t.pitchX), z: ((nr - 1) / 2 - r) * val(t.pitchZ), r: 0 });
  // 兩個基準點在欄與欄之間的肋條末端，相距約 497 mm；ID 碼在第一個基準點旁
  return { W: PANEL_SIZES['510'].panelW, D: PANEL_SIZES['510'].panelD, h: val(t.h), floor: val(t.floor), pw: w, pl: l, n: nc * nr, nc, nr, pockets, marks: [{ x: -80, z: 235, r: 0 }, { x: 80, z: -235, r: 0 }] };
})();
export const pieceMass = () => val(S.piece.w) * val(S.piece.l) * val(S.piece.t) * 1e-3 * val(S.piece.density) * 1e-3;
export const trayMass = () => (TRAY.W * TRAY.D * TRAY.h - TRAY.n * TRAY.pw * TRAY.pl * (TRAY.h - TRAY.floor)) * 1e-3 * val(S.tray.density) * 1e-3;
export const loadedMass = () => trayMass() + TRAY.n * pieceMass();
export const TINE = { x: 130, w: 50, pad: 20 };                            // fork 兩指的中心、寬度、吸附墊寬

// 槽距扣掉盤高、fork 與兩側安全間隙後的餘裕（≥ 0 才放得下）
export const slotSpare = (pitch, h = TRAY.h) => pitch - h - (val(S.robot.forkT) + 2 * val(S.robot.clearance));

// ---------------------------------------------------------------- 視覺：放大率、工作距離、像素
export const optics = f => { const [fw, fh] = val(S.cam.fov), [pw, ph] = val(S.cam.px), p = val(S.cam.pitch) / 1000, m = ph * p / fh; return { m, wd: f * (1 + 1 / m), px: Math.max(fw / pw, fh / ph), vfov: 2 * Math.atan(fh / 2 / (f * (1 + 1 / m))) / D2R }; };

// 誤差預算：料件放回凹槽時對槽邊的最大偏差（各項直接相加的最壞情況、平方和開根號的統計值）。
// 沒有相機時走固定座標：Tray 盤本身的放置偏差在取料、放回時相同，會抵消，所以不列；料件的鬆動與在設備裡的位移不會抵消
export function budget(gap = val(S.tray.gap), vision = true) {
  const e = S.err, lever = val(S.piece.l) / 2;
  const rows = vision
    ? [['下視量測（凹槽位置）', val(e.down)], ['上視量測（料件在吸嘴上的偏移）', val(e.up)], ['相機與手臂的校正殘差', val(e.calib)], ['手臂重複精度', val(e.repeat)], ['釋放時的滑動', val(e.slip)], [`角度殘差 ${val(e.ang)}°（換算到料件角落）`, lever * val(e.ang) * D2R]]
    : [['料件送來時在凹槽內的偏移（最多靠到槽邊）', gap], ['料件在後段設備裡的位移', val(e.work)], [`料件在後段設備裡的角度變化 ${val(e.workR)}°（換算到料件角落）`, lever * val(e.workR) * D2R], ['手臂重複精度', val(e.repeat)], ['四次吸取與釋放的滑動', 4 * val(e.slip)]];
  const worst = rows.reduce((a, r) => a + r[1], 0), rss = Math.sqrt(rows.reduce((a, r) => a + r[1] ** 2, 0));
  return { rows, worst, rss, left: gap - worst };
}

// ---------------------------------------------------------------- 平面姿態（世界 XZ 平面，r 是繞 Y 的角度 rad）：compose(a, b) 是把 b（在 a 座標裡）換到外層
export const compose = (a, b) => { const c = Math.cos(a.r), s = Math.sin(a.r); return { x: a.x + b.x * c + b.z * s, z: a.z - b.x * s + b.z * c, r: a.r + b.r }; };
export const inverse = a => { const c = Math.cos(a.r), s = Math.sin(a.r); return { x: -a.x * c + a.z * s, z: -a.x * s - a.z * c, r: -a.r }; };
// 料件在凹槽座標的偏差 e → 四個角到槽邊的最小間隙（負值＝碰到槽邊）
export function edgeGap(e) {
  const a = val(S.piece.w) / 2, b = val(S.piece.l) / 2, c = Math.abs(Math.cos(e.r)), s = Math.abs(Math.sin(e.r));
  return Math.min(TRAY.pw / 2 - Math.abs(e.x) - (a * c + b * s), TRAY.pl / 2 - Math.abs(e.z) - (a * s + b * c));
}

// ---------------------------------------------------------------- 軸的移動時間：五次 S 曲線（core/anim/track.js 的 smooth），峰值速度 1.875·d/T、峰值加速度 5.774·d/T²
export const PEAK = { v: 1.875, a: 10 / Math.sqrt(3) };
export const moveTime = (d, { v, a }) => d < 1e-9 ? 0 : Math.max(PEAK.v * d / v, Math.sqrt(PEAK.a * d / a));
export const peakAcc = (d, t) => t > 0 ? PEAK.a * d / t ** 2 : 0;
export const peakVel = (d, t) => t > 0 ? PEAK.v * d / t : 0;

// 側欄參數表
export const PARAM_ROWS = [
  ['Tray 盤外形', () => pub(`${TRAY.W}×${TRAY.D}×${TRAY.h}`, 'mm', '長寬同 510×515 面板；盤高是假設值')], ['Tray 盤圖面', () => S.tray.drawing], ['凹槽', () => est(`${TRAY.nc} 欄 × ${TRAY.nr} 列`, '')],
  ['料件尺寸', () => est(`${val(S.piece.l)}×${val(S.piece.w)}×${val(S.piece.t)}`, 'mm')], ['料件對凹槽單邊間隙', () => S.tray.gap], ['料件可吸範圍', () => S.piece.top],
  ['滿載 Tray 盤質量', () => calc(+loadedMass().toFixed(2), 'kg')], ['槽數／槽距', L => pub(`${L.slots} 槽／${L.foup.pitch}`, 'mm')], ['FOUP 介面尺寸', () => S.foup.interface],
  ['Load Port 開門／關門', () => pub(`${val(S.loadPort.open)}／${val(S.loadPort.close)}`, 's')], ['Load Port 額定', () => S.loadPort.rated],
  ['面板機器人重複精度', () => ({ ...S.robot.repeat, v: '±' + val(S.robot.repeat) })], ['每臂額定負載', () => S.robot.rated],
  ['相機視野', () => ({ ...S.cam.fov, v: val(S.cam.fov).join('×') })], ['像素解析度', () => calc(+optics(val(S.cam.downF)).px.toFixed(3), 'mm/px')],
  ['下視／上視量測誤差', () => est(`±${val(S.err.down)}／±${val(S.err.up)}`, 'mm', S.err.down.note)], ['手臂重複精度', () => ({ ...S.err.repeat, v: '±' + val(S.err.repeat) })],
  ['後段設備加工時間', L => est(L.process, 's', S.tool.process.note)], ['後段設備介面', () => S.tool.iface], ['潔淨度目標', () => S.efem.iso], ['場地面積、走道', () => S.site.area],
];
