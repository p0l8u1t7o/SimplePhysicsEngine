// 射線對網格的相交次數（奇偶判定用）：每份幾何建一棵包圍盒樹（BVH），只算射線可能碰到的三角形。
// 三角形相交沿用 three 的 Ray.intersectTriangle（雙面、本地座標），包圍盒只負責排除，所以次數和 Raycaster 逐三角形算的相同；
// STEP 網格有數萬個三角形，逐一相交占了 scene 檢查九成以上的時間。
import * as THREE from 'three';

const LEAF = 8, cache = new WeakMap();

function build(geo) {
  const pos = geo.attributes.position, idx = geo.index, n = Math.floor((idx ? idx.count : pos.count) / 3);
  const P = new Float64Array(n * 9), box = new Float64Array(n * 6), order = new Uint32Array(n), v = new THREE.Vector3();
  for (let t = 0; t < n; t++) {
    order[t] = t;
    for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, idx ? idx.getX(t * 3 + k) : t * 3 + k); P[t * 9 + k * 3] = v.x; P[t * 9 + k * 3 + 1] = v.y; P[t * 9 + k * 3 + 2] = v.z; }
    for (let a = 0; a < 3; a++) { const x = P[t * 9 + a], y = P[t * 9 + 3 + a], z = P[t * 9 + 6 + a]; box[t * 6 + a] = Math.min(x, y, z); box[t * 6 + 3 + a] = Math.max(x, y, z); }
  }
  // 節點：外框 6 個數，另記左子節點（內部）或三角形範圍（葉）
  const nodes = [], make = (from, to) => {
    const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], box[order[i] * 6 + a]); b[a + 3] = Math.max(b[a + 3], box[order[i] * 6 + 3 + a]); }
    const pad = 1e-6 + 1e-6 * Math.max(...b.map(Math.abs)), id = nodes.length;        // 外框放大一點，浮點誤差不會漏掉剛好在邊界上的三角形
    nodes.push({ b: b.map((x, i) => i < 3 ? x - pad : x + pad), from, to, left: -1, right: -1 });
    if (to - from > LEAF) {
      let axis = 0; for (let a = 1; a < 3; a++) if (b[a + 3] - b[a] > b[axis + 3] - b[axis]) axis = a;
      const mid = (from + to) >> 1, key = t => box[t * 6 + axis] + box[t * 6 + 3 + axis];
      order.subarray(from, to).sort((x, y) => key(x) - key(y) || x - y);
      nodes[id].left = make(from, mid); nodes[id].right = make(mid, to);
    }
    return id;
  };
  if (n) make(0, n);
  return { P, order, nodes, version: pos.version, pos, idx };
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), hit = new THREE.Vector3(), stack = [];

/** 射線（幾何的本地座標）和三角形的相交次數；背面也算 */
export function countHits(geo, ray) {
  let t = cache.get(geo); const pos = geo.attributes.position;
  if (!t || t.pos !== pos || t.version !== pos.version || t.idx !== geo.index) cache.set(geo, t = build(geo));
  if (!t.nodes.length) return 0;
  const o = [ray.origin.x, ray.origin.y, ray.origin.z], d = [ray.direction.x, ray.direction.y, ray.direction.z]; let count = 0;
  stack.length = 0; stack.push(0);
  while (stack.length) {
    const nd = t.nodes[stack.pop()], b = nd.b; let lo = 0, hi = Infinity;
    for (let a = 0; a < 3 && lo <= hi; a++) {
      if (d[a] === 0) { if (o[a] < b[a] || o[a] > b[a + 3]) hi = -1; continue; }
      const u = (b[a] - o[a]) / d[a], w = (b[a + 3] - o[a]) / d[a]; lo = Math.max(lo, Math.min(u, w)); hi = Math.min(hi, Math.max(u, w));
    }
    if (lo > hi) continue;
    if (nd.left >= 0) { stack.push(nd.left, nd.right); continue; }
    for (let i = nd.from; i < nd.to; i++) { const k = t.order[i] * 9; A.fromArray(t.P, k); B.fromArray(t.P, k + 3); C.fromArray(t.P, k + 6); if (ray.intersectTriangle(A, B, C, false, hit)) count++; }
  }
  return count;
}

/** 可以用 countHits 取代 Raycaster 的網格：單一材質、沒有變形目標、整份幾何都畫 */
export const plainMesh = m => !Array.isArray(m.material) && !m.isSkinnedMesh && !m.geometry.morphAttributes?.position && m.geometry.drawRange.start === 0 && m.geometry.drawRange.count === Infinity;
