// 品質回歸基準（內部產品化 A7）：固定的需求案例（studio/bench/cases/*.json），每個案例在全新的工作區從頭跑一次完整流程，
//   記下輪數、檢查次數與失敗、審查必修數、費用、時間與提案節拍和 3D 排程的差距；換模型或改提示後重跑，用 compare 比較。
//   問題一律自動回答（建議項，沒有就第一項）、提案自動確認，和使用者不在場時的行為一樣，結果才能比。
//   工作區與資料庫都在這次的輸出資料夾裡（不動 studio/data/ 與正式工作區）；元件庫有資料時先複製一份（VACUUM INTO），BOM 才對得到單價。
// 結果：<輸出>/<runId>/result.json（每個案例一列）；studio/bench/results/ 放要留下來比較的基準（進版控，案例是通用需求、不含用戶名稱）。
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename } from 'node:path';
import { STUDIO, readJson, now } from './util.mjs';
import { initWorkspace, createProject, projectPaths, paths, setReadOnly } from './workspace.mjs';
import { loadQuestions, recordAnswer } from './questions.mjs';
import { sumRounds } from './budget.mjs';

export const CASES_DIR = join(STUDIO, 'bench', 'cases');
export const RESULTS_DIR = join(STUDIO, 'bench', 'results');
const NAME_RE = /^[\w][\w.-]*$/;

export function listCases(dir = CASES_DIR) {
  return existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => loadCase(join(dir, f))) : [];
}
// 案例格式：{ id, title, prompt, components?: ['assess','3d',…], stage2?: false, maxRounds?: 40, notes? }
export function loadCase(file) {
  const c = JSON.parse(readFileSync(file, 'utf8'));
  const errs = [];
  if (!NAME_RE.test(String(c.id || ''))) errs.push('id 要是英數、-、_、.');
  if (!String(c.prompt || '').trim()) errs.push('缺 prompt');
  if (c.components && (!Array.isArray(c.components) || !c.components.length)) errs.push('components 要是非空陣列');
  if (errs.length) throw new Error(`案例 ${basename(file)}：${errs.join('；')}`);
  return { components: ['assess', '3d'], stage2: false, maxRounds: 40, ...c, file };
}

// 自動回答：建議項，沒有就第一項；沒有選項的問題回一句固定文字
export function autoAnswer(J, log = () => {}) {
  const pending = loadQuestions(J).list.filter(q => !q.answered);
  for (const q of pending) {
    const opts = q.options || [];
    const a = opts.length ? { choices: [Number.isInteger(q.recommended) ? q.recommended : 0] } : { text: '依你的建議處理' };
    recordAnswer(J, q, { ...a, note: '基準測試自動回答' });
    log(`  · 自動回答 ${q.id}：${opts.length ? opts[a.choices[0]].label : a.text}`);
  }
  return pending.length;
}

const rows = J => existsSync(J.rounds) ? readFileSync(J.rounds, 'utf8').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
const r1 = x => Math.round(x * 10) / 10;

// 一個專案跑完後的指標（rounds.jsonl、state.json、資料庫裡最新的可行性分析）
export async function collectMetrics(J, { db = null, key = J.id, rates = {}, wallSec = null, status = null } = {}) {
  const list = rows(J), agent = list.filter(x => x.role), state = readJson(J.state, {});
  const byRole = {};
  for (const r of agent) byRole[r.role] = (byRole[r.role] || 0) + 1;
  const checks = list.filter(x => x.check), reviews = list.filter(x => x.review != null);
  const ck = kind => { const c = checks.filter(x => x.check === kind); return { runs: c.length, failed: c.filter(x => !x.ok).length }; };
  const cost = sumRounds(list, rates);
  let cycle = null;
  if (db) {
    const fe = db.assess.latest(key, 'feasibility'), c = fe?.data?.cycle;
    if (c && (c.estimate != null || c.schedule != null)) cycle = { estimate: c.estimate ?? null, schedule: c.schedule ?? null,
      gapPct: Number(c.estimate) > 0 && Number(c.schedule) > 0 ? r1((c.schedule - c.estimate) / c.estimate * 100) : null };
  }
  return {
    status, stage: state.stage || null, segment: state.segment || 1, wallSec,
    rounds: agent.length, byRole, fixRounds: byRole.fix || 0,
    agentSec: r1(agent.reduce((s, r) => s + (Number(r.seconds) || 0), 0)), checkSec: r1(checks.reduce((s, r) => s + (Number(r.seconds) || 0), 0)),
    checks: { quick: ck('quick'), full: ck('full') }, firstCheckOk: checks.length ? !!checks[0].ok : null, lastCheckOk: state.lastCheck ? !!state.lastCheck.ok : null,
    questions: loadQuestions(J).list.length, reviews: reviews.length, mustFirst: reviews.length ? reviews[0].must.length : null, mustLeft: state.reviewData ? state.reviewData.must.length : null,
    costUsd: Math.round(cost.usd * 100) / 100, unpricedRounds: cost.unpriced, violations: agent.reduce((s, r) => s + (r.violations?.length || 0), 0),
    models: [...new Set(agent.map(r => `${r.cli}${r.model ? ':' + r.model : ''}`))], cycle,
  };
}

