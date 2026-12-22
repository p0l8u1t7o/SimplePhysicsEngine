// 「編輯」分頁端對端測試的共用部分：把 core、studio 和一站複製到暫存資料夾、建新的 git 庫、啟動介面、開無頭 Chrome
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, cpSync, copyFileSync, existsSync } from 'node:fs';
import { join, resolve, sep, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { STUDIO, REPO, freePort, sleep } from '../lib/util.mjs';
import { openBrowser } from '../../core/tools/cdp.mjs';

const argv = process.argv.slice(2);
export const opt = k => argv.includes(k) ? argv[argv.indexOf(k) + 1] : null;
const t0 = Date.now();
export const log = s => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)} s] ${s}`);
/** env：另外給伺服器的環境變數；blank：在暫存庫用 new-project --machine 建一個空的站，不複製現有的站 */
export async function start(ID, { blank = false, env: more = {} } = {}) {
  const shotDir = opt('--shots') && resolve(opt('--shots')), dir = mkdtempSync(join(tmpdir(), 'vs3d-machine-')), git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const skip = new Set(['node_modules', '.venv', '__pycache__', 'data', '.studio', 'docs', 'TEMP']);
  for (const d of ['core', 'studio', 'tools/optics-rt', ...(blank ? [] : [`project-site/${ID}`])]) cpSync(join(REPO, d), join(dir, d), { recursive: true, filter: s => !relative(join(REPO, d), s).split(sep).some(x => skip.has(x)) });
  for (const f of ['.gitignore', 'AGENTS.md', 'CLAUDE.md']) copyFileSync(join(REPO, f), join(dir, f));
  if (blank) { mkdirSync(join(dir, 'project-site')); execFileSync(process.execPath, [join(dir, 'core', 'tools', 'new-project.mjs'), ID, '端對端測試', '--machine'], { cwd: dir, stdio: 'pipe' }); }
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'base');
  const port = await freePort(), thumbs = join(REPO, 'studio', 'data', 'thumbs'), env = { ...process.env, VS3D_NO_REAL_AGENT: '1', ...more, VS3D_USERS: join(dir, 'TEMP', 'users.json'), VS3D_DB: join(dir, 'TEMP', 'studio.db'), ...(existsSync(thumbs) ? { VS3D_THUMBS: thumbs } : {}) };
  const server = spawn(process.execPath, [join(dir, 'studio', 'vs3d.mjs'), 'ui', '--port', String(port), '--no-open'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', browser = null, n = 0; server.stdout.on('data', d => { out += d; }); server.stderr.on('data', d => { out += d; });
  const base = `http://127.0.0.1:${port}`, api = `${base}/api/projects/${encodeURIComponent(`@${ID}`)}/machine`;
  const T = {
    dir, git, get browser() { return browser; },
    machine: () => JSON.parse(readFileSync(join(dir, 'project-site', ID, 'web', 'machine.json'), 'utf8')),
    post: async (path, body) => { const r = await fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; },
    until: async (expr, label, timeout = 30000) => { for (const t = Date.now(); Date.now() - t < timeout; await sleep(100)) if (await browser.evaluate(expr).catch(() => false)) return Date.now() - t; throw new Error(`逾時：${label}`); },
    shot: async name => { if (!shotDir) return; mkdirSync(shotDir, { recursive: true }); writeFileSync(join(shotDir, `${++n}-${name}.png`), await browser.screenshot('png')); },
    mouse: (type, x, y, o = {}) => browser.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !o.buttons ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, ...o }),
    frameRect: () => browser.evaluate(`(() => { const f = document.querySelector('iframe[title="3D 編輯"]'); f.scrollIntoView({ block: 'center' }); const r = f.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`),
    async close() { await browser?.close(); server.kill(); await sleep(800); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); },
  };
  try {
    for (let i = 0; i < 80 && !out.includes('vs3d 介面'); i++) await sleep(250);
    if (!out.includes('vs3d 介面')) throw new Error('介面沒有啟動：' + out);
    browser = await openBrowser({ width: 1680, height: 1000 });
    await browser.goto(`${base}/#p/${encodeURIComponent(`@${ID}`)}`, '!!document.querySelector(".tabs")'); await T.until(`[...document.querySelectorAll('.tabs button')].some(b => b.textContent === '編輯')`, '編輯分頁');
    await browser.evaluate(`[...document.querySelectorAll('.tabs button')].find(b => b.textContent === '編輯').click(); true`);
    log(`3D 載入 ${await T.until(`/(節拍|整段動作) [0-9]|還沒有排動作/.test(document.querySelector('.medit')?.innerText || '')`, '3D 回報 ready')} ms`);
  } catch (e) { await T.shot('failure').catch(() => { }); await T.close(); throw e; }
  return T;
}
