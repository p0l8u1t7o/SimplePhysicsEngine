// 後排設備：無塵室組裝（Z3）與出廠測試、包裝、出貨（Z4）；另有廠房（潔淨牆、地面分區、圍籬）。外形都是示意。
import { guards, partition, portal, testerTrim } from './trim.js';
import * as THREE from 'three';
import { MAT } from '@core/geom/materials.js';
import { floorText } from '@core/geom/shapes.js';
import { panelLoadPort } from '@core/models/panel.js';
import { operator } from '@core/models/people.js';
import { nutrunner, solenoidValve, doorSwitch } from '@core/models/motion.js';
import { codeReader } from '@core/models/vision.js';
import { gauge } from '@core/models/hardware.js';
import { pallet } from '@core/models/transport-handling.js';
import { create as createAgv } from '@core/models/agv-forklift.js';
import { signalTower, hmi, estop } from '@core/models/indicators.js';
import { lightCurtain } from '@core/models/sensors.js';
import { meshPanel } from '@core/geom/shapes.js';
import { SPEC, val } from './spec.js';
import { tagPart } from '@core/models/parts.js';
import { group, box, cyl, seat, legs, sign, rollerBed, MACHINE, R90 } from './front.js';

const DARK = MAT.steelDark, WIN = new THREE.MeshStandardMaterial({ color: 0xcfe4ec, roughness: .1, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide });
export const TRAY = { t: 60, post: 30 };

// 組裝托盤：兩支縱梁托 FOUP 輸送軌、四角立柱托殼體底面；中央開口讓 RFID 從下方貼附
export function createTray(scene, L, i) {
  const g = group(scene, `assembly tray ${i + 1}`, 0, 0, { partRef: 'P-00465' }), T = TRAY.t, x = L.w / 2 - 44;
  for (const s of [-1, 1]) { box(g, [92, T, L.d + 60], [s * x, T / 2, 0], MAT.alu, 'tray beam'); box(g, [2 * x - 92, T - 10, 60], [0, T / 2, s * (L.d / 2 - 2)], MAT.alu, 'tray cross'); for (const z of [-1, 1]) box(g, [20, TRAY.post, 60], [s * (L.w / 2 - 12), T + TRAY.post / 2, z * (L.d / 2 - 90) - 18], MAT.ppSolid, 'tray post'); for (const z of [-1, 1]) box(g, [14, TRAY.post + 22, 44], [s * (L.w / 2 + val(SPEC.move.stopGap) + 7), T + (TRAY.post + 22) / 2, z * (L.d / 2 - 160)], MAT.steelBlue, 'tray stop'); }
  return { root: g, seat: seat(g, { pos: [0, T, 0], yaw: 0 }) };
}
const person = (scene, name, x, z, yaw) => { const m = operator.create({ suit: 0xe8eef2, vest: false, helmet: 0xf6f9fb }); m.root.name = name; m.root.position.set(x, 0, z); m.root.rotation.y = yaw; m.root.userData.noBom = '作業員不是設備'; scene.add(m.root); return m; };
// 作業中：彎腰、雙手在工件前小幅移動（位置由時間決定）
const work = (m, s, y = 980) => m.set(s.work ? { bend: .3, hands: [-1, 1].map(k => [k * (170 + 60 * Math.sin(s.t * .9 + k)), y + 70 * Math.sin(s.t * .6 + k * 1.3), 400]) } : {});
const bench = (g, w, d, top, bom, name) => { const b = group(g, name, 0, 0, bom); box(b, [w, 40, d], [0, top - 20, 0], MAT.alu, 'bench top'); legs(b, [-w / 2 + 50, w / 2 - 50], [-d / 2 + 50, d / 2 - 50], top - 40); return b; };

