// 產氫桶（SUS316 60 L，報價單規格）：60° 倒錐底、水冷套＋加熱包、頂部噴嘴環、卡榫式快開槽蓋（照片：紅色矽膠墊、氣缸推鎖環）、
// PTFE 液位管＋兩顆光學液位開關、熱電偶、底部排液口；槽內有燃料匣支撐環、水（含氫氧化鋁濁度）、反應氣泡、切線進水的渦流。
// 本地座標：u＝往外側（A 往西、B 往東）、w＝往正面（+Z）；角度 θ 由外側往正面量（度）。
import * as THREE from 'three';
import { pivotCylinder, doorSwitch } from '@core/models/motion.js';
import { tagPart } from '@core/models/parts.js';
import { REF } from './refs.js';
import { VESSEL as VS, CART } from './layout.js';
import { M, V, D2R, block, cylinder, flowDots, thermocouple, label, batchNamedStatic } from './parts.js';

// 迴轉體：輪廓自動封閉（首尾相接），讓檢查的射線奇偶判定把它當成實心壁，而不是開口曲面
const lathe = (pts, mat, seg = 40) => {
  const P = pts.map(([r, y]) => new THREE.Vector2(r, y)); if (!P[0].equals(P.at(-1))) P.push(P[0].clone());
  const m = new THREE.Mesh(new THREE.LatheGeometry(P, seg), mat);
  m.castShadow = m.receiveShadow = true; return m;
};
// 決定性雜湊（0～1）
export const hash = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

