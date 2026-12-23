// 步驟特寫截圖：照站的 deck-steps.json 拍每一步的乾淨 3D 畫面，給評估簡報的「步驟流程」用（studio/lib/deck.mjs 會自動執行）。
//   node core/tools/steps.mjs <站> [--out 資料夾] [--only id,id] [--size 1280x800] [--check] [--list] [--spec 檔案]
//   - 輸出預設在站的 docs/steps/（只留本機）：<nn>-<id>.png 與 steps.json（時間、文字、標註在圖上的比例座標）。
//   - 時間由排程的事件算（event／nth／at、span），排程改了重跑就好，不用改設定檔；設定檔格式見 core/README.md「步驟特寫」。
//   - --check 只檢查設定檔、事件、視角與物件找不找得到，不寫圖；--only 只重拍其中幾步，其他步驟沿用上次的結果。
//   - --list 列出這個站的視角、總長與事件（寫設定檔時查名稱用），不需要設定檔。
//   - 有錯誤時結束代碼 1，其他步驟照拍；錯誤與警告也寫進 steps.json 的 warnings。
//   - 圖先留在記憶體，全部拍完才和 steps.json 一起寫：中途失敗時上次的圖與紀錄都不動，不會新圖配舊的標註座標。
// 和 snap.mjs 的差別：snap 拍整個網頁給開發時看；這裡只留 3D 畫布，可以對準物件特寫。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pickProjects } from './projects.mjs';
import { startServer } from './serve.mjs';
import { openBrowser, sleep } from './cdp.mjs';
import { LIMITS, closest, groupTitle, markProblem, normalizeEvents, projectPoint, quoted, resolveTime, validateSpec } from './steps/spec.js';

export * from './steps/spec.js';
export const SPEC_FILE = 'deck-steps.json';

/**
 * 畫面來源的雜湊：站的 web/js/、設計資料 web/machine.json 與設定檔；換行符號不影響。沒有設定檔時回傳 null。
 * 和 steps.json 的 source 不同代表截圖過期，要重拍（不開瀏覽器就能判斷）。
 */
export function stepsSource(siteDir, specFile = join(siteDir, SPEC_FILE)) {
  if (!existsSync(specFile)) return null;
  const hash = createHash('sha256'), add = (name, file) => {
    const raw = readFileSync(file), body = /\.(m?js|json|csv|txt|glsl)$/i.test(name) ? Buffer.from(raw.toString('utf8').replaceAll('\r\n', '\n')) : raw;
    hash.update(`${name}\0${body.length}\0`).update(body);
  };
  const walk = (dir, prefix) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (e.isDirectory()) walk(join(dir, e.name), `${prefix}${e.name}/`); else add(prefix + e.name, join(dir, e.name));
    }
  };
  walk(join(siteDir, 'web', 'js'), 'web/js/');
  if (existsSync(join(siteDir, 'web', 'machine.json'))) add('web/machine.json', join(siteDir, 'web', 'machine.json'));
  add(SPEC_FILE, specFile);
  return hash.digest('hex').slice(0, 16);
}

export const imageName = (index, id) => `${String(index + 1).padStart(2, '0')}-${id}.png`;

/** 找不到物件的說明 */
const missing = (what, r) => `${what}找不到${r.hidden ? '看得見的' : ''}物件「${r.missing}」${r.hidden ? '（有這個名稱，但這個時間點是隱藏的）' : ''}；最接近的：${quoted(closest(r.missing, r.names))}`;

/** 只拍部分步驟時和上次的結果合併：沿用其他步驟的紀錄。上次的來源不同時保留舊的 source（其他步驟仍是過期的，之後要整批重拍） */
export function mergeResult(previous, next, ids) {
  if (!previous) return { ...next, source: '' };
  const fresh = new Map(next.steps.map(s => [s.id, s])), keep = (previous.steps ?? []).filter(s => !ids.includes(s.id) && !fresh.has(s.id));
  const same = previous.source === next.source && String(previous.size) === String(next.size), about = w => ids.some(id => w.startsWith(`[${id}]`));
  return { ...next, source: same ? next.source : '', steps: [...keep, ...next.steps].sort((a, b) => a.n - b.n), warnings: [...(previous.warnings ?? []).filter(w => !about(w) && !next.warnings.includes(w)), ...next.warnings] };
}

