// 拖曳的位置計算與吸附（平台升級 W32、W33）：改 machine.json 的哪個欄位、吸附後的值、寫成哪一筆修改紀錄。不依賴 DOM，Node 測試用同一份。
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
export function meshesOf(it, { nested = false, all = false } = {}) {
  const out = [];
  const walk = o => { if (o !== it.root && o.userData.machineItem && !nested) return; if (!all && (o.userData.fx || o.userData.nonSolid || !o.visible)) return; if (o.isMesh && o.geometry && !o.isInstancedMesh) out.push(o); o.children.forEach(walk); };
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

// ---------------------------------------------------------------- 吸附（W33）：輸送出入口 → 台面或地面 → 對齊線 → 格線
const UP = new THREE.Vector3(0, 1, 0);
/** 這個項目上不會動的介面埠（世界座標）：[{ id, kind, pos, dir }] */
export function portsOf(it) {
  return [...it.ports.values()].filter(p => p.on === it.root).map(p => ({ id: p.id, kind: p.kind, pos: new THREE.Vector3(...p.pos).applyMatrix4(it.root.matrixWorld), dir: new THREE.Vector3(...(p.dir || [0, 1, 0])).transformDirection(it.root.matrixWorld) }));
}
const PAIR = { 'flow-in': 'flow-out', 'flow-out': 'flow-in' };
/**
 * 位移 d（世界座標，相對 ports／bound 量測時的位置）附近有沒有可以吸的地方。只算水平方向，高度不動
 * @returns { x?, z?, kind?: 'port'|'line', name?, lines: [{ axis, at }] }；x、z 是吸附後的位移，沒吸到就沒有
 */
export function snapDelta(d, { ports, bound }, others, reach) {
  let best = null;
  for (const a of ports) if (PAIR[a.kind]) for (const o of others) for (const b of o.ports || []) {
    if (b.kind !== PAIR[a.kind]) continue; const x = b.pos.x - a.pos.x, z = b.pos.z - a.pos.z, gap = Math.hypot(x - d.x, z - d.z);
    if (gap <= reach && (!best || gap < best.gap)) best = { gap, x, z, name: o.name };
  }
  if (best) return { x: best.x, z: best.z, kind: 'port', name: best.name, lines: [] };
  const out = { lines: [] };
  for (const k of ['x', 'z']) {
    const mine = [(bound.min[k] + bound.max[k]) / 2, bound.min[k], bound.max[k]]; let near = null;
    for (const o of others) [(o.bound.min[k] + o.bound.max[k]) / 2, o.bound.min[k], o.bound.max[k]].forEach((at, i) => {
      const v = at - mine[i], gap = Math.abs(v - d[k]); if (gap <= reach / 2 && (!near || gap < near.gap - 1e-6)) near = { gap, v, at, name: o.name };
    });
    if (near) { out[k] = near.v; out.kind = 'line'; out.name = near.name; out.lines.push({ axis: k, at: near.at }); }
  }
  return out;
}
/**
 * 新設備放在哪：打到手臂而且它是工具 → 裝在法蘭；打到台面 → 裝在那個安裝面，offset 是相對位置；其他 → 放在地上
 * @param made  registry.create 的結果（id、root、ports）；hit { it, point, normal }｜null；ground 視線和地面的交點｜null
 * @returns { attach, offset? }｜{ pos }｜null（不知道放哪）
 */
export function seat(made, hit, ground, step = GRID) {
  const mount = made.ports.get('mount'), down = mount && new THREE.Vector3(...mount.dir).dot(UP) < -.9, tool = [...made.ports.values()].some(p => p.kind === 'tcp');
  if (hit && tool && hit.it.arm && hit.it.ports.has('flange')) return { attach: { to: `${hit.it.id}.flange`, port: 'mount' } };
  if (hit && down && hit.normal.y > .9) {
    const on = portsOf(hit.it).find(p => p.kind === 'mount' && p.id !== 'mount' && p.dir.y > .9 && Math.abs(p.pos.y - hit.point.y) < 30);
    if (on) { const q = hit.it.root.getWorldQuaternion(new THREE.Quaternion()).invert(), d = hit.point.clone().sub(on.pos).setY(0).applyQuaternion(q); return { attach: { to: `${hit.it.id}.${on.id}`, port: 'mount' }, offset: snapTo(d.toArray().map(v => Math.abs(v) < 1e-6 ? 0 : v), step) }; }
  }
  return ground ? { pos: snapTo([ground.x, 0, ground.z], step) } : null;
}
/** 新的 id：模型名稱的字首＋流水號（belt-conveyor → BC1），和整份資料裡其他的 id 不重複 */
export function newId(ref, used) {
  const head = ref.replace(/^local:/, '').split('-').map(w => w[0]).join('').toUpperCase().replace(/^[^A-Z]+/, '') || 'X';
  for (let n = 1; ; n++) if (!used.has(head + n)) return head + n;
}
