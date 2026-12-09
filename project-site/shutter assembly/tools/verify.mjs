// 驗證（OK、示意疊片 NG、示意前一顆電測 NG 三種流程）：
// 1. 全部步驟代表時刻的 TCP 可達性（PTP 檢查終點）與關節限位；兩列料盤（客戶放料規劃，各 5 盤）所有料格、電測治具與電測 NG 盤都搆得到。
// 2. 任意倒退／跳站的狀態與 TCP 目標一致。
// 3. 工具對固定結構（治具槽壁、推塊、上視環形光、離子風嘴、NG 盒、抽屜、手臂基座、外罩）的碰撞；
//    接近與接觸步驟只允許工具尖端（吸盤、夾指）進入產品與料盤包絡；移動中夾持的零件也不得碰撞。
// 4. 組裝結果：4 片葉片的樞軸孔與長孔對準銷（容差 0.005 mm）、疊放順序（小→大→大→小）、遮光板對正且放到底、本顆在電測治具上、
//    前一顆依電測結果在成品盤或電測 NG 盤；電測（2.6 V、0.04／0.5 s、6 次）在手臂來取之前就測完並鬆開。
// 5. 每次取像時被拍物完整在相機視野內。
// 6. 連續播放（實際限速＋到位等待，每 0.25 秒做一次碰撞檢查）。
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
globalThis.document = { createElement: () => ({ width: 1024, height: 512, getContext: () => ({ fillRect() {}, fillText() {} }) }) };
const { createStation } = await import('../web/js/station.js');
const { createSequence, SPEC, nestPose, TEST, testerState } = await import('../web/js/sequence.js');
const { TRAYS, pocket, pocketCount, LAYOUT, TESTER_SEAT, ngPocket } = await import('../web/js/cell.js');
const { BLADES, PART, WIRE, bladeHoles, drivePin } = await import('../web/js/product.js');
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
  const prevHome = eng ? ngPocket(0) : pocket('finished', SPEC.k - 1);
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
  // 治具內整線：插合時接頭在導線槽中心、被拉線叉與探針頭夾住（間隙 ≤ 0.15），探針伸入外殼；手臂來取時機構全部退開
  assert(TEST.free <= unload.start, `${mode}: wire mechanism retracted before unload`);
  for (const k of ['gather', 'fork', 'pull', 'mate']) assert.equal(done[k], 0, `${mode}: ${k} retracted at unload`);
  seq.sample(TEST.start + 0.05); scene.updateMatrixWorld(true);
  const wireCheck = (() => {
    const box = o => new THREE.Box3().setFromObject(o), conn = box(st.parts.prev.getObjectByName('harness-connector'));
    const fork = [], probe = [];
    scene.getObjectByName('wire-fork').traverse(m => { if (m.isMesh && m.name === '拉線叉') fork.push(box(m)); });
    scene.getObjectByName('probe').traverse(m => { if (m.isMesh) probe.push(box(m)); });
    const head = probe.reduce((a, b) => (b.max.y - b.min.y > a.max.y - a.min.y ? b : a));   // 探針頭本體（最高的那塊）
    const pinTip = Math.max(...probe.map(b => b.max.x));
    const seatZ = TESTER_SEAT.z + WIRE.z, cz = (conn.min.z + conn.max.z) / 2;
    return { forkGap: +(Math.min(...fork.map(b => b.min.x)) - conn.max.x).toFixed(3), probeGap: +(conn.min.x - head.max.x).toFixed(3), pinDepth: +(pinTip - conn.min.x).toFixed(3), zErr: +Math.abs(cz - seatZ).toFixed(3) };
  })();
  if (Math.abs(wireCheck.forkGap) > 0.15 || wireCheck.probeGap < 0 || wireCheck.probeGap > 0.15 || wireCheck.pinDepth < 0.8 || wireCheck.zErr > 0.05) failures.push({ mode, wire: wireCheck });
  const test = { wire: wireCheck, seconds: +(TEST.end - TEST.start).toFixed(2), wireIn: +TEST.start.toFixed(2), free: +TEST.free.toFixed(2), slack: +(unload.start - TEST.free).toFixed(2), log: done.log.map(x => `${x.n}${x.cmd}${Math.round(x.light * 100)}%${x.ok ? '' : ' NG'}`).join(' ') };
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

// ---- 客戶放料規劃：兩列料盤所有料格、電測 NG 盤與電測治具都搆得到（取料高度與移動高度；yaw 0、±90°、180°） ----
{
  const scene = new THREE.Scene(), { robot } = createStation(scene, {}), tools = { base: 'T3', finished: 'T3', cover: 'T2', small: 'T1', large: 'T1' };
  const targets = [];
  // A 列用 J2 < 0 的手肘、B 列用鏡像的 J2 > 0；中央的電測 NG 盤與電測治具兩種手肘都要搆得到
  for (const kind of Object.keys(TRAYS)) for (const d of ['A', 'B']) for (let i = 0; i < pocketCount(kind); i++) targets.push([`${TRAYS[kind].name} ${d}#${i + 1}`, tools[kind], pocket(kind, i, d), d === 'A' ? [-1] : [1]]);
  for (let i = 0; i < LAYOUT.ngTray.cols * LAYOUT.ngTray.rows; i++) targets.push([`電測 NG 盤 #${i + 1}`, 'T3', ngPocket(i), [-1, 1]]);
  targets.push(['電測治具', 'T3', new THREE.Vector3(TESTER_SEAT.x, TESTER_SEAT.y, TESTER_SEAT.z), [-1, 1]]);
  let n = 0, minMargin = Infinity, worstReach = '';
  const byTray = {};
  // 三支工具（夾爪、圓吸嘴、四點吸墊）轉 180° 對稱：每格只要 yaw 0 或 180° 其中一個能維持該列手肘就算搆得到
  // （180° 取放時零件相對工具也轉 180°，放料時一併換算）。另記需要 180° 的格數。
  const flipYaw = {};
  for (const [name, tool, p, elbows] of targets) for (const elbow of elbows) for (const y of [p.y, LAYOUT.travel]) {
    robot.setElbow(elbow);
    let best = null, bestYaw = 0;
    for (const yaw of [0, Math.PI]) {
      const c = robot.ik(tool, new THREE.Vector3(p.x, y, p.z), yaw); n++;
      if (!c || c.unreachable || Math.sign(c.j2) !== elbow) continue;
      const m = Math.min(SCARA.limits.j1[1] - Math.abs(c.j1) / D2R, SCARA.limits.j2[1] - Math.abs(c.j2) / D2R, SCARA.limits.d3[1] - c.d3, c.d3);
      if (!best || m > best) { best = m; bestYaw = yaw; }
    }
    if (best === null) { failures.push({ reach: name, y, elbow }); continue; }
    const tray = name.replace(/#\d+$/, '').trim(); byTray[tray] = Math.min(byTray[tray] ?? Infinity, best);
    if (bestYaw && y === p.y) flipYaw[tray] = (flipYaw[tray] || 0) + 1;
    if (best < minMargin) { minMargin = best; worstReach = name; }
  }
  robot.setElbow(-1);
  report.push({ reachChecks: n, targets: targets.length, minJointMargin: +minMargin.toFixed(1), worstReach, marginByTray: Object.fromEntries(Object.entries(byTray).map(([k, v]) => [k, +v.toFixed(1)])), yaw180: flipYaw });
}
const out = { date: new Date().toISOString().slice(0, 10), report, failures };
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
if (failures.length) process.exitCode = 1;
