// 單顆組裝流程（穩態一個循環）：本體上料 → 定位取像 → 葉片 小A→大A → 大B→小B（作業標準書：小→大→大→小）→ 遮光板 → 檢查
// → 電測上下料（前一顆取出放成品盤或 NG 盤、本顆放入電測治具）。電測本身與下一循環的組裝並行（見 TEST、testerState）。
// 排程本體用 core 的步驟序列（@core/anim/sequence.js：快照、插值、latch、easeKeys、stationStart、total、events），
// 本檔只負責規劃（取放料動作拆解、PTP 時間依關節速度延長、NG 疊片剔除）與 SCARA 手臂姿態。
import * as THREE from 'three';
import { createStepSequence } from '@core/anim/sequence.js';
import { smooth, linear } from '@core/anim/track.js';
import { LAYOUT, NEST_SEAT, TESTER_SEAT, TRAYS, pocket, ngPocket, usedIndex } from './cell.js';
import { PART, BLADES, bladeSeat } from './product.js';

export { smooth };   // 起停速度與加速度為零（main.js 沿用）
/**
 * 成品盤前兩排（靠前板）的取放要經過上視相機上方（PTP 經過點）：電測治具 → 前排角落或前排 → 組裝治具直接走關節插值時，
 * 前臂掃到客戶機架前板（最多約 20 mm）。tools/verify.mjs 的全料格掃掠用同一條規則。
 */
export const viaUpCam = p => p.z > TRAYS.finished.cz + TRAYS.finished.pz / 2;
export const STATIONS = ['本體上料', '定位取像', '葉片 小A→大A', '葉片 大B→小B', '遮光板', '成品檢查', '電測上下料'];
export const SPEC = {
  k: 9,                     // 本循環用到料盤列 A 使用中的第 10 格（前 8 顆已在成品盤，第 9 顆在電測治具上）
  pressForce: 15, forceLimit: 25,               // 遮光板壓平力 N（示意；作業標準書只要求貼平無傾斜，待樣品試壓）
  vFree: 600, vApproach: 30, vContact: 8,        // 直線速度 mm/s
  approach: 2,                                   // 減速接近距離 mm
};
/** 料件在格內／吸嘴上的偏移（mm、度）：上視相機量得、放料前補正。數值為示意 */
export const OFFSETS = {
  base: { x: 0.10, z: 0, a: 0 },     // 夾爪在 z 向自動置中、夾平面時轉角歸零；x 向殘差（< 槽間隙 0.15）由治具推塊消除
  S1: { x: 0.05, z: -0.03, a: 1.1 }, S2: { x: -0.04, z: 0.06, a: -0.8 },
  L1: { x: 0.02, z: 0.04, a: 1.6 }, L2: { x: -0.06, z: -0.02, a: -1.2 }, L2x: { x: 0.08, z: 0.05, a: 2.4 },
  cover: { x: 0.08, z: -0.05, a: 0.6 },
  prev: { x: 0, z: 0, a: 0 },        // 前一顆成品（電測治具上），夾爪置中
};
/**
 * 電測（客戶電測作業標準書）：測試電壓 2.6 V、通電 0.04 s、停止 0.5 s、6 次；極性交替（黑＋＝關、紅＋＝開），
 * 第 6 次後窗口須為開啟。可程式電源供應器＋極性切換繼電器出脈衝，透過型光纖量光圈的受光量判定動作：
 * 開 ≥ 90%、關 ≤ 10%，介於中間為卡頓；電源讀回電流判斷斷線／短路（線圈 23 Ω → 約 113 mA）。
 * 電測在穩態下與下一顆的組裝並行：循環開始時治具上是前一顆，先整線接電，再測，測完鬆開，等手臂在電測上下料站取走。
 * 整線接電（導線 27 ± 3 mm 是軟線、沒有固定形狀，2026-12-09 拍板在治具內處理）：
 *   1. 撥線梳兩側合攏，把導線與接頭收進導線槽（gather）
 *   2. 拉線叉由槽底升起跨住導線（fork），低推力外拉：叉縫過得了導線、過不了接頭，接頭被推到導線拉直為止（pull，吸收 ±3 mm 線長差）
 *   3. 探針頭由外往內壓上接頭插合面（mate）：接頭夾在叉與探針頭之間（探針彈簧力小於拉線推力，導線保持拉直）
 *   測完依反序退開：探針頭退、叉降下退回、撥線梳張開，再放開受光頭。
 */
