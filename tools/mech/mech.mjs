// 機構概念設計包（3D工作室內部產品化 B6）：站的場景參數 → fixtures-data.json → build123d → STEP＋尺寸表＋設計說明。
//   node tools/mech/mech.mjs <站名或資料夾> [--out <資料夾>] [--quick（不出預覽圖）] [--only id,id] [--python <python.exe>]
//                                         [--compare <基準 STEP 資料夾>] [--package] [--json]
// 站要有資料模組：project.json 的 "mech": { "data": "tools/mech-data.mjs" }（預設就是這個路徑），default export 回傳 fixtures-data
//   （樣板與欄位見 tools/mech/README.md）。資料模組從網頁同一份參數與場景取值，場景與 CAD 因此一致。
// 輸出（預設站的 docs/mech/，只留本機）：每組 STEP、全部一個 STEP、parts.csv（加工件尺寸表）、design-notes.md（設計說明）、
//   made-parts.json、shapes.json、預覽 PNG；站的 review/mech.json（進版控）記摘要。資料宣告 sceneFile 時，把 CAD 算出的零件方塊寫回站的場景模組（有變才寫）。
// Python 端要有 build123d（選用）：依序找 --python、MECH_PYTHON、TEMP/cadenv、.venv、python；都沒有就略過並提示安裝方式（結束碼 0）。
// --package：另出製造包的草稿到 <輸出>/package/（組合件與單件 STEP、DXF、尺寸草圖 PDF、BOM、審圖清單、量測表、manifest），並自動檢查草圖與設計；
//   有不能發包的問題時結束碼 1，檔案照樣輸出。只做到概念設計與草稿，不做正式工程圖、公差與強度。
import '../../core/tools/register.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, cpSync, rmSync } from 'node:fs';
import { join, resolve, basename, relative, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { designVersion, versionText, clearPackage, writePackage, KIND } from './package.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, '..', '..');
export const INSTALL_HINT = 'uv venv TEMP/cadenv --python 3.12 && uv pip install --python TEMP/cadenv/Scripts/python.exe build123d==0.14.0 matplotlib';

// 找有 build123d 的 Python；找不到回 null
export function findPython(explicit) {
  const win = process.platform === 'win32', bin = (d) => join(REPO, d, win ? 'Scripts/python.exe' : 'bin/python');
  const cands = [explicit, process.env.MECH_PYTHON, bin('TEMP/cadenv'), bin('.venv'), win ? 'python' : 'python3'].filter(Boolean);
  for (const py of cands) {
    if (py.includes('/') || py.includes('\\')) { if (!existsSync(py)) continue; }
    const r = spawnSync(py, ['-c', 'import build123d'], { encoding: 'utf8' });
    if (r.status === 0) return py;
  }
  return null;
}

export function siteDirOf(site) {
  const cands = [resolve(site), join(REPO, 'project-site', site)];
  const d = cands.find(x => existsSync(join(x, 'project.json')));
  if (!d) throw new Error(`找不到站：${site}（要有 project.json）`);
  return d;
}

// 產生設計包；回傳 { status: 'done'|'skipped'|'failed', out, files, message }
export async function buildMech(site, { out, quick = false, only = null, pack = false, python = null, log = console.log } = {}) {
  const dir = siteDirOf(site), pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const dataRel = pj.mech?.data || 'tools/mech-data.mjs', dataFile = join(dir, dataRel);
  if (!existsSync(dataFile)) return { status: 'skipped', message: `站沒有機構資料模組（${dataRel}；project.json 的 mech.data 可以改路徑）` };
  if (pack && only) return { status: 'failed', message: '--package 要出全部，不能和 --only 一起用：只看一組時沒有比對其他組，會誤以為可以發包' };
  out = resolve(out || join(dir, 'docs', 'mech'));
  mkdirSync(out, { recursive: true });
  const mod = await import(pathToFileURL(dataFile).href);
  const data = { site: basename(dir), ...(await mod.default({ dir })) };
  if (!Array.isArray(data.assemblies) || !data.assemblies.length) return { status: 'failed', message: '資料模組沒有 assemblies' };
  const dataJson = join(out, 'fixtures-data.json');
  writeFileSync(dataJson, JSON.stringify(data, null, 1));
  log(`資料：${data.assemblies.length} 組（${[...new Set(data.assemblies.map(a => a.template))].join('、')}）→ ${relative(REPO, dataJson)}`);
  const py = findPython(python);
  if (!py) return { status: 'skipped', out, message: `沒有裝 build123d 的 Python，略過 STEP（只寫了 fixtures-data.json）。安裝：${INSTALL_HINT}；或用 MECH_PYTHON 指定` };
  const args = [join(HERE, 'gen.py'), dataJson, out, ...(quick ? ['--quick'] : []), ...(only ? ['--only', only.join(',')] : [])];
  const folder = join(out, 'package'), version = pack ? designVersion(dir, JSON.stringify(data)) : null;
  const locked = pack && clearPackage(folder);
  if (locked) return { status: 'failed', out, message: locked };
  // 先出到程式專用的暫存資料夾，成功才搬進 package/：中途中斷的半套檔案不會混進下一包
  const work = join(out, 'package.tmp'); if (pack) rmSync(work, { recursive: true, force: true });
  if (pack) args.push('--package', work, '--info', JSON.stringify({ version: versionText(version) }));
  // 設計說明與尺寸表每次重寫：有人改過（和上次產生的不同）就先另存一份
  const genFile = join(out, 'generated.json'), before = existsSync(genFile) ? JSON.parse(readFileSync(genFile, 'utf8')) : {}, sha = b => createHash('sha256').update(b).digest('hex'), DOCS = ['design-notes.md', 'parts.csv'];
  const old = DOCS.filter(f => existsSync(join(out, f))).map(f => [f, readFileSync(join(out, f))]);
  const r = spawnSync(py, args, { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONHASHSEED: '0' }, maxBuffer: 64 << 20 });
  const kept = [];
  for (const [f, b] of old) {
    const now = existsSync(join(out, f)) ? readFileSync(join(out, f)) : null; if (now && (now.equals(b) || before[f] === sha(b))) continue;
    let n = 1; const name = () => f.replace(/(\.\w+)$/, `.edited-${n}$1`); while (existsSync(join(out, name()))) n++;
    writeFileSync(join(out, name()), b); kept.push(name());
  }
  writeFileSync(genFile, JSON.stringify(Object.fromEntries(DOCS.filter(f => existsSync(join(out, f))).map(f => {
    const now_ = readFileSync(join(out, f)), b = old.find(o => o[0] === f)?.[1]; return [f, r.status !== 0 && b?.equals(now_) ? before[f] : sha(now_)];      // 沒跑完、檔案沒重寫：還是人改過的內容，不能記成程式產生的
  })), null, 1));
  if (r.stderr?.trim()) for (const ln of r.stderr.trim().split('\n').slice(-20)) log(`  ${ln}`);
  const last = (r.stdout || '').trim().split('\n').pop();
  let res = null; try { res = JSON.parse(last); } catch { }
  if (r.status !== 0 || !res?.ok) return { status: 'failed', out, message: `gen.py 失敗（結束碼 ${r.status}）${r.stderr?.trim() ? `：${r.stderr.trim().split('\n').pop().slice(0, 300)}` : ''}` };

  // 場景模組：CAD 算出的零件方塊（有變才寫）
  let scene = null;
  if (data.sceneFile && !only && existsSync(join(out, 'scene.js'))) {
    const target = join(dir, data.sceneFile.path), next = readFileSync(join(out, 'scene.js'), 'utf8');
    scene = { path: data.sceneFile.path, changed: !existsSync(target) || readFileSync(target, 'utf8') !== next };
    if (scene.changed) copyFileSync(join(out, 'scene.js'), target);
  }
  // 站的 review/mech.json：摘要（進版控，沒有時間戳）
  if (!only) {
    const made = JSON.parse(readFileSync(join(out, 'made-parts.json'), 'utf8')), shapes = JSON.parse(readFileSync(join(out, 'shapes.json'), 'utf8'));
    const per = {};
    for (const s of shapes) { const p = per[s.assembly] ||= { parts: 0, volume: 0 }; p.parts++; p.volume += s.volume; }
    const review = { generator: 'tools/mech', title: data.title, templates: [...new Set(data.assemblies.map(a => a.template))], files: res.files,
      assemblies: Object.fromEntries(Object.entries(made.summary).map(([id, s]) => [id, { bbox: s.bbox, parts: s.parts.length, choice: made.choice[id] ?? null }])),
      volumes: Object.fromEntries(Object.entries(per).map(([k, v]) => [k, { parts: v.parts, volume: Math.round(v.volume) }])),
      made: made.made, scene: scene ? scene.path : null, clashes: res.clashes ?? [], ...(res.problems?.length ? { problems: res.problems } : {}) };
    mkdirSync(join(dir, 'review'), { recursive: true });
    writeFileSync(join(dir, 'review', 'mech.json'), JSON.stringify(review, null, 2) + '\n');
  }
  const clashes = res.clashes ?? [];
  let pkg = null;
  if (pack) {
    const pk = JSON.parse(readFileSync(join(out, 'package.json'), 'utf8'));
    cpSync(work, folder, { recursive: true }); rmSync(work, { recursive: true, force: true });
    const m = writePackage(folder, pk, { site: data.site, title: data.title, version, clashes, tools: pk.tools, data, shapes: JSON.parse(readFileSync(join(out, 'shapes.json'), 'utf8')), choices: res.choice ?? {} });
    pkg = { folder, parts: m.parts.length, files: m.files.length, releasable: m.review.releasable, issues: m.issues };
  }
  return { status: 'done', out, package: pkg, files: res.files, made: res.made, choice: res.choice, scene, clashes,
    message: `STEP ${res.files.length} 個、加工件 ${res.made} 項 → ${relative(REPO, out)}${scene ? `；場景模組 ${scene.path}${scene.changed ? ' 已更新' : ' 不變'}` : ''}${clashes.length ? `；✗ 零件互相干涉 ${clashes.length} 處：${clashes.map(c => `${c.a} ↔ ${c.b}`).join('、')}` : ''}${res.problems?.length ? `；✗ ${res.problems.map(p => `${p.part}：${p.message}`).join('；')}` : ''}${kept.length ? `；你改過的說明或尺寸表另存成 ${kept.join('、')}` : ''}` };
}

