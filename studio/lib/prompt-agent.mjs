// 用真的代理跑「一句話改設計」（平台升級 W36）：認證、費用上限、工具限制與每輪紀錄；流程與檢查在 lib/prompt-edit.mjs。
// 代理只拿得到工作資料夾（設計資料的複本）。工具清單只有 Claude 支援：不能用 shell、不能上網；Codex 仍有 shell，由沙箱限制成只能寫工作資料夾、沒有網路。
import { join } from 'node:path';
import { runPromptEdit } from './prompt-edit.mjs';
import { runAgent, adapterFor } from './adapters/index.mjs';
import { agentEnv, loadSystem } from './agent-auth.mjs';
import { overBudget } from './budget.mjs';
import { readRounds } from './dashboard.mjs';
import { resolveRole, loadRoleContext } from './roles.mjs';
import { paths } from './workspace.mjs';
import { appendJsonl, now } from './util.mjs';

const TOOLS = { allow: ['Read', 'Write', 'Edit', 'Glob', 'Grep'], deny: ['Bash', 'NotebookEdit', 'WebSearch', 'WebFetch', 'Task'] };

/** dbFile：元件資料庫的位置（省略＝預設）；開不了就不算金額 */
export async function designEditAgent(J, { ws, text, sel, recipe, override, dbFile = null, by = '', names = [], timeoutMin = 5, log = console.log }) {
  const P = paths(ws), rc = resolveRole('edit', loadRoleContext(P.settings, J.studioJson, override)), adapter = adapterFor(rc.cli), auth = await agentEnv(rc.cli);
  const over = overBudget({ system: await loadSystem(), rounds: readRounds(J.rounds), roots: [P.projects], user: by }); if (over) throw new Error(`代理費用已達上限（US$${over.spent}／${over.cap}），請管理者調整系統設定`);
  let db = null, lines = null;
  try { const { openPartsDb, defaultPartsDb } = await import('./partsdb.mjs'); db = openPartsDb(dbFile || defaultPartsDb()); lines = db.bom.get(J.repo ? '@' + J.id : J.id)?.lines ?? null; } catch { /* 沒有成本表就不算金額 */ }
  const priceOf = code => { try { const p = db.getPart(code).prices[0]; return p && (p.currency || 'TWD') === 'TWD' ? p.unit_price : null; } catch { return null; } };
  log(`▶ 設計修改（${adapter.label}${rc.model ? ' ' + rc.model : ''}）：${text.trim().slice(0, 80)}`);
  const run = async (prompt, { dir, sessionId }) => {
    const wrote = [], t = now();
    const res = await runAgent(adapter, { cwd: dir, prompt, sessionId, model: rc.model || undefined, effort: rc.effort || undefined, allowWrite: [dir], denyWrite: [], tools: TOOLS, skipGitCheck: true,
      env: auth.env, unsetEnv: auth.unset, settings: auth.settings, logFile: join(J.logs, `design-edit-${Date.now()}.jsonl`), timeoutMs: timeoutMin * 60000 },
    e => { if (e.kind === 'tool') { wrote.push(...(e.paths || [])); log(`  · ${e.name} ${e.detail}`); } if (e.kind === 'warn') log(`  ! ${e.message}`); });
    appendJsonl(J.rounds, { role: 'edit', cli: rc.cli, model: rc.model, effort: rc.effort, sessionId: res.sessionId, startedAt: t, ok: res.ok, seconds: res.seconds, usage: res.usage, costUsd: res.costUsd, by });
    return { ...res, wrote };
  };
  try { return await runPromptEdit(J, { text, sel, recipe, core: P.core, lines, priceOf, names, by, runAgent: run, log }); } finally { db?.close(); }
}
