// 前排設備：射出機、去澆口、冷卻治具、尺寸量測、NG 料車（Z1）；清洗載具線、濕洗、除液、穿梭車、真空乾燥、傳遞窗（Z2）。
// 外形都是示意。每個設備回傳 set(state) 與 seat（工件座：Object3D，工件掛在上面）。
import { chamberTrim, guards, portal } from './trim.js';
import { shellAppearance } from './aoi.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { block, cylinder, decal, rod } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { laserProfiler, visionCamera } from '@core/models/vision.js';
import { barLight } from '@core/models/lights.js';
import { dolly as platformDolly } from '@core/models/transport-handling.js';
import { sprayLance, centrifugalPump, vacuumPump, airKnife, hotAirBlower } from '@core/models/equipment-process.js';
import { tagPart } from '@core/models/parts.js';
import { SPEC, val } from './spec.js';

export const R90 = Math.PI / 2, D2R = Math.PI / 180;
export const MACHINE = new THREE.MeshStandardMaterial({ color: 0xdfe5e8, roughness: .5, metalness: .12 }), DARK = MAT.steelDark;
const SHELLGLASS = new THREE.MeshStandardMaterial({ color: 0xb9d6e2, roughness: .15, transparent: true, opacity: .22, depthWrite: false, side: THREE.DoubleSide }), MOULD = new THREE.MeshStandardMaterial({ color: 0x8b949b, roughness: .32, metalness: .7 });
export const group = (parent, name, x = 0, z = 0, bom = {}) => { const g = new THREE.Group(); g.name = name; g.position.set(x, 0, z); Object.assign(g.userData, bom); parent.add(g); return g; };
export const box = (p, s, pos, m, name) => { const o = block(p, s, pos, m); o.name = name; return o; };
export const cyl = (p, r, l, pos, m, ax, name, seg = 20) => { const o = cylinder(p, r, l, pos, m, ax, seg); o.name = name; return o; };
export const seat = (parent, { pos, yaw = 0, flat = false }) => { const o = new THREE.Object3D(); o.name = 'seat'; o.position.set(...pos); o.rotation.set(0, yaw * D2R, 0); if (flat) { const k = new THREE.Object3D(); k.rotation.x = -R90; o.add(k); parent.add(o); return k; } parent.add(o); return o; };
export const legs = (p, xs, zs, y, m = MAT.frame, s = 50) => { for (const x of xs) for (const z of zs) box(p, [s, y - 12, s], [x, (y - 12) / 2 + 12, z], m, 'frame leg'), box(p, [s + 50, 12, s + 50], [x, 6, z], DARK, 'frame foot'); };
export const sign = (p, text, pos, rot = [0, 0, 0], w = 300, h = 90) => decal(p, w, h, pos, rot, [text], { bg: '#24566b', color: '#ffffff', center: true, bold: true });

// 滾筒輸送段：合併成一個網格；axis 'x'｜'z'
export function rollerBed(parent, name, axis, from, to, cross, width, top, { posts = true, out = 0, bom = { partRef: 'P-00477' }, pitch = 150, skip = null } = {}) {
  const g = group(parent, name, 0, 0, bom), len = to - from, mid = (from + to) / 2, n = Math.max(2, Math.floor(len / pitch)), geos = [], X = axis === 'x';
  for (let i = 0; i < n; i++) { const c = new THREE.CylinderGeometry(24, 24, width - 24, 12); if (X) c.rotateX(R90); else c.rotateZ(R90); const s = from + (i + .5) * len / n; if (skip && Math.abs(s - skip[0]) < skip[1]) continue; c.translate(X ? s : cross, top - 24, X ? cross : s); geos.push(c); }
  const m = new THREE.Mesh(mergeGeometries(geos), MAT.roller); m.name = 'conveyor rollers'; m.receiveShadow = true; g.add(m);
  for (const s of [-1, 1]) { const o = s * (width / 2 + 8); box(g, X ? [len, 90, 36] : [36, 90, len], X ? [mid, top - 53, cross + o] : [cross + o, top - 53, mid], MAT.frame, 'conveyor side'); }
  guards(g, X, mid, len - (out ? 240 : 0), cross, width / 2 + 26, top - 53, 74);
  if (posts) for (const e of [from + 90, to - 90]) for (const s of [-1, 1]) { const o = s * (width / 2 + 8 + out), y = top - 98; if (out) box(g, X ? [44, 40, out - 1] : [out - 1, 40, 44], X ? [e, top - 60, cross + s * (width / 2 + 26 + out / 2)] : [cross + s * (width / 2 + 26 + out / 2), top - 60, e], MAT.frame, 'conveyor bracket'); box(g, [44, y - 10 + (out ? 60 : 0), 36], X ? [e, y / 2 + 5 + (out ? 30 : 0), cross + o] : [cross + o, y / 2 + 5 + (out ? 30 : 0), e], MAT.frame, 'conveyor leg'); box(g, [90, 10, 80], X ? [e, 5, cross + o] : [cross + o, 5, e], DARK, 'conveyor foot'); }
  return g;
}

