// 離線主圖：用光線追蹤輸出一張靜態圖（簡報封面、提案用）。
//   node core/tools/hero.mjs <站> [--view iso] [--t 12.5] [--size 1920x1080] [--samples 300] [--out 檔案.png]
//        [--exposure 1] [--env 1] [--background "#e8ebee"] [--bounces 5] [--tiles 2] [--denoise 強度] [--studio] [--beams] [--query mode=cover]
//   - 場景、視角、時間和網頁相同；線條、標籤與相機光錐不畫（--beams 保留光錐）。
//   - --studio：換成淺色大地面與淺色背景（提案、簡報用），不加就是網頁原本的地面與背景。
//   - 取樣順序固定：同一台電腦、相同設定重跑，結果相同；不同顯示卡會有很小的差異。
//   - 圖檔裡（PNG 文字區塊 spe-hero）與旁邊的 .json 都記錄設計版本、提交編號與全部設定，之後可以照著重出。
//   - 輸出預設在 TEMP/hero/（不進版控）。取樣愈多雜訊愈少：看構圖用 50，正式圖用 300 以上；最後會做保留邊緣的降噪（--denoise 0 關閉）。
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { CORE, pickProjects } from './projects.mjs';
import { startServer } from './serve.mjs';
import { openBrowser, sleep } from './cdp.mjs';

