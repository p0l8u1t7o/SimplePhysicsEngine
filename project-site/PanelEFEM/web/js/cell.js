// EFEM 機台：框架、面板、FFU、安全門、操作面板、離子風棒、對位站；以及載具型 AGV（站內暫代，已登記 core/REQUESTS.md）。
import * as THREE from 'three';
import { block, cylinder, decal, plate, bevelBox } from '@core/geom/shapes.js';
import { finishWindows, finishTable } from './finish-detail.js';
import { MAT, finished } from '@core/geom/materials.js';
import { signalTower, hmi, estop } from '@core/models/indicators.js';
import { ionizer } from '@core/models/equipment.js';
import { doorSwitch } from '@core/models/motion.js';
import { visionCamera, codeReader } from '@core/models/vision.js';
import { barLight } from '@core/models/lights.js';
import { safetyScanner } from '@core/models/equipment.js';
import { LOAD_PORT } from '@core/models/panel.js';
import { tagPart } from '@core/models/parts.js';

const named = (m, n) => { m.name = n; return m; };
const group = (parent, name) => { const g = new THREE.Group(); g.name = name; parent.add(g); return g; };
const SKIN = finished(new THREE.MeshStandardMaterial({ color: 0xe6eaec, roughness: .5, metalness: .1 }), 'polymer');
const CLEAR = new THREE.MeshStandardMaterial({ color: 0xb6dce0, roughness: .14, transparent: true, opacity: .085, depthWrite: false, side: THREE.DoubleSide });
CLEAR.userData.sceneLight = { color: 0x8fb9be, opacity: .12 };
const FFU_BODY = new THREE.MeshStandardMaterial({ color: 0xd5dadd, roughness: .5, metalness: .2 });
const FILTER = new THREE.MeshStandardMaterial({ color: 0xf5f8f9, roughness: .9 });

