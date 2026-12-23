// 本站的製程規則檢查；通用的干涉、閃爍、倒序一致由 core 統一檢查負責。三種組合都跑：Type A、Type B、Type A＋1U。
//   node --import ../../core/tools/register.mjs tools/verify.mjs
// 規則（來源：需求文件、已拍板事項與審查意見）：
//   1. 照規定的速度排：每段直線的 TCP 峰值速度不超過該段上限（搬運 700、NG 與排料口各段的低速上限），手臂各軸不超過型錄最高速度的 50%、
//      地軌不超過 800 mm/s；A 站升降（空車 400／載伺服器 300）、拉板伸入 300、拉出 250、滾筒 300 mm/s
//   2. 正常品插入完成：前面板到機櫃前緣、高度對準層位（±0.5 mm）、把手已關；由下往上上機
//   3. 推入 1～3 段（推入 0～500 mm）全程撥爪扣住並拉住藍色拉扣、側夾夾緊；撥爪在推入 500 mm 放開
//   4. 插入力：正常品 ≤ 過壓門檻；插入 NG 那台超過門檻後立即停止、不再往前推（嚴禁硬推）
//   5. 插入 NG 不關把手，從打開的把手拉出；SN NG／插入 NG 都放進 NG 排料口（各一層、前面板位置、底面對準支撐條 ±1 mm）
//   6. 上機定位互鎖：機櫃夾緊與層位識別完成前不推入
//   7. 和伺服器接觸（距離 < 1 mm）的零件材質一定是軟材質（SOFT 或 PU 滾筒）；例外只有台車角鋼與機櫃滑軌（對方的件）
//   8. 空間檢核（可達、高度 ≤ 2600、圍籬、負載、夾持力餘裕、滑座收回位置、換台車間隙、光柵高度、節拍瓶頸、換台車期間手臂不停）全部通過
//   9. 夾具感測器看得到對象（射線，光束起點與方向在 robot.js 的 sights）：量測伺服器位置時 4 支位置雷射各打到前面板、側面內軌、底面 × 2；
//      放開拉鉤確認中軌伸出量時 2 支中軌雷射打到左右中軌前端、距離 400；鎖定確認時 2 支齊平感測讀到把手端部勾片 41 mm，
//      端部前移 3 mm 與打開 2～90° 都落在 41 ± 2 的視窗外；關把手全程把手離感測器與支架 ≥ 3 mm
// 另外算 C 站各層節拍（sequence.js 的 probe：#1 插 L(k−1)、#2 插 L(k)），寫進 review/verification.json 的 levels；
//   側欄只顯示中層 L10（網頁載入時算 18 層太慢）
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createProject } from '../web/js/project.js';
import { SERVERS, FORCE_LIMIT, INSERT_X, USE, RAIL_V, VCAP, LEVEL_EXTRA_S, createSequence } from '../web/js/sequence.js';
import { JOINTS, RATING } from '../web/js/robot.js';
import { RACK_X, NG, SERVER, LEVELS, levelY } from '../web/js/layout.js';
import { meshBounds, separatingGap } from '@core/verify/clearance.mjs';

// 有向包圍盒（幾何的局部包圍盒放大 pad mm，套上世界矩陣）與分離軸測試（15 軸）
function obbOf(m, pad) {
  m.geometry.boundingBox || m.geometry.computeBoundingBox();
  const b = m.geometry.boundingBox, c = b.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld), e = m.matrixWorld.elements;
  const axes = [0, 1, 2].map(i => new THREE.Vector3(e[i * 4], e[i * 4 + 1], e[i * 4 + 2]));
  const half = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].map((d, i) => { const s = axes[i].length(); axes[i].divideScalar(s || 1); return d / 2 * s + pad; });
  return { c, axes, half };
}
function obbHit(A, B) {
  const d = B.c.clone().sub(A.c), list = [...A.axes, ...B.axes];
  for (const a of A.axes) for (const b of B.axes) { const x = a.clone().cross(b); if (x.lengthSq() > 1e-10) list.push(x.normalize()); }
  const r = (O, L) => O.axes.reduce((s, a, i) => s + Math.abs(a.dot(L)) * O.half[i], 0);
  return list.every(L => Math.abs(d.dot(L)) <= r(A, L) + r(B, L));
}

