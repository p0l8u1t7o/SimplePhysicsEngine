// 編輯器的訊息與位置計算、發布排除（平台升級 W32）
import '@core/verify/dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { pack, unpack, hostOrigin } from '@core/edit/protocol.js';
import { snapTo, movable, toParent, place, moveOps, boxesOf, meshesOf, boundOf, nearest, snapDelta, seat, newId } from '@core/edit/placement.js';
import { stripDevOnly } from '@core/tools/dev-only.mjs';

test('訊息：只收這套格式、七種訊息、有版本號', () => {
  assert.equal(unpack(pack('select', 3, { id: 'R1' })).id, 'R1');
  for (const bad of [null, 'x', {}, { ...pack('select', 3, { id: 'R1' }), tag: 'other' }, pack('delete', 3), pack('select', -1, { id: 'R1' }), pack('select', 1.5, { id: 'R1' }), pack('select', 1, { id: 3 }),
    pack('preview', 1, { id: 'R1', field: 'pos', value: [1, 2, NaN] }), pack('preview', 1, { id: 'R1', field: 'params', value: [1, 2, 3] }), pack('commit', 1, { ops: [] }), pack('commit', 1, { step: 'save' }), pack('report', 1, { state: 'x' })]) assert.equal(unpack(bad), null);
  assert.equal(unpack(pack('commit', 1, { step: 'undo' })).step, 'undo');
  for (const ok of [pack('time', 1, { t: 0 }), pack('time', 1, { play: true }), pack('time', 1, { t: 3.2, playing: false }), pack('view', 1, { view: 'iso' }), pack('load', 1, { theme: 'dark' })]) assert.ok(unpack(ok));
  for (const bad of [pack('time', 1), pack('time', 1, { t: -1 }), pack('time', 1, { t: NaN }), pack('time', 1, { play: 1 }), pack('view', 1, { view: 5 }), pack('load', 1, { theme: 'red' })]) assert.equal(unpack(bad), null);
});
test('來源：只接受同一個主機名稱', () => {
  assert.equal(hostOrigin('http://127.0.0.1:8780', '127.0.0.1'), 'http://127.0.0.1:8780');
  for (const u of ['http://evil.example', 'javascript:alert(1)', '', 'http://127.0.0.1.evil.example']) assert.equal(hostOrigin(u, '127.0.0.1'), null);
});