export const TEST = {
  gather: 0.3, rise: 0.15, pull: 0.4, mate: 0.2,          // 整線接電
  settle: 0.25, volt: 2.6, on: 0.04, off: 0.5, n: 6, judge: 0.05,
  unmate: 0.15, lower: 0.1, back: 0.15, open: 0.2, release: 0.2,   // 退開
  motion: 0.03, openMin: 0.9, closeMax: 0.1, stuck: 0.5,
};
TEST.start = TEST.gather + TEST.rise + TEST.pull + TEST.mate;     // 開始投光
TEST.pulses = TEST.start + TEST.settle;
TEST.end = TEST.pulses + TEST.n * (TEST.on + TEST.off) + TEST.judge;
TEST.free = TEST.end + TEST.unmate + Math.max(TEST.lower + TEST.back, TEST.open) + TEST.release;   // 治具全部退開
const sm = x => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (x * 6 - 15) + 10); };
const seg = (sec, t0, d) => sm((sec - t0) / d);
/**
 * 電測治具在時間 sec 的狀態（只由時間決定）：clamp 受光頭、gather 撥線梳、fork 拉線叉升起、pull 拉線行程、mate 探針頭、
 * wire 前一顆的導線形狀（0 鬆放、0.5 收攏、1 拉直）、emit 投光、shutter 前一顆的關閉量（0 開～1 關）、
 * light 受光量、pulse 第幾次（1～6，0＝未開始）、result（1 OK、−1 NG、0 未判定）、log 各次判定。
 * eng＝示意第 3 次（關）卡頓：只關到一半、受光量約 51% → NG。測完退開後 clamp 交給步驟（stepClamp）。
 */
export function testerState(sec, eng = false, stepClamp = 0) {
  const T = TEST, period = T.on + T.off, close = i => (i % 2 === 0 ? (eng && i === 2 ? T.stuck : 1) : 0);
  const g0 = 0, f0 = T.gather, p0 = f0 + T.rise, m0 = p0 + T.pull;
  const out = { clamp: 1, gather: seg(sec, g0, T.gather), fork: seg(sec, f0, T.rise), pull: seg(sec, p0, T.pull), mate: seg(sec, m0, T.mate),
    emit: 0, shutter: 0, light: 1, pulse: 0, result: 0, phase: sec < T.start ? 'wire' : 'wait', log: [] };
  out.wire = out.gather * 0.5 + out.pull * 0.5;
  if (sec < T.start) return out;
  out.emit = 1; out.phase = 'settle';
  const t = sec - T.pulses;
  if (t >= 0) {
    const i = Math.min(T.n - 1, Math.floor(t / period)), u = t - i * period, before = i ? close(i - 1) : 0;
    out.pulse = i + 1; out.phase = t < T.n * period ? (u < T.on ? 'drive' : 'hold') : 'judge';
    out.shutter = before + (close(i) - before) * sm(u / T.motion);
    for (let j = 0; j <= i; j++) if (j < i || u >= T.motion) {
      const light = 1 - 0.98 * close(j), ok = j % 2 ? light >= T.openMin : light <= T.closeMax;
      out.log.push({ n: j + 1, cmd: j % 2 ? '開' : '關', light: +light.toFixed(2), ok });
    }
  }
  out.light = 1 - 0.98 * out.shutter;
  if (sec >= T.end) {
    out.phase = 'done'; out.emit = 0; out.result = out.log.length === T.n && out.log.every(x => x.ok) ? 1 : -1;
    const u0 = T.end, l0 = u0 + T.unmate, o0 = l0, r0 = l0 + Math.max(T.lower + T.back, T.open);
    out.mate = 1 - seg(sec, u0, T.unmate);
    out.fork = 1 - seg(sec, l0, T.lower); out.pull = 1 - seg(sec, l0 + T.lower, T.back);
    out.gather = 1 - seg(sec, o0, T.open);
    out.wire = 1;                                   // 導線拉直後留在槽裡，手臂取走時一起帶走
    const r = seg(sec, r0, T.release);
    out.clamp = r < 1 ? 1 - r : stepClamp;
    if (stepClamp > 0) { out.result = 0; out.wire = 0; }   // 已放入下一顆（導線鬆放，等下一循環整線）
  }
  return out;
}
const D2R = Math.PI / 180;
const clone = s => JSON.parse(JSON.stringify(s));
const v = (x, y, z) => new THREE.Vector3(x, y, z);
const fmt = n => (n >= 0 ? '+' : '') + n.toFixed(2);

