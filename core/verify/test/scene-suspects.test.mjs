// 放行規則漏掉的穿插（結果的 suspects：strict 站會擋，舊站只警告）：每條漏洞用最小場景重現
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { verifyScene } from '../scene.mjs';

const mat = () => new THREE.MeshBasicMaterial();
const mesh = (name, geo, pos, parent) => { const m = new THREE.Mesh(geo, mat()); m.name = name; m.position.set(...pos); parent.add(m); return m; };
const box = (name, size, pos, parent) => mesh(name, new THREE.BoxGeometry(...size), pos, parent);
const group = (name, parent, data = {}) => { const g = new THREE.Group(); g.name = name; Object.assign(g.userData, data); parent.add(g); return g; };
const run = (scene, apply, { total = 1, verify = {}, ...opts } = {}) => verifyScene({ total, apply, verify: { dt: total / 20, ...verify } }, scene, { probes: 10, zfightTimes: 1, strict: true, ...opts });
const rules = r => (r.suspects || []).map(s => s.rule);

test('移動件掛在大容器底下：一開始沒碰、後來才穿進去要列出來；一開始就接觸的是安裝面', () => {
  const build = (start, strict = true) => { const scene = new THREE.Scene(), cell = group('cell', scene), cart = group('cart', cell); box('wall', [200, 200, 200], [500, 100, 0], cell); box('motor', [100, 100, 100], [0, 50, 0], cart); return run(scene, t => { cart.position.x = start + (390 - start) * t; }, { strict }); };
  const late = build(0); assert.deepEqual(rules(late), ['container']); assert.ok(late.suspects[0].worst < -30); assert.equal(late.ok, false, 'strict 站會擋'); assert.equal(build(0, false).ok, true, '舊站只警告');
  assert.equal(build(370).suspects, undefined);
});

test('長片裡只有 1 s 的伸出縮回：60 個等分點看不到，也要認成移動件', () => {
  const scene = new THREE.Scene(), a = group('a', scene), b = group('b', scene), rod = group('rod', a); box('rod', [100, 20, 20], [0, 50, 0], rod); box('post', [40, 200, 40], [150, 100, 0], b);
  const r = run(scene, t => { rod.position.x = t > 301 && t < 302 ? 100 : 0; }, { total: 600, probes: 60, verify: { dt: .5 } });
  assert.equal(r.moving, 1); assert.equal(r.dynamic.length, 1);
});

test('浮點誤差不算會動', () => {
  const scene = new THREE.Scene(), g = group('g', scene); box('b', [10, 10, 10], [0, 5, 0], g);
  assert.equal(run(scene, t => { g.position.x = .1 + t * 1e-9; }).moving, 0);
});

// 圓柱避開薄板三角形的對角線：壓在對角線上時，沿邊的取樣點本來就抓得到
test('圓柱穿過 4 mm 薄板；只貼著表面不算', () => {
  const build = y => { const scene = new THREE.Scene(), a = group('a', scene), b = group('b', scene); box('plate', [200, 4, 200], [0, 100, 0], a); mesh('ring', new THREE.CylinderGeometry(20, 20, 60, 24), [60, y, 5], b); return run(scene, () => { }); };
  assert.deepEqual(rules(build(100)), ['thin']); assert.equal(build(131).suspects, undefined);
});

test('8 mm 導板落在兩個取樣點之間：斜穿過去的線材也要抓到', () => {
  const scene = new THREE.Scene(), a = group('a', scene), b = group('b', scene); box('guide', [200, 200, 8], [0, 100, 0], a);
  const rod = mesh('rod', new THREE.CylinderGeometry(4, 4, 47, 8), [0, 100, 1.5], b); rod.rotation.x = Math.PI / 2;
  const r = run(scene, () => { }); assert.ok(r.static.length + (r.suspects?.length || 0) === 1);
});

