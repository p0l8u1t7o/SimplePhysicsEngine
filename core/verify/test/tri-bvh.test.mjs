// BVH 的相交次數要和 three 的 Raycaster 逐條相同（scene 檢查的「點在不在網格裡」靠它）
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { countHits, plainMesh } from '../tri-bvh.mjs';

let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, span = r => (rnd() * 2 - 1) * r;
const lathe = new THREE.LatheGeometry([[0, -40], [60, -40], [60, 10], [35, 40], [0, 40]].map(p => new THREE.Vector2(...p)), 48);
const geos = {
  方塊: new THREE.BoxGeometry(80, 40, 120), 圓柱: new THREE.CylinderGeometry(40, 60, 100, 48), 圓環: new THREE.TorusGeometry(60, 15, 24, 64), 旋轉體: lathe,
  無索引: new THREE.TorusKnotGeometry(50, 14, 120, 12).toNonIndexed(),
};

for (const [name, geo] of Object.entries(geos)) test(`${name}：相交次數和 Raycaster 相同（含旋轉、縮放）`, () => {
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), rc = new THREE.Raycaster(), inv = new THREE.Matrix4(), local = new THREE.Ray();
  let inside = 0;
  for (let i = 0; i < 1500; i++) {
    if (i % 50 === 0) { mesh.position.set(span(300), span(300), span(300)); mesh.rotation.set(span(3), span(3), span(3)); mesh.scale.setScalar(.5 + rnd()); mesh.updateMatrixWorld(true); inv.copy(mesh.matrixWorld).invert(); }
    const p = new THREE.Vector3(span(70), span(70), span(70)).applyMatrix4(mesh.matrixWorld), d = new THREE.Vector3(span(1), span(1), span(1)).normalize();
    rc.set(p, d); const want = rc.intersectObject(mesh, false).length, got = countHits(geo, local.copy(rc.ray).applyMatrix4(inv));
    assert.equal(got, want, `第 ${i} 條`); if (want % 2) inside++;
  }
  assert.ok(inside > 50 && inside < 1450, `裡外都要有取樣（裡面 ${inside}）`);
});

test('頂點更新後重建；多材質、只畫一部分的網格不走這條路', () => {
  const geo = new THREE.BoxGeometry(10, 10, 10), ray = new THREE.Ray(new THREE.Vector3(1, 2, -50), new THREE.Vector3(0, 0, 1)); assert.equal(countHits(geo, ray), 2);
  geo.translate(100, 0, 0); assert.equal(countHits(geo, ray), 0);
  const m = new THREE.MeshBasicMaterial(); assert.equal(plainMesh(new THREE.Mesh(geo, m)), true); assert.equal(plainMesh(new THREE.Mesh(geo, [m, m])), false);
  const part = geo.clone(); part.setDrawRange(0, 6); assert.equal(plainMesh(new THREE.Mesh(part, m)), false);
});