/** 零件料格（依是否示意疊片 NG 決定大葉片 B 的取料格）；第 k 套用「使用中的」第 k 格（內側欄留空，見 cell.js 的 SKIP_INNER） */
export function slots(ng) {
  const k = SPEC.k, u = (kind, n) => [kind, usedIndex(kind, n)];
  return { base: u('base', k), cover: u('cover', k), S1: u('small', 2 * k), S2: u('small', 2 * k + 1), L1: u('large', 2 * k), L2: u('large', ng ? 2 * k + 2 : 2 * k + 1), L2x: u('large', 2 * k + 1), prev: u('finished', k - 1) };
}
/** 在治具上（夾緊後）的世界位姿：本體、葉片、遮光板（float=1 為卡勾頂住邊緣、0 為放到底） */
export function nestPose(id, float = 0) {
  if (id === 'base') return { p: v(NEST_SEAT.x, NEST_SEAT.y, NEST_SEAT.z), yaw: 0 };
  if (id === 'cover') return { p: v(NEST_SEAT.x, NEST_SEAT.y + PART.cover.t + float * PART.cover.float, NEST_SEAT.z), yaw: 0 };
  const b = BLADES.find(x => x.id === id), s = bladeSeat(b);
  return { p: v(NEST_SEAT.x + s.x, NEST_SEAT.y + s.y, NEST_SEAT.z + s.z), yaw: s.yaw };
}
/** 讓吸在工具上、帶偏移 off 的零件落到 (p, yaw) 時，TCP 應在的位置與 yaw */
export function tcpFor(p, yaw, off) {
  const ty = yaw - off.a * D2R, c = Math.cos(ty), s = Math.sin(ty);
  return { p: v(p.x - (off.x * c + off.z * s), p.y, p.z - (-off.x * s + off.z * c)), yaw: ty };
}

