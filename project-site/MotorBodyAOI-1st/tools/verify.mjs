// 本站自有檢查（快速檢查會跑）：
//   1. 12 面對照：STEP 網格上各面的 Z、半徑範圍與 body.js 的對照表一致
//   2. 取像覆蓋：新增 7 台相機（工件座標的拍攝設定）用 STEP 射線重算，12 面覆蓋、照明都 ≥ 99%
//   3. 對照組：拿掉 B3-1（反射鏡探頭）時杯內壁（面 8、9）一定要掉覆蓋，抓不到代表檢查失效
//   4. 兩種模式（本體、端蓋）的面板檢核（IK、限位、節拍）全部通過；每顆工件最後都在 Pass 或 NG 皮帶上、NG 只有示範的那一顆
//   5. 新增清單：相機 7 台（5MP 4、1.6MP 3），每台都有拍攝段
//   6. 客戶名稱整字檢查：本站進版控的檔案不得出現單獨的那個英文縮寫（名單只放長字串，見根目錄規則）
//   node core/tools/run.mjs MotorBodyAOI-1st tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProject, N_PARTS, NG_PART } from '../web/js/project.js';
import { coverageReport, checkFaceGeometry } from '../web/js/coverage.js';
import { BODY_CAMERAS, NEW_CAMERAS, SEGMENTS } from '../web/js/body-optics.js';

const SITE = fileURLToPath(new URL('..', import.meta.url));
const failures = [], notes = [];

// 1. 12 面對照
failures.push(...checkFaceGeometry());

// 2. 覆蓋重算（新增 7 台）
const { summary } = coverageReport({ cameras: BODY_CAMERAS });
for (const [no, f] of Object.entries(summary.faces)) if (f.coverage < 99 || f.lit < 99) failures.push(`面 ${no} 覆蓋 ${f.coverage}%、照明 ${f.lit}%（< 99%）`);

// 3. 對照組：少了反射鏡探頭，杯內壁一定看不全
{
  const s = coverageReport({ cameras: BODY_CAMERAS.filter(c => c.id !== 'B3-1') }).summary.faces;
  const worst = Math.min(s[8].coverage, s[9].coverage);
  if (!(worst < 80)) failures.push(`對照組失效：拿掉 B3-1 後面 8、9 覆蓋仍有 ${worst}%`);
  else notes.push(`對照組：拿掉 B3-1 後面 8／9 覆蓋 ${s[8].coverage}%／${s[9].coverage}%`);
}

// 4. 兩種模式的面板檢核與出料
const result = { ok: false, modes: {}, faces: Object.fromEntries(Object.entries(summary.faces).map(([k, f]) => [k, f.coverage])), notes, failures };
for (const mode of ['body', 'cover']) {
  const project = createProject({ scene: new THREE.Scene(), mode });
  for (const r of project.layoutChecks()) if (!r.ok) failures.push(`${mode} ${r.group}：${r.name}（${r.value}）`);
  const st = project.apply(project.total);
  const ends = Array.from({ length: N_PARTS }, (_, k) => st[`part${k + 1}`].ref.split(':')[0]);
  ends.forEach((e, k) => { const want = k === NG_PART ? 'ng' : 'pass'; if (e !== want) failures.push(`${mode} 第 ${k + 1} 顆最後在 ${e}（應為 ${want}）`); });
  result.modes[mode] = { ct: +project.ct.toFixed(2), total: +project.total.toFixed(2), ends };
}

// 5. 新增清單
const n5 = NEW_CAMERAS.filter(c => c.sensor === '5MP').length, n16 = NEW_CAMERAS.filter(c => c.sensor === '1.6MP').length;
if (NEW_CAMERAS.length !== 7 || n5 !== 4 || n16 !== 3) failures.push(`新增相機數量不符：共 ${NEW_CAMERAS.length}（5MP ${n5}、1.6MP ${n16}）`);
for (const c of NEW_CAMERAS) if (!SEGMENTS.some(s => s.id === c.seg)) failures.push(`${c.id} 沒有對應的拍攝段 ${c.seg}`);

// 6. 單獨英文縮寫的整字檢查（生成的網格資料先去掉編碼字串）
const BANNED = new RegExp('(^|[^A-Za-z])' + ['n', 's', 'k'].join('') + '([^A-Za-z]|$)', 'i');   // 拆開寫，避免本檔自己被擋
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return ['docs', 'review', 'node_modules', '.studio', 'TEMP'].includes(n) ? [] : statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of walk(SITE).filter(p => /\.(js|mjs|json|md|html|css)$/.test(p))) {
  const text = readFileSync(f, 'utf8').replace(/'(i16|u16|u32|f32):[A-Za-z0-9+/=]+'/g, "''");
  text.split('\n').forEach((l, i) => { if (BANNED.test(l)) failures.push(`${relative(SITE, f)}:${i + 1} 出現客戶縮寫`); });
}

result.ok = !failures.length;
mkdirSync(join(SITE, 'review'), { recursive: true });
writeFileSync(join(SITE, 'review/verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ ok: result.ok, modes: result.modes, failures: failures.slice(0, 10), notes }));
process.exit(result.ok ? 0 : 1);
