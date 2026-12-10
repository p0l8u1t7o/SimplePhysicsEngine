// 驗證（OK、示意疊片 NG、示意前一顆電測 NG 三種流程）：
// 1. 全部步驟代表時刻的 TCP 可達性（PTP 檢查終點）與關節限位；兩列料盤（客戶放料規劃，各 5 盤）所有料格、電測治具與電測 NG 盤都搆得到。
// 2. 任意倒退／跳站的狀態與 TCP 目標一致。
// 3. 工具對固定結構（治具槽壁、推塊、上視環形光、離子風嘴、NG 盒、抽屜、手臂基座、外罩）的碰撞；
//    接近與接觸步驟只允許工具尖端（吸盤、夾指）進入產品與料盤包絡；移動中夾持的零件也不得碰撞。
// 4. 組裝結果：4 片葉片的樞軸孔與長孔對準銷（容差 0.005 mm）、疊放順序（小→大→大→小）、遮光板對正且放到底、本顆在電測治具上、
//    前一顆依電測結果在成品盤或電測 NG 盤；電測（2.6 V、0.04／0.5 s、6 次）在手臂來取之前就測完並鬆開。
// 5. 每次取像時被拍物完整在相機視野內。
// 6. 連續播放（實際限速＋到位等待，每 0.25 秒做一次碰撞檢查）。
// 7. 全料格手臂掃掠（armSweep）：使用中的料格（內側欄留空後 560 格）與電測 NG 盤的取料姿態與往返目的地的關節插值，手臂本體與工具不碰外罩、固定設備、手臂基座；
//    含反向測試（成品盤前排角落不走經過點時要抓到前板干涉）。
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
globalThis.document = { createElement: () => ({ width: 1024, height: 512, getContext: () => ({ fillRect() {}, fillText() {} }) }) };
const { createStation } = await import('../web/js/station.js');
const { createSequence, SPEC, nestPose, TEST, testerState, viaUpCam } = await import('../web/js/sequence.js');
const { TRAYS, pocket, pocketCount, pocketUsed, usedIndex, LAYOUT, TESTER_SEAT, NEST_SEAT, ngPocket } = await import('../web/js/cell.js');
const { BLADES, PART, bladeHoles, drivePin } = await import('../web/js/product.js');
const { SCARA } = await import('../web/js/robot.js');

const failures = [], report = [];
const D2R = Math.PI / 180;
const rot = (x, z, a) => ({ x: x * Math.cos(a) + z * Math.sin(a), z: -x * Math.sin(a) + z * Math.cos(a) });

