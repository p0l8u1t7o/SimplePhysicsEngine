// 一句話改設計的準確度（平台升級 W36）：用真的代理考 fixtures/design-edits.mjs 的句子。會用到代理額度，所以要加 --yes 才執行：
//   node studio/test/prompt-edit-bench.mjs --yes [--only 3 | --pick 5,8,11] [--jobs 2]（--pick 是句子在清單裡的第幾句，從 1 起算）
// 在暫存資料夾的複本上跑，不動真正的站。「做得到」的比對改到的值；「要先確認／做不到」的，兩種都算對（都沒有改設計）。
import { mkdtempSync, mkdirSync, cpSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { REPO } from '../lib/util.mjs';
import { designEditAgent } from '../lib/prompt-agent.mjs';
import { applyPatch } from '../../core/machine/patch.js';
import { EDITS, valueAt } from './fixtures/design-edits.mjs';

const argv = process.argv.slice(2), num = (k, d) => argv.includes(k) ? Number(argv[argv.indexOf(k) + 1]) : d;
const pick = argv.includes('--pick') && argv[argv.indexOf('--pick') + 1].split(',').map(Number);
const list = EDITS.filter((e, i) => e.real !== false && (!pick || pick.includes(i + 1))).slice(0, num('--only', 99));
if (!argv.includes('--yes')) { console.log(`會用真的代理跑 ${list.length} 句，用掉代理額度；確定要跑請加 --yes`); process.exit(2); }
const root = mkdtempSync(join(tmpdir(), 'vs3d-bench-')), rows = []; let n = 0, usd = 0;
const worker = async () => {
  for (let e; (e = list.shift());) {
    const dir = join(root, `st${++n}`); mkdirSync(dir); cpSync(join(REPO, 'project-site', 'MotorBodyAOI-1st', 'web'), join(dir, 'web'), { recursive: true });
    const J = { id: 'Bench', dir, studio: join(dir, '.studio'), logs: join(dir, '.studio', 'logs'), rounds: join(dir, '.studio', 'rounds.jsonl'), studioJson: join(dir, 'studio.json') }, file = join(dir, 'web', 'machine.json'), before = readFileSync(file, 'utf8');
    let p; try { p = await designEditAgent(J, { ws: REPO, text: e.text, sel: e.sel, log: () => { } }); } catch (x) { p = { status: 'failed', error: x.message }; }
    const kept = readFileSync(file, 'utf8') === before, want = e.expect.status; let ok = want !== 'ops' ? ['ask', 'no'].includes(p.status) : p.status === 'ops';
    if (ok && want === 'ops') { const m = applyPatch(JSON.parse(before), { base: p.base, ops: p.ops }).machine; const { added } = e.expect, old = new Set(JSON.parse(before).items.map(i => i.id)), fresh = m.items.filter(i => !old.has(i.id));
      ok = p.changes.length === (e.expect.changes || 1) && (added ? fresh.length === 1 && fresh[0].ref === added.ref && Object.entries(added.params).every(([k, v]) => isDeepStrictEqual(fresh[0].params?.[k], v)) : Object.entries(e.expect.set).every(([k, v]) => isDeepStrictEqual(valueAt(m, k), v))); }
    usd += p.costUsd || 0; rows.push({ ok, kept }); console.log(`${ok ? '✓' : '✗'} ${kept ? '' : '【未經確認就改了設計】'}${e.text} → ${p.status}：${p.summary || p.question || p.reason || p.error}`);
  }
};
await Promise.all(Array.from({ length: num('--jobs', 2) }, worker)); rmSync(root, { recursive: true, force: true });
console.log(`\n理解正確 ${rows.filter(r => r.ok).length}／${rows.length}；未經確認的修改 ${rows.filter(r => !r.kept).length} 次；費用 US$${usd.toFixed(2)}`); process.exit(rows.every(r => r.kept) ? 0 : 1);
