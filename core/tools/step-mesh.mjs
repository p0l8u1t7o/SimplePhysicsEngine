// STEP → 網格的共用步驟（core 1.24.0，從 MotorBodyAOI-1st／2nd 的 import-step.mjs 與 PlumbingFixtureInspection 的 import-cad.mjs 收進來）。
// 只給 Node 端的匯入工具用（不進網頁）：找 occt-import-js、讀 STEP、多實體合併、量化到 0.01 mm、丟掉粗網格飛出去的三角形、寫成 JS 模組。
// 產出只含幾何，不帶 STEP 檔頭的作者、公司、零件名稱。
//
// STEP 轉網格用 OpenCascade 的 WebAssembly 版（occt-import-js，不進版控、不放 core/vendor）。第一次使用先在根目錄安裝：
//   npm install --prefix TEMP/occt occt-import-js@0.0.23
// 也可以用環境變數 VS3D_OCCT 指到別處的 occt-import-js 資料夾（studio 的 cad.mjs 用同一個規則）。
//
//   import { loadOcct, readStep, mergeMeshes, quantize, bounds, dropFlyaway, meshModule } from '../../../core/tools/step-mesh.mjs';
//   const occt = await loadOcct();
//   const r = readStep(occt, 'docs/part.STEP', { deflection: .12, angular: .4 });   // 絕對弦高（mm）；ratio: .001 改用外框對角線比例
//   const { positions, index, face } = mergeMeshes(r.meshes);
//   writeFileSync(out, meshModule('PART_MESH', { size, positions: quantize(positions), index: Uint16Array.from(index) }, '由 tools/import-step.mjs 產生，不要手改。'));
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode } from '../geom/codec.js';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OCCT_INSTALL = 'npm install --prefix TEMP/occt occt-import-js@0.0.23';

// occt-import-js 的資料夾：VS3D_OCCT 或本庫 TEMP/occt/node_modules/occt-import-js；沒裝回 null
export function findOcct(env = process.env) {
  const dir = env.VS3D_OCCT || join(REPO, 'TEMP', 'occt', 'node_modules', 'occt-import-js');
  return existsSync(join(dir, 'package.json')) ? dir : null;
}

// 載入 occt（WebAssembly 初始化）；沒裝時印出安裝指令並以 exit 2 結束（給命令列工具用）。要自己處理時給 { exit: false }，沒裝會丟例外
export async function loadOcct({ exit = true } = {}) {
  const dir = findOcct();
  if (!dir) {
    const msg = `找不到 occt-import-js：請先在根目錄執行 ${OCCT_INSTALL}`;
    if (!exit) throw new Error(msg);
    console.error(msg); process.exit(2);
  }
  return createRequire(join(dir, 'package.json'))('occt-import-js')();
}

// 讀 STEP：src 是路徑（相對路徑以本庫根目錄為準）或位元組。deflection：絕對弦高（mm）；ratio：外框對角線比例（給了就用它）
export function readStep(occt, src, { deflection = .1, ratio, angular = .35 } = {}) {
  const bytes = typeof src === 'string' ? new Uint8Array(readFileSync(resolve(REPO, src))) : src;
  const r = occt.ReadStepFile(bytes, ratio != null
    ? { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: ratio, angularDeflection: angular }
    : { linearUnit: 'millimeter', linearDeflectionType: 'absolute_value', linearDeflection: deflection, angularDeflection: angular });
  if (!r.success || !r.meshes.length) throw new Error('STEP 讀取失敗');
  return r;
}

// 多個實體合併成一個網格；face 是每個三角形的 B-rep 面編號（跨實體依序累加）。
// map(x, y, z) → [x, y, z] 可換座標（例如 CAD Z 向上 → 場景 Y 向上：(x, y, z) => [x, z, −y]）
export function mergeMeshes(meshes, { map } = {}) {
  const pos = [], idx = [], face = []; let fbase = 0;
  for (const m of meshes) {
    const off = pos.length / 3, P = m.attributes.position.array, I = m.index.array;
    if (map) for (let i = 0; i < P.length; i += 3) pos.push(...map(P[i], P[i + 1], P[i + 2]));
    else for (const v of P) pos.push(v);
    for (const v of I) idx.push(v + off);
    const tf = new Array(I.length / 3).fill(fbase);
    (m.brep_faces || []).forEach((f, k) => { for (let t = f.first; t <= f.last; t++) tf[t] = fbase + k; });
    face.push(...tf); fbase += (m.brep_faces || [1]).length;
  }
  return { positions: pos, index: idx, face, faces: fbase };
}

