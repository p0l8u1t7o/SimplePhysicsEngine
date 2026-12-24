// 流程排程：AGV 送盒 → 夾持、docking → 開門＋mapping → 逐片搬送（取片、對位、放片）→ 關門退盒 → AGV 取走。
// 全部動作時間由行程與 spec.js 的軸速度、加速度算出；多台設備並行用 createTimeline，彼此的等待寫在這裡（網頁與 tools/verify.mjs 共用 INTERLOCKS）。
import { createTimeline, clamp01, smooth } from '@core/anim/track.js';
import { SPEC, val, moveTime, peakAcc, peakVel, warpsOf, warpAt, warpAllow, TINE } from './spec.js';
import { LOAD_PORT } from '@core/models/panel.js';

export const STATIONS = ['AGV 交接', '夾持開門', 'Mapping', '取片', '對位', '放片', '關門退盒'];
const STEP = t => (t > 0 ? 1 : 0);

// 到位閘門的規則：機器人步驟開始前，要等的設備狀態（createArrivalGate 的 blocked 用；播放、跳播、驗證同一份）
export const INTERLOCKS = [
  { why: '手臂伸進來源盒前，LP1 的門要開妥', when: s => s.robot.A > s.L.home + 60 && s.robot.th < 45, ok: s => s.lp1.pull > .999 && s.lp1.down > .999 },
  { why: '手臂伸進目的盒前，LP2 的門要開妥', when: s => s.robot.B > s.L.home + 60 && s.robot.th < 45, ok: s => s.lp2.pull > .999 && s.lp2.down > .999 },
  { why: '從對位站取片前，對位要完成', when: s => s.robot.B > s.L.home + 60 && s.robot.th > 45, ok: s => s.align.busy < .5 },
  { why: '門動作前，FOUP 要夾持並停妥', when: s => s.lp1.latch > .01 || s.lp2.latch > .01, ok: s => (s.lp1.latch <= .01 || s.lp1.dock * s.lp1.clamp > .999) && (s.lp2.latch <= .01 || s.lp2.dock * s.lp2.clamp > .999) },
];
export const ARRIVAL = { tolerance: { interlock: 0 }, timeout: 5, maxStep: .05 };

