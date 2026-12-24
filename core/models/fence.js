// 網板式安全圍籬（safety-fence，1.53.0）：沿折線排立柱與擴張網，開輸送口、裝維修門（鉸鏈、單片滑門、雙片滑門）與門互鎖。
// 各站原本自己畫（RobotArmPressSSD、BarrelLidProcessing、ServerMigration、PanelFOUP、SolarDismantling、WheelHangingAutomaticLine…），寫法幾乎相同。
// 外形是示意：網目、高度與安全距離依風險評估（ISO 13857、ISO 14120）確認。
import * as THREE from 'three';
import { block, cylinder, decal, meshPanel } from '../geom/shapes.js';
import { MAT } from '../geom/materials.js';
import { defaults } from './util.js';
import { doorSwitch } from './motion.js';

const named = (m, n) => { m.name = n; return m; };
const RAIL = 30, FRAME = 40, GAP = 5;      // 橫框、門框寬度；門片和立柱的間隙

// 原點：地面；path 是 [x, z] 的折線（圍籬中心線）。沿行進方向看，outside = 1 是右手邊（局部 +Z）、-1 是左手邊。
// 例：從左後角開始順時針（俯視，+X 向右、+Z 向下）繞一圈時，外側在左手邊，outside = -1（預設）。
export const safetyFence = {
  meta: {
    id: 'safety-fence', name: '安全圍籬（網板式）', category: '感測與安全',
    source: 'RobotArmPressSSD、BarrelLidProcessing、ServerMigration、PanelFOUP 等站',
    params: {
      height: { value: 2000, min: 1000, max: 2600, step: 50, unit: 'mm', label: '高度' },
      post: { value: 50, min: 40, max: 80, step: 5, unit: 'mm', label: '立柱方管' },
      pitch: { value: 1400, min: 600, max: 2500, step: 50, unit: 'mm', label: '立柱最大間距' },
      bottom: { value: 150, min: 50, max: 250, step: 10, unit: 'mm', label: '網片離地' },
      cell: { value: 40, min: 20, max: 60, step: 5, unit: 'mm', label: '網目' },
    },
    states: { door: { value: 0, min: 0, max: 1, label: '門（0 關、1 開）' } },
    options: {
      path: '折線 [[x, z]…]（預設 3 × 2 m 的四邊形，前側一扇門）', closed: 'true 頭尾相接',
      outside: '沿行進方向看，圍籬外側在右手邊 1 或左手邊 -1（預設 -1）；決定門往哪邊開、門鎖裝哪一面',
      openings: '[{ at: [x, z], width, top?, bottom?, posts? }]：開口（淨寬 = width − 立柱）；給 top 時上方補網與門楣，給 bottom 時下方補網與下框（輸送帶窗口）；posts: false 時兩側是網片內的 30 mm 直框、不落地（淨寬 = width − 30），旁邊有輸送機的腳或馬達時用',
      doors: "[{ at: [x, z], width, type: 'hinge'|'slide'|'slide2', flip?, angle?, interlock?, sign? }]：flip 換鉸鏈側／滑動方向、angle 開門角度（預設 95°）、interlock false 不裝門鎖、sign 警語（字串陣列）",
      foot: '立柱腳座（預設 true）', material: '立柱與框的材質（預設 MAT.fence）', doorMaterial: '門框材質（預設同 material）', name: 'root 的名稱（預設 safety-fence）',
    },
    usage: "import { safetyFence } from '@core/models/fence.js';\nconst f = safetyFence.create({ path: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], closed: true,\n  openings: [{ at: [4000, 1500], width: 900, top: 1100 }], doors: [{ at: [1000, 3000], width: 1000, type: 'hinge' }] });\nscene.add(f.root); f.set({ door: 1 });   // 全開；f.set({ door: [1, 0] }) 逐扇；f.length 是總長（m）",
  },
  create(p = {}) {
    const demo = !p.path;
    const P = { ...defaults(safetyFence.meta), outside: -1, foot: true, openings: [], closed: demo,
      path: [[-1500, -1000], [1500, -1000], [1500, 1000], [-1500, 1000]], doors: demo ? [{ at: [0, 1000], width: 1000 }] : [], ...p };
    const mat = P.material ?? MAT.fence, doorMat = P.doorMaterial ?? mat, H = P.height, half = P.post / 2, top = H - 20, out = Math.sign(P.outside) || -1;
    const root = new THREE.Group(); root.name = P.name ?? 'safety-fence'; root.userData.coreModel = 'safety-fence';
    const pts = P.closed ? [...P.path, P.path[0]] : P.path, seen = new Set(), leaves = [], switches = [];
    const segs = pts.slice(1).map((b, i) => {
      const a = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), g = new THREE.Group();
      g.name = `fence run ${i + 1}`; g.position.set(a[0], 0, a[1]); g.rotation.y = Math.atan2(a[1] - b[1], b[0] - a[0]); root.add(g);
      return { a, b, L, g, items: [] };
    });
    if (!segs.length || segs.some(s => s.L < 1)) throw new Error('safetyFence：path 至少要兩個不重合的點');
    // 開口與門：投影到最近的一段
    for (const [kind, list] of [['opening', P.openings], ['door', P.doors]]) list.forEach((it, index) => {
      let best = null;
      for (const s of segs) {
        const ux = (s.b[0] - s.a[0]) / s.L, uz = (s.b[1] - s.a[1]) / s.L, dx = it.at[0] - s.a[0], dz = it.at[1] - s.a[1], u = dx * ux + dz * uz;
        const d = Math.hypot(dx - ux * Math.min(s.L, Math.max(0, u)), dz - uz * Math.min(s.L, Math.max(0, u)));
        if (!best || d < best.d) best = { s, u, d };
      }
      const u0 = best.u - it.width / 2, u1 = best.u + it.width / 2;
      if (best.d > 1 || u0 < -1e-6 || u1 > best.s.L + 1e-6) throw new Error(`safetyFence：${kind === 'door' ? '門' : '開口'} [${it.at}] 寬 ${it.width} 不在圍籬的某一段裡`);
      best.s.items.push({ ...it, kind, index, u0, u1 });
    });
    const post = (s, u) => {
      const v = new THREE.Vector3(u, 0, 0).applyEuler(s.g.rotation).add(s.g.position), key = `${Math.round(v.x)},${Math.round(v.z)}`;
      if (seen.has(key)) return; seen.add(key);
      const y0 = P.foot ? 8 : 0;
      named(block(s.g, [P.post, H - y0, P.post], [u, (H + y0) / 2, 0], mat), 'fence post');
      if (P.foot) named(block(s.g, [P.post + 60, 8, P.post + 60], [u, 4, 0], mat), 'fence post foot');
    };
    const rail = (g, u0, u1, y) => named(block(g, [u1 - u0, RAIL, RAIL], [(u0 + u1) / 2, y, 0], mat), 'fence rail');
    // 兩支立柱之間的一片網：上下框＋網
    const panel = (g, a, b, y0 = P.bottom, y1 = top, jambs) => {
      const w = u => jambs?.has(u) ? RAIL / 2 : half, u0 = a + w(a), u1 = b - w(b); if (y1 - y0 < 2 * RAIL + 20 || u1 - u0 < 20) return;
      rail(g, u0, u1, y0 + RAIL / 2); rail(g, u0, u1, y1 - RAIL / 2);
      meshPanel(g, [u0, y0 + RAIL, 0], [u1, y1 - RAIL, 0], { cell: P.cell, name: 'fence mesh' });
    };
    // 門片：框＋中橫桿＋上下兩片網；x 0～w、y0～y1，厚度中心在 z
    const leafOf = (parent, w, y0, y1, z) => {
      const ym = (y0 + y1) / 2, bar = (size, pos) => named(block(parent, size, pos, doorMat), 'gate frame');
      for (const x of [FRAME / 2, w - FRAME / 2]) bar([FRAME, y1 - y0, FRAME], [x, ym, z]);
      for (const y of [y0 + FRAME / 2, ym, y1 - FRAME / 2]) bar([w - 2 * FRAME, FRAME, FRAME], [w / 2, y, z]);
      for (const [a, b] of [[y0 + FRAME, ym - FRAME / 2], [ym + FRAME / 2, y1 - FRAME]]) meshPanel(parent, [FRAME, a, z], [w - FRAME, b, z], { cell: P.cell, name: 'gate mesh' });
    };
    const lock = (g, x, y, z, size) => { const sw = doorSwitch.create({ ...size, actuator: false }); sw.root.position.set(x, y, z); g.add(sw.root); switches.push(sw); };
    const signOf = (g, it, x, z) => { if (it.sign) named(decal(g, 340, 90, [x, H * .72, z], [0, out > 0 ? 0 : Math.PI, 0], it.sign, { center: true, bg: '#f2c230', color: '#1a1a1a' }), 'gate sign'); };
    const door = (s, it) => {
      const type = it.type ?? 'hinge', clear = it.u1 - it.u0 - P.post, g = new THREE.Group(); g.name = `gate ${it.index + 1}`; s.g.add(g);
      if (type === 'hinge') {
        // 鉸鏈軸在立柱外側面上，門往外開；flip 時鉸鏈換到另一側
        const dir = it.flip ? -1 : 1, w = clear - 2 * GAP, leaf = new THREE.Group(); leaf.name = 'gate leaf'; leaf.userData.coreModelPart = 'safety-fence';
        leaf.position.set(dir > 0 ? it.u0 + half + GAP : it.u1 - half - GAP, 0, out * half); g.add(leaf);
        const body = new THREE.Group(); if (dir < 0) body.position.x = -w; leaf.add(body);
        const z = -out * half;                                                        // 關門時和網片同一平面
        leafOf(body, w, 60, top, z);
        const hx = dir > 0 ? w - FRAME / 2 : FRAME / 2;
        for (const y of [980, 1160]) named(block(body, [16, 16, 34], [hx, y, z + out * (FRAME / 2 + 16)], MAT.steelDark), 'gate handle mount');
        named(cylinder(body, 10, 230, [hx, 1070, z + out * (FRAME / 2 + 40)], MAT.black, 'y', 16), 'gate handle');
        signOf(body, it, w / 2, z + out * 8);
        const angle = THREE.MathUtils.degToRad(it.angle ?? 95) * -out * dir;
        leaves[it.index] = { group: leaf, set: v => { leaf.rotation.y = angle * v; } };
        if (it.interlock !== false) lock(g, dir > 0 ? it.u1 : it.u0, 1350, out * (half + 18), { w: 40, h: 120, d: 34 });
      } else {
        // 滑門：門片掛在內側上軌，開啟時滑到固定網片後面，不佔開門迴轉空間
        const n = type === 'slide2' ? 2 : 1, z = -out * (half + FRAME / 2 + 8), w = n === 2 ? clear / 2 + half - 2 : clear + P.post, sets = [];
        for (let k = 0; k < n; k++) {
          const dir = n === 2 ? (k ? 1 : -1) : it.flip ? -1 : 1, leaf = new THREE.Group(); leaf.name = 'gate leaf'; leaf.userData.coreModelPart = 'safety-fence';
          const mid = (it.u0 + it.u1) / 2, x0 = n === 2 ? (k ? mid + 2 : mid - 2 - w) : mid - w / 2; leaf.position.x = x0; g.add(leaf);
          leafOf(leaf, w, 60, top - 50, z); if (!k) signOf(leaf, it, w / 2, z + out * 8);
          const hx = n === 2 ? (k ? 60 : w - 60) : dir > 0 ? 60 : w - 60;
          named(block(leaf, [30, 200, 6], [hx, 1070, z + out * (FRAME / 2 + 3)], MAT.black), 'gate handle');
          const travel = Math.max(0, Math.min(w - 60, dir > 0 ? s.L - x0 - w : x0));          // 旁邊的固定網片不夠寬時開不到底，不會滑出這一段圍籬
          sets.push(v => { leaf.position.x = x0 + dir * travel * v; });
        }
        const reach = w - 60, x0 = Math.max(0, n === 2 || it.flip ? it.u0 - reach : it.u0 - half), x1 = Math.min(s.L, n === 2 || !it.flip ? it.u1 + reach : it.u1 + half);
        named(block(g, [x1 - x0, 40, 40], [(x0 + x1) / 2, top - 25, z], mat), 'gate track');
        leaves[it.index] = { group: g, set: v => sets.forEach(f => f(v)) };
        if (it.interlock !== false) lock(g, (it.u0 + it.u1) / 2, top - 25, z + out * (20 + 15), { w: 60, h: 22, d: 30 });
      }
    };
    for (const s of segs) {
      let u = 0; s.items.sort((a, b) => a.u0 - b.u0);
      const jambs = new Set(s.items.filter(it => it.kind === 'opening' && it.posts === false).flatMap(it => [it.u0, it.u1]));   // 窗框式開口的直框位置
      const side = u => { if (!jambs.has(u)) return post(s, u); named(block(s.g, [RAIL, top - P.bottom, RAIL], [u, (top + P.bottom) / 2, 0], mat), 'fence jamb'); };
      const solid = to => { if (to - u > P.post + 20) { const n = Math.max(1, Math.ceil((to - u) / P.pitch - 1e-9)), d = (to - u) / n; for (let i = 0; i < n; i++) { panel(s.g, i ? u + d * i : u, i < n - 1 ? u + d * (i + 1) : to, P.bottom, top, jambs); if (i || !jambs.has(u)) post(s, u + d * i); } } };
      for (const it of s.items) {
        if (it.u0 < u - 1e-6) throw new Error(`safetyFence：[${it.at}] 的開口或門和前一個重疊`);
        solid(it.u0); side(it.u0); side(it.u1); u = it.u1;
        if (it.kind === 'door') { door(s, it); continue; }
        if (it.top != null) panel(s.g, it.u0, it.u1, it.top, top, jambs);
        if (it.bottom != null) panel(s.g, it.u0, it.u1, P.bottom, it.bottom, jambs);
      }
      solid(s.L); post(s, 0); post(s, s.L);
    }
    const set = ({ door: v = 0 } = {}) => { leaves.forEach((l, i) => l.set(Math.min(1, Math.max(0, Array.isArray(v) ? v[i] ?? 0 : v)))); };
    set({});
    return { root, set, params: P, doors: leaves, switches, posts: seen.size, length: segs.reduce((a, s) => a + s.L, 0) / 1000 };
  },
};
