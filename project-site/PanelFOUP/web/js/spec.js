// 本站的全部參數：產品、製程時間、質量、速度與站位都從這裡取，其他檔案不寫數字常數（場景細部造型除外）。
// 每一項 { v 值, unit, src 來源, note }。來源四種：公開規格／試算／示意／待確認；v 是 null 就是待確認，畫面顯示「待確認」，不可當成 0。
import { foupGeometry, LOAD_PORT } from '@core/models/panel.js';

const pub = (v, unit, note = '') => ({ v, unit, src: '公開規格', note });
const est = (v, unit, note = '') => ({ v, unit, src: '示意', note });
const calc = (v, unit, note = '') => ({ v, unit, src: '試算', note });
const tbd = (unit = '', note = '') => ({ v: null, unit, src: '待確認', note });
export const G0 = 9.81;

export const SPEC = {
  product: {
    empty: pub(25, 'kg', '12 槽成品空重（公開範圍 19～25 kg 取上限）'),
    shell: est(12, 'kg', '殼體單件，待客戶 BOM'), door: est(4, 'kg', '門單件，待客戶 BOM'), comb: est(1.6, 'kg', '支撐齒排單支'),
    box: est(2, 'kg', '包裝箱'), scale600: tbd('', '600×600 用 FOUP 沒有公開外形，畫面由 510 用外形等比放大（示意）；薄殼件的質量依外形表面積比放大試算'),
    material: pub('PC／導電 PC', '', '殼體與門'), slots: pub(12, '槽', '槽距 25 mm'),
  },
  demand: { daily: tbd('顆／日', '日產量目標未定：只算設備能力，不和需求比較'), hours: tbd('小時／日', '每日可用工時') },
  mould: {
    shellCycle: est(240, 's', '殼體射出週期，待模流分析或客戶'), doorCycle: est(120, 's', '門射出週期'),
    tonnage: pub('2,000–3,000', '噸級', '殼體用二板式射出機（公開射出資料）；門用機台待確認'),
    cond: pub('280–300／100–120', '°C', '熔膠溫度／模溫；除濕乾燥 3～5 小時（公開射出資料，僅說明）'),
    open: est(6, 's', '開模'), close: est(6, 's', '合模'),
  },
  z1: { degate: est(40, 's', '定位＋切除澆口'), cool: est(600, 's', '治具上靜置冷卻整形'), coolN: est(3, '工位', '殼體、門各 3 工位'), measure: est(90, 's', '尺寸量測，每件') },
  z2: { wash: est(180, 's', '每批（1 殼體＋1 門）'), drain: est(60, 's', '風刀除液'), dry: est(900, 's', '真空乾燥，每批'), dryN: est(4, '腔', '真空乾燥腔數'), window: est(30, 's', '傳遞窗換氣') },
  z3: {
    screw: est(4, 's', '每鎖一點'), flipLock: est(16, 's', '每組 4 點鎖附'), gasket: est(110, 's', '人工：門框墊圈'), filter: est(100, 's', '人工：濾網與 purge 接頭'),
    latch: est(90, 's', '人工：門 latch 細件'), latchLock: est(24, 's', '門蓋板自動鎖附'), rfid: est(20, 's', '貼附＋讀取驗證'), lock: est(3, 's', '合門後上鎖'),
  },
  z4: {
    leak: est(120, 's', '充氣、穩壓、量壓降'), func: est(60, 's', 'latch 開鎖、取門、裝回、上鎖'), lpOpen: pub(20, 's', 'Load Port 開門（含 mapping）'), lpClose: pub(15, 's', 'Load Port 關門'),
    lpHandle: est(4.5, 's', 'docking＋夾持（單程）'), pack: est(90, 's', '人工：潔淨袋＋裝箱'), lpRated: est(60, 'kg', 'Load Port 載台額定'),
  },
  robot: {
    use: est(0.7, '', '動作時間用型錄最高關節速度的 70%'), line: est(700, 'mm/s', '直線進出的速度上限'), near: est(220, 'mm/s', '接觸前後的速度上限'), grip: est(0.6, 's', '建立／破除真空'),
    toolBig: est(9, 'kg', '殼體、成品用吸盤夾爪'), toolDoor: est(3, 'kg', '門用吸盤夾爪'), toolComb: est(4, 'kg', '齒排夾爪＋鎖附軸'),
    vacuum: est(60, 'kPa', '吸盤工作真空度'), mu: est(0.5, '', '吸盤對 PC 的摩擦係數'), acc: est(6, 'm/s²', '搬運時的合成加速度上限（估算用）'), sf: est(2, '倍', '吸附力安全係數門檻'), dyn: est(1.5, '倍', '手腕靜態力矩的動態係數'),
  },
  move: { conv: est(300, 'mm/s', '輸送線'), acc: est(500, 'mm/s²', '輸送線加速度'), shuttle: est(600, 'mm/s', '穿梭車'), lift: est(120, 'mm/s', '回流升降'), agv: est(700, 'mm/s', 'AGV'), chamber: est(4, 's', '腔門開或關'), mu: est(0.3, '', '殼體對載具墊塊的摩擦係數'), stopTime: est(0.1, 's', '急停的減速時間'), stopGap: est(6, 'mm', '載具與托盤擋塊到殼體的間隙') },
  site: { iso: tbd('', '無塵室等級'), area: tbd('m²', '廠房平面與無塵室面積'), staff: tbd('人', '無塵室可配置人數') },
};
export const val = o => o?.v;

