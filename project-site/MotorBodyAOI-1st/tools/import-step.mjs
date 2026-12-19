// 工件 STEP → 網頁與檢查共用的網格模組（網格量化到 0.01 mm，只含幾何，不帶 STEP 檔頭與零件名稱）。
// 本體網格 web/js/body-mesh.js 沿用 MotorBodyAOI-2nd 的同一份（同一顆本體、同一個 B-rep 面編號）；端蓋網格用本工具產生。
// STEP 讀取、合併、量化與寫模組用 core/tools/step-mesh.mjs（occt-import-js 不進版控；第一次使用先在根目錄安裝：
//   npm install --prefix TEMP/occt occt-import-js@0.0.23）
// 用法（在根目錄）：node core/tools/run.mjs MotorBodyAOI-1st tools/import-step.mjs "project-site/MotorBodyAOI-1st/docs/endcover.STEP" endcover-mesh.js COVER_MESH [--deflection 0.12]
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOcct, readStep, mergeMeshes, quantize, bounds, meshModule } from '../../../core/tools/step-mesh.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const [src, outName = 'endcover-mesh.js', exportName = 'COVER_MESH'] = process.argv.slice(2).filter(a => !a.startsWith('--') && !/^\d/.test(a));
if (!src) { console.log('用法：import-step.mjs <工件.STEP> [輸出檔名] [匯出名稱] [--deflection 0.12] [--angular 0.4]'); process.exit(2); }
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const occt = await loadOcct();
const r = readStep(occt, src, { deflection: +opt('deflection', .12), angular: +opt('angular', .4) });
// 多個實體時合併成一個網格（端蓋 STEP 可能分成數個 body）
const { positions: P, index: I } = mergeMeshes(r.meshes);
const pos = quantize(P);
if (pos.length / 3 >= 65536) throw new Error(`頂點 ${pos.length / 3} 超過 65535，請加大 --deflection`);
const index = Uint16Array.from(I);
const { min, max, size } = bounds(P);
const out = meshModule(exportName, { size, min: min.map(v => +v.toFixed(2)), max: max.map(v => +v.toFixed(2)), vertices: pos.length / 3, triangles: index.length / 3, solids: r.meshes.length, positions: pos, index },
  '由 tools/import-step.mjs 產生，不要手改。工件網格：座標 ×0.01 mm（Int16）；min／max 是 STEP 座標的外框（mm）。');
writeFileSync(join(HERE, '../web/js/', outName), out);
console.log(`${outName}：${pos.length / 3} 頂點、${index.length / 3} 三角形、${r.meshes.length} 個實體；外形 ${size.join(' × ')} mm（min ${min.map(v => v.toFixed(1))}）；${(out.length / 1024).toFixed(0)} kB`);