for (const [ng, eng] of [[false, false], [true, false], [false, true]]) {
  const mode = ng ? 'NG 疊片示意' : eng ? 'NG 電測示意' : 'OK';
  const scene = new THREE.Scene(), st = createStation(scene, { ng, eng }), { robot, cell } = st;
  const seq = createSequence({ robot, apply: st.apply, ng, eng });
  const visible = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const meshes = []; robot.tool.traverse(o => { if (o.isMesh && !o.material.transparent && visible(o)) meshes.push(o); });
  const vtx = new THREE.Vector3(), mbox = new THREE.Box3();
  const fixed = () => [...cell.keepout.map(m => [m.name, new THREE.Box3().setFromObject(m)]), ['手臂基座', new THREE.Box3().setFromObject(robot.clearanceParts.arm[0])]];
  function collisions(allowTip) {
    const hits = new Set(), fx = fixed(), prod = st.productBoxes(0.2).map(b => ['產品／料盤', b]);
    for (const m of meshes) {
      mbox.setFromObject(m);
      const list = [...fx, ...(allowTip && m.userData.contact ? [] : prod)].filter(([, b]) => mbox.intersectsBox(b));
      if (!list.length) continue;
      const pos = m.geometry.attributes.position;
      for (const [name, b] of list) for (let i = 0; i < pos.count; i++) { vtx.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); if (b.containsPoint(vtx)) { hits.add(name + '←' + (m.name || m.parent?.name || 'tool')); break; } }
    }
    // 夾持中的零件在移動段不得碰固定結構（放入治具槽的間隙另由放料精度檢查）
    if (!allowTip) for (const [id, part] of Object.entries(st.parts)) {
      if (!['T1', 'T2', 'T3'].includes(st.state.loc[id])) continue;
      const b = new THREE.Box3().setFromObject(part);
      for (const [name, k] of fx) if (b.intersectsBox(k)) hits.add(`${name}←夾持中的 ${id}`);
    }
    return [...hits];
  }
  let maxError = 0, worst = '', maxForce = 0; const placement = [];
  for (const step of seq.steps) for (const frac of [.001, .5, .999]) {
    const time = step.start + step.dur * frac, { state: s } = seq.sample(time);
    robot.snap(); st.sync();
    const e = step.ptp ? robot.reach(step.pose1) : robot.error();
    if (e.position > maxError) { maxError = e.position; worst = step.action; }
    if (!(e.position < 0.01 && e.angle < 0.05)) failures.push({ mode, action: step.action, frac, ...e });
    maxForce = Math.max(maxForce, st.force());
    if (st.force() > SPEC.forceLimit) failures.push({ mode, action: step.action, force: st.force() });
    const hit = step.ptp ? [] : collisions(step.near || step.contact); if (hit.length) failures.push({ mode, action: step.action, frac, collision: hit });
    // 放料瞬間（仍由工具夾持、TCP 已到位）：零件實際位置對目標位姿
    if (frac === .999 && step.end.loc && s.loc) for (const [id, loc] of Object.entries(step.end.loc)) {
      if (loc !== 'base' || step.initial.loc[id] === 'base') continue;
      const held = st.pose(id), seat = nestPose(id, id === 'cover' ? 1 : 0);
      const err = Math.hypot(held.p.x - seat.p.x, held.p.y - seat.p.y, held.p.z - seat.p.z), dYaw = held.yaw - seat.yaw, eYaw = Math.abs(Math.atan2(Math.sin(dYaw), Math.cos(dYaw))) / D2R;
      placement.push({ id, err: +err.toFixed(5), yawErr: +eYaw.toFixed(4) });
      if (err > 0.005 || eYaw > 0.01) failures.push({ mode, place: id, err, eYaw });
    }
    const before = JSON.stringify(s), target = robot.goal.target.toArray();
    seq.sample(seq.total - 1); seq.sample(0); const after = seq.sample(time).state;
    assert.equal(JSON.stringify(after), before, 'history-dependent machine state'); assert.deepEqual(robot.goal.target.toArray(), target, 'history-dependent TCP goal');
  }

  // ---- 取像框景：被拍物的包絡八角都在相機視野內 ----
  const framing = [];
  for (const step of seq.steps.filter(x => x.exposure)) {
    const { state: s } = seq.sample(step.start + step.dur * .5); robot.snap(); st.sync();
    const cam = step.exposure === 'up' ? cell.upCam : robot.pipCam; cam.updateWorldMatrix(true, false);   // 兩台相機都在共用模型的 root 底下：連父層一起更新
    const id = s.shot.split(':')[1], obj = step.exposure === 'up' ? st.parts[id] : st.parts.base;
    const b = new THREE.Box3().setFromObject(obj);
    if (step.exposure === 'down') { b.min.x = Math.max(b.min.x, st.pose('base').p.x - PART.base.w / 2 - .2); }   // 導線不在檢查範圍
    let worstN = 0;
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      const p = new THREE.Vector3(x, y, z).project(cam); worstN = Math.max(worstN, Math.abs(p.x), Math.abs(p.y));
    }
    framing.push({ shot: s.shot, maxNdc: +worstN.toFixed(3) });
    if (!(worstN < 0.98)) failures.push({ mode, shot: s.shot, framing: worstN });
  }

  // ---- 組裝結果 ----
  seq.sample(seq.total); robot.snap(); st.sync();
  const bp = st.pose('base'), result = [];
  for (const b of BLADES) {
    const q = st.pose(b.id), h = bladeHoles();
    const hole = { x: q.p.x + rot(h.pivot.x, h.pivot.z, q.yaw).x, z: q.p.z + rot(h.pivot.x, h.pivot.z, q.yaw).z };
    const slot = { x: q.p.x + rot(h.slot.x, h.slot.z, q.yaw).x, z: q.p.z + rot(h.slot.x, h.slot.z, q.yaw).z };
    const P = PART.pivots[b.pivot], pr = rot(P.x, P.z, bp.yaw), D = drivePin(b.pivot), dr = rot(D.x, D.z, bp.yaw);
    const ePivot = Math.hypot(hole.x - bp.p.x - pr.x, hole.z - bp.p.z - pr.z), eSlot = Math.hypot(slot.x - bp.p.x - dr.x, slot.z - bp.p.z - dr.z);
    const layer = q.p.y - bp.p.y;
    result.push({ id: b.id, pivotErr: +ePivot.toFixed(5), slotErr: +eSlot.toFixed(5), layerTop: +layer.toFixed(3) });
    if (ePivot > 0.005 || eSlot > 0.005) failures.push({ mode, blade: b.id, ePivot, eSlot });
  }
  const tops = result.map(r => r.layerTop); assert.deepEqual([...tops].sort((a, b) => a - b), tops, `${mode}: stack order`);
  const cv = st.pose('cover'), eCover = Math.hypot(cv.p.x - bp.p.x, cv.p.z - bp.p.z), coverGap = cv.p.y - bp.p.y - PART.cover.t;
  if (eCover > 0.01 || Math.abs(coverGap) > 1e-6 || Math.abs(cv.yaw - bp.yaw) > 0.01 * D2R) failures.push({ mode, cover: { eCover, coverGap } });
  assert(bp.p.distanceTo(new THREE.Vector3(TESTER_SEAT.x, TESTER_SEAT.y, TESTER_SEAT.z)) < 1e-6, `${mode}: product loaded into tester`);
  const prevHome = eng ? ngPocket(0) : pocket('finished', usedIndex('finished', SPEC.k - 1));
  assert(st.pose('prev').p.distanceTo(prevHome) < 1e-6, `${mode}: previous product in ${eng ? 'NG tray' : 'finished tray'}`);
  assert.equal(st.state.tester.clamp, 1, `${mode}: tester clamped at cycle end`);
  if (ng) assert.equal(st.state.loc.L2x, 'bin', 'NG double blade rejected');
  // 電測：測完（含鬆開）才輪到手臂來取；判定結果與情境一致；循環首尾治具狀態連續
  const unload = seq.steps.find(x => x.station === 6), done = testerState(unload.start, eng, 0);
  if (!(TEST.free <= unload.start)) failures.push({ mode, test: 'not finished before unload', end: TEST.free, unload: unload.start });
  assert.equal(done.result, eng ? -1 : 1, `${mode}: electrical test result`);
  assert.equal(done.clamp, 0, `${mode}: tester released before unload`);
  assert.equal(done.log.length, TEST.n, `${mode}: ${TEST.n} pulses logged`);
  assert.equal(done.log[TEST.n - 1].cmd, '開', `${mode}: window open after last pulse`);
  // PIN 治具接電：壓制後兩支彈簧針頂端對準金手指（xz 偏差 ≤ 0.3、間隙 ≤ 0.02），壓制塊壓在金手指座頂面；手臂來取時壓制塊已抬起
  assert(TEST.free <= unload.start, `${mode}: pin fixture released before unload`);
  assert.equal(done.press, 0, `${mode}: hold-down raised at unload`);
  seq.sample(TEST.start + 0.05); scene.updateMatrixWorld(true);
  const pinCheck = (() => {
    const box = o => new THREE.Box3().setFromObject(o), pads = [], tips = [];
    st.parts.prev.traverse(m => { if (m.isMesh && m.name === 'gold-finger') pads.push(box(m)); });
    scene.getObjectByName('tester').traverse(m => { if (m.isMesh && m.name === '彈簧針') tips.push(box(m)); });
    const seat = box(st.parts.prev.getObjectByName('gold-finger-seat')), hold = box(scene.getObjectByName('pin-hold').children.find(m => m.name === '壓制塊'));
    const c = b => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
    const pairs = pads.map(p => tips.reduce((a, t) => (Math.hypot(c(t).x - c(p).x, c(t).z - c(p).z) < Math.hypot(c(a).x - c(p).x, c(a).z - c(p).z) ? t : a)));
    return { pads: pads.length, pins: tips.length,
      xzErr: +Math.max(...pads.map((p, i) => Math.hypot(c(pairs[i]).x - c(p).x, c(pairs[i]).z - c(p).z))).toFixed(3),
      pinGap: +Math.max(...pads.map((p, i) => p.min.y - pairs[i].max.y)).toFixed(3),
      holdGap: +(hold.min.y - seat.max.y).toFixed(3) };
  })();
  if (pinCheck.pads !== 2 || pinCheck.pins !== 2 || pinCheck.xzErr > 0.3 || pinCheck.pinGap < 0 || pinCheck.pinGap > 0.02 || pinCheck.holdGap < 0 || pinCheck.holdGap > 0.02) failures.push({ mode, pins: pinCheck });
  const test = { pins: pinCheck, seconds: +(TEST.end - TEST.start).toFixed(2), contact: +TEST.start.toFixed(2), free: +TEST.free.toFixed(2), slack: +(unload.start - TEST.free).toFixed(2), log: done.log.map(x => `${x.n}${x.cmd}${Math.round(x.light * 100)}%${x.ok ? '' : ' NG'}`).join(' ') };
  report.push({ mode, steps: seq.steps.length, cycle: +seq.total.toFixed(2), maxError: +maxError.toFixed(5), worst, maxForce, placement, blades: result, cover: { centerErr: +eCover.toFixed(5), seatedGap: +coverGap.toFixed(6) }, test, framing });

  // ---- 連續播放 ----
  let time = 0, elapsed = 0, wait = 0, frame = seq.sample(0), maxTrack = 0, iteration = 0; robot.snap(); st.sync();
  const dt = .005;
  while (time < seq.total && elapsed < seq.total * 4) {
    const e = robot.error(), s = frame.step, end = s.start + s.dur;
    const blocked = (time >= end - 1e-7 || ((s.contact || s.near) && e.position > .5)) && (e.position > .05 || e.angle > .2);
    if (blocked) { wait += dt; if (wait > 5) { failures.push({ mode, continuous: true, action: s.action, time, ...e }); break; } }
    else { wait = 0; time = time >= end - 1e-7 ? Math.min(seq.total, end + 1e-6) : Math.min(end, time + dt); frame = seq.sample(time >= end - 1e-7 && time <= end ? Math.max(s.start, end - 1e-8) : time); }
    robot.update(dt); st.sync(); elapsed += dt;
    if (s.near || s.contact) maxTrack = Math.max(maxTrack, e.position);
    if (++iteration % 50 === 0) { const hit = collisions(s.near || s.contact); if (hit.length) failures.push({ mode, continuous: true, action: s.action, time: +time.toFixed(2), collision: hit }); }
  }
  report.push({ mode, continuous: true, planned: +seq.total.toFixed(2), elapsed: +elapsed.toFixed(2), maxTrackErrorNear: +maxTrack.toFixed(3) });
  if (time < seq.total && !failures.some(f => f.continuous && f.mode === mode)) failures.push({ mode, continuous: true, time, reason: 'did not finish' });
}

