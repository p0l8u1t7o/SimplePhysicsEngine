// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」。
// 舊機（雙手臂＋分度台＋翻轉站）端蓋檢測機，擴充本體 12 面檢測；批次換線，mode：'body'（本體，預設）／'cover'（端蓋，既有流程）。
// 一顆的流程：雙入料（載具送進、CCD1／CCD2 拍）→ Robot-1 取件、站 3 取像 → 放分度台 L 工位 → 轉到 B 翻轉 180° → 轉到 R →
//   Robot-2 取件、站 4 取像 → Pass／NG 出料。動畫開頭兩支手臂先到換爪區換爪（換線）。
// 手臂姿態在建立時用 IK 解一次，動畫只在關節角之間插值；工件夾持／放下時在建立時算一次相對矩陣，之後跟著父物件走。時間都是示意值。
import * as THREE from 'three';
import { floor } from '@core/geom/environment.js';
import { std } from '@core/geom/materials.js';
import { createTimeline, linear } from '@core/anim/track.js';
import { bodyGeometry } from './body.js';
import { decode } from './codec.js';
import { COVER_MESH } from './endcover-mesh.js';
import { BODY_CAMERAS, SEGMENTS, RIGS, segmentTiming, RAMP_DEG } from './body-optics.js';
import { brightnessPlan, strobeSequence } from './brightness.js';
import { BAND_CENTER } from './optics-plan.js';
import { FRAME, TABLE, INPUT, INDEX, INDEX_POS, FLIP, OUT, DOCK, COVER_MODULE, H_PRESENT, bodyPose, bandOnFlat, nestPos } from './layout.js';
import { buildFrame, buildInput, buildIndex, buildFlip, buildDocks, buildOutfeed, buildCoverModules, buildIndicators } from './machine.js';
import { buildRobot, downQuat, sideQuat, TCP, J } from './robots.js';
import { buildBodyOptics, shotPose } from './body-scene.js';

export const STATIONS = ['換線（換爪）', '雙入料＋CCD', '站 3 Robot-1 取像', '分度台＋翻轉', '站 4 Robot-2 取像', 'Pass／NG 出料'];
export const MODES = { body: '本體（擴充）', cover: '端蓋（既有）' };
export const N_PARTS = 4;
export const NG_PART = 2;                                  // 示範：第 3 顆判 NG
const IN_YAW = [37, -112, 154, -58];                       // 來料角度（CCD1 判角後手臂預轉）
const D2R = Math.PI / 180, ROT = .8, GRIP = .2, UPDN = .25, HI = 130;

