// 「編輯」分頁的端對端測試（手動執行，約 1 分鐘；會開無頭 Chrome）：
//   npm --prefix studio/ui run build
//   node studio/test/machine-e2e.mjs [--shots 資料夾] [--station 站]
// 把 core、studio 和一站複製到暫存資料夾、建一個新的 git 庫再啟動介面，所以不會改到真正的站，也能測「儲存版本」。
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, cpSync, copyFileSync } from 'node:fs';
import { join, resolve, sep, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { STUDIO, REPO, freePort, sleep } from '../lib/util.mjs';
import { openBrowser } from '../../core/tools/cdp.mjs';

const argv = process.argv.slice(2), opt = k => argv.includes(k) ? argv[argv.indexOf(k) + 1] : null;
const shotDir = opt('--shots') && resolve(opt('--shots')), ID = opt('--station') || 'MotorBodyAOI-1st', t0 = Date.now(), log = s => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)} s] ${s}`);
const dir = mkdtempSync(join(tmpdir(), 'vs3d-machine-')), git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const skip = new Set(['node_modules', 'data', '.studio', 'docs', 'TEMP']);
for (const d of ['core', 'studio', `project-site/${ID}`]) cpSync(join(REPO, d), join(dir, d), { recursive: true, filter: s => !relative(join(REPO, d), s).split(sep).some(x => skip.has(x)) });
for (const f of ['.gitignore', 'AGENTS.md', 'CLAUDE.md']) copyFileSync(join(REPO, f), join(dir, f));
git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'base');
const port = await freePort(), env = { ...process.env, VS3D_USERS: join(dir, 'TEMP', 'users.json'), VS3D_DB: join(dir, 'TEMP', 'studio.db') };
const server = spawn(process.execPath, [join(dir, 'studio', 'vs3d.mjs'), 'ui', '--port', String(port), '--no-open'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; server.stdout.on('data', d => { out += d; }); server.stderr.on('data', d => { out += d; });
const base = `http://127.0.0.1:${port}`, api = `${base}/api/projects/${encodeURIComponent(`@${ID}`)}/machine`, machine = () => JSON.parse(readFileSync(join(dir, 'project-site', ID, 'web', 'machine.json'), 'utf8'));
const post = async (path, body) => { const r = await fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
let browser, n = 0;
const until = async (expr, label, timeout = 30000) => { for (const t = Date.now(); Date.now() - t < timeout; await sleep(100)) if (await browser.evaluate(expr).catch(() => false)) return Date.now() - t; throw new Error(`逾時：${label}`); };
const shot = async name => { if (!shotDir) return; mkdirSync(shotDir, { recursive: true }); writeFileSync(join(shotDir, `${++n}-${name}.png`), await browser.screenshot('png')); };
const mouse = (type, x, y, o = {}) => browser.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...o });
const text = "document.querySelector('.medit')?.innerText || ''";
const field = i => `document.querySelectorAll('.medit-props fieldset')[0].querySelectorAll('input')[${i}]`;
try {
  for (let i = 0; i < 80 && !out.includes('vs3d 介面'); i++) await sleep(250);
  assert.ok(out.includes('vs3d 介面'), '介面沒有啟動：' + out);
  browser = await openBrowser({ width: 1680, height: 1000 });
  await browser.goto(`${base}/#p/${encodeURIComponent(`@${ID}`)}`, '!!document.querySelector(".tabs")'); await until(`[...document.querySelectorAll('.tabs button')].some(b => b.textContent === '編輯')`, '編輯分頁');
  await browser.evaluate(`[...document.querySelectorAll('.tabs button')].find(b => b.textContent === '編輯').click(); true`);
  log(`3D 載入 ${await until(`/節拍 [0-9]/.test(${text})`, '3D 回報 ready')} ms`);

  // 從清單選 → 數值欄 → 拖曳
  const target = opt('--item') || 'NG', first = machine().items.find(i => i.id === target), rev0 = machine().rev;
  await browser.evaluate(`[...document.querySelectorAll('.medit-list button')].find(b => b.innerText.endsWith('· ${target}')).click(); true`); await until(`!!${field(0)}`, '數值欄');
  await browser.evaluate(`document.querySelector('iframe[title="3D 編輯"]').scrollIntoView({ block: 'center' }); true`); await sleep(400); await shot('selected');
  const rect = await browser.evaluate(`(() => { const r = document.querySelector('iframe[title="3D 編輯"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  // 在畫面上掃一遍，找到點下去仍選著同一台設備的位置（各站視角不同，不寫死座標）
  let at = null; const names = {};
  scan: for (let gy = .2; gy < .85; gy += .06) for (let gx = .1; gx < .9; gx += .05) {
    const x = rect.x + rect.w * gx, y = rect.y + rect.h * gy; await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await sleep(25);
    const s = await browser.evaluate(`document.querySelector('.medit-list button.on small')?.textContent.split('· ')[1] || ''`); names[s] = (names[s] || 0) + 1;
    if (s === target) { at = { x, y }; break scan; }
  }
  assert.ok(at, `在 3D 裡點不到 ${target}：${JSON.stringify(names)}`); log(`3D 點選 ${target}`);
  const t1 = Date.now(); await mouse('mousePressed', at.x, at.y); for (let k = 1; k <= 12; k++) { await mouse('mouseMoved', at.x + k * 5, at.y + k * 2); }
  await sleep(120); const dragged = await browser.evaluate(`[0, 1, 2].map(i => +${'document.querySelectorAll(".medit-props fieldset")[0].querySelectorAll("input")[i]'}.value)`); log(`拖曳 12 次移動 ${Date.now() - t1 - 120} ms，預覽 ${dragged}`); await shot('dragging');
  assert.equal(machine().rev, rev0, '拖曳中不能寫檔'); assert.notDeepEqual(dragged, first.offset); assert.ok(dragged.every((v, i) => v === first.offset[i] || v % 10 === 0), '要在 10 mm 格線上'); assert.equal(dragged[1], first.offset[1]);
  await mouse('mouseReleased', at.x + 60, at.y + 24);
  const ms = await until(`/移動 /.test(document.querySelector('.medit [role=status]')?.innerText || '') && /(沒有和別的設備撞到|和別的設備撞到)/.test(${text})`, '存檔與重新載入'); log(`放開到 3D 更新並比對干涉 ${ms} ms`); await shot('moved');
  assert.equal(machine().rev, rev0 + 1, '一次拖曳一筆'); assert.deepEqual(machine().items.find(i => i.id === target).offset, dragged);

  // 復原：內容和一開始相同（版本號往前走）
  await browser.evaluate(`[...document.querySelectorAll('.medit .bar button')].find(b => b.innerText.includes('復原')).click(); true`); await until(`/已復原/.test(${text})`, '復原'); assert.deepEqual(machine().items.find(i => i.id === target), first);
  await browser.evaluate(`[...document.querySelectorAll('.medit .bar button')].find(b => b.innerText.includes('重做')).click(); true`); await until(`/已重做/.test(${text})`, '重做'); assert.deepEqual(machine().items.find(i => i.id === target).offset, dragged); log('復原、重做');

  // 兩人同時改：別人改了另一台 → 自動接上；別人改了同一個欄位 → 擋下，不會覆蓋
  const seen = machine().rev, other = machine().items.find(i => i.id === 'M2').offset;
  assert.equal((await post('/patches', { base: seen, note: 'B', ops: [{ op: 'set', id: 'M2', path: 'offset', value: [other[0], other[1] + 5, other[2]], was: other }] })).status, 200);
  const late = await post('/patches', { base: seen, note: 'A', ops: [{ op: 'set', id: target, path: 'offset', value: first.offset }] }); assert.equal(late.status, 200); assert.equal(late.rebased, true);
  assert.equal((await post('/patches', { base: seen, note: 'A2', ops: [{ op: 'set', id: 'M2', path: 'offset', value: [0, 0, 0] }] })).status, 409); assert.equal(machine().items.find(i => i.id === 'M2').offset[1], other[1] + 5); log('同時修改');

  // 儲存版本：只提交 machine.json，開本機分支
  assert.match(git('status', '--porcelain'), /machine\.json/); const saved = await post('/save', { note: 'e2e' }); assert.ok(saved.commit, JSON.stringify(saved)); assert.match(git('show', '--stat', '--format=%s', 'HEAD'), /machine\.json \|/); assert.equal(git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').length, 1); assert.notEqual(git('branch', '--show-current').trim(), 'main'); log(`儲存版本 ${saved.commit}（${saved.branch}）`);
  console.log('✓ 編輯分頁端對端測試通過');
} catch (e) {
  console.log('✗ ' + (e.stack || e)); process.exitCode = 1; if (browser) await shot('failure').catch(() => { });
  if (browser) console.log(await browser.evaluate(text).catch(() => ''));
} finally {
  await browser?.close(); server.kill(); await sleep(800); rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(process.exitCode || 0);