// ---------------------------------------------------------------- 射出機（外形示意）：開模、合模；axis +X 是固定側（射出單元）
function injection(scene, name, M, P) {
  const g = group(scene, name, M.x, M.z, { noBom: '射出機由客戶另案採購，待確認' }), { hz, hy, y, bar, cav, core } = P, tp = 260;
  const mov0 = M.x0 - core.back, fixX = mov0 + M.open + cav.d;                               // 移動側、固定側模板的模面（開模時）
  const fix = box(g, [tp, 2 * hy, 2 * hz], [fixX + tp / 2, y, 0], MACHINE, 'imm fixed platen');
  // 母模：四框＋底，中間是空的（看得到模穴）
  const cy = y + cav.cy, cw = cav.w / 2, ch = cav.h / 2, t = cav.t; box(g, [cav.d - 60, 2 * (ch + t), t], [fixX - cav.d / 2 - 30, cy, -cw - t / 2], MOULD, 'imm cavity'); box(g, [cav.d - 60, 2 * (ch + t), t], [fixX - cav.d / 2 - 30, cy, cw + t / 2], MOULD, 'imm cavity');
  for (const s of [-1, 1]) box(g, [cav.d - 60, t, 2 * cw], [fixX - cav.d / 2 - 30, cy + s * (ch + t / 2), 0], MOULD, 'imm cavity'); box(g, [60, 2 * (ch + t), 2 * (cw + t)], [fixX - 30, cy, 0], MOULD, 'imm cavity');
  const mov = new THREE.Group(); mov.name = 'imm moving side'; g.add(mov); box(mov, [tp, 2 * hy, 2 * hz], [mov0 - 90 - tp / 2, y, 0], MACHINE, 'imm moving platen'); box(mov, [90, 2 * (ch + t), 2 * (cw + t)], [mov0 - 45, cy, 0], MOULD, 'imm core plate');
  if (core.d) box(mov, [core.d, core.h, core.w], [mov0 + core.d / 2, y + core.cy, 0], MOULD, 'imm core');
  for (const s of [-1, 1]) box(mov, [tp + 120, 90, 160], [mov0 - 90 - tp / 2, 225, s * (hz - 120)], DARK, 'imm platen shoe');
  const back = mov0 - 90 - tp - 260, x1 = fixX + tp;                                         // 哥林柱從後模板拉到固定模板
  for (const sy of [-1, 1]) for (const sz of [-1, 1]) cyl(g, P.barR, x1 - back + 160, [(x1 + back - 80) / 2, y + sy * bar[0], sz * bar[1]], MAT.chrome, 'x', 'imm tie bar', 24);
  box(g, [180, 2 * hy, 2 * hz], [back - 20, y, 0], MACHINE, 'imm clamp plate'); cyl(g, hz * .36, 520, [back - 370, y, 0], DARK, 'x', 'imm clamp cylinder', 32);
  const bx0 = back - 640, len = x1 + P.inj - bx0; box(g, [len, 180, 2 * hz - 60], [bx0 + len / 2, 90, 0], DARK, 'imm bed');
  const ix = x1 + P.inj / 2; box(g, [P.inj - 60, y - 460, 2 * hz * .62], [ix + 20, 180 + (y - 460) / 2, 0], MACHINE, 'imm injection base'); cyl(g, P.scr, P.inj - 260, [ix - 60, y, 0], MAT.steel, 'x', 'imm barrel', 28); box(g, [P.inj * .34, 420, 2 * hz * .5], [x1 + P.inj * .8, y, 0], MACHINE, 'imm drive');
  cyl(g, P.scr * 1.7, 340, [x1 + P.inj * .42, y + P.scr + 240, 0], MAT.steelBlue, 'y', 'imm hopper', 28).scale.x = 1; box(g, [P.inj * .5, 6, 3], [ix, 180 + (y - 460) * .75, -2 * hz * .31 - 2], MAT.steelBlue, 'imm trim');
  sign(g, P.label, [ix + 20, 180 + (y - 460) * .45, P.face * (2 * hz * .31 + 2)], [0, P.face > 0 ? 0 : Math.PI, 0], 620, 150);
  const seatX = new THREE.Object3D(); seatX.name = 'seat'; mov.add(seatX);
  return { root: g, mov, seat: seatX, set: o => { mov.position.x = (1 - o) * M.open; } };
}

