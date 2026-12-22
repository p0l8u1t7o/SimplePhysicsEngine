// 設計資料 → AutoSequence 骨架（core/machine/handover.js）。旁邊有 AutoSequence 時（或設 SPE_AUTOMATION_SCHEMA）用它的 schema 驗證，沒有就略過那幾項
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autosequenceSkeleton, mergeSkeleton, timeoutFor } from '../handover.js';
import { electricalPlan } from '../electrical.js';
import { validateMachine } from '../schema.js';
import { checkSkeleton } from '../../tools/autosequence.mjs';
import { loadSchemaIfPresent } from '../../tools/twin-schema.mjs';
import { electricalMachine } from './electrical-fixture.mjs';

const has = await loadSchemaIfPresent().catch(() => null), skip = !has && '找不到 AutoSequence 的 schema';
const arms = { R1: { vendor: 'DENSO', model: 'VS-068', joints: ['j1', 'j2'], limits: { j1: [-170, 170], j2: [-100, 135] }, speed: { j1: 400, j2: 340 } } };
function demo() {
  const m = electricalMachine();
  m.items.push({ id: 'GR', type: 'make', ref: 'local:grip', name: '夾爪', bom: '夾爪', attach: { to: 'R1.tool', port: 'qc' }, state: { open: 0 }, drives: { open: 'gripper' } }, { id: 'TB', type: 'make', ref: 'local:table', name: '分度台', bom: '分度台', pos: [0, 0, 0], state: { th: 0 }, drives: { th: 'rotary-servo' } });
  m.stations = [{ id: 'pick', name: '取料' }]; m.recipes = [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }];
  m.steps.push({ id: 'S3', actor: 'GR', kind: 'axis', to: { state: 'open', value: 1 }, speed: 5, after: ['S1'], station: 'pick' }, { id: 'S4', actor: 'TB', kind: 'axis', to: { state: 'th', value: 90 }, speed: 200, accel: 800, confirm: ['DI01'], recipe: 'b' });
  m.io.push({ id: 'DO01', dir: 'DO', function: '夾爪打開', device: 'PLC1', drives: { of: 'GR.open', action: 'open' } }, { id: 'DI01', dir: 'DI', function: '夾爪已開', device: 'PLC1', item: 'GR', sensor: { type: 'reed', of: 'GR.open', at: 'opened' } });
  return m;
}
const T = new Map([['S1', { start: 0, dur: 2 }], ['S2', { start: 2, dur: 1 }], ['S3', { start: 2, dur: .3 }]]), make = (m = demo()) => autosequenceSkeleton(m, { name: 'Demo', arms, schedule: { a: T } });

const full = has ? await checkSkeleton(make()) : {};

