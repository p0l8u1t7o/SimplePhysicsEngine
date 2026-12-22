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
  // 外框（minX,minY,minZ,maxX,maxY,maxZ）：每個三角形一組，加上整個網格的
  const box = new Float64Array(tris.length * 6), all = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  tris.forEach((t, k) => ['x', 'y', 'z'].forEach((c, j) => {
    box[k * 6 + j] = Math.min(t.a[c], t.b[c], t.c[c]); box[k * 6 + 3 + j] = Math.max(t.a[c], t.b[c], t.c[c]);
    all[j] = Math.min(all[j], box[k * 6 + j]); all[3 + j] = Math.max(all[3 + j], box[k * 6 + 3 + j]);
  }));
  return { v, tris, box, all };
}
// 點到外框的距離平方：外框以外的下限，比目前最小值大就不用算到三角形
const boxDist2 = (p, b, o) => {
  const x = Math.max(b[o] - p.x, 0, p.x - b[o + 3]), y = Math.max(b[o + 1] - p.y, 0, p.y - b[o + 4]), z = Math.max(b[o + 2] - p.z, 0, p.z - b[o + 5]);
  return x * x + y * y + z * z;
};
const EPS = 1e-6;   // 外框剔除的容許：剛好碰到的不剔除
const apart = (u, w, b, o) => Math.max(u.x, w.x) < b[o] - EPS || Math.min(u.x, w.x) > b[o + 3] + EPS || Math.max(u.y, w.y) < b[o + 1] - EPS || Math.min(u.y, w.y) > b[o + 4] + EPS || Math.max(u.z, w.z) < b[o + 2] - EPS || Math.min(u.z, w.z) > b[o + 5] + EPS;
// 固定件的網格（世界座標）只算一次；會動的每次重算
const worldOf = (m, fixed) => { if (!fixed) return worldMesh(m); let w = cache.get(m); if (!w) cache.set(m, w = worldMesh(m)); return w; };
const tmp = new THREE.Vector3(), ray = new THREE.Ray(), hit = new THREE.Vector3(), dir = new THREE.Vector3();
export function meshGap(a, b, { fixedB = false } = {}) {
  const A = worldOf(a, false), B = worldOf(b, fixedB);
  let d = Infinity;
  for (const [P, Q] of [[A, B], [B, A]]) for (const p of P.v) {
    if (boxDist2(p, Q.all, 0) > (d + EPS) * (d + EPS)) continue;
    for (let k = 0; k < Q.tris.length; k++) { if (boxDist2(p, Q.box, k * 6) > (d + EPS) * (d + EPS)) continue; const t = Q.tris[k]; t.closestPointToPoint(p, tmp); const x = p.distanceTo(tmp); if (x < d) d = x; }
  }
  // 穿透很深時頂點離對方表面可能還很遠，所以一律檢查邊與三角形相交
  for (const [P, Q] of [[A, B], [B, A]]) for (const t of P.tris) for (const [u, w] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
    if (apart(u, w, Q.all, 0)) continue;
    const L = u.distanceTo(w); if (L < 1e-9) continue;
    ray.set(u, dir.copy(w).sub(u).divideScalar(L));
    for (let k = 0; k < Q.tris.length; k++) if (!apart(u, w, Q.box, k * 6)) { const q = Q.tris[k]; if (ray.intersectTriangle(q.a, q.b, q.c, false, hit) && hit.distanceTo(u) <= L) return 0; }
  }
  return d;
}
