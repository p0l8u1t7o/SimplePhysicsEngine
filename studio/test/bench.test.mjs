// 內部產品化 A7：品質回歸基準的框架（真代理實跑排下月）。假代理跑一個案例：自動回答、收集指標、結果檔、比較表。
//   node --test studio/test/bench.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { STUDIO } from '../lib/util.mjs';
import { ADAPTERS } from '../lib/adapters/index.mjs';
import { adapters as fakeAdapters } from './fake-adapters.mjs';
import { runProject } from '../lib/loop.mjs';
import { listCases, loadCase, runBench, compareResults, collectMetrics, CASES_DIR } from '../lib/bench.mjs';

Object.assign(ADAPTERS, fakeAdapters);

test('A7 案例：內建 3 個案例格式正確；格式錯的案例講清楚哪裡錯', () => {
  const cases = listCases();
  assert.deepEqual(cases.map(c => c.id), ['pick-place-aoi', 'press-fit', 'tray-measure']);
  for (const c of cases) { assert.ok(c.prompt.length > 50, c.id); assert.deepEqual(c.components, ['assess', '3d']); assert.equal(c.stage2, false); }
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-bench-case-'));
  try {
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ id: '../x', prompt: '' }));
    assert.throws(() => loadCase(join(dir, 'bad.json')), /id 要是英數.*缺 prompt/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.ok(existsSync(CASES_DIR));
});

test('A7 跑一次（假代理）：全新工作區、問題自動回答、指標與結果檔；兩次結果可以比較', async () => {
  const out = mkdtempSync(join(tmpdir(), 'vs3d-bench-'));
  try {
    // 只有 3D：假代理的成本表對不上新站（strict）的 bom 檢查，評估＋成本的指標另外測（collectMetrics）
    const c = { ...listCases()[0], id: 'demo-case', components: ['3d'], maxRounds: 12 }, logs = [];
    const flow = { full: false, shots: false, review: false, render: false, stage2: false, perf: false };
    const a = await runBench([c], { out, label: 'base', cli: 'fake', flow, runFlow: runProject, log: l => logs.push(l) });
    const row = a.cases[0];
    assert.equal(row.status, 'done', logs.join('\n'));
    assert.ok(logs.some(l => /自動回答 site-1/.test(l)), '規劃的提問自動回答');
    assert.ok(row.rounds >= 3 && row.byRole.plan >= 1 && row.byRole.build === 1, JSON.stringify(row));
    assert.ok(row.fixRounds >= 1 && row.checks.quick.failed >= 1 && row.firstCheckOk === false && row.lastCheckOk === true, '假代理的開發先失敗、修正後通過');
    assert.equal(row.questions >= 1, true);
    assert.equal(typeof row.costUsd, 'number'); assert.ok(row.wallSec >= 0);
    assert.deepEqual(row.models, ['fake']);
    assert.equal(row.cycle, null, '沒有評估就沒有節拍');
    // 結果檔、工作區用完刪掉（--keep-workspace 才留）
    const saved = JSON.parse(readFileSync(a.file, 'utf8'));
    assert.equal(saved.cases[0].id, 'demo-case'); assert.equal(saved.label, 'base');
    assert.deepEqual(readdirSync(join(out, a.runId)).sort(), ['demo-case.db', 'result.json']);
    // 比較：同一個案例對齊，數字欄位算差
    const b = { ...saved, runId: 'next', label: 'next', cases: [{ ...saved.cases[0], rounds: saved.cases[0].rounds + 2, costUsd: 1.5 }] };
    const md = compareResults(saved, b);
    assert.match(md, /## demo-case/); assert.match(md, /\| 代理輪數 \| \d+ \| \d+ \| \+2 \|/); assert.match(md, /\| 節拍差距 % \|/);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('A7 命令列：bench list、真的代理沒加 --yes 不跑、compare 輸出比較表', () => {
  const run = (...args) => spawnSync(process.execPath, [join(STUDIO, 'vs3d.mjs'), 'bench', ...args], { encoding: 'utf8' });
  assert.match(run('list').stdout, /press-fit/);
  const r = run('run', 'press-fit', '--cli', 'claude');
  assert.equal(r.status, 2); assert.match(r.stderr, /加 --yes/);
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-bench-cmp-'));
  try {
    const mk = (id, n) => ({ runId: id, label: id, cases: [{ id: 'x', status: 'done', rounds: n }] });
    writeFileSync(join(dir, 'a.json'), JSON.stringify(mk('a', 5))); writeFileSync(join(dir, 'b.json'), JSON.stringify(mk('b', 3)));
    const c = run('compare', join(dir, 'a.json'), join(dir, 'b.json'));
    assert.equal(c.status, 0, c.stderr); assert.match(c.stdout, /\| 代理輪數 \| 5 \| 3 \| -2 \|/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('A7 指標：提案節拍與 3D 排程節拍的差距（B2 的驗收用）', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-bench-m-'));
  try {
    const J = { id: 'm', rounds: join(dir, 'rounds.jsonl'), state: join(dir, 'state.json'), questions: join(dir, 'q'), answers: join(dir, 'a') };
    writeFileSync(J.rounds, [{ role: 'plan', cli: 'claude', costUsd: 1.234, seconds: 30 }, { role: 'build', cli: 'claude', costUsd: 2, seconds: 60 }, { check: 'quick', ok: true, seconds: 5 }, { review: 1, must: ['M1：a', 'M2：b'], suggest: 0 }].map(x => JSON.stringify(x)).join('\n') + '\n');
    writeFileSync(J.state, JSON.stringify({ stage: 'done', lastCheck: { ok: true }, reviewData: { must: [] } }));
    const db = { assess: { latest: (k, kind) => k === 'm' && kind === 'feasibility' ? { data: { cycle: { estimate: 6, schedule: 6.6 } } } : null } };
    const m = await collectMetrics(J, { db, status: 'done' });
    assert.deepEqual(m.cycle, { estimate: 6, schedule: 6.6, gapPct: 10 });
    assert.deepEqual([m.rounds, m.costUsd, m.agentSec, m.mustFirst, m.mustLeft, m.firstCheckOk], [2, 3.23, 90, 2, 0, true]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
