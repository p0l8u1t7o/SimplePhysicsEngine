// 動作規劃：由 web/machine.json 的設備位置算出每一步要走到哪、多快，輸出成設計資料的步驟（tools/plan-machine.mjs 呼叫並寫回 machine.json）。
// 網頁與檢查不跑這裡：它們只編譯 machine.json。取像姿態的整站規劃（planStation）要試上千個手臂姿態並查碰撞，每種模式約 10～20 秒。
// 一顆的流程：雙入料（載具送進、CCD1／CCD2 拍）→ Robot-1 取件、站 3 取像 → 放分度台 L 工位 → 轉到 B 翻轉 180° → 轉到 R →
//   Robot-2 取件、站 4 取像 → Pass／NG 出料。開頭兩支手臂先到換爪區換爪（換線）。
// tl 是規劃時用的時間軸（決定先後與算相對位置）；正式的時間由 core/machine 依速度重算，兩者應該一致（plan-machine.mjs 會比對）。
import * as THREE from 'three';
import { createTimeline, linear, smooth } from '@core/anim/track.js';
import { VS068_DYNAMICS } from '@core/robot/dynamics/denso-vs068.js';
import { CV, workMesh, flatPose as flatPoseOf } from '../../web/js/workpiece.js';
import { BODY_CAMERAS, SEGMENTS, RIGS, segmentTiming, RAMP_DEG } from '../../web/js/body-optics.js';
import { BAND_CENTER } from '../../web/js/optics-plan.js';
import { FRAME, TABLE, INPUT, INDEX, INDEX_POS, FLIP, OUT, DOCK, COVER_MODULE, H_PRESENT, machine, bodyPose, bandOnFlat, nestPos } from '../../web/js/layout.js';
import { buildMachine } from '@core/machine/compile.js';
import { localParts } from '../../web/js/parts.js';
import { TCP } from '../../web/js/robots.js';
import { robotControl, downQuat, sideQuat, J } from './robot-control.js';
import { ptpMove } from '@core/machine/motion.js';
import { N_PARTS, NG_PART, IN_YAW } from '../../web/js/flow.js';
import { shotPose } from '../../web/js/body-scene.js';
import { meshBounds, separatingGap } from '@core/verify/clearance.mjs';
import { meshGap } from '../../web/js/mesh-gap.js';

const D2R = Math.PI / 180, ROT = .8, GRIP = .2, UPDN = .25, HI = 130;

