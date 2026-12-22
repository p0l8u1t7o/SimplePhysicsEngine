// 改設計的影響與方案比較（lib/scenario.mjs，平台升級 W35）：用範本建的小站與試點 MotorBodyAOI-1st 的設計資料；不碰真的成本表
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO, git } from '../lib/util.mjs';
import { applyPatch, diffMachine } from '../../core/machine/patch.js';
import { getMachine, patchMachine, stepMachine, recordCheck, machineHash } from '../lib/machine.mjs';
import { runEval, evaluate, impact, saveScenario, deleteScenario, applyScenario, compareScenarios, costOf, MAX_SCENARIOS } from '../lib/scenario.mjs';

const core = join(REPO, 'core'), root = mkdtempSync(join(tmpdir(), 'vs3d-scenario-')); after(() => rmSync(root, { recursive: true, force: true }));
// 一台滑台、一條輸送帶，兩個動作；滑台走 500 mm
const base = () => ({ format: 1, id: 'demo', rev: 1, title: '示範', items: [
  { id: 'AX', type: 'model', ref: 'linear-axis', name: '滑台', pos: [0, 0, 0], params: { length: 800 }, bom: '滑台組' },
  { id: 'CV', type: 'model', ref: 'conveyor', name: '輸送帶', pos: [0, 0, 1200], params: { length: 1000 }, part: 'P-00001' }],
  steps: [{ id: 's1', actor: 'AX', kind: 'axis', to: { state: 'pos', value: 500 }, speed: 500, accel: 2000 }, { id: 's2', actor: 'AX', kind: 'process', dur: 1, basis: '測試', after: ['s1'] }] });
let n = 0;
function station(m = base()) {
  const dir = join(root, `st${++n}`); mkdirSync(dir); cpSync(join(core, 'template-machine', 'web'), join(dir, 'web'), { recursive: true }); writeFileSync(join(dir, 'web', 'machine.json'), JSON.stringify(m)); writeFileSync(join(dir, '.gitignore'), '.studio/\n');
  git(dir, ['init', '-q']); git(dir, ['add', '-A']); git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base']); return { id: 'Demo', dir, studio: join(dir, '.studio') };
}
const lines = [{ line: '1', name: '滑台組', qty: 1, unit: '組', unit_twd: 30000 }, { line: '2', code: 'P-00001', name: '輸送帶', qty: 2, unit: '台', unit_twd: 20000 }], o = { core, lines };
const set = (J, id, path, value) => patchMachine(J, { base: getMachine(J).rev, note: 't', ops: [{ op: 'set', id, path, value }] });