// 射線查感測器看到什麼：sight＝robot.js 的 sights 其中一支；fold＝先打反射鏡再轉向。回傳 { name, d }（d＝光程 mm），沒打到就是 null
const ray = new THREE.Raycaster();
function look(scene, sight, far = 600) {
  const own = new Set(); sight.root.traverse(o => own.add(o));
  const solid = []; scene.traverse(o => { if (!o.isMesh || own.has(o) || o.userData.fx || o.userData.operatorProxy || o.material?.transparent) return; for (let x = o; x; x = x.parent) if (!x.visible) return; solid.push(o); });
  const cast = (from, dir) => { ray.set(from, dir); ray.far = far; return ray.intersectObjects(solid, false)[0]; };
  const h = cast(sight.root.localToWorld(sight.origin.clone()), sight.dir.clone().transformDirection(sight.root.matrixWorld));
  if (!h || !sight.fold) return h ? { name: h.object.name, d: h.distance } : null;
  if (h.object.name !== 'position laser mirror') return { name: `反射鏡前被 ${h.object.name} 擋住`, d: h.distance };
  solid.splice(solid.indexOf(h.object), 1);
  const g = cast(h.point, sight.fold.clone().transformDirection(sight.root.matrixWorld));
  return g ? { name: g.object.name, d: h.distance + g.distance } : null;
}

