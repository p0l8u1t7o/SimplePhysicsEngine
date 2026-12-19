// 機架外的物件：1000 L 廢液桶（中古 IBC 化學桶）、燃料匣台車（core 平台台車＋新匣／廢匣格）。換匣作業員改用 core 的 operator（@core/models/people.js）。
import * as THREE from 'three';
import { dolly } from '@core/models/transport-handling.js';
import { IBC, CARTDOLLY } from './layout.js';
import { M, block, cylinder, label, batchNamedStatic } from './parts.js';

// ---------------------------------------------------------------- 1000 L 廢液桶（棧板底座＋鍍鋅框籠＋HDPE 內桶，含液位）
export function createIbc(scene) {
  const g = new THREE.Group(); g.name = 'waste IBC 1000L'; g.position.set(IBC.x, 0, IBC.z); scene.add(g);
  const { w, d, h } = IBC, galv = new THREE.MeshStandardMaterial({ color: 0xb9c0c4, roughness: .45, metalness: .7 });
  block(g, [w, 136, d], [0, 74, 0], M.panelDark).name = 'IBC pallet base';
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(g, [130, 120, 130], [sx * (w / 2 - 76), 60, sz * (d / 2 - 76)], M.black).name = 'IBC pallet foot';
  const bw = w - 70, bd = d - 70, by0 = 150, bh = h - 190;
  const bottle = block(g, [bw, bh, bd], [0, by0 + bh / 2, 0], M.hdpe); bottle.name = 'IBC HDPE bottle'; bottle.castShadow = false;
  const liq = new THREE.Mesh(new THREE.BoxGeometry(bw - 20, 1, bd - 20), M.slurry); liq.geometry.translate(0, .5, 0); liq.position.y = by0 + 6; liq.userData.fx = true; g.add(liq);
  // 框籠：直管＋橫管
  for (let i = 0; i <= 6; i++) for (const sz of [-1, 1]) cylinder(g, 9, h - 150, [-w / 2 + 20 + i * (w - 40) / 6, 150 + (h - 150) / 2, sz * (d / 2 - 12)], galv, 'y', 8).name = 'IBC cage tube';
  for (let i = 0; i <= 5; i++) for (const sx of [-1, 1]) cylinder(g, 9, h - 150, [sx * (w / 2 - 12), 150 + (h - 150) / 2, -d / 2 + 20 + i * (d - 40) / 5], galv, 'y', 8).name = 'IBC cage tube';
  for (const y of [300, 600, 900, h - 10]) {
    for (const sz of [-1, 1]) cylinder(g, 9, w - 20, [0, y, sz * (d / 2 - 12)], galv, 'x', 8).name = 'IBC cage rail';
    for (const sx of [-1, 1]) cylinder(g, 9, d - 20, [sx * (w / 2 - 12), y, 0], galv, 'z', 8).name = 'IBC cage rail';
  }
  cylinder(g, 80, 40, [200, h - 20, 120], M.white, 'y', 24).name = 'IBC fill cap';
  cylinder(g, 38, 60, [0, 220, d / 2 - 10], M.ssDark, 'z', 16).name = 'IBC outlet valve';
  block(g, [120, 26, 20], [0, 260, d / 2 + 22], M.orange);
  label(g, ['廢液桶 1000 L', 'Al(OH)₃ 泥漿'], 300, 100, [0, 760, d / 2 + 2], 0, { bg: '#f2f2ea', fg: '#3a2e1c', font: 40 });
  batchNamedStatic(g, ['IBC cage tube', 'IBC cage rail']);
  return { group: g, set(level) { liq.scale.y = Math.max(1, level * (bh - 20)); } };
}

// ---------------------------------------------------------------- 燃料匣台車：新匣格（西）、廢匣格（東）
export const SLOT = { fresh: [-150, 0], spent: [150, 0], deck: 122 };
export function createCartDolly(scene) {
  const dl = dolly.create({ size: 640, height: 120, handle: 950, name: 'cartridge dolly' });
  dl.root.position.set(CARTDOLLY.x, 0, CARTDOLLY.z); dl.root.rotation.y = Math.PI; scene.add(dl.root);   // 推把朝東，不擋走道
  const g = new THREE.Group(); g.name = 'cartridge crate'; g.position.set(CARTDOLLY.x, 0, CARTDOLLY.z); scene.add(g);
  const y0 = SLOT.deck + 2;
  block(g, [600, 8, 300], [0, y0 + 4, 0], M.ssDark).name = 'crate base';
  for (const x of [-295, 0, 295]) block(g, [8, 230, 300], [x, y0 + 8 + 115, 0], M.ss).name = 'crate divider';
  for (const z of [-146, 146]) block(g, [598, 230, 8], [0, y0 + 8 + 115, z], new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: .4, metalness: .6, transparent: true, opacity: .55, depthWrite: false })).name = 'crate wall';
  label(g, ['新匣'], 120, 40, [-150, y0 + 200, 151], 0, { bg: '#2e9a58', fg: '#ffffff', font: 40 });
  label(g, ['廢匣（回收）'], 200, 40, [150, y0 + 200, 151], 0, { bg: '#8a8f94', fg: '#ffffff', font: 40 });
  return { root: dl.root, crate: g, slot: k => [CARTDOLLY.x + SLOT[k][0], y0 + 8.5, CARTDOLLY.z + SLOT[k][1]] };
}

