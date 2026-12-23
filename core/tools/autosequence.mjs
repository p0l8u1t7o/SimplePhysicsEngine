// AutoSequence 骨架（平台升級 W44）：由站的設計資料 web/machine.json 輸出三個檔案，給 AutoSequence 建專案時匯入。
//   node core/tools/autosequence.mjs <站> [--out 資料夾] [--schema-repo 路徑]
//   - 預設寫到 <站>/docs/autosequence/（不進版控）：md-fragment.json、design-values.json、sequence.json。
//   - 只輸出本平台擁有的欄位；旁邊有 AutoSequence 時，用它的 schema（x-owner）逐欄確認，並把骨架加上設計建議值後交給它的驗證程式。
//   - 引用規則（點位重複、指到不存在的設備…）在它的 Python 驗證程式裡，需要 jsonschema（requirements.txt；VS3D_PYTHON 可指定 Python）。沒裝就只查格式，並註明。
//   - 對 AutoSequence 只讀不寫。找不到時照樣輸出，但註明沒有驗證。
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { pickProjects, REPO } from './projects.mjs';
import { loadSchemaIfPresent } from './twin-schema.mjs';
import './register.mjs';

const VENDOR = { denso: 'DENSO', fanuc: 'FANUC', abb: 'ABB', yaskawa: 'YASKAWA', kuka: 'KUKA', epson: 'EPSON', nachi: 'NACHI' }, MODEL = { 'denso-vs068': 'VS-068', 'denso-vm60b1': 'VM-60B1', 'denso-cobotta-pro900': 'COBOTTA PRO 900', 'denso-hsr065': 'HSR065' };