export function createZ3(scene, L) {
  const g = group(scene, 'z3'), { P, zA, zD, D } = L, r = L.roll, out = {}, cw = L.w + 90, at = (o, x, z) => { o.position.x = x; o.position.z = z; return o; };
  // 殼體組裝線：上層送托盤、下層回流；兩端是升降台
  const n6 = P(6) + 560, n0 = P(0) - 560; rollerBed(g, 'tray conveyor', 'x', n6, n0, zA, cw, r, { pitch: 150, out: 90 }); rollerBed(g, 'tray return lane', 'x', P(6) + 520, P(0) - 520, zA, cw, L.low, { pitch: 300 });
  const lift = (name, x) => { const m = group(g, name, x, zA, { partRef: 'P-00458' }), t = new THREE.Group(); t.name = 'lift table'; m.add(t); for (const s of [-1, 1]) { box(m, [90, r + 40, 60], [s * 300, (r + 40) / 2, -cw / 2 - 90], MACHINE, 'lift column'); box(t, [60, 50, cw + 60], [s * 300, -25, -28], MAT.steelBlue, 'lift arm'); } return y => { t.position.y = y; }; };
  out.liftA = lift('tray lift start', P(0)); out.liftB = lift('tray lift end', P(6));
  // 3-2 齒排料架（6 支，前端朝 R4）
  const len = L.F.panelD - 80, rkX = 13500 + len / 2, rk = group(g, 'comb rack', rkX, 6700, { partRef: 'P-00466' }), cy = L.H + 200; box(rk, [470, 30, 640], [0, L.H + 14, 0], MAT.alu, 'comb rack top'); legs(rk, [-190, 190], [-270, 270], L.H); sign(rk, '支撐齒排', [0, L.H - 120, -322], [0, Math.PI, 0], 300, 90); box(rk, [420, 120, 8], [0, L.H - 120, -315], MACHINE, 'rack plate');
  out.combSeat = Array.from({ length: 6 }, (_, k) => ({ pos: [13500, cy, 6700 + (k - 2.5) * 96], yaw: -90 })); for (let k = 0; k < 6; k++) box(rk, [360, 8, 60], [0, L.H + 33, (k - 2.5) * 96], MAT.ppSolid, 'comb cradle');
  out.combSeat = out.combSeat.map(S => ({ ...S, node: seat(g, S) }));
  // 3-3 翻轉鎖附：背後立柱、兩支夾臂夾殼體側面抬高翻轉；龍門吸盤頭放底板、凸緣，雙軸鎖附
  const x = P(2), fs = group(g, 'flip and fasten station', x, zA, { partRef: 'P-00467' }), Ya = L.flipY, zc = -L.d / 2 - 260, sw = L.w / 2; for (const s of [-1, 1]) box(fs, [120, 2080, 100], [s * (sw + 130), 1052, zc], MACHINE, 'flip column'), box(fs, [200, 12, 220], [s * (sw + 130), 6, zc], DARK, 'flip foot'); box(fs, [2 * sw + 380, 90, 100], [0, 2137, zc], MACHINE, 'flip column top');
  for (const s of [-1, 1]) {
    const px = s * (sw + 130);
    box(fs, [96, 1970, 6], [px, 1052, zc - 53], MAT.alu, 'flip column cover');
    box(fs, [24, 1890, 4], [px, 1052, zc - 58], MAT.steelBlue, 'flip column channel');
    for (const a of [-1, 1]) cyl(fs, 10, 12, [px + a * 78, 18, zc - 80], MAT.steel, 'y', 'flip anchor', 6);
  }
  const ride = new THREE.Group(); ride.name = 'flip carriage'; fs.add(ride); const arms = [-1, 1].map(s => { const a = new THREE.Group(); a.name = 'flip arm'; ride.add(a); box(a, [70, 90, 38 - zc], [s * (sw + 130), 0, (zc + 52 + 90) / 2], MAT.steelBlue, 'flip arm beam'); return [a, s]; });
  const rot = new THREE.Group(); rot.name = 'flip rotor'; ride.add(rot); const pads = [-1, 1].map(s => { const p = new THREE.Group(); p.name = 'flip pad'; rot.add(p); cyl(p, 34, 60, [s * (sw + 65), 0, 0], MAT.steel, 'x', 'flip shaft', 28); box(p, [24, 200, 220], [s * (sw + 23), 0, 0], MAT.black, 'flip pad plate'); return [p, s]; });
  const mid = 30 + (L.shellTop - 30) / 2; out.flipSeat = new THREE.Object3D(); out.flipSeat.position.y = -mid; rot.add(out.flipSeat); out.flipMid = mid;
  const gz0 = -L.d / 2 - 90, gz1 = L.flangeZ - zA + 170, by = 2520, gan = group(fs, 'fasten gantry'); for (const [z, side] of [[gz0 - 60, 1], [gz1 + 20, 1]]) for (const s of [-1, 1]) { const px = s * (z < 0 ? sw + 310 : sw + 60); box(gan, [90, by - 57, 90], [px, (by - 57) / 2 + 12, z], MAT.frame, 'gantry post'); box(gan, [150, 12, 150], [px, 6, z], DARK, 'gantry foot'); }
  box(gan, [2 * sw + 720, 90, 90], [0, by, gz0 - 60], MAT.frame, 'gantry cross'); box(gan, [2 * sw + 220, 90, 90], [0, by, gz1 + 20], MAT.frame, 'gantry cross'); for (const q of [-1, 1]) box(gan, [70, 90, gz1 - gz0 - 10], [q * 125, by, (gz0 + gz1) / 2 - 20], MACHINE, 'gantry beam');
  const head = new THREE.Group(); head.name = 'fasten head'; gan.add(head); for (const q of [-1, 1]) box(head, [90, 40, 200], [q * 90, by - 66, 0], MAT.steelBlue, 'head carriage'); const zax = new THREE.Group(); zax.name = 'fasten z'; head.add(zax); box(zax, [70, 1800, 60], [0, 960, 0], MAT.alu, 'head column'); box(zax, [170, 20, 170], [0, 50, 0], MAT.alu, 'head plate');
  for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(zax, 24, 40, [a * 58, 20, b * 58], MAT.black, 'y', 'head cup', 24);
  const spin = [-1, 1].map(s => { const q = new THREE.Group(); q.name = 'fasten spindle'; zax.add(q); const m = nutrunner.create({ bodyR: 22, bodyL: 150, socketR: 9, socketH: 60 }); q.add(m.root); return { q, m, s }; }); box(zax, [2 * (sw - 80), 26, 40], [0, 330, 0], MAT.alu, 'spindle rail');
  out.ganBase = new THREE.Object3D(); zax.add(out.ganBase); out.ganBase.rotation.x = Math.PI; out.ganBase.position.y = 12; out.ganFlange = new THREE.Object3D(); zax.add(out.ganFlange); out.ganFlange.position.y = -L.h;
  // 底板、凸緣料架
  const st = group(g, 'plate stand', x, 0, { partRef: 'P-00467' }), top = L.standTop; box(st, [L.w - 40, 30, 1010], [0, top - 15, L.stackZ + 175], MAT.alu, 'plate stand top'); legs(st, [-sw + 70, sw - 70], [L.stackZ - 280, L.stackZ + 630], top - 30);
  const mk = (pos, flip) => { const o = new THREE.Object3D(); o.position.set(...pos); if (flip) o.rotation.x = Math.PI; g.add(o); return o; };
  out.baseSeat = [0, 1, 2].map(k => mk([x, top + 40 + 32 + (2 - k) * 30, L.stackZ], true)); for (const a of [-1, 1]) for (const b of [-1, 1]) box(st, [40, 42, 40], [a * 150, top + 21, L.stackZ + b * 150], MAT.ppSolid, 'plate block');
  out.flangeSeat = [0, 1, 2].map(k => mk([x, top + (2 - k) * 38 - L.shellTop, L.flangeZ], false)); out.standTop = top;
  // 3-4、3-5 人工站的工具台（工件不離開托盤）；3-7 RFID 由下方貼附
  const side = (name, px, pz, bom, label, f) => { const b = bench(at(group(g, name + ' area'), px, pz), 620, 380, 850, bom, name); sign(b, label, [0, 760, f * 192], [0, f > 0 ? 0 : Math.PI, 0], 260, 80); box(b, [300, 100, 6], [0, 760, f * 185], MACHINE, 'bench sign plate'); box(b, [360, 60, 240], [0, 880, 0], MAT.steelBlue, 'part tote'); return b; };
  side('gasket bench', P(3) - 680, 6000, { partRef: 'P-00468' }, '墊圈', 1); side('filter bench', P(4) - 700, 4350, { partRef: 'P-00468' }, '濾網', -1); side('latch bench', D.latch - 750, zD + 750, { partRef: 'P-00468' }, 'latch 細件', 1);
  const nR = Math.floor((n0 - n6) / 150), pR = (n0 - n6) / nR, rfX = n6 + Math.round((P(5) - n6) / pR) * pR, rf = group(g, 'rfid station', rfX, zA, { partRef: 'P-00469' }), rz = new THREE.Group(); rz.name = 'rfid applicator'; rf.add(rz); for (const z of [-1, 1]) { box(rf, [60, 400, 40], [280, 200 + 12, z * (cw / 2 + 60)], MACHINE, 'rfid post'); box(rf, [110, 12, 90], [280, 6, z * (cw / 2 + 60)], DARK, 'rfid foot'); } box(rf, [60, 50, cw + 160], [280, 440, 0], MACHINE, 'rfid beam'); box(rf, [330, 40, 90], [115, 440, -60], MACHINE, 'rfid bracket');
  box(rz, [70, 120, 60], [0, 520, -60], MAT.steelBlue, 'rfid cylinder'); box(rz, [44, 12, 30], [0, 586, -60], MAT.ppSolid, 'rfid pad'); out.tagSeat = new THREE.Object3D(); out.tagSeat.position.set(0, 595, -60); out.tagDx = rfX - P(5); rz.add(out.tagSeat); const rd = codeReader.create({ beamL: 80 }); rd.root.rotation.x = -R90; rd.root.position.set(-120, 480, -60); rf.add(rd.root); box(rf, [80, 26, 80], [-120, 446, -60], DARK, 'reader plate'); box(rf, [60, 26, 60], [-70, 446, -60], DARK, 'reader arm');
  // 門線：雙皮帶，門平放（外側朝上）
  const db = group(g, 'door conveyor', 0, 0, { partRef: 'P-00470' }), x0 = D.end - 420, x1 = D.D0 + 420, bz = L.dh / 2 - 60; for (const s of [-1, 1]) { box(db, [x1 - x0, 60, 50], [(x0 + x1) / 2, L.H - 30.5, zD + s * bz], MAT.belt, 'door belt'); box(db, [x1 - x0, 90, 30], [(x0 + x1) / 2, L.H - 62, zD + s * (bz + 42)], MAT.frame, 'door conveyor side'); }
  for (let q = x0 + 100; q < x1; q += 1450) { legs(db, [q], [zD - bz - 42, zD + bz + 42], L.H - 108); box(db, [40, 40, 2 * bz + 50], [q, L.H - 90, zD], MAT.frame, 'door conveyor cross'); }
  const nl = group(g, 'latch fasten station', D.lock, zD, { partRef: 'P-00471' }); for (const s of [-1, 1]) { box(nl, [90, 1360, 80], [0, 692, s * (L.dh / 2 + 160)], MACHINE, 'fasten column'); box(nl, [170, 12, 140], [0, 6, s * (L.dh / 2 + 160)], DARK, 'fasten foot'); } box(nl, [420, 90, L.dh + 400], [0, 1417, 0], MACHINE, 'fasten beam'); sign(nl, '門蓋板鎖附', [0, 1417, L.dh / 2 + 201], [0, 0, 0], 380, 80);
  guards(db, true, (x0 + x1) / 2, x1 - x0, zD, bz + 57, L.H - 62, 72);
  portal(nl, 0, L.dh / 2 + 160, 80, 90, 1372, 170, 140);
  for (const s of [-1, 1]) box(nl, [12, 86, 6], [s * 199, 1417, L.dh / 2 + 203], MAT.steelBlue, 'fasten legend rim');
  const nz = new THREE.Group(); nz.name = 'latch fasten z'; nl.add(nz); box(nz, [400, 24, 90], [0, 1190, 0], MAT.steelBlue, 'fasten plate'); cyl(nz, 22, 190, [0, 1296, 0], MAT.chrome, 'y', 'fasten rod'); const nr = L.F.latch.map(q => { const m = nutrunner.create({ bodyR: 24, bodyL: 150, socketR: 12, socketH: 60 }); m.root.position.set(q, 960, 0); nz.add(m.root); return m; });
  out.people = { gasket: person(g, 'operator gasket', P(3) + 60, 5960 + (L.d - 620) / 2, Math.PI), filter: person(g, 'operator filter', P(4), 4400 - (L.d - 620) / 2, 0), latch: person(g, 'operator latch', D.latch + 60, zD + 540, Math.PI) };
  out.stage = { liftA: 0 };
  Object.assign(out, { spin, set(s) {
    out.liftA(s.liftA.y); out.liftB(s.liftB.y); const f = s.flip; ride.position.y = f.y; rot.rotation.x = f.rot * Math.PI; for (const [p, q] of pads) p.position.x = q * (1 - f.grip) * 70; for (const [a, q] of arms) a.position.x = q * (1 - f.grip) * 70;
    head.position.z = f.gz - zA; zax.position.y = f.gy; for (const q of spin) { q.q.position.set(q.s * f.px, 95 - f.drive * 125, 0); q.m.set({ turns: f.turn }); } rz.position.y = s.rfid.up * 117; rd.set({ scan: s.rfid.scan });
    nz.position.y = -s.latchLock.down * 222; for (const m of nr) m.set({ turns: s.latchLock.turn }); for (const k of ['gasket', 'filter', 'latch']) work(out.people[k], s[k], k === 'latch' ? 860 : 960);
  } });
  return out;
}

