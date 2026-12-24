// 場景 ↔ BOM 的比對：node --import ./core/tools/register.mjs --test core/verify/test/bom.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { compareBom, sceneInventory } from '../bom.mjs';

const cam = path => ({ model: 'camera', partRef: 'P-00132', path });
const line = (no, qty, o = {}) => ({ line: no, code: 'P-00132', model_id: 'camera', name: '相機', qty, ...o });
const missing = r => r.bomOnly.map(b => b.line);

test('同一元件分列兩行：場景數量夠時兩行都對得上', () => {
  const r = compareBom([cam('B1'), cam('夾具')], [line('2-07', 1), line('4-06', 1)]);
  assert.equal(r.matched, 2);
  assert.deepEqual(missing(r), []);
});

test('先補滿前一行的數量：場景少畫時，後面那行仍然報出來', () => {
  assert.deepEqual(missing(compareBom([cam('B1')], [line('2-07', 1), line('4-06', 1)])), ['4-06']);
  assert.deepEqual(missing(compareBom([cam('a'), cam('b')], [line('2-07', 2), line('4-06', 1)])), ['4-06']);
});

test('場景比成本表多：照樣算對得上（數量由平台的成本檢查管），沒有編號時用模型比對', () => {
  const r = compareBom([cam('a'), cam('b'), cam('c')], [line('2-07', 1), line('4-06', 1)]);
  assert.equal(r.matched, 3); assert.deepEqual(r.sceneOnly, []); assert.deepEqual(missing(r), []);
  const m = compareBom([{ model: 'camera', partRef: null, path: 'x' }, { model: 'camera', partRef: null, path: 'y' }], [line('1', 1), line('2', 1)]);
  assert.deepEqual(missing(m), []);
});

test('裝在別的模型上的採購件：有 partRef 或 bomCount 才另外算，模型內建的零件不算', () => {
  const scene = new THREE.Scene(), add = (parent, data) => { const g = new THREE.Group(); Object.assign(g.userData, data); parent.add(g); return g; };
  const arm = add(scene, { coreModel: 'arm', partRef: 'P-00001' }), shaft = add(arm, { coreModelPart: 'arm' });
  add(shaft, { coreModel: 'slide-table', partRef: 'P-00002' });
  add(shaft, { coreModel: 'load-cell', bomCount: true });
  add(shaft, { coreModel: 'slide-table', partRef: 'P-00002', noBom: '併入自製件' });
  add(arm, { coreModel: 'bar-light' });
  assert.deepEqual(sceneInventory(scene).map(s => s.partRef || s.model).sort(), ['P-00001', 'P-00002', 'load-cell']);
});

test('沒寫數量的行當成 1 個', () => {
  const r = compareBom([cam('a'), cam('b')], [line('1', undefined), line('2', undefined)]);
  assert.deepEqual(missing(r), []);
});
