// 機構概念設計包（3D工作室內部產品化 B6）：專案組成有 mech 時，第一段完成後產生 STEP＋加工件尺寸表＋設計說明到 docs/mech/。
// 產生器在根目錄 tools/mech/（共用，Python＋build123d 選用）；這裡用子行程跑 tools/mech/mech.mjs，站的資料模組會載入場景，
// 不能在 app 自己的行程裡 import（會帶進 dom-stub 等全域）。沒裝 build123d 時只寫 fixtures-data.json 並提示安裝方式，不擋流程。
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MECH_CLI = join(REPO, 'tools', 'mech', 'mech.mjs');

// 回傳 { status: 'done'|'skipped'|'failed', out, files, made, message }
export function buildMech(J, { quick = false, pack = false, log = () => {}, timeoutMs = 20 * 60 * 1000 } = {}) {
  return new Promise(res => {
    const args = [MECH_CLI, J.dir, '--json', ...(quick ? ['--quick'] : []), ...(pack ? ['--package'] : [])];
    const p = spawn(process.execPath, args, { cwd: REPO, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let out = '', err = '';
    const timer = setTimeout(() => p.kill(), timeoutMs);
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8');
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('close', code => {
      clearTimeout(timer);
      let r = null; try { r = JSON.parse(out); } catch { }
      if (!r) r = { status: 'failed', message: `tools/mech 沒有結果（結束碼 ${code}）：${(err || out).trim().split('\n').slice(-3).join(' ')}` };
      log(`  機構設計包：${r.message}`);
      if (r.package) { log(`  製造包草稿：加工件 ${r.package.parts} 種${r.package.releasable ? '，自動檢查沒有問題；仍要工程師審核才能發包' : `，${r.package.issues.length} 項要先處理（docs/mech/package/bom.xlsx 的「待處理」頁）`}`); }
      res(r);
    });
    p.on('error', e => { clearTimeout(timer); res({ status: 'failed', message: e.message }); });
  });
}

// 第一段開發提示：專案組成有「機構」時，開發角色要寫資料模組
export const MECH_PROMPT = `- 這個專案的組成有「機構設計包」：自製的非標準件（轉接板、支架、治具板、鋁擠型框架；市購品不算）另外寫 \`tools/mech-data.mjs\`，第一段完成後 app 用它產生 STEP、加工件尺寸表與設計說明（\`docs/mech/\`）。
  - 尺寸與位置寫成常數放在 \`web/js/\`（例如 \`web/js/fixtures.js\` 匯出 \`FIXTURE_PARTS\`），場景（\`project.js\` 畫方塊）和 \`tools/mech-data.mjs\` 都從這裡讀，場景與 CAD 才會一致。
  - \`tools/mech-data.mjs\` 的 default export 回傳 \`{ title, prefix, assemblies: [{ template: 'parts', id, frame: 'world', parts: [...] }] }\`；\`parts\` 每件 \`{ name, type: 'plate'|'block'|'extrusion'|'angle', size, pos, rot, holes, slots, material, note }\`（holes、slots 只有 plate、block 可以用），座標是場景的世界座標（mm、y 朝上），欄位說明在 \`tools/mech/README.md\`。
  - \`project.json\` 加 \`"mech": { "data": "tools/mech-data.mjs" }\`。只做到概念設計（外形、鎖孔、調整長孔），不做工程圖、公差與強度。`;
