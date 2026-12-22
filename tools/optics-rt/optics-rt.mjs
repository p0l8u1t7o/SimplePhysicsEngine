// 光學光線追蹤的執行程式（開發書 W20）：準備工作 → 找快取 → 用 Python（Mitsuba 3）算圖 → 不能算時退回 core/optics 的近似影像。
// 命令列：
//   node tools/optics-rt/optics-rt.mjs <方案或工作.json> [--out 資料夾] [--size 1024x768] [--spp 256] [--seed 1]
//   node tools/optics-rt/optics-rt.mjs status      看有沒有裝、會用哪個後端
//   node tools/optics-rt/optics-rt.mjs install     建 tools/optics-rt/.venv 並安裝（要有 Python 3.12，約 300 MB）
// 程式：import { prepareJob, renderOptics } from 'tools/optics-rt/optics-rt.mjs'（studio 的 POST /api/optics/render 用同一份）。
// Python 依序找：--python、OPTICS_PYTHON、tools/optics-rt/.venv；都沒有就退回近似影像並說明怎麼裝。
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluate } from '../../core/optics/optics.js';
import { defectsOf, lighting, simulateImage } from '../../core/optics/lighting.js';
import { encodePng } from '../../core/tools/png.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, '..', '..');
export const RENDER_PY = join(HERE, 'render.py'), MATERIALS_FILE = join(HERE, 'materials.json');
export const INSTALL_HINT = 'node tools/optics-rt/optics-rt.mjs install（要有 Python 3.12）';
export const TIMEOUT_MS = 60e3;
const CACHE_KEEP = 200;
const venvPython = join(HERE, '.venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']));

export function findPython(explicit) {
  return [explicit, process.env.OPTICS_PYTHON, venvPython].find(p => p && existsSync(p)) || null;
}
export const materialBook = () => JSON.parse(readFileSync(MATERIALS_FILE, 'utf8'));

const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, n)) : d; };
// 工作 { setup, material?, defect?: { kind, w, depth }, size?, spp?, seed? } → render.py 的輸入。視野、倍率、景深一律用 core/optics 算
export function prepareJob({ setup = {}, material, defect, size, spp, seed } = {}) {
  const s = { ...setup, scene: { ...setup.scene } };
  if (material) s.scene.material = material;
  if (defect) s.scene.defects = [{ kind: defect.kind || '刮傷', x: defect.x ?? 0, y: defect.y ?? 0, size: Number(defect.w ?? defect.size) || 0.1, ...(defect.length ? { length: defect.length } : {}), ...(defect.angle != null ? { angle: defect.angle } : { angle: 60 }), ...(defect.depth ? { depth: Number(defect.depth) } : {}) }];
  const { derived } = evaluate(s), { lighting: _l, ...d } = derived;
  return {
    setup: s, derived: d, defects: d.fov?.[1] ? defectsOf(s.scene, d.fov) : [],
    size: [clampInt(size?.[0], 64, 2048, 1024), clampInt(size?.[1], 64, 2048, 768)], spp: clampInt(spp, 1, 4096, 256), seed: clampInt(seed, 1, 1e6, 1),
  };
}

