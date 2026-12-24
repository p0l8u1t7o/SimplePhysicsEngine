// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」；數字都在 spec.js、排程在 sequence.js。
// 參數：process 後段設備每塊加工秒數（預設 20）；trays 示範盤數（預設 2）；vision '0' 是對照組：關掉相機定位與補償，料件應該會擦到凹槽邊緣（檢查用，不是可以交付的情境）。
import * as THREE from 'three';
import { floor } from '@core/geom/environment.js';
import { floorText } from '@core/geom/shapes.js';
import { panelFoup, panelLoadPort, LOAD_PORT } from '@core/models/panel.js';
import { tagPart } from '@core/models/parts.js';
import { reachByEnvelope } from '@core/robot/reach.js';
import { SPEC, val, layoutOf, TRAY, TINE, G0, D2R, slotSpare, budget, compose, inverse, edgeGap, optics, loadedMass, trayMass, pieceMass } from './spec.js';
import { finishPort } from './finish-detail.js';
import { createPanelRobot, ARM } from './panel-robot.js';
import { createEfem, createAgv } from './cell.js';
import { createStage, createBench, createTool } from './station.js';
import { createScara, nozzleAt, YAW } from './scara.js';
import { createTray, createPiece } from './tray.js';
import { buildSequence, STATIONS, INTERLOCKS, trayError } from './sequence.js';
import { bakeSlip } from './physics.js';

export { STATIONS };

