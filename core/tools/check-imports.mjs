// 靜態 import 路徑檢查：從各專案 index.html 的 module script 出發，依 importmap 走遍 import 圖，
// 列出找不到的檔案（相對路徑、@core/、three/addons/）。也檢查 index.html 引用的 css／圖片。
// 部署前的第一道關卡；不需瀏覽器。
// 不指定專案時，core 自己會發布的頁面（目錄頁、範例頁、光學檢視）也一起查。
//   node core/tools/check-imports.mjs [專案…]
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, basename, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pickProjects, CORE } from './projects.mjs';
import { NODE_ONLY, DEV_ONLY } from './dev-only.mjs';

const IMPORT_RE = /(?:^|[;\n}\s])(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

// 網址空間：/core/… 與 /<專案>/…，對應到磁碟
function toDisk(url, project) {
  const parts = url.split('/').filter(Boolean);
  if (parts[0] === 'core') return join(CORE, ...parts.slice(1));
  if (decodeURIComponent(parts[0]) === project.id) return join(project.web, ...parts.slice(1).map(decodeURIComponent));
  return null;
}
const strip = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

export function checkProject(p) { return checkPage(readFileSync(join(p.web, 'index.html'), 'utf8'), `/${encodeURIComponent(p.id)}/`, p); }
/** core 會隨網站發布的頁面：[{ id: 'core/catalog/index.html', modules, missing }] */
export function checkCorePages() {
  const out = [], walk = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = join(d, e.name); if (e.isDirectory()) { if (!['vendor', 'test'].includes(e.name) && !(d === CORE && [...NODE_ONLY, ...DEV_ONLY].includes(e.name))) walk(f); } else if (e.name.endsWith('.html')) out.push(f); } };
  walk(CORE);
  return out.sort().map(f => { const dir = ['core', ...relative(CORE, dirname(f)).split(sep)].join('/'); return { id: `${dir}/${basename(f)}`, ...checkPage(readFileSync(f, 'utf8'), `/${dir}/`, { id: '' }) }; });
}
function checkPage(html, base, p) {
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)?.[1] || '{"imports":{}}').imports;
  const abs = (spec, from) => new URL(spec, 'http://x' + from).pathname;
  const resolveSpec = (spec, from) => {
    if (spec.startsWith('.') || spec.startsWith('/')) return abs(spec, from);
    for (const [k, v] of Object.entries(map)) if (k.endsWith('/') ? spec.startsWith(k) : spec === k) return abs(v + (k.endsWith('/') ? spec.slice(k.length) : ''), base);
    return { bare: spec };
  };
  const missing = [], seen = new Set(), queue = [], dev = [];
  for (const m of html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)) queue.push([abs(m[1], base), 'index.html']);
  for (const m of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)) for (const i of strip(m[1]).matchAll(IMPORT_RE)) { const r = resolveSpec(i[1] || i[2], base); typeof r === 'string' ? queue.push([r, 'index.html']) : missing.push(`index.html：無法解析 ${r.bare}`); }
  for (const m of html.matchAll(/<link[^>]+href="([^"]+)"/g)) if (!/^https?:|^data:/.test(m[1])) { const f = toDisk(abs(m[1], base), p); if (!f || !existsSync(f)) missing.push(`index.html：${m[1]}`); }
  // 網頁編輯器（DEV_ONLY）發布時整個拿掉，留到最後走：只從編輯器用到的檢查程式不算問題
  let editor = false;
  while (queue.length || dev.length) {
    if (!queue.length) { editor = true; queue.push(...dev.splice(0)); }
    const [url, from] = queue.pop(); if (seen.has(url)) continue;
    // 本機開得起來、發布後卻是 404：不隨網站發布的 core 資料夾與各模組的 test/
    const seg = url.split('/').filter(Boolean);
    if (!editor && seg[0] === 'core' && DEV_ONLY.includes(seg[1])) { dev.push([url, from]); continue; }
    seen.add(url);
    if (!editor && seg[0] === 'core' && (NODE_ONLY.includes(seg[1]) || seg.includes('test'))) { missing.push(`${from}：${url}（不隨網站發布，網頁不能引用）`); continue; }
    const file = toDisk(url, p);
    if (!file || !existsSync(file)) { missing.push(`${from}：${url}`); continue; }
    if (!/\.m?js$/.test(file)) continue;
    for (const i of strip(readFileSync(file, 'utf8')).matchAll(IMPORT_RE)) {
      const spec = i[1] || i[2], r = resolveSpec(spec, url);
      if (typeof r === 'string') queue.push([r, url]); else missing.push(`${url}：無法解析 ${r.bare}`);
    }
  }
  return { modules: seen.size, missing };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let bad = 0;
  const names = process.argv.slice(2);
  for (const r of [...pickProjects(names).map(p => ({ id: p.id, ...checkProject(p) })), ...(names.length ? [] : checkCorePages())]) {
    bad += r.missing.length;
    console.log(`${r.missing.length ? '✗' : '✓'} ${r.id}：${r.modules} 個模組${r.missing.length ? `，缺 ${r.missing.length}` : ''}`);
    for (const m of r.missing) console.log('   ' + m);
  }
  process.exit(bad ? 1 : 0);
}
