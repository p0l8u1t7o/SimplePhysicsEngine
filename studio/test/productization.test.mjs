// 內部產品化（2026-12-19，studio/PLAN-productization.md）的測試：A4 費用上限……（不耗額度，代理是 test/fake-agent.mjs）
//   node --test studio/test/productization.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ADAPTERS } from '../lib/adapters/index.mjs';
import { adapters as fakeAdapters } from './fake-adapters.mjs';
import { initWorkspace, createProject, projectPaths, paths, setReadOnly } from '../lib/workspace.mjs';
import { runProject, loadState } from '../lib/loop.mjs';
import { recordAnswer, loadQuestions } from '../lib/questions.mjs';
import { openPartsDb } from '../lib/partsdb.mjs';
import { readSystem, cleanSystem } from '../lib/settings.mjs';
import { costOf, sumRounds, overBudget, grantExtra, monthOf } from '../lib/budget.mjs';
import { agentStats } from '../lib/dashboard.mjs';

Object.assign(ADAPTERS, fakeAdapters);

let ws;
before(() => {
  ws = mkdtempSync(join(tmpdir(), 'vs3d-prod-'));
  process.env.VS3D_DB = join(ws, 'studio.db');
  initWorkspace(ws, { log: () => {} });
});
after(() => { delete process.env.VS3D_DB; for (const d of [paths(ws).core, paths(ws).pristine]) setReadOnly(d, false); rmSync(ws, { recursive: true, force: true }); });

const setSystem = values => { const db = openPartsDb(process.env.VS3D_DB); try { db.writeSettings(cleanSystem(values)); return readSystem(db); } finally { db.close(); } };

test('A4 費用：Claude 用回報的費用，Codex 用 token 費率估；沒費率的記為未計價', () => {
  const rates = { codex: { input: 2, cached: 0.5, output: 10 } };
  assert.equal(costOf({ cli: 'claude', costUsd: 1.25 }, rates), 1.25);
  // 100 萬輸入（其中 40 萬快取）＋ 10 萬輸出：0.6×2 + 0.4×0.5 + 0.1×10 = 2.4
  assert.equal(costOf({ cli: 'codex', usage: { input_tokens: 1e6, cached_input_tokens: 4e5, output_tokens: 1e5 } }, rates), 2.4);
  assert.equal(costOf({ cli: 'codex', usage: { input_tokens: 1e6 } }, {}), null);
  const s = sumRounds([{ role: 'plan', cli: 'claude', costUsd: 1 }, { role: 'build', cli: 'codex', usage: { input_tokens: 10 } }, { check: 'quick' }], {});
  assert.deepEqual(s, { usd: 1, rounds: 2, unpriced: 1 });
  // 設定的驗證：只收 claude／codex、數字
  assert.throws(() => cleanSystem({ 'budget.rates': { gemini: { input: 1 } } }), /只能設 claude 或 codex/);
  assert.deepEqual(cleanSystem({ 'budget.rates': { codex: { input: '2', output: 8 } } })['budget.rates'], { codex: { input: 2, output: 8 } });
  // 儀表板：累計、本月、各專案、未計價
  const today = new Date('2026-12-19T10:00:00Z');
  const a = agentStats([{ id: 'A', title: 'A', rounds: [{ role: 'plan', cli: 'claude', costUsd: 2, startedAt: '2026-12-01T00:00:00Z', ok: true, by: 'amy' }, { role: 'build', cli: 'claude', costUsd: 1, startedAt: '2026-11-01T00:00:00Z', ok: true, by: 'amy' }, { role: 'render', cli: 'codex', usage: {}, startedAt: '2026-12-02T00:00:00Z', ok: true }] }], { today });
  assert.equal(a.totals.costUsd, 3); assert.equal(a.totals.monthUsd, 2); assert.equal(a.totals.unpriced, 1);
  assert.equal(a.byProject[0].costUsd, 3); assert.equal(a.byUser.find(u => u.user === 'amy').monthUsd, 2);
});

test('A4 上限：每案、每人每月；核准後加額度', () => {
  const system = { 'budget.projectUsd': 5, 'budget.userMonthUsd': 0, 'budget.rates': {} };
  const rounds = [{ role: 'plan', costUsd: 3 }, { role: 'build', costUsd: 2.5 }];
  const over = overBudget({ system, rounds, roots: [], user: '' });
  assert.deepEqual(over, { kind: 'project', spent: 5.5, cap: 5 });
  const g = grantExtra({}, over, system, '');
  assert.equal(g.add, 5); assert.equal(overBudget({ system, rounds, roots: [], user: '', extra: g.extra }), null);
  assert.equal(grantExtra({}, over, system, '提高 12 美元').add, 12);
  assert.equal(monthOf('2026-12-19T10:00:00'), '2026-12');
});