test('改一個參數：節拍、BOM 差異、電控與空間檢核一起更新；和上次儲存的版本並列，改回來就沒有差異', async () => {
  const J = station(), a = await impact(J, o); assert.equal(a.now.error, undefined, JSON.stringify(a.now)); assert.equal(a.base, null); assert.deepEqual(a.changes, []);
  assert.deepEqual(a.now.bom.diffs.map(d => d.kind), ['qty']); assert.deepEqual(a.now.bom.cost, { total: 50000, unpriced: [] });
  set(J, 'AX', 'params.length', 1000); patchMachine(J, { base: 2, note: 't', ops: [{ op: 'set', id: 's1', path: 'to.value', value: 750 }, { op: 'remove', id: 'CV' }] });
  const t0 = Date.now(), b = await impact(J, o), ms = Date.now() - t0; assert.ok(ms < 3000, `要在 3 秒內（${ms} ms）`);
  assert.ok(b.now.recipes[0].total > b.base.recipes[0].total + .3); assert.deepEqual(b.now.bom.cost.total, 30000); assert.equal(b.base.bom.cost.total, 50000);
  assert.deepEqual(b.changes.map(c => c.kind), ['remove', 'set', 'set']); assert.match(b.changes[1].text, /^滑台（AX）：.+ 800 → 1000 mm$/); assert.match(b.changes[0].text, /刪除設備 輸送帶/);
  stepMachine(J, 'undo', { base: 3 }); stepMachine(J, 'undo', { base: 4 }); const c = await impact(J, o); assert.equal(c.base, null); assert.equal(c.rev, 5);
});
test('試算和正式編譯同一個結果：試點兩個配方的節拍；給不合格式的內容回報錯誤，不會丟錯', async () => {
  const dir = join(REPO, 'project-site', 'MotorBodyAOI-1st'), text = readFileSync(join(dir, 'web', 'machine.json'), 'utf8'), m = JSON.parse(text), r = await runEval(core, dir, m);
  assert.deepEqual(r.recipes.map(x => [x.id, x.ct, x.problems.length, x.layout.length]), [['body', 13.315, 0, 0], ['cover', 6.809, 0, 0]]); assert.equal(readFileSync(join(dir, 'web', 'machine.json'), 'utf8'), text);
  const far = structuredClone(m); far.items.find(i => i.id === 'R1').offset = [-1100, 0, 500]; const f = await runEval(core, dir, far); assert.ok(f.recipes[0].problems.length > 0, '手臂搬走後要回報搆不到');
  const bad = structuredClone(m); bad.items[0].cost = 1; const e = await evaluate({ dir }, bad, o); assert.match(e.error, /不合格式/); assert.match(e.problems[0].message, /cost/);
});
test('方案：存兩個、並排比、套用、復原；套用的內容和存的一樣', async () => {
  const J = station(); saveScenario(J, { name: '短行程' }); set(J, 'AX', 'params.length', 900); set(J, 's1', 'speed', 1000); const B = getMachine(J).machine; saveScenario(J, { name: '長行程、快', note: ' a\n b ' });
  const r = await compareScenarios(J, o); assert.deepEqual(r.columns.map(c => [c.name, c.changes.length]), [['目前的設計', 0], ['短行程', 2], ['長行程、快', 0]]); assert.equal(r.columns[2].note, 'a b');
  assert.ok(r.columns[1].result.recipes[0].total > r.columns[2].result.recipes[0].total); assert.ok(r.columns.every(c => c.checked === null));
  const dry = applyScenario(J, 'S1', { dry: true }); assert.equal(dry.changes.length, 2); assert.equal(getMachine(J).rev, 3);
  assert.throws(() => applyScenario(J, 'S1', { base: 2 }), e => e.status === 409); assert.throws(() => applyScenario(J, 'S9', { base: 3 }), e => e.status === 404);
  applyScenario(J, 'S1', { base: 3 }); assert.deepEqual({ ...getMachine(J).machine, rev: 1 }, base()); assert.equal(getMachine(J).undo.note, '套用方案「短行程」');
  recordCheck(J, machineHash(J), { ok: true, quick: true, failures: [] }); const c = await compareScenarios(J, o); assert.deepEqual(c.columns.map(x => !!x.checked), [true, true, false], '內容相同就算檢查過，沒檢查過的不能顯示通過');
  stepMachine(J, 'undo', { base: 4 }); assert.deepEqual({ ...getMachine(J).machine, rev: 3 }, B); assert.equal(applyScenario(J, 'S2', { base: 5 }).same, true);
  assert.equal(saveScenario(J, { name: '短行程' }).updated, true); deleteScenario(J, 'S1'); assert.throws(() => deleteScenario(J, 'S1'), /沒有方案/); assert.throws(() => saveScenario(J, { name: ' ' }), /名稱/);
  for (let i = 1; i < MAX_SCENARIOS; i++) saveScenario(J, { name: `n${i}` }); assert.throws(() => saveScenario(J, { name: 'over' }), /最多/);
});
test('代理執行中不能套用；方案名稱不留客戶名稱', () => {
  const J = station(); saveScenario(J, { name: '某某客戶案', names: ['某某客戶'] }); assert.doesNotMatch(readFileSync(join(J.studio, 'machine', 'scenarios.json'), 'utf8'), /某某客戶/);
  set(J, 'AX', 'params.length', 700); assert.throws(() => applyScenario(J, 'S1', { base: 2, busy: true }), e => e.status === 423); assert.equal(getMachine(J).rev, 2);
});
test('沒有單價的不當成 0 元；「式」整筆計價；成本表沒有的用元件庫的單價', () => {
  const rows = [{ key: 'a', part: null, name: 'a', qty: 3 }, { key: 'P-00002', part: 'P-00002', name: 'b', qty: 2 }, { key: 'c', part: null, name: 'c', qty: 1 }];
  assert.deepEqual(costOf(rows, [{ name: 'a', qty: 1, unit: '式', unit_twd: 500 }], c => c === 'P-00002' ? 70 : null), { total: 640, unpriced: ['c'] });
});
test('差異轉成修改紀錄：亂數改過的內容套用後完全相同（含搬順序、刪欄位、互相引用）', () => {
  let seed = 7; const rnd = k => (seed = (seed * 16807) % 2147483647) % k, src = JSON.parse(readFileSync(join(core, 'machine', 'test', 'example.json'), 'utf8'));
  for (let i = 0; i < 200; i++) {
    const b = structuredClone(src); for (let k = 0; k <= rnd(4); k++) {
      const it = b.items[rnd(b.items.length)], st = b.steps[rnd(b.steps.length)];
      [() => { it.name = `n${rnd(99)}`; }, () => { it.params = { ...it.params, w: rnd(500) }; }, () => { delete it.params; }, () => { b.steps.reverse(); }, () => { st.note = `x${rnd(9)}`; }, () => { b.items.push({ id: `N${rnd(99)}`, type: 'model', ref: 'conveyor', pos: [rnd(9), 0, 0] }); }, () => { b.title = `t${rnd(9)}`; }, () => { b.items.unshift(b.items.pop()); }][rnd(8)]();
    }
    if (new Set(b.items.map(x => x.id)).size !== b.items.length) continue; const ops = diffMachine(src, b); if (!ops.length) { assert.deepEqual(b, src); continue; }
    let r; try { r = applyPatch(src, { base: src.rev, ops }); } catch (e) { throw new Error(`第 ${i} 次：${e.message}`); }
    assert.deepEqual({ ...r.machine, rev: src.rev }, b); assert.deepEqual({ ...applyPatch(r.machine, r.inverse).machine, rev: src.rev }, src);
  }
  assert.throws(() => diffMachine(src, { ...src, id: 'other' }), /不能寫成修改紀錄/);
});
