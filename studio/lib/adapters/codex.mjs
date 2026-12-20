// Codex 介面卡：codex exec --json（提示由 stdin 傳入，參數 "-"）。
// 權限：workspace-write 沙箱，可寫範圍是 cwd（專案資料夾）＋系統暫存；Windows 原生沙箱實測會擋下 cwd 以外的寫入。
// 續接：codex exec resume <id> 沒有 -s，改用 -c sandbox_mode=…。
// Codex 只從 git 根目錄（＝專案資料夾）往下找 AGENTS.md，工作區的共通規則要放進提示（loadsParentRules = false）。
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const short = (s, n = 120) => (s = String(s ?? '').replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n) + '…' : s;

// Windows 上 npm 裝的 codex 是 codex.cmd；直接用 node 執行它的 codex.js，避開 shell 的引號問題
let resolved;
export function resolveCodex() {
  if (resolved) return resolved;
  if (process.platform === 'win32') {
    try {
      for (const p of execFileSync('where.exe', ['codex'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).filter(Boolean)) {
        if (/\.exe$/i.test(p)) return (resolved = { cmd: p, pre: [] });
        const js = join(dirname(p), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
        if (existsSync(js)) return (resolved = { cmd: process.execPath, pre: [js] });
      }
    } catch { /* 找不到時落到下面 */ }
  }
  return (resolved = { cmd: 'codex', pre: [] });
}
const exec = args => { const { cmd, pre } = resolveCodex(); return execFileSync(cmd, [...pre, ...args], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); };

export const codex = {
  name: 'codex',
  label: 'Codex',
  loadsParentRules: false,
  models: ['gpt-6-astra', 'gpt-6'],   // 另外加上 ~/.codex/config.toml 設定的模型；空白＝帳號預設
  efforts: ['low', 'medium', 'high', 'xhigh'],   // model_reasoning_effort

  // 只看有沒有安裝；登入或金鑰的狀態由 lib/agent-auth.mjs 的 authStatus 決定（訂閱帳號的查法在 lib/subscription.mjs）
  detect() {
    try { return { installed: true, version: exec(['--version']).trim(), detail: '' }; }
    catch { return { installed: false, version: '', detail: '找不到 codex 指令' }; }
  },
  listModels() {
    let configured = null;
    try { configured = /^model\s*=\s*"([^"]+)"/m.exec(readFileSync(join(homedir(), '.codex', 'config.toml'), 'utf8'))?.[1]; } catch { /* 沒有設定檔 */ }
    return [...new Set([...(configured ? [configured] : []), ...this.models])];
  },

  // search：開啟網路搜尋（codex --search；元件補全、規劃角色查規格）
  // skipGitCheck：工作資料夾不在 git 庫裡也照跑（元件補全的工作資料夾在資料庫旁邊；部署版不在任何 git 庫內，codex exec 預設會拒絕）
  command({ prompt, sessionId, model, effort, images = [], search = false, skipGitCheck = false }) {
    const { cmd, pre } = resolveCodex();
    const common = ['--json', ...(skipGitCheck ? ['--skip-git-repo-check'] : []), '-c', 'sandbox_mode="workspace-write"', '-c', 'approval_policy="never"'];
    if (model) common.push('-m', model);
    if (effort) common.push('-c', `model_reasoning_effort="${effort}"`);
    // 審查截圖：用 --image=路徑，避免 -i 的多值參數把後面的工作階段 ID 與提示 "-" 也當成圖片
    for (const f of images) common.push(`--image=${f}`);
    const args = sessionId ? ['exec', 'resume', ...common, sessionId, '-'] : ['exec', ...common, '-'];
    // CDP_NO_SANDBOX：沙箱的受限權杖會讓 Chrome 的 GPU 與渲染行程啟動失敗，代理跑 snap／ui-check 時 core 的 cdp.mjs 改用 --no-sandbox
    return { cmd, args: [...pre, ...(search ? ['--search'] : []), ...args], input: prompt, env: { CDP_NO_SANDBOX: '1' } };
  },

  parse(e) {
    const out = [], it = e.item || {};
    if (e.type === 'thread.started') out.push({ kind: 'session', id: e.thread_id });
    // id、paths、done 給本庫模式的併改偵測（lib/repo.mjs 的 createEditTracker）；file_change 是改完才送，所以標 done
    if (e.type === 'item.started' && it.type === 'command_execution') out.push({ kind: 'tool', name: 'shell', detail: short(it.command.replace(/^"[^"]*powershell\.exe"\s+-Command\s+/i, '')), id: it.id });
    if (e.type === 'item.completed') {
      if (it.type === 'agent_message' && it.text?.trim()) out.push({ kind: 'text', text: it.text });
      if (it.type === 'command_execution') out.push({ kind: 'tool_result', ok: it.exit_code === 0, detail: short(it.aggregated_output, 160), id: it.id });
      if (it.type === 'file_change') out.push({ kind: 'tool', name: 'edit', detail: short((it.changes || []).map(c => `${c.kind || ''} ${c.path}`).join('、')), id: it.id, paths: (it.changes || []).map(c => c.path).filter(Boolean), done: true });
      if (it.type === 'error') out.push({ kind: 'warn', message: it.message || '' });
      // 網路搜尋（--search）：item.completed 的 web_search 項目帶 query（新版另有 action：search 的 query／queries、open_page 的 url）。
      //   格式不確定，寬鬆地收集所有查詢字串與網址；web 是完整內容（上網紀錄比對用戶名稱，lib/web-policy.mjs），detail 只給畫面看
      if (/web_?search/i.test(it.type || '')) {
        const act = it.action || {}, web = [it.query, act.query, ...(Array.isArray(act.queries) ? act.queries : []), it.url, act.url, act.pattern].filter(x => typeof x === 'string' && x.trim()).join(' ');
        out.push({ kind: 'tool', name: 'web_search', detail: short(web || JSON.stringify(act)), web: web || JSON.stringify(act), id: it.id });
      }
    }
    if (e.type === 'turn.completed') out.push({ kind: 'usage', usage: e.usage });
    // 只有 turn.failed 算失敗；頂層 error 多半是重新連線之類的暫時狀況
    if (e.type === 'turn.failed') out.push({ kind: 'error', message: e.error?.message || 'turn failed' });
    if (e.type === 'error') out.push({ kind: 'warn', message: e.message || '' });
    return out;
  },
};
