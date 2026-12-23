// 工作區與專案的建立。
//   <工作區>/
//     studio-workspace.json   工作區標記（core 的 projects.mjs 看到它就改從 projects/ 找專案）
//     core/                   內附的 core（唯讀屬性）；.studio/core-pristine/ 是還原用的副本
//     AGENTS.md、CLAUDE.md    共通規則（唯讀）
//     projects/<專案>/         每個專案一個 git 庫；docs/、TEMP/、.studio/ 不進版控
// 本庫模式（計畫書 4.10）：ws 也可以是本庫根目錄（有 core/ 與 project-site/、沒有工作區標記），專案就是 project-site/<專案>/，
//   用本庫的 git（只動該專案路徑）、本庫目前的 core 與規則；app 自己的狀態放在 TEMP/studio/（鎖、設定、上傳）與各專案的 .studio/。
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, chmodSync, copyFileSync, renameSync, readdirSync, statSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';
import { SOURCE_CORE, STUDIO, git, readJson, writeJson, writeText, walk, now, run } from './util.mjs';
import { DEFAULT_STUDIO_JSON } from './roles.mjs';
import { extractUploads } from './office.mjs';
import { extractMediaUploads } from './media.mjs';
import { extractCadUploads } from './cad.mjs';
import { beginNewSiteBranch, commitProject } from './repo.mjs';

export const isRepo = ws => !existsSync(join(ws, 'studio-workspace.json')) && existsSync(join(ws, 'core', 'VERSION')) && existsSync(join(ws, 'project-site'));
export const paths = ws => {
  const repo = isRepo(ws), app = repo ? join(ws, 'TEMP', 'studio') : join(ws, '.studio');
  return {
    ws, repo, app, marker: join(ws, repo ? 'core/VERSION' : 'studio-workspace.json'), core: join(ws, 'core'), pristine: join(app, 'core-pristine'),
    rules: [join(ws, 'AGENTS.md'), join(ws, 'CLAUDE.md')], projects: join(ws, repo ? 'project-site' : 'projects'), settings: join(app, 'settings.json'),
  };
};
export const projectPaths = (ws, id) => {
  const repo = isRepo(ws), dir = join(ws, repo ? 'project-site' : 'projects', id), st = join(dir, '.studio');
  return { id, dir, repo, ws, docs: join(dir, 'docs'), studio: st, state: join(st, 'state.json'), rounds: join(st, 'rounds.jsonl'), logs: join(st, 'logs'),
    questions: join(st, 'questions'), answers: join(st, 'answers'), plan: join(st, 'plan'), handoff: join(st, 'handoff'),
    agents: join(dir, 'AGENTS.md'), studioJson: join(dir, 'studio.json'), temp: join(dir, 'TEMP') };
};

const coreVersion = core => readFileSync(join(core, 'VERSION'), 'utf8').trim();
const SKIP_CORE = r => /^review(\/|$)/.test(r);      // core/review 是本庫 models 檢查的結果，工作區用不到

