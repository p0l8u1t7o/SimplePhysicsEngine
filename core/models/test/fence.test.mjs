// 安全圍籬：node --import ./core/tools/register.mjs --test core/models/test/fence.test.mjs
import '@core/verify/dom-stub.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { safetyFence } from '../fence.js';

const boxes = (f, name) => { f.root.updateMatrixWorld(true); const out = []; f.root.traverse(o => { if (o.isMesh && o.name === name) out.push(new THREE.Box3().setFromObject(o)); }); return out; };
const square = { path: [[0, 0], [4000, 0], [4000, 3000], [0, 3000]], closed: true };

test('四邊形：立柱不重複、間距不超過上限、總長正確', () => {
  const f = safetyFence.create({ ...square, pitch: 1500 });
  assert.equal(f.length, 14); assert.equal(f.posts, 3 + 2 + 3 + 2); assert.equal(boxes(f, 'fence post').length, f.posts);
});

test('開口：淨空範圍沒有網片，門楣與下框以外補網', () => {
  const f = safetyFence.create({ ...square, openings: [{ at: [4000, 1500], width: 900, top: 1100, bottom: 700 }] });
  const hole = new THREE.Box3(new THREE.Vector3(3990, 705, 1500 - 420), new THREE.Vector3(4010, 1095, 1500 + 420));
  for (const n of ['fence mesh', 'fence rail', 'fence post']) assert.ok(boxes(f, n).every(b => !b.intersectsBox(hole)), n);
  assert.ok(boxes(f, 'fence mesh').some(b => b.min.x > 3900 && b.max.y < 700 && b.min.z < 1500 && b.max.z > 1500), '下方要補網');
});

test('鉸鏈門往外開、開到底不撞立柱；左右鉸鏈與內外側都一樣', () => {
  for (const flip of [false, true]) for (const outside of [-1, 1]) {
    const f = safetyFence.create({ path: [[0, 0], [4000, 0]], outside, doors: [{ at: [2000, 0], width: 1000, flip }] });
    const posts = boxes(f, 'fence post');
    for (const v of [0, .1, .3, .6, 1]) { f.set({ door: v }); for (const b of boxes(f, 'gate frame')) if (v === 0 || v === 1) assert.ok(posts.every(p => !p.clone().expandByScalar(-1).intersectsBox(b)), `flip ${flip} outside ${outside} v ${v}`); }
    const leaf = new THREE.Box3().setFromObject(f.doors[0].group);
    assert.ok(outside > 0 ? leaf.max.z > 800 && leaf.min.z > -200 : leaf.min.z < -800 && leaf.max.z < 200, `往外開：${leaf.min.z}～${leaf.max.z}`);
  }
});

test('雙片滑門：關閉時中間對接，全開時淨空', () => {
  const f = safetyFence.create({ path: [[0, 0], [6000, 0]], doors: [{ at: [3000, 0], width: 1600, type: 'slide2' }] });
  const cover = () => boxes(f, 'gate frame').some(b => b.min.x < 3000 + 400 && b.max.x > 3000 - 400);
  assert.ok(cover()); f.set({ door: [1] }); assert.ok(!cover());
});

test('位置寫錯要說清楚', () => {
  assert.throws(() => safetyFence.create({ ...square, doors: [{ at: [2000, 1500], width: 900 }] }), /不在圍籬的某一段裡/);
  assert.throws(() => safetyFence.create({ ...square, openings: [{ at: [1000, 0], width: 900 }, { at: [1500, 0], width: 900 }] }), /重疊/);
});

test('窗框式開口（posts: false）：開口兩側是直框、不落地，淨空沒有東西', () => {
  const f = safetyFence.create({ ...square, pitch: 5000, openings: [{ at: [4000, 1500], width: 930, top: 1100, bottom: 700, posts: false }] });
  assert.equal(f.posts, 4);
  const jambs = boxes(f, 'fence jamb'); assert.equal(jambs.length, 2); assert.ok(jambs.every(b => b.min.y >= 149));
  const hole = new THREE.Box3(new THREE.Vector3(3990, 705, 1500 - 449), new THREE.Vector3(4010, 1095, 1500 + 449));
  for (const n of ['fence mesh', 'fence rail', 'fence post', 'fence jamb']) assert.ok(boxes(f, n).every(b => !b.intersectsBox(hole)), n);
  // 網片一路補到直框，不留 60 mm 立柱的縫
  assert.ok(boxes(f, 'fence rail').some(b => Math.abs(b.max.z - (1500 - 465 - 15)) < 1 && b.min.x > 3900));
});