export function planRecipe(kind) {
  const scene = new THREE.Scene();
  // 只建設備：工件由規劃自己放，步驟還沒有
  const { items } = buildMachine({ ...machine, items: machine.items.filter(i => i.type !== 'work'), steps: [], ext: undefined }, { scene, local: localParts(kind), recipe: kind }), inst = id => items.get(id).inst;
  const flip = inst('FLIP');
  const R = { R1: robotControl(scene, items, 'R1'), R2: robotControl(scene, items, 'R2') };
  scene.updateMatrixWorld(true);
  // 待命姿態：快換面在基座正前方 250 mm、台面上 620 mm，工具朝下（離翻轉站與分度台都遠）
  for (const rb of Object.values(R)) {
    const b = rb.mount.position;
    const h = rb.solve('qc', new THREE.Vector3(b.x, TABLE + 620, b.z + 250), downQuat(0), null, '待命');
    // 手腕不翻面（|J4| ≤ 90°）的等價解：之後的路徑都以待命姿態為種子，翻面的話每次取放都要大幅翻腕
    rb.home = Math.abs(h.j4) <= 90 ? h : { ...h, j4: h.j4 > 0 ? h.j4 - 180 : h.j4 + 180, j5: -h.j5, j6: h.j6 > 0 ? h.j6 - 180 : h.j6 + 180 };
  }

  // ---------------------------------------------------------------- 工件
  const parts = Array.from({ length: N_PARTS }, (_, k) => { const mesh = workMesh(kind, `part-${k + 1}`); scene.add(mesh); return { mesh, mats: [] }; });
  const flatPose = (...a) => flatPoseOf(kind, ...a);
  // 夾持中心（本體＝夾持帶中心；端蓋＝外框中心）的世界位置
  const gripCenter = T => kind === 'body' ? new THREE.Vector3(0, 0, BAND_CENTER).applyMatrix4(T) : new THREE.Vector3(CV.cx, CV.cy, (CV.z0 + CV.z1) / 2).applyMatrix4(T);

  // ---------------------------------------------------------------- 父物件的世界矩陣（依狀態計算，建立時與 apply 共用）
  const carrierWorld = (lane, x) => new THREE.Matrix4().makeTranslation(x, INPUT.nestTop, INPUT.lanes[lane]);
  const plateWorld = th => new THREE.Matrix4().makeTranslation(INDEX.c[0], 0, INDEX.c[1]).multiply(new THREE.Matrix4().makeRotationY(th * D2R));
  const flipX = kind === 'body' ? INDEX.pitch : -INDEX.pitch;
  // 待命讓位：翻轉站待命時 X 滑台往 +X 多移 FLIP_AWAY（滑台既有行程 ±90 內），夾件前回到 flipX。
  //   2026-12-02 合理性審查：Robot-1 在 L 工位放件時夾爪外緣離轉子 U 形框只有 4 mm
  const FLIP_AWAY = 20, flipPark = flipX + FLIP_AWAY;
  const flipWorld = (py, rot) => new THREE.Matrix4().makeTranslation(FLIP.base[0] + flipX, py, flip.pivotZ).multiply(new THREE.Matrix4().makeRotationZ(rot * D2R));
  const beltWorld = (lane, s) => new THREE.Matrix4().makeTranslation(OUT.placeX + s, OUT.top, OUT[lane].z);
  const markerWorld = (rb, tcp, pose) => { rb.setDeg(pose); scene.updateMatrixWorld(true); return rb.markers[tcp].matrixWorld.clone(); };
  // 某時刻父物件的世界矩陣（建立時用）：part.mats 存「相對父物件」的矩陣
  const rel = (parentW, worldT) => parentW.clone().invert().multiply(worldT);

  // ---------------------------------------------------------------- 輸出：設計資料的步驟
  const tcp1 = kind === 'body' ? 'bodyO' : 'cover', tcp2 = kind === 'body' ? 'bodyF' : 'cover';
  const steps = [], count = {}, lastArm = {}, wait = { R1: [], R2: [] };
  const no = v => +v.toFixed(3), S_SPEED = (dist, dur) => Math.max(.1, +(1.875 * Math.abs(dist) / dur).toFixed(1));     // 五次 S 曲線的峰值速度
  const STATION = ['swap', 'infeed', 'shoot3', 'index', 'shoot4', 'outfeed'];
  function emit(actor, o) {
    const n = count[actor] = (count[actor] || 0) + 1, { seg, station, after, ...rest } = o, id = `${kind}-${actor}-${String(n).padStart(3, '0')}${seg ? `-${seg}` : ''}`;
    const s = { id, recipe: kind, ...(station !== undefined ? { station: STATION[station] } : {}), actor, ...rest, ...(after?.filter(Boolean).length ? { after: [...new Set(after.filter(Boolean))] } : {}) };
    for (const k of Object.keys(s)) if (s[k] === undefined || s[k] === '') delete s[k];
    steps.push(s); return id;
  }
  const axis = (actor, state, from, to, dur, o = {}) => emit(actor, { kind: 'axis', to: { value: no(to), ...(state ? { state } : {}) }, speed: S_SPEED(to - from, dur), ...o });
  const toolItem = (rn, k) => `T${rn[1]}${k === 'body' ? 'B' : 'C'}`;
  const jointsOf = (a, b) => Object.fromEntries(J.filter(n => Math.abs(b[n] - a[n]) > 5e-4).map(n => [n, no(b[n])]));
  // 手臂的一步：o 帶 seg（拍攝段）、after（要等的步驟）、carry、basis；dur 是規劃時間軸上的長度
  function emitArm(rn, dur, from, values, o) {
    const T = tr[rn], text = { label: o.action, sub: o.sub, station: o.station }, after = [...wait[rn].splice(0), ...(o.after || [])];
    let id;
    if (values.open !== undefined && values.open !== from.open) {        // 夾爪開合：夾爪自己是一台設備
      id = axis(toolItem(rn, from.tool), 'open', from.open, values.open, dur, { ...text, after: [lastArm[rn], ...after], carry: o.carry }); wait[rn].push(id); return;
    }
    if (values.tool !== undefined && values.tool !== from.tool) id = emit(rn, { kind: 'process', dur, basis: '快換鎖定缸動作與確認（估）', ...text, after, carry: o.carry });
    else if (!J.some(n => typeof values[n] === 'number')) id = emit(rn, { kind: 'process', dur: no(dur), basis: o.basis || '取像', ...text, after, seg: o.seg });
    else {
      const to = { ...from, ...values }, joints = jointsOf(from, to);
      if (!Object.keys(joints).length) { wait[rn].push(...after); return; }              // 原地不動：不用一步
      if (o.line) {
        const m = rn === 'R1' ? tcp1 : tcp2, tip = q => new THREE.Vector3().setFromMatrixPosition(markerWorld(H(rn), from.tool === kind ? m : 'qc', q)), dist = tip(from).distanceTo(tip(to));
        id = emit(rn, { kind: 'lin', to: { joints }, speed: S_SPEED(dist, o.line), use: SPEED_USE, ...text, after, seg: o.seg });
      } else if (o.trap) id = emit(rn, { kind: 'ptp', to: { joints }, speed: no(o.trap.speed), accel: no(o.trap.accel), ...text, after, seg: o.seg });
      else {
        // 規劃的時間比速度上限需要的長：換算成速度百分比
        const arm = items.get(rn).arm, time = use => ptpMove(arm, from, to, { use }).T; let use = SPEED_USE;
        if (time(use) < dur - .006) { let lo = .005, hi = use; for (let k = 0; k < 40; k++) { const c = (lo + hi) / 2; if (time(c) > dur + 1e-9) lo = c; else hi = c; } use = Math.max(.005, Math.ceil(hi * 1000) / 1000); }
        id = emit(rn, { kind: 'ptp', to: { joints }, use, ...text, after, seg: o.seg });
      }
    }
    lastArm[rn] = id; T.last = id;
  }
  // ---------------------------------------------------------------- 時間軸
  const tl = createTimeline();
  const tr = { R1: tl.track('R1', { ...R.R1.home, tool: kind === 'body' ? 'cover' : 'body', open: 1 }), R2: tl.track('R2', { ...R.R2.home, tool: kind === 'body' ? 'cover' : 'body', open: 1 }) };
  // 關節速度上限（2026-12-01 動作合理性檢查，tools/motion-check.mjs）：每一步的時間至少要讓每軸峰值速度 ≤ 型錄最高速度的 SPEED_USE。
  //   五次 S 曲線的峰值速度是平均的 1.875 倍，線性是 1 倍（直線送進／退開與等速飛拍）。排程寫的時間比這個短時自動拉長。
  //   加速度也要限制（只限速度時短距離移動的加速度會大到扭矩超標，core 的 dynamics 檢查會抓到）：
  //   五次 S 曲線的峰值加速度是 5.77 × 距離 ÷ 時間²；上限取「ACC_TIME 秒內加速到型錄最高速度」（型錄沒有加速度，示意值）。
  // 2026-12-02 合理性審查（使用者要求查死區、碰撞）：
  //   J6_HOSE：J6 的使用範圍。夾爪氣管與快換訊號線走手臂外部（VS-068 內藏配管只到前臂），原本飛拍後 J6 在 −308°～+238° 之間擺動
  //     （累積約 1.5 圈），管線會纏繞；限制在 ±240°（搭配 J6 迴轉管線導引，見設計文件），飛拍開始角用 30° 的倍數調整（12 停取像等價）
  //   J5_HARD：拍攝姿態的 J5 離限位（±120°）至少 8°（原本 P4-2 只剩 2.6°、P3-1 只剩 4.1°，現場教點偏一點就會撞限位）
  const J6_HOSE = [-240, 240], J5_HARD = 8;
  const SPEED_USE = .7, ACC_TIME = .25, VMAX = Object.fromEntries(J.map(n => [n, VS068_DYNAMICS.rating.speed[n] / D2R * SPEED_USE]));
  const AMAX = Object.fromEntries(J.map(n => [n, VS068_DYNAMICS.rating.speed[n] / D2R / ACC_TIME]));
  for (const rn of ['R1', 'R2']) {
    const T = tr[rn], add = T.add.bind(T);
    T.add = (dur, values = {}, o = {}) => {
      const from = { ...T.state };
      if (o.trap) emitArm(rn, dur, from, values, o);
      if (o.chain) { const { chain, ...rest } = o; return add(dur, values, rest); }      // 直線串接（chain）已自己算好時間
      const lin = (o.ease ?? smooth) === linear, k = lin ? 1 : 1.875;
      let need = 0; for (const n of J) if (typeof values[n] === 'number') {
        const d = Math.abs(values[n] - T.state[n]);
        need = Math.max(need, d * k / VMAX[n], lin ? 0 : Math.sqrt(5.774 * d / AMAX[n]));
      }
      const T1 = Math.max(dur, Math.ceil(need * 100) / 100); emitArm(rn, T1, from, values, o);
      return add(T1, values, o);
    };
  }
  // 直線串接（chain）：沿直線取 LINE_PTS 個 IK 子點，整段從靜止加速再減速到靜止
  //   （原本三段都 linear，起停時速度瞬間跳變，大慣量的 J1 會出現扭矩尖峰；core 的 dynamics 檢查會抓到）。
  // 梯形速度的 ease：加速段佔距離的比例 r（時間比例 f = 2r／(1 + 2r)）
  const trapEase = r => { const f = 2 * r / (1 + 2 * r), v = 1 / (1 - f); return t => t < f ? .5 * v * t * t / f : t > 1 - f ? 1 - .5 * v * (1 - t) ** 2 / f : v * (t - f / 2); };
  //   做法：整段共用一條五次 S 曲線的時間縮放 σ(t)，各子段依關節空間長度（各軸位移 ÷ 速度上限的最大值）分配 σ，
  //   所以接點兩側的速度大小連續（方向的折角靠子點取密一點變小）。總時間取滿足速度（1.875 × 總長）與加速度上限的最小值。
  const trapOf = (dist, ramp, dur) => { const r = ramp / dist, f = 2 * r / (1 + 2 * r), speed = dist / dur / (1 - f); return { speed, accel: speed / (f * dur) }; };
  const smoothInv = y => { let a = 0, b = 1; for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (smooth(m) < y) a = m; else b = m; } return (a + b) / 2; };
  function chain(rn, pts, dur, o = {}, txt = o) {
    const T = tr[rn], segs = []; let prev = T.state, total = 0; emitArm(rn, dur, { ...T.state }, pts.at(-1), { ...o, line: dur }); const travel = Object.fromEntries(J.map(n => [n, 0]));
    for (const q of pts) {
      let w = 0; for (const n of J) if (typeof q[n] === 'number') { const d = Math.abs(q[n] - prev[n]); w = Math.max(w, d / VMAX[n]); travel[n] += d; }
      segs.push({ q, w }); total += w; prev = { ...prev, ...q };
    }
    let Tt = Math.max(dur, 1.875 * total); for (const n of J) Tt = Math.max(Tt, Math.sqrt(5.774 * travel[n] / AMAX[n]));
    Tt = Math.ceil(Tt * 1000) / 1000;
    let c0 = 0, t0 = 0;
    segs.forEach(({ q, w }, i) => {
      const c1 = i === segs.length - 1 ? 1 : total > 0 ? c0 + w / total : (i + 1) / segs.length, t1 = i === segs.length - 1 ? 1 : smoothInv(c1);
      const a = c0, b = c1, ta = t0, tb = t1, ease = b - a > 1e-9 ? u => (smooth(ta + u * (tb - ta)) - a) / (b - a) : u => u;
      T.add((tb - ta) * Tt, q, { ...(i === 0 ? o : txt), ease, chain: true });
      c0 = c1; t0 = t1;
    });
  }
  const LINE_PTS = 6;   // 直線移動取的 IK 子點數
  const tIdx = tl.track('index', { th: 0 }), tFlip = tl.track('flip', { x: flipPark, py: FLIP.park, rot: 0, open: 1, grip: 50 });
  const tLane = [0, 1].map(l => tl.track(`lane${l + 1}`, { x: INPUT.load }));
  const tGan = tl.track('gantry', { y1: INPUT.gantryZ[0] + 40, z1: 0, y2: INPUT.gantryZ[1] - 40, z2: 0, f1: 0, f2: 0, rd: 0 });
  const tBelt = { pass: tl.track('pass', { s: 0 }), ng: tl.track('ng', { s: 0 }) };
  // 拍攝中的姿態：兩支手臂可能同時拍，各自一條
  const tShot = { R1: tl.track('shot3', { seg: '' }), R2: tl.track('shot4', { seg: '' }) };
  const tPart = parts.map((p, k) => tl.track(`part${k + 1}`, { ref: 'hidden', s0: 0 }));
  const setRef = (k, at, ref, extra = {}) => tPart[k].add(0, { ref, ...extra }, { at });

  // ---------------------------------------------------------------- 手臂路徑工具
  const H = name => R[name];
  // 由目前姿態（tr.state）解到 (tcp, pos, quat)
  // J6 換到管線範圍（J6_HOSE）內的 ±360° 等價角（同一個工具姿態；超出時在這一段移動中反轉回來）
  //   2026-12-23：離範圍邊緣不到 J6_EDGE 就換另一側。端蓋模式的收回點剛好落在 −240.000°，原本選哪一側取決於浮點尾數，選到邊緣時下一段直線要多轉一圈
  const J6_EDGE = .5, wrapJ6 = q => { let j = q.j6; while (j > J6_HOSE[1] - J6_EDGE) j -= 360; while (j < J6_HOSE[0] + J6_EDGE) j += 360; return j === q.j6 ? q : { ...q, j6: j }; };
  const solveFrom = (rn, tcp, pos, quat, label, seed) => { const rb = H(rn); return wrapJ6(rb.near(rb.solve(tcp, pos, quat, seed ?? tr[rn].state, label), seed ?? tr[rn].state)); };
  const up = (p, h) => p.clone().add(new THREE.Vector3(0, h, 0));
  // 長距離移動：起點抬高 → 終點上方 → 終點（30%／40%／30%），避免插值時往下掃到相機與光源
  // 抬高點不超過 CEIL（手臂可達高度；起點本來就更高時維持原高度）
  const CEIL = TABLE + 400;
  const lift = (p, hi) => { const q = p.clone(); q.y = Math.max(p.y, Math.min(p.y + hi, CEIL)); return q; };
  function transit(rn, tcp, from, to, quat, dur, o = {}, hi = HI) {
    const a = solveFrom(rn, tcp, lift(from, hi), quat.from, `${o.action} 抬高`);
    const b = solveFrom(rn, tcp, lift(to, hi), quat.to, `${o.action} 終點上方`, a);
    const c = solveFrom(rn, tcp, to, quat.to, `${o.action} 終點`, b);
    const T = tr[rn], { at, ...txt } = o;
    // 三段都用 S 曲線（經過點停一下）：抬高與平移的各軸位移比例不同，用 linear 串接時接點的速度會跳變
    const { after, ...rest } = txt; T.add(dur * .3, a, o); T.add(dur * .4, b, rest); T.add(dur * .3, c, rest);
    return c;
  }
  const move = (rn, tcp, pos, quat, dur, o = {}) => { const p = solveFrom(rn, tcp, pos, quat, o.action || 'move'); tr[rn].add(dur, p, o); return p; };
  // 直線上下（沿鉛直）：取 3 點解 IK，線性插值
  function vline(rn, tcp, from, to, quat, dur, o = {}) {
    const { at, ...txt } = o;
    const pts = []; let seed;
    for (let i = 1; i <= LINE_PTS; i++) { seed = solveFrom(rn, tcp, from.clone().lerp(to, i / LINE_PTS), quat, o.action || 'line', seed); pts.push(seed); }
    chain(rn, pts, dur, o, txt);
  }
  // 任意方向的直線（工具姿態球面內插）：取 n 個 IK 子點，整段一條 S 曲線。關節內插會讓工具掃出直線外（2026-12-02 審查：
  //   Robot-1 去 L 工位時夾爪離翻轉站轉子只剩 3.7 mm），所以靠近固定設備的轉站改走直線。J6 整段一起換到管線範圍內
  function cline(rn, tcp, from, to, qFrom, qTo, dur, o = {}, n = 12) {
    const { at, ...txt } = o, rb = H(rn), pts = []; let seed = tr[rn].state;
    for (let i = 1; i <= n; i++) { seed = rb.near(rb.solve(tcp, from.clone().lerp(to, i / n), qFrom.clone().slerp(qTo, i / n), seed, o.action || 'line'), seed); pts.push(seed); }
    const hi = Math.max(...pts.map(q => q.j6)), lo = Math.min(...pts.map(q => q.j6)), sh = hi > J6_HOSE[1] ? -360 : lo < J6_HOSE[0] ? 360 : 0;
    chain(rn, sh ? pts.map(q => ({ ...q, j6: q.j6 + sh })) : pts, dur, o, txt);
  }
  // 目前手臂 TCP 的世界位置與工具 yaw（工具 +X 的水平方向）
  const tcpNow = (rn, tcp) => { const W = markerWorld(H(rn), tcp, tr[rn].state); return { pos: new THREE.Vector3().setFromMatrixPosition(W), W }; };
  //   工具 +X 幾乎鉛直時（端蓋側向送檢）水平方位沒有意義（只剩浮點雜訊），改用工具前進方向（+Z）的方位
  const yawOf = W => { const x = new THREE.Vector3().setFromMatrixColumn(W, 0); if (Math.hypot(x.x, x.z) < 1e-3) x.setFromMatrixColumn(W, 2); return Math.atan2(x.x, x.z) / D2R; };
  const nearYaw = (cur, base, step) => { let best = base, d = 1e9; for (let k = -24; k <= 24; k++) { const v = base + k * step, e = Math.abs(v - cur); if (e < d) { d = e; best = v; } } return best; };

  // ---------------------------------------------------------------- 換線：手臂把目前的爪放回爪座、取另一支（兩支手臂同時）
  const slotZ = (rn, k) => DOCK[rn].z[k === kind ? 0 : 1];        // 這次要用的爪在後格、放回的爪掛前格
  const dockRoot = (rn, k) => new THREE.Vector3(DOCK[rn].x, DOCK[rn].y - 10, slotZ(rn, k));
  const DQ = downQuat(90);
  for (const rn of ['R1', 'R2']) {
    const other = kind === 'body' ? 'cover' : 'body', o = { station: 0 };
    const a = dockRoot(rn, other), b = dockRoot(rn, kind);
    // 爪座上方 DH 進出（手上的爪底端高過另一格掛著的爪）
    const DH = 300;
    const p0 = solveFrom(rn, 'qc', up(a, DH), DQ, '到爪座上方');
    tr[rn].add(1, p0, { at: .2, action: `${rn} 到換爪區（放回${other === 'body' ? '本體' : '端蓋'}爪）`, ...o });
    vline(rn, 'qc', up(a, DH), a, DQ, .5, { action: `${rn} 下降，爪放上爪座`, ...o });
    tr[rn].add(.3, { tool: 'none' }, { action: `${rn} 快換鬆開`, ...o, carry: { item: toolItem(rn, other), by: `DOCK${rn[1]}.park` } });
    vline(rn, 'qc', a, up(a, DH), DQ, .4, { action: `${rn} 上升`, ...o });
    tr[rn].add(.6, solveFrom(rn, 'qc', up(b, DH), DQ, '到另一格上方'), { action: `${rn} 移到${kind === 'body' ? '本體' : '端蓋'}爪上方`, ...o });
    vline(rn, 'qc', up(b, DH), b, DQ, .4, { action: `${rn} 下降對接`, ...o });
    tr[rn].add(.3, { tool: kind }, { action: `${rn} 快換鎖定`, ...o, carry: { item: toolItem(rn, kind), by: `QC${rn[1]}.tool` } });
    vline(rn, 'qc', b, up(b, DH), DQ, .4, { action: `${rn} 取爪上升`, ...o });
  }

  // ---------------------------------------------------------------- 雙入料：第 k 顆在 k%2 線，上料 → CCD1 → CCD2 → 取件位
  const laneReady = [0, 0], carrierPick = [], atPick = [], seen = [], rotId = [], placedId = [], turnedId = [], pickedId = [];   // 後面幾個是步驟 id：要等的那一步
  const IN = { toCcd1: 1.0, shoot: .3, toCcd2: .5, toPick: .8, back: 1.2 };
  function feed(k) {
    const l = k % 2, T = tLane[l], t0 = Math.max(laneReady[l], T.t, l ? 1.2 : 0) + (k >= 2 ? .3 : 0);
    const X = `X${l + 1}`, part = `第 ${k + 1} 顆`, in_ = { station: 1 };
    if (k) emit(X, { kind: 'process', dur: k >= 2 ? .3 : 1.2, basis: k >= 2 ? '人工上料（示意）' : '兩線錯開上料（示意）', label: `${X} 上料（${part}）`, ...in_, ...(k >= 2 ? { carry: { item: `P${k + 1}`, by: `${X}.nest` } } : {}) });
    const gy = INPUT.gantryZ, y0 = [gy[0] + 40, gy[1] - 40], ccd = (i, before) => {      // 龍門橫移、下降、拍、上升、退回；載具到位才拍
      axis('GAN', `y${i}`, y0[i - 1], INPUT.lanes[l], .3, { after: [before] }); axis('GAN', `z${i}`, 0, 40, .1);
    }, shot = (i, arrive, label, seg) => { emit('GAN', { kind: 'process', dur: .1, basis: '曝光與傳輸（示意）', label, after: [arrive], seg, ...in_ }); const up = axis('GAN', `z${i}`, 40, 0, .2); axis('GAN', `y${i}`, INPUT.lanes[l], y0[i - 1], .3); return up; };
    const loadT = flatPose('O', 0, 0, 0, IN_YAW[k]);
    parts[k].mats.push(loadT); setRef(k, t0, `carrier:${l}:${parts[k].mats.length - 1}`);
    T.add(IN.toCcd1, { x: INPUT.ccd1 }, { at: t0, action: `入料 X${l + 1}：第 ${k + 1} 顆送到 CCD1`, station: 1 });
    const s1 = T.t, loaded = steps.findLast(s => s.actor === X)?.id;
    const a1 = axis(X, 'x', INPUT.load, INPUT.ccd1, IN.toCcd1, { label: `入料 ${X}：${part}送到 CCD1`, ...in_ }); ccd(1, loaded);
    const u1 = shot(1, a1, kind === 'body' ? `CCD1：判角＋讀 QR（${part}）` : `CCD1：端蓋正面外觀（${part}）`, 'ccd1');
    const a2 = axis(X, 'x', INPUT.ccd1, INPUT.ccd2, IN.toCcd2, { label: `${X} 送到 CCD2`, after: [u1], ...in_ }); ccd(2, u1);
    const u2 = shot(2, a2, kind === 'body' ? `CCD2：本體模式不用（${part}通過）` : `CCD2：7 個螺絲孔外徑＋前四牙；讀碼器讀 QR（${part}）`, kind === 'body' ? 'pass' : 'ccd2');
    atPick[k] = axis(X, 'x', INPUT.ccd2, INPUT.pick, IN.toPick, { label: `${X} 送到取件位`, after: [u2], ...in_ }); seen[k] = u2;
    // 龍門先橫移到該線、再下降（邊移邊降時 CCD 的環形光會擦到機架側板）
    tGan.add(.3, { y1: INPUT.lanes[l] }, { at: s1 - .4 }); tGan.add(.1, { z1: 1 });
    tGan.add(.1, { f1: 1 }, { action: kind === 'body' ? `CCD1：判角＋讀 QR（第 ${k + 1} 顆）` : `CCD1：端蓋正面外觀（第 ${k + 1} 顆）`, station: 1 });
    tGan.add(.2, { f1: 0, z1: 0 }); tGan.add(.3, { y1: INPUT.gantryZ[0] + 40 });
    T.add(IN.shoot, {}, { at: s1 }); T.add(IN.toCcd2, { x: INPUT.ccd2 }, { action: `X${l + 1} 送到 CCD2`, station: 1 });
    const s2 = T.t;
    tGan.add(.3, { y2: INPUT.lanes[l] }, { at: s2 - .4 }); tGan.add(.1, { z2: 1 });
    tGan.add(.1, { f2: kind === 'body' ? 0 : 1, rd: kind === 'body' ? 0 : 1 }, { action: kind === 'body' ? `CCD2：本體模式不用（第 ${k + 1} 顆通過）` : `CCD2：7 個螺絲孔外徑＋前四牙；讀碼器讀 QR（第 ${k + 1} 顆）`, station: 1 });
    tGan.add(.2, { f2: 0, rd: 0, z2: 0 }); tGan.add(.3, { y2: INPUT.gantryZ[1] - 40 });
    T.add(IN.shoot, {}, { at: s2 }); T.add(IN.toPick, { x: INPUT.pick }, { action: `X${l + 1} 送到取件位`, station: 1 });
    carrierPick[k] = T.t;      // 取走後才回上料位（r1Cycle 補）
  }

  // ---------------------------------------------------------------- Robot-1：取件 → 站 3 取像 → 放分度台 L
  const SEG1 = SEGMENTS.filter(s => s.st === 3), SEG2 = SEGMENTS.filter(s => s.st === 4);
  // 拍攝段：轉到工件 yaw ≡ s.yaw（mod 30°）、J6 等速轉 390°（加速 30＋12 停 330＋減速 30）；方向依 J6 餘裕決定
  // J6 從 j 開始往某方向轉 360°＋前後各 RAMP_DEG 是否在限位內；試 j、j±360，回傳 { j6, sg } 或 null
  function spinFit(rn, j) {
    const [lo, hi] = J6_HOSE;
    for (const v of [j, j + 360, j - 360]) {
      if (v < lo || v > hi) continue;
      if (v - RAMP_DEG >= lo + 2 && v + 360 + RAMP_DEG <= hi - 2) return { j6: v, sg: 1 };
      if (v + RAMP_DEG <= hi - 2 && v - 360 - RAMP_DEG >= lo + 2) return { j6: v, sg: -1 };
    }
    return null;
  }
  // 本體拍攝姿態（2026-12-01 第二版）：相機固定在台面支撐架、鏡頭朝上；手臂把工件轉到「工件座標的相機」對齊實體相機的位姿（shotPose），
  //   有旋轉的姿態再以 J6（＝工件軸）等速轉一圈飛拍。psi（繞鏡頭軸的轉角）挑手臂解得到、J6 有旋轉餘裕、關節變化最小的那個。
  const MPT = {};                                            // TCP → 工件（夾持時的相對矩陣，站 3 O／站 4 F）
  for (const side of ['O', 'F']) MPT[side] = new THREE.Matrix4().makeRotationFromQuaternion(downQuat(0)).invert().multiply(bodyPose(side, [0, 0, 0], 0));
  const tcpOf = (T, side) => { const M = T.clone().multiply(MPT[side].clone().invert()); return { pos: new THREE.Vector3().setFromMatrixPosition(M), quat: new THREE.Quaternion().setFromRotationMatrix(M) }; };
  const quatOf = W => new THREE.Quaternion().setFromRotationMatrix(W);
  const ikErr = (rn, tcp, p, pos, quat) => {
    const rb = H(rn); rb.setDeg(p); scene.updateMatrixWorld(true);
    const m = rb.markers[tcp], err = m.getWorldPosition(new THREE.Vector3()).distanceTo(pos);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(rb.arm.tool.getWorldQuaternion(new THREE.Quaternion()).dot(quat)))) / D2R;
    return { err, ang };
  };
  const spinFitAny = (rn, j) => { for (const d of [0, 30, -30, 60, -60, 90, -90]) { const f = spinFit(rn, j + d); if (f) return { ...f, d }; } return null; };
  const psiLog = {};
  const BACK = 80;                                           // 姿態之間沿世界 +Y 先退開（相機在下方）
  // 一個候選拍攝姿態：psi（繞鏡頭軸的轉角）＋IK 種子 → { psi, T, pos, quat, p（對焦位）, above（退開點）, back, spin } 或 null
  const flipW = q => ({ ...q, j4: q.j4 > 0 ? q.j4 - 180 : q.j4 + 180, j5: -q.j5, j6: q.j6 > 0 ? q.j6 - 180 : q.j6 + 180 });   // 手腕翻面的等價解
  const flipJ1 = q => ({ ...q, j1: q.j1 > 0 ? q.j1 - 180 : q.j1 + 180 });
  // 拍攝姿態的碰撞過濾（2026-12-01 空間檢查）：手臂（J2 以後）與手上的工具對固定設備（相機支架與光源、翻轉站（待命位置）、機架、分度台…，
  //   取建立時的位置）包圍盒間隙 < POSE_GAP 時用網格距離確認，< POSE_GAP 就不用這個解。只查對焦位（飛拍時 J6 每 30° 一次）與退開點；
  //   姿態之間的移動由統一檢查的 scene 把關
  //   2026-12-02 合理性審查：門檻從 3 mm 提高到 10 mm（舊機尺寸讀自 PDF、支架與光源安裝有公差，3 mm 在現場不可靠；原本 P3-2 工具到
  //   自己手臂只剩 7.5 mm）
  const POSE_GAP = 10, SKIP = /^robot-R[12]$|-tool$|^part-|^body-optics-viz$|^viz-|^floor|^ground/;
  const ancNames = m => { const o = []; for (let x = m; x && x.type !== 'Scene'; x = x.parent) o.push(x.name); return o; };
  let fixedB = null;
  const box = new THREE.Box3(), box2 = new THREE.Box3(), qcM = new THREE.Matrix4().makeTranslation(0, 0, TCP.qc);
  function poseHits(rn, q) {
    if (!fixedB) {
      // 翻轉站先放到本模式的待命位置（滑座偏 flipX、升降在待命高度），固定設備的位置才對
      flip.set({ x: flipPark, py: FLIP.park, rot: 0, open: 1, grip: 50 });
      fixedB = []; scene.updateMatrixWorld(true); scene.traverse(o => { if (o.isMesh && o.geometry && o.geometry.type !== 'PlaneGeometry' && !o.material?.transparent && !o.userData?.fx && !ancNames(o).some(n => SKIP.test(n))) fixedB.push({ b: meshBounds(o), box: new THREE.Box3().setFromObject(o) }); }); }
    const rb = H(rn), tool = rb.tools[kind]; rb.setDeg(q);
    tool.root.matrix.copy(rb.arm.tool.matrixWorld).multiply(qcM); tool.root.updateMatrixWorld(true);
    const mov = []; rb.arm.j.j2.traverse(o => { if (o.isMesh && !o.material?.transparent) mov.push(o); }); tool.root.traverse(o => { if (o.isMesh) mov.push(o); });
    for (const m of mov) {
      box.setFromObject(m).expandByScalar(POSE_GAP); let mb = null;
      for (const f of fixedB) {
        if (!box.intersectsBox(f.box)) continue;
        mb ??= meshBounds(m);
        if (separatingGap(mb, f.b) < POSE_GAP && meshGap(m, f.b.mesh, { fixedB: true }) < POSE_GAP) return true;
      }
    }
    // 自身碰撞：工具對自己手臂的基座、肩、上臂、手肘、前臂
    const links = rb.arm.parts.filter(o => SELF.has(o.name)).map(o => ({ m: o, b: meshBounds(o), box: new THREE.Box3().setFromObject(o) }));
    for (const m of tool.root.children.length ? (() => { const a = []; tool.root.traverse(o => { if (o.isMesh) a.push(o); }); return a; })() : []) {
      box.setFromObject(m).expandByScalar(POSE_GAP); let mb = null;
      for (const f of links) { if (!box.intersectsBox(f.box)) continue; mb ??= meshBounds(m); if (separatingGap(mb, f.b) < POSE_GAP && meshGap(m, f.m) < POSE_GAP) return true; }
    }
    return false;
  }
  const SELF = new Set(['base', 'base-ring', 'shoulder', 'J2', 'upper-arm', 'elbow-cap', 'J3', 'forearm']);
  // 兩個關節姿態之間的關節內插路徑（每 8° 一點）有沒有碰撞；結果依兩端的關節角快取
  const pathCache = new Map();
  function pathHits(rn, a, b) {
    const key = rn + J.map(n => Math.round(a[n])).join(',') + '>' + J.map(n => Math.round(b[n])).join(',');
    if (pathCache.has(key)) return pathCache.get(key);
    const n = Math.max(2, Math.ceil(Math.max(...J.slice(0, 5).map(x => Math.abs(b[x] - a[x]))) / 8));
    let hit = false;
    for (let k = 1; k < n && !hit; k++) hit = poseHits(rn, Object.fromEntries(J.map(x => [x, a[x] + (b[x] - a[x]) * k / n])));
    pathCache.set(key, hit); return hit;
  }
  function tryPose(rn, tcp, s, psi, sd) {
    const spin = segmentTiming(s).spin, T = shotPose(s, psi), { pos, quat } = tcpOf(T, s.side);
    const p0 = H(rn).near(H(rn).solve(tcp, pos, quat, sd, ''), sd), e = ikErr(rn, tcp, p0, pos, quat);
    if (e.err > 1 || e.ang > .5) return null;
    // 對焦位上方（退開點）用同一個分支解，也要解得到；靠近可達上緣的姿態退開距離縮短
    let ab = null, back = 0;
    for (const b of [BACK, 50, 30]) {
      const q = up(pos, b), x = H(rn).near(H(rn).solve(tcp, q, quat, p0, '', true), p0), e2 = ikErr(rn, tcp, x, q, quat);
      // 2026-12-02：退開點的 J5 也要離限位 J5_HARD（B3-1 抬高後，退開 BACK 時 J5 貼限位、短一點的退開就可以）
      if (e2.err <= 1 && e2.ang <= .5 && Math.abs(x.j1 - p0.j1) <= 20 && Math.abs(x.j5) <= H(rn).arm.limits.j5[1] - J5_HARD) { ab = x; back = b; break; }
    }
    if (!ab) return null;
    // 會碰到固定設備的解不要（飛拍時工具跟著 J6 轉一圈，每 30° 查一次）
    //   三爪夾爪是 120° 對稱，飛拍時查 0～110°、每 10°
    if (poseHits(rn, ab) || (spin ? Array.from({ length: 12 }, (_, k) => k * 10) : [0]).some(d => poseHits(rn, { ...p0, j6: p0.j6 + d }))) return null;
    // 候選：IK 解與它的手腕翻面等價解（同一個工具姿態，IK 常只收斂到其中一個）× J6 的 ±360° 等價角
    //   飛拍：J6 從 j 開始往 sg 方向轉 360°＋前後各 RAMP_DEG，兩個方向都試；結束時 J6 在 j + sg × (360 + RAMP_DEG)，規劃時下一段從那裡算
    const lim = H(rn).arm.limits, [lo, hi] = J6_HOSE, out = [];
    for (const [q, a] of [[p0, ab], [flipW(p0), flipW(ab)]]) {
      if (Math.abs(q.j4) > lim.j4[1] || Math.abs(q.j5) > lim.j5[1] - J5_HARD || Math.abs(a.j5) > lim.j5[1] - J5_HARD) continue;   // J5 離限位至少 J5_HARD
      // J6 等價角：±360° 的倍數；飛拍再加 30° 的倍數（12 停取像等價，三爪夾爪的遮擋在上面已查過 0～110°）
      for (const k of spin ? [0, -360, 360, -720, 720].flatMap(v => Array.from({ length: 12 }, (_, i) => v + (i - 6) * 30)) : [0, -360, 360, -720, 720]) {
        // J5 餘裕：對焦位與退開點離 J5 限位不到 J5_MARGIN 時加罰（每度 0.3 s），有其他解就不用貼限位的姿態
        const pen = [q.j5, a.j5].reduce((m, v) => m + Math.max(0, J5_MARGIN - (lim.j5[1] - Math.abs(v))) * .3, 0);
        const j = q.j6 + k, mk = sg => ({ psi, T, pos, quat, p: { ...q, j6: j }, above: { ...a, j6: a.j6 + j - q.j6 }, back, spin, sg, pen });
        if (!spin) { if (j >= lo && j <= hi) out.push(mk(0)); continue; }
        for (const sg of [1, -1]) { const x = j - sg * RAMP_DEG, y = j + sg * (360 + RAMP_DEG); if (Math.min(x, y) >= lo + 2 && Math.max(x, y) <= hi - 2) out.push(mk(sg)); }
      }
    }
    return out.length ? out : null;
  }
  const endOf = c => c.spin ? { ...c.p, j6: c.p.j6 + c.sg * (360 + RAMP_DEG) } : c.p;
  // 兩個關節姿態之間的移動時間（最慢那一軸，秒）；不轉一圈的姿態 J6 取最近的等價角。|J4| > 90°（手腕翻面）加重罰：
  //   收回時要大幅翻腕，容易掃到翻轉站
  const j6Near = (v, ref) => { const [lo, hi] = J6_HOSE; let best = v; for (const k of [-720, -360, 360, 720]) { const w = v + k; if (w >= lo && w <= hi && Math.abs(w - ref) < Math.abs(best - ref)) best = w; } return best; };
  const J5_MARGIN = 15;
  // 移動時間（同排程的速度與加速度上限，五次 S 曲線）
  const jt = (n, d) => Math.max(1.875 * d / VMAX[n], Math.sqrt(5.774 * d / AMAX[n]));
  const moveTime = (a, c) => (c.pen ?? 0) + Math.max(...J.map(n => jt(n, Math.abs((n === 'j6' && c.home ? j6Near(c.p.j6, a.j6) : c.p[n]) - a[n])))) + (Math.abs(c.p.j4) > 90 ? 10 : 0);
  // 整站規劃（2026-12-01 動作合理性）：每個姿態先列出所有解得到的候選（psi × 種子分支），再用動態規劃挑整段移動時間最短的組合
  //   （起點＝取件後的姿態，終點＝回到待命姿態），避免逐段貪婪挑選時 J1 大擺。候選與起點無關，每站只算一次。
  const candCache = {}, planFail = new Set();
  function stationCandidates(rn, tcp, segs, start) {
    const key = `${rn}:${segs.map(s => s.id).join(',')}`;
    if (candCache[key]) return candCache[key];
    const base = [start, H(rn).home].flatMap(q => [q, flipJ1(q), flipW(q), flipW(flipJ1(q))]);
    let seeds = base;
    const out = segs.map(s => {
      const list = [];
      for (const psi of s.psi != null ? [s.psi] : Array.from({ length: 24 }, (_, i) => i * 15)) for (const sd of seeds) {
        for (const c of tryPose(rn, tcp, s, psi, sd) ?? []) if (!list.some(x => x.sg === c.sg && J.every(n => Math.abs(x.p[n] - c.p[n]) < 2))) list.push(c);
      }
      // 下一段的種子：這一段的候選依前四軸去重（差 10° 內算同一個分支）
      const uniq = []; for (const c of list) if (!uniq.some(q => ['j1', 'j2', 'j3', 'j4'].every(n => Math.abs(q[n] - c.p[n]) < 10))) uniq.push(c.p);
      seeds = [...base, ...uniq];
      return list;
    });
    return (candCache[key] = out);
  }
  function planStation(rn, tcp, segs, start) {
    const C = stationCandidates(rn, tcp, segs, start), home = H(rn).home;
    if (C.some(l => !l.length)) { segs.forEach((s, i) => { if (!C[i].length) planFail.add(s.id); }); return segs.map(s => { const T = shotPose(s, s.psi ?? 0); return { psi: s.psi ?? 0, T, ...tcpOf(T, s.side), p: null }; }); }
    // 動態規劃：cost[i][c]＝到第 i 段候選 c 的最短時間，from 記上一段的候選。選出的路線再查姿態之間的關節內插路徑
    //   （上一段的退開點 → 這一段的退開點），會碰撞的那一步標成不可走後重新規劃
    const blocked = new Set(), leg = c => ({ ...c.above, j6: endOf(c).j6 });
    for (let iter = 0; iter < 60; iter++) {
      let cost = C[0].map((c, ci) => blocked.has(`0:s:${ci}`) ? Infinity : moveTime(start, c)), from = [];
      for (let i = 1; i < C.length; i++) {
        const prev = C[i - 1], pc = cost;
        from[i] = []; cost = C[i].map((c, ci) => { let best = Infinity; prev.forEach((a, ai) => { if (blocked.has(`${i}:${ai}:${ci}`)) return; const v = pc[ai] + moveTime(endOf(a), c); if (v < best) { best = v; from[i][ci] = ai; } }); return best; });
      }
      const last = C.at(-1); let ci = -1, best = Infinity;
      last.forEach((c, i) => { const v = cost[i] + moveTime(endOf(c), { p: home, home: true }); if (v < best) { best = v; ci = i; } });
      if (ci < 0) break;
      const pick = [], idx = [];
      for (let i = C.length - 1; i >= 0; i--) { pick[i] = C[i][ci]; idx[i] = ci; ci = from[i]?.[ci]; }
      let bad = null;
      for (let i = 0; i < pick.length && !bad; i++) {
        const a = i ? leg(pick[i - 1]) : start;
        if (pathHits(rn, a, pick[i].above)) bad = `${i}:${i ? idx[i - 1] : 's'}:${idx[i]}`;
      }
      if (bad) { blocked.add(bad); continue; }
      pick.forEach((c, i) => (psiLog[segs[i].id] ??= new Set()).add(c.psi));
      return pick;
    }
    segs.forEach(s => planFail.add(s.id));
    return segs.map(s => { const T = shotPose(s, s.psi ?? 0); return { psi: s.psi ?? 0, T, ...tcpOf(T, s.side), p: null }; });
  }
  function shootSegment(rn, tcp, s, k, o, prevRig, plan) {
    const T = tr[rn], cur = tcpNow(rn, tcp), P = plan, tm = segmentTiming(s);
    const qFrom = quatOf(cur.W), same = prevRig === s.rig;
    const act = { action: `${rn} 工件轉到 ${s.id} 姿態（${RIGS[s.rig].name.split('（')[0]}）`, sub: `第 ${k + 1} 顆`, ...o };
    if (P.p) {
      // 用挑好的同一分支：關節空間到對焦位上方，再沿世界 −Y 送進（直線 3 點，種子取挑好的解，不換分支）
      // 直接關節移動到退開點：這段路徑在整站規劃時已查過碰撞（planStation 的 pathHits），不另外抬高
      T.add(.5, P.above, act);
      const pts = []; let st = T.state;
      // 飛拍的開始角可能偏了 30° 的倍數（tryPose，工件繞自身軸轉、取像等價）：IK 解的是未偏移的工具姿態，中間點的 J6 加回同一個偏移
      const off = P.p.j6 - H(rn).near(H(rn).solve(tcp, P.pos, P.quat, P.p, '', true), P.p).j6;
      for (let i = 1; i <= LINE_PTS; i++) {
        const q = up(P.pos, P.back * (1 - i / LINE_PTS));
        if (i === LINE_PTS) st = P.p;
        else { const raw = H(rn).near(H(rn).solve(tcp, q, P.quat, { ...st, j6: st.j6 - off }, `${s.id} 送進`, true), { ...st, j6: st.j6 - off }); st = { ...raw, j6: raw.j6 + off }; }
        pts.push(st);
      }
      chain(rn, pts, .2, { action: `${rn} 送進對焦位`, ...o });
    } else {
      transit(rn, tcp, cur.pos, up(P.pos, BACK), { from: qFrom, to: P.quat }, same ? .5 : .7, act, same ? 0 : 40);
      vline(rn, tcp, up(P.pos, BACK), P.pos, P.quat, .2, { action: `${rn} 送進對焦位`, ...o });
    }
    const st = T.t;
    if (tm.spin) {
      // 到位後 J6 換到有旋轉餘裕的等價角：差 360° 的話在最後一段多轉一圈，否則原地再轉 30° 的倍數（12 面週期，取像等價）
      let fit = P.sg ? { j6: T.state.j6, sg: P.sg } : spinFit(rn, T.state.j6);
      if (!fit) for (const d of [30, -30, 60, -60, 90, -90]) { const f = spinFit(rn, T.state.j6 + d); if (f) { T.add(.15, { j6: T.state.j6 + d }, { action: `${rn} J6 對位`, ...o, seg: s.id }); fit = f; break; } }
      if (fit && fit.j6 !== T.state.j6) throw new Error(`${s.id}：飛拍的起始角要在整站規劃時就決定`);
      const base = T.state, sg = fit ? fit.sg : 1, pre = { ...base, j6: base.j6 - sg * RAMP_DEG }, end = { ...pre, j6: pre.j6 + sg * (360 + 2 * RAMP_DEG) };
      if (tm.tStatic) T.add(tm.tStatic, {}, { action: `靜態取像 ${tm.statics} 張（每張換亮度）`, ...o, seg: s.id, basis: `${tm.statics} 張：曝光、換亮度與傳輸（相機幀率 23 fps）` });
      T.add(.15, pre, { action: `${rn} J6 預轉`, ...o, seg: s.id });
      // 梯形速度：前後各 RAMP_DEG 加減速（等加速度），中間等速；原本 linear 從靜止直接到全速，J6 加速度無限大
      T.add(tm.total - tm.tStatic, end, { action: `飛拍 ${s.name}`, sub: `J6 ${s.speed}°/s、12 停${tm.perPos > 1 ? `、每停 ${tm.perPos} 張` : ''}`, ease: trapEase(RAMP_DEG / (360 + 2 * RAMP_DEG)), chain: true, ...o, seg: s.id, trap: trapOf(360 + 2 * RAMP_DEG, RAMP_DEG, tm.total - tm.tStatic) });
    } else T.add(Math.max(tm.tStatic, .15), {}, { action: `靜態取像 ${s.name}`, sub: `${tm.statics} 張（亮場＋提亮暗場）`, ...o, seg: s.id, basis: `${tm.statics} 張：曝光、換亮度與傳輸（相機幀率 23 fps）` });
    tShot[rn].add(0, { seg: s.id }, { at: st }); tShot[rn].add(0, { seg: '' }, { at: T.t });
    if (P.p) {
      // 退開：沿世界 +Y 直線，只從目前分支解（飛拍後 J6 已轉一圈，工具姿態取目前的）
      const q0 = quatOf(tcpNow(rn, tcp).W);
      const pts = []; let st = T.state;
      for (let i = 1; i <= LINE_PTS; i++) { st = { ...H(rn).near(H(rn).solve(tcp, up(P.pos, P.back * i / LINE_PTS), q0, st, `${s.id} 退開`, true), st), j6: T.state.j6 }; pts.push(st); }
      chain(rn, pts, .2, { action: `${rn} 退開`, ...o });   // J6 不動（工件繞自身軸的小轉角不影響退開路徑，也不會在限位邊緣繞回）
    } else vline(rn, tcp, P.pos, up(P.pos, BACK), quatOf(tcpNow(rn, tcp).W), .2, { action: `${rn} 退開`, ...o });
  }
  function shootStation(rn, tcp, segs, k, o) { const plan = planStation(rn, tcp, segs, tr[rn].state); let prev = null; segs.forEach((s, i) => { shootSegment(rn, tcp, s, k, o, prev, plan[i]); prev = s.rig; }); }

  function shootCover(rn, M, k, o) {
    // 既有端蓋檢測模組：端蓋正對相機（正面＋左右傾 10°），示意
    const cur = tcpNow(rn, 'cover'), dirIn = new THREE.Vector3(...M.dir).negate(), P = new THREE.Vector3(...M.present);
    const qs = [0, 10, -10].map(a => sideQuat(dirIn.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a * D2R).toArray()));
    const back = P.clone().add(new THREE.Vector3(0, 0, 150));       // 從前方橫移進出（沿工具軸退的話法蘭會折到基座旁）
    transit(rn, 'cover', cur.pos, back, { from: downQuat(yawOf(cur.W)), to: qs[0] }, .8, { action: `${rn} 端蓋送到既有檢測模組`, sub: `第 ${k + 1} 顆`, ...o }, 30);
    vline(rn, 'cover', back, P, qs[0], .3, { action: `${rn} 直線送進`, ...o });
    const st = tr[rn].t;
    for (const [i, q] of qs.entries()) { if (i) move(rn, 'cover', P, q, .35, { action: `${rn} 傾 ${i === 1 ? '+' : '−'}10° 再拍`, ...o, seg: rn === 'R1' ? 'M1' : 'M2' }); tr[rn].add(.3, {}, { action: '取像（既有偏光環形光）', ...o, seg: rn === 'R1' ? 'M1' : 'M2', basis: '曝光與傳輸（既有設備，示意）' }); }
    tShot[rn].add(0, { seg: rn === 'R1' ? 'M1' : 'M2' }, { at: st }); tShot[rn].add(0, { seg: '' }, { at: tr[rn].t });
    vline(rn, 'cover', P, back, qs[0], .3, { action: `${rn} 退出`, ...o });
  }

  const rotEnd = [], r1Placed = [], flipDone = [], r2Picked = [];
  let ngAt = null;
  const NEST_L = INDEX_POS.L, NEST_R = INDEX_POS.R, NEST_B = INDEX_POS.B;
  const thOf = c => -90 * c;                 // 第 c 次轉位後的轉角
  // 第 k 顆在 L 放下時的轉角＝thOf(k)（之前已轉 k 次）；轉到 B＝thOf(k+1)；轉到 R＝thOf(k+2)
  function r1Cycle(k) {
    const rn = 'R1', T = tr[rn], l = k % 2, o = { station: 2 };
    // 取件
    const carW = carrierWorld(l, INPUT.pick), partW = carW.clone().multiply(parts[k].mats[0]);
    const gc = gripCenter(partW), yaw = yawOf(partW), q = kind === 'body' ? downQuat(yaw) : downQuat(yaw + 90);
    const cur = tcpNow(rn, tcp1);
    transit(rn, tcp1, cur.pos, up(gc, 120), { from: downQuat(yawOf(cur.W)), to: q }, .9, { at: Math.max(T.t, carrierPick[k] - .6), after: [seen[k]], action: `Robot-1 到 X${l + 1} 取件位上方（J6 預轉對準來料角度）`, sub: `第 ${k + 1} 顆`, ...o }, 0);
    T.hold(carrierPick[k]);
    vline(rn, tcp1, up(gc, 120), gc, q, UPDN, { at: carrierPick[k], after: [atPick[k]], action: 'Robot-1 下降取件', ...o });
    T.add(GRIP, { open: 0 }, { action: kind === 'body' ? '三爪夾爪閉合（從法蘭側夾 Ø100 帶）' : '平行夾爪閉合（夾端蓋短邊）', ...o, carry: { item: `P${k + 1}`, by: `${toolItem(rn, kind)}.tcp` } });
    const gW = markerWorld(R.R1, tcp1, T.state); parts[k].mats.push(rel(gW, partW)); setRef(k, T.t, `R1:${parts[k].mats.length - 1}`);
    vline(rn, tcp1, gc, up(gc, 120), q, UPDN, { action: 'Robot-1 上升', ...o });
    axis(`X${l + 1}`, 'x', INPUT.pick, INPUT.load, IN.back, { label: `X${l + 1} 回上料位`, station: 1, after: [T.last] });
    // 載具回上料位
    tLane[l].add(IN.back, { x: INPUT.load }, { at: T.t, action: `X${l + 1} 回上料位`, station: 1 }); laneReady[l] = tLane[l].t;
    // 取像
    if (kind === 'body') shootStation(rn, tcp1, SEG1, k, o); else shootCover(rn, COVER_MODULE.M1, k, o);
    // 放 L 工位：等前一次轉位完成
    const nest = nestPos(NEST_L, kind, 0), place = up(nest, 0);
    const ly = kind === 'body' ? 90 : 0, cw = tcpNow(rn, tcp1), y1 = nearYaw(yawOf(cw.W), ly, 180);
    const tgt = kind === 'body' ? new THREE.Vector3(nest.x, bandOnFlat('O', nest.y), nest.z) : new THREE.Vector3(nest.x, nest.y + (CV.z1 - CV.z0) / 2, nest.z);
    const qL = downQuat(y1);
    // 先回到基座前方（往分度台方向）再過去，避免關節插值時工具掃過翻轉站立柱
    const b0 = R.R1.mount.position, via = new THREE.Vector3(b0.x, kind === 'body' ? TABLE + 330 : CEIL, b0.z + 300);   // 本體：拍完工件在高處，收回點放低，免得手臂直立時掃到翻轉站橫樑
    move(rn, tcp1, via, downQuat(nearYaw(yawOf(cw.W), y1, 30)), .4, { action: 'Robot-1 收回基座前方', sub: `第 ${k + 1} 顆`, ...o });
    const cv = tcpNow(rn, tcp1);
    cline(rn, tcp1, cv.pos, up(tgt, 80), downQuat(yawOf(cv.W)), qL, .6, { action: 'Robot-1 移到分度台 L 工位上方', sub: `第 ${k + 1} 顆`, ...o });   // 直線（關節內插會掃到翻轉站轉子）
    T.hold(rotEnd[k - 1] ?? 0);
    vline(rn, tcp1, up(tgt, 80), tgt, qL, UPDN, { at: rotEnd[k - 1] ?? 0, after: [rotId[k - 1]], action: 'Robot-1 下降放件', ...o, station: 3 });
    const relW = markerWorld(R.R1, tcp1, T.state).multiply(parts[k].mats.at(-1));
    T.add(GRIP, { open: 1 }, { action: '夾爪張開', ...o, station: 3, carry: { item: `P${k + 1}`, by: `IDX.n${k % 4 + 1}` } });
    parts[k].mats.push(rel(plateWorld(thOf(k)), relW)); setRef(k, T.t - GRIP / 2, `plate:${parts[k].mats.length - 1}`);
    vline(rn, tcp1, tgt, up(tgt, 120), qL, UPDN, { action: 'Robot-1 上升', ...o });
    r1Placed[k] = T.t; placedId[k] = T.last;
    void place;
  }
  // 翻轉站：第 k 顆在 B（轉角 thOf(k+1)）
  function flipCycle(k) {
    const T = tFlip, o = { station: 3 }, th = thOf(k + 1);
    const partW = plateWorld(th).multiply(parts[k].mats.at(-1)), gc = gripCenter(partW);
    const grip = kind === 'body' ? 50 : 52.4;
    const fl = (state, from, to, dur, label, x = {}) => axis('FLIP', state, from, to, dur, { label, ...o, ...x }), P = `P${k + 1}`, nest = `IDX.n${k % 4 + 1}`;
    fl('x', flipPark, flipX, .15, `翻轉站滑台回夾持位（第 ${k + 1} 顆）`, { after: [rotId[k]] }); fl('py', FLIP.park, gc.y, .4, `翻轉站下降夾持（第 ${k + 1} 顆）`);
    fl('open', 1, 0, GRIP, '夾持缸閉合', { carry: { item: P, by: 'FLIP.grip' } }); fl('py', gc.y, FLIP.turn, .35, '上升'); fl('rot', 0, 180, .6, '旋轉缸翻轉 180°');
    T.add(.15, { x: flipX }, { at: Math.max(T.t, rotEnd[k]), action: `翻轉站滑台回夾持位（第 ${k + 1} 顆）`, ...o });
    T.add(.4, { py: gc.y }, { action: `翻轉站下降夾持（第 ${k + 1} 顆）`, ...o });
    T.add(GRIP, { open: 0, grip }, { action: '夾持缸閉合', ...o });
    parts[k].mats.push(rel(flipWorld(gc.y, 0), partW)); setRef(k, T.t, `flip:${parts[k].mats.length - 1}`);
    T.add(.35, { py: FLIP.turn }, { action: '上升', ...o });
    T.add(.6, { rot: 180 }, { action: '旋轉缸翻轉 180°', ...o });
    // 翻面後放回：工件最低點落在治具面
    const afterW = flipWorld(FLIP.turn, 180).multiply(parts[k].mats.at(-1));
    const low = lowestY(afterW), dy = low - INDEX.nestTop;
    fl('py', FLIP.turn, FLIP.turn - dy, .4, '下降放回'); fl('open', 0, 1, GRIP, '夾持缸張開', { carry: { item: P, by: nest } }); turnedId[k] = fl('py', FLIP.turn - dy, FLIP.park, .35, '上升');
    fl('rot', 180, 0, .4, '旋轉缸回位'); fl('x', flipX, flipPark, .15, '滑台退到待命讓位');
    T.add(.4, { py: FLIP.turn - dy }, { action: '下降放回', ...o });
    const relW = flipWorld(FLIP.turn - dy, 180).multiply(parts[k].mats.at(-1));
    T.add(GRIP, { open: 1 }, { action: '夾持缸張開', ...o });
    parts[k].mats.push(rel(plateWorld(th), relW)); setRef(k, T.t - GRIP / 2, `plate:${parts[k].mats.length - 1}`);
    T.add(.35, { py: FLIP.park }, { action: '上升', ...o });
    T.add(.4, { rot: 0 }, { action: '旋轉缸回位', ...o });
    T.add(.15, { x: flipPark }, { action: '滑台退到待命讓位', ...o });
    flipDone[k] = T.t - .55;   // 旋轉缸回位與滑台讓位在待命高度做，分度台可以先轉
  }
  // 工件網格在某姿態的最低點（取幾何外框 8 角＋網格頂點的抽樣）
  const lowestY = W => {
    const pos = parts[0].mesh.geometry.attributes.position, v = new THREE.Vector3(); let m = 1e9;
    for (let i = 0; i < pos.count; i += 7) { v.fromBufferAttribute(pos, i).applyMatrix4(W); m = Math.min(m, v.y); }
    return m;
  };
  // Robot-2：第 k 顆在 R（轉角 thOf(k+2)）取件 → 站 4 取像 → Pass／NG
  function r2Pick(k) {
    const rn = 'R2', T = tr[rn], o = { station: 4 }, th = thOf(k + 2);
    const partW = plateWorld(th).multiply(parts[k].mats.at(-1)), gc = gripCenter(partW);
    const q = kind === 'body' ? downQuat(yawOf(partW)) : downQuat(yawOf(partW) + 90);
    const cur = tcpNow(rn, tcp2);
    transit(rn, tcp2, cur.pos, up(gc, 120), { from: downQuat(yawOf(cur.W)), to: q }, .8, { action: 'Robot-2 到分度台 R 工位上方', sub: `第 ${k + 1} 顆`, ...o }, 0);
    T.hold(rotEnd[k + 1]);
    vline(rn, tcp2, up(gc, 120), gc, q, UPDN, { at: rotEnd[k + 1], after: [rotId[k + 1]], action: 'Robot-2 下降取件', ...o });
    T.add(GRIP, { open: 0 }, { action: kind === 'body' ? '三爪夾爪閉合（從開口側夾 Ø100 帶）' : '平行夾爪閉合', ...o, carry: { item: `P${k + 1}`, by: `${toolItem(rn, kind)}.tcp` } });
    parts[k].mats.push(rel(markerWorld(R.R2, tcp2, T.state), partW)); setRef(k, T.t, `R2:${parts[k].mats.length - 1}`);
    vline(rn, tcp2, gc, up(gc, 140), q, UPDN, { action: 'Robot-2 上升', ...o });
    r2Picked[k] = T.t; pickedId[k] = T.last;
  }
  function r2Finish(k) {
    const rn = 'R2', T = tr[rn], o = { station: 4 };
    if (kind === 'body') {
      const b0 = R.R2.mount.position, y0 = yawOf(tcpNow(rn, tcp2).W);
      for (const [i, v] of [[b0.x, b0.z + 300], [b0.x + 300, b0.z]].entries())
        move(rn, tcp2, new THREE.Vector3(v[0], CEIL, v[1]), downQuat(y0), .35, { action: i ? 'Robot-2 經右側到站 4' : 'Robot-2 收回基座前方', sub: `第 ${k + 1} 顆`, ...o });
    }
    if (kind === 'body') shootStation(rn, tcp2, SEG2, k, o); else shootCover(rn, COVER_MODULE.M2, k, o);
    // 本體：先收回基座前方高處再去皮帶（2026-12-02：B4-1 移到右後方後，直接過去會掃到它的光源架）
    // 端蓋：先保持側向姿態往手臂側與前方各退 60 mm 離開 M2，再轉成朝下往皮帶（2026-12-02：在模組旁翻腕，夾指會掃到 M2 的環形光；
    //   往上退在手臂可達範圍外）
    if (kind !== 'body') { const c0 = tcpNow(rn, tcp2); vline(rn, tcp2, c0.pos, c0.pos.clone().add(new THREE.Vector3(-60, 0, 60)), quatOf(c0.W), .3, { action: 'Robot-2 退離模組', sub: `第 ${k + 1} 顆`, ...o }); }
    if (kind === 'body') { const b0 = R.R2.mount.position; move(rn, tcp2, new THREE.Vector3(b0.x, CEIL, b0.z + 300), downQuat(yawOf(tcpNow(rn, tcp2).W)), .35, { action: 'Robot-2 收回基座前方', sub: `第 ${k + 1} 顆`, ...o }); }
    const ng = k === NG_PART, lane = ng ? 'ng' : 'pass', cw = tcpNow(rn, tcp2);
    const yaw = nearYaw(yawOf(cw.W), 0, kind === 'body' ? 30 : 90), q = downQuat(yaw);
    const flatY = OUT.top;
    const held = markerWorld(R.R2, tcp2, T.state).multiply(parts[k].mats.at(-1));
    const tgt = new THREE.Vector3(OUT.placeX, 0, OUT[lane].z);
    // 放件時夾持中心的高度：工件最低點落在皮帶面
    const gcH = gripCenter(held), lowH = lowestY(held), tgtY = flatY + (gcH.y - lowH);
    tgt.y = tgtY;
    transit(rn, tcp2, cw.pos, up(tgt, 100), { from: downQuat(yawOf(cw.W)), to: q }, .8, { action: `Robot-2 移到 ${ng ? 'NG' : 'Pass'} 皮帶（途中取判定結果）`, sub: `第 ${k + 1} 顆${ng ? '：判 NG' : ''}`, ...o, station: 5 }, 60);
    vline(rn, tcp2, up(tgt, 100), tgt, q, UPDN, { action: 'Robot-2 下降放件', ...o, station: 5 });
    const relW = markerWorld(R.R2, tcp2, T.state).multiply(parts[k].mats.at(-1));
    T.add(GRIP, { open: 1 }, { action: '夾爪張開', ...o, station: 5, carry: { item: `P${k + 1}`, by: `${ng ? 'NG' : 'PASS'}.belt` } });
    const B = tBelt[lane], s0 = B.state.s;
    parts[k].mats.push(rel(beltWorld(lane, s0), relW)); setRef(k, T.t - GRIP / 2, `${lane}:${parts[k].mats.length - 1}`, { s0 });
    vline(rn, tcp2, tgt, up(tgt, 120), q, UPDN, { action: 'Robot-2 上升', ...o, station: 5 });
    axis(ng ? 'NG' : 'PASS', 's', s0, s0 + 420, 1.6, { label: `${ng ? 'NG' : 'Pass'} 皮帶送出（第 ${k + 1} 顆）`, station: 5, after: [T.last] });
    B.add(1.6, { s: s0 + 420 }, { at: T.t, action: `${ng ? 'NG' : 'Pass'} 皮帶送出（第 ${k + 1} 顆）`, station: 5 });
    if (ng) ngAt = T.t;
  }
  // 分度台轉位 c：L 放好（k=c）、B 翻好（k=c−1）、R 取走（k=c−2）都完成才轉
  function rotate(c) {
    const ready = Math.max(r1Placed[c] ?? 0, flipDone[c - 1] ?? 0, r2Picked[c - 2] ?? 0, tIdx.t);
    tIdx.add(ROT, { th: thOf(c + 1) }, { at: ready, action: `分度台轉位 90°（第 ${c + 1} 次）`, station: 3 });
    rotEnd[c] = tIdx.t; rotId[c] = axis('IDX', 'th', thOf(c), thOf(c + 1), ROT, { label: `分度台轉位 90°（第 ${c + 1} 次）`, station: 3, after: [placedId[c], turnedId[c - 1], pickedId[c - 2]] });
  }

  // 排程：每一拍 c 依序排 Robot-1 第 c 顆、翻轉第 c−1 顆、Robot-2 取第 c−2 顆，再轉位
  feed(0); if (N_PARTS > 1) feed(1);
  for (let c = 0; c < N_PARTS + 2; c++) {
    if (c < N_PARTS) { r1Cycle(c); if (c + 2 < N_PARTS) feed(c + 2); }
    if (c - 1 >= 0 && c - 1 < N_PARTS) flipCycle(c - 1);
    if (c - 2 >= 0 && c - 2 < N_PARTS) r2Pick(c - 2);
    if (c < N_PARTS + 1) rotate(c);
    if (c - 2 >= 0 && c - 2 < N_PARTS) r2Finish(c - 2);
  }
  // 收尾：兩支手臂回待命
  for (const rn of ['R1', 'R2']) {
    const b = R[rn].mount.position, cur = tcpNow(rn, 'qc');
    transit(rn, 'qc', cur.pos, new THREE.Vector3(b.x, TABLE + 620, b.z + 250), { from: downQuat(yawOf(cur.W)), to: downQuat(0) }, 1, { at: tr[rn].t, action: `${rn === 'R1' ? 'Robot-1' : 'Robot-2'} 回待命位`, station: rn === 'R1' ? 2 : 4 }, 0);
  }
  for (const lane of ['pass', 'ng']) tBelt[lane].hold(tl.total);

  // 穩態節拍：Robot-1 連續兩顆放件的間隔、轉位間隔取最大
  const ct = (() => { const d = []; for (let c = 2; c < N_PARTS; c++) d.push(rotEnd[c] - rotEnd[c - 1]); return Math.max(...d); })();

  // ---------------------------------------------------------------- 檢查與輸出
  if (planFail.size) throw new Error(`沒有不碰撞的拍攝姿態：${[...planFail].join('、')}`);
  const log = [...R.R1.log, ...R.R2.log], worst = (k, lim) => { const r = log.reduce((m, x) => x[k] > m[k] ? x : m); if (r[k] > lim) throw new Error(`逆解誤差太大：${r.label} ${r[k].toFixed(2)}`); return r[k]; };
  return {
    kind, steps, total: tl.total, ct, timeline: tl, psi: Object.fromEntries(Object.entries(psiLog).map(([k, v]) => [k, [...v]])), ik: { err: worst('err', 1), ang: worst('ang', .5) },
    home: Object.fromEntries(['R1', 'R2'].map(rn => [rn, Object.fromEntries(J.map(n => [n, no(R[rn].home[n])]))])),
    // 這個配方開始時和平常不同的項目：手上裝的是上一批的夾爪、翻轉站停在這種料的待命位置
    start: [
      ...['1', '2'].flatMap(k => { const other = kind === 'body' ? 'C' : 'B', next = kind === 'body' ? 'B' : 'C'; return [
        { item: `T${k}${other}`, attach: { to: `QC${k}.tool`, port: 'qc' } }, { item: `T${k}${next}`, attach: { to: `DOCK${k}.use`, port: 'qc' } }]; }),
      { item: 'FLIP', state: { x: flipPark, grip: kind === 'body' ? 50 : 52.4 } },
    ],
  };
}
