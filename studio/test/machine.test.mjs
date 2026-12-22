// 設計資料的讀寫與版本（W31）：兩人同時修改、復原重做、外部改檔、儲存版本、API 狀態碼
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { REPO, git } from '../lib/util.mjs';
import { getMachine, patchMachine, stepMachine, saveVersion, machineHash, recordCheck, editedSince } from '../lib/machine.mjs';
import { formatMachine } from '../../core/machine/schema.js';

let root, J, n = 0;
const example = () => JSON.parse(readFileSync(join(REPO, 'core', 'machine', 'test', 'example.json'), 'utf8'));
const file = () => join(J.dir, 'web', 'machine.json');
const throws = (fn, status, re) => assert.throws(fn, e => { assert.equal(e.status, status, e.message); if (re) assert.match(e.message, re); return true; });
const placed = m => m.items.filter(i => i.pos), move = (m, id, pos, extra) => ({ base: m.rev, note: `移動 ${id}`, ops: [{ op: 'set', id, path: 'pos', value: pos }], ...extra });
before(() => {
  root = mkdtempSync(join(tmpdir(), 'vs3d-machine-')); git(root, ['init', '-q', '-b', 'main']); git(root, ['config', 'core.autocrlf', 'false']);
  writeFileSync(join(root, '.gitignore'), '.studio/\n');
});
after(() => rmSync(root, { recursive: true, force: true }));
// 每個測試一個新的站
function fresh() {
  const id = `Site${++n}`, dir = join(root, 'project-site', id); mkdirSync(join(dir, 'web'), { recursive: true });
  J = { id, dir, repo: true, ws: root, studio: join(dir, '.studio') };
  writeFileSync(file(), formatMachine(example())); writeFileSync(join(dir, 'project.json'), '{}');
  git(root, ['add', '-A']); git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', id]); return getMachine(J);
}

