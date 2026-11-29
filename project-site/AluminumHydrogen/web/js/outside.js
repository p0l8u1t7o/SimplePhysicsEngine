// 機架外的物件：1000 L 廢液桶（中古 IBC 化學桶）、燃料匣台車（core 平台台車＋新匣／廢匣格）、換匣作業員（姿勢示意）。
import * as THREE from 'three';
import { dolly } from '@core/models/transport-handling.js';
import { IBC, CARTDOLLY } from './layout.js';
import { M, V, block, cylinder, rod, label, batchNamedStatic } from './parts.js';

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

// ---------------------------------------------------------------- 作業員（姿勢示意：走路擺腿、兩手以兩節 IK 伸到目標；不作人體碰撞認證）
export function createOperator(scene) {
  const root = new THREE.Group(); root.name = 'operator'; root.userData.operatorProxy = true; scene.add(root);
  const suit = new THREE.MeshStandardMaterial({ color: 0x1f3d5c, roughness: .85 });
  const vest = new THREE.MeshStandardMaterial({ color: 0xf28a1c, roughness: .7 });
  const refl = new THREE.MeshStandardMaterial({ color: 0xdfe6e8, roughness: .3, metalness: .5 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xd9a988, roughness: .8 });
  const glove = new THREE.MeshStandardMaterial({ color: 0xe8ecee, roughness: .8 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: .9 });
  const helmet = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: .45 });
  const body = new THREE.Group(); root.add(body);
  block(body, [300, 170, 200], [0, 950, 0], suit).name = 'hips';
  const up = new THREE.Group(); up.position.y = 900; body.add(up);           // 上半身（以髖部為樞軸彎腰）
  block(up, [340, 440, 210], [0, 325, 0], suit).name = 'torso';
  block(up, [352, 300, 222], [0, 370, 0], vest).name = 'hi-vis vest';
  for (const y of [290, 420]) block(up, [356, 22, 226], [0, y, 0], refl);
  cylinder(up, 46, 80, [0, 580, 0], skin, 'y', 12);
  const gaze = new THREE.Group(); gaze.name = 'operator head turn'; gaze.position.y = 700; up.add(gaze);
  const head = new THREE.Mesh(new THREE.SphereGeometry(100, 18, 14), skin); head.position.y = 700; head.scale.set(.95, 1.15, 1); up.add(head);
  const hat = new THREE.Mesh(new THREE.SphereGeometry(112, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), helmet); hat.position.y = 740; up.add(hat);
  cylinder(up, 132, 8, [0, 740, 20], helmet, 'y', 24);
  block(up, [150, 34, 20], [0, 712, 98], new THREE.MeshStandardMaterial({ color: 0x223344, roughness: .1, metalness: .4, transparent: true, opacity: .8 })).name = 'safety glasses';
  // 頭、帽與護目鏡一起轉動，頸部留在上身；維持原本的局部位置。
  for (const mesh of [...up.children].filter(m => m.isMesh && m.position.y >= 700)) {
    mesh.position.y -= 700; gaze.add(mesh);
  }
  const limb = (r, m) => { const x = new THREE.Mesh(new THREE.CylinderGeometry(r, r * .88, 1, 12), m); root.add(x); return x; };
  const seg = (mesh, a, b) => { const d = b.clone().sub(a); mesh.position.copy(a).add(b).multiplyScalar(.5); mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().normalize()); mesh.scale.y = Math.max(1, d.length()); };
  const legs = [-1, 1].map(s => ({ s, thigh: limb(62, suit), shin: limb(52, suit), foot: block(root, [110, 80, 270], [0, 0, 0], boot) }));
  const arms = [-1, 1].map(s => ({ s, upper: limb(50, suit), lower: limb(42, suit), hand: new THREE.Mesh(new THREE.SphereGeometry(44, 12, 8), glove) }));
  arms.forEach(a => root.add(a.hand));
  const L1 = 320, L2 = 330, T1 = 440, T2 = 440;
  const toWorld = (bx, bz, yaw, lx, ly, lz) => V(bx + lx * Math.cos(yaw) + lz * Math.sin(yaw), ly, bz - lx * Math.sin(yaw) + lz * Math.cos(yaw));
  function ik(S, T, pole, l1, l2) {
    const d = T.clone().sub(S), L = Math.min(d.length(), (l1 + l2) * .999), u = d.normalize();
    const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const p = pole.clone().sub(u.clone().multiplyScalar(pole.dot(u))).normalize();
    const E = S.clone().addScaledVector(u, a).addScaledVector(p, h), H = S.clone().addScaledVector(u, L);
    return [E, H];
  }
  // s：{ x, z, yaw（面向，0＝+Z）, walk（累計步行距離 mm）, hands: [左, 右]（世界座標或 null＝自然下垂）, bend（彎腰 0～1） }
  function set(s) {
    const { x, z, yaw } = s; body.position.set(x, 0, z); body.rotation.y = yaw;
    up.rotation.x = (s.bend || 0) * .55; root.updateMatrixWorld(true);
    const ph = s.walk / 700 * Math.PI * 2, moving = s.moving ? 1 : 0;
    legs.forEach((l, i) => {
      const sw = Math.sin(ph + i * Math.PI) * .42 * moving, hip = toWorld(x, z, yaw, l.s * 90, 880, 0);
      const knee = hip.clone().add(toWorld(0, 0, yaw, 0, -T1 * Math.cos(sw), T1 * Math.sin(sw)).setY(-T1 * Math.cos(sw)));
      const lift = Math.max(0, Math.sin(ph + i * Math.PI)) * 60 * moving;
      const ankle = V(knee.x, 70 + lift, knee.z).add(toWorld(0, 0, yaw, 0, 0, -40 * moving * Math.sin(ph + i * Math.PI)).setY(0));
      seg(l.thigh, hip, knee); seg(l.shin, knee, ankle);
      l.foot.position.set(ankle.x, 40 + lift, ankle.z).add(toWorld(0, 0, yaw, 0, 0, 50).setY(0)); l.foot.rotation.y = yaw;
    });
    arms.forEach((a, i) => {
      const S = up.localToWorld(V(a.s * 205, 510, 0)), tgt = s.hands?.[i];
      const sw = Math.sin(ph + (i ? 0 : Math.PI)) * .35 * moving;
      let E = S.clone().add(toWorld(0, 0, yaw, a.s * 20, -L1 * Math.cos(sw), L1 * Math.sin(sw)).setY(-L1 * Math.cos(sw)));
      let H = E.clone().add(toWorld(0, 0, yaw, a.s * 10, -L2, L2 * .15 + 40 * sw).setY(-L2));
      const before = s.previousHands?.[i];
      if (tgt || before) {
        const target = tgt ? V(...tgt) : H.clone();
        if (s.previousHands) target.lerp(before ? V(...before) : H, 1 - s.gripBlend);
        [E, H] = ik(S, target, toWorld(0, 0, yaw, a.s * 300, -500, -80), L1, L2);
      }
      seg(a.upper, S, E); seg(a.lower, E, H); a.hand.position.copy(H);
      a.hand.scale.set(1, .65, .85); a.hand.rotation.y = yaw;
    });
    const aimed = s.hands?.find(Boolean) || s.previousHands?.find(Boolean);
    const weight = s.previousHands ? (s.hands?.some(Boolean) ? s.gripBlend : 1 - s.gripBlend) : 1;
    if (aimed) {
      const local = up.worldToLocal(V(...aimed));
      gaze.rotation.set(THREE.MathUtils.clamp(Math.atan2(700 - local.y, Math.hypot(local.x, local.z)), -.35, .35) * weight,
        THREE.MathUtils.clamp(Math.atan2(local.x, Math.max(1, local.z)), -.45, .45) * weight, 0);
    } else gaze.rotation.set(0, 0, 0);
  }
  return { root, set };
}
