// 拖曳的位置計算（平台升級 W32）：改 machine.json 的哪個欄位、吸附後的值、寫成哪一筆修改紀錄。不依賴 DOM，Node 測試用同一份。
import * as THREE from 'three';

export const GRID = 10;                                        // 拖曳吸附的格線（mm）；按住 Alt 不吸附（取整到 1 mm）
const round = (v, step) => { const r = Math.round(v / step) * step; return Math.abs(r) < 1e-9 ? 0 : +r.toFixed(4); };
export const snapTo = (value, step, axes = [0, 1, 2]) => value.map((v, i) => axes.includes(i) ? round(v, step) : v);

/** 能不能在畫面上移動：{ ok, field: 'pos'|'offset', why }。會換手的工件與工具、裝在會動的零件上的項目不能拖（位置由動作決定） */
export function movable(it, project) {
  const { def } = it;
  if (it.holds) return { ok: false, why: '這個項目在動作中會換手，位置由裝在哪裡決定' };
  if (!def.attach) return { ok: true, field: 'pos' };
  const [to, port] = def.attach.to.split('.'), base = project.items.get(to), p = base?.ports.get(port);
  if (!p || p.on !== base.root) return { ok: false, why: `裝在 ${base?.name || to} 會動的零件上，不能單獨移動` };
  return { ok: true, field: 'offset' };
}
export const valueOf = (it, field) => [...(it.def[field] || [0, 0, 0])];

/** 世界座標的位移 → 母體座標的位移（pos／offset 都是相對母體） */
export function toParent(it, delta) {
  const q = it.root.parent ? it.root.parent.getWorldQuaternion(new THREE.Quaternion()).invert() : new THREE.Quaternion();
  const d = delta.clone().applyQuaternion(q); return d.set(...d.toArray().map(v => Math.abs(v) < 1e-6 ? 0 : v));      // 轉換的浮點殘值不能寫進設計資料
}
/** 預覽：把項目的根物件移到「原本的位置＋(新值 − 原值)」。home 是載入時的 root.position */
export function place(it, home, was, value) { it.root.position.set(...[0, 1, 2].map(i => home.getComponent(i) + value[i] - was[i])); it.root.updateMatrixWorld(true); }

/** 一次拖曳寫成一筆修改紀錄的 ops；沒有變就是空陣列。was 讓伺服器發現別人剛改過同一個欄位 */
export function moveOps(it, field, was, value) {
  if (value.every((v, i) => Math.abs(v - was[i]) < 1e-6)) return [];
  return [{ op: 'set', id: it.id, path: field, value, ...(it.def[field] ? { was: it.def[field] } : {}) }];
}

/** 屬於這個項目自己的網格（不含掛在它上面的其他項目） */
export function meshesOf(it, { nested = false } = {}) {
  const out = [];
  const walk = o => { if (o !== it.root && o.userData.machineItem && !nested) return; if (o.userData.fx || o.userData.nonSolid || !o.visible) return; if (o.isMesh && o.geometry && !o.isInstancedMesh) out.push(o); o.children.forEach(walk); };
  walk(it.root); return out;
}
export const boxesOf = meshes => meshes.map(m => new THREE.Box3().setFromObject(m)).filter(b => !b.isEmpty());
const boxGap = (a, b, d) => {
  let s = 0; for (const k of ['x', 'y', 'z']) { const g = Math.max(b.min[k] + d[k] - a.max[k], a.min[k] - b.max[k] - d[k], 0); s += g * g; } return Math.sqrt(s);
};
/**
 * 外框間隙（拖曳中每格算）：others 是 [{ id, name, boxes }]，回傳最近的 { id, name, gap }；0＝外框相碰，不代表真的撞到
 * 先用整體外框排除離太遠的，幾百個零件也在 1 ms 內
 */
export function nearest(boxes, delta, others) {
  const d = delta, all = boxes.reduce((u, b) => u.union(b), new THREE.Box3()); let best = null;
  for (const o of others) {
    const far = boxGap(o.bound, all, d); if (best && far >= best.gap) continue;
    for (const b of o.boxes) {
      if (best && boxGap(b, all, d) >= best.gap) continue;
      for (const a of boxes) { const g = boxGap(b, a, d); if (!best || g < best.gap) { best = { id: o.id, name: o.name, gap: g }; if (g === 0) return best; } }
    }
  }
  return best;
}
export const boundOf = boxes => boxes.reduce((u, b) => u.union(b), new THREE.Box3());
