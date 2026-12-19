// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」。
// 鋁基即時產氫 5 kW 發電系統（雙槽交替不中斷供氣）的一個完整故事：
//   待命 → 市電中斷（T+0）→ 黃金 60 秒啟動（PLC 自檢、A 槽注水產氫、燃料電池吹掃暖機、T+60 接管負載）→ 穩態運轉（縮時）
//   → B 槽預啟動（注水、自我加壓到與緩衝桶壓力匹配）→ 併聯交棒 → A 槽退場（洩壓、排渣到廢液桶、清洗）→ 人員換燃料匣 → A 槽抽真空除氧、待命。
// 所有狀態只由時間 t 決定（core 時間軸 createTimeline）；製程數值是示意值，依據寫在 layout.js 的 PROC。
import * as THREE from 'three';
import { createTimeline, smooth } from '@core/anim/track.js';
import { floor } from '@core/geom/environment.js';
import { SKID, RX, VESSEL as VS, CART, PROC, OP, FC, NL_PER_CART, BUF, SEP, CARTDOLLY, CTRL, IBC } from './layout.js';
import { createSkid } from './skid.js';
import { createReactor } from './reactor.js';
import { createCartridge } from './cartridge.js';
import { createPlant } from './plant.js';
import { createPowerRack } from './power.js';
import { createIbc, createCartDolly } from './outside.js';
import { operator } from '@core/models/people.js';
import { createElectrical } from './electrical.js';
import { createFieldWiring } from './field-wiring.js';
import { solidMeshes } from '@core/electrical/cable-routing.js';
import { REF } from './refs.js';
import { tagPart as tagPartCore } from '@core/models/parts.js';

export const STATIONS = ['待命', '黃金 60 秒啟動', '穩態運轉', 'B 槽預啟動', '併聯交棒', 'A 槽退場排渣', '人員換匣', 'A 槽除氧待命'];
const STEP = t => (t > 0 ? 1 : 0), LIN = t => t;
const lerp = (a, b, k) => a + (b - a) * k;

