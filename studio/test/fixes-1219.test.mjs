// 2026-12-19 巡檢（studio）修正的回歸測試：本庫模式的角色範圍不還原使用者的改動、BOM 匯出再匯入保留鎖定版本與覆寫、
// 送檔不讓伺服器當掉、/files/ 的路徑穿越、Host 標頭（DNS rebinding）、--auto-approve／--pick 續跑沿用、
// 流程分支從基準分支開、probe 不在本庫跑、帳號檔被命令列改過要重讀、Codex 的網路搜尋紀錄、先拿鎖再改狀態、
// 取消排隊的補全工作、abort listener、Codex 的 --skip-git-repo-check、回答 API。
//   node --test studio/test/fixes-1219.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync, cpSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { request } from 'node:http';
import { spawnSync } from 'node:child_process';
import { getEventListeners } from 'node:events';
import { STUDIO, REPO, git } from '../lib/util.mjs';
import { projectPaths, paths, setReadOnly, initWorkspace } from '../lib/workspace.mjs';
import { enforceRoleScope, loadState } from '../lib/loop.mjs';
import * as repoGit from '../lib/repo.mjs';
import { openPartsDb } from '../lib/partsdb.mjs';
import { importBom, bomToJson } from '../lib/assess.mjs';
import { startUi, hostName, allowedHostSet } from '../lib/server.mjs';
import { createAuth } from '../lib/auth.mjs';
import { isolationProbe } from '../lib/probe.mjs';
import { codex } from '../lib/adapters/codex.mjs';
import { claude } from '../lib/adapters/claude.mjs';
import { runAgent } from '../lib/adapters/index.mjs';
import { webLeaks } from '../lib/web-policy.mjs';