// 執行鎖（內部產品化 A5）：
//   本庫模式：整個本庫一把（TEMP/studio/run.lock），一次只跑一個 vs3d（各站共用一個 git 工作目錄與分支）。
//   工作區（部署版）：每個專案一把（<工作區>/.studio/locks/<專案>.lock，放在專案外：建立專案前就要拿），不同專案可以同時跑；
//     每輪的雜湊比對會略過「同時在跑」或「介面剛改過」的其他專案（lib/isolation.mjs 看 projectBusy 與活動記號）。
//     工作區那一把（.studio/run.lock）留給要獨占整個工作區的舊版程式：還有活著的持有者時一律不開始。
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const lockFile = (ws, id) => paths(ws).repo || !id ? join(paths(ws).app, 'run.lock') : join(paths(ws).app, 'locks', `${id}.lock`);
const heldBy = f => { const cur = readJson(f, null); return cur && cur.pid !== process.pid && alive(cur.pid) ? cur : null; };
export function acquireLock(ws, id) {
  const wsLock = join(paths(ws).app, 'run.lock'), f = lockFile(ws, id);
  const w = heldBy(wsLock);
  if (w) throw new Error(`工作區正在執行專案 ${w.project}（pid ${w.pid}，${w.at} 開始）；${paths(ws).repo ? '本庫一次只能跑一個專案' : '它獨占整個工作區，等它結束再試'}`);
  if (f !== wsLock) {
    const p = heldBy(f);
    if (p) throw new Error(`專案 ${id} 正在執行（pid ${p.pid}，${p.at} 開始）；同一個專案一次只能跑一個`);
    mkdirSync(dirname(f), { recursive: true });
    touchProject(ws, id);
  }
  writeJson(f, { pid: process.pid, project: id, at: now() });
  return () => {
    if (readJson(f, null)?.pid !== process.pid) return;
    rmSync(f, { force: true });
    if (f !== wsLock) touchProject(ws, id);
  };
}
// 這個專案有沒有活著的 vs3d 在跑（工作區模式的每專案鎖）
export const projectBusy = (ws, id) => !!heldBy(lockFile(ws, id));
// 活動記號：專案開始或結束執行、介面寫入專案（回答、改組成）時換一個新值；專案資料夾還不在（建立前、刪除後）就不寫。
//   別的專案的代理每輪開工前記下，結束時值變了就表示這段時間有人合法地動過這個專案，雜湊比對不算越界、不還原。
//   介面寫入前後各呼叫一次（寫到一半剛好碰到別的專案比對也不會誤判）。
export function touchProject(ws, id) {
  const dir = projectPaths(ws, id).dir;
  if (paths(ws).repo || !existsSync(dir)) return;
  const f = join(dir, '.studio', 'activity');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `${Date.now()}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
}
export const projectActivity = dir => { try { return readFileSync(join(dir, '.studio', 'activity'), 'utf8'); } catch { return ''; } };

// 刪除工作區的專案：整個資料夾移到 <工作區>/.studio/trash/<名稱>-<時間>，不會直接消失；確定不要了再自己清掉，要復原就搬回 projects/。
// 本庫的站在版控裡，不從這裡刪。
export function deleteProject(ws, id) {
  const P = paths(ws), J = projectPaths(ws, id);
  if (P.repo) throw new Error('本庫的站在版控裡，不能從這裡刪除（要移除請用 git）');
  if (!existsSync(join(J.dir, 'studio.json'))) throw new Error(`找不到專案：${id}`);
  const release = acquireLock(ws, id);      // 正在執行就會丟出錯誤
  try {
    const dest = join(P.app, 'trash', `${id}-${now().slice(0, 19).replace(/[-:T]/g, '')}`);
    mkdirSync(dirname(dest), { recursive: true });
    try { renameSync(J.dir, dest); } catch (e) { throw new Error(`搬不動專案資料夾（${e.code || e.message}）：可能有程式正開著裡面的檔案，關掉後再試`); }
    return dest;
  } finally { release(); }
}

// 回收桶（刪除的專案，評估平台 Q1）：列出與永久刪除。資料夾名稱 <名稱>-<YYYYMMDDHHMMSS> 的時間是刪除時間（UTC）。
const TRASH_RE = /^(.+)-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/;
const trashDir = ws => join(paths(ws).app, 'trash');
export function listTrash(ws) {
  const dir = trashDir(ws);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(n => statSync(join(dir, n)).isDirectory()).map(n => {
    const m = TRASH_RE.exec(n), f = join(dir, n);
    const deletedAt = m ? `${m[2]}-${m[3]}-${m[4]}T${m[5]}:${m[6]}:${m[7]}Z` : statSync(f).mtime.toISOString();
    return { name: n, project: m ? m[1] : n, deletedAt, bytes: walk(f).reduce((s, r) => s + statSync(join(f, r)).size, 0) };
  }).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}
// 永久刪除：name 指定一個，或 olderThanDays 刪掉超過幾天的；回傳刪掉的項目。git 物件是唯讀檔，先拿掉唯讀再刪
export function purgeTrash(ws, { name, olderThanDays, now: t = Date.now() } = {}) {
  const items = listTrash(ws).filter(x => name != null ? x.name === name : olderThanDays != null && Date.parse(x.deletedAt) < t - olderThanDays * 864e5);
  if (name != null && !items.length) throw new Error(`回收桶裡沒有：${name}`);
  for (const x of items) { const f = join(trashDir(ws), x.name); setReadOnly(f, false); rmSync(f, { recursive: true, force: true }); }
  return items;
}

export function setReadOnly(dir, readOnly = true) {
  for (const r of walk(dir)) try { chmodSync(join(dir, r), readOnly ? 0o444 : 0o644); } catch { /* 略過 */ }
}

// 把範本寫成唯讀檔。兩個 vs3d 同時初始化同一個工作區時（排程同時跑 2 案），另一邊可能剛把檔案設成唯讀，
//   Windows 覆寫會 EPERM／EBUSY（2026-12-20 平行測試抓到）：內容相同就不寫，被擋就稍等重試
function writeReadOnly(src, file, tries = 20) {
  const want = readFileSync(src);
  for (let i = 1; ; i++) {
    try {
      if (existsSync(file) && readFileSync(file).equals(want)) { chmodSync(file, 0o444); return; }
      if (existsSync(file)) chmodSync(file, 0o644);
      writeFileSync(file, want);
      chmodSync(file, 0o444);
      return;
    } catch (e) {
      if (i >= tries || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

// refreshCore：來源 core 的版本和工作區不同時，換掉工作區的 core 與還原副本（開發用；正式的升級＋背景驗證在 P5）
export function initWorkspace(ws, { log = console.log, refreshCore = false } = {}) {
  const P = paths(ws);
  mkdirSync(P.projects, { recursive: true });
  if (refreshCore && existsSync(P.core) && coreVersion(P.core) !== coreVersion(SOURCE_CORE)) {
    log(`更新 core：${coreVersion(P.core)} → ${coreVersion(SOURCE_CORE)}`);
    for (const d of [P.core, P.pristine]) if (existsSync(d)) { setReadOnly(d, false); rmSync(d, { recursive: true, force: true }); }
  }
  if (!existsSync(P.core)) {
    const filter = src => !SKIP_CORE(src.slice(SOURCE_CORE.length + 1).replace(/\\/g, '/'));
    cpSync(SOURCE_CORE, P.core, { recursive: true, filter });
    cpSync(SOURCE_CORE, P.pristine, { recursive: true, filter });
    setReadOnly(P.core); setReadOnly(P.pristine);
    log(`已複製 core ${coreVersion(P.core)} → ${P.core}`);
  }
  for (const [name, file] of [['workspace-AGENTS.md', P.rules[0]], ['workspace-CLAUDE.md', P.rules[1]]]) writeReadOnly(join(STUDIO, 'templates', name), file);
  const marker = readJson(P.marker, {});
  writeJson(P.marker, { created: marker.created || now(), core: coreVersion(P.core), studio: 1 });
  if (!existsSync(P.settings)) writeJson(P.settings, { defaultCli: 'claude', roles: {} });
  return P;
}

// 用戶名稱名單（不得出現在任何產出；core/tools/check-names.mjs 讀同一個檔）：<工作區>/.studio/client-names.txt，一行一個
export const namesFile = ws => isRepo(ws) ? join(ws, '.private', 'client-names.txt') : join(ws, '.studio', 'client-names.txt');   // 本庫用 .private/（不進版控）
export const readClientNames = ws => existsSync(namesFile(ws)) ? readFileSync(namesFile(ws), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')) : [];
export function addClientNames(ws, names = []) {
  const cur = readClientNames(ws), add = names.map(s => String(s).trim()).filter(s => s && !s.startsWith('#') && !cur.includes(s));
  if (add.length) { mkdirSync(dirname(namesFile(ws)), { recursive: true }); writeFileSync(namesFile(ws), ['# 用戶名稱：不得出現在任何產出（vs3d 與 check.mjs 的 names 檢查使用）', ...cur, ...add].join('\n') + '\n'); }
  return add;
}
// 專案自己的名單（<專案>/.studio/client-names.txt）：交接包靠它把名稱保護帶給接手的人
export const projectNamesFile = J => join(J.studio, 'client-names.txt');
export const readProjectNames = J => existsSync(projectNamesFile(J)) ? readFileSync(projectNamesFile(J), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')) : [];
export function addProjectNames(J, names = []) {
  const cur = readProjectNames(J), add = names.map(s => String(s).trim()).filter(s => s && !s.startsWith('#') && !cur.includes(s));
  if (add.length) { mkdirSync(J.studio, { recursive: true }); writeFileSync(projectNamesFile(J), ['# 這個專案不得顯示的用戶名稱', ...cur, ...add].join('\n') + '\n'); }
  return add;
}
// 長的名稱先換，避免「A 公司」被「A」拆開
export const redactNames = (text, names) => [...names].sort((a, b) => b.length - a.length).reduce((s, n) => s.split(n).join('（用戶）'), String(text));

// 提案確認後：規劃角色寫的 .studio/plan/spec-summary.md 填進專案 AGENTS.md 的「規格摘要」（開發角色不能改 AGENTS.md，由 app 寫）。
//   回傳 true 表示有寫入；沒有 spec-summary.md 或內容是空的回傳 false
//   onlyChanged：內容和 AGENTS.md 現在的一樣就不寫、回傳 false（修改評估後的更新用）
export function writeSpecSummary(J, names = [], { onlyChanged = false } = {}) {
  const src = join(J.plan, 'spec-summary.md');
  if (!existsSync(src)) return false;
  const body = redactNames(readFileSync(src, 'utf8'), names).replace(/^#\s.*\r?\n/, '').trim();
  if (!body) return false;
  const cur = readFileSync(J.agents, 'utf8'), m = /^## 規格摘要[^\n]*\n/m.exec(cur);
  let next = cur.replace(/\n*$/, '\n\n') + `## 規格摘要\n\n${body}\n`;
  if (m) { const after = cur.slice(m.index + m[0].length), k = after.search(/^## /m); next = cur.slice(0, m.index) + `## 規格摘要\n\n${body}\n\n` + (k < 0 ? '' : after.slice(k)); }
  if (onlyChanged && next === cur) return false;
  writeText(J.agents, next);
  return true;
}

// 本庫模式建站時的暫定規格摘要（core 的 structure 檢查要求規格摘要不得為空，見 core/tools/check-structure.mjs）。
//   只在規格摘要那一節還是範本說明時寫入；內容取自使用者的需求，標明暫定、會被取代
export function writeProvisionalSpec(J, { title = '', summary = '', prompt = '', files = [] } = {}) {
  const cur = readFileSync(J.agents, 'utf8'), m = /^## 規格摘要[^\n]*\n/m.exec(cur);
  if (!m) return false;
  const after = cur.slice(m.index + m[0].length), next = after.search(/^## /m), body = next < 0 ? after : after.slice(0, next);
  if (body.split(/\r?\n/).some(l => l.trim() && !/^（[^）]*）$/.test(l.trim()))) return false;      // 已經有內容：不動
  const flat = s => String(s).replace(/\s+/g, ' ').trim();
  const excerpt = flat(prompt.split(/\r?\n/).map(l => l.trim().replace(/^([-*>]|\d+[.、])\s*/, '').replace(/[。；]$/, '')).filter(l => l && !/^#/.test(l)).slice(0, 6).join('；'));
  const lines = [
    '- 狀態：規劃中。這一節是建站時依使用者需求寫的暫定摘要，提案確認後由規劃角色整理的規格摘要（`.studio/plan/spec-summary.md`）取代。',
    `- 專案：${flat(title)}${summary && flat(summary) !== flat(title) ? `——${flat(summary)}` : ''}`,
    ...(excerpt ? [`- 需求摘錄：${excerpt.length > 300 ? excerpt.slice(0, 300) + '…' : excerpt}`] : []),
    `- 資料來源：使用者的需求原文（見上方「需求」）${files.length ? `與 \`docs/\` 的 ${files.length} 個上傳檔` : ''}；設備、節拍與選型待規劃。`,
  ];
  writeText(J.agents, cur.slice(0, m.index) + `## 規格摘要\n\n${lines.join('\n')}\n\n` + (next < 0 ? '' : after.slice(next)));
  return true;
}

// 由 core 範本建立專案，換成 studio 用的規則檔，複製上傳檔（Office、CAD、PDF、影片抽出代理看得懂的文字與圖片），git init
//   本庫模式（開發機）：建在 project-site/，保留範本的規則檔與寫檔關卡、不另建 git 庫，在本機分支上只提交這一站
//   J.notes：給使用者看的訊息（抽取結果、舊格式提示、失敗警告）
//   clientNames：不得顯示的用戶名稱；加進工作區名單，標題、說明與需求原文裡的名稱換成「（用戶）」
export async function createProject(ws, { id, title, summary = '', prompt = '', files = [], cli, clientNames = [] }) {
  const P = paths(ws), J = projectPaths(ws, id);
  addClientNames(ws, clientNames);
  const names = readClientNames(ws);
  [title, summary, prompt] = [title, summary, prompt].map(s => redactNames(s, names));
  // 本庫：使用者先建好資料夾、把資料放進 docs/ 的情形，沿用那些檔案（不搬、不改名），一起抽取並列進需求
  const given = existsSync(J.dir) && P.repo && readdirSync(J.dir).every(n => n === 'docs') ? (existsSync(J.docs) ? readdirSync(J.docs, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name) : []) : null;
  if (existsSync(J.dir) && !given) throw new Error(`專案已存在：${J.dir}`);
  const clash = files.map(f => basename(f)).find(n => given?.includes(n));
  if (clash) throw new Error(`docs/ 已經有同名的檔案：${clash}`);
  // 本庫模式（開發機，2026-11-14）：先開本機分支 <站>/vs3d-new-…，建好的站只提交在這個分支上
  const branch = P.repo ? beginNewSiteBranch(ws, id) : null;
  const r = await run(process.execPath, [join(P.core, 'tools', 'new-project.mjs'), id, title, summary || title], { cwd: ws });
  if (r.code) throw new Error('new-project 失敗：\n' + r.out);
  touchProject(ws, id);      // 同時在跑的其他專案：這個新資料夾是合法建立的（lib/isolation.mjs）
  // 工作區：本庫的範圍關卡不適用，studio 另外掛關卡。本庫：保留範本帶出的寫檔關卡（structure 檢查要它）
  if (!P.repo) rmSync(join(J.dir, '.claude'), { recursive: true, force: true });
  addProjectNames(J, clientNames);

  mkdirSync(J.docs, { recursive: true });
  const copied = [...(given || [])];
  for (const f of files) { const dest = join(J.docs, basename(f)); copyFileSync(f, dest); copied.push(basename(f)); }
  const office = extractUploads(J.docs, copied);      // 代理讀不了 Office 檔：抽到 docs/<檔名>.extract/
  const cad = await extractCadUploads(J.docs, copied);    // DXF、STEP 一樣抽成文字與預覽圖（lib/cad.mjs）
  const media = await extractMediaUploads(J.docs, copied);      // PDF 的頁面圖片、影片的影格（lib/media.mjs）
  Object.assign(office.info, cad.info, media.info);
  J.notes = [...office.notes, ...cad.notes, ...media.notes];
  const quote = prompt.trim() ? prompt.trim().split('\n').map(l => '> ' + l).join('\n') : '（未提供）';
  const request = ['## 需求', '', '使用者的原始需求：', '', quote, '', '使用者提供的資料（在 `docs/`，只留本機）：', '',
    copied.length ? copied.map(f => `- \`docs/${f}\`${office.info[f] ? `（${office.info[f]}）` : ''}`).join('\n') : '- （沒有）', '',
    '配置提案見 `.studio/plan/proposal.md`（規劃角色產出，使用者確認後才開始開發）。', ''].join('\n');
  if (P.repo) {
    // 本庫：沿用 core 範本的 AGENTS.md（範圍、規格摘要、已拍板事項），在「規格摘要」前插入需求
    const cur = readFileSync(J.agents, 'utf8'), at = cur.search(/^## 規格摘要/m);
    writeText(J.agents, at < 0 ? cur + '\n' + request : cur.slice(0, at) + request + '\n' + cur.slice(at));
    // 範本的規格摘要是空的，pre-commit 的 structure 檢查會擋下建站與規劃期間的每次提交：
    //   先用需求寫一份暫定的，提案確認後 writeSpecSummary 整段換成規劃角色的 spec-summary.md
    writeProvisionalSpec(J, { title, summary, prompt, files: copied });
    writeJson(J.studioJson, { ...(cli ? { defaultCli: cli } : {}), ...DEFAULT_STUDIO_JSON });
    writeJson(J.state, { stage: 'plan', round: 0, sessions: {}, streak: {}, waiting: null, lastCheck: null, violations: [], newSite: true, branch, flowActive: true });
    commitProject(J, `${id}: create site from core template (vs3d)`);
    return J;
  }
  const tpl = readFileSync(join(STUDIO, 'templates', 'project-AGENTS.md'), 'utf8');
  writeText(J.agents, tpl.replace('{{title}}', title).replace('{{id}}', id).replace('{{request}}', request.trimEnd()));
  writeText(join(J.dir, 'CLAUDE.md'), '@AGENTS.md\n');
  writeText(join(J.dir, '.gitignore'), '# 使用者上傳檔只留本機；TEMP 與 app 狀態不進版控\ndocs/\nTEMP/\n.studio/\n');
  writeJson(J.studioJson, { ...(cli ? { defaultCli: cli } : {}), ...DEFAULT_STUDIO_JSON });

  git(J.dir, ['init', '-q']);
  // 不做換行轉換：還原後的檔案要和開工前逐位元相同（雜湊比對）
  git(J.dir, ['config', 'core.autocrlf', 'false']);
  git(J.dir, ['add', '-A']);
  git(J.dir, ['-c', 'user.name=vs3d', '-c', 'user.email=vs3d@localhost', 'commit', '-qm', `Create project ${id} from core template`]);
  touchProject(ws, id);
  return J;
}