const USAGE = '用法：node core/tools/steps.mjs <站> [--out 資料夾] [--only id,id] [--size 1280x800] [--check] [--list] [--spec 檔案]';
/** 開站的頁面並清乾淨畫面；work(call, info, browser) 做完後關閉，回傳是否成功 */
async function withPage(p, [width, height], query, work) {
  const server = await startServer({ port: 0, quiet: true }); let browser = null;
  try {
    browser = await openBrowser({ width, height });
    if (!await browser.goto(`http://127.0.0.1:${server.address().port}/${encodeURIComponent(p.id)}/?pause&theme=light${query ? '&' + query : ''}`, '!!window.sim', 60000)) throw new Error('頁面載入逾時：window.sim 沒有就緒（先跑快速檢查看 imports 與主控台錯誤）');
    await sleep(1200);
    const call = (name, arg) => browser.evaluate(`__steps.${name}(${arg === undefined ? '' : JSON.stringify(arg)})`);
    await browser.evaluate(`(async () => { window.__steps = await import('/core/tools/steps/page.js'); return true; })()`);
    const info = await call('prepare'); info.events = normalizeEvents(info.events, info.total);
    await browser.frames(); await sleep(300); await browser.frames();
    const bad = await call('frameProblem'); if (bad) throw new Error(bad);
    await work(call, info, browser); return true;
  } catch (e) { console.log(`✗ ${e.message}`); return false; }
  finally { await browser?.close(); server.close(); }
}
async function listEvents(p, size) {
  const ok = await withPage(p, size, '', async (call, info) => {
    console.log(`視角：${info.views.join('、') || '（window.sim 沒有 views）'}\n總長：${info.total} s\n事件（開始秒數、長度、名稱）：`);
    for (const e of info.events) console.log(`${e.time.toFixed(2).padStart(8)}  ${e.dur.toFixed(2).padStart(6)}  ${e.label}`);
  });
  process.exit(ok ? 0 : 1);
}
async function main() {
  const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, 2)[1] ?? '' : d; }, flag = k => { const i = argv.indexOf(k); return i >= 0 && !!argv.splice(i, 1); };
  const outOpt = opt('--out', null), onlyOpt = opt('--only', null), sizeOpt = opt('--size', '1280x800'), specOpt = opt('--spec', null), check = flag('--check'), list = flag('--list');
  const odd = argv.filter(a => a.startsWith('--')), size = (/^(\d+)x(\d+)$/.exec(sizeOpt) ?? []).slice(1).map(Number), [width, height] = size;
  const quit = (message, code) => { console.log(message); process.exit(code); };
  if (argv.length !== 1 || odd.length || outOpt === '' || specOpt === '') quit(`${odd.length ? `不認得的選項：${odd.join('、')}\n` : ''}${USAGE}`, 2);
  // 寬度 900 以下網頁會改成手機版面，視角的取景也不同
  if (!(width > 900 && width <= 3840 && height >= 500 && height <= 2160)) quit('--size 是 寬x高，寬 901～3840、高 500～2160', 2);
  let p; try { [p] = pickProjects(argv); } catch (e) { quit(`✗ ${e.message}`, 1); }
  if (list) return listEvents(p, size);
  const specFile = resolve(specOpt ?? join(p.dir, SPEC_FILE));
  if (!existsSync(specFile)) quit(`✗ 沒有設定檔：${specFile}（格式見 core/README.md「步驟特寫」）`, 1);
  let spec; try { spec = JSON.parse(readFileSync(specFile, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { quit(`✗ 設定檔不是正確的 JSON：${e.message}`, 1); }
  const { fatal, problems } = validateSpec(spec);
  if (fatal.length) quit(fatal.map(m => `✗ ${m}`).join('\n'), 1);

  const messages = []; let failed = false;
  const say = (id, text, error) => { const m = `${id ? `[${id}] ` : ''}${text}`; messages.push(m); failed ||= error; console.log(`${error ? '✗' : '!'} ${m}`); };
  const only = onlyOpt == null ? null : onlyOpt.split(',').map(s => s.trim()).filter(Boolean), ids = spec.steps.map(s => s?.id);
  if (only) { const bad = only.filter(id => !ids.includes(id)); if (bad.length || !only.length) quit(`✗ --only 沒有這些步驟：${bad.join('、') || '（空的）'}（有：${ids.join('、')}）`, 1); }
  for (const q of problems) if (!only || q.index < 0 || only.includes(q.id)) say(q.index < 0 ? '' : q.id ?? `第 ${q.index + 1} 步`, q.message, true);
  const blocked = new Set(problems.filter(q => q.skip).map(q => q.index));
  const jobs = spec.steps.map((step, index) => ({ step, index })).filter(({ step, index }) => !blocked.has(index) && (!only || only.includes(step.id)));
  const out = resolve(outOpt ?? join(p.dir, 'docs', 'steps')), source = stepsSource(p.dir, specFile), done = [], images = new Map();
  const branches = Array.isArray(spec.branches) ? spec.branches : [];

  const ok = await withPage(p, size, (spec.query ?? '').replace(/^[?&]+/, ''), async (call, info, browser) => {
    const shoot = async ({ step, index }) => {
      const error = text => say(step.id, text, true), warn = text => say(step.id, text, false);
      const time = resolveTime(step, info.events, info.total);
      time.errors.forEach(error); time.warnings.forEach(warn);
      const noView = step.view != null && !info.views.includes(step.view);
      if (noView) error(`沒有視角「${step.view}」；最接近的：${quoted(closest(step.view, info.views, 6)) || '（這個站的 window.sim 沒有 views）'}`);
      if (time.t == null || noView) return;
      const marks = (Array.isArray(step.marks) ? step.marks : []).filter(m => !markProblem(m)).slice(0, LIMITS.marks);
      const at = await call('place', { t: time.t, view: step.view, camera: step.camera });
      if (at.missing) return error(missing('camera.anchor ', at));
      if (at.many) warn(`camera.anchor「${step.camera.anchor}」有 ${at.many} 個看得見的物件符合，用第一個（${at.name}）`);
      await browser.frames(); if (!check) { await sleep(400); await browser.frames(); }
      const seen = await call('measure', { camera: step.camera, marks });
      if (seen.moved > 1) warn(`相機離指定位置 ${seen.moved.toFixed(0)} mm：站的程式又移動了相機`);
      const placed = [];
      seen.marks.forEach((r, k) => {
        const what = `標註「${marks[k].text}」`;
        if (r.missing) return error(missing(what, r));
        const at2 = projectPoint(seen.matrix, r.point);
        if (!at2.inside) return warn(`${what}${at2.behind ? '在相機後面' : `落在圖外（${at2.x.toFixed(2)}, ${at2.y.toFixed(2)}）`}，不輸出`);
        if (r.blocker) warn(`${what}可能被「${r.blocker}」擋住`);
        placed.push({ text: marks[k].text, x: +at2.x.toFixed(4), y: +at2.y.toFixed(4) });
      });
      const image = imageName(index, step.id), seconds = time.seconds == null ? null : +time.seconds.toFixed(2);
      if (!check) images.set(image, await browser.screenshot('png'));
      done.push({ id: step.id, n: index + 1, group: step.group ?? null, groupTitle: groupTitle(spec, step.group), ...(branches.includes(step.group) ? { branch: true } : {}), title: step.title ?? '', t: +time.t.toFixed(3), seconds, image,
        points: (Array.isArray(step.points) ? step.points : []).slice(0, LIMITS.points), marks: placed });
      console.log(`✓ ${String(index + 1).padStart(2, '0')} ${step.id}  ${time.t.toFixed(2)} s${seconds == null ? '' : `（步驟 ${seconds} s）`}  標註 ${placed.length}/${marks.length}${check ? '' : `  ${image}`}`);
    };
    for (const job of jobs) {
      try { await shoot(job); } catch (e) {      // 站的程式在這一步出錯：記下來，其他步驟照拍；瀏覽器當掉或卡住就整批停止
        const why = String(e.message || e).split('\n')[0];
        await browser.evaluate('1', 5000).catch(() => { throw new Error(`[${job.step.id}] ${why}`); });
        say(job.step.id, `拍攝時出錯：${why}`, true);
      }
    }
    for (const e of browser.errors.splice(0)) say('', `主控台錯誤：${String(e).slice(0, 200)}`, true);
  });
  failed ||= !ok;
  if (!check && ok && jobs.length) {
    const file = join(out, 'steps.json'); let previous = null; try { previous = JSON.parse(readFileSync(file, 'utf8')); } catch { /* 第一次拍 */ }
    let result = { site: p.id, title: spec.title ?? '', ...(typeof spec.note === 'string' ? { note: spec.note } : {}), size, source, steps: done, warnings: messages };
    if (only) result = mergeResult(previous, result, only);
    // 改名或刪掉的步驟：清掉上次留下的圖（只認上次 steps.json 記下的檔名）
    const now = new Set(result.steps.map(s => s.image));
    for (const s of previous?.steps ?? []) if (/^\d+-[\w-]+\.png$/.test(s.image ?? '') && !now.has(s.image)) rmSync(join(out, s.image), { force: true });
    // steps.json 最後寫：寫到一半被中斷時沒有 steps.json，下次會整批重拍
    mkdirSync(out, { recursive: true }); rmSync(file, { force: true });
    for (const [name, png] of images) writeFileSync(join(out, name), png);
    writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
    console.log(file);
  }
  console.log(`${failed ? '✗' : '✓'} ${done.length}/${only ? only.length : spec.steps.length} 步${check ? '可以拍' : '完成'}，訊息 ${messages.length} 則`);
  process.exit(failed ? 1 : 0);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
