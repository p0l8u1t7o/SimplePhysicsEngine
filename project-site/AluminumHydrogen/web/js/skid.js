// 烤漆機架（報價單：載重型、4 個活動輪、4 支調整腳、四面都可開啟；W1100 × L1670 × H2100）：
// 方管立柱與上下框、花紋底板、背板與兩側板（西側百葉）、正面上下各兩扇門（強化玻璃觀察窗、把手、門鎖）。
// 上門可以開到 110°（換燃料匣時人員打開），其他門關著。機架頂上每座產氫桶一支狀態燈（簡報：紅閃＝維護、黃＝待命、綠＝運轉）。
import * as THREE from 'three';
import { signalTower } from '@core/models/indicators.js';
import { SKID as S, RX } from './layout.js';
import { M, D2R, block, cylinder, label } from './parts.js';

export function createSkid(scene) {
  const g = new THREE.Group(); g.name = 'skid'; scene.add(g);
  const { x0, x1, z0, z1, top, deck, post: p } = S, ix0 = x0 + p / 2, ix1 = x1 - p / 2, iz0 = z0 + p / 2, iz1 = z1 - p / 2;
  // ---- 底座：槽鋼外框、橫樑、花紋板
  for (const z of [iz0, iz1]) block(g, [x1 - x0, 100, p], [0, 200, z], M.paint).name = 'base channel';
  for (const x of [ix0, ix1]) block(g, [p, 100, z1 - z0 - 2 * p], [x, 200, 0], M.paint).name = 'base channel';
  for (const z of [-420, 0, 420]) block(g, [x1 - x0 - 2 * p, 80, 40], [0, 200, z], M.paint).name = 'base cross member';
  block(g, [x1 - x0 - 2 * p - 2, 3, z1 - z0 - 2 * p - 2], [0, deck - 1.5, 0], M.ssDark).name = 'checker plate deck';
  // 腳輪（Ø125）與調整腳
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cx = sx * 440, cz = sz * 740;
    block(g, [90, 10, 90], [cx, 145, cz], M.ssDark).name = 'caster plate';
    block(g, [56, 50, 8], [cx, 115, cz - 24], M.ssDark); block(g, [56, 50, 8], [cx, 115, cz + 24], M.ssDark);
    cylinder(g, 62.5, 36, [cx, 62.5, cz], M.rubber, 'z', 24).name = 'caster wheel';
    cylinder(g, 12, 56, [cx, 62.5, cz], M.ssDark, 'z', 10);
    const fx = sx * 440, fz = sz * 620;
    block(g, [70, 10, 70], [fx, 145, fz], M.ssDark).name = 'leveling foot bracket';
    cylinder(g, 10, 120, [fx, 80, fz], M.chrome, 'y', 10).name = 'leveling screw';
    cylinder(g, 38, 16, [fx, 8, fz], M.rubber, 'y', 20).name = 'leveling pad';
    cylinder(g, 18, 14, [fx, 128, fz], M.ssDark, 'y', 6);
  }
  // ---- 立柱、上框、門框中柱、側面中段橫樑
  for (const x of [ix0, ix1]) for (const z of [iz0, iz1]) block(g, [p, top - 250, p], [x, (250 + top) / 2, z], M.paint).name = 'frame post';
  block(g, [p, top - 250 - p, p], [0, (250 + top - p) / 2, iz1], M.paint).name = 'front center mullion';
  for (const z of [iz0, iz1]) block(g, [x1 - x0 - 2 * p, p, p], [0, top - p / 2, z], M.paint).name = 'top rail';
  for (const x of [ix0, ix1]) block(g, [p, p, z1 - z0 - 2 * p], [x, top - p / 2, 0], M.paint).name = 'top rail';
  block(g, [x1 - x0 - 2 * p, 40, p], [0, S.doorSplit, iz1], M.paint).name = 'front door transom';
  for (const x of [ix0, ix1]) block(g, [p, 40, z1 - z0 - 2 * p], [x, S.doorSplit, 0], M.paint).name = 'side mid rail';
  // ---- 頂板（排氣管穿出孔另以接頭表示）、背板、側板
  block(g, [x1 - x0 - 8, 3, z1 - z0 - 8], [0, top + 1.5, 0], M.panel).name = 'roof panel';
  const back = block(g, [x1 - x0 - 2 * p, top - 260 - p, 2], [0, (250 + top - p) / 2 + 5, z0 + 1], M.panel); back.name = 'rear panel';
  const panels = [back];
  // 西側板：上下兩片（中段橫樑分開），上片有百葉
  for (const [y0, y1] of [[262, S.doorSplit - 20], [S.doorSplit + 20, top - p]]) {
    const w = block(g, [2, y1 - y0, z1 - z0 - 2 * p], [x0 + 1, (y0 + y1) / 2, 0], M.panel); w.name = 'west side panel'; panels.push(w);
    const e = block(g, [2, y1 - y0, z1 - z0 - 2 * p], [x1 - 1, (y0 + y1) / 2, 0], M.panel); e.name = 'east side panel'; panels.push(e);
  }
  for (let i = 0; i < 9; i++) block(g, [5, 10, 520], [x0 - 2.5, 1720 + i * 28, 0], M.panelDark).name = 'west louver';
  // ---- 正面四扇門：鋼框＋強化玻璃窗＋把手＋門鎖；上門可開
  const doors = {};
  const mkDoor = (name, xa, xb, y0, y1) => {
    const hingeX = xa, w = Math.abs(xb - xa), dir = Math.sign(xb - xa);
    const pv = new THREE.Group(); pv.name = name; pv.position.set(hingeX, 0, z1 + 1); pv.userData.cableHost = false; g.add(pv);
    const h = y1 - y0, cx = dir * w / 2, cy = (y0 + y1) / 2, fr = 46;
    for (const yy of [y0 + fr / 2, y1 - fr / 2]) block(pv, [w, fr, 18], [cx, yy, 10], M.panel).name = name + ' frame';
    for (const xx of [dir * fr / 2, dir * (w - fr / 2)]) block(pv, [fr, h - 2 * fr, 18], [xx, cy, 10], M.panel).name = name + ' frame';
    const gl = block(pv, [w - 2 * fr + 8, h - 2 * fr + 8, 5], [cx, cy, 10], M.glass); gl.name = name + ' tempered glass'; gl.castShadow = false;
    block(pv, [16, 150, 26], [dir * (w - 34), cy, 33], M.black).name = name + ' handle';
    cylinder(pv, 11, 8, [dir * (w - 34), cy - 110, 23], M.chrome, 'z', 14);
    // 外掛鉸鏈：軸心在門板前方 AX mm。軸若在門板後緣，開超過 90° 時門框會轉進立柱
    const AX = 20;
    for (const yy of [y0 + 120, y1 - 120]) {
      cylinder(pv, 9, 70, [0, yy, AX], M.chrome, 'y', 10).name = name + ' hinge';
      block(g, [8, 60, AX - 2], [hingeX - dir * 13, yy, z1 + 1 + AX / 2], M.chrome).name = name + ' hinge leaf';
    }
    return { root: pv, set(o) { const a = -dir * o * 110 * D2R; pv.rotation.y = a; pv.position.set(hingeX - AX * Math.sin(a), 0, z1 + 1 + AX * (1 - Math.cos(a))); } };
  };
  doors.upperA = mkDoor('front upper door A', ix0 + p / 2 + 1, -p / 2 - 1, S.doorSplit + 22, top - p - 2);
  doors.upperB = mkDoor('front upper door B', ix1 - p / 2 - 1, p / 2 + 1, S.doorSplit + 22, top - p - 2);
  doors.lowerA = mkDoor('front lower door A', ix0 + p / 2 + 1, -p / 2 - 1, 262, S.doorSplit - 22);
  doors.lowerB = mkDoor('front lower door B', ix1 - p / 2 - 1, p / 2 + 1, 262, S.doorSplit - 22);
  // 銘牌與警告標示
  label(g, ['鋁基即時產氫系統', 'SUS316 60 L × 2 · 5 kW'], 420, 92, [0, top - 25, z1 + 1], 0, { bg: '#e8ecef', fg: '#14304a', font: 40 });
  label(g, ['氫氣 嚴禁煙火'], 220, 60, [-275, S.doorSplit - 80, z1 + 22], 0, { bg: '#f3c428', fg: '#1b1b1b', font: 40 });
  label(g, ['有壓不可開'], 200, 54, [-275, S.doorSplit + 110, z1 + 22], 0, { bg: '#c9302c', fg: '#ffffff', font: 40 });
  // ---- 每座產氫桶的狀態燈（機架頂上正面）
  const lamps = {};
  for (const k of ['A', 'B']) {
    const t = signalTower.create({ radius: 16, height: 26, pitch: 27, poleH: 70, name: `status lamp ${k}` });
    t.root.position.set(RX[k].x, top + 3, iz1 - 10); g.add(t.root); lamps[k] = t;
    label(g, [`槽 ${k}`], 80, 40, [RX[k].x, top - p / 2, z1 + 1], 0, { bg: '#14304a', fg: '#ffffff', font: 40 });
  }
  // ---- 開蓋許可按鈕盒（正面中柱，上下門之間）：PLC 確認無壓、低液位後才允許鎖環解鎖
  const pb = new THREE.Group(); pb.name = 'lid permit station'; pb.position.set(0, S.doorSplit + 140, z1 + 24); g.add(pb);
  block(pb, [70, 150, 60], [0, 0, 30], M.yellow).name = 'lid permit box';
  block(pb, [20, 40, 24], [0, 0, -11], M.ssDark).name = 'lid permit bracket';
  const permitMat = new THREE.MeshStandardMaterial({ color: 0x2a6b3c, emissive: 0x3dff88, emissiveIntensity: 0 });
  cylinder(pb, 16, 14, [0, 30, 66], permitMat, 'z', 20).name = 'lid permit button';
  cylinder(pb, 12, 12, [0, -30, 66], M.black, 'z', 16).name = 'lid permit key switch';
  label(pb, ['開蓋', '許可'], 60, 40, [0, 58, 61], 0, { bg: '#f0c419', fg: '#111', font: 40 });
  const tmp = new THREE.Vector3();
  return {
    group: g, doors, lamps, panels,
    permit: { set(v) { permitMat.emissiveIntensity = v ? 2.2 : 0; } },
    permitAt: () => pb.localToWorld(tmp.set(0, 30, 74)).clone(),
    doorHandleAt: k => { const d = doors[k].root; d.updateMatrixWorld(true); const dir = k.endsWith('A') ? 1 : -1; return d.localToWorld(tmp.set(dir * (473 - 34), (S.doorSplit + 22 + top - p - 2) / 2, 46)).clone(); },
  };
}
