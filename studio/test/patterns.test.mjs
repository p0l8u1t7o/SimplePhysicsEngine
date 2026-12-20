// 方案樣式庫（內部產品化 C3）：資料檢查、挑選、寫給代理的文件、提案的「採用樣式」檢查（假代理，不耗額度）
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { ADAPTERS } from '../lib/adapters/index.mjs';
import { adapters as fakeAdapters } from './fake-adapters.mjs';
import { initWorkspace, createProject, projectPaths, paths, setReadOnly } from '../lib/workspace.mjs';
import { runProject, loadState } from '../lib/loop.mjs';
import { recordAnswer, loadQuestions } from '../lib/questions.mjs';
import { TASK, handoff } from '../lib/prompts.mjs';
import { REPO } from '../lib/util.mjs';
import { loadPatterns, checkPatterns, rankPatterns, pickPatterns, writePatternsDoc, citedPattern, requestText } from '../lib/patterns.mjs';

Object.assign(ADAPTERS, fakeAdapters);

test('樣式資料：格式正確、引用的站都在本庫', () => {
  const list = loadPatterns();
  assert.ok(list.length >= 8);
  const stations = existsSync(join(REPO, 'project-site')) ? readdirSync(join(REPO, 'project-site')) : null;
  assert.deepEqual(checkPatterns(list, { stations }), []);
  // 本庫每一站至少被一個樣式引用（新站完成後記得補進樣式庫）。
  //   3D工作室正在規劃或開發的站（本機 .studio/state.json 的 stage 不是 done）還沒有可以寫進樣式的數字，先不算（2026-12-20：新建一站就讓測試失敗）；
  //   還沒合併進 main 的新站（本庫模式的流程分支）也不算：樣式庫在 main 上改，引用 main 沒有的站會讓 main 的檢查失敗
  if (stations) {
    const cited = new Set(list.flatMap(p => [...p.refs, ...p.cycle.examples.map(e => e.site)]));
    const inFlow = s => { try { return JSON.parse(readFileSync(join(REPO, 'project-site', s, '.studio', 'state.json'), 'utf8')).stage !== 'done'; } catch { return false; } };
    const onMain = s => { try { execFileSync('git', ['cat-file', '-e', `main:project-site/${s}/project.json`], { cwd: REPO, stdio: 'ignore' }); return true; } catch { return !hasMain; } };
    const hasMain = (() => { try { execFileSync('git', ['rev-parse', '--verify', '-q', 'main'], { cwd: REPO, stdio: 'ignore' }); return true; } catch { return false; } })();
    assert.deepEqual(stations.filter(s => existsSync(join(REPO, 'project-site', s, 'project.json')) && !cited.has(s) && !inFlow(s) && onMain(s)), []);
  }
  assert.ok(checkPatterns([{ id: 'Bad Id', keywords: ['A'] }]).length > 3);
});

test('挑選：依需求文字計分、決定性；studio.json 可以指定或關掉', () => {
  const t = 'SCARA 從料盤吸取葉片組裝到治具，再用伺服起子鎖附螺絲';
  const a = rankPatterns(t), b = rankPatterns(t);
  assert.deepEqual(a.map(p => [p.id, p.score]), b.map(p => [p.id, p.score]));
  assert.equal(a[0].id, 'small-assembly');
  assert.ok(a[0].hits.includes('鎖附'));
  assert.deepEqual(pickPatterns({ J: {}, text: t }).list.map(p => p.id), ['small-assembly']);
  assert.deepEqual(pickPatterns({ J: {}, text: '回收瓶在輸送帶上辨識後分揀到分流帶' }).list.map(p => p.id)[0], 'conveyor-sorting');
  assert.deepEqual(pickPatterns({ J: {}, text: '手臂沿焊道熔接焊條，再削平' }).list.map(p => p.id)[0], 'path-process');
  assert.deepEqual(pickPatterns({ J: {}, text: '一段完全無關的文字' }).list, []);
  const set = pickPatterns({ J: {}, studioJson: { patterns: ['lab-liquid', 'nope'] }, text: t });
  assert.deepEqual([set.how, set.list.map(p => p.id), set.unknown], ['set', ['lab-liquid'], ['nope']]);
  assert.equal(pickPatterns({ J: {}, studioJson: { patterns: false }, text: t }).how, 'off');
  assert.equal(pickPatterns({ J: {}, studioJson: { patterns: [] }, text: t }).how, 'off');
});

test('挑選用的文字：AGENTS.md 只取需求、規格摘要、已拍板事項（範本的通用規則不計分）', () => {
  const md = '# 標題\n\n一句說明\n\n本檔是這個子專案的規則；治具精度鎖附\n\n## 範圍\n\n- 治具 精度 鎖附 螺絲\n\n## 需求\n\n> 輸送帶分揀\n\n## 規格摘要\n\n- 節拍 2 s\n\n## 已拍板事項\n\n- **站位**：左邊\n';
  const t = requestText(md);
  assert.match(t, /一句說明/); assert.match(t, /輸送帶分揀/); assert.match(t, /站位/);
  assert.doesNotMatch(t, /治具|鎖附/);
  assert.equal(requestText('沒有章節的文字'), '沒有章節的文字');
});

