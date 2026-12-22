// 外觀加工：倒角後外框不變、面朝外、封閉；材質分組；重複呼叫不重做
import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three';
import { chamferBox, chamferCylinder, chamfered, dressScene, surfaceOf } from '../dress.js';
import { std } from '../../geom/materials.js';
const qp = new URLSearchParams('');
// 每條邊剛好被兩個三角形反向走過＝封閉且繞向一致；有號體積為正＝朝外。頂點依位置合併（法線不同的重複頂點）
function solid(g) {
  const p = g.attributes.position, key = i => [0, 1, 2].map(k => Math.round(p.array[i * 3 + k] * 1e3)).join(), edges = new Map(), I = g.index.array; let volume = 0;
  const v = i => new THREE.Vector3().fromBufferAttribute(p, i), n = i => new THREE.Vector3().fromBufferAttribute(g.attributes.normal, i);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]]; volume += v(a).dot(v(b).cross(v(c))) / 6;
    const face = v(b).sub(v(a)).cross(v(c).sub(v(a))); for (const i of [a, b, c]) assert.ok(face.dot(n(i)) > 0, '法線與面朝向相反');
    for (const [i, j] of [[a, b], [b, c], [c, a]]) edges.set(key(i) + '|' + key(j), (edges.get(key(i) + '|' + key(j)) || 0) + 1);
  }
  for (const [e, k] of edges) { assert.equal(k, 1); assert.ok(edges.has(e.split('|').reverse().join('|')), '有破口'); }
  g.computeBoundingBox(); return { volume, size: g.boundingBox.getSize(new THREE.Vector3()).toArray() };
}
const near = (a, b, e = 1e-3) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < e, `${a} ≠ ${b}`));
test('倒角盒：外框不變、封閉、朝外，頂點數和原本一樣', () => {
  for (const [w, h, d, b] of [[40, 60, 80, .8], [500, 2, 300, 1], [1, 1, 1, 5]]) {
    const g = chamferBox(w, h, d, b), s = solid(g); near(s.size, [w, h, d]); assert.ok(s.volume > 0 && s.volume < w * h * d); assert.equal(g.attributes.position.count, 24);
  }
});
test('倒角圓柱：外框不變、封閉、朝外（含圓錐）', () => {
  for (const [a, b, h] of [[20, 20, 50], [10, 30, 40], [0, 15, 30], [100, 100, 2]]) { const r = Math.max(a, b), s = solid(chamferCylinder(a, b, h, 24, .8)); near(s.size, [2 * r, h, 2 * r], r * .02 + 1.7); assert.ok(s.volume > 0); }
  near(solid(chamferCylinder(20, 20, 50, 24, .8)).size, [40, 50, 40]);
});
test('不適用的幾何不換：開口、扇形、建好後移動過的', () => {
  assert.equal(chamfered(new THREE.CylinderGeometry(5, 5, 9, 24, 1, true), 1), null);
  assert.equal(chamfered(new THREE.CylinderGeometry(5, 5, 9, 24, 1, false, 0, 2), 1), null);
  assert.equal(chamfered(new THREE.BoxGeometry(5, 5, 5).translate(0, 9, 0), 1), null);
  assert.equal(chamfered(new THREE.TorusGeometry(5, 1), 1), null);
});
test('材質分組', () => {
  assert.equal(surfaceOf(std(0xc4ccd3, .35, .6)), 'aluminium'); assert.equal(surfaceOf(std(0x343d44, .56, .5)), 'anodized');
  assert.equal(surfaceOf(std(0xd8dde2, .12, 1)), 'stainless'); assert.equal(surfaceOf(std(0xeceeef, .42, .12)), 'paint');
  assert.equal(surfaceOf(std(0x9fc7e6, .1, 0, { transparent: true, opacity: .1 })), 'acrylic'); assert.equal(surfaceOf(std(0x1b2027, .95, 0), { floor: true }), 'epoxy');
  assert.equal(surfaceOf(std(0x3dd68c, .4, 0, { emissive: 0x3dd68c })), null); assert.equal(surfaceOf(new THREE.MeshBasicMaterial()), null);
  const m = std(0xffffff); m.userData.surface = 'none'; assert.equal(surfaceOf(m), null); m.userData.surface = 'anodized'; assert.equal(surfaceOf(m), 'anodized');
});
test('整個場景：共用幾何只換一次、縮放過的不換、參數保留、重複呼叫不重做、?dress=0 不做', () => {
  const scene = new THREE.Scene(), g = new THREE.BoxGeometry(10, 20, 30), m = std(0xc4ccd3, .35, .6), a = new THREE.Mesh(g, m), b = new THREE.Mesh(g, m), c = new THREE.Mesh(g, m); c.scale.set(2, 1, 1); scene.add(a, b, c);
  assert.equal(dressScene(scene, { qp: new URLSearchParams('dress=0') }).chamfered, 0); assert.equal(a.geometry, g);
  const r = dressScene(scene, { qp }); assert.deepEqual(r, { chamfered: 2, materials: { aluminium: 1 } });
  assert.equal(a.geometry, b.geometry); assert.equal(a.geometry.parameters.width, 10); assert.equal(c.geometry, g);
  assert.deepEqual(dressScene(scene, { qp }), { chamfered: 0, materials: {} });
});