const temp = async (fn, prefix = 'vs3d-1219-') => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try { return await fn(dir); } finally { for (const d of [paths(dir).core, paths(dir).pristine]) try { setReadOnly(d, false); } catch { } rmSync(dir, { recursive: true, force: true }); }
};
const commit = (root, msg) => { git(root, ['add', '-A']); git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', msg]); };
// 最小的「本庫」：core/VERSION＋project-site/（isRepo 的條件），不複製整個 core
function miniRepo(root, sites = ['Demo']) {
  mkdirSync(join(root, 'core'), { recursive: true }); writeFileSync(join(root, 'core', 'VERSION'), '9.9.9\n');
  writeFileSync(join(root, 'AGENTS.md'), '# 根目錄規則\n');
  writeFileSync(join(root, '.gitignore'), 'TEMP/\n/project-site/*/.studio/\n/project-site/*/TEMP/\n');
  for (const s of sites) {
    const d = join(root, 'project-site', s); mkdirSync(join(d, 'web'), { recursive: true });
    writeFileSync(join(d, 'project.json'), JSON.stringify({ title: s })); writeFileSync(join(d, 'AGENTS.md'), `# ${s}\n`);
    writeFileSync(join(d, 'studio.json'), '{}\n'); writeFileSync(join(d, 'web', 'a.txt'), 'a\n');
  }
  git(root, ['init', '-q', '-b', 'main']); git(root, ['config', 'core.autocrlf', 'false']);
  commit(root, 'init');
}

// ---------------------------------------------------------------- 1. 本庫模式的角色範圍
test('角色範圍（本庫）：別人同時改的檔不算越界、不寫回；代理改的保護檔照樣寫回；沒有併改偵測時只警告不寫回', () => temp(root => {
  miniRepo(root);
  const J = projectPaths(root, 'Demo'), head = repoGit.head(J), rd = f => readFileSync(join(J.dir, f), 'utf8');
  // build：使用者改 AGENTS.md（edits.others），代理改 studio.json（保護檔）
  writeFileSync(join(J.dir, 'AGENTS.md'), '# Demo\n使用者正在寫的拍板\n');
  writeFileSync(join(J.dir, 'studio.json'), '{"roles":{"build":{"model":"x"}}}\n');
  let v = enforceRoleScope('build', J, head, { others: ['AGENTS.md'], conflicts: [], touched: ['studio.json'] });
  assert.match(rd('AGENTS.md'), /使用者正在寫的拍板/, '使用者的改動不能被寫回');
  assert.equal(rd('studio.json'), '{}\n', '代理改的保護檔要寫回');
  assert.deepEqual(v.map(x => [x.path, x.restored]), [['studio.json', true]]);
  // plan：使用者在 web/ 新增檔案（others）不能被刪；代理在範圍外新增的要移除
  writeFileSync(join(J.dir, 'web', 'user.txt'), '使用者的檔\n'); writeFileSync(join(J.dir, 'web', 'agent.txt'), '代理越界\n');
  v = enforceRoleScope('plan', J, head, { others: ['AGENTS.md', 'web/user.txt'], conflicts: [], touched: ['web/agent.txt'] });
  assert.ok(existsSync(join(J.dir, 'web', 'user.txt')), '使用者新增的檔不能被 rmSync');
  assert.ok(!existsSync(join(J.dir, 'web', 'agent.txt')));
  assert.deepEqual(v.map(x => x.path), ['web/agent.txt']);
  // 代理和使用者都改了（conflicts）：只記錄、不寫回（這一輪本來就轉成提問）
  writeFileSync(join(J.dir, 'CLAUDE.md'), '兩邊都改\n');
  v = enforceRoleScope('build', J, head, { others: ['AGENTS.md', 'web/user.txt'], conflicts: ['CLAUDE.md'], touched: ['CLAUDE.md'] });
  assert.equal(rd('CLAUDE.md'), '兩邊都改\n'); assert.deepEqual(v.map(x => [x.path, x.restored, !!x.warnOnly]), [['CLAUDE.md', false, true]]);
  // 沒有併改偵測結果：分不出是誰改的，全部只警告
  v = enforceRoleScope('review', J, head, null);
  assert.ok(v.length >= 3 && v.every(x => !x.restored && x.warnOnly), JSON.stringify(v));
  assert.match(rd('AGENTS.md'), /使用者正在寫的拍板/); assert.ok(existsSync(join(J.dir, 'web', 'user.txt')));
}));

// ---------------------------------------------------------------- 2. BOM 匯出再匯入
test('BOM：匯出成 bom.json 再匯入，保留鎖定的元件版本、單價覆寫、外幣、備註、不在場景、自訂名稱；不能藉匯入升級', () => {
  const db = openPartsDb(':memory:');
  try {
    const cam = db.createPart({ name: '相機', model: 'C1' }); db.addPrice(cam.id, { unit_price: 20000, grade: 'A' });
    const lens = db.createPart({ name: '鏡頭', model: 'L1' }); db.addPrice(lens.id, { unit_price: 5000, grade: 'B' });
    importBom(db, 'P', { items: [
      { line: '3-01', section: '3 視覺', ref: cam.code, qty: 2 },
      { line: '3-02', section: '3 視覺', ref: lens.code, qty: 1 },
      { line: '4-01', section: '4 治具', custom: true, name: '定位治具', qty: 1, estimate: 300, currency: 'usd', grade: 'B' },
      { line: '6-01', section: '6 工程', labor: 'eng', name: '機構設計', qty: 10, estimate: 9000 },
    ] });
    const L = () => Object.fromEntries(db.bom.get('P').lines.map(l => [l.line, l]));
    const locked = L()['3-01'].part_version;
    assert.equal(L()['4-01'].currency, 'USD', '匯入時客製件的幣別要沿用');
    const it = L()['3-01'].id;
    db.bom.updateItem(it, { unit_price: 18000, note: '議價後', no_scene: true, name: '主相機' });
    db.bom.updateItem(L()['3-02'].id, { nature: 'option' });
    db.addPrice(cam.id, { unit_price: 25000, grade: 'A' });           // 元件出新版
    assert.ok(db.findByCode(cam.code).version > locked, '加價格會升版');
    const json = bomToJson(db, 'P'), row = json.items.find(x => x.line === '3-01');
    assert.deepEqual([row.part_version, row.unit_price, row.note, row.no_scene, row.name], [locked, 18000, '議價後', true, '主相機']);
    const before = db.bom.get('P').summary.total;
    importBom(db, 'P', json);
    const l = L();
    assert.equal(l['3-01'].part_version, locked, '重新匯入不能變成自動升級');
    assert.deepEqual([l['3-01'].price, l['3-01'].source, l['3-01'].note, l['3-01'].no_scene, l['3-01'].name], [18000, 'override', '議價後', true, '主相機']);
    assert.equal(l['3-02'].nature, 'option');
    assert.deepEqual([l['4-01'].currency, l['4-01'].price, l['4-01'].grade], ['USD', 300, 'B'], 'USD 客製件不能變成新台幣');
    assert.deepEqual([l['6-01'].price, l['6-01'].source], [9000, 'labor-override']);
    assert.equal(db.bom.get('P').summary.total, before, '總計不變');
    assert.equal(db.bom.newVersions('P').length, 1, '新版仍然只是提示');
    assert.equal(db.bom.get('P').upgrades.length, 0, '沒有升級紀錄');
    // 代理把同一行的 part_version 改成最新版：照樣沿用原本鎖定的（升級要走 /bom/upgrade）
    const bumped = { items: json.items.map(x => x.line === '3-01' ? { ...x, part_version: db.findByCode(cam.code).version } : x) };
    importBom(db, 'P', bumped); assert.equal(L()['3-01'].part_version, locked);
    // 換成別的元件：鎖新元件目前的版本
    importBom(db, 'P', { items: json.items.map(x => x.line === '3-01' ? { ...x, ref: lens.code } : x) });
    assert.equal(L()['3-01'].code, lens.code); assert.equal(L()['3-01'].part_version, db.findByCode(lens.code).version);
  } finally { db.close(); }
});

// ---------------------------------------------------------------- 3、4、5、13、17. 伺服器
const call = (port, path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, fail) => {
  const data = body == null ? null : JSON.stringify(body);
  const q = request({ host: '127.0.0.1', port, path, method, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers } },
    r => { let b = ''; r.on('data', d => { b += d; }); r.on('end', () => ok({ status: r.statusCode, body: b })); });
  q.on('error', fail); q.end(data);
});