test('內容：設備、點位、軸、致動器、感測器、手臂都由設計資料來', () => {
  assert.deepEqual(validateMachine(demo()).errors, []);
  const { fragment: F, design: D, skipped } = make(); assert.deepEqual(skipped, []);
  assert.deepEqual(F.devices.map(d => d.id), ['dev-PLC1', 'dev-RC1', 'dev-PS1', 'dev-IPC1', 'dev-LC1', 'dev-CAM1'], '開關與光源本體不輸出');
  assert.equal(F.devices.find(d => d.id === 'dev-CAM1').attachedTo, 'dev-IPC1'); assert.deepEqual(F.devices.find(d => d.id === 'dev-RC1').capabilities, ['robot', 'digital_io']);
  assert.deepEqual(F.axes.map(a => [a.id, a.kind, a.posUnit]), [['ax-AX-x', 'linear', 'mm'], ['ax-TB-th', 'rotary', 'deg']]);
  assert.deepEqual(F.actuators.map(a => [a.id, a.type]), [['act-GR-open', 'gripper']]); assert.deepEqual(F.robots[0].tools.map(t => t.name), ['GR']);
  assert.deepEqual(F.sensors.find(s => s.id === 'sen-DI01'), { id: 'sen-DI01', type: 'reed', io: 'io-DI01', actuator: 'act-GR-open', at: 'opened' });
  assert.deepEqual(D.axes[0].travel, [-20, 300]); assert.equal(D.robots[0].joints[0].vMax, 400); assert.deepEqual(D.actuators, [{ id: 'act-GR-open', travelTime: { close: .3, open: .3 } }]);
  assert.ok(F.provenance.assumptions.some(a => a.entity === 'ax-AX-x' && a.fields[0] === 'device'), '沒有軸控制器時要註明是假設');
});
test('點位和電路圖、I/O 表是同一份：信號、端子、線號、用途', () => {
  const m = demo(), pick = o => [o.signalCode ?? o.signal, o.terminal, o.wire, o.function['zh-Hant'] ?? o.function]; assert.deepEqual(make(m).fragment.io.map(pick), electricalPlan(m).electrical.io.map(pick));
});
test('動作順序：先後、確認訊號、時間與逾時；配方各自列出', () => {
  const [a, b] = make().sequence.recipes; assert.deepEqual(a.steps.map(s => s.id), ['S1', 'S2', 'S3']); assert.deepEqual(b.steps.map(s => s.id), ['S1', 'S2', 'S3', 'S4']);
  assert.deepEqual(a.steps[1].after, ['S1']); assert.deepEqual([a.steps[0].duration, a.steps[0].timeout, a.steps[2].timeout], [2, 4, 1.5]); assert.equal(a.steps[2].unconfirmed, true);
  assert.deepEqual(b.steps[3].confirm, ['io-DI01']); assert.equal(b.steps[3].timeout, undefined, '沒有時間就不編逾時'); assert.equal(timeoutFor(.1), 1.5);
});
test('不輸出 AutoSequence 擁有的欄位', () => { const t = JSON.stringify(make().fragment); for (const k of ['scene', 'tagName', 'address', 'connection', 'tasks', 'travel', 'vMax', 'aMax', 'index', 'range', 'stroke', 'travelTime', 'tcpOffset', 'productionGroup', 'driverHint', 'title":{"zh-Hant":"設備']) assert.ok(!t.includes(`"${k}`), k); });
test('AutoSequence 的 schema：欄位擁有者與完整驗證', { skip }, async () => { const c = await checkSkeleton(make()); assert.deepEqual([c.checked, c.owner, c.errors], [true, [], []]); });
test('AutoSequence 的引用規則：點位重複、指到不存在的設備都會擋下（需要 Python 的 jsonschema）', { skip: skip || (!full.rules && 'Python 沒有 jsonschema') }, async () => {
  const bad = async f => { const s = structuredClone(make()); f(s.fragment); return (await checkSkeleton(s)).errors.join('\n'); };
  assert.match(await bad(F => { F.io[1].id = F.io[0].id; }), /MD-R01/); assert.match(await bad(F => { F.io[0].device = 'dev-NONE'; }), /MD-R06/); assert.match(await bad(F => { F.robots[0].device = 'dev-PLC1'; }), /MD-R11/);
});
test('AutoSequence 的 schema：多寫了對方的欄位、格式不對都會擋下', { skip }, async () => {
  const bad = async f => { const s = structuredClone(make()); f(s.fragment); return checkSkeleton(s); };
  assert.match((await bad(F => { F.io[0].address = 'R000'; })).owner.join(), /io\[io-DO00\]\.address（AutoSequence/); assert.match((await bad(F => { F.robots[0].tasks = [{ name: 'A' }]; })).owner.join(), /robots\[rb-R1\]\.tasks/);
  assert.match((await bad(F => { F.machine.title = { en: 'x' }; })).owner.join(), /machine\.title/); assert.match((await bad(F => { F.axes[0].travel = [0, 1]; })).owner.join(), /axes\[ax-AX-x\]\.travel/);
  assert.ok((await bad(F => { F.io[0].dir = 'XX'; })).errors.length);
  assert.ok(mergeSkeleton(make()).axes.every((a, i) => a.index === i));
});
