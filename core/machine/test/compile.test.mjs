// 設計資料的編譯與排程：時間由行程與速度算、先後順序、換手、做不到的步驟要報錯
import '../../verify/dom-stub.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { chainPath, S_PEAK_V } from '../../robot/motion.js';
import { armAdapter, ARMS } from '../arms.js';
import { compileMachine, MachineError } from '../compile.js';
import { axisMove, lineMove, ptpMove } from '../motion.js';
import { createRegistry } from '../registry.js';
import { formatMachine, validateMachine } from '../schema.js';

const { LOCAL } = await import('../../examples/machine/project.js');
const TEXT = readFileSync(new URL('../../examples/machine/machine.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), load = () => JSON.parse(TEXT);
const step = (m, id) => m.steps.find(s => s.id === id), item = (m, id) => m.items.find(i => i.id === id);
const build = (edit = () => { }, o = {}) => { const m = load(); edit(m); const scene = new THREE.Scene(); return { ...compileMachine(m, { scene, local: LOCAL, ...o }), scene }; };
const row = (p, id) => p.steps.find(s => s.id === id), end = (p, id) => row(p, id).start + row(p, id).dur;
const throws = (edit, re, o) => assert.throws(() => build(edit, o), e => e instanceof MachineError && re.test(e.details.map(d => `${d.where} ${d.message}`).join('\n')));
const worldOf = (p, id, t) => { p.apply(t); p.scene.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(p.items.get(id).root.matrixWorld); };
const near = (a, b, tol, why) => assert.ok(Math.abs(a - b) <= tol, `${why || ''} ${a} ≠ ${b}`);

test('範例通過格式檢查，而且就是固定格式', () => {
  assert.deepEqual(validateMachine(load(), { metaOf: createRegistry(LOCAL).metaOf }).errors, []);
  assert.equal(formatMachine(load()), TEXT);
});

test('先後：同一個 actor 依序、after 與訊號等前面做完，其他同時進行', () => {
  const p = build();
  for (const [a, b] of [['c10', 'v10'], ['c20', 'r20'], ['v10', 'c20'], ['r20', 'g10'], ['g10', 'r30'], ['r30', 'c30'], ['v20', 'c30']]) assert.ok(row(p, b).start >= end(p, a) - 1e-9, `${b} 要等 ${a}`);
  near(row(p, 'r10').start, end(p, 'c10'), 1e-9); near(row(p, 'v10').start, end(p, 'c10'), 1e-9);      // 手臂和取像同時開始
  assert.deepEqual(row(p, 'c05').external, ['DI10']);
  near(p.total, Math.max(...p.steps.map(s => s.start + s.dur)), 1e-9);
});
test('配方只跑自己的步驟；不存在的配方要報錯', () => {
  const ok = build(), ng = build(undefined, { recipe: 'ng' });
  assert.equal(ok.recipe, 'ok'); assert.ok(row(ok, 'c30') && !row(ok, 'c40')); assert.ok(row(ng, 'c40') && !row(ng, 'r80')); assert.ok(ng.total < ok.total);
  throws(undefined, /沒有配方 xx/, { recipe: 'xx' });
});
test('時間由行程與速度算：速度減半，時間照公式變長', () => {
  near(row(build(), 'c10').dur, 400 / 300 + 300 / 1200, 1e-9);                                   // 梯形：d/v + v/a
  near(row(build(m => { step(m, 'c10').speed = 150; }), 'c10').dur, 400 / 150 + 150 / 1200, 1e-9);
  near(row(build(), 'g10').dur, S_PEAK_V * 30 / 150, 1e-9);                                      // S 曲線：1.875 d/v
  const fast = row(build(), 'r10').dur, slow = row(build(m => { step(m, 'r10').use = .35; }), 'r10').dur; assert.ok(slow > fast * 1.3, `${slow} / ${fast}`);
});
test('直線：工作點走直線、不超過指定速度', () => {
  const p = build(), s = row(p, 'r30'), at = t => { p.apply(t); p.scene.updateMatrixWorld(true); const g = p.items.get('GR1'), port = g.ports.get('tcp'); return new THREE.Vector3(...port.pos).applyMatrix4(port.on.matrixWorld); };
  const a = at(s.start), b = at(s.start + s.dur), line = new THREE.Line3(a, b), q = new THREE.Vector3(); let peak = 0, off = 0, prev = a;
  for (let i = 1; i <= 200; i++) { const x = at(s.start + s.dur * i / 200); peak = Math.max(peak, x.distanceTo(prev) / (s.dur / 200)); off = Math.max(off, x.distanceTo(line.closestPointToPoint(x, true, q))); prev = x; }
  assert.ok(peak <= 400 * 1.02 && peak > 380, `峰值 ${peak}`); assert.ok(off < .5, `偏離 ${off}`);
});
test('換手：工件跟著輸送帶、夾爪，最後停在出料台；換手瞬間不跳動', () => {
  const p = build(), belt = worldOf(p, 'W1', end(p, 'c20')); near(belt.x, 0, 1e-6); near(belt.y, 800, 1e-6);
  const g = end(p, 'g10'), r = end(p, 'g20'); for (const t of [g, r]) assert.ok(worldOf(p, 'W1', t - 1e-6).distanceTo(worldOf(p, 'W1', t + 1e-6)) < .01);
  near(worldOf(p, 'W1', end(p, 'r30')).y, 800 + 180 - 60, 1);                                    // 跟著夾爪提起：工作點在介面埠上方 180，夾持高度 60
  const put = worldOf(p, 'W1', p.total); near(put.x, 720, 1); near(put.y, 800, 1); near(put.z, -570, 1);
});
test('倒著拖和連續播放結果相同', () => {
  const p = build(), times = Array.from({ length: 15 }, (_, i) => p.total * i / 14), a = times.map(t => worldOf(p, 'W2', t).toArray()), b = [...times].reverse().map(t => worldOf(p, 'W2', t).toArray()).reverse();
  assert.deepEqual(a, b);
});

test('做不到的步驟會報錯，並指出是哪一步', () => {
  throws(m => { step(m, 'r10').to.above = 900; }, /r10 到不了目標/);
  throws(m => { step(m, 'r130').to.joints = { j2: 170 }; }, /r130 關節角超出可動範圍/);
  throws(m => { step(m, 'r130').to.joints = { j9: 0 }; }, /r130 .*沒有關節 j9/);
  throws(m => { step(m, 'g20').carry.by = 'TB1.b'; }, /g20 工件 1 離 TB1\.b 還有 \d+ mm/);
  throws(m => { item(m, 'W1').offset = [-400, 0, 0]; step(m, 'r10').to = { port: 'W1.grip', above: 120 }; delete step(m, 'c20').confirm; }, /r10 走到時目標已經移開 \d+/);     // 手臂走過去時輸送帶還在動
  throws(m => { Object.assign(step(m, 'g10'), { kind: 'action', name: 'close', to: undefined, speed: undefined }); }, /g10 .*沒有動作 close/);
  throws(m => { const s = step(m, 'r130'); delete s.use; s.speed = 5000; s.accel = 90000; }, /r130 .*超過最高速度/);
});
test('格式、埠與擴充程式的錯誤', () => {
  throws(m => { item(m, 'CV1').params.length = 99999; }, /CV1 參數 length/);
  throws(m => { step(m, 'c10').to.state = 'speed'; }, /c10 conveyor 沒有狀態 speed/);
  throws(m => { item(m, 'R1').attach.to = 'BASE.nope'; }, /R1 BASE 沒有介面埠 nope/);
  throws(m => { m.ext = './js/ext.js'; }, /沒有傳入 extend/);
  throws(undefined, /資料沒寫 ext/, { extend: () => ({}) });
});
test('strict: false 照樣編譯，問題列在 problems', () => {
  const p = build(m => { step(m, 'r10').to.above = 900; }, { strict: false }); assert.equal(p.problems[0].where, 'r10'); assert.equal(p.layoutChecks()[0].ok, false); assert.ok(p.total > 0);
});
test('擴充程式：可以加顯示物件，不能移動項目', () => {
  const ext = m => { m.ext = './js/ext.js'; }; let seen = 0;
  const p = build(ext, { extend: () => ({ apply: () => { seen++; }, layoutChecks: () => [{ name: '站內', ok: true }], tag: 1 }) }); p.apply(1); assert.ok(seen > 0); assert.equal(p.tag, 1); assert.equal(p.layoutChecks().at(-1).name, '站內');
  throws(ext, /BASE 位置被改掉/, { extend: q => ({ apply: () => { q.items.get('BASE').root.position.y = 5; } }) });
});

test('干涉檢查以項目為單位：掛在同一個母體底下的設備彼此重疊也抓得到', async () => {
  const { verifyScene } = await import('../../verify/scene.mjs');
  const crate = { create() { const root = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(200, 200, 200), new THREE.MeshStandardMaterial()); m.position.y = 100; root.add(m); return { root }; } };
  const run = x => { const p = build(m => { for (const [id, ox] of [['X', 0], ['Y', x]]) m.items.push({ id, type: 'make', ref: 'local:crate', attach: { to: 'BASE.top', port: 'mount' }, offset: [ox, 0, -300] }); }, { local: { ...LOCAL, crate } }); return verifyScene(p, p.scene).static.length; };
  assert.equal(run(60), 1); assert.equal(run(210), 0);
});

test('干涉檢查：會換手的工件撞到固定設備要報，載著它的設備不算', async () => {
  const { verifyScene } = await import('../../verify/scene.mjs');
  const crate = { create() { const root = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(60, 60, 60), new THREE.MeshStandardMaterial()); m.position.y = 30; root.add(m); return { root }; } };
  const hits = x => { const p = build(m => { m.items.push({ id: 'BOX', type: 'make', ref: 'local:crate', pos: x }); }, { local: { ...LOCAL, crate } }), r = verifyScene(p, p.scene, { probes: 30, zfightTimes: 1 }); return JSON.stringify(r.dynamic); };
  assert.match(hits([-600, 810, 0]), /BOX|工件/); assert.doesNotMatch(hits([-600, 3000, 0]), /BOX/);
});
test('既有設備與工件不列成本；裝在既有設備上的新設備照列', async () => {
  const { sceneInventory } = await import('../../verify/bom.mjs');
  const inv = edit => sceneInventory(build(edit).scene).map(x => x.path.split('/').at(-1) && x.model);
  const all = inv(), old = inv(m => { item(m, 'BASE').existing = true; }), arm = inv(m => { item(m, 'R1').existing = true; });
  assert.ok(all.includes('denso-vs068') && all.includes('parallel-gripper')); assert.deepEqual(old, all);
  assert.deepEqual(arm, all.filter(x => x !== 'denso-vs068'));                                     // 夾爪掛在既有手臂上，還是要買
});
test('走到時也看角度：旋轉台還在轉就走過去會報錯', () => {
  const table = { meta: { states: { angle: { value: 0, min: -180, max: 180 } } }, create() { const root = new THREE.Group(), top = new THREE.Group(); root.add(top); return { root, states: { angle: 0 }, set: s => { top.rotation.y = s.angle * Math.PI / 180; }, ports: [{ id: 'nest', kind: 'place', pos: [0, 800, 0], dir: [0, 1, 0], on: top }] }; } };
  const edit = after => m => {
    m.items.push({ id: 'RT', type: 'make', ref: 'local:table', pos: [250, 0, 60] }); m.steps = m.steps.filter(s => s.recipe !== 'x');
    m.steps.push({ id: 'z10', actor: 'RT', kind: 'axis', to: { state: 'angle', value: 40 }, speed: 10, after: ['r130'] }, { id: 'z20', actor: 'R1', kind: 'ptp', to: { port: 'RT.nest', above: 150 }, after: [after] });
  };
  const o = { local: { ...LOCAL, table } }; throws(edit('r130'), /z20 走到時目標已經轉開 [\d.]+°/, o); assert.equal(build(edit('z10'), o).problems.length, 0);
});

