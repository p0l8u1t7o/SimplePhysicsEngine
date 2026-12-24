// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」；數字都在 spec.js、排程在 sequence.js。
// 參數：size '510'（510×515，預設）｜'600'（600×600）；slots 12（槽距 25，預設）｜6（槽距 50）；warp 面板翹曲 ±mm（0、3、12）。
import * as THREE from 'three';
import { floor } from '@core/geom/environment.js';
import { floorText } from '@core/geom/shapes.js';
import { panelFoup, panelLoadPort, LOAD_PORT } from '@core/models/panel.js';
import { tagPart } from '@core/models/parts.js';
import { reachByEnvelope } from '@core/robot/reach.js';
import { SPEC, val, layoutOf, panelMass, warpAt, warpAllow, warpCases, freeGap, need, TINE, G0 } from './spec.js';
import { finishPort } from './finish-detail.js';
import { createPanelRobot, ARM } from './panel-robot.js';
import { createEfem, createAligner, createAgv } from './cell.js';
import { buildSequence, STATIONS, INTERLOCKS } from './sequence.js';
import { bakeSlip } from './physics.js';

export { STATIONS };
const GLASS = new THREE.MeshPhysicalMaterial({ color: 0x8fd0e6, roughness: .06, metalness: 0, transparent: true, opacity: .62, side: THREE.DoubleSide });
const GLASS_BAD = new THREE.MeshPhysicalMaterial({ color: 0xff7a5c, roughness: .1, transparent: true, opacity: .75, side: THREE.DoubleSide });
const CHIP = new THREE.MeshStandardMaterial({ color: 0x3f5661, roughness: .35, metalness: .35 });

// 面板：玻璃薄板；有翹曲時沿 X 彎成拋物線（局部 y＝0 是兩側支撐接觸的底面高度）
function createPanel(L, i, w, bad) {
  const g = new THREE.Group(), { panelW: W, panelD: D } = L.panel, t = val(SPEC.panel.thickness); g.name = `panel ${i + 1}`;
  const bend = (geo, y0) => { const p = geo.attributes.position; for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + y0 + warpAt(w, p.getX(k), W)); geo.computeVertexNormals(); geo.type = 'BufferGeometry'; return geo; };   // 彎過的板不再是方塊：檢查要用實際頂點
  const m = new THREE.Mesh(w ? bend(new THREE.BoxGeometry(W, t, D, 24, 1, 1), t / 2) : new THREE.BoxGeometry(W, t, D), bad ? GLASS_BAD : GLASS); m.name = 'panel glass'; if (!w) m.position.y = t / 2; m.castShadow = m.receiveShadow = true; g.add(m);
  // 表面線路圖樣（貼近上表面的薄層，只供辨識，標為效果不參與檢查）
  const mark = new THREE.Mesh(bend(new THREE.PlaneGeometry(W - 60, D - 60, 24, 1).rotateX(-Math.PI / 2), t + .3), new THREE.MeshStandardMaterial({ color: CHIP.color, roughness: .4, metalness: .3, transparent: true, opacity: .55, alphaMap: grid(), depthWrite: false }));
  mark.name = 'panel pattern'; mark.userData.fx = true; g.add(mark);
  return g;
}
let gridTex = null;
function grid() {
  if (gridTex) return gridTex;
  const n = 64, d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const on = x % 8 && y % 8 ? 230 : 30, k = (y * n + x) * 4; d[k] = d[k + 1] = d[k + 2] = on; d[k + 3] = 255; }
  gridTex = new THREE.DataTexture(d, n, n); gridTex.needsUpdate = true; return gridTex;
}

