// 內部產品化 C2：外部代理介面（MCP，/mcp）與個人 API 權杖。
//   權杖：建立只回一次、檔案只存雜湊、到期與撤銷、停用帳號就失效、權杖不能再生權杖、不能碰帳號與金鑰；
//   MCP：沒權杖 401、initialize／通知／tools/list、建案（假代理跑第一段規劃到提問）→ 看問題 → 回答 → 成品清單與一次性下載連結、
//   唯讀帳號不能建案、工程試算與元件查詢。不耗額度（假代理 test/fake-agent.mjs）。
//   node --test studio/test/mcp.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { STUDIO, writeJson } from '../lib/util.mjs';
import { createAuth, AuthError, TOKEN_LIMIT } from '../lib/auth.mjs';
import { initWorkspace, paths, setReadOnly, projectPaths } from '../lib/workspace.mjs';
import { startUi } from '../lib/server.mjs';
import { TOOLS, PROTOCOL_VERSIONS } from '../lib/mcp.mjs';

let dir;
before(() => { dir = mkdtempSync(join(tmpdir(), 'vs3d-mcp-')); });
after(() => { for (const d of [paths(join(dir, 'ws')).core, paths(join(dir, 'ws')).pristine]) try { setReadOnly(d, false); } catch { } rmSync(dir, { recursive: true, force: true }); });

test('C2 權杖：建立只回一次、只存雜湊、Bearer 驗證、到期、撤銷、停用、上限與名稱檢查', () => {
  let t = Date.parse('2026-12-19T00:00:00Z');
  const file = join(dir, 'tok-users.json'), auth = createAuth({ file, clock: () => t });
  auth.create({ name: 'boss', password: 'correct-horse' }); auth.create({ name: 'amy', role: 'editor', password: 'password-123' });
  const k = auth.createToken('amy', { label: '我的 Claude Code', days: 30 });
  assert.match(k.token, /^vs3d_[a-f0-9]{12}_[\w-]{32}$/);
  // 密碼是 base64url，可能含「_」：不能用 split('_') 取（切出空字串或一兩個字會誤判）
  const secret = /^vs3d_[a-f0-9]{12}_(.+)$/.exec(k.token)[1];
  assert.ok(!readFileSync(file, 'utf8').includes(secret), '檔案裡沒有權杖明碼');
  assert.equal(auth.tokens('amy')[0].label, '我的 Claude Code'); assert.equal(auth.tokens('amy')[0].hash, undefined, '清單不回雜湊');
  const u = auth.fromRequest({ headers: { authorization: `Bearer ${k.token}` } });
  assert.deepEqual([u.name, u.role, u.via, u.tokenId], ['amy', 'editor', 'token', k.id]);
  assert.equal(auth.fromRequest({ headers: { authorization: `Bearer ${k.token.slice(0, -1)}${k.token.endsWith('x') ? 'y' : 'x'}` } }), null, '密碼不對');
  assert.equal(auth.fromRequest({ headers: { authorization: 'Bearer nope', cookie: `vs3d_session=${auth.login('amy', 'password-123').token}` } }), null, '帶了 Bearer 就不看 cookie');
  assert.ok(auth.tokens('amy')[0].lastUsedAt, '記最後使用時間');
  auth.update('amy', { role: 'viewer' });
  assert.equal(auth.verifyToken(k.token).role, 'viewer', '權限跟著帳號目前的角色');
  auth.update('amy', { disabled: true }); assert.equal(auth.verifyToken(k.token), null, '停用就失效');
  auth.update('amy', { disabled: false });
  t += 31 * 864e5; assert.equal(auth.verifyToken(k.token), null, '過期');
  const k2 = auth.createToken('amy', { label: 'b' });
  assert.equal(auth.tokens('amy').length, 1, '建立時清掉過期的');
  assert.deepEqual(auth.revokeToken('amy', k2.id), { revoked: k2.id }); assert.equal(auth.verifyToken(k2.token), null, '撤銷');
  const fails = (fn, re) => assert.throws(fn, e => e instanceof AuthError && re.test(e.message));
  fails(() => auth.createToken('amy', { label: '' }), /1～40/);
  fails(() => auth.createToken('amy', { label: 'x', days: 400 }), /1～365/);
  fails(() => auth.revokeToken('amy', 'abc'), /找不到/);
  for (let i = 0; i < TOKEN_LIMIT.perUser; i++) auth.createToken('boss', { label: `t${i}` });
  fails(() => auth.createToken('boss', { label: 'more' }), /最多/);
  auth.remove('amy'); assert.equal(auth.verifyToken(k2.token), null);
});

