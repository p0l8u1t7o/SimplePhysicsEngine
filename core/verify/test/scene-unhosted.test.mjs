// 移動件直接掛在場景底下（1.47.0）：場景不是「裝著它的設備」，不能因此對所有固定件放行。
// 起因：手臂底座直接 scene.add，地軌馬達穿進升降塔封板 27 mm，檢查卻是 0 筆
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { verifyScene } from '../scene.mjs';

const box = (name, size, x) => { const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial()); m.position.set(x, size / 2, 0); m.name = name; return m; };
// 牆在 x = 500（邊長 200）；滑座邊長 100，從 x = 0 走到 x = 390（右緣 440，穿進牆 40 mm）
function world(where, reach = 390) {
  const scene = new THREE.Scene(), wall = new THREE.Group(), cart = new THREE.Group(); wall.name = 'wall'; cart.name = 'cart';
  wall.add(box('panel', 200, 500)); scene.add(wall); cart.add(box('motor', 100, 0));
  if (where === 'scene') scene.add(cart);
  else if (where === 'group') { const cell = new THREE.Group(); cell.name = 'rail'; cell.add(cart); scene.add(cell); }
  else wall.add(cart);                                                   // 裝在同一台設備上
  return { scene, project: { total: 1, apply: t => { cart.position.x = reach * t; }, verify: { dt: .05 } }, cart };
}
const run = (where, opts = {}, edit = () => { }) => { const w = world(where); edit(w); return verifyScene(w.project, w.scene, { probes: 10, zfightTimes: 1, ...opts }); };

test('直接掛在場景底下的移動件撞到固定件：舊站列在 unhosted（只警告），新站（strict）算干涉', () => {
  const old = run('scene'); assert.equal(old.ok, true); assert.equal(old.dynamic.length, 0); assert.equal(old.unhosted.length, 1);
  assert.match(old.unhosted[0].a + old.unhosted[0].b, /motor/); assert.match(old.unhosted[0].a + old.unhosted[0].b, /panel/); assert.ok(old.unhosted[0].worst < -30);
  const strict = run('scene', { strict: true }); assert.equal(strict.ok, false); assert.equal(strict.dynamic.length, 1); assert.equal(strict.unhosted, undefined);
});

test('放進自己的群組：和是否 strict 無關，都算干涉', () => {
  for (const strict of [false, true]) { const r = run('group', { strict }); assert.equal(r.ok, false); assert.equal(r.dynamic.length, 1); assert.equal(r.unhosted, undefined); }
});

test('裝在同一台設備上的滑座不算干涉；原本沒碰、後來才穿進去的改列 suspects（1.50.0 起 strict 站會擋）；沒有撞到就沒有 unhosted 欄位', () => {
  const same = run('machine'); assert.equal(same.ok, true); assert.equal(same.dynamic.length, 0); assert.equal(same.suspects.length, 1);
  assert.equal(run('machine', { strict: true }).ok, false);
  const w = world('scene', 200), clear = verifyScene(w.project, w.scene, { probes: 10, zfightTimes: 1, strict: true }); assert.equal(clear.ok, true); assert.ok(!('unhosted' in clear));
});

test('轉盤直接掛在場景底下：盤面只自轉、算固定件，碰到機台也要分流（舊站警告、新站擋）', () => {
  const build = () => {
    const scene = new THREE.Scene(), base = new THREE.Group(), table = new THREE.Group(); base.name = 'base'; table.name = 'table';
    const frame = new THREE.Mesh(new THREE.BoxGeometry(400, 200, 400), new THREE.MeshBasicMaterial()); frame.position.y = 100; base.add(frame);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(150, 150, 30, 32), new THREE.MeshBasicMaterial()); disc.position.y = 210;      // 盤底 y 195，嵌進機台 5 mm
    const jig = new THREE.Mesh(new THREE.BoxGeometry(60, 40, 40), new THREE.MeshBasicMaterial()); jig.position.set(80, 250, 0);             // 偏心的治具：整組才算會動
    table.add(disc, jig); scene.add(base, table); return { scene, project: { total: 1, apply: t => { table.rotation.y = 3 * t; }, verify: { dt: .05 } } };
  };
  const go = strict => { const w = build(); return verifyScene(w.project, w.scene, { probes: 10, zfightTimes: 1, strict }); };
  const old = go(false), now = go(true);
  assert.equal(old.ok, true); assert.equal(old.static.length, 0); assert.equal(old.unhosted.length, 1); assert.equal(old.unhosted[0].worst, -5);
  assert.equal(now.ok, false); assert.equal(now.static.length, 1); assert.equal(now.unhosted, undefined);
});

test('伸縮件和另一個移動件都直接掛在場景底下、互相穿過：舊站警告、新站擋', () => {
  const go = strict => {
    const scene = new THREE.Scene(), rod = new THREE.Group(), cart = new THREE.Group(); rod.name = 'rod'; cart.name = 'cart';
    const bar = new THREE.Mesh(new THREE.BoxGeometry(40, 100, 40), new THREE.MeshBasicMaterial()); bar.position.y = 50; rod.add(bar);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(200, 40, 200), new THREE.MeshBasicMaterial()); deck.position.y = 200; cart.add(deck);
    scene.add(rod, cart);
    return verifyScene({ total: 1, apply: t => { rod.scale.y = 1 + 2 * t; cart.position.x = 30 * t; }, verify: { dt: .05 } }, scene, { probes: 10, zfightTimes: 1, strict });
  };
  const old = go(false), now = go(true);
  assert.equal(old.ok, true); assert.equal(old.dynamic.length, 0); assert.equal(old.unhosted.length, 1);
  assert.equal(now.ok, false); assert.equal(now.dynamic.length, 1);
});

test('站寫了窄的 allow 就不列；兩個都直接掛在場景底下的移動件互撞，本來就算干涉', () => {
  const allow = run('scene', { strict: true }, w => { w.project.verify.allow = [{ why: '示範', test: (a, b) => a.name === 'motor' && b.name === 'panel' || a.name === 'panel' && b.name === 'motor' }]; });
  assert.equal(allow.ok, true);
  const both = run('scene', {}, w => { const g = new THREE.Group(); g.name = 'other'; g.add(box('box', 100, -200)); w.scene.add(g); const go = w.project.apply; w.project.apply = t => { go(t); g.position.x = 550 * t; }; });
  assert.ok(both.dynamic.some(d => /motor/.test(d.a + d.b) && /box/.test(d.a + d.b)), JSON.stringify(both.dynamic));
});
