// 發電端（機架西側的 19 吋機櫃）：燃料電池模組 AGS-5000（規格表：H650 × W480 × D750、75 kg、水冷、RS-485 MODBUS）、
// IT8010-80-300 回饋式直流電子負載（3U，模擬關鍵負載）、48 V 啟動電池（3U，示意）、48 V 直流匯流排與斷路器（2U），
// 櫃頂鰭片式散熱水箱（雙風扇）；後面板依手冊：48 V(+)/(−) 匯流排端子、1/4" 氫氣入口、洩壓口、冷卻水進出、尾氣／生成水排出 1"、補水桶、去離子樹脂。
import * as THREE from 'three';
import { liveScreen } from '@core/models/equipment.js';
import { RACK as K, FC } from './layout.js';
import { M, V, block, cylinder, rod, pipeRun, flowDots, label, batchNamedStatic } from './parts.js';
import { FLOW } from './plant.js';

const U = 44.45;
function grilleTexture(dark = '#2a2f34', bg = '#e6e7e2') {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 64, 64); x.fillStyle = dark;
  for (const [cx, cy] of [[16, 16], [48, 16], [32, 40], [0, 40], [64, 40], [16, 64], [48, 64], [16, 0], [48, 0]]) { x.beginPath(); x.arc(cx, cy, 7, 0, Math.PI * 2); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function createPowerRack(scene) {
  const g = new THREE.Group(); g.name = 'power rack'; g.position.set(K.x, 0, K.z); scene.add(g);
  const w = K.w, d = K.d, H = K.h, z0 = -d / 2, z1 = d / 2;
  // ---- 機櫃：底座、四柱、側板、頂板、19 吋立柱（前後）
  block(g, [w, K.base, d], [0, K.base / 2, 0], M.rack).name = 'rack plinth';
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, [40, H - K.base, 40], [sx * (w / 2 - 20), (K.base + H) / 2, sz * (d / 2 - 20)], M.rack).name = 'rack post';
  for (const sx of [-1, 1]) block(g, [2, H - K.base - 4, d - 80], [sx * (w / 2 - 1), (K.base + H) / 2, 0], M.rack).name = 'rack side panel';
  block(g, [w, 20, d], [0, H - 10, 0], M.rack).name = 'rack top panel';
  for (const sx of [-1, 1]) for (const zz of [z1 - 60, z0 + 60]) block(g, [14, H - K.base - 40, 40], [sx * 250, (K.base + H) / 2 - 10, zz], M.ssDark).name = '19in mounting rail';
  for (const sx of [-1, 1]) block(g, [26, 14, d - 140], [sx * 222, K.base + 173, 0], M.ssDark).name = 'fuel cell support rail';
  label(g, ['發電機櫃', 'FC 5 kW ＋ 負載'], 240, 70, [0, H - 60, z1 + 1], 0, { bg: '#14304a', fg: '#ffffff', font: 36 });

  // ---- 燃料電池模組（底座滑軌上，前面板朝 +Z）
  const fcG = new THREE.Group(); fcG.name = 'fuel cell module AGS-5000'; fcG.position.set(0, K.base + 180, z1 - 40 - FC.d / 2); g.add(fcG);
  const fw = FC.w, fh = FC.h, fd = FC.d;
  block(fcG, [fw, fh, fd], [0, fh / 2, 0], M.fcBody).name = 'FC enclosure';
  const gt = grilleTexture();
  const grille = new THREE.Mesh(new THREE.PlaneGeometry(fw - 80, 150), gt ? new THREE.MeshStandardMaterial({ map: gt, roughness: .7 }) : M.panelDark);
  if (gt) gt.repeat.set((fw - 80) / 22, 150 / 22);
  grille.position.set(0, fh - 110, fd / 2 + .6); grille.name = 'FC intake grille'; fcG.add(grille);
  for (let i = 0; i < 8; i++) block(fcG, [70, 8, 2], [fw / 2 - 60, 330 - i * 26, fd / 2 + 1], M.panelDark).name = 'FC side louver';
  block(fcG, [250, 160, 12], [-20, 330, fd / 2 + 6], M.black).name = 'FC HMI bezel';
  const hmi = liveScreen(220, 130, 440, 260); hmi.mesh.position.set(-20, 330, fd / 2 + 12.6); fcG.add(hmi.mesh);
  const btnMat = new THREE.MeshStandardMaterial({ color: 0x223322, emissive: 0x39ff88, emissiveIntensity: 0 });
  cylinder(fcG, 20, 12, [-185, 360, fd / 2 + 6], M.ssDark, 'z', 24).name = 'FC power button';
  const ring = new THREE.Mesh(new THREE.TorusGeometry(15, 2.6, 8, 28), btnMat); ring.position.set(-185, 360, fd / 2 + 12.6); fcG.add(ring);
  cylinder(fcG, 10, 10, [-185, 300, fd / 2 + 5], M.black, 'z', 16).name = 'HMI aux switch';
  block(fcG, [60, 20, 14], [-185, 250, fd / 2 + 7], M.green).name = 'FC comm terminal (green)';
  label(fcG, ['hydrogen fuel cell', '5 kW power module'], 220, 50, [-20, 470, fd / 2 + .6], 0, { bg: '#e6e7e2', fg: '#2f6b33', font: 34 });
  for (const sx of [-1, 1]) block(fcG, [30, 16, 40], [sx * (fw / 2 + 4), 30, fd / 2 - 30], M.ssDark).name = 'FC rack ear';
  // 後面板：匯流排端子、氫氣入口、洩壓、冷卻水、排水、補水桶、樹脂
  const rz = -fd / 2;
  const busP = block(fcG, [40, 60, 24], [-150, 120, rz - 12], M.red); busP.name = 'FC 48V+ bus terminal';
  const busN = block(fcG, [40, 60, 24], [-90, 120, rz - 12], M.black); busN.name = 'FC 48V- bus terminal';
  cylinder(fcG, 9, 30, [170, 470, rz - 15], M.ssDark, 'z', 6).name = 'FC H2 inlet 1/4in';
  cylinder(fcG, 8, 26, [110, 540, rz - 13], M.brass, 'z', 6).name = 'FC H2 relief port';
  cylinder(fcG, 11, 30, [110, 280, rz - 15], M.blue, 'z', 12).name = 'FC coolant return';
  cylinder(fcG, 11, 30, [110, 200, rz - 15], M.red, 'z', 12).name = 'FC coolant outlet';
  cylinder(fcG, 17, 34, [60, 60, rz - 17], M.panelDark, 'z', 16).name = 'FC exhaust/water drain 1in';
  for (const [text, px, py, width] of [
    ['48 V +', -150, 165, 58], ['48 V −', -85, 165, 58],
    ['H₂ IN 1/4"', 155, 510, 116], ['冷卻水回流', 112, 318, 100],
    ['冷卻水出口', 112, 238, 100], ['排水 1"', 72, 26, 96],
  ]) label(fcG, [text], width, 22, [px, py, rz - .8], Math.PI, { bg: '#e6e7e2', fg: '#213444', font: 36 });
  block(fcG, [110, 150, 70], [-40, 470, rz - 35], new THREE.MeshStandardMaterial({ color: 0xdfeff5, transparent: true, opacity: .6, depthWrite: false })).name = 'FC coolant reservoir';
  cylinder(fcG, 26, 120, [40, 330, rz - 30], new THREE.MeshStandardMaterial({ color: 0xe6c86a, transparent: true, opacity: .7, depthWrite: false }), 'y', 18).name = 'FC DI resin cartridge';

  // ---- 48 V 啟動電池（3U）、IT8010 負載（3U）、直流匯流排（2U）
  const unit = (name, nU, y0, depth, mat = M.rack) => {
    const ug = new THREE.Group(); ug.name = name; ug.position.set(0, y0, z1 - 60 - depth / 2 + 4); g.add(ug);
    block(ug, [440, nU * U - 3, depth], [0, nU * U / 2, 0], mat).name = name + ' chassis';
    block(ug, [482, nU * U - 3, 4], [0, nU * U / 2, depth / 2 + 2], mat).name = name + ' front panel';
    return ug;
  };
  const bat = unit('48V start battery', 3, K.base + 20, 480, M.panelDark);
  const batScr = liveScreen(90, 40, 180, 80); batScr.mesh.position.set(-140, 70, 245); bat.add(batScr.mesh);
  block(bat, [36, 60, 20], [180, 66, 255], M.black).name = 'battery breaker';
  label(bat, ['48 V LFP 啟動電池（示意）'], 200, 28, [40, 100, 244.5], 0, { bg: '#3a3f44', fg: '#e8eef3', font: 34 });
  const loadY = K.base + 180 + fh + 50;
  const load = unit('IT8010-80-300 regenerative DC load', 3, loadY, 680, M.white);
  const loadScr = liveScreen(150, 80, 300, 160); loadScr.mesh.position.set(-120, 70, 348.4); load.add(loadScr.mesh);
  block(load, [170, 90, 3], [-120, 70, 346], M.black);
  for (let i = 0; i < 4; i++) block(load, [26, 18, 8], [20 + i * 34, 96, 346], M.panelDark).name = 'load keypad';
  cylinder(load, 18, 20, [180, 70, 352], M.ssDark, 'z', 24).name = 'load knob';
  for (let i = 0; i < 6; i++) block(load, [6, 70, 3], [80 + i * 14, 50, 345], M.panelDark);
  label(load, ['ITECH IT8010-80-300', '回饋式直流電子負載'], 150, 26, [20, 22, 344.6], 0, { bg: '#f1f1ee', fg: '#20303c', font: 34 });
  const bus = unit('48V DC bus and breaker', 2, loadY + 3 * U + 20, 300, M.rack);
  for (const y of [30, 58]) block(bus, [360, 10, 10], [0, y, 160], M.brass).name = 'copper busbar';
  block(bus, [40, 66, 26], [-190, 44, 165], M.black).name = 'DC main breaker';
  label(bus, ['48 V DC 匯流排'], 150, 22, [100, 76, 152.5], 0, { bg: '#2c3137', fg: '#ffd27a', font: 34 });

  // ---- 櫃頂散熱水箱（雙風扇）
  const rad = new THREE.Group(); rad.name = 'FC radiator'; rad.position.set(0, H, -60); g.add(rad);
  // 開放式散熱芯：端水室、底座與上框支承鰭片，避免實心箱體把鰭片整片遮住。
  block(rad, [520, 16, 640], [0, 8, 0], M.panelDark).name = 'radiator base';
  for (const z of [-310, 310]) block(rad, [520, 300, 20], [0, 166, z], M.panelDark).name = 'radiator header tank';
  for (const x of [-254, 254]) block(rad, [12, 16, 600], [x, 308, 0], M.panelDark).name = 'radiator top frame';
  for (let i = 0; i < 36; i++) block(rad, [496, 280, 1.5], [0, 160, -280 + i * 16], M.alu).name = 'radiator fin';
  const fans = [-150, 150].map(zz => {
    const shroud = new THREE.Mesh(new THREE.TorusGeometry(116, 8, 8, 32), M.black);
    shroud.rotation.x = Math.PI / 2; shroud.position.set(0, 328, zz); shroud.name = 'radiator fan shroud'; rad.add(shroud);
    for (const radius of [40, 76, 112]) {
      const guard = new THREE.Mesh(new THREE.TorusGeometry(radius, 2, 6, 32), M.ssDark);
      guard.rotation.x = Math.PI / 2; guard.position.set(0, 356, zz); guard.name = 'radiator fan guard'; rad.add(guard);
    }
    for (const dx of [-1, 1]) {
      rod(rad, [-dx * 80, 356, zz - 80], [dx * 80, 356, zz + 80], 2, M.ssDark, 8).name = 'radiator guard brace';
      for (const dz of [-1, 1]) cylinder(rad, 3, 26, [dx * 80, 341, zz + dz * 80], M.ssDark, 'y', 8).name = 'radiator guard standoff';
    }
    const f = new THREE.Group(); f.position.set(0, 338, zz); rad.add(f);
    for (let k = 0; k < 5; k++) { const b = block(f, [95, 3, 34], [55, 0, 0], M.panelDark); b.rotation.x = .35; const p = new THREE.Group(); p.rotation.y = k * Math.PI * 2 / 5; p.add(b); f.add(p); }
    cylinder(f, 22, 10, [0, 0, 0], M.ssDark, 'y', 16);
    return f;
  });
  batchNamedStatic(rad, ['radiator fin', 'radiator fan guard', 'radiator guard brace', 'radiator guard standoff']);
  batchNamedStatic(g, ['19in mounting rail', 'rack post', 'fuel cell support rail']);
  // ---- 冷卻水軟管（模組後面 ↔ 散熱水箱）與尾氣排水管
  const wp = (p) => [K.x + p[0], p[1], K.z + p[2]];
  const fcz = z1 - 40 - fd / 2, fcy = K.base + 180, rearZ = fcz - fd / 2;
  const hose = (name, pts, color) => {
    const run = pipeRun(g, pts.map(p => [p[0], p[1], p[2]]), { r: 10, mat: M.rubber, bend: 60, name });
    const dots = flowDots(scene, new THREE.CurvePath().add ? run.path : run.path, { color, r: 12, spacing: 70, dash: 20, name: name + ' flow' });
    dots.mesh.position.set(K.x, 0, K.z); return { run, dots };
  };
  const cool1 = hose('FC coolant to radiator', [[110, fcy + 200, rearZ - 30], [110, fcy + 200, z0 + 30], [110, H + 20, z0 + 30], [110, H + 60, -320]], FLOW.cool);
  const cool2 = hose('FC coolant from radiator', [[110, fcy + 280, rearZ - 30], [110, fcy + 280, rearZ - 80], [-30, fcy + 280, rearZ - 80], [-30, fcy + 280, z0 + 50], [-30, H + 20, z0 + 50], [-30, H + 60, -250]], FLOW.cool);
  pipeRun(g, [[60, fcy + 60, rearZ - 34], [60, fcy + 60, z0 - 30], [60, 40, z0 - 80], [60, 40, z0 - 380]], { r: 17, mat: std2(0xd8d8d0), bend: 70, name: 'FC exhaust water drain hose' });
  label(g, ['尾氣／生成水排出'], 160, 30, [60, 80, z0 - 380], 0, { font: 34 });
  // ---- 動力電纜：模組 48 V 匯流排 → 直流匯流排 → 電子負載（紅＋、黑−）
  const busY = loadY + 3 * U + 20;
  const cP = pipeRun(g, [[-150, fcy + 120, rearZ - 24], [-150, fcy + 120, rearZ - 70], [-210, fcy + 120, rearZ - 70], [-210, busY + 30, rearZ - 70], [-210, busY + 30, z1 - 200]], { r: 9, mat: M.red, bend: 50, name: 'FC 48V+ power cable' });
  pipeRun(g, [[-90, fcy + 120, rearZ - 24], [-90, fcy + 120, rearZ - 90], [-230, fcy + 120, rearZ - 90], [-230, busY + 58, rearZ - 90], [-230, busY + 58, z1 - 200]], { r: 9, mat: M.black, bend: 50, name: 'FC 48V- power cable' });
  const pflow = flowDots(scene, cP.path, { color: FLOW.power, r: 11, spacing: 60, dash: 18, name: 'DC power flow' }); pflow.mesh.position.set(K.x, 0, K.z);
  const loadCable = pipeRun(g, [[160, busY + 30, z1 - 200], [160, busY + 30, z1 - 260], [160, loadY + 60, z1 - 260], [160, loadY + 60, z1 - 60 - 680 + 4]], { r: 9, mat: M.red, bend: 40, name: 'load power cable' });
  const lflow = flowDots(scene, loadCable.path, { color: FLOW.power, r: 11, spacing: 60, dash: 18, name: 'load power flow' }); lflow.mesh.position.set(K.x, 0, K.z);

  let blinkKey = '';
  function set(s, t) {
    // 狀態燈：開機／關機程序 0.4 s 週期閃爍，可輸出時恆亮（手冊）
    const on = s.state === 'run' ? 1 : s.state === 'start' ? ((t % .4) < .2 ? 1 : 0) : 0;
    btnMat.emissiveIntensity = on * 2.2;
    for (const f of fans) f.rotation.y = s.fan;
    cool1.dots.set(t, s.state !== 'off', { speed: 260 }); cool2.dots.set(t, s.state !== 'off', { speed: 260 });
    pflow.set(t, s.kw > .05, { speed: 160 + 80 * s.kw }); lflow.set(t, s.kw > .05, { speed: 160 + 80 * s.kw });
    const amps = s.kw * 1000 / FC.vNom;
    // 快取 key 涵蓋畫面上所有顯示值（含電流與氫氣流量）
    hmi.draw(`${s.state}|${s.kw.toFixed(2)}|${amps.toFixed(1)}|${s.h2.toFixed(0)}|${s.code}`, (x, W, Hh) => {
      x.fillStyle = '#0d1b26'; x.fillRect(0, 0, W, Hh);
      x.fillStyle = '#5fd0ff'; x.font = 'bold 30px Arial'; x.fillText('hiPOWER  5 kW', 16, 38);
      x.fillStyle = s.state === 'run' ? '#3dff9a' : s.state === 'start' ? '#ffd34d' : '#8a98a6'; x.font = 'bold 20px Arial';
      x.fillText({ off: 'IDLE', start: 'STARTING · PURGE', run: 'RUN · OUTPUT' }[s.state], 16, 67);
      x.fillStyle = '#ffffff'; x.font = 'bold 64px Consolas,monospace'; x.fillText(`${s.kw.toFixed(2)} kW`, 16, 118);
      x.font = '28px Consolas,monospace'; x.fillStyle = '#b9d7ea';
      x.fillText(`${s.kw > .01 ? FC.vNom.toFixed(1) : '0.0'} V   ${amps.toFixed(1)} A`, 16, 170);
      x.fillText(`H2 ${s.h2.toFixed(0)} L/min  FAULT ${s.code}`, 16, 214);
      x.fillStyle = '#244055'; x.fillRect(16, 232, W - 32, 14); x.fillStyle = '#3dff9a'; x.fillRect(16, 232, (W - 32) * Math.min(1, s.kw / FC.kwPeak), 14);
    });
    loadScr.draw(`${s.kw.toFixed(3)}|${amps.toFixed(2)}`, (x, W, Hh) => {
      x.fillStyle = '#0a1a10'; x.fillRect(0, 0, W, Hh); x.fillStyle = '#7dff9d'; x.font = 'bold 40px Consolas,monospace';
      x.fillText(`${s.kw > .01 ? FC.vNom.toFixed(2) : '0.00'}V`, 12, 48); x.fillText(`${amps.toFixed(2)}A`, 12, 98);
      x.fillStyle = '#ffd36b'; x.fillText(`${s.kw.toFixed(3)}kW`, 12, 146); x.font = '22px Arial'; x.fillStyle = '#9ac'; x.fillText('CP  REGEN', 200, 146);
    });
    batScr.draw(`${s.bat}`, (x, W, Hh) => { x.fillStyle = '#081420'; x.fillRect(0, 0, W, Hh); x.fillStyle = '#7fd4ff'; x.font = 'bold 34px Consolas'; x.fillText(`SOC ${s.bat}%`, 10, 52); });
  }
  return { group: g, set, fcFront: wp([0, K.base + 180 + 330, fcz + fd / 2]), loadFront: wp([0, loadY + 70, z1]) };
}
const std2 = c => new THREE.MeshStandardMaterial({ color: c, roughness: .6 });