export function createProject({ scene }) {
  floor(scene, { size: [6400, 5600], cell: 250 });
  const skid = createSkid(scene);
  const R = { A: createReactor(skid.group, 'A', RX.A), B: createReactor(skid.group, 'B', RX.B) };
  const plant = createPlant(skid, R);
  const rack = createPowerRack(scene);
  const ibc = createIbc(scene);
  const dolly = createCartDolly(scene);
  const op = operator.create(); scene.add(op.root);   // core 作業員（1.24.0 從本站 outside.js 收進 core）
  const elec = createElectrical(scene, skid);
  const fieldWiring = createFieldWiring(skid, R, plant);
  // 燃料匣：A 槽原匣、A 槽新匣（在台車上）、B 槽匣
  const carts = { cA0: createCartridge('cartridge A-1'), cA1: createCartridge('cartridge A-2 (new)'), cB0: createCartridge('cartridge B-1') };
  const cartGroup = new THREE.Group(); cartGroup.name = 'cartridges'; scene.add(cartGroup);
  for (const c of Object.values(carts)) cartGroup.add(c.root);
  tagParts({ skid, R, plant, rack, dolly, elec });

  // ================================================================ 時間軸
  const tl = createTimeline();
  const seat = k => ({ x: RX[k].x, y: CART.bottom + .5, z: RX[k].z });
  const fresh = dolly.slot('fresh'), spent = dolly.slot('spent');
  const clk = tl.track('clk', { s: -2 });
  const grid = tl.track('grid', { mains: 'on' });
  const plc = tl.track('plc', { mode: 'standby' });
  const rx0 = { P: PROC.vac, T: 25, level: VS.coneTip, rate: 0, heat: 0, cool: 0, pid: 0, win: 0, drain: 0, vac: 0, vent: 0, out: 0, ring: 0, lid: 0, lamp: 'yellow' };
  const sl = { A: tl.track('slA', { v: 0 }), B: tl.track('slB', { v: 0 }) };          // 槽內氫氧化鋁濁度（慢變量，獨立一條軌）
  const A = tl.track('A', { ...rx0 }), B = tl.track('B', { ...rx0 });
  const buf = tl.track('buf', { P: PROC.pBuf });
  const fc = tl.track('fc', { state: 'off', kw: 0, h2: 0, bat: 100, code: 0 });
  const peri = tl.track('peri', { on: 0, rot: 0 });
  const vacP = tl.track('vacPump', { on: 0 });
  const drainP = tl.track('drainPump', { on: 0 });
  const sepD = tl.track('sepDrain', { on: 0 });
  const tank = tl.track('tank', { level: .92 });
  const ibcT = tl.track('ibc', { level: .42 });
  const doors = tl.track('doors', { uA: 0 });
  const cA0 = tl.track('cA0', { ...seat('A'), fuel: 1 }), cA1 = tl.track('cA1', { x: fresh[0], y: fresh[1], z: fresh[2], fuel: 1 }), cB0 = tl.track('cB0', { ...seat('B'), fuel: 1 });
  const opT = tl.track('op', { x: OP.home[0], z: OP.home[1], yaw: -Math.PI / 2, walk: 0, moving: 0, bend: 0, hand: 'none', hold: '' });
  const btn = tl.track('btn', { lidPermit: 0, reset: 0 });
  // 蠕動泵運轉一段：轉子角度累加（每秒 1.5 轉）、純水槽液位下降
  const periRun = (at, dur, dTank) => { peri.add(dur, { on: 1, rot: peri.state.rot + dur * 1.5 * Math.PI * 2 }, { at, ease: LIN }); peri.add(0, { on: 0 }); tank.add(dur, { level: tank.state.level - dTank }, { at, ease: LIN }); };
  const refill = (at, dur, to = .92) => tank.add(dur, { level: to }, { at, ease: LIN });
  const on = (track, at, dur, key = 'on') => { track.add(0, { [key]: 1 }, { at }); track.add(0, { [key]: 0 }, { at: at + dur }); };

  // ---------------------------------------------------------------- S0 待命（0～2 s）
  const T0 = 2;
  plc.add(T0, {}, { action: '系統待命', sub: '兩槽燃料匣已裝妥並抽真空 −0.9 barg（除氧）；緩衝桶保壓 5.0 barg；關鍵負載由市電供電', station: 0, ease: STEP });
  clk.add(T0, { s: 0 }, { ease: LIN });
  // ---------------------------------------------------------------- S1 黃金 60 秒（T+0 = 2 s，1:1 實時）
  clk.add(60, { s: 60 }, { ease: LIN });
  grid.add(0, { mains: 'off' }, { at: T0, action: '市電中斷（T+0 s）', sub: 'UPS 瞬間接手 4 kW 關鍵負載（AI 伺服器，以 IT8010 電子負載模擬）；本系統收到啟動訊號', station: 1 });
  plc.add(3, { mode: 'check' }, { at: T0 + 1, action: 'PLC 喚醒自檢（T+1 s）', sub: '黑啟動 24 V／10 Ah 鋰鐵電池供電；檢查閥門位置、液位開關、鎖環開關與各點壓力', station: 1, ease: STEP });
  plc.add(0, { mode: 'run' });
  fc.add(0, { state: 'start' }, { at: T0 + 2, action: '燃料電池啟動程序（T+2 s）', sub: '乾接點遙控起停、48 V 啟動電池供電；鼓風機吹掃、暖機（狀態燈 0.4 s 週期閃爍）；吹掃用氫取自緩衝桶', station: 1 });
  fc.add(43, { h2: 4, bat: 92 }, { ease: LIN });
  // A 槽：注水（錐段快、直段慢）、加熱、反應、壓力建立
  const tFill = T0 + 5;
  A.add(0, { win: 1, heat: 1, lamp: 'green' }, { at: tFill, action: 'A 槽注水（T+5 s）', sub: '蠕動泵經切線進水口定量注水，錐底形成渦流；加熱包升溫', station: 1 });
  A.add(5, { level: 700, T: 31 }, { ease: LIN });
  A.add(15, { level: VS.waterRun, T: 42, rate: .3, P: 1.2 }, { ease: LIN, action: '鋁水反應開始', sub: '水淹過燃料匣鋁板：2Al + 6H₂O → 2Al(OH)₃ + 3H₂，放熱', station: 1 });
  A.add(0, { win: 0 });
  periRun(tFill, 20, .66); refill(tFill + 22, 30);
  A.add(5, { P: PROC.pBuf + .05, T: 47, rate: .55 }, { ease: LIN });
  const tMerge = A.t;   // T+30
  A.add(0, { out: 1 }, { action: '產氫壓力建立（T+30 s）', sub: `A 槽 ${(PROC.pBuf + .05).toFixed(2)} barg ≥ 緩衝桶 ${(PROC.pBuf - .05).toFixed(2)} + 0.1 bar（壓差 ≤ 0.2）：開 XV-A1 併入緩衝罐，系統待命`, station: 1 });
  A.add(8, { heat: 0, T: 54, rate: .75, P: PROC.pBuf + .05, cool: .15 }, { ease: LIN, action: '停止加熱', sub: '反應自持放熱（54 °C）；比例閥開始供冷卻水', station: 1 });
  A.add(T0 + 60 - A.t, { T: 60, rate: 1, cool: .42, pid: 1, P: PROC.pBuf + .05 }, { ease: LIN });
  fc.add(0, { state: 'run' }, { at: T0 + 45 });
  fc.add(15, { kw: PROC.loadKw, h2: PROC.h2Lpm4k, bat: 90 }, { ease: LIN, action: '負載由 UPS 轉到燃料電池（T+45～60 s）', sub: `T+60 s 穩定輸出 ${PROC.loadKw.toFixed(1)} kW（淨連續 4 kW、尖峰 5 kW），UPS 負載歸零`, station: 1 });
  buf.add(tMerge - T0, { P: PROC.pBuf - .05 }, { at: T0, ease: LIN });
  buf.add(6, { P: PROC.pBuf }, { ease: LIN });
  cA0.add(T0 + 60 - (tFill + 5), { fuel: .985 }, { at: tFill + 5, ease: LIN });
  // ---------------------------------------------------------------- S2 穩態運轉（縮時：26 s ↔ 22 分鐘）
  const t2 = T0 + 60, t3 = t2 + 26;
  clk.add(t3 - t2, { s: 60 + 22 * 60 }, { ease: LIN });
  A.add(0, {}, { at: t2, action: '穩態運轉（縮時 ×51）', sub: '溫度 PID 60 ± 2 °C（比例閥調冷卻水）、緩衝桶 5.0 ± 0.1 barg、MFC 62 L/min、燃料電池 4.0 kW', station: 2 });
  cA0.add(t3 - t2, { fuel: .27 }, { at: t2, ease: LIN });
  sl.A.add(t3 - t2, { v: .55 }, { at: t2, ease: LIN });
  // 動態換水：排出部分熱水 → 補入常溫純水
  const tDw = t2 + 8;
  A.add(0, { drain: 1, vent: 0 }, { at: tDw, action: '動態換水（排熱水）', sub: 'XV-A5 開、出水泵送出約 8 L 熱水到廢液桶（取代大型散熱排，無風扇噪音）', station: 2 });
  A.add(3, { level: VS.waterRun - 110, cool: .25 }, { ease: LIN });
  A.add(0, { drain: 0, win: 1 }, { action: '動態換水（補純水）', sub: 'XV-A4 開，蠕動泵補入常溫純水；反應溫度短暫下降後由 PID 拉回', station: 2 });
  A.add(4, { level: VS.waterRun, T: 59.2, cool: .2 }, { ease: LIN });
  A.add(0, { win: 0 });
  A.add(5, { T: 60, cool: .42 }, { ease: LIN });
  on(drainP, tDw, 3); periRun(tDw + 3, 4, .13); refill(tDw + 8, 6);
  ibcT.add(3, { level: ibcT.state.level + .008 }, { at: tDw, ease: LIN });
  sepD.add(0, { on: 1 }, { at: t2 + 18, action: '分離器自動排水', sub: '氣液分離器收集的冷凝水排到排液總管（防止液態水霧進入電堆）', station: 2 }); sepD.add(1.2, {}, { ease: STEP }); sepD.add(0, { on: 0 });
  // ---------------------------------------------------------------- S3 B 槽預啟動（縮時 ×10）
  const t4 = t3 + 24;
  clk.add(t4 - t3, { s: 60 + 22 * 60 + 240 }, { ease: LIN });
  B.add(3, {}, { at: t3, action: 'B 槽預啟動', sub: 'A 槽燃料剩 27 %（約 8 分鐘）：B 槽確認真空保持 −0.9 barg（洩漏檢查）', station: 3, ease: STEP });
  B.add(0, { win: 1, heat: 1 }, { action: 'B 槽注水加熱', sub: '蠕動泵經切線進水口注水、加熱包升溫', station: 3 });
  B.add(2, { level: 700, T: 30 }, { ease: LIN });
  B.add(4, { level: VS.waterRun, T: 38, rate: .25, P: .6 }, { ease: LIN });
  B.add(0, { win: 0 });
  periRun(t3 + 3, 6, .66); refill(t3 + 10, 12);
  B.add(4, { P: 3.2, T: 48, rate: .55 }, { ease: LIN, action: 'B 槽自我加壓', sub: '出口閥關閉，產氫累積壓力；液面上方是氫氣，不與緩衝桶相通', station: 3 });
  B.add(7, { P: PROC.pBuf - .05, T: 56, rate: .75, heat: 0, cool: .2 }, { ease: LIN });
  B.add(4, {}, { action: '壓力匹配檢查', sub: `|P_B − P_緩衝| = 0.05 bar ≤ ${PROC.mergeDp} bar → 允許併入（消除切換瞬間的壓力驟降）`, station: 3, ease: STEP });
  cA0.add(t4 - t3, { fuel: .12 }, { at: t3, ease: LIN });
  A.add(t4 - t3, { rate: .6 }, { at: t3, ease: LIN }); sl.A.add(t4 - t3, { v: .7 }, { at: t3, ease: LIN });
  // ---------------------------------------------------------------- S4 併聯交棒
  const t5 = t4 + 12;
  clk.add(t5 - t4, { s: 60 + 22 * 60 + 360 }, { ease: LIN });
  B.add(0, { out: 1, lamp: 'green' }, { at: t4, action: '併入供氣（並聯）', sub: 'XV-B1 開：A＋B 同時向燃料電池供氣；後端壓力波動 < 5 %', station: 4 });
  B.add(t5 - t4, { rate: 1, T: 60, pid: 1, cool: .42, P: PROC.pBuf + .05 }, { ease: LIN });
  A.add(t5 - t4, { rate: .3 }, { at: t4, ease: LIN }); sl.A.add(t5 - t4, { v: .75 }, { at: t4, ease: LIN });
  sl.B.add(60, { v: .35 }, { at: t4 - 6, ease: LIN });
  cA0.add(t5 - t4, { fuel: .08 }, { at: t4, ease: LIN });
  cB0.add(t5 - t4, { fuel: .99 }, { at: t4 - 13, ease: LIN });
  // ---------------------------------------------------------------- S5 A 槽退場：關出口、洩壓、排渣、清洗（1:1）
  const t6 = t5 + 28, tEnd = t6 + 52;
  A.add(0, { out: 0, heat: 0, pid: 0, lamp: 'redBlink' }, { at: t5, action: 'A 槽退場', sub: 'XV-A1 關、停止反應；冷卻水全開降溫；狀態燈紅閃，提示維護（B 槽單獨供氣）', station: 5 });
  A.add(4, { rate: 0, cool: 1, T: 52 }, { ease: LIN });
  A.add(0, { vent: 1 }, { action: '洩壓', sub: 'XV-A7 開：槽內殘餘氫氣經排放總管由屋頂排氣管排到室外', station: 5 });
  A.add(5, { P: 0, T: 48 }, { ease: LIN });
  A.add(0, { drain: 1 }, { action: '快速排渣', sub: 'XV-A5 開、出水泵把氫氧化鋁泥漿送進 1000 L 廢液桶；60° 倒錐底＋渦流不留死角', station: 5 });
  A.add(10, { level: VS.coneTip, T: 44 }, { ease: LIN });
  on(drainP, t5 + 9, 10);
  ibcT.add(10, { level: ibcT.state.level + .045 }, { at: t5 + 9, ease: LIN });
  A.add(0, { drain: 0, win: 1 }, { action: '沖洗', sub: '注入純水沖洗錐底與排液管', station: 5 });
  A.add(4, { level: 780 }, { ease: LIN }); sl.A.add(4, { v: .25 }, { at: A.t - 4, ease: LIN });
  periRun(t5 + 19, 4, .2); refill(t5 + 24, 10);
  A.add(0, { win: 0, drain: 1 });
  A.add(4, { level: VS.coneTip, cool: 0, T: 40 }, { ease: LIN }); sl.A.add(4, { v: 0 }, { at: A.t - 4, ease: LIN });
  on(drainP, t5 + 23, 4);
  ibcT.add(4, { level: ibcT.state.level + .015 }, { at: t5 + 23, ease: LIN });
  A.add(0, { drain: 0, vent: 0 }, { at: Math.max(A.t, t6 - .5) });
  cB0.add(t6 - t5, { fuel: .97 }, { at: t5, ease: LIN });
  clk.add(tEnd - t5, { s: 60 + 22 * 60 + 360 + (tEnd - t5) }, { ease: LIN });
  // ---------------------------------------------------------------- S6 人員換匣（約 38 s；簡報目標：單手操作、30 秒內換匣）
  const F = OP.front('A'), Fz = 1010, back = 1250, yawF = -Math.PI;
  const walk = (dur, x, z, yaw, o = {}) => {
    const d = Math.hypot(x - opT.state.x, z - opT.state.z);
    opT.add(dur, { x, z, yaw, walk: opT.state.walk + d, moving: 1, ...(o.v || {}) }, { at: o.at, action: o.action, sub: o.sub, station: o.station, ease: LIN });
    opT.add(0, { moving: 0 });
  };
  walk(1.6, OP.via[0], OP.via[1], -Math.PI * .8, { at: t6, action: '作業員到 A 槽前', sub: '確認 A 槽狀態燈紅閃、HMI 顯示 0.0 barg、低液位', station: 6 });
  walk(2.4, -120, 1150, -Math.PI / 2);
  opT.add(.3, { yaw: -Math.PI * .95 });
  opT.add(0, { hand: 'door' });
  doors.add(1.6, { uA: 1 }, { at: opT.t, action: '打開上門', station: 6 });
  opT.add(1.6, {}, { ease: STEP });
  opT.add(0, { hand: 'none' });
  walk(1.2, F[0], Fz, yawF);
  opT.add(0, { hand: 'btn' }, { action: '按開蓋許可', sub: '有壓不可開：PLC 確認 0.0 barg、低液位；安全繼電器才解除鎖環氣缸的硬體連鎖', station: 6 });
  btn.add(0, { lidPermit: 1 }, { at: opT.t + .4 });
  opT.add(.8, {}, { ease: STEP }); opT.add(0, { hand: 'none' });
  const tUn = opT.t;
  A.add(2, { ring: 1 }, { at: tUn, action: '鎖環解鎖', sub: '氣缸縮回、卡榫環轉 22.5°，上爪對準槽蓋凸耳之間的缺口；鎖環開關斷開', station: 6 });
  opT.add(2, {}, { ease: STEP });
  opT.add(0, { hand: 'lid' });
  A.add(2.2, { lid: 1 }, { at: opT.t, action: '翻開槽蓋', sub: '槽蓋往後翻 95°（氣彈簧輔助），紅色矽膠墊外露', station: 6 });
  opT.add(2.2, {}, { ease: STEP });
  // 取出舊匣：先垂直提出槽口（匣底高過鎖環），再水平滑出上門，最後降到提運高度
  const cx = RX.A.x, cz = RX.A.z, carryY = 1236, aisle = 1840, dz = 350;           // dz：燃料匣在作業員前方的距離
  opT.add(.8, { bend: .45, hand: 'cart', hold: 'cA0' }, { action: '取出用完的燃料匣', sub: '鋁板已反應成白色氫氧化鋁殼（剩約 8 %）', station: 6 });
  cA0.add(2.2, { y: CART.liftTo }, { at: opT.t, action: '提起燃料匣', sub: '垂直提出，匣底高過卡榫環後才往外滑', station: 6 });
  opT.add(2.2, { bend: .12 });
  cA0.add(1.2, { z: 900 }); opT.add(1.2, { z: back });
  cA0.add(.8, { y: carryY }); opT.add(.8, { bend: 0 });
  walk(1.4, cx, aisle, yawF, { action: '退到走道', sub: '提著舊匣後退，避開打開的上門', station: 6 }); cA0.add(1.4, { z: aisle - dz }, { at: cA0.t, ease: LIN });
  walk(2.4, spent[0], aisle + 30, yawF, { action: '放到台車廢匣格', station: 6 }); cA0.add(2.4, { x: spent[0], y: 900, z: spent[2] }, { at: cA0.t, ease: LIN });
  opT.add(1.3, { bend: .55 }); cA0.add(1.3, { y: spent[1] }, { at: opT.t - 1.3 });
  opT.add(0, { hand: 'none', hold: '' });
  // 取新匣
  walk(1.1, fresh[0], aisle + 30, yawF, { action: '取新燃料匣', sub: '標準化 1.5 kg、30 片鋁板（簡報：單手抽換）', station: 6 });
  opT.add(0, { hand: 'cart', hold: 'cA1' });
  cA1.add(1, { y: 900 }, { at: opT.t }); opT.add(1, { bend: 0 });
  walk(2.4, cx, aisle, yawF, { action: '回到 A 槽前', station: 6 }); cA1.add(2.4, { x: cx, y: carryY, z: aisle - dz }, { at: cA1.t, ease: LIN });
  walk(1.4, cx, back, yawF); cA1.add(1.4, { z: back - dz }, { at: cA1.t, ease: LIN });
  cA1.add(.8, { y: CART.liftTo }, { at: cA1.t, action: '放入新燃料匣', sub: '先舉高過鎖環，再滑到槽口正上方垂直放下', station: 6 }); opT.add(.8, { bend: .05 });
  cA1.add(1.2, { z: cz }); opT.add(1.2, { z: Fz, bend: .12 });
  cA1.add(2, { y: CART.bottom + .5 }); opT.add(2, { bend: .45 });
  opT.add(.5, { bend: 0, hand: 'lid', hold: '' });
  A.add(2, { lid: 0 }, { at: opT.t, action: '蓋上槽蓋', station: 6 }); opT.add(2, {}, { ease: STEP });
  opT.add(0, { hand: 'btn' }); btn.add(0, { lidPermit: 0 }, { at: opT.t + .4 }); opT.add(.8, {}, { ease: STEP }); opT.add(0, { hand: 'none' });
  A.add(2, { ring: 0 }, { at: opT.t, action: '鎖環上鎖', sub: '氣缸伸出、卡榫環轉回，上爪壓住槽蓋凸耳；鎖環開關閉合', station: 6 });
  opT.add(2, {}, { ease: STEP });
  walk(.9, -120, 1150, -Math.PI * .95);
  opT.add(0, { hand: 'door' }); doors.add(1.4, { uA: 0 }, { at: opT.t, action: '關上門', station: 6 }); opT.add(1.4, {}, { ease: STEP }); opT.add(0, { hand: 'none' });
  walk(2.4, OP.via[0], OP.via[1], -Math.PI / 2, { action: '到控制箱按復歸', station: 6 });
  walk(1.6, OP.ctrl[0], OP.ctrl[1], -Math.PI / 2);
  opT.add(0, { hand: 'reset' }); btn.add(0, { reset: 1 }, { at: opT.t + .4 }); btn.add(0, { reset: 0 }, { at: opT.t + 1.2 });
  const tReset = opT.t + .4;
  opT.add(1.2, {}, { ease: STEP, action: '人員換匣完成（Reset）', sub: 'PLC 記錄換匣時間與批號；A 槽進入除氧程序', station: 6 }); opT.add(0, { hand: 'none' });
  walk(1.4, OP.home[0], OP.home[1], -Math.PI / 2);
  // ---------------------------------------------------------------- S7 A 槽抽真空除氧 → 待命
  A.add(0, { vac: 1, lamp: 'yellow' }, { at: tReset + .6, action: 'A 槽抽真空除氧', sub: '新匣裝入時槽內是空氣：XV-A6 開、油式真空泵抽到 −0.9 barg，避免氫氧混合', station: 7 });
  A.add(8, { P: PROC.vac }, { ease: LIN });
  on(vacP, tReset + .6, 8);
  A.add(0, { vac: 0 }, { action: '保壓洩漏檢查', sub: '關 XV-A6、保持 3 s 壓升 < 0.02 bar', station: 7 });
  A.add(3, { P: PROC.vac + .01 }, { ease: LIN });
  A.add(.5, {}, { action: 'A 槽待命', sub: '狀態燈黃：成為下一次交替的待命槽；B 槽持續供氣', station: 7, ease: STEP });
  cB0.add(Math.max(1, A.t - cB0.t), { fuel: .97 - (A.t - t6) / (30 * 60) }, { at: cB0.t, ease: LIN });
  const total = tl.total;
  clk.hold(total);

  // ================================================================ 套用時間 t
  const tFcStart = T0 + 2;
  const gestures = opT.steps.filter(s => s.initial.hand !== s.end.hand || s.initial.hold !== s.end.hold);
  let hmiKey = '';
  const hand = new THREE.Vector3();
  function apply(t) {
    const st = tl.sample(t), s = st.clk.s;
    // ---- 製程值（漣波只由製程時間決定）
    const val = {};
    for (const k of ['A', 'B']) {
      const seated = c => c.y < 1000 && Math.abs(c.x - RX.A.x) < 1 && Math.abs(c.z - RX.A.z) < 1;
      const r = st[k], c = k === 'A' ? (seated(st.cA1) ? st.cA1 : st.cA0) : st.cB0;
      const T = r.T + r.pid * .9 * Math.sin(s / 47 + (k === 'B' ? 1.7 : 0));
      const P = r.P + (r.out ? .04 * Math.sin(s / 31 + (k === 'B' ? .9 : 0)) : 0);
      val[k] = { ...r, T, P, fuel: c.fuel, cool: Math.max(0, Math.min(1, r.cool + r.pid * .12 * Math.sin(s / 47 + 1.6 + (k === 'B' ? 1.7 : 0)))) };
      R[k].set({ level: r.level, rate: r.rate, ring: r.ring, lid: r.lid, heat: r.heat, slurry: st['sl' + k].v, coolFlow: val[k].cool, win: r.win, drain: r.drain }, t);
      R[k].lockSw.root.userData.locked = r.ring < .05;
      plant.valves[k].out.set(r.out); plant.valves[k].win.set(r.win); plant.valves[k].drain.set(r.drain); plant.valves[k].vac.set(r.vac); plant.valves[k].vent.set(r.vent);
      plant.prop[k].set(val[k].cool);
      plant.gauges[k]?.set(P);
      const lamp = r.lamp === 'redBlink' ? (t % .8 < .45 ? 'red' : null) : r.lamp;
      skid.lamps[k].set(lamp === 'yellow' ? 'yellow' : lamp === 'red' ? 'red' : lamp === 'green' ? 'green' : null);
    }
    const flowing = st.fc.h2 > .5, pB = st.buf.P + (st.fc.kw > .1 ? .06 * Math.sin(s / 29) : 0);
    val.buf = { P1: pB + (flowing ? .03 : 0), P2: pB, Psep: pB + (flowing ? .06 : 0), Pfc: pB - (flowing ? .08 : 0) };
    plant.gauges['BT-1'].set(val.buf.P1); plant.gauges['BT-2'].set(val.buf.P2); plant.gauges.SEP.set(val.buf.Psep); plant.gauges.FC.set(val.buf.Pfc);
    const vacOn = st.vacPump.on > .5;
    plant.gauges.VAC.set(vacOn ? Math.min(0, st.A.vac ? val.A.P : st.B.vac ? val.B.P : 0) - .02 : 0);
    // ---- 管線流動
    const L = plant.lines, f = (n, o, opt) => L[n]?.dots.set(t, o, opt);
    const aOut = st.A.out && st.A.rate > .02, bOut = st.B.out && st.B.rate > .02, h2Main = aOut || bOut || flowing;
    f('h2A', aOut, { speed: 120 + 200 * st.A.rate }); f('h2B', bOut, { speed: 120 + 200 * st.B.rate });
    for (const n of ['h2C', 'sepBt1', 'bt1Bt2', 'bt2Mfc']) f(n, h2Main, { speed: 260 });
    f('fcLine', flowing, { speed: 140 + 60 * st.fc.kw });
    f('vvA', st.A.vac || st.A.vent, { speed: 220, color: st.A.vent ? 0xffc46b : 0xb68cff }); f('vvB', st.B.vac || st.B.vent, { speed: 220, color: st.B.vent ? 0xffc46b : 0xb68cff });
    f('vacA', !!st.A.vac, { speed: 240 }); f('vacB', !!st.B.vac, { speed: 240 }); f('vacC', vacOn, { speed: 240 });
    f('ventA', !!st.A.vent && st.A.P > .03 + PROC.vac * 0, { speed: 300 }); f('ventB', !!st.B.vent, { speed: 300 }); f('ventH', (st.A.vent && st.A.P > .03) || (st.B.vent && st.B.P > .03), { speed: 320 });
    const periOn = st.peri.on > .5;
    f('waterSuction', periOn, { speed: 200 }); f('waterMain', periOn, { speed: 200 }); f('waterA', !!st.A.win, { speed: 200 }); f('waterB', !!st.B.win, { speed: 200 });
    const dOn = st.drainPump.on > .5;
    f('drainA', dOn && !!st.A.drain, { speed: 300, color: st.slA.v > .3 ? 0xe0ddd2 : 0x7ab8ff }); f('drainB', dOn && !!st.B.drain, { speed: 300 });
    f('drainC', dOn || st.sepDrain.on > .5, { speed: 300, color: st.slA.v > .3 ? 0xe0ddd2 : 0x7ab8ff }); f('drainOut', dOn, { speed: 320, color: st.slA.v > .3 ? 0xe0ddd2 : 0x7ab8ff });
    f('sepDrain', st.sepDrain.on > .5, { speed: 260 });
    for (const k of ['A', 'B']) { f(`coolSup${k}`, val[k].cool > .03, { speed: 100 + 300 * val[k].cool }); f(`coolRet${k}`, val[k].cool > .03, { speed: 100 + 300 * val[k].cool }); }
    plant.rotor.rotation.x = st.peri.rot;
    plant.tank.set({ level: st.tank.level });
    ibc.set(st.ibc.level);
    plant.mfcScr.draw(st.fc.h2.toFixed(1), (x, W, H) => { x.fillStyle = '#071018'; x.fillRect(0, 0, W, H); x.fillStyle = '#7fe8ff'; x.font = 'bold 44px Consolas,monospace'; x.textAlign = 'right'; x.fillText(st.fc.h2.toFixed(1), W - 10, 52); x.font = '22px Arial'; x.fillStyle = '#9cc'; x.fillText('L/min H2', W - 10, 90); });
    // ---- 發電端
    const fcState = st.fc.state;
    rack.set({ state: fcState, kw: st.fc.kw, h2: st.fc.h2, fan: fcState === 'off' ? 0 : (t - tFcStart) * (fcState === 'run' ? 9 : 5), bat: Math.round(st.fc.bat), code: 0 }, t);
    // ---- 燃料匣
    for (const [k, c] of Object.entries(carts)) { const p = st[k]; c.root.position.set(p.x, p.y, p.z); c.setFuel(p.fuel); }
    // ---- 門、按鈕、燈
    skid.doors.upperA.set(st.doors.uA);
    skid.permit?.set(st.btn.lidPermit);
    elec.reset.cap.material.emissiveIntensity = st.btn.reset ? 2.5 : 0;
    const mode = st.plc.mode;
    if (mode === 'check') { const k = Math.floor((t - T0 - 1) / .35) % 3; elec.tower.set(['red', 'yellow', 'green'][k]); }
    else if (mode === 'standby') elec.tower.set('yellow');
    // 三節都列出：setLamps 對沒列的燈節保持原狀，從自檢段跳播過來時紅燈會殘留
    else elec.tower.setLamps({ red: false, green: true, yellow: st.A.lamp === 'redBlink' || st.op.hold !== '' || st.doors.uA > .01 });
    // ---- 作業員：手伸到目標
    const o = st.op;
    const handTargets = pose => {
      const hands = [null, null];
      if (pose.hand === 'door') hands[1] = skid.doorHandleAt('upperA').toArray();
      else if (pose.hand === 'btn') hands[1] = skid.permitAt().toArray();
      else if (pose.hand === 'reset') hands[1] = elec.resetAt().toArray();
      else if (pose.hand === 'lid') { R.A.lid.updateWorldMatrix(true, false); const hp = R.A.lidHandleAt(); hands[0] = [hp.x - 45, hp.y, hp.z]; hands[1] = [hp.x + 45, hp.y, hp.z]; }
      else if (pose.hand === 'cart' && pose.hold) { const p = st[pose.hold], hy = p.y + carts[pose.hold].handleY; hands[0] = [p.x - 45, hy, p.z]; hands[1] = [p.x + 45, hy, p.z]; }
      return hands;
    };
    // 只平滑姿勢，排程、匣體路徑與接觸目標保留原值；倒播由時間重新計算。
    const gesture = gestures.findLast(s => s.start <= t), blend = gesture ? smooth(Math.min(1, Math.max(0, (t - gesture.start) / .25))) : 1;
    op.set({ x: o.x, z: o.z, yaw: o.yaw, walk: o.walk, moving: o.moving > .5, bend: o.bend,
      hands: handTargets(o), previousHands: blend < 1 ? handTargets(gesture.initial) : null, gripBlend: blend });
    // ---- HMI（瀏覽器才畫；數值改變才重畫）
    const key = [mode, st.grid.mains, ...['A', 'B'].flatMap(k => [val[k].P.toFixed(2), val[k].T.toFixed(1), Math.round(val[k].fuel * 100), st[k].lamp]), val.buf.P2.toFixed(2), st.fc.kw.toFixed(2), Math.floor(Math.max(0, s))].join('|');
    if (key !== hmiKey && elec.hmi.draw) { hmiKey = key; elec.hmi.draw((x, W, H) => drawHmi(x, W, H, { st, val, s })); }
    return { ...st, val };
  }

  const stationStart = tl.stationStart;
  return {
    total, timeline: tl, apply, stationStart, R, plant, rack, skid, elec, op, carts, fieldWiring,
    T0, t: { T0, t2, t3, t4, t5, t6, tEnd: total },
    layoutChecks: () => layoutChecks(),
    verify: {
      dt: 1,
      cables: {
        interval: .5, minRoutes: 106,
        obstacles: () => [
          ...Object.values(R).flatMap(r => [r.hinge, r.ring, r.ram.root, r.gasSpring].flatMap(solidMeshes)),
          ...Object.values(skid.doors).flatMap(d => solidMeshes(d.root)),
          ...Object.values(carts).flatMap(c => solidMeshes(c.root)),
          plant.tank.shell,
          ...plant.tank.root.children.filter(m => m.isMesh && m.geometry.type === 'CylinderGeometry' && m !== plant.tank.shell && m !== plant.tank.liquid && m !== plant.tank.sight),
        ],
      },
      skip: o => o.userData.operatorProxy === true || o.userData.fx === true,
      allow: [
        { why: '氣彈簧桿端球眼與同槽蓋臂銷接合（只限兩個端部零件）', test: (a, b) => ['A', 'B'].some(k => [a.name, b.name].includes(`${k} gas spring rod eye`) && [a.name, b.name].includes(`${k} gas spring lid pin`)) },
        { why: '燃料匣坐在槽內支撐環上、放在台車格內（框底與支撐環／格板接觸）', test: (a, b, ctx) => [a, b].some(m => ctx.moduleOf(m) === 'cartridges') && [a, b].some(m => /cartridge support ring|crate base/.test(m.name)) },
        { why: '鎖環氣缸的活塞桿端以 U 形夾銷接在鎖環耳片上', test: (a, b) => [a, b].some(m => /clevis pin|ring cylinder tab/.test(m.name)) && [a, b].some(m => /cylinder piston|cylinder barrel/.test(m.name)) },
      ],
      envelope: [],
    },
  };
}

