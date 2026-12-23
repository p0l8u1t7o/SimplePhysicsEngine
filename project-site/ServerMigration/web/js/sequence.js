// 動畫排程（createTimeline 多軌並行）：A 取料、B 緩存與排料、C 手臂上機、D 機櫃定位，加上 NG 示範、快轉、換台車、換櫃。
// 任一時刻的狀態只由時間決定。手臂一律走笛卡兒直線（伺服器全程不轉身），每段直線先逐點解 IK，再用 chainPath 依各軸速度上限排時間。
// 速度規則（審查意見，照提案 evidence/cycle-*-in.json）：手臂各軸用型錄最高速度的 50%；每段直線的 TCP 峰值速度不超過 VCAP 的上限
//   （搬運 700 mm/s，NG 退回與送排料口另有低速上限）。直線與各機構都用五次 S 曲線：時間 ≥ 1.875 × 距離 ÷ 上限速度。
//   節拍、NG 退回時間都由排程的 marks 算出（tact），不寫死提案的數字。
// 示範內容（Type A／B 機櫃、2U 或 1U 伺服器）：
//   機櫃開場已上機 L1～L8；#1 在 B2（把手已開）、#2～#5 在台車第 4～1 層（由上往下取）。
//   #1 → L9、#2 → L10、#3 SN 讀碼 NG（B2 直接送 NG 口下層）、#4 → L11 推墊段過壓 NG（拉出、送 NG 口上層、空中軌推回，L11 留空）、#5 → L12。
//   台車取空後換台車（人員）；最後快轉 L13～L18、換櫃（拖板車，畫面壓縮示意）。
// 插入力是示意曲線（待量測），只用來說明過壓偵測。
import { createTimeline, linear } from '@core/anim/track.js';
import { chainPath, S_PEAK_V } from '@core/robot/motion.js';
import { JOINTS, RATING, HOOK } from './robot.js';
import {
  SERVER, CART, cartBottom, LIFT, CONV, B1, B2, B2_BOTTOM, railFor, NG, RACK_X, RACK_TYPES, LEVELS, levelY, RAIL_EXT, OPERATOR_HOME, GRIP,
} from './layout.js';

export const STATIONS = ['A 取料', 'B 緩存・掃碼・排料', 'C 自動上機', 'D 機櫃定位', 'NG 退回', '換台車・換櫃'];
const ST = { A: 0, B: 1, C: 2, D: 3, NG: 4, X: 5 };
export const USE = .5;                                         // 手臂各軸用型錄最高速度的 50%（提案的保守值）
export const RAIL_V = 800;                                     // 地軌速度上限 mm/s（示意，待原廠）
const SPEEDS = { ...Object.fromEntries(JOINTS.map(n => [n, RATING.max[n] * USE])), bx: RAIL_V, s: 700 };
// 速度上限（mm/s）：手臂直線的 TCP 峰值、各機構的峰值
export const VCAP = {
  move: 700,              // 手臂搬運（空手或持件）
  ngPullBack: 80,         // NG 拉回止點（力監控）
  ngPastStop: 50,         // NG 退過止點
  ngTailOut: 80,          // NG 尾端離開中軌
  portIn: 150,            // 尾端送進排料口
  portPush: 100,          // 推墊推入排料口
  portBack: 200,          // 推墊退出排料口
  midRail: 200,           // 推拉中軌
  liftEmpty: 400,         // A 站升降（空車）
  liftLoaded: 300,        // A 站升降（載伺服器）
  plateIn: 300,           // A 站薄拉板伸入
  pull: 250,              // A 站拉出伺服器（伺服器在台車角鋼上滑）
  roller: 300,            // 滾筒（承接台 → B1、B1 → B2）
};
// 時間照 cycle-a.json、cycle-b.json 的動作（s）
const WAITS = { measure: .8, clawUp: .6, clawDown: .4, center: 1.5, handle: 2, scan: 3, b2Up: 2 };
// 持件搬運的加速度上限（m/s²）：橫向＝側夾力 ÷（伺服器重 × 2 倍餘裕）；往 −X 由側夾與托板摩擦承受（μ 0.25，2 倍餘裕）
// 加速度一律用 ACC_H（20 ms）的二次差分算（chainPath 在 IK 子點間分配速度，太細的差分會放大子點接縫）；project.js 的 gripLoads 用同一個值
export const ACC_H = .02;
export const A_GRIP = GRIP.clampN / (SERVER.kg * 2) * .98;
export const A_GRIP_X = .25 * (2 * GRIP.clampN + SERVER.kg * 9.81 * .9) / (SERVER.kg * 2) * .98;
const sT = (d, v) => Math.max(.3, Math.ceil(S_PEAK_V * Math.abs(d) / v * 100) / 100);   // 五次 S 曲線最短時間（進位到 0.01 s）
export const PASS_UP = 80, PASS_LOW = 190;                     // 回 B2 的橫移：比 B2 抬起高度（1043.5）再高 80；起點不到「抬起高度＋190」（L9 以下）就走這條路，斜著走會碰到 B2 上的伺服器
export const INSERT_X = 4500;                                  // 插入起點：前面板 x（中軌前端 5400，內軌尾端 x 5390）
export const HOOK_TCP = RACK_X + 10 - HOOK.x[0];              // 拉鉤勾中軌勾片後緣時的 TCP x（5668）
export const FORCE_LIMIT = 250;                                // 過壓門檻（N，示意，待量測）
export const RACK_LOADED = [1, 2, 3, 4, 5, 6, 7, 8];           // 開場已上機的層
export const LATER = [13, 14, 15, 16, 17, 18];                 // 快轉的層
export const RACK_CHANGE_S = 300;                              // 換櫃（拉出滿櫃、推入空櫃）約 300 s（示意，人員作業）
// D 站機櫃夾緊、量前緣、層位識別約 30 s（示意；來源：提案 .studio/plan/proposal.md）。
//   動畫開場的 D 站只有 2.7 s（marks.interlock，畫面壓縮），整櫃時間用這個值，不用動畫時間
export const RACK_DOCK_S = 30;
// 18 層逐層加總比「示範中層 L10 × 18」多的時間（低樓層要先橫移再升降、高樓層路徑較長、最後一層不用再拉中軌）。
//   網頁載入時逐層算太慢，所以寫成常數；tools/verify.mjs 會逐層探測、加總比對（±2 s）
export const LEVEL_EXTRA_S = 30;
export const CART_SWAP_S = 180;                                // 換台車（人員走過去、鬆開、拉出空車、推入滿車、夾緊）約 180 s（示意）
export const JACK_GRIP = 1000, JACK_OUT = 1300;                // 拖板車：把手握把在機櫃後緣外 1000 mm；退出貨叉時拉離 1300 mm
// 伺服器：id、序號、起點（B2 或台車第幾層）、結果、目標層或 NG 口層
export const SERVERS = [
  { id: 1, sn: 'SN-1009', from: 'b2', result: 'ok', level: 9 },
  { id: 2, sn: 'SN-1010', from: 4, result: 'ok', level: 10 },
  { id: 3, sn: 'SN-10??', from: 3, result: 'sn', ng: 0 },
  { id: 4, sn: 'SN-1011', from: 2, result: 'insert', level: 11, ng: 1, failAt: 5800 },
  { id: 5, sn: 'SN-1012', from: 1, result: 'ok', level: 12 },
];

