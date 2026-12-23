// 內部產品化（2026-12-19，studio/PLAN-productization.md）的測試：A4 費用上限……（不耗額度，代理是 test/fake-agent.mjs）
//   node --test studio/test/productization.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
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

// ---------------------------------------------------------------- B2 工程計算工具（core/tools/eng.mjs、vs3d tool）
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkFeasibility, evidenceDigest, planEvidenceLoader } from '../lib/assess.mjs';
const ENG = fileURLToPath(new URL('../../core/tools/eng.mjs', import.meta.url));
const VS3D = fileURLToPath(new URL('../vs3d.mjs', import.meta.url));
const runEng = (args, input) => {
  const r = spawnSync(process.execPath, [ENG, ...args], { input: input && JSON.stringify(input), encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, json: r.stdout.trim().startsWith('{') ? JSON.parse(r.stdout) : null };
};
const PTS = [{ name: 'pick', pos: [450, 200, 0] }, { name: 'up', pos: [450, 300, 0] }, { name: 'place', pos: [0, 300, 450] }];

test('B2 reach／motion：同一份輸入兩次結果逐字相同；到不了的點不通過', () => {
  const input = { robot: 'denso-vs068', tcp: [0, 0, 120], points: [...PTS, { name: 'far', pos: [1500, 200, 0] }] };
  const a = runEng(['reach', '-'], input), b = runEng(['reach', '-'], input);
  assert.equal(a.out, b.out);
  assert.equal(a.code, 1);                 // 有到不了的點：結束碼 1
  assert.deepEqual(a.json.rows.map(r => r.ok), [true, true, true, false]);
  assert.ok(a.json.joints.pick && a.json.inputHash.length === 40);
  const m = runEng(['motion', '-'], { robot: 'denso-vs068', tcp: [0, 0, 120], use: 0.7, target: 5, points: PTS,
    steps: [{ name: '下降', lin: { from: 'up', to: 'pick', v: 500 } }, { name: '夾', wait: 0.3 }, { name: '移', ptp: ['up', 'place'] }, { name: '帶', axis: { dist: 300, v: 400, a: 2000 } }] });
  assert.equal(m.code, 0);
  assert.equal(m.json.steps.length, 4);
  assert.equal(m.json.steps[0].seconds, 0.375);                    // 1.875 × 100 / 500
  assert.equal(m.json.steps[3].seconds, 0.95);                     // 300/400 + 400/2000
  assert.ok(m.json.total < 5 && /J1 轉 90°/.test(m.json.steps[2].basis));
});

test('B2 envelope、payload、physics 與錯誤輸入', () => {
  const e = runEng(['reach', '-'], { robot: 'denso-hsr065', base: { at: [0, 800, 0] }, points: [{ name: 'a', pos: [500, 900, 0] }, { name: 'b', pos: [100, 900, 0] }] });
  assert.equal(e.json.method, 'envelope');
  assert.deepEqual(e.json.rows.map(r => r.ok), [true, false]);     // 半徑 100 < 內徑 194
  const p = runEng(['payload', '-'], { robot: 'denso-vs068', payload: { mass: 3, com: [0, 0, 80] } });
  assert.equal(p.code, 0);
  assert.ok(p.json.rows.some(r => r.name === 'J5 負載力矩' && r.ok));
  assert.equal(runEng(['payload', '-'], { robot: 'fanuc-m710ic', payload: { mass: 3 } }).code, 2);   // 沒有動力學參數
  const spec = { duration: 2, statics: [{ id: 'floor', size: [2000, 20, 1000], pos: [0, -10, 0] }],
    drops: [{ id: 'd', t: 0.1, pos: [0, 300, 0], item: { shape: 'box', size: [50, 50, 50] } }],
    kinematics: [{ id: 'k', shape: 'box', size: [20, 20, 20], keys: [{ t: 0, pos: [500, 100, 0] }, { t: 2, pos: [600, 100, 0] }] }] };
  const ph = runEng(['physics', '-'], { spec, analyze: { settle: { speed: 5 }, landings: { region: { min: [-100, 0, -100], max: [100, 40, 100] } } } });
  const ph2 = runEng(['physics', '-'], { spec, analyze: { settle: { speed: 5 }, landings: { region: { min: [-100, 0, -100], max: [100, 40, 100] } } } });
  assert.equal(ph.out, ph2.out);
  assert.ok(ph.json.analysis.landings[0].t > 0.1 && Array.isArray(ph.json.analysis.landings[0].pos));
  assert.ok(!('ms' in ph.json.stats));
  assert.equal(runEng(['nope', '-'], {}).code, 2);
  // vs3d tool 轉呼叫
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-b2-'));
  try {
    writeFileSync(join(dir, 'in.json'), JSON.stringify({ robot: 'denso-vs068', tcp: [0, 0, 120], points: PTS }));
    const r = spawnSync(process.execPath, [VS3D, 'tool', 'reach', join(dir, 'in.json'), '--out', join(dir, 'out.json')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8')).tool, 'reach');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('B2 可行性的依據：檔案要在、工具要符合；沒有依據時提醒；匯入時嵌入摘要', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-b2e-'));
  try {
    const J = { plan: dir };
    mkdirSync(join(dir, 'evidence'));
    const cycle = runEng(['motion', '-'], { steps: [{ name: '帶', axis: { dist: 300, v: 400, a: 2000 } }], target: 2 }).json;
    writeFileSync(join(dir, 'evidence', 'cycle.json'), JSON.stringify(cycle));
    const md = '# 結論\n# 需求\n# 技術評估\n手臂取放\n# 節拍\n# 風險\n# POC\n# 拍板\n# 假設\n';
    const base = { verdict: '可行', summary: 's', risks: [{ risk: 'r', mitigation: 'm' }], cycle: { target: 2, estimate: 0.95 } };
    const none = checkFeasibility(md, base, { loadEvidence: planEvidenceLoader(J) });
    assert.ok(none.ok && none.warnings.some(w => /估算節拍沒有工具依據/.test(w)) && none.warnings.some(w => /可達沒有工具依據/.test(w)));
    const good = checkFeasibility(md, { ...base, evidence: [{ topic: '節拍', tool: 'motion', file: 'evidence/cycle.json' }] }, { loadEvidence: planEvidenceLoader(J) });
    assert.ok(good.ok && !good.warnings.some(w => /節拍沒有/.test(w)));
    const bad = checkFeasibility(md, { ...base, evidence: [{ topic: '可達', tool: 'reach', file: 'evidence/cycle.json' }, { topic: 'x', tool: 'motion', file: '../outside.json' }] }, { loadEvidence: planEvidenceLoader(J) });
    assert.ok(!bad.ok && bad.errors.some(e => /和 tool「reach」不符/.test(e)) && bad.errors.some(e => /不存在/.test(e)));
    const d = evidenceDigest(cycle);
    assert.deepEqual([d.tool, d.ok, d.total, d.steps[0][0]], ['motion', true, 0.95, '帶']);
    // 資料庫寫回的版本（有 result、檔案不在）：沿用摘要、不算錯
    const back = checkFeasibility(md, { ...base, evidence: [{ topic: '節拍', tool: 'motion', file: 'evidence/gone.json', result: d }] }, { loadEvidence: planEvidenceLoader(J) });
    assert.ok(back.ok);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- B3 物理適用性表
import { checkPhysicsTable, physicsResults, backfillPhysics, PHYSICS_ITEMS } from '../lib/physics-fit.mjs';
const SEVEN = PHYSICS_ITEMS.map(([, item], i) => ({ item, use: i === 0 || i === 6, reason: '原因' }));

test('B3 表格：新站缺表或缺項退回、舊站只提醒；七項都不用要提醒', () => {
  assert.equal(checkPhysicsTable(SEVEN, { required: true }).ok, true);
  assert.match(checkPhysicsTable(null, { required: true }).errors[0], /沒有物理適用性表/);
  const old = checkPhysicsTable(null);
  assert.ok(old.ok && /沒有物理適用性表/.test(old.warnings[0]));
  const r = checkPhysicsTable([...SEVEN.slice(0, 5), { item: '重力', use: true, reason: 'x' }, { item: '物料流', use: 'yes', reason: '' }], { required: true });
  assert.ok(r.errors.some(e => /item 只能是/.test(e)) && r.errors.some(e => /重複/.test(e)) && r.errors.some(e => /use 要是/.test(e)) && r.errors.some(e => /缺少：液體、手臂扭矩/.test(e)));
  assert.ok(checkPhysicsTable(SEVEN.map(x => ({ ...x, use: false }))).warnings.some(w => /七項都不用/.test(w)));
  assert.equal(checkPhysicsTable({ items: 1 }).ok, false);
});

test('B3 回填：讀 physics／dynamics 檢查結果，有數字的填 result，宣告要用但沒做的標出來', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-b3-'));
  try {
    mkdirSync(join(dir, 'review'));
    writeFileSync(join(dir, 'review', 'physics-checks.json'), JSON.stringify({ ok: true, applicable: true, rows: [{ name: '收料箱', kind: 'rigid', bodies: 12, rest: 0.4 }, { name: '懸垂線', kind: 'rope', stretch: 0.012 }] }));
    writeFileSync(join(dir, 'review', 'dynamics-checks.json'), JSON.stringify({ ok: true, variants: [{ variant: '預設', applicable: false }, { variant: 'v2', applicable: true, rows: [
      { group: 'VS-068', name: 'J2 峰值扭矩', ok: true, value: 62.7, note: '22% of 280 N·m' }, { group: 'VS-068', name: 'J3 峰值扭矩', ok: true, value: 30, note: '21% of 140 N·m' }, { name: 'J5 負載力矩', ok: true, value: 3 }] }] }));
    const res = physicsResults(dir);
    assert.match(res.flow, /收料箱：12 個物體/);
    assert.match(res.cable, /最大伸長 1\.2%/);
    assert.match(res.torque, /\[v2\] VS-068 J2 峰值扭矩 62\.7 N·m（額定的 22%）；手腕負載力矩都在容許內/);
    assert.equal(res.fluid, undefined);
    const t = SEVEN.map(x => x.item === '液體' ? { ...x, use: true } : x);
    const { table, filled, missing } = backfillPhysics(t, res);
    assert.deepEqual(filled, ['物料流', '手臂扭矩']);
    assert.deepEqual(missing, ['液體']);
    assert.match(table.find(x => x.item === '液體').result, /沒有對應/);
    assert.equal(table.find(x => x.item === '掉落').result.startsWith('剛體烘焙'), true);   // 沒用的項目有數字也附上（審查參考）
    assert.deepEqual(physicsResults(join(dir, 'nothing')), {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('B3 流程：新站提案沒有物理適用性表就退回補寫；第一段完成後回填', async () => {
  await createProject(ws, { id: 'Phys', title: '物理表測試', prompt: '輸送帶' });
  const J = projectPaths(ws, 'Phys'), logs = [];
  const opts = { override: { cli: 'fake', roles: {}, autoApprove: true }, full: false, shots: false, review: false, render: false, stage2: false, log: s => logs.push(s) };
  process.env.FAKE_NO_PHYSICS = '1';
  try {
    let r = await runProject(ws, 'Phys', opts);
    assert.equal(r.status, 'waiting');
    recordAnswer(J, loadQuestions(J).list[0], { choices: [0] });
    r = await runProject(ws, 'Phys', opts);
    assert.equal(r.status, 'done', logs.join('\n'));
    assert.ok(logs.some(l => /物理適用性表要補：沒有物理適用性表/.test(l)), logs.join('\n'));
    const t = JSON.parse(readFileSync(join(J.plan, 'physics.json'), 'utf8'));
    assert.equal(t.length, 7);
    assert.match(t[0].result, /沒有對應/);         // 假代理宣告物料流要用，但沒做烘焙
    assert.ok(logs.some(l => /物理結果回填：沒有要用的項目；宣告要用但 3D 沒做到：物料流/.test(l)) || logs.some(l => /宣告要用但 3D 沒做到：物料流/.test(l)), logs.join('\n'));
  } finally { delete process.env.FAKE_NO_PHYSICS; }
});

// ---------------------------------------------------------------- B7 評估簡報缺口
import { deckData, techData } from '../lib/deck.mjs';

test('B7 簡報資料：技術評估（節拍分項、物理、依據、界線）與待詢價行', () => {
  const feas = { '技術評估': ['機構：龍門'], '節拍核算': ['合計 4 s'] };
  const data = { cycle: { target: 6, schedule: 4.1, bottleneck: '手臂' }, physics: [{ item: '物料流', use: true, reason: 'r', result: '剛體烘焙' }, { item: '液體', use: false, reason: '沒有' }],
    evidence: [{ topic: '節拍', tool: 'motion', summary: 's', result: { tool: 'motion', ok: true, total: 3.9, target: 6, steps: [['取', 1.2], ['放', 2.7]] } }, { topic: '可達', tool: 'reach', summary: 'x', result: { ok: false } }] };
  const t = techData(data, feas, { aoi: [] });
  assert.deepEqual(t.cycle.steps, [['取', 1.2], ['放', 2.7]]);
  assert.equal(t.cycle.total, 3.9); assert.equal(t.cycle.schedule, 4.1);
  assert.deepEqual(t.evidence.map(e => [e.tool, e.ok]), [['節拍分項', true], ['手臂可達', false]]);
  assert.ok(t.limits.some(l => /剛體物理/.test(l)) && !t.limits.some(l => /液體/.test(l)));
  assert.deepEqual(t.items, ['機構：龍門']);
  // 沒有 motion 依據時用可行性的節拍核算條列
  assert.deepEqual(techData({}, feas, {}).cycle.notes, ['合計 4 s']);
  const d = { title: 'T', at: new Date('2026-12-19T00:00:00Z'), shots: [], feasibility: { version: 1, verdict: '可行', content: '', data },
    bom: { bom: {}, settings: {}, summary: { total: 1, flags: { noPrice: 1 } }, lines: [{ line: '1', name: 'a', qty: 1, subtotal: 0, flags: ['noPrice'] }, { line: '2', name: 'b', qty: 1, subtotal: 5, flags: [] }] } };
  const out = deckData(d);
  assert.deepEqual(out.lines.map(l => l.noPrice), [true, false]);
  assert.equal(out.cost.flags.noPrice, 1);
  assert.equal(out.tech.physics.length, 2);
});

// ---------------------------------------------------------------- B1 電路圖接進第二段
import { checkElectrical, circuitData, ioWorkbook, electricalBomGaps, projectCode } from '../lib/circuit.mjs';
const SEG2 = { cabinet: { panel: [600, 800] }, cameras: [{ id: 'CAM1' }],
  components: [{ id: 'PLC1', kind: 'plc', title: '設備 PLC', size: [90, 90, 85], row: 2, ref: 'P-00001' }, { id: 'QS1', kind: 'isolator', title: '總電源', size: [54, 75, 65], row: 1 }],
  electrical: { links: [{ from: 'PLC1', to: 'IO1', signals: 'I/O' }], axes: [{ id: 'X1', title: 'X 軸' }],
    io: [{ signal: 'DI00', function: '到位' }, { signal: 'DI01', function: '夾緊' }, { signal: 'DO00', function: '氣缸', terminal: 'X9:1' }] } };

test('B1 電控資料：檢查、轉成 circuit-data.json（端子與線號自動編、背板分列）、I/O 表、BOM 對照', () => {
  const ok = checkElectrical(SEG2, { required: true });
  assert.ok(ok.ok, ok.errors.join('；'));
  assert.ok(ok.warnings.some(w => /缺 QF1、QF2、PS1、K1、IO1/.test(w)));
  const bad = checkElectrical({ components: [{ id: 'A', kind: 'plc', title: 't', size: [1, 2] }], electrical: { io: [{ signal: 'X1', function: '' }, { signal: 'DI00', function: 'a' }, { signal: 'DI00', function: 'b' }] } }, { required: true });
  assert.ok(bad.errors.some(e => /size 要是/.test(e)) && bad.errors.some(e => /signal 要是 DI00/.test(e)) && bad.errors.some(e => /要寫 function/.test(e)) && bad.errors.some(e => /signal 重複/.test(e)));
  assert.match(checkElectrical({ components: SEG2.components }, { required: true }).errors[0], /沒有 electrical/);
  const cd = circuitData(SEG2, { id: 'Demo-Station', title: '示範', date: '2026-12-19' });
  assert.equal(cd.code, 'DEMO'); assert.equal(projectCode('pcb'), 'PCBX');
  assert.deepEqual(cd.io.map(r => [r.terminal, r.wire]), [['XDI:01', 'W-DI00'], ['XDI:02', 'W-DI01'], ['X9:1', 'W-DO00']]);
  assert.deepEqual(cd.links, [['PLC1', 'IO1', 'I/O']]);
  assert.equal(cd.panels[0].rows.length, 2);
  assert.deepEqual(cd.panels[0].rows.map(r => r.items[0].id), ['QS1', 'PLC1']);
  assert.ok(cd.panels[0].rows[0].y > cd.panels[0].rows[1].y);
  // 裝在櫃外的裝置（free: true）不排進盤面，元件表照列；全部在櫃外就不畫盤面
  const out = { id: 'JB1', kind: 'terminal', title: '現場接線盒', size: [300, 400, 150], row: 1, free: true };
  const cdOut = circuitData({ ...SEG2, components: [...SEG2.components, out] }, { id: 'Demo' });
  assert.deepEqual(cdOut.panels[0].rows.map(r => r.items.map(i => i.id)), [['QS1'], ['PLC1']]); assert.ok(cdOut.components.some(c => c.id === 'JB1'));
  assert.deepEqual(circuitData({ ...SEG2, components: [out] }, { id: 'Demo' }).panels, []);
  assert.equal(cd.aux, 'CAM1：依原廠電源設計');
  assert.equal(cd.drawing_style.logo, 'TESTCODE');          // verify.py 要找圖框的 TESTCODE
  // 沒寫 candidates 也要明確寫空清單（render.py 不套用舊站的 QF3、K2）；added 要帶過去
  assert.deepEqual(cd.candidates, []); assert.deepEqual(cd.added, []);
  const seg2b = { ...SEG2, electrical: { ...SEG2.electrical, added: ['QF3 輔助電源支路'], candidates: ['K2', 'QF9', 'QF3', 'K2'] } };
  const cd2 = circuitData(seg2b, { id: 'Demo' });
  assert.deepEqual(cd2.candidates, ['QF3', 'K2']); assert.deepEqual(cd2.added, ['QF3 輔助電源支路']);
  assert.ok(checkElectrical(seg2b).warnings.some(w => /candidates 只認 QF3、K2（QF9/.test(w)));
  assert.equal(ioWorkbook(cd).subarray(0, 2).toString(), 'PK');
  assert.deepEqual(electricalBomGaps(SEG2, [{ code: 'P-00002' }]), ['PLC1「設備 PLC」引用 P-00001，成本表沒有這個元件']);
  assert.deepEqual(electricalBomGaps(SEG2, [{ code: 'P-00001' }]), []);
});

const hasReportlab = spawnSync(process.env.VS3D_PYTHON || 'python', ['-c', 'import reportlab, pypdf'], { encoding: 'utf8' }).status === 0;
test('B1 流程：組成有電路圖時第二段規劃要補電控資料；完成後產生圖冊、I/O 表並通過 verify.py', { skip: !hasReportlab && '沒有 Python 的 reportlab／pypdf' }, async () => {
  await createProject(ws, { id: 'Circ', title: '電路圖流程', prompt: '輸送帶' });
  const J = projectPaths(ws, 'Circ'), logs = [], U = await import('../lib/util.mjs');
  U.writeJson(J.studioJson, { ...U.readJson(J.studioJson, {}), components: ['3d', 'electrical'] });
  const opts = { override: { cli: 'fake', roles: {}, autoApprove: true }, full: false, shots: false, perf: false, review: false, render: false, log: s => logs.push(s) };
  let r = await runProject(ws, 'Circ', opts);
  recordAnswer(J, loadQuestions(J).list[0], { choices: [0] });
  r = await runProject(ws, 'Circ', opts);                         // 第一段完成 → 第二段卡片
  assert.match(r.questions?.[0] || '', /^vs3d-stage2/, logs.join('\n'));
  recordAnswer(J, loadQuestions(J).list.find(q => !q.answered), { choices: [0] });
  r = await runProject(ws, 'Circ', opts);
  assert.equal(r.status, 'done', logs.join('\n'));
  assert.ok(logs.some(l => /segment2\.json 的電控資料要補：.*沒有 electrical/.test(l)), logs.join('\n'));
  assert.ok(logs.some(l => /電路圖：\d+ 頁、元件 7、軸 1、I\/O 2，檢查通過/.test(l)), logs.join('\n'));
  assert.ok(existsSync(join(J.dir, 'docs', 'circuit-diagrams.pdf')) && existsSync(join(J.dir, 'docs', 'electrical', 'Circ-IO表.xlsx')));
  assert.equal(loadState(J).circuit.ok, true);
});
