// 只在開發時用的 core 模組（網頁編輯器）：發布、匯出時拿掉，站裡動態載入它的地方換成「沒有」。
//   站的寫法：qp.has('edit') ? (await import('@core/edit/editor.js'))?.createEditor({ qp }) : null
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const NODE_ONLY = ['tools', 'template', 'template-machine', 'verify', 'review'];      // 只在 Node 端用、不隨網站發布的 core 資料夾（build-site 略過、check-imports 不准網頁引用）
export const DEV_ONLY = ['edit'];                             // core/ 底下的資料夾
const CALL = new RegExp(`import\\(\\s*(['"])@core/(?:${DEV_ONLY.join('|')})/[^'"]+\\1\\s*\\)`, 'g'), LEFT = new RegExp(`@core/(?:${DEV_ONLY.join('|')})/`);
export function stripDevOnly(src, where = '') {
  const out = src.replace(CALL, 'Promise.resolve(null)');
  if (LEFT.test(out)) throw new Error(`${where}：編輯程式只能用動態 import('@core/edit/…') 載入，不能隨網站發布`);
  return out;
}
/** 建置好的資料夾：改寫所有 .js／.html，回傳改了幾個檔 */
export function stripFolder(dir) {
  let n = 0;
  for (const e of readdirSync(dir)) { const f = join(dir, e); if (statSync(f).isDirectory()) { n += stripFolder(f); continue; } if (!/\.(m?js|html)$/.test(e)) continue; const a = readFileSync(f, 'utf8'); if (!a.includes('@core/')) continue; const b = stripDevOnly(a, f); if (a !== b) { writeFileSync(f, b); n++; } }
  return n;
}
