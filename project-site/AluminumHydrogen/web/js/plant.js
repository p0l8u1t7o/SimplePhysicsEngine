// 機架內的製程設備與配管（全部放在 skid 群組；管路走向是示意，依報價單的品項與數量配置）：
//   氫氣：產氫桶出口 XV-x1 → 匯流 → 氣液分離器 → 緩衝桶 BT-1 → BT-2 → MFC → 西側穿板 → 管架 → 燃料電池入口
//   排放：真空／排放口 → XV-x7 → 排放總管 → 排氣管（屋頂上方）；安全閥出口也接排放總管
//   抽真空：真空／排放口 → XV-x6 → 前置過濾器 → 油式真空泵
//   注水：純水槽 → 蠕動泵 → 注水總管 → XV-x4 → 切線進水口
//   排液：錐底出口 → 球閥 → XV-x5 → 排液總管 → 出水泵 → 軟管 → 1000 L 廢液桶；分離器排水併入
//   冷卻：廠務冷卻水快接 → 比例閥 PV-x → 水冷套 → 回水快接
import * as THREE from 'three';
import { vacuumPump, storageTank, centrifugalPump } from '@core/models/equipment-process.js';
import { liveScreen } from '@core/models/equipment.js';
import { BUF, BUFV, SEP, VAC, DRAIN, WATER, PERI, MFC, VENT, SKID, RACK, IBC, FC } from './layout.js';
import { M, V, block, cylinder, pipeRun, flowDots, solenoidValve2, ballValve, reliefValve, propValve, digitalGauge, fitting, label } from './parts.js';

export const FLOW = { h2: 0x5fe6ff, water: 0x3c8dff, slurry: 0xe0ddd2, vac: 0xb68cff, vent: 0xffc46b, cool: 0x2fe0c8, power: 0xffa22e };