export function createSequence({ robot, apply, ng = false, eng = false }) {
  const S = slots(ng), T = LAYOUT.travel, U = LAYOUT.upCam, B = LAYOUT.ngBin;
  const base = {
    loc: { base: 'tray', S1: 'tray', S2: 'tray', L1: 'tray', L2: 'tray', L2x: 'tray', cover: 'tray', prev: 'tester' },
    t1: 0, t2: 0, t3: 1, open: 1, clamp: 0, baseShift: 0, float: 1, press: 0, drop: 0, vac: 0, flashUp: 0, flashDown: 0, view: 'down', shot: '', tclamp: 0, pwire: 0,
    zone: 'free', station: 0, action: '', sub: '',
  };
  // station、閃光、真空在步驟開始時切換；零件歸屬（loc）在步驟完成時才切換（吸取／放開的瞬間，位置因此連續）；
  // 其餘數值由 core 以五次 S 曲線插值
  const seq = createStepSequence({ base, discrete: ['station', 'flashUp', 'flashDown', 'vac'], latch: ['loc'], stations: STATIONS });
  const steps = seq.steps;
  const P = (tcp, p, yaw = 0) => robot.poseFor(tcp, p, yaw);
  const at = (p, y) => v(p.x, y, p.z);
  const lin = (d, speed) => Math.max(0.04, Math.ceil(1.875 * Math.abs(d) / speed * 100) / 100);
  let lastPose = P('T3', at(pocket('base', usedIndex('base', SPEC.k - 1)), T)), loc = clone(base.loc);
  /**
   * 加一步：pose 為該步驟終點的 TCP 目標（null＝不動）。
   * 關節解依步驟順序以前一解為參考求出（逐步規劃，等同整段 robot.plan），
   * PTP 步驟的時間再依各軸最高速延長到 0.05 s 的倍數。
   */
  function add(st, dur, action, sub, values = {}, pose = null, extra = {}) {
    if (values.loc) values = { ...values, loc: loc = { ...loc, ...values.loc } };   // 零件歸屬只列有變的件
    const s = { pose0: lastPose, pose1: pose || lastPose, ...extra };
    s.ptp = !!pose && !s.path && !s.contact;
    robot.plan([s.pose0, s.pose1]);
    if (s.ptp) dur = Math.max(dur, Math.ceil(robot.ptpTime(s.pose0, s.pose1) * 20) / 20);
    lastPose = s.pose1; return seq.add(st, dur, action, sub, values, s);
  }
  /** 取料：移至上方（PTP）→ 下降 → 減速接近 → 吸取／夾取 → 上升 */
  function pick(st, tcp, label, where, yaw, id, grabText, tools) {
    const y = where.y;
    add(st, .3, `移至${label}`, `PTP；${tcp === 'T1' ? '葉片吸嘴' : tcp === 'T2' ? '遮光板吸盤' : '本體夾爪'}伸出 12 mm`, { ...tools, zone: 'free' }, P(tcp, at(where, T), yaw));
    add(st, lin(T - y - SPEC.approach, SPEC.vFree), '下降', `直線下降至零件上方 ${SPEC.approach} mm`, {}, P(tcp, at(where, y + SPEC.approach), yaw), { path: true, near: true });
    add(st, lin(SPEC.approach, SPEC.vApproach), '減速接近', `≤ ${SPEC.vApproach} mm/s`, { zone: 'slow' }, P(tcp, at(where, y), yaw), { path: true, near: true });
    add(st, tcp === 'T3' ? .15 : .08, grabText, tcp === 'T3' ? '夾爪閉合、夾持感測 ON' : '真空建立、真空開關 ON', { loc: { [id]: tcp }, ...(tcp === 'T3' ? { open: 0 } : { vac: 1 }) }, null, { near: true });
    add(st, lin(T - y, SPEC.vFree), '上升', '直線上升至移動高度', { zone: 'free' }, P(tcp, at(where, T), yaw), { path: true, near: true });
  }
  /** 放料：移至上方（PTP）→ 下降 → 減速放入 → 放開 → 上升 */
  function place(st, tcp, label, target, yaw, id, releaseText, locValue, moveValues = {}) {
    add(st, .3, `移至${label}`, tcp === 'T3' ? 'PTP' : 'PTP；J4 同步轉到放料角度並補正偏移', { zone: 'free', ...moveValues }, P(tcp, at(target, T), yaw));
    add(st, lin(T - target.y - SPEC.approach, SPEC.vFree), '下降', `直線下降至放料點上方 ${SPEC.approach} mm`, {}, P(tcp, at(target, target.y + SPEC.approach), yaw), { path: true, near: true });
    add(st, lin(SPEC.approach, SPEC.vApproach), '減速放入', id.startsWith('S') || id.startsWith('L') ? '樞軸孔套入 φ0.80 銷、長孔套入撥桿銷' : `≤ ${SPEC.vApproach} mm/s`, { zone: 'slow' }, P(tcp, target, yaw), { path: true, near: true });
    add(st, tcp === 'T3' ? .12 : .06, releaseText, tcp === 'T3' ? '夾爪張開' : '破真空＋微量吹氣', { loc: { [id]: locValue }, ...(tcp === 'T3' ? { open: 1 } : { vac: 0 }) }, null, { near: true });
    add(st, lin(T - target.y, SPEC.vFree), '上升', '先慢後快，避免帶起葉片', { zone: 'free' }, P(tcp, at(target, T), yaw), { path: true, near: true });
  }
  // 下視相機在治具上方取像時 J4 轉 180°：相機偏在法蘭 −z 側，yaw 0 會把 Z 軸往前推到 z≈145，
  // 第二臂前端的馬達蓋離客戶機架前緣（z 250）太近；轉 180° 後 Z 軸退到 z≈55
  const camAtNest = () => P('cam', v(NEST_SEAT.x, NEST_SEAT.y, NEST_SEAT.z), Math.PI);
  function upShot(st, id, label, yaw, text, done) {
    add(st, .3, `移至上視相機`, `PTP；帶${label}經過相機上方，J4 先轉到放料角度`, { view: 'up' }, P(id === 'cover' ? 'T2' : 'T1', v(U.x, U.focus, U.z), yaw));
    add(st, .05, `上視取像 · ${label}`, '遠心鏡頭＋同軸光頻閃；停留取像', { flashUp: 1, shot: 'up:' + id }, null, { exposure: 'up' });
    // 頻閃結束後同一停留點以雷射位移計量料厚（上視 2D 剪影抓不到完全重疊的雙片）；遮光板不量
    add(st, .05, id === 'cover' ? `對位計算 · ${label}` : `測厚＋對位計算 · ${label}`, text, { flashUp: 0 }, null, { done });
  }

  // ---- S0 本體上料 ----
  const pBase = pocket(...S.base);
  pick(0, 'T3', `本體料盤 #${SPEC.k + 1}`, pBase, 0, 'base', '夾取本體', { t1: 0, t2: 0, t3: 1, open: 1 });
  // 本體沒有上視對位：TCP 對準治具槽中心放入，x 向殘差由推塊消除
  place(0, 'T3', '組裝治具', nestPose('base').p.clone().add(v(0.15, 0, 0.15)), 0, 'base', '放開本體', 'nest');
  add(0, .2, '側推夾緊', '+x、+z 推塊把本體推靠基準邊；治具真空 ON', { clamp: 1, baseShift: 1 }, null, { done: 'base' });

  // ---- S1 定位取像 ----
  add(1, .3, '下視相機移至治具', 'PTP；工具全部縮回', { t3: 0, view: 'down' }, camAtNest());
  add(1, .06, '下視取像 · 樞軸銷', '環形光頻閃；找出 2 支 φ0.80 樞軸銷與 2 支撥桿銷', { flashDown: 1, shot: 'down:pins' }, null, { exposure: 'down' });
  add(1, .06, '計算 4 片葉片目標', '本體位置 Δx −0.15、Δz −0.15（已靠基準）；撥桿銷在停靠位', { flashDown: 0 }, null, { done: 'locate' });

  // ---- S2／S3 葉片 ----
  function blade(st, b, id = b.id) {
    const [kind, idx] = S[id], off = OFFSETS[id], seat = nestPose(b.id), p = pocket(kind, idx);
    const onTool = { x: off.x, z: off.z, a: off.a };
    // 吸嘴對準格中心；料在格內的偏移 off 要到上視相機才量得
    pick(st, 'T1', `${b.name.slice(0, 3)}盤 #${idx + 1}`, v(p.x, p.y + (id === 'L2x' ? PART.blade.t : 0), p.z), 0, id, '真空吸取', { t1: 1, t2: 0, t3: 0 });
    if (id === 'L2x') {
      upShot(st, id, b.name, seat.yaw, '雷射測厚 0.12 mm（兩片黏疊；剪影可能與單片相同）→ 判定 NG', 'judgeNG');
      add(st, .3, '移至 NG 盒', 'PTP；疊片不組裝', { view: 'down' }, P('T1', v(B.x, B.top + 25, B.z), seat.yaw));
      add(st, .08, '吹落 NG 料', '破真空＋吹氣', { loc: { L2x: 'fall' }, vac: 0 }, null);
      const dropHeight=B.top+25-(LAYOUT.table+2+PART.blade.t*2);
      // drop 隨時間線性（station.js 再換算成拋物線高度）
      add(st, Math.sqrt(2*dropHeight/9810), 'NG 料落入盒內', '自由落下完成後再離開，避免零件瞬間移到盒底', {drop:1,loc:{L2x:'bin'}}, null, {done:'reject', easeKeys: { drop: linear }});
      return;
    }
    upShot(st, id, b.name, seat.yaw, `料厚 0.06 mm（單片）；樞軸孔 Δx ${fmt(onTool.x)}、Δz ${fmt(onTool.z)} mm、θ ${fmt(onTool.a)}° → 補正放料位置`, 'shot' + id);
    const t = tcpFor(seat.p, seat.yaw, off);
    place(st, 'T1', `治具 · ${b.name}`, t.p, t.yaw, id, '放開葉片', 'base', { view: 'down' });
    steps[steps.length - 1].done = 'place' + id;
  }
  const check = (st, ids, done, text) => {
    add(st, .3, '下視相機移至治具', 'PTP', { t1: 0, view: 'down' }, camAtNest());
    add(st, .06, `下視檢查 · ${ids}`, '確認葉片套入樞軸銷、疊放順序與無翹起', { flashDown: 1, shot: 'down:' + done }, null, { exposure: 'down' });
    add(st, .05, `判定 ${ids}`, text, { flashDown: 0 }, null, { done });
  };
  // 作業標準書的順序：小 → 大 → 大 → 小（P1 樞軸先小後大、P2 樞軸先大後小）
  blade(2, BLADES[0]); blade(2, BLADES[1]);
  check(2, '小葉片 A、大葉片 A', 'checkS', 'P1 樞軸 2 片貼平、孔位在銷上、方向正確 → OK');
  if (ng) blade(3, BLADES[2], 'L2x');
  blade(3, BLADES[2]); blade(3, BLADES[3]);
  check(3, '4 片葉片', 'checkL', '疊放順序 小→大→大→小、無疊片或漏片、無翹起 → OK');

  // ---- S4 遮光板 ----
  const pCover = pocket(...S.cover), offC = OFFSETS.cover;
  pick(4, 'T2', `遮光板盤 #${SPEC.k + 1}`, pCover, 0, 'cover', '真空吸取遮光板', { t1: 0, t2: 1, t3: 0 });
  upShot(4, 'cover', '遮光板', 0, `外形與光圈 Δx ${fmt(offC.x)}、Δz ${fmt(offC.z)} mm、θ ${fmt(offC.a)}° → 補正`, 'shotcover');
  const seatC = nestPose('cover', 1), tc = tcpFor(seatC.p, 0, offC);
  add(4, .3, '移至治具 · 遮光板', 'PTP；J4 補正角度', { view: 'down' }, P('T2', at(tc.p, T), tc.yaw));
  add(4, lin(T - tc.p.y - SPEC.approach, SPEC.vFree), '下降', '直線下降至遮光板卡勾接觸前 2 mm', {}, P('T2', at(tc.p, tc.p.y + SPEC.approach), tc.yaw), { path: true, near: true });
  add(4, lin(SPEC.approach, SPEC.vApproach), '放遮光板', '卡勾頂在本體邊緣（浮高 0.5 mm）', { zone: 'slow', loc: { cover: 'base' } }, P('T2', tc.p, tc.yaw), { path: true, near: true });
  const down = PART.cover.float + 0.3;
  add(4, lin(down, SPEC.vContact), `壓平 ${SPEC.pressForce} N`, '荷重元監看力對行程；遮光板貼平、卡勾扣入側邊（示意）', { float: 0, press: 1, zone: 'contact' }, P('T2', v(tc.p.x, tc.p.y - down, tc.p.z), tc.yaw), { path: true, contact: true });
  add(4, .3, '保壓', `力值 ${SPEC.pressForce} N、行程到底 → 貼平確認`, {}, null, { contact: true });
  add(4, .06, '破真空', '遮光板留在本體上', { vac: 0 }, null, { contact: true });
  add(4, lin(T - tc.p.y + down, SPEC.vFree), '上升', '壓墊離開', { press: 0, zone: 'free' }, P('T2', at(tc.p, T), tc.yaw), { path: true, near: true, done: 'press' });

  // ---- S5 成品檢查 ----
  add(5, .3, '下視相機移至治具', 'PTP', { t2: 0, view: 'down' }, camAtNest());
  add(5, .06, '成品取像', '遮光板平貼無傾斜、光圈淨空無葉片外露', { flashDown: 1, shot: 'down:final' }, null, { exposure: 'down' });
  add(5, .05, '外觀判定 OK', '結果寫入紀錄（示意）', { flashDown: 0 }, null, { done: 'final' });
  add(5, .15, '鬆開夾緊', '推塊退回、治具真空 OFF', { clamp: 0 });

  // ---- S6 電測上下料：前一顆（已測完）取出 → 成品盤／NG 盤；本顆放入電測治具，下一循環並行電測 ----
  const tester = v(TESTER_SEAT.x, TESTER_SEAT.y, TESTER_SEAT.z), tools3 = { t1: 0, t2: 0, t3: 1, open: 1 };
  pick(6, 'T3', '電測治具（前一顆）', tester, 0, 'prev', '夾取前一顆', { ...tools3, pwire: 1 });
  const prevTo = eng ? ngPocket(0) : pocket(...S.prev);
  const via = () => add(6, .3, '經過上視相機上方', 'PTP 經過點：成品盤前排靠近前板，直接插值時前臂會掃到前板', {}, P('T3', v(U.x, T, U.z), 0));
  if (!eng && viaUpCam(prevTo)) via();
  // 導線離開導線槽後不再拉直，移動中回到鬆放（示意；實際在料盤裡的擺法待樣品確認）
  place(6, 'T3', eng ? '電測 NG 盤 #1' : `成品盤 #${SPEC.k}`, prevTo, 0, 'prev', eng ? '放開 NG 品' : '放開成品', eng ? 'ng' : 'done', { pwire: 0 });
  steps[steps.length - 1].done = 'prevOut';
  if (!eng && viaUpCam(prevTo)) via();
  const baseTop = v(NEST_SEAT.x, NEST_SEAT.y, NEST_SEAT.z);
  pick(6, 'T3', '組裝治具取本顆', baseTop, 0, 'base', '夾取本顆', tools3);
  place(6, 'T3', '電測治具', tester, 0, 'base', '放開本顆', 'tester');
  add(6, .25, '電測夾持', '受光頭移到光圈上方 → 下一循環並行：撥線梳收線、拉線叉拉直導線、探針頭壓上接頭後電測', { tclamp: 1 }, null, { done: 'load' });

  // ---- 取樣：core 給狀態插值（含 latch 與逐鍵緩動），本檔補上手臂姿態 ----
  function sample(sec) {
    const r = seq.sample(sec), { state, step: s, index, u: t, e } = r;
    // 自由移位走關節插值（PTP）；下降、接近、上升走直線
    const p = s.path ? { tcp: s.pose1.tcp, target: s.pose0.target.clone().lerp(s.pose1.target, e), yaw: s.pose1.yaw, ref: s.pose0 }
      : s.ptp ? { ptp: { from: s.pose0, to: s.pose1, e } } : s.pose1;
    robot.setPose(p); robot.goal.speed = s.contact ? 60 : 2000;
    state.tester = testerState(sec, eng, state.tclamp);
    apply(state);
    const completed = new Set(steps.slice(0, index).map(x => x.done).filter(Boolean)); if (t === 1 && s.done) completed.add(s.done);
    return { ...r, t, completed };
  }
  return { sample, steps, total: seq.total, stationStart: seq.stationStart, events: seq.events, base, slots: S, eng };
}
