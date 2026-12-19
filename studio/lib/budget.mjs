// 費用與用量上限（內部產品化 A4，2026-12-19）：每案、每人每月的代理費用上限（系統設定，0＝不限）。
//   每輪費用：Claude 有 total_cost_usd 就用它；沒有（Codex）時用系統設定的每百萬 token 費率估（沒設費率就不算，儀表板標「未計價」）。
//   流程在每一步開始前檢查（loop.mjs），超過就轉成提問：「提高上限並繼續」或「先停下」。核准的額外額度記在專案的 state.budget。
//   每人每月：讀工作區（與本庫）所有專案的 .studio/rounds.jsonl，依 by（代理佇列給的帳號）與 startedAt 的月份加總；命令列或沒有帳號時不算每人上限。
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readRounds } from './dashboard.mjs';

// 系統設定 budget.rates：{ codex: { input, cached, output } }，單位 US$／每百萬 token
export function costOf(r, rates = {}) {
  if (Number.isFinite(r?.costUsd)) return r.costUsd;
  const u = r?.usage, rate = rates?.[r?.cli];
  if (!u || !rate) return null;
  const inp = Number(u.input_tokens) || 0, cached = Number(u.cached_input_tokens ?? u.cache_read_input_tokens) || 0, out = Number(u.output_tokens) || 0;
  const v = ((inp - Math.min(cached, inp)) * (rate.input || 0) + Math.min(cached, inp) * (rate.cached ?? rate.input ?? 0) + out * (rate.output || 0)) / 1e6;
  return Math.round(v * 1e4) / 1e4;
}

// 一份每輪紀錄的合計：{ usd, rounds, unpriced }（unpriced：有代理執行但算不出費用的輪數）
export function sumRounds(rows, rates, filter = () => true) {
  let usd = 0, rounds = 0, unpriced = 0;
  for (const r of rows) {
    if (!r.role || !filter(r)) continue;
    rounds++;
    const c = costOf(r, rates);
    if (c == null) unpriced++; else usd += c;
  }
  return { usd: Math.round(usd * 100) / 100, rounds, unpriced };
}

export const monthOf = d => { const t = new Date(d); return Number.isNaN(t.getTime()) ? '' : `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; };

// 專案資料夾清單：工作區的 projects/ 與本庫的 project-site/（有 .studio/rounds.jsonl 的）
export function roundFiles(roots) {
  const out = [];
  for (const root of roots.filter(Boolean)) {
    if (!existsSync(root)) continue;
    for (const d of readdirSync(root, { withFileTypes: true })) {
      const f = join(root, d.name, '.studio', 'rounds.jsonl');
      if (d.isDirectory() && existsSync(f)) out.push(f);
    }
  }
  return out;
}

export function userMonthSpend(roots, user, month, rates) {
  if (!user) return { usd: 0, rounds: 0, unpriced: 0 };
  const acc = { usd: 0, rounds: 0, unpriced: 0 };
  for (const f of roundFiles(roots)) {
    const s = sumRounds(readRounds(f), rates, r => r.by === user && monthOf(r.startedAt) === month);
    acc.usd += s.usd; acc.rounds += s.rounds; acc.unpriced += s.unpriced;
  }
  acc.usd = Math.round(acc.usd * 100) / 100;
  return acc;
}

// 檢查是否超過上限；回傳 null（沒超過）或 { kind: 'project'|'user', spent, cap, user? }
//   system：系統設定（budget.projectUsd、budget.userMonthUsd、budget.rates）；extra：state.budget（使用者核准的額外額度）
export function overBudget({ system, rounds, roots, user, extra = {}, month = monthOf(new Date()) }) {
  const rates = system?.['budget.rates'] || {};
  const pCap = Number(system?.['budget.projectUsd']) || 0;
  if (pCap > 0) {
    const spent = sumRounds(rounds, rates).usd, cap = pCap + (Number(extra.project) || 0);
    if (spent >= cap) return { kind: 'project', spent, cap };
  }
  const uCap = Number(system?.['budget.userMonthUsd']) || 0;
  if (uCap > 0 && user) {
    const spent = userMonthSpend(roots, user, month, rates).usd, cap = uCap + (Number(extra.user?.[`${user}@${month}`]) || 0);
    if (spent >= cap) return { kind: 'user', spent, cap, user, month };
  }
  return null;
}

// 使用者核准「提高上限並繼續」：預設再給一份原本的上限；回答的文字裡有數字就用那個金額（US$）
export function grantExtra(extra = {}, over, system, text = '') {
  const m = String(text || '').match(/(\d+(?:\.\d+)?)/), base = over.kind === 'project' ? Number(system['budget.projectUsd']) : Number(system['budget.userMonthUsd']);
  const add = m ? Number(m[1]) : base;
  const out = { project: Number(extra.project) || 0, user: { ...(extra.user || {}) } };
  if (over.kind === 'project') out.project += add;
  else { const k = `${over.user}@${over.month}`; out.user[k] = (Number(out.user[k]) || 0) + add; }
  return { extra: out, add };
}