const box = (name, x, size = 100) => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshStandardMaterial()); m.position.y = size / 2; g.add(m); g.position.x = x; g.userData.machineItem = name; return g; };
const item = (id, root, def) => ({ id, name: id, root, def: { id, ...def }, ports: new Map([['top', { on: root }], ['moving', { on: root.children[0] }]]) });
test('可不可以拖：會換手的、裝在會動零件上的不行', () => {
  const A = item('A', box('A', 0), { pos: [0, 0, 0] }), B = item('B', box('B', 0), { attach: { to: 'A.top', port: 'mount' }, offset: [5, 0, 0] }), C = item('C', box('C', 0), { attach: { to: 'A.moving', port: 'mount' } });
  const project = { items: new Map([A, B, C].map(i => [i.id, i])) };
  assert.equal(movable(A, project).field, 'pos'); assert.equal(movable(B, project).field, 'offset'); assert.equal(movable(C, project).ok, false); assert.equal(movable({ ...A, holds: [] }, project).ok, false);
});
test('位移：母體轉 90 度時換成母體座標；吸附 10 mm；一次拖曳一筆，帶原值', () => {
  const base = new THREE.Group(), it = item('B', box('B', 20), { attach: { to: 'A.top', port: 'mount' }, offset: [20, 0, 0] }); base.rotation.y = Math.PI / 2; base.add(it.root); base.updateMatrixWorld(true);
  const d = toParent(it, new THREE.Vector3(0, 0, -103)); assert.ok(Math.abs(d.x - 103) < 1e-9); assert.equal(d.z, 0); assert.equal(d.y, 0);
  const value = snapTo([20 + d.x, 0, d.z], 10); assert.deepEqual(value, [120, 0, 0]);
  const home = it.root.position.clone(); place(it, home, [20, 0, 0], value); assert.equal(it.root.position.x, 120);
  assert.deepEqual(moveOps(it, 'offset', [20, 0, 0], value), [{ op: 'set', id: 'B', path: 'offset', value: [120, 0, 0], was: [20, 0, 0] }]);
  assert.deepEqual(moveOps(it, 'offset', [20, 0, 0], [20, 0, 0]), []);
});
test('外框間隙：回傳最近的設備，移動後跟著變', () => {
  const mk = (n, x) => { const r = box(n, x); r.updateMatrixWorld(true); return item(n, r, { pos: [x, 0, 0] }); }, others = [mk('N', 300), mk('F', -900)].map(o => { const boxes = boxesOf(meshesOf(o)); return { id: o.id, name: o.name, boxes, bound: boundOf(boxes) }; });
  const me = boxesOf(meshesOf(mk('M', 0)));
  assert.deepEqual(nearest(me, new THREE.Vector3(), others), { id: 'N', name: 'N', gap: 200 });
  assert.equal(nearest(me, new THREE.Vector3(180, 0, 0), others).gap, 20); assert.equal(nearest(me, new THREE.Vector3(250, 0, 0), others).gap, 0); assert.equal(nearest(me, new THREE.Vector3(-700, 0, 0), others).id, 'F');
});
test('發布：動態載入換成沒有；靜態載入直接擋下', () => {
  const src = "const e = qp.has('edit') ? (await import('@core/edit/editor.js'))?.createEditor({ qp }) : null;";
  assert.equal(stripDevOnly(src), "const e = qp.has('edit') ? (await Promise.resolve(null))?.createEditor({ qp }) : null;");
  assert.throws(() => stripDevOnly("import { createEditor } from '@core/edit/editor.js';", 'main.js'), /main\.js/);
  assert.equal(stripDevOnly("import x from '@core/ui/stage.js'"), "import x from '@core/ui/stage.js'");
});
test('吸附：輸送出入口優先，其次對齊線，都沒有就不動', () => {
  const P = (id, kind, x) => ({ id, kind, pos: new THREE.Vector3(x, 800, 0), dir: new THREE.Vector3(0, 1, 0) }), bound = (a, b, z = 200) => new THREE.Box3(new THREE.Vector3(a, 0, -z), new THREE.Vector3(b, 800, z));
  const me = { ports: [P('in', 'flow-in', -500), P('out', 'flow-out', 500)], bound: bound(-500, 500) }, others = [{ name: 'CV1', bound: bound(-2000, -1000, 150), ports: [P('in', 'flow-in', -2000), P('out', 'flow-out', -1000)] }];
  const s = snapDelta(new THREE.Vector3(-470, 0, 40), me, others, 100); assert.equal(s.kind, 'port'); assert.equal(s.x, -500); assert.equal(s.z, 0);
  const l = snapDelta(new THREE.Vector3(900, 0, 20), me, others, 100); assert.equal(l.kind, 'line'); assert.equal(l.x, undefined); assert.equal(l.z, 0); assert.deepEqual(l.lines, [{ axis: 'z', at: 0 }]);
  assert.equal(snapDelta(new THREE.Vector3(900, 0, 400), me, others, 100).kind, undefined);
});
test('新設備：工具裝到法蘭、其他裝到台面或放在地上；id 不重複', () => {
  const root = new THREE.Group(); root.position.set(100, 0, 0); root.updateMatrixWorld(true);
  const port = (id, kind, pos, dir, on = root) => [id, { id, kind, pos, dir, on }];
  const table = { id: 'T', root, ports: new Map([port('mount', 'mount', [0, 0, 0], [0, -1, 0]), port('top', 'mount', [0, 800, 0], [0, 1, 0])]) }, arm = { id: 'R1', root, arm: {}, ports: new Map([port('flange', 'tool', [0, 0, 0], [0, 0, 1])]) };
  const made = { ports: new Map([port('mount', 'mount', [0, 0, 0], [0, -1, 0])]) }, grip = { ports: new Map([port('mount', 'mount', [0, 0, 0], [0, 0, -1]), port('tcp', 'tcp', [0, 0, 100], [0, 0, 1])]) };
  const top = { it: table, point: new THREE.Vector3(153, 800, 27), normal: new THREE.Vector3(0, 1, 0) }, ground = new THREE.Vector3(153, 0, 27);
  assert.deepEqual(seat(made, top, ground), { attach: { to: 'T.top', port: 'mount' }, offset: [50, 0, 30] });
  assert.deepEqual(seat(made, { ...top, normal: new THREE.Vector3(1, 0, 0) }, ground), { pos: [150, 0, 30] });
  assert.deepEqual(seat(grip, { ...top, it: arm }, ground), { attach: { to: 'R1.flange', port: 'mount' } });
  assert.deepEqual(seat(grip, top, ground), { pos: [150, 0, 30] }); assert.equal(seat(made, null, null), null);
  assert.equal(newId('belt-conveyor', new Set(['BC1', 'BC2'])), 'BC3'); assert.match(newId('200-x', new Set()), /^[A-Z][A-Z0-9]*$/);
});
test('輸送類模型：對接後兩段機身中間有縫，不重疊', async () => {
  const { createRegistry } = await import('@core/machine/registry.js'), R = createRegistry();
  for (const ref of ['conveyor', 'belt-conveyor', 'edge-belt-conveyor', 'v-roller-conveyor']) {
    const it = R.create({ id: 'A', type: 'model', ref }); it.root.updateMatrixWorld(true); const b = boundOf(boxesOf(meshesOf({ ...it, def: {} }))), x = id => it.ports.get(id).pos[0];
    assert.ok(x('out') - b.max.x >= 0 && x('out') - b.max.x < 10, `${ref} 出口 ${x('out')}、機身 ${b.max.x}`); assert.ok(b.min.x - x('in') >= 0 && b.min.x - x('in') < 10, `${ref} 入口`);
  }
});
