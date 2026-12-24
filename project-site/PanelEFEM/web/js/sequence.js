// 流程排程：AGV 送盒 → 夾持、docking → 開門＋mapping → 整盤送到 Tray 平台 → 逐塊「下視定位、取料、上視定位、補償後送進後段設備、加工、取回、上視定位、補償後放回原凹槽」→ 整盤放到目的盒同一槽 → 關門退盒。
// 全部動作時間由行程與軸速度算出；多台設備並行用 createTimeline，彼此的等待寫在這裡（網頁與 tools/verify.mjs 共用 INTERLOCKS）。
import { createTimeline } from '@core/anim/track.js';
import { sCurveTime } from '@core/robot/motion.js';
import { LOAD_PORT } from '@core/models/panel.js';
import { SPEC, val, moveTime, peakAcc, peakVel, TRAY, D2R, compose, inverse, edgeGap, optics } from './spec.js';
import { ikWorld, nozzleAt, reachOf, ptpTime, RATING, YAW, OFF } from './scara.js';

export const STATIONS = ['交接', '開門', 'Mapping', '上料', '取料', '製程', '放回', '下料', '退盒'];
const STEP = t => (t > 0 ? 1 : 0);

// 到位閘門的規則：動作開始前要等的設備狀態（createArrivalGate 的 blocked 用；播放、跳播、驗證同一份）
const atStage = s => Math.max(s.robot.A, s.robot.B) > s.L.home + 60 && s.robot.th > 45;
export const INTERLOCKS = [
  { why: '手臂伸進來源盒前，LP1 的門要開妥', when: s => s.robot.A > s.L.home + 60 && s.robot.th < 45, ok: s => s.lp1.pull > .999 && s.lp1.down > .999 },
  { why: '手臂伸進目的盒前，LP2 的門要開妥', when: s => s.robot.B > s.L.home + 60 && s.robot.th < 45, ok: s => s.lp2.pull > .999 && s.lp2.down > .999 },
  { why: '面板機器人伸進 Tray 平台前，SCARA 要退到平台外', when: atStage, ok: s => s.noz.z > s.L.stage.z + s.L.panel.panelW / 2 + 80 },
  { why: 'SCARA 在 Tray 盤上方下降前，平台真空要建立、面板機器人要退出', when: s => s.noz.z < s.L.stage.z + s.L.panel.panelW / 2 && s.scara.d3 > 60, ok: s => s.stage.vac > .5 && !atStage(s) },
  { why: 'SCARA 在載台上方下降前，載台要停在收料位置', when: s => s.noz.z > s.L.up.z + 120 && s.scara.d3 > 60, ok: s => s.mc.out > .999 },
  { why: '載台進出時，自動門要全開', when: s => s.mc.out > .001 && s.mc.out < .999, ok: s => s.mc.door > .999 && (s.scara.d3 < 60 || s.noz.z < s.L.up.z + 120) },
  { why: '加工中，門要關妥、載台要在加工位置', when: s => s.mc.run > .5, ok: s => s.mc.door < .001 && s.mc.out < .001 },
  { why: '門動作前，FOUP 要夾持並停妥', when: s => s.lp1.latch > .01 || s.lp2.latch > .01, ok: s => (s.lp1.latch <= .01 || s.lp1.dock * s.lp1.clamp > .999) && (s.lp2.latch <= .01 || s.lp2.dock * s.lp2.clamp > .999) },
];
export const ARRIVAL = { tolerance: { interlock: 0 }, timeout: 5, maxStep: .05 };

// 示範用的誤差：依編號取固定的數值（不用亂數，倒序播放才會一致），範圍是 spec.js 的誤差上限
const wob = (i, k) => (((i * 53 + k * 29 + 17) * 37) % 41) / 20 - 1;
const jitter = (i, k, d, a = 0) => ({ x: wob(i, k) * d / Math.SQRT2, z: wob(i, k + 7) * d / Math.SQRT2, r: wob(i, k + 13) * a * D2R });
export const trayError = i => ({ x: (i % 2 ? -.8 : .8) * val(SPEC.err.tray), z: (i % 3 ? .6 : -.6) * val(SPEC.err.tray), r: (i % 2 ? 1 : -1) * val(SPEC.err.trayR) * D2R });
// 料件送來時在凹槽裡的位置：在間隙內任意靠，可能很接近槽邊（示範值，留 0.02 mm 以上）
export function restIn(i) {
  const g = val(SPEC.tray.gap), r = wob(i, 3) * .1 * D2R, room = edgeGap({ x: 0, z: 0, r });
  return { x: wob(i, 5) * Math.max(0, room - .02 * g / .5), z: wob(i, 9) * Math.max(0, room - .02 * g / .5), r };
}