test('伺服器：送檔不存在不會讓行程結束、/files/ 的 ..%2F 穿越、Host 標頭、回答 API 重送與空答案、取消排隊的補全工作', () => temp(async dir => {
  // 工作區的專案（手動建：projects/<名稱>/studio.json）
  const pj = join(dir, 'projects', 'Demo');
  for (const d of ['TEMP', 'docs', '.studio/logs', '.studio/questions', '.studio/plan']) mkdirSync(join(pj, d), { recursive: true });
  writeFileSync(join(pj, 'studio.json'), '{}'); writeFileSync(join(pj, 'AGENTS.md'), '# Demo\n\n## 已拍板事項\n');
  writeFileSync(join(pj, 'TEMP', 'a.txt'), 'ok'); writeFileSync(join(pj, '.studio', 'client-names.txt'), '秘密名稱\n'); writeFileSync(join(pj, '.studio', 'logs', 'r.jsonl'), '{}');
  for (const id of ['q1', 'q2']) writeFileSync(join(pj, '.studio', 'questions', `${id}.json`), JSON.stringify({ id, header: id, question: '選哪個？', options: [{ label: '甲', description: 'a' }, { label: '乙', description: 'b' }], recommended: 0 }));
  // 元件與附件：附件的內容檔刪掉（模擬 files/ 被搬走）
  const dbFile = join(dir, 'studio.db'), db = openPartsDb(dbFile);
  const part = db.createPart({ name: '相機', model: 'C9' }), f = db.addFile(part.id, { name: 'spec.pdf', data: Buffer.from('%PDF') });
  rmSync(join(dir, 'files', f.sha256)); db.close();
  const ui = await startUi(dir, { port: 0, log: () => {}, partsDb: dbFile, authFile: join(dir, 'users.json') });
  const port = ui.server.address().port, get = p => call(port, p);
  try {
    // 3. 附件的內容檔不見了：404，伺服器還活著
    assert.equal((await get(`/api/parts/${part.id}/files/${f.id}`)).status, 404);
    assert.equal((await get('/api/info')).status, 200, '伺服器沒有因為讀檔失敗而結束');
    // 5. /files/：只開放 TEMP、docs、.studio/plan|reviews|render；decode 後的 ../ 不能繞過
    assert.equal((await get('/files/Demo/TEMP/a.txt')).body, 'ok');
    for (const p of ['/files/Demo/TEMP/..%2F.studio%2Fclient-names.txt', '/files/Demo/TEMP/..%5C.studio%5Cclient-names.txt', '/files/Demo/docs/..%2F.studio/logs/r.jsonl',
      '/files/Demo/.studio%2Fplan%2F..%2Fclient-names.txt', '/files/Demo/docs', '/files/Demo/TEMP/nope.txt', '/files/Demo/TEMP/%E0%A4%A', '/files/Demo/TEMP/C:%5Cx'])
      assert.equal((await get(p)).status, 404, p);
    assert.equal((await get('/api/info')).status, 200, '壞掉的 %xx 也不會讓行程結束');
    // 4. Host：別的網域（DNS rebinding）一律 421；本機名稱可以
    assert.equal((await call(port, '/api/projects', { headers: { Host: `evil.example:${port}` } })).status, 421);
    assert.equal((await call(port, '/api/projects', { method: 'POST', headers: { Host: 'evil.example', Origin: 'http://evil.example' }, body: { id: 'X' } })).status, 421);
    assert.equal((await call(port, '/api/info', { headers: { Host: `localhost:${port}` } })).status, 200);
    assert.equal((await call(port, '/api/info', { headers: { Host: `[::1]:${port}` } })).status, 200);
    assert.equal((await call(port, '/core/catalog/', { headers: { Host: 'evil.example' } }).catch(() => ({ status: 0 }))).status, 421);
    const pv = await new Promise(ok => request({ host: '127.0.0.1', port: ui.previewPort, path: '/', headers: { Host: 'evil.example' } }, r => { r.resume(); ok(r.statusCode); }).end());
    assert.equal(pv, 421, '預覽的 port 也擋');
    // 17. 回答 API：沒選也沒寫 400、編號超出 400、重送 409，AGENTS.md 只記一行
    const answer = body => call(port, '/api/projects/Demo/answer', { method: 'POST', body });
    assert.equal((await answer({ qid: 'q1', choices: [] })).status, 400);
    assert.equal((await answer({ qid: 'q1', choices: [5] })).status, 400);
    //   有設計提案沒處理：回答會自動續跑，所以先擋，答案也不記下來
    const pf = join(pj, '.studio', 'machine', 'proposal.json'); mkdirSync(join(pf, '..'), { recursive: true }); writeFileSync(pf, JSON.stringify({ id: 'p1', status: 'ops', ops: [] }));
    assert.equal((await answer({ qid: 'q1', choices: [1] })).status, 409); assert.ok(!readFileSync(join(pj, 'AGENTS.md'), 'utf8').includes('<!-- q1 -->')); rmSync(pf);
    assert.equal((await answer({ qid: 'q1', choices: [1] })).status, 200);
    assert.equal((await answer({ qid: 'q1', choices: [0] })).status, 409);
    assert.equal(readFileSync(join(pj, 'AGENTS.md'), 'utf8').split('<!-- q1 -->').length - 1, 1, '重送不會多記一行');
    // 13. 取消排隊中的補全工作：工作改成失敗，不會永遠「排隊中」
    //   先讓佇列有一筆執行中的（子程序在載入額外的介面卡時停住），補全才會排在後面
    const hang = join(dir, 'hang.mjs'); writeFileSync(hang, 'export const adapters = {};\nawait new Promise(r => setTimeout(r, 120000));\n');
    const prev = process.env.VS3D_EXTRA_ADAPTERS; process.env.VS3D_EXTRA_ADAPTERS = hang;
    try { ui.runner.start('status', 'busy', [], { name: 'Demo', root: dir }); } finally { if (prev == null) delete process.env.VS3D_EXTRA_ADAPTERS; else process.env.VS3D_EXTRA_ADAPTERS = prev; }
    const job = JSON.parse((await call(port, `/api/parts/${part.code}/enrich`, { method: 'POST', body: { fields: [] } })).body);
    assert.equal(job.status, 'queued');
    const q = ui.runner.queue.find(x => x.id === `enrich:${part.code}`); assert.ok(q, '補全排在執行中的那筆後面');
    assert.equal((await call(port, `/api/queue/${q.qid}`, { method: 'DELETE' })).status, 200);
    const after = JSON.parse((await get(`/api/enrich/${job.id}`)).body);
    assert.equal(after.status, 'failed'); assert.match(after.error, /取消/);
  } finally { ui.close(); }
}));