export async function createProject({ scene, process = val(SPEC.tool.process), trays = val(SPEC.tray.demo), vision = '1', physics: withPhysics = true } = {}) {
  process = +process; trays = Math.max(1, Math.min(6, +trays)); vision = String(vision) !== '0';
  const L = { ...layoutOf(), process };
  const Q = buildSequence(L, { trays, vision }), { tl } = Q;
  floor(scene, { size: [8200, 6600], center: [300, 200], cell: 250 });
  const cell = createEfem(scene, L), stage = createStage(scene, L), bench = createBench(scene, L), tool = createTool(scene, L), scara = createScara(scene, L), robot = createPanelRobot(L); scene.add(robot.root);
  const lp = L.lpX.map((x, k) => { const m = panelLoadPort.create({ size: +L.size, label: `LP${k + 1}`, name: `load port ${k + 1}` }); m.root.position.x = x; scene.add(m.root); return tagPart(m, 'P-00443'); });
  const foup = [0, 1].map(k => { const m = panelFoup.create({ size: +L.size, slots: L.slots, pitch: L.foup.pitch, name: `foup ${k + 1}` }); m.root.userData.noBom = '載具由載具製造商提供（展示用），不列入本機成本'; scene.add(m.root); return m; });
  lp.forEach((port, i) => finishPort(port, foup[i]));
  const agv = [0, 1].map(k => createAgv(scene, `agv ${k + 1}`, L));
  const bag = name => { const g = new THREE.Group(); g.name = name; g.userData.cableHost = false; scene.add(g); return g; };
  const trayBox = bag('trays'), pieceBox = bag('pieces');
  const tray = Array.from({ length: trays }, (_, i) => createTray(trayBox, i)), pieces = tray.map((_, i) => TRAY.pockets.map((_, k) => createPiece(pieceBox, `piece ${i + 1}-${k + 1}`)));
  const zone = new THREE.Group(); zone.name = 'floor marks'; scene.add(zone); floorText(zone, ['AGV 走道（示意）'], 0, L.agvZ - 640, 1500, 180, { rot: Math.PI }); floorText(zone, ['EFEM'], -300, L.efem.z1 + 230, 700, 160, { rot: Math.PI }); floorText(zone, ['後段製程設備（示意）'], L.tool.x, L.tool.z1 + 230, 1300, 160, { rot: Math.PI });

  const phys = withPhysics ? await bakeSlip(tl, L) : null, SLIP_MAX = 1;     // 持盤滑移門檻 mm（示意）

  // ---------------------------------------------------------------- 套用時間 t：畫面只由 t 決定
  const V = { slot: null }, stage0 = { x: L.stage.x, z: L.stage.z, r: YAW }, chuck = { x: L.tool.x, z: L.tool.load, r: YAW };
  const FLOOR = TRAY.floor + .06, pieceT = val(SPEC.piece.t);                // 料件底面畫高 0.06 mm，和槽底不重合
  function foupPose(k, s) {
    const a = s['agv' + (k + 1)], p = s['lp' + (k + 1)];
    if (s['foup' + (k + 1)].loc === 'agv') return [a.x, a.fork - L.foup.baseY, L.agvZ + a.ext];
    const [x, y, z] = lp[k].foupPos(p.dock); return [L.lpX[k] + x, y, z];
  }
  // Tray 盤的平面姿態與底面高度（含偏差）
  function trayPose(i, s) {
    const P = s['p' + (i + 1)]; let b, y;
    if (P.loc === 'src' || P.loc === 'dst') { const k = P.loc === 'src' ? 0 : 1, f = foupPose(k, s); y = f[1] + L.foup.slotY(i); b = { x: f[0], z: f[2] + L.foup.panelZ, r: 0 }; }
    else if (P.loc === 'st') { b = stage0; y = L.stage.y; }
    else { const q = robot.pose(s.robot, P.loc); b = { x: q.x, z: q.z, r: q.rot }; y = q.y; }
    return { ...compose(b, { x: P.x, z: P.z, r: P.r }), y };
  }
  // 料件的平面姿態與底面高度
  function piecePose(i, k, s, T = trayPose(i, s)) {
    const w = s[`w${i + 1}_${k + 1}`];
    if (w.loc === 'noz') return { ...compose(s.noz, w), y: s.noz.y - pieceT };
    if (w.loc === 'chuck') return { ...compose({ ...chuck, z: L.tool.work + (L.tool.load - L.tool.work) * s.mc.out }, w), y: L.tool.y + .06 };
    return { ...compose(compose(T, TRAY.pockets[k]), w), y: T.y + FLOOR };
  }
  const sample = t => { const s = tl.sample(t); s.L = L; s.noz = nozzleAt(L.scara, s.scara); return s; };
  // 吸嘴帶著料件、而且料件底面低於槽口時，料件四個角到槽邊的最小間隙（用實際姿態算，不是抄誤差預算）
  function pocketGap(s) {
    for (let i = 0; i < trays; i++) if (s['p' + (i + 1)].loc === 'st') for (let k = 0; k < TRAY.n; k++) {
      if (s[`w${i + 1}_${k + 1}`].loc !== 'noz') continue;
      const T = trayPose(i, s), p = piecePose(i, k, s, T); if (p.y >= T.y + TRAY.h || p.z > L.stage.z + 300) return null;
      return { i, k, gap: edgeGap(compose(inverse(compose(T, TRAY.pockets[k])), p)) };
    }
    return null;
  }
  const scraped = new Map();                                                 // 對照組：哪一塊在什麼時間擦到槽邊
  if (!vision) for (const w of Q.pocketTime) for (let u = 0; u <= 1; u += .1) { const s = sample(w.from + (w.to - w.from) * u - (u === 1 ? 1e-6 : 0)), g = pocketGap(s); if (g && g.gap < 0) { const key = g.i * TRAY.n + g.k; if (!scraped.has(key)) scraped.set(key, w.from); } }
  function apply(t) {
    const s = sample(t);
    for (const k of [0, 1]) {
      const a = s['agv' + (k + 1)], p = s['lp' + (k + 1)], h = s['e84' + (k + 1)].step, f = foup[k];
      agv[k].set(a); lp[k].set({ ...p, lamps: { present: p.present, placed: p.present, clamped: p.clamp > .99, load: h > 0 && h < 4, unload: h === 4, auto: p.auto, alarm: p.alarm } });
      f.root.position.set(...foupPose(k, s)); f.set({ latch: p.latch });
      const [dy, dz] = lp[k].doorOffset(p); f.door.position.set(0, dy, dz);
    }
    robot.set(s.robot); stage.set(s.stage.vac); scara.set(s.scara, s.cam.down); bench.set(s.cam.up); tool.set(s.mc);
    for (let i = 0; i < trays; i++) {
      const T = trayPose(i, s); tray[i].position.set(T.x, T.y, T.z); tray[i].rotation.y = T.r;
      for (let k = 0; k < TRAY.n; k++) { const p = piecePose(i, k, s, T), o = pieces[i][k], key = i * TRAY.n + k; o.root.position.set(p.x, p.y, p.z); o.root.rotation.y = p.r; o.set(s[`w${i + 1}_${k + 1}`].done > .5, scraped.has(key) && t >= scraped.get(key)); }
    }
    const bad = scraped.size && t >= Math.min(...scraped.values());
    cell.tower.setLamps({ red: !!bad, amber: false, green: t > Q.moveStart && t < Q.robotDone });
    const g = pocketGap(s), r = s.robot; Object.assign(V, { state: s, edge: g, slot: r.th < 5 && Math.max(r.A, r.B) > L.home + 60 ? Math.max(0, Math.round((r.y + (r.A > L.home + 60 ? L.hands.A : L.hands.B) - L.lpH - L.foup.slot1) / L.foup.pitch)) : null });
    V.active = tray.findIndex((_, i) => s['p' + (i + 1)].loc === 'st');
    V.measure = Q.measure.filter(m => m.t <= t).at(-1) ?? null;
    return s;
  }

  // ---------------------------------------------------------------- 空間與能力檢核
  // 沿排程找料件進出每一個凹槽時對槽邊的最小間隙
  function edgeGaps(step = .02) {
    let min = Infinity, at = null; const rows = [];
    for (const w of Q.pocketTime) {
      let low = Infinity; const from = vision ? w.clear ?? w.from : w.from;                       // 取料時從置中完成後開始算；微抬與置中那段的間隙由料件送來時的位置決定
      for (let t = from; t < w.to; t += step) { const g = pocketGap(sample(t)); if (g) low = Math.min(low, g.gap); }
      rows.push({ ...w, gap: low }); if (low < min) { min = low; at = w; }
    }
    return { min, at, rows };
  }
  // fork 進出槽位對上方 Tray 盤、對下方 Tray 盤或盒底的最小間隙
  function forkGaps() {
    let up = Infinity, down = Infinity; const F = val(SPEC.robot.forkT);
    for (const st of tl.tracks.robot.steps) {
      if (st.initial.th > 5 || st.end.th > 5) continue;
      for (let k = 0; k <= 12; k++) {
        const s = sample(st.start + st.dur * k / 12 - (k === 12 ? 1e-6 : 0)), r = s.robot;
        for (const [id, loc] of [['A', 'src'], ['B', 'dst']]) {
          if (r[id] < L.reachLP - L.panel.panelD) continue; const top = r.y + L.hands[id], held = tray.some((_, i) => s['p' + (i + 1)].loc === id), upper = top + (held ? TRAY.h : 0);
          down = Math.min(down, top - F - (L.lpH + 38));
          for (let i = 0; i < trays; i++) if (s['p' + (i + 1)].loc === loc) { const b = L.lpH + L.foup.slotY(i); if (b >= top - 1) { if (Math.abs(st.end.y - st.initial.y) < 1e-6) up = Math.min(up, b - upper); } else down = Math.min(down, top - F - (b + TRAY.h)); }
        }
      }
    }
    return { up, down };
  }
  const mass = loadedMass(), empty = val(SPEC.foup.empty6), full = empty + L.slots * mass;
  function layoutChecks() {
    const c = val(SPEC.robot.clearance), out = [], lim = robot.limits, f1 = v => v.toFixed(1), f2 = v => v.toFixed(2);
    for (const [name, k, id, r] of [['LP1 來源盒', 0, 'A', L.reachLP], ['LP2 目的盒', 1, 'B', L.reachLP]]) {
      const pts = Array.from({ length: L.slots }, (_, i) => ({ name: `${name} 第 ${i + 1} 槽`, pos: [L.lpX[k], L.lpH + L.foup.slotY(i) - L.hands[id], L.robotZ - r] }));
      const bad = reachByEnvelope({ base: [L.lpX[k], 0, L.robotZ], rMin: lim.rMin, rMax: lim.rMax, yMin: lim.y[0], yMax: lim.y[1] }, pts).filter(q => !q.ok);
      out.push({ group: '可達', name: `面板機器人：${name} ${L.slots} 槽`, ok: !bad.length, value: `伸出 ${f1(r)}／${f1(lim.rMax)} mm`, note: bad.length ? bad.map(b => b.name).join('、') : `升降軸 ${f1(pts[0].pos[1])}～${f1(pts.at(-1).pos[1])} mm，全部到得了` });
    }
    out.push(...reachByEnvelope({ base: [L.lpX[1], 0, L.robotZ], rMin: lim.rMin, rMax: lim.rMax, yMin: lim.y[0], yMax: lim.y[1] }, [{ name: '面板機器人：Tray 平台（上手高度）', pos: [L.stage.x, L.stage.y - L.hands.A, L.stage.z] }, { name: '面板機器人：Tray 平台（下手高度）', pos: [L.stage.x, L.stage.y, L.stage.z] }]));
    const far = Q.reach.reduce((a, b) => b.r > a.r ? b : a), deep = Math.max(...Q.reach.map(q => q.d3)), j1 = Q.reach.map(q => q.j1 / D2R), fold = Math.max(...Q.reach.map(q => q.j2 / D2R));
    out.push({ group: '可達', name: 'SCARA：全部取放點與拍照點', ok: !Q.miss.length && far.r <= far.max - 20 && deep <= 200, value: `最遠 ${f1(far.r)}／${far.max} mm`, note: Q.miss.length ? '到不了：' + Q.miss.join('、') : `J1 ${f1(Math.min(...j1))}～${f1(Math.max(...j1))}°（限制 ±130°）、J2 最大 ${f1(fold)}°、Z 最深 ${f1(deep)}／200 mm` });
    const spare = slotSpare(L.foup.pitch), s25 = slotSpare(25), fg = forkGaps();
    out.push({ group: '間隙', name: `Tray 盤高 ${TRAY.h} mm 在槽距 ${L.foup.pitch} mm 的餘裕`, ok: spare >= 0, value: `${f1(spare)} mm`, note: `槽距 25 mm 只剩 ${f1(s25)} mm，所以不用 12 槽` });
    out.push({ group: '間隙', name: 'fork 進出槽位的最小間隙（上／下）', ok: Math.min(fg.up, fg.down) >= c - 1e-6, value: `${Number.isFinite(fg.up) ? f1(fg.up) : '—'}／${f1(fg.down)} mm`, note: `門檻 ${c} mm，沿排程計算` });
    const e = edgeGaps(), B = budget(), B0 = budget(undefined, false), keep = val(SPEC.err.margin);
    out.push({ group: '邊緣間隙', name: `料件進出凹槽對槽邊的最小間隙（${Q.pocketTime.length} 次取放）`, ok: e.min >= keep, value: `${f2(e.min)} mm`, note: e.min >= keep ? `門檻 ${keep} mm；依示範誤差沿排程計算，負值代表擦到` : `第 ${e.at.tray + 1} 盤第 ${e.at.k + 1} 塊擦到槽邊` });
    out.push({ group: '邊緣間隙', name: `誤差預算：最壞情況補償後的餘裕（單邊間隙 ${val(SPEC.tray.gap)} mm）`, ok: B.left >= keep, value: `${f2(B.left)} mm`, note: `各項直接相加 ±${f2(B.worst)} mm、統計值 ±${f2(B.rss)} mm；沒有相機補償是 ±${f2(B0.worst)} mm，一定會擦到` });
    const oD = optics(val(SPEC.cam.downF)), oU = optics(val(SPEC.cam.upF)), [fw, fh] = val(SPEC.cam.fov), room = Math.min((fw - val(SPEC.piece.l)) / 2, (fh - val(SPEC.piece.w)) / 2);
    out.push({ group: '視覺', name: '一張拍完整塊料件（視野對料件的單邊餘量）', ok: room >= 3, value: `${f1(room)} mm`, note: `視野 ${fw}×${fh} mm、${oD.px.toFixed(3)} mm/px；工作距離 下視 ${oD.wd.toFixed(0)}、上視 ${oU.wd.toFixed(0)} mm` });
    const swing = Math.min(L.robotZ - L.swing - 125, L.reachST - L.panel.panelD / 2 - L.swing, L.table.x0 - (L.lpX[1] + 60 + 120));
    out.push({ group: '間隙', name: 'Tray 盤迴轉對門機構、平台、SCARA 架台', ok: swing >= val(SPEC.gap.swing), value: `${f1(swing)} mm`, note: `迴轉半徑 ${f1(L.swing)} mm；門檻 ${val(SPEC.gap.swing)} mm（示意）` });
    out.push({ group: '間隙', name: '下手 Tray 盤對上手懸臂', ok: 45 - TRAY.h >= val(SPEC.gap.swing), value: `${f1(45 - TRAY.h)} mm` });
    out.push({ group: '載重', name: 'FOUP 滿載 vs Load Port 載台額定', ok: full <= val(SPEC.loadPort.rated), value: `${f1(full)}／${val(SPEC.loadPort.rated)} kg`, note: `空盒 ${empty} kg＋6 盤；額定為假設值` });
    out.push({ group: '載重', name: '滿載 Tray 盤＋fork vs 每臂額定', ok: mass + val(SPEC.robot.forkMass) <= val(SPEC.robot.rated), value: `${f1(mass + val(SPEC.robot.forkMass))}／${val(SPEC.robot.rated)} kg`, note: `盤 ${f2(trayMass())} kg＋料件 ${TRAY.n}×${f2(pieceMass())} kg；材質為假設` });
    out.push({ group: '載重', name: '料件＋吸嘴＋相機 vs SCARA 可搬', ok: pieceMass() + val(SPEC.scara.tool) <= val(SPEC.scara.rated), value: `${f1(pieceMass() + val(SPEC.scara.tool))}／${val(SPEC.scara.rated)} kg` });
    const aMax = Q.carry, mu = val(SPEC.robot.mu) * G0;
    out.push({ group: '滑移', name: aMax <= mu ? '持盤最大加速度低於摩擦上限（沒有真空也不滑）' : '持盤加速度超過摩擦上限：需真空保持', ok: aMax <= mu, value: `${(aMax / 1000).toFixed(2)}／${(mu / 1000).toFixed(2)} m/s²`, note: 'μ 為假設值' });
    if (phys) out.push({ group: '滑移', name: '物理模擬：沒有真空時 Tray 盤相對 fork 的滑移（上料／下料）', ok: Math.max(phys.results.pick, phys.results.place) <= SLIP_MAX && phys.results.control > 10, value: `${phys.results.pick}／${phys.results.place} mm`, note: `門檻 ${SLIP_MAX} mm，模擬解析度約 0.7 mm；對照組（1.6 倍速）${phys.results.control >= L.panel.panelW ? '整盤滑落' : `滑 ${phys.results.control} mm`}` });
    out.push({ group: '節拍', name: '單塊節拍（同一盤內）', ok: true, value: `${Q.cycle.toFixed(1)} s`, note: `加工 ${process} s＋門與載台 ${f1(Q.busy - process)} s＋取放與定位 ${f1(Q.exchange)} s` });
    out.push({ group: '節拍', name: '產能', ok: true, value: `${Math.round(3600 * TRAY.n / Q.trayTime)} 塊／h`, note: '含換盤時間' });
    out.push({ group: '節拍', name: `一盤 ${TRAY.n} 塊／滿盒 ${L.slots} 盤`, ok: true, value: `${Q.trayTime.toFixed(0)} s／${(Q.boxTime / 60).toFixed(0)} 分`, note: `動畫示範 ${trays} 盤，全程 ${tl.total.toFixed(0)} s` });
    out.push({ group: '佔地', name: 'EFEM 寬 × 深 × 高', ok: true, value: `${L.efem.x1 - L.efem.x0} × ${L.efem.z1} × ${L.efem.h} mm`, note: '不含凸出在前方的 Load Port、AGV 走道與後段設備' });
    return out;
  }
  apply(0);
  const has = (m, re) => { for (let o = m; o; o = o.parent) if (re.test(o.name)) return true; return false; };
  const pair = (a, b, x, y) => (has(a, x) && has(b, y)) || (has(b, x) && has(a, y));
  // 加密取樣：料件在凹槽內每 0.04 s 一次（擦到槽邊才抓得到），兩支手臂移動中每 0.08 s 一次（擺動只有零點幾秒，0.25 s 會跳過）
  const every = (from, to, h) => Array.from({ length: Math.ceil((to - from) / h) }, (_, j) => +(from + h / 2 + j * h).toFixed(3));
  const moves = [...tl.tracks.scara.steps, ...tl.tracks.robot.steps].filter(st => st.dur > .05 && Object.keys(st.end).some(k => Math.abs(st.end[k] - st.initial[k]) > 1e-3));
  const sampleTimes = [...new Set([...Q.pocketTime.flatMap(w => every(w.from, w.to, .04)), ...moves.flatMap(st => every(st.start, st.start + st.dur, .08))])];
  return {
    total: tl.total, cycleTime: Q.cycle, timeline: tl, apply, layoutChecks, stationStart: tl.stationStart, layout: L, sequence: null, plan: Q, view: V, vision,
    physics: phys?.list ?? null, physicsResults: phys?.results ?? null, trayError,
    robot, scara, lp, foup, agv, tray, pieces, stage, bench, tool, cell, edgeGaps, forkGaps, scraped, interlocks: s => INTERLOCKS.filter(r => r.when(s) && !r.ok(s)), arm: ARM, loadPort: LOAD_PORT, mass, full, tine: TINE,
    focusTarget: () => { const s = V.state, i = V.active; if (i >= 0) { const k = pieces[i].findIndex((_, k) => s[`w${i + 1}_${k + 1}`].loc !== 'tray'); return k >= 0 ? pieces[i][k].root : tray[i]; } const m = tray.findIndex((_, k) => ['A', 'B'].includes(s['p' + (k + 1)].loc)); return m >= 0 ? tray[m] : foup[0].root; },
    verify: {
      dt: .25, sampleTimes,
      skip: o => o.name === 'floor marks',
      thresholds: { pieces: { tol: .05, dist: .03, area: 25 } },               // 料件：穿進任何東西 0.05 mm 就算（槽邊單邊間隙只有 0.5 mm，不能用預設的 2 mm）
      allow: [
        { why: 'Tray 盤放在 FOUP 支撐上（只限支撐片與盤底）', test: (a, b) => pair(a, b, /^tray base$/, /^foup support$/) },
        { why: 'Tray 盤放在 fork 的吸附墊上（只限吸附墊，不含 fork 本體）', test: (a, b) => pair(a, b, /^tray base$/, /^arm [AB] pad$/) },
        { why: 'Tray 盤放在平台的吸盤與支撐墊上', test: (a, b) => pair(a, b, /^tray base$/, /^stage (chuck pad|pad)$/) },
        { why: 'FOUP 底板落在 Load Port 定位銷、夾持爪上', test: (a, b) => pair(a, b, /^foup base plate$/, /^lp (kinematic pin|clamp hook)$/) },
        { why: 'FOUP 底板由 AGV 移載叉承托', test: (a, b) => pair(a, b, /^foup base plate$/, /^agv fork arm$/) },
        { why: 'FOUP 門由 Load Port 的吸盤與 latch key 承接', test: (a, b) => pair(a, b, /^foup door|^foup latch/, /^lp (door cup|latch blade)$/) },
      ],
      envelope: ['panel robot', 'scara'],
    },
  };
}