// ---------------------------------------------------------------- 站別（節拍表、側欄、檢查共用）：n＝並行工位數，mode：自動／人工／既有
export const ZONES = ['射出後段', '清洗乾燥', '無塵室組裝', '測試包裝'];
const u = (id, zone, name, mode, n = 1) => ({ id, zone, name, mode, n });
export const UNITS = {
  immS: u('1-1', 0, '殼體射出機', '既有'), R1: u('1-2', 0, '殼體取出與搬運 R1', '自動'), degS: u('1-3', 0, '殼體去澆口', '自動'), coolS: u('1-4', 0, '殼體冷卻整形', '自動', val(SPEC.z1.coolN)), measS: u('1-5', 0, '殼體尺寸量測', '自動'), ngS: u('1-6', 0, '殼體 NG 料車', '自動'),
  immD: u('1-7', 0, '門射出機', '既有'), R2: u('1-8', 0, '門取出與搬運 R2', '自動'), degD: u('1-9', 0, '門去澆口', '自動'), coolD: u('1-10', 0, '門冷卻整形', '自動', val(SPEC.z1.coolN)), measD: u('1-11', 0, '門尺寸量測', '自動'), ngD: u('1-12', 0, '門 NG 料車', '自動'),
  load: u('2-1', 1, '上清洗載具', '自動', 2), wash: u('2-2', 1, '濕洗', '自動'), drain: u('2-3', 1, '除液', '自動'), shuttle: u('2-4a', 1, '載具穿梭車', '自動'), dry: u('2-4', 1, '真空乾燥', '自動', val(SPEC.z2.dryN)), window: u('2-5', 1, '傳遞窗', '自動'),
  R3: u('3-1', 2, '殼體上托盤 R3', '自動'), comb: u('3-2', 2, '支撐齒排安裝 R4', '自動'), flip: u('3-3', 2, '底板與凸緣鎖附', '自動'), gasket: u('3-4', 2, '墊圈安裝', '人工'), filter: u('3-5', 2, '濾網與 purge 接頭', '人工'),
  latch: u('3-6a', 2, '門 latch 細件', '人工'), latchLock: u('3-6b', 2, '門蓋板鎖附', '自動'), rfid: u('3-7', 2, 'RFID 貼附讀取', '自動'), close: u('3-8', 2, '合門 R5', '自動'),
  R6: u('4-0', 3, '成品搬運 R6', '自動'), leak: u('4-1', 3, '氣密測試', '自動'), func: u('4-2', 3, '門開閉功能測試', '自動'), lp: u('4-3', 3, 'Load Port 相容測試', '自動'), repair: u('4-4', 3, 'NG 返修', '人工'), pack: u('4-5', 3, '包裝', '人工'), ship: u('4-6', 3, '出貨', '自動'),
};