// 量化到 1/scale mm（預設 0.01 mm）：Int16（超出範圍丟例外，請加大弦高或改 Int32）或 { type: 'i32' }
export function quantize(values, { scale = 100, type = 'i16', offset } = {}) {
  const T = type === 'i32' ? Int32Array : Int16Array, lim = type === 'i32' ? 2 ** 31 : 32768;
  const out = new T(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = Math.round((values[i] - (offset ? offset[i % 3] : 0)) * scale);
    if (v < -lim || v >= lim) throw new Error(`座標 ${values[i]} 超出 ${type} 範圍（×${scale}）`);
    out[i] = v;
  }
  return out;
}

// 外框：只算 index 用到的頂點（給 index 時），否則全部頂點
export function bounds(positions, index) {
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  const visit = i => { for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], positions[i + k]); max[k] = Math.max(max[k], positions[i + k]); } };
  if (index) for (const v of index) visit(v * 3); else for (let i = 0; i < positions.length; i += 3) visit(i);
  return { min, max, size: max.map((v, k) => +(v - min[k]).toFixed(1)) };
}

// 粗網格在某些 B 雲形面會產生飛出去的三角形：用細網格（同一個 STEP、同一套 B-rep 面）求每個面的外框，
// 粗網格裡有頂點超出所屬面外框 tol（mm）的三角形丟掉。回傳 { index（留下的頂點索引）, ranges（每個面的 [first, last]，空面 last < first）, dropped }
export function dropFlyaway(fine, coarse, tol = .1) {
  if (fine.brep_faces.length !== coarse.brep_faces.length) throw new Error('細、粗網格的 B-rep 面數不同');
  const FP = fine.attributes.position.array, FI = fine.index.array;
  const faceBox = fine.brep_faces.map(f => {
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let t = f.first; t <= f.last; t++) for (let j = 0; j < 3; j++) { const v = FI[t * 3 + j]; for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], FP[v * 3 + k]); b[k + 3] = Math.max(b[k + 3], FP[v * 3 + k]); } }
    return b;
  });
  const P = coarse.attributes.position.array, I0 = coarse.index.array, keep = [], ranges = [];
  let dropped = 0;
  coarse.brep_faces.forEach((f, k) => {
    const b = faceBox[k], first = keep.length / 3;
    for (let t = f.first; t <= f.last; t++) {
      const tri = [I0[t * 3], I0[t * 3 + 1], I0[t * 3 + 2]];
      if (tri.every(v => [0, 1, 2].every(a => P[v * 3 + a] >= b[a] - tol && P[v * 3 + a] <= b[a + 3] + tol))) keep.push(...tri); else dropped++;
    }
    ranges.push(first, keep.length / 3 - 1);
  });
  return { index: keep, ranges, dropped };
}

// 寫成 JS 模組的文字：typed array 用 codec 編碼成字串、各佔一行；相鄰的其他欄位照 JSON 寫在同一行
export function meshModule(exportName, fields, header) {
  const lines = [];
  let scalars = [];
  const flush = () => { if (scalars.length) lines.push(`  ${scalars.join(', ')},`); scalars = []; };
  for (const [k, v] of Object.entries(fields)) {
    if (ArrayBuffer.isView(v)) { flush(); lines.push(`  ${k}: '${encode(v)}',`); } else scalars.push(`${k}: ${JSON.stringify(v)}`);
  }
  flush();
  return `${header ? header.split('\n').map(l => '// ' + l).join('\n') + '\n' : ''}export const ${exportName} = {\n${lines.join('\n')}\n};\n`;
}
