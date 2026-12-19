// 焊接管束（core/physics/rope.js 烘焙，web/js/hose.js）的線長與間隙檢查，四個方案各跑一次（每 DT 秒取樣、逐節點）：
//   1. 線長：整段循環的最大伸長率 ≤ 3%（core physics 檢查也查；這裡另外記每段自由彎的長度、兩端最遠距離與肘部最大轉角）
//   2. 下垂：每段自由彎低於兩端釘點中較低者的最大距離；整段最低點離地 > 0
//   3. 桶內：管束外緣與襯裡（含人孔頸，tank.js wallAt）的最小距離 > 0；焊道區（環縫上下 40 mm、縱縫兩側 40 mm）另記
//   4. 熱風口：焊條、焊帶熔接時（熱風開）管束外緣與 TCP 的最小距離 ≥ HOT_GAP
//   5. 手臂：rope.js 不算管束和手臂的碰撞，所以量「自由彎進入手臂連桿、手腕、快換盤或夾著的工具多深」（方塊、圓柱用實際形狀）：
//      - 夾到（失敗）：相鄰節點同時進入兩個部件（例如上臂與前臂）各 > PINCH_TOL，而且兩者之間的關節（例如 J3）正在轉動；
//      - 壓進（失敗）：手臂與載具都靜止（前後 SETTLE 秒內沒有動作）時，管束中心線進入部件（深度 > 管半徑）連續 ≥ RESTING 秒——
//        不是甩動或加速度造成的，是走線本身不對；
//      - 夾到、壓進都不算動畫超速的段落（前 OVERSPEED 秒內任一軸超過額定轉速：動畫比實機快，甩動不代表實機），這些另外記；
//      - 碰觸（只記錄）：其餘的短暫接觸（載具加速、甩動把自由彎甩到手臂上；實機會被手臂擋住，護套耐磨）
//   6. 彎曲半徑：相鄰三節點外接圓半徑的最小值（只記錄；節點間距 20 mm，最小可量 10 mm，實機以軟管規格另查）
// 結果寫 review/hose-physics.json
//   node --import ../../core/tools/register.mjs tools/verify-hose.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { ropeSampler } from '@core/physics/rope.js';
import { createProject } from '../web/js/project.js';
import { wallAt } from '../web/js/tank.js';
import { LINER_R } from '../web/js/spec.js';
import { HOSE } from '../web/js/hose.js';
import { JOINT_SPEED as VS068_SPEED } from '@core/models/robots/denso-vs068.js';
import { JOINT_SPEED as COBOTTA_SPEED } from '@core/models/robots/denso-cobotta-pro900.js';

const DT = .2, HOT_GAP = 40, PINCH_TOL = 3, SEAM_BAND = 40, STRETCH_TOL = .03, RESTING = 1, SETTLE = 1, OVERSPEED = .5;
const out = { ok: true, hose: { radius: HOSE.radius, seg: HOSE.seg, bend: HOSE.bend, damping: HOSE.damping, slack: HOSE.slack, bendR: HOSE.bendR, dt: HOSE.dt, substeps: HOSE.substeps }, plans: {} };
const r1 = v => Math.round(v * 10) / 10;

// 點 q（世界）到網格實際形狀的有號距離（> 0 在外面）：方塊、圓柱用幾何參數，其他用局部外框
const inv = new THREE.Matrix4(), lq = new THREE.Vector3(), sc = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();
function signedDist(m, q) {
  inv.copy(m.matrixWorld).invert(); lq.copy(q).applyMatrix4(inv);
  m.matrixWorld.decompose(_p, _q, sc); const s = Math.min(Math.abs(sc.x), Math.abs(sc.y), Math.abs(sc.z));
  const g = m.geometry, P = g.parameters || {};
  if (g.type === 'CylinderGeometry') {
    const r = Math.max(P.radiusTop, P.radiusBottom), h = P.height / 2, dr = Math.hypot(lq.x, lq.z) - r, dy = Math.abs(lq.y) - h;
    return (dr > 0 || dy > 0 ? Math.hypot(Math.max(dr, 0), Math.max(dy, 0)) : Math.max(dr, dy)) * s;
  }
  let hx, hy, hz, cx = 0, cy = 0, cz = 0;
  if (g.type === 'BoxGeometry') { hx = P.width / 2; hy = P.height / 2; hz = P.depth / 2; }
  else { if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; hx = (b.max.x - b.min.x) / 2; hy = (b.max.y - b.min.y) / 2; hz = (b.max.z - b.min.z) / 2; cx = (b.max.x + b.min.x) / 2; cy = (b.max.y + b.min.y) / 2; cz = (b.max.z + b.min.z) / 2; }
  const dx = Math.abs(lq.x - cx) - hx, dy = Math.abs(lq.y - cy) - hy, dz = Math.abs(lq.z - cz) - hz;
  return (dx > 0 || dy > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0)) : Math.max(dx, dy, dz)) * s;
}
const solid = m => { if (!m.isMesh || !m.geometry) return false; for (let p = m; p; p = p.parent) if (p.userData.fx || p.userData.routingHardware) return false; return m.geometry.type !== 'PlaneGeometry'; };
const nameOf = m => m.name || m.parent?.name || m.geometry.type;