test('Host 標頭解析與允許清單：本機名稱固定可以；開放給區網時加上主機名稱與網卡位址；--allow-host 另外加', () => {
  assert.deepEqual(['LocalHost:8780', '127.0.0.1', '[::1]:80', '::1', 'studio-host.corp.', ''].map(hostName), ['localhost', '127.0.0.1', '::1', '::1', 'studio-host.corp', '']);
  const local = allowedHostSet('127.0.0.1');
  assert.ok(local.has('localhost') && local.has('127.0.0.1') && local.has('::1') && !local.has('evil.example'));
  const lan = allowedHostSet('0.0.0.0', ['Studio-Host.corp']);
  assert.ok(lan.has('studio-host.corp') && lan.has('127.0.0.1') && !lan.has('0.0.0.0') && !lan.has('evil.example'));
});

// ---------------------------------------------------------------- 6、12. 命令列：--auto-approve 續跑沿用、先拿鎖再改狀態
const vs3d = (ws, env, ...args) => spawnSync(process.execPath, [join(STUDIO, 'vs3d.mjs'), ...args, '--workspace', ws, '--cli', 'fake', '--no-wait'],
  { encoding: 'utf8', env: { ...process.env, VS3D_EXTRA_ADAPTERS: join(STUDIO, 'test', 'fake-adapters.mjs'), VS3D_DB: join(ws, 'studio.db'), ...env } });

