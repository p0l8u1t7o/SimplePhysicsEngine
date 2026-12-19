// core 1.27.0 物理補強（B5 示範站提出的需求，core/REQUESTS 2026-12-19）：
// 剛體的複合形狀、長度單位與接觸預測距離、單一物體取樣、姿態半高；線材的膠囊／容器內壁／會動碰撞體、最小彎曲半徑、分段下垂；
// scene 檢查略過變形網格、線材視圖不再讓線材端點規則當掉。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { bake, bodySampler, createPhysicsView } from '../physics.js';
import { yHalfExtent } from '../analysis.js';
import { bakeRope, ropeStats, ropeSampler, createRopeView } from '../rope.js';
import { verifyScene } from '../../verify/scene.mjs';

const floor = { id: 'floor', shape: 'box', size: [2000, 20, 2000], pos: [0, -10, 0] };
const tee = { shape: 'compound', parts: [{ shape: 'box', size: [120, 20, 40], pos: [0, 30, 0] }, { shape: 'box', size: [20, 60, 40], pos: [0, 0, 0] }], density: 2700, name: 'T' };
const spec = extra => ({ duration: 1.5, statics: [floor], drops: [{ id: 'tee', t: 0, pos: [0, 200, 0], rot: [0, 0, 0], item: tee }], ...extra });

test('compound：T 形工件落地，決定性，bodySampler 取得到，視圖是每個部分一個網格', async () => {
  const a = await bake(spec()), b = await bake(spec());
  assert.equal(a.stats.hash, b.stats.hash, '同一份 spec 雜湊相同');
  const at = bodySampler(a, 'tee');
  const end = at(a.duration);
  assert.ok(end.visible && end.pos[1] > 0 && end.pos[1] < 120, `T 形工件要停在地面上：y=${end.pos[1]}`);
  const view = createPhysicsView(a);
  let meshes = 0; view.root.traverse(o => { if (o.isMesh) meshes++; });
  assert.equal(meshes, 2, '複合形狀兩個部分');
  view.dispose?.();
});

test('lengthUnit、prediction 會改變模擬（站不必再改 Rapier 原型）', async () => {
  const base = (await bake(spec())).stats.hash;
  assert.notEqual((await bake(spec({ lengthUnit: 0.02 }))).stats.hash, base);
  assert.notEqual((await bake(spec({ prediction: 2 }))).stats.hash, base);
});

test('angularVelocity：投入時帶角速度，落地前已經轉了', async () => {
  const s = spec({ duration: .2 }); s.drops[0].angularVelocity = [0, 0, 360];
  const q = bodySampler(await bake(s), 'tee')(.15).quat;
  assert.ok(Math.abs(q[2]) > .2, `繞 z 轉了：q=${q}`);
});

test('yHalfExtent：方塊、轉過的方塊、躺倒的圓柱、複合形狀', () => {
  const qz90 = [0, 0, Math.SQRT1_2, Math.SQRT1_2], qx90 = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
  assert.equal(yHalfExtent({ shape: 'box', size: [100, 10, 50] }, [0, 0, 0, 1]), 5);
  assert.ok(Math.abs(yHalfExtent({ shape: 'box', size: [100, 10, 50] }, qz90) - 50) < 1e-9);
  assert.ok(Math.abs(yHalfExtent({ shape: 'cylinder', size: { r: 10, h: 200 } }, qx90) - 10) < 1e-9);
  assert.ok(Math.abs(yHalfExtent(tee, [0, 0, 0, 1]) - 40) < 1e-9, '複合形狀：最高點在頂板上緣 40 mm');
});

// ---------------------------------------------------------------- 線材
const rope = extra => ({ length: 1200, segments: 48, radius: 5, duration: 1,
  anchors: [{ at: 0, pos: () => [-400, 800, 0] }, { at: 1, pos: () => [400, 800, 0] }], ...extra });
const lowest = b => Math.min(...ropeSampler(b)(b.duration).map(q => q[1]));