// ---------------------------------------------------------------- 元件編號（bom 檢查用）
function tagParts({ skid, R, plant, rack, dolly, elec }) {
  const tagPart = (o, code) => { if (code) tagPartCore(o, code); };
  for (const k of ['A', 'B']) { tagPart(skid.lamps[k], REF.tower); tagPart(R[k].ram, REF.lockCylinder); tagPart(R[k].lockSw, REF.lockSwitch); }
  tagPart(plant.vac, REF.vacuumPump); tagPart(plant.pump, REF.drainPump); tagPart(plant.tank, REF.waterTank);
  tagPart(dolly.root, REF.dolly);
  tagPart(elec.hmi, REF.hmi); tagPart(elec.tower, REF.tower); tagPart(elec.estop, REF.estop); tagPart(elec.reset, REF.estop);
  elec.frame.traverse(o => { if (o.userData.coreModel === 'cabinet-fan') tagPart(o, REF.fan); });
}

// ---------------------------------------------------------------- 空間與製程檢核（面板與 layout 檢查）
function layoutChecks() {
  const rows = [];
  const add = (group, name, ok, value, note) => rows.push({ group, name, ok, value, note });
  const lidTop = VS.hingeY + 2 * 228 * Math.sin(VS.lidOpen * Math.PI / 180);
  add('空間', '槽蓋翻開最高點低於頂框', lidTop < SKID.top - 50, `${Math.round(lidTop)} < ${SKID.top - 50} mm`);
  const cartTop = CART.liftTo + (CART.handleTop - CART.bottom) + 20;
  add('空間', '燃料匣提出時低於頂框', cartTop < SKID.top - 50, `${Math.round(cartTop)} mm`);
  add('空間', '燃料匣對角半徑 < 槽內半徑', Math.hypot(CART.rodX + 4, CART.rodZ + 4) < VS.rIn - 5, `${Math.hypot(CART.rodX + 4, CART.rodZ + 4).toFixed(0)} < ${VS.rIn.toFixed(0)} mm`);
  add('空間', '兩槽水冷套間隙', 2 * RX.B.x - 2 * VS.jacketR >= 100, `${2 * RX.B.x - 2 * VS.jacketR} mm`);
  add('製程', '燃料電池入口壓力在 4～7 barg', PROC.pBand[0] - .1 >= FC.pMin && PROC.pBand[1] <= FC.pMax, `${PROC.pBand[0]}～${PROC.pBand[1]} barg`);
  add('製程', '緩衝壓力低於槽體額定 6 kg/cm²', PROC.pBand[1] + .2 < 5.88, `${PROC.pBand[1]} barg`);
  add('製程', '一匣供氣時間（4 kW）', NL_PER_CART / PROC.h2Lpm4k > 20, `${(NL_PER_CART / PROC.h2Lpm4k).toFixed(0)} min`);
  return rows;
}