// ---------------------------------------------------------------- 配置（mm；+X 是前排的流向，+Y 上；前排 z≈0 是射出與清洗，後排 z>3000 是無塵室，往 −X 流回左側出貨）
export function layoutOf({ size = '510' } = {}) {
  const F = foupGeometry({ size, slots: 12, pitch: 25 }), { w, d, h, shellTop } = F, dw = 2 * F.door.x, dh = F.door.y1 - F.door.y0;
  const H = 700, roll = 640, low = 180, cz = 30, big = size === '600';         // H 工作高度、roll 輸送面、low 下層回流面、cz 殼體底面在 FOUP 座標的高度
  const sh = (x, z, yaw, y = H) => ({ pos: [x, y - cz, z], yaw });              // 殼體站位：殼體底面放在 y
  const dr = (x, z, yaw, y = H) => ({ pos: [x, y + 32, z], yaw, flat: true });  // 門站位：平放、外側朝上，原點在外側面
  const pull = d + 20, carS = -400, carD = 430;
  const P = i => 14000 - 1350 * i, zA = 5200, zD = 7400, rp = 500;
  const zc = big ? 895 : 860, standTop = 760, px = w / 2 + 40, pz = d / 2 + 40, pal = { x: 4100, z: 4600, size: big ? 1620 : 1400, h: 150 };
  return {
    standTop, standBase: k => standTop + 60 + (2 - k) * 30, standFlange: k => standTop + 38 + (2 - k) * 38,                       // 料架上第 k 片底板（翻面）的吸附面、第 k 片凸緣的頂面
    palletPos: j => [pal.x + (j % 2 ? 1 : -1) * px, pal.h + 20, pal.z + (j < 2 ? -1 : 1) * pz], agvPal: big ? 1290 : 1180,
    size, F, w, d, h, shellTop, dw, dh, H, roll, low, cz, pull, kg: big ? (706 * 729 + 706 * 515 + 729 * 515) / (600 * 620 + 600 * 438 + 620 * 438) : 1,
    R: { R1: { pos: [0, rp, -450], yaw: -140 }, R2: { pos: [4300, rp, 1150], yaw: 0 }, R3: { pos: [15900, rp, 5400], yaw: 180 }, R4: { pos: [P(1), rp, 6700], yaw: 0 }, R5: { pos: [6600, rp, 6400], yaw: 180 }, R6: { pos: [4300, rp, 6500], yaw: 180 } },
    mouldS: { x: 0, y: 1250, z: -2650, open: 2 * d + 120, x0: -pull / 2 }, mouldD: { x: 4300, y: 1120, z: 2400, open: 760, x0: -320 },
    st: {
      degS: sh(-1750, -870, 0), measS: sh(-1750, 50, 0), coolS0: sh(-1250, 1100, 90), coolS1: sh(-400, 1100, 90), coolS2: sh(450, 1100, 90), ngS: sh(1300, 1100, 90),
      degD: dr(5180, 1420, 0), measD: dr(3420, 900, 0), ngD: dr(3420, 1420, 0), coolD0: dr(5180, zc, 0, 560), coolD1: dr(5180, zc, 0, 780), coolD2: dr(5180, zc, 0, 1000),
      leak: { pos: [2500, H, big ? 6060 : 5900], yaw: 0 }, func: { pos: [2400, H, 7050], yaw: 0 }, repair: { pos: [4700, H, 8500], yaw: 0 }, pack: { pos: [5900, H, big ? 8035 : 8000], yaw: 0 },
    },
    measOut: 1150, coolIn: 760, carS, carD, carL: 1620, carW: 800, carT: 60,
    line: { W0: 1750 - carS, WD: 4300 - carD, wash: 6500, drain: 8500, S: 10600, dryX: [10600, 10600, 12500, 12500], dryZ: [-1350, 1350, -1350, 1350], winX: 14500, winZ: 2400, U: 4200 },
    P, zA, zD, D: { D0: 15000, latch: 10700, lock: 9400, q2: 8560, q1: 7780, end: 7000 },
    lp: { x: 3200, z: 8100 + d / 2, y: LOAD_PORT.loadH }, flipY: 1480, stackZ: 6130, flangeZ: 6610,
    pallet: pal, box: { w: w + 60, d: d + 60, h: h + 70 },
    clean: { x0: 1400, x1: 17000, z0: 3000, z1: 9900 }, trans: { x0: 5450, x1: 15500, z0: -2600, z1: 3000 }, general: { x0: -4200, x1: 5450, z0: -4100, z1: 3000 },
  };
}

// 側欄參數表
const S = SPEC;
export const PARAM_ROWS = [
  ['FOUP 外形', L => L.size === '510' ? pub(`${L.w}×${L.d}×${L.h}`, 'mm', '公開產品規格') : est(`${L.w}×${L.d}×${L.h}`, 'mm', S.product.scale600.note)], ['600×600 用外形', () => S.product.scale600], ['成品空重', L => L.size === '510' ? S.product.empty : calc(+(val(S.product.empty) * L.kg).toFixed(1), 'kg', '依外形表面積比放大')],
  ['殼體／門質量', L => est(`${(val(S.product.shell) * L.kg).toFixed(1)}／${(val(S.product.door) * L.kg).toFixed(1)}`, 'kg')], ['結構材料', () => S.product.material],
  ['射出機（殼體）', () => S.mould.tonnage], ['熔膠／模溫', () => S.mould.cond], ['射出週期（殼體／門）', () => est(`${val(S.mould.shellCycle)}／${val(S.mould.doorCycle)}`, 's')],
  ['冷卻整形', () => est(`${val(S.z1.cool)} s × ${val(S.z1.coolN)}`, '工位')], ['尺寸量測', () => S.z1.measure], ['濕洗／除液', () => est(`${val(S.z2.wash)}／${val(S.z2.drain)}`, 's')], ['真空乾燥', () => est(`${val(S.z2.dry)} s × ${val(S.z2.dryN)}`, '腔')],
  ['墊圈／濾網（人工）', () => est(`${val(S.z3.gasket)}／${val(S.z3.filter)}`, 's')], ['氣密／門功能', () => est(`${val(S.z4.leak)}／${val(S.z4.func)}`, 's')], ['Load Port 開／關門', () => pub(`${val(S.z4.lpOpen)}／${val(S.z4.lpClose)}`, 's')], ['包裝（人工）', () => S.z4.pack],
  ['手臂速度使用率', () => est(val(S.robot.use) * 100, '%')], ['日產量目標', () => S.demand.daily], ['每日工時', () => S.demand.hours], ['無塵室等級', () => S.site.iso], ['廠房面積', () => S.site.area], ['無塵室人數上限', () => S.site.staff],
];