test('命令列：new --auto-approve 回答問題後續跑（不帶參數）也不再問提案；別的 vs3d 拿著鎖時不先改狀態', () => temp(async ws => {
  let r = vs3d(ws, {}, 'new', 'Demo', '--prompt', '輸送帶＋工作台', '--auto-approve');
  assert.equal(r.status, 10, r.stdout + r.stderr);                 // 規劃先問一題
  const J = projectPaths(ws, 'Demo');
  assert.deepEqual(loadState(J).flowOpts, { autoApprove: true });
  r = vs3d(ws, {}, 'answer', 'Demo', 'site-1', '1'); assert.equal(r.status, 0, r.stdout + r.stderr);
  // 續跑不帶 --auto-approve：提案寫好後直接進開發（第 3 輪碰到輪數上限停下，省掉檢查的時間）
  r = vs3d(ws, {}, 'resume', 'Demo', '--max-rounds', '2');
  const s = loadState(J);
  assert.equal(s.stage, 'build', r.stdout + r.stderr);
  assert.ok(!readdirSync(J.questions).some(f => f.startsWith('vs3d-proposal')), '沒有再出確認提案的卡片');
  // 12. 鎖被別的（還活著的）vs3d 拿著：review 要在改 state.json 之前就停下
  writeFileSync(J.state, JSON.stringify({ ...s, stage: 'done', flow: null }));
  writeFileSync(join(paths(ws).app, 'run.lock'), JSON.stringify({ pid: process.pid, project: 'Other', at: 'now' }));
  r = vs3d(ws, {}, 'review', 'Demo');
  assert.equal(r.status, 2); assert.match(r.stderr, /工作區正在執行專案 Other/);
  assert.equal(loadState(J).stage, 'done'); assert.equal(loadState(J).flow, null, '拿不到鎖時狀態不能先被改掉');
  rmSync(join(paths(ws).app, 'run.lock'));
}));

