// 工件：由 core 的 Panel FOUP 模型拆成殼體、齒排、底板、凸緣、門，各自在產線上移動，裝上後跟著殼體走。
// 另外畫本站才有的墊圈、濾網、RFID、包裝箱。每個工件的原點就是夾持座標，位置由 project.js 依「掛在哪個座」決定。
import * as THREE from 'three';
import { panelFoup } from '@core/models/panel.js';
import { block, cylinder } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';

const NB = 'FOUP 是產品本身（客戶的零件），不列入產線設備成本';
const GASKET = new THREE.MeshStandardMaterial({ color: 0x1f7fae, roughness: .7 }), CARTON = new THREE.MeshStandardMaterial({ color: 0xb98a55, roughness: .85 }), TAG = new THREE.MeshStandardMaterial({ color: 0xf0f4f6, roughness: .5 });

export function createSet(scene, L, i) {
  const f = panelFoup.create({ size: +L.size, slots: 12, pitch: 25, name: `shell ${i + 1}` }), G = L.F, out = { shell: f.root, foup: f };
  const wrap = (name, meshes, origin) => {
    const g = new THREE.Group(), inner = new THREE.Group(); g.name = name; g.userData.noBom = NB; inner.position.set(-origin[0], -origin[1], -origin[2]); g.add(inner); for (const m of meshes) inner.add(m); scene.add(g); return g;
  };
  const kids = [...f.root.children], by = (re, s = 0) => kids.filter(m => re.test(m.name) && (!s || Math.sign(m.position.x) === s));
  out.gripComb = [G.combX + 14, 200, G.panelZ + (G.panelD - 80) / 2 + 8];     // 齒排夾持點：前端面中央
  for (const [k, s] of [['combR', 1], ['combL', -1]]) {
    const o = [s * out.gripComb[0], out.gripComb[1], out.gripComb[2]], g = wrap(`comb ${k.at(-1)}${i + 1}`, by(/^foup (comb post|support)$/, s), o); out[k] = g;
    for (const y of [-75, 75]) cylinder(g, 7, 3, [0, y, 1.5], MAT.steel, 'z', 12).name = 'comb screw';                  // 鎖附點（示意）：齒排前端面
    block(g, [26, 290, 8], [0, 0, -4], MAT.steelDark).name = 'comb front plate';
  }
  out.base = wrap(`base ${i + 1}`, by(/^foup (base plate|conveyor rail)$/), [0, 0, 0]);
  out.flange = wrap(`flange ${i + 1}`, by(/^foup (flange neck|top flange)$/), [0, 0, 0]);
  out.doorOrigin = [0, (G.door.y0 + G.door.y1) / 2, G.door.z1]; out.door = wrap(`door ${i + 1}`, [f.door], out.doorOrigin);
  // latch 細件（3-6 人工裝上之前看不到鎖孔）
  out.latchParts = f.door.children.filter(m => /^foup latch/.test(m.name));
  // 墊圈：門框前緣一圈；濾網與 purge 接頭：背面；RFID：底板下方（位置都是示意）
  const extra = (name) => { const g = new THREE.Group(); g.name = name; g.userData.noBom = NB; scene.add(g); return g; };
  const gk = out.gasket = extra(`gasket ${i + 1}`), ox = G.open.x + 6, cy = (G.open.y0 + G.open.y1) / 2, oh = G.open.y1 - G.open.y0;
  for (const s of [-1, 1]) { block(gk, [8, oh + 20, 2.2], [s * ox, 0, 0], GASKET).name = 'gasket bar'; block(gk, [2 * ox - 8, 8, 2.2], [0, s * (oh / 2 + 5), 0], GASKET).name = 'gasket bar'; }
  out.gasketAt = [0, cy, G.front];
  const fl = out.filter = extra(`filter ${i + 1}`); for (const s of [-1, 1]) { cylinder(fl, 34, 12, [s * 120, 0, -6], MAT.ppSolid, 'z', 28).name = 'filter body'; cylinder(fl, 12, 16, [s * 120, 0, -20], MAT.steelBlue, 'z', 18).name = 'purge port'; } out.filterAt = [0, 95, -G.front];
  const tg = out.tag = extra(`rfid ${i + 1}`); block(tg, [60, 3, 36], [0, -1.5, 0], TAG).name = 'rfid tag'; out.tagAt = [0, 12, 60];
  // 包裝箱：底盤＋上蓋（5 片）
  const B = L.box, bb = out.boxBase = extra(`box base ${i + 1}`), bl = out.boxLid = extra(`box lid ${i + 1}`); block(bb, [B.w, 20, B.d], [0, -10, 0], CARTON).name = 'box base plate';
  block(bl, [B.w, 8, B.d], [0, -4, 0], CARTON).name = 'box lid top'; const lh = B.h - 12;
  for (const s of [-1, 1]) { block(bl, [8, lh, B.d], [s * (B.w / 2 - 4), -8 - lh / 2, 0], CARTON).name = 'box lid side'; block(bl, [B.w - 16, lh, 8], [0, -8 - lh / 2, s * (B.d / 2 - 4)], CARTON).name = 'box lid side'; }
  block(bl, [60, .6, B.d - 40], [0, 1, 0], MAT.ppSolid).name = 'box tape';
  f.root.userData.noBom = NB; scene.add(f.root);
  return out;
}
