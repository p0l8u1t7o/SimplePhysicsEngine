// 設計資料 → 電控與成本表（core/machine/electrical.js）：node --import ./core/tools/register.mjs --test core/machine/test/electrical.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateMachine } from '../schema.js';
import { axesOf, bomOf, compareBom, checkElectrical, electricalPlan } from '../electrical.js';
import { electricalMachine as M, electricalBom as BOM } from './electrical-fixture.mjs';

const edit = f => { const m = M(); f(m); return m; }, msgs = m => checkElectrical(m).map(x => `${x.id} ${x.message}`).join('\n');

test('資料合格、沒有漏接；軸的行程與速度取自動作步驟', () => {
  const v = validateMachine(M()); assert.ok(v.ok, JSON.stringify(v.errors)); assert.deepEqual(checkElectrical(M()), []);
  assert.deepEqual(axesOf(M()), [{ id: 'AX.x', item: 'AX', state: 'x', drive: 'servo', existing: false, min: -20, max: 300, speed: 400, accel: null }]);
});
test('沒寫狀態名稱與起點：由唯一的 drives 決定；起點不明時不當成 0，要提醒', () => {
  const m = M(), ax = m.items.find(i => i.id === 'AX'); delete ax.state; m.steps = m.steps.filter(s => s.id !== 'S2'); for (const s of m.steps) if (s.actor === 'AX') delete s.to.state;
  const [a] = axesOf(m); assert.equal(a.id, 'AX.x'); assert.equal(a.drive, 'servo'); assert.equal(a.min, 300); assert.equal(a.max, 300); assert.match(msgs(m), /AX x 沒有寫起點/);
});
test('漏接都會指出來', () => {
  for (const [drop, re] of [['W4', /CAM1 相機沒有接影像線/], ['W6', /LT1 光源沒有接控制器/], ['W3', /LC1 光源控制器沒有電源/], ['W5', /LC1 光源控制器沒有觸發來源/], ['W2', /IPC1 .*沒有電源/]]) assert.match(msgs(edit(m => { m.links = m.links.filter(l => l.id !== drop); })), re, drop);
  assert.match(msgs(edit(m => { m.io = m.io.filter(o => o.id !== 'DO00'); })), /CAM1 相機沒有觸發來源/);
  assert.match(msgs(edit(m => { m.devices = m.devices.filter(d => d.id !== 'RC1'); m.io = []; })), /R1 .*沒有對應的控制器/);
  assert.match(msgs(edit(m => { delete m.items[2].drives; })), /AX x 沒有寫由什麼推動/);
  assert.match(msgs(edit(m => { delete m.io[1].device; })), /DI00 .*哪一台控制器/);
  assert.match(msgs(edit(m => { delete m.devices[3].part; })), /PS1 .*沒有元件編號/);
  assert.match(msgs(edit(m => { m.io.push({ ...m.io[1], id: 'DI01' }); })), /DI01 用途和 DI00 相同/);
});
test('接線、I/O 指到不存在的裝置時資料不合格', () => {
  for (const f of [m => { m.links[0].to = 'NONE'; }, m => { m.io[0].device = 'NONE'; }]) { const v = validateMachine(edit(f)); assert.equal(v.ok, false); assert.equal(v.errors.length, 1); assert.match(v.errors[0].message, /NONE/); }
});
test('成本表：既有與工件不列、同一元件合併、裝置對應場景項目時不重複算', () => {
  const { rows, missing } = bomOf(M()); assert.deepEqual(missing, []);
  assert.deepEqual(rows.map(r => [r.key, r.qty]).sort(), BOM().filter(l => !l.labor).map(l => [l.code || l.name, l.qty]).sort());
  assert.deepEqual(compareBom(rows, BOM()), []);
  assert.equal(rows.find(r => r.key === 'P-00005').scene, true); assert.equal(rows.find(r => r.key === 'P-00007').scene, false);
});
test('成本表不一致：少列、數量不同、多出來；單位是「式」的不比數量', () => {
  const { rows } = bomOf(edit(m => { m.links.push({ id: 'W7', from: 'IPC1', to: 'PLC1', kind: 'network', signals: '結果', cable: { part: 'P-00010', name: 'USB3 線' } }); m.items.push({ ...m.items[3], id: 'BR2' }); }));
  const L = BOM().filter(l => l.code !== 'P-00009').concat([{ line: '2-1', code: 'P-00099', name: '沒用到的', qty: 2, unit: '個' }]), d = compareBom(rows, L);
  assert.deepEqual(d.map(x => [x.kind, x.key]), [['missing', 'P-00009'], ['qty', 'P-00010'], ['extra', 'P-00099']]);
  assert.deepEqual([d[1].want, d[1].have], [2, 1]);
});
test('電路圖資料只有設計裡的裝置與接線，不補慣例元件', () => {
  const p = electricalPlan(M()), E = p.electrical;
  assert.deepEqual(E.design.devices.map(d => d.id), M().devices.map(d => d.id)); assert.deepEqual(E.design.links.map(l => l.id), M().links.map(l => l.id));
  assert.deepEqual(E.io.map(o => [o.signal, o.device, o.to]), [['DO00', 'RC1', 'CAM1'], ['DI00', 'PLC1', '']]);
  assert.deepEqual(E.axes.map(a => a.id), ['AX-X']); assert.equal(E.design.axes[0].range, '-20～300');
  assert.deepEqual(electricalPlan(edit(m => { m.items[2].existing = true; })).electrical.axes, []);
});
test('沒有電控資料的站不受影響', () => { const m = JSON.parse(readFileSync(new URL('example.json', import.meta.url), 'utf8')); delete m.devices; assert.deepEqual(checkElectrical(m), []); });
