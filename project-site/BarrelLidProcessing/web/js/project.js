// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」。
// PTFE 襯裡桶蓋：單臂（DENSO VM-60B1）換 4 支工具，對準 SUS 管孔做錐面 → 插管 → 熱風焊條環焊 → 切平；
// 重載滑台＋伺服旋轉台把桶蓋送進圍籬，每孔轉到手臂側（世界座標 (750 − r, ·, 0)）再加工；上下料用廠內既有天車。
// 排程：一條 createStepSequence；手臂路徑先用一支規劃用的手臂逆解好（直線、圓弧取密集點，apply 時沿點內插），整個 process 只算一次。
// 動畫時間是壓縮過的：每一步標所屬段落（REAL 的鍵），段落的實際秒數依動畫時間比例分給各步，面板顯示實際時間與倍率。
import * as THREE from 'three';
import { block, plate } from '@core/geom/shapes.js';
import { std } from '@core/geom/materials.js';
import { floor } from '@core/geom/environment.js';
import { createStepSequence } from '@core/anim/sequence.js';
import { smooth, linear } from '@core/anim/track.js';
import { createVM60B1, RATING } from '@core/models/robots/denso-vm60b1.js';
import { reachByIK } from '@core/robot/reach.js';
import { operator } from '@core/models/people.js';
import { tagPart } from '@core/models/parts.js';
import { ropeSampler } from '@core/physics/rope.js';
import { LAYOUT, LID, HOLES, ORDER, ORIENTATION, SECTION_HOLE, Y, TOOLS, TCP, RATED_PAYLOAD, TOOL_Y, REAL, CYCLE, TARGET, STATIONS } from './spec.js';
import { createLid, LID_MAT, beadPasses } from './lid.js';
import { createTools, createToolRack, createPipeRack, CUTTER_SLOTS, CUTTER_OF, SETTER, PIPE_TOP, pipeSlot, RAIL_Z } from './tools.js';
import { createCell, LIFT_DROP, EXHAUST } from './cell.js';
import { createSection } from './section.js';
import { createHose, createHoseBoom, INLET_PINS, HOSE } from './hose.js';
import { createElectrical } from './electrical.js';

export { LAYOUT, STATIONS } from './spec.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI, J = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6'];
const DOWN = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));      // 工具 +Z 朝下
const YAX = new THREE.Vector3(0, 1, 0);
// 工具朝下、繞鉛直軸轉 yaw（度）：工具 +X → 世界 (cos yaw, 0, −sin yaw)
export const qYaw = deg => new THREE.Quaternion().setFromAxisAngle(YAX, deg * D2R).multiply(DOWN);
const BASE = new THREE.Vector3(LAYOUT.robot.x, LAYOUT.robot.stand, LAYOUT.robot.z);
const WORK = LAYOUT.work.x, LOADX = LAYOUT.load.x, RACK_Z = LAYOUT.toolRack.z;
const ATC_Y = 1012 + 288 + 80;                    // ATC 換刀時主軸在刀座上方的法蘭高度（刀把上緣 1012＋鼻端 288＋讓開 80）
const SLIDE_Y = TOOL_Y + 8;                       // 工具在導軌上推入／拉出的法蘭高度（停放板離導軌 8 mm）
const FRONT_Z = RAIL_Z[1] + 120;                  // 工具完全離開導軌前端（z −500）的拉出位置
const HOOK_DOWN = Y.susBottom + LID.sus + LIFT_DROP, HOOK_START = 1605, HOOK_UP = 2300;
const TURN_V = 90;                                // 旋轉台分度速度（°/s，動畫）
const SPEED = RATING.speed;
const OP_LOAD = { x: 2260, z: 470, yaw: Math.atan2(-310, -470) }, OP_HMI = { x: 1600, z: 600 };
const zeros = () => HOLES.map(() => 0);
const withAt = (arr, i, v) => arr.map((x, k) => k === i ? v : x);
export const hx = i => WORK - HOLES[i].r;                                          // 孔 i 分度後的世界 X
export const turnOf = i => ((HOLES[i].a - 180 + ORIENTATION.offset + 540) % 360) - 180; // 加入掃描得到的來料偏轉（示意）
const wp = (i, ang, rad, y) => [hx(i) + rad * Math.cos(ang * D2R), y, rad * Math.sin(ang * D2R)];   // 孔 i 周圍的點（ang 從 +X 往 +Z）

function makeTcps(arm) {
  const out = {};
  for (const [k, v] of Object.entries({ flange: [0, 0, 0], ...TCP })) { const o = new THREE.Object3D(); o.name = `tcp-${k}`; o.position.set(...v); arm.tool.add(o); out[k] = o; }
  return out;
}

