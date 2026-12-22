// 無頭 Chrome／Edge（DevTools Protocol）：Node 22+ 內建 WebSocket，不需 npm 套件。
import { spawn } from 'node:child_process';
import { existsSync, rmSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// 單一 CDP 指令的逾時：Chrome 當掉或卡住時讓呼叫端拿到錯誤，不要永遠等（長時間的 evaluate 可以自己傳 timeout）
const SEND_TIMEOUT = 180000;

// 暫存設定檔（core-cdp-<pid>-<時間>）：Chrome 結束後子行程還會鎖住檔案一下，立刻刪會失敗（2026-12-20 暫存資料夾累積了 42 個、262 MB）。
//   刪除時等行程結束並重試；啟動時順便清掉 12 小時以前、已經沒有人用的舊設定檔（當掉或被中斷的執行留下的）
const removeProfile = dir => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function sweepProfiles() {
  try {
    for (const name of readdirSync(tmpdir())) {
      const m = /^core-cdp-(\d+)-(\d+)$/.exec(name);
      if (!m || Date.now() - +m[2] < 12 * 3600e3 || (+m[1] !== process.pid && alive(+m[1]) && Date.now() - statSync(join(tmpdir(), name)).mtimeMs < 12 * 3600e3)) continue;
      removeProfile(join(tmpdir(), name));
    }
  } catch { }
}
const waitExit = (proc, ms = 3000) => proc.exitCode !== null || proc.signalCode !== null ? Promise.resolve() : Promise.race([new Promise(r => proc.once('exit', r)), sleep(ms)]);

export async function openBrowser({ width = 1680, height = 1000, angle = 'd3d11' } = {}) {   // angle：顯示卡介面；光線追蹤用 vulkan 或 gl（d3d11 編譯大型著色器要二十幾秒）
  const exe = BROWSERS.find(existsSync);
  if (!exe) throw new Error('找不到 Chrome／Edge，可用環境變數 CHROME_PATH 指定');
  sweepProfiles();
  // port 交給 Chrome 自己挑（0），從設定檔的 DevToolsActivePort 讀回：之前隨機挑 9300～9899，
  // 平行跑 shots／ui-check／snap 時撞到別的 Chrome 會直接操作到它的分頁（2026-12-19）
  // 受限權杖的沙箱（Codex 的 workspace-write 等）裡，Chrome 的 GPU 與渲染行程會以 STATUS_ACCESS_DENIED 結束：GPU 先掛時 Chrome 整個關掉，
  //   渲染行程掛時 DevTools 連線中斷（2026-12-20：3D工作室第二段的 Codex 代理每次 snap 都失敗；只加 --disable-gpu-sandbox 不夠）。
  //   沙箱裡改用 --no-sandbox（只開本機頁面；畫面與一般環境逐像素相同）。一般環境不加，參數與畫面都不變。
  const launch = async extra => {
    const profile = join(tmpdir(), 'core-cdp-' + process.pid + '-' + Date.now());
    const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
      '--hide-scrollbars', `--use-angle=${angle}`, '--enable-unsafe-swiftshader', '--no-first-run', ...extra, 'about:blank'], { stdio: 'ignore' });
    let target, exited = false; proc.on('exit', () => { exited = true; });
    const portFile = join(profile, 'DevToolsActivePort');
    for (let i = 0; i < 75 && !target && !exited; i++) {
      await sleep(200);
      try {
        const port = +readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
        if (port > 0) target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
      } catch { }
    }
    if (!target) { proc.kill(); await waitExit(proc); removeProfile(profile); }
    return { proc, profile, target, exited };
  };
  // CDP_NO_SANDBOX=1（3D工作室替 Codex 代理設定）：一開始就帶 --no-sandbox——渲染行程在連上之後才掛，重試接不到；
  //   沒設定但啟動後立刻結束時，帶 --no-sandbox 重試一次（其他受限環境）
  let { proc, profile, target, exited } = await launch(process.env.CDP_NO_SANDBOX === '1' ? ['--no-sandbox'] : []);
  if (!target && exited && process.env.CDP_NO_SANDBOX !== '1') ({ proc, profile, target, exited } = await launch(['--no-sandbox']));
  if (!target) throw new Error(exited ? 'Chrome 啟動後立刻結束（加 --no-sandbox 重試也一樣）' : 'Chrome DevTools 未啟動');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('無法連上 Chrome DevTools')); });
  let id = 0; const pending = new Map(), errors = [], logs = [];
  // 連線中斷（Chrome 當掉、被關掉）時，等待中的指令全部以錯誤結束
  const failAll = why => { for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(new Error(why)); } pending.clear(); };
  ws.onclose = () => failAll('Chrome DevTools 連線已中斷');
  ws.onerror = () => failAll('Chrome DevTools 連線錯誤');
  proc.on('exit', () => failAll('Chrome 已結束'));
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); clearTimeout(p.timer); p.resolve(msg); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled') { const t = msg.params.args.map(a => a.value ?? a.description).join(' '); (msg.params.type === 'error' ? errors : logs).push(t); }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  };
  const send = (method, params = {}, timeout = SEND_TIMEOUT) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(new Error('Chrome DevTools 連線已中斷'));
    const i = ++id, timer = setTimeout(() => { pending.delete(i); reject(new Error(`CDP 指令逾時（${method}，${timeout / 1000} s）`)); }, timeout);
    pending.set(i, { resolve, reject, timer }); ws.send(JSON.stringify({ id: i, method, params }));
  });
  const evaluate = async (expr, timeout) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, timeout);
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  return {
    send, evaluate, errors, logs,
    async goto(url, ready = '!!window.sim', timeout = 30000) {
      errors.length = 0; await send('Page.navigate', { url });
      for (let t = 0; t < timeout; t += 250) { await sleep(250); if (await evaluate(ready).catch(() => false)) return true; }
      return false;
    },
    // 等兩個 animation frame，確保畫面已依新狀態重繪
    frames: () => evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))'),
    async screenshot(format = 'png', quality = 85) {
      const r = await send('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality } : {}) });
      return Buffer.from(r.result.data, 'base64');
    },
    async close() { try { ws.close(); } catch { } proc.kill(); await waitExit(proc); removeProfile(profile); },
  };
}
