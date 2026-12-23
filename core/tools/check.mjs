// 統一檢查：依各專案 project.json 的 checks 設定執行，所有專案用同一套流程。
//   node core/tools/check.mjs [專案…] [--quick] [--only 名稱,…] [--shard i/n | --core-only] [--jobs N]
// --jobs N：同時跑 N 站（預設 1；每站的輸出跑完才一起印；ui 檢查的 port 依工作序號從 UI_PORT（預設 8771）往上加）。
// layout、solar、bom、dynamics、motion、determinism 在同一個行程依序跑、共用場景（core/verify/run.mjs 的多項模式），各自一列結果。
// --quick：部署前的快速檢查（GitHub Actions 使用）；不加則跑完整檢查。
//
// project.json：
//   "checks": {
//     "quick": ["tools/verify.mjs"],                      // 快速＋完整都跑
//     "full":  ["tools/verify-detail.mjs", …]             // 只在完整檢查跑
//   }
// core 本身（不指定專案時才跑）：imports（會發布的目錄頁與範例頁，快速）、names（core、tools、scripts、studio 與根目錄文件）、models（core/models 每個模型走完狀態範圍的干涉與重合面，快速）、modules（core/modules 機構模組的契約、規格系列、決定性與干涉，快速）、examples（core/examples/segment2 第二段範例的電控與配線檢查，快速）、
//   physics（core/examples/physics 七個情境：Node 與瀏覽器烘焙逐位元相同、分析數字合理，快速）、dynamics（MuJoCo 手臂動力學）、
//   solar（core/solar 的 SPA、追日、遮陰、全年發電在 Node 與無頭 Chrome 逐位元相同，快速）、engineering（structure、geo、solar、physics、weather、tools/cfd 的 node:test）、
//   machine（core/examples/machine：設計資料編譯出來的範例，干涉、倒序、手臂速度，Node 與瀏覽器結果相同，快速）、
//   twin（core/twin 的 Twin Protocol 引擎測試：分框、握手、鎖步、cmd、故障、決定性、孿生用 schema（AutoSequence/schema）版本檢查，快速）。
// core 內建檢查（每個專案都跑；後三項需要 web/js/project.js）：
//   imports      靜態 import 路徑（快速）
//   determinism  倒序／跳播一致（快速）
//   layout       project.layoutChecks() 空間檢核（快速）
//   scene        全場動態／靜態干涉＋重合面閃爍（快速）
//   bom          場景的共用模型對照平台的 BOM（舊站只警告；新站 project.json 的 strict 會擋；本機沒有平台資料庫就略過）
//   physics      core/physics 的烘焙：再烘焙一次雜湊相同、靜止接觸穿透、烘焙時間（快速；沒用物理就略過）
//   electrical   電控元件在櫃內、不重疊、櫃內連線、穿板孔；project.verify.cables 宣告時另做配線動態取樣（快速；沒有電控就略過）
//   motion       core 手臂模型（userData.robot）的關節速度對額定、可動範圍、姿態跳換（快速；預設只警告，project.json 的 gates 有 motion 時會擋；沒有手臂就略過）
//   structure    開發架構：project.json、AGENTS.md／CLAUDE.md、寫檔關卡、docs/ 不進版控、favicon、importmap（check-structure.mjs，快速；不管專案是哪個工具做的）
//   names        不得出現用戶名稱（本機名單 .private/client-names.txt 或工作區 .studio/client-names.txt；沒有名單就略過，快速）
//   ui           標準互動測試：桌面／手機直向／手機橫向／觸控平板的播放列、選單、側欄、標籤與版面（ui-check.mjs，只在完整檢查）
// project.json 的 "core" 可覆寫：{ "skip": ["scene"], "quick": ["scene"] }
import { writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pickProjects, REPO, CORE, WORKSPACE } from './projects.mjs';
import { runScript } from './run.mjs';
import { checkProject as checkImports, checkCorePages } from './check-imports.mjs';
import { scanDirs, clientNames } from './check-names.mjs';
import { checkStructure, strayFolders } from './check-structure.mjs';