// 插入力（N，示意）：依前面板 x；過壓 NG 的那台在 5700 之後快速升高
export function forceAt(front, fail = false) {
  if (front < INSERT_X - 1) return 0;
  let f = front < 4800 ? 22 : front < 4900 ? 30 : front < 5000 ? 30 + 55 * Math.max(0, 1 - Math.abs(front - 4950) / 50) : front < 5500 ? 38 : 48;
  if (front > 5970) f += (front - 5970) * 2.4;                  // 到底時滑軌定位的阻力
  if (fail && front > 5700) f += (front - 5700) * 2.9;
  return f;
}

export function createSequence(robot, { rack = 'A', probe = 0 } = {}) {
  const T = RACK_TYPES[rack], tl = createTimeline();
  const H2 = SERVER.H / 2;
  const LY = k => levelY(rack, k);
  const lerp = (a, b, u) => a + (b - a) * u;
  const poses = [];                                            // 每段直線的終點與 IK 誤差（可達檢查用）
  const marks = {};                                            // 重要時刻（節拍、HMI）
  const work = { a: {}, b: {} };                               // A、B 站每台的作業時間（不含等待）

  // ---------------------------------------------------------------- 手臂
  const WAIT = { x: 3900, y: 1350, z: -450, bx: 3000 };
  const B2P = { x: B2.front, y: B2_BOTTOM + H2, z: CONV.z, bx: 3300 };
  robot.setBase(WAIT.bx);
  const q0 = robot.solve(robot.pose(WAIT.x, WAIT.y, WAIT.z));
  const pickQ = r => Object.fromEntries(JOINTS.map(n => [n, r[n]]));
  let cur = { ...WAIT, q: pickQ(q0) };
  poses.push({ action: '待命位', err: q0.err });
  const rt = tl.track('robot', { bx: WAIT.bx, ...cur.q, slide: 0, beam: 0, clamp: 1, claw: 0, pull: 0, hook: 0, closer: 100, rl: '', hold: '', tx: WAIT.x, ty: WAIT.y, tz: WAIT.z, push: '', mode: '待命' });

  // 直線：o.v＝這段的 TCP 速度上限（預設搬運 700）；o.dur 只當最短時間（短距離的確認動作）
  function lin(to, o = {}) {
    const from = cur, d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), bx1 = to.bx ?? from.bx, db = Math.abs(bx1 - from.bx);
    const n = Math.min(48, Math.max(4, Math.ceil(Math.max(d, db) / 40)));
    const pts = []; let seed = from.q, worst = { position: 0, angle: 0 };
    for (let i = 0; i <= n; i++) {
      const u = i / n, bx = lerp(from.bx, bx1, u), x = lerp(from.x, to.x, u), y = lerp(from.y, to.y, u), z = lerp(from.z, to.z, u);
      let q = seed;
      if (i > 0) {
        robot.setBase(bx);
        const P = robot.pose(x, y, z);
        let r = i === n ? robot.solve(P, seed) : robot.track(P, seed);
        if (r.err.position > .5 || r.err.angle > .05) r = robot.solve(robot.pose(x, y, z), seed);   // 追蹤失敗時重解（取最接近上一點的解）
        worst = { position: Math.max(worst.position, r.err.position), angle: Math.max(worst.angle, r.err.angle) };
        q = pickQ(r);
      }
      pts.push({ ...q, bx, s: d * u }); seed = q;
    }
    const vcap = Math.min(VCAP.move, o.v ?? VCAP.move);
    const path = chainPath(pts, { ...SPEEDS, s: vcap }, { joints: [...JOINTS, 'bx', 's'] });
    let T0 = path.T;
    // 持件（側夾夾緊）時限制橫向（Z）與往 −X 的加速度：側夾 150 N 要有 2 倍餘裕（chainPath 依關節速度分配時間，
    //   TCP 沿線的加速度不是單純的五次曲線，所以取樣路徑算峰值，超過就把整段時間拉長：加速度 ∝ 1／T²）
    const R0 = rt.state;
    if (R0.hold && R0.clamp < .5 && d > 0 && T0 > 0) {
      const uz = (to.z - from.z) / d, ux = (to.x - from.x) / d, sAt = (t, T) => path.at(Math.min(1, Math.max(0, t / T))).s;
      for (let it = 0; it < 8; it++) {
        let pz = 0, px = 0;
        for (let t = ACC_H; t < T0 - ACC_H / 2; t += ACC_H / 2) {
          const acc = (sAt(t - ACC_H, T0) - 2 * sAt(t, T0) + sAt(t + ACC_H, T0)) / (ACC_H * ACC_H) / 1000;   // m/s²（沿線）
          pz = Math.max(pz, Math.abs(acc * uz)); px = Math.max(px, -acc * ux);
        }
        const k = Math.max(pz / A_GRIP, px / A_GRIP_X);
        if (k <= 1) break;
        T0 *= Math.sqrt(k) * 1.01;
      }
    }
    const dur = +Math.max(o.dur ?? 0, Math.ceil(T0 * 100) / 100, .3).toFixed(2);
    const fx = from.x, fy = from.y, fz = from.z;
    const s = rt.add(dur, { ...(o.values || {}) }, {
      at: o.at, action: o.action ?? '', sub: o.sub ?? '', station: o.station ?? ST.C, ease: linear,
      motion: e => { const p = path.at(e), u = d > 0 ? p.s / d : e; return { ...Object.fromEntries(JOINTS.map(k => [k, p[k]])), bx: p.bx, tx: lerp(fx, to.x, u), ty: lerp(fy, to.y, u), tz: lerp(fz, to.z, u) }; },
    });
    s.lin = { from: { ...from }, to: { ...to, bx: bx1 }, pts, vcap, dist: d };
    poses.push({ action: o.action || o.label || '直線段', err: worst, end: { ...to, bx: bx1 } });
    cur = { x: to.x, y: to.y, z: to.z, bx: bx1, q: seed };
    return s;
  }
  const hold = (dur, values = {}, o = {}) => rt.add(dur, values, { station: ST.C, ...o });
  const end = s => s.start + s.dur;

  // ---------------------------------------------------------------- 其他軌
  const lift = tl.track('lift', { top: LIFT.low, tip: LIFT.plateHome, claw: 0 });
  const conv = tl.track('conv', { s: 0, stop1: 1, center: 0, olift: 1, oang: 0, scan: 0, flash: 0 });
  const b2 = tl.track('b2', { comb: B2.lift });
  const rackBase = { r1: 0, r2: 2200, show2: 0, clamp: 0, laser: 0, ff: 0, jackOn: 0, jack: 0, jout: 0 };
  for (let k = 1; k <= LEVELS; k++) rackBase['e' + k] = k === SERVERS[0].level ? RAIL_EXT : 0;   // 示範的第一層：開場前已預拉
  for (const k of LATER) rackBase['sh' + k] = 0;
  const rk = tl.track('rack', rackBase);
  const carts = tl.track('carts', { c1x: CART.x, c1z: CART.z, c2x: -1450, c2z: 300, dock: 1 });
  const op = tl.track('operator', { x: OPERATOR_HOME[0], z: OPERATOR_HOME[1], yaw: Math.PI, walk: 0, moving: 0, bend: 0, hold: '' });
  const sv = SERVERS.map(S => {
    const b = S.from === 'b2'
      ? { x: B2.front, y: B2_BOTTOM + H2, z: CONV.z, handle: 90, latch: 0, ng: 0, mode: 'free', rk: '' }
      : { x: CART.front, y: cartBottom(S.from) + H2, z: CART.z, handle: 0, latch: 0, ng: 0, mode: 'free', rk: '' };
    return tl.track('server' + S.id, b);
  });

  // ---------------------------------------------------------------- D 機櫃定位（開場）：夾緊、雷射量前緣、層位識別 → 允許上機
  rk.add(1.5, { clamp: 1 }, { action: '機櫃夾緊', sub: `Type ${rack}：導正輪導入、夾緊缸 × 4 夾住底座`, station: ST.D });
  rk.add(1, { laser: 1 }, { action: '機櫃前緣雷射量測、層位識別', sub: '雷射 × 3 量前緣與偏擺；層位表比對 → 上機定位互鎖解除', station: ST.D });
  rk.add(.2, { laser: 0 });
  marks.interlock = rk.t;

  // ---------------------------------------------------------------- A＋B：從台車到 B2（每台）
  let liftFree = 0, b1Free = 0, b2FreeAt = 0;
  let convS = 0;
  const plateDist = LIFT.plateHome - (CART.front - 1.5), d1 = B1.front - (LIFT.plateHome + 1.5), d2 = B2.front - B1.front;
  // A 站一台的作業時間（升降行程 up、down mm）：和 feed 用同一組速度，給面板的「升降 900 mm」參考值用
  const aTime = (up, down) => sT(up, VCAP.liftEmpty) + WAITS.measure + sT(plateDist, VCAP.plateIn) + WAITS.clawUp + sT(plateDist, VCAP.pull) + WAITS.clawDown + sT(down, VCAP.liftLoaded) + sT(d1, VCAP.roller);
  const feed = (S, i) => {
    const t = sv[i], k = S.from, top = cartBottom(k);
    // A 取料
    const a0 = lift.add(sT(top - lift.state.top, VCAP.liftEmpty), { top }, { at: liftFree, action: `A 升降到台車第 ${k} 層`, sub: `#${S.id}：上升 ${VCAP.liftEmpty} mm/s`, station: ST.A });
    lift.add(WAITS.measure, {}, { action: 'A 層板高度量測', sub: '承接台雷射（P-00281）量層板實際高度，升降補正', station: ST.A });
    lift.add(sT(plateDist, VCAP.plateIn), { tip: CART.front - 1.5 }, { action: 'A 薄拉板伸入', sub: `拉板厚 8 mm、低於承接台面 1.5 mm：從伺服器下方伸到前面板前（${VCAP.plateIn} mm/s），不承重、不上抬`, station: ST.A });
    lift.add(WAITS.clawUp, { claw: 1 }, { action: 'A 軟爪翻起', sub: 'ESD PU 軟爪勾住前面板下緣', station: ST.A });
    const pull = lift.add(sT(plateDist, VCAP.pull), { tip: LIFT.plateHome }, { action: 'A 拉出伺服器（尾端先出）', sub: `伺服器底面在台車角鋼上滑出（${VCAP.pull} mm/s，太快會刮傷）、上承接台兩側 ESD 滾輪`, station: ST.A });
    t.add(pull.dur, { x: LIFT.plateHome + 1.5 }, { at: pull.start });
    lift.add(WAITS.clawDown, { claw: 0 }, { action: 'A 軟爪放下', station: ST.A });
    const low = lift.add(sT(LIFT.low - top, VCAP.liftLoaded), { top: LIFT.low }, { action: 'A 承接台到滾筒高度', sub: `780 mm（載伺服器 ${VCAP.liftLoaded} mm/s）`, station: ST.A });
    t.add(low.dur, { y: LIFT.low + H2 }, { at: low.start });
    // 台車空＝最後一台完全拉離台車、拉板收回、承接台到滾筒高度讓開 → 立刻通知換台車（不等送到 B1）；
    //   之後 A 站升降與拉板停在原位，承接台只剩滾筒把伺服器往 B1 送（離開台車方向）
    if (k === 1) marks.cartEmpty = end(low);
    // 承接台 → B1（B1 空才送）
    const go = Math.max(end(low), b1Free);
    const m1 = conv.add(sT(d1, VCAP.roller), { s: convS + d1 }, { at: go, action: 'B 承接台 → B1 輸送', sub: `滾筒（ESD PU 包覆）${VCAP.roller} mm/s 把伺服器送到 B1 止擋`, station: ST.B });
    convS += d1; t.add(m1.dur, { x: B1.front }, { at: m1.start });
    liftFree = end(m1);
    work.a[S.id] = +(end(m1) - a0.start - (go - end(low))).toFixed(1);
    // B1：置中、按釋放鈕、開把手、讀碼、影像複判（時間照 cycle-b.json）
    const b1In = end(m1);
    conv.add(WAITS.center, { center: 1 }, { action: 'B1 擋停、置中', sub: '左右 ESD PU 置中墊推靠側面', station: ST.B });
    const hs = WAITS.handle / 5;
    const rel = conv.add(hs, {}, { action: 'B1 按把手釋放鈕', sub: '把手彈開約 20°（待量測）', station: ST.B });
    t.add(rel.dur, { handle: 20 }, { at: rel.start });
    conv.add(hs, { olift: 0, oang: 13.7 }, { action: 'B1 撥指放下', sub: '撥指（ESD PU）落到彈開的把手後方', station: ST.B });
    const op1 = conv.add(hs * 2, { oang: 83.7 }, { action: 'B1 開把手', sub: '撥指擺動軸和把手樞軸同軸，把把手推到全開 90°', station: ST.B });
    t.add(op1.dur, { handle: 90 }, { at: op1.start });
    conv.add(hs, { olift: 1, oang: 0 }, { action: 'B1 撥指抬起', station: ST.B });
    const scan = conv.add(WAITS.scan * .4, { scan: 1 }, { action: 'B1 SN 讀碼、帳務交握', sub: S.result === 'sn' ? 'SN 讀取結果與帳務不符 → 判 NG（送 NG 口）' : `讀到 ${S.sn}，帳務系統交握 OK`, station: ST.B });
    if (S.result === 'sn') t.add(.1, { ng: 1 }, { at: end(scan) - .1 });
    conv.add(.1, { scan: 0 });
    conv.add(WAITS.scan * .6 - .2, { flash: 1 }, { action: 'B1 影像複判', sub: '相機（P-00132，朝下）＋條形光：複判把手全開、機種與方向', station: ST.B });
    conv.add(.1, { flash: 0 });
    const cOut = conv.add(.5, { center: 0 }, { action: 'B1 置中墊退回', station: ST.B });
    // B1 → B2（B2 空才送）
    const go2 = Math.max(end(cOut), b2FreeAt);
    conv.add(.3, { stop1: 0 }, { at: go2, action: 'B1 止擋降下', station: ST.B });
    const m2 = conv.add(sT(d2, VCAP.roller), { s: convS + d2 }, { action: 'B1 → B2 輸送', sub: `B1 → B2 ${d2} mm、${VCAP.roller} mm/s`, station: ST.B });
    convS += d2; t.add(m2.dur, { x: B2.front }, { at: m2.start });
    conv.add(.3, { stop1: 1 });
    b1Free = end(m2);
    const up = b2.add(WAITS.b2Up, { comb: B2.lift }, { at: end(m2), action: 'B2 取料台頂升 120 mm', sub: 'ESD UHMW-PE 支撐條從滾筒間隙升起，伺服器底面 900 mm', station: ST.B });
    t.add(up.dur, { y: B2_BOTTOM + H2 }, { at: up.start });
    work.b[S.id] = +(end(cOut) - b1In + end(up) - go2).toFixed(1);
    return end(up);
  };

  // ---------------------------------------------------------------- C：B2 取件（共用）
  function pickFromB2(S, i, at) {
    const t = sv[i], top = { ...B2P, y: B2P.y + 100 };
    if (cur.z > 100) { lin({ x: 4000, y: Math.max(cur.y, top.y) + 100, z: 0, bx: 2400 }, { at, action: 'C 手臂從 NG 口側移回', sub: '' }); at = undefined; }
    // 剛在低樓層拉完中軌：斜著回 B2 時托板會穿過 B2 上的伺服器與滾筒線側樑，所以先在機櫃前方升高，橫移時高出 PASS_UP，再垂直下降
    const pass = { ...top, y: top.y + PASS_UP }, low = cur.x > 4500 && cur.y < top.y + PASS_LOW;   // x > 4500＝剛拉完中軌（送完 SN NG 回來時在 x 4000，不走這條）
    if (low && cur.y < pass.y) { lin({ ...cur, y: pass.y }, { at, action: 'C 手臂在機櫃前方上升', sub: '低樓層先升到 B2 上方的高度再橫移，避開滾筒線與下一台伺服器' }); at = undefined; }
    lin(low ? pass : top, { at, action: `C 手臂移到 B2 上方（#${S.id}）`, sub: `夾具張開、滑座收回；底座 3300（TCP ${VCAP.move} mm/s）`, values: { slide: 0, beam: 0, clamp: 1, claw: 0, pull: 0, hook: 0, closer: 100, mode: '取件' } });
    lin(B2P, { v: 150, action: 'C 下降到取件高度', sub: '托板與側夾臂都在前面板前方' });
    hold(1.5, { slide: 1, beam: 1 }, { action: 'C 滑座＋支撐梁伸出', sub: 'ESD UHMW-PE 托板滑進伺服器前段底下（避開支撐條）、支撐梁托住尾段' });
    const g = hold(1.5, { clamp: 0, claw: 1 }, { action: 'C 夾持：推墊貼靠、側夾夾緊、撥爪扣住拉扣', sub: '推墊 ESD POM 貼前面板；側夾只壓前段掛耳支架；撥爪（ESD PU）扣住藍色拉扣後緣（只為解鎖滑軌，不當搬運受力件）' });
    t.add(0, { mode: 'robot' }, { at: end(g) });
    rt.add(0, { hold: String(S.id) });
    const dn = b2.add(.8, { comb: 0 }, { at: end(g), action: 'B2 取料台下降', station: ST.B });
    rt.hold(end(dn));
    hold(.5, {}, { action: 'C 量測伺服器位置', sub: '位置雷射 × 4（P-00382）量前面板與側面，算出夾持偏差' });
    const up = lin({ ...B2P, y: B2P.y + 100 }, { v: 100, action: 'C 抬起 100 mm' });
    b2FreeAt = end(up);
    marks['b2Free' + S.id] = b2FreeAt;
    return up;
  }

  // ---------------------------------------------------------------- C：插入（五階段）＋關把手＋拉上一層中軌
  // 推入各段速度照提案 cycle-in.json：第 1、2 段 50、過止點 30、推墊推送 100、推到底 80 mm/s
  function insert(S, i) {
    const t = sv[i], k = S.level, y = LY(k);
    const at = x => ({ x, y, z: 0, bx: railFor(x) });
    // 低樓層（低於 B2 抬起高度）：先橫移到機櫃前方再垂直下降；斜著走時夾具會穿過滾筒線側樑
    if (y < cur.y) lin({ ...at(INSERT_X), y: cur.y }, { action: `C 橫移到機櫃前方（往 L${k}）`, sub: '低樓層先橫移、再垂直下降，避開滾筒線' });
    lin(at(INSERT_X), { action: `C 移到 L${k} 插入起點`, sub: `前面板 x ${INSERT_X}；伺服器只平移不轉身；地軌底座 ${railFor(INSERT_X)}`, values: { mode: `插入 L${k}` } });
    hold(1.5, { pull: 1 }, { action: 'C 中軌量測與對位補償', sub: '中軌雷射 × 2（P-00281）量左右中軌前端；手臂補償 X／Y／Z 與偏擺；撥爪往前拉住藍色拉扣 15 mm' });
    rt.add(0, { push: `L${k}` });
    lin(at(4800), { v: 50, action: 'C 推入 1：內軌進中軌', sub: '持續拉住拉扣；荷重元監控插入力（左右差 → 偏擺）' });
    hold(1.2, { beam: 0 }, { action: 'C 支撐梁收回', sub: '尾段已進中軌、改由滑軌承載' });
    lin(at(4900), { v: 50, action: 'C 推入 2', sub: '' });
    lin(at(5000), { v: 30, action: 'C 推入 3：慢速過止點', sub: '止點推入量 ≤ 470 mm（待量測）' });
    hold(1.2, { claw: 0, pull: 0, clamp: 1 }, { action: 'C 撥爪放開、側夾張開', sub: '推入 500 mm（拉扣進中軌前 50 mm）放開拉扣、外退 25 mm；確認後側夾外張 40 mm' });
    lin(at(5500), { v: 100, action: 'C 推入 4：推墊推送', sub: '只剩推墊接觸前面板' });
    hold(1.2, { slide: 0 }, { action: 'C 滑座收回', sub: '托板與側夾臂退回 400 mm，避開機櫃前緣' });
    if (S.result === 'insert') return insertNG(S, i);
    lin(at(RACK_X), { v: 80, action: 'C 推入 5：推墊推到底', sub: '機櫃中軌跟著退回；到底時插入力升高（示意）' });
    hold(.5, { closer: 90 }, { action: 'C 到位確認', sub: '推入量、插入力曲線與左右荷重元都在範圍內' });
    rt.add(0, { push: '' });
    const cl = hold(2.5, { closer: 0 }, { action: 'C 關把手', sub: '關把手撥爪（PU 撥銷）和把手樞軸同軸，把左右把手推回' });
    t.add(cl.dur, { handle: 0 }, { at: cl.start });
    hold(1, {}, { action: 'C 鎖定確認', sub: '把手齊平感測 × 2（P-00383）確認鎖定' });
    const rel = lin({ ...at(RACK_X - 100) }, { v: 200, action: 'C 推墊退離', sub: '' });
    t.add(0, { mode: 'free', x: RACK_X, y, z: 0, rk: `L${k}` }, { at: rel.start });
    rt.add(0, { hold: '' }, { at: rel.start });
    rk.add(0, { ['e' + k]: 0 }, { at: rel.start });
    marks['done' + S.id] = end(rel);
    const np = S.nextPull ?? k + 1;                                // 下一層中軌（各層節拍探測時可指定）
    if (np <= LEVELS) pullMid(np);
  }

  // 拉上一層中軌（拉鉤）
  function pullMid(k) {
    const y = LY(k);
    // 換層同時伸出滑座（側夾張開）：手臂往後退 280 mm 比滑座伸出快，托板不會碰到剛推入的伺服器
    const m = lin({ x: HOOK_TCP, y, z: 0, bx: railFor(HOOK_TCP) }, { dur: 1.2, action: `C 移到 L${k} 拉鉤位`, sub: '同時伸出滑座，鉤指從內側越過勾片上方', values: { closer: 100, slide: 1, clamp: 1, mode: `拉 L${k} 中軌` } });
    hold(.8, { hook: 1, rl: `hook:${k}` }, { action: `C 拉鉤勾住 L${k} 中軌`, sub: '鉤指（PU）勾在中軌前端勾片後緣' });
    const p = lin({ x: HOOK_TCP - RAIL_EXT, y, z: 0, bx: railFor(HOOK_TCP - RAIL_EXT) }, { v: VCAP.midRail, action: `C 拉出 L${k} 中軌 600 mm`, sub: `中軌拉到止點（預拉 600 mm，待量測；${VCAP.midRail} mm/s）` });
    rk.add(0, { ['e' + k]: RAIL_EXT }, { at: end(p) });
    // 鉤指抬起後，滑座在下一段移動中收回（鉤指要從關把手擺動缸上方通過）
    const r = hold(.5, { hook: 0, rl: '' }, { action: 'C 放開拉鉤、確認中軌伸出量', sub: '中軌雷射確認拉出到位' });
    marks['pull' + k] = [m.start, end(r)];
  }

  // 插入 NG（推墊段過壓）：停止卸力 → 勾把手拉回止點 → 撥爪解除卡止 → 慢速退過止點 → 重新承接 → 尾端離軌 → NG 口上層 → 空中軌推回
  function insertNG(S, i) {
    const t = sv[i], k = S.level, y = LY(k);
    const at = x => ({ x, y, z: 0, bx: railFor(x) });
    lin(at(S.failAt), { v: 80, action: 'C 推入 5：推墊推送', sub: '' });
    const stop = hold(.3, { mode: '插入 NG' }, { action: 'NG 過壓！立即停止', sub: `插入力超過 ${FORCE_LIMIT} N（示意）：停止推送、嚴禁硬推`, station: ST.NG });
    marks.ngStart = stop.start;
    t.add(.1, { ng: 1 }, { at: stop.start });
    lin(at(S.failAt - 2), { dur: .5, action: 'NG 卸力', sub: '推墊退 2 mm、荷重元歸零', station: ST.NG });
    rt.add(0, { push: '' });
    hold(1.5, { closer: 90 }, { action: 'NG 撥爪勾住把手端部', sub: '插入 NG 不關把手：撥銷勾住打開的把手', station: ST.NG });
    lin(at(4950), { v: VCAP.ngPullBack, action: 'NG 拉回止點', sub: `從打開的把手拉出（${VCAP.ngPullBack} mm/s、力監控）；中軌跟著拉出到 600 mm，內軌停在止點（約 1050 mm）`, station: ST.NG, values: { push: `L${k}` } });
    hold(1.2, { slide: 1 }, { action: 'NG 滑座伸出', station: ST.NG });
    hold(1.2, { clamp: 0, claw: 1, pull: 1 }, { action: 'NG 側夾夾緊、撥爪拉住拉扣', sub: '解除滑軌卡止', station: ST.NG });
    lin(at(4800), { v: VCAP.ngPastStop, action: 'NG 慢速退過止點', sub: `${VCAP.ngPastStop} mm/s`, station: ST.NG });
    hold(1.2, { beam: 1 }, { action: 'NG 重新承接', sub: '支撐梁伸出（尖端到中軌前端 x 5400）托住尾段', station: ST.NG });
    lin(at(4450), { v: VCAP.ngTailOut, action: 'NG 尾端離開中軌', sub: `${VCAP.ngTailOut} mm/s`, station: ST.NG, values: { push: '' } });
    hold(1, { beam: 0, claw: 1, pull: 0 }, { action: 'NG 支撐梁收回、拉扣放開', sub: '', station: ST.NG });
    toNgPort(S, i, 'NG');
    // 空中軌推回機櫃（拉鉤指頂住勾片前緣）
    const pushTo = RACK_X - RAIL_EXT - HOOK.x[1];
    // 先在 NG 口前方（推墊退離的位置）橫移回機櫃中心線，再往前：斜著走時側夾臂會掃到 NG 口頂蓋
    //   低樓層留在排料口高度橫移、往前到機櫃前方才下降：免得掃到下層排料口的伺服器；L1 高度往前走時側夾臂會碰到地軌拖鏈槽
    const y1 = Math.max(y, cur.y);
    lin({ x: cur.x, y: y1, z: 0, bx: railFor(cur.x) }, { action: y1 > y ? 'NG 手臂從 NG 口前方橫移' : `NG 手臂從 NG 口前方移回 L${k} 高度`, sub: '', station: ST.NG });
    if (y1 > y) lin({ x: pushTo - 100, y: y1, z: 0, bx: railFor(pushTo - 100) }, { action: 'NG 手臂往前到機櫃前方', sub: '低樓層到機櫃前方才下降', station: ST.NG });
    lin({ x: pushTo - 100, y, z: 0, bx: railFor(pushTo - 100) }, { action: `NG 移到 L${k} 空中軌前方`, sub: '', station: ST.NG, values: { mode: `推回 L${k} 中軌` } });
    hold(1, { slide: 1 }, { action: 'NG 滑座伸出', station: ST.NG });
    hold(.8, { hook: 1 }, { action: 'NG 拉鉤放下', sub: '鉤指在勾片前方', station: ST.NG });
    lin({ x: pushTo, y, z: 0, bx: railFor(pushTo) }, { v: VCAP.midRail, dur: 1.2, action: 'NG 鉤指貼靠勾片', station: ST.NG });
    rt.add(0, { rl: `push:${k}` });
    const pb = lin({ x: pushTo + RAIL_EXT, y, z: 0, bx: railFor(pushTo + RAIL_EXT) }, { v: VCAP.midRail, action: `NG 空中軌推回 L${k}`, sub: `L${k} 留空，HMI 記錄（之後由人員手動補：上一層上機後手臂不能回頭補）；${VCAP.midRail} mm/s`, station: ST.NG });
    rk.add(0, { ['e' + k]: 0 }, { at: end(pb) });
    marks.ngPushed = end(pb);
    hold(.4, { hook: 0, rl: '' }, { action: 'NG 拉鉤抬起', station: ST.NG });
    const up = hold(.5, { slide: 0 }, { action: 'NG 滑座收回', station: ST.NG });
    marks.ngEnd = end(up);
    pullMid(k + 1);
  }

  // 送 NG 口（先到的 SN NG 放下層、後到的插入 NG 放上層：推上層時夾具在下層伺服器打開的把手上方，不會掃到）
  // 托板與支撐梁不進排料口，最後 340 mm 由推墊推入
  function toNgPort(S, i, label) {
    const t = sv[i], b = NG.bottoms[S.ng], y = b + H2 + 1, st = S.result === 'sn' ? ST.B : ST.NG;
    // 先收支撐梁；從機櫃側過來時先退到 x 3800，再橫移，免得伺服器尾端掃到 NG 口立柱
    // 低樓層先在機櫃前方抬到排料口高度：低處再往後退，手臂離底座太近伸不到；高度夠了橫移也不會掃到下層排料口的伺服器
    if (cur.z > -100 && cur.y < y) lin({ ...cur, y }, { action: `${label} 在機櫃前方抬高`, sub: '支撐梁收回；抬到排料口高度再退', station: st, values: { beam: 0 } });
    if (cur.x > 3850 && cur.z > -100) lin({ x: 3800, y: cur.y, z: cur.z, bx: 2400 }, { action: `${label} 退離機櫃前`, sub: '支撐梁收回', station: st, values: { beam: 0 } });
    if (cur.z < -100) {
      lin({ x: 4000, y: Math.max(cur.y, y) + 100, z: 0, bx: 2400 }, { action: `${label} 抬高、移過地軌上方`, sub: '伺服器只平移不轉身；支撐梁收回', station: st, values: { beam: 0 } });
      // 先退到 x 3800 再橫移：從 x 4000 斜著走時伺服器尾端（x 4900）會掃到 NG 口前立柱（x 4755～4795）
      lin({ x: 3800, y: cur.y, z: 0, bx: 2400 }, { action: `${label} 退到 NG 口前方`, sub: '', station: st });
    }
    lin({ x: 3800, y, z: NG.z, bx: 3000 }, { action: `${label} 移到 NG 口${S.ng ? '上' : '下'}層前方`, sub: `伺服器只平移；尾端在排料口開口（x ${NG.x0}）前`, station: st, values: { mode: `送 NG 口${S.ng ? '上' : '下'}層`, beam: 0 } });
    lin({ x: 4350, y, z: NG.z, bx: 3000 }, { v: VCAP.portIn, action: `${label} 尾端送進排料口`, sub: `開口上下餘隙 40 mm（2U）：伺服器底面 ${b} mm 對齊支撐條（ESD UHMW-PE）；${VCAP.portIn} mm/s`, station: st });
    // 先張開側夾再收滑座：側夾座收回時要從關把手撥銷（停放位）外側通過
    const r = hold(.6, { clamp: 1, claw: 0, pull: 0, closer: 100 }, { action: `${label} 側夾放開`, sub: '重心已在支撐條上', station: st });
    hold(.6, { slide: 0 }, { action: `${label} 滑座收回`, sub: '托板與側夾臂退回，不進排料口', station: st });
    t.add(0, { y: y - 1 }, { at: r.start });
    const pushIn = lin({ x: NG.front, y, z: NG.z, bx: 3000 }, { v: VCAP.portPush, action: `${label} 推墊推入排料口`, sub: `前面板到 x ${NG.front}；${VCAP.portPush} mm/s`, station: st });
    marks['ngIn' + S.id] = end(pushIn);
    const back = lin({ x: NG.front - 150, y, z: NG.z, bx: 3000 }, { v: VCAP.portBack, action: `${label} 推墊退離`, sub: `${VCAP.portBack} mm/s`, station: st });
    t.add(0, { mode: 'free', x: NG.front, y: b + H2, z: NG.z }, { at: back.start });
    rt.add(0, { hold: '' }, { at: back.start });
    marks['ng' + S.id] = end(back);
  }

  // ---------------------------------------------------------------- 主排程
  // 各層節拍探測（probe＝k）：#1 插 L(k−1) 後拉 L(k) 中軌、#2 插 L(k) 後拉 L(k+1)，量 #2 開始取件 → #3 開始取件就回傳（不排後面）。
  //   k＝1 時 #1 插 L2、之後拉 L1 中軌（只取時間；換櫃後第一層的實際情況是手臂剛預拉完 L1）
  const list = probe ? SERVERS.map(S => S.id === 1 ? { ...S, level: probe === 1 ? 2 : probe - 1, nextPull: probe } : S.id === 2 ? { ...S, level: probe } : S) : SERVERS;
  let b2Ready = 0;
  for (const [i, S] of list.entries()) {
    if (S.from !== 'b2') b2Ready = feed(S, i);
    const start = Math.max(rt.t, b2Ready, marks.interlock);
    marks['start' + S.id] = start;
    if (probe && S.id === 3) return { cycle: start - marks.start2, poses };
    pickFromB2(S, i, start);
    if (S.result === 'sn') toNgPort(S, i, 'SN NG');
    else insert(S, i);
  }
  lin(WAIT, { action: 'C 回待命位', sub: '', values: { mode: '待命' } });
  const cEnd = rt.t;

  // 節拍（全部由 marks 算）：
  //   C 站每台＝穩態：#2 開始取件 → #3 開始取件（拉完上一層中軌 → B2 取料 → 插入 → 拉下一層中軌；#1 從待命位出發，不算）
  //   A、B 站每台＝示範的 #2～#5 平均（不含等待）；A 站另給「升降 900 mm」參考值（提案的平均行程）
  //   整櫃 18 台＝C 站 × 18 ＋ 各層差（LEVEL_EXTRA_S）＋ 第一層預拉中軌 ＋ D 站夾緊與層位識別（RACK_DOCK_S 30 s，示意）＋ 換櫃（RACK_CHANGE_S 300 s，示意）
  //   插入 NG 退回＝過壓停止 → 空中軌推回機櫃；SN NG＝開始取件 → 推進排料口
  const cycle = marks.start3 - marks.start2;
  const avg = o => { const v = Object.values(o); return +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1); };
  const pull1 = marks['pull' + (SERVERS[0].nextPull ?? SERVERS[0].level + 1)], firstPull = pull1[1] - pull1[0];   // 第一次拉中軌（示範是 L10）
  const tact = {
    c: +cycle.toFixed(1),
    a: avg(work.a), aRef: +aTime(900, 900).toFixed(1), b: avg(work.b),
    rack: +((cycle * LEVELS + LEVEL_EXTRA_S + firstPull + RACK_DOCK_S + RACK_CHANGE_S) / 60).toFixed(1),
    firstPull: +firstPull.toFixed(1), d: RACK_DOCK_S,
    ngIn: +(marks.ngPushed - marks.ngStart).toFixed(1),
    ngSn: +(marks.ngIn3 - marks.start3).toFixed(1),
  };

  // 換台車期間手臂不停（穩態；時間全用排程的同一組速度與等待）：
  //   A 比 C 快很多，穩態時 A 被 B1 擋住：手臂在 start_n 取走第 n 台 → B2 空出 → n+1 從 B1 到 B2 → n+2 從承接台到 B1 → 升降去拉最後一台 n+3。
  //   最後一台拉離台車（tE）時：手上 n、B2 n+1、B1 n+2、承接台 n+3（最後一台），手臂要到 start_n＋4C 才需要新台車的第一台在 B2。
  //   新台車第一台（最高層）：換台車 CART_SWAP_S 後升降才能上去（承接台也要先空出），再經 B1（等 B1 空）到 B2（等 B2 空）、頂升完成。
  const swap = (() => {
    const c = cycle, p = marks.b2Free2 - marks.start2, d1T = sT(d1, VCAP.roller), d2T = sT(d2, VCAP.roller);
    const aPull = k => sT(Math.abs(cartBottom(k) - LIFT.low), VCAP.liftEmpty) + WAITS.measure + sT(plateDist, VCAP.plateIn) + WAITS.clawUp + sT(plateDist, VCAP.pull) + WAITS.clawDown;
    const b2Free = j => j * c + p;                               // 手臂取走 n+j、B2 空出（相對 start_n）
    const b1Free = j => b2Free(j) + .3 + d2T;                    // 接著 n+j+1 從 B1 送到 B2，B1 空出
    const tE = b1Free(0) + d1T + aPull(1) + sT(LIFT.low - cartBottom(1), VCAP.liftLoaded);   // 和 marks.cartEmpty 同一個時點（承接台到滾筒高度）
    const liftGo = Math.max(tE + CART_SWAP_S, b1Free(1) + d1T);  // 換完台車、且最後一台已離開承接台
    const topK = CART.levels, onTable = liftGo + aPull(topK) + sT(cartBottom(topK) - LIFT.low, VCAP.liftLoaded);
    const inB1 = Math.max(onTable, b1Free(2)) + d1T;
    const cOut = inB1 + WAITS.center + WAITS.handle + WAITS.scan + .5;
    const ready = Math.max(cOut, b2Free(3)) + .3 + d2T + WAITS.b2Up;
    const need = 4 * c;
    return { tE: +tE.toFixed(1), swapS: CART_SWAP_S, firstToB2: +(ready - tE - CART_SWAP_S).toFixed(1), buffer: +(need - tE).toFixed(1), margin: +(need - ready).toFixed(1) };
  })();
  tact.swap = swap;

  // ---------------------------------------------------------------- 換台車（最後一台拉離台車後，人員；台車口「換車模式」）
  const walk = (x, z, o = {}) => {
    const s0 = op.state, d = Math.hypot(x - s0.x, z - s0.z), yaw = o.yaw ?? (d > 1 ? Math.atan2(x - s0.x, z - s0.z) : s0.yaw);
    if (d > 1) op.add(0, { yaw: o.face ?? yaw }, { at: o.at });
    return op.add(+(Math.max(.5, d / (o.v ?? 1100))).toFixed(2), { x, z, walk: s0.walk + d, moving: 1, hold: o.hold ?? '' }, { at: o.at, action: o.action ?? '', sub: o.sub ?? '', station: ST.X, ease: linear });
  };
  const stopWalk = () => op.add(0, { moving: 0 });
  const cx0 = marks.cartEmpty;
  carts.add(.8, { dock: 0 }, { at: cx0, action: '台車空：換車模式、夾緊缸鬆開', sub: 'HMI 通知換台車；台車口切換「換車模式」：A 站升降與拉板安全停止後才允許人員進入（內隔柵與升降塔實心板隔開手臂側），手臂繼續上機', station: ST.X });
  walk(-600, OPERATOR_HOME[1], { at: cx0, action: '人員走到台車口', sub: '' });
  walk(-600, CART.z);
  walk(CART.x - 525 - 330, CART.z, { face: Math.PI / 2 }); stopWalk();
  // 拉出空台車
  const pOut = op.state.x, dx = -1450 - CART.x;
  const m1 = carts.add(4, { c1x: -1450 }, { at: Math.max(op.t, carts.t), action: '拉出空台車', station: ST.X });
  op.add(m1.dur, { x: pOut + dx, walk: op.state.walk + Math.abs(dx), moving: 1, hold: 'c1' }, { at: m1.start, ease: carts.steps.at(-1).ease });
  stopWalk(); op.add(0, { hold: '' });
  // 推到旁邊（−Z）
  walk(-1450, CART.z + 330 + 350, { face: Math.PI }); stopWalk();
  const m2 = carts.add(3.5, { c1z: -2300 }, { at: op.t, action: '空台車推到待收區', station: ST.X });
  op.add(m2.dur, { z: -2300 + 680, walk: op.state.walk + 1350, moving: 1, hold: 'c1' }, { at: m2.start, ease: carts.steps.at(-1).ease });
  stopWalk(); op.add(0, { hold: '' });
  // 滿車：從待料區推到台車口、推入定位
  walk(-2400, -1620); walk(-2400, 300 + 680); walk(-1450, 300 + 680, { face: Math.PI }); stopWalk();   // 繞過兩台台車
  const m3 = carts.add(3.5, { c2z: CART.z }, { at: op.t, action: '滿台車推到台車口', station: ST.X });
  op.add(m3.dur, { z: CART.z + 680, walk: op.state.walk + 1250, moving: 1, hold: 'c2' }, { at: m3.start, ease: carts.steps.at(-1).ease });
  stopWalk(); op.add(0, { hold: '' });
  walk(-1450 - 525 - 330, CART.z + 680); walk(-1450 - 525 - 330, CART.z, { face: Math.PI / 2 }); stopWalk();
  const m4 = carts.add(4.5, { c2x: CART.x }, { at: op.t, action: '滿台車推入定位', sub: 'V 型導引導入、頂到止擋', station: ST.X });
  op.add(m4.dur, { x: CART.x - 525 - 330, walk: op.state.walk + 2100, moving: 1, hold: 'c2' }, { at: m4.start, ease: carts.steps.at(-1).ease });
  stopWalk(); op.add(0, { hold: '' });
  carts.add(.8, { dock: 1 }, { at: op.t, action: '台車夾緊、在席確認', sub: `在席光電 × 2；A 站恢復取料（${CART.levels} 層滿車）`, station: ST.X });
  walk(-600, CART.z); walk(-600, OPERATOR_HOME[1]); walk(...OPERATOR_HOME); stopWalk();
  marks.cartDone = carts.t;

  // ---------------------------------------------------------------- 快轉 L13～L18、換櫃（畫面壓縮示意）
  const ff0 = Math.max(cEnd, op.t, rk.t) + .5;
  rk.add(0, { ff: 1 }, { at: ff0 });
  LATER.forEach((k, j) => {
    const v = { ['sh' + k]: 1, ['e' + k]: 0 }; if (k < LEVELS) v['e' + (k + 1)] = RAIL_EXT;
    rk.add(1.4, v, { action: j === 0 ? '快轉：L13～L18 上機' : '', sub: j === 0 ? `每台 ${tact.c} s（排程計算值），畫面壓縮示意` : '', station: ST.C });
  });
  rk.add(0, { ff: 0 });
  marks.full = rk.t;
  rk.add(1, { clamp: 0 }, { action: '整櫃完成：換櫃模式、機櫃夾緊鬆開', sub: 'HMI 通知換櫃；機櫃口切換「換櫃模式」：手臂退回、機櫃側區域安全停止，才允許人員進入', station: ST.X });
  // 換櫃：人員把手動油壓拖板車的貨叉推進機櫃底下、踩踏板頂起，雙手握把手拉出滿櫃（約 1.8 t）
  const handleX = RACK_X + T.D + JACK_GRIP, standX = handleX + 300;   // 拖板車把手握把（貨叉在機櫃底下時）、人員站位
  rk.add(0, { jackOn: 1 }, { at: marks.full, action: '', station: ST.X });
  walk(standX + 100, OPERATOR_HOME[1], { at: marks.full - 4, v: 1400 });
  walk(standX + 100, 0); walk(standX, 0, { face: -Math.PI / 2 }); stopWalk();
  rk.add(1.5, { jack: 1 }, { at: Math.max(op.t, rk.t), action: '拖板車壓把手頂起機櫃', sub: '手動油壓拖板車（客戶現場）：貨叉已在機櫃底下（畫面壓縮），壓把手頂起', station: ST.X });
  op.add(1.5, { hold: 'r1' }, { at: rk.t - 1.5 });
  const r1 = rk.add(5, { r1: 2200 }, { action: '滿櫃拉出（拖板車）', sub: '人員雙手握拖板車把手拉出；滿載約 1.8 t', station: ST.X });
  op.add(r1.dur, { x: standX + 2200, walk: op.state.walk + 2200, moving: 1, hold: 'r1' }, { at: r1.start, ease: r1.ease });
  stopWalk(); op.add(0, { hold: '' });
  rk.add(.3, { show2: 1 }, { action: '換上空櫃（畫面壓縮）', station: ST.X });
  const r2 = rk.add(5, { r2: 0 }, { action: '空櫃推入定位（拖板車）', sub: '導正輪導入、頂到防撞擋', station: ST.X });
  op.add(r2.dur, { x: standX, walk: op.state.walk + 2200, moving: 1, hold: 'r2' }, { at: r2.start, ease: r2.ease });
  stopWalk();
  rk.add(1, { jack: 0 }, { action: '拖板車放下', station: ST.X });
  const jo = rk.add(2, { jout: 1 }, { action: '退出貨叉', sub: '人員把拖板車拉離機櫃', station: ST.X });
  op.add(jo.dur, { x: standX + JACK_OUT, walk: op.state.walk + JACK_OUT, moving: 1, hold: 'r2' }, { at: jo.start, ease: jo.ease });
  stopWalk(); op.add(0, { hold: '' });
  rk.add(1.5, { clamp: 1 }, { action: '機櫃夾緊、層位識別', sub: '雷射量前緣 → 上機定位互鎖解除，接著從 L1 開始', station: ST.D });
  walk(standX + JACK_OUT, OPERATOR_HOME[1], { at: rk.t - 1 }); walk(...OPERATOR_HOME); stopWalk();
  marks.end = tl.total;

  return { tl, rt, sv, poses, marks, cycle, tact, work, WAIT, B2P, LY, cEnd };
}