// ---------------------------------------------------------------- 路徑規劃（只依常數，整個 process 共用一份）
let PLAN = null;
function buildPlan() {
  if (PLAN) return PLAN;
  const arm = createVM60B1({ name: 'plan' }); arm.root.position.copy(BASE); arm.root.updateMatrixWorld(true);
  const tcp = makeTcps(arm), lim = arm.limits;
  const tv = new THREE.Vector3(), tq = new THREE.Quaternion();
  let worst = 0; const fails = [];
  const setPose = p => { for (const n of J) arm.q[n] = p[n] * D2R; arm.apply(); };
  const poseOf = () => Object.fromEntries(J.map(n => [n, arm.q[n] * R2D]));
  const jd = (a, b) => Math.max(...J.map(n => Math.abs(a[n] - b[n])));
  const unwrap = (p, ref) => { for (const n of ['j4', 'j6']) for (const k of [-360, 360]) { const v = p[n] + k; if (v >= lim[n][0] && v <= lim[n][1] && Math.abs(v - ref[n]) < Math.abs(p[n] - ref[n])) p[n] = v; } return p; };
  // cont：連續路徑（直線、圓弧的下一點），先從參考姿態解、接近就採用；ptp：點到點的目標，挑「自然」的姿態（肩朝目標、手腕不翻、上臂接近直立）
  function solve(key, pos, yaw, ref, label = '', mode = 'cont') {
    const target = new THREE.Vector3(...pos), q = qYaw(yaw), obj = tcp[key];
    const run = seed => {
      setPose(seed); arm.ik.solve(obj, target, q, 240); arm.apply();
      const e = Math.max(obj.getWorldPosition(tv).distanceTo(target), 2 * Math.acos(Math.min(1, Math.abs(arm.tool.getWorldQuaternion(tq).dot(q)))) * R2D);
      return { p: poseOf(), e };
    };
    const origin = target.clone().sub(obj.position.clone().applyQuaternion(q));
    const j1f = Math.atan2(-(origin.z - BASE.z), origin.x - BASE.x) * R2D, wrap = a => Math.abs(((a + 540) % 360) - 180);
    if (!ref) mode = 'ptp';
    const natural = p => Math.abs(p.j4) + Math.abs(p.j2) + 3 * wrap(p.j1 - j1f) + (ref ? .3 * Math.abs(p.j6 - ref.j6) : Math.abs(p.j6));
    const score = r => r.e * 100 + (mode === 'cont' ? jd(r.p, ref) : natural(r.p) + (ref ? .2 * jd(r.p, ref) : 0));
    let best = null;
    if (ref) {
      const r = run(ref); unwrap(r.p, ref);
      if (mode === 'cont' && r.e < .3 && jd(r.p, ref) < 90) { worst = Math.max(worst, r.e); return r.p; }
      best = { ...r, score: score(r) };
    }
    for (const s of arm.seeds(origin, q, BASE)) {
      const r = run(Object.fromEntries(J.map(n => [n, s[n] * R2D]))); if (ref) unwrap(r.p, ref);
      const sc = score(r);
      if (!best || sc < best.score) best = { ...r, score: sc };
    }
    worst = Math.max(worst, best.e); if (best.e > .5 && fails.length < 8) fails.push(`${label || key} 差 ${best.e.toFixed(1)}`);
    return best.p;
  }
  // J6 可以超過 ±360 的連續解（環焊 380°）：先把參考姿態的 J6 折回，解完再加回去
  function solveFree(key, pos, yaw, ref, label, mode) {
    const off = ref.j6 > 180 ? 360 : ref.j6 < -180 ? -360 : 0;
    const p = solve(key, pos, yaw, { ...ref, j6: ref.j6 - off }, label, mode); p.j6 += off; return p;
  }

  const ops = [];
  const HOME = solve('flange', [250, 1350, -300], 0, null, 'HOME');
  let cur = { ...HOME };
  const S = {
    ...HOME, slide: LOADX, turn: 0, back: 0, light: 0, clamp: 0, hookY: HOOK_START, lidOn: 'crane',
    tool: null, cutter: null, pipes: HOLES.map(() => 'r'), jawR: 30,
    cone: zeros(), weld: zeros(), heat: zeros(), flat: zeros(),
    spin: 0, hood: 0, heatOn: 0, force: 0, mode: null, ring: 0,
    opX: OP_LOAD.x, opZ: OP_LOAD.z, opYaw: OP_LOAD.yaw, opWalk: 0, opMoving: 0, opHands: 1, opPress: 0,
    lamp: 'yellow', hmi: 0, focus: -1, scanFrame: 0,
  };
  const base = JSON.parse(JSON.stringify(S));
  const op = (st, dur, action, sub, values, sec, extra = {}) => { ops.push({ st, dur, action, sub, values, extra: { sec, ...extra } }); Object.assign(S, JSON.parse(JSON.stringify(values))); };
  // 沿姿態點移動：時間取「直線長／速度」與「各軸額定速度 × 使用率」的較大者（S 曲線峰值 1.875 倍、等速 1 倍）
  function move(st, sec, action, sub, poses, values = {}, { len = 0, v = 60, min = .4, ease = smooth, use = .9, dur = 0 } = {}) {
    const n = poses.length - 1; let jb = 0;
    for (let k = 1; k <= n; k++) for (const j of J) jb = Math.max(jb, Math.abs(poses[k][j] - poses[k - 1][j]) * D2R / (SPEED[j] * use));
    const T = Math.max(min, len / v, jb * n * (ease === linear ? 1.05 : 1.875), dur);
    cur = { ...poses[n] };
    op(st, T, action, sub, { ...cur, ...values }, sec, n > 1 ? { path: poses.map(p => ({ ...p })), ease } : { ease });
  }
  const ptp = (st, sec, action, sub, key, pos, yaw, values, o = {}) => move(st, sec, action, sub, [cur, solve(key, pos, yaw, cur, action || sub, 'ptp')], values, o);
  function line(st, sec, action, sub, key, from, to, yaw, values, o = {}) {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]), n = Math.max(2, Math.ceil(len / 20)), poses = [cur];
    for (let k = 1; k <= n; k++) poses.push(solve(key, from.map((c, i) => c + (to[i] - c) * k / n), yaw, poses[k - 1], sub));
    move(st, sec, action, sub, poses, values, { len, v: 80, ...o });
  }
  function curve(st, sec, action, sub, key, fn, n, values, o = {}) {
    const poses = [cur]; let len = 0, prev = fn(0).pos;
    for (let k = 1; k <= n; k++) { const { pos, yaw } = fn(k / n); poses.push(solve(key, pos, yaw, poses[k - 1], sub)); len += Math.hypot(pos[0] - prev[0], pos[1] - prev[1], pos[2] - prev[2]); prev = pos; }
    move(st, sec, action, sub, poses, values, { len, ease: linear, ...o });
  }
  // 中空扭轉走線限制 ±200°；只能在限制內選最近的等價角，必要時反轉退繞。
  const tn = i => { const a = turnOf(i); return [a - 360, a, a + 360].filter(v => Math.abs(v) <= ORIENTATION.limit).reduce((b, v) => Math.abs(v - S.turn) < Math.abs(b - S.turn) ? v : b); };
  const turnMin = i => Math.max(.8, Math.abs(tn(i) - S.turn) / TURN_V);

  // ---- 工具快換（前開式導軌：水平推入、下放 8 mm；提起 8 mm、水平拉出；工具快換算在下一道工序）
  // 推入／拉出都沿導軌方向（Z），手上工具在導軌下方的部分只在自己的兩支導軌之間走，不會掃過相鄰工具
  function pickTool(st, k) {
    const T = TOOLS[k], f = [T.slot, SLIDE_Y, FRONT_Z], p = [T.slot, SLIDE_Y, RACK_Z], q = [T.slot, TOOL_Y, RACK_Z];
    ptp(st, 'pool', `換工具：取${T.name}`, '移到工具架前（停放位正前方）', 'flange', f, T.yaw, { mode: null, ring: 0 });
    line(st, 'pool', '', '水平伸入停放位', 'flange', f, p, T.yaw, {}, { v: 400 });
    line(st, 'pool', '', '下降 8 mm 對合快換盤', 'flange', p, q, T.yaw, {}, { v: 100 });
    op(st, .5, '', '快換盤鎖定', { tool: k, heatOn: k === 'weld' ? .3 : 0 }, 'pool');
    line(st, 'pool', '', '提起 8 mm 離開導軌', 'flange', q, p, T.yaw, {}, { v: 100 });
    line(st, 'pool', '', '沿導軌水平拉出', 'flange', p, f, T.yaw, {}, { v: 400 });
    if (k === 'spindle') {
      // M1 基準路徑實測會碰停放視覺工具；使用者已於 q-m1-tool-path 獨立核准此避讓修正，證據見 README。
      line(st, 'pool', '主軸避讓：收罩並垂直抬高', '主軸收罩、垂直抬高離開相鄰工具', 'flange', f, [T.slot, ATC_Y + 60, FRONT_Z], T.yaw, { hood: 1 }, { v: 300 });
    }
  }
  function returnTool(st, k) {
    const T = TOOLS[k], f = [T.slot, SLIDE_Y, FRONT_Z], p = [T.slot, SLIDE_Y, RACK_Z], q = [T.slot, TOOL_Y, RACK_Z];
    ptp(st, 'pool', `換工具：放回${T.name}`, '移到工具架前（停放位正前方）', 'flange', f, T.yaw, { mode: null, ring: 0, spin: 0 });
    line(st, 'pool', '', '沿導軌水平推入', 'flange', f, p, T.yaw, {}, { v: 400 });
    line(st, 'pool', '', '下放 8 mm 擱上導軌', 'flange', p, q, T.yaw, {}, { v: 100 });
    op(st, .5, '', '快換盤鬆開', { tool: null, heatOn: 0 }, 'pool');
    line(st, 'pool', '', '提起 8 mm', 'flange', q, p, T.yaw, {}, { v: 100 });
    line(st, 'pool', '', '水平退出', 'flange', p, f, T.yaw, {}, { v: 400 });
  }
  const CUTTER_NAME = { chamfer: '120° 倒角刀', flat: 'Ø20 平刀' };
  function atc(st, kind, take) {
    const s = CUTTER_SLOTS[CUTTER_OF[kind]], hi = [s.x, ATC_Y, s.z], lo = [s.x, s.y + 288, s.z], front = [s.x, ATC_Y, FRONT_Z];
    ptp(st, 'pool', `ATC 換刀：${take ? '夾取' : '放回'}${CUTTER_NAME[kind]}`, '吸屑罩縮回、移到刀座正前方', 'flange', front, 0, { hood: 1 });
    line(st, 'pool', 'ATC 避讓：沿通道進入刀座', '沿刀座通道直線進入（避開相鄰工具）', 'flange', front, hi, 0, {}, { v: 400 });
    line(st, 'pool', '', take ? '下降套入刀把' : '刀把放進刀座', 'flange', hi, lo, 0, {}, { v: 200 });
    op(st, .5, '', take ? '主軸夾刀' : '主軸鬆刀', { cutter: take ? kind : null }, 'pool');
    line(st, 'pool', '', '提起', 'flange', lo, hi, 0, {}, { v: 200 });
    line(st, 'pool', 'ATC 避讓：沿通道退出刀座', '沿刀座通道直線退出到工具架前', 'flange', hi, front, 0, {}, { v: 400 });
  }
  function setter(st) {
    const up = [SETTER.x, SETTER.y + 150, SETTER.z], lo = [SETTER.x, SETTER.y, SETTER.z];
    ptp(st, 'pool', '對刀器量刀長', '刀尖碰觸對刀器（補正錐面深度）', 'cutter', up, 0, { hood: 0 });
    line(st, 'pool', '', '刀尖碰觸', 'cutter', up, lo, 0, {}, { v: 120 });
    line(st, 'pool', '', '退回', 'cutter', lo, up, 0, {}, { v: 200 });
  }

  // ================================================================ S1 上料送入
  op(0, 5, '天車吊入桶蓋', '人員扶正、對準治具定位銷（廠內既有天車）', { hookY: HOOK_DOWN }, 'load');
  op(0, 2.5, '吊具脫離、天車上升', '定位銷插入法蘭螺栓孔', { lidOn: 'fixture', hookY: HOOK_UP, opHands: 0 }, 'load');
  op(0, 1.5, '三爪定心夾緊', '夾緊到位感測確認', { clamp: 1 }, 'load');
  op(0, 2.5, '人員走到操作台', '離開光柵範圍', { opX: OP_HMI.x, opZ: OP_HMI.z, opYaw: Math.atan2(OP_HMI.x - OP_LOAD.x, OP_HMI.z - OP_LOAD.z), opWalk: S.opWalk + Math.hypot(OP_HMI.x - OP_LOAD.x, OP_HMI.z - OP_LOAD.z), opMoving: 1 }, 'load');
  op(0, 1.2, '按下啟動', '安全光柵確認無人、自動運轉', { opYaw: 0, opMoving: 0, opPress: 1, lamp: 'green', hmi: 1 }, 'load');
  op(0, 8.5, '滑台送入加工位', '行程 1200 mm、150 mm/s（光柵在滑台通過時遮斷監視）', { slide: WORK, opPress: 0 }, 'slideIn');

  // ================================================================ S2 定位測厚（視覺量測工具）
  pickTool(1, 'vision');
  const scanBegin = ops.length;
  ptp(1, 'locate', '方向掃描：相機到掃描點', 'r 200 mm；鏡頭 (550, 1070, 0)；長邊沿切線（示意）',
    'cam', [WORK - ORIENTATION.radius, Y.top, 0], 90,
    { turn: ORIENTATION.start, back: 1, light: 1, ring: 0, mode: null, focus: -1 }, { min: 2 });
  // 在每段起點觸發並保留一張影像；轉台連續等速，12 段共走完 −180°→+180°。
  for (let n = 1; n <= ORIENTATION.frames; n++) {
    op(1, 1 / 3, `方向掃描 ${n}/12`, `每 30° 取像；實際 45°/s、曝光 0.2 ms（SIM／示意）`,
      { turn: ORIENTATION.start + n * 30, mode: 'scan', scanFrame: n }, 'locate', { ease: linear });
  }
  op(1, 1, '方向掃描完成', '方向 +67.5°（第 3 個孔距）· 5/5 孔吻合（SIM／示意）', { mode: 'scan-result' }, 'locate');
  // 掃描回到第一孔的額外分度也計入新增的 15 s；原逐孔定位仍保留 26.1 s。
  op(1, turnMin(ORDER[0]), '方向補正、轉到第一孔', '套用 +67.5° 分度補正（示意）',
    { turn: tn(ORDER[0]), mode: null }, 'locate');
  for (const o of ops.slice(scanBegin)) o.extra.orientationScan = true;
  ORDER.forEach((i, n) => {
    const h = HOLES[i];
    ptp(1, 'locate', `${h.id} 背光找 SUS 管孔中心`, n ? '旋轉台分度、相機移到孔上方' : '背光盤升起、相機移到孔上方', 'cam', [hx(i), Y.top, 0], 0,
      { turn: tn(i), back: 1, light: 1, ring: 1, mode: null, focus: i }, { min: turnMin(i) });
    op(1, .7, '', '取像：背光穿過管孔，求 SUS 管孔圓心（0.053 mm/px）', { mode: 'capture' }, 'locate');
    [0, 120, 240].forEach((phi, k) => ptp(1, 'locate', '', `測厚 ${k + 1}/3：雷射量襯板面、渦電流量 SUS 面`, 'meas', wp(i, phi, h.rc + 6, Y.top), 0, { mode: 'meas' }, { min: .7 }));
  });
  ptp(1, 'locate', '背光盤下降', '讓出接管向下穿出的空間', 'flange', [400, 1350, -100], 0, { back: 0, light: 0, ring: 0, mode: null, focus: -1 }, { min: 1 });

  // ================================================================ S3 錐面（ATC 電主軸＋倒角刀）
  returnTool(2, 'vision'); pickTool(2, 'spindle'); atc(2, 'chamfer', true); setter(2);
  ORDER.forEach(i => {
    const h = HOLES[i], a0 = 180, top = [wp(i, a0, h.rh, Y.top + 30), wp(i, a0, h.rh, Y.top)];
    ptp(2, 'cone', `${h.id} 錐面（${h.angle}° 倒角）`, '旋轉台分度、倒角刀移到 SUS 管孔邊上方', 'cutter', top[0], 0, { turn: tn(i), focus: i, hood: 0 }, { min: turnMin(i) });
    line(2, 'cone', '', '下刀到襯板面（主軸 18,000 rpm）', 'cutter', top[0], top[1], 0, { spin: 1 }, { v: 30 });
    curve(2, 'cone', '', '繞 SUS 管孔中心 3 圈、每圈 1/3 深；錐面底＝SUS 面＋1.0 mm', 'cutter',
      u => ({ pos: wp(i, a0 + 1080 * u, h.rh, Y.top - h.depth * u), yaw: 0 }), 72, { cone: withAt(S.cone, i, 3) }, { dur: 4.5 });
    line(2, 'cone', '', '退刀、吹屑', 'cutter', wp(i, a0, h.rh, Y.top - h.depth), top[0], 0, { spin: 0 }, { v: 40 });
  });

  // ================================================================ S4 插管（接管夾爪）
  atc(3, 'chamfer', false); returnTool(3, 'spindle'); pickTool(3, 'gripper');
  ORDER.forEach(i => {
    const h = HOLES[i], sl = pipeSlot(i), above = [sl.x, PIPE_TOP + 80, sl.z], at = [sl.x, PIPE_TOP, sl.z], lift = [sl.x, PIPE_TOP + h.len + 40, sl.z];
    const over = [hx(i), Y.top + 40 + h.len, 0], ins = [hx(i), Y.top + LID.stub, 0], out = [hx(i), Y.top + LID.stub + 60, 0];
    ptp(3, 'insert', `${h.id} 取接管（${h.size}）`, '旋轉台分度、夾爪移到料架上方', 'pipe', above, 0, { jawR: h.ro + 6, turn: tn(i), focus: i }, { min: turnMin(i) });
    line(3, 'insert', '', '夾爪下降', 'pipe', above, at, 0, {}, { v: 80 });
    op(3, .5, '', '三爪夾緊接管', { jawR: h.ro, pipes: withAt(S.pipes, i, 'h') }, 'insert');
    line(3, 'insert', '', '垂直提出料架', 'pipe', at, lift, 0, {}, { v: 300 });
    ptp(3, 'insert', '', '移到孔上方', 'pipe', over, 0, {});
    line(3, 'insert', '', '由襯板面插入、穿過 SUS 管孔向下（浮動頭被動對心）', 'pipe', over, ins, 0, {}, { v: 120 });
    op(3, .5, '', '到位、夾爪鬆開', { jawR: h.ro + 6, pipes: withAt(S.pipes, i, 'i') }, 'insert');
    line(3, 'insert', '', '夾爪退出', 'pipe', ins, out, 0, {}, { v: 120 });
  });

  // ================================================================ S5 焊接（熱風焊條焊槍＋Axia80）
  returnTool(4, 'gripper'); pickTool(4, 'weld');
  const TH = 190;                                                   // 起焊方位（焊嘴在接管的手臂側）
  ORDER.forEach(i => {
    const h = HOLES[i], c = hx(i), [p1, p2] = beadPasses(h);
    const y1 = Y.coneBottom + p1[1] + p1[2] + .5, y2 = Y.coneBottom + p2[1] + p2[2] + .5, R1 = p1[0], R2 = p2[0];
    const W = (th, R, y) => [c + R * Math.cos(th * D2R), y, -R * Math.sin(th * D2R)];
    // 先解整孔的姿態點（J6 連續展開），再整段平移 360° 的倍數放進 ±360
    const pts = [];
    pts.push({ k: 'A', pos: W(TH, R1, y1 + 50), yaw: TH });
    for (let k = 1; k <= 3; k++) pts.push({ k: 'B', pos: W(TH, R1, y1 + 50 * (1 - k / 3)), yaw: TH });
    for (let k = 1; k <= 64; k++) { const th = TH - 380 * k / 64; pts.push({ k: 'C', pos: W(th, R1, y1), yaw: th }); }
    for (let k = 1; k <= 2; k++) pts.push({ k: 'D', pos: W(TH - 380, R1 + (R2 - R1) * k / 2, y1 + (y2 - y1) * k / 2), yaw: TH - 380 });
    for (let k = 1; k <= 64; k++) { const th = TH - 380 + 380 * k / 64; pts.push({ k: 'E', pos: W(th, R2, y2), yaw: th }); }
    for (let k = 1; k <= 3; k++) pts.push({ k: 'F', pos: W(TH, R2, y2 + 50 * k / 3), yaw: TH });
    let ref = cur; const poses = pts.map((p, n) => (ref = solveFree('weld', p.pos, p.yaw, ref, `${h.id} 焊接`, n ? 'cont' : 'ptp')));
    const lo = Math.min(...poses.map(p => p.j6)), hi = Math.max(...poses.map(p => p.j6));
    const shift = [0, -360, 360].find(s => lo + s >= lim.j6[0] && hi + s <= lim.j6[1]);
    if (shift === undefined) fails.push(`${h.id} 環焊 J6 範圍 ${Math.round(hi - lo)}° 放不進 ±360°`);
    else poses.forEach(p => { p.j6 += shift; });
    const seg = k => poses.filter((_, n) => pts[n].k === k);
    const heat = S.heat.map((v, k) => k === i ? 1 : v * .5);
    move(4, 'weld', `${h.id} 焊接（每孔 2 道）`, '旋轉台分度、焊槍移到起焊點上方', [cur, seg('A')[0]], { turn: tn(i), focus: i, heatOn: .3 }, { min: turnMin(i) });
    move(4, 'weld', '', '下降到起焊點', [cur, ...seg('B')], {}, { len: 50, v: 40 });
    op(4, .8, '', '預熱：熱風 350～420 °C、紅外線測溫', { heatOn: 1 }, 'weld');
    move(4, 'weld', '', '第 1 道環焊：PFA 焊條 Ø3、定力下壓 3～5 kgf（Axia80 閉迴路）', [cur, ...seg('C')], { weld: withAt(S.weld, i, 1), heat, force: 40 }, { ease: linear, dur: 4.5, use: 1 });
    move(4, 'weld', '', '換到第 2 道', [cur, ...seg('D')], { force: 0 }, { len: R2 - R1, v: 20 });
    move(4, 'weld', '', '第 2 道環焊（反向、搭接 10 mm）', [cur, ...seg('E')], { weld: withAt(S.weld, i, 2), force: 40 }, { ease: linear, dur: 4.5, use: 1 });
    op(4, .6, '', '收弧、切斷焊條', { force: 0 }, 'weld');
    move(4, 'weld', '', '焊槍退離', [cur, ...seg('F')], { heatOn: .3 }, { len: 50, v: 60 });
  });

  // ================================================================ S6 冷卻
  returnTool(5, 'weld');
  op(5, 3, '冷卻等待', '先焊的先切平，只有最後一孔要等；焊道降到 80 °C 以下（溫度回饋，待 POC）', { heat: S.heat.map(() => .08), focus: -1 }, 'cool');

  // ================================================================ S7 切平（同主軸，換 Ø20 平刀）
  pickTool(6, 'spindle'); atc(6, 'flat', true); setter(6);
  ORDER.forEach(i => {
    const h = HOLES[i], a0 = 180, rho = (h.ri + h.rc) / 2, rout = h.rc + 14;
    const hiP = wp(i, a0, rout, Y.top + 30), l1 = wp(i, a0, rout, Y.top + 10);
    ptp(6, 'flat', `${h.id} 切平`, '旋轉台分度、平刀移到孔外側', 'cutter', hiP, 0, { turn: tn(i), focus: i, hood: 0, heat: withAt(S.heat, i, 0) }, { min: turnMin(i) });
    line(6, 'flat', '', '下刀到板面上 10 mm', 'cutter', hiP, l1, 0, { spin: 1 }, { v: 40 });
    curve(6, 'flat', '', '第 1 層：切到板面上 10 mm', 'cutter',
      u => u < .2 ? { pos: wp(i, a0, rout + (rho - rout) * u / .2, Y.top + 10), yaw: 0 } : { pos: wp(i, a0 + 360 * (u - .2) / .8, rho, Y.top + 10), yaw: 0 }, 50, { flat: withAt(S.flat, i, .5) }, { dur: 3 });
    curve(6, 'flat', '', '第 2 層：切到板面＋0.05 mm（接管頂端與焊道一起切平）', 'cutter',
      u => u < .15 ? { pos: wp(i, a0, rho, Y.top + 10 - (10 - .05) * u / .15), yaw: 0 } : { pos: wp(i, a0 + 360 * (u - .15) / .85, rho, Y.top + .05), yaw: 0 }, 50, { flat: withAt(S.flat, i, 1) }, { dur: 3 });
    line(6, 'flat', '', '平刀退出、吹氣', 'cutter', wp(i, a0, rho, Y.top + .05), wp(i, a0, rout, Y.top + 30), 0, { spin: 0 }, { v: 60 });
  });

  // ================================================================ S8 完工檢查（視覺量測工具）
  atc(7, 'flat', false); returnTool(7, 'spindle'); pickTool(7, 'vision');
  ORDER.forEach(i => {
    const h = HOLES[i], r = h.rc + 8;
    ptp(7, 'inspect', `${h.id} 完工檢查`, '旋轉台分度、相機移到孔上方', 'cam', [hx(i), Y.top, 0], 0, { turn: tn(i), focus: i, ring: 1, mode: null }, { min: turnMin(i) });
    op(7, .5, '', '取像：錐面同心度、焊道外觀', { mode: 'capture' }, 'inspect');
    ptp(7, 'inspect', '', '雷射移到孔邊', 'laser', wp(i, 180, r, Y.top), 0, { mode: 'laser' }, { min: .5 });
    curve(7, 'inspect', '', '雷射繞孔一圈量平面度（≤ 0.1 mm）', 'laser', u => ({ pos: wp(i, 180 + 360 * u, r, Y.top), yaw: 0 }), 24, {}, { dur: 1.8 });
  });
  returnTool(7, 'vision');
  ptp(7, 'pool', '手臂回原點', '', 'flange', [250, 1350, -300], 0, { focus: -1 }, {});

  // ================================================================ S9 送出卸下
  const home0 = 0;                                               // 回 0° 解扭，保持中空走線在 ±200° 內
  op(8, Math.max(8.5, Math.abs(S.turn - home0) / TURN_V), '滑台送出到上下料位', '旋轉台回原點、光柵監視', { slide: LOADX, turn: home0, lamp: 'yellow', hmi: 2 }, 'out');
  op(8, 1, '三爪鬆開', '', { clamp: 0 }, 'out');
  op(8, 2.5, '人員走到上下料位', '', { opX: OP_LOAD.x, opZ: OP_LOAD.z, opYaw: Math.atan2(OP_LOAD.x - OP_HMI.x, OP_LOAD.z - OP_HMI.z), opWalk: S.opWalk + Math.hypot(OP_HMI.x - OP_LOAD.x, OP_HMI.z - OP_LOAD.z), opMoving: 1 }, 'out');
  op(8, 4, '天車吊具下降、插銷', '吊具三支插銷插入法蘭螺栓孔', { hookY: HOOK_DOWN, opMoving: 0, opYaw: OP_LOAD.yaw, opHands: 1 }, 'out');
  op(8, 4, '吊起桶蓋、送往下一站', '吊物下方禁止站人', { lidOn: 'crane', hookY: HOOK_START, hmi: 0 }, 'out');

  PLAN = { ops, base, HOME, worst, fails };
  return PLAN;
}

