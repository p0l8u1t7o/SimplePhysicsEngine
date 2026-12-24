// 合併繪製：畫的時候用合併版，畫完場景還原；可見性、位置、材質改變都要跟上
import '@core/verify/dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { batchScene } from '@core/ui/draw-batch.js';

function setup() {
  const scene = new THREE.Scene(), group = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: 0x336699 });
  const parts = [0, 1, 2, 3].map(i => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat); m.position.x = i * 2; (i < 2 ? group : scene).add(m); return m; });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ transparent: true, opacity: .2 })); scene.add(group, glass);
  const batch = batchScene(scene), merged = batch.root.children[0];
  const paint = () => { scene.updateMatrixWorld(); scene.onBeforeRender(); };      // 和 WebGLRenderer.render 相同的順序
  const shown = () => parts.map((_, i) => merged.getVisibleAt(i));
  return { scene, group, mat, parts, glass, batch, merged, paint, shown };
}

test('同材質零件合成一批，透明件不合併；畫完還原', () => {
  const { batch, parts, glass, paint, merged } = setup();
  assert.equal(batch.count, 4); assert.equal(batch.batches, 1); assert.equal(batch.root.visible, false);
  batch.draw(() => { paint(); assert.ok(batch.root.visible); assert.ok(parts.every(p => p.layers.mask === 0)); assert.equal(glass.layers.mask, 1); const m = new THREE.Matrix4(); assert.deepEqual([0, 1, 2, 3].map(i => (merged.getMatrixAt(i, m), m.elements[12])).sort((a, b) => a - b), [0, 2, 4, 6]); });
  assert.equal(batch.root.visible, false); assert.ok(parts.every(p => p.layers.mask === 1));
  assert.throws(() => batch.draw(() => { throw new Error('x'); })); assert.ok(parts.every(p => p.layers.mask === 1), '畫到一半出錯也要還原');
});

test('同一格畫到一半切換群組可見性，下一次繪製就跟上', () => {
  const { batch, group, parts, paint, merged } = setup();
  const at = p => { for (let i = 0; i < 4; i++) { const m = new THREE.Matrix4(); merged.getMatrixAt(i, m); if (m.elements[12] === p.position.x) return merged.getVisibleAt(i); } };
  batch.draw(() => { paint(); assert.equal(at(parts[0]), true); group.visible = false; paint(); assert.equal(at(parts[0]), false); assert.equal(at(parts[2]), true); group.visible = true; parts[0].position.x = 40; paint(); assert.equal(at(parts[0]), true); });
});

test('換過材質的零件個別畫，換回來再合併', () => {
  const { batch, parts, mat, paint, shown } = setup(), flash = mat.clone();
  parts[1].material = flash; batch.draw(() => { paint(); assert.equal(parts[1].layers.mask, 1); assert.equal(shown().filter(Boolean).length, 3); });
  parts[1].material = mat; batch.draw(() => { paint(); assert.equal(parts[1].layers.mask, 0); assert.equal(shown().filter(Boolean).length, 4); });
});

test('每格改寫頂點的網格不合併；逐零件剔除可以選', () => {
  const scene = new THREE.Scene(), mat = new THREE.MeshStandardMaterial(), holder = new THREE.Group(); holder.userData.deforming = true; scene.add(holder);
  const add = (parent, geo = new THREE.BoxGeometry()) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };
  for (let i = 0; i < 3; i++) add(scene);
  add(scene).userData.deforming = true; add(holder);                       // 自己標、祖先標
  const g = new THREE.BoxGeometry(); g.attributes.position.setUsage(THREE.DynamicDrawUsage); add(scene, g);
  const batch = batchScene(scene, { perObjectFrustumCulled: true });
  assert.equal(batch.count, 3); assert.equal(batch.root.children[0].perObjectFrustumCulled, true);
});