test('手臂轉接：四種手臂都能走回同一個位置，轉過的底座也一樣', () => {
  const models = Object.fromEntries(Object.keys(ARMS).map(id => [id, createRegistry()]));
  for (const [id, reg] of Object.entries(models)) for (const yaw of [0, 90]) {
    const { arm, root } = reg.create({ id: 'R', ref: id }), scene = new THREE.Scene(), base = new THREE.Group(); base.rotation.y = yaw * Math.PI / 180; base.position.set(100, 700, 50); scene.add(base); base.add(root);
    const marker = new THREE.Object3D(); marker.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...arm.dir)); marker.position.set(...arm.dir).multiplyScalar(100); arm.tool.add(marker);
    const goal = Object.fromEntries(arm.joints.map((n, i) => [n, arm.linear.has(n) ? (arm.limits[n][0] + arm.limits[n][1]) / 2 : arm.ready[n] + [25, 12, 10, 15, 8, 20][i]]));
    if (id === 'denso-hsr065') goal.j2 = 60;
    arm.set(goal); scene.updateMatrixWorld(true); const pos = marker.getWorldPosition(new THREE.Vector3()), quat = marker.getWorldQuaternion(new THREE.Quaternion());
    const r = arm.solve(marker, pos, quat, arm.ready); assert.ok(r.ok, `${id} ${yaw}°：${r.why}`); arm.set(r.q); scene.updateMatrixWorld(true);
    assert.ok(marker.getWorldPosition(new THREE.Vector3()).distanceTo(pos) < .5, id);
  }
});
test('時間函式：梯形與 S 曲線、同步軸超速、直線不超過每段的速度', () => {
  near(axisMove(0, 100, { speed: 50 }).T, 3.75, 1e-9); near(axisMove(0, 100, { speed: 50, accel: 100 }).T, 2.5, 1e-9); assert.equal(axisMove(5, 5, { speed: 1 }).T, 0);
  const arm = armAdapter('denso-hsr065', createRegistry().create({ id: 'R', ref: 'denso-hsr065' }).inst.arm), q = { ...arm.ready };
  assert.ok(ptpMove(arm, q, { ...q, d3: q.d3 + 1 }, {}).T > 0); assert.match(ptpMove(arm, q, { ...q, j1: 90, j2: 90 }, { speed: 9999, accel: 99999 }).error, /超過最高速度/);
  const path = chainPath([{ a: 0 }, { a: 1 }, { a: 100 }], { a: 100 }, { pace: .5 }); near(path.T, S_PEAK_V * (.5 + .99), 1e-9); near(path.at(1).a, 100, 1e-9);
  near(lineMove(arm, [q, { ...q, d3: q.d3 + 10 }], 10, { speed: 50 }).T, S_PEAK_V * 10 / 50, .001);
});
test('快換對接要對齊：歪著掛上去會報錯', () => {
  const plate = { create: () => ({ root: new THREE.Group(), ports: [{ id: 'qc', kind: 'tool', pos: [0, 0, 0], dir: [0, 0, -1] }] }) }, local = { ...LOCAL, plate };
  const edit = o => m => { m.items.push({ id: 'TL', type: 'make', ref: 'local:plate', attach: { to: 'R1.flange', port: 'qc' }, ...o }); step(m, 'r10').carry = { item: 'TL', by: 'R1.flange' }; };
  build(edit({}), { local });
  throws(edit({ rot: [0, 0, 90] }), /r10 TL 和 R1\.flange 沒有對齊：差 0\.0 mm、90\.0°/, { local }); throws(edit({ offset: [3, 0, 0] }), /差 3\.0 mm/, { local });
});
test('配方的 start：開始時換掉安裝位置與狀態，只影響那個配方', () => {
  const work = load().items.find(i => i.type === 'work'), edit = start => m => { m.recipes.find(r => r.id === 'ng').start = start; };
  const moved = [{ item: work.id, attach: work.attach, offset: [(work.offset?.[0] ?? 0) + 12, work.offset?.[1] ?? 0, work.offset?.[2] ?? 0], ...(work.rot ? { rot: work.rot } : {}) }];
  const at = (m, recipe) => worldOf(build(m, { recipe, strict: false }), work.id, 0);
  near(at(edit(moved), 'ng').distanceTo(at(undefined, 'ng')), 12, 1e-6); near(at(edit(moved), 'ok').distanceTo(at(undefined, 'ok')), 0, 1e-9);
  throws(edit([{ item: 'NOPE', state: { s: 1 } }]), /NOPE/); throws(edit([{ item: work.id }]), /attach 或 state/); throws(edit([...moved, ...moved]), /重複/);
  throws(edit([{ item: work.id, attach: { to: `${work.id}.mount`, port: 'mount' } }]), /循環/);
});

test('零件自己的程式出錯：說是哪個項目，不是只丟一句 JavaScript 錯誤', () => {
  const m = load(), local = { ...LOCAL, 'only-one': { create: (p, { id }) => ({ root: new THREE.Group(), w: ({ A: { w: 1 } })[id].w }) } };
  m.items.push({ id: 'B', type: 'make', ref: 'local:only-one', name: '第二台', pos: [0, 0, 0] });
  assert.throws(() => compileMachine(m, { scene: new THREE.Scene(), local }), e => e instanceof MachineError && e.details[0].where === 'B' && /local:only-one 建立不了.*共用模型/.test(e.details[0].message));
});
