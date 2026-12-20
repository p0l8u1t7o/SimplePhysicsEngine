// 2D 規劃圖轉 PNG（2026-12-20）：規劃角色不能開瀏覽器，畫完圖看不到效果；用這支把圖轉成 PNG，再用讀檔工具打開看。
//   node studio/tools/svg-png.mjs [--layout .studio/plan/layout2d.json] [檔.svg｜資料夾…] [--out 資料夾] [--width 1600]
//   --layout：用 app 同一套檢查（lib/layout2d.mjs）印出錯誤與提醒，通過就畫成俯視圖再轉 PNG（和提案頁顯示的一樣）
//   資料夾：轉裡面所有 .svg（例如 .studio/plan/sketches）
//   輸出預設 .studio/plan/preview/<檔名>.png；結束碼 0 成功、1 配置資料有錯或轉檔失敗、2 參數錯誤
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkLayout, renderLayoutSvg } from '../lib/layout2d.mjs';

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; };
const layout = opt('--layout'), out = resolve(opt('--out', join('.studio', 'plan', 'preview'))), width = Math.min(3200, Math.max(400, +opt('--width', 1600) || 1600));
if (argv.some(a => a.startsWith('--')) || (!layout && !argv.length)) { console.error('用法：node studio/tools/svg-png.mjs [--layout layout2d.json] [檔.svg｜資料夾…] [--out 資料夾] [--width 1600]'); process.exit(2); }

const jobs = [];           // [名稱, SVG 文字]
let bad = 0;
if (layout) {
  let d; try { d = JSON.parse(readFileSync(layout, 'utf8')); } catch (e) { d = { __error: e.message }; }
  const r = checkLayout(d);
  for (const e of r.errors) console.log(`✗ ${e}`);
  for (const w of r.warnings) console.log(`! ${w}`);
  if (r.ok) { console.log(`✓ 配置資料通過（${d.items.length} 個設備${r.warnings.length ? `、${r.warnings.length} 個提醒` : ''}）`); jobs.push(['layout2d', renderLayoutSvg(d)]); }
  else bad++;
}
for (const a of argv) {
  if (!existsSync(a)) { console.log(`✗ 找不到 ${a}`); bad++; continue; }
  const files = statSync(a).isDirectory() ? readdirSync(a).filter(f => f.toLowerCase().endsWith('.svg')).sort().map(f => join(a, f)) : [a];
  for (const f of files) jobs.push([basename(f).replace(/\.svg$/i, ''), readFileSync(f, 'utf8')]);
}
if (!jobs.length) process.exit(bad ? 1 : 0);

// SVG 的長寬比：viewBox，沒有就用 width／height
const aspect = s => {
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (vb) return +vb[2] / +vb[1];
  const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i.exec(s), h = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i.exec(s);
  return w && h ? +h[1] / +w[1] : 0.75;
};
const { openBrowser } = await import(pathToFileURL(resolve(import.meta.dirname, '..', '..', 'core', 'tools', 'cdp.mjs')).href);
const b = await openBrowser({ width, height: 800 });
try {
  mkdirSync(out, { recursive: true });
  for (const [name, svg] of jobs) {
    const h = Math.max(100, Math.min(8000, Math.round(width * aspect(svg))));
    await b.send('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 1, mobile: false });
    // 用 <img> 顯示：和介面一樣不執行 SVG 裡的腳本；寬度撐滿、高度依長寬比
    const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#fff}img{display:block;width:${width}px;height:${h}px}</style><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">`;
    await b.send('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') });
    const ok = await b.goto ? await (async () => { for (let t = 0; t < 10000; t += 200) { await new Promise(r => setTimeout(r, 200)); if (await b.evaluate('document.images[0]?.complete && document.images[0].naturalWidth > 0').catch(() => false)) return true; } return false; })() : false;
    if (!ok) { console.log(`✗ ${name}：瀏覽器畫不出來（SVG 格式可能有錯）`); bad++; continue; }
    const file = join(out, `${name}.png`);
    writeFileSync(file, await b.screenshot('png'));
    console.log(`→ ${file}`);
  }
} finally { await b.close(); }
process.exit(bad ? 1 : 0);
