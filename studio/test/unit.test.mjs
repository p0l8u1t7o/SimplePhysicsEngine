// 單元測試：轉接層事件解析、角色指派、提問、檢查輸出解析、寫檔關卡。
//   node --test studio/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { claude } from '../lib/adapters/claude.mjs';
import { codex } from '../lib/adapters/codex.mjs';
import { resolveRole, parseRoleOverrides } from '../lib/roles.mjs';
import { validateQuestion, parseChoice, recordAnswer, appendToSection, loadQuestions, formatAnswers } from '../lib/questions.mjs';
import { parseCheckOutput, scheduleDiffSummary, comparePerf } from '../lib/checks.mjs';
import { beginSegment2, saveSeg1Perf, archiveReviews, attachResumeNote, resumeBuildPrompt } from '../lib/loop.mjs';
import { perfReviewNote } from '../lib/prompts.mjs';
import { STUDIO } from '../lib/util.mjs';

const fixture = name => readFileSync(join(STUDIO, 'test', 'fixtures', name), 'utf8').trim().split('\n').map(l => JSON.parse(l));
const events = (a, name) => fixture(name).flatMap(e => a.parse(e));

test('Claude stream-json：工作階段、工具、結束', () => {
  const ev = events(claude, 'claude-stream.jsonl');
  assert.equal(ev.find(e => e.kind === 'session').id, 'a2218387-e098-4621-b846-f12402864aa4');
  assert.deepEqual(ev.filter(e => e.kind === 'tool').map(e => e.name), ['Write']);
  assert.ok(ev.some(e => e.kind === 'tool_result' && e.ok));
  const end = ev.find(e => e.kind === 'end');
  assert.equal(end.ok, true); assert.equal(end.text, 'DONE'); assert.equal(end.turns, 2);
});

test('Codex exec --json：工作階段、shell、沙箱擋下的寫入', () => {
  const ev = events(codex, 'codex-exec.jsonl');
  assert.equal(ev[0].kind, 'session');
  const shells = ev.filter(e => e.kind === 'tool');
  assert.equal(shells.length, 2);
  assert.match(shells[1].detail, /outside/);
  const results = ev.filter(e => e.kind === 'tool_result');
  assert.deepEqual(results.map(r => r.ok), [true, false]);       // 第二個指令被沙箱拒絕
  assert.ok(ev.some(e => e.kind === 'usage'));
  assert.ok(!ev.some(e => e.kind === 'error'));
});

test('Codex 頂層 error 只算警告，turn.failed 才算失敗', () => {
  assert.equal(codex.parse({ type: 'error', message: 'Reconnecting... 1/5' })[0].kind, 'warn');
  assert.equal(codex.parse({ type: 'turn.failed', error: { message: 'x' } })[0].kind, 'error');
});

test('指令參數：Claude 續接與寫檔關卡、Codex 續接用 -c sandbox_mode', () => {
  const c = claude.command({ prompt: 'p', sessionId: 's1', model: 'sonnet', allowWrite: ['/a'], denyWrite: ['/a/b'] });
  assert.ok(c.args.includes('--resume') && c.args.includes('s1'));
  assert.equal(c.input, 'p');
  assert.match(c.args[c.args.indexOf('--settings') + 1], /PreToolUse/);
  assert.deepEqual(JSON.parse(c.env.VS3D_ALLOW), ['/a']);
  const x = codex.command({ prompt: 'p', sessionId: 's2', model: 'm' });
  const args = x.args.slice(x.args.indexOf('exec'));
  assert.deepEqual(args.slice(0, 2), ['exec', 'resume']);
  assert.ok(args.includes('sandbox_mode="workspace-write"'));
  assert.deepEqual(args.slice(-2), ['s2', '-']);
  assert.ok(!codex.command({ prompt: 'p' }).args.includes('resume'));
  assert.equal(x.env.CDP_NO_SANDBOX, '1');     // 沙箱裡的 snap／ui-check：core 的 cdp.mjs 改用 --no-sandbox
});

