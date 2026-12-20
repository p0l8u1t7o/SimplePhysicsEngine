// 本庫的 check.mjs 尚無 --out：僅將最後的彙總輸出改到本站 TEMP。
// 所有檢查、門檻、失敗狀態與核心來源保持原樣；不修改 core，也不攔截其他檔案存取。
// 用法：node --import ./tools/check-output-local.mjs ../../core/tools/check.mjs BarrelLidProcessing --quick
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
const target = new URL('../../../core/tools/check.mjs', import.meta.url).href;
const expected = "const tempDir = WORKSPACE && projects.length === 1 ? join(projects[0].dir, 'TEMP') : join(REPO, 'TEMP');";
registerHooks({ load(url, context, nextLoad) {
  const loaded = nextLoad(url, context);
  if (url !== target) return loaded;
  const source = String(loaded.source);
  if (source.split(expected).length !== 2) throw new Error('核心彙總輸出寫法已變更，請移除或更新本站輸出暫代；未執行檢查。');
  return { ...loaded, source:source.replace(expected, `const tempDir = ${JSON.stringify(resolve('TEMP'))};`) };
} });