export function createZ1(scene, L) {
  const g = group(scene, 'z1'), F = L.F, st = L.st, out = {};
  const inner = 2 * F.open.x - 8, coreH = F.open.y1 - F.open.y0 - 8;
  out.immS = injection(scene, 'shell injection machine', L.mouldS, { hz: 1000, hy: 1180, y: L.mouldS.y, bar: [1060, 830], barR: 75, cav: { w: L.w + 24, h: L.shellTop - 30 + 12, d: L.d + 80, t: 110, cy: 0 }, core: { d: L.d - 26, w: inner, h: coreH, cy: 0, back: L.d / 2 + 2 }, inj: 2500, scr: 130, label: '殼體射出機（示意）', face: 1 });
  out.immS.seat.position.set(L.mouldS.x0, L.mouldS.y - (30 + L.shellTop) / 2, 0); out.immS.seat.rotation.y = -R90;
  out.immD = injection(scene, 'door injection machine', L.mouldD, { hz: 520, hy: 620, y: L.mouldD.y, bar: [540, 430], barR: 40, cav: { w: L.dh + 12, h: L.dw + 12, d: 160, t: 60, cy: 0 }, core: { d: 0, back: 34 }, inj: 1500, scr: 70, label: '門射出機（示意）', face: -1 });
  out.immD.seat.position.set(L.mouldD.x0, L.mouldD.y, 0); out.immD.seat.rotation.set(0, R90, R90);
  // 殼體用台架：四角支柱托殼體底面
  const stand = (name, S, bom) => { const s = group(g, name, S.pos[0], S.pos[2], bom), top = S.pos[1] + 30, a = S.yaw ? [L.d / 2 - 60, L.w / 2 - 40] : [L.w / 2 - 40, L.d / 2 - 60]; box(s, [2 * a[0] + 90, 40, 2 * a[1] + 90], [0, top - 110, 0], MAT.alu, 'stand plate'); legs(s, [-a[0], a[0]], [-a[1], a[1]], top - 130, MAT.frame, 60); for (const x of [-1, 1]) for (const z of [-1, 1]) box(s, [44, 90, 44], [x * a[0], top - 45, z * a[1]], MAT.ppSolid, 'stand pad'); return { g: s, top, a }; };
  // 1-3 去澆口：定位夾＋切刀滑台（澆口在殼體背面中央，示意）
  const dg = stand('degate station', st.degS, { partRef: 'P-00451' }), cut = new THREE.Group(); cut.name = 'degate cutter'; dg.g.add(cut); const zb = -L.d / 2 - 250;
  box(dg.g, [180, dg.top + 60, 160], [0, (dg.top + 60) / 2, zb - 90], MACHINE, 'degate column'); sign(dg.g, '去澆口', [0, dg.top - 130, zb - 9], [0, 0, 0], 170, 70);
  box(cut, [90, 60, 190], [0, dg.top + 110, zb + 5], MAT.steelBlue, 'degate slide'); cyl(cut, 26, 90, [0, dg.top + 110, zb + 145], MAT.steel, 'z', 'degate blade', 24);
  out.degS = { seat: seat(g, st.degS), set: v => { cut.position.z = v * 55; } };
  // 1-4 冷卻整形治具：框邊壓塊在放好後合上
  out.coolS = [0, 1, 2].map(k => {
    const S = st['coolS' + k], c = stand(`cooling fixture ${k + 1}`, S, { partRef: 'P-00452' }), jaws = [-1, 1].map(s => { const j = new THREE.Group(); j.name = 'fixture jaw'; c.g.add(j); box(j, [L.d - 160, 150, 26], [0, c.top + 150, s * (L.w / 2 + 25)], MAT.steelBlue, 'fixture jaw plate'); box(j, [60, 250, 40], [0, c.top - 5, s * (L.w / 2 + 60)], DARK, 'fixture jaw arm'); return [j, s]; });
    sign(c.g, `冷卻 ${k + 1}`, [0, c.top - 230, c.a[1] + 47], [0, 0, 0], 220, 80); box(c.g, [2 * c.a[0], 120, 8], [0, c.top - 230, c.a[1] + 38], MACHINE, 'stand sign plate');
    return { seat: seat(g, S), set: v => { for (const [j, s] of jaws) j.position.z = s * (1 - v) * 45; } };
  });
  // 1-5 量測：殼體放上滑台，往外送到龍門下掃描；回傳 set({ slide, scan })
  const measure = (name, S, dir, w, d, hObj, bom, label) => {
    const m = group(g, name, S.pos[0], S.pos[2], bom), top = S.flat ? S.pos[1] - 32 : S.pos[1] + 30, q = L.measOut * (S.flat ? .72 : 1), car = new THREE.Group(); car.name = 'measure slide'; m.add(car);
    for (const z of [-1, 1]) box(m, [q + w * .8, 40, 40], [dir * q / 2, top - 150, z * d * .3], MAT.steel, 'measure rail'); box(m, [q + w * .8, 90, d * .8], [dir * q / 2, top - 215, 0], MAT.alu, 'measure bed'); legs(m, [dir * q / 2 - q / 2 - w * .3, dir * q / 2 + q / 2 + w * .3], [-d * .34, d * .34], top - 260);
    box(car, [w * .8, 30, d * .8], [0, top - 115, 0], MAT.alu, 'measure carriage'); for (const x of [-1, 1]) for (const z of [-1, 1]) box(car, [40, 100, 40], [x * w * .34, top - 50, z * d * .34], MAT.ppSolid, 'measure pad');
    const gx = dir * q, H = top + hObj + 330; for (const z of [-1, 1]) box(m, [110, H - 12, 90], [gx, H / 2 + 6, z * (d / 2 + 130)], MACHINE, 'measure column'), box(m, [190, 12, 170], [gx, 6, z * (d / 2 + 130)], DARK, 'measure foot'); box(m, [110, 110, d + 350], [gx, H + 55, 0], MACHINE, 'measure beam');
    const head = new THREE.Group(); head.name = 'measure head'; m.add(head); box(head, [64, 150, 120], [gx, H - 77, 0], MAT.steelBlue, 'measure head body');
    const lp = laserProfiler.create({ range: 150, fanW: 90 }); lp.root.rotation.x = R90; lp.root.position.set(gx, H - 190, 0); head.add(lp.root); const cam = visionCamera.create({}); cam.root.position.set(gx - dir * 105, H - 150, 0); head.add(cam.root); box(head, [60, 40, 50], [gx - dir * 65, H - 60, 0], DARK, 'camera arm'); box(head, [30, 100, 30], [gx - dir * 105, H - 90, 0], DARK, 'camera arm');
    const lights = [-1, 1].map(s => { const b = barLight.create({ length: 260 }); b.root.position.set(gx + s * 190, H - 70, 0); m.add(b.root); box(m, [140, 20, 40], [gx + s * 125, H + 20, 0], DARK, 'light arm'); box(m, [30, 90, 40], [gx + s * 190, H - 5, 0], DARK, 'light arm'); return b; });
    portal(m, gx, d / 2 + 130, 90, 110, H, 190, 170);
    for (const s of [-1, 1]) box(m, [6, 104, 18], [gx + dir * 58, H + 55, s * 222], MAT.steelBlue, 'measure legend rim');
    sign(m, label, [gx + dir * 57, H + 55, 0], [0, dir * R90, 0], 420, 90);
    const look = S.flat ? null : shellAppearance(g, { x: S.pos[0] + dir * (q - w / 2), z: S.pos[2], half: d / 2, y: top + hObj / 2 });      // 門是平板，正面由量測頭的相機看完
    const s = seat(car, { ...S, pos: [0, S.pos[1], 0] }); return { seat: s, cam, set: ({ slide = 0, scan = 0, aoi = 0 }) => { car.position.x = dir * q * slide; head.position.z = scan * d * .34; lp.set({ laser: slide > .99 && scan ? 1 : 0 }); for (const b of lights) b.set({ light: slide > .9 || aoi ? 1 : 0 }); if (look) look.set(aoi); } };
  };
  out.measS = measure('shell measuring station', st.measS, -1, L.w, L.d, L.shellTop, { partRef: 'P-00453' }, '尺寸＋外觀');
  out.measD = measure('door measuring station', st.measD, -1, L.dw, L.dh, 40, { partRef: 'P-00454' }, '尺寸＋外觀');
  // 1-6、1-12 NG 料車
  const cart = (name, S, size, y) => { const c = group(g, name, S.pos[0], S.pos[2], { partRef: 'P-00455' }), m = platformDolly.create({ size, height: 140, handle: 900 }); m.root.rotation.y = R90; c.add(m.root); box(c, [size * .8, y - 175, size * .8], [0, 140 + (y - 175) / 2, 0], MAT.red.clone(), 'ng tote'); c.children.at(-1).material.emissiveIntensity = .15; box(c, [size * .92, 35, size * .92], [0, y - 17.5, 0], MAT.ppSolid, 'ng tote top'); return { seat: seat(g, S) }; };
  out.ngS = cart('shell ng cart', st.ngS, 700, st.ngS.pos[1] + 30); out.ngD = cart('door ng cart', st.ngD, 460, st.ngD.pos[1] - 32);
  // 1-9 門去澆口
  const dd = group(g, 'door degate station', st.degD.pos[0], st.degD.pos[2], { partRef: 'P-00451' }), dt = st.degD.pos[1] - 32; box(dd, [L.dw * .9, 30, L.dh * .9], [0, dt - 55, 0], MAT.alu, 'stand plate'); legs(dd, [-L.dw * .36, L.dw * .36], [-L.dh * .34, L.dh * .34], dt - 70); for (const x of [-1, 1]) for (const z of [-1, 1]) box(dd, [40, 40, 40], [x * L.dw * .34, dt - 20, z * L.dh * .3], MAT.ppSolid, 'stand pad');
  const dc = new THREE.Group(); dc.name = 'door degate cutter'; dd.add(dc); box(dd, [110, dt + 70, 120], [L.dw / 2 + 200, (dt + 70) / 2, 0], MACHINE, 'degate column'); box(dd, [26, 100, 120], [L.dw / 2 + 242, dt + 120, 0], MACHINE, 'degate guide'); box(dc, [150, 50, 70], [L.dw / 2 + 150, dt + 116, 0], MAT.steelBlue, 'degate slide'); cyl(dc, 16, 70, [L.dw / 2 + 95, dt + 56, 0], MAT.steel, 'y', 'degate blade');
  out.degD = { seat: seat(g, st.degD), set: v => { dc.position.y = -v * 18; } };
  // 1-10 門冷卻：三層抽屜式冷卻架，抽屜拉出來放、推回去冷卻
  const S0 = st.coolD0, rx = L.coolIn, ck = group(g, 'door cooling rack', S0.pos[0] + rx, S0.pos[2], { partRef: 'P-00456' }), rh = st.coolD2.pos[1] + 190; for (const x of [-1, 1]) for (const z of [-1, 1]) { box(ck, [40, rh - 12, 40], [x * (L.dw / 2 + 25), rh / 2 + 6, z * (L.dh / 2 + 40)], MAT.frame, 'rack post'); box(ck, [90, 12, 70], [x * (L.dw / 2 + 25), 6, z * (L.dh / 2 + 40)], DARK, 'rack foot'); }
  box(ck, [L.dw + 90, 20, L.dh + 120], [0, rh + 10, 0], MACHINE, 'rack top'); sign(ck, '門冷卻架', [0, rh + 85, -L.dh / 2 - 20], [0, Math.PI, 0], 320, 90); box(ck, [340, 130, 10], [0, rh + 85, -L.dh / 2 - 14], MACHINE, 'rack sign plate');
  out.coolD = [0, 1, 2].map(k => { const S = st['coolD' + k], y = S.pos[1] - 32, d = new THREE.Group(); d.name = `cooling drawer ${k + 1}`; ck.add(d); box(d, [L.dw, 14, L.dh * .86], [0, y - 27, 0], MAT.alu, 'drawer plate'); for (const x of [-1, 1]) for (const z of [-1, 1]) box(d, [34, 20, 34], [x * L.dw * .34, y - 10, z * L.dh * .3], MAT.ppSolid, 'drawer pad'); for (const z of [-1, 1]) box(ck, [L.dw + 10, 26, 14], [0, y - 27, z * (L.dh * .43 + 9)], MAT.steel, 'drawer rail'); return { seat: seat(d, { ...S, pos: [0, S.pos[1], 0] }), set: v => { d.position.x = -rx * v; } }; });
  return out;
}

