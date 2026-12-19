// 人物示意：作業員（core 1.24.0，來源 AluminumHydrogen 的 outside.js createOperator；需求見 core/REQUESTS.md「作業員模型」）。
// 走路擺腿（相位依累計步行距離）、以髖部為樞軸彎腰、兩手兩節 IK 伸到目標點、頭部轉向手的目標。
// 座標：所有位置（x、z、hands）都是 root 的座標；root 放在場景原點時就是世界座標。
// root.userData.operatorProxy = true：人物是示意，各站的全場檢查慣例上略過（verify.skip 判斷這個標記）；noBom：不列成本。
import * as THREE from 'three';
import { block, cylinder } from '../geom/shapes.js';
import { defaults } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const M = (color, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });

export const operator = {
  meta: {
    id: 'operator', name: '作業員', category: '人物',
    source: 'AluminumHydrogen',
    params: {},
    states: {
      walk: { value: 0, min: 0, max: 1400, unit: 'mm', label: '累計步行距離（擺腿相位）' },
      moving: { value: 0, min: 0, max: 1, label: '走動中（0／1）' },
      bend: { value: 0, min: 0, max: 1, label: '彎腰' },
    },
    options: {
      suit: '工作服顏色（預設 0x1f3d5c）', vest: '反光背心顏色（預設 0xf28a1c；false 不穿）', helmet: '安全帽顏色（預設 0xf4f4f0；false 不戴）',
      glasses: 'false 不戴護目鏡', name: 'root 的名稱（預設 operator）',
    },
    // 人物是示意：四肢在關節處互相重疊是做法，不算干涉
    verify: { allow: [{ why: '人物示意，四肢、軀幹在關節處重疊', test: () => true }] },
    usage: "import { operator } from '@core/models/people.js';\nconst op = operator.create(); scene.add(op.root);\n// x、z、yaw（面向，0＝+Z）；walk 累計步行距離（mm）、moving 走動中；bend 彎腰 0～1；hands：[左, 右] 目標點（root 座標）或 null＝自然下垂\nop.set({ x: 1200, z: 400, yaw: Math.PI / 2, walk: 900, moving: 1, bend: .3, hands: [null, [1500, 900, 400]] });\n// 換手過渡：previousHands＋gripBlend（0～1，從上一組目標漸變到 hands）",
  },
  create(p = {}) {
    const P = { ...defaults(operator.meta), suit: 0x1f3d5c, vest: 0xf28a1c, helmet: 0xf4f4f0, glasses: true, ...p };
    const root = new THREE.Group(); root.name = P.name ?? 'operator'; root.userData.coreModel = 'operator'; root.userData.operatorProxy = true; root.userData.noBom = '人物示意，不是採購品';
    const suit = M(P.suit, .85), refl = M(0xdfe6e8, .3, { metalness: .5 }), skin = M(0xd9a988, .8), glove = M(0xe8ecee, .8), boot = M(0x23272b, .9);
    const body = new THREE.Group(); root.add(body);
    block(body, [300, 170, 200], [0, 950, 0], suit).name = 'hips';
    const up = new THREE.Group(); up.position.y = 900; body.add(up);           // 上半身（以髖部為樞軸彎腰）
    block(up, [340, 440, 210], [0, 325, 0], suit).name = 'torso';
    if (P.vest !== false) {
      block(up, [352, 300, 222], [0, 370, 0], M(P.vest, .7)).name = 'hi-vis vest';
      for (const y of [290, 420]) block(up, [356, 22, 226], [0, y, 0], refl);
    }
    cylinder(up, 46, 80, [0, 580, 0], skin, 'y', 12);
    // 頭、帽與護目鏡一起轉動，頸部留在上身
    const gaze = new THREE.Group(); gaze.name = 'operator head turn'; gaze.position.y = 700; up.add(gaze);
    const head = new THREE.Mesh(new THREE.SphereGeometry(100, 18, 14), skin); head.scale.set(.95, 1.15, 1); gaze.add(head);
    if (P.helmet !== false) {
      const hm = M(P.helmet, .45);
      const hat = new THREE.Mesh(new THREE.SphereGeometry(112, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), hm); hat.position.y = 40; gaze.add(hat);
      cylinder(gaze, 132, 8, [0, 40, 20], hm, 'y', 24);
    }
    if (P.glasses !== false) block(gaze, [150, 34, 20], [0, 12, 98], M(0x223344, .1, { metalness: .4, transparent: true, opacity: .8 })).name = 'safety glasses';
    const limb = (r, m) => { const x = new THREE.Mesh(new THREE.CylinderGeometry(r, r * .88, 1, 12), m); root.add(x); return x; };
    const seg = (mesh, a, b) => { const d = b.clone().sub(a); mesh.position.copy(a).add(b).multiplyScalar(.5); mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().normalize()); mesh.scale.y = Math.max(1, d.length()); };
    const legs = [-1, 1].map(s => ({ s, thigh: limb(62, suit), shin: limb(52, suit), foot: block(root, [110, 80, 270], [0, 0, 0], boot) }));
    const arms = [-1, 1].map(s => ({ s, upper: limb(50, suit), lower: limb(42, suit), hand: new THREE.Mesh(new THREE.SphereGeometry(44, 12, 8), glove) }));
    arms.forEach(a => root.add(a.hand));
    const L1 = 320, L2 = 330, T1 = 440;
    const toLocal = (bx, bz, yaw, lx, ly, lz) => V(bx + lx * Math.cos(yaw) + lz * Math.sin(yaw), ly, bz - lx * Math.sin(yaw) + lz * Math.cos(yaw));
    // 上半身座標 → root 座標（root 不在原點、有旋轉時也對）
    const upToRoot = v => root.worldToLocal(up.localToWorld(v));
    function ik(S, T, pole, l1, l2) {
      const d = T.clone().sub(S), L = Math.min(d.length(), (l1 + l2) * .999), u = d.normalize();
      const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
      const pp = pole.clone().sub(u.clone().multiplyScalar(pole.dot(u))).normalize();
      return [S.clone().addScaledVector(u, a).addScaledVector(pp, h), S.clone().addScaledVector(u, L)];
    }
    // s：{ x, z, yaw, walk, moving, bend, hands: [左, 右] | null, previousHands, gripBlend }
    function set(s = {}) {
      const x = s.x ?? 0, z = s.z ?? 0, yaw = s.yaw ?? 0;
      body.position.set(x, 0, z); body.rotation.y = yaw;
      up.rotation.x = (s.bend || 0) * .55; root.updateMatrixWorld(true);
      const ph = (s.walk || 0) / 700 * Math.PI * 2, moving = s.moving ? 1 : 0;
      legs.forEach((l, i) => {
        const sw = Math.sin(ph + i * Math.PI) * .42 * moving, hip = toLocal(x, z, yaw, l.s * 90, 880, 0);
        const knee = hip.clone().add(toLocal(0, 0, yaw, 0, -T1 * Math.cos(sw), T1 * Math.sin(sw)).setY(-T1 * Math.cos(sw)));
        const lift = Math.max(0, Math.sin(ph + i * Math.PI)) * 60 * moving;
        const ankle = V(knee.x, 70 + lift, knee.z).add(toLocal(0, 0, yaw, 0, 0, -40 * moving * Math.sin(ph + i * Math.PI)).setY(0));
        seg(l.thigh, hip, knee); seg(l.shin, knee, ankle);
        l.foot.position.set(ankle.x, 40 + lift, ankle.z).add(toLocal(0, 0, yaw, 0, 0, 50).setY(0)); l.foot.rotation.y = yaw;
      });
      arms.forEach((a, i) => {
        const S = upToRoot(V(a.s * 205, 510, 0)), tgt = s.hands?.[i];
        const sw = Math.sin(ph + (i ? 0 : Math.PI)) * .35 * moving;
        let E = S.clone().add(toLocal(0, 0, yaw, a.s * 20, -L1 * Math.cos(sw), L1 * Math.sin(sw)).setY(-L1 * Math.cos(sw)));
        let H = E.clone().add(toLocal(0, 0, yaw, a.s * 10, -L2, L2 * .15 + 40 * sw).setY(-L2));
        const before = s.previousHands?.[i];
        if (tgt || before) {
          const target = tgt ? V(...tgt) : H.clone();
          if (s.previousHands) target.lerp(before ? V(...before) : H, 1 - s.gripBlend);
          [E, H] = ik(S, target, toLocal(0, 0, yaw, a.s * 300, -500, -80), L1, L2);
        }
        seg(a.upper, S, E); seg(a.lower, E, H); a.hand.position.copy(H);
        a.hand.scale.set(1, .65, .85); a.hand.rotation.y = yaw;
      });
      const aimed = s.hands?.find(Boolean) || s.previousHands?.find(Boolean);
      const weight = s.previousHands ? (s.hands?.some(Boolean) ? s.gripBlend : 1 - s.gripBlend) : 1;
      if (aimed) {
        const local = up.worldToLocal(root.localToWorld(V(...aimed)));
        gaze.rotation.set(THREE.MathUtils.clamp(Math.atan2(700 - local.y, Math.hypot(local.x, local.z)), -.35, .35) * weight,
          THREE.MathUtils.clamp(Math.atan2(local.x, Math.max(1, local.z)), -.45, .45) * weight, 0);
      } else gaze.rotation.set(0, 0, 0);
    }
    set({});
    return { root, params: P, body, set };
  },
};