export function createZ4(scene, L) {
  const g = group(scene, 'z4'), S = L.st, out = {}, sw = L.w / 2, sd = L.d / 2;
  const plinth = (name, s, bom, label, f) => { const m = group(g, name, s.pos[0], s.pos[2], bom); box(m, [L.w + 120, 40, L.d + 100], [0, L.H - 20, 0], MAT.alu, 'test bed'); box(m, [L.w + 60, L.H - 160, L.d + 40], [0, (L.H - 160) / 2 + 100, 0], MACHINE, 'test cabinet'); legs(m, [-sw + 60, sw - 60], [-sd + 60, sd - 60], 100, DARK, 60); testerTrim(m, sw, sd, L.H); if (label) sign(m, label, [0, 420, f * (sd + 21)], [0, f > 0 ? 0 : Math.PI, 0], 420, 110); return m; };
  // 4-1 氣密測試：背面充氣接頭前推接上 purge 接頭；壓力表、電磁閥在旁邊立柱
  const lk = plinth('leak tester', S.leak, { partRef: 'P-00472' }, '氣密測試', -1); const noz = new THREE.Group(); noz.name = 'leak nozzle'; lk.add(noz); box(lk, [360, L.H + 60, 90], [0, (L.H + 60) / 2, -sd - 210], MACHINE, 'leak column'); box(noz, [320, 50, 60], [0, L.H + 95, -sd - 118], MAT.steelBlue, 'leak slide'); for (const s of [-1, 1]) cyl(noz, 16, 44, [s * 120, L.H + 95, -sd - 66], MAT.pu, 'z', 'leak cup', 24);
  const gg = gauge.create({}); gg.root.position.set(-90, L.H + 60, -sd - 230); lk.add(gg.root); const sv = solenoidValve.create({}); sv.root.position.set(90, L.H + 78, -sd - 225); lk.add(sv.root); const lamp = box(lk, [160, 22, 30], [0, L.H + 71, -sd - 180], DARK, 'leak lamp'); lamp.position.y = L.H - 60; lamp.position.z = -sd - 258;
  out.leak = { seat: seat(g, S.leak), set: v => { noz.position.z = v.on * 16; lamp.material = v.ng ? MAT.red : v.on > .5 ? MAT.amber : v.ok ? MAT.green : DARK; } };
  // 4-2 門功能：真空＋latch key 的取門頭，往外拉再推回
  const fn = plinth('door function tester', S.func, { partRef: 'P-00473' }, '門功能測試', -1), hd = new THREE.Group(), cy = L.H + (L.F.door.y0 + L.F.door.y1) / 2; hd.name = 'door tester head'; fn.add(hd); box(fn, [420, L.H - 60, 300], [0, (L.H - 60) / 2, sd + 330], MACHINE, 'tester column'); for (const s of [-1, 1]) box(fn, [30, 24, 290], [s * 130, L.H - 48, sd + 330], MAT.steel, 'tester rail');
  box(hd, [360, 40, 90], [0, L.H - 16, sd + 230], MAT.steelBlue, 'tester carriage'); box(hd, [340, cy - L.H + 60, 30], [0, (cy + L.H) / 2 + 34, sd + 200], MAT.alu, 'tester plate'); for (const a of [-1, 1]) for (const b of [-1, 1]) cyl(hd, 22, 24, [a * 60, cy + b * 60, sd + 173], MAT.black, 'z', 'tester cup', 24); box(hd, [2 * L.F.latch[1] + 60, 40, 14], [0, cy, sd + 178], MAT.alu, 'tester key bar'); const keys = L.F.latch.map(x => { const k = new THREE.Group(); k.name = 'tester key'; k.position.set(x, cy, sd + 170.5); hd.add(k); box(k, [24, 5, 14], [0, 0, 0], MAT.chrome, 'tester key blade'); return k; });
  out.func = { seat: seat(g, S.func), set: v => { hd.position.z = -v.near * 171 + v.pull * 150; for (const k of keys) k.rotation.z = v.latch * R90; } };
  // 4-3 Load Port 相容測試：core 的 Panel FOUP Load Port
  const lp = panelLoadPort.create({ size: +L.size, label: 'LP 測試', name: 'load port tester' }); lp.root.position.set(L.lp.x, 0, L.lp.z); g.add(lp.root); tagPart(lp, 'P-00443'); out.lp = lp; out.lpSeat = new THREE.Object3D(); out.lpSeat.position.set(0, L.lp.y, -sd); lp.stage.add(out.lpSeat);
  // 4-4 返修台、4-5 包裝台：工作面兩側開放，作業員側裝光柵
  const rp = group(g, 'repair bench area', S.repair.pos[0], S.repair.pos[2]), rb = bench(rp, L.w + 160, L.d + 60, L.H, { partRef: 'P-00468' }, 'repair bench'); sign(rb, '返修台', [0, L.H - 90, -sd - 32], [0, Math.PI, 0], 300, 80); box(rb, [360, 110, 8], [0, L.H - 90, -sd - 25], MAT.red.clone(), 'bench sign plate').material.emissiveIntensity = .1; out.repair = { seat: seat(g, S.repair) };
  const pk = group(g, 'pack bench area', S.pack.pos[0], S.pack.pos[2]), pb = bench(pk, L.box.w + 60, L.box.d + 40, L.H - 20, { partRef: 'P-00474' }, 'pack bench'); sign(pb, '包裝台', [0, L.H - 110, -L.box.d / 2 - 22], [0, Math.PI, 0], 300, 80); box(pb, [360, 110, 8], [0, L.H - 110, -L.box.d / 2 - 15], MACHINE, 'bench sign plate');
  out.pack = { seat: seat(g, S.pack) }; out.lidX = L.box.w + 130; const lr = group(g, 'box lid stand', S.pack.pos[0] + out.lidX, S.pack.pos[2], { partRef: 'P-00474' }); box(lr, [L.box.w + 40, 30, L.box.d - 60], [0, 155, 0], MAT.alu, 'lid stand top'); legs(lr, [-L.box.w / 2 + 60, L.box.w / 2 - 60], [-L.box.d / 2 + 90, L.box.d / 2 - 90], 140);
  const lc = (name, x, z, w) => { const m = lightCurtain.create({ span: w, height: 1200 }); m.root.position.set(x, 0, z); g.add(m.root); m.root.name = name; tagPart(m, 'P-00081'); return m; }; out.curtains = [lc('light curtain repair', S.repair.pos[0], S.repair.pos[2] + sd + 130, L.w + 330), lc('light curtain pack', S.pack.pos[0], S.pack.pos[2] + L.box.d / 2 + 110, L.box.w + 230)];
  out.people = { repair: person(g, 'operator repair', S.repair.pos[0], S.repair.pos[2] + sd + 490, Math.PI), pack: person(g, 'operator pack', S.pack.pos[0] + 60, S.pack.pos[2] + L.box.d / 2 + 490, Math.PI) };
  // 4-6 出貨：棧板與堆高 AGV
  const pl = { root: group(scene, 'ship pallet', 0, 0, { noBom: '出貨棧板為耗材' }) }, pm = pallet.create({ size: L.pallet.size }); pm.root.rotation.y = R90; pl.root.add(pm.root); out.pallet = pl; const agv = createAgv({ palletX: L.agvPal, forkEnd: L.agvPal + 560, palletHalf: L.pallet.size / 2 }); agv.root.name = 'forklift agv'; scene.add(agv.root); tagPart(agv, 'P-00475'); out.agv = agv;
  out.set = s => { out.leak.set(s.leak); out.func.set(s.func); lp.set(s.lp); agv.set({ x: s.agv.x, z: L.pallet.z, fork: s.agv.fork }); pl.root.position.set(s.agv.has ? s.agv.x + L.agvPal : L.pallet.x, s.agv.has ? s.agv.fork - 120 : 0, L.pallet.z); for (const k of ['repair', 'pack']) work(out.people[k], s[k]); };
  return out;
}

