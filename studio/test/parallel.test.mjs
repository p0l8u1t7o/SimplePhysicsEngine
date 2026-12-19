// 內部產品化 A5：多專案並行（部署版）。每個專案一把鎖、雜湊比對略過同時在跑或介面剛改過的專案、佇列同時跑 N 筆、
//   本庫的站一次一個；兩個專案的 vs3d 真的同時跑（子程序＋假代理），互不誤判越界；probe 自我測試照樣通過。
//   node --test studio/test/parallel.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, appendFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { STUDIO, git } from '../lib/util.mjs';
import { initWorkspace, createProject, projectPaths, paths, setReadOnly, acquireLock, projectBusy, touchProject, deleteProject } from '../lib/workspace.mjs';
import { snapshot, verifyAndRestore } from '../lib/isolation.mjs';
import { createRunner } from '../lib/runner.mjs';
import { cleanSystem, systemDefaults } from '../lib/settings.mjs';

let ws;
before(() => { ws = mkdtempSync(join(tmpdir(), 'vs3d-par-')); initWorkspace(ws, { log: () => {} }); });
after(() => { for (const d of [paths(ws).core, paths(ws).pristine]) try { setReadOnly(d, false); } catch { } rmSync(ws, { recursive: true, force: true }); });

const FAKE = { VS3D_EXTRA_ADAPTERS: join(STUDIO, 'test', 'fake-adapters.mjs') };
const vs3dArgs = (...args) => [join(STUDIO, 'vs3d.mjs'), ...args, '--workspace', ws, '--cli', 'fake', '--no-wait'];
const env = extra => ({ ...process.env, ...FAKE, VS3D_DB: join(ws, 'studio.db'), ...extra });
const vs3d = (extra, ...args) => spawnSync(process.execPath, vs3dArgs(...args), { encoding: 'utf8', env: env(extra) });
// 非同步跑（兩個同時跑）：回傳 { status, out }
const vs3dAsync = (extra, ...args) => new Promise(res => {
  const c = spawn(process.execPath, vs3dArgs(...args), { env: env(extra) });
  let out = ''; c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
  c.on('close', status => res({ status, out }));
});
// 拿著鎖的另一個行程（鎖的 pid 要是活著、而且不是自己）
const holder = () => spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)']);
const lockAs = (pid, id) => { const f = join(paths(ws).app, 'locks', `${id}.lock`); mkdirSync(join(paths(ws).app, 'locks'), { recursive: true }); writeFileSync(f, JSON.stringify({ pid, project: id, at: 'now' })); return () => rmSync(f, { force: true }); };
const rounds = J => existsSync(J.rounds) ? readFileSync(J.rounds, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];

test('A5 鎖：工作區每個專案一把（不同專案可以同時拿、同一個專案不行）；工作區那一把一律擋；建立前就拿得到', async () => {
  await createProject(ws, { id: 'L1', title: 'L1', prompt: 'x' });
  await createProject(ws, { id: 'L2', title: 'L2', prompt: 'x' });
  const child = holder();
  try {
    const free = lockAs(child.pid, 'L1');
    assert.equal(projectBusy(ws, 'L1'), true); assert.equal(projectBusy(ws, 'L2'), false);
    assert.throws(() => acquireLock(ws, 'L1'), /專案 L1 正在執行/);
    const rel = acquireLock(ws, 'L2');      // 別的專案照樣可以拿
    assert.ok(existsSync(join(paths(ws).app, 'locks', 'L2.lock')));
    const act = readFileSync(join(projectPaths(ws, 'L2').studio, 'activity'), 'utf8');
    rel();
    assert.ok(!existsSync(join(paths(ws).app, 'locks', 'L2.lock')), '放開後刪掉');
    assert.notEqual(readFileSync(join(projectPaths(ws, 'L2').studio, 'activity'), 'utf8'), act, '開始與結束都換活動記號');
    free();
    // 工作區那一把（舊版程式獨占整個工作區）：誰都不能開始
    writeFileSync(join(paths(ws).app, 'run.lock'), JSON.stringify({ pid: child.pid, project: 'Old', at: 'now' }));
    assert.throws(() => acquireLock(ws, 'L2'), /工作區正在執行專案 Old/);
    rmSync(join(paths(ws).app, 'run.lock'));
    // 建立前就拿得到（鎖不放在專案資料夾裡，不會先建出資料夾）
    const r3 = acquireLock(ws, 'NotYet'); assert.ok(!existsSync(projectPaths(ws, 'NotYet').dir)); r3();
  } finally { child.kill(); }
  // 刪除：拿鎖、搬到回收桶，鎖檔清掉
  deleteProject(ws, 'L1');
  assert.ok(!existsSync(join(paths(ws).app, 'locks', 'L1.lock')));
});