/** 在 PNG 的 IHDR 後面插入一段 iTXt（UTF-8）文字 */
export function pngWithText(png, key, text) {
  const body = Buffer.concat([Buffer.from('iTXt' + key + '\0\0\0\0\0', 'latin1'), Buffer.from(text, 'utf8')]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(body.length - 4); crc.writeUInt32BE(crc32(body)); const at = 8 + 12 + png.readUInt32BE(8);
  return Buffer.concat([png.subarray(0, at), len, body, crc, png.subarray(at)]);
}
/** 讀回 pngWithText 寫入的文字；沒有就回傳 null */
export function pngText(png, key) {
  for (let i = 8; i < png.length;) { const n = png.readUInt32BE(i), d = png.subarray(i + 8, i + 8 + n); if (png.toString('latin1', i + 4, i + 8) === 'iTXt' && d.toString('latin1', 0, key.length + 1) === key + '\0') return d.toString('utf8', key.length + 5); i += 12 + n; }
  return null;
}
/** 設計版本：有 machine.json 用它的雜湊，沒有就用 project.js */
export function designVersion(web) {
  const file = ['machine.json', 'js/project.js'].map(f => join(web, f)).find(existsSync);
  return file ? { file: file.slice(web.length + 1).replaceAll('\\', '/'), sha256: createHash('sha256').update(readFileSync(file, 'utf8').replaceAll('\r\n', '\n')).digest('hex').slice(0, 16) } : null;
}

async function main() {
  const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; }, flag = k => { const i = argv.indexOf(k); return i >= 0 && !!argv.splice(i, 1); };
  const set = { view: opt('--view', 'iso'), t: opt('--t', null), size: opt('--size', '1920x1080'), samples: +opt('--samples', 300), exposure: opt('--exposure', null), env: +opt('--env', 1), background: opt('--background', null), bounces: +opt('--bounces', 5), tiles: +opt('--tiles', 2), denoise: opt('--denoise', null), studio: flag('--studio'), beams: flag('--beams'), query: opt('--query', '') };
  set.denoise = set.denoise == null ? +(.6 / Math.sqrt(set.samples)).toFixed(4) : +set.denoise;           // 雜訊隨取樣數的平方根變小，降噪強度跟著減
  const outOpt = opt('--out', null), names = argv.filter(a => !a.startsWith('--')), odd = argv.filter(a => a.startsWith('--'));
  const [width, height] = (/^(\d+)x(\d+)$/.exec(set.size) ?? []).slice(1).map(Number);
  if (names.length !== 1 || odd.length || !width || width > 7680 || height > 4320 || !(set.samples >= 1) || !(set.bounces >= 1) || !(set.tiles >= 1) || !(set.denoise >= 0)) { console.log(`${odd.length ? `不認得的選項：${odd.join('、')}\n` : ''}用法：node core/tools/hero.mjs <站> [--view iso] [--t 秒] [--size 1920x1080] [--samples 300] [--out 檔案.png] [--exposure n] [--env n] [--background "#rrggbb"] [--bounces 5] [--tiles 2] [--denoise 強度] [--studio] [--beams] [--query mode=cover]`); process.exit(2); }
  const [p] = pickProjects(names), server = await startServer({ port: 0, quiet: true }), t0 = Date.now(); let code = 0, browser = null;
  try {
    // Vulkan 編譯光線追蹤的著色器只要一兩秒，Direct3D 要二十幾秒；這台電腦沒有可用的 Vulkan 時才退回 Direct3D
    for (const angle of ['vulkan', 'd3d11']) {
      browser = await openBrowser({ width: 1280, height: 720, angle });
      const ready = await browser.goto(`http://127.0.0.1:${server.address().port}/${encodeURIComponent(p.id)}/?pause&theme=dark&quality=low${set.query ? '&' + set.query : ''}`);
      const gpu = ready && await browser.evaluate(`(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; })()`);
      if (ready && !/swiftshader|software|basic render/i.test(gpu)) { set.gpu = gpu; break; }
      if (angle === 'd3d11') { if (!ready) throw new Error('頁面載入逾時：window.sim 沒有就緒'); set.gpu = gpu; console.log('沒有可用的顯示卡，改用軟體計算，會非常慢'); break; }
      await browser.close(); browser = null;
    }
    await sleep(1000);
    const info = await browser.evaluate(`(() => { const s = window.sim, v = s.views; return { total: +(s.total || 0), views: Array.isArray(v) ? v : Object.keys(v || {}) }; })()`);
    if (info.views.length && !info.views.includes(set.view)) throw new Error(`沒有這個視角：${set.view}（有：${info.views.join('、')}）`);
    set.t = set.t == null ? +(info.total * .5).toFixed(2) : Math.max(0, Math.min(info.total, +set.t)); if (!Number.isFinite(set.t)) throw new Error('--t 要是秒數');
    await browser.evaluate(`(() => { sim.seekTo(${set.t}); sim.setView(${JSON.stringify(set.view)}, true); return true; })()`); await browser.frames();
    const args = { width, height, bounces: set.bounces, tiles: set.tiles, exposure: set.exposure == null ? null : +set.exposure, background: set.background, beams: set.beams, studio: set.studio, env: set.env };
    const scene = await browser.evaluate(`(async () => { window.__hero = await import('/core/tools/hero/page.js'); return __hero.start(${JSON.stringify(args)}); })()`);
    console.log(`${p.id} ${set.view}@${set.t}s：${scene.meshes} 個網格、${Math.round(scene.triangles / 1000)}k 三角形、${scene.materials} 種材質；不畫的：${Object.entries(scene.skipped).map(([k, n]) => `${k} ${n}`).join('、') || '無'}`);
    let s, shown = 0;
    for (;;) {
      s = await browser.evaluate(`__hero.advance(${set.samples})`); if (s.lost) throw new Error('顯示卡中斷了工作：把 --tiles 調大（例如 4）再試');
      if (s.error) throw new Error(`WebGL 錯誤 ${s.error}`); if (s.samples >= set.samples - 1e-6) break;
      if (Date.now() - shown > 15000) { shown = Date.now(); console.log(s.compiling ? '編譯著色器…' : `${Math.floor(s.samples)}/${set.samples}  ${((Date.now() - t0) / 1000).toFixed(0)} s`); }
    }
    const png = Buffer.from((await browser.evaluate(`__hero.finish(${set.denoise})`)).split(',')[1], 'base64');
    let commit = null; try { commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: CORE, encoding: 'utf8' }).trim() + (execFileSync('git', ['status', '--porcelain', '--', p.web, CORE], { cwd: CORE, encoding: 'utf8' }).trim() ? '＋未提交的改動' : ''); } catch { /* 不在 git 裡 */ }
    const meta = { project: p.id, design: designVersion(p.web), commit, core: readFileSync(join(CORE, 'VERSION'), 'utf8').trim(), ...set }, text = JSON.stringify(meta);
    const out = resolve(outOpt ?? join('TEMP', 'hero', `${p.id}-${set.view}-${set.t}.png`.replace(/[^\w@.-]/g, '_'))); mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, pngWithText(png, 'spe-hero', text)); writeFileSync(out.replace(/\.png$/i, '') + '.json', JSON.stringify(meta, null, 2) + '\n');
    console.log(`${out}  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    const errors = browser.errors.filter(e => !/deprecated/.test(e)); for (const e of errors) console.log('✗ ' + e.slice(0, 300)); if (errors.length) code = 1;
  } catch (e) { console.log('✗ ' + (e.message || e)); for (const x of (browser?.errors ?? []).slice(0, 5)) console.log('  ' + x.slice(0, 500)); code = 1; }
  await browser?.close(); server.close(); process.exit(code);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