test('C2 MCP：權杖、協定、建案 → 提問 → 回答 → 成品與一次性下載連結、權限、工程試算、元件查詢', { timeout: 180000 }, async () => {
  const ws = join(dir, 'ws'), authFile = join(dir, 'users.json');
  initWorkspace(ws, { log: () => {} });
  writeJson(paths(ws).settings, { defaultCli: 'fake', roles: {} });
  const prev = process.env.VS3D_EXTRA_ADAPTERS; process.env.VS3D_EXTRA_ADAPTERS = join(STUDIO, 'test', 'fake-adapters.mjs');
  const auth = createAuth({ file: authFile });
  auth.create({ name: 'boss', password: 'correct-horse' }); auth.create({ name: 'amy', role: 'editor', password: 'password-123' }); auth.create({ name: 'vic', role: 'viewer', password: 'password-456' });
  const ui = await startUi(ws, { port: 0, log: () => {}, partsDb: join(dir, 'studio.db'), authFile });
  const base = `http://127.0.0.1:${ui.server.address().port}`;
  try {
    const login = async (name, password) => (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, password }) })).headers.get('set-cookie').split(';')[0];
    const amyCookie = await login('amy', 'password-123');
    const mk = async (cookie, label) => fetch(`${base}/api/auth/tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ label }) });
    const amy = (await (await mk(amyCookie, 'cc')).json()).token, vic = (await (await mk(await login('vic', 'password-456'), 'cc')).json()).token;
    assert.match(amy, /^vs3d_/);
    // 權杖不能再生權杖、不能管帳號
    assert.equal((await fetch(`${base}/api/auth/tokens`, { method: 'POST', headers: { Authorization: `Bearer ${amy}`, 'Content-Type': 'application/json' }, body: '{"label":"x"}' })).status, 403);
    const bossTok = auth.createToken('boss', { label: 'adm' }).token;
    assert.equal((await fetch(`${base}/api/users`, { headers: { Authorization: `Bearer ${bossTok}` } })).status, 403, '管理者的權杖也不能管帳號');
    assert.equal((await fetch(`${base}/api/projects`, { headers: { Authorization: `Bearer ${amy}` } })).status, 200, '一般 API 可以用權杖');

    let seq = 0;
    const rpc = async (method, params, token = amy, extra = {}) => {
      const r = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
        body: JSON.stringify(method.startsWith('notifications/') ? { jsonrpc: '2.0', method } : { jsonrpc: '2.0', id: ++seq, method, params }) });
      return { status: r.status, headers: r.headers, body: r.status === 202 ? null : await r.json() };
    };
    const call = async (name, args, token) => {
      const r = await rpc('tools/call', { name, arguments: args }, token);
      const t = r.body.result.content[0].text; let v = t; try { v = JSON.parse(t); } catch { /* 文字 */ }
      return { error: !!r.body.result.isError, v, text: t };
    };

    const no = await rpc('initialize', {}, null);
    assert.equal(no.status, 401); assert.match(no.headers.get('www-authenticate'), /Bearer/);
    assert.equal((await rpc('initialize', {}, 'vs3d_000000000000_' + 'x'.repeat(32))).status, 401);
    assert.equal((await rpc('initialize', {}, amy, { Origin: 'http://evil.example' })).status, 403, '別的網站送來的拒絕');
    assert.equal((await fetch(`${base}/mcp`, { headers: { Authorization: `Bearer ${amy}` } })).status, 405);
    const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    assert.equal(init.body.result.protocolVersion, '2025-03-26'); assert.equal(init.body.result.serverInfo.name, 'vs3d-studio');
    assert.match(init.body.result.instructions, /create_project/);
    assert.equal((await rpc('initialize', { protocolVersion: '1999-01-01' })).body.result.protocolVersion, PROTOCOL_VERSIONS[0]);
    assert.equal((await rpc('notifications/initialized')).status, 202);
    assert.deepEqual((await rpc('ping', {})).body.result, {});
    assert.equal((await rpc('nope', {})).body.error.code, -32601);
    assert.equal((await rpc('tools/call', { name: 'nope', arguments: {} })).body.error.code, -32602);
    const listed = (await rpc('tools/list', {})).body.result.tools;
    assert.deepEqual(listed.map(t => t.name), TOOLS.map(t => t.name));
    assert.ok(listed.every(t => t.inputSchema?.type === 'object' && t.description));

    // 唯讀帳號不能建案；名稱不合法
    const v1 = await call('create_project', { id: 'Demo', prompt: '輸送帶' }, vic);
    assert.ok(v1.error && /唯讀/.test(v1.text), v1.text);
    assert.ok((await call('create_project', { id: '../x', prompt: 'x' })).error);

    // 建案：假代理跑第一段規劃，停在提問
    const c = await call('create_project', { id: 'Demo', title: '示範站', prompt: '輸送帶上的工件取放' });
    assert.ok(!c.error, c.text); assert.equal(c.v.id, 'Demo');
    let p;
    for (let i = 0; i < 120; i++) {
      p = (await call('get_project', { id: 'Demo' })).v;
      if (!p.running && !p.queued && p.questions?.length) break;
      await new Promise(r => setTimeout(r, 500));
    }
    assert.ok(p.questions.length, JSON.stringify(p, null, 1));
    assert.match(p.next, /answer_question/);
    const q = p.questions[0];
    assert.equal(q.options[0].index, 0);
    // 另外放一個還沒回答的問題：回答第一題後不會自動續跑（測試不跑完整流程）
    const J = projectPaths(ws, 'Demo'); mkdirSync(J.questions, { recursive: true });
    writeFileSync(join(J.questions, 'hold.json'), JSON.stringify({ id: 'hold', header: '保留', question: '先不回答', options: [{ label: 'A' }, { label: 'B' }] }));
    const a = await call('answer_question', { id: 'Demo', qid: q.qid, choices: [0] });
    assert.ok(!a.error, a.text);
    const again = await call('answer_question', { id: 'Demo', qid: q.qid, choices: [0] });
    assert.ok(again.error && /已經回答過/.test(again.text));
    assert.deepEqual((await call('get_project', { id: 'Demo' })).v.questions.map(x => x.qid), ['hold']);
    assert.ok((await call('answer_question', { id: 'Demo', qid: 'hold', choices: [0] }, vic)).error, '唯讀不能回答');

    // 成品：放一份簡報與一份隱藏檔；清單只列成品，下載連結用一次就作廢
    mkdirSync(join(J.dir, 'docs', 'assessment'), { recursive: true });
    writeFileSync(join(J.dir, 'docs', 'assessment', 'Demo-評估簡報.pptx'), 'PPTX');
    writeFileSync(join(J.dir, 'docs', 'assessment', '.Demo.json'), '{}');
    writeFileSync(join(J.dir, 'docs', 'user-upload.png'), 'x');
    const out = (await call('list_outputs', { id: 'Demo' })).v;
    assert.deepEqual(out.files.map(f => f.path), ['docs/assessment/Demo-評估簡報.pptx']);
    assert.ok((await call('download', { id: 'Demo', path: 'docs/user-upload.png' })).error, '不是成品的不給');
    assert.ok((await call('download', { id: 'Demo', kind: 'cost-xlsx' })).error, '沒有成本表');
    const d = (await call('download', { id: 'Demo', path: 'docs/assessment/Demo-評估簡報.pptx' })).v;
    assert.match(d.url, new RegExp(`^${base}/dl/[\\w-]{24}$`)); assert.equal(d.filename, 'Demo-評估簡報.pptx');
    const got = await fetch(d.url);
    assert.equal(got.status, 200); assert.equal(await got.text(), 'PPTX');
    assert.equal((await fetch(d.url)).status, 404, '只能用一次');
    assert.equal((await fetch(`${base}/dl/xyz`)).status, 404);
    const md = await call('download', { id: 'Demo', kind: 'report-md' });
    assert.ok(!md.error && /示範站|Demo/.test(md.text), md.text.slice(0, 200));

    // 專案清單、元件查詢、工程試算
    assert.ok((await call('list_projects', {})).v.projects.some(x => x.id === 'Demo'));
    const parts = await call('search_parts', { query: '' });
    assert.ok(!parts.error && typeof parts.v.total === 'number', parts.text);
    const robots = await call('engineering_tool', { tool: 'robots' });
    assert.ok(!robots.error && Object.keys(robots.v).length > 0, robots.text);
    const bad = await call('engineering_tool', { tool: 'reach', input: {} });
    assert.ok(bad.error || bad.v.ok === false, bad.text);

    // 操作紀錄記下經權杖的修改
    const audit = readFileSync(join(dir, 'audit.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.ok(audit.some(e => e.user === 'amy' && e.via === 'token' && e.path === '/api/projects/Demo/answer'), '經權杖的回答有記錄');
    assert.ok(audit.some(e => e.user === 'amy' && /建立 API 權杖/.test(e.action || '')));
  } finally {
    ui.close();
    if (prev === undefined) delete process.env.VS3D_EXTRA_ADAPTERS; else process.env.VS3D_EXTRA_ADAPTERS = prev;
  }
});