// ---------------------------------------------------------------- 專案
export async function createProject({ scene } = {}) {
  const plan = buildPlan();
  floor(scene, { size: [5600, 3800], center: [700, 0], cell: 200 });
  const cell = createCell(scene);

  // ---- 手臂：立座 PD1＋VM-60B1（RC8A 在電控櫃）＋快換盤手臂側
  const robot = new THREE.Group(); robot.name = 'robot'; scene.add(robot);
  block(robot, [560, 16, 560], [0, 8, 0], std(0x30353a, .5, .5)).name = 'stand-base';
  block(robot, [500, LAYOUT.robot.stand - 16, 500], [0, 16 + (LAYOUT.robot.stand - 16) / 2, 0], std(0x3c5a78, .5, .4)).name = 'robot-stand';
  plate(robot, ['VM-60B1 立座 H400'], 300, 50, [0, 300, 252], 0);
  const arm = createVM60B1({ q: plan.HOME, name: 'vm60b1' }); arm.root.position.copy(BASE); robot.add(arm.root);
  arm.root.userData.coreModel = 'denso-vm60b1'; tagPart(arm, 'P-00027');
  const qcArm = new THREE.Mesh(new THREE.CylinderGeometry(45, 45, 18, 32), std(0x5f6973, .4, .7)); qcArm.rotation.x = Math.PI / 2; qcArm.position.z = 9; qcArm.name = 'qc-arm'; arm.tool.add(qcArm);
  const tcp = makeTcps(arm);

  // ---- 工具、工具架、接管料架、桶蓋、接管、看板、人員
  const tools = createTools(); scene.add(tools.root);
  scene.add(createToolRack().root);
  scene.add(createPipeRack(LID_MAT.pipe).root);
  const lid = createLid(); scene.add(lid.root);
  const pipes = new THREE.Group(); pipes.name = 'pipes'; scene.add(pipes);
  for (const H of lid.holes) pipes.add(H.pipe);
  const section = createSection(); scene.add(section.root);
  const person = operator.create(); scene.add(person.root);
  createHoseBoom(scene);
  scene.updateMatrixWorld(true);

  // ---- 排程
  const seq = createStepSequence({ base: plan.base, discrete: ['lidOn', 'tool', 'cutter', 'pipes', 'mode', 'scanFrame', 'lamp', 'hmi', 'focus', 'spin', 'opMoving', 'opHands', 'opPress'], nested: true, stations: STATIONS });
  for (const o of plan.ops) seq.add(o.st, o.dur, o.action, o.sub, o.values, o.extra);
  // 各步驟的實際秒數：段落的實際秒數依動畫時間比例分配
  const secAnim = {}; for (const s of seq.steps) secAnim[s.sec] = (secAnim[s.sec] || 0) + s.dur;
  const scanSetup = seq.steps.filter(s => s.orientationScan && s.end.mode !== 'scan').reduce((a, s) => a + s.dur, 0);
  const locateAnim = seq.steps.filter(s => s.sec === 'locate' && !s.orientationScan).reduce((a, s) => a + s.dur, 0);
  let acc = 0;
  for (const s of seq.steps) {
    s.real = s.orientationScan
      ? s.end.mode === 'scan' ? ORIENTATION.rotationReal / ORIENTATION.frames : (ORIENTATION.real - ORIENTATION.rotationReal) * s.dur / scanSetup
      : s.sec === 'locate' ? (REAL.locate - ORIENTATION.real) * s.dur / locateAnim : REAL[s.sec] * s.dur / secAnim[s.sec];
    s.real0 = acc; acc += s.real;
  }
  const realTotal = acc;
  // 目前動作：往回找最近一個有名稱的步驟
  const labelOf = []; let lastLabel = null;
  for (const s of seq.steps) { if (s.action) lastLabel = s; labelOf.push(lastLabel); }

  const mp = new THREE.Vector3(), HMI_TEXT = [
    ['桶蓋襯板加工站', '待命：上下料中', '請以天車吊放桶蓋、確認夾緊後按啟動'],
    ['桶蓋襯板加工站', '自動運轉中', '定位 → 錐面 → 插管 → 焊接 → 冷卻 → 切平 → 檢查'],
    ['桶蓋襯板加工站', '完成：請卸下', '滑台已送出，以天車吊離'],
  ];
  let hmiShown = -1;

  // ---------------------------------------------------------------- 套用時間 t
  function place(t) {
    const { state: s, step, e } = seq.sample(t);
    let pose = s;
    if (step?.path) {
      const P = step.path, n = P.length - 1, f = Math.min(n, Math.max(0, e * n)), k = Math.min(n - 1, Math.floor(f)), u = f - k;
      pose = {}; for (const j of J) pose[j] = P[k][j] + (P[k + 1][j] - P[k][j]) * u;
    }
    arm.set(pose);
    cell.slide.set({ x: s.slide, turn: s.turn, back: s.back, light: s.light, clamp: s.clamp });
    cell.crane.set({ y: s.hookY });
    // 桶蓋：吊在天車上或擱在治具上
    if (s.lidOn === 'crane') { lid.root.position.set(LOADX, s.hookY - LIFT_DROP - LID.sus, 0); lid.root.rotation.set(0, -ORIENTATION.offset * D2R, 0); }
    else { lid.root.position.set(s.slide, Y.susBottom, 0); lid.root.rotation.set(0, (s.turn - ORIENTATION.offset) * D2R, 0); }
    lid.root.updateMatrixWorld(true);
    HOLES.forEach((_, i) => lid.setHole(i, { light: s.light, cone: s.cone[i], weld: s.weld[i], heat: s.heat[i], flat: s.flat[i] }));
    // 工具：裝在手臂上（世界矩陣＝手臂工具座）或停在工具架
    for (const [k, T] of Object.entries(tools.list)) {
      if (s.tool === k) { arm.tool.getWorldPosition(T.root.position); arm.tool.getWorldQuaternion(T.root.quaternion); }
      else { T.root.position.set(TOOLS[k].slot, TOOL_Y, RACK_Z); T.root.quaternion.copy(qYaw(TOOLS[k].yaw)); }
      T.root.updateMatrixWorld(true);
    }
    for (const [kind, C] of Object.entries(tools.cutters)) {
      if (s.cutter === kind) { const sp = tools.list.spindle.root; C.position.copy(sp.localToWorld(mp.set(0, 0, 288))); C.quaternion.copy(sp.quaternion); }
      else { const sl = CUTTER_SLOTS[CUTTER_OF[kind]]; C.position.set(sl.x, sl.y, sl.z); C.rotation.set(Math.PI / 2, 0, 0); }
    }
    // 接管：料架、夾爪或桶蓋孔裡
    lid.holes.forEach((H, i) => {
      const p = H.pipe, at = s.pipes[i];
      if (at === 'h') { tcp.pipe.getWorldPosition(p.position); p.quaternion.identity(); }
      else if (at === 'i') { p.position.copy(lid.root.localToWorld(mp.set(H.x, lid.top + LID.stub, H.z))); p.quaternion.copy(lid.root.quaternion); }
      else { const sl = pipeSlot(i); p.position.set(sl.x, PIPE_TOP, sl.z); p.quaternion.identity(); }
    });
    tools.list.vision.set({ mode: s.tool === 'vision' ? s.mode : null, light: s.tool === 'vision' ? s.ring : 0 });
    tools.list.spindle.set({ spin: s.spin > .5 && s.tool === 'spindle', t, hood: s.hood });
    tools.list.gripper.set({ jaw: s.jawR });
    tools.list.weld.set({ heat: s.tool === 'weld' ? s.heatOn : 0, force: s.force });
    const SH = SECTION_HOLE;
    section.set({ cone: s.cone[SH], pipe: s.pipes[SH] === 'i', weld: s.weld[SH], heat: s.heat[SH], flat: s.flat[SH] });
    // 人員：扶桶蓋、走動、按啟動
    const lidTop = lid.root.position.y + lid.top;
    const hands = s.opHands ? [[2105, lidTop - 25, 300], [2175, lidTop - 25, 235]] : s.opPress ? [null, [1640, 1040, 752]] : [null, null];
    person.set({ x: s.opX, z: s.opZ, yaw: s.opYaw, walk: s.opWalk, moving: s.opMoving, bend: s.opHands ? Math.min(.45, Math.max(0, (1250 - lidTop) / 900)) : 0, hands });
    cell.hmi.tower.set(s.lamp);
    if (s.hmi !== hmiShown) { cell.hmi.panel.drawText(HMI_TEXT[s.hmi]); hmiShown = s.hmi; }
    return { s, step };
  }

  // ---- 焊槍管束（rope 烘焙）：取樣表由排程決定，同一 process 共用
  const L = arm.L, j = arm.j, P3 = (o, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(o.matrixWorld);
  const hose = createHose({
    scene, total: seq.total, key: `${seq.total.toFixed(4)}|${seq.steps.length}`,
    sampler: t => {
      const { s } = place(t), W = tools.list.weld.root;
      return {
        inlet: INLET_PINS.map(p => p.clone().applyMatrix4(W.matrixWorld)),
        links: [[P3(j.j2, 0, 0, 0), P3(j.j2, 0, L.upper, 0)], [P3(j.j3, 0, L.foreOffset, 0), P3(j.j3, L.fore - L.wrist1, L.foreOffset, 0)], [P3(j.j4, 0, 0, 0), P3(j.j6, L.flange, 0, 0)]],
        lid: [s.lidOn === 'crane' ? LOADX : s.slide, 0, 0],
      };
    },
  });
  // 管束和桶蓋（含接管頂端）的最小距離：每 0.5 s 取樣
  const hoseAt = ropeSampler(hose.rope);
  let hoseClear = Infinity;
  for (let t = 0; t <= seq.total; t += .5) {
    const { state: s } = seq.sample(t), cx = s.lidOn === 'crane' ? LOADX : s.slide, cy = s.lidOn === 'crane' ? s.hookY - LIFT_DROP : Y.top + LID.stub;
    for (const p of hoseAt(t)) {
      const dr = Math.max(0, Math.hypot(p[0] - cx, p[2]) - LID.r), dy = Math.max(0, p[1] - cy);
      hoseClear = Math.min(hoseClear, Math.hypot(dr, dy) - HOSE.radius);
    }
  }

  const electrical = createElectrical(scene, { cell, arm, tools });
  function apply(t) { const r = place(t); hose.apply(t); electrical.set(r.s); return r.s; }
  apply(0);

  const realAt = T => { const { step, u } = seq.sample(T); return step ? step.real0 + u * step.real : 0; };
  const info = T => { const { step, index, u } = seq.sample(T); const lab = labelOf[index]; return { step, label: lab, u, real: step.real0 + u * step.real, ratio: step.real / step.dur }; };

  // ---------------------------------------------------------------- 檢核
  const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
  function layoutChecks() {
    const rows = [];
    const weldPts = [];
    ORDER.forEach(i => { const h = HOLES[i], [p1] = beadPasses(h), y = Y.coneBottom + p1[1] + p1[2] + .5;
      for (const th of [180, 90, 0, -90]) weldPts.push({ name: `${h.id} 焊接 ${th}°`, pos: [hx(i) + p1[0] * Math.cos(th * D2R), y, -p1[0] * Math.sin(th * D2R)], quaternion: qYaw(th) }); });
    rows.push(...reachByIK(arm, tcp.cutter, ORDER.map(i => ({ name: `${HOLES[i].id} 錐面底`, pos: [hx(i) - HOLES[i].rh, Y.coneBottom, 0] })), { group: '可達（錐面）' }));
    rows.push(...reachByIK(arm, tcp.pipe, ORDER.map(i => ({ name: `${HOLES[i].id} 插管到位`, pos: [hx(i), Y.top + LID.stub, 0] })), { group: '可達（插管）' }));
    rows.push(...reachByIK(arm, tcp.weld, weldPts, { group: '可達（焊接 4 方位）' }));
    rows.push(...reachByIK(arm, tcp.flange, Object.entries(TOOLS).flatMap(([k, T]) => [
      { name: `${T.name} 停放位`, pos: [T.slot, TOOL_Y, RACK_Z], quaternion: qYaw(T.yaw) },
      { name: `${T.name} 拉出位置`, pos: [T.slot, SLIDE_Y, FRONT_Z], quaternion: qYaw(T.yaw) }]), { group: '可達（工具架）' }));
    rows.push(...reachByIK(arm, tcp.pipe, ORDER.map(i => { const sl = pipeSlot(i); return { name: `${HOLES[i].id} 料架取管`, pos: [sl.x, PIPE_TOP, sl.z] }; }), { group: '可達（接管料架）' }));
    rows.push({ group: '路徑', name: '排程路徑逆解（所有直線、圓弧點）', ok: plan.worst <= .5 && !plan.fails.length, value: `最大誤差 ${plan.worst.toFixed(2)}（mm 或 °）`, note: plan.fails.join('、') });
    for (const T of Object.values(TOOLS)) rows.push({ group: '負載', name: `${T.name} ${T.mass} kg（含快換盤，示意）`, ok: T.mass <= RATED_PAYLOAD, value: `額定 ${RATED_PAYLOAD} kg 的 ${Math.round(T.mass / RATED_PAYLOAD * 100)}%` });
    rows.push({ group: '製程', name: '錐面底保留 1.0 mm（錐面底＝SUS 面＋1.0）', ok: Math.abs(Y.coneBottom - Y.susTop - LID.residual) < 1e-9 && LID.residual === 1, value: `${f1(Y.coneBottom - Y.susTop)} mm` });
    rows.push({ group: '製程', name: '切削深度 5～6 mm（襯板 6.5 − 保留 1.0）', ok: HOLES.every(h => h.depth >= 5 && h.depth <= 6), value: `${f1(HOLES[0].depth)} mm` });
    const under = Y.fixtureTop - Y.table, blLow = 735 - LAYOUT.backlight.travel, pipeLow = Math.min(...HOLES.map(h => Y.susBottom - h.below));
    rows.push({ group: '配置', name: '治具下方淨空 ≥ 300 mm（接管向下穿出、背光盤）', ok: under >= 300, value: `${f1(under)} mm` });
    rows.push({ group: '配置', name: '接管下端高過降下的背光盤', ok: pipeLow - blLow >= 10, value: `餘 ${f1(pipeLow - blLow)} mm` });
    { const gap = Math.abs(EXHAUST.z) - LAYOUT.fixture.r, dist = Math.hypot(EXHAUST.x - WORK, EXHAUST.z);
      rows.push({ group: '配置', name: '焊接排氣側吸罩離治具外緣 ≥ 50 mm、吸口離加工中心 ≤ 600 mm', ok: gap >= 50 && dist <= 600, value: `餘 ${f1(gap)} mm、距 ${f1(dist)} mm` }); }
    rows.push({ group: '配置', name: '滑台行程 1200 mm（加工位 ↔ 上下料位）', ok: LOADX - WORK === LAYOUT.slide.stroke, value: `${LOADX - WORK} mm` });
    rows.push({ group: '配置', name: '上下料位在圍籬外（桶蓋外緣離光柵）', ok: LOADX - LID.r - LAYOUT.fence.x1 >= 200, value: `${LOADX - LID.r - LAYOUT.fence.x1} mm` });
    const hs = hose.info;
    rows.push({ group: '管束', name: '焊槍管束伸長 < 3%（線長夠）', ok: hs.maxStretch < .03, value: `${(hs.maxStretch * 100).toFixed(2)}%，線長 ${hs.length} mm`, note: '環焊 J6 轉 380° 後反轉回來' });
    rows.push({ group: '管束', name: '管束不碰桶蓋與接管頂端', ok: hoseClear > 0, value: `最近 ${f1(hoseClear)} mm` });
    rows.push({ group: '管束', name: '管束不拖地', ok: hs.minY > HOSE.radius + 100, value: `最低 ${f1(hs.minY)} mm` });
    rows.push({ group: '節拍', name: '節拍 ≤ 45 分／片（暫訂）', ok: CYCLE <= TARGET, value: `${f1(CYCLE)} s ≈ ${f1(CYCLE / 60)} 分` });
    rows.push({ group: '節拍', name: '動畫各段都對到實際秒數（合計＝節拍）', ok: Object.keys(REAL).every(k => secAnim[k] > 0) && Math.abs(realTotal - CYCLE) < 1e-6, value: `${f1(realTotal)} s` });
    return rows;
  }

  // ---------------------------------------------------------------- 全場檢查設定
  const is = (m, ctx, mod, names) => ctx.moduleOf(m) === mod && (!names || names.includes(m.name));
  const pair = (a, b, ctx, A, B) => (is(a, ctx, ...A) && is(b, ctx, ...B)) || (is(b, ctx, ...A) && is(a, ctx, ...B));
  const CUT = ['cutter', 'cutter-shank'], CUT_LID = ['cone-shell', 'pipe-stub', 'bead', 'residual'], WELD = ['weld-nozzle', 'weld-shoe', 'rod-guide'], WELD_LID = ['bead', 'pipe-stub', 'cone-shell', 'pipe'];
  const verify = {
    cables: { obstacles: electrical.obstacles, interval: .2, minRoutes: 30 },
    skip: obj => { for (let o = obj; o; o = o.parent) if (o.userData?.operatorProxy || o.name === 'section' || o.name === 'floor-marks') return true; return false; },
    allow: [
      { why: '切削中：刀具與正在切掉的錐面材料、接管頂端、焊道重疊', test: (a, b, ctx) => pair(a, b, ctx, ['tools', CUT], ['lid', CUT_LID]) || pair(a, b, ctx, ['tools', CUT], ['pipes', CUT_LID]) },
      { why: '焊接中：焊嘴、焊條導管、滑靴貼著焊道與接管根部（熱風焊條焊接本來就接觸）', test: (a, b, ctx) => pair(a, b, ctx, ['tools', WELD], ['lid', WELD_LID]) || pair(a, b, ctx, ['tools', WELD], ['pipes', WELD_LID]) },
      { why: '三爪夾住接管', test: (a, b, ctx) => pair(a, b, ctx, ['tools', ['jaw']], ['pipes', ['pipe', 'pipe-stub']]) },
      { why: '接管插在桶蓋孔裡（孔徑＝管外徑＋0.5 mm）', test: (a, b, ctx) => pair(a, b, ctx, ['pipes', null], ['lid', null]) },
      { why: '桶蓋擱在治具上：定位銷插在螺栓孔、三爪夾緊；吊具插銷插在螺栓孔', test: (a, b, ctx) => pair(a, b, ctx, ['lid', null], ['slide', ['fixture-ring', 'locate-pin', 'clamp-jaw']]) || pair(a, b, ctx, ['lid', null], ['crane', ['lifter-pin', 'lifter-leg']]) },
      { why: '接管掛在料架：穿過頂板孔、下端擱在墊塊上', test: (a, b, ctx) => pair(a, b, ctx, ['pipes', null], ['pipe-rack', ['pipe-pad', 'pipe-rack-top']]) },
      { why: '工具停放板擱在工具架導軌上、刀具放在刀座裡、刀尖碰觸對刀器', test: (a, b, ctx) => pair(a, b, ctx, ['tools', null], ['tool-rack', ['tool-rail', 'cutter-socket', 'tool-setter']]) },
      { why: '快換盤工具側貼在手臂側上', test: (a, b, ctx) => pair(a, b, ctx, ['tools', ['qc-tool']], ['robot', ['qc-arm']]) },
    ],
    envelope: ['robot'],
  };

  return {
    total: seq.total, sequence: seq, events: seq.events, stationStart: seq.stationStart, apply, layoutChecks, verify,
    physics: hose.rope, cycleTime: CYCLE, realTotal, realAt, info,
    arm, tcp, tools, lid, cell, section, hose, person, plan, electrical, visionCamera: electrical.camera,
    focusPoint: (T, out = new THREE.Vector3()) => {
      const { state: s } = seq.sample(T);
      if (s.focus >= 0 && s.pipes) { const H = lid.holes[s.focus]; return lid.root.localToWorld(out.set(H.x, lid.top, H.z)); }
      return out.set(lid.root.position.x, lid.root.position.y + lid.top, lid.root.position.z);
    },
  };
}