test('同模組、兩個不同的模型實例互疊；模型裝在另一個模型上不算', () => {
  const build = nested => { const scene = new THREE.Scene(), m = group('valves', scene), A = group('A', m, { coreModel: 'valve' }), B = group('B', nested ? A : m, { coreModel: 'valve' }); box('body', [60, 60, 60], [0, 30, 0], A); box('body', [60, 60, 60], [26, 30, 0], B); return run(scene, () => { }); };
  assert.deepEqual(rules(build(false)), ['models']); assert.equal(build(true).suspects, undefined);
});

test('InstancedMesh 逐個實例比對；沒顯示的實例不比；太小或太多的只記數量', () => {
  const build = ({ count = 3, size = 100, n = 3 } = {}) => {
    const scene = new THREE.Scene(), a = group('a', scene), b = group('b', scene), im = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, size), mat(), n);
    for (let i = 0; i < n; i++) im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 300, 50, 0)); im.count = count; im.name = 'boxes'; a.add(im); box('post', [40, 200, 40], [600, 100, 0], b); return run(scene, () => { });
  };
  const r = build(); assert.deepEqual(rules(r), ['instanced']); assert.equal(r.instances, 3); assert.match(r.suspects[0].a + r.suspects[0].b, /boxes/);
  assert.equal(build({ count: 2 }).suspects, undefined); assert.equal(build({ size: 5 }).instancesSkipped, 3); assert.equal(build({ n: 500, count: 500 }).instancesSkipped, 500);
});

test('同一條拖鏈的鏈節和線芯是同一組件；別的線穿過鏈節照樣列出', () => {
  const build = own => {
    const scene = new THREE.Scene(), cell = group('cell', scene), other = group('other', scene), chain = group('chain', cell, { routingHardware: 'carrier' }), im = new THREE.InstancedMesh(new THREE.BoxGeometry(30, 30, 30), mat(), 3);
    for (let i = 0; i < 3; i++) im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 30, 50, 0)); chain.add(im); mesh('wire', new THREE.CylinderGeometry(4, 4, 200, 12), [30, 50, 0], own ? chain : other); return run(scene, () => { });
  };
  assert.equal(build(true).suspects, undefined); assert.ok(rules(build(false)).every(x => x === 'instanced') && rules(build(false)).length > 0);
});

test('以中心對稱伸縮的圓柱不是自轉件；貼地示意件不參與干涉', () => {
  const scene = new THREE.Scene(), a = group('a', scene), b = group('b', scene), rod = group('rod', a); mesh('rod', new THREE.CylinderGeometry(10, 10, 100, 16), [0, 0, 0], rod); box('post', [40, 40, 40], [0, 150, 0], b);
  const r = run(scene, t => { rod.scale.y = 1 + 2 * t; }); assert.equal(r.moving, 1); assert.equal(r.dynamic.length, 1);
  const s2 = new THREE.Scene(), g = group('ground', s2, { groundMark: true }), c = group('cart', s2); box('trench', [500, 8, 500], [0, 4, 0], g); box('wheel', [50, 50, 50], [0, 25, 0], c);
  assert.equal(run(s2, t => { c.position.x = 50 * t; }).ok, true);
});

test('同一個共用模型裡的關節互相交錯（手臂外殼）不列', () => {
  const scene = new THREE.Scene(), cell = group('cell', scene), arm = group('arm', cell, { coreModel: 'arm' }), fore = group('fore', arm); box('base', [100, 100, 100], [200, 50, 0], arm); box('link', [100, 60, 60], [0, 50, 0], fore);
  assert.equal(run(scene, t => { fore.position.x = 150 * t; }).suspects, undefined);
});

test('平行陣列：同編號的實例是同一台；開過去撞上另一台要列出', () => {
  const build = travel => {
    const scene = new THREE.Scene(), fleet = group('fleet', scene), mk = size => new THREE.InstancedMesh(new THREE.BoxGeometry(size, 60, 60), mat(), 2), body = mk(100), tire = mk(40), put = (i, x) => { body.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 50, 0)); tire.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x + 40, 50, 0)); };
    put(0, 0); put(1, 400); fleet.add(body, tire); return run(scene, t => put(1, 400 - travel * t));
  };
  assert.equal(build(100).suspects, undefined); assert.ok(rules(build(330)).includes('instanced'));
});