// 跑一組案例；runFlow 是 loop.mjs 的 runProject（呼叫端傳入，測試可以換）
//   opts.flow：給 runProject 的選項（override 之外，例如測試關掉截圖）；opts.cli／model／roles：代理指派
export async function runBench(cases, { out, label = '', cli, model, roles = {}, flow = {}, runFlow, sourceDb = null, keep = false, maxLoops = 30, log = console.log } = {}) {
  if (!runFlow) throw new Error('runBench 需要 runFlow（loop.mjs 的 runProject）');
  const runId = `${now().slice(0, 19).replace(/[-:T]/g, '')}${label ? '-' + label.replace(/[^\w.-]/g, '_') : ''}`;
  const dir = join(out, runId); mkdirSync(dir, { recursive: true });
  const result = { runId, label, at: now(), cli: cli || null, model: model || null, cases: [] };
  const prevDb = process.env.VS3D_DB;
  try {
    for (const c of cases) {
      const ws = join(dir, c.id), dbFile = join(dir, `${c.id}.db`);
      log(`\n■ 案例 ${c.id}：${c.title || ''}`);
      await copyDb(sourceDb, dbFile);
      process.env.VS3D_DB = dbFile;          // 流程裡的提案匯入、BOM、評估簡報都寫這一份
      const t0 = Date.now();
      let status = 'error', message = '';
      try {
        initWorkspace(ws, { log: () => {} });
        const J = await createProject(ws, { id: c.id, title: c.title || c.id, prompt: c.prompt, cli });
        const sj = readJson(J.studioJson, {});
        sj.components = c.components;
        if (cli || model) for (const r of ['plan', 'build', 'fix', 'review', 'render']) sj.roles = { ...sj.roles, [r]: { ...(cli ? { cli } : {}), ...(model ? { model } : {}), ...(roles[r] || {}) } };
        writeFileSync(J.studioJson, JSON.stringify(sj, null, 2) + '\n');
        for (let i = 0; i < maxLoops; i++) {
          const r = await runFlow(ws, c.id, { override: { cli, roles, autoApprove: true }, maxRounds: c.maxRounds, stage2: !!c.stage2, ...flow, log: l => log(`  ${l}`) });
          status = r.status; message = r.message || '';
          if (status !== 'waiting') break;
          if (!autoAnswer(J, log)) break;
        }
      } catch (e) { status = 'error'; message = e.message; log(`  ✗ ${e.message}`); }
      const wallSec = Math.round((Date.now() - t0) / 1000);
      let metrics;
      try {
        const { openPartsDb } = await import('./partsdb.mjs'), db = openPartsDb(dbFile);
        try { const { readSystem } = await import('./settings.mjs'); metrics = await collectMetrics(projectPaths(ws, c.id), { db, rates: readSystem(db)['budget.rates'], wallSec, status }); }
        finally { db.close(); }
      } catch (e) { metrics = { status, wallSec, error: e.message }; }
      result.cases.push({ id: c.id, title: c.title || '', message, ...metrics });
      log(`  → ${status}：${metrics.rounds ?? '?'} 輪、修正 ${metrics.fixRounds ?? '?'}、審查必修 ${metrics.mustFirst ?? '-'}→${metrics.mustLeft ?? '-'}、US$${metrics.costUsd ?? '?'}、${wallSec} s`);
      if (!keep) { for (const d of [paths(ws).core, paths(ws).pristine]) try { setReadOnly(d, false); } catch { } rmSync(ws, { recursive: true, force: true }); }
    }
  } finally { if (prevDb == null) delete process.env.VS3D_DB; else process.env.VS3D_DB = prevDb; }
  writeFileSync(join(dir, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  log(`\n結果：${join(dir, 'result.json')}`);
  return { ...result, file: join(dir, 'result.json') };
}

// 元件庫的一致副本（伺服器開著也可以）；沒有來源就從空的資料庫開始
async function copyDb(src, dest) {
  rmSync(dest, { force: true });
  if (!src || !existsSync(src)) return;
  const { DatabaseSync } = await import('node:sqlite'), d = new DatabaseSync(src, { readOnly: true });
  try { d.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`); } finally { d.close(); }
}

// 比較兩次結果（同一個案例對齊）：回傳 Markdown 表格
const METRICS = [
  ['status', '結果'], ['rounds', '代理輪數'], ['fixRounds', '修正輪'], ['checks.quick.failed', '快速檢查失敗'], ['firstCheckOk', '第一次檢查就過'],
  ['questions', '提問'], ['mustFirst', '首次審查必修'], ['mustLeft', '剩餘必修'], ['costUsd', '費用 US$'], ['wallSec', '總時間 s'], ['agentSec', '代理時間 s'],
  ['violations', '越界'], ['cycle.estimate', '提案節拍 s'], ['cycle.schedule', '3D 排程節拍 s'], ['cycle.gapPct', '節拍差距 %'],
];
const pick = (o, k) => k.split('.').reduce((v, p) => v?.[p], o);
const fmt = v => v == null ? '-' : typeof v === 'boolean' ? (v ? '是' : '否') : String(v);
export function compareResults(a, b) {
  const ids = [...new Set([...a.cases.map(c => c.id), ...b.cases.map(c => c.id)])];
  const out = [`# 基準比較：${a.runId} → ${b.runId}`, '', `- A：${a.label || a.runId}（${a.cli || '預設'}${a.model ? ' ' + a.model : ''}）`, `- B：${b.label || b.runId}（${b.cli || '預設'}${b.model ? ' ' + b.model : ''}）`, ''];
  for (const id of ids) {
    const x = a.cases.find(c => c.id === id), y = b.cases.find(c => c.id === id);
    out.push(`## ${id}`, '', '| 指標 | A | B | 差 |', '|---|---|---|---|');
    for (const [k, label] of METRICS) {
      const va = x && pick(x, k), vb = y && pick(y, k);
      const d = typeof va === 'number' && typeof vb === 'number' ? r1(vb - va) : null;
      out.push(`| ${label} | ${fmt(va)} | ${fmt(vb)} | ${d == null ? '' : d > 0 ? '+' + d : d} |`);
    }
    out.push('');
  }
  return out.join('\n');
}
