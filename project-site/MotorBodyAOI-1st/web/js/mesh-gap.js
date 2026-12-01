// 兩個網格的實際間隙（mm）：core/verify/clearance.mjs 的旋轉包圍盒是保守下限，圓柱、圓盤的包圍盒角落會誇大；
// 包圍盒很近時改用這裡的網格距離（A 的每個頂點到 B 的每個三角形，以及反過來，取最小）。三角形的邊穿過另一個網格的三角形時記為 0。
// project.js 挑拍攝姿態時排除會碰到的解、tools/motion-check.mjs 量空間餘裕共用。core 需求登記在 core/REQUESTS.md。
import * as THREE from 'three';

const cache = new WeakMap();
function worldMesh(m) {
  const pos = m.geometry.attributes.position, idx = m.geometry.index, v = [];
  for (let i = 0; i < pos.count; i++) v.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  const tris = [], n = idx ? idx.count : pos.count;
  for (let i = 0; i + 2 < n; i += 3) tris.push(new THREE.Triangle(v[idx ? idx.getX(i) : i], v[idx ? idx.getX(i + 1) : i + 1], v[idx ? idx.getX(i + 2) : i + 2]));
  return { v, tris };
}
// 固定件的網格（世界座標）只算一次；會動的每次重算
const worldOf = (m, fixed) => { if (!fixed) return worldMesh(m); let w = cache.get(m); if (!w) cache.set(m, w = worldMesh(m)); return w; };
const tmp = new THREE.Vector3(), ray = new THREE.Ray(), hit = new THREE.Vector3(), dir = new THREE.Vector3();
export function meshGap(a, b, { fixedB = false } = {}) {
  const A = worldOf(a, false), B = worldOf(b, fixedB);
  let d = Infinity;
  for (const [P, Q] of [[A, B], [B, A]]) for (const p of P.v) for (const t of Q.tris) { t.closestPointToPoint(p, tmp); const x = p.distanceTo(tmp); if (x < d) d = x; }
  // 穿透很深時頂點離對方表面可能還很遠，所以一律檢查邊與三角形相交
  for (const [P, Q] of [[A, B], [B, A]]) for (const t of P.tris) for (const [u, w] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
    const L = u.distanceTo(w); if (L < 1e-9) continue;
    ray.set(u, dir.copy(w).sub(u).divideScalar(L));
    for (const q of Q.tris) if (ray.intersectTriangle(q.a, q.b, q.c, false, hit) && hit.distanceTo(u) <= L) return 0;
  }
  return d;
}