const argv = process.argv.slice(2), quick = argv.includes('--quick');
const only = (() => { const i = argv.indexOf('--only'); return i >= 0 ? argv.splice(i, 2)[1].split(',') : null; })();
// --shard i/n：只跑第 i 組站（依專案順序輪流分成 n 組，CI 平行用），不跑 core 本身的檢查；--core-only：只跑 core 本身的檢查
const shard = (() => { const i = argv.indexOf('--shard'); if (i < 0) return null; const [k, n] = argv.splice(i, 2)[1].split('/').map(Number); if (!(n >= 1 && k >= 1 && k <= n)) { console.error('--shard 要寫 i/n，例如 2/4'); process.exit(2); } return { k, n }; })();
const jobsN = (() => { const i = argv.indexOf('--jobs'); if (i < 0) return 1; const n = +argv.splice(i, 2)[1]; if (!(n >= 1)) { console.error('--jobs 要給正整數'); process.exit(2); } return Math.floor(n); })();
const coreOnly = argv.includes('--core-only'), named = argv.filter(a => !a.startsWith('--'));
const CORE_LEVEL = !named.length && !shard;
const projects = coreOnly ? [] : pickProjects(named).filter((p, i) => !shard || i % shard.n === shard.k - 1);
const RUN = join(CORE, 'verify', 'run.mjs');
// 一項檢查的輸出 → 一列結果
function summarize(out, code) {
  const lines = out.trim().split('\n');
  // 每個情境一行摘要（scene 的 JSON、determinism 的「一致」、layout 的「通過」）
  const summary = lines.filter(l => /^(\[[^\]]+\] )?(\{|一致|不一致|\d+\/\d+ 通過|\d+ 支手臂)|略過/.test(l)).map(l => l.replace(/"(meshes|moving|joints|samples)":\d+,?/g, '').slice(0, 140));
  return { ok: code === 0, note: summary.join(' ／ ') || `exit ${code}`, detail: code ? lines.slice(-25) : [] };
}
const viaRunner = (check, args = []) => async p => { const r = await runScript(p, RUN, [check, ...args], { echo: false }); return summarize(r.out, r.code); };
// 共用場景的內建檢查（順序：先跑只讀初始狀態的 layout，最後跑會走遍時間軸的 determinism）
const MERGED = ['layout', 'solar', 'bom', 'dynamics', 'motion', 'determinism'];
async function runMerged(p, names) {
  const r = await runScript(p, RUN, [names.join(',')], { echo: false });
  const parts = {}, re = /^@@CHECK (\S+)\r?\n([\s\S]*?)^@@END \1 (-?\d+)/gm;
  for (const m of r.out.matchAll(re)) parts[m[1]] = { out: m[2], code: +m[3] };
  // 行程中途結束（例如 createProject 丟例外）：沒有結束標記的項目都算失敗，附上輸出的最後幾行
  return Object.fromEntries(names.map(n => [n, parts[n] ? summarize(parts[n].out, parts[n].code) : { ok: false, note: `exit ${r.code}`, detail: r.out.trim().split('\n').slice(-25) }]));
}
const BUILTIN = {
  imports: { quick: true, run: async p => { const r = checkImports(p); return { ok: !r.missing.length, note: `${r.modules} 個模組`, detail: r.missing }; } },
  structure: { quick: true, run: async p => { const r = checkStructure(p); return { ok: !r.length, note: r.length ? `${r.length} 項不符` : '通過', detail: r }; } },
  names: { quick: true, run: async p => { const n = clientNames(); if (!n.length) return { ok: true, note: '沒有名單，略過' }; const h = scanDirs([p.dir], n); return { ok: !h.length, note: h.length ? `${h.length} 處出現用戶名稱` : `通過（名單 ${n.length} 個）`, detail: h.slice(0, 20).map(x => `${x.file.slice(p.dir.length + 1)}${x.line ? ':' + x.line : '（檔名）'}：改成中性描述`) }; } },
  determinism: { quick: true, needsProject: true, merged: true, run: viaRunner('determinism') },
  layout: { quick: true, needsProject: true, merged: true, run: viaRunner('layout') },
  scene: { quick: true, needsProject: true, run: viaRunner('scene') },     // 干涉與閃爍也擋部署
  electrical: { quick: true, needsProject: true, run: viaRunner('electrical') },
  physics: { quick: true, needsProject: true, run: viaRunner('physics') },     // core/physics 的烘焙（沒用就略過）
  bom: { quick: true, needsProject: true, merged: true, run: viaRunner('bom') },     // 場景 ↔ 平台 BOM（舊站只警告、strict 新站會擋；沒有 BOM 資料就略過）
  solar: { quick: true, needsProject: true, merged: true, run: viaRunner('solar') },     // verify.solar：冬至列間遮陰與對照組（沒宣告就略過）
  dynamics: { quick: true, needsProject: true, merged: true, run: viaRunner('dynamics') },   // verify.dynamics：手臂峰值扭矩、負載力矩（只警告；沒宣告就略過）
  motion: { quick: true, needsProject: true, merged: true, run: viaRunner('motion') },       // core 手臂的關節速度、可動範圍、姿態跳換（預設只警告，gates 有 motion 時會擋；沒有手臂就略過）
  ui: { quick: false, run: async p => {
    const r = await runScript(p, join(CORE, 'tools', 'ui-check.mjs'), [p.id, '--port', String(p.uiPort ?? (process.env.UI_PORT || 8771))], { echo: false }), lines = r.out.trim().split('\n');
    const rows = lines.filter(l => /^[✓✗] /.test(l));
    return { ok: r.code === 0, note: rows.map(l => l.replace(/^.*· /, '').split('  ').slice(0, 2).join(' ')).join(' ／ ') || `exit ${r.code}`, detail: r.code ? lines.filter(l => l.startsWith('✗')).concat(lines.slice(-5)) : [] };
  } },
};

