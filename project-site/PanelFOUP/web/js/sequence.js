// 流程排程：用離散事件模擬（kit.js 的 createSim）讓每個殼體、門、載具、托盤各跑自己的流程，
// 誰等誰由資源（工位、手臂、穿梭車）的佔用決定，不是手排的時間表。輸出是 createTimeline 的時間軌，網頁、檢查、簡報共用。
// 手臂動作時間一律用 ptpTime／chainPath 依型錄最高關節速度 × 使用率算；製程時間取自 spec.js。
import * as THREE from 'three';
import { createTimeline, linear } from '@core/anim/track.js';
import { linTime } from '@core/robot/motion.js';
import { cycleReport } from '@core/anim/cycle.js';
import { SPEC, val, UNITS, ZONES } from './spec.js';
import { createSim, JOINTS } from './kit.js';

export const STATIONS = ZONES, SETS = 3;
const S = SPEC, V = (...a) => new THREE.Vector3(...a), R90 = Math.PI / 2, D2R = Math.PI / 180;
const T4 = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z), RX = a => new THREE.Matrix4().makeRotationX(a), RY = a => new THREE.Matrix4().makeRotationY(a), RZ = a => new THREE.Matrix4().makeRotationZ(a);
export const seatM = ({ pos, yaw = 0, flat = false }) => { const m = T4(...pos).multiply(RY(yaw * D2R)); return flat ? m.multiply(RX(-R90)) : m; };
// 夾持座：工件相對工具（工具 −Y 向前，原點在吸盤面）的位置
export const GRASP = L => ({ shell: T4(0, -L.shellTop, 0), door: RX(-R90), combR: RX(-R90), combL: RY(Math.PI).multiply(RX(-R90)), foup: T4(0, -L.h, 0), packed: T4(0, -L.box.h - 1.3, 0) });

// 到位閘門的規則：手臂進到某個區域、腔體開始運轉前，設備必須在的狀態（播放、跳播、驗證共用同一份）
const all = (s, f) => [0, 1, 2].every(k => f(s['car' + k], s['tray' + k]));
export const INTERLOCKS = [
  { why: 'R1 進殼體模具前，開模要完成', when: s => s.R1.zone === 'mould', ok: s => s.immS.o > .999 },
  { why: 'R2 進門模具前，開模要完成', when: s => s.R2.zone === 'mould', ok: s => s.immD.o > .999 },
  { why: 'R1 上清洗載具前，載具升降台要在上位', when: s => s.R1.zone === 'carrier', ok: s => Math.abs(s.lift0.y - s.L.roll) < .5 },
  { why: 'R1、R2 取放量測件前，滑台要退回', when: s => s.R1.zone === 'measure' || s.R2.zone === 'measure', ok: s => (s.R1.zone !== 'measure' || s.measS.slide < .001) && (s.R2.zone !== 'measure' || s.measD.slide < .001) },
  { why: 'R2 取放冷卻抽屜前，該層抽屜要拉到底', when: s => /^drawer/.test(s.R2.zone), ok: s => s['cD' + s.R2.zone.at(-1)].v > .999 },
  { why: '濕洗、除液、真空乾燥運轉時，腔門要關', when: s => s.wash.on || s.drain.on || [0, 1, 2, 3].some(k => s['dry' + k].on), ok: s => (!s.wash.on || s.wash.in + s.wash.out < .001) && (!s.drain.on || s.drain.in + s.drain.out < .001) && [0, 1, 2, 3].every(k => !s['dry' + k].on || s['dry' + k].open < .001) },
  { why: '傳遞窗兩道門不可同時打開', when: s => s.win.a > .001, ok: s => s.win.b < .001 },
  { why: 'R3 卸載前，載具要停在卸載位', when: s => s.R3.zone === 'carrier', ok: s => Math.abs(s.liftU.y - s.L.roll) < .5 },
  { why: 'R4 進殼體前，托盤要停在齒排站', when: s => s.R4.zone === 'tray', ok: s => !all(s, (_, t) => Math.abs(t.x - s.L.P(1)) > .5) },
  { why: 'R5 合門前，托盤要停在合門站', when: s => s.R5.zone === 'tray', ok: s => !all(s, (_, t) => Math.abs(t.x - s.L.P(6)) > .5) },
  { why: 'R6 取放前，Load Port 要鬆夾並退回', when: s => s.R6.zone === 'lp', ok: s => s.lp.dock < .001 && s.lp.clamp < .001 },
  { why: 'Load Port 開鎖前，FOUP 要夾持並停妥', when: s => s.lp.latch > .001, ok: s => s.lp.dock * s.lp.clamp > .999 },
  { why: '成品 AOI 取像時，R6 要停在檢查位', when: s => s.aoi.shot > 0, ok: s => s.R6.zone === 'aoi' },
  { why: '濾網站轉盤頂升或轉動時，托盤要停在濾網站', when: s => s.turn.up > .001 || s.turn.r > .001, ok: s => !all(s, (_, t) => Math.abs(t.x - s.L.P(4)) > .5) },
  { why: '濾網作業員動手時，轉盤要轉到位', when: s => s.filter.work > 0, ok: s => s.turn.r > .999 },
];
export const ARRIVAL = { tolerance: { interlock: 0 }, timeout: 5, maxStep: .5 };