// ---------------------------------------------------------------- 廠房：地面分區、潔淨牆、圍籬、塔燈
const zoneMat = c => new THREE.MeshStandardMaterial({ color: c, roughness: .92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
export function createSite(scene, L) {
  const m = group(scene, 'floor marks'), Z = [[L.general, 0xb9b3a6, '一般區'], [L.trans, 0xb4c3b0, '過渡區'], [L.clean, 0xaec6d3, '無塵室']]; let y = .5;
  for (const [r, c] of Z) { const p = new THREE.Mesh(new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-R90), zoneMat(c)); p.name = 'zone floor'; p.position.set((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2); p.receiveShadow = true; m.add(p); y += .5; const t = 60; for (const [w, d, x, z] of [[r.x1 - r.x0, t, 0, r.z0 + t / 2], [r.x1 - r.x0, t, 0, r.z1 - t / 2], [t, r.z1 - r.z0, r.x0 + t / 2, 0], [t, r.z1 - r.z0, r.x1 - t / 2, 0]]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-R90), MAT.yellow); q.name = 'zone line'; q.position.set(x || (r.x0 + r.x1) / 2, y + .5, z || (r.z0 + r.z1) / 2); m.add(q); } }
  floorText(m, ['Z1 射出後段（一般區）'], -2500, 2400, 2700, 330); floorText(m, ['Z2 清洗乾燥（過渡區）'], 8000, 2560, 2700, 330); floorText(m, ['Z3 無塵室組裝'], 9800, 9150, 2700, 380); floorText(m, ['Z4 測試包裝（無塵室）'], 3300, 9500, 2900, 330);
  // 潔淨牆：低段實板＋玻璃；傳遞窗與出貨門留開口
  const w = group(scene, 'cleanroom wall', 0, 0, { partRef: 'P-00476' }), c = L.clean, H = 2700, seg = (x0, z0, x1, z1) => { const lx = Math.abs(x1 - x0) || 60, lz = Math.abs(z1 - z0) || 60, X = (x0 + x1) / 2, zz = (z0 + z1) / 2; box(w, [lx, 900, lz], [X, 450, zz], MAT.wallBase, 'wall panel'); box(w, [lx === 60 ? 30 : lx, H - 980, lz === 60 ? 30 : lz], [X, 900 + (H - 980) / 2, zz], WIN, 'wall glass'); box(w, [lx, 80, lz], [X, H - 40, zz], MAT.wallBase, 'wall top');
    partition(w, lz === 60, lz === 60 ? X : zz, Math.max(lx, lz), lz === 60 ? zz : X, H);
  };
  const wx = L.line.winX, op = 905; seg(c.x0, c.z0, wx - op, c.z0); seg(wx + op, c.z0, c.x1, c.z0); box(w, [2 * op, H - (500 + L.shellTop + 420) - 10, 60], [wx, H - (H - (500 + L.shellTop + 420) - 10) / 2, c.z0], MAT.wallBase, 'wall panel'); seg(c.x0, c.z0 + 30, c.x0, L.pallet.z - 850); seg(c.x0, L.pallet.z + 850, c.x0, c.z1); box(w, [60, H - 2300, 1700], [c.x0, 2300 + (H - 2300) / 2, L.pallet.z], MAT.wallBase, 'wall panel');
  const header = 500 + L.shellTop + 430;
  for (const s of [-1, 1]) {
    for (const a of [-1, 1]) box(w, [56, header, 12], [wx + a * (op + 28), header / 2, c.z0 + s * 36], MAT.steelBlue, 'transfer jamb');
    box(w, [2 * op + 112, 56, 12], [wx, header + 28, c.z0 + s * 36], MAT.steelBlue, 'transfer header');
  }
  const door = box(w, [30, 2280, 1680], [c.x0 - 50, 1145, L.pallet.z], MAT.window, 'shipping door');
  // 圍籬：Z1 兩個手臂區；人員從外側走道通過
  const f = group(scene, 'fence', 0, 0, { partRef: 'P-00083' }), run = (a, b) => { meshPanel(f, [a[0], 150, a[1]], [b[0], 1900, b[1]], { name: 'fence mesh' }); for (const p of [a, b]) box(f, [50, 1950, 50], [p[0], 975, p[1]], MAT.fence, 'fence post'); };
  const fz = 2040;
  for (const [a, b] of [[[-3400, -1450], [-3400, fz]], [[-3400, fz], [-600, fz]], [[-600, fz], [700, fz]], [[1900, fz], [2180, fz]], [[2180, 720], [2180, fz]]]) run(a, b);
  // 維修門（NG 料車也從這裡推出）：門框＋擴張網，附鎖定的安全門鎖
  const gx0 = 735, gx1 = 1865; for (const y of [175, 1000, 1875]) box(f, [gx1 - gx0 - 84, 40, 40], [(gx0 + gx1) / 2, y, fz], MAT.steelBlue, 'gate rail'); for (const x of [gx0 + 21, gx1 - 21]) box(f, [40, 1740, 40], [x, 1025, fz], MAT.steelBlue, 'gate stile');
  meshPanel(f, [gx0 + 42, 196, fz], [gx1 - 42, 979, fz], { name: 'gate mesh' }); meshPanel(f, [gx0 + 42, 1021, fz], [gx1 - 42, 1854, fz], { name: 'gate mesh' }); cyl(f, 11, 260, [gx0 + 21, 1180, fz + 42], MAT.steelDark, 'y', 'gate handle');
  const sw = doorSwitch.create({ w: 40, h: 120, d: 34 }); sw.root.position.set(700, 1450, fz + 43); f.add(sw.root); tagPart(sw, 'P-00082');
  const towers = [[-3400, -1450], [2180, fz]].map(([x, z]) => { const t = signalTower.create({}); t.root.position.set(x, 1950, z); f.add(t.root); tagPart(t, 'P-00084'); return t; });
  // 操作站：每段一座立柱式操作面板（HMI＋急停），面向走道
  const CON = [['射出後段', -300, 2330, 0], ['清洗乾燥', 9700, 2150, 0], ['無塵室組裝', 12300, 8950, 0], ['測試包裝', 7700, 8750, 0]];
  const consoles = CON.map(([name, x, z, yaw], i) => {
    const g = group(scene, `console ${i + 1}`, x, z, { noBom: '操作站立柱併入整線機構加工' }); g.rotation.y = yaw; box(g, [300, 14, 260], [0, 7, 0], DARK, 'console foot'); box(g, [90, 1086, 70], [0, 557, -20], MAT.frame, 'console post');
    box(g, [430, 420, 40], [0, 1310, -6], MACHINE, 'console head'); const at = (m, px, py, pz, code) => { m.root.position.set(x + px, py, z + pz); scene.add(m.root); tagPart(m, code); return m; };
    const p = at(hmi.create({ display: true, name: `hmi ${i + 1}` }), 0, 1370, 40, 'P-00075'); p.drawText([`Z${i + 1} ${name}`, '自動運轉', '急停、門鎖：正常', '參數為展示假設']); at(estop.create({ name: `estop ${i + 1}` }), 120, 1160, 14, 'P-00080'); return g; });
  return { marks: m, wall: w, fence: f, towers, consoles, setDoor: v => { door.position.z = L.pallet.z - v * 1690; } };
}
