// 面板搬送機器人（站內暫代，已登記 core/REQUESTS.md）：走行軸 X → 升降 Z → 旋轉 θ → 上下兩支水平多關節手臂 → fork。
// 每支手臂兩節等長，手腕只沿徑向直線移動（皮帶連動的 SCARA 伸縮）：手腕半徑 r = 2L·cosφ，縮回時 r 為負（手腕在旋轉軸後方）。
// 上臂的肩座掛在 θ 轉台後方立柱伸出的懸臂上，下臂夾持的面板才不會被上臂的軸穿過。
// 外形、臂長、行程都是示意，待原廠型號確認。局部座標：root 在走行軸中央地面；θ＝0 時手臂朝 −Z（Load Port），θ＝90 朝 +X（Tray 平台）。
import * as THREE from 'three';
import { block, cylinder, bevelBox } from '@core/geom/shapes.js';
import { finishAxes } from './finish-detail.js';
import { MAT, finished } from '@core/geom/materials.js';
import { TINE, SPEC, val } from './spec.js';

export const ARM = { L: 330, half: 28 };
const WHITE = finished(new THREE.MeshStandardMaterial({ color: 0xe9ecee, roughness: .38, metalness: .12 }), 'polymer');
const CARBON = new THREE.MeshStandardMaterial({ color: 0x24292e, roughness: .42, metalness: .25 });
const PAD = new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: .8 });
const named = (m, n) => { m.name = n; return m; };
const sub = (parent, name) => { const g = new THREE.Group(); g.name = name; g.userData.cableHost = false; parent.add(g); return g; };

// 一節手臂：兩端圓頭的長條，沿 +Z' 方向（局部 −Z 是徑向外側）
function link(parent, len, y, t, half, name) {
  const body = named(bevelBox(half * 2, t, len, WHITE, 3), name);
  body.position.set(0, y, -len / 2); parent.add(body);
  for (const s of [-1, 1]) {
    named(block(parent, [1, 6, len - 2 * half - 20], [s * (half + .5), y, -len / 2], MAT.frame), name + ' seam');
  }
  named(cylinder(parent, half, t, [0, y, 0], WHITE, 'y', 32), name + ' joint');
  named(cylinder(parent, half, t, [0, y, -len], WHITE, 'y', 32), name + ' joint');
}