export function createEfem(scene, L) {
  const root = group(scene, 'efem'), E = L.efem, p = E.post, xm = L.lpX[1] + LOAD_PORT.width / 2 + 2.5, zIn = LOAD_PORT.plate, topY = 2090;
  const { x0, x1, z1 } = E, bar = (size, pos) => named(block(root, size, pos, finished(MAT.frame)), 'frame');
  // ---- 框架：前排立柱退到介面板後方，框架與 Load Port 介面板不重疊
  const zf = zIn + 1 + p / 2, zb = z1 - p / 2, y0 = 60;
  const xs = [x0 + p / 2, xm + p / 2 + 1, x1 - p / 2];
  for (const x of xs) for (const z of [zf, zb]) {
    bar([p, topY - y0, p], [x, (topY + y0) / 2, z]);
    named(cylinder(root, 14, 46, [x, 37, z], MAT.steel, 'y', 20), 'foot stem'); named(cylinder(root, 38, 14, [x, 7, z], MAT.black, 'y', 28), 'foot');
  }
  const span = (a, b, y, z) => bar([b - a - p, p, p], [(a + b) / 2, y, z]);
  for (const y of [y0 + p / 2, topY - p / 2]) { span(xs[1], xs[2], y, zf); span(xs[0], xs[1], y, zb); span(xs[1], xs[2], y, zb); for (const x of xs) bar([p, p, zb - zf - p], [x, y, (zf + zb) / 2]); }
  span(xs[0], xs[1], topY - p / 2, zf); span(xs[0], xs[1], LOAD_PORT.height + p / 2 + 6, zf);
  // ---- 外板：前上方鈑金、右前鈑金（操作面）、兩側與背面透明視窗、背面預留封板
  const w = E.wallT, sheet = (size, pos, m, n) => named(block(root, size, pos, m), n);
  sheet([xm - x0, topY - LOAD_PORT.height - 3, w], [(x0 + xm) / 2, (topY + LOAD_PORT.height + 3) / 2, zIn - w / 2 + .5], CLEAR, 'front window');
  for (const [a, b] of [[x0, L.lpX[0] - LOAD_PORT.width / 2 - 1], [L.lpX[0] + LOAD_PORT.width / 2 + 1, L.lpX[1] - LOAD_PORT.width / 2 - 1]]) sheet([b - a, LOAD_PORT.height - 60, w], [(a + b) / 2, LOAD_PORT.height / 2 + 30, zIn - w / 2 + .5], SKIN, 'front filler');
  sheet([x1 - xm - 1, 900, w], [(x1 + xm) / 2, 510, zIn - w / 2 + .5], SKIN, 'front skin'); sheet([x1 - xm - 1, topY - 963, w], [(x1 + xm) / 2, (topY + 963) / 2, zIn - w / 2 + .5], CLEAR, 'front window');
  for (const [x, s] of [[x0, -1], [x1, 1]]) {
    sheet([w, 820, z1 - zIn - 8], [x + s * w / 2, 480, (z1 + zIn) / 2 + 2], SKIN, 'side skin'); sheet([w, topY - 895, z1 - zIn - 8], [x + s * w / 2, (topY + 895) / 2, (z1 + zIn) / 2 + 2], CLEAR, 'side window');
  }
  sheet([x1 - x0, 820, w], [(x0 + x1) / 2, 480, z1 + w / 2], SKIN, 'back skin'); sheet([x1 - x0, topY - 895, w], [(x0 + x1) / 2, (topY + 895) / 2, z1 + w / 2], CLEAR, 'back window');
  // 製程機台介面（預留）：封板
  finishWindows(root, E, zIn, topY);
  const bx = 0, blank = sheet([900, 420, 8], [bx, 1130, z1 + w + 5], MAT.steelDark, 'tool interface blank'); void blank;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) named(cylinder(root, 9, 8, [bx + sx * 420, 1130 + sy * 180, z1 + w + 13], MAT.steel, 'z', 16), 'blank bolt');
  decal(root, 640, 120, [bx, 1130, z1 + w + 11], [0, 0, 0], ['製程機台介面（預留）'], { bg: '#3a4148', fg: '#ffffff' });
  // ---- FFU（3 台）
  const n = 3, fw = (x1 - x0 - 40) / n;
  sheet([x1 - x0, 12, z1 - zIn], [(x0 + x1) / 2, topY + 6.5, (z1 + zIn) / 2], SKIN, 'ffu plenum plate');
  for (let k = 0; k < n; k++) {
    const cx = x0 + 20 + fw * (k + .5);
    named(block(root, [fw - 30, E.h - topY - 40, z1 - 160], [cx, (E.h + topY - 12) / 2, z1 / 2 + 8], FFU_BODY), 'ffu'); named(cylinder(root, 210, 24, [cx, E.h - 14, z1 / 2 + 8], MAT.steelDark, 'y', 40), 'ffu fan');
    named(cylinder(root, 60, 6, [cx, E.h + 1, z1 / 2 + 8], MAT.steel, 'y', 28), 'ffu hub');
    named(block(root, [fw - 150, 14, z1 - 260], [cx, topY - 9, z1 / 2 + 8], FILTER), 'ffu filter');
  }
  // ---- 右側維修門：把手與門開關
  const dz = L.robotZ; named(block(root, [14, 180, 24], [x1 + w + 8, 1120, dz + 430], MAT.steelDark), 'door handle');
  decal(root, 260, 90, [x1 + w + 1.4, 1560, dz], [0, Math.PI / 2, 0], ['維修門（互鎖）'], { bg: '#f2c230', fg: '#1d2126' });
  const sw = doorSwitch.create(); sw.root.position.set(x1 - 24, topY - p - 16, dz + 380); sw.root.rotation.y = Math.PI / 2; root.add(sw.root); tagPart(sw, 'P-00082');
  // ---- 操作面：HMI、急停、三色燈
  const px = (xm + x1) / 2, face = zIn - w + .5, panel = hmi.create({ display: true, text: false }); panel.root.position.set(px, 1330, face - 27); panel.root.rotation.y = Math.PI; root.add(panel.root); tagPart(panel, 'P-00075');
  const stop = estop.create({ box: { size: [70, 90, 40] } }); stop.root.position.set(px + 300, 1180, face - 42); stop.root.rotation.y = Math.PI; root.add(stop.root); tagPart(stop, 'P-00080');
  const tower = signalTower.create({ poleH: 160 }); tower.root.position.set(x1 - 70, topY + 13 + 0, zf - 20 + 30); root.add(tower.root); tagPart(tower, 'P-00084');
  // ---- 離子風棒：兩台 Load Port 開口上方與對位站上方
  const ion = [];
  for (const [x, z] of [...L.lpX.map(x => [x, zf + p / 2 + 16]), [L.aligner.x, L.aligner.z + 420]]) {
    const y = x === L.aligner.x ? 1560 : LOAD_PORT.height + 34, set = group(root, 'ion bar set'); set.userData.coreModel = 'ionizer'; tagPart(set, 'P-00323');      // 一支風棒算一項，風嘴是它的零件
    if (x === L.aligner.x) { named(block(root, [640, 30, 30], [x, y - 1, z], MAT.steelDark), 'ion bar'); for (const s of [-1, 1]) named(block(root, [20, topY - p - y - 14, 20], [x + s * 250, (topY - p + y + 14) / 2, z], MAT.frame), 'ion hanger'); named(block(root, [540, 20, 20], [x, topY - p - 10, z + 21], MAT.frame), 'ion tie'); }
    else named(block(root, [560, 30, 30], [x, y - 1, z], MAT.steelDark), 'ion bar');
    for (let k = -2; k <= 2; k++) { const i = ionizer.create({ label: false }); i.root.position.set(x + k * 110, y - 16.5, z); i.root.rotation.z = Math.PI; set.add(i.root); ion.push(i); }
  }
  // 電控箱（櫃內不展開，第二段才做）
  named(block(root, [520, 560, 330], [px + 40, 380, z1 - p - 200], MAT.cabinet), 'electrical box');
  return { root, tower, panel, stop, topY, inner: { x0: x0 + p, x1: x1 - p, z0: 125, z1: z1 - p } };
}