// ---------------------------------------------------------------- 7. 流程分支的基準
test('本庫模式：停在別站的 vs3d 分支時，新流程從 main 開；追蹤檔有未提交改動或 main 上沒有這一站就停下、不切換', () => temp(root => {
  miniRepo(root, ['Alpha', 'Beta']);
  const JA = projectPaths(root, 'Alpha'), JB = projectPaths(root, 'Beta');
  // 上一站的流程停在 alpha/vs3d-…，有一個 commit 還沒合併；那個分支上另外有一個只在那裡的新站 Gamma
  git(root, ['switch', '-q', '-c', 'alpha/vs3d-change-1219-0000']);
  writeFileSync(join(JA.dir, 'web', 'a.txt'), 'alpha change\n');
  mkdirSync(join(root, 'project-site', 'Gamma'), { recursive: true }); writeFileSync(join(root, 'project-site', 'Gamma', 'project.json'), '{}');
  commit(root, 'alpha work'); const alphaCommit = repoGit.head(JA);
  // 有未提交的追蹤檔改動：停下，分支不變
  writeFileSync(join(root, 'AGENTS.md'), '# 根目錄規則\n使用者在改\n');
  assert.throws(() => repoGit.beginFlow(JB, 'change'), /未提交的追蹤檔改動[\s\S]*AGENTS\.md/);
  assert.equal(repoGit.branch(JB), 'alpha/vs3d-change-1219-0000');
  assert.match(readFileSync(join(root, 'AGENTS.md'), 'utf8'), /使用者在改/, '不 stash、不還原使用者的改動');
  writeFileSync(join(root, 'AGENTS.md'), '# 根目錄規則\n');
  // main 上沒有這一站：停下
  assert.throws(() => repoGit.beginFlow(projectPaths(root, 'Gamma'), 'change'), /還沒有這一站/);
  // 乾淨：從 main 開，新分支不含別站的 commit
  const br = repoGit.beginFlow(JB, 'change');
  assert.match(br, /^beta\/vs3d-change-/); assert.equal(repoGit.branch(JB), br);
  assert.equal(git(root, ['rev-parse', 'HEAD']).trim(), git(root, ['rev-parse', 'main']).trim());
  assert.throws(() => git(root, ['merge-base', '--is-ancestor', alphaCommit, 'HEAD']), '新分支不能疊在別站的 commit 上');
  // 新站的分支也一樣
  writeFileSync(join(JB.dir, 'web', 'b.txt'), 'beta\n'); commit(root, 'beta work');
  const nb = repoGit.beginNewSiteBranch(root, 'Delta');
  assert.match(nb, /^delta\/vs3d-new-/); assert.equal(git(root, ['rev-parse', 'HEAD']).trim(), git(root, ['rev-parse', 'main']).trim());
  // 不在 vs3d 分支上（例如自己的功能分支）：照舊從目前的 HEAD 開
  git(root, ['switch', '-q', '-c', 'feature/x']); writeFileSync(join(JB.dir, 'web', 'c.txt'), 'c\n'); commit(root, 'feature');
  const fb = repoGit.beginFlow(JB, 'review');
  assert.equal(git(root, ['rev-parse', 'HEAD']).trim(), git(root, ['rev-parse', 'feature/x']).trim(), fb);
}));

// ---------------------------------------------------------------- 8. probe 不在本庫跑
test('probe：本庫模式直接拒絕，不會把本庫的 core 設唯讀或覆蓋根目錄規則檔', () => temp(async root => {
  miniRepo(root);
  await assert.rejects(isolationProbe(root, 'Demo', { cli: 'claude', log: () => {} }), /只用於工作區/);
  assert.equal(readFileSync(join(root, 'AGENTS.md'), 'utf8'), '# 根目錄規則\n');
  assert.ok(!existsSync(join(root, 'TEMP', 'studio', 'run.lock')), '還沒拿鎖就拒絕');
}));