test('角色指派的優先順序', () => {
  const ws = { defaultCli: 'claude', roles: { plan: { model: 'opus' } } };
  const sj = { roles: { fix: { cli: 'codex', model: 'gpt-x' } } };
  assert.deepEqual(resolveRole('plan', { workspaceSettings: ws, studioJson: sj }), { cli: 'claude', model: 'opus', effort: 'high' });
  assert.deepEqual(resolveRole('build', { workspaceSettings: ws, studioJson: sj }), { cli: 'claude', model: 'opus', effort: 'high' });
  assert.deepEqual(resolveRole('fix', { workspaceSettings: ws, studioJson: sj }), { cli: 'codex', model: 'gpt-x', effort: '' });
  // 單次指定 --cli codex：所有角色改用 codex，模型名稱不沿用 claude 的
  assert.deepEqual(resolveRole('plan', { workspaceSettings: ws, studioJson: sj, override: { cli: 'codex', roles: {} } }), { cli: 'codex', model: '', effort: '' });
  assert.deepEqual(resolveRole('plan', { workspaceSettings: ws, override: { roles: parseRoleOverrides('plan=haiku') } }).model, 'haiku');
  // 渲染與細節補強預設交給 Codex gpt-6-astra；這次指定 --cli claude 時跟著改用 Claude 的預設模型
  assert.deepEqual(resolveRole('render', {}), { cli: 'codex', model: 'gpt-6-astra', effort: 'high' });
  assert.deepEqual(resolveRole('render', { override: { cli: 'claude', roles: {} } }), { cli: 'claude', model: 'opus', effort: 'high' });
  assert.deepEqual(resolveRole('render', { studioJson: { roles: { render: { cli: 'claude' } } } }), { cli: 'claude', model: 'opus', effort: 'high' });
  // 專案 studio.json 的 defaultCli（vs3d new --cli codex）：resume 沒帶 --cli 也沿用
  assert.deepEqual(resolveRole('plan', { workspaceSettings: ws, studioJson: { defaultCli: 'codex' } }), { cli: 'codex', model: '', effort: '' });
  // 推理強度：Claude 的主要角色預設 high（enrich 不設）；工作區、專案、命令列照樣可以蓋過，寫空字串＝用 CLI 預設
  for (const r of ['plan', 'build', 'fix', 'review', 'optics']) assert.equal(resolveRole(r, {}).effort, 'high', r);
  assert.deepEqual(resolveRole('enrich', {}), { cli: 'claude', model: 'sonnet', effort: '' });
  assert.equal(resolveRole('build', { workspaceSettings: { roles: { build: { effort: 'medium' } } } }).effort, 'medium');
  assert.equal(resolveRole('build', { workspaceSettings: { roles: { build: { effort: 'medium' } } }, studioJson: { roles: { build: { effort: 'xhigh' } } } }).effort, 'xhigh');
  assert.equal(resolveRole('build', { studioJson: { roles: { build: { effort: '' } } } }).effort, '');
  assert.equal(resolveRole('review', { override: { roles: { review: { effort: 'low' } } } }).effort, 'low');
  assert.deepEqual(parseRoleOverrides('render=codex:gpt-5'), { render: { cli: 'codex', model: 'gpt-5' } });
  assert.throws(() => parseRoleOverrides('foo=x'));
});

test('問題檔驗證與選擇解析', () => {
  const ok = validateQuestion({ id: 'a-1', header: '一二三四五六七八九十十一十二十三', question: '?', options: [{ label: 'x' }, { label: 'y' }], recommended: 5 });
  assert.equal(ok.errors.length, 0); assert.equal(ok.q.header.length, 12); assert.equal(ok.q.recommended, null);
  assert.ok(validateQuestion({ id: 'bad id', question: '', options: [{ label: 'x' }] }).errors.length >= 3);
  const q = ok.q;
  assert.deepEqual(parseChoice(q, '2'), { choices: [1], text: '' });
  assert.equal(parseChoice(q, '0'), null);
  assert.deepEqual(parseChoice(q, '改用第三種'), { choices: [], text: '改用第三種' });
  assert.throws(() => parseChoice(q, '1,2'));
  assert.deepEqual(parseChoice({ ...q, multiSelect: true }, '1, 2').choices, [0, 1]);
});

test('提案選「要修改」：意見只留在 answers，不寫進「已拍板事項」', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-q-')), J = { answers: join(dir, 'a'), agents: join(dir, 'AGENTS.md') };
  const before = '# T\n\n## 已拍板事項\n\n（說明）\n';
  writeFileSync(J.agents, before);
  const q = { id: 'vs3d-proposal-r1', header: '確認提案', question: '開始嗎？', options: [{ label: '確認，開始開發' }, { label: '要修改', record: false }] };
  const a = recordAnswer(J, q, { choices: [1], note: '托叉太厚\n要重算' });
  assert.equal(readFileSync(J.agents, 'utf8'), before);
  assert.equal(JSON.parse(readFileSync(join(J.answers, 'vs3d-proposal-r1.json'), 'utf8')).note, '托叉太厚\n要重算');
  assert.match(formatAnswers([a]), /要修改\n  補充：托叉太厚/);
  recordAnswer(J, q, { choices: [0] });
  assert.match(readFileSync(J.agents, 'utf8'), /確認提案\*\*：確認，開始開發/);
  rmSync(dir, { recursive: true, force: true });
});