// ---------------------------------------------------------------- 對位站：中央吸盤＋四支外側支撐（高度依 mapping 的翹曲值調整），XYθ 微動；兩支角落相機與讀碼器
export function createAligner(scene, L) {
  const root = group(scene, 'aligner'), A = L.aligner, W = L.panel.panelW, D = L.panel.panelD; root.position.set(A.x, 0, A.z); root.rotation.y = -Math.PI / 2;
  named(block(root, [560, 40, 560], [0, 80, 0], MAT.alu), 'aligner base'); for (const sx of [-1, 1]) for (const sz of [-1, 1]) named(cylinder(root, 26, 60, [sx * 230, 30, sz * 230], MAT.black, 'y', 24), 'aligner foot');
  named(block(root, [320, 620, 320], [0, 410, 0], SKIN), 'aligner column');
  const y = A.y, xy = group(root, 'aligner xy'), rot = group(xy, 'aligner theta');
  named(block(root, [360, 24, 360], [0, 732, 0], MAT.steelDark), 'aligner x base'); named(block(xy, [320, 40, 320], [0, 764.5, 0], MAT.alu), 'aligner xy table');
  named(cylinder(rot, 120, 60, [0, 815, 0], MAT.steelDark, 'y', 40), 'aligner theta motor');
  named(cylinder(rot, 60, y - 90 - 845, [0, (845 + y - 90) / 2, 0], MAT.alu, 'y', 32), 'aligner spindle');
  const armX = 205, arm = named(block(rot, [2 * armX + 50, 22, 60], [0, y - 101 + 22 - 11 - 11, 0], MAT.alu), 'aligner cross'); void arm;
  for (const s of [-1, 1]) named(block(rot, [40, 22, D * .62], [s * armX, y - 79, 0], MAT.alu), 'aligner cross');
  const chuck = group(rot, 'aligner chuck'), pins = group(rot, 'aligner pins');
  named(cylinder(chuck, 62, 12, [0, y - 6.7, 0], MAT.black, 'y', 40), 'aligner chuck pad'); named(cylinder(chuck, 26, 56, [0, y - 40, 0], MAT.steel, 'y', 28), 'aligner chuck stem');
  for (const s of [-1, 1]) for (const k of [-1, 1]) { named(cylinder(pins, 9, 8, [s * armX, y - 4.7, k * D * .27], MAT.black, 'y', 20), 'aligner pin pad'); named(cylinder(pins, 6, 50, [s * armX, y - 33, k * D * .27], MAT.steel, 'y', 16), 'aligner pin'); }
  // 相機架：立柱在面板側邊（不在 fork 進出的方向），懸臂伸到兩個對角角落與 ID 讀碼器上方
  finishTable(xy, rot, y);
  const cam = [], hy = y + 330, zb = D / 2 + 40, xp = W / 2 + 70;
  for (const s of [-1, 1]) named(block(root, [40, hy + 105, 40], [xp, (hy + 105) / 2, s * (D / 2 - 40)], MAT.frame), 'camera post');
  named(block(root, [40, 40, 2 * zb + 40], [xp, hy + 125, 0], MAT.frame), 'camera rail');
  for (const s of [-1, 1]) {
    named(block(root, [xp - 20 + W / 2 + 10, 40, 40], [(xp - 20 - W / 2 - 10) / 2, hy + 125, s * zb], MAT.frame), 'camera beam');
    const c = visionCamera.create({ fov: 16, spot: false, label: false }); c.root.position.set(s * (W / 2 - 12), hy - 40, s * (D / 2 - 12)); root.add(c.root); cam.push(c); tagPart(c, 'P-00263');
    named(block(root, [36, 120, 14], [s * (W / 2 - 12), hy + 62, s * (D / 2 + 12.6)], MAT.steelDark), 'camera bracket');
  }
  const light = barLight.create({ length: 240 }); light.root.rotation.y = Math.PI / 2; light.root.position.set(-40, hy + 66, -zb); root.add(light.root); tagPart(light, 'P-00394');
  for (const k of [-1, 1]) named(block(root, [20, 16, 30], [-40 + k * 80, hy + 98, -zb], MAT.steelDark), 'light bracket');
  const reader = codeReader.create({ axis: '-y', beamL: 260, view: false, spot: false }); reader.root.position.set(20, hy + 20, zb - 50); root.add(reader.root); tagPart(reader, 'P-00048');
  named(block(root, [30, 100, 9], [20, hy + 70, zb - 25], MAT.steelDark), 'reader bracket');
  // 視野光束（效果）
  const fan = []; for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.ConeGeometry(34, 280, 4, 1, true), new THREE.MeshBasicMaterial({ color: 0x67c7ff, transparent: true, opacity: .22, depthWrite: false, side: THREE.DoubleSide })); m.name = 'camera view'; m.userData.fx = true; m.position.set(s * (W / 2 - 12), hy - 190, s * (D / 2 - 12)); m.rotation.y = Math.PI / 4; m.visible = false; root.add(m); fan.push(m); }
  function set({ dx = 0, dz = 0, rot: a = 0, light: on = 0, scan = 0, warp = 0, warpPin = 0 } = {}) {
    xy.position.set(dx, 0, dz); rot.rotation.y = a * Math.PI / 180; chuck.position.y = warp; pins.position.y = warpPin;
    for (const c of cam) c.set(on); for (const f of fan) f.visible = on > .5; light.set({ light: on }); reader.set(!!scan);
  }
  return { root, xy, rot, chuck, pins, cam, reader, light, fan, set, armX };
}