test('會動的膠囊碰撞體從下方把線托上去', () => {
  const free = lowest(bakeRope(rope()));
  // 碰撞只看節點：碰撞體直徑要大於節點間距（這裡 25 mm），否則線段會從細桿兩側跨過去
  const lift = bakeRope(rope({ colliders: [{ shape: 'capsule', a: t => [0, 300 + 400 * t, -200], b: t => [0, 300 + 400 * t, 200], r: 60 }] }));
  const top = Math.max(...ropeSampler(lift)(lift.duration).filter(q => Math.abs(q[0]) < 40).map(q => q[1]));
  assert.ok(top > 700 + 60 + 5 - 3, `線被升到桿上：${top}`);
  assert.ok(lowest(lift) > free + 50, `整條線被托高：${lowest(lift)} vs 自由 ${free}`);
  assert.ok(lift.stats.maxPenetration < 3, `取樣時穿透小：${lift.stats.maxPenetration}`);
});

test('容器內壁（tube）把線留在桶內', () => {
  const spec = { length: 900, segments: 30, radius: 5, duration: 1, settle: .5, gravity: 9810,
    anchors: [{ at: 0, pos: () => [0, 900, 0] }, { at: 1, pos: () => [150, 300, 0] }],
    colliders: [{ shape: 'plane', y: 0 }, { shape: 'tube', r: 200, h: 900, pos: [0, 450, 0] }] };
  const b = bakeRope(spec), pts = ropeSampler(b)(b.duration);
  const out = Math.max(...pts.map(q => Math.hypot(q[0], q[2])));
  assert.ok(out <= 200 - 5 + .5, `節點都在內壁內：最遠 ${out.toFixed(1)}`);
});

test('minBendRadius：急彎被撐開；ropeStats 量得到分段下垂與最小彎曲半徑', () => {
  // 兩端隔 200 mm、線很長、底部堆在地上：自由的線會折得很急（兩端距離要容得下 2 × 最小彎曲半徑，否則幾何上做不到）
  const tight = { length: 1000, segments: 40, radius: 4, duration: .5, settle: 1.5, bend: .5,
    anchors: [{ at: 0, pos: () => [-100, 800, 0] }, { at: 1, pos: () => [100, 800, 0] }], colliders: [{ shape: 'plane', y: 500 }] };
  const free = ropeStats(bakeRope(tight)), limited = ropeStats(bakeRope({ ...tight, minBendRadius: 80 }));
  assert.ok(free.minBendRadius && limited.minBendRadius, '要有最小彎曲半徑');
  assert.ok(limited.minBendRadius.r > free.minBendRadius.r, `限制後彎曲半徑變大：${limited.minBendRadius.r} vs ${free.minBendRadius.r}`);
  // 和拉伸約束、碰撞一起迭代，預設迭代數約達 8 成（iterations 12 約 9 成）
  assert.ok(limited.minBendRadius.r > 80 * .75, `接近 80 mm：${limited.minBendRadius.r}`);
  // 三個錨點：兩段各自的下垂
  const three = ropeStats(bakeRope(rope({ length: 1300, anchors: [{ at: 0, pos: () => [-400, 800, 0] }, { at: .5, pos: () => [0, 900, 0] }, { at: 1, pos: () => [400, 800, 0] }] })));
  assert.equal(three.spans.length, 2);
  assert.ok(three.spans.every(s => s.sag > 20), `兩段都有下垂：${JSON.stringify(three.spans)}`);
});

test('線材視圖標 deforming：scene 檢查不當掉、不拿它比對，結果記數量', () => {
  const b = bakeRope(rope()), view = createRopeView(b);
  assert.equal(view.root.userData.cable, undefined, '不再標 cable: true');
  const scene = new THREE.Scene(), box = new THREE.Mesh(new THREE.BoxGeometry(2000, 100, 100), new THREE.MeshBasicMaterial());
  box.position.y = 700; box.name = 'beam'; scene.add(box);
  const holder = new THREE.Group(); holder.name = 'hose'; holder.add(view.root); scene.add(holder);
  const project = { total: 1, apply: t => view.apply(t), verify: { moduleOf: m => m.name || 'x' } };
  const r = verifyScene(project, scene, { probes: 3, zfightTimes: 1 });
  assert.equal(r.deforming, 1);
  assert.equal(r.meshes, 1);
  assert.match(r.scope, /變形網格/);
  // 舊寫法（cable: true 沒有端點）也不能讓線材端點規則當掉
  const old = new THREE.Group(); old.userData.cable = true; old.name = 'old';
  const m = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.MeshBasicMaterial()); m.position.y = 700; old.add(m); scene.add(old);
  assert.doesNotThrow(() => verifyScene({ ...project, apply() {} }, scene, { probes: 2, zfightTimes: 1 }));
});