test('A5 隔離：同時在跑的專案、介面寫過的專案、新建的專案都不算越界也不還原；沒人動過卻被改的照舊還原', async () => {
  for (const id of ['P1', 'P2', 'P3', 'P4']) await createProject(ws, { id, title: id, prompt: 'x' });
  const child = holder(), J = id => projectPaths(ws, id);
  try {
    // P2 在跑（另一個行程拿著鎖）；P3 待會兒由介面回答問題（換活動記號）；P4 沒人動卻被改（越界）
    const free = lockAs(child.pid, 'P2');
    const snap = snapshot(ws, 'P1');
    assert.equal(snap.others.find(o => o.id === 'P2').busy, true, '正在跑的專案開工前不記雜湊');
    appendFileSync(join(J('P2').dir, 'AGENTS.md'), '\nP2 的代理寫的\n');
    touchProject(ws, 'P3'); appendFileSync(join(J('P3').dir, 'AGENTS.md'), '\n介面寫進的回答\n'); touchProject(ws, 'P3');
    appendFileSync(join(J('P4').dir, 'AGENTS.md'), '\n越界\n');
    await createProject(ws, { id: 'P5', title: 'P5', prompt: 'x' });      // 別人這段時間建的專案
    const { violations, skipped } = verifyAndRestore(ws, 'P1', snap);
    assert.deepEqual(skipped.sort(), ['P2', 'P3', 'P5']);
    assert.deepEqual(violations.map(v => `${v.area}:${v.path}:${v.restored}`), ['專案 P4:AGENTS.md:true']);
    assert.match(readFileSync(join(J('P2').dir, 'AGENTS.md'), 'utf8'), /P2 的代理寫的/, '同時在跑的專案沒被還原');
    assert.match(readFileSync(join(J('P3').dir, 'AGENTS.md'), 'utf8'), /介面寫進的回答/);
    assert.doesNotMatch(readFileSync(join(J('P4').dir, 'AGENTS.md'), 'utf8'), /越界/);
    free();
    // 執行中被刪掉（介面的刪除會拿鎖、換活動記號再搬到回收桶）：不算越界
    const s2 = snapshot(ws, 'P1');
    deleteProject(ws, 'P4');
    assert.deepEqual(verifyAndRestore(ws, 'P1', s2), { violations: [], skipped: ['P4'] });
  } finally { child.kill(); }
});

test('A5 佇列：同時跑 N 筆、本庫的站一次一個、名額調高時馬上補上、停止只停指定的那筆', async () => {
  // 子程序是 vs3d help（印出說明就結束）：start／refresh 是同步的，子程序在這期間還沒結束，可以直接看執行中的清單
  let n = 2; const started = [], exits = [];
  let done; const all = new Promise(r => { done = r; });
  const r2 = createRunner(ws, { parallel: () => n, onExit: id => { exits.push(id); if (exits.length === 5) done(); }, onLine: (id, l) => { if (l.startsWith('$ vs3d')) started.push(id); } });
  assert.equal(r2.start('help', 'A').position, 0);
  assert.equal(r2.start('help', '@S1').position, 0, '名額 2：第二筆也馬上開始');
  assert.equal(r2.running.length, 2);
  assert.equal(r2.start('help', '@S2').position, 1, '名額滿了排隊');
  const c = r2.start('help', 'C'); assert.equal(c.position, 2);
  n = 3; r2.refresh();
  // 名額變 3：@S2 是本庫的站，@S1 還在跑時不能開始；排在它後面的工作區專案 C 不會被它卡住
  assert.deepEqual(r2.running.map(x => x.id).sort(), ['@S1', 'A', 'C']);
  assert.deepEqual(r2.queue.map(x => x.id), ['@S2']);
  assert.equal(r2.stop('nobody'), false);
  r2.start('help', 'D');
  await all;
  assert.ok(started.indexOf('@S2') > started.indexOf('@S1'), '本庫的站依序');
  assert.equal(r2.running.length, 0); assert.equal(r2.parallel, 3);
  // 系統設定：部署版預設 2、開發機 1；範圍 1～8
  assert.equal(systemDefaults()['queue.parallel'], 1, '測試跑在開發機版本別');
  assert.equal(cleanSystem({ 'queue.parallel': '3' })['queue.parallel'], 3);
  assert.throws(() => cleanSystem({ 'queue.parallel': 0 }), /1～8/);
});

