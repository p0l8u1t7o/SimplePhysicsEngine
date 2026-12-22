// 本庫模式的 git 操作（計畫書 4.10）。使用者也在同一個工作目錄改檔，所以：
//   - 絕不執行 checkout／restore／stash／reset --hard／clean；回滾一律「逐檔寫回」（git show <commit>:<路徑> 的內容寫回檔案）。
//   - 只 add／commit 該專案路徑（pathspec `.`，工作目錄是專案資料夾），不會把使用者在其他路徑的改動帶進來。
//   - 開工時目標專案有未提交的改動就拒絕開始；每次指令開一個本機分支 <範圍>/vs3d-<日期時間>（從目前的 HEAD，不動檔案；
//     目前停在別站的 vs3d 分支時改從 main 開，要切換工作樹，所以只在追蹤檔沒有未提交改動時才做，見 switchNew）。
//   - 專案外被改動只偵測、不自動還原（分不出是代理還是使用者同時在改），停下來讓使用者確認。
//   - 併改偵測：代理執行中使用者也改了代理改的檔案時，這一輪不提交、轉成提問（createEditTracker，lib/loop.mjs 的 round）。
import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve, sep, isAbsolute } from 'node:path';
import { git, sha1, hashTree, walk } from './util.mjs';

const GIT_ID = ['-c', 'user.name=vs3d', '-c', 'user.email=vs3d@localhost'];
// 專案裡 app 自己的東西：不算使用者的改動、不進版控
const APP_AREA = /^(\.studio|TEMP|docs)(\/|$)/;
export const slugOf = id => id.toLowerCase().replace(/\s+/g, '-');
export const prefix = J => git(J.dir, ['rev-parse', '--show-prefix']).trim();          // 例如 project-site/RecycleSorter/
export const branch = J => git(J.dir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
export const head = J => git(J.dir, ['rev-parse', 'HEAD']).trim();

// git status --porcelain=v1 -z 的輸出 → [{ code, path, from? }]。改名（R）與複製（C）的下一筆是原路徑：記在 from，不當成另一個檔
export function parseStatusZ(out) {
  const rows = String(out).split('\0'), list = [];
  for (let i = 0; i < rows.length; i++) {
    const l = rows[i]; if (!l) continue;
    const c = { code: l.slice(0, 2), path: l.slice(3) };
    if (/^[RC]/.test(c.code) && i + 1 < rows.length) c.from = rows[++i];
    list.push(c);
  }
  return list;
}

// 專案路徑下的變更（相對於專案資料夾）：[{ code, path, from? }]（from 是改名前的路徑，同樣相對於專案資料夾）
export function changes(J) {
  const pre = prefix(J);
  return parseStatusZ(git(J.dir, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'])).filter(c => c.path.startsWith(pre))
    .map(c => ({ ...c, path: c.path.slice(pre.length), ...(c.from?.startsWith(pre) ? { from: c.from.slice(pre.length) } : {}) }))
    .filter(c => !APP_AREA.test(c.path));
}

// 本庫所有站的未提交改動（介面清單用，一次 git status）：{ 站名: [相對於該站的路徑] }；別的工具（Claude Code、Codex 桌面版等）改過但還沒提交的會列在這裡
export function stationChanges(repoRoot, dir = 'project-site') {
  const out = {};
  for (const c of parseStatusZ(git(repoRoot, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', dir]))) {
    const m = c.path.match(new RegExp(`^${dir}/([^/]+)/(.+)$`));
    if (m && !APP_AREA.test(m[2])) (out[m[1]] ||= []).push(m[2]);
  }
  return out;
}

const stamp = (d = new Date()) => `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
// 開新的流程分支。一般從目前的 HEAD 開（不改任何檔案，未提交的其他改動照樣留著）；
//   但目前停在別站的 vs3d 流程分支（<範圍>/vs3d-…，上一站的流程還沒合併）時，從那裡開的話新分支會疊在別站的 commit 上，
//   PR 夾帶別站的改動會被 scope.yml 擋下，所以改從基準分支（main，沒有就 master）開。這要切換工作樹：
//   只在追蹤中的檔案沒有未提交改動時用 git switch -c <新> <基準>（不 stash、不強制）；有改動就停下，請使用者先處理。
const VS3D_BRANCH = /^[^/]+\/vs3d-/;
export function baseBranch(dir) {
  for (const b of ['main', 'master']) { try { git(dir, ['rev-parse', '--verify', '-q', `refs/heads/${b}`]); return b; } catch { /* 沒有這個分支 */ } }
  return null;
}
// need：基準分支上必須有的路徑（站的 project.json；站只在別的流程分支上時不能切過去，不然切換後站就不見了）
// 分支名稱只到分鐘：同一分鐘內開第二個時加編號
function freeName(dir, name) { const has = n => !!git(dir, ['branch', '--list', n]).trim(); let n = 1; while (has(n > 1 ? `${name}-${n}` : name)) n++; return n > 1 ? `${name}-${n}` : name; }
// except：接著就要提交的檔（本庫根目錄的相對路徑），有改動也可以切；基準分支上內容不同時 git 會自己拒絕
function switchNew(dir, name, cur, need = null, except = []) {
  if (!VS3D_BRANCH.test(cur)) { git(dir, ['switch', '-q', '-c', name]); return; }
  const base = baseBranch(dir);
  if (!base) throw new Error(`目前在另一個 vs3d 流程的分支 ${cur}，找不到基準分支（main／master）可以開新分支；請先切到要當基準的分支再開始`);
  const dirty = parseStatusZ(git(dir, ['status', '--porcelain=v1', '-z', '--untracked-files=no'])).map(c => c.path).filter(p => !except.includes(p));
  if (dirty.length) throw new Error(`目前在另一個 vs3d 流程的分支 ${cur}；新流程要從 ${base} 開分支（不然 PR 會夾帶那個分支的 commit），得切換工作樹，`
    + `但本庫有未提交的追蹤檔改動（${dirty.slice(0, 5).join('、')}${dirty.length > 5 ? '…' : ''}）。app 不會 stash 或強制切換：請先提交或處理這些改動，或自己切到要當基準的分支，再開始`);
  if (need) { try { git(dir, ['cat-file', '-e', `${base}:${need}`]); } catch { throw new Error(`目前在另一個 vs3d 流程的分支 ${cur}，但 ${base} 上還沒有這一站（${need}）；請先合併該站的分支，或自己切到要當基準的分支再開始`); } }
  try { git(dir, ['switch', '-q', '-c', name, base]); }
  catch (e) { throw new Error(`沒辦法從 ${base} 開分支 ${name}（${String(e.stderr || e.message).trim().split('\n')[0]}）；請自行處理後再開始`); }
}
// 本庫模式的 new（開發機，2026-11-14）：站還不存在，從本庫根目錄開分支 <站>/vs3d-new-<月日-時分>
export function beginNewSiteBranch(root, id) {
  const name = `${slugOf(id)}/vs3d-new-${stamp()}`;
  switchNew(root, name, git(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim());
  return name;
}
// 開工檢查＋開分支：目前已經在本專案的 vs3d 分支上就沿用
export function beginFlow(J, label) {
  const dirty = changes(J);
  if (dirty.length) throw new Error(`本庫的 ${J.id} 有未提交的改動（${dirty.slice(0, 5).map(c => c.path).join('、')}${dirty.length > 5 ? '…' : ''}），請先自行提交或處理後再開始`);
  const cur = branch(J), slug = slugOf(J.id);
  if (cur.startsWith(`${slug}/vs3d-`)) return cur;
  const name = `${slug}/vs3d-${label}-${stamp()}`;
  switchNew(J.dir, name, cur, `${prefix(J)}project.json`);
  return name;
}

// review JSON 只有時間或耗時變動的，寫回 HEAD 的內容（本庫慣例：不提交）
// 和 core/tools/compare-review.py 同一套規則：at、date 只在頂層是執行時間；深層的 at 是事件時刻，屬於檢查結果
const VOLATILE = new Set(['startedAt', 'finishedAt', 'generated', 'seconds', 'sourceHash', 'ms']);
const VOLATILE_TOP = new Set(['date', 'at']);
const strip = (v, top = true) => Array.isArray(v) ? v.map(x => strip(x, false)) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => !VOLATILE.has(k) && !(top && VOLATILE_TOP.has(k))).map(([k, x]) => [k, strip(x, false)])) : v;
// 某個 commit 裡的檔案內容，套用簽出時的轉換（core.autocrlf 等）；直接用 git show 寫回會變成 LF，git 會把它當成已修改
const checkoutContent = (J, rev, path) => git(J.dir, ['cat-file', '--filters', `${rev}:${path}`], { encoding: 'buffer' });
export function revertTimestampOnly(J) {
  const pre = prefix(J);
  for (const c of changes(J)) {
    if (!/^review\/.+\.json$/.test(c.path) || c.code.includes('?')) continue;
    try {
      const old = checkoutContent(J, 'HEAD', `${pre}${c.path}`), cur = readFileSync(join(J.dir, c.path), 'utf8');
      if (JSON.stringify(strip(JSON.parse(old.toString('utf8')))) === JSON.stringify(strip(JSON.parse(cur)))) writeFileSync(join(J.dir, c.path), old);
    } catch { /* 不是 JSON 或 HEAD 沒有：照常提交 */ }
  }
}

// 只提交專案路徑；沒有變更時回傳 null
// 本庫根目錄的檔案（例如 core/REQUESTS.md）相對於專案資料夾的 pathspec
const rootSpec = (J, rel) => relative(J.dir, join(J.dir, ...prefix(J).split('/').filter(Boolean).map(() => '..'), rel)).split(sep).join('/');
// 共用檔（core/tools/check-scope.mjs 的 SHARED，任何範圍都可以改）在這次寫入前有沒有未提交的改動：有就不要一起提交（那是使用者自己的）
export const sharedDirty = (J, rel) => !!git(J.dir, ['status', '--porcelain', '--', rootSpec(J, rel)]).trim();
// extra：一起提交的共用檔（本庫根目錄的相對路徑），例如 app 代登記的 core 需求 core/REQUESTS.md
export function commitProject(J, message, extra = []) {
  revertTimestampOnly(J);
  const specs = ['.', ...extra.map(r => rootSpec(J, r)).filter(sp => git(J.dir, ['status', '--porcelain', '--', sp]).trim())];
  if (!changes(J).length && specs.length === 1) return null;
  git(J.dir, ['add', '-A', '--', ...specs]);
  try { git(J.dir, [...GIT_ID, 'commit', '-q', '-m', message, '--', ...specs]); }
  catch (e) {
    // pre-commit（用戶名稱、結構、範圍）擋下：取消這次的暫存（只動 index，不動工作目錄的檔案），留下 hook 的說明
    try { git(J.dir, ['reset', '-q', '--', ...specs]); } catch { /* 新站還沒有任何 commit 時 HEAD 沒有這些路徑，照樣只是取消暫存 */ }
    const why = String(e.stdout || '') + String(e.stderr || '');
    const lines = why.split(/\r?\n/).filter(l => l.trim() && !/^warning: in the working copy/.test(l));
    throw new Error(`本庫的提交被擋下（${message}）：\n${lines.join('\n') || e.message}\n檔案都還在，修正後用 vs3d resume 續跑`);
  }
  return git(J.dir, ['rev-parse', '--short', 'HEAD']).trim();
}

// 這個檔有沒有未提交的改動
export const fileDirty = (J, rel) => { try { return !!git(J.dir, ['status', '--porcelain', '--', rel]).trim(); } catch { return false; } };
/** 最後一次提交時的檔案內容；沒有提交過回傳 null */
export const fileAtHead = (J, rel) => { try { return git(J.dir, ['show', `HEAD:${prefix(J)}${rel}`]); } catch { return null; } };
// 只提交一個檔（設計資料的「儲存版本」，lib/machine.mjs）：同一站其他未提交的改動不動。本庫模式不在本站的流程分支上時先開本機分支（不改任何檔案）
export function commitFile(J, rel, message) {
  if (!fileDirty(J, rel)) return { commit: null, branch: branch(J) };
  if (J.repo) { const cur = branch(J), slug = slugOf(J.id); if (!cur.startsWith(`${slug}/vs3d-`)) switchNew(J.dir, freeName(J.dir, `${slug}/vs3d-edit-${stamp()}`), cur, `${prefix(J)}project.json`, [`${prefix(J)}${rel}`]); }
  git(J.dir, ['add', '--', rel]);
  try { git(J.dir, [...GIT_ID, 'commit', '-q', '-m', message, '--', rel]); }
  catch (e) { try { git(J.dir, ['reset', '-q', '--', rel]); } catch { /* 還沒有任何 commit */ } throw new Error(`提交被擋下：${(String(e.stdout || '') + String(e.stderr || '')).trim().split(/\r?\n/).slice(-6).join(' ') || e.message}`); }
  return { commit: git(J.dir, ['rev-parse', '--short', 'HEAD']).trim(), branch: branch(J) };
}

// 逐檔寫回：把專案路徑下的 rel 寫回成 commit 時的內容（commit 沒有這個檔就刪除）
export function writeBack(J, commit, rel) {
  const pre = prefix(J), file = join(J.dir, rel);
  let content = null;
  try { content = checkoutContent(J, commit, `${pre}${rel}`); } catch { /* 該 commit 沒有這個檔 */ }
  if (content == null) { rmSync(file, { force: true }); return 'deleted'; }
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, content); return 'restored';
}

// 回到 base 的內容：只寫回「代理在 base 之後改過、而且目前工作目錄仍等於 HEAD」的檔案；使用者之後又改過的留著並回報
// keep：一律不動的檔（例如使用者在編輯分頁改過、又已經儲存版本的設計資料）
export function revertToCommit(J, base, message, { keep = [] } = {}) {
  const pre = prefix(J), skipped = [];
  const files = git(J.dir, ['diff', '--name-only', '-z', base, 'HEAD', '--', '.']).split('\0').filter(Boolean).map(p => p.slice(pre.length)).filter(p => !APP_AREA.test(p));
  for (const rel of files) {
    if (keep.includes(rel)) { skipped.push(rel); continue; }
    // 比的是 git 的 blob id（工作目錄的檔案經過 clean 轉換再算），不是原始位元組：autocrlf=true 時工作目錄是 CRLF、blob 是 LF
    let atHead = null; try { atHead = git(J.dir, ['rev-parse', `HEAD:${pre}${rel}`]).trim(); } catch { /* HEAD 沒有 */ }
    const now = existsSync(join(J.dir, rel)) ? git(J.dir, ['hash-object', `--path=${rel}`, '--', rel]).trim() : null;
    const same = (atHead == null && now == null) || (atHead && now && atHead === now);
    if (!same) { skipped.push(rel); continue; }
    writeBack(J, base, rel);
  }
  return { commit: commitProject(J, message), files: files.length, skipped };
}

// 專案外的保護：本庫追蹤中的檔案（不含本專案、各站 TEMP/docs/.studio、studio/ui/dist、node_modules）
const SKIP_OUTSIDE = (pre) => r => r.startsWith(pre) || /^(\.git|TEMP|logs|\.private|node_modules)(\/|$)/.test(r) || /^project-site\/[^/]+\/(TEMP|docs|\.studio)(\/|$)/.test(r) || /^studio\/ui\/(dist|node_modules)(\/|$)/.test(r) || /(^|\/)node_modules(\/|$)/.test(r);
// 只看 git 追蹤中的檔與沒被忽略的新檔：被忽略的本機資料（.codegraph、tools/bin 的 ffmpeg、studio/data 的資料庫…）
//   不是代理的工作範圍，整棵樹算雜湊會誤報（別的工具在背景寫入）也拖慢每一輪（2026-12-20）
function hashOutside(root, skip) {
  const map = {};
  for (const r of git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { maxBuffer: 256 * 1024 * 1024 }).split('\0')) {
    if (!r || skip(r)) continue;
    let buf; try { buf = readFileSync(join(root, r)); } catch { continue; }      // 已刪除的追蹤檔、子模組資料夾
    map[r] = sha1(buf);
  }
  return map;
}
export function snapshotOutside(J) {
  const root = J.ws, pre = prefix(J);
  return { pre, files: hashOutside(root, SKIP_OUTSIDE(pre)) };
}
export function diffOutside(J, before) {
  const after = hashOutside(J.ws, SKIP_OUTSIDE(before.pre)), out = [];
  for (const k of new Set([...Object.keys(before.files), ...Object.keys(after)])) if (before.files[k] !== after[k]) out.push({ area: '本庫（專案外）', path: k, change: !(k in after) ? 'deleted' : !(k in before.files) ? 'added' : 'modified', restored: false });
  return out;
}

// ---------------------------------------------------------------- 併改偵測（2026-11-08）
// 代理執行中，使用者（或別的工具）也在改本站的檔案。用代理的工具事件（lib/adapters 的 tool／tool_result）分辨是誰改的：
//   - 寫檔工具（Claude 的 Write／Edit／MultiEdit／NotebookEdit、Codex 的 file_change）帶 paths：工具結束時記下那些檔案的內容＝代理寫的版本，
//     這些檔案算「代理改過」。
//   - 其他會動檔案的工具（shell、子代理…）：開始到結束之間的變動都算代理的，結束時重新記下全部檔案。
//   - 查核點：每個工具開始前（含 Read、Grep 這類只讀的）與這一輪結束時，和最後記下的內容不同、又不在代理動作中的檔案＝別人改的。
//   - 代理改過、也被別人改過的檔案＝併改：這一輪不提交、轉成提問（lib/loop.mjs）。
// 限制：代理的 shell 指令執行期間別人改的檔案會被算成代理的；代理只用 shell 改的檔案不算「代理改過」（別人也改了不會被當成併改）；
// Codex 的 file_change 是改完才送，代理寫之前別人改的抓不到。
// web_search：Codex 的網路搜尋（只有 item.completed、沒有對應的 tool_result；當成會動檔案的工具的話，之後的查核點都會被擋掉）
const READ_ONLY_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead', 'TodoWrite', 'WebFetch', 'WebSearch', 'BashOutput', 'web_search']);
// 寫檔工具原子寫入的暫存檔（<檔名>.tmp.<pid>.<hex>，寫完就改名）：查核點剛好看到時會被誤報成別人改的檔
const ATOMIC_TMP = /\.tmp\.\d+\.[0-9a-f]+$/i;
const TRACK_SKIP = r => APP_AREA.test(r) || /(^|\/)(node_modules|\.git)$/.test(r) || ATOMIC_TMP.test(r);
export function createEditTracker(dir, { skip = TRACK_SKIP } = {}) {
  const cache = new Map();          // 相對路徑 → { m, s, h }：修改時間與大小沒變就不重算雜湊
  const scan = () => {
    const out = {};
    for (const r of walk(dir, skip)) {
      try {
        const f = join(dir, r), st = statSync(f), c = cache.get(r);
        // 最近 2 秒內改過的檔不信快取（檔案時間的解析度有限，同一個刻度內再改一次、大小又一樣時會看不出來；同 git 的 racy-clean 處理）
        if (c && c.m === st.mtimeMs && c.s === st.size && Date.now() - st.mtimeMs > 2000) { out[r] = c.h; continue; }
        const h = sha1(readFileSync(f)); cache.set(r, { m: st.mtimeMs, s: st.size, h }); out[r] = h;
      } catch { /* 走訪後被刪掉 */ }
    }
    return out;
  };
  let known = scan(), pendingEdits = [], anon = 0;
  const touched = new Set(), others = new Map(), pendingOpaque = new Set();      // others：別人改的檔 → 當時看到的內容
  const relOf = p => {
    const r = relative(dir, resolve(dir, String(p))).split(sep).join('/');
    return !r || r.startsWith('../') || r === '..' || isAbsolute(r) || skip(r) ? null : r;
  };
  const setKnown = (r, h) => { if (h === undefined) delete known[r]; else known[r] = h; };
  // 查核點：不在代理動作中的變動算別人的；except 是這次工具自己要寫的檔（事件可能比寫檔晚到）
  function checkpoint(except = []) {
    if (pendingOpaque.size) return;                  // 代理的指令還在跑：這段時間的變動算代理的
    const now = scan(), busy = new Set([...pendingEdits.flatMap(p => p.rels), ...except]);
    for (const k of new Set([...Object.keys(known), ...Object.keys(now)])) {
      if (known[k] === now[k] || busy.has(k)) continue;
      others.set(k, now[k]); setKnown(k, now[k]);
    }
  }
  // 代理的寫檔結束：記下代理寫的版本。事件比寫檔晚到時（輸出慢一點讀到），前一個查核點可能已經看到代理寫好的內容、誤記成別人改的；
  // 寫完的結果和當時看到的一樣，就是代理自己的改動，取消那筆（代理寫完後極短時間內又被別人改、而且事件還沒讀到的情況會漏掉）。
  function settle(rels) {
    const now = scan();
    for (const r of rels) { touched.add(r); if (others.has(r) && others.get(r) === now[r]) others.delete(r); setKnown(r, now[r]); }
  }
  return {
    on(e) {
      if (e?.kind === 'tool') {
        if (Array.isArray(e.paths)) {
          const rels = e.paths.map(relOf).filter(Boolean);
          checkpoint(rels);
          if (e.done) settle(rels); else pendingEdits.push({ id: e.id ?? null, rels });
        } else if (READ_ONLY_TOOLS.has(e.name)) checkpoint();
        else { checkpoint(); pendingOpaque.add(e.id ?? `anon-${++anon}`); }
      } else if (e?.kind === 'tool_result' && e.id != null) {
        const done = pendingEdits.filter(p => p.id === e.id);
        // 寫檔失敗（例如 Claude 的 Edit 發現檔案在讀過之後被改了）：代理沒寫，不記成代理的版本，留給下一個查核點判斷
        if (done.length) { pendingEdits = pendingEdits.filter(p => p.id !== e.id); if (e.ok !== false) settle(done.flatMap(p => p.rels)); }
        if (pendingOpaque.delete(e.id)) known = scan();
      }
    },
    // 這一輪結束：沒收到結束事件的寫檔與指令（例如中斷）都當成代理的，再做最後一次查核
    finish() {
      if (pendingEdits.length) { const rels = pendingEdits.flatMap(p => p.rels); pendingEdits = []; settle(rels); }
      if (pendingOpaque.size) { pendingOpaque.clear(); known = scan(); }
      checkpoint();
      return { conflicts: [...touched].filter(r => others.has(r)).sort(), others: [...others.keys()].filter(r => !touched.has(r)).sort(), touched: [...touched].sort() };
    },
  };
}