// ---------------------------------------------------------------- HMI 畫面
function drawHmi(x, W, H, { st, val, s }) {
  x.fillStyle = '#0c1620'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#163049'; x.fillRect(0, 0, W, 64);
  x.fillStyle = '#e8f2fa'; x.font = 'bold 34px "Microsoft JhengHei",Arial'; x.fillText('鋁基產氫 5 kW 發電系統', 20, 44);
  const mm = Math.floor(Math.max(0, s) / 60), ss = Math.floor(Math.max(0, s) % 60);
  x.fillStyle = st.grid.mains === 'on' ? '#7dff9d' : '#ff6a5a'; x.font = 'bold 26px Arial';
  x.fillText(st.grid.mains === 'on' ? '市電 ON' : '市電中斷', W - 330, 44); x.fillStyle = '#ffd36b'; x.fillText(`T+${mm}:${String(ss).padStart(2, '0')}`, W - 170, 44);
  const col = { green: '#3dd68c', yellow: '#ffcc33', redBlink: '#ff4d4d', red: '#ff4d4d' };
  ['A', 'B'].forEach((k, i) => {
    const v = val[k], x0 = 20 + i * 390, y0 = 90;
    x.strokeStyle = col[st[k].lamp] || '#556'; x.lineWidth = 4; x.strokeRect(x0, y0, 370, 250);
    x.fillStyle = '#e8f2fa'; x.font = 'bold 30px "Microsoft JhengHei",Arial'; x.fillText(`產氫槽 ${k}`, x0 + 16, y0 + 40);
    x.font = '26px Consolas,monospace'; x.fillStyle = '#b9d7ea';
    x.fillText(`壓力 ${v.P.toFixed(2)} barg`, x0 + 16, y0 + 86); x.fillText(`溫度 ${v.T.toFixed(1)} °C`, x0 + 16, y0 + 124);
    x.fillText(`燃料 ${Math.round(v.fuel * 100)} %`, x0 + 16, y0 + 162);
    x.fillStyle = '#244055'; x.fillRect(x0 + 16, y0 + 182, 330, 22); x.fillStyle = v.fuel > .3 ? '#3dd68c' : '#ffb020'; x.fillRect(x0 + 16, y0 + 182, 330 * v.fuel, 22);
    x.fillStyle = '#9fb3c3'; x.font = '22px "Microsoft JhengHei",Arial'; x.fillText(v.out ? '供氣中' : v.vac ? '抽真空' : v.vent ? '洩壓' : v.drain ? '排液' : v.win ? '注水' : '關閉', x0 + 16, y0 + 236);
  });
  x.fillStyle = '#e8f2fa'; x.font = 'bold 28px "Microsoft JhengHei",Arial';
  x.fillText(`緩衝桶 ${val.buf.P2.toFixed(2)} barg   燃料電池 ${st.fc.kw.toFixed(2)} kW   H₂ ${st.fc.h2.toFixed(0)} L/min`, 20, 400);
  x.fillStyle = '#9fb3c3'; x.font = '24px "Microsoft JhengHei",Arial';
  x.fillText(`PLC：${{ standby: '待命', check: '自檢', run: '自動運轉' }[st.plc.mode] || ''}　燃料電池：${{ off: '待機', start: '啟動中', run: '輸出中' }[st.fc.state]}`, 20, 446);
}