/** 站的設計資料 → 骨架。時間取自編譯後的專案（每個情境各編譯一次） */
export async function skeletonOf(p) {
  await import('@core/verify/dom-stub.mjs');
  const [{ autosequenceSkeleton }, { ARMS }, { armLimits }, THREE] = await Promise.all([import('@core/machine/handover.js'), import('@core/machine/arms.js'), import('@core/machine/motion.js'), import('three')]);
  const m = JSON.parse(readFileSync(join(p.web, 'machine.json'), 'utf8')); if (!m.devices?.length) throw new Error('設計資料沒有電控裝置（devices），沒有內容可以輸出');
  const { createProject } = await import(pathToFileURL(join(p.web, 'js', 'project.js')).href), schedule = {};
  for (const v of [{}, ...(p.variants || []).map(v => v.params || {})]) { const q = createProject({ scene: new THREE.Scene(), ...v }); if (q.steps && !schedule[q.recipe ?? 'default']) schedule[q.recipe ?? 'default'] = new Map(q.steps.map(s => [s.id, { start: s.start, dur: s.dur }])); }
  const arms = Object.fromEntries(m.items.filter(i => ARMS[i.ref]).map(i => { const A = ARMS[i.ref]; return [i.id, { vendor: VENDOR[i.ref.split('-')[0]], model: MODEL[i.ref], joints: A.joints, limits: A.limits, speed: armLimits({ ...A, linear: new Set(A.linear || []) }).max }]; }));
  let commit = ''; try { commit = execFileSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* 沒有 git */ }
  return autosequenceSkeleton(m, { name: p.id, arms, schedule, revision: `machine.json rev ${m.rev}${commit ? `; ${commit}` : ''}` });
}
// 它的 Python 驗證程式（MD-R 規則）：回傳 { errors, warnings }；沒有 Python 或 jsonschema 時回傳 null。不在它的資料夾留下快取檔
function rulesOf(dir, md, python = process.env.VS3D_PYTHON || 'python') {
  const tmp = mkdtempSync(join(tmpdir(), 'md-')), file = join(tmp, 'merged.md.json');
  try {
    writeFileSync(file, JSON.stringify(md)); const r = spawnSync(python, [join(dir, 'tools', 'validate.py'), 'md', file], { encoding: 'utf8', windowsHide: true, timeout: 60000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } });
    if (r.error || /ModuleNotFoundError|can't open file|requires a different Python/.test(r.stderr)) return null;
    const L = r.stdout.split(/\r?\n/).map(l => l.trim()).filter(Boolean), pick = re => L.filter(l => re.test(l));
    const errors = pick(/^ERROR\b/); return { errors: r.status === 0 ? [] : errors.length ? errors : [(r.stderr || r.stdout).trim().slice(-400)], warnings: pick(/^WARN/) };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
/** 用 AutoSequence 的 schema 檢查：回傳 { checked, rules, release, owner: [路徑], errors: [訊息], warnings }；rules：引用規則有沒有查到 */
export async function checkSkeleton(s, { repo = null } = {}) {
  const S = await loadSchemaIfPresent({ repo }); if (!S) return { checked: false, owner: [], errors: [], warnings: [] };
  const { ownerViolations, mergeSkeleton } = await import('@core/machine/handover.js');
  const dirs = ['schemas/machine-description/v2', 'schemas/common/v2'], schemas = Object.fromEntries(dirs.flatMap(d => readdirSync(join(S.dir, d)).filter(f => f.endsWith('.schema.json')).map(f => [f, JSON.parse(readFileSync(join(S.dir, d, f), 'utf8'))])));
  const md = mergeSkeleton(s), v = S.schema.validateMachineDescription(md), R = v.valid ? rulesOf(S.dir, md) : null, text = e => typeof e === 'string' ? e : [e.rule || e.code, e.path || e.where, e.message].filter(Boolean).join(' ');
  return { checked: true, rules: !!R, release: S.release, owner: ownerViolations(s.fragment, schemas), errors: [...(v.errors || []).map(text), ...(R?.errors || [])], warnings: [...(v.warnings || []).map(text), ...(R?.warnings || [])] };
}

async function main() {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] : null; }, out = opt('--out'), repo = opt('--schema-repo');
  if (argv.length !== 1 || argv[0].startsWith('--')) { console.log('用法：node core/tools/autosequence.mjs <站> [--out 資料夾] [--schema-repo 路徑]'); process.exit(1); }
  const [p] = pickProjects(argv); if (!existsSync(join(p.web, 'machine.json'))) throw new Error(`${p.id} 沒有設計資料（web/machine.json）`);
  const s = await skeletonOf(p), c = await checkSkeleton(s, { repo }), dir = resolve(out || join(p.dir, 'docs', 'autosequence')), F = s.fragment;
  for (const t of c.owner) console.log(`✗ 不該輸出的欄位：${t}`); for (const t of c.errors) console.log(`✗ AutoSequence 驗證：${t}`); for (const t of c.warnings) console.log(`! ${t}`);
  for (const t of s.skipped) console.log(`! 沒有輸出 ${t}`); for (const a of F.provenance.assumptions || []) console.log(`? 假設 ${a.entity} ${a.fields.join('、')}：${a.note['zh-Hant']}`);
  if (c.owner.length || c.errors.length) { console.log('沒有寫檔'); process.exit(1); }
  mkdirSync(dir, { recursive: true }); for (const [f, v] of [['md-fragment.json', F], ['design-values.json', s.design], ['sequence.json', s.sequence]]) writeFileSync(join(dir, f), JSON.stringify(v, null, 2) + '\n');
  console.log(`設備 ${F.devices.length}、I/O ${F.io?.length ?? 0}、軸 ${F.axes?.length ?? 0}、致動器 ${F.actuators?.length ?? 0}、感測器 ${F.sensors?.length ?? 0}、手臂 ${F.robots?.length ?? 0}；步驟 ${s.sequence.recipes.map(r => `${r.name} ${r.steps.length}`).join('、')}`);
  console.log(c.checked ? `✓ 只含本平台擁有的欄位；加上設計建議值後通過 AutoSequence ${c.release} 的${c.rules ? '格式與引用規則' : '格式'}驗證${c.rules ? '' : '（引用規則沒有查：Python 沒有 jsonschema）'}` : '! 找不到 AutoSequence，沒有驗證'); console.log(`寫到 ${dir}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(e => { console.error(`✗ ${e.message}`); process.exit(1); });
