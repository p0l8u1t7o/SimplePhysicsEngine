// 工件 STEP → 網頁與檢查共用的網格模組（網格量化到 0.01 mm，只含幾何，不帶 STEP 檔頭與零件名稱）。
// 本體網格 web/js/body-mesh.js 沿用 MotorBodyAOI-2nd 的同一份（同一顆本體、同一個 B-rep 面編號）；端蓋網格用本工具產生。
// STEP 轉網格用 OpenCascade 的 WebAssembly 版（occt-import-js，不進版控）；第一次使用先在根目錄安裝：
//   npm install --prefix TEMP/occt occt-import-js@0.0.23
// 用法（在根目錄）：node core/tools/run.mjs MotorBodyAOI-1st tools/import-step.mjs "project-site/MotorBodyAOI-1st/docs/endcover.STEP" endcover-mesh.js COVER_MESH [--deflection 0.12]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode } from '../web/js/codec.js';

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, '../../..');
const [src, outName = 'endcover-mesh.js', exportName = 'COVER_MESH'] = process.argv.slice(2).filter(a => !a.startsWith('--') && !/^\d/.test(a));
if (!src) { console.log('用法：import-step.mjs <工件.STEP> [輸出檔名] [匯出名稱] [--deflection 0.12] [--angular 0.4]'); process.exit(2); }
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const occtDir = join(REPO, 'TEMP/occt/node_modules/occt-import-js');
if (!existsSync(occtDir)) { console.error('找不到 occt-import-js：請先執行 npm install --prefix TEMP/occt occt-import-js@0.0.23'); process.exit(2); }
const occt = await createRequire(join(occtDir, 'package.json'))('occt-import-js')();
const step = new Uint8Array(readFileSync(resolve(REPO, src)));
const r = occt.ReadStepFile(step, { linearUnit: 'millimeter', linearDeflectionType: 'absolute_value', linearDeflection: +opt('deflection', .12), angularDeflection: +opt('angular', .4) });
if (!r.success || !r.meshes.length) throw new Error('STEP 讀取失敗');
// 多個實體時合併成一個網格（端蓋 STEP 可能分成數個 body）
const P = [], I = [];
for (const m of r.meshes) {
  const base = P.length / 3;
  for (const v of m.attributes.position.array) P.push(v);
  for (const v of m.index.array) I.push(v + base);
}
const pos = Int16Array.from(P, v => Math.round(v * 100));
if (pos.length / 3 >= 65536) throw new Error(`頂點 ${pos.length / 3} 超過 65535，請加大 --deflection`);
const index = Uint16Array.from(I);
const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[i + k]); max[k] = Math.max(max[k], P[i + k]); }
const size = max.map((v, k) => +(v - min[k]).toFixed(1));
const out = `// 由 tools/import-step.mjs 產生，不要手改。工件網格：座標 ×0.01 mm（Int16）；min／max 是 STEP 座標的外框（mm）。
export const ${exportName} = {
  size: ${JSON.stringify(size)}, min: ${JSON.stringify(min.map(v => +v.toFixed(2)))}, max: ${JSON.stringify(max.map(v => +v.toFixed(2)))}, vertices: ${pos.length / 3}, triangles: ${index.length / 3}, solids: ${r.meshes.length},
  positions: '${encode(pos)}',
  index: '${encode(index)}',
};
`;
writeFileSync(join(HERE, '../web/js/', outName), out);
console.log(`${outName}：${pos.length / 3} 頂點、${index.length / 3} 三角形、${r.meshes.length} 個實體；外形 ${size.join(' × ')} mm（min ${min.map(v => v.toFixed(1))}）；${(out.length / 1024).toFixed(0)} kB`);