export function buildSequence(L, { warp = 0, takeRejected = false } = {}) {
  const tl = createTimeline(), S = SPEC, R = S.robot, ax = { x: val(R.x), z: val(R.z), th: val(R.th), r: val(R.r), slow: val(R.slow) };
  const under = val(R.under), lift = val(R.lift), n = L.slots, W = L.panel.panelW, warps = warpsOf({ warp, slots: n }), limit = warpAllow(L.foup.pitch);
  const reject = warps.map(w => Math.abs(w) > limit + 1e-9), picks = warps.map((_, i) => i).filter(i => takeRejected || !reject[i]);
  const tineW = i => warpAt(warps[i], TINE.x, W);                          // fork 指位置的翹曲高度：取放高度依 mapping 量測值修正
  const slotY = i => L.lpH + L.foup.slotY(i), over = 20;

  // ---------------------------------------------------------------- AGV 與 FOUP
  const agv = [1, 2].map(k => tl.track('agv' + k, { x: L.park[k - 1], fork: 940, ext: 0, on: 0 }));
  const e84 = [1, 2].map(k => tl.track('e84' + k, { step: 0 }));           // 交握（示意）：1 L_REQ／U_REQ、2 READY、3 BUSY、4 COMPT、0 結束
  const lp = [1, 2].map(k => tl.track('lp' + k, { dock: 0, clamp: 0, latch: 0, pull: 0, down: 0, map: 0, present: 0, auto: 1, alarm: 0 }));
  const foup = [1, 2].map(k => tl.track('foup' + k, { loc: 'agv' }));
  const A = S.agv, D = S.dock, hand = val(A.hand), extD = -L.foup.d / 2 - LOAD_PORT.dockStroke - L.agvZ, hi = L.lpH + L.foup.baseY + over, lo = L.lpH + L.foup.baseY - 10;
  const agvMove = k => moveTime(Math.abs(L.lpX[k] - L.park[k]), val(A.v)), slide = moveTime(extD, val(A.slide)), dz = moveTime(over, val(A.lift)), dz2 = moveTime(hi - lo - over, val(A.lift));
  const names = ['來源盒（滿載）', '目的盒（空盒）'];
  const ready = [];
  for (const k of [0, 1]) {
    const a = agv[k], h = e84[k], at = k * 2.5, nm = `AGV-${k + 1}`;
    a.add(agvMove(k), { x: L.lpX[k], on: 1 }, { at, action: `${nm} 送${names[k]}到 LP${k + 1}`, sub: '地面搬送，門面朝 Load Port', station: 0 });
    a.add(dz, { fork: hi }, { station: 0 });
    h.add(hand, { step: 1 }, { at: a.t, action: `LP${k + 1} 交握（E84 示意）`, sub: 'L_REQ → READY → BUSY → COMPT', station: 0, ease: STEP }); h.add(hand, { step: 2 }, { ease: STEP });
    a.hold(h.t); h.add(0, { step: 3 });
    a.add(slide, { ext: extD }, { action: `${nm} 移載叉伸出`, sub: `FOUP 底面高於載台定位銷 ${over} mm`, station: 0 });
    const down = a.add(dz, { fork: hi - over }, { action: `FOUP 放上 LP${k + 1}`, sub: '三支定位銷承接（kinematic coupling，示意）', station: 0 });
    foup[k].add(0, { loc: 'lp' }, { at: down.start + down.dur }); lp[k].add(0, { present: 1 }, { at: a.t });
    a.add(dz2, { fork: lo }, { station: 0 }); a.add(slide, { ext: 0 }, { action: `${nm} 移載叉退回`, station: 0 });
    h.add(hand, { step: 4 }, { at: a.t, ease: STEP }); h.add(0, { step: 0 });
    a.add(agvMove(k), { x: L.park[k] }, { at: h.t, action: `${nm} 離開`, station: 0 }); a.add(0, { on: 0 });
    // ---- 夾持、docking、開門＋mapping（開門合計＝型錄 20 s）
    const p = lp[k], pull = val(D.pull), latch = val(D.latch), open = val(S.loadPort.open);
    p.hold(h.t);
    p.add(val(D.clamp), { clamp: 1, auto: 1 }, { action: `LP${k + 1} 夾持`, sub: '夾持爪上升扣住 FOUP 底板', station: 1 });
    p.add(val(D.move), { dock: 1 }, { action: `LP${k + 1} docking`, sub: `載台前進 ${LOAD_PORT.dockStroke} mm，門框貼上介面板`, station: 1 });
    const o = p.add(latch, { latch: 1 }, { action: `LP${k + 1} 開鎖`, sub: 'latch key 旋轉 90°（示意）', station: 1 });
    p.add(pull, { pull: 1 }, { action: `LP${k + 1} 門往內拉`, station: 1 });
    p.add(0, { map: 1 });
    p.add(open - latch - pull, { down: 1 }, { action: `LP${k + 1} 開門下降＋mapping`, sub: k ? '空盒：確認 ' + n + ' 槽都沒有片' : `由上往下量 ${n} 槽的有無與翹曲`, station: 2, ease: t => t });
    p.add(0, { map: 0, alarm: !k && reject.some(Boolean) ? 1 : 0 });
    ready[k] = { open: p.t, from: o.start };
  }
  if (reject.some(Boolean)) lp[0].add(2, {}, { action: `翹曲超限報警：第 ${reject.flatMap((r, i) => r ? [i + 1] : []).join('、')} 槽不取`, sub: `容許 ±${limit.toFixed(2)} mm（槽距 ${L.foup.pitch} mm、相鄰反向的最壞情況）`, station: 2 });

  // ---------------------------------------------------------------- 機器人、對位站、面板
  const rb = tl.track('robot', { x: 0, y: L.lpH, th: 0, A: L.home, B: L.home });
  const al = tl.track('align', { light: 0, scan: 0, dx: 0, dz: 0, rot: 0, busy: 0, warp: 0 });
  const pn = warps.map((w, i) => tl.track('p' + (i + 1), { loc: 'src', dx: 0, dz: 0, rot: 0 }));
  const peak = { x: [0, 0], z: [0, 0], th: [0, 0], r: [0, 0] }, note = (k, d, t) => { peak[k][0] = Math.max(peak[k][0], peakVel(d, t)); peak[k][1] = Math.max(peak[k][1], peakAcc(d, t)); };
  // 走行、升降、旋轉同動：時間取最慢的一軸；持片時的合成加速度另外記下來（滑移檢查用）
  let carry = 0;
  const go = (v, o = {}) => {
    const s = rb.state, d = { x: Math.abs((v.x ?? s.x) - s.x), z: Math.abs((v.y ?? s.y) - s.y), th: Math.abs((v.th ?? s.th) - s.th) };
    const t = Math.max(moveTime(d.x, ax.x), moveTime(d.z, ax.z), moveTime(d.th, ax.th), .001);
    for (const k of ['x', 'z', 'th']) note(k, d[k], t);
    if (o.held) carry = Math.max(carry, Math.hypot(peakAcc(d.x, t), peakAcc(d.th * Math.PI / 180, t) * (L.home + 40)));
    return rb.add(t, v, o);
  };
  const arm = (id, r, o = {}) => { const d = Math.abs(r - rb.state[id]), t = moveTime(d, ax.r); note('r', d, t); if (o.held) carry = Math.max(carry, peakAcc(d, t)); return rb.add(t, { [id]: r }, o); };
  const slow = (y, o = {}) => { const d = Math.abs(y - rb.state.y), t = moveTime(d, ax.slow); note('z', d, t); return rb.add(t, { y }, o); };
  const pads = (id, y) => y - L.hands[id];                                   // 讓手 id 的吸附面到高度 y 時，升降軸的位置

  const alignerY = L.aligner.y, log = [], cycles = [];
  let prev = null, alignDone = 0;
  rb.hold(Math.max(ready[0].open, ready[1].open) - 1.2);
  const place = (i) => {                                                     // 下手把對位好的面板放進目的盒
    const y = slotY(i) + tineW(i), o = { station: 5 };
    go({ x: L.lpX[1], th: 0, y: pads('B', y + lift) }, { ...o, action: `第 ${i + 1} 片：轉向 LP2`, held: true });
    arm('B', L.reachLP, { ...o, action: `第 ${i + 1} 片：伸進目的盒第 ${i + 1} 槽`, held: true });
    slow(pads('B', y), { ...o, action: `第 ${i + 1} 片：放上支撐` }); pn[i].add(0, { loc: 'dst' }, { at: rb.t });
    slow(pads('B', y - under), o); const e = arm('B', L.home, { ...o, action: `第 ${i + 1} 片：手臂退出目的盒` });
    log.push({ i, placed: e.start }); cycles.push(rb.t);
  };
  const fromAligner = (i) => {                                              // 下手從對位站取走對位好的面板
    const y = alignerY + tineW(i), o = { station: 4 };
    go({ x: L.lpX[1], th: 90, y: pads('B', y - under) }, { ...o, action: `到對位站前` }); rb.hold(alignDone);
    arm('B', L.reachAL, { ...o, action: `第 ${i + 1} 片：下手伸進對位站` });
    slow(pads('B', y), o); pn[i].add(0, { loc: 'B', dx: 0, dz: 0, rot: 0 }, { at: rb.t }); al.add(0, { dx: 0, dz: 0, rot: 0 }, { at: rb.t });
    slow(pads('B', y + lift), { ...o, action: `第 ${i + 1} 片：抬離對位站` }); arm('B', L.home, { ...o, held: true });
  };
  const ad = { dx: val(S.aligner.dx), dz: val(S.aligner.dz), rot: val(S.aligner.rot) };
  for (const i of picks) {
    const y = slotY(i) + tineW(i), o = { station: 3 }, sgn = i % 2 ? -1 : 1, off = { dx: ad.dx * sgn, dz: ad.dz, rot: ad.rot * sgn };
    go({ x: L.lpX[0], th: 0, y: pads('A', y - under) }, { ...o, action: `到 LP1 前（第 ${i + 1} 槽）` }); if (i === picks[0]) rb.hold(Math.max(ready[0].open, ready[1].open));
    arm('A', L.reachLP, { ...o, action: `第 ${i + 1} 片：fork 進來源盒第 ${i + 1} 槽`, sub: `fork 頂面低於面板 ${under} mm` });
    slow(pads('A', y), { ...o, action: `第 ${i + 1} 片：接觸並吸附` }); pn[i].add(0, { loc: 'A', ...off }, { at: rb.t });
    slow(pads('A', y + lift), { ...o, action: `第 ${i + 1} 片：抬離支撐 ${lift} mm` });
    arm('A', L.home, { ...o, action: `第 ${i + 1} 片：退出來源盒`, held: true });
    go({ x: L.lpX[1], th: 90, y: prev !== null ? pads('B', alignerY + tineW(prev) - under) : pads('A', alignerY + tineW(i) + lift) }, { station: 4, action: `第 ${i + 1} 片：移到對位站`, held: true });
    if (prev !== null) { fromAligner(prev); go({ y: pads('A', alignerY + tineW(i) + lift) }, { station: 4, held: true }); }
    const q = { station: 4 };
    al.add(0, { warp: warps[i] }, { at: rb.t });                            // 吸盤與支撐先調到這一片的翹曲高度，面板才進來
    arm('A', L.reachAL, { ...q, action: `第 ${i + 1} 片：上手放上對位站`, held: true });
    slow(pads('A', alignerY + tineW(i)), q); pn[i].add(0, { loc: 'al' }, { at: rb.t }); al.add(0, off, { at: rb.t });
    slow(pads('A', alignerY + tineW(i) - under), q); arm('A', L.home, q);
    // 對位與讀 ID：機器人同時去放上一片、取下一片
    const T = val(S.aligner.time); al.add(0, { busy: 1, light: 1 }, { at: rb.t });
    al.add(T * .35, {}, { action: `第 ${i + 1} 片：角落取像`, sub: '相機抓面板兩個對角角落', station: 4 });
    al.add(T * .35, { dx: 0, dz: 0, rot: 0 }, { action: `第 ${i + 1} 片：XYθ 修正`, sub: `ΔX ${off.dx.toFixed(1)} mm、ΔY ${off.dz.toFixed(1)} mm、Δθ ${off.rot.toFixed(2)}°（示意）`, station: 4 });
    al.add(0, { scan: 1, light: 0 }); al.add(T * .3, {}, { action: `第 ${i + 1} 片：讀面板 ID`, station: 4 }); al.add(0, { scan: 0, busy: 0 }); alignDone = al.t;
    if (prev !== null) place(prev);
    prev = i;
  }
  if (prev !== null) { fromAligner(prev); place(prev); }
  go({ x: 0, th: 0, y: L.lpH }, { action: '機器人回待命位', station: 6 });
  const robotDone = rb.t, moveStart = rb.steps.find(s => s.station === 3)?.start ?? 0;

  // ---------------------------------------------------------------- 關門、undock、鬆夾、AGV 取走（關門合計＝型錄 15 s）
  for (const k of [0, 1]) {
    const p = lp[k], a = agv[k], h = e84[k], close = val(S.loadPort.close), pull = val(D.pull), latch = val(D.latch), nm = `AGV-${k + 1}`;
    p.hold(robotDone);
    p.add(close - latch - pull, { down: 0 }, { action: `LP${k + 1} 關門上升`, station: 6 }); p.add(pull, { pull: 0 }, { station: 6 }); p.add(latch, { latch: 0 }, { action: `LP${k + 1} 上鎖`, station: 6 });
    p.add(val(D.move), { dock: 0 }, { action: `LP${k + 1} undock`, station: 6 }); p.add(val(D.clamp), { clamp: 0 }, { action: `LP${k + 1} 鬆夾`, station: 6 });
    a.add(0, { on: 1 }, { at: p.t - agvMove(k) }); a.add(agvMove(k), { x: L.lpX[k] }, { action: `${nm} 來取${k ? '成品盒' : '來源盒'}`, station: 0 });
    h.add(hand, { step: 1 }, { at: Math.max(a.t, p.t), ease: STEP, action: `LP${k + 1} 取盒交握（E84 示意）`, sub: 'U_REQ → READY → BUSY → COMPT', station: 0 }); h.add(hand, { step: 2 }, { ease: STEP }); h.add(0, { step: 3 });
    a.hold(h.t); a.add(slide, { ext: extD }, { action: `${nm} 移載叉伸入`, station: 0 });
    a.add(dz2, { fork: hi - over }, { station: 0 }); foup[k].add(0, { loc: 'agv' }, { at: a.t });
    a.add(dz, { fork: hi }, { action: `${nm} 抬起 FOUP`, station: 0 }); lp[k].add(0, { present: 0, alarm: 0 }, { at: a.t });
    a.add(slide, { ext: 0 }, { action: `${nm} 收回 FOUP`, station: 0 }); h.add(hand, { step: 4 }, { at: a.t, ease: STEP }); h.add(0, { step: 0 });
    a.add(agvMove(k), { x: L.park[k] }, { at: h.t, action: `${nm} 載走`, station: 0 }); a.add(0, { on: 0 });
  }
  // 穩定節拍：相鄰兩片放妥的間隔（扣掉頭尾）
  const gaps = cycles.slice(1).map((t, k) => t - cycles[k]).slice(0, -1), cycle = gaps.length ? gaps.reduce((a, b) => a + b) / gaps.length : robotDone - moveStart;
  return { tl, warps, reject, picks, limit, cycle, cycles, ready, robotDone, moveStart, box: robotDone - moveStart, peak, carry, log, extD };
}