// ---------------------------------------------------------------- Z2
export function createCarrier(scene, L, i) {
  const g = group(scene, `wash carrier ${i + 1}`, 0, 0, { partRef: 'P-00457' }), T = L.carT, { carS: a, carD: b } = L; g.position.y = 0;
  for (const z of [-1, 1]) box(g, [L.carL, T, 60], [0, T / 2, z * (L.carW / 2 - 30)], MAT.steel, 'carrier beam');
  for (const x of [a - 200, a + 200, b - 110, b + 110]) box(g, [50, T - 8, L.carW - 120], [x, T / 2, 0], MAT.steel, 'carrier cross');
  for (const x of [a - 200, a + 200]) for (const z of [-1, 1]) box(g, [40, 40, 36], [x, T - 4 + 20, z * (L.w / 2 - 34)], MAT.ppSolid, 'carrier pad');
  for (const x of [b - 110, b + 110]) for (const z of [-1, 1]) box(g, [36, 40, 40], [x, T - 4 + 20, z * L.dw * .34], MAT.ppSolid, 'carrier pad');
  // 擋塊：殼體在載具上沒有夾持，急停時靠四邊的擋條擋住（physics.js）
  const gap = val(SPEC.move.stopGap); for (const s of [-1, 1]) { box(g, [20, T + 52, L.carW - 120], [a + s * (L.d / 2 + gap + 10), (T + 52) / 2 + 4, 0], MAT.steelBlue, 'carrier stop'); for (const x of [a - 200, a + 200]) box(g, [44, 60, 14], [x, T + 26, s * (L.w / 2 + gap + 7)], MAT.steelBlue, 'carrier stop'); }
  const y = T + 36; return { root: g, s: seat(g, { pos: [a, y - L.cz, 0], yaw: 90 }), d: seat(g, { pos: [b, y + 32, 0], yaw: 90, flat: true }), top: y };
}
// 腔體：半透明外殼＋兩端升降門。axis：載具進出方向
function chamber(parent, name, x, z, sx, sz, h, axis, bom, { y0 = 500, doors = [1, -1], label, tint = SHELLGLASS } = {}) {
  const g = group(parent, name, x, z, bom), X = axis === 'x', top = y0 + h, t = 40; box(g, [sx, t, sz], [0, top - t / 2, 0], MACHINE, 'chamber top');
  const side = s => X ? box(g, [sx, h - t - 160, t], [0, y0 + 160 + (h - t - 160) / 2, s * (sz / 2 - t / 2)], tint, 'chamber window') : box(g, [t, h - t - 160, sz], [s * (sx / 2 - t / 2), y0 + 160 + (h - t - 160) / 2, 0], tint, 'chamber window');
  for (const s of [-1, 1]) { side(s); box(g, X ? [sx, 160, t] : [t, 160, sz], X ? [0, y0 + 80, s * (sz / 2 - t / 2)] : [s * (sx / 2 - t / 2), y0 + 80, 0], MACHINE, 'chamber wall'); }
  for (const a of [-1, 1]) for (const b of [-1, 1]) { box(g, [70, y0 - 12, 70], [a * (sx / 2 - 35), y0 / 2 + 6, b * (sz / 2 - 35)], MAT.frame, 'chamber leg'); box(g, [120, 12, 120], [a * (sx / 2 - 35), 6, b * (sz / 2 - 35)], DARK, 'chamber foot'); }
  const dy0 = 648, dh = top - dy0 - 10, dc = dy0 + dh / 2; const mk = s => { const d = box(g, X ? [24, dh, sz - 20] : [sx - 20, dh, 24], X ? [s * (sx / 2 + 14), dc, 0] : [0, dc, s * (sz / 2 + 14)], MACHINE, 'chamber door'); const w = box(d, X ? [2, h * .34, sz * .5] : [sx * .5, h * .34, 2], X ? [s * 13, h * .12, 0] : [0, h * .12, s * 13], MAT.window, 'chamber door glass'); w.userData.on = 'door'; return d; };
  const ds = Object.fromEntries(doors.map(s => [s, mk(s)])); for (const s of [-1, 1]) if (!doors.includes(s)) box(g, X ? [t, h, sz - 80] : [sx - 80, h, t], X ? [s * (sx / 2 - t / 2), y0 + h / 2, 0] : [0, y0 + h / 2, s * (sz / 2 - t / 2)], MACHINE, 'chamber wall');
  chamberTrim(g, X, sx, sz, y0, top, doors);
  if (label) { const f = label.face; sign(g, label.text, label.pos ?? (X ? [0, y0 + 80, f * (sz / 2 + 2)] : [f * (sx / 2 + 2), y0 + 80, 0]), label.rot ?? (X ? [0, f > 0 ? 0 : Math.PI, 0] : [0, f * R90, 0]), 460, 120); }
  return { root: g, y0, top, door: (s, v) => { ds[s].position.y = dc + v * (dh + 8); } };
}