test('A5 兩個專案的 vs3d 同時跑（子程序＋假代理）：互不誤判越界，對方的工作沒被還原', async () => {
  const delay = { FAKE_DELAY_MS: '1500' };
  // 同時建立兩個專案：各自的規劃角色先問一題（結束代碼 10）
  const [a, b] = await Promise.all([vs3dAsync(delay, 'new', 'RunA', '--prompt', '輸送帶＋工作台', '--auto-approve'), vs3dAsync(delay, 'new', 'RunB', '--prompt', '輸送帶＋工作台', '--auto-approve')]);
  assert.equal(a.status, 10, a.out); assert.equal(b.status, 10, b.out);
  for (const id of ['RunA', 'RunB']) { const r = vs3d({}, 'answer', id, 'site-1', '1'); assert.equal(r.status, 0, r.stdout + r.stderr); }
  // 同時續跑：規劃（續接）寫提案 → 開發（寫 web/，兩邊的代理執行時間重疊）；第 4 輪碰到上限停下（省掉檢查）
  const [ra, rb] = await Promise.all(['RunA', 'RunB'].map(id => vs3dAsync(delay, 'resume', id, '--max-rounds', '3')));
  for (const [id, r] of [['RunA', ra], ['RunB', rb]]) {
    const J = projectPaths(ws, id), list = rounds(J);
    assert.ok(list.some(x => x.role === 'build'), `${id} 有開發輪：\n${r.out}`);
    const cross = list.flatMap(x => x.violations || []).filter(v => /^專案 |^projects\//.test(v.area));
    assert.deepEqual(cross, [], `${id} 不能把另一個專案的工作當成越界：\n${r.out}`);
    // 開發輪寫的檔案都還在、也提交了（沒有被另一個專案的比對 git reset 掉）
    const build = list.find(x => x.role === 'build');
    assert.ok(build.commit, `${id} 開發輪有提交`);
    git(J.dir, ['merge-base', '--is-ancestor', build.commit, 'HEAD']);      // 不是祖先會丟例外
    const files = git(J.dir, ['show', '--name-only', '--format=', build.commit]).trim().split('\n').filter(Boolean);
    assert.ok(files.length && files.every(f => existsSync(join(J.dir, f))), `${id} 開發輪寫的檔案都還在：${files.join('、')}`);
  }
  assert.match(ra.out + rb.out, /不比對：Run[AB]/, '至少一邊在對方執行中時略過了比對');
});

test('A5 probe：另一個專案正在跑時，自我測試照樣偵測並還原 core 越界；沒在跑的專案被寫照舊還原', async () => {
  await createProject(ws, { id: 'Probe', title: 'Probe', prompt: 'x' });
  await createProject(ws, { id: 'Busy', title: 'Busy', prompt: 'x' });
  await createProject(ws, { id: 'Idle', title: 'Idle', prompt: 'x' });
  const child = holder();
  try {
    const free = lockAs(child.pid, 'Busy');
    let r = vs3d({}, 'probe', 'Probe', '--simulate', '--other', 'Idle');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /偵測到：core README\.md（modified）→ 已還原/);
    assert.match(r.stdout, /偵測到：專案 Idle README\.md（(modified|added)）→ 已還原/);
    assert.doesNotMatch(readFileSync(join(paths(ws).core, 'README.md'), 'utf8'), /vs3d probe/);
    // 寫到正在跑的專案：那是對方的工作範圍，比對略過（這一層只防誤改；第一層的沙箱與寫檔關卡照樣擋）
    r = vs3d({}, 'probe', 'Probe', '--simulate', '--other', 'Busy');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /專案 Busy/);
    free();
  } finally { child.kill(); }
});