export async function createProject({ scene, size = '510', slots = 12, warp = 0, control = '', physics: withPhysics = true } = {}) {   // control：'take-rejected' 是檢查用的對照組（超限的片子照取，必須抓得到穿插）
  size = String(size); slots = +slots; warp = +warp;
  const L = layoutOf({ size, slots });
  const Q = buildSequence(L, { warp, takeRejected: control === 'take-rejected' }), { tl } = Q;
  floor(scene, { size: [8200, 5400], center: [300, -300], cell: 250 });
  const cell = createEfem(scene, L), aligner = createAligner(scene, L), robot = createPanelRobot(L); scene.add(robot.root);
  const lp = L.lpX.map((x, k) => { const m = panelLoadPort.create({ size: +size, label: `LP${k + 1}`, name: `load port ${k + 1}` }); m.root.position.x = x; scene.add(m.root); return tagPart(m, 'P-00443'); });
  const foup = [0, 1].map(k => { const m = panelFoup.create({ size: +size, slots, pitch: L.foup.pitch, name: `foup ${k + 1}` }); m.root.userData.noBom = '面板載具由載具製造商提供（展示用），不列入本機成本'; scene.add(m.root); return m; });
  lp.forEach((port, i) => finishPort(port, foup[i]));
  const agv = [0, 1].map(k => createAgv(scene, `agv ${k + 1}`, L));
  const panels = Q.warps.map((w, i) => { const p = createPanel(L, i, w, Q.reject[i]); scene.add(p); return p; });
  const zone = new THREE.Group(); zone.name = 'floor marks'; scene.add(zone); floorText(zone, ['AGV 走道（示意）'], 0, L.agvZ - 640, 1500, 180, { rot: Math.PI }); floorText(zone, ['EFEM'], 370, L.efem.z1 + 330, 700, 160, { rot: Math.PI });

  const phys = withPhysics ? await bakeSlip(tl, L) : null, SLIP_MAX = 1;     // 持片滑移門檻 mm（示意：對位後放片的位置誤差要小於槽寬單邊餘裕）

  // ---------------------------------------------------------------- 套用時間 t：畫面只由 t 決定
  const V = { gapUp: null, gapDown: null, slot: null };
  function foupPose(k, s) {
    const a = s['agv' + (k + 1)], p = s['lp' + (k + 1)];
    if (s['foup' + (k + 1)].loc === 'agv') return [a.x, a.fork - L.foup.baseY, L.agvZ + a.ext];
    const [x, y, z] = lp[k].foupPos(p.dock); return [L.lpX[k] + x, y, z];
  }
  function apply(t) {
    const s = tl.sample(t); s.L = L;
    for (const k of [0, 1]) {
      const a = s['agv' + (k + 1)], p = s['lp' + (k + 1)], h = s['e84' + (k + 1)].step, f = foup[k];
      agv[k].set(a); lp[k].set({ ...p, lamps: { present: p.present, placed: p.present, clamped: p.clamp > .99, load: h > 0 && h < 4, unload: h === 4, auto: p.auto, alarm: p.alarm } });
      f.root.position.set(...foupPose(k, s)); f.set({ latch: p.latch });
      const [dy, dz] = lp[k].doorOffset(p); f.door.position.set(0, dy, dz);
    }
    robot.set(s.robot); aligner.set({ dx: s.align.dx, dz: s.align.dz, rot: s.align.rot, light: s.align.light, scan: s.align.scan, warp: s.align.warp, warpPin: warpAt(s.align.warp, aligner.armX, L.panel.panelW) });
    for (let i = 0; i < panels.length; i++) {
      const P = s['p' + (i + 1)], g = panels[i], tw = warpAt(Q.warps[i], TINE.x, L.panel.panelW);
      let x, y, z, rot = 0;
      if (P.loc === 'src' || P.loc === 'dst') { const k = P.loc === 'src' ? 0 : 1; [x, y, z] = foupPose(k, s); y += L.foup.slotY(i); z += L.foup.panelZ; }
      else if (P.loc === 'al') { x = L.aligner.x; y = L.aligner.y; z = L.aligner.z; rot = -Math.PI / 2; }
      else { const q = robot.pose(s.robot, P.loc); x = q.x; y = q.y - tw; z = q.z; rot = q.rot; }
      // 對位前的偏差（面板自己的座標）：放在對位站時由 XYθ 載台帶著修正
      const D = P.loc === 'al' ? s.align : P, c = Math.cos(rot), n = Math.sin(rot);
      g.position.set(x + D.dx * c + D.dz * n, y, z - D.dx * n + D.dz * c); g.rotation.y = rot + D.rot * Math.PI / 180;
    }
    cell.tower.setLamps({ red: !!s.lp1.alarm, amber: !!s.lp1.alarm, green: t > Q.moveStart && t < Q.robotDone });
    Object.assign(V, liveGap(s)); V.state = s;
    return s;
  }
  // 即時間隙：fork 在盒內時，對上方面板底面與下方面板頂面（或盒底）的最小距離
  const rows = [TINE.x - TINE.w / 2, TINE.x, TINE.x + TINE.w / 2], T = val(SPEC.panel.thickness), F = val(SPEC.robot.forkT);
  const bottom = (i, x) => L.lpH + L.foup.slotY(i) + warpAt(Q.warps[i], x, L.panel.panelW);
  function liveGap(s) {
    const r = s.robot; if (r.th > 5) return { gapUp: null, gapDown: null, slot: null };
    for (const [id, loc] of [['A', 'src'], ['B', 'dst']]) {
      if (r[id] < L.reachLP - L.panel.panelD) continue;
      const top = r.y + L.hands[id], held = panels.findIndex((_, i) => s['p' + (i + 1)].loc === id), here = i => s['p' + (i + 1)].loc === loc;
      const tw = held >= 0 ? warpAt(Q.warps[held], TINE.x, L.panel.panelW) : 0;
      let up = Infinity, down = top - F - (L.lpH + 38), slot = null;
      for (let i = 0; i < panels.length; i++) if (here(i)) for (const x of rows) {
        const above = bottom(i, TINE.x) >= top - 1, b = bottom(i, x), upper = held >= 0 ? top - tw + warpAt(Q.warps[held], x, L.panel.panelW) + T : top;
        if (above) { if (b - upper < up) { up = b - upper; if (held < 0) slot = i; } } else down = Math.min(down, top - F - (b + T));
      }
      if (slot === null) slot = held >= 0 ? held : Math.round((top - L.lpH - L.foup.slot1) / L.foup.pitch);
      return { gapUp: Number.isFinite(up) ? Math.max(0, up) : null, gapDown: down, slot };
    }
    return { gapUp: null, gapDown: null, slot: null };
  }

  // ---------------------------------------------------------------- 空間與能力檢核
  const mass = panelMass(size), empty = val(slots === 6 ? SPEC.foup.empty6 : SPEC.foup.empty12), full = empty + slots * mass, worst = empty + slots * panelMass(size, val(SPEC.foup.thickGlass));
  function minGaps() {                                                      // 沿排程找每一片進出槽位時的最小間隙（用建模的翹曲曲線與 fork 位置算，不是抄公式）
    let up = Infinity, down = Infinity;
    for (const st of tl.tracks.robot.steps) {
      if (!(st.initial.th < 5 && st.end.th < 5)) continue;
      for (let k = 0; k <= 12; k++) {
        const s = tl.sample(st.start + st.dur * k / 12 - (k === 12 ? 1e-6 : 0)), g = liveGap(s);
        if (g.gapDown !== null) down = Math.min(down, g.gapDown);
        // 接觸面板時上間隙必然是 0（承托），只看伸縮中的間隙
        if (g.gapUp !== null && Math.abs(st.end.y - st.initial.y) < 1e-6) up = Math.min(up, g.gapUp);
      }
    }
    return { up, down };
  }
  function layoutChecks() {
    const c = val(SPEC.robot.clearance), out = [], lim = robot.limits, f1 = v => v.toFixed(1), clear = Math.min(...Object.values(minGaps()));
    for (const [name, k, id, r] of [['LP1 來源盒', 0, 'A', L.reachLP], ['LP2 目的盒', 1, 'B', L.reachLP]]) {
      const pts = Array.from({ length: slots }, (_, i) => ({ name: `${name} 第 ${i + 1} 槽`, pos: [L.lpX[k], L.lpH + L.foup.slotY(i) - L.hands[id], L.robotZ - r] }));
      const rr = reachByEnvelope({ base: [L.lpX[k], 0, L.robotZ], rMin: lim.rMin, rMax: lim.rMax, yMin: lim.y[0], yMax: lim.y[1] }, pts), bad = rr.filter(q => !q.ok);
      out.push({ group: '可達', name: `${name} ${slots} 槽取放點`, ok: !bad.length, value: `伸出 ${f1(r)}／${f1(lim.rMax)} mm`, note: bad.length ? bad.map(b => b.name).join('、') : `升降軸 ${f1(pts[0].pos[1])}～${f1(pts.at(-1).pos[1])} mm，全部到得了` });
    }
    out.push(...reachByEnvelope({ base: [L.lpX[1], 0, L.robotZ], rMin: lim.rMin, rMax: lim.rMax, yMin: lim.y[0], yMax: lim.y[1] }, [{ name: '對位站（上手放、下手取）', pos: [L.aligner.x, L.aligner.y - L.hands.A, L.aligner.z] }, { name: '對位站（下手高度）', pos: [L.aligner.x, L.aligner.y, L.aligner.z] }]));
    out.push({ group: '間隙', name: `fork 進出每一槽的最小間隙（取放的 ${Q.picks.length} 片）`, ok: clear >= c - 1e-6, value: `${f1(clear)} mm`, note: `門檻 ${c} mm；依建模的翹曲曲線與 fork 位置沿排程計算` });
    const W = warpCases(L.foup.pitch, warp), W12 = warpCases(L.foup.pitch, val(SPEC.panel.warpLimit)), bad = Q.reject.flatMap((r, i) => r ? [i + 1] : []);
    out.push({ group: '間隙', name: bad.length ? `翹曲 ±${warp} mm、相鄰反向（最壞）：間隙不足，第 ${bad.join('、')} 槽判超限、不取` : `翹曲 ±${warp} mm、相鄰反向（最壞）仍進得去`, ok: bad.length ? W.opposite < 0 && !Q.picks.some(i => Q.reject[i]) : W.opposite >= 0,
      value: `餘裕 ${f1(W.opposite)} mm`, note: bad.length ? '本情境預期不足：打勾表示拒收邏輯正確，不是間隙足夠' : `單片容許 ±${warpAllow(L.foup.pitch).toFixed(2)} mm` });
    out.push({ group: '間隙', name: `參考：±${val(SPEC.panel.warpLimit)} mm 在槽距 ${L.foup.pitch} mm 的餘裕（反向／同向／隔槽）`, ok: true, value: `${f1(W12.opposite)}／${f1(W12.same)}／${f1(W12.skip)} mm`, note: '負值＝進不去；同向是兩片同方向同量翹曲，隔槽是每隔一槽放一片' });
    const swing = Math.min(L.robotZ - L.swing - 125, L.reachAL - L.panel.panelD / 2 - L.swing, L.efem.z1 - L.efem.post - L.robotZ - L.mast);
    out.push({ group: '間隙', name: '面板迴轉對門機構、對位站、框架', ok: swing >= val(SPEC.gap.swing), value: `${f1(swing)} mm`, note: `迴轉半徑 ${f1(L.swing)} mm；門檻 ${val(SPEC.gap.swing)} mm（示意）` });
    out.push({ group: '間隙', name: '下手面板對上手懸臂', ok: 45 - T - Math.max(0, warp) >= val(SPEC.gap.swing), value: `${f1(45 - T - Math.max(0, warp))} mm` });
    out.push({ group: '載重', name: 'FOUP 滿載 vs Load Port 載台額定', ok: full <= val(SPEC.loadPort.rated), value: `${f1(full)}／${val(SPEC.loadPort.rated)} kg`, note: `厚玻璃 ${val(SPEC.foup.thickGlass)} mm 時 ${f1(worst)} kg；額定為假設值` });
    out.push({ group: '載重', name: '面板＋fork vs 每臂額定', ok: mass + val(SPEC.robot.forkMass) <= val(SPEC.robot.rated), value: `${f1(mass + val(SPEC.robot.forkMass))}／${val(SPEC.robot.rated)} kg`, note: '面板最大質量待客戶確認' });
    const aMax = Q.carry, mu = val(SPEC.robot.mu) * G0;
    out.push({ group: '滑移', name: aMax <= mu ? '持片最大加速度低於摩擦上限（沒有真空也不滑）' : '持片加速度超過摩擦上限：需真空保持', ok: aMax <= mu, value: `${(aMax / 1000).toFixed(2)}／${(mu / 1000).toFixed(2)} m/s²`, note: 'μ 為假設值' });
    if (phys) out.push({ group: '滑移', name: '物理模擬：沒有真空時面板相對 fork 的滑移（取片／放片）', ok: Math.max(phys.results.pick, phys.results.place) <= SLIP_MAX && phys.results.control > 10, value: `${phys.results.pick}／${phys.results.place} mm`, note: `門檻 ${SLIP_MAX} mm，模擬解析度約 0.7 mm；對照組（1.6 倍速）${phys.results.control >= L.panel.panelW ? '整片滑落' : `滑 ${phys.results.control} mm`}` });
    out.push({ group: '節拍', name: '單片節拍（穩定段平均）', ok: true, value: `${Q.cycle.toFixed(1)} s`, note: '雙臂：一趟取一片、放一片' });
    out.push({ group: '節拍', name: '產能', ok: true, value: `${Math.round(3600 / Q.cycle)} UPH` });
    out.push({ group: '節拍', name: `整盒 ${Q.picks.length} 片搬送`, ok: true, value: `${Q.box.toFixed(0)} s`, note: `含送盒、開關門、取盒的全程 ${tl.total.toFixed(0)} s` });
    out.push({ group: '佔地', name: 'EFEM 寬 × 深 × 高', ok: true, value: `${L.efem.x1 - L.efem.x0} × ${L.efem.z1} × ${L.efem.h} mm`, note: '不含凸出在前方的 Load Port 與 AGV 走道' });
    return out;
  }
  apply(0);
  const has = (m, re) => { for (let o = m; o; o = o.parent) if (re.test(o.name)) return true; return false; };
  const pair = (a, b, x, y) => (has(a, x) && has(b, y)) || (has(b, x) && has(a, y));
  return {
    total: tl.total, cycleTime: Q.cycle, timeline: tl, apply, layoutChecks, stationStart: tl.stationStart, layout: L, sequence: null, plan: Q, view: V,
    physics: phys?.list ?? null, physicsResults: phys?.results ?? null,
    robot, lp, foup, agv, panels, aligner, cell, minGaps, interlocks: s => INTERLOCKS.filter(r => r.when(s) && !r.ok(s)), arm: ARM, loadPort: LOAD_PORT, mass, full, worst, freeGap, need,
    focusTarget: () => { const s = V.state, i = panels.findIndex((_, k) => ['A', 'B', 'al'].includes(s['p' + (k + 1)].loc)); return i >= 0 ? panels[i] : foup[0].root; },
    verify: {
      dt: .25,
      skip: o => o.name === 'floor marks',
      allow: [
        { why: '面板放在 FOUP 支撐上（只限支撐片，不含殼體與其他面板）', test: (a, b) => pair(a, b, /^panel glass$/, /^foup support$/) },
        { why: '面板放在 fork 的吸附墊上（只限吸附墊，不含 fork 本體）', test: (a, b) => pair(a, b, /^panel glass$/, /^arm [AB] pad$/) },
        { why: '面板放在對位站的吸盤與支撐墊上', test: (a, b) => pair(a, b, /^panel glass$/, /^aligner (chuck|pin) pad$/) },
        { why: 'FOUP 底板落在 Load Port 定位銷、夾持爪上', test: (a, b) => pair(a, b, /^foup base plate$/, /^lp (kinematic pin|clamp hook)$/) },
        { why: 'FOUP 底板由 AGV 移載叉承托', test: (a, b) => pair(a, b, /^foup base plate$/, /^agv fork arm$/) },
        { why: 'FOUP 門由 Load Port 的吸盤與 latch key 承接', test: (a, b) => pair(a, b, /^foup door|^foup latch/, /^lp (door cup|latch blade)$/) },
      ],
      envelope: ['panel robot'],
    },
  };
}