const COMBOS = [{ rack: 'A', server: '2U' }, { rack: 'B', server: '2U' }, { rack: 'A', server: '1U' }];
const failures = [], notes = [], levels = {};
const TOL = 1.01;                                                // 數值差分的容許誤差 1%
for (const { rack: type, server } of COMBOS) {
  const tag = `Type ${type}・${server}`, fail = msg => failures.push(`${tag}：${msg}`);
  const scene = new THREE.Scene(), p = await createProject({ scene, rack: type, server, physics: false });
  const { tl, marks } = p.seq, ev = tl.events.filter(e => e.track === 'robot');
  const T = p.tact;
  notes.push(`${tag}：C 站 ${T.c} s／台（中層 L10）、A 站 ${T.a} s（升降 900 mm ${T.aRef} s）、B 站 ${T.b} s、整櫃 ${T.rack} min（含換櫃 300 s、機櫃夾緊與層位識別 ${T.d} s，示意）、插入 NG 退回 ${T.ngIn} s、SN NG ${T.ngSn} s、全長 ${p.total.toFixed(1)} s`);
  notes.push(`${tag}：換台車期間手臂不停，餘裕 ${T.swap.margin} s（緩存可用 ${T.swap.buffer} s；換台車 ${T.swap.swapS} s＋新台車第一台到 B2 ${T.swap.firstToB2} s）`);

  // 1. 速度：手臂直線（TCP、各軸、地軌）
  const h = .005;
  let worstTcp = 0, worstAxis = 0;
  for (const s of p.seq.rt.steps.filter(s => s.lin)) {
    const cap = s.lin.vcap;
    let vt = 0; const va = {};
    for (let t = s.start; t < s.start + s.dur - h / 2; t += h) {
      const a = p.seq.rt.sample(t), b = p.seq.rt.sample(Math.min(t + h, s.start + s.dur));
      vt = Math.max(vt, Math.hypot(b.tx - a.tx, b.ty - a.ty, b.tz - a.tz) / h);
      for (const n of [...JOINTS, 'bx']) va[n] = Math.max(va[n] ?? 0, Math.abs(b[n] - a[n]) / h);
    }
    worstTcp = Math.max(worstTcp, vt / cap);
    if (vt > cap * TOL) fail(`「${s.action}」TCP 峰值 ${vt.toFixed(0)} mm/s 超過上限 ${cap} mm/s`);
    for (const n of JOINTS) {
      const lim = RATING.max[n] * USE; worstAxis = Math.max(worstAxis, va[n] / (RATING.max[n]));
      if (va[n] > lim * TOL) fail(`「${s.action}」${n} ${(va[n] * 180 / Math.PI).toFixed(0)}°/s 超過型錄最高速度的 50%（${(lim * 180 / Math.PI).toFixed(0)}°/s）`);
    }
    if (va.bx > RAIL_V * TOL) fail(`「${s.action}」地軌 ${va.bx.toFixed(0)} mm/s 超過 ${RAIL_V} mm/s`);
  }
  notes.push(`${tag}：直線 TCP 峰值最高到上限的 ${(worstTcp * 100).toFixed(0)}%；手臂各軸最高到型錄最高速度的 ${(worstAxis * 100).toFixed(0)}%`);
  // 1'. 速度：A 站與滾筒（各軌的步驟逐段看峰值；載伺服器的升降用 300）
  const mech = (track, key, capOf) => {
    for (const s of tl.events.filter(e => e.track === track)) {
      if (!(s.dur > 0)) continue;
      let v = 0;
      for (let t = s.start; t < s.start + s.dur - h / 2; t += h) v = Math.max(v, Math.abs(tl.sample(Math.min(t + h, s.start + s.dur))[track][key] - tl.sample(t)[track][key]) / h);
      const cap = capOf(s); if (cap && v > cap * TOL) fail(`「${s.action}」${key} ${v.toFixed(0)} mm/s 超過上限 ${cap} mm/s`);
    }
  };
  mech('lift', 'top', s => /承接台到滾筒高度/.test(s.action) ? VCAP.liftLoaded : VCAP.liftEmpty);
  mech('lift', 'tip', s => /拉出伺服器/.test(s.action) ? VCAP.pull : VCAP.plateIn);
  mech('conv', 's', () => VCAP.roller);

  // 2. 正常品插入完成
  let lastLevel = 0;
  for (const S of SERVERS.filter(s => s.result === 'ok')) {
    const t = marks['done' + S.id]; if (t === undefined) { fail(`#${S.id} 沒有完成插入`); continue; }
    const st = p.apply(t)['server' + S.id];
    if (st.rk !== `L${S.level}`) fail(`#${S.id} 沒有留在 L${S.level}`);
    if (Math.abs(st.x - RACK_X) > .5) fail(`#${S.id} 前面板 x ${st.x.toFixed(1)}，應在機櫃前緣 ${RACK_X}`);
    if (Math.abs(st.y - levelY(type, S.level)) > .5) fail(`#${S.id} 高度 ${st.y.toFixed(1)}，L${S.level} 是 ${levelY(type, S.level).toFixed(1)}`);
    if (st.handle > .5) fail(`#${S.id} 上機後把手沒關（${st.handle}°）`);
    if (S.level < lastLevel) fail(`#${S.id} L${S.level} 比前一台低：應由下往上上機`);
    lastLevel = S.level;
  }
  // 3. 推入 0～500 mm 拉住拉扣
  for (const e1 of ev.filter(e => /^C 推入 1/.test(e.action))) {
    const rel = ev.find(e => e.start > e1.start && /撥爪放開/.test(e.action));
    for (let t = e1.start + .01; t < rel.start; t += .1) { const R = tl.sample(t).robot; if (R.claw < .99 || R.pull < .99 || R.clamp > .01) { fail(`${t.toFixed(1)} s 推入中沒有拉住拉扣或側夾沒夾（claw ${R.claw.toFixed(2)}、pull ${R.pull.toFixed(2)}、clamp ${R.clamp.toFixed(2)}）`); break; } }
    const x = tl.sample(rel.start).robot.tx;
    if (Math.abs(x - (INSERT_X + 500)) > 1) fail(`撥爪放開在前面板 x ${x.toFixed(0)}，應在推入 500 mm（x ${INSERT_X + 500}）`);
  }
  // 4. 插入力；6. 互鎖（每次推入時機櫃夾緊）
  let peakOk = 0, ngPeak = 0, ngAfter = -Infinity;
  for (let t = 0; t <= p.total; t += .1) {
    const st = p.apply(t), P = p.presentation, R = st.robot;
    if (R.push && st.rack.clamp < .99) { fail(`${t.toFixed(1)} s 推入時機櫃沒有夾緊（互鎖）`); break; }
    if (R.push && t < marks.interlock) { fail(`${t.toFixed(1)} s 層位識別完成前就推入`); break; }
    if (!P.held) continue;
    if (P.held.result === 'insert') { ngPeak = Math.max(ngPeak, P.force); if (t > marks.ngStart + .3 && t < marks.ngStart + 1) ngAfter = Math.max(ngAfter, R.tx); }
    else peakOk = Math.max(peakOk, P.force);
  }
  if (peakOk > FORCE_LIMIT) fail(`正常品插入力 ${peakOk.toFixed(0)} N 超過門檻 ${FORCE_LIMIT} N`);
  if (ngPeak <= FORCE_LIMIT) fail(`插入 NG 示範沒有超過門檻（${ngPeak.toFixed(0)} N）`);
  const ngS = SERVERS.find(s => s.result === 'insert'), xStop = tl.sample(marks.ngStart).robot.tx;
  if (ngAfter > xStop + .01) fail(`過壓後還往前推（${ngAfter.toFixed(1)} > ${xStop.toFixed(1)}）`);
  notes.push(`${tag}：正常品插入力峰值 ${peakOk.toFixed(0)} N、插入 NG 峰值 ${ngPeak.toFixed(0)} N（門檻 ${FORCE_LIMIT} N，示意）`);
  // 5. NG 口
  const end = p.apply(p.total), used = new Set();
  for (const S of SERVERS.filter(s => s.result !== 'ok')) {
    const st = end['server' + S.id];
    if (Math.abs(st.x - NG.front) > 1 || Math.abs(st.z - NG.z) > 1) fail(`#${S.id} 不在 NG 排料口（x ${st.x.toFixed(0)}、z ${st.z.toFixed(0)}）`);
    if (Math.abs(st.y - SERVER.H / 2 - NG.bottoms[S.ng]) > 1) fail(`#${S.id} 底面 ${(st.y - SERVER.H / 2).toFixed(1)}，NG 口第 ${S.ng + 1} 層支撐條 ${NG.bottoms[S.ng]}`);
    if (used.has(S.ng)) fail(`NG 口第 ${S.ng + 1} 層放了兩台`); used.add(S.ng);
  }
  for (let t = marks.ngStart; t < marks.ngIn4; t += .5) { const st = p.apply(t)['server' + ngS.id]; if (st.handle < 89) { fail(`插入 NG 拉出時把手被關上（${t.toFixed(1)} s、${st.handle}°），應從打開的把手拉出`); break; } }

  // 7. 和伺服器接觸的零件一定是軟材質（OBB 各放大 0.5 mm → 距離 < 1 mm 視為接觸）
  const OWN = /^(cart shelf angle|rack (mid rail|outer rail|mid rail tab))$/;          // 對方的件：台車角鋼、機櫃滑軌
  const serverRoots = new Set(p.servers.map(s => s.root));
  const inServer = o => { for (let x = o; x; x = x.parent) if (serverRoots.has(x) || /^rack server /.test(x.name)) return x; return null; };
  const visible = o => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  const meshes = []; scene.traverse(o => { if (o.isMesh && o.geometry && !inServer(o) && !o.userData.operatorProxy) meshes.push(o); });
  const hard = new Map(), wb = new THREE.Box3();
  const parts = p.servers.map(s => { const sm = []; s.root.traverse(o => { if (o.isMesh && /^server /.test(o.name)) sm.push(o); }); return { s, sm, box: new THREE.Box3() }; });
  // 光柵的光幕（半透明的光束面，不是實體）不算
  const candidates = meshes.filter(m => !m.material?.userData?.soft && !OWN.test(m.name) && !(m.material?.transparent && m.material.opacity < .5));
  for (let t = 0; t <= p.total; t += .25) {
    p.apply(t); scene.updateMatrixWorld(true);
    const live = parts.filter(q => visible(q.s.root));
    for (const q of live) q.box.setFromObject(q.s.root).expandByScalar(2);
    for (const m of candidates) {
      wb.setFromObject(m);
      const hit = live.filter(q => wb.intersectsBox(q.box));
      if (!hit.length || !visible(m)) continue;
      const mo = obbOf(m, .5);
      for (const q of hit) if (q.sm.some(x => obbHit(obbOf(x, .5), mo)) && !hard.has(m.name)) hard.set(m.name, `${t.toFixed(2)} s、${q.s.root.name}`);
    }
  }
  for (const [n, at] of hard) fail(`伺服器碰到非軟材質零件「${n}」（${at}）`);

  // 8. 空間檢核
  for (const r of p.layoutChecks()) if (!r.ok) fail(`空間檢核：${r.group} ${r.name}（${r.value}）`);
  const GL = p.gripLoads(), W = p.wristLoads();
  notes.push(`${tag}：橫向夾持力餘裕 ${GL.latMargin.toFixed(2)} 倍（${GL.z.az.toFixed(2)} m/s²）、前後摩擦餘裕 ${GL.lonMargin.map(v => v.toFixed(1)).join('～')} 倍；J5 ${W.p5.toFixed(0)}%、J6 ${W.p6.toFixed(0)}%（靜態 × 1.3）`);

  // 9. 感測器看得到對象
  const sight = Object.fromEntries(p.robot.sights.map(s => [s.id, s])), seen = {};
  const at = t => { p.apply(t); scene.updateMatrixWorld(true); };
  const expect = (id, t, target, dist, tol) => {
    const r = look(scene, sight[id]);
    if (!r || !target.test(r.name) || Math.abs(r.d - dist) > tol) fail(`${id} 在 ${t.toFixed(1)} s 看到 ${r ? `「${r.name}」${r.d.toFixed(1)} mm` : '空的'}，應該是 ${target.source}、${dist} ± ${tol} mm`);
    if (r) { const v = seen[id] ??= [r.d, r.d]; v[0] = Math.min(v[0], r.d); v[1] = Math.max(v[1], r.d); }
  };
  const evs = re => ev.filter(e => re.test(e.action)), mid = e => e.start + e.dur * .5;
  for (const [n, list] of Object.entries({ 量測伺服器位置: evs(/^C 量測伺服器位置/), 放開拉鉤: evs(/^C 放開拉鉤/), 鎖定確認: evs(/^C 鎖定確認/), 關把手: evs(/^C 關把手/) })) if (!list.length) fail(`找不到「${n}」的步驟`);
  for (const e of evs(/^C 量測伺服器位置/)) {
    const t = mid(e); at(t);
    expect('AI410', t, /^server (bezel|drive bay)$/, 30, 1); expect('AI411', t, /^server inner rail$/, 30, 1);
    expect('AI412', t, /^server (chassis|bezel)$/, 28, 1); expect('AI413', t, /^server chassis$/, 25.4, 1);
  }
  for (const e of evs(/^C 放開拉鉤/)) { const t = mid(e); at(t); for (const id of ['AI402', 'AI403']) expect(id, t, /^rack mid rail$/, 400, 1); }
  const FLUSH = 41, WIN = 2;
  for (const e of evs(/^C 鎖定確認/)) {
    const t = mid(e); at(t);
    for (const id of ['DI430', 'DI431']) expect(id, t, /^server handle tip$/, FLUSH, .5);
    const S = p.servers[p.presentation.held.id - 1], tipR = SERVER.handle.len - 4;
    for (const deg of [Math.asin(3 / tipR) * 180 / Math.PI, 2, 3, 5, 8, 12, 16, 20, 30, 45, 60, 75, 90]) {
      S.set({ handle: deg }); scene.updateMatrixWorld(true);
      for (const id of ['DI430', 'DI431']) {
        const r = look(scene, sight[id]);
        if (r && Math.abs(r.d - FLUSH) <= WIN) fail(`${id} 在把手開 ${deg.toFixed(1)}° 時讀到 ${r.d.toFixed(1)} mm，落在齊平視窗 ${FLUSH} ± ${WIN} 內，分不出沒關好`);
        if (e === evs(/^C 鎖定確認/)[0] && id === 'DI430') (seen.flush ??= []).push(`${deg.toFixed(1)}° ${r ? r.d.toFixed(1) : '無回光'}`);
      }
    }
  }
  // 關把手全程：把手離感測器與支架的最小間隙
  const near = []; p.robot.G.traverse(o => { if (o.isMesh && /^(sensor |rail laser |position laser |flush sensor )/.test(o.name)) near.push(o); });
  let gap = { v: Infinity };
  for (const e of evs(/^C 關把手/)) for (let t = e.start; t <= e.start + e.dur; t += .02) {
    at(t); const hs = []; p.servers[p.presentation.held.id - 1].root.traverse(o => { if (o.isMesh && /^server handle/.test(o.name)) hs.push(meshBounds(o)); });
    for (const o of near) { const b = meshBounds(o); for (const h2 of hs) { const v = separatingGap(b, h2); if (v < gap.v) gap = { v, name: o.name, t }; } }
  }
  if (!(gap.v >= 3)) fail(`關把手時把手離「${gap.name}」只有 ${gap.v.toFixed(1)} mm（${gap.t?.toFixed(1)} s），應 ≥ 3 mm`);
  const span = id => seen[id] ? (seen[id][1] - seen[id][0] < .05 ? seen[id][0].toFixed(1) : seen[id].map(v => v.toFixed(1)).join('～')) : '—';
  notes.push(`${tag}：感測距離（mm，射線）中軌雷射 ${span('AI402')}／${span('AI403')}、前面板 ${span('AI410')}、側面 ${span('AI411')}、底面 ${span('AI412')}／${span('AI413')}、齊平 ${span('DI430')}／${span('DI431')}`);
  notes.push(`${tag}：把手沒關好時的齊平讀值 ${(seen.flush ?? []).join('、')}（視窗 ${FLUSH} ± ${WIN}）；關把手時把手離感測器與支架最近 ${gap.v.toFixed(1)} mm（${gap.name}）`);

  // C 站各層節拍（排程函式 probe；最後跑，跑完不再用 p 的手臂狀態）
  const cyc = {};
  for (let k = 1; k <= LEVELS; k++) {
    const q = createSequence(p.robot, { rack: type, probe: k }); cyc['L' + k] = +q.cycle.toFixed(1);
    for (const o of q.poses) if (o.err.position > .5 || o.err.angle > .05) fail(`L${k}「${o.action}」手臂到不了：誤差 ${o.err.position.toFixed(1)} mm／${o.err.angle.toFixed(2)}°`);
  }
  levels[tag] = cyc;
  const extra = Object.values(cyc).reduce((a, b) => a + b, 0) - T.c * LEVELS;
  if (Math.abs(extra - LEVEL_EXTRA_S) > 2) fail(`各層節拍加總比中層 × ${LEVELS} 多 ${extra.toFixed(1)} s，和 sequence.js 的 LEVEL_EXTRA_S ${LEVEL_EXTRA_S} s 不一致（整櫃時間會算錯）`);
  if (Math.abs(cyc.L10 - T.c) > .11) fail(`各層節拍探測的 L10 ${cyc.L10} s 和側欄的中層值 ${T.c} s 不一致`);
  const vals = Object.entries(cyc), slow = vals.reduce((m, e) => e[1] > m[1] ? e : m), fast = vals.reduce((m, e) => e[1] < m[1] ? e : m);
  notes.push(`${tag}：C 站各層 ${fast[1]}～${slow[1]} s（最慢 ${slow[0]} ${slow[1]} s、最快 ${fast[0]} ${fast[1]} s；L${LEVELS} 之後沒有下一層中軌要拉）`);
}

const result = { ok: !failures.length, failures, notes, levels };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 1));
process.exit(result.ok ? 0 : 1);
