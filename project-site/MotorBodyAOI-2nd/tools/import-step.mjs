// 本體 STEP → 網頁與檢查共用的網格模組 web/js/body-mesh.js（網格量化到 0.01 mm，只含幾何，不帶 STEP 檔頭與零件名稱）。
// 座標沿用 STEP：工件軸為 Z，Z = +1.5 為杯口凸緣頂，Z = −69 為法蘭側最低面。
// STEP 讀取、量化、丟掉飛出三角形與寫模組用 core/tools/step-mesh.mjs（occt-import-js 不進版控；第一次使用先在根目錄安裝：
//   npm install --prefix TEMP/occt occt-import-js@0.0.23）
// 用法（在根目錄）：node core/tools/run.mjs MotorBodyAOI-2nd tools/import-step.mjs "project-site/MotorBodyAOI-2nd/docs/<本體>.STEP"
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOcct, readStep, quantize, bounds, dropFlyaway, meshModule } from '../../../core/tools/step-mesh.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) { console.log('用法：import-step.mjs <本體.STEP> [--deflection 0.08]'); process.exit(2); }
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const occt = await loadOcct();
const read = (deflection, angular) => {
  const r = readStep(occt, src, { deflection, angular });
  if (r.meshes.length !== 1) throw new Error('STEP 不是單一實體');
  return r.meshes[0];
};
// 粗網格在某些 B 雲形面會產生飛出去的三角形（例如外框 X 從 121.0 變 123.6）：
// 先用細網格（0.02 mm）求每個面的外框，粗網格裡頂點超出所屬面外框 0.1 mm 的三角形丟掉
const fine = read(.02, .1), m = read(+opt('deflection', .08), .35);
const { index: keep, ranges, dropped } = dropFlyaway(fine, m, .1);
const P = m.attributes.position.array, pos = quantize(P);
if (pos.length / 3 >= 65536) throw new Error('頂點超過 65535，請加大 --deflection');
const index = Uint16Array.from(keep), rangesArr = Uint32Array.from(ranges);   // 每個 B-rep 面的三角形範圍 [first, last]（依面連續）
console.log(`丟掉飛出面外框的三角形 ${dropped} 個`);
const { size } = bounds(P, keep);
const out = meshModule('BODY_MESH', { size, vertices: pos.length / 3, triangles: index.length / 3, brepFaces: rangesArr.length / 2, positions: pos, index, faces: rangesArr },
  '由 tools/import-step.mjs 產生，不要手改。本體網格：座標 ×0.01 mm（Int16），工件軸為 Z；faces 是每個 B-rep 面的三角形範圍 [first, last]。');
writeFileSync(join(HERE, '../web/js/body-mesh.js'), out);
console.log(`body-mesh.js：${pos.length / 3} 頂點、${index.length / 3} 三角形、${rangesArr.length / 2} 個 B-rep 面；外形 ${size.join(' × ')} mm；${(out.length / 1024).toFixed(0)} kB`);