export function buildSequence(L, { trays = val(SPEC.tray.demo), vision = true } = {}) {
  const tl = createTimeline(), S = SPEC, R = S.robot, ax = { x: val(R.x), z: val(R.z), th: val(R.th), r: val(R.r), slow: val(R.slow) };
  const under = val(R.under), lift = val(R.lift), n = L.slots, slotY = i => L.lpH + L.foup.slotY(i), over = 20;

  // ---------------------------------------------------------------- AGV 與 FOUP
  const agv = [1, 2].map(k => tl.track('agv' + k, { x: L.park[k - 1], fork: 940, ext: 0, on: 0 }));
  const e84 = [1, 2].map(k => tl.track('e84' + k, { step: 0 }));           // 交握（示意）：1 L_REQ／U_REQ、2 READY、3 BUSY、4 COMPT、0 結束
  const lp = [1, 2].map(k => tl.track('lp' + k, { dock: 0, clamp: 0, latch: 0, pull: 0, down: 0, map: 0, present: 0, auto: 1, alarm: 0 }));
  const foup = [1, 2].map(k => tl.track('foup' + k, { loc: 'agv' }));
  const A = S.agv, D = S.dock, hand = val(A.hand), extD = -L.foup.d / 2 - LOAD_PORT.dockStroke - L.agvZ, hi = L.lpH + L.foup.baseY + over, lo = L.lpH + L.foup.baseY - 10;
  const agvMove = k => moveTime(Math.abs(L.lpX[k] - L.park[k]), val(A.v)), slide = moveTime(extD, val(A.slide)), dz = moveTime(over, val(A.lift)), dz2 = moveTime(hi - lo - over, val(A.lift));
  const names = ['來源盒（未加工）', '目的盒（空盒）'], ready = [];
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
    p.add(open - latch - pull, { down: 1 }, { action: `LP${k + 1} 開門下降＋mapping`, sub: k ? `空盒：確認 ${n} 槽都沒有 Tray 盤` : `由上往下掃 ${n} 槽：有 Tray 盤的是第 ${Array.from({ length: trays }, (_, i) => i + 1).join('、')} 槽`, station: 2, ease: t => t });
    p.add(0, { map: 0 });
    ready[k] = { open: p.t, from: o.start };
  }

  // ---------------------------------------------------------------- 面板機器人、Tray 平台、Tray 盤、料件
  let rb = tl.track('robot', { x: 0, y: L.lpH, th: 0, A: L.home, B: L.home });
  const st = tl.track('stage', { vac: 0 }), mc = tl.track('mc', { door: 0, out: 0, run: 0 }), cam = tl.track('cam', { down: 0, up: 0 });
  const tray = Array.from({ length: trays }, (_, i) => tl.track('p' + (i + 1), { loc: 'src', x: 0, z: 0, r: 0 }));
  // 料件：loc tray／noz／chuck，x、z、r 是相對凹槽／吸嘴／載台的偏差（mm、rad）
  const piece = tray.map((_, i) => TRAY.pockets.map((_, k) => tl.track(`w${i + 1}_${k + 1}`, { loc: 'tray', ...restIn(i * TRAY.n + k), done: 0 })));
  const peak = { x: [0, 0], z: [0, 0], th: [0, 0], r: [0, 0] }, note = (k, d, t) => { peak[k][0] = Math.max(peak[k][0], peakVel(d, t)); peak[k][1] = Math.max(peak[k][1], peakAcc(d, t)); };
  // 走行、升降、旋轉同動：時間取最慢的一軸；持盤時的合成加速度另外記下來（滑移檢查用）
  let carry = 0;
  const go = (v, o = {}) => {
    const s = rb.state, d = { x: Math.abs((v.x ?? s.x) - s.x), z: Math.abs((v.y ?? s.y) - s.y), th: Math.abs((v.th ?? s.th) - s.th) };
    const t = Math.max(moveTime(d.x, ax.x), moveTime(d.z, ax.z), moveTime(d.th, ax.th), .001);
    for (const k of ['x', 'z', 'th']) note(k, d[k], t);
    if (o.held) carry = Math.max(carry, Math.hypot(peakAcc(d.x, t), peakAcc(d.th * D2R, t) * (L.home + 40)));
    return rb.add(t, v, o);
  };
  const arm = (id, r, o = {}) => { const d = Math.abs(r - rb.state[id]), t = moveTime(d, ax.r); note('r', d, t); if (o.held) carry = Math.max(carry, peakAcc(d, t)); return rb.add(t, { [id]: r }, o); };
  const slow = (y, o = {}) => { const d = Math.abs(y - rb.state.y), t = moveTime(d, ax.slow); note('z', d, t); return rb.add(t, { y }, o); };
  const pads = (id, y) => y - L.hands[id];                                   // 讓手 id 的吸附面到高度 y 時，升降軸的位置
  const Y = L.stage.y, tvac = val(S.stage.vac);

  // 上手取第 i 盤，回到機內
  function fetch(i, live = true) {
    const y = slotY(i), o = { station: 3 };
    go({ x: L.lpX[0], th: 0, y: pads('A', y - under) }, { ...o, action: `到 LP1 前（第 ${i + 1} 槽）` }); if (live && !i) rb.hold(Math.max(ready[0].open, ready[1].open));
    arm('A', L.reachLP, { ...o, action: `第 ${i + 1} 盤：fork 進來源盒第 ${i + 1} 槽`, sub: `fork 頂面低於 Tray 盤 ${under} mm` });
    slow(pads('A', y), { ...o, action: `第 ${i + 1} 盤：接觸並吸附` }); if (live) tray[i].add(0, { loc: 'A' }, { at: rb.t });
    slow(pads('A', y + lift), { ...o, action: `第 ${i + 1} 盤：抬離支撐 ${lift} mm` });
    arm('A', L.home, { ...o, action: `第 ${i + 1} 盤：退出來源盒`, held: true });
    go({ x: L.lpX[1], th: 90, y: i ? val(R.waitY) : pads('A', Y + lift) }, { ...o, action: `第 ${i + 1} 盤：移到 Tray 平台`, held: true });
  }
  // 上手把第 i 盤放上平台
  function put(i) {
    const o = { station: 3 };
    go({ y: pads('A', Y + lift) }, { ...o, held: true });
    arm('A', L.reachST, { ...o, action: `第 ${i + 1} 盤：放上 Tray 平台`, sub: '四支支撐墊承接，中央吸盤真空固定', held: true });
    slow(pads('A', Y), o); tray[i].add(0, { loc: 'st', ...trayError(i) }, { at: rb.t });
    st.add(tvac, { vac: 1 }, { at: rb.t, ease: STEP });
    slow(pads('A', Y - under), o); arm('A', L.home, { ...o, action: '上手退出平台' });
    return rb.t;
  }
  // 下手把完工的第 i 盤取走
  function take(i, done) {
    const o = { station: 7 };
    go({ x: L.lpX[1], th: 90, y: val(R.waitY) }, { ...o, action: '到 Tray 平台前等待' }); rb.hold(done); go({ y: pads('B', Y - under) }, o);
    arm('B', L.reachST, { ...o, action: `第 ${i + 1} 盤：下手伸進 Tray 平台` });
    st.add(tvac, { vac: 0 }, { at: rb.t - tvac, ease: STEP });
    slow(pads('B', Y), o); tray[i].add(0, { loc: 'B' }, { at: rb.t });
    slow(pads('B', Y + lift), { ...o, action: `第 ${i + 1} 盤：抬離平台` }); arm('B', L.home, { ...o, held: true });
  }
  const log = [];
  function store(i) {
    const y = slotY(i), o = { station: 7 };
    go({ y: Math.min(rb.state.y, val(R.waitY)) }, { ...o, held: true }); go({ x: L.lpX[1], th: 0 }, { ...o, action: `第 ${i + 1} 盤：轉向 LP2`, held: true }); go({ y: pads('B', y + lift) }, { ...o, held: true });
    arm('B', L.reachLP, { ...o, action: `第 ${i + 1} 盤：伸進目的盒第 ${i + 1} 槽`, held: true });
    slow(pads('B', y), { ...o, action: `第 ${i + 1} 盤：放上支撐` }); tray[i].add(0, { loc: 'dst' }, { at: rb.t });
    slow(pads('B', y - under), o); const e = arm('B', L.home, { ...o, action: `第 ${i + 1} 盤：手臂退出目的盒` });
    log.push({ i, placed: e.start });
  }

  // ---------------------------------------------------------------- SCARA：全部是關節角；目標由相機量測值算出，再加上示範用的手臂重複誤差
  const C = S.scara, E = S.err, SC = L.scara, near = val(C.near), HIGH = SC.y + 270 + OFF.noz.y;      // HIGH：Z 最上時吸嘴的高度
  const pieceT = val(S.piece.t), topTray = Y + TRAY.floor + pieceT, topChuck = L.tool.y + pieceT;
  const upPose = { x: L.up.x, z: L.up.z, r: YAW }, chuck = { x: L.tool.x, z: L.tool.load, r: YAW }, stage0 = { x: L.stage.x, z: L.stage.z, r: YAW };
  const shotY = topTray + optics(val(S.cam.downF)).wd, home = ikWorld(SC, 'noz', chuck, HIGH), miss = [];
  const sc = tl.track('scara', home), reach = [], pocketTime = [], measure = [];
  const target = (key, p, y, name) => { const q = ikWorld(SC, key, p, y, sc.state); if (!q) { miss.push(name); return sc.state; } const r = reachOf(SC, q); reach.push({ name, key, r: r.r, max: r.max, d3: q.d3, j1: q.j1, j2: q.j2 }); return q; };
  const swing = (key, p, y, held, o = {}) => { const q = target(key, p, y, o.action || ''); return sc.add(ptpTime(sc.state, q, RATING.max, { use: val(held ? C.useHeld : C.use), min: .25 }), q, o); };
  const rise = (y, v, o = {}) => { const d3 = sc.state.d3 + (nozzleAt(SC, sc.state).y - y), d = Math.abs(d3 - sc.state.d3); return sc.add(v ? Math.max(.1, sCurveTime(d, v)) : Math.max(.2, sCurveTime(d, RATING.max.d3 * val(C.useHeld))), { d3 }, o); };
  const sensed = (p, i, k, d, a = 0) => compose(p, jitter(i, k, d, a));       // 量測值＝真值＋誤差
  const nozNow = () => { const p = nozzleAt(SC, sc.state); return { x: p.x, z: p.z, r: p.r }; };
  const shoot = (which, extra, o) => { sc.hold(sc.t + val(C.settle)); cam.add(0, { [which]: 1 }, { at: sc.t }); const s = sc.add(val(S.cam.shot), {}, o); cam.add(0, { [which]: 0 }, { at: sc.t }); if (extra) sc.hold(sc.t + extra); return s; };
  // 相機對準某個姿態：吸嘴姿態固定 yaw，相機在 TCP「cam」
  const look = (p, o) => swing('cam', { x: p.x, z: p.z, r: YAW }, shotY, false, o);
  const pocketWorld = (i, k) => compose(compose(stage0, trayError(i)), TRAY.pockets[k]);

  const cycles = [];
  let nextShot = 0;
  // 處理一盤：start 是面板機器人退出平台的時間
  function processTray(i, start) {
    const seen = {}, N = TRAY.n, id = (k) => `第 ${i + 1} 盤第 ${k + 1} 塊`, seq = k => i * N + k;
    sc.hold(start);
    // ---- 基準點與 ID：Tray 盤實際位置
    if (vision) TRAY.marks.forEach((m, j) => {
      const w = compose(stage0, m);
      look(w, { station: 4, action: `第 ${i + 1} 盤：下視相機移到基準點 ${j + 1}` });
      shoot('down', j ? val(S.cam.calcT) : val(S.cam.read), { station: 4, action: `第 ${i + 1} 盤：拍基準點 ${j + 1}${j ? '，算出盤的位置與角度' : '＋讀 Tray ID'}`, event: { kind: 'mark', tray: i, j } });
    });
    const T0 = compose(stage0, vision ? trayError(i) : { x: 0, z: 0, r: 0 });                       // 控制系統認知的 Tray 盤位置
    // 下視拍凹槽 k：seen[k]＝凹槽位置的量測值
    const photo = (k, what, station) => {
      const nom = compose(T0, TRAY.pockets[k]); look(nom, { station, action: `${id(k)}：下視相機移到凹槽上方` });
      shoot('down', val(S.cam.calcT), { station, action: `${id(k)}：${what}`, event: { kind: 'pocket', tray: i, k } });
      seen[k] = sensed(pocketWorld(i, k), seq(k), 21 + nextShot++ % 5, val(E.down));
    };
    const act = (p, k, j) => compose(p, jitter(seq(k), 31 + j, val(E.repeat)));                   // 手臂實際停下的位置
    const grab = (k, loc) => { const now = inverse(nozNow()), w = piece[i][k], s = w.state, base = loc === 'tray' ? pocketWorld(i, k) : chuck, rel = compose(now, compose(base, { x: s.x, z: s.z, r: s.r })), slip = jitter(seq(k), loc === 'tray' ? 41 : 47, val(E.slip)); w.add(0, { loc: 'noz', x: rel.x + slip.x, z: rel.z + slip.z, r: rel.r + slip.r }, { at: sc.t }); };
    const drop = (k, loc, done) => { const w = piece[i][k], s = w.state, base = loc === 'tray' ? pocketWorld(i, k) : chuck, p = compose(inverse(base), compose(nozNow(), { x: s.x, z: s.z, r: s.r })), slip = jitter(seq(k), loc === 'tray' ? 53 : 59, val(E.slip)); w.add(0, { loc, x: p.x + slip.x, z: p.z + slip.z, r: p.r + slip.r, ...(done !== undefined ? { done } : {}) }, { at: sc.t }); };
    // 上視量測：料件在吸嘴上的偏移（含誤差與校正殘差）
    const upLook = (k, station) => {
      swing('noz', upPose, HIGH, true, { station, action: `${id(k)}：移到上視相機` });
      if (!vision) return { x: 0, z: 0, r: 0 };
      shoot('up', val(S.cam.calcT), { station, action: `${id(k)}：上視量偏移與角度`, event: { kind: 'up', tray: i, k } });
      const s = piece[i][k].state, m = jitter(seq(k), 61 + station, val(E.up) + val(E.calib), val(E.ang));
      const r = { x: s.x + m.x, z: s.z + m.z, r: s.r + m.r }; measure.push({ t: sc.t, tray: i, k, x: r.x, z: r.z, r: r.r }); return r;
    };
    // 從凹槽取料：對準量到的料件中心吸取 → 微抬 → 在槽內置中 → 垂直抬出
    const pick = (k) => {
      const w = piece[i][k].state, P = pocketWorld(i, k), real = compose(P, { x: w.x, z: w.z, r: w.r });
      const aim = vision ? sensed(real, seq(k), 71, val(E.down)) : compose(stage0, TRAY.pockets[k]), o = { station: 4 };
      swing('noz', act(aim, k, 0), topTray + near, false, { ...o, action: `${id(k)}：吸嘴對準料件中心` });
      rise(topTray, val(C.slow), { ...o, action: `${id(k)}：下降接觸` }); sc.hold(sc.t + val(C.vacOn)); grab(k, 'tray'); const t0 = sc.t;
      rise(topTray + val(C.micro), val(C.slow), { ...o, action: `${id(k)}：微抬 ${val(C.micro)} mm` });
      if (vision) { const q = target('noz', act(seen[k], k, 1), topTray + val(C.micro), '槽內置中'); sc.add(.2, q, { ...o, action: `${id(k)}：在凹槽內置中`, sub: '離開槽底、還沒出槽口，先把四邊間隙拉平均' }); }
      const t1 = sc.t; rise(topTray + TRAY.h, val(C.slow) * 3, { ...o, action: `${id(k)}：垂直抬出凹槽` }); pocketTime.push({ tray: i, k, from: t0, clear: t1, to: sc.t, kind: 'out' });
      rise(HIGH, 0, o);
    };
    const place = (k, m) => {
      const goal = vision ? compose(seen[k], inverse(m)) : compose(stage0, TRAY.pockets[k]), o = { station: 6 };
      swing('noz', act(goal, k, 2), topTray + TRAY.h, true, { ...o, action: `${id(k)}：補償後移到原凹槽上方`, sub: vision ? `補償 ΔX ${(-m.x).toFixed(2)}、ΔY ${(-m.z).toFixed(2)} mm、Δθ ${(-m.r / D2R).toFixed(2)}°` : '沒有補償' });
      const t0 = sc.t; rise(topTray, val(C.slow) * 2, { ...o, action: `${id(k)}：垂直放進凹槽` }); sc.hold(sc.t + val(C.vacOff)); drop(k, 'tray'); pocketTime.push({ tray: i, k, from: t0, to: sc.t, kind: 'in' });
      cycles.push(sc.t); rise(topTray + TRAY.h, 0, o);
    };
    const load = (k, m) => {
      const goal = vision ? compose(chuck, inverse(m)) : chuck, o = { station: 5 };
      swing('noz', act(goal, k, 3), HIGH, true, { ...o, action: `${id(k)}：補償後移到設備載台`, sub: vision ? `補償 ΔX ${(-m.x).toFixed(2)}、ΔY ${(-m.z).toFixed(2)} mm、Δθ ${(-m.r / D2R).toFixed(2)}°` : '沒有補償' }); sc.hold(mc.t);
      rise(topChuck + near, 0, o); rise(topChuck, val(C.slow), { ...o, action: `${id(k)}：放上載台` }); sc.hold(sc.t + val(C.vacOff)); drop(k, 'chuck'); rise(topChuck + near, val(C.slow) * 2, o); rise(HIGH, 0, o);
      const q = { station: 5 }, door = val(S.tool.door), sh = val(S.tool.shuttle);
      mc.add(sh, { out: 0 }, { ...q, at: sc.t, action: `${id(k)}：載台收進設備` }); mc.add(door, { door: 0 }, { ...q, action: '自動門關閉' });
      mc.add(0, { run: 1 }); mc.add(L.process, {}, { ...q, action: `${id(k)}：加工 ${L.process} s`, sub: '後段設備外形與加工時間是示意' }); mc.add(0, { run: 0 });
      const w = piece[i][k], sft = jitter(seq(k), 67, val(E.work), val(E.workR)); w.add(L.process, { x: w.state.x + sft.x, z: w.state.z + sft.z, r: w.state.r + sft.r }, { at: mc.t - L.process }); w.add(0, { done: 1 });
      mc.add(door, { door: 1 }, { ...q, action: '自動門開啟' }); mc.add(sh, { out: 1 }, { ...q, action: `${id(k)}：載台送出` });
    };
    const unload = (k) => {
      const o = { station: 5 };
      swing('noz', act(chuck, k, 4), HIGH, false, { ...o, action: '在載台上方等待' }); sc.hold(mc.t);
      rise(topChuck + near, 0, o); rise(topChuck, val(C.slow), { ...o, action: `${id(k)}：從載台吸取` }); sc.hold(sc.t + val(C.vacOn)); grab(k, 'chuck'); rise(topChuck + near, val(C.slow) * 2, o); rise(HIGH, 0, o);
    };
    // ---- 逐塊循環。加工的 20 s 裡先拍好「放回的凹槽」「下一塊」，並複檢上一塊，取放時不用再等拍照
    if (!mc.steps.length) { mc.add(val(S.tool.door), { door: 1 }, { at: start, station: 5, action: '自動門開啟' }); mc.add(val(S.tool.shuttle), { out: 1 }, { station: 5, action: '空載台送出' }); }
    if (vision) photo(0, '拍凹槽與料件', 4);
    pick(0); let m = upLook(0, 4);
    for (let k = 0; k < N; k++) {
      load(k, m);
      if (vision) {
        if (k) photo(k - 1, '複檢放回的位置', 6);
        photo(k, '先拍要放回的空凹槽', 6); if (k < N - 1) photo(k + 1, '先拍下一塊', 4);
      }
      unload(k); m = upLook(k, 6); place(k, m);
      if (k < N - 1) { pick(k + 1); m = upLook(k + 1, 4); }
    }
    if (vision) photo(N - 1, '複檢放回的位置', 6);
    swing('noz', chuck, HIGH, false, { station: 6, action: 'SCARA 退到平台外' });
    return sc.t;
  }

  rb.hold(Math.max(ready[0].open, ready[1].open) - 1.2);
  const trayDone = [], onStage = [];
  for (let i = 0; i < trays; i++) {
    if (i) {                                                                 // 先試算取盤要多久，讓新的一盤剛好在上一盤做完時到平台前
      const real = rb, probe = createTimeline().track('probe', rb.state), k0 = carry; rb = probe; fetch(i, false); const need = rb.t; rb = real; carry = k0;
      rb.hold(trayDone[i - 1] - need);
    }
    fetch(i);
    if (i) take(i - 1, trayDone[i - 1]);
    onStage[i] = put(i); trayDone[i] = processTray(i, onStage[i]);
    if (i) store(i - 1);
  }
  take(trays - 1, trayDone[trays - 1]); store(trays - 1);
  go({ x: 0, th: 0, y: L.lpH }, { action: '機器人回待命位', station: 8 });
  mc.add(val(S.tool.shuttle), { out: 0 }, { at: sc.t, station: 8, action: '空載台收回' }); mc.add(val(S.tool.door), { door: 0 }, { station: 8, action: '自動門關閉' });
  const robotDone = rb.t, moveStart = rb.steps.find(s => s.station === 3)?.start ?? 0;

  // ---------------------------------------------------------------- 關門、undock、鬆夾、AGV 取走（關門合計＝型錄 15 s）
  for (const k of [0, 1]) {
    const p = lp[k], a = agv[k], h = e84[k], close = val(S.loadPort.close), pull = val(D.pull), latch = val(D.latch), nm = `AGV-${k + 1}`;
    p.hold(robotDone);
    p.add(close - latch - pull, { down: 0 }, { action: `LP${k + 1} 關門上升`, station: 8 }); p.add(pull, { pull: 0 }, { station: 8 }); p.add(latch, { latch: 0 }, { action: `LP${k + 1} 上鎖`, station: 8 });
    p.add(val(D.move), { dock: 0 }, { action: `LP${k + 1} undock`, station: 8 }); p.add(val(D.clamp), { clamp: 0 }, { action: `LP${k + 1} 鬆夾`, station: 8 });
    a.add(0, { on: 1 }, { at: p.t - agvMove(k) }); a.add(agvMove(k), { x: L.lpX[k] }, { action: `${nm} 來取${k ? '完工盒' : '來源盒'}`, station: 0 });
    h.add(hand, { step: 1 }, { at: Math.max(a.t, p.t), ease: STEP, action: `LP${k + 1} 取盒交握（E84 示意）`, sub: 'U_REQ → READY → BUSY → COMPT', station: 0 }); h.add(hand, { step: 2 }, { ease: STEP }); h.add(0, { step: 3 });
    a.hold(h.t); a.add(slide, { ext: extD }, { action: `${nm} 移載叉伸入`, station: 0 });
    a.add(dz2, { fork: hi - over }, { station: 0 }); foup[k].add(0, { loc: 'agv' }, { at: a.t });
    a.add(dz, { fork: hi }, { action: `${nm} 抬起 FOUP`, station: 0 }); lp[k].add(0, { present: 0, alarm: 0 }, { at: a.t });
    a.add(slide, { ext: 0 }, { action: `${nm} 收回 FOUP`, station: 0 }); h.add(hand, { step: 4 }, { at: a.t, ease: STEP }); h.add(0, { step: 0 });
    a.add(agvMove(k), { x: L.park[k] }, { at: h.t, action: `${nm} 載走`, station: 0 }); a.add(0, { on: 0 });
  }
  // ---------------------------------------------------------------- 節拍：同一盤內相鄰兩塊放回的間隔；盤與盤之間另加換盤時間
  const N = TRAY.n, inTray = cycles.flatMap((t, k) => k % N ? [t - cycles[k - 1]] : []), cycle = inTray.reduce((a, b) => a + b, 0) / inTray.length;
  const busy = L.process + 2 * (val(S.tool.door) + val(S.tool.shuttle)), trayTime = trays > 1 ? cycles[N] - cycles[0] : trayDone[0] - onStage[0];
  return { tl, trays, cycle, cycles, busy, exchange: cycle - busy, trayTime, boxTime: trayTime * L.slots, ready, robotDone, moveStart, box: robotDone - moveStart, peak, carry, log, extD, reach, miss, pocketTime, measure, trayDone, onStage, HIGH, topTray };
}