// ---------------------------------------------------------------- 9. 帳號檔被命令列改過
test('帳號：命令列（另一個程序）改了密碼或新增帳號，伺服器馬上認得；之後伺服器存檔也不會蓋掉', () => temp(dir => {
  const file = join(dir, 'users.json'), server = createAuth({ file });
  assert.equal(server.enabled(), false);
  createAuth({ file }).create({ name: 'boss', password: 'first-pass' });
  assert.equal(server.enabled(), true, '命令列建的帳號');
  const old = server.login('boss', 'first-pass').token;
  createAuth({ file }).update('boss', { password: 'second-pass' });      // vs3d users passwd
  assert.throws(() => server.login('boss', 'first-pass'), /帳號或密碼不對/);
  assert.equal(server.verify(old), null, '舊的 cookie 失效');
  server.login('boss', 'second-pass');
  createAuth({ file }).create({ name: 'amy', password: 'amy-pass-1' });     // vs3d users add
  server.update('boss', { display: '老闆' });                                // 介面存檔
  const fresh = createAuth({ file });
  assert.deepEqual(fresh.list().map(u => u.name).sort(), ['amy', 'boss'], '介面存檔沒有蓋掉命令列新增的帳號');
  fresh.login('boss', 'second-pass'); fresh.login('amy', 'amy-pass-1');
}));

// ---------------------------------------------------------------- 10. 上網紀錄
test('上網紀錄：Codex 的 web_search 項目會記成上網事件；比對用完整的查詢字串與網址（不是截短的畫面文字）', () => {
  const name = '某某精密工業股份有限公司', long = 'x'.repeat(150);
  const ev = codex.parse({ type: 'item.completed', item: { id: 'ws_1', type: 'web_search', query: `${long} ${name} 相機規格` } });
  assert.equal(ev.length, 1); assert.equal(ev[0].name, 'web_search'); assert.ok(ev[0].detail.length < ev[0].web.length);
  const ev2 = codex.parse({ type: 'item.completed', item: { id: 'ws_2', type: 'web_search', action: { type: 'open_page', url: `https://example.com/${name}` } } });
  assert.match(ev2[0].web, /example\.com/);
  const cl = claude.parse({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'WebSearch', input: { query: `${long} ${name}` } }] } });
  assert.ok(cl[0].detail.length <= 121 && !cl[0].detail.includes(name), '畫面文字截短了');
  const leaks = webLeaks([...ev, ...ev2, ...cl], [name]);
  assert.equal(leaks.length, 3, JSON.stringify(leaks));
  // 併改偵測：web_search 沒有結束事件，要當成唯讀工具，不能讓之後的查核點都被擋掉
  return temp(dir => {
    writeFileSync(join(dir, 'a.txt'), '1');
    const t = repoGit.createEditTracker(dir);
    t.on(ev[0]); writeFileSync(join(dir, 'a.txt'), '使用者改的');
    t.on({ kind: 'tool', name: 'Read', id: 'r1' });
    assert.deepEqual(t.finish().others, ['a.txt']);
  });
});

// ---------------------------------------------------------------- 14、16. 介面卡
test('runAgent：每一輪結束都拿掉 abort listener（同一個 signal 跑很多輪也不累積）；Codex 補全加 --skip-git-repo-check', async () => {
  const ac = new AbortController();
  const quick = { name: 'quick', parse: () => [], command: () => ({ cmd: process.execPath, args: ['-e', ''], input: '', env: {} }) };
  for (let i = 0; i < 3; i++) await runAgent(quick, { cwd: STUDIO, prompt: '', signal: ac.signal });
  assert.equal(getEventListeners(ac.signal, 'abort').length, 0);
  assert.ok(codex.command({ prompt: 'x', search: true, skipGitCheck: true }).args.includes('--skip-git-repo-check'));
  assert.ok(!codex.command({ prompt: 'x', search: true }).args.includes('--skip-git-repo-check'), '一般角色在專案的 git 庫裡，不加');
});