// 快取鍵：輸入＋程式內容＋材質表內容（程式或材質改了就重算）；指定後端時也算進去
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
export function cacheKey(job) {
  const h = createHash('sha256').update(JSON.stringify(canon(job)));
  for (const f of [RENDER_PY, MATERIALS_FILE]) h.update(readFileSync(f));
  return h.update(process.env.OPTICS_RT_BACKEND || '').digest('hex').slice(0, 24);
}
function prune(root) {
  const dirs = readdirSync(root, { withFileTypes: true }).filter(x => x.isDirectory() && /^[0-9a-f]{24}$/.test(x.name)).map(x => ({ p: join(root, x.name), t: statSync(join(root, x.name)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const x of dirs.slice(CACHE_KEEP)) rmSync(x.p, { recursive: true, force: true });
}

const gray = img => { const rgba = Buffer.alloc(img.width * img.height * 4); for (let k = 0; k < img.data.length; k++) { rgba[k * 4] = rgba[k * 4 + 1] = rgba[k * 4 + 2] = img.data[k]; rgba[k * 4 + 3] = 255; } return encodePng({ width: img.width, height: img.height, data: rgba }); };
// 近似影像（core/optics L2 幾何打光）：輸出格式和光線追蹤一樣，mode 是 approx；沒有的量寫 null，不補數字
export function renderApprox(job, dir, reason) {
  const img = simulateImage(job.setup, job.derived), L = lighting(job.setup, job.derived);
  if (!img || !L) return { ok: false, mode: 'none', reason, error: job.derived.lineScan ? '線掃描還不支援模擬影像' : '方案缺相機、鏡頭或工作距離，算不出影像' };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'image.png'), gray(img.full));
  img.crops.forEach((c, i) => writeFileSync(join(dir, `defect-${i + 1}.png`), gray(c)));
  const m = { ok: true, mode: 'approx', engine: 'core/optics L2（幾何打光，不是光線追蹤）', backend: null, reason, material: L.material, calibrated: false, size: [img.full.width, img.full.height], mmPerPx: img.full.mmPerPx, spp: null, seed: null,
    defects: L.defects.map((x, i) => ({ kind: x.kind, x: x.x, y: x.y, size: x.size, signal: x.signal, background: x.background, contrast: x.background > 1e-9 ? (x.signal - x.background) / x.background : null, polarity: x.polarity, px: x.px, cnr: null, image: `defect-${i + 1}.png`, imageSize: [img.crops[i].width, img.crops[i].height] })),
    uniformity: L.uniformity, overexposed: null, exposure: null, warnings: [] };
  writeFileSync(join(dir, 'metrics.json'), JSON.stringify(m, null, 1));
  return m;
}

// GPU 的編譯暫存（OptiX、Dr.Jit）放在暫存資料夾，路徑含中文時會失敗：這時改用公用資料夾
function asciiTemp() {
  if (/^[\x20-\x7e]*$/.test(tmpdir()) || process.platform !== 'win32') return {};
  const dir = join(process.env.PUBLIC || 'C:\\Users\\Public', 'optics-rt-tmp');
  try { mkdirSync(dir, { recursive: true }); return { TEMP: dir, TMP: dir }; } catch { return {}; }
}
// 執行 Python：逾時或取消時結束行程（render.py 自己不再開子行程）
function runPython(python, args, { timeoutMs, signal }) {
  return new Promise(done => {
    let out = '', err = '', why = null, child;
    try { child = spawn(python, args, { windowsHide: true, env: { ...process.env, ...asciiTemp(), PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' } }); } catch (e) { return done({ code: -1, error: e.message }); }
    const kill = r => { why ||= r; child.kill('SIGKILL'); }, onAbort = () => kill('cancelled'), timer = setTimeout(() => kill('timeout'), timeoutMs);
    if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8');
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); done({ code: -1, error: e.message }); });
    child.on('close', code => {
      clearTimeout(timer); signal?.removeEventListener('abort', onAbort);
      let r = null; try { r = JSON.parse(out.trim().split('\n').pop()); } catch { /* 沒有結果 */ }
      done({ code, why, result: r, error: r?.error || err.trim().split('\n').filter(l => !/WARN|jitc_llvm_init/.test(l)).slice(-2).join(' ') });
    });
  });
}

// 算一件：回傳 { …metrics, dir, key, cached }。取消時丟 AbortError；其他不能算的情況退回近似影像並寫明原因
export async function renderOptics(job, { root = join(REPO, 'TEMP', 'optics-rt'), python, script = RENDER_PY, timeoutMs = TIMEOUT_MS, signal } = {}) {
  const key = cacheKey(job), dir = join(root, key), meta = join(dir, 'metrics.json');
  if (existsSync(meta)) {
    try { const m = JSON.parse(readFileSync(meta, 'utf8')); if (m.mode === 'raytrace') { const t = new Date(); utimesSync(dir, t, t); return { ...m, key, dir, cached: true }; } } catch { /* 壞掉的快取重算 */ }
  }
  mkdirSync(root, { recursive: true });
  const cancelled = () => Object.assign(new Error('已取消'), { name: 'AbortError' });
  if (signal?.aborted) throw cancelled();
  const work = join(root, `work-${randomUUID().slice(0, 8)}`);
  const place = m => { rmSync(dir, { recursive: true, force: true }); renameSync(work, dir); prune(root); return { ...m, key, dir, cached: false }; };
  try {
    const py = findPython(python);
    let reason = `沒有安裝光線追蹤，顯示近似影像。安裝：${INSTALL_HINT}`;
    if (py) {
      mkdirSync(work, { recursive: true }); writeFileSync(join(work, 'job.json'), JSON.stringify(job));
      const r = await runPython(py, [script, join(work, 'job.json'), work], { timeoutMs, signal });
      if (r.why === 'cancelled') throw cancelled();
      if (!r.why && r.code === 0 && existsSync(join(work, 'metrics.json'))) return place(JSON.parse(readFileSync(join(work, 'metrics.json'), 'utf8')));
      reason = r.why === 'timeout' ? `光線追蹤超過 ${Math.round(timeoutMs / 1000)} 秒，顯示近似影像（可以降低取樣數或尺寸）` : r.code === 3 ? reason : r.code === 4 ? `${r.error}，顯示近似影像` : `光線追蹤失敗，顯示近似影像：${r.error || `結束代碼 ${r.code}`}`;
      rmSync(work, { recursive: true, force: true });
    }
    const m = renderApprox(job, work, reason);
    return m.ok ? place(m) : { ...m, key, dir: null, cached: false };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

// 有沒有裝、哪個後端能用（真的算一張小圖）
export async function status({ python } = {}) {
  const py = findPython(python);
  if (!py) return { installed: false, hint: INSTALL_HINT };
  const code = 'import json,sys\nsys.path.insert(0,sys.argv[1])\ntry:\n import mitsuba as mi\nexcept ImportError as e:\n print(json.dumps({"installed":False,"error":str(e)}));sys.exit()\nimport render\nb,t=render.pick_backend(mi)\nprint(json.dumps({"installed":True,"version":mi.__version__,"backend":b,"tried":t}))';
  const r = await runPython(py, ['-c', code, HERE], { timeoutMs: 60e3 });
  return { python: py, ...(r.result || { installed: false, error: r.error }), ...(r.result?.installed ? {} : { hint: INSTALL_HINT }) };
}
function install() {
  const cands = process.platform === 'win32' ? [['py', ['-3.12']], ['python3.12', []], ['python', []]] : [['python3.12', []], ['python3', []]];
  const base = cands.find(([c, a]) => /^3\.12\./.test((spawnSync(c, [...a, '-c', 'import platform;print(platform.python_version())'], { encoding: 'utf8' }).stdout || '').trim()));
  if (!base) { console.error('找不到 Python 3.12。先安裝 3.12（可以和其他版本並存），再執行一次。'); return 1; }
  if (!existsSync(venvPython)) { const r = spawnSync(base[0], [...base[1], '-m', 'venv', join(HERE, '.venv')], { stdio: 'inherit' }); if (r.status) return r.status; }
  return spawnSync(venvPython, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', join(HERE, 'requirements.txt')], { stdio: 'inherit' }).status ?? 1;
}

async function main(argv) {
  const opt = n => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv.splice(i, 2)[1] : undefined; };
  const out = opt('out'), size = opt('size'), spp = opt('spp'), seed = opt('seed'), python = opt('python'), [cmd] = argv;
  if (cmd === 'install') return install();
  if (cmd === 'status') { console.log(JSON.stringify(await status({ python }), null, 1)); return 0; }
  if (!cmd) { console.error('用法：node tools/optics-rt/optics-rt.mjs <方案或工作.json> [--out 資料夾] [--size 1024x768] [--spp 256] [--seed 1]｜status｜install'); return 1; }
  const v = JSON.parse(readFileSync(cmd, 'utf8')), job = prepareJob({ ...(v.setup ? v : { setup: v.data || v }), ...(size ? { size: size.split('x').map(Number) } : {}), ...(spp ? { spp } : {}), ...(seed ? { seed } : {}) });
  const r = await renderOptics(job, { ...(out ? { root: resolve(out) } : {}), python });
  if (!r.ok) { console.error(r.error); return 1; }
  console.log(`${r.mode === 'raytrace' ? `光線追蹤（${r.backend}${r.cached ? '，快取' : ''}）` : '近似影像'}　材質 ${r.material}${r.calibrated ? '' : '（未校正）'}`);
  if (r.reason) console.log(r.reason);
  for (const d of r.defects) console.log(`  ${d.kind} ${d.size} mm：對比 ${d.contrast == null ? '背景全黑，算不出' : (d.contrast * 100).toFixed(1) + '%'}（${d.polarity}）`);
  console.log(`  背景均勻度 ${r.uniformity == null ? '—' : (r.uniformity * 100).toFixed(0) + '%'}${r.overexposed == null ? '' : `、過曝 ${(r.overexposed * 100).toFixed(2)}%`}\n  ${r.dir}`);
  for (const w of r.warnings) console.log('  ！' + w);
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