/**
 * 全料格手臂掃掠：每一個使用中的格在取料高度與移動高度的姿態，以及往返目的地的 PTP 關節插值（每段 16 等分），
 * 手臂本體（J1 以下全部網格：大臂、前臂、馬達蓋、花鍵軸、工具頭與下視相機）不得超出外罩內面（側板、後板，
 * 前板下緣以上），也不得進入固定設備（keepout）、手臂基座柱與後出線管。
 * 路線：本體盤 → 組裝治具；葉片盤、遮光板盤 → 上視相機；電測治具 →（成品盤前排經過上視相機上方）→ 成品盤／電測 NG 盤 → 組裝治具。
 * 每格 yaw 0 或 180° 其中一個全程無干涉即算通過（工具對稱）；A 列 J2 < 0、B 列 J2 > 0，電測 NG 盤兩種手肘都要過。
 */
function armSweep({ scene, robot, cell }) {
  scene.updateMatrixWorld(true);
  const E = LAYOUT.encl, W = { side: E.x - 1, back: E.z0 + 1, front: E.z1 - 1, frontY: LAYOUT.table + 130 };
  const obstacles = cell.keepout.map(m => [m.name, new THREE.Box3().setFromObject(m)]);
  const col = new THREE.Box3().setFromObject(robot.clearanceParts.arm[0]); col.max.y -= 1;   // 頂面是 J1 安裝面
  obstacles.push(['手臂基座', col]);
  robot.root.traverse(o => { if (o.name === 'robot rear cable outlet') obstacles.push(['後出線管', new THREE.Box3().setFromObject(o)]); });
  const j1g = robot.clearanceParts.arm[1].parent, moving = [];
  const visible = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const under = (o, g) => { for (let p = o; p; p = p.parent) if (p === g) return true; return false; };
  robot.root.traverse(o => { if (o.isMesh && visible(o) && !o.material.transparent && o.geometry?.attributes?.position && under(o, j1g)) moving.push(o); });
  const vtx = new THREE.Vector3(), mb = new THREE.Box3();
  const clear = { side: Infinity, back: Infinity, front: Infinity };
  let trial = { ...clear }; const where = {};
  function hits() {
    robot.apply(); robot.root.updateMatrixWorld(true);
    const out = [];
    for (const m of moving) {
      mb.setFromObject(m);
      const pos = m.geometry.attributes.position, cand = obstacles.filter(([, b]) => mb.intersectsBox(b));
      // 外罩間隙：外接盒離牆 30 mm 內才逐頂點量（旋轉後的外接盒偏大）
      if (W.side - Math.max(-mb.min.x, mb.max.x) < 30 || mb.min.z - W.back < 30 || (mb.max.y > W.frontY && W.front - mb.max.z < 30))
        for (let i = 0; i < pos.count; i++) {
          vtx.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          trial.side = Math.min(trial.side, W.side - Math.abs(vtx.x)); trial.back = Math.min(trial.back, vtx.z - W.back);
          if (vtx.y > W.frontY) trial.front = Math.min(trial.front, W.front - vtx.z);
        }
      const wall = Math.max(-mb.min.x, mb.max.x) > W.side || mb.min.z < W.back || (mb.max.z > W.front && mb.max.y > W.frontY);
      if (!wall && !cand.length) continue;
      for (let i = 0; i < pos.count; i++) {
        vtx.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        if (Math.abs(vtx.x) > W.side || vtx.z < W.back || (vtx.z > W.front && vtx.y > W.frontY)) { out.push('外罩'); break; }
        const b = cand.find(([, k]) => k.containsPoint(vtx)); if (b) { out.push(b[0]); break; }
      }
    }
    return out;
  }
  const ikAt = (tool, p, y, el, yaw) => { robot.setElbow(el); const c = robot.ik(tool, new THREE.Vector3(p.x, y, p.z), yaw); return c && !c.unreachable && Math.sign(c.j2) === el ? c : null; };
  const anyYaw = (tool, p, el) => ikAt(tool, p, LAYOUT.travel, el, 0) || ikAt(tool, p, LAYOUT.travel, el, Math.PI);
  const J = ['j1', 'j2', 'd3', 'j4'], set = c => { for (const j of J) robot.q[j] = c[j]; };
  function leg(a, b, tool) {
    robot.setTools({ [tool]: 1 });
    const e = { ...b, j4: a.j4 + Math.atan2(Math.sin(b.j4 - a.j4), Math.cos(b.j4 - a.j4)) };
    for (let k = 1; k < 16; k++) { for (const j of J) robot.q[j] = a[j] + (e[j] - a[j]) * k / 16; const h = hits(); if (h.length) return h; }
    return [];
  }
  const up = { x: LAYOUT.upCam.x, z: LAYOUT.upCam.z }, nest = NEST_SEAT, tester = TESTER_SEAT;
  const route = { base: ['T3', [nest]], small: ['T1', [up]], large: ['T1', [up]], cover: ['T2', [up]] };
  const T = [];
  for (const kind of Object.keys(TRAYS)) for (const d of ['A', 'B']) for (let i = 0; i < pocketCount(kind); i++) if (pocketUsed(kind, i, d)) T.push({ kind, name: `${TRAYS[kind].name} ${d}#${i + 1}`, p: pocket(kind, i, d), el: d === 'A' ? -1 : 1 });
  for (let i = 0; i < LAYOUT.ngTray.cols * LAYOUT.ngTray.rows; i++) for (const el of [-1, 1]) T.push({ kind: 'ng', name: `電測 NG 盤 #${i + 1}（J2 ${el < 0 ? '<' : '>'} 0）`, p: ngPocket(i), el });
  let poses = 0, viaCount = 0; const bad = [];
  for (const t of T) {
    const tool = route[t.kind]?.[0] || 'T3';
    let ok = false, why = '不可達';
    for (const yaw of [0, Math.PI]) {
      robot.setTools({ [tool]: 1 }); trial = { side: Infinity, back: Infinity, front: Infinity };
      const a = ikAt(tool, t.p, t.p.y, t.el, yaw), b = ikAt(tool, t.p, LAYOUT.travel, t.el, yaw);
      if (!a || !b) continue;
      let h = [];
      for (const c of [a, b]) { set(c); h.push(...hits()); poses++; }
      // 路線：取料點上方 ↔ 目的地（成品盤／NG 盤是電測治具 → 格 → 組裝治具，前排經過上視相機上方）
      const chain = route[t.kind] ? [b, ...route[t.kind][1].map(p => anyYaw(tool, p, t.el))]
        : (() => { const via = t.kind !== 'ng' && viaUpCam(t.p) ? [anyYaw('T3', up, t.el)] : []; if (via.length) viaCount++; return [anyYaw('T3', tester, t.el), ...via, b, ...via, anyYaw('T3', nest, t.el)]; })();
      if (chain.some(c => !c)) { why = '目的地不可達'; continue; }
      for (let k = 1; k < chain.length && !h.length; k++) { h = leg(chain[k - 1], chain[k], tool); poses += 15; }
      if (!h.length) { ok = true; for (const k in clear) if (trial[k] < clear[k]) { clear[k] = trial[k]; where[k] = t.name; } break; }
      why = [...new Set(h)].join('、');
    }
    if (!ok) bad.push({ armSweep: t.name, hit: why });
  }
  // 反向測試：成品盤 A#41（前排角落）不經過上視相機上方時，電測治具 → 該格的插值必須被抓到（前臂掃出前板）
  {
    const p = pocket('finished', 40, 'A'), b = ikAt('T3', p, LAYOUT.travel, -1, 0), a = anyYaw('T3', tester, -1);
    const caught = !!(a && b) && leg(a, b, 'T3').includes('外罩');
    if (!caught) bad.push({ armSweep: '反向測試', hit: '成品盤 A#41 不走經過點時沒有抓到前板干涉' });
  }
  robot.setElbow(-1); robot.setTools({});
  failures.push(...bad);
  return { targets: T.length, poses, via: viaCount, failed: bad.length, clearance: Object.fromEntries(Object.entries(clear).map(([k, v]) => [k, +v.toFixed(1)])), closest: where };
}

