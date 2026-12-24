// core 內建檢查的執行入口（由 core/tools/check.mjs 以子程序呼叫，也可單獨執行）：
//   node core/tools/run.mjs <專案> ../../core/verify/run.mjs <檢查>[,<檢查>…] [--dt=0.5] [--variant=名稱]
// 一次給多項（逗號分隔）時依序執行，每項前後印 @@CHECK <名稱>／@@END <名稱> <結束碼>（check.mjs 依此拆開結果）；
// SHARED 裡的檢查不改場景結構，同一個行程共用每個情境的場景（只建一次，省掉重複的 createProject）；其他檢查各自建場景。
// 檢查：scene（全場干涉＋重合面）、determinism（倒序一致）、layout（空間檢核）、
//       electrical（電控元件在櫃內、不重疊、櫃內連線、穿板孔；project.verify.cables 宣告時另做配線動態取樣；場景沒有電控時略過）、
//       bom（場景的共用模型對照平台的 BOM：場景有但沒列進成本、BOM 有但沒畫出來；舊站只警告，新站（project.json 的 strict）會擋；沒有平台資料庫就略過）
//       physics（core/physics 的烘焙：決定性、靜止接觸穿透、烘焙時間；沒用物理就略過）
//       solar（verify.solar 宣告的光伏陣列：冬至列間遮陰、對照組、追日回溯；沒宣告就略過）
//       dynamics（verify.dynamics 宣告的手臂軌跡：MuJoCo 峰值扭矩、負載力矩、軌跡連續；只警告；沒宣告就略過）
//       motion（場景裡 core 手臂模型的關節：峰值速度對額定、可動範圍、瞬間跳動；只警告；沒有手臂就略過）
//       cycle（節拍分析：各站佔用時間、稼動率、瓶頸；只印一行 CYCLE {...}，給 studio 回填可行性分析）
//       fingerprint（排程指紋＋空間檢核結果，只輸出一行 JSON，供渲染補強前後比對）
// 讀取專案 web/js/project.js 的 createProject({ scene, headless, ...params })，結果寫入 <專案>/review/<檢查>.json。
// project.json 的 "variants": [{ "name": "NG", "params": { "ng": "A1" } }] 會在預設情境之外各跑一次
// （配方、SKU、NG 情境等不同參數會建出不同場景）。
import './dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyScene, sceneText } from './scene.mjs';
import { verifyDeterminism } from './determinism.mjs';
import { fingerprint } from './fingerprint.mjs';
import { verifyElectrical } from './electrical.mjs';
import { verifyPhysics } from './physics.mjs';
import { verifyBom } from './bom.mjs';
import { verifySolar } from './solar.mjs';
import { verifyDynamics } from './dynamics.mjs';
import { verifyMotion } from './motion.mjs';
import { cycleReport } from '../anim/cycle.js';

const checks = (process.argv[2] || '').split(',').filter(Boolean), opts = Object.fromEntries(process.argv.slice(3).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')).map(([k, v]) => [k, v === undefined ? true : k === 'variant' || isNaN(+v) ? v : +v]));
const dir = process.cwd(), file = join(dir, 'web', 'js', 'project.js');
if (!existsSync(file)) { console.log(`略過：${file} 不存在`); process.exit(0); }
const { createProject } = await import(pathToFileURL(file).href);
const meta = existsSync(join(dir, 'project.json')) ? JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) : {};
const variants = [{ name: '預設', params: {} }, ...(meta.variants || [])].filter(v => !opts.variant || v.name === String(opts.variant));
// 名稱打錯時不能變成「0 個情境、通過」，還把 review 覆寫成空的
if (!variants.length) { console.log(`找不到情境「${opts.variant}」；可用：${['預設', ...(meta.variants || []).map(v => v.name)].join('、')}`); process.exit(2); }

// 共用場景的檢查：只讀場景或只呼叫 apply(t)／layoutChecks()（apply 決定性、可倒序，前一項停在哪個時間不影響下一項）
const SHARED = new Set(['layout', 'solar', 'bom', 'dynamics', 'motion', 'determinism']);
const sharedScenes = new Map();
async function build(check, v) {
  if (checks.length > 1 && SHARED.has(check)) {
    if (!sharedScenes.has(v.name)) { const scene = new THREE.Scene(); sharedScenes.set(v.name, { scene, project: await createProject({ scene, headless: true, ...v.params }) }); }
    return sharedScenes.get(v.name);
  }
  const scene = new THREE.Scene();
  return { scene, project: await createProject({ scene, headless: true, ...v.params }) };
}

