// 各專案各視角截圖，並可與先前一組截圖逐張比對（遷移與優化的回歸檢查）。
//   node core/tools/shots.mjs [專案…] --out <資料夾> [--compare <基準資料夾>] [--tol 24] [--max 0.002] [--variants]
// --variants：project.json 的 variants 每個情境也各拍一輪（存到 <站>@<情境>/；網址參數取 variants[].query，沒寫就用 params）；預設只拍預設情境。
// 截圖時間取時間軸總長的固定比例，同一專案每次取同樣的視角與時間。
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pickProjects, variantQuery } from './projects.mjs';
import { startServer } from './serve.mjs';
import { openBrowser, sleep } from './cdp.mjs';
import { decodePng, encodePng, diffPng } from './png.mjs';
import { viewNames } from './views.mjs';

export { viewNames };

const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : d; };
const OUT = resolve(opt('--out', 'TEMP/shots')), BASE = opt('--compare', null), TOL = +opt('--tol', 24), MAX = +opt('--max', .002);
const PORT = +opt('--port', 8790), VARIANTS = argv.includes('--variants');
const projects = pickProjects(argv.filter(a => !a.startsWith('--')));
const FRACS = [.12, .31, .5, .69, .88];


const server = await startServer({ port: PORT, quiet: true });
const browser = await openBrowser();
const report = {};
const jobs = projects.flatMap(p => [{ p, id: p.id, extra: '' }, ...(VARIANTS ? p.variants || [] : []).map(v => ({ p, id: `${p.id}@${v.name.replace(/[^\w\u4e00-\u9fff-]+/g, '_')}`, extra: variantQuery(v) }))]);
for (const { p, id, extra } of jobs) {
  const dir = join(OUT, id); mkdirSync(dir, { recursive: true });
  const skip = p.shots?.skip || ['follow'];
  const ok = await browser.goto(`http://127.0.0.1:${PORT}/${encodeURIComponent(p.id)}/?pause&theme=light${extra}`);
  // 視角清單：project.json 的 shots.views → 頁面上的 window.sim.views（陣列或物件的鍵）→ 解析 main.js 的 const views（最後手段）。
  // 2026-11-08 以前只解析原始碼：視角物件不是字面值（例如 const VIEWS = plan.views）時只拍得到 iso
  let live = null;
  if (ok && !p.shots?.views) live = await browser.evaluate(`(() => { const v = window.sim && window.sim.views; return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v) : null; })()`).catch(() => null);
  const views = (p.shots?.views || (live?.length ? live : viewNames(readFileSync(join(p.web, 'js', 'main.js'), 'utf8')))).filter(v => !skip.includes(v));
  const r = report[id] = { ready: ok, views, shots: [], errors: [] };
  if (!ok) { r.errors.push('window.sim 未就緒'); continue; }
  await sleep(1500);
  const total = await browser.evaluate(`+(window.sim.total || document.getElementById('timeline')?.max || 0)`);
  r.total = total;
  const list = [['iso', 0], ...views.map((v, k) => [v, +(total * FRACS[k % FRACS.length]).toFixed(2)]), ['iso', +(total * .97).toFixed(2)]];
  for (const [v, t] of list) {
    await browser.evaluate(`(() => { const s = window.sim; if (s.setView) { s.seekTo(${t}); s.setView(${JSON.stringify(v)}, true); } else if (s.jump) s.jump(0, ${JSON.stringify(v)}, ${t}); else s.seekTo(${t}); return true; })()`).catch(e => r.errors.push(`${v}@${t}: ${e.message.split('\n')[0]}`));
    await browser.frames(); await sleep(400); await browser.frames();
    const name = `${v}@${t}`.replace(/[^\w@.-]/g, '_'), png = await browser.screenshot('png');
    writeFileSync(join(dir, name + '.png'), png);
    const shot = { name };
    if (BASE) {
      const prev = join(resolve(BASE), id, name + '.png');
      if (!existsSync(prev)) shot.diff = 'missing-baseline';
      else { const d = diffPng(decodePng(readFileSync(prev)), decodePng(png), TOL); shot.diff = +d.ratio.toFixed(5); if (d.ratio > MAX && d.image) writeFileSync(join(dir, name + '.diff.png'), encodePng(d.image)); }
    }
    r.shots.push(shot);
  }
  r.errors.push(...browser.errors.splice(0));
  const bad = r.shots.filter(s => typeof s.diff === 'number' ? s.diff > MAX : s.diff);
  console.log(`${id}: ${r.shots.length} 張${BASE ? `，超過門檻 ${bad.length} 張` : ''}${r.errors.length ? `，錯誤 ${r.errors.length}` : ''}`);
  for (const s of bad) console.log(`   ${s.name}  差異 ${s.diff}`);
  for (const e of r.errors) console.log(`   ✗ ${e.slice(0, 200)}`);
}
writeFileSync(join(OUT, 'shots.json'), JSON.stringify(report, null, 2));
await browser.close(); server.close();
const failed = Object.values(report).some(r => r.errors.length || r.shots.some(s => typeof s.diff === 'number' ? s.diff > MAX : s.diff));
process.exit(failed ? 1 : 0);