export function createPlant(skid, R, refs = {}) {
  const g = skid.group, lines = {};
  const line = (name, pts, o = {}) => {
    const run = pipeRun(g, pts, { name: `${name} line`, ...o });
    const dots = flowDots(g.parent, run.path, { color: o.color ?? FLOW.h2, r: (o.r ?? 6.35) * 1.25, spacing: o.spacing ?? 70, dash: o.dash ?? 22, name: `${name} flow` });
    lines[name] = { run, dots };
    return run;
  };
  const tee = (p, r = 9) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), M.ssDark); m.position.set(...p); m.name = 'tee'; g.add(m); };
  const NA = R.A.nozzles, NB = R.B.nozzles;

  // ================================================================ 緩衝桶 BT-1、BT-2（SUS316 50 L、ID 309.5 × IH 630）
  const gauges = {};
  for (const k of ['A', 'B']) {
    const at = R[k].nozzles.pt;
    gauges[k] = digitalGauge(g, [at[0], at[1] + 40, at[2]], 0, { name: `PG ${k}`, tag: k });
  }
  const buffers = BUF.map(b => {
    const bg = new THREE.Group(); bg.name = b.id; bg.position.set(b.x, 0, b.z); g.add(bg);
    const r = BUFV.r;
    cylinder(bg, r, BUFV.shell1 - BUFV.shell0, [0, (BUFV.shell0 + BUFV.shell1) / 2, 0], M.ss, 'y', 40).name = `${b.id} shell`;
    for (const [y, s] of [[BUFV.shell0, -1], [BUFV.shell1, 1]]) {
      const h = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 12, 0, Math.PI * 2, s > 0 ? 0 : Math.PI / 2, Math.PI / 2), M.ss);
      h.scale.y = BUFV.head / r; h.position.y = y; h.name = `${b.id} head`; h.castShadow = true; bg.add(h);
    }
    for (const a of [30, 150, 270]) {
      const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180);
      block(bg, [34, BUFV.shell0 + 40 - 253, 34], [c * (r + 10), (253 + BUFV.shell0 + 40) / 2, s * (r + 10)], M.ssDark).name = `${b.id} leg`;
      block(bg, [80, 10, 80], [c * (r + 14), 258, s * (r + 14)], M.ssDark);
    }
    const topY = BUFV.shell1 + 72;
    for (const dx of [70, -70]) cylinder(bg, 9, 50, [dx, topY + 18, 0], M.ss, 'y', 12).name = `${b.id} nozzle`;
    cylinder(bg, 9, 46, [0, topY + 24, 70], M.ss, 'y', 12);
    cylinder(bg, 9, 40, [0, topY + 26, -70], M.ss, 'y', 12);
    gauges[b.id] = digitalGauge(bg, [0, topY + 88, 70], 0, { name: `PG ${b.id}`, tag: b.id });
    reliefValve(bg, [0, topY + 44, -70], { yaw: Math.PI / 2, name: `${b.id} PSV` });
    cylinder(bg, 9, 40, [0, BUFV.shell0 - BUFV.head - 18, 0], M.ss, 'y', 12);
    ballValve(bg, [0, BUFV.shell0 - BUFV.head - 60, 0], [0, -1, 0], { up: [0, 0, 1], color: M.blue, name: `${b.id} drain valve`, open: false });
    label(bg, [b.id, '50 L 緩衝桶'], 150, 64, [0, (BUFV.shell0 + BUFV.shell1) / 2, r + 1.5], 0, { font: 38 });
    return { root: bg, inlet: [b.x + 70, topY + 43, b.z], outlet: [b.x - 70, topY + 43, b.z] };
  });

  // ================================================================ 氣液分離器（鋁、1"、耐 6 kg）＋自動排水閥、立柱與抱箍
  let separatorDrain;
  {
    const sg = new THREE.Group(); sg.name = 'gas-liquid separator'; sg.position.set(SEP.x, 0, SEP.z); g.add(sg);
    cylinder(sg, SEP.r, SEP.y1 - SEP.y0 - 60, [0, (SEP.y0 + SEP.y1) / 2, 0], M.alu, 'y', 28).name = 'separator body';
    cylinder(sg, SEP.r + 6, 22, [0, SEP.y1 - 30, 0], M.alu, 'y', 28).name = 'separator cap';
    cylinder(sg, SEP.r, 30, [0, SEP.y0 + 15, 0], M.alu, 'y', 28, SEP.r).name = 'separator bowl';
    cylinder(sg, 22, 28, [0, SEP.y0 - 14, 0], M.alu, 'y', 20, SEP.r - 4);
    cylinder(sg, 10, 34, [0, SEP.y1 - 2, 0], M.ss, 'y', 12).name = 'separator outlet';
    cylinder(sg, 10, 16, [0, 1378, SEP.r + 4], M.ss, 'z', 12).name = 'separator inlet';
    // 液位視窗與排水
    block(sg, [20, 120, 8], [0, SEP.y0 + 110, SEP.r + 2], M.ptfe);
    separatorDrain = solenoidValve2(sg, [0, SEP.y0 - 52, 0], [0, -1, 0], { up: [0, 0, 1], name: 'separator auto drain' });
    // 立柱（西側）與抱箍
    block(sg, [40, SEP.y1 + 10 - 253, 40], [-80, (253 + SEP.y1 + 10) / 2, 0], M.paint).name = 'separator stand';
    block(sg, [90, 10, 90], [-80, 258, 0], M.paint);
    for (const y of [SEP.y0 + 80, SEP.y1 - 80]) block(sg, [60, 22, 26], [-SEP.r - 4, y, 0], M.ssDark).name = 'separator clamp';
    label(sg, ['氣液分離器'], 120, 34, [0, SEP.y0 + 230, SEP.r + 1.5], 0, { font: 40 });
  }
  gauges.SEP = digitalGauge(g, [SEP.x + 70, SEP.y1 - 10, SEP.z], -Math.PI / 2 + Math.PI, { name: 'PG SEP', tag: 'SEP' });
  cylinder(g, 7, 70, [SEP.x + 36, SEP.y1 - 50, SEP.z], M.ss, 'x', 10);

  // ================================================================ 真空泵（油式、120 L/min）＋前置過濾器
  const vac = vacuumPump.create({ size: VAC.size, name: 'oil vacuum pump' });
  vac.root.position.set(VAC.x, SKID.deck, VAC.z); g.add(vac.root);
  cylinder(g, 42, 100, [VAC.x, 560, VAC.z], M.ss, 'y', 24).name = 'vacuum pre-filter';
  cylinder(g, 46, 14, [VAC.x, 617, VAC.z], M.ssDark, 'y', 24);
  cylinder(g, 30, 60, [VAC.x + 190, SKID.deck + 160, VAC.z], M.black, 'x', 16).name = 'oil mist filter';
  // ================================================================ 出水泵（220 V、1/2 HP）
  const pump = centrifugalPump.create({ name: 'drain pump' });
  pump.root.scale.setScalar(.7); pump.root.rotation.y = Math.PI; pump.root.position.set(DRAIN.x, SKID.deck, DRAIN.z); g.add(pump.root);
  // ================================================================ 純水槽（約 60 L）、蠕動泵
  const tank = storageTank.create({ radius: WATER.r, height: WATER.h, base: 20, sightAngle: Math.PI, name: 'DI water tank' });
  tank.root.position.set(WATER.x, SKID.deck, WATER.z); g.add(tank.root);
  cylinder(g, 10, 60, [WATER.x + 131, 290, WATER.z + 131], M.ppDark ?? M.panelDark, 'y', 10);
  const peri = new THREE.Group(); peri.name = 'peristaltic pump'; peri.position.set(PERI.x, SKID.deck, PERI.z); g.add(peri);
  block(peri, [120, 104, 110], [10, 52, 0], M.paint).name = 'peristaltic pump stand';
  block(peri, [130, 110, 110], [15, 160, 0], M.white).name = 'peristaltic pump drive';
  cylinder(peri, 56, 34, [-67, 160, 0], M.white, 'x', 28).name = 'peristaltic pump head';
  const lens = cylinder(peri, 50, 6, [-87, 160, 0], new THREE.MeshStandardMaterial({ color: 0xcfe6f0, transparent: true, opacity: .35, depthWrite: false }), 'x', 28);
  lens.name = 'peristaltic head cover';
  const rotor = new THREE.Group(); rotor.position.set(-80, 160, 0); peri.add(rotor);
  for (let k = 0; k < 3; k++) { const a = k * 2 * Math.PI / 3; cylinder(rotor, 9, 12, [0, Math.cos(a) * 32, Math.sin(a) * 32], M.ss, 'x', 14).name = 'peristaltic roller'; }
  block(rotor, [6, 70, 14], [0, 0, 0], M.ssDark);
  const tubeRing = new THREE.Mesh(new THREE.TorusGeometry(44, 5, 8, 32, Math.PI * 1.3), new THREE.MeshStandardMaterial({ color: 0xe9d9b4, roughness: .6 }));
  tubeRing.rotation.y = Math.PI / 2; tubeRing.rotation.z = -Math.PI * .15; tubeRing.position.set(-82, 160, 0); peri.add(tubeRing);
  label(peri, ['蠕動泵'], 90, 26, [15, 160, 55.5], 0, { font: 40 });

  // ================================================================ MFC（200 L/min，4～20 mA，展示機）：流向 −Z
  const mfcG = new THREE.Group(); mfcG.name = 'mass flow controller'; mfcG.position.set(MFC.x, MFC.y, MFC.z); g.add(mfcG);
  block(mfcG, [70, 130, 150], [0, 0, 0], M.ssDark).name = 'MFC body';
  block(mfcG, [76, 26, 170], [0, -70, 0], M.ss).name = 'MFC base block';
  for (const s of [-1, 1]) cylinder(mfcG, 10, 24, [0, -70, s * 96], M.ssDark, 'z', 6);
  block(mfcG, [40, 20, 118], [0, -42, -134], M.paint).name = 'MFC bracket';
  const mfcScr = liveScreen(64, 36, 192, 108); mfcScr.mesh.position.set(36.6, 25, 0); mfcScr.mesh.rotation.y = Math.PI / 2; mfcG.add(mfcScr.mesh);
  // ================================================================ 排氣管（屋頂上方，含防雨帽）
  cylinder(g, 16, VENT.top - 1950, [VENT.x, (1950 + VENT.top) / 2, VENT.z], M.tube, 'y', 16).name = 'vent stack';
  cylinder(g, 40, 6, [VENT.x, SKID.top + 6, VENT.z], M.ssDark, 'y', 20).name = 'vent stack roof flange';
  cylinder(g, 48, 40, [VENT.x, VENT.top + 30, VENT.z], M.ssDark, 'y', 20, 18).name = 'vent rain cap';
  label(g, ['H2 排氣', '接至室外'], 120, 54, [VENT.x, SKID.top + 220, VENT.z + 17], 0, { bg: '#f3c428', fg: '#1b1b1b', font: 36 });

  // ================================================================ 氫氣主線
  const valves = { A: {}, B: {} }, outIn = {};
  for (const k of ['A', 'B']) {
    const N = R[k].nozzles, s = k === 'A' ? -1 : 1;
    line(`h2${k}`, [N.h2, [N.h2[0], 1378, 110], [s * 8, 1378, 110]], { color: FLOW.h2 });
    valves[k].out = solenoidValve2(g, [N.h2[0], 1378, 168], [0, 0, -1], { up: [0, -1, 0], name: `XV-${k}1 H2 outlet` });
    ballValve(g, [N.h2[0], 1378, 128], [0, 0, -1], { up: [-s, 0, 0], name: `${k} H2 isolation`, color: M.red });
  }
  tee([0, 1378, 110]);
  line('h2C', [[0, 1378, 110], [0, 1378, -200], [-30, 1378, -200], [SEP.x, 1378, SEP.z + SEP.r + 12]], { color: FLOW.h2 });
  line('sepBt1', [[SEP.x, SEP.y1 + 14, SEP.z], [SEP.x, 1520, SEP.z], [BUF[0].x + 70, 1520, SEP.z], [BUF[0].x + 70, 1520, BUF[0].z], buffers[0].inlet], { color: FLOW.h2 });
  line('bt1Bt2', [buffers[0].outlet, [BUF[0].x - 70, 1560, BUF[0].z], [BUF[1].x - 70, 1560, BUF[1].z], [BUF[1].x - 70, buffers[1].inlet[1], BUF[1].z]], { color: FLOW.h2 });
  line('bt2Mfc', [[BUF[1].x + 70, buffers[1].outlet[1], BUF[1].z], [BUF[1].x + 70, MFC.y - 70, BUF[1].z], [MFC.x, MFC.y - 70, MFC.z + 108]], { color: FLOW.h2 });
  // MFC 出口 → 西側穿板 → 管架 → 機櫃後方 → 燃料電池氫氣入口（1/4" OD Swagelok）
  const fcIn = [RACK.x + 170, RACK.base + 180 + 470, RACK.z + RACK.d / 2 - 40 - FC.d - 30];
  line('fcLine', [[MFC.x, MFC.y - 70, MFC.z - 108], [MFC.x, MFC.y - 70, -790], [MFC.x, 1900, -790], [-900, 1900, -790], [fcIn[0], 1900, -790], [fcIn[0], 1900, RACK.z - RACK.d / 2 - 60], [fcIn[0], fcIn[1], RACK.z - RACK.d / 2 - 60], [fcIn[0], fcIn[1], fcIn[2]]], { color: FLOW.h2, r: 6.35 });
  cylinder(g, 22, 30, [SKID.x0, 1900, -790], M.ssDark, 'x', 6).name = 'west bulkhead fitting';
  // 管架（兩支立柱＋橫擔＋U 型管夾）
  for (const x of [-900]) {
    block(g, [60, 1900 - 30, 60], [x, (1900 - 30) / 2, -790 - 70], M.paint).name = 'pipe stand post';
    block(g, [120, 10, 120], [x, 5, -860], M.paint).name = 'pipe stand base';
    block(g, [40, 16, 120], [x, 1900 - 22, -800], M.paint).name = 'pipe stand arm';
    block(g, [26, 26, 10], [x, 1900, -790 - 10], M.ssDark).name = 'pipe clamp';
  }
  ballValve(g, [fcIn[0], 1300, RACK.z - RACK.d / 2 - 60], [0, -1, 0], { up: [0, 0, -1], name: 'FC supply valve', color: M.red });
  gauges.FC = digitalGauge(g, [fcIn[0] - 60, 1060, RACK.z - RACK.d / 2 - 60], 0, { name: 'PG FC', tag: 'FC IN' });
  cylinder(g, 7, 52, [fcIn[0] - 30, 1060 - 30, RACK.z - RACK.d / 2 - 60], M.ss, 'x', 10);

  // ================================================================ 真空／排放（每槽一條下降管，分出 XV-x6 抽真空、XV-x7 排放）
  for (const k of ['A', 'B']) {
    const N = R[k].nozzles, x = N.vac[0], z = N.vac[2], s = k === 'A' ? -1 : 1;
    line(`vv${k}`, [N.vac, [x, 1000, z]], { color: FLOW.vac, r: 6.35 });
    tee([x, 1000, z]);
    line(`vac${k}`, [[x, 1000, z], [x, k === 'A' ? 620 : 660, z], [x, k === 'A' ? 620 : 660, VAC.z], k === 'A' ? [68, 620, VAC.z] : [x, 628, VAC.z]], { color: FLOW.vac });
    valves[k].vac = solenoidValve2(g, [x, 800, z], [0, -1, 0], { up: [0, 0, -1], name: `XV-${k}6 vacuum` });
    line(`vent${k}`, [[x, 1000, z], [x, 1000, -40], [x, 1942, -40]], { color: FLOW.vent });
    valves[k].vent = solenoidValve2(g, [x, 1000, 140], [0, 0, -1], { up: [0, 1, 0], name: `XV-${k}7 vent` });
    // 安全閥（槽頂、出口朝後）→ 排放總管
    const pv = N.psv; reliefValve(g, [pv[0], pv[1] + 12, pv[2]], { yaw: Math.PI / 2, name: `PSV-${k}` });
    pipeRun(g, [[pv[0], pv[1] + 62, pv[2] - 41], [pv[0], pv[1] + 62, 200], [pv[0], 1950, 200], [pv[0], 1950, -40], [k === 'A' ? -478 : 507, 1950, -40]], { name: `PSV-${k} discharge line` });
  }
  line('vacC', [[68, 620, VAC.z], [VAC.x, 620, VAC.z], [VAC.x, SKID.deck + VAC.size[1] + 2, VAC.z]], { color: FLOW.vac });
  line('ventH', [[507, 1950, -40], [VENT.x, 1950, -40], [VENT.x, 1950, VENT.z], [VENT.x, 1990, VENT.z]], { color: FLOW.vent, r: 12 });
  gauges.VAC = digitalGauge(g, [VAC.x - 70, 690, VAC.z], 0, { name: 'PG VAC', tag: 'VAC', unit: 'barg' });
  cylinder(g, 7, 70, [VAC.x - 35, 650, VAC.z], M.ss, 'x', 10);

  // ================================================================ 注水
  const tankOut = [WATER.x + 131, 290, WATER.z + 131];
  line('waterSuction', [tankOut, [PERI.x + 20, 290, tankOut[2]], [PERI.x + 20, 290, PERI.z - 75], [PERI.x - 67, 290, PERI.z - 75], [PERI.x - 67, SKID.deck + 100, PERI.z - 40]], { color: FLOW.water, r: 6 });
  line('waterMain', [[PERI.x - 67, SKID.deck + 218, PERI.z + 20], [PERI.x - 67, 600, PERI.z + 22], [-211, 600, PERI.z + 22]], { color: FLOW.water, r: 6.35 });
  for (const k of ['A', 'B']) {
    const N = R[k].nozzles, t = N.waterDir, E = N.water, Q = [E[0] + t[0] * 50, 700, E[2] + t[2] * 50], zH = PERI.z + 22;
    line(`water${k}`, [[Q[0], 600, zH], [Q[0], 700, zH], Q, E], { color: FLOW.water, r: 6.35 });
    tee([Q[0], 600, zH]);
    valves[k].win = solenoidValve2(g, [Q[0], 650, zH], [0, 1, 0], { up: [0, 0, 1], name: `XV-${k}4 water in` });
  }
  // ================================================================ 排液（槽底 → 球閥 → XV-x5 → 排液總管 → 出水泵 → 廢液桶）
  for (const k of ['A', 'B']) {
    const N = R[k].nozzles, x = N.drain[0], z = N.drain[2], s = k === 'A' ? -1 : 1;
    line(`drain${k}`, [N.drain, [x, 320, z], [x, 320, 20], [s * 8, 320, 20]], { color: FLOW.slurry, r: 10 });
    ballValve(g, [x, 320, z - 100], [0, 0, -1], { up: [0, 1, 0], name: `${k} drain isolation`, color: M.red, size: 1.2 });
    valves[k].drain = solenoidValve2(g, [x, 320, 150], [0, 0, -1], { up: [0, 1, 0], name: `XV-${k}5 drain` });
  }
  tee([0, 320, 20], 13);
  const pumpIn = [DRAIN.x, SKID.deck + 210, DRAIN.z + 154];
  line('drainC', [[0, 320, 20], [60, 320, 20], [60, 320, -410], [DRAIN.x, 320, -410], [DRAIN.x, pumpIn[1], -410], pumpIn], { color: FLOW.slurry, r: 10 });
  line('sepDrain', [[SEP.x, SEP.y0 - 82, SEP.z], [SEP.x, 1010, SEP.z], [5, 1010, SEP.z], [5, 350, SEP.z], [60, 350, SEP.z], [60, 332, SEP.z]], { color: FLOW.water, r: 5 });
  const pumpOut = [DRAIN.x, SKID.deck + 287, DRAIN.z - 112];
  line('drainOut', [pumpOut, [DRAIN.x, 760, pumpOut[2]], [DRAIN.x, 760, SKID.z0 - 60], [DRAIN.x, 1250, IBC.z + IBC.d / 2 + 140], [IBC.x + 200, 1250, IBC.z + 120], [IBC.x + 200, IBC.h + 60, IBC.z + 120]], { color: FLOW.slurry, r: 16, mat: M.rubber, bend: 160 });
  cylinder(g, 26, 30, [DRAIN.x, 760, SKID.z0], M.ssDark, 'z', 6).name = 'rear bulkhead quick coupling';
  // ================================================================ 冷卻水（廠務快接 → 比例閥 → 水冷套 → 回水）
  const prop = {};
  for (const k of ['A', 'B']) {
    const N = R[k].nozzles, s = k === 'A' ? -1 : 1, xo = s * 548, xi = s * 470, xe = N.coolIn[0];
    line(`coolSup${k}`, [[xo, 560, 150], [xi, 560, 150], [xi, 560, 400], [xe, 560, 400], N.coolIn], { color: FLOW.cool, r: 8 });
    prop[k] = propValve(g, [xi, 560, 270], [0, 0, 1], { name: `PV-${k} proportional valve` });
    const ret = k === 'A' ? [N.coolOut, [xo, N.coolOut[1], N.coolOut[2]]] : [N.coolOut, [530, N.coolOut[1], N.coolOut[2]], [530, 1100, N.coolOut[2]], [xo, 1100, N.coolOut[2]]];
    line(`coolRet${k}`, ret, { color: FLOW.cool, r: 8 });
    // 快接頭與軟管（往下到地面，接廠務冷卻水供回；示意）
    const yRet = k === 'A' ? N.coolOut[1] : 1100;
    for (const [y, zz] of [[560, 150], [yRet, N.coolOut[2]]]) {
      cylinder(g, 15, 46, [s * 575, y, zz], M.ssDark, 'x', 12).name = 'cooling quick coupling';
      pipeRun(g, [[s * 598, y, zz], [s * 640, y, zz], [s * 640, 30, zz], [s * 640, 30, zz - 260]], { r: 12, mat: M.rubber, bend: 90, name: 'cooling water hose' });
    }
    label(g, ['廠務冷卻水', '供／回'], 120, 50, [s * 551, 470, 230], s > 0 ? Math.PI / 2 : -Math.PI / 2, { font: 34 });
  }
  return { lines, valves, gauges, prop, tank, vac, pump, peri, rotor, mfcG, mfcScr, buffers, fcIn, separatorDrain };
}
