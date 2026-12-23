// 由 core/template 建立新專案：
//   node core/tools/new-project.mjs <資料夾名稱> "<中文標題>" ["首頁一句說明"] [--machine]
// --machine：設備、位置、動作寫在 web/machine.json 的站（core/machine），一開始是空的，在 3D工作室的「編輯」分頁擺設備；沒有加就是手寫 project.js 的範例
// 建好後就能用 serve.mjs 開啟、check.mjs 檢查，推送後自動出現在 GitHub Pages 首頁。
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync, statSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { CORE, ROOT, PROJECTS_DIR } from './projects.mjs';
import { slug } from './check-scope.mjs';

const args = process.argv.slice(2), machine = args.includes('--machine'), [id, title, summary = ''] = args.filter(a => a !== '--machine');
if (!id || !title) { console.log('用法：node core/tools/new-project.mjs <資料夾名稱> "<中文標題>" ["首頁一句說明"] [--machine]'); process.exit(2); }
// Windows 會自動去掉資料夾名稱結尾的空白和點，實際名稱就和 project.json 等檔案裡的 id 對不上
if (!/^[\w][\w .-]*$/.test(id) || /[ .]$/.test(id)) throw new Error('資料夾名稱請用英數、空白、- 或 _，而且不能以空白或 . 結尾');
const dest = join(ROOT, id);
// 使用者常先建資料夾、把圖面與規格放進 docs/：只有 docs/ 時沿用（檔案不動），有其他內容就不建
if (existsSync(dest) && !readdirSync(dest).every(n => n === 'docs')) throw new Error(`已存在：${dest}`);

cpSync(join(CORE, 'template'), dest, { recursive: true });
if (machine) cpSync(join(CORE, 'template-machine'), dest, { recursive: true, force: true });
const vars = { __ID__: id, __TITLE__: title, __SUMMARY__: summary || title, __URL__: encodeURIComponent(id), __SLUG__: slug(id),
  __MACHINE_ID__: id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'machine',      // 設計資料的 id 只能是小寫英數與單一連字號（core/machine/schema.js）
  __CORE_VERSION__: readFileSync(join(CORE, 'VERSION'), 'utf8').trim() };
// 依檔案類型跳脫：JSON 字串（引號、反斜線）、HTML 文字（< > &）；範本的 index.html 版面骨架（#topbar／#side／#bottombar）只代換標題與說明
const escape = { json: v => JSON.stringify(v).slice(1, -1), html: v => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') };
// 範本可能是唯讀的（studio 工作區的 core），複製出來的檔案一律改成可寫
const walk = d => { for (const e of readdirSync(d)) { const f = join(d, e); if (statSync(f).isDirectory()) { walk(f); continue; } chmodSync(f, 0o644); if (/\.(js|mjs|json|html|css|md|bat)$/.test(e)) { const esc = escape[e.split('.').pop()] || (v => v); let s = readFileSync(f, 'utf8'); for (const [k, v] of Object.entries(vars)) s = s.split(k).join(esc(v)); writeFileSync(f, s); } } };
walk(dest);
console.log(`已建立 ${dest}
  開啟：node core/tools/serve.mjs "${id}"
  檢查：node core/tools/check.mjs "${id}"
  規則：${PROJECTS_DIR}/${id}/AGENTS.md 填入規格摘要；從這個資料夾啟動的代理只能改本站（.claude/settings.json 寫檔關卡、pre-commit）
  docs/ 放使用者提供的圖面與規劃文件，只留本機（根目錄 .gitignore 的 /${PROJECTS_DIR}/*/docs/ 已涵蓋）；結構檢查：node core/tools/check-structure.mjs "${id}"`);