test('寫給代理的文件：挑到的全文、其他一行、每個樣式另有全文；關掉時刪除', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-pat-')), J = { studio: join(dir, '.studio') };
  try {
    const ids = writePatternsDoc(J, pickPatterns({ J, text: '晶圓表面 AOI，明場與暗場掃描' }));
    assert.deepEqual(ids, ['aoi-fixed']);
    const md = readFileSync(join(J.studio, 'patterns.md'), 'utf8');
    assert.match(md, /## aoi-fixed：固定相機 AOI/);
    assert.match(md, /\*\*典型節拍\*\*：/);
    assert.match(md, /採用樣式：<id>/);
    assert.match(md, /- path-process：路徑加工/);            // 其他樣式一行
    assert.doesNotMatch(md, /## path-process/);
    assert.equal(readdirSync(join(J.studio, 'patterns')).length, loadPatterns().length);
    assert.match(readFileSync(join(J.studio, 'patterns', 'path-process.md'), 'utf8'), /## path-process/);
    // 沒挑到：仍寫清單，請代理自己選
    writePatternsDoc(J, { list: [], how: 'auto', unknown: [] });
    assert.match(readFileSync(join(J.studio, 'patterns.md'), 'utf8'), /沒有從需求挑出明顯符合的樣式/);
    writePatternsDoc(J, { list: [], how: 'off', unknown: [] });
    assert.ok(!existsSync(join(J.studio, 'patterns.md')) && !existsSync(join(J.studio, 'patterns')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('提案的採用樣式：認得 id、「無」與各種寫法；不存在的 id 當沒寫', () => {
  assert.equal(citedPattern('# 提案\n\n採用樣式：small-assembly（小件組裝）'), 'small-assembly');
  assert.equal(citedPattern('採用樣式: `aoi-fixed`'), 'aoi-fixed');
  assert.equal(citedPattern('**採用樣式：** 「heavy-handling」'), 'heavy-handling');
  assert.equal(citedPattern('採用樣式：無（這是能源服務，沒有接近的樣式）'), 'none');
  assert.equal(citedPattern('採用樣式：made-up'), null);
  assert.equal(citedPattern('沒有寫'), null);
});

test('提示：規劃任務要求寫採用樣式；交接摘要在有文件時列出', () => {
  assert.match(TASK.plan({ components: ['3d'] }), /提案開頭寫一行「採用樣式：<id>」/);
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-pat-')), J = { studio: join(dir, '.studio'), plan: join(dir, '.studio', 'plan') };
  try {
    assert.doesNotMatch(handoff({ J }), /方案樣式/);
    writePatternsDoc(J, pickPatterns({ J, text: '輸送帶分揀' }));
    assert.match(handoff({ J }), /方案樣式：`\.studio\/patterns\.md`/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

let ws;
after(() => { if (!ws) return; delete process.env.VS3D_DB; for (const d of [paths(ws).core, paths(ws).pristine]) setReadOnly(d, false); rmSync(ws, { recursive: true, force: true }); });

test('流程（假代理）：自動挑樣式寫進 .studio；提案沒寫採用樣式時請規劃角色補一次', async () => {
  ws = mkdtempSync(join(tmpdir(), 'vs3d-patws-'));
  process.env.VS3D_DB = join(ws, 'studio.db');
  initWorkspace(ws, { log: () => {} });
  await createProject(ws, { id: 'Pat', title: '測試樣式', prompt: 'SCARA 從料盤吸取葉片組裝到治具，再壓合' });
  const J = projectPaths(ws, 'Pat'), logs = [], log = s => logs.push(s);
  const opts = { override: { cli: 'fake', roles: {} }, full: false, shots: false, review: false, render: false, stage2: false, references: false, log };
  process.env.FAKE_NO_PATTERN = '1';
  try {
    let r = await runProject(ws, 'Pat', opts);
    assert.equal(r.status, 'waiting');
    assert.deepEqual(loadState(J).patterns, ['small-assembly']);
    assert.match(readFileSync(join(J.studio, 'patterns.md'), 'utf8'), /## small-assembly/);
    assert.ok(logs.some(l => /方案樣式（自動挑選）：small-assembly/.test(l)), logs.join('\n'));
    recordAnswer(J, loadQuestions(J).list[0], { choices: [0] });

    r = await runProject(ws, 'Pat', opts);            // 規劃寫提案（沒寫採用樣式）→ app 請補 → 提案確認卡片
    assert.equal(r.status, 'waiting'); assert.match(r.questions[0], /^vs3d-proposal/);
    const s = loadState(J);
    assert.equal(s.round, 3);                          // plan、plan（續接寫提案）、plan（補採用樣式）
    assert.equal(s.patternCited, 'conveyor-sorting');
    assert.ok(logs.some(l => /提案沒有寫採用哪個方案樣式/.test(l)), logs.join('\n'));
    assert.match(readFileSync(join(J.plan, 'proposal.md'), 'utf8'), /採用樣式：conveyor-sorting/);

    // studio.json 關掉樣式：文件刪除
    const sj = JSON.parse(readFileSync(J.studioJson, 'utf8'));
    writeFileSync(J.studioJson, JSON.stringify({ ...sj, patterns: false }));
    await runProject(ws, 'Pat', opts);
    assert.ok(!existsSync(join(J.studio, 'patterns.md')));
    assert.deepEqual(loadState(J).patterns, []);
  } finally { delete process.env.FAKE_NO_PATTERN; }
});
