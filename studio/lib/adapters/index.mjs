// 代理轉接層：Claude Code 與 Codex 包成同一個介面。
//   adapter.detect()           → { installed, version, detail }（登入或金鑰的狀態看 lib/agent-auth.mjs 的 authStatus）
//   adapter.listModels()       → 可選的模型名稱（CLI 無法查詢時用設定清單）
//   runAgent(adapter, opts, onEvent) → Promise<結果>
// opts：{ cwd, prompt, sessionId?, model?, effort?, readDirs?, allowWrite?, denyWrite?, logFile?, timeoutMs?, signal?, env?, unsetEnv? }
//   env／unsetEnv：認證要加上與拿掉的環境變數（lib/agent-auth.mjs 的 agentEnv）
// 統一事件（onEvent）：
//   { kind: 'session', id }                  工作階段 ID（續接用）
//   { kind: 'text', text }                   代理的文字訊息
//   { kind: 'tool', name, detail, id?, paths?, done? }   工具呼叫（檔案路徑、指令）；寫檔工具帶 paths，改完才送的（Codex file_change）標 done
//   { kind: 'tool_result', ok, detail, id? }  工具結果（id 對應 tool 的 id；本庫模式的併改偵測用）
//   { kind: 'usage', usage } / { kind: 'rate', info }
//   { kind: 'end', ok, text, usage, costUsd?, turns? }
//   { kind: 'error', message }               整輪失敗
//   { kind: 'warn', message }                暫時性的警告（不影響結果）
// 結果：{ ok, code, sessionId, text, usage, costUsd, turns, stderr, seconds, aborted, timedOut }
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { claude } from './claude.mjs';
import { codex } from './codex.mjs';

export const ADAPTERS = { claude, codex };
export const adapterFor = name => {
  const a = ADAPTERS[name];
  if (!a) throw new Error(`不支援的 CLI：${name}（可用：${Object.keys(ADAPTERS).join('、')}）`);
  return a;
};

export function runAgent(adapter, opts, onEvent = () => {}) {
  // 自動測試的保險：設了這個環境變數就只准用假代理，設定寫錯時不會默默用掉真的額度
  if (process.env.VS3D_NO_REAL_AGENT && (adapter === claude || adapter === codex)) throw new Error(`測試環境不能啟動真的代理（${adapter.name}）`);
  const { cmd, args, input, env } = adapter.command(opts);
  const t0 = Date.now();
  if (opts.logFile) mkdirSync(dirname(opts.logFile), { recursive: true });
  return new Promise(resolve => {
    const childEnv = { ...process.env, ...env, ...opts.env };
    for (const k of opts.unsetEnv || []) delete childEnv[k];
    const child = spawn(cmd, args, { cwd: opts.cwd, env: childEnv, windowsHide: true });
    const state = { sessionId: opts.sessionId || null, text: '', usage: null, costUsd: null, turns: null, ok: null, failed: false };
    let buf = '', stderr = '', aborted = false, timedOut = false;
    const emit = e => {
      if (e.kind === 'session') state.sessionId = e.id;
      if (e.kind === 'text') state.text = e.text;
      if (e.kind === 'usage') state.usage = e.usage;
      if (e.kind === 'error') state.failed = true;
      if (e.kind === 'end') Object.assign(state, { ok: e.ok, text: e.text ?? state.text, usage: e.usage ?? state.usage, costUsd: e.costUsd ?? null, turns: e.turns ?? null });
      onEvent(e);
    };
    const line = l => {
      if (!l.trim()) return;
      if (opts.logFile) appendFileSync(opts.logFile, l + '\n');
      let raw; try { raw = JSON.parse(l); } catch { return emit({ kind: 'text', text: l }); }
      for (const e of adapter.parse(raw)) emit(e);
    };
    child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } });
    child.stderr.on('data', d => { stderr += d; });
    const kill = () => { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill('SIGTERM'); };
    const timer = opts.timeoutMs ? setTimeout(() => { timedOut = true; kill(); }, opts.timeoutMs) : null;
    // 同一個 AbortSignal 會傳給一個流程的每一輪：結束時要拿掉這一輪的 listener，不然中斷時會對舊的 PID（可能已被別的程式重用）taskkill
    const onAbort = () => { aborted = true; kill(); };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', e => { stderr += String(e); });
    child.on('close', code => {
      opts.signal?.removeEventListener('abort', onAbort);
      if (buf) line(buf);
      clearTimeout(timer);
      const ok = !aborted && !timedOut && code === 0 && !state.failed && state.ok !== false;
      resolve({ ok, code, sessionId: state.sessionId, text: state.text, usage: state.usage, costUsd: state.costUsd, turns: state.turns,
        stderr: stderr.trim().split('\n').slice(-20).join('\n'), seconds: +((Date.now() - t0) / 1000).toFixed(1), aborted, timedOut });
    });
    child.stdin.on('error', () => {});   // 代理提早結束時寫提示會 EPIPE；結果由 close 事件回報
    child.stdin.end(input ?? '');
  });
}