test('回答寫進 AGENTS.md「已拍板事項」', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-q-'));
  const J = { questions: join(dir, 'q'), answers: join(dir, 'a'), agents: join(dir, 'AGENTS.md') };
  writeFileSync(J.agents, '# T\n\n## 已拍板事項\n\n（說明）\n\n## 其他\n\n內容\n');
  const q = { id: 'site-1', header: '站位', question: '?', options: [{ label: '左邊' }, { label: '右邊' }] };
  recordAnswer(J, q, { choices: [1], note: '靠牆' });
  const md = readFileSync(J.agents, 'utf8');
  assert.match(md, /## 已拍板事項\n\n（說明）\n- \*\*站位\*\*：右邊（靠牆）/);
  assert.match(md, /\n\n## 其他\n\n內容\n$/);
  assert.equal(appendToSection('# x\n', '## 已拍板事項', '- a'), '# x\n\n## 已拍板事項\n\n- a\n');
  assert.equal(loadQuestions(J).list.length, 0);
  rmSync(dir, { recursive: true, force: true });
});

test('check.mjs 輸出解析', () => {
  const out = ['✓ P · imports  16 個模組  (0.0 s)', '✗ P · scene  {"ok":false}  (0.4 s)', '     A ↔ B 0.5 mm', '     C', '✗ P · tools/verify.mjs  exit 1  (0.1 s)', '', '1/3 通過'].join('\n');
  const rows = parseCheckOutput(out);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1].detail, ['A ↔ B 0.5 mm', 'C']);
  assert.equal(rows[2].check, 'tools/verify.mjs');
});

test('寫檔關卡：允許、拒絕、暫存目錄', () => {
  // 路徑只做比對、不必存在；不能放在系統暫存目錄底下（那裡一律允許）
  const guard = join(STUDIO, 'lib', 'guard.mjs'), root = process.platform === 'win32' ? 'D:\\vs3d-guard-test' : '/vs3d-guard-test';
  const call = (file, allow, deny = []) => {
    const r = spawnSync(process.execPath, [guard], { input: JSON.stringify({ cwd: root, tool_name: 'Write', tool_input: { file_path: file } }), env: { ...process.env, VS3D_ALLOW: JSON.stringify(allow), VS3D_DENY: JSON.stringify(deny) }, encoding: 'utf8' });
    return r.stdout.includes('"deny"') ? 'deny' : 'allow';
  };
  assert.equal(call(join(root, 'p', 'a.js'), [join(root, 'p')]), 'allow');
  assert.equal(call(join(root, 'core', 'a.js'), [join(root, 'p')]), 'deny');
  assert.equal(call(join(root, 'p', 'AGENTS.md'), [join(root, 'p')], [join(root, 'p', 'AGENTS.md')]), 'deny');
  assert.equal(call(join(tmpdir(), 'x.txt'), [join(root, 'p')]), 'allow');
  assert.equal(call(join(root, 'core', 'a.js'), []), 'allow');                 // 沒設定就不限制
});

test('scheduleDiffSummary：總長、新增事件、事件時刻位移分段（位移量不只一種時提醒）', () => {
  const ev = (t, l) => [t, l, 1];
  const base = { variants: [{ variant: '預設', total: 100, events: [ev(0, '上料'), ev(10, '定位 H1'), ev(20, '定位 H2'), ev(40, '換刀'), ev(60, '焊接')] }] };
  const only = { ok: true, variants: [{ variant: '預設', total: 115, events: [ev(0, '上料'), ev(10, '方向掃描'), ev(25, '定位 H1'), ev(35, '定位 H2'), ev(55, '換刀'), ev(75, '焊接')] }] };
  let s = scheduleDiffSummary(base, only);
  assert.match(s[0], /100 → 115 s（\+15\.00 s）/); assert.match(s[1], /新增事件 1 筆：方向掃描＠1/);
  assert.match(s[2], /事件時刻位移 2 段/); assert.doesNotMatch(s[2], /不只一種/);
  const extra = { ok: true, variants: [{ variant: '預設', total: 118, events: [ev(0, '上料'), ev(10, '方向掃描'), ev(25, '定位 H1'), ev(35, '定位 H2'), ev(58, '換刀'), ev(78, '焊接')] }] };
  s = scheduleDiffSummary(base, extra);
  assert.match(s.at(-1), /40 s「換刀」起 2 筆位移 \+18 s/); assert.match(s.at(-1), /位移量不只一種/);
});