export function buildSequence(L, robots, geo, { ng = '' } = {}) {
  const tl = createTimeline(), sim = createSim(), tr = {}, track = (n, b) => (tr[n] = tl.track(n, b)), sig = () => Array.from({ length: SETS }, () => sim.signal()), res = Object.fromEntries(Object.entries(UNITS).map(([k, u]) => [k, sim.res(k, u.n)]));
  const G = GRASP(L), Gi = Object.fromEntries(Object.entries(G).map(([k, m]) => [k, m.clone().invert()])), N = L.line, { P, zA, zD, D } = L, idx = [0, 1, 2], T0 = 4, H = L.H;
  // ---------------------------------------------------------------- 時間軌
  track('immS', { o: 0 }); track('immD', { o: 0 }); track('degS', { v: 0 }); track('degD', { v: 0 }); track('measS', { slide: 0, scan: 0, aoi: 0 }); track('measD', { slide: 0, scan: 0, aoi: 0 }); for (const k of idx) { track('cS' + k, { v: 0 }); track('cD' + k, { v: 0 }); }
  track('lift0', { y: L.low }); track('liftU', { y: L.roll }); track('wash', { in: 0, out: 0, on: 0 }); track('drain', { in: 0, out: 0, on: 0 }); track('shuttle', { x: N.S }); track('win', { a: 0, b: 0 }); for (const k of [0, 1, 2, 3]) track('dry' + k, { open: 0, on: 0 });
  track('liftA', { y: L.low }); track('liftB', { y: L.roll }); track('flip', { y: L.flipY, rot: 0, grip: 0, gz: zA, gy: 1960, px: 190, drive: 0, turn: 0 }); track('rfid', { up: 0, scan: 0 }); track('turn', { up: 0, r: 0 }); track('latchLock', { down: 0, turn: 0 }); for (const k of ['gasket', 'filter', 'latch', 'repair', 'pack']) track(k, { work: 0, t: 0 });
  track('leak', { on: 0, ok: 0, ng: 0 }); track('func', { near: 0, latch: 0, pull: 0 }); track('lp', { dock: 0, clamp: 0, latch: 0, pull: 0, down: 0, map: 0, who: -1 }); track('aoi', { shot: 0, ok: 0, ng: 0 }); track('lid', { x: 1, y: 0 }); track('agv', { x: -2300, fork: 120, has: 0 }); track('gate', { v: 0 }); track('driver', { d: 0 });
  for (const k of idx) {
    track('car' + k, { x: N.W0 + 1750 * k, y: L.low, z: 0 }); track('tray' + k, { x: P(0) - 1350 * k, y: L.low, r: 0 }); track('s' + k, { on: 'mS', vis: 0 }); track('d' + k, { on: 'mD', vis: 0, x: D.D0, latch: 0, parts: 0, open: 0 });
    track('cR' + k, { on: 'comb' + 2 * k }); track('cL' + k, { on: 'comb' + (2 * k + 1) }); track('b' + k, { on: 'baseSt' + k }); track('f' + k, { on: 'flangeSt' + k }); track('g' + k, { on: '' }); track('fl' + k, { on: '' }); track('tg' + k, { on: '' }); track('bb' + k, { on: k ? '' : 'packBase' }); track('bl' + k, { on: k ? '' : 'lid' });
  }
  const put = (name, vals) => tr[name].add(0, vals, { at: sim.now });
  const run = (name, dur, vals, unit, action, sub, o = {}) => { tr[name].add(dur, vals, { at: sim.now, station: UNITS[unit]?.zone, action, sub, ...o }); if (tr[name].t > sim.now + dur + 1e-6) throw new Error(`${name} 的動作重疊（${action}，${sim.now.toFixed(1)} s）`); return dur; };
  const conv = d => linTime(d, val(S.move.conv), { accel: val(S.move.acc) }), liftT = linTime(L.roll - L.low, val(S.move.lift)), door = val(S.move.chamber);

  // ---------------------------------------------------------------- 站的佔用紀錄：enter → leave，等下一站的時間另計為 blocked
  const visits = [];
  const enter = (unit, item) => { const v = { unit, item, start: sim.now, end: null, blocked: 0, leave() { v.end = sim.now; } }; visits.push(v); return v; };
  function* want(r, ...vs) { const t = sim.now; yield r.get(); for (const v of vs) v.blocked += sim.now - t; }
  function* until(s, ...vs) { const t = sim.now; if (!s.on) yield s.wait; for (const v of vs) v.blocked += sim.now - t; }

  // ---------------------------------------------------------------- 手臂
  const line = val(S.robot.line), near = val(S.robot.near), gripT = val(S.robot.grip), rs = {}, poses = [], LIFT = L.shellTop + 40;
  const poseOf = (M, g) => { const m = M.clone().multiply(Gi[g]), t = V(), q = new THREE.Quaternion(); m.decompose(t, q, V()); return { target: t, rot: q }; };
  const shift = (p, x, y, z) => ({ target: p.target.clone().add(V(x, y, z)), rot: p.rot });
  const down = (x, y, z, yaw = 0) => ({ target: V(x, y, z), rot: new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw * D2R) });
  for (const [id, home] of Object.entries({ R1: down(1300, 1650, -300, 90), R2: down(4300, 1300, 640, 90), R3: down(14600, 1700, 5400), R4: down(12900, 1350, 6150), R5: down(6900, 1100, 6900), R6: down(3000, 1800, 6300) })) {
    const R = robots[id], q0 = Object.fromEntries(JOINTS.map(n => [n, R.arm.q[n]])), r = R.solve(home, { ...q0, j1: 0 }); rs[id] = { R, q: r.q, pose: home, home, q0: r.q }; track(id, { ...r.q, zone: '' }); if (r.err.position > .5) throw new Error(`${id} 待命姿態到不了（${r.err.position.toFixed(1)} mm）`);
  }
  // go：點到點；ln：直線。回傳時間讓流程等待
  const step = (id, pose, how, v, unit, action, o = {}) => {
    const k = rs[id], r = how === 'ptp' ? k.R.ptp(k.q, pose) : k.R.line(k.q, k.pose, pose, v);
    if (r.err.position > .5 || r.err.angle > .5) k.bad = (k.bad || []).concat(`${action || ''} 差 ${r.err.position.toFixed(1)} mm／${r.err.angle.toFixed(1)}°`);
    poses.push({ id, name: action, pose, err: r.err.position }); run(id, r.T, { ...r.q, ...(o.zone !== undefined ? { zone: o.zone } : {}) }, unit, action, o.sub, r.motion ? { motion: r.motion, ease: linear } : {}); k.q = r.q; k.pose = pose; return r.T;
  };
  const go = (id, p, unit, action, o) => step(id, p, 'ptp', 0, unit, action, o), ln = (id, p, v, unit, action, o) => step(id, p, 'line', v, unit, action, o);
  function* grab(item, on) { yield gripT; put(item, { on }); }
  // 標準搬運：從座 a（矩陣）到座 b；up 抬高量。zoneA、zoneB 是互鎖用的區域名稱
  function* carry(id, item, g, a, b, unit, what, o = {}) {
    const up = o.up ?? LIFT, upB = o.upB ?? up, pa = a.M && poseOf(a.M, g), pb = poseOf(b.M, g), hold = `${id}.${g}`;
    if (a.M) { if (o.viaA) yield go(id, o.viaA(pa), unit, `${id} 收著手臂轉到${a.name}方向`, { zone: '' }); yield go(id, shift(pa, 0, up, 0), unit, `${id} 到${a.name}上方`, { zone: '' }); if (o.ready) yield* o.ready(); yield ln(id, pa, near, unit, `${id} 下降取${what}`, { zone: a.zone ?? '' }); yield* grab(item, hold); if (o.taken) o.taken(); yield ln(id, shift(pa, 0, up, 0), line, unit, `${id} 取起${what}`); if (o.tuck) yield go(id, shift(pa, ...o.tuck), unit, `${id} 收回手臂再轉身`); }
    if (o.via) yield go(id, o.via(pb), unit, `${id} 收回手臂轉身`, { zone: '' });
    yield (o.viaLine ? ln(id, shift(pb, 0, upB, 0), line, unit, `${id} 搬${what}到${b.name}`) : go(id, shift(pb, 0, upB, 0), unit, `${id} 搬${what}到${b.name}`, { zone: '' })); if (o.before) yield* o.before(); yield ln(id, pb, near, unit, `${id} 放下${what}`, { zone: b.zone ?? '' }); yield* grab(item, b.on); yield ln(id, shift(pb, 0, upB, 0), line, unit, `${id} 離開${b.name}`); put(id, { zone: '' });
  }
  const st = (k, on, name, zone) => ({ M: seatM(L.st[k]), on, name, zone });
  const carTop = L.roll + L.carT + 36, carM = (x, z, kind) => kind === 's' ? seatM({ pos: [x + L.carS, carTop - L.cz, z], yaw: 90 }) : seatM({ pos: [x + L.carD, carTop + 32, z], yaw: 90, flat: true });
  const trayM = i => seatM({ pos: [P(i), H, zA] }), beltM = x => seatM({ pos: [x, H + 32, zD], flat: true });

  // ---------------------------------------------------------------- Z1 殼體
  const good = [], shellOn = sig(), carReady = sig(), wantDoor = sig(), doorOn = sig(), prod = idx.map(k => ({ k, si: null }));
  const coolFree = { S: [0, 1, 2], D: [0, 1, 2] };
  function* shell(i) {
    yield T0 + i * val(S.mould.shellCycle); const m = enter('immS', i), n = `殼體 ${i + 1}`; put('s' + i, { vis: 1 }); yield run('immS', val(S.mould.open), { o: 1 }, 'immS', `${n}：開模`);
    let next = enter('degS', i); next.start = Infinity; yield* want(res.degS, m); yield* want(res.R1, m); let r = enter('R1', i);
    // 模內取件：從側面進模具，下降吸住頂面，沿模仁方向拉出，再退出模具
    const M = seatM({ pos: [L.mouldS.x0, L.mouldS.y - (30 + L.shellTop) / 2, L.mouldS.z], yaw: -90 }), p = poseOf(M, 'shell'), mouth = { target: V(0, p.target.y + 90, L.mouldS.z + 1000 + L.w / 2 + 70), rot: p.rot };
    yield go('R1', mouth, 'R1', 'R1 到模具側面', { zone: '' }); yield ln('R1', shift(p, 0, 90, 0), line, 'R1', 'R1 進模具', { zone: 'mould' }); yield ln('R1', p, near, 'R1', `R1 吸住${n}頂面`); yield* grab('s' + i, 'R1.shell');
    yield ln('R1', shift(p, L.pull, 0, 0), line * .7, 'R1', `R1 把${n}從模仁拉出`, { sub: `行程 ${L.pull} mm` }); yield ln('R1', { ...mouth, target: V(p.target.x + L.pull, p.target.y, mouth.target.z) }, line, 'R1', `R1 帶${n}退出模具`); put('R1', { zone: '' }); yield ln('R1', { ...mouth, target: V(-650, p.target.y, mouth.target.z) }, line, 'R1', `R1 沿機台外側平移`); yield ln('R1', { ...mouth, target: V(-1000, p.target.y, L.mouldS.z + 1000 + Math.hypot(L.w, L.d) / 2 + 25) }, line, 'R1', `R1 離開哥林柱再轉身`);
    run('immS', val(S.mould.close), { o: 0 }, 'immS', '殼體射出機合模，下一模射出'); const b = st('degS', 'degS', '去澆口站'), pb = poseOf(b.M, 'shell');
    yield go('R1', shift(pb, 0, LIFT, 0), 'R1', `R1 搬${n}到去澆口站`); next.start = sim.now; yield ln('R1', pb, near, 'R1', `R1 放下${n}`); yield* grab('s' + i, 'degS'); yield ln('R1', shift(pb, 0, LIFT, 0), line, 'R1', 'R1 離開去澆口站'); res.R1.free(); r.leave(); m.end = m.start + val(S.mould.shellCycle);
    const dg = val(S.z1.degate); yield run('degS', dg * .5, { v: 1 }, 'degS', `${n}：切除澆口`); yield run('degS', dg * .5, { v: 0 }, 'degS', `${n}：刀具退回`);
    // 冷卻整形
    yield* want(res.coolS, next); const c = coolFree.S.shift(); yield* want(res.R1, next); r = enter('R1', i); let cv = enter('coolS', i); yield* carry('R1', 's' + i, 'shell', st('degS', 'degS', '去澆口站'), st('coolS' + c, 'coolS' + c, `冷卻治具 ${c + 1}`), 'R1', n); res.R1.free(); r.leave(); res.degS.free(); next.leave();
    yield run('cS' + c, 2, { v: 1 }, 'coolS', `${n}：冷卻治具 ${c + 1} 合爪`); yield run('cS' + c, val(S.z1.cool), {}, 'coolS', `${n}：冷卻整形 ${val(S.z1.cool)} s`); yield run('cS' + c, 2, { v: 0 }, 'coolS', `${n}：治具張開`);
    // 尺寸量測
    yield* want(res.measS, cv); yield* want(res.R1, cv); r = enter('R1', i); const mv = enter('measS', i); yield* carry('R1', 's' + i, 'shell', st('coolS' + c, 'coolS' + c, `冷卻治具 ${c + 1}`), st('measS', 'measS', '殼體量測站', 'measure'), 'R1', n); res.R1.free(); r.leave(); res.coolS.free(); coolFree.S.push(c); cv.leave();
    yield* measure('measS', n); const bad = ng === 'dim' && i === 1;
    if (bad) { yield* want(res.R1, mv); r = enter('R1', i); yield* carry('R1', 's' + i, 'shell', st('measS', 'measS', '殼體量測站', 'measure'), st('ngS', 'ngS', 'NG 料車'), 'R1', `${n}（尺寸 NG）`); res.R1.free(); r.leave(); res.measS.free(); mv.leave(); return; }
    const k = good.length; good.push(i); prod[k].si = i; yield* until(carReady[k], mv); yield* want(res.R1, mv); r = enter('R1', i); yield* carry('R1', 's' + i, 'shell', st('measS', 'measS', '殼體量測站', 'measure'), { M: carM(N.W0, 0, 's'), on: `car${k}.s`, name: '清洗載具', zone: 'carrier' }, 'R1', n); res.R1.free(); r.leave(); res.measS.free(); mv.leave(); shellOn[k].fire();
  }
  function* measure(name, n) { const T = val(S.z1.measure), a = 6; yield run(name, a, { slide: 1 }, name, `${n}：送進量測龍門`); const s = T - 2 * a; run(name, 0, { scan: -1 }, name); yield run(name, s / 2, { scan: 1 }, name, `${n}：掃描基準面與門框平面度`); yield run(name, s / 2, { scan: -1 }, name, `${n}：掃描槽位安裝面`); const c = val(S.z1.aoi); run(name, 0, { scan: 0, aoi: 1 }, name); yield run(name, c / 2, { slide: .45 }, name, `${n}：外觀檢測，通過相機（毛邊、缺料、黑點）`, '', { ease: linear }); yield run(name, c / 2, { slide: 1 }, name, `${n}：外觀檢測，反向打光再拍一次（刮傷）`, '', { ease: linear }); put(name, { aoi: 0 }); yield run(name, a, { slide: 0 }, name, `${n}：量測與外觀檢測完成，退回`); }
  // Z1 門：流程相同；配合殼體的節拍射出
  function* doorPart(i) {
    yield T0 + 20 + i * val(S.mould.shellCycle); const n = `門 ${i + 1}`, m = enter('immD', i), it = 'd' + i, up = 230, side = -520 - (L.dw + L.dh) / 4 - 45, turn = p => ({ target: V(5000, 1400, 1100), rot: p.rot }), via = p => ({ target: V(4300, p.target.y + up, 640 - (L.dw - 550) * .75), rot: p.rot }), home2 = () => go('R2', rs.R2.home, 'R2', 'R2 回待命位', { zone: '' }); put(it, { vis: 1 }); yield run('immD', val(S.mould.open), { o: 1 }, 'immD', `${n}：開模`); yield* want(res.degD, m); yield* want(res.R2, m); let r = enter('R2', i), dv = enter('degD', i);
    const M = seatM({ pos: [L.mouldD.x0 + L.mouldD.x, L.mouldD.y, L.mouldD.z], yaw: 90 }).multiply(RZ(R90)), p = poseOf(M, 'door'), out = side;
    yield go('R2', turn(rs.R2.home), 'R2', 'R2 轉到模具側', { zone: '' }); yield go('R2', shift(p, 190, 300, out), 'R2', 'R2 到門模具側面上方'); yield ln('R2', shift(p, 190, 0, out), line, 'R2', 'R2 下降到門模具側面'); yield ln('R2', shift(p, 190, 0, 0), line, 'R2', 'R2 進模具', { zone: 'mould' }); yield ln('R2', p, near, 'R2', `R2 吸住${n}外側面`); yield* grab(it, 'R2.door'); yield ln('R2', shift(p, 190, 0, 0), near, 'R2', `R2 把${n}拉離模仁`); yield ln('R2', shift(p, 190, 0, out), line, 'R2', `R2 帶${n}退出模具`); yield ln('R2', shift(p, 190, 300, out), line, 'R2', `R2 抬高${n}再轉身`); put('R2', { zone: '' }); run('immD', val(S.mould.close), { o: 0 }, 'immD', '門射出機合模');
    const b = st('degD', 'degD', '門去澆口站'), pb = poseOf(b.M, 'door'); yield go('R2', turn(pb), 'R2', `R2 把${n}轉成平放`); yield go('R2', shift(pb, 0, up, 0), 'R2', `R2 搬${n}到去澆口站`); yield ln('R2', pb, near, 'R2', `R2 放下${n}`); yield* grab(it, 'degD'); yield ln('R2', shift(pb, 0, up, 0), line, 'R2', 'R2 離開去澆口站'); res.R2.free(); r.leave(); m.end = m.start + val(S.mould.doorCycle);
    const dg = val(S.z1.degate); yield* want(res.coolD, dv); const c = coolFree.D.shift(); run('cD' + c, 3, { v: 1 }, 'coolD', `冷卻架第 ${c + 1} 層拉出`); yield run('degD', dg * .5, { v: 1 }, 'degD', `${n}：切除澆口`); yield run('degD', dg * .5, { v: 0 }, 'degD', `${n}：刀具退回`);
    yield* want(res.R2, dv); r = enter('R2', i); const cv = enter('coolD', i), seatC = st('coolD' + c, 'coolD' + c, `冷卻架第 ${c + 1} 層`, 'drawer' + c); yield* carry('R2', it, 'door', st('degD', 'degD', '門去澆口站'), seatC, 'R2', n, { up }); res.R2.free(); r.leave(); res.degD.free(); dv.leave();
    yield run('cD' + c, 3, { v: 0 }, 'coolD', `${n}：抽屜推回`); yield run('cD' + c, val(S.z1.cool), {}, 'coolD', `${n}：冷卻整形 ${val(S.z1.cool)} s`); yield* want(res.measD, cv); yield run('cD' + c, 3, { v: 1 }, 'coolD', `${n}：抽屜拉出`);
    yield* want(res.R2, cv); r = enter('R2', i); const mv = enter('measD', i); yield* carry('R2', it, 'door', seatC, st('measD', 'measD', '門量測站', 'measure'), 'R2', n, { up, via }); yield home2(); res.R2.free(); r.leave(); run('cD' + c, 3, { v: 0 }, 'coolD', '空抽屜推回'); yield 0; res.coolD.free(); coolFree.D.push(c); cv.leave();
    yield* measure('measD', n); yield* until(wantDoor[i], mv); yield* want(res.R2, mv); r = enter('R2', i); yield* carry('R2', it, 'door', st('measD', 'measD', '門量測站', 'measure'), { M: carM(N.WD, 0, 'd'), on: `car${i}.d`, name: '清洗載具' }, 'R2', n, { up, via, viaLine: true }); yield home2(); res.R2.free(); r.leave(); res.measD.free(); mv.leave(); doorOn[i].fire();
  }

  // ---------------------------------------------------------------- Z2 清洗載具
  const W0 = sim.res('W0'), WD = sim.res('WD'), U0 = sim.res('U0'), atU = sig(), unloaded = sig(), dryFree = [0, 1, 2, 3]; const lane = [N.W0 + 1750, N.W0 + 3500], laneNext = () => { const x = Math.max(N.W0, ...lane) + 1750; lane.push(x); return x; };   // 下層回流車道上排隊的空載具
  function* carrier(k) {
    const c = 'car' + k, n = `第 ${k + 1} 批`, mx = (x, o) => run(c, conv(Math.abs(x - tr[c].state.x)), { x }, 'load', ...o), mz = (z, unit, a) => run(c, conv(Math.abs(z - tr[c].state.z)), { z }, unit, a);
    yield W0.get(); if (k) yield run('lift0', liftT, { y: L.low }, 'load', '升降台下降接空載具'); if (k) { lane.splice(lane.indexOf(tr[c].state.x), 1); yield mx(N.W0, ['空載具進升降台']); } run('lift0', liftT, { y: L.roll }, 'load', '空清洗載具升到工作高度'); yield run(c, liftT, { y: L.roll }, 'load'); carReady[k].fire(); yield* until(shellOn[k]); let v = enter('load', k); yield* want(WD, v); yield mx(N.WD, [`${n}：載具到上門位`]); W0.free(); wantDoor[k].fire(); yield* until(doorOn[k], v);
    yield* want(res.wash, v); yield run('wash', door, { in: 1 }, 'wash', '濕洗腔入口開門'); let w = enter('wash', k); yield mx(N.wash, [`${n}：進濕洗腔`]); WD.free(); v.leave(); yield run('wash', door, { in: 0 }, 'wash', '濕洗腔關門'); put('wash', { on: 1 }); yield run('wash', val(S.z2.wash), {}, 'wash', `${n}：濕洗 ${val(S.z2.wash)} s`); put('wash', { on: 0 });
    yield* want(res.drain, w); run('drain', door, { in: 1 }, 'drain', '除液腔入口開門'); yield run('wash', door, { out: 1 }, 'wash', '濕洗腔出口開門'); const d = enter('drain', k); yield mx(N.drain, [`${n}：進除液腔`]); run('drain', door, { in: 0 }, 'drain', '除液腔關門'); yield run('wash', door, { out: 0 }, 'wash', '濕洗腔出口關門'); res.wash.free(); w.leave();
    const dr = val(S.z2.drain); put('drain', { on: .02 }); yield run('drain', dr / 2, { on: .98 }, 'drain', `${n}：風刀除液 ${dr} s`); yield run('drain', dr / 2, { on: .02 }, 'drain', `${n}：風刀回程`); put('drain', { on: 0 });
    yield* want(res.dry, d); const j = dryFree.shift(); yield* want(res.shuttle, d); let h = enter('shuttle', k); const sh = (x, a) => { const T = linTime(Math.abs(x - tr.shuttle.state.x), val(S.move.shuttle), { accel: val(S.move.acc) }); run('shuttle', T, { x }, 'shuttle', a); return T; };
    yield sh(N.S, '穿梭車到除液出口'); yield run('drain', door, { out: 1 }, 'drain', '除液腔出口開門'); yield mx(N.S, [`${n}：上穿梭車`]); run('drain', door, { out: 0 }, 'drain', '除液腔出口關門'); const e = enter('dry', k); yield door; res.drain.free(); d.leave();
    const ride = (x, a) => { const T = sh(x, a); if (T > 0) run(c, T, { x }, 'shuttle'); return T; }; yield ride(N.dryX[j], `穿梭車送${n}到乾燥腔 ${j + 1}`); yield run('dry' + j, door, { open: 1 }, 'dry', `乾燥腔 ${j + 1} 開門`); yield mz(N.dryZ[j], 'dry', `${n}：進乾燥腔 ${j + 1}`); res.shuttle.free(); h.leave();
    yield run('dry' + j, door, { open: 0 }, 'dry', `乾燥腔 ${j + 1} 關門`); put('dry' + j, { on: 1 }); yield run('dry' + j, val(S.z2.dry), {}, 'dry', `${n}：真空乾燥 ${val(S.z2.dry)} s`); put('dry' + j, { on: 0 });
    yield* want(res.window, e); yield* want(res.shuttle, e); h = enter('shuttle', k); yield sh(N.dryX[j], `穿梭車到乾燥腔 ${j + 1}`); yield run('dry' + j, door, { open: 1 }, 'dry', `乾燥腔 ${j + 1} 開門`); yield mz(0, 'dry', `${n}：出乾燥腔`); run('dry' + j, door, { open: 0 }, 'dry', `乾燥腔 ${j + 1} 關門`); yield door; res.dry.free(); dryFree.push(j); e.leave();
    yield ride(N.winX, `穿梭車送${n}到傳遞窗`); const q = enter('window', k); yield run('win', door, { a: 1 }, 'window', '傳遞窗外門打開'); yield mz(N.winZ, 'window', `${n}：進傳遞窗`); res.shuttle.free(); h.leave(); yield run('win', door, { a: 0 }, 'window', '傳遞窗外門關閉'); yield run('win', val(S.z2.window), {}, 'window', `${n}：傳遞窗換氣 ${val(S.z2.window)} s`);
    yield* want(U0, q); yield run('win', door, { b: 1 }, 'window', '傳遞窗內門打開'); yield mz(N.U, 'window', `${n}：進無塵室`); yield run('win', door, { b: 0 }, 'window', '傳遞窗內門關閉'); res.window.free(); q.leave(); atU[k].fire(); yield* until(unloaded[k]);
    run('liftU', liftT, { y: L.low }, 'load', '空載具下降到回流層'); yield run(c, liftT, { y: L.low }, 'load'); yield mz(0, 'load', '空載具回流'); run('liftU', liftT, { y: L.roll }, 'load', '卸載升降台回上位'); yield liftT; U0.free(); yield mx(laneNext(), ['空載具沿下層回到上料端']);
  }

  // ---------------------------------------------------------------- Z3 組裝
  const Pr = Array.from({ length: 7 }, (_, i) => sim.res('P' + i)), Dr = Object.fromEntries(Object.keys(D).map(k => [k, sim.res(k)])), trayReady = sig(), seated = sig(), doorEnd = sig(), taken = sig(), out6 = sig(), closed = sig(); const tlane = [P(0) - 1350, P(0) - 2700], tlaneNext = () => { const x = Math.min(P(0), ...tlane) - 1350; tlane.push(x); return x; };
  function* unload(k) {
    yield* until(atU[k]); const n = `第 ${k + 1} 顆`; yield* until(trayReady[k]); let r = enter('R3', k), s = 's' + prod[k].si; yield* carry('R3', s, 'shell', { M: carM(N.winX, N.U, 's'), name: '清洗載具', zone: 'carrier' }, { M: trayM(0), on: `tray${k}.f`, name: '組裝托盤' }, 'R3', `${n}殼體`); seated[k].fire();
    yield Dr.D0.get(); yield* carry('R3', 'd' + k, 'door', { M: carM(N.winX, N.U, 'd'), name: '清洗載具', zone: 'carrier' }, { M: beltM(D.D0), on: 'belt', name: '門輸送線' }, 'R3', `${n}門`, { up: 420 }); r.leave(); unloaded[k].fire(); sim.start(doorLine(k));
  }
  function* doorLine(k) {
    const t = 'd' + k, n = `第 ${k + 1} 顆門`, mv = (x, u) => run(t, conv(Math.abs(x - tr[t].state.x)), { x }, u, `${n}：輸送`); yield Dr.latch.get(); const v = enter('latch', k); yield mv(D.latch, 'latch'); Dr.D0.free(); yield* manual('latch', val(S.z3.latch), `${n}：作業員裝 latch 細件`); put(t, { parts: 1 });
    yield* want(Dr.lock, v); const w = enter('latchLock', k); yield mv(D.lock, 'latchLock'); Dr.latch.free(); v.leave(); const T = val(S.z3.latchLock); yield run('latchLock', 3, { down: 1 }, 'latchLock', `${n}：蓋板鎖附`); yield run('latchLock', T - 6, { turn: 12 }, 'latchLock', '', '', { ease: linear }); yield run('latchLock', 3, { down: 0 }, 'latchLock', '鎖附軸退回');
    let prev = 'lock'; for (const q of ['q2', 'q1', 'end']) { yield* want(Dr[q], ...(prev === 'lock' ? [w] : [])); yield mv(D[q], 'close'); Dr[prev].free(); if (prev === 'lock') w.leave(); prev = q; } doorEnd[k].fire(); yield* until(taken[k]); Dr.end.free();
  }
  function* manual(name, T, action) { put(name, { work: 1 }); yield run(name, T, { t: tr[name].state.t + T }, name, action, '人工', { ease: linear }); put(name, { work: 0 }); }
  function* trayRun(k) {
    const t = 'tray' + k, n = `第 ${k + 1} 顆`; let v = null; yield Pr[0].get(); if (k) { yield run('liftA', liftT, { y: L.low }, 'R3', '托盤升降台下降'); tlane.splice(tlane.indexOf(tr[t].state.x), 1); yield run(t, conv(1350 * k), { x: P(0) }, 'R3', '空托盤到升降台'); } run('liftA', liftT, { y: L.roll }, 'R3', '空托盤升到工作高度'); yield run(t, liftT, { y: L.roll }, 'R3'); trayReady[k].fire(); yield* until(seated[k]);
    const si = prod[k].si, S0 = `S${si}`, next = function* (i, unit) { yield* want(Pr[i], ...(v ? [v] : [])); const w = enter(unit, k); yield run(t, conv(1350), { x: P(i) }, unit, `${n}：托盤到${UNITS[unit].name.replace(/ R\d$/, '')}站`); Pr[i - 1].free(); v?.leave(); v = w; };
    // 3-2 齒排
    yield* next(1, 'comb'); const M1 = trayM(1), gc = geo.gripComb;
    for (const [c, s] of [['cR', 1], ['cL', -1]]) {
      const g = s > 0 ? 'combR' : 'combL', side = s > 0 ? '右' : '左', a = poseOf(seatM(geo.combSeat[2 * k + (s > 0 ? 0 : 1)]), g), F = poseOf(M1.clone().multiply(T4(s * gc[0], gc[1], gc[2])), g), dx = -s * 24;
      yield go('R4', shift(a, -70, 0, 0), 'comb', `R4 到齒排料架`, { zone: '' }); yield ln('R4', a, near, 'comb', `R4 夾${side}齒排`); yield* grab(c + k, `R4.${g}`); yield ln('R4', shift(a, 0, 400, 0), line * .6, 'comb', `R4 抬出${side}齒排`);
      yield go('R4', shift(F, dx, 5, 520), 'comb', `R4 帶${side}齒排到殼體開口`); yield ln('R4', shift(F, dx, 5, 0), line, 'comb', `R4 把${side}齒排送進殼體`, { zone: 'tray' }); yield ln('R4', F, near, 'comb', `R4 側移貼上側壁`); yield* grab(c + k, `${S0}.${g}`); yield ln('R4', shift(F, 0, 0, 60), near, 'comb');
      // 鎖附：工具轉 180°，鎖附軸伸出，鎖上下兩點
      yield ln('R4', shift(F, -s * 60, 0, 420), line, 'comb', 'R4 退出殼體', { zone: '' }); const tip = robots.R4.tip[0], w = poseOf(M1.clone().multiply(T4(s * gc[0], gc[1], gc[2])), s > 0 ? 'combL' : 'combR');
      for (const [j, y] of [[0, 75], [1, -75]]) { const q = shift(w, s * tip, y, 44); if (!j) { yield go('R4', shift(q, 0, 0, 380), 'comb', `R4 換鎖附軸`); yield run('driver', 1, { d: 1 }, 'comb', '鎖附軸伸出'); yield ln('R4', shift(q, 0, 0, 30), line, 'comb', `R4 對準${side}齒排鎖點 1`, { zone: 'tray' }); } else yield ln('R4', shift(q, 0, 0, 30), near, 'comb', `R4 對準${side}齒排鎖點 2`); yield ln('R4', q, near, 'comb'); yield val(S.z3.screw); yield ln('R4', shift(q, 0, 0, 30), near, 'comb', '鎖附完成'); if (j) { yield ln('R4', shift(q, 0, 0, 420), line, 'comb', 'R4 退出殼體', { zone: '' }); put('R4', { zone: '' }); yield run('driver', 1, { d: 0 }, 'comb', '鎖附軸縮回'); } }
    }
    yield go('R4', rs.R4.home, 'comb', 'R4 回待命位', { zone: '' });
    // 3-3 翻轉、鎖底板；翻回、鎖凸緣
    yield* next(2, 'flip'); const f = (T, o, a) => run('flip', T, o, 'flip', a), lt = val(S.z3.flipLock), yLow = H + geo.flipMid, hi = 1960; yield f(4, { y: yLow }, `${n}：夾臂下降`); yield f(2, { grip: 1 }, `${n}：夾住殼體兩側`); put('s' + si, { on: 'flip' }); yield f(5, { y: L.flipY }, `${n}：抬離托盤`); run('flip', 5, { rot: 1, gz: L.stackZ, gy: hi }, 'flip', `${n}：翻轉 180°，龍門去取底板`); yield 5;
    const bT = L.standBase(k), bY = L.flipY + geo.flipMid - 12; yield f(3, { gy: bT }, '吸住底板'); yield gripT; put('b' + k, { on: 'ganB' }); yield f(3, { gy: hi }, '取起底板'); yield f(3, { gz: zA }, '移到殼體上方'); yield f(3, { gy: bY }, `${n}：放上底板`); put('b' + k, { on: `${S0}.base` });
    const lock = function* (y, px, dz, what) { yield f(1.5, { gy: y + 110, px }); for (const q of [-1, 1]) { yield f(1.5, { gz: zA + q * dz }); yield f(1, { gy: y + 32 }); yield f(1, { drive: 1 }, `${n}：鎖${what}`); yield run('flip', lt / 2 - 4, { turn: tr.flip.state.turn + 8 }, 'flip', '', '', { ease: linear }); yield f(1, { drive: 0 }); yield f(1, { gy: y + 110 }); } };
    yield* lock(bY, 190, L.d / 2 - 75, '底板'); yield f(3, { gy: hi }, '龍門上升'); yield f(5, { rot: 0, gz: L.flangeZ }, `${n}：翻回正放，龍門去取凸緣`); yield f(5, { y: yLow }, `${n}：放回托盤`); put('s' + si, { on: `tray${k}.f` });
    yield f(4, { gy: L.standFlange(k) }, '吸住頂部凸緣'); yield gripT; put('f' + k, { on: 'ganF' }); yield f(4, { gy: hi }, '取起凸緣'); yield f(3, { gz: zA }, '移到殼體上方'); yield f(4, { gy: H + L.h }, `${n}：放上頂部凸緣`); put('f' + k, { on: `${S0}.flange` }); yield* lock(H + L.h, 112, 100, '頂部凸緣'); yield f(2, { grip: 0 }, '夾臂放開'); yield f(4, { gy: hi, gz: zA, y: L.flipY }, '夾臂與龍門退回');
    // 3-4、3-5 人工
    yield* next(3, 'gasket'); yield* manual('gasket', val(S.z3.gasket), `${n}：作業員裝門框墊圈`); put('g' + k, { on: `${S0}.gasket` }); yield* next(4, 'filter');
    const tu = val(S.z3.turnUp), tT = val(S.z3.turn), spin = function* (dur, head, tray, a) { run('turn', dur, head, 'filter', a); yield run(t, dur, tray, 'filter'); };      // 轉盤與托盤同動
    yield* spin(tu, { up: 1 }, { y: L.roll + L.turn.lift }, `${n}：轉盤頂升`); yield* spin(tT, { r: 1 }, { r: 1 }, `${n}：轉 180°，背面朝作業員`);
    yield* manual('filter', val(S.z3.filter), `${n}：作業員裝濾網與 purge 接頭`); put('fl' + k, { on: `${S0}.filter` });
    yield* spin(tT, { r: 0 }, { r: 0 }, `${n}：轉回原方向`); yield* spin(tu, { up: 0 }, { y: L.roll }, `${n}：轉盤降下`);
    // 3-7 RFID
    put('tg' + k, { on: 'tagSeat' }); yield* next(5, 'rfid'); const rt = val(S.z3.rfid); yield run('rfid', rt * .25, { up: 1 }, 'rfid', `${n}：由下方貼附 RFID`); put('tg' + k, { on: `${S0}.tag` }); yield run('rfid', rt * .25, { up: 0 }, 'rfid', '貼附頭退回'); put('rfid', { scan: 1 }); yield run('rfid', rt * .5, {}, 'rfid', `${n}：讀取驗證`); put('rfid', { scan: 0 });
    // 3-8 合門
    yield* next(6, 'close'); yield* until(doorEnd[k], v); const a = poseOf(beltM(D.end), 'door'), F = poseOf(trayM(6).multiply(T4(...geo.doorOrigin)), 'door'), dk = 'd' + k; yield go('R5', shift(a, 0, 200, 0), 'close', 'R5 到門線末端'); yield ln('R5', a, near, 'close', `R5 吸住${n}的門`); yield* grab(dk, 'R5.door'); yield ln('R5', shift(a, 0, 260, 0), line, 'close', 'R5 取起門'); taken[k].fire();
    run(dk, .8, { latch: 1 }, 'close'); yield go('R5', shift(F, 0, 0, 460), 'close', `R5 帶門到殼體開口前`); yield ln('R5', F, near, 'close', `R5 把門裝進殼體`, { zone: 'tray' }); yield run(dk, val(S.z3.lock), { latch: 0 }, 'close', `${n}：門上鎖`); yield* grab(dk, `${S0}.door`); yield ln('R5', shift(F, 0, 0, 460), line, 'close', 'R5 退開'); yield go('R5', rs.R5.home, 'close', 'R5 回待命位', { zone: '' }); closed[k].fire();
    yield* until(out6[k], v); v.leave(); run('liftB', liftT, { y: L.low }, 'close', '空托盤下降'); yield run(t, liftT, { y: L.low }, 'close'); const tx = tlaneNext(); yield run(t, conv(tx - P(6)), { x: tx }, 'close', '空托盤沿下層回流'); yield run('liftB', liftT, { y: L.roll }, 'close', '末端升降台回上位'); Pr[6].free();
  }

  // ---------------------------------------------------------------- Z4 測試、包裝、出貨
  const shipped = [], lastOut = []; const total = ng ? 2 : 3;
  const home6 = function* (q) { if (q) yield go('R6', inward(q, 1350), 'R6', 'R6 收回手臂'); yield go('R6', rs.R6.home, 'R6', 'R6 回待命位', { zone: '' }); };
  // R6 換站時先把工件收近底座再轉身：沿目標方位、離底座 r mm，避開圍籬轉角與成品 AOI 的立柱
  const inward = (p, r) => { const [bx, , bz] = L.R.R6.pos, dx = p.target.x - bx, dz = p.target.z - bz, k = r / Math.hypot(dx, dz); return { target: V(bx + dx * k, p.target.y + 640, bz + dz * k), rot: p.rot }; };
  function* foup(k) {
    yield* until(closed[k]); const si = prod[k].si, s = 's' + si, n = `第 ${k + 1} 顆`, dk = 'd' + k, S0 = `S${si}`, LK = L.h + 0; let v, r;
    const hop = function* (g, a, b, unit, o = {}) { yield* want(res[unit], ...(v ? [v] : [])); yield* want(res.R6, ...(v ? [v] : [])); r = enter('R6', k); const w = enter(unit, k); yield* carry('R6', s, g, a, b, 'R6', o.what ?? n, { up: 520, ...o }); if (o.home) yield* home6(); res.R6.free(); r.leave(); if (v) { res[v.unit].free(); v.leave(); } v = w; };
    const tray = { M: trayM(6), name: '合門站' }, leak = st('leak', 'leak', '氣密測試台'), func = st('func', 'func', '門功能測試台'), lpS = { M: seatM({ pos: [L.lp.x, L.lp.y, L.lp.z - L.d / 2 - 70] }), on: 'lp', name: 'Load Port', zone: 'lp' }, pack = st('pack', 'pack', '包裝台');
    yield* hop('foup', tray, leak, 'leak', { taken: () => { } }); out6[k].fire(); put('leak', { ok: 0, ng: 0 }); const lT = val(S.z4.leak), bad = ng === 'leak' && k === 1; yield run('leak', 3, { on: 1 }, 'leak', `${n}：接上充氣接頭`); yield run('leak', lT - 6, {}, 'leak', `${n}：充氣、穩壓、量壓降`); yield run('leak', 3, { on: 0 }, 'leak', `${n}：氣密${bad ? ' NG' : ' OK'}`); put('leak', bad ? { ng: 1 } : { ok: 1 });
    if (bad) { yield* hop('foup', leak, st('repair', 'repair', '返修台'), 'repair', { what: `${n}（氣密 NG）`, home: true, up: 640, upB: 780, tuck: [450, 780, 150] }); yield* manual('repair', 240, `${n}：作業員檢查墊圈與門（返修）`); return; }
    yield* hop('foup', leak, func, 'func'); const F = (T, o, a) => run('func', T, o, 'func', a), ft = val(S.z4.func) / 6; yield F(ft, { near: 1 }, `${n}：取門頭靠上`); run(dk, ft / 2, { latch: 1 }, 'func'); yield F(ft / 2, { latch: 1 }, `${n}：latch 開鎖`); yield F(ft * 1.5, { pull: 1 }, `${n}：取門`); yield F(ft * 1.5, { pull: 0 }, `${n}：裝回門`); run(dk, ft / 2, { latch: 0 }, 'func'); yield F(ft / 2, { latch: 0 }, `${n}：latch 上鎖`); yield F(ft, { near: 0 }, `${n}：取門頭退回`);
    yield* hop('foup', func, lpS, 'lp', { up: 640 }); const Q = (T, o, a) => run('lp', T, o, 'lp', a), hd = val(S.z4.lpHandle), op = val(S.z4.lpOpen), cl = val(S.z4.lpClose); put('lp', { who: k }); yield Q(hd / 3, { clamp: 1 }, `${n}：Load Port 夾持`); yield Q(hd * 2 / 3, { dock: 1 }, `${n}：docking`); run(dk, 1.5, { latch: 1 }, 'lp'); yield Q(1.5, { latch: 1 }, `${n}：Load Port 開鎖`); yield Q(1.5, { pull: 1 }, `${n}：門往內拉`); put('lp', { map: 1 }); yield Q(op - 3, { down: 1 }, `${n}：開門、mapping`); put('lp', { map: 0 }); yield 2; yield Q(cl - 3, { down: 0 }, `${n}：關門`); yield Q(1.5, { pull: 0 }, `${n}：門推回`); run(dk, 1.5, { latch: 0 }, 'lp'); yield Q(1.5, { latch: 0 }, `${n}：Load Port 上鎖`); yield Q(hd * 2 / 3, { dock: 0 }, `${n}：undock`); yield Q(hd / 3, { clamp: 0 }, `${n}：鬆夾`); put('lp', { who: -1 });
    // 成品 AOI：R6 從 Load Port 取出後停在固定相機前，轉四面取像；先確定下一站空著才取件，避免夾著成品等待
    const scrap = ng === 'aoi' && k === 1, dest = scrap ? 'repair' : 'pack', aT = val(S.z4.aoiShot); yield* want(res[dest], v); yield* want(res.R6, v); r = enter('R6', k);
    const pl = poseOf(lpS.M, 'foup'), face = yaw => poseOf(seatM({ pos: [L.aoi.pos[0], L.aoi.pos[1] - L.cz, L.aoi.pos[2]], yaw }), 'foup'); yield go('R6', shift(pl, 0, 640, 0), 'R6', 'R6 到 Load Port 上方', { zone: '' }); yield ln('R6', pl, near, 'R6', `R6 下降取${n}`, { zone: 'lp' }); yield* grab(s, 'R6.foup'); yield ln('R6', shift(pl, 0, 640, 0), line, 'R6', `R6 取起${n}`);
    const seen = enter('aoi', k); yield* want(res.aoi); put('aoi', { ok: 0, ng: 0 });
    for (const [i, yaw] of [-90, 0, 90, 180].entries()) { yield go('R6', face(yaw), 'aoi', i ? `${n}：R6 轉到第 ${i + 1} 面` : `R6 帶${n}到成品 AOI`, { zone: '' }); if (!i) { res.lp.free(); v.leave(); } put('R6', { zone: 'aoi' }); put('aoi', { shot: 1 }); yield run('aoi', aT, {}, 'aoi', `${n}：成品 AOI 第 ${i + 1} 面取像`); put('aoi', { shot: 0 }); }
    put('aoi', scrap ? { ng: 1 } : { ok: 1 }); res.aoi.free(); seen.leave(); v = enter(dest, k);
    yield* carry('R6', s, 'foup', {}, scrap ? st('repair', 'repair', '返修台') : pack, 'R6', scrap ? `${n}（外觀 NG）` : n, { up: 640, upB: scrap ? 780 : 640, via: q => inward(q, scrap ? 1250 : 1350) }); yield* home6(poseOf(st(dest, dest, '').M, 'foup')); res.R6.free(); r.leave();
    if (scrap) { yield* manual('repair', 240, `${n}：作業員複判外觀瑕疵（返修或報廢）`); return; }
    const j = shipped.length; shipped.push(k); const pT = val(S.z4.pack); put('pack', { work: 1 }); run('pack', pT, { t: tr.pack.state.t + pT }, 'pack', `${n}：套潔淨袋、裝箱`, '人工', { ease: linear }); yield pT * .55; const ld = (T, o, a) => run('lid', T, o, 'pack', a); yield ld(pT * .15, { y: 1 }, '抬起上蓋'); yield ld(pT * .15, { x: 0 }, '移到箱體上方'); yield ld(pT * .15, { y: 0 }, `${n}：蓋上外箱`); put('pack', { work: 0 }); put('bb' + j, { on: `${S0}.bb` }); put('bl' + j, { on: `${S0}.bl` });
    const pal = { M: seatM({ pos: L.palletPos(j) }), on: 'pal' + j, name: '出貨棧板' }; yield* want(res.R6, v); r = enter('R6', k); const w = enter('ship', k); yield* carry('R6', s, 'packed', pack, pal, 'R6', `${n}包裝箱`, { up: 560, upB: H + 560 - L.pallet.h, tuck: [-480, 760, -450], viaA: q => inward(q, 1350), via: () => shift(poseOf(seatM({ pos: [L.aoi.pos[0], H - L.cz, L.aoi.pos[2]] }), 'packed'), 0, 760, 0) }); lastOut.push(sim.now); put('lid', { x: 1, y: 0 }); if (j + 1 < SETS) { put('bb' + (j + 1), { on: 'packBase' }); put('bl' + (j + 1), { on: 'lid' }); } yield* home6(); res.R6.free(); r.leave(); res.pack.free(); v.leave(); w.leave();
    if (shipped.length === total && j === total - 1) yield* ship();
  }
  function* ship() {
    const a = (d) => linTime(d, val(S.move.agv), { accel: val(S.move.acc) }), x = L.pallet.x - L.agvPal; yield run('gate', 4, { v: 1 }, 'ship', '出貨門打開'); yield run('agv', a(x + 2300), { x }, 'ship', '堆高 AGV 進來取棧板'); put('agv', { has: 1 }); yield run('agv', 4, { fork: 240 }, 'ship', '抬起棧板'); yield run('agv', a(x + 2300), { x: -2300 }, 'ship', `AGV 載走 ${total} 箱`); yield run('gate', 4, { v: 0 }, 'ship', '出貨門關閉'); yield 3; tr.gate.hold(sim.now);
  }
  for (const k of idx) { sim.start(shell(k)); sim.start(doorPart(k)); sim.start(carrier(k)); sim.start(trayRun(k)); sim.start(unload(k)); sim.start(foup(k)); }
  sim.run();

  // ---------------------------------------------------------------- 節拍：每站「每件佔用 ÷ 並行工位數」（扣掉等下一站的時間），用 core 的 cycleReport 排出瓶頸
  const per = {}; for (const v of visits) { if (v.end === null || !Number.isFinite(v.start)) continue; const q = per[v.unit] ||= { busy: 0, items: new Set(), blocked: 0 }; q.busy += v.end - v.start - v.blocked; q.items.add(v.item); q.blocked += v.blocked; }
  const rows = Object.entries(UNITS).map(([k, u]) => { const q = per[k]; return { key: k, ...u, occ: q ? q.busy / q.items.size : 0, per: q ? q.busy / q.items.size / u.n : 0, count: q?.items.size ?? 0, blocked: q ? q.blocked / q.items.size : 0, peak: ['immS', 'immD'].includes(k) ? 1 : res[k].peak }; });
  const flow = rows.filter(r => !['repair', 'ngS', 'ngD'].includes(r.key) && r.per > 0), takt = Math.max(...flow.map(r => r.per)); let t = 0;
  const report = cycleReport({ total: SETS * takt, events: flow.flatMap(r => Array.from({ length: SETS }, (_, i) => ({ time: i * takt, dur: r.per, station: r.key }))) }, { cycle: takt }); void t;
  const gaps = lastOut.slice(1).map((x, i) => x - lastOut[i]), lineOut = gaps.length ? gaps.reduce((a, b) => a + b) / gaps.length : takt;
  return { tl, visits, rows, report, takt, bottleneck: report.bottleneck, lineOut, lastOut, poses, prod, good, shipped, total, bad: Object.fromEntries(Object.entries(rs).filter(([, k]) => k.bad).map(([id, k]) => [id, k.bad])), rs, peaks: { coolS: res.coolS.peak, coolD: res.coolD.peak, dry: res.dry.peak } };
}