for (const plan of ['roll', 'dual', 'turntable', 'cobot']) {
  const scene = new THREE.Scene(), p = createProject({ scene, plan }), failures = [], rows = [];
  for (const h of p.hoses.list) {
    const cell = h.cell, rope = h.rope, at = ropeSampler(rope), N = rope.nodes, R = rope.radius, name = rope.spec.name, j = cell.W.arm.j;
    const pinnedIdx = rope.spec.anchors.map(a => Math.round(a.at * rope.spec.segments)), pinned = new Set(pinnedIdx);
    // 自由彎：相鄰釘點之間有空檔的區段（肘部、手腕）
    const loops = []; for (let k = 0; k + 1 < pinnedIdx.length; k++) if (pinnedIdx[k + 1] - pinnedIdx[k] > 1) loops.push({ a: pinnedIdx[k], b: pinnedIdx[k + 1], sag: 0 });
    const free = [...Array(N).keys()].filter(i => !pinned.has(i));
    // 手臂部件與所屬關節（相對轉動的單位）；夾著的工具算 J6
    const bodies = [cell.W.arm.root, j.j1, j.j2, j.j3, j.j4, j.j5, j.j6];
    const bodyOf = m => { for (let q = m; q; q = q.parent) { const i = bodies.indexOf(q); if (i >= 0) return i; } return 6; };
    const armMeshes = []; cell.W.arm.root.traverse(m => { if (solid(m)) armMeshes.push({ m, body: bodyOf(m), name: nameOf(m) }); });
    const toolMeshes = Object.fromEntries(Object.entries(p.tools).map(([k, t]) => { const a = []; t.root.traverse(m => { if (solid(m)) a.push({ m, body: 6, name: `${k}:${nameOf(m)}` }); }); return [k, a]; }));
    const q = new THREE.Vector3(), l = new THREE.Vector3(), tcp = new THREE.Vector3();
    let liner = { gap: Infinity }, seam = { gap: Infinity }, hot = { gap: Infinity }, touch = { depth: -Infinity }, pinch = null, floorGap = Infinity, bend = { r: Infinity }, contacts = 0;
    let touchTime = 0, overTouch = 0, overTime = 0, normalTouch = 0, stillTouch = 0, run = 0, longest = { dur: 0 }, resting = null;
    for (let t = 0; t <= p.total + 1e-9; t += DT) {
      p.apply(t); scene.updateMatrixWorld(true);
      const pts = at(t), ts = p.timeline.sample(t)[cell.pf + 'tool'], TR = p.timeline.tracks;
      const armStep = TR[cell.pf + 'arm'].active(t);
      // 動畫超速：前 OVERSPEED 秒內任一軸超過額定轉速（數值微分，度 → rad/s）
      const rated = p.meta.arm === 'vs068' ? VS068_SPEED : COBOTTA_SPEED, AT = TR[cell.pf + 'arm'];
      const over = [0, .1, .2, .3, .4, .5].filter(dt => dt <= OVERSPEED).some(dt => { const a = AT.sample(Math.max(0, t - dt - .05)), b = AT.sample(t - dt + .05); return Object.keys(rated).some(k => Math.abs(b[k] - a[k]) / .1 * Math.PI / 180 > rated[k]); });
      const turning = (a, b) => !!armStep && ['j1', 'j2', 'j3', 'j4', 'j5', 'j6'].slice(Math.min(a, b), Math.max(a, b)).some(k => Math.abs(armStep.end[k] - armStep.initial[k]) > .1);
      const still = [0, SETTLE / 2, SETTLE].every(dt => !['arm', 'carrier', 'load'].some(k => TR[cell.pf + k].active(Math.max(0, t - dt))));
      cell.W.tcp.getWorldPosition(tcp);
      const heating = ts.fx > .5 && (ts.held === 'rod' || ts.held === 'belt');
      const parts = [...armMeshes, ...(ts.held && toolMeshes[ts.held] ? toolMeshes[ts.held] : [])].filter(x => x.m.visible);
      for (let i = 0; i < N; i++) {
        q.fromArray(pts[i]);
        floorGap = Math.min(floorGap, q.y - R);
        // 桶內：每一線的桶都量（桶旋轉座標，焊道跟著桶轉）
        for (const c of p.cells) {
          l.copy(q); c.tank.spin.worldToLocal(l);
          const w = wallAt(l.y); if (!w) continue;
          const r = Math.hypot(l.x, l.z); if (r > w[1] + 50) continue;          // 桶外
          const gap = w[0] - r - R;
          if (gap < liner.gap) liner = { gap, t: r1(t), node: i, y: Math.round(l.y) };
          if (gap < 0) contacts++;
          const ang = Math.atan2(l.z, l.x);
          const nearSeam = p.seams.some(S => S.kind === 'circ' ? Math.abs(l.y - S.y) < SEAM_BAND : l.y > S.y0 - SEAM_BAND && l.y < S.y1 + SEAM_BAND && Math.abs(Math.atan2(Math.sin(ang - S.theta), Math.cos(ang - S.theta))) * LINER_R < SEAM_BAND);
          if (nearSeam && gap < seam.gap) seam = { gap, t: r1(t), node: i, y: Math.round(l.y) };
        }
        if (heating) { const d = q.distanceTo(tcp) - R; if (d < hot.gap) hot = { gap: d, t: r1(t), node: i, tool: ts.held }; }
      }
      // 自由彎進入手臂：每個節點記最深的部件（分關節）
      let deepest = 0, deepAt = null; const hits = new Map();       // node → Map(body → depth)
      for (const i of free) {
        q.fromArray(pts[i]);
        for (const x of parts) {
          const d = R - signedDist(x.m, q); if (d <= PINCH_TOL) continue;
          if (!hits.has(i)) hits.set(i, new Map()); const hb = hits.get(i); hb.set(x.body, Math.max(hb.get(x.body) ?? 0, d));
          if (d > deepest) { deepest = d; deepAt = { node: i, part: x.name }; }
          if (d > touch.depth) touch = { depth: d, t: r1(t), node: i, part: x.name };
        }
      }
      // 夾到：相鄰節點（含自己）同時碰到兩個不同關節的部件
      if (!pinch && armStep && !over) for (const [i, hb] of hits) {
        const near = new Map(hb); for (const k of [i - 1, i + 1]) for (const [b, d] of hits.get(k) ?? []) near.set(b, Math.max(near.get(b) ?? 0, d));
        const bs = [...near.keys()];
        if (bs.some(a => bs.some(b => b > a && turning(a, b)))) { pinch = { t: r1(t), node: i, bodies: [...near.keys()].map(b => ['基座', 'J1', '上臂', '前臂', 'J4', 'J5', 'J6／工具'][b]) }; break; }
      }
      if (hits.size && over) { overTouch = Math.max(overTouch, deepest); overTime += DT; }
      if (hits.size && !over) normalTouch = Math.max(normalTouch, deepest);
      if (hits.size && still) stillTouch = Math.max(stillTouch, deepest);
      if (hits.size) { touchTime += DT; run += DT; if (run > longest.dur) longest = { dur: r1(run), t: r1(t) }; } else run = 0;
      if (deepest > R && still && !over) { resting = resting ?? { from: t, ...deepAt }; if (t - resting.from + DT >= RESTING && !resting.fail) resting.fail = { ...resting, dur: r1(t - resting.from + DT), depth: r1(deepest) }; }
      else if (resting && !resting.fail) resting = null;
      // 下垂：每段自由彎
      for (const L of loops) { const lo = Math.min(pts[L.a][1], pts[L.b][1]); for (let i = L.a + 1; i < L.b; i++) L.sag = Math.max(L.sag, lo - pts[i][1]); }
      for (let i = 1; i + 1 < N; i++) {
        const a = new THREE.Vector3().fromArray(pts[i - 1]), b = new THREE.Vector3().fromArray(pts[i]), c = new THREE.Vector3().fromArray(pts[i + 1]);
        const ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a), area = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).length() / 2;
        const rr = area > 1e-6 ? ab * bc * ca / (4 * area) : Infinity;
        if (rr < bend.r) { const L = loops.find(x => i >= x.a && i <= x.b); bend = { r: rr, t: r1(t), node: i, at: L ? (L === loops[0] ? '肘部' : '手腕') : '夾段', j3: r1(AT.sample(t).j3), j5: r1(AT.sample(t).j5) }; }
      }
    }
    const restingFail = resting?.fail ?? null;
    const row = {
      name, length: h.info.length, segments: h.info.segments, pinned: h.info.pinned, elbow: { ...h.info.elbow, sag: r1(loops[0]?.sag ?? 0) }, wrist: { ...h.info.wrist, sag: r1(loops[1]?.sag ?? 0) },
      maxStretch: rope.stats.maxStretch, minY: rope.stats.minY, floorGap: r1(floorGap),
      linerGap: { ...liner, gap: r1(liner.gap) }, seamGap: Number.isFinite(seam.gap) ? { ...seam, gap: r1(seam.gap) } : null,
      hotAirGap: Number.isFinite(hot.gap) ? { ...hot, gap: r1(hot.gap) } : null,
      arm: { touchDepth: Number.isFinite(touch.depth) ? { ...touch, depth: r1(touch.depth) } : null, touchSeconds: r1(touchTime), longestTouch: longest, overspeedDepth: r1(overTouch), overspeedSeconds: r1(overTime), normalDepth: r1(normalTouch), stillDepth: r1(stillTouch), pinch, resting: restingFail },
      minBend: { ...bend, r: r1(bend.r) }, hash: rope.stats.hash,
    };
    if (row.maxStretch > STRETCH_TOL) failures.push(`${name}：最大伸長 ${(row.maxStretch * 100).toFixed(1)}% 超過 3%（自由彎太短）`);
    if (liner.gap < 0) failures.push(`${name}：碰到襯裡／人孔頸 ${contacts} 個取樣點（最深 ${r1(-liner.gap)} mm，t=${liner.t} s，桶座標 y=${liner.y}）`);
    if (floorGap < 0) failures.push(`${name}：碰到地面（${r1(floorGap)} mm）`);
    if (hot.gap < HOT_GAP) failures.push(`${name}：熱風開時離 TCP 只有 ${r1(hot.gap)} mm（< ${HOT_GAP} mm，t=${hot.t} s）`);
    if (pinch) failures.push(`${name}：t=${pinch.t} s 節點 ${pinch.node} 同時碰到${pinch.bodies.join('與')}（被夾到）`);
    if (restingFail) failures.push(`${name}：中心線壓進 ${restingFail.part} ${restingFail.depth} mm 持續 ${restingFail.dur} s（t=${r1(restingFail.from)} s 起；走線要改）`);
    rows.push(row);
    console.log(`${plan} ${name}：線長 ${row.length} mm（肘 ${row.elbow.length}、腕 ${row.wrist.length}）伸長 ${(row.maxStretch * 100).toFixed(2)}%、下垂 肘 ${row.elbow.sag}／腕 ${row.wrist.sag} mm、離地 ${row.floorGap} mm、襯裡 ${row.linerGap.gap} mm、焊道區 ${row.seamGap?.gap ?? '—'} mm、熱風口 ${row.hotAirGap?.gap ?? '—'} mm、` +
      `碰觸手臂 ${row.arm.touchSeconds} s（最長 ${row.arm.longestTouch.dur} s、最深 ${row.arm.touchDepth?.depth ?? 0} mm ${row.arm.touchDepth?.part ?? ''} t=${row.arm.touchDepth?.t ?? '—'}）（動畫超速段 ${row.arm.overspeedSeconds} s、最深 ${row.arm.overspeedDepth} mm；其餘最深 ${row.arm.normalDepth} mm；手臂與載具靜止時最深 ${row.arm.stillDepth} mm）、夾到 ${pinch ? '有' : '無'}、彎曲半徑 ≥ ${row.minBend.r} mm（${row.minBend.at}，J3 ${row.minBend.j3}°、J5 ${row.minBend.j5}°）`);
  }
  out.plans[plan] = { ok: !failures.length, total: r1(p.total), hoses: rows, failures };
  if (failures.length) { out.ok = false; console.log(failures.map(f => '  ✗ ' + f).join('\n')); }
}

mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/hose-physics.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(out.ok ? 'PASS' : 'FAIL');
process.exit(out.ok ? 0 : 1);