async function runCheck(check) {
const t0 = Date.now(), runs = [];
for (const v of variants) {
  const { scene, project } = await build(check, v);
  let r;
  if (check === 'scene') r = verifyScene(project, scene, { dt: opts.dt, strict: meta.strict === true, report: s => console.log(`[${v.name}] ${s}`) });
  else if (check === 'determinism') r = verifyDeterminism(project, scene);
  else if (check === 'layout') { const rows = project.layoutChecks?.() || []; r = { ok: rows.every(x => x.ok), count: rows.length, failures: rows.filter(x => !x.ok), rows }; }
  else if (check === 'electrical') r = verifyElectrical(project, scene, { interval: opts.dt, name: v.name });
  else if (check === 'physics') r = await verifyPhysics(project);
  else if (check === 'solar') {
    // 發電量的回歸：上次的 review/solar-checks.json（多情境時找同名的情境）
    const prevFile = join(dir, 'review', 'solar-checks.json'), prev = existsSync(prevFile) ? JSON.parse(readFileSync(prevFile, 'utf8')) : null;
    r = verifySolar(project, { dir, previous: prev?.variants ? prev.variants.find(x => x.variant === v.name) : prev });
  }
  else if (check === 'dynamics') r = await verifyDynamics(project);
  else if (check === 'motion') r = verifyMotion(project, scene, { gate: (meta.gates || []).includes('motion') });
  else if (check === 'bom') { project.apply(0); scene.updateMatrixWorld(true); r = verifyBom(scene, dir, { strict: meta.strict === true }); }
  else if (check === 'cycle') { console.log('CYCLE ' + JSON.stringify(cycleReport(project))); return 0; }
  else if (check === 'fingerprint') r = { ok: true, ...fingerprint(project, scene), layout: (project.layoutChecks?.() || []).map(x => [x.group || '', x.name, !!x.ok, x.value ?? null]) };
  else { console.log('未知檢查：' + check); return 2; }
  runs.push({ variant: v.name, params: v.params, ...r });
  // 配線檢查的額外情境（verify.cables.variants）：只在預設情境宣告一次，各自建場景、只跑配線取樣
  if (check === 'electrical' && v === variants[0]) for (const cv of project.verify?.cables?.variants || []) {
    const s2 = new THREE.Scene(), p2 = await createProject({ scene: s2, headless: true, ...cv.params });
    runs.push({ variant: '配線 ' + cv.name, params: cv.params, ...verifyElectrical(p2, s2, { interval: opts.dt, name: cv.name, cablesOnly: true }) });
  }
}
// 用 runs 而不是 variants 判斷：electrical 的配線額外情境（cables.variants）也在 runs 裡，要一起寫進報告、一起決定通過與否
const result = runs.length === 1 ? runs[0] : { ok: runs.every(r => r.ok), variants: runs };
// 排程指紋只印一行 JSON 給 studio 比對，不寫 review（避免每次跑都產生 git 差異）
if (check === 'fingerprint') { console.log('FINGERPRINT ' + JSON.stringify(result)); return 0; }
// 耗時只印在終端機、不寫進 review（提交的報告只在結果改變時才有差異）
const seconds = +((Date.now() - t0) / 1000).toFixed(1);
const name = { scene: 'scene-verification', determinism: 'determinism', layout: 'layout-checks', electrical: 'electrical-checks', physics: 'physics-checks', bom: 'bom-checks', solar: 'solar-checks', dynamics: 'dynamics-checks', motion: 'motion-checks' }[check];
// 沒有電控的專案不產生 electrical 報告
if (!['electrical', 'physics', 'bom', 'solar', 'dynamics', 'motion'].includes(check) || runs.some(r => r.applicable)) { mkdirSync(join(dir, 'review'), { recursive: true }); writeFileSync(join(dir, 'review', name + '.json'), JSON.stringify(result, null, 2)); }
if (check === 'scene') writeFileSync(join(dir, 'review', name + '.txt'), runs.map(r => (runs.length > 1 ? `# ${r.variant}\n` : '') + sceneText(r)).join('\n'));

for (const r of runs) {
  const tag = runs.length > 1 ? `[${r.variant}] ` : '';
  if (check === 'scene') {
    console.log(tag + JSON.stringify({ ok: r.ok, meshes: r.meshes, moving: r.moving, joints: r.joints, samples: r.samples, dynamic: r.dynamic.length, static: r.static.length, zfight: r.zfight.length, ...(r.unhosted ? { unhosted: r.unhosted.length } : {}), ...(r.suspects ? { suspects: r.suspects.length } : {}) }));
    if (Object.keys(r.envelope).length) console.log(tag + 'envelope', JSON.stringify(r.envelope));
    for (const d of r.dynamic.slice(0, 30)) console.log(tag + 'DYN', d.worst, d.first + '-' + d.last + 's', d.a, '<>', d.b);
    for (const s of r.static.slice(0, 30)) console.log(tag + 'STA', s.worst, s.a, '<>', s.b);
    for (const z of r.zfight.slice(0, 40)) console.log(tag + 'ZF ', z.area + 'mm²', 't=' + z.t, z.a, '<>', z.b);
    if (r.unhosted) console.log(`${tag}  ! ${r.unhosted.length} 組穿插是因為移動件直接掛在場景底下，舊規則沒有報（舊站只警告）：先確認是不是真的穿插；承載關係就把移動件掛到直接承載它的那一段底下（例如手臂底座掛在地軌群組），合理的接觸寫窄的 allow`);
    for (const d of (r.unhosted || []).slice(0, 10)) console.log(tag + '  ! ' + [d.worst, d.first + '-' + d.last + 's', d.a, '<>', d.b].join(' '));
    if (r.suspects) console.log(`${tag}  ! ${r.suspects.length} 組疑似穿插（${meta.strict === true ? '新站會擋' : '舊站只警告'}）：container 靠安裝關係放行、後來才穿進去；thin 穿過薄板；models 同模組兩個模型實例互疊；instanced 牽涉 InstancedMesh`);
    for (const d of (r.suspects || []).slice(0, meta.strict === true ? 30 : 10)) console.log(tag + '  ! ' + [d.rule, d.worst, d.first + '-' + d.last + 's', d.a, '<>', d.b].join(' '));
  } else if (check === 'electrical') {
    if (!r.applicable) { console.log(`${tag}略過：場景沒有電控元件、電盤，也沒有宣告 verify.cables`); continue; }
    console.log(tag + JSON.stringify(r.cablesOnly ? { ok: r.ok, routes: r.cables.report[0].routes, times: r.cables.report[0].samples } : { ok: r.ok, devices: r.devices, connections: r.connections, glands: r.feedthroughs.glands, routes: r.cables?.report[0]?.routes ?? null, times: r.cables?.report[0]?.samples ?? null }));
    for (const f of r.failures.slice(0, 30)) console.log(tag + '  ✗ ' + f);
  } else if (check === 'bom') {
    if (!r.applicable) { console.log(`${tag}略過：沒有 BOM 資料（本機沒有平台資料庫，或站還沒有成本表）`); continue; }
    console.log(tag + JSON.stringify({ ok: r.ok, models: r.sceneModels, lines: r.bomLines, matched: r.matched, sceneOnly: r.sceneOnly.length, bomOnly: r.bomOnly.length }));
    for (const w of r.warnings.slice(0, 30)) console.log(tag + '  ! ' + w);
  } else if (check === 'solar') {
    if (!r.applicable) { console.log(`${tag}略過：沒有宣告 verify.solar`); continue; }
    console.log(`${tag}${r.rows.filter(x => x.ok).length}/${r.rows.length} 通過`);
    for (const x of r.rows) console.log(`${tag}  ${x.ok ? '✓' : '✗'} ${x.name}：${x.value}（${x.note}）`);
  } else if (check === 'dynamics') {
    if (!r.applicable) { console.log(`${tag}略過：沒有宣告 verify.dynamics`); continue; }
    console.log(`${tag}${r.rows.filter(x => x.ok).length}/${r.rows.length} 通過（${r.arms.length} 支手臂，${r.warnings.length} 列警告，只警告不擋）`);
    for (const x of r.rows) console.log(`${tag}  ${!x.ok ? '✗' : x.warn ? '!' : '✓'} ${x.group} ${x.name}：${x.value}（${x.note}）`);
  } else if (check === 'motion') {
    if (!r.applicable) { console.log(`${tag}略過：場景沒有標記的手臂，也沒有宣告 verify.motion.arms`); continue; }
    console.log(`${tag}${r.arms.length} 支手臂、${r.samples} 個取樣點，${r.warnings.length} 列警告（${r.gate ? 'gates 開啟：有警告就不通過' : '只警告不擋'}）`);
    for (const x of r.rows) console.log(`${tag}  ${x.warn ? (r.gate ? '✗' : '!') : '✓'} ${x.group} ${x.name}：${x.value}（${x.note}）`);
  } else if (check === 'physics') {
    if (!r.applicable) { console.log(`${tag}略過：沒有用 core/physics`); continue; }
    console.log(tag + JSON.stringify({ ok: r.ok, bakes: r.bakes, bodies: r.bodies, rest: r.rest, ms: r.ms }));
    for (const f of r.failures) console.log(tag + '  ✗ ' + f);
  } else if (check === 'determinism') {
    console.log(`${tag}${r.ok ? '一致' : '不一致'}：${r.objects} 個物件、${r.samples} 個時間點`);
    for (const f of r.failures) console.log('  ', JSON.stringify(f));
  } else {
    console.log(`${tag}${r.count - r.failures.length}/${r.count} 通過`);
    for (const f of r.failures) console.log('  ✗', f.group || '', f.name, f.value ?? '', f.note ?? '');
  }
}
console.log(`（${seconds} s）`);
return result.ok ? 0 : 1;
}

if (!checks.length) { console.log('用法：run.mjs <檢查>[,<檢查>…]'); process.exit(2); }
let worst = 0;
for (const c of checks) {
  if (checks.length > 1) console.log('@@CHECK ' + c);
  const code = await runCheck(c);
  if (checks.length > 1) console.log(`@@END ${c} ${code}`);
  worst = Math.max(worst, code);
}
process.exit(worst);