// ---- 客戶放料規劃：使用中的料格（內側欄留空，cell.js 的 SKIP_INNER）、電測 NG 盤與電測治具都搆得到，且符合保守判定 ----
// 保守判定（2026-12-10）：料格在 ±10 mm 內任一方向偏移（9 點）、取料高度與移動高度，J1／J2 都離極限 ≥ 10°。
// 留空的格也算一次，記下其中幾格不符合（留空的理由）。
{
  const scene = new THREE.Scene(), st = createStation(scene, {}), { robot } = st, tools = { base: 'T3', finished: 'T3', cover: 'T2', small: 'T1', large: 'T1' };
  const CONS = { joint: 10, tol: 10 }, OFF = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [.7071, .7071], [.7071, -.7071], [-.7071, .7071], [-.7071, -.7071]];
  const targets = [];
  // A 列用 J2 < 0 的手肘、B 列用鏡像的 J2 > 0；中央的電測 NG 盤與電測治具兩種手肘都要搆得到
  for (const kind of Object.keys(TRAYS)) for (const d of ['A', 'B']) for (let i = 0; i < pocketCount(kind); i++) targets.push([`${TRAYS[kind].name} ${d}#${i + 1}`, tools[kind], pocket(kind, i, d), d === 'A' ? [-1] : [1], pocketUsed(kind, i, d)]);
  for (let i = 0; i < LAYOUT.ngTray.cols * LAYOUT.ngTray.rows; i++) targets.push([`電測 NG 盤 #${i + 1}`, 'T3', ngPocket(i), [-1, 1], true]);
  targets.push(['電測治具', 'T3', new THREE.Vector3(TESTER_SEAT.x, TESTER_SEAT.y, TESTER_SEAT.z), [-1, 1], true]);
  let n = 0, minMargin = Infinity, worstReach = '', used = 0, skipped = 0, skippedBelow = 0;
  const byTray = {}, flipYaw = {};
  const margin = c => Math.min(SCARA.limits.j1[1] - Math.abs(c.j1) / D2R, SCARA.limits.j2[1] - Math.abs(c.j2) / D2R);
  // 三支工具（夾爪、圓吸嘴、四點吸墊）轉 180° 對稱：每格取 yaw 0 或 180° 中餘裕較大的（180° 取放時零件相對工具也轉 180°，放料時一併換算）
  for (const [name, tool, p, elbows, inUse] of targets) for (const elbow of elbows) {
    robot.setElbow(elbow);
    let best = null, bestYaw = 0;
    for (const yaw of [0, Math.PI]) {
      let m = Infinity;
      for (const [ox, oz] of OFF) for (const y of [p.y, LAYOUT.travel]) {
        const c = robot.ik(tool, new THREE.Vector3(p.x + ox * CONS.tol, y, p.z + oz * CONS.tol), yaw); n++;
        if (!c || c.unreachable || Math.sign(c.j2) !== elbow || c.d3 < 0 || c.d3 > SCARA.limits.d3[1]) { m = -Infinity; break; }
        m = Math.min(m, margin(c));
      }
      if (best === null || m > best) { best = m; bestYaw = yaw; }
    }
    if (!inUse) { skipped++; if (best < CONS.joint) skippedBelow++; continue; }
    used++;
    if (best < CONS.joint) { failures.push({ reach: name, elbow, conservativeMargin: best === -Infinity ? 'unreachable' : +best.toFixed(1) }); continue; }
    const tray = name.replace(/#\d+$/, '').trim(); byTray[tray] = Math.min(byTray[tray] ?? Infinity, best);
    if (bestYaw) flipYaw[tray] = (flipYaw[tray] || 0) + 1;
    if (best < minMargin) { minMargin = best; worstReach = name; }
  }
  robot.setElbow(-1);
  report.push({ armSweep: armSweep({ scene, robot, cell: st.cell }) });
  report.push({ reachChecks: n, targets: used, skippedPockets: skipped, skippedBelowConservative: skippedBelow, conservative: CONS, minJointMargin: +minMargin.toFixed(1), worstReach,
    marginByTray: Object.fromEntries(Object.entries(byTray).map(([k, v]) => [k, +v.toFixed(1)])), yaw180: flipYaw });
}
const out = { date: new Date().toISOString().slice(0, 10), report, failures };
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
if (failures.length) process.exitCode = 1;