export function createZ2(scene, L) {
  const g = group(scene, 'z2'), N = L.line, r = L.roll, lo = L.low, out = {}, hw = L.carL / 2, cw = L.carW;
  // 上層輸送（z＝0）：上料段 W0 是升降台（從下層帶空載具上來），其餘固定
  rollerBed(g, 'carrier conveyor load', 'x', N.W0 + hw + 20, 5520, 0, cw - 140, r, { out: 110 }); rollerBed(g, 'carrier conveyor wash', 'x', 5540, 7470, 0, cw - 140, r, { posts: false }); rollerBed(g, 'carrier conveyor drain', 'x', 7490, N.S - hw - 40, 0, cw - 140, r, { posts: false });
  rollerBed(g, 'carrier return lane', 'x', N.W0 + hw + 20, N.winX + hw, 0, cw - 140, lo, { pitch: 300 }); rollerBed(g, 'carrier return cross', 'z', 420, N.U - 430, N.winX, 1300, lo, { pitch: 300 });
  const lift = (name, x, z) => { const m = group(g, name, x, z, { partRef: 'P-00458' }), t = new THREE.Group(); t.name = 'lift table'; m.add(t); for (const s of [-1, 1]) { box(m, [90, r + 40, 60], [s * 420, (r + 40) / 2, (z ? 1 : -1) * (cw / 2 + 95)], MACHINE, 'lift column'); box(t, [70, 50, cw + 40], [s * 420, -25, (z ? 1 : -1) * 28], MAT.steelBlue, 'lift arm'); } return y => { t.position.y = y; }; };
  out.lift0 = lift('carrier lift load', N.W0, 0); out.liftU = lift('carrier lift unload', N.winX, N.U);
  // 2-2 濕洗、2-3 除液：隧道腔（載具沿 X 穿過）
  const hC = L.shellTop + 470; const wash = chamber(g, 'wash chamber', N.wash, 0, 1880, 1120, hC, 'x', { partRef: 'P-00459' }, { label: { text: '濕洗', face: 1 } }), drain = chamber(g, 'drain chamber', N.drain, 0, 1880, 1120, hC, 'x', { partRef: 'P-00460' }, { label: { text: '除液（風刀）', face: 1 } });
  const lances = [-1, 1].map(s => { const m = sprayLance.create({ length: 900 }); m.root.rotation.z = R90; m.root.position.set(480, 0, 0); const q = new THREE.Group(); q.name = 'wash spray bar'; q.position.set(0, wash.top - 110, s * 300); q.add(m.root); wash.root.add(q); return m; });
  const sprayMat = new THREE.MeshBasicMaterial({ color: 0x9adfff, transparent: true, opacity: .28, depthWrite: false, side: THREE.DoubleSide }), jets = new THREE.Group(); jets.name = 'wash jets'; jets.userData.fx = true; wash.root.add(jets);
  for (const x of [-560, -200, 160, 520]) for (const s of [-1, 1]) { const c = new THREE.Mesh(new THREE.ConeGeometry(150, 420, 20, 1, true), sprayMat); c.position.set(x, wash.top - 340, s * 270); jets.add(c); }
  const knives = [-1, 1].map(s => { const k = airKnife.create({ length: 700, jet: 260, side: -s }); k.root.rotation.y = R90; k.root.position.set(0, drain.y0 + 200 + 330, s * 470); drain.root.add(k.root); return k; });
  const airMat = sprayMat.clone(); airMat.color.set(0xffffff); airMat.opacity = .2; const air = new THREE.Group(); air.name = 'drain jets'; air.userData.fx = true; drain.root.add(air); for (const s of [-1, 1]) box(air, [8, 640, 260], [0, drain.y0 + 540, s * 330], airMat, 'air sheet');
  // 週邊：清洗槽與泵、熱風機
  const tank = group(g, 'wash tanks', N.wash, -1500, { partRef: 'P-00461' }); for (const x of [-500, 500]) { cyl(tank, 330, 1000, [x, 620, 0], MAT.ppSolid, 'y', 'wash tank', 36); cyl(tank, 345, 40, [x, 1140, 0], MAT.steelBlue, 'y', 'wash tank lid', 36); legs(tank, [x - 200, x + 200], [-200, 200], 120, DARK, 60); }
  const pump = centrifugalPump.create({}); pump.root.position.set(N.wash, 0, -1150); g.add(pump.root); tagPart(pump, 'P-00461'); const hot = hotAirBlower.create({}); hot.root.position.set(N.drain, 0, -1050); g.add(hot.root); tagPart(hot, 'P-00460');
  for (const [x, zz] of [[N.wash - 500, -1170], [N.wash + 500, -1170]]) rod(tank, [x - N.wash, 900, 330], [x - N.wash, 900, 940], 26, MAT.steel).name = 'wash pipe';
  // 穿梭車：沿 X 走在架高的軌道上，車上輥道讓載具往 ±Z 進出
  const track = group(g, 'shuttle track', 0, 0, { partRef: 'P-00462' }), sx0 = N.S - hw - 10, sx1 = N.winX + hw + 90, xs = Array.from({ length: Math.ceil((sx1 - sx0 - 60) / 1100) }, (_, i) => sx0 + 60 + 1100 * i); for (const s of [-1, 1]) { box(track, [sx1 - sx0, 60, 60], [(sx0 + sx1) / 2, 380, s * 470], MAT.steel, 'shuttle rail'); for (const x of s < 0 ? xs : [...xs.filter(q => q < N.winX - 880), sx1 - 40]) { box(track, [60, 338, 60], [x, 181, s * 470], MAT.frame, 'shuttle rail post'); box(track, [120, 12, 100], [x, 6, s * 470], DARK, 'shuttle foot'); } }
  guards(track, true, (sx0 + sx1) / 2, sx1 - sx0, 0, 500, 380, 54);
  const car = group(g, 'shuttle car', 0, 0, { partRef: 'P-00462' }); box(car, [hw * 2, 60, 1000], [0, 460, 0], MAT.steelBlue, 'shuttle frame'); for (const x of [-1, 1]) for (const s of [-1, 1]) cyl(car, 20, 50, [x * (hw - 120), 430, s * 470], DARK, 'z', 'shuttle wheel'); rollerBed(car, 'shuttle rollers', 'z', -480, 480, 0, 1300, r, { posts: false }); for (const x of [-600, 600]) box(car, [60, 52, 900], [x, 516, 0], MAT.frame, 'shuttle riser');
  // 2-4 真空乾燥腔
  out.dry = N.dryX.map((x, k) => { const z = N.dryZ[k], s = Math.sign(z), c = chamber(g, `vacuum dryer ${k + 1}`, x, z, 1760, 1060, L.shellTop + 330, 'z', { partRef: 'P-00463' }, { doors: [-s], y0: 480, label: { text: `真空乾燥 ${k + 1}`, pos: [0, 480 + (L.shellTop + 330) * .5, s * 532], rot: [0, s > 0 ? 0 : Math.PI, 0] } }), p = vacuumPump.create({}); rollerBed(g, `dryer rollers ${k + 1}`, 'z', z - 470, z + 470, x, 1300, r, { posts: false });
    p.root.position.set(x, 0, z + s * 800); g.add(p.root); tagPart(p, 'P-00463'); const lamp = box(c.root, [220, 26, 26], [-600, c.top + 13, -s * 480], MAT.steelDark, 'dryer lamp'); return { door: v => c.door(-s, v), lamp: on => { lamp.material = on ? MAT.amber : MAT.steelDark; } }; });
  // 2-5 傳遞窗：跨在潔淨牆上，兩道門互鎖；前後各一段輸送
  const wz = N.winZ, win = chamber(g, 'transfer window', N.winX, wz, 1760, 1300, L.shellTop + 420, 'z', { partRef: 'P-00464' }, { doors: [-1, 1], label: { text: '傳遞窗', pos: [0, 580, -652], rot: [0, Math.PI, 0] } });
  rollerBed(g, 'window rollers', 'z', wz - 600, wz + 600, N.winX, 1300, r, { posts: false }); rollerBed(g, 'window infeed', 'z', 500, wz - 690, N.winX, 1300, r, { posts: false }); rollerBed(g, 'window outfeed', 'z', wz + 690, N.U - 420, N.winX, 1300, r, { posts: false });
  Object.assign(out, { set(s) { wash.door(-1, s.wash.in); wash.door(1, s.wash.out); jets.visible = s.wash.on > 0; drain.door(-1, s.drain.in); drain.door(1, s.drain.out); air.visible = s.drain.on > 0; air.position.x = s.drain.on * 600 - 300; knives.forEach(k => { k.root.position.x = s.drain.on * 600 - 300; k.set({ on: 0 }); }); lances.forEach(m => m.set({ spray: 0 })); car.position.x = s.shuttle.x; out.dry.forEach((d, k) => { d.door(s['dry' + k].open); d.lamp(s['dry' + k].on > 0); }); win.door(-1, s.win.a); win.door(1, s.win.b); out.lift0(s.lift0.y); out.liftU(s.liftU.y); } });
  return out;
}
