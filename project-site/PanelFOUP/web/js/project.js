// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」；數字在 spec.js、排程在 sequence.js。
// 參數：size '510'（510×515 用 FOUP，預設）｜'600'；ng ''（預設，全部 OK）｜'dim'（第 2 個殼體尺寸 NG）｜'leak'（第 2 顆氣密 NG）。
import * as THREE from 'three';
import { floor } from '@core/geom/environment.js';
import { reachByIK } from '@core/robot/reach.js';
import { SPEC, val, layoutOf, UNITS, ZONES, G0 } from './spec.js';
import { createSet } from './items.js';
import { createRobots, ARMS } from './tools.js';
import { createZ1, createZ2, createCarrier } from './front.js';
import { expandRepeats } from './trim.js';
import { createZ3, createZ4, createTray, createSite } from './back.js';
import { buildSequence, GRASP, INTERLOCKS, STATIONS, SETS } from './sequence.js';
import { JOINTS } from './kit.js';
import { bakeSlip } from './physics.js';

export { STATIONS, UNITS, ZONES };

export async function createProject({ scene, headless = false, size = '510', ng = '', physics: withPhysics = true } = {}) {
  size = String(size); const L = layoutOf({ size }), idx = [0, 1, 2];
  floor(scene, { size: [25000, 18000], center: [6400, 2900], cell: 1000 });
  expandRepeats(headless);
  const site = createSite(scene, L), z1 = createZ1(scene, L), z2 = createZ2(scene, L), z3 = createZ3(scene, L), z4 = createZ4(scene, L), robots = createRobots(scene, L);
  // 站內設備用到的共用小件（噴桿、風刀、起子、讀碼器…）算在所屬設備的成本裡：沒有自己的元件編號時沿用上層的
  scene.traverse(o => { if (!o.userData.coreModel || o.userData.partRef) return; for (let p = o.parent; p; p = p.parent) if (p.userData?.partRef) { o.userData.partRef = p.userData.partRef; return; } });
  const sets = idx.map(i => createSet(scene, L, i)), cars = idx.map(i => createCarrier(scene, L, i)), trays = idx.map(i => createTray(scene, L, i)), geo = { gripComb: sets[0].gripComb, doorOrigin: sets[0].doorOrigin, combSeat: z3.combSeat, flipMid: z3.flipMid };
  const Q = buildSequence(L, robots, geo, { ng }), { tl } = Q, phys = withPhysics ? await bakeSlip(L) : null;

  // ---------------------------------------------------------------- 工件座：名稱 → Object3D，工件的世界座標就是座的世界座標
  const A = { mS: z1.immS.seat, mD: z1.immD.seat, degS: z1.degS.seat, degD: z1.degD.seat, measS: z1.measS.seat, measD: z1.measD.seat, ngS: z1.ngS.seat, ngD: z1.ngD.seat, flip: z3.flipSeat, ganB: z3.ganBase, ganF: z3.ganFlange, tagSeat: z3.tagSeat, leak: z4.leak.seat, func: z4.func.seat, lp: z4.lpSeat, repair: z4.repair.seat, pack: z4.pack.seat };
  const node = (parent, x = 0, y = 0, z = 0, rx = 0) => { const o = new THREE.Object3D(); o.name = 'seat'; o.position.set(x, y, z); o.rotation.x = rx; parent.add(o); return o; };
  idx.forEach(k => { A['coolS' + k] = z1.coolS[k].seat; A['coolD' + k] = z1.coolD[k].seat; A[`car${k}.s`] = cars[k].s; A[`car${k}.d`] = cars[k].d; A[`tray${k}.f`] = trays[k].seat; A['baseSt' + k] = z3.baseSeat[k]; A['flangeSt' + k] = z3.flangeSeat[k]; const p = L.palletPos(k); A['pal' + k] = node(z4.pallet.root, p[0] - L.pallet.x, p[1], p[2] - L.pallet.z); });
  z3.combSeat.forEach((c, k) => { A['comb' + k] = c.node; });
  const [px, py, pz] = L.st.pack.pos; A.packBase = node(z4.pack.seat); A.lid = node(scene, px, py, pz); A.belt = node(scene, 0, L.H + 32, L.zD, -Math.PI / 2);
  for (const [id, R] of Object.entries(robots)) for (const [g, m] of Object.entries(GRASP(L))) { const o = new THREE.Object3D(); m.decompose(o.position, o.quaternion, o.scale); R.hold.add(o); A[`${id}.${g}`] = o; }
  // 裝到殼體上的零件座（S0、S1、S2 是殼體編號）
  sets.forEach((s, i) => { const c = s.gripComb, q = (n, x, y, z) => { A[`S${i}.${n}`] = node(s.shell, x, y, z); }; q('combR', c[0], c[1], c[2]); q('combL', -c[0], c[1], c[2]); q('base', 0, 0, 0); q('flange', 0, 0, 0); q('door', ...s.doorOrigin); q('gasket', ...s.gasketAt); q('filter', ...s.filterAt); q('tag', z3.tagDx, 12, -60); q('bb', 0, 0, 0); q('bl', 0, L.box.h, 0); });
  const items = []; idx.forEach(k => { const s = sets[k]; items.push(['d' + k, s.door], ['cR' + k, s.combR], ['cL' + k, s.combL], ['b' + k, s.base], ['f' + k, s.flange], ['g' + k, s.gasket], ['fl' + k, s.filter], ['tg' + k, s.tag], ['bb' + k, s.boxBase], ['bl' + k, s.boxLid]); });
  const V = {}, place = (o, on, vis = true) => { o.visible = !!on && !!vis; if (!on) return; const a = A[on]; a.updateWorldMatrix(true, false); a.matrixWorld.decompose(o.position, o.quaternion, o.scale); o.updateMatrixWorld(true); };

  // ---------------------------------------------------------------- 套用時間 t：畫面只由 t 決定
  const lidStand = [z4.lidX, 170 - 4 - py], lidUp = 2 * L.box.h + 40;        // 上蓋：料架 → 抬高 → 箱體上方 → 蓋下
  function apply(t) {
    const s = tl.sample(t); s.L = L; V.state = s;
    z1.immS.set(s.immS.o); z1.immD.set(s.immD.o); z1.degS.set(s.degS.v); z1.degD.set(s.degD.v); z1.measS.set(s.measS); z1.measD.set(s.measD); for (const k of idx) { z1.coolS[k].set(s['cS' + k].v); z1.coolD[k].set(s['cD' + k].v); const c = s['car' + k], y = s['tray' + k]; cars[k].root.position.set(c.x, c.y, c.z); trays[k].root.position.set(y.x, y.y, L.zA); trays[k].root.rotation.y = y.r * Math.PI; }
    z2.set(s); z3.set(s); z4.set({ ...s, lp: { ...s.lp, lamps: { present: s.lp.who >= 0, placed: s.lp.who >= 0, clamped: s.lp.clamp > .99, load: s.lp.who < 0, unload: false, auto: true, alarm: false } } }); site.setDoor(s.gate.v);
    site.towers.forEach(w => w.setLamps({ green: true, amber: false, red: ng === 'dim' && s.s1.on === 'ngS' }));
    for (const [id, R] of Object.entries(robots)) { R.set(s[id]); if (R.driver) R.driver.position.y = -s.driver.d * R.stroke; }
    const l = s.lid; A.lid.position.set(px + l.x * lidStand[0], py + (l.x > 1e-6 && l.x < 1 - 1e-6 ? lidUp : (l.x > .5 ? L.box.h + lidStand[1] : L.box.h) + l.y * (lidUp - (l.x > .5 ? L.box.h + lidStand[1] : L.box.h))), pz);
    for (const i of idx) place(sets[i].shell, s['s' + i].on, s['s' + i].vis);
    for (const k of idx) { A.belt.position.x = s['d' + k].x; const si = Q.prod[k].si, D = s['d' + k], q = si === null ? null : A[`S${si}.door`]; if (q) { const o = sets[si].doorOrigin, on = s['s' + si].on; let y = 0, z = 0; if (on === 'lp') [y, z] = z4.lp.doorOffset(s.lp); else if (on === 'func') z = s.func.pull * 150; q.position.set(o[0], o[1] + y, o[2] + z); }
      place(sets[k].door, D.on, D.vis); sets[k].foup.set({ latch: D.latch }); for (const m of sets[k].latchParts) m.visible = !!D.parts; }
    for (const [n, o] of items) if (n[0] !== 'd') place(o, s[n].on);
    return s;
  }

  // ---------------------------------------------------------------- 空間與能力檢核
  const kg = { shell: val(SPEC.product.shell) * L.kg, door: val(SPEC.product.door) * L.kg, comb: val(SPEC.product.comb) * L.kg, packed: (val(SPEC.product.empty) + val(SPEC.product.box)) * L.kg }, foup = val(SPEC.product.empty) * L.kg;
  const per = Q.rows.find(r => r.key === Q.bottleneck), f1 = v => v.toFixed(1), staff = Object.values(UNITS).filter(u => u.mode === '人工').length;
  // 夾持重心到法蘭面的距離（mm）、夾持物外形（算手腕力矩用）
  const lever = { shell: D => D + (L.shellTop - 30) / 2, door: D => D + 16, comb: D => D + (L.F.panelD - 80) / 2, packed: D => D + L.box.h / 2 };
  function layoutChecks() {
    const out = [], S = SPEC.robot, save = V.state;
    for (const [id, R] of Object.entries(robots)) {
      const seen = new Map(); for (const p of Q.poses) if (p.id === id) { const k = p.pose.target.toArray().map(Math.round).join() + p.pose.rot.toArray().map(v => v.toFixed(3)).join(); if (!seen.has(k)) seen.set(k, p); }
      const reach = { ...R.reach }, rows = []; for (const p of seen.values()) { const q0 = Object.fromEntries(JOINTS.map(n => [n, R.arm.q[n]])); Object.assign(R.arm.q, Q.rs[id].q0); rows.push(...reachByIK(reach, R.tcp, [{ name: p.name, pos: p.pose.target.toArray(), quaternion: p.pose.rot }], { tol: 1 })); Object.assign(R.arm.q, q0); }
      const bad = rows.filter(r => !r.ok), track = Q.bad[id] ?? []; out.push({ group: '可達', name: `${id}（${R.spec.model}）全部取放點與接近點`, ok: !bad.length && !track.length, value: `${rows.length - bad.length}／${rows.length} 點`, note: bad.length || track.length ? [...bad.map(b => `${b.name} ${b.value}`), ...track].slice(0, 6).join('；') : '逆運動學誤差 ≤ 1 mm；直線路徑的中間點也都解得出來' });
    }
    for (const [id, R] of Object.entries(robots)) {
      const [what, key] = R.spec.carry, m = kg[key], tool = val(S[R.spec.tool]), sum = m + tool, rated = R.spec.fanuc ? R.rating.payload : 13;
      out.push({ group: '負載', name: `${id}：${what}＋夾爪 vs 額定`, ok: sum <= rated, value: `${f1(sum)}／${rated} kg`, note: `${what} ${f1(m)} kg、夾爪 ${tool} kg 都是假設值` });
      const M = (m * lever[key](R.D) + tool * R.D * .5) / 1000 * G0 * val(S.dyn), lim = R.spec.fanuc ? R.rating.moment.j5 : null;
      out.push({ group: '手腕力矩', name: `${id}：J5 力矩（重心離法蘭最遠、手臂水平時）`, ok: lim === null || M <= lim, value: lim === null ? `${f1(M)} N·m（型錄容許值待確認）` : `${f1(M)}／${lim} N·m`, note: `靜態力矩 × 動態係數 ${val(S.dyn)}（假設）；${lim === null ? '元件資料沒有手腕容許力矩，只報數值不判定' : '容許值取自型錄'}` });
      if (!R.spec.cups) continue; const F = R.spec.cups.length * Math.PI * (R.spec.r / 1000) ** 2 * val(S.vacuum) * 1000, need = m * (G0 + val(S.acc)), side = m * val(S.acc) / val(S.mu) + m * G0, k = F / Math.max(need, side);
      out.push({ group: '夾持', name: `${id}：吸附力安全係數（${what}）`, ok: k >= val(S.sf), value: `${f1(k)} 倍`, note: `${R.spec.cups.length} 個 Ø${2 * R.spec.r} mm 吸盤、${val(S.vacuum)} kPa；加速度 ${val(S.acc)} m/s²、摩擦係數 ${val(S.mu)}（假設）；門檻 ${val(S.sf)} 倍` });
    }
    if (phys) { const r = phys.results; out.push({ group: '夾持', name: '殼體在載具上：正常加減速滑移', ok: r.normal <= 1, value: `${r.normal} mm`, note: `剛體模擬；墊塊摩擦係數 ${val(SPEC.move.mu)}（示意），門檻 1 mm` }, { group: '夾持', name: '殼體在載具上：穿梭車急停滑移', ok: r.estop <= r.gap + 1, value: `${r.estop} mm（擋塊間隙 ${r.gap} mm）`, note: `急停 ${val(SPEC.move.stopTime)} s（示意）；沒有擋塊會滑 ${r.control} mm，所以載具與托盤要有擋塊` }); }
    out.push({ group: '負載', name: '成品 FOUP vs Load Port 測試台額定', ok: foup <= val(SPEC.z4.lpRated), value: `${f1(foup)}／${val(SPEC.z4.lpRated)} kg`, note: '額定為假設值' });
    for (const [k, n] of [['coolS', '殼體冷卻整形'], ['coolD', '門冷卻整形'], ['dry', '真空乾燥']]) { const v = Q.visits.filter(x => x.unit === k && x.end !== null), ts = v.flatMap(x => [x.start, x.start + 1e-3]), peak = Math.max(...ts.map(t => v.filter(x => x.start <= t && x.end > t).length)); out.push({ group: '緩衝', name: `${n}：同時在站數 ≤ 工位數`, ok: peak <= UNITS[k].n && Q.rows.find(r => r.key === k).per <= Q.takt + 1e-6, value: `${peak}／${UNITS[k].n} 工位`, note: `每件平均佔 ${f1(Q.rows.find(r => r.key === k).per)} s，線節拍 ${f1(Q.takt)} s` }); }
    out.push({ group: '節拍', name: `瓶頸站：${per.id} ${per.name}`, ok: true, value: `${f1(Q.takt)} s／顆`, note: `core cycleReport：每件佔用 ÷ 並行工位數，扣掉等下一站的時間` });
    out.push({ group: '節拍', name: '線末實際產出間隔（動畫）', ok: Math.abs(Q.lineOut / (ng === 'leak' || ng === 'aoi' ? 2 : 1) - Q.takt) < .15 * Q.takt || ng !== '', value: `${f1(Q.lineOut)} s`, note: ng ? 'NG 情境少一顆，間隔會拉長' : '與瓶頸站的節拍相差 15% 以內' });
    out.push({ group: '產能', name: '設備能力產能（連續生產、未扣稼動損失）', ok: true, value: `${f1(3600 / Q.takt)} 顆／小時`, note: '日產量目標待確認，不和需求比較' });
    // 動線：作業員與手臂底座的距離；在最大伸展內的要有光柵
    const people = { ...z3.people, ...z4.people }, lc = { repair: 1, pack: 1 }; for (const [k, p] of Object.entries(people)) { const q = p.root.position; let gap = Infinity, who = ''; for (const [id, b] of Object.entries(Q.sweep())) { const g = Math.hypot(q.x - robots[id].base.pos[0], q.z - robots[id].base.pos[2]) - b; if (g < gap) { gap = g; who = id; } } const guard = lc[k] === 1; out.push({ group: '動線', name: `${UNITS[k].name}作業員 vs 手臂掃掠範圍`, ok: gap > 0 || guard, value: `${who} ${gap > 0 ? '外' : '內'} ${f1(Math.abs(gap))} mm`, note: guard ? '工作台前有安全光柵，手臂作業與人員作業分時（同一工位的資源互鎖）' : '在實際掃掠半徑之外' }); }
    // 圍籬：手臂底座在圍籬內、作業員在圍籬外（範圍取自 spec.js 的 guard.areas）
    const within = (poly, x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [d, e] = poly[j]; if ((b > z) !== (e > z) && x < (d - a) * (z - b) / (e - b) + a) c = !c; } return c; }, areas = Object.values(L.guard.areas), any = p => areas.some(a => within(a, p[0], p[1]));
    const open = Object.keys(robots).filter(k => !any([L.R[k].pos[0], L.R[k].pos[2]])), caged = Object.entries(people).filter(([, p]) => any([p.root.position.x, p.root.position.z])).map(([k]) => k);
    out.push({ group: '防護', name: '手臂都在圍籬內、作業員都在圍籬外', ok: !open.length && !caged.length, value: `圍籬 ${f1(site.guard.length)} m、維修門 ${site.guard.gates} 處`, note: open.length || caged.length ? `在圍籬外的手臂：${open.join('、') || '無'}；在圍籬內的作業員：${caged.join('、') || '無'}` : '墊圈、濾網站的作業員由跨越梯進出；輸送開口的防護（隧道罩或光柵）與安全距離待風險評估' });
    const C = L.clean, inside = (x, z) => x > C.x0 && x < C.x1 && z > C.z0 && z < C.z1, wrong = []; for (const k of ['R1', 'R2']) if (inside(L.R[k].pos[0], L.R[k].pos[2])) wrong.push(k); for (const k of ['R3', 'R4', 'R5', 'R6']) if (!inside(L.R[k].pos[0], L.R[k].pos[2])) wrong.push(k); for (const [k, p] of Object.entries(people)) if (!inside(p.root.position.x, p.root.position.z)) wrong.push(k);
    const b1 = new THREE.Box3().setFromObject(z1.immD.root).max.z, sw = Q.sweepZ('R1', 'R2'); out.push({ group: '潔淨邊界', name: '一般區的設備與手臂掃掠不越過潔淨牆', ok: !wrong.length && b1 < C.z0 && sw < C.z0, value: `餘 ${f1(C.z0 - Math.max(b1, sw))} mm`, note: wrong.length ? wrong.join('、') : '潔淨牆在 z＝3000；清洗載具只經傳遞窗進無塵室，兩道門互鎖' });
    out.push({ group: '人力', name: '人工站與作業員（D4）', ok: staff === 5, value: `${staff} 站、每站 1 人`, note: '墊圈、濾網、latch 細件、返修、包裝；返修只在 NG 時需要' });
    if (save) apply(V.t ?? 0); return out;
  }
  // 手臂掃掠半徑：沿排程取樣，工具外圍（含工件）離底座軸的最大水平距離
  let sweep = null, zmax = {}; Q.sweep = () => {
    if (sweep) return sweep; sweep = {}; const p = new THREE.Vector3();
    for (const [id, R] of Object.entries(robots)) { let r = 0; zmax[id] = -Infinity; const ext = Math.max(...(R.spec.cups ?? [[60, 60]]).map(c => Math.hypot(...c))), half = { shell: Math.hypot(L.w, L.d) / 2, door: Math.hypot(L.dw, L.dh) / 2, comb: 260, packed: Math.hypot(L.box.w, L.box.d) / 2 }[R.spec.carry[1]]; for (const s of tl.tracks[id].steps) { R.set(s.end); for (const o of [R.tcp, R.arm.j.j3]) { o.getWorldPosition(p); const e = o === R.tcp ? Math.max(ext, half) : 250; r = Math.max(r, Math.hypot(p.x - R.base.pos[0], p.z - R.base.pos[2]) + e); zmax[id] = Math.max(zmax[id], p.z + e); } } sweep[id] = r; } return sweep;
  };
  Q.sweepZ = (...ids) => { Q.sweep(); return Math.max(...ids.map(i => zmax[i])); };
  const applyT = t => { V.t = t; return apply(t); }; applyT(0);

  const has = (m, re) => { for (let o = m; o; o = o.parent) if (re.test(o.name)) return true; return false; }, pair = (a, b, x, y) => (has(a, x) && has(b, y)) || (has(b, x) && has(a, y));
  const PROD = /^(shell|door|comb|base|flange|gasket|filter|rfid|box base|box lid) ?[RL]?\d$/;
  return {
    total: tl.total, cycleTime: Q.takt, timeline: tl, apply: applyT, layoutChecks, stationStart: tl.stationStart, layout: L, sequence: null, plan: Q, view: V, robots, sets, cars, trays, z1, z2, z3, z4, site, kg, sizes: { size, ng, SETS }, ARMS, physics: phys?.list ?? null, physicsResults: phys?.results ?? null,
    interlocks: s => INTERLOCKS.filter(r => r.when(s) && !r.ok(s)),
    focusTarget: () => { const s = V.state, k = idx.find(i => /^(R\d|flip)/.test(s['s' + i].on)) ?? idx.find(i => s['s' + i].vis) ?? 0; return sets[k].shell; },
    verify: {
      dt: 3,
      sampleTimes: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'].flatMap(id => tl.tracks[id].steps.filter(x => x.dur > 0).flatMap(x => { const n = Math.max(1, Math.round(x.dur / (x.motion ? .4 : .15))); return Array.from({ length: n }, (_, i) => +(x.start + x.dur * (i + .5) / n).toFixed(3)); })),   // 手臂動作時加密：點到點每 0.15 s、直線每 0.4 s
      probeTimes: [...new Set(Object.values(tl.tracks).flatMap(k => k.steps.filter(x => x.dur > 0).slice(0, 12).map(x => +(x.start + x.dur * .55).toFixed(2))))],   // 流程將近一小時：每條時間軌的前幾個動作各取一點，才認得出只動幾秒的腔門與氣缸
      skip: o => has(o, /^floor marks$/),
      allow: [
        { why: '作業員是人物示意：同一個人的軀幹與手臂在關節處重疊（不含人對設備、對手臂）', test: (a, b) => ['gasket', 'filter', 'latch', 'repair', 'pack'].some(k => has(a, new RegExp(`^operator ${k}$`)) && has(b, new RegExp(`^operator ${k}$`))) },
        { why: '產品零件之間的組裝接觸（齒排、底板、凸緣、門、墊圈、濾網、RFID、包裝箱裝在殼體上）', test: (a, b) => has(a, PROD) && has(b, PROD) },
      ],
      envelope: Object.keys(robots).map(id => `${id} arm`),
    },
  };
}
