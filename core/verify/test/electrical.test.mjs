// 電控與配線檢查的幾何判定：放寬誤判的同時，真的碰到仍然要擋（每一項都有對照組）
import '../dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { checkElectricalPlan } from '../electrical.mjs';
import { checkCableScenarios } from '../cables.mjs';
import { carrier } from '../../electrical/cable-routing.js';

const box = (w, h, d, at, rz = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d)); m.position.set(...at); m.rotation.z = rz; return m; };
const device = (id, body, at, rz) => { const g = new THREE.Group(); g.name = id; g.userData.electrical = { id }; body.userData.electricalBody = true; g.add(body); g.position.set(...at); g.rotation.z = rz; return g; };
const overlaps = (gap) => {
  const s = new THREE.Scene(), a = Math.PI / 4, n = [-Math.sin(a), Math.cos(a)], d = 20 + gap;      // 兩個 100×20 的扁盒斜 45° 平行放，面對面相隔 gap
  s.add(device('A', box(100, 20, 50, [0, 0, 0]), [0, 0, 0], a), device('B', box(100, 20, 50, [0, 0, 0]), [n[0] * d, n[1] * d, 0], a));
  return checkElectricalPlan(s).failures.filter(f => f.startsWith('Body overlap'));
};
test('機身重疊：斜裝的元件相隔 5 mm 不算；真的交疊 1 mm 仍然擋', () => {
  assert.deepEqual(overlaps(5), []);
  assert.equal(overlaps(-1).length, 1);
});
test('機身重疊：元件本身就是一塊網格（沒有子網格）時一樣用有向包圍盒判定', () => {
  const a = Math.PI / 4, run = gap => {
    const s = new THREE.Scene(), d = 20 + gap, solo = box(100, 20, 50, [0, 0, 0], a); solo.name = 'A'; solo.userData.electrical = { id: 'A' };
    s.add(solo, device('B', box(100, 20, 50, [0, 0, 0]), [-Math.sin(a) * d, Math.cos(a) * d, 0], a));
    return checkElectricalPlan(s).failures.filter(f => f.startsWith('Body overlap')).length;
  };
  assert.equal(run(5), 0);
  assert.equal(run(-1), 1);
});

const sweep = (obstacle, setup = () => { }) => {
  const s = new THREE.Scene(), c = carrier(s, 'chain', { fixed: 0, min: -100, max: 100, radius: 45, width: 60 });
  s.add(obstacle); c.set(0); setup(obstacle);
  return checkCableScenarios([{ name: 't', scene: s, apply: () => { }, times: [0], obstacles: [obstacle] }]).failures.filter(f => !/guide|support/.test(f.key));
};
test('拖鏈：上方留 12 mm 的板子不算碰到；壓進鏈節 2 mm、或在寬度方向插進來仍然擋', () => {
  assert.deepEqual(sweep(box(40, 4, 60, [40, 90 + 8 + 12 + 2, 0])), []);      // 上層在 x 0～80、中心 y＝2×半徑＝90、半高 8
  assert.ok(sweep(box(40, 4, 60, [40, 90 + 8 - 2 + 2, 0])).length);
  assert.ok(sweep(box(40, 10, 10, [40, 90, 30 + 3 + 5 - 2])).length);
  assert.deepEqual(sweep(box(40, 10, 10, [40, 90, 30 + 3 + 5 + 2])), []);
});
test('障礙物：當下沒顯示（含上層隱藏）的不算；標 collider 的隱藏碰撞體仍然算', () => {
  const at = [40, 90, 0];
  assert.ok(sweep(box(20, 20, 20, at)).length);
  assert.deepEqual(sweep(box(20, 20, 20, at), m => { m.visible = false; }), []);
  assert.ok(sweep(box(20, 20, 20, at), m => { m.visible = false; m.userData.collider = true; }).length);
  const holder = new THREE.Group(); holder.visible = false;
  assert.deepEqual(sweep(box(20, 20, 20, at), m => { m.parent.add(holder); holder.add(m); }), []);
});