const split = cmd => cmd.match(/"[^"]*"|\S+/g).map(s => s.replace(/^"|"$/g, ''));
const results = [];
// core 本身：會隨網站發布的頁面（目錄頁、範例頁、光學檢視）的 import；引用不發布的資料夾也算缺檔
if (CORE_LEVEL && (!only || only.includes('imports'))) {
  const t0 = Date.now(), r = checkCorePages(), bad = r.flatMap(p => p.missing.map(m => `${p.id}：${m}`)), sec = (Date.now() - t0) / 1000;
  results.push({ project: 'core', check: 'imports', ok: !bad.length, note: `${r.length} 頁${bad.length ? `，缺 ${bad.length}` : ''}`, seconds: +sec.toFixed(1) });
  console.log(`${bad.length ? '✗' : '✓'} core · imports  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  for (const b of bad) console.log('     ' + b);
}
// core 本身：共用模型（core/models）的干涉與重合面；指定專案時略過
if (CORE_LEVEL && (!only || only.includes('models'))) {
  const t0 = Date.now(), r = await runScript({ dir: CORE }, join(CORE, 'verify', 'models.mjs'), [], { echo: false });
  const lines = r.out.trim().split('\n'), sec = (Date.now() - t0) / 1000;
  results.push({ project: 'core', check: 'models', ok: r.code === 0, note: `${lines.filter(l => l.startsWith('✓')).length}/${lines.filter(l => /^[✓✗]/.test(l)).length} 個模型`, seconds: +sec.toFixed(1) });
  console.log(`${r.code === 0 ? '✓' : '✗'} core · models  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (r.code) for (const l of lines.filter(l => !l.startsWith('✓'))) console.log('     ' + l);
}
// core 本身：機構模組（core/modules）的契約、規格系列端點、決定性、干涉與重合面；還沒有模組時照常通過
if (CORE_LEVEL && (!only || only.includes('modules'))) {
  const t0 = Date.now(), r = await runScript({ dir: CORE }, join(CORE, 'verify', 'modules.mjs'), [], { echo: false });
  const lines = r.out.trim().split('\n'), sec = (Date.now() - t0) / 1000, rows = lines.filter(l => /^[✓✗] /.test(l) && !l.includes('還沒有登記'));
  results.push({ project: 'core', check: 'modules', ok: r.code === 0, note: rows.length ? `${rows.filter(l => l.startsWith('✓')).length}/${rows.length} 個模組` : '還沒有模組', seconds: +sec.toFixed(1) });
  console.log(`${r.code === 0 ? '✓' : '✗'} core · modules  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (r.code) for (const l of lines.filter(l => !l.startsWith('✓'))) console.log('     ' + l);
}
// core 本身：物理範例（core/examples/physics）七個情境決定性（Node 與瀏覽器相同）、分析數字合理
if (CORE_LEVEL && (!only || only.includes('physics'))) {
  const t0 = Date.now(), r = await runScript({ dir: CORE }, join(CORE, 'examples', 'physics', 'check.mjs'), [], { echo: false });
  const lines = r.out.trim().split('\n'), sec = (Date.now() - t0) / 1000;
  results.push({ project: 'core', check: 'physics', ok: r.code === 0, note: lines.find(l => /^[✓✗]/.test(l))?.slice(2) || `exit ${r.code}`, seconds: +sec.toFixed(1) });
  console.log(`${r.code === 0 ? '✓' : '✗'} core · physics  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (r.code) for (const l of lines.slice(1)) console.log('     ' + l);
}
// core 本身：手臂動力學（MuJoCo，core/examples/dynamics）：靜態扭矩對照手算、決定性、檢查列
if (CORE_LEVEL && (!only || only.includes('dynamics'))) {
  const t0 = Date.now(), r = await runScript({ dir: CORE }, join(CORE, 'examples', 'dynamics', 'check.mjs'), [], { echo: false });
  const lines = r.out.trim().split('\n'), sec = (Date.now() - t0) / 1000;
  results.push({ project: 'core', check: 'dynamics', ok: r.code === 0, note: lines.find(l => /^[✓✗]/.test(l))?.slice(2) || `exit ${r.code}`, seconds: +sec.toFixed(1) });
  console.log(`${r.code === 0 ? '✓' : '✗'} core · dynamics  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (r.code) for (const l of lines.slice(1)) console.log('     ' + l);
}
// core 本身：日照（core/solar）跨引擎決定性：SPA、追日、遮陰、全年發電在 Node 與無頭 Chrome 逐位元相同
if (CORE_LEVEL && (!only || only.includes('solar'))) {
  const t0 = Date.now(), r = await runScript({ dir: CORE }, join(CORE, 'solar', 'test', 'browser-check.mjs'), [], { echo: false });
  const lines = r.out.trim().split('\n'), sec = (Date.now() - t0) / 1000;
  results.push({ project: 'core', check: 'solar', ok: r.code === 0, note: lines.find(l => /^[✓✗]/.test(l))?.slice(2) || `exit ${r.code}`, seconds: +sec.toFixed(1) });
  console.log(`${r.code === 0 ? '✓' : '✗'} core · solar  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (r.code) for (const l of lines.slice(1)) console.log('     ' + l);
}
// core 本身：案場工程模組的單元測試（core/structure 鋼構、core/piping 管路與水力、core/geo 座標／地形／點雲／現況比對、core/solar 日照、core/physics 的布料／流體與 core/weather 天候）
if (CORE_LEVEL && (!only || only.includes('engineering'))) {
  const files = [...['structure', 'geo', 'solar', 'physics', 'electrical', 'anim', 'tools', 'robot', 'models', 'modules', 'verify', 'machine', 'edit', 'ui'].map(m => join(CORE, m, 'test')), join(REPO, 'tools', 'cfd', 'test'), join(REPO, 'tools', 'mech', 'test')].flatMap(d => { return existsSync(d) ? readdirSync(d).filter(f => f.endsWith('.test.mjs')).sort().map(f => join(d, f)) : []; });
  const t0 = Date.now(), r = await runScript({ dir: CORE }, '--test', files, { echo: false });
  const sec = (Date.now() - t0) / 1000, num = k => +(new RegExp(`^ℹ ${k} (\\d+)`, 'm').exec(r.out)?.[1] ?? NaN);
  results.push({ project: 'core', check: 'engineering', ok: r.code === 0 && num('fail') === 0, note: `${num('pass')}/${num('tests')} 項（${files.length} 個測試檔）`, seconds: +sec.toFixed(1) });
  console.log(`${results.at(-1).ok ? '✓' : '✗'} core · engineering  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (!results.at(-1).ok) for (const l of r.out.split('\n').filter(l => /^✖|not ok|Error/.test(l)).slice(0, 15)) console.log('     ' + l);
}
// core 本身：第二段範例（core/examples/segment2，電控、配線、相機）仍然通過電控與配線檢查
if (CORE_LEVEL && (!only || only.includes('examples'))) {
  const t0 = Date.now(), r = await runScript({ dir: CORE }, join(CORE, 'examples', 'segment2', 'check.mjs'), [], { echo: false });
  const lines = r.out.trim().split('\n'), sec = (Date.now() - t0) / 1000;
  results.push({ project: 'core', check: 'examples', ok: r.code === 0, note: lines.find(l => /^[✓✗]/.test(l))?.slice(2) || `exit ${r.code}`, seconds: +sec.toFixed(1) });
  console.log(`${r.code === 0 ? '✓' : '✗'} core · examples  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (r.code) for (const l of lines.slice(1)) console.log('     ' + l);
}
// core 本身：設計資料（core/machine）編譯出來的範例：兩個配方的干涉、倒序、手臂速度，Node 與瀏覽器結果相同
if (CORE_LEVEL && (!only || only.includes('machine'))) {
  const t0 = Date.now(), r = await runScript({ dir: CORE }, join(CORE, 'examples', 'machine', 'check.mjs'), [], { echo: false });
  const lines = r.out.trim().split('\n'), sec = (Date.now() - t0) / 1000;
  results.push({ project: 'core', check: 'machine', ok: r.code === 0, note: lines.find(l => /^[✓✗]/.test(l))?.slice(2) || `exit ${r.code}`, seconds: +sec.toFixed(1) });
  console.log(`${r.code === 0 ? '✓' : '✗'} core · machine  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (r.code) for (const l of lines.slice(1)) console.log('     ' + l);
}
// core 本身：Twin Protocol 引擎（core/twin 的 node:test，含決定性與禁止呼叫的靜態檢查）；
// 需要孿生用 schema（AutoSequence/schema）的項目在找不到相鄰 checkout 時略過，並在說明裡寫出略過幾項（不算通過，Q-22）
if (!WORKSPACE && CORE_LEVEL && (!only || only.includes('twin'))) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--test', '--test-timeout=60000', 'core/twin/test/*.test.mjs'], { cwd: REPO, encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || ''), num = k => +(new RegExp(`ℹ ${k} (\\d+)`).exec(out)?.[1] ?? 0), sec = (Date.now() - t0) / 1000;
  const pass = num('pass'), fail = num('fail'), skip = num('skipped');
  results.push({ project: 'core', check: 'twin', ok: r.status === 0 && fail === 0, note: `${pass}/${pass + fail + skip} 項${skip ? `（略過 ${skip} 項：找不到孿生用 schema（AutoSequence/schema））` : ''}`, seconds: +sec.toFixed(1) });
  console.log(`${results.at(-1).ok ? '✓' : '✗'} core · twin  ${results.at(-1).note}  (${sec.toFixed(1)} s)`);
  if (!results.at(-1).ok) for (const l of out.split('\n').filter(l => /^✖|Error/.test(l)).slice(0, 20)) console.log('     ' + l);
}
// 專案根目錄底下沒有 web/index.html 的資料夾：check、首頁、studio 都看不到（例如別的工具手動建的站）；指定專案時略過
if (CORE_LEVEL && (!only || only.includes('structure'))) {
  const stray = strayFolders();
  results.push({ project: 'core', check: 'structure', ok: !stray.length, note: stray.length ? `${stray.length} 個資料夾不是專案` : '通過', seconds: 0 });
  console.log(`${stray.length ? '✗' : '✓'} core · structure  ${results.at(-1).note}`);
  for (const n of stray) console.log(`     ${n}：沒有 web/index.html，用 new-project.mjs 建立`);
}
// 站以外的檔案（core、tools、scripts、studio、根目錄文件）也不得出現用戶名稱；studio/data、node_modules 不掃
if (!WORKSPACE && CORE_LEVEL && (!only || only.includes('names'))) {
  const n = clientNames();
  const dirs = ['core', 'tools', 'scripts', '.github', '.githooks', 'studio/lib', 'studio/ui/src', 'studio/templates', 'studio/test',
    'studio/ui/index.html', 'studio/ui/vite.config.js', 'studio/ui/package.json', '.gitignore',
    'AGENTS.md', 'CLAUDE.md', 'README.md', 'REQUIREMENTS.md', 'PENDING.md', 'requirements.txt', 'studio/README.md', 'studio/vs3d.mjs'].map(d => join(REPO, d));
  const h = n.length ? scanDirs(dirs, n) : [];
  results.push({ project: 'core', check: 'names', ok: !h.length, note: !n.length ? '沒有名單，略過' : h.length ? `${h.length} 處出現用戶名稱` : `通過（名單 ${n.length} 個）`, seconds: 0 });
  console.log(`${h.length ? '✗' : '✓'} core · names  ${results.at(-1).note}`);
  for (const x of h.slice(0, 20)) console.log(`     ${x.file.slice(REPO.length + 1)}${x.line ? ':' + x.line : '（檔名）'}：改成中性描述`);
}
async function checkProject(p, log) {
  const out = [];
  const scripts = [...(p.checks?.quick || []), ...(quick ? [] : p.checks?.full || [])];
  const hasProject = existsSync(join(p.web, 'js', 'project.js')), cc = p.core || {};
  const builtins = Object.entries(BUILTIN).filter(([k, b]) => (!b.needsProject || hasProject) && !(cc.skip || []).includes(k) && (!quick || b.quick || (cc.quick || []).includes(k)));
  const jobs = [...builtins.map(([k, b]) => ({ name: k, run: () => b.run(p) })),
    ...scripts.map(cmd => ({ name: cmd, run: async () => { const [script, ...args] = split(cmd); const r = await runScript(p, script, args, { echo: false }); return { ok: r.code === 0, note: `exit ${r.code}`, detail: r.code ? r.out.trim().split('\n').slice(-12) : [] }; } }))];
  const selected = jobs.filter(job => !only || only.some(o => job.name.includes(o)));
  // 共用場景的內建檢查：第一項開跑時一次跑完全部，其餘項目取結果
  const mergedNames = selected.filter(j => BUILTIN[j.name]?.merged).map(j => j.name).sort((a, b) => MERGED.indexOf(a) - MERGED.indexOf(b));
  let merged = null;
  if (mergedNames.length > 1) for (const j of selected) if (mergedNames.includes(j.name)) j.run = () => (merged ||= runMerged(p, mergedNames)).then(m => m[j.name]);
  for (const job of selected) {
    const t0 = Date.now(); let r;
    try { r = await job.run(); } catch (e) { r = { ok: false, note: e.message.split('\n')[0], detail: [String(e.stack || e)] }; }
    const sec = (Date.now() - t0) / 1000;
    out.push({ project: p.id, check: job.name, ok: r.ok, note: r.note, seconds: +sec.toFixed(1) });
    log(`${r.ok ? '✓' : '✗'} ${p.id} · ${job.name}  ${r.note || ''}  (${sec.toFixed(1)} s)`);
    if (!r.ok) for (const d of r.detail || []) log('     ' + d);
  }
  return out;
}
if (jobsN === 1) for (const p of projects) results.push(...await checkProject(p, s => console.log(s)));
else {
  // 平行：N 個工作輪流取站；每站輸出先緩衝，跑完一起印（不會交錯）；結果依原本的站順序排
  const done = new Array(projects.length), basePort = +(process.env.UI_PORT || 8771);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobsN, projects.length) }, async (_, w) => {
    while (next < projects.length) {
      const i = next++, buf = [];
      done[i] = await checkProject({ ...projects[i], uiPort: basePort + w }, s => buf.push(s));
      console.log(buf.join('\n'));
    }
  }));
  for (const d of done) results.push(...d);
}
// --only 打錯名稱時一項都沒跑：不能當成通過，也不要覆寫上一次的結果檔
// --core-only 又指定站名時也一樣（站被排除、core 層也沒跑）
if (!results.length) { console.log(`\n${only ? `--only ${only.join(',')} 沒有對到任何檢查項目` : '參數組合沒有對到任何專案或檢查（例如 --core-only 不能和站名一起用）'}，沒有執行任何檢查`); process.exit(2); }
// 物理與工程計算略過的項目（core 1.25.0，3D工作室內部產品化 B3）：沒宣告就略過的檢查不算「驗過」，摘要列出來，評估時確認這些站確實不需要
const SKIPPABLE = ['physics', 'dynamics', 'solar'];
const skipped = new Map();
for (const r of results) {
  if (r.project === 'core' || !SKIPPABLE.includes(r.check) || !r.ok) continue;
  const parts = String(r.note || '').split(' ／ '), n = parts.filter(s => /略過/.test(s)).length;
  if (!n) continue;
  r.skipped = n === parts.length ? 'all' : 'some';
  skipped.set(r.project, [...(skipped.get(r.project) || []), r.check + (r.skipped === 'some' ? `（${n}/${parts.length} 個方案）` : '')]);
}
if (skipped.size) {
  console.log('\n略過的物理與工程計算（沒有宣告，等於沒驗；新站的可行性分析要在物理適用性表寫明不用的原因）：');
  for (const [p, list] of skipped) console.log(`  ${p}：${list.join('、')}`);
}
const failed = results.filter(r => !r.ok);
// 工作區模式只檢查單一專案時，結果寫在該專案的 TEMP/（代理的沙箱只能寫自己的專案資料夾）
// 本庫模式從站資料夾啟動的受限代理（Codex workspace-write）寫不到根目錄 TEMP/：只查一站時改寫到該站的 TEMP/；
// 彙總檔寫不出來只警告，不影響結束碼（之前檢查全過仍因 EPERM 以 1 結束，代理只好自己寫轉接工具）
const summaryDirs = [...new Set([WORKSPACE && projects.length === 1 ? join(projects[0].dir, 'TEMP') : join(REPO, 'TEMP'), ...(projects.length === 1 ? [join(projects[0].dir, 'TEMP')] : [])])];
const summaryFile = quick ? 'check-quick.json' : 'check-full.json', summary = JSON.stringify({ at: new Date().toISOString(), quick, results }, null, 2);
if (!summaryDirs.some(d => { try { mkdirSync(d, { recursive: true }); writeFileSync(join(d, summaryFile), summary); return true; } catch { return false; } }))
  console.log(`\n! 彙總檔 ${summaryFile} 寫不出來（${summaryDirs.join('、')} 都沒有寫入權限），不影響檢查結果`);
console.log(`\n${results.length - failed.length}/${results.length} 通過${failed.length ? '；失敗：' + failed.map(f => `${f.project} · ${f.check}`).join('、') : ''}`);
process.exit(failed.length ? 1 : 0);