test('beginSegment2：第一段的審查結果收到 reviews/seg1/（第二段從 1 重新編號，不會蓋掉）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'seg2-')), J = { studio: dir };
  try {
    mkdirSync(join(dir, 'reviews'), { recursive: true });
    for (const f of ['review-1.json', 'review-2.json', 'deck-1.json']) writeFileSync(join(dir, 'reviews', f), '{}');
    const st = { round: 9, segments: {} }; beginSegment2(st, J);
    assert.equal(st.segment, 2); assert.equal(st.reviews, 0);
    assert.deepEqual(readdirSync(join(dir, 'reviews', 'seg1')).sort(), ['review-1.json', 'review-2.json']);
    assert.ok(existsSync(join(dir, 'reviews', 'deck-1.json')) && !existsSync(join(dir, 'reviews', 'review-1.json')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('archiveReviews：修改指令前把這一段的審查結果收起來（審查從 1 重新編號，不會蓋掉）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'arch-')), J = { studio: dir };
  try {
    assert.equal(archiveReviews(J, 'x'), 0);
    mkdirSync(join(dir, 'reviews'), { recursive: true });
    for (const f of ['review-1.json', 'deck-2.json']) writeFileSync(join(dir, 'reviews', f), '{}');
    assert.equal(archiveReviews(J, 'seg2-before-change-r34'), 1);
    assert.deepEqual(readdirSync(join(dir, 'reviews')).sort(), ['deck-2.json', 'seg2-before-change-r34']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('第一段結束的效能：取最後一次守門量測，整批還原時用補強前基準；第二段審查附效能比較', () => {
  const dir = mkdtempSync(join(tmpdir(), 'seg1perf-')), J = { studio: dir }, P = f => join(dir, 'render', f);
  const perf = (calls, fps) => JSON.stringify({ max: { triangles: calls * 150, calls, geometries: 500 }, phoneFps: fps });
  try {
    assert.equal(saveSeg1Perf(J), null, '沒有補強量測就不存');
    mkdirSync(join(dir, 'render'), { recursive: true });
    writeFileSync(P('base-perf.json'), perf(700, 50)); writeFileSync(P('perf-9.json'), perf(820, 44)); writeFileSync(P('perf-16.json'), perf(834, 42.5));
    const st = { round: 19, segments: {}, render: { result: 'accepted' } }; beginSegment2(st, J);
    let s = JSON.parse(readFileSync(join(dir, 'segment2', 'seg1-perf.json'), 'utf8'));
    assert.deepEqual([s.max.calls, s.phoneFps, s.from], [834, 42.5, 'render/perf-16.json']);
    saveSeg1Perf(J, { render: { result: 'reverted' } });
    s = JSON.parse(readFileSync(join(dir, 'segment2', 'seg1-perf.json'), 'utf8'));
    assert.deepEqual([s.max.calls, s.from], [700, 'render/base-perf.json']);
    // 審查提示：表格＋超出預算的警告，交給審查判斷
    const base = { max: { triangles: 123524, calls: 834, geometries: 500 }, phoneFps: 42.5 }, now = { max: { triangles: 508396, calls: 3539, geometries: 2129 }, phoneFps: 14.8 };
    const note = perfReviewNote(comparePerf(base, now), base, now);
    assert.match(note, /\| draw call（各視角最大） \| 834 \| 3539 \| 4\.24 倍 \|/);
    assert.match(note, /手機幀率 42\.5 → 14\.8 fps/); assert.match(note, /只警告、不擋流程/); assert.match(note, /batchScene/);
    assert.equal(perfReviewNote({ fails: [], notes: [] }, null, now), '');
    assert.match(perfReviewNote(comparePerf(base, base), base, base), /沒有超出預算/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('續跑時附意見：開發到審查之間回到開發角色，提示帶上意見；還沒開發或已完成時說明原因', () => {
  for (const stage of ['build', 'check', 'fix', 'self-review', 'review', 'review-fix']) {
    const s = { stage, buildStarted: true, reviewData: { must: [1] }, streak: { x: 2 } };
    assert.equal(attachResumeNote(s, '節拍改回 50%'), null);
    assert.deepEqual([s.stage, s.resumeNote, s.reviewData], ['build', '節拍改回 50%', null]);
  }
  assert.match(attachResumeNote({ stage: 'done', buildStarted: true }, 'x'), /change/);
  const early = { stage: 'plan' };
  assert.match(attachResumeNote(early, 'x'), /plan/); assert.equal(early.stage, 'plan');
  assert.match(attachResumeNote({ stage: 'build' }, 'x'), /開發開始後/);
  assert.match(resumeBuildPrompt(1, '節拍改回 50%'), /照下面的意見修改[\s\S]*第一段[\s\S]*節拍改回 50%/);
  assert.match(resumeBuildPrompt(2), /中斷了[\s\S]*第二段/);
});