test('A4 流程：費用達每案上限時在下一步前停下出卡片；提高上限後續跑完成', async () => {
  await createProject(ws, { id: 'Budget', title: '費用測試', prompt: '輸送帶' });
  setSystem({ 'budget.projectUsd': 0.5 });
  process.env.FAKE_COST = '0.3';
  const J = projectPaths(ws, 'Budget'), logs = [];
  const opts = { override: { cli: 'fake', roles: {}, autoApprove: true }, full: false, shots: false, review: false, render: false, stage2: false, log: s => logs.push(s) };
  try {
    let r = await runProject(ws, 'Budget', opts);                 // 規劃第 1 輪（0.3）→ 代理提問
    assert.equal(r.status, 'waiting');
    recordAnswer(J, loadQuestions(J).list[0], { choices: [0] });
    r = await runProject(ws, 'Budget', opts);                     // 規劃續接（0.6）→ 開發前超過 0.5
    assert.equal(r.status, 'waiting', logs.join('\n'));
    assert.match(r.questions[0], /^vs3d-budget/);
    assert.ok(logs.some(l => /費用上限：這個專案的代理費用累計 US\$0\.6/.test(l)));
    recordAnswer(J, loadQuestions(J).list.find(q => !q.answered), { choices: [0] });    // 再給 0.5 → 上限 1.0
    r = await runProject(ws, 'Budget', opts);                     // 開發（0.9）→ 檢查失敗 → 修正（1.2）→ 完成
    assert.equal(r.status, 'done', logs.join('\n'));
    assert.equal(loadState(J).budget.project, 0.5);
    // 已經超過 1.0：之後的流程（例如修改指令）會先停下；選「先停下」就結束在 stopped
    const s = loadState(J); Object.assign(s, { stage: 'fix', lastCheck: { ok: false, failures: [{ check: 'x', note: 'y', detail: [] }] } });
    (await import('../lib/util.mjs')).writeJson(J.state, s);
    r = await runProject(ws, 'Budget', opts);
    assert.match(r.questions[0], /^vs3d-budget/);
    recordAnswer(J, loadQuestions(J).list.find(q => !q.answered), { choices: [1] });
    r = await runProject(ws, 'Budget', opts);
    assert.equal(r.status, 'stopped'); assert.match(r.message, /費用已達上限/);
  } finally { delete process.env.FAKE_COST; setSystem({ 'budget.projectUsd': 0 }); }
});

test('A3 備份與還原：資料庫、附件（第二份用硬連結）、帳號；還原到別的資料夾後查詢與附件正常', async () => {
  const { backupData, restoreData, listBackups } = await import('../lib/backup.mjs');
  const { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } = await import('node:fs');
  const data = join(ws, 'data-a3'), out = join(ws, 'backups'), to = join(ws, 'restored');
  mkdirSync(data, { recursive: true });
  const db = openPartsDb(join(data, 'studio.db'));
  let pid, fid;
  try {
    pid = db.createPart({ name: '備份測試相機', brand: '示範廠', model: 'BK-1' }).id;
    fid = db.addFile(pid, { name: 'spec.pdf', data: Buffer.from('%PDF-1.4 test'), kind: 'datasheet' }).id;
  } finally { db.close(); }
  writeFileSync(join(data, 'users.json'), '{"users":[]}');
  const b1 = backupData({ dataDir: data, out, at: new Date('2026-12-19T01:00:00Z') });
  assert.equal(b1.db.integrity, 'ok'); assert.equal(b1.db.parts, 1); assert.deepEqual(b1.attachments, { linked: 0, copied: 1 });
  assert.ok(b1.items.includes('users.json'));
  const b2 = backupData({ dataDir: data, out, at: new Date('2026-12-19T02:00:00Z'), keep: 1 });
  assert.equal(b2.attachments.linked + b2.attachments.copied, 1);
  assert.equal(listBackups(out).length, 1); assert.deepEqual(b2.pruned, [b1.path.split(/[\\/]/).pop()]);
  // 還原到空的資料夾；不是空的要 --force
  const r = restoreData(b2.path, to);
  assert.equal(r.db.parts, 1);
  assert.throws(() => restoreData(b2.path, to), /不是空的/);
  const db2 = openPartsDb(join(to, 'studio.db'));
  try {
    assert.equal(db2.listParts({ q: '備份測試' }).total, 1);
    assert.equal(readFileSync(db2.fileOf(fid).path, 'utf8'), '%PDF-1.4 test');
  } finally { db2.close(); }
  assert.ok(existsSync(join(to, 'users.json')));
  // 資料庫壞了（雜湊不同）就拒絕還原
  writeFileSync(join(b2.path, 'studio.db'), 'broken');
  assert.throws(() => restoreData(b2.path, join(ws, 'restored2')), /雜湊/);
  assert.ok(statSync(out).isDirectory());
});