export function compareStep(ref, out, python) {
  const py = findPython(python);
  if (!py) return { ok: false, message: '沒有裝 build123d 的 Python' };
  const r = spawnSync(py, [join(HERE, 'compare.py'), ref, out], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, maxBuffer: 64 << 20 });
  try { return JSON.parse(r.stdout); } catch { return { ok: false, message: r.stderr || r.stdout }; }
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
  const site = argv.find((a, i) => !a.startsWith('--') && !['--out', '--only', '--python', '--compare'].includes(argv[i - 1]));
  if (!site) { console.error('用法：node tools/mech/mech.mjs <站> [--out 資料夾] [--quick] [--only id,id] [--python python.exe] [--compare 基準資料夾] [--package] [--json]'); process.exit(2); }
  const json = argv.includes('--json'), log = json ? () => { } : console.log;
  const r = await buildMech(site, { out: opt('--out'), quick: argv.includes('--quick'), pack: argv.includes('--package'), only: opt('--only')?.split(','), python: opt('--python'), log });
  if (opt('--compare') && r.status === 'done') r.compare = compareStep(resolve(opt('--compare')), r.out, opt('--python'));
  if (json) console.log(JSON.stringify(r, null, 1));
  else {
    console.log(`${{ done: '✓', skipped: '－', failed: '✗' }[r.status]} ${r.message}`);
    if (r.package) {
      const p = r.package;
      console.log(`${p.releasable ? '✓' : '✗'} 製造包草稿：加工件 ${p.parts} 種、檔案 ${p.files + 1} 個 → ${relative(REPO, p.folder)}${p.releasable ? '；自動檢查沒有問題，仍要工程師審核才能發包' : `；${p.issues.length} 項要先處理：`}`);
      for (const i of p.issues) console.log(`  ${KIND[i.kind] ?? i.kind}　${i.part}：${i.message}`);
    }
    if (r.compare) console.log(r.compare.ok ? `✓ 和基準外形一致（${r.compare.files.length} 個 STEP）` : `✗ 和基準不同：${JSON.stringify(r.compare.files?.filter(f => !f.ok) ?? r.compare.message).slice(0, 1500)}`);
  }
  process.exit(r.status === 'failed' || r.clashes?.length || r.package?.issues.length || (r.compare && !r.compare.ok) ? 1 : 0);
}