test('讀取、預覽不寫檔、套用後版本加 1', () => {
  const a = fresh(); assert.ok(a.ok); assert.equal(a.unsaved, false); assert.equal(a.undo, null);
  const id = placed(a.machine)[0].id, text = readFileSync(file(), 'utf8');
  const d = patchMachine(J, move(a.machine, id, [1, 2, 3]), { dry: true }); assert.equal(d.rev, a.rev + 1); assert.equal(readFileSync(file(), 'utf8'), text);
  const r = patchMachine(J, move(a.machine, id, [1, 2, 3]), { by: 'amy' }); assert.deepEqual(r.changed, [id]);
  const b = getMachine(J); assert.equal(b.rev, a.rev + 1); assert.deepEqual(b.machine.items.find(i => i.id === id).pos, [1, 2, 3]); assert.equal(b.unsaved, true); assert.equal(b.undo.by, 'amy');
});
test('兩人依據同一版修改：不同欄位自動合併，同一欄位回 409 而且不覆蓋', () => {
  const a = fresh(), [p, q] = placed(a.machine).map(i => i.id); assert.ok(q, '範例要有兩個以上放在場景裡的項目');
  patchMachine(J, move(a.machine, p, [10, 0, 0]), { by: 'amy' });
  const r = patchMachine(J, move(a.machine, q, [20, 0, 0]), { by: 'bob' }); assert.equal(r.rebased, true); assert.equal(r.rev, a.rev + 2);
  throws(() => patchMachine(J, move(a.machine, p, [99, 0, 0]), { by: 'bob' }), 409, /衝突/);
  const m = getMachine(J).machine; assert.deepEqual(m.items.find(i => i.id === p).pos, [10, 0, 0]); assert.deepEqual(m.items.find(i => i.id === q).pos, [20, 0, 0]);
});
test('復原與重做：內容回到原樣、版本繼續往前、新修改會清掉重做', () => {
  const a = fresh(), id = placed(a.machine)[0].id, body = m => { const { rev, ...x } = m; return x; };
  patchMachine(J, move(a.machine, id, [1, 0, 0])); patchMachine(J, move(getMachine(J).machine, id, [2, 0, 0]));
  const step = d => stepMachine(J, d, { base: getMachine(J).rev }), last = getMachine(J).machine;
  step('undo'); step('undo'); assert.deepEqual(body(getMachine(J).machine), body(a.machine)); assert.equal(getMachine(J).rev, a.rev + 4);
  throws(() => step('undo'), 400, /沒有可以復原/);
  step('redo'); step('redo'); assert.deepEqual(body(getMachine(J).machine), body(last)); throws(() => step('redo'), 400);
  step('undo'); patchMachine(J, move(getMachine(J).machine, id, [7, 0, 0])); throws(() => step('redo'), 400);
  throws(() => stepMachine(J, 'undo', { base: a.rev }), 409);
});
test('檔案在外面被改過：不能復原以前的修改，依據舊版的修改要重新載入', () => {
  const a = fresh(), id = placed(a.machine)[0].id; patchMachine(J, move(a.machine, id, [1, 0, 0]));
  const m = getMachine(J).machine; m.rev++; m.title = '外面改的'; writeFileSync(file(), formatMachine(m));
  assert.equal(getMachine(J).undo, null); throws(() => stepMachine(J, 'undo', { base: m.rev }), 400); throws(() => patchMachine(J, move(a.machine, id, [2, 0, 0])), 409, /外面被改過/);
  assert.equal(patchMachine(J, move(m, id, [3, 0, 0])).rev, m.rev + 1);
});
test('不合格式、代理執行中、客戶名稱都不寫檔', () => {
  const a = fresh(), id = placed(a.machine)[0].id, text = readFileSync(file(), 'utf8');
  throws(() => patchMachine(J, move(a.machine, id, 'abc')), 400); throws(() => patchMachine(J, { base: a.rev, ops: [] }), 400); throws(() => patchMachine(J, null), 400);
  throws(() => patchMachine(J, move(a.machine, id, [1, 0, 0]), { busy: true }), 423); throws(() => stepMachine(J, 'undo', { base: a.rev, busy: true }), 423);
  throws(() => patchMachine(J, { base: a.rev, ops: [{ op: 'set', id: '@', path: 'title', value: '某某電機的設備' }] }, { names: ['某某電機'] }), 400, /客戶名稱/);
  assert.equal(readFileSync(file(), 'utf8'), text); assert.equal(patchMachine(J, move(a.machine, id, [1, 0, 0]), { busy: true, dry: true }).dry, true);
});
test('儲存版本：只提交 machine.json、開本機分支，其他未提交的檔案不動；檢查結果對應版本', () => {
  const a = fresh(), id = placed(a.machine)[0].id; writeFileSync(join(J.dir, 'project.json'), '{"title":"使用者正在改"}');
  const h = machineHash(J); recordCheck(J, h, { ok: true, quick: true, failures: [] }); assert.equal(getMachine(J).checked.current, true);
  patchMachine(J, move(a.machine, id, [5, 0, 0])); assert.equal(getMachine(J).checked.current, false);
  recordCheck(J, h, { ok: false, quick: true, failures: [] }); assert.equal(getMachine(J).checked.ok, true, '檢查途中改過就不記');
  const s = saveVersion(J, { note: '移動示範', by: 'amy' }); assert.match(s.branch, /^site\d+\/vs3d-edit-/);
  assert.deepEqual(git(root, ['show', '--name-only', '--format=', 'HEAD']).trim().split('\n'), [`project-site/${J.id}/web/machine.json`]);
  assert.match(git(root, ['log', '-1', '--format=%B']), /design data rev \d+ \(移動示範\)[\s\S]*Edited-by: amy/); assert.match(git(root, ['status', '--porcelain']), /project\.json/);
  assert.equal(saveVersion(J).commit, null); git(root, ['switch', '-q', 'main']);
});
test('儲存版本：說明裡的客戶名稱遮掉；在別站的流程分支上時，只有這個檔有改動就能存', () => {
  const a = fresh(), id = placed(a.machine)[0].id; git(root, ['restore', '.']); git(root, ['switch', '-qc', 'other/vs3d-change-1']); patchMachine(J, move(a.machine, id, [6, 0, 0]));
  const s = saveVersion(J, { note: '給某某電機看', names: ['某某電機'] }); assert.match(s.branch, /^site\d+\/vs3d-edit-/); assert.doesNotMatch(git(root, ['log', '-1', '--format=%B']), /某某電機/); assert.equal(getMachine(J).unsaved, false);
  // 還有別的檔沒提交：照舊擋下，什麼都不動
  git(root, ['switch', '-q', 'other/vs3d-change-1']); patchMachine(J, move(getMachine(J).machine, id, [7, 0, 0])); writeFileSync(join(J.dir, 'project.json'), '{"title":"改"}');
  assert.throws(() => saveVersion(J), /未提交/); assert.equal(getMachine(J).unsaved, true); writeFileSync(join(J.dir, 'project.json'), '{}'); saveVersion(J); git(root, ['switch', '-q', 'main']);
});
test('某個時間之後使用者改過幾筆：檔案在外面被改過就不算', () => {
  const a = fresh(), id = placed(a.machine)[0].id, t0 = new Date(Date.now() - 1000).toISOString(); assert.equal(editedSince(J, t0), 0);
  patchMachine(J, move(a.machine, id, [1, 0, 0])); assert.equal(editedSince(J, t0), 1); assert.equal(editedSince(J, new Date(Date.now() + 1000).toISOString()), 0);
  writeFileSync(file(), formatMachine({ ...getMachine(J).machine, title: '外面改的' })); assert.equal(editedSince(J, t0), 0);
});
