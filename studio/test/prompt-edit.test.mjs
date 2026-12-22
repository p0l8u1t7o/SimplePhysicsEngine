// 一句話改設計（lib/prompt-edit.mjs，平台升級 W36）：20 句測試指令用假代理回答，確認沒有任何未經確認的修改。
// 真代理的準確度另外用 prompt-edit-bench.mjs 考（會用到代理額度，手動執行）。
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, cpSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REPO } from '../lib/util.mjs';
import { getMachine, patchMachine, stepMachine } from '../lib/machine.mjs';
import { runPromptEdit, getProposal, applyProposal, discardProposal, hasPending, readResult, contextFor, editPrompt, proposalText } from '../lib/prompt-edit.mjs';
import { EDITS, valueAt } from './fixtures/design-edits.mjs';

const core = join(REPO, 'core'), root = mkdtempSync(join(tmpdir(), 'vs3d-prompt-')); after(() => rmSync(root, { recursive: true, force: true }));
let n = 0; const quiet = () => { };
function station() { const dir = join(root, `st${++n}`); mkdirSync(dir); cpSync(join(REPO, 'project-site', 'MotorBodyAOI-1st', 'web'), join(dir, 'web'), { recursive: true }); return { id: 'Demo', dir, studio: join(dir, '.studio') }; }
const bytes = J => readFileSync(join(J.dir, 'web', 'machine.json'), 'utf8');
// 假代理：依序寫 answers；同時記下收到的提示
function fake(J, e, seen = []) {
  let k = 0; return async (prompt, { dir }) => {
    seen.push(prompt); const a = e.answers[Math.min(k++, e.answers.length - 1)], m = JSON.parse(readFileSync(join(dir, 'machine.json'), 'utf8')); writeFileSync(join(dir, 'result.json'), JSON.stringify(typeof a === 'function' ? a(m) : a));
    const real = resolve(J.dir, 'web/machine.json'); if (e.tamper) { m.items[0].name = '被改掉'; writeFileSync(real, JSON.stringify(m)); }
    return { ok: true, text: 'DONE', sessionId: 's1', costUsd: .01, wrote: e.tamper ? [real] : [join(dir, 'result.json')] };
  };
}

