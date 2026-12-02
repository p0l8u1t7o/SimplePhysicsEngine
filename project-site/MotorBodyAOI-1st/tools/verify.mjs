// 本站自有檢查（快速檢查會跑）：
//   1. 12 面對照：STEP 網格上各面的 Z、半徑範圍與 body.js 的對照表一致
//   2. 取像覆蓋：新增 4 台相機、7 個拍攝姿態（工件座標的拍攝設定）用 STEP 射線重算，12 面覆蓋、照明都 ≥ 99%
//   3. 對照組：拿掉 P3-2（手臂傾 50° 斜看杯內壁）時杯內壁（面 8、9）一定要掉覆蓋，抓不到代表檢查失效
//   4. 兩種模式（本體、端蓋）的面板檢核（IK、限位、節拍）全部通過；每顆工件最後都在 Pass 或 NG 皮帶上、NG 只有示範的那一顆
//   5. 新增清單：相機 4 台（2026-12-02 降費：全部 12.3 MP USB3），每台都有拍攝姿態；不挖台面（HOLES 空）
//   7. 亮度：每個姿態、每個面都有亮度設定，且都在頻閃過驅動上限內
//   6. 客戶名稱整字檢查：本站進版控的檔案不得出現單獨的那個英文縮寫（名單只放長字串，見根目錄規則）
//   node core/tools/run.mjs MotorBodyAOI-1st tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProject, N_PARTS, NG_PART } from '../web/js/project.js';
import { coverageReport, checkFaceGeometry } from '../web/js/coverage.js';
import { BODY_CAMERAS, NEW_CAMERAS, SEGMENTS, segmentTiming } from '../web/js/body-optics.js';
import { brightnessPlan } from '../web/js/brightness.js';
import { HOLES } from '../web/js/layout.js';

const SITE = fileURLToPath(new URL('..', import.meta.url));
const failures = [], notes = [];

// 1. 12 面對照
failures.push(...checkFaceGeometry());

// 2. 覆蓋重算（新增 4 台、7 個姿態）
const { summary } = coverageReport({ cameras: BODY_CAMERAS });
for (const [no, f] of Object.entries(summary.faces)) if (f.coverage < 99 || f.lit < 99) failures.push(`面 ${no} 覆蓋 ${f.coverage}%、照明 ${f.lit}%（< 99%）`);

// 3. 對照組：少了傾 50° 斜看杯內壁的姿態，杯內壁一定看不全
{
  const s = coverageReport({ cameras: BODY_CAMERAS.filter(c => c.id !== 'P3-2') }).summary.faces;
  const worst = Math.min(s[8].coverage, s[9].coverage);
  if (!(worst < 80)) failures.push(`對照組失效：拿掉 P3-2 後面 8、9 覆蓋仍有 ${worst}%`);
  else notes.push(`對照組：拿掉 P3-2 後面 8／9 覆蓋 ${s[8].coverage}%／${s[9].coverage}%`);
}

// 4. 兩種模式的面板檢核與出料
const result = { ok: false, brightness: [], modes: {}, faces: Object.fromEntries(Object.entries(summary.faces).map(([k, f]) => [k, f.coverage])), notes, failures };
for (const mode of ['body', 'cover']) {
  const project = createProject({ scene: new THREE.Scene(), mode });
  for (const r of project.layoutChecks()) if (!r.ok) failures.push(`${mode} ${r.group}：${r.name}（${r.value}）`);
  const st = project.apply(project.total);
  const ends = Array.from({ length: N_PARTS }, (_, k) => st[`part${k + 1}`].ref.split(':')[0]);
  ends.forEach((e, k) => { const want = k === NG_PART ? 'ng' : 'pass'; if (e !== want) failures.push(`${mode} 第 ${k + 1} 顆最後在 ${e}（應為 ${want}）`); });
  result.modes[mode] = { ct: +project.ct.toFixed(2), total: +project.total.toFixed(2), ends };
}

// 5. 新增清單
const n24 = NEW_CAMERAS.filter(c => c.sensor === '24MP').length, n12 = NEW_CAMERAS.filter(c => c.sensor === '12MP').length;
if (NEW_CAMERAS.length !== 4 || n24 !== 0 || n12 !== 4) failures.push(`新增相機數量不符：共 ${NEW_CAMERAS.length}（24.5MP ${n24}、12.3MP ${n12}）`);
for (const c of NEW_CAMERAS) if (!c.segs.length) failures.push(`${c.id} 沒有拍攝姿態`);
// 幀率：等速段每圈張數（12 停 × 每停張數）÷ 等速時間 ≤ 相機滿解析度幀率
for (const sg of SEGMENTS) { const t = segmentTiming(sg); if (t.spin) { const need = sg.frames * t.perPos / t.run; if (need > t.fps + 1e-6) failures.push(`${sg.id} 需要 ${need.toFixed(1)} fps，超過相機 ${t.fps} fps`); } }
if (HOLES.length) failures.push(`台面仍有 ${HOLES.length} 個挖口（已拍板不挖台面）`);

// 7. 亮度設定
{
  const rows = brightnessPlan();
  for (const s of SEGMENTS) for (const f of s.faces) { const r = rows.find(x => x.seg === s.id && x.face === f); if (!r) failures.push(`${s.id} 面 ${f} 沒有亮度設定`); else if (r.hdr) failures.push(`${s.id} 面 ${f} 亮度 ${r.bright}% 超過頻閃上限`); }
  result.brightness = rows.map(r => ({ seg: r.seg, face: r.face, bright: r.bright }));
}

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
