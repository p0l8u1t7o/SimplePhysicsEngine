// 有向包圍盒（OBB）與分離軸間隙：檢查（core/verify/scene.mjs）與網頁上的即時干涉（core/twin/collisions.js）共用。
// 放在 geom/：verify/ 不隨網站發布，網頁程式不能引用它。
import * as THREE from 'three';

/** 網格的有向包圍盒：{ m, center, half, axes, min, max }（世界座標） */
export function obb(m) {
  if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
  const b = m.geometry.boundingBox, center = b.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld);
  const half = b.getSize(new THREE.Vector3()).multiplyScalar(.5).toArray();
  const axes = [0, 1, 2].map(i => new THREE.Vector3().setFromMatrixColumn(m.matrixWorld, i));
  axes.forEach((a, i) => { half[i] *= a.length(); a.normalize(); });
  const ext = [0, 1, 2].map(k => axes.reduce((s, a, i) => s + half[i] * Math.abs(a.getComponent(k)), 0));
  return { m, center, half, axes, min: center.toArray().map((c, k) => c - ext[k]), max: center.toArray().map((c, k) => c + ext[k]) };
}
const _ax = new THREE.Vector3();
/** 兩個包圍盒的間隙 mm；負值是穿插深度 */
export function gap(a, b) {
  const d = b.center.clone().sub(a.center); let g = -Infinity;
  const test = axis => { if (axis.lengthSq() < 1e-10) return; axis.normalize(); const r = o => o.axes.reduce((s, v, i) => s + o.half[i] * Math.abs(v.dot(axis)), 0); g = Math.max(g, Math.abs(d.dot(axis)) - r(a) - r(b)); };
  for (const x of a.axes) test(x.clone()); for (const y of b.axes) test(y.clone());
  for (const x of a.axes) for (const y of b.axes) test(_ax.crossVectors(x, y).clone());
  return g;
}
