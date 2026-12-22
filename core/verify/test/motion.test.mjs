// motion 檢查的判定：node --import ./core/tools/register.mjs --test core/verify/test/motion.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { armRating, ptpTime, tagArm } from '@core/robot/motion.js';
import { verifyMotion } from '../motion.mjs';

const S = u => u * u * u * (10 + u * (-15 + 6 * u)), clamp = u => Math.max(0, Math.min(1, u)), D = Math.PI / 180;
const RATING = armRating({ max: { j1: 200 }, deg: true, plan: { j1: 100 * D }, basis: 'catalog', source: '測試' });
// 一支單軸手臂，角度（度）是時間的函式
function run(angle, { total = 4, rating = RATING, visible = () => true, limits = { j1: [-170, 170] }, clock, gate } = {}) {
  const scene = new THREE.Scene(), root = new THREE.Group(); root.name = 'R'; scene.add(root);
  let q = 0; tagArm(root, { model: 'test', joints: ['j1'], limits, rating, read: () => ({ j1: q }) });
  return verifyMotion({ total, apply: t => { q = angle(t) * D; root.visible = visible(t); }, verify: clock ? { motion: { clock } } : {} }, scene, { gate });
}
const move = (d, T, t0 = 1) => t => d * S(clamp((t - t0) / T));
const names = r => r.rows.filter(x => x.warn).map(x => x.name);

test('依最高速度的 70% 排的動作不警告，但註明高於規劃速度', () => {
  const T = ptpTime({ j1: 0 }, { j1: 90 * D }, RATING.max, { use: .7 }), r = run(move(90, T));
  assert.deepEqual(names(r), []);
  assert.ok(Math.abs(r.arms[0].peak.j1.ratio - .7) < .01);
  assert.match(r.rows[0].note, /高於規劃速度/);
});
test('規劃速度內的動作沒有註記', () => assert.doesNotMatch(run(move(90, ptpTime({ j1: 0 }, { j1: 90 * D }, RATING.plan))).rows[0].note, /規劃速度/));
test('超過最高速度要警告，超過很多倍也算超速、不是跳換', () => {
  for (const times of [1.1, 2, 5, 20]) {
    const T = 1.875 * 90 / (200 * times), r = run(move(90, T));
    assert.deepEqual(names(r), ['J1 速度'], `${times} 倍`);
    assert.deepEqual(r.arms[0].jumps, {});
    assert.ok(r.arms[0].peak.j1.ratio > times * .9, `${times} 倍量到 ${r.arms[0].peak.j1.ratio}`);
  }
});
test('短動作：峰值不因取樣間隔低估，開始時間不對齊格子也一樣', () => {
  for (const t0 of [1, 1.013, 1.027, 1.041]) assert.ok(run(move(12, .1, t0)).arms[0].peak.j1.ratio > 1.08, `t0=${t0}`);   // 真值 1.125
});
test('姿態跳換：單獨列出，不計入峰值速度', () => {
  const r = run(t => t < 2.013 ? -60 : 60);
  assert.deepEqual(names(r), ['J1 姿態跳換']); assert.equal(r.arms[0].jumps.j1, 1); assert.equal(r.arms[0].peak.j1.ratio, 0);
});
test('跳換發生在取樣點上、或緊接在慢動作後面也抓得到', () => {
  assert.equal(run(t => t < 2 ? -60 : 60).arms[0].jumps.j1, 1);
  assert.equal(run(t => (t < 2.02 ? 20 * t / 2 : 80)).arms[0].jumps.j1, 1);
});
test('超出可動範圍要警告', () => assert.deepEqual(names(run(move(90, 2), { limits: { j1: [-80, 80] } })), ['J1 範圍']));
test('看不見的期間不計，重新出現時的角度差不算跳換', () => {
  const r = run(t => t < 2 ? 0 : 90, { visible: t => t < 1 || t > 3 });
  assert.deepEqual(names(r), []);
});
test('最後一小段不滿一格也要檢查', () => assert.deepEqual(names(run(t => t < 4.02 ? 0 : 60, { total: 4.03 })), ['J1 姿態跳換']));
test('站宣告只給 speed 時當成最高速度；假設值要註明', () => {
  let q = 0; const p = { total: 2, apply: t => { q = move(90, 1, .5)(t) * D; }, verify: { motion: { arms: [{ name: 'X', read: () => ({ j1: q }), speed: { j1: 100 * D } }] } } };
  assert.deepEqual(names(verifyMotion(p, new THREE.Scene())), ['J1 速度']);
  const guess = armRating({ max: { j1: 200 }, deg: true, basis: 'assumed' });
  assert.match(run(move(90, .5), { rating: guess }).warnings[0], /假設值/);
});
test('clock：快轉、慢動作都換算成實際速度', () => {
  // 製程 1 s 轉 90°（峰值 84%），20 倍快轉重播 10 趟來回
  const real = u => 90 * S(u % 2 < 1 ? u % 2 : 2 - u % 2), fast = run(t => real(20 * t), { total: 1, clock: t => 20 * t });
  assert.deepEqual(names(fast), []); assert.ok(Math.abs(fast.arms[0].peak.j1.ratio - .84) < .06, `量到 ${fast.arms[0].peak.j1.ratio}`);
  assert.deepEqual(names(run(t => real(20 * t), { total: 1 })), ['J1 速度']);
  // 1/6 慢動作：畫面上看不出超速，換算後要抓到（製程 0.4 s 轉 90°＝211%）
  const slow = t => 90 * S(clamp(t / 6 / .4)), r = run(slow, { clock: t => t / 6 });
  assert.deepEqual(names(run(slow)), []); assert.deepEqual(names(r), ['J1 速度']); assert.ok(Math.abs(r.arms[0].peak.j1.ratio - 2.11) < .03);
});
test('clock：凍結時關節不動不警告，還在動要警告', () => {
  const clock = t => Math.min(t, 2) + Math.max(0, t - 3);
  assert.deepEqual(names(run(move(90, 1, .5), { clock })), []);
  assert.deepEqual(names(run(move(20, .8, 2.1), { clock })), ['J1 速度']);
});
test('gate：有警告就不通過，沒有就通過；預設不擋', () => {
  const fast = move(90, .3), ok = move(90, 2);
  assert.equal(run(fast).ok, true); assert.equal(run(fast, { gate: true }).ok, false); assert.equal(run(ok, { gate: true }).ok, true);
  assert.equal(run(fast, { gate: true }).failures.length, 1);
  assert.equal(run(t => t < 2.013 ? -60 : 60, { gate: true }).ok, false);
  assert.equal(run(move(90, 2), { gate: true, limits: { j1: [-80, 80] } }).ok, false);
});
test('armRating：規劃速度不能超過最高速度，依據一定要寫', () => {
  assert.throws(() => armRating({ max: { j1: 1 }, plan: { j1: 2 }, basis: 'catalog' }));
  assert.throws(() => armRating({ max: { j1: 1 } }));
  assert.equal(RATING.speed, RATING.plan);
});