export function createReactor(parent, key, { x, z, side }, refs = {}) {
  const g = new THREE.Group(); g.name = `reactor ${key}`; g.position.set(x, 0, z); parent.add(g);
  const P = (u, y, w) => [side * u, y, w];                                  // 本地（u, y, w）→ 群組座標
  const polar = (deg, R, y) => P(R * Math.cos(deg * D2R), y, R * Math.sin(deg * D2R));
  const dirOf = deg => [side * Math.cos(deg * D2R), 0, Math.sin(deg * D2R)];
  const world = p => [p[0] + x, p[1], p[2] + z];

  // ---- 槽體（透視）、水冷套、加熱包
  const shell = lathe([[VS.rIn, VS.shell1], [VS.rIn, VS.shell0], [9, VS.coneTip + 9], [9, VS.coneTip], [14, VS.coneTip], [VS.rOut, VS.shell0], [VS.rOut, VS.shell1]], M.skin, 48);   // 壁厚 5 mm 的實心殼
  shell.name = `${key} vessel shell`; g.add(shell);
  shell.renderOrder = 2;
  const jacket = lathe([[VS.rOut, VS.jacket0], [VS.jacketR, VS.jacket0 + 6], [VS.jacketR, VS.jacket1 - 6], [VS.rOut, VS.jacket1]], M.jacketSkin, 48);
  jacket.name = `${key} cooling jacket`; jacket.renderOrder = 2; g.add(jacket);
  const heatMat = new THREE.MeshStandardMaterial({ color: 0x3a2a24, roughness: .8, emissive: 0xff5a1a, emissiveIntensity: 0 });
  const heater = lathe([[VS.jacketR + 1.5, 760], [VS.jacketR + 4.5, 760], [VS.jacketR + 4.5, 900], [VS.jacketR + 1.5, 900]], heatMat, 48); heater.name = `${key} heater pack`; g.add(heater);
  const hb = new THREE.Group(); hb.position.set(...polar(125, VS.jacketR + 26, 830)); hb.rotation.y = -Math.atan2(...[dirOf(125)[2], dirOf(125)[0]]); g.add(hb);
  block(hb, [40, 70, 60], [0, 0, 0], M.panelDark).name = `${key} heater terminal box`;
  block(hb, [6, 52, 42], [-22, 0, 0], M.black);
  // 薄焊道與夾帶；避開法蘭與鎖環的活動空間，不以螺栓取代卡榫式槽蓋。
  for (const y of [VS.shell0 + 25, VS.jacket1 + 35]) {
    const seam = new THREE.Mesh(new THREE.TorusGeometry(VS.rOut + .8, 1.2, 6, 48), M.ssDark);
    seam.rotation.x = Math.PI / 2; seam.position.y = y; seam.name = `${key} shell weld seam`; g.add(seam);
  }
  for (const y of [774, 886]) {
    const band = lathe([[VS.jacketR + 5, y - 5], [VS.jacketR + 7, y - 5], [VS.jacketR + 7, y + 5], [VS.jacketR + 5, y + 5]], M.ssDark, 48);
    band.name = `${key} heater retaining band`; g.add(band);
  }
  label(g, [`槽 ${key} · SUS316`, '60 L · 水冷套'], 130, 44, [0, 1280, VS.jacketR + 1.5], 0, { font: 36 });
  // 錐底出口短管與排液閥座
  cylinder(g, 13.4, 30, [0, VS.coneTip - 12, 0], M.ss, 'y', 16).name = `${key} bottom outlet`;
  // 支撐環（燃料匣坐在上面）
  const ring0 = lathe([[140, CART.bottom - 8], [VS.rIn - .5, CART.bottom - 8], [VS.rIn - .5, CART.bottom], [140, CART.bottom]], M.ssDark, 40); ring0.name = `${key} cartridge support ring`; g.add(ring0);
  // 筒身法蘭＋紅色矽膠墊
  const fl = lathe([[VS.rOut, VS.flange0], [205, VS.flange0], [205, VS.flange1], [VS.rOut - 4, VS.flange1]], M.ss, 48); fl.name = `${key} body flange`; g.add(fl);
  const gasket = new THREE.Mesh(new THREE.TorusGeometry(183, 2.8, 8, 64), M.gasket); gasket.rotation.x = Math.PI / 2; gasket.position.y = VS.flange1 + 3; gasket.name = `${key} silicone gasket`; g.add(gasket);
  // 腳架（3 支角鐵＋墊板）
  for (const a of [70, 190, 310]) {
    const lg = new THREE.Group(); lg.position.set(...polar(a, 214, 0)); lg.rotation.y = -Math.atan2(dirOf(a)[2], dirOf(a)[0]); g.add(lg);
    block(lg, [36, VS.jacket0 + 20 - 253, 36], [0, (253 + VS.jacket0 + 20) / 2, 0], M.ssDark).name = `${key} leg`;
    block(lg, [90, 10, 90], [6, 258, 0], M.ssDark).name = `${key} leg pad`;
  }

  // ---- 噴嘴（徑向短管＋卡套接頭），回傳管端的世界座標
  const nozzle = (deg, y, R1, r = 8, name = 'nozzle') => {
    const a = polar(deg, VS.rOut - 4, y), b = polar(deg, R1, y), d = dirOf(deg);
    const m = cylinder(g, r, R1 - VS.rOut + 4, [(a[0] + b[0]) / 2, y, (a[2] + b[2]) / 2], M.ss, 'y', 14);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), V(...d)); m.name = `${key} ${name}`;
    const h = cylinder(g, r * 1.7, 15, [b[0] - d[0] * 6.5, y, b[2] - d[2] * 6.5], M.ssDark, 'y', 6); h.quaternion.copy(m.quaternion); h.name = `${key} ${name} fitting`;
    return world(b);
  };
  const N = {
    h2: nozzle(-135, VS.nozzleY, 246, 8, 'H2 outlet nozzle'),
    vac: nozzle(-158, VS.nozzleY, 238, 7, 'vacuum/vent nozzle'),
    psv: nozzle(-25, VS.nozzleY, 270, 8, 'relief nozzle'),
    pt: nozzle(90, VS.nozzleY, 262, 6, 'pressure nozzle'),
    coolIn: nozzle(0, 760, 250, 8, 'jacket inlet'),
    coolOut: nozzle(-20, 1300, 250, 8, 'jacket outlet'),
  };
  // 切線進水口（錐底上方、水冷套下方）：沿切線方向伸出
  {
    const base = polar(150, VS.rOut - 6, 700), t = [side * .5, 0, .866], L = 132;
    const end = [base[0] + t[0] * L, 700, base[2] + t[2] * L];
    const m = cylinder(g, 8, L, [(base[0] + end[0]) / 2, 700, (base[2] + end[2]) / 2], M.ss, 'y', 14);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), V(...t).normalize()); m.name = `${key} tangential water inlet`;
    N.water = world(end); N.waterDir = t;
  }
  N.drain = world([0, VS.coneTip - 27, 0]);
  // 熱電偶（正面，穿過水冷套）
  const tw = polar(90, VS.jacketR + 6, 1150);
  cylinder(g, 9, VS.jacketR + 6 - VS.rOut + 4, [0, 1150, (VS.rOut - 4 + VS.jacketR + 6) / 2], M.ss, 'z', 12).name = `${key} thermowell`;
  const te = thermocouple(g, tw, [0, 0, 1], { name: `${key} TE` });
  // PTFE 液位管（θ45）＋上下取壓口＋光學液位開關兩顆
  const sp = polar(45, VS.sightR, 0);
  for (const y of [700, 1360]) {
    const a = polar(45, VS.rOut - 4, y), m = cylinder(g, 7, VS.sightR - VS.rOut + 4, [(a[0] + sp[0]) / 2, y, (a[2] + sp[2]) / 2], M.ss, 'y', 12);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), V(...dirOf(45))); m.name = `${key} sight tap`;
    cylinder(g, 12, 20, [sp[0], y, sp[2]], M.ssDark, 'y', 6).name = `${key} sight fitting`;
  }
  cylinder(g, 9, 640, [sp[0], 1030, sp[2]], M.ptfe, 'y', 14).name = `${key} PTFE level tube`;
  const sightLiq = cylinder(null, 6.5, 1, [0, 0, 0], M.water, 'y', 12); sightLiq.geometry.translate(0, .5, 0);
  sightLiq.position.set(sp[0], 712, sp[2]); sightLiq.userData.fx = true; g.add(sightLiq);
  const switches = [VS.levelLo, VS.levelHi].map((y, i) => {
    const s = new THREE.Group(); s.position.set(sp[0], y, sp[2]); s.rotation.y = -Math.atan2(dirOf(45)[2], dirOf(45)[0]); g.add(s);
    block(s, [30, 34, 44], [27, 0, 0], M.black).name = `${key} optical level switch ${i ? 'H' : 'L'}`;
    block(s, [10, 26, 30], [6, 0, 0], M.ssDark).name = `${key} level clamp`;
    const led = cylinder(s, 3.5, 3, [43.5, 9, 0], new THREE.MeshStandardMaterial({ color: 0x223322, emissive: 0x3cff7a, emissiveIntensity: 0 }), 'x', 10);
    return led;
  });

  // ---- 卡榫鎖環（會轉）：外環＋下唇（卡在法蘭下）＋上爪 8 個（鎖住時壓在槽蓋凸耳上）＋氣缸耳
  const ring = new THREE.Group(); ring.name = `${key} bayonet lock ring`; ring.userData.cableHost = false; g.add(ring);
  ring.add(Object.assign(lathe([[VS.ringR0, VS.ringY0 + 10], [VS.ringR1, VS.ringY0 + 10], [VS.ringR1, VS.ringY1], [VS.ringR0, VS.ringY1]], M.ss, 56), { name: `${key} lock ring band` }));
  ring.add(Object.assign(lathe([[199, VS.ringY0], [VS.ringR1, VS.ringY0], [VS.ringR1, VS.ringY0 + 10], [199, VS.ringY0 + 10]], M.ss, 56), { name: `${key} lock ring lip` }));
  for (let k = 0; k < 8; k++) {
    const a = k * 45, lug = new THREE.Group(); lug.rotation.y = -a * D2R; ring.add(lug);
    block(lug, [30, 12, 58], [227, VS.ringY1 - 6, 0], M.ss).name = `${key} ring lug`;
  }
  const tabG = new THREE.Group(); ring.add(tabG);
  block(tabG, [36, 14, 36], [262, 1411, 0], M.ssDark).name = `${key} ring cylinder tab`;
  cylinder(tabG, 6, 24, [270, 1404, 0], M.chrome, 'y', 10).name = `${key} clevis pin`;
  const tabLocal = V(270, 1404, 0);                                       // 未轉動時（外側為 +X）的銷位置
  // 氣缸支架（θ60）＋耳軸氣缸（core 模型）
  const trD = 60, trR = 364, tr = polar(trD, trR, 1404);
  const br = new THREE.Group(); br.position.set(...polar(trD, (VS.rOut + trR + 20) / 2, 1374)); br.rotation.y = -Math.atan2(dirOf(trD)[2], dirOf(trD)[0]); g.add(br);
  block(br, [trR + 20 - VS.rOut, 12, 44], [0, 0, 0], M.ssDark).name = `${key} cylinder bracket`;
  const ram = pivotCylinder.create({ barrelR: 15, barrelL: 150, rodR: 6, rodFrom: 70, trunnionR: 13, trunnionL: 36, trunnion: { axis: 'y' }, name: `${key} lock cylinder` });
  ram.root.position.set(...tr); g.add(ram.root);
  // 鎖環位置偵測（槽蓋微動開關）：在耳片下方，鎖住時耳片蓋住開關
  block(g, [VS.ringR1 + 20 - VS.rOut, 8, 36], [side * (VS.rOut + VS.ringR1 + 20) / 2, 1360, 0], M.ssDark).name = `${key} lock switch bracket`;
  const lockSw = doorSwitch.create({ w: 40, h: 22, d: 30, name: `${key} lid lock switch` });
  lockSw.root.position.set(side * 252, 1375, 0); g.add(lockSw.root);

  // ---- 槽蓋（往後翻）：鉸鏈軸平行 X，在槽軸後方 262 mm
  const hinge = new THREE.Group(); hinge.name = `${key} lid hinge`; hinge.position.set(0, VS.hingeY, VS.hingeW); hinge.userData.cableHost = false; g.add(hinge);
  const lid = new THREE.Group(); lid.position.set(0, -VS.hingeY, -VS.hingeW); hinge.add(lid);
  cylinder(lid, 205, VS.lid1 - VS.lid0, [0, (VS.lid0 + VS.lid1) / 2, 0], M.ss, 'y', 48).name = `${key} lid flange`;
  const capR = 182, capH = 52, sr = (capR * capR + capH * capH) / (2 * capH);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(sr, 40, 10, 0, Math.PI * 2, 0, Math.asin(capR / sr)), M.ss);
  dome.position.y = VS.lid1 - .5 + capH - sr; dome.name = `${key} lid dome`; dome.castShadow = true; lid.add(dome);
  for (let k = 0; k < 8; k++) { const lug = new THREE.Group(); lug.rotation.y = -k * 45 * D2R; lid.add(lug); block(lug, [17, 20, 56], [212.5, (VS.lid0 + VS.lid1) / 2, 0], M.ss).name = `${key} lid lug`; }
  // 把手（正面）、鉸鏈臂、氣彈簧座
  for (const s of [-1, 1]) cylinder(lid, 6, 46, [s * 45, VS.lid1 + 18, 150], M.ssDark, 'y', 10);
  cylinder(lid, 9, 118, [0, VS.lid1 + 44, 150], M.black, 'x', 12).name = `${key} lid handle`;
  block(lid, [60, 18, 74], [0, VS.lid1 + 26, -230], M.ssDark).name = `${key} lid hinge arm`;
  block(lid, [26, 24, 24], [0, VS.lid1 + 11, -262], M.ssDark).name = `${key} lid hinge web`;
  block(lid, [60, 30, 40], [0, VS.lid1 + 12, -186], M.ssDark).name = `${key} lid arm boss`;
  cylinder(lid, 13, 50, [0, VS.hingeY, VS.hingeW], M.chrome, 'x', 16).name = `${key} hinge knuckle`;
  label(lid, [`產氫桶 ${key}`], 150, 40, [0, VS.lid1 + capH + .6, 10], 0, { font: 40 })?.rotation.set(-Math.PI / 2, 0, 0);
  // 固定鉸鏈座（焊在筒身法蘭後方，避開鎖環）
  for (const s of [-1, 1]) {
    block(g, [18, 54, 40], [s * 44, VS.hingeY - 8, -272], M.ssDark).name = `${key} hinge bracket`;
    block(g, [18, 16, 120], [s * 44, 1404, -228], M.ssDark).name = `${key} hinge bracket foot`;
    block(g, [18, 48, 16], [s * 44, 1433, -260], M.ssDark).name = `${key} hinge bracket riser`;
  }
  cylinder(g, 5, 120, [0, VS.hingeY, VS.hingeW], M.chrome, 'x', 10).name = `${key} hinge pin`;

  // 氣彈簧放在鉸鏈外側；固定點在水冷套後側，避開鎖環半徑與燃料匣抽換路徑。
  // 自製幾何只標元件編號，不增加 core 模型實例。尺寸為配置示意。
  const gasSpring = tagPart(new THREE.Group(), REF.gasSpring);
  gasSpring.name = `${key} lid gas spring`; gasSpring.userData.cableHost = false; g.add(gasSpring);
  const fixedPin = V(side * 172, 1280, -185), lidPin = V(side * 172, 1524, -230);
  block(gasSpring, [56, 18, 56], [side * 150, 1280, -167], M.ssDark).name = `${key} gas spring shell bracket`;
  cylinder(gasSpring, 5, 40, [side * 160, 1280, -185], M.chrome, 'x', 12).name = `${key} gas spring fixed pin`;
  // 球眼在臂板外側，橫銷穿過臂板後才接球眼，避免把桿端埋進臂板。
  block(lid, [132, 12, 18], [side * 76, 1524, -230], M.ssDark).name = `${key} gas spring lid arm`;
  cylinder(lid, 5, 40, [side * 160, 1524, -230], M.chrome, 'x', 12).name = `${key} gas spring lid pin`;
  const gasAxis = new THREE.Group(); gasAxis.position.copy(fixedPin); gasSpring.add(gasAxis);
  const gasBody = cylinder(gasAxis, 9, 150, [0, 85, 0], M.black, 'y', 18); gasBody.name = `${key} gas spring body`;
  cylinder(gasAxis, 6, 10, [0, 5, 0], M.chrome, 'y', 12).name = `${key} gas spring base eye`;
  const gasRod = cylinder(gasAxis, 4, 1, [0, 0, 0], M.chrome, 'y', 12); gasRod.name = `${key} gas spring rod`;
  const gasEnd = cylinder(gasAxis, 6, 10, [0, 0, 0], M.chrome, 'y', 12); gasEnd.name = `${key} gas spring rod eye`;
  const gasTarget = V(), gasDirection = V(), gasUp = V(0, 1, 0), gasHingeAxis = V(1, 0, 0);

  // ---- 槽內：水（錐段＋直段）、氣泡、液面
  const water = M.water.clone(), cone = new THREE.Mesh(new THREE.CylinderGeometry(VS.rIn - 3, 2, VS.shell0 - VS.coneTip, 40), water);
  cone.geometry.translate(0, (VS.shell0 - VS.coneTip) / 2, 0); cone.position.y = VS.coneTip; cone.userData.fx = true; cone.renderOrder = 1; g.add(cone);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(VS.rIn - 3, VS.rIn - 3, 1, 40), water);
  col.geometry.translate(0, .5, 0); col.position.y = VS.shell0; col.userData.fx = true; col.renderOrder = 1; g.add(col);
  const NB = 90, bub = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), M.bubble, NB);
  bub.userData.fx = true; bub.frustumCulled = false; bub.renderOrder = 4; bub.name = `${key} bubbles`; g.add(bub);
  // 切線進水渦流、排液渦流（同一條螺旋路徑：從進水口沿錐壁旋到出口）、水冷套內冷卻水螺旋
  const swirlPts = [];
  for (let i = 0; i <= 60; i++) {
    const f = i / 60, y = 700 - f * (700 - VS.coneTip - 20), a = (150 + f * 900) * D2R;
    const r = Math.max(18, (VS.rIn - 18) * Math.min(1, (y - VS.coneTip) / (VS.shell0 - VS.coneTip)));
    swirlPts.push(V(side * r * Math.cos(a) + x, y, r * Math.sin(a) + z));
  }
  const swirl = flowDots(g.parent, new THREE.CatmullRomCurve3(swirlPts), { color: 0x6fd0ff, r: 5, spacing: 46, dash: 14, name: `${key} inlet swirl` });
  const jPts = [];
  for (let i = 0; i <= 90; i++) { const f = i / 90, a = (f * 3 * 360 - 20 * f) * D2R, y = 760 + f * 540; jPts.push(V(side * 177 * Math.cos(a) + x, y, 177 * Math.sin(a) + z)); }
  const jflow = flowDots(g.parent, new THREE.CatmullRomCurve3(jPts), { color: 0x2fe0c8, r: 5, spacing: 60, dash: 16, name: `${key} jacket flow` });

  const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3();
  const waterCol = new THREE.Color(0x5fb5ee), slurryCol = new THREE.Color(0xc8cdcf);
  // 氣泡種子僅建立時計算；每格只更新正在顯示的粒子。
  const seeds = Array.from({ length: NB }, (_, i) => [hash(i, 1), .35 + .5 * hash(i, 2), (hash(i, 3) - .5) * 190, (hash(i, 4) - .5) * 170, hash(i, 5)]);
  batchNamedStatic(ring, [`${key} ring lug`]);
  batchNamedStatic(lid, [`${key} lid lug`]);
  // ---- 狀態：s = { level, rate, ring 0 鎖～1 開, lid 0～1, heat, slurry, coolFlow, win, drain }
  function set(s, t) {
    // 鎖環：外側耳片往正面轉 22.5°（A、B 鏡像）
    ring.rotation.y = side > 0 ? -s.ring * 22.5 * D2R : s.ring * 22.5 * D2R;
    const tab = tabLocal.clone(); tab.x *= side; tab.applyAxisAngle(V(0, 1, 0), ring.rotation.y);
    ram.aim(tab.sub(V(...tr)));
    hinge.rotation.x = -s.lid * VS.lidOpen * D2R;
    gasTarget.copy(lidPin).sub(hinge.position).applyAxisAngle(gasHingeAxis, hinge.rotation.x).add(hinge.position);
    gasDirection.copy(gasTarget).sub(fixedPin);
    const gasLength = gasDirection.length();
    gasAxis.quaternion.setFromUnitVectors(gasUp, gasDirection.normalize());
    gasRod.scale.y = gasLength - 165; gasRod.position.y = (155 + gasLength - 10) / 2;
    gasEnd.position.y = gasLength - 5;
    heatMat.emissiveIntensity = s.heat * (.55 + .25 * Math.sin(t * 6));
    // 水位
    const lv = s.level, fc = Math.max(0, Math.min(1, (lv - VS.coneTip) / (VS.shell0 - VS.coneTip)));
    cone.visible = fc > .01; cone.scale.set(Math.max(fc, .01), Math.max(fc, .01), Math.max(fc, .01));
    col.visible = lv > VS.shell0 + 1; col.scale.y = Math.max(1, lv - VS.shell0);
    water.color.copy(waterCol).lerp(slurryCol, Math.min(1, s.slurry * .85));
    water.opacity = .5 + .3 * s.slurry;
    sightLiq.scale.y = Math.max(1, Math.min(1360, lv) - 712); sightLiq.visible = lv > 715;
    switches[0].material.emissiveIntensity = lv >= VS.levelLo ? 2 : 0;
    switches[1].material.emissiveIntensity = lv >= VS.levelHi ? 2 : 0;
    // 氣泡：每顆的起點、速度由雜湊決定，高度 = 相位 × 液深；數量隨反應速率
    const n = Math.round(NB * Math.min(1, s.rate)), top = lv - 6;
    bub.count = top < CART.bottom + 40 ? 0 : n;
    bub.visible = bub.count > 0;
    for (let i = 0; i < bub.count; i++) {
      const seed = seeds[i], ph = (seed[0] + t * seed[1]) % 1, y0 = CART.bottom + 10;
      const px = seed[2], pz = seed[3] + Math.sin(t * 3 + i) * 4;
      const rr = 2.2 + 3.5 * seed[4] * (.6 + ph * .6);
      tmpP.set(px, y0 + ph * (top - y0), pz); tmpS.set(rr, rr, rr); tmpM.compose(tmpP, tmpQ, tmpS); bub.setMatrixAt(i, tmpM);
    }
    bub.instanceMatrix.needsUpdate = true;
    swirl.set(t, s.win || s.drain, { speed: s.drain ? 420 : 300, color: s.drain && s.slurry > .3 ? 0xe0ddd2 : 0x6fd0ff });
    jflow.set(t, s.coolFlow > .03, { speed: 120 + 300 * s.coolFlow });
  }
  return { group: g, key, lockSw, side, nozzles: N, ring, hinge, lid, ram, gasSpring, gasAxis, gasRod, te, heaterBox: hb, set, cartAt: world([0, CART.bottom + .5, 0]), lockSwitchAt: world(P(270, 1378, 0)), lidHandleAt: () => lid.localToWorld(V(0, VS.lid1 + 44, 150)) };
}