// ---------------------------------------------------------------- 載具型 AGV：全向底盤＋兩段式移載叉（伸到 Load Port 上方放下 FOUP）
// 局部座標：原點＝地面、車身中心；FOUP 朝 +Z 送出。叉面高度 fork＝FOUP 底板底面高度。
export function createAgv(scene, name, L) {
  const root = group(scene, name), forkX = 215, W = 760, D = 620, deck = 800; root.userData.cableHost = false; root.userData.noBom = 'AGV 是示範線周邊，是否由本案供應待確認，不列入機台成本';
  const body = named(bevelBox(W, 300, D, MAT.agv, 18), 'agv body'); body.position.set(0, 205, 0); root.add(body);
  named(block(root, [W + 8, 60, D + 8], [0, 90, 0], MAT.agvDark), 'agv bumper');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) named(cylinder(root, 50, 60, [sx * 260, 50, sz * 200], MAT.black, 'x', 28), 'agv wheel');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) named(block(root, [50, deck - 370, 50], [sx * 300, (deck + 340) / 2, sz * 240], MAT.steelDark), 'agv post');
  named(block(root, [660, 24, 560], [0, deck - 3, 0], MAT.alu), 'agv deck'); named(block(root, [560, 220, 20], [0, 560, -240], MAT.agvDark), 'agv back cover');
  for (const sx of [-1, 1]) { const s = safetyScanner.create({ zones: false }); s.root.position.set(sx * (W / 2 - 80), 360, D / 2 - 90); s.root.scale.setScalar(.6); s.root.name = 'agv scanner'; root.add(s.root); }
  const lampMat = MAT.green.clone(), lamp = named(block(root, [W - 200, 14, 6], [0, 300, D / 2 + 2], lampMat), 'agv lamp'); void lamp;
  // 移載叉：升降台 → 中段（走一半）→ 前叉
  const lift = group(root, 'agv lift'); lift.userData.cableHost = false;
  for (const s of [-1, 1]) { const r = named(block(lift, [22, 30, 540], [s * (forkX - 27), -40.5, 0], MAT.steelDark), 'agv slide base'); r.userData.guide = name + '-1'; }
  const mid = group(lift, 'agv mid'), fork = group(mid, 'agv fork'); mid.userData.cableHost = fork.userData.cableHost = false;
  for (const s of [-1, 1]) {
    const m = named(block(mid, [22, 22, 540], [s * (forkX - 27), -14, 0], MAT.steel), 'agv slide middle'); m.userData.on = name + '-1'; m.userData.guide = name + '-2';
    const f = named(block(fork, [30, 24, 540], [s * forkX, -12.5, 0], MAT.steelDark), 'agv fork arm'); f.userData.on = name + '-2';
  }
  const S = { x: 0, z: L.agvZ, fork: 940, ext: 0, on: 0 };
  function set(v = {}) { for (const k in S) if (v[k] !== undefined) S[k] = v[k]; root.position.set(S.x, 0, S.z); lift.position.y = S.fork; mid.position.z = S.ext / 2; fork.position.z = S.ext / 2; lampMat.emissiveIntensity = S.on ? .9 : .12; }
  set();
  return { root, lift, mid, fork, set, deck };
}