export function createProject({ scene, mode = 'body' }) {
  const kind = mode === 'cover' ? 'cover' : 'body';
  floor(scene, { size: [5200, 4000], cell: 200 });
  buildFrame(scene);
  const input = buildInput(scene), index = buildIndex(scene), flip = buildFlip(scene);
  buildDocks(scene); const outfeed = buildOutfeed(scene), modules = buildCoverModules(scene), indicators = buildIndicators(scene);
  const optics = buildBodyOptics(scene);
  const R = { R1: buildRobot(scene, 'R1'), R2: buildRobot(scene, 'R2') };
  scene.updateMatrixWorld(true);
  // 待命姿態：快換面在基座正前方 250 mm、台面上 620 mm，工具朝下（離翻轉站與分度台都遠）
  for (const rb of Object.values(R)) {
    const b = rb.mount.position;
    rb.home = rb.solve('qc', new THREE.Vector3(b.x, TABLE + 620, b.z + 250), downQuat(0), null, '待命');
  }

  // ---------------------------------------------------------------- 工件
  const bodyGeo = bodyGeometry(), bodyMat = std(0xc9cfd4, .42, .55);
  const coverGeo = (() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(decode(COVER_MESH.positions), v => v / 100), 3));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(decode(COVER_MESH.index)), 1)); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  })();
  const CV = { cx: (COVER_MESH.min[0] + COVER_MESH.max[0]) / 2, cy: (COVER_MESH.min[1] + COVER_MESH.max[1]) / 2, z0: COVER_MESH.min[2], z1: COVER_MESH.max[2] };
  const coverMat = std(0xb9c0c6, .5, .5);
  const parts = Array.from({ length: N_PARTS }, (_, k) => {
    const m = new THREE.Mesh(kind === 'body' ? bodyGeo : coverGeo, kind === 'body' ? bodyMat : coverMat);
    m.name = `part-${k + 1}`; m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true;
    scene.add(m); return { mesh: m, mats: [] };
  });
  // 工件在平面上的姿態（父物件座標，父物件的 Y 朝上）：本體 O／F、端蓋正面朝上（up）／翻面（down）
  const flatPose = (side, x, y, z, yaw) => {
    if (kind === 'body') return bodyPose(side, [x, bandOnFlat(side, y), z], yaw);
    const up = side === 'O';                       // 端蓋：O＝入料姿態（正面朝上）、F＝翻面後
    const yv = yaw * D2R, X = new THREE.Vector3(Math.sin(yv), 0, Math.cos(yv)), Z = new THREE.Vector3(0, up ? 1 : -1, 0), Y = Z.clone().cross(X);
    const m = new THREE.Matrix4().makeBasis(X, Y, Z), c = new THREE.Vector3(CV.cx, CV.cy, up ? CV.z0 : CV.z1).applyMatrix4(m);
    return m.setPosition(new THREE.Vector3(x, y, z).sub(c));
  };
  // 夾持中心（本體＝夾持帶中心；端蓋＝外框中心）的世界位置
  const gripCenter = T => kind === 'body' ? new THREE.Vector3(0, 0, BAND_CENTER).applyMatrix4(T) : new THREE.Vector3(CV.cx, CV.cy, (CV.z0 + CV.z1) / 2).applyMatrix4(T);

  // ---------------------------------------------------------------- 父物件的世界矩陣（依狀態計算，建立時與 apply 共用）
  const carrierWorld = (lane, x) => new THREE.Matrix4().makeTranslation(x, INPUT.nestTop, INPUT.lanes[lane]);
  const plateWorld = th => new THREE.Matrix4().makeTranslation(INDEX.c[0], 0, INDEX.c[1]).multiply(new THREE.Matrix4().makeRotationY(th * D2R));
  const flipX = kind === 'body' ? INDEX.pitch : -INDEX.pitch;
  const flipWorld = (py, rot) => new THREE.Matrix4().makeTranslation(FLIP.base[0] + flipX, py, flip.pivotZ).multiply(new THREE.Matrix4().makeRotationZ(rot * D2R));
  const beltWorld = (lane, s) => new THREE.Matrix4().makeTranslation(OUT.placeX + s, OUT.top, OUT[lane].z);
  const markerWorld = (rb, tcp, pose) => { rb.setDeg(pose); scene.updateMatrixWorld(true); return rb.markers[tcp].matrixWorld.clone(); };
  // 某時刻父物件的世界矩陣（建立時用）：part.mats 存「相對父物件」的矩陣
  const rel = (parentW, worldT) => parentW.clone().invert().multiply(worldT);

  // ---------------------------------------------------------------- 時間軸
  const tl = createTimeline();
  const tr = { R1: tl.track('R1', { ...R.R1.home, tool: kind === 'body' ? 'cover' : 'body', open: 1 }), R2: tl.track('R2', { ...R.R2.home, tool: kind === 'body' ? 'cover' : 'body', open: 1 }) };
  const tIdx = tl.track('index', { th: 0 }), tFlip = tl.track('flip', { py: FLIP.park, rot: 0, open: 1, grip: 50 });
  const tLane = [0, 1].map(l => tl.track(`lane${l + 1}`, { x: INPUT.load }));
  const tGan = tl.track('gantry', { y1: INPUT.gantryZ[0] + 40, z1: 0, y2: INPUT.gantryZ[1] - 40, z2: 0, f1: 0, f2: 0, rd: 0 });
  const tBelt = { pass: tl.track('pass', { s: 0 }), ng: tl.track('ng', { s: 0 }) };
  const tShot = tl.track('shot', { seg: '' });
  const tPart = parts.map((p, k) => tl.track(`part${k + 1}`, { ref: 'hidden', s0: 0 }));
  const setRef = (k, at, ref, extra = {}) => tPart[k].add(0, { ref, ...extra }, { at });

  // ---------------------------------------------------------------- 手臂路徑工具
  const H = name => R[name];
  // 由目前姿態（tr.state）解到 (tcp, pos, quat)
  const solveFrom = (rn, tcp, pos, quat, label, seed) => { const rb = H(rn); return rb.near(rb.solve(tcp, pos, quat, seed ?? tr[rn].state, label), seed ?? tr[rn].state); };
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
    T.add(dur * .3, a, { ...o, ease: linear }); T.add(dur * .4, b, { ...txt, ease: linear }); T.add(dur * .3, c, txt);
    return c;
  }
  const move = (rn, tcp, pos, quat, dur, o = {}) => { const p = solveFrom(rn, tcp, pos, quat, o.action || 'move'); tr[rn].add(dur, p, o); return p; };
  // 直線上下（沿鉛直）：取 3 點解 IK，線性插值
  function vline(rn, tcp, from, to, quat, dur, o = {}) {
    const T = tr[rn], { at, ...txt } = o;
    for (let i = 1; i <= 3; i++) { const p = from.clone().lerp(to, i / 3); T.add(dur / 3, solveFrom(rn, tcp, p, quat, o.action || 'line'), { ...(i === 1 ? o : txt), ease: linear }); }
  }
  // 目前手臂 TCP 的世界位置與工具 yaw（工具 +X 的水平方向）
  const tcpNow = (rn, tcp) => { const W = markerWorld(H(rn), tcp, tr[rn].state); return { pos: new THREE.Vector3().setFromMatrixPosition(W), W }; };
  const yawOf = W => { const x = new THREE.Vector3().setFromMatrixColumn(W, 0); return Math.atan2(x.x, x.z) / D2R; };
  const nearYaw = (cur, base, step) => { let best = base, d = 1e9; for (let k = -24; k <= 24; k++) { const v = base + k * step, e = Math.abs(v - cur); if (e < d) { d = e; best = v; } } return best; };

  // ---------------------------------------------------------------- 換線：手臂把目前的爪放回爪座、取另一支（兩支手臂同時）
  const slotZ = (rn, k) => DOCK[rn].z[k === kind ? 0 : 1];        // 這次要用的爪在後格、放回的爪掛前格
  const dockRoot = (rn, k) => new THREE.Vector3(DOCK[rn].x, DOCK[rn].y - 10, slotZ(rn, k));
  const DQ = downQuat(90);
  const toolDock = {};          // 換爪時刻（建立時記錄；apply 依手臂 tool 狀態決定工具在哪）
  for (const rn of ['R1', 'R2']) {
    const other = kind === 'body' ? 'cover' : 'body', o = { station: 0 };
    const a = dockRoot(rn, other), b = dockRoot(rn, kind);
    // 爪座上方 DH 進出（手上的爪底端高過另一格掛著的爪）
    const DH = 300;
    const p0 = solveFrom(rn, 'qc', up(a, DH), DQ, '到爪座上方');
    tr[rn].add(1, p0, { at: .2, action: `${rn} 到換爪區（放回${other === 'body' ? '本體' : '端蓋'}爪）`, ...o });
    vline(rn, 'qc', up(a, DH), a, DQ, .5, { action: `${rn} 下降，爪放上爪座`, ...o });
    tr[rn].add(.3, { tool: 'none' }, { action: `${rn} 快換鬆開`, ...o });
    vline(rn, 'qc', a, up(a, DH), DQ, .4, { action: `${rn} 上升`, ...o });
    tr[rn].add(.6, solveFrom(rn, 'qc', up(b, DH), DQ, '到另一格上方'), { action: `${rn} 移到${kind === 'body' ? '本體' : '端蓋'}爪上方`, ...o });
    vline(rn, 'qc', up(b, DH), b, DQ, .4, { action: `${rn} 下降對接`, ...o });
    tr[rn].add(.3, { tool: kind }, { action: `${rn} 快換鎖定`, ...o });
    vline(rn, 'qc', b, up(b, DH), DQ, .4, { action: `${rn} 取爪上升`, ...o });
  }
  const tcp1 = kind === 'body' ? 'bodyO' : 'cover', tcp2 = kind === 'body' ? 'bodyF' : 'cover';

  // ---------------------------------------------------------------- 雙入料：第 k 顆在 k%2 線，上料 → CCD1 → CCD2 → 取件位
  const laneReady = [0, 0], carrierPick = [];
  const IN = { toCcd1: 1.0, shoot: .3, toCcd2: .5, toPick: .8, back: 1.2 };
  function feed(k) {
    const l = k % 2, T = tLane[l], t0 = Math.max(laneReady[l], T.t, l ? 1.2 : 0) + (k >= 2 ? .3 : 0);
    const loadT = flatPose('O', 0, 0, 0, IN_YAW[k]);
    parts[k].mats.push(loadT); setRef(k, t0, `carrier:${l}:${parts[k].mats.length - 1}`);
    T.add(IN.toCcd1, { x: INPUT.ccd1 }, { at: t0, action: `入料 X${l + 1}：第 ${k + 1} 顆送到 CCD1`, station: 1 });
    const s1 = T.t;
    tGan.add(.4, { [`y1`]: INPUT.lanes[l], z1: 1 }, { at: s1 - .4 });
    tGan.add(.1, { f1: 1 }, { action: kind === 'body' ? `CCD1：判角＋讀 QR（第 ${k + 1} 顆）` : `CCD1：端蓋正面外觀（第 ${k + 1} 顆）`, station: 1 });
    tGan.add(.2, { f1: 0, z1: 0 }); tGan.add(.3, { y1: INPUT.gantryZ[0] + 40 });
    T.add(IN.shoot, {}, { at: s1 }); T.add(IN.toCcd2, { x: INPUT.ccd2 }, { action: `X${l + 1} 送到 CCD2`, station: 1 });
    const s2 = T.t;
    tGan.add(.4, { y2: INPUT.lanes[l], z2: 1 }, { at: s2 - .4 });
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
    const [lo, hi] = H(rn).arm.limits.j6;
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
  function choosePose(rn, tcp, s, seed) {
    const cands = s.psi != null ? [s.psi] : Array.from({ length: 24 }, (_, i) => i * 15), spin = segmentTiming(s).spin;
    let best = null;
    // 種子：目前姿態，加上 J1 轉半圈的另一側分支（有些傾斜姿態只有另一側解得到）
    const flipW = q => ({ ...q, j4: q.j4 > 0 ? q.j4 - 180 : q.j4 + 180, j5: -q.j5, j6: q.j6 > 0 ? q.j6 - 180 : q.j6 + 180 });   // 手腕翻面的等價解
    const j1b = { ...seed, j1: seed.j1 > 0 ? seed.j1 - 180 : seed.j1 + 180 };
    const seeds = [seed, j1b, flipW(seed), flipW(j1b)];
    for (const psi of cands) for (const sd of seeds) {
      const T = shotPose(s, psi), { pos, quat } = tcpOf(T, s.side);
      const p0 = H(rn).near(H(rn).solve(tcp, pos, quat, sd, ''), sd), e = ikErr(rn, tcp, p0, pos, quat);
      // J6 也試 ±360° 的等價角（J6 旋轉餘裕不夠時換一圈）
      const lim = H(rn).arm.limits.j6, j6s = [p0.j6, p0.j6 - 360, p0.j6 + 360].filter(v => v >= lim[0] && v <= lim[1]);
      const p = { ...p0, j6: (spin && j6s.find(v => spinFitAny(rn, v))) ?? p0.j6 };
      if (e.err > 1 || e.ang > .5 || (spin && !spinFitAny(rn, p.j6))) continue;
      // 對焦位上方（退開點）用同一個分支解，也要解得到；靠近可達上緣的姿態退開距離縮短
      let ab = null, back = 0;
      for (const b of [BACK, 50, 30]) {
        const q = up(pos, b), x = H(rn).near(H(rn).solve(tcp, q, quat, p, '', true), p), e2 = ikErr(rn, tcp, x, q, quat);
        if (e2.err <= 1 && e2.ang <= .5 && Math.abs(x.j1 - p.j1) <= 20) { ab = x; back = b; break; }
      }
      if (!ab) continue;
      // 手腕 |J4| > 90°（翻面）時收回要大幅翻腕，容易掃到翻轉站：有其他解就不用
      const score = J.slice(0, 5).reduce((m, n) => m + Math.abs(p[n] - seed[n]), 0) + (Math.abs(p.j4) > 90 ? 1000 : 0);
      if (!best || score < best.score) best = { psi, T, pos, quat, p, above: ab, back, score };
    }
    if (!best) { const T = shotPose(s, s.psi ?? 0); best = { psi: s.psi ?? 0, T, ...tcpOf(T, s.side), p: null }; }
    (psiLog[s.id] ??= new Set()).add(best.psi);
    return best;
  }
  function shootSegment(rn, tcp, s, k, o, prevRig) {
    const T = tr[rn], cur = tcpNow(rn, tcp), P = choosePose(rn, tcp, s, T.state), tm = segmentTiming(s);
    const qFrom = quatOf(cur.W), same = prevRig === s.rig;
    const act = { action: `${rn} 工件轉到 ${s.id} 姿態（${RIGS[s.rig].name.split('（')[0]}）`, sub: `第 ${k + 1} 顆`, ...o };
    if (P.p) {
      // 用挑好的同一分支：關節空間到對焦位上方，再沿世界 −Y 送進（直線 3 點，種子取挑好的解，不換分支）
      if (!same) { const { at, ...txt } = act; T.add(.2, solveFrom(rn, tcp, lift(cur.pos, 40), qFrom, `${act.action} 抬高`), { ...act, ease: linear }); T.add(.5, P.above, txt); }
      else T.add(.5, P.above, act);
      for (let i = 1; i <= 3; i++) { const q = up(P.pos, P.back * (1 - i / 3)); T.add(.2 / 3, i === 3 ? P.p : H(rn).near(H(rn).solve(tcp, q, P.quat, T.state, `${s.id} 送進`, true), T.state), { action: `${rn} 送進對焦位`, ease: linear, ...o }); }
    } else {
      transit(rn, tcp, cur.pos, up(P.pos, BACK), { from: qFrom, to: P.quat }, same ? .5 : .7, act, same ? 0 : 40);
      vline(rn, tcp, up(P.pos, BACK), P.pos, P.quat, .2, { action: `${rn} 送進對焦位`, ...o });
    }
    const st = T.t;
    if (tm.spin) {
      // 到位後 J6 換到有旋轉餘裕的等價角：差 360° 的話在最後一段多轉一圈，否則原地再轉 30° 的倍數（12 面週期，取像等價）
      let fit = spinFit(rn, T.state.j6);
      if (!fit) for (const d of [30, -30, 60, -60, 90, -90]) { const f = spinFit(rn, T.state.j6 + d); if (f) { T.add(.15, { j6: T.state.j6 + d }, { action: `${rn} J6 對位`, ...o }); fit = f; break; } }
      if (fit && fit.j6 !== T.state.j6) { const last = T.steps.at(-1); last.end = { ...last.end, j6: fit.j6 }; T.state = last.end; }
      const base = T.state, sg = fit ? fit.sg : 1, pre = { ...base, j6: base.j6 - sg * RAMP_DEG }, end = { ...pre, j6: pre.j6 + sg * (360 + 2 * RAMP_DEG) };
      if (tm.tStatic) T.add(tm.tStatic, {}, { action: `靜態取像 ${tm.statics} 張（每張換亮度）`, ...o });
      T.add(.15, pre, { action: `${rn} J6 預轉`, ...o });
      T.add(tm.total - tm.tStatic, end, { action: `飛拍 ${s.name}`, sub: `J6 ${s.speed}°/s、12 停${tm.perPos > 1 ? `、每停 ${tm.perPos} 張` : ''}`, ease: linear, ...o });
    } else T.add(Math.max(tm.tStatic, .15), {}, { action: `靜態取像 ${s.name}`, sub: `${tm.statics} 張（亮場＋提亮暗場）`, ...o });
    tShot.add(0, { seg: s.id }, { at: st }); tShot.add(0, { seg: '' }, { at: T.t });
    if (P.p) {
      // 退開：沿世界 +Y 直線，只從目前分支解（飛拍後 J6 已轉一圈，工具姿態取目前的）
      const q0 = quatOf(tcpNow(rn, tcp).W);
      for (let i = 1; i <= 3; i++) T.add(.2 / 3, { ...H(rn).near(H(rn).solve(tcp, up(P.pos, P.back * i / 3), q0, T.state, `${s.id} 退開`, true), T.state), j6: T.state.j6 }, { action: `${rn} 退開`, ease: linear, ...o });   // J6 不動（工件繞自身軸的小轉角不影響退開路徑，也不會在限位邊緣繞回）
    } else vline(rn, tcp, P.pos, up(P.pos, BACK), quatOf(tcpNow(rn, tcp).W), .2, { action: `${rn} 退開`, ...o });
  }
  function shootStation(rn, tcp, segs, k, o) { let prev = null; for (const s of segs) { shootSegment(rn, tcp, s, k, o, prev); prev = s.rig; } }

  function shootCover(rn, M, k, o) {
    // 既有端蓋檢測模組：端蓋正對相機（正面＋左右傾 10°），示意
    const cur = tcpNow(rn, 'cover'), dirIn = new THREE.Vector3(...M.dir).negate(), P = new THREE.Vector3(...M.present);
    const qs = [0, 10, -10].map(a => sideQuat(dirIn.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a * D2R).toArray()));
    const back = P.clone().add(new THREE.Vector3(0, 0, 150));       // 從前方橫移進出（沿工具軸退的話法蘭會折到基座旁）
    transit(rn, 'cover', cur.pos, back, { from: downQuat(yawOf(cur.W)), to: qs[0] }, .8, { action: `${rn} 端蓋送到既有檢測模組`, sub: `第 ${k + 1} 顆`, ...o }, 30);
    vline(rn, 'cover', back, P, qs[0], .3, { action: `${rn} 直線送進`, ...o });
    const st = tr[rn].t;
    for (const [i, q] of qs.entries()) { if (i) move(rn, 'cover', P, q, .35, { action: `${rn} 傾 ${i === 1 ? '+' : '−'}10° 再拍`, ...o }); tr[rn].add(.3, {}, { action: '取像（既有偏光環形光）', ...o }); }
    tShot.add(0, { seg: rn === 'R1' ? 'M1' : 'M2' }, { at: st }); tShot.add(0, { seg: '' }, { at: tr[rn].t });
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
    transit(rn, tcp1, cur.pos, up(gc, 120), { from: downQuat(yawOf(cur.W)), to: q }, .9, { at: Math.max(T.t, carrierPick[k] - .6), action: `Robot-1 到 X${l + 1} 取件位上方（J6 預轉對準來料角度）`, sub: `第 ${k + 1} 顆`, ...o }, 0);
    T.hold(carrierPick[k]);
    vline(rn, tcp1, up(gc, 120), gc, q, UPDN, { at: carrierPick[k], action: 'Robot-1 下降取件', ...o });
    T.add(GRIP, { open: 0 }, { action: kind === 'body' ? '三爪夾爪閉合（從法蘭側夾 Ø100 帶）' : '平行夾爪閉合（夾端蓋短邊）', ...o });
    const gW = markerWorld(R.R1, tcp1, T.state); parts[k].mats.push(rel(gW, partW)); setRef(k, T.t, `R1:${parts[k].mats.length - 1}`);
    vline(rn, tcp1, gc, up(gc, 120), q, UPDN, { action: 'Robot-1 上升', ...o });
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
    transit(rn, tcp1, cv.pos, up(tgt, 80), { from: downQuat(yawOf(cv.W)), to: qL }, .6, { action: 'Robot-1 移到分度台 L 工位上方', sub: `第 ${k + 1} 顆`, ...o }, 80);
    T.hold(rotEnd[k - 1] ?? 0);
    vline(rn, tcp1, up(tgt, 80), tgt, qL, UPDN, { at: rotEnd[k - 1] ?? 0, action: 'Robot-1 下降放件', ...o, station: 3 });
    const relW = markerWorld(R.R1, tcp1, T.state).multiply(parts[k].mats.at(-1));
    T.add(GRIP, { open: 1 }, { action: '夾爪張開', ...o, station: 3 });
    parts[k].mats.push(rel(plateWorld(thOf(k)), relW)); setRef(k, T.t - GRIP / 2, `plate:${parts[k].mats.length - 1}`);
    vline(rn, tcp1, tgt, up(tgt, 120), qL, UPDN, { action: 'Robot-1 上升', ...o });
    r1Placed[k] = T.t;
    void place;
  }
  // 翻轉站：第 k 顆在 B（轉角 thOf(k+1)）
  function flipCycle(k) {
    const T = tFlip, o = { station: 3 }, th = thOf(k + 1);
    const partW = plateWorld(th).multiply(parts[k].mats.at(-1)), gc = gripCenter(partW);
    const grip = kind === 'body' ? 50 : 52.4;
    T.add(.4, { py: gc.y }, { at: Math.max(T.t, rotEnd[k]), action: `翻轉站下降夾持（第 ${k + 1} 顆）`, ...o });
    T.add(GRIP, { open: 0, grip }, { action: '夾持缸閉合', ...o });
    parts[k].mats.push(rel(flipWorld(gc.y, 0), partW)); setRef(k, T.t, `flip:${parts[k].mats.length - 1}`);
    T.add(.35, { py: FLIP.turn }, { action: '上升', ...o });
    T.add(.6, { rot: 180 }, { action: '旋轉缸翻轉 180°', ...o });
    // 翻面後放回：工件最低點落在治具面
    const afterW = flipWorld(FLIP.turn, 180).multiply(parts[k].mats.at(-1));
    const low = lowestY(afterW), dy = low - INDEX.nestTop;
    T.add(.4, { py: FLIP.turn - dy }, { action: '下降放回', ...o });
    const relW = flipWorld(FLIP.turn - dy, 180).multiply(parts[k].mats.at(-1));
    T.add(GRIP, { open: 1 }, { action: '夾持缸張開', ...o });
    parts[k].mats.push(rel(plateWorld(th), relW)); setRef(k, T.t - GRIP / 2, `plate:${parts[k].mats.length - 1}`);
    T.add(.35, { py: FLIP.park }, { action: '上升', ...o });
    T.add(.4, { rot: 0 }, { action: '旋轉缸回位', ...o });
    flipDone[k] = T.t - .4;
  }
  // 工件網格在某姿態的最低點（取幾何外框 8 角＋網格頂點的抽樣）
  const lowestY = W => {
    const pos = (kind === 'body' ? bodyGeo : coverGeo).attributes.position, v = new THREE.Vector3(); let m = 1e9;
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
    vline(rn, tcp2, up(gc, 120), gc, q, UPDN, { at: rotEnd[k + 1], action: 'Robot-2 下降取件', ...o });
    T.add(GRIP, { open: 0 }, { action: kind === 'body' ? '三爪夾爪閉合（從開口側夾 Ø100 帶）' : '平行夾爪閉合', ...o });
    parts[k].mats.push(rel(markerWorld(R.R2, tcp2, T.state), partW)); setRef(k, T.t, `R2:${parts[k].mats.length - 1}`);
    vline(rn, tcp2, gc, up(gc, 140), q, UPDN, { action: 'Robot-2 上升', ...o });
    r2Picked[k] = T.t;
  }
  function r2Finish(k) {
    const rn = 'R2', T = tr[rn], o = { station: 4 };
    if (kind === 'body') {
      const b0 = R.R2.mount.position, y0 = yawOf(tcpNow(rn, tcp2).W);
      for (const [i, v] of [[b0.x, b0.z + 300], [b0.x + 300, b0.z]].entries())
        move(rn, tcp2, new THREE.Vector3(v[0], CEIL, v[1]), downQuat(y0), .35, { action: i ? 'Robot-2 經右側到站 4' : 'Robot-2 收回基座前方', sub: `第 ${k + 1} 顆`, ...o });
    }
    if (kind === 'body') shootStation(rn, tcp2, SEG2, k, o); else shootCover(rn, COVER_MODULE.M2, k, o);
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
    T.add(GRIP, { open: 1 }, { action: '夾爪張開', ...o, station: 5 });
    const B = tBelt[lane], s0 = B.state.s;
    parts[k].mats.push(rel(beltWorld(lane, s0), relW)); setRef(k, T.t - GRIP / 2, `${lane}:${parts[k].mats.length - 1}`, { s0 });
    vline(rn, tcp2, tgt, up(tgt, 120), q, UPDN, { action: 'Robot-2 上升', ...o, station: 5 });
    B.add(1.6, { s: s0 + 420 }, { at: T.t, action: `${ng ? 'NG' : 'Pass'} 皮帶送出（第 ${k + 1} 顆）`, station: 5 });
    if (ng) ngAt = T.t;
  }
  // 分度台轉位 c：L 放好（k=c）、B 翻好（k=c−1）、R 取走（k=c−2）都完成才轉
  function rotate(c) {
    const ready = Math.max(r1Placed[c] ?? 0, flipDone[c - 1] ?? 0, r2Picked[c - 2] ?? 0, tIdx.t);
    tIdx.add(ROT, { th: thOf(c + 1) }, { at: ready, action: `分度台轉位 90°（第 ${c + 1} 次）`, station: 3 });
    rotEnd[c] = tIdx.t;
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

  // ---------------------------------------------------------------- apply
  const tmpM = new THREE.Matrix4();
  const camUnits = optics.units, segCams = id => SEGMENTS.filter(c => c.id === id).map(c => c.rig);
  function apply(t) {
    const st = tl.sample(t);
    for (const rn of ['R1', 'R2']) R[rn].setDeg(st[rn]);
    index.plate.rotation.y = st.index.th * D2R;
    flip.set({ x: flipX, py: st.flip.py, rot: st.flip.rot, open: st.flip.open, grip: st.flip.grip });
    input.lanes.forEach((L, l) => L.ax.set({ pos: st[`lane${l + 1}`].x - (INPUT.load + INPUT.pick) / 2 }));
    const G = st.gantry, gzc = (INPUT.gantryZ[0] + INPUT.gantryZ[1]) / 2;
    input.ys.forEach((Y, i) => {
      const yz = i ? G.y2 : G.y1;
      Y.y.set({ pos: yz - gzc });
      Y.zc.position.set(Y.x, INPUT.gantryY - 230, yz);
      Y.zSlide.position.y = -(i ? G.z2 : G.z1) * 40;
      Y.cam.set(i ? G.f2 : G.f1);
    });
    input.reader.set(G.rd > .5);
    outfeed.pass.set({ s: st.pass.s }); outfeed.ng.set({ s: st.ng.s });
    scene.updateMatrixWorld(true);
    // 工具：在手上跟著法蘭（快換 30 mm 之後），否則掛在爪座
    for (const rn of ['R1', 'R2']) {
      const s = st[rn], rb = R[rn];
      for (const [k, tool] of Object.entries(rb.tools)) {
        if (s.tool === k) tool.root.matrix.copy(rb.arm.tool.matrixWorld).multiply(tmpM.makeTranslation(0, 0, TCP.qc));
        else tool.root.matrix.compose(dockRoot(rn, k), DQ, new THREE.Vector3(1, 1, 1));
        tool.setOpen(s.tool === k ? s.open : 1);
        tool.root.updateMatrixWorld(true);
      }
    }
    // 工件
    parts.forEach((p, k) => {
      const s = st[`part${k + 1}`], [type, a, b] = s.ref.split(':'), m = p.mesh;
      m.visible = type !== 'hidden';
      if (!m.visible) return;
      let W;
      if (type === 'carrier') W = input.lanes[+a].car.matrixWorld.clone().multiply(tmpM.makeTranslation(0, 120, 0)).multiply(p.mats[+b]);
      else if (type === 'R1' || type === 'R2') W = R[type].markers[type === 'R1' ? tcp1 : tcp2].matrixWorld.clone().multiply(p.mats[+a]);
      else if (type === 'plate') W = plateWorld(st.index.th).multiply(p.mats[+a]);
      else if (type === 'flip') W = flipWorld(st.flip.py, st.flip.rot).multiply(p.mats[+a]);
      else { W = beltWorld(type, st[type].s - s.s0).multiply(p.mats[+a]); if (st[type].s - s.s0 > 380) m.visible = false; }
      m.matrix.copy(W); m.matrixWorldNeedsUpdate = true;
    });
    // 取像：拍攝段內該段相機與光源亮
    const on = new Set(st.shot.seg ? segCams(st.shot.seg) : []);
    for (const [id, u] of Object.entries(camUnits)) {
      const lit = on.has(id);
      u.vc?.set(lit ? 1 : .05);
      for (const L of u.lights) { if (L.set) L.set({ light: lit ? 1 : .05 }); else if (L.material?.emissiveIntensity != null) L.material.emissiveIntensity = lit ? 1.2 : .05; }
      u.viz.visible = lit || !st.shot.seg;
    }
    modules.M1.cam.set(st.shot.seg === 'M1' ? 1 : .1); modules.M2.cam.set(st.shot.seg === 'M2' ? 1 : .1);
    indicators.tower.set(ngAt != null && t >= ngAt && t < ngAt + 2 ? 'red' : 'green');
    return st;
  }

  // ---------------------------------------------------------------- 檢查
  const ikRows = [...R.R1.log, ...R.R2.log];
  const ikWorst = ikRows.reduce((m, r) => r.err > m.err ? r : m, { err: 0 });
  const angWorst = ikRows.reduce((m, r) => r.ang > m.ang ? r : m, { ang: 0 });
  const jointRange = rn => { const lim = R[rn].arm.limits, steps = tr[rn].steps; let bad = null; for (const s of steps) for (const n of J) { const v = s.end[n]; if (v < lim[n][0] - .01 || v > lim[n][1] + .01) bad = `${s.action} ${n}=${v.toFixed(0)}`; } return bad; };
  const layoutChecks = () => [
    { group: '手臂', name: 'IK 位置誤差 ≤ 1 mm（全部路徑點）', ok: ikWorst.err <= 1, value: `${ikWorst.err.toFixed(2)} mm` },
    { group: '手臂', name: 'IK 姿態誤差 ≤ 0.5°', ok: angWorst.ang <= .5, value: `${angWorst.ang.toFixed(2)}°` },
    { group: '手臂', name: 'Robot-1 關節角在限位內', ok: !jointRange('R1'), value: jointRange('R1') ?? 'OK' },
    { group: '手臂', name: 'Robot-2 關節角在限位內', ok: !jointRange('R2'), value: jointRange('R2') ?? 'OK' },
    { group: '節拍', name: `穩態節拍（${MODES[mode]}）≤ 15 s（規格）`, ok: ct <= 15, value: `${ct.toFixed(1)} s` },
  ];

  // 允許的接觸只限：工件 ↔ 承載／夾持它的東西；工具 ↔ 爪座叉臂
  const isPart = m => /^part-/.test(m.name);
  const anc = m => { const out = []; for (let p = m; p && p.type !== 'Scene'; p = p.parent) out.push(p.name); return out; };
  const HOLDS = /^(R[12]-(body|cover)-tool|carrier-\d|index-plate|flip-rotor|pass-belt|ng-belt)$/;
  const partWith = (a, b) => { const [p, o] = isPart(a) ? [a, b] : isPart(b) ? [b, a] : []; return !!p && anc(o).some(n => HOLDS.test(n)); };
  return {
    total: tl.total, timeline: tl, apply, mode, kind, parts, robots: R, optics, modules, input, flip, index, ct,
    stationStart: tl.stationStart, layoutChecks,
    shots: brightnessPlan(), strobe: strobeSequence(), cameras: BODY_CAMERAS, segments: SEGMENTS, rigs: RIGS, psiLog,
    verify: {
      dt: .1,
      allow: [
        { why: '工件被載具、分度台治具、翻轉夾指、手臂夾爪或出料皮帶承載／夾持', test: partWith },
        { why: '換爪：工具側快換盤掛在爪座叉臂上', test: (a, b) => [a, b].some(m => anc(m).some(n => /-tool$/.test(n))) && [a, b].some(m => anc(m).some(n => /^dock-/.test(n))) },
      ],
      envelope: ['robot-R1', 'robot-R2'],
    },
  };
}