export function createPanelRobot(L) {
  const root = new THREE.Group(); root.name = 'panel robot'; root.position.set(0, 0, L.robotZ);
  const [xa, xb] = L.lpX, len = xb - xa + 760, W = L.panel.panelW, D = L.panel.panelD, TINE_L = D - 45;
  // ---- 走行軸（固定）
  named(block(root, [len, 70, 460], [0, 45, 0], MAT.frame), 'walk base');
  for (const s of [-1, 1]) {
    const r = named(block(root, [len - 40, 18, 28], [0, 89, s * 180], finished(MAT.steel)), 'walk rail'); r.userData.guide = 'walk';
    for (let k = 0; k < 4; k++) named(cylinder(root, 26, 10, [-len / 2 + 90 + k * (len - 180) / 3, 5, s * 190], MAT.black, 'y', 20), 'walk foot');
  }
  named(block(root, [len - 60, 12, 60], [0, 86, 0], MAT.steelDark), 'walk rack');
  // ---- 走行滑座與升降外筒
  const walk = sub(root, 'robot walk');
  named(block(walk, [520, 34, 440], [0, 121, 0], WHITE), 'walk carriage');
  for (const s of [-1, 1]) for (const k of [-1, 1]) { const b = named(block(walk, [90, 22, 50], [k * 190, 94, s * 180], MAT.steelDark), 'walk slider'); b.userData.on = 'walk'; }
  named(cylinder(walk, 128, 430, [0, 353, 0], WHITE, 'y', 40), 'z outer'); named(cylinder(walk, 150, 22, [0, 151, 0], MAT.steelDark, 'y', 40), 'z flange');
  named(block(walk, [150, 220, 120], [-190, 248, 0], MAT.steelDark), 'z drive');
  finishAxes(walk, root, len);
  const mid = sub(walk, 'robot z mid'); mid.userData.nested = walk; named(cylinder(mid, 112, 420, [0, 0, 0], MAT.alu, 'y', 40), 'z middle');
  const z = sub(walk, 'robot z'); z.userData.nested = mid;
  // z 群組原點＝下手吸附面高度；以下高度都相對它
  named(cylinder(z, 96, 420, [0, -148 - 210, 0], MAT.steel, 'y', 40), 'z inner');
  const turn = sub(z, 'robot theta');
  named(block(turn, [240, 36, 680], [0, -130, 245], WHITE), 'turret plate'); named(cylinder(turn, 120, 36, [0, -130, -95], WHITE, 'y', 40), 'turret nose');
  named(block(turn, [240, 187, 80], [0, -18.5, 544], WHITE), 'turret mast'); named(block(turn, [150, 30, 640], [0, 60, 244], WHITE), 'upper bracket');
  named(block(turn, [60, 130, 4], [0, -20, 586.2], MAT.steelDark), 'mast cover');

  // ---- 手臂：base＝肩座底面高度；side＝肘往哪一側彎
  const arms = {};
  for (const [id, base, side] of [['B', -112, 1], ['A', 75, -1]]) {
    named(cylinder(turn, 44, 18, [0, base + 9, 0], MAT.steelDark, 'y', 32), `arm ${id} shoulder`);
    const l1 = sub(turn, `arm ${id} link1`), l2 = sub(l1, `arm ${id} link2`), hand = sub(turn, `arm ${id} hand`);
    link(l1, ARM.L, base + 19 + 11, 22, 36, `arm ${id} upper link`);
    l2.position.set(0, 0, -ARM.L); link(l2, ARM.L, base + 42 + 11, 22, 32, `arm ${id} fore link`);
    // 手腕、掌板與兩指（吸附墊頂面＝手的高度）
    const y = L.hands[id];
    named(cylinder(hand, 34, y - 14 - (base + 64.5), [0, (y - 14 + base + 64.5) / 2, 0], MAT.steelDark, 'y', 32), `arm ${id} wrist`);
    named(block(hand, [2 * TINE.x + TINE.w, 7, 150], [0, y - 10.5, -45], CARBON), `arm ${id} palm`);
    named(block(hand, [90, 9, 56], [0, y - 2.4, -6], MAT.steelDark), `arm ${id} vacuum block`);
    for (const s of [-1, 1]) {
      named(cylinder(hand, 6, 2, [s * TINE.x, y - 6, -68], MAT.alu, 'y', 6), `arm ${id} palm bolt`);
    }
    const tip = -(L.palm + D / 2 - 45), t0 = -118;
    for (const s of [-1, 1]) {
      const tine = named(block(hand, [TINE.w, 5.6, t0 - tip], [s * TINE.x, y - val(SPEC.robot.forkT) + 2.8, (t0 + tip) / 2], CARBON), `arm ${id} tine`); tine.userData.fork = id;
      for (const k of [-.36, 0, .36]) named(block(hand, [TINE.pad, 2.4, 34], [s * TINE.x, y - 1.9, -L.palm + k * D], PAD), `arm ${id} pad`);
    }
    arms[id] = { l1, l2, hand, side };
  }

  // 伸縮量 r＝面板中心到旋轉軸的距離
  function setArm(id, r) {
    const a = arms[id], w = r - L.palm, phi = Math.acos(Math.max(-1, Math.min(1, w / (2 * ARM.L))));
    a.l1.rotation.y = a.side * phi; a.l2.rotation.y = -2 * a.side * phi; a.hand.position.z = -w;
    return phi;
  }
  const S = { x: 0, y: L.lpH, th: 0, A: L.home, B: L.home };
  function set(v = {}) {
    for (const k in S) if (v[k] !== undefined) S[k] = v[k];
    walk.position.x = S.x; z.position.y = S.y;
    mid.position.y = (353 + S.y - 360) / 2;                                  // 中筒走一半行程
    turn.rotation.y = -S.th * Math.PI / 180; setArm('A', S.A); setArm('B', S.B);
  }
  set();
  // 手上面板底面中心的世界位置與朝向
  const pose = (st, id) => { const th = st.th * Math.PI / 180, r = st[id]; return { x: st.x + Math.sin(th) * r, y: st.y + L.hands[id], z: L.robotZ - Math.cos(th) * r, rot: -th }; };
  const wristMax = 2 * ARM.L * Math.cos(20 * Math.PI / 180);                 // 完全伸直前留 20°，避開奇異點
  return { root, walk, z, turn, arms, set, pose, state: S, limits: { rMax: wristMax + L.palm, rMin: L.home, x: [xa - 60, xb + 60], y: [L.lpH - 125, L.lpH + 370], th: [-5, 95] } };
}