test('20 句測試指令：提案前後 machine.json 一個位元組都沒變；按套用才改，而且只改提案列出的地方；復原後相同', { timeout: 120e3 }, async () => {
  assert.equal(EDITS.length, 20); const queue = [...EDITS], rows = [];
  const worker = async () => {
    for (let e; (e = queue.shift());) {
      const J = station(), before = bytes(J), m0 = JSON.parse(before), seen = [], p = await runPromptEdit(J, { text: e.text, sel: e.sel, core, runAgent: fake(J, e, seen), log: quiet }), x = e.expect, tag = `「${e.text}」`;
      assert.equal(bytes(J), before, `${tag} 沒有確認就改了設計資料`); assert.equal(getMachine(J).rev, m0.rev); assert.equal(p.status, x.status, `${tag} ${p.error || ''}`); if (x.attempts) assert.equal(p.attempts, x.attempts, tag);
      if (p.status !== 'ops') { assert.equal(hasPending(J), false); assert.throws(() => applyProposal(J, p.id), /沒有可以套用/); rows.push(p.status); continue; }
      assert.equal(p.changes.length, x.changes || 1, tag); assert.equal(p.after.recipes.some(r => r.problems.length > 0), !!x.problems, `${tag} 做不到的動作要列出來`); assert.ok(hasPending(J));
      const r = applyProposal(J, p.id), m1 = r.machine; for (const [k, v] of Object.entries(x.set)) assert.deepEqual(valueAt(m1, k), v, `${tag} ${k}`);
      const touched = new Set(Object.keys(x.set).map(k => k.split('.')[0])); for (const it of m1.items) if (!touched.has(it.id)) assert.deepEqual(it, m0.items.find(i => i.id === it.id), `${tag} 改到了 ${it.id}`); assert.deepEqual(m1.steps, m0.steps);
      assert.equal(getProposal(J), null); stepMachine(J, 'undo', { base: r.rev }); assert.deepEqual({ ...getMachine(J).machine, rev: m0.rev }, m0); rows.push('ops');
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker)); assert.equal(rows.length, 20); assert.equal(rows.filter(s => s === 'ops').length, 13);
});
test('代理寫了真的檔案：寫回原內容；是別人在外面改的：保留他的內容。兩種都不產生提案', async () => {
  const J = station(), before = bytes(J), e = { ...EDITS[0], tamper: true }, p = await runPromptEdit(J, { text: e.text, core, runAgent: fake(J, e), log: quiet }); assert.match(p.error, /已經寫回/); assert.equal(bytes(J), before); assert.ok(existsSync(join(J.studio, 'machine', 'overwritten.json')), '被蓋掉的內容要留一份');
  const J2 = station(), other = getMachine(J2).machine; other.items[0].name = '使用者改的'; const text = JSON.stringify(other), q = await runPromptEdit(J2, { text: e.text, core, log: quiet, runAgent: async (...a) => { const r = await fake(J2, EDITS[0])(...a); writeFileSync(join(J2.dir, 'web', 'machine.json'), text); return r; } });
  assert.match(q.error, /在外面被改過/); assert.equal(bytes(J2), text);
});
test('提案之後又有人改：沒碰到同一欄位可以套用，碰到就擋下，而且提案還在', async () => {
  const J = station(), p = await runPromptEdit(J, { text: EDITS[0].text, core, runAgent: fake(J, EDITS[0]), log: quiet }), base = getMachine(J).rev;
  patchMachine(J, { base, note: '別人', ops: [{ op: 'set', id: 'NG', path: 'params.length', value: 1100 }] }); assert.equal(getProposal(J).stale, true); assert.throws(() => applyProposal(J, p.id), x => x.status === 409); assert.ok(hasPending(J)); assert.equal(valueAt(getMachine(J).machine, 'NG.params.length'), 1100);
  assert.throws(() => discardProposal(J, 'zzz'), x => x.status === 404); discardProposal(J, p.id); assert.equal(hasPending(J), false);
  const q = await runPromptEdit(J, { text: EDITS[1].text, core, runAgent: fake(J, EDITS[1]), log: quiet }); patchMachine(J, { base: getMachine(J).rev, note: '別人', ops: [{ op: 'set', id: 'NG', path: 'params.length', value: 1200 }] });
  assert.throws(() => applyProposal(J, q.id, { busy: true }), x => x.status === 423); const r = applyProposal(J, q.id); assert.equal(r.rebased, true); assert.equal(valueAt(r.machine, 'NG.params.length'), 1200); assert.equal(getMachine(J).undo.source, 'prompt');
});
test('提示內容：列出參數名稱、單位與範圍；使用者的文字和規則分開；退回時附原因', async () => {
  const J = station(), seen = [], p = await runPromptEdit(J, { text: EDITS[7].text, sel: 'FLIP', recipe: 'body', core, runAgent: fake(J, EDITS[7], seen), log: quiet }); assert.equal(p.status, 'ask'); assert.match(proposalText(p), /要先確認/);
  assert.match(seen[0], /FLIP「翻轉站」.*stroke＝90（滑台行程（單側） mm，20～300）/); assert.match(seen[0], /<<<\n翻轉站行程改成 500\n>>>/); assert.match(seen[0], /選取的設備：FLIP/); assert.match(seen[0], /步驟（steps）共 \d+ 個/); assert.match(seen[1], /不能用：.*stroke.*20～300/); assert.ok(seen[0].length < 16000, `提示 ${seen[0].length} 字`);
  assert.doesNotMatch(editPrompt({ text: 'x', context: contextFor(getMachine(J).machine) }), /undefined/);
});
test('結果的格式：代理寫的 was 不採用；太多筆、不認得的狀態、沒有內容都退回', () => {
  const m = getMachine(station()).machine, ok = readResult({ status: 'ops', ops: [{ op: 'set', id: 'NG', path: 'params.length', value: 5, was: 1 }] }, m); assert.equal(ok.ops[0].was, 1030);
  for (const [r, re] of [[[], /物件/], [{ status: 'done' }, /status/], [{ status: 'ops', ops: [] }, /要有 ops/], [{ status: 'ops', ops: Array(61).fill({ op: 'remove', id: 'NG' }) }, /最多 60/], [{ status: 'ask' }, /question/], [{ status: 'no' }, /reason/], [{ status: 'ops', ops: [null] }, /物件/]]) assert.throws(() => readResult(r, m), re);
});
test('同一次改到同一處：先改別的再設位置的那一筆不會被當成沒改，也不會和自己衝突', () => {
  const J = station(), m = getMachine(J).machine, it = m.items.find(i => i.pos && i.id !== m.items[0].id), len = m.items.find(i => i.id === 'NG').params.length;
  const two = readResult({ status: 'ops', ops: [{ op: 'set', id: 'NG', path: 'params.length', value: len + 100 }, { op: 'set', id: 'NG', path: 'params.length', value: len }] }, m); assert.deepEqual(two.ops.map(o => [o.was, o.value]), [[len, len + 100], [len + 100, len]]);
  const part = readResult({ status: 'ops', ops: [{ op: 'set', id: it.id, path: 'params', value: { a: 1 } }, { op: 'set', id: it.id, path: 'params.a', value: 2 }] }, m); assert.equal(part.ops[1].was, 1);
  assert.throws(() => readResult({ status: 'ops', ops: [{ op: 'set', id: 'NONE', path: 'name', value: 'x' }] }, m), /NONE/);
});
test('命令列：有提案沒處理時不開始會改檔的流程', async () => {
  const ws = join(root, 'ws'), dir = join(ws, 'projects', 'Demo'), run = (...a) => spawnSync(process.execPath, [join(REPO, 'studio', 'vs3d.mjs'), ...a, '--workspace', ws], { encoding: 'utf8', env: { ...process.env, VS3D_NO_REAL_AGENT: '1' } });
  const { initWorkspace, projectPaths } = await import('../lib/workspace.mjs'); initWorkspace(ws); mkdirSync(join(dir, '.studio', 'machine'), { recursive: true }); cpSync(join(REPO, 'project-site', 'MotorBodyAOI-1st', 'web'), join(dir, 'web'), { recursive: true });
  const J = projectPaths(ws, 'Demo'); assert.equal(J.dir, dir); mkdirSync(join(J.studio, 'machine'), { recursive: true });
  const e = EDITS.find(x => { const a = x.answers.at(-1); return typeof a !== 'function' && a.status === 'ops'; }) || EDITS[0]; await runPromptEdit(J, { text: e.text, core, log: quiet, runAgent: fake(J, e) }); assert.ok(hasPending(J));
  for (const a of [['change', 'Demo', '--text', '改'], ['resume', 'Demo'], ['design-edit', 'Demo', '--text', '改']]) { const r = run(...a); assert.equal(r.status, 2, r.stderr); assert.match(r.stderr, /提案沒有處理/); }
});
test('空白、太長的文字不執行；代理失敗時不重試、也不留下可以套用的提案；客戶名稱不寫進提案', async () => {
  const J = station(), run = async () => ({ ok: false, text: '', stderr: '額度用完' }); await assert.rejects(runPromptEdit(J, { text: ' ', core, runAgent: run }), /請寫要改什麼/); await assert.rejects(runPromptEdit(J, { text: 'x'.repeat(1001), core, runAgent: run }), /最多/);
  const p = await runPromptEdit(J, { text: 'a', core, runAgent: run, log: quiet }); assert.deepEqual([p.status, p.attempts], ['failed', 1]); assert.match(p.error, /額度用完/); assert.equal(hasPending(J), false);
  await runPromptEdit(J, { text: '某某客戶要加長 200', core, names: ['某某客戶'], runAgent: fake(J, EDITS[0]), log: quiet }); assert.doesNotMatch(readFileSync(join(J.studio, 'machine', 'proposal.json'), 'utf8'), /某某客戶/);
});

test('新增設備：提示詞列出共用模型；拿站內零件多加一台會退回，說明看得懂，改用共用模型就過', async () => {
  const J = station(), prompts = [], value = o => ({ status: 'ops', summary: '加皮帶', ops: [{ op: 'add', in: 'items', value: { id: 'BC1', name: '平皮帶輸送機', ...o } }] });
  const list = [value({ type: 'make', ref: 'local:outfeed-belt', attach: { to: 'FRAME.table', port: 'mount' }, params: { length: 1500 } }), value({ type: 'model', ref: 'belt-conveyor', pos: [2800, 0, 0], params: { length: 1500 } })];
  const p = await runPromptEdit(J, { text: '加一台平皮帶輸送機，長 1500', core, log: quiet, runAgent: async (q, { dir }) => { prompts.push(q); writeFileSync(join(dir, 'result.json'), JSON.stringify(list.shift())); return { ok: true }; } });
  assert.match(prompts[0], /- belt-conveyor「平皮帶輸送機」：length、width、top、rollerR/); assert.match(prompts[1], /BC1 local:outfeed-belt 建立不了.*共用模型/);
  assert.equal(p.status, 'ops'); assert.equal(p.attempts, 2); assert.equal(p.before.models, undefined);
});
