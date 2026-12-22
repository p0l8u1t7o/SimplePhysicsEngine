// vs3d ui 的本機伺服器（不需要 npm 套件）：API、即時輸出（SSE）、上傳、專案檔案、3D 預覽、前端靜態檔。
//   GET  /api/auth/me；POST /api/auth/login｜logout｜setup｜password   登入狀態、登入、登出、建立第一個管理者、改自己的密碼（lib/auth.mjs）
//   GET｜POST /api/users；PUT｜DELETE /api/users/:帳號          帳號管理與操作紀錄（管理者）
//   GET  /api/models；GET /api/models/:id/thumb                core 共用模型清單與渲染圖（元件庫的 3D 顯示）
//   GET  /api/info                  工作區、正在執行的專案、預覽 port
//   GET  /api/doctor                兩種 CLI 是否已安裝與登入
//   GET  /api/settings ／ PUT        工作區 .studio/settings.json（defaultCli、roles）與各角色目前的指派
//   GET  /api/projects              專案清單與狀態
//   GET  /api/dashboard             儀表板首頁：專案、代理執行統計、各站檢查與審查結果、元件資料庫統計
//   GET  /api/projects/:id          單一專案：狀態、每輪紀錄、問題、提案、審查、補強、截圖、最近輸出
//   POST /api/uploads?token=&name=  原始位元組上傳到暫存（影片會自動每 5 秒擷取一張影格；Office 檔在建立時抽出文字與圖片）
//   POST /api/projects              新建並開始（{ id, title, prompt, token, cli, model, effort, autoApprove, pick }）
//   POST /api/projects/:id/answer   回答問題（{ qid, choices, text, note }）；全部回答完就自動續跑
//   POST /api/projects/:id/run      { cmd: resume｜review｜render, pick, focus }
//   POST /api/projects/:id/cancel   取消進行中的流程，回到「完成」
//   GET｜POST /api/projects/:id/machine/proposal { text, sel, recipe }；POST …/proposal/apply｜discard { id }   一句話改設計：先提案再套用（lib/prompt-edit.mjs）
//   GET /api/projects/:id/machine/impact；GET|POST …/machine/scenarios { name, note }；POST …/scenarios/:方案/apply { base, dry }；DELETE …/scenarios/:方案   改設計的影響與方案比較（lib/scenario.mjs）
//   GET /api/projects/:id/machine；POST …/machine/patches { base, note, ops, dry }｜undo { base }｜redo { base }｜save { note }｜checks { full }   設計資料與版本（lib/machine.mjs）
//   DELETE /api/projects/:id        刪除工作區的專案（{ confirm: 專案名稱 }；移到工作區的 .studio/trash/）
//   POST /api/stop { id }           停止執行中的一筆（同時只有一筆在跑時可以不帶 id）
//   GET  /api/events                SSE：line（輸出一行）、exit（執行結束）
//   GET｜POST｜PUT｜DELETE /api/parts、/api/prices、/api/usages、/api/suppliers、/api/files   元件資料庫（lib/parts-api.mjs）
//   POST /api/parts/:id/enrich { fields }；POST /api/enrich/batch { parts, fields }   元件補全（排進代理佇列；一次最多 10 個）
//   GET /api/enrich?status=&part=；GET｜DELETE /api/enrich/:工作；POST /api/enrich/:工作/accept { keys, price, files }   補全結果、放棄、逐欄採用
//   GET｜POST /api/backups           資料備份（管理者）：列出、立即備份一次（內部產品化 A3）
//   GET｜PUT /api/system            系統設定（附件上限、成本費率、代理的認證方式…；改只有管理者）
//   GET；PUT｜DELETE /api/secrets/:anthropic｜openai   API 金鑰（只有管理者；只回末四碼）
//   GET /api/trash；DELETE /api/trash/:項目；POST /api/trash/purge { days }   回收桶（刪除的專案；只有管理者）
//   GET  /files/:id/<路徑>           專案內的 TEMP/、docs/、.studio/plan|reviews|render/ 檔案（截圖、對照頁）
//   GET｜PUT /api/projects/:id/members   專案成員（依專案分權限；改成員要擁有者或管理者）
//   GET｜POST /api/auth/tokens；DELETE /api/auth/tokens/:id   自己的個人 API 權杖（外部代理用；建立與撤銷要用介面登入，不能用權杖本身）
//   POST /mcp                        外部代理介面（MCP，Streamable HTTP；lib/mcp.mjs）：Authorization: Bearer <權杖>
//   GET  /dl/:代碼                   MCP 給的下載連結（10 分鐘內、只能用一次；以建立連結的帳號重新檢查權限）
// 3D 預覽與模型目錄：core 的 serve.mjs 只聽本機，對外由 previewProxy 轉送（另一個 port；有帳號時要登入，HTTPS 時一起加密）。
import { createServer, request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname, extname, normalize, basename, resolve, relative, sep, isAbsolute } from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { hostname, networkInterfaces } from 'node:os';
import { STUDIO, readJson, writeJson, readText, inside, freePort, findFfmpeg } from './util.mjs';
import { paths, projectPaths, initWorkspace, deleteProject, listTrash, purgeTrash, readClientNames, redactNames, touchProject } from './workspace.mjs';
import { componentsOf } from './assess.mjs';
import { loadState, cancelFlow } from './loop.mjs';
import { loadQuestions, recordAnswer, parseChoice } from './questions.mjs';
import { ADAPTERS } from './adapters/index.mjs';
import { ROLES, resolveRole, loadRoleContext } from './roles.mjs';
import { createRunner } from './runner.mjs';
import { OFFICE, OLD_OFFICE } from './office.mjs';
import { CAD } from './cad.mjs';
import { coreRequestCount } from './core-requests.mjs';
import { importHandoff } from './handoff.mjs';
import { stationChanges } from './repo.mjs';
import { readRounds, agentStats, checkStats } from './dashboard.mjs';
import { createAuth, denied, AuthError, ROLE_LABEL, MEMBER_LABEL, canEditProject, canManageProject } from './auth.mjs';
import { createRenderQueue } from './optics-render.mjs';
import { coreModels, withThumbs, renderThumbs, thumbFile } from './thumbs.mjs';
import { authStatus, authMode, AUTH_MODES } from './agent-auth.mjs';
import { setKey, keyInfo, PROVIDERS } from './secrets.mjs';
import { edition, subscriptionAllowed } from './edition.mjs';
import { systemDefaults } from './settings.mjs';
import { createMcp } from './mcp.mjs';
import { LAYOUT_SVG, listSketches } from './layout2d.mjs';
import * as E from './prompt-edit.mjs';
import { getMachine, patchMachine, stepMachine, saveVersion, hasMachine } from './machine.mjs';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.ico': 'image/x-icon' };
const VIDEO = /\.(mp4|mov|avi|mkv|m4v|webm)$/i;
const FILE_AREAS = /^(TEMP|docs|\.studio\/(plan|reviews|render))(\/|$)/;

const LOCAL = new Set(['127.0.0.1', 'localhost', '::1']);
const listen = (server, port, host) => new Promise((ok, fail) => server.listen(port, host, ok).on('error', fail));
// 非同步執行外部程式（ffmpeg）：回傳結束代碼；超過 timeoutMs 就結束它（回 null）。同步執行會卡住整台伺服器
const runAsync = (cmd, args, timeoutMs) => new Promise(done => {
  let child; try { child = spawn(cmd, args, { windowsHide: true, stdio: 'ignore' }); } catch { return done(null); }
  const timer = setTimeout(() => { try { child.kill(); } catch { /* 已結束 */ } done(null); }, timeoutMs);
  child.on('error', () => { clearTimeout(timer); done(null); });
  child.on('close', code => { clearTimeout(timer); done(code); });
});

// 行程內呼叫自己的處理函式（MCP 的工具、下載連結）：假的請求只帶 Host 與 Authorization（沒有 Origin、cookie），
//   回應收進記憶體（fakeRes）或直接寫到真的回應（下載連結）
function fakeReq({ method = 'GET', path, headers = {}, body }) {
  const data = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  return Object.assign(Readable.from(data), { method, url: path, headers: { ...headers, ...(data.length ? { 'content-type': 'application/json' } : {}) }, socket: { remoteAddress: 'mcp' } });
}
function fakeRes() {
  const chunks = [], head = {}; let status = 200;
  const w = new Writable({ write(c, e, cb) { chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c, e)); cb(); } });
  w.headersSent = false;
  w.writeHead = (code, h = {}) => { status = code; for (const [k, v] of Object.entries(h)) head[k.toLowerCase()] = v; w.headersSent = true; return w; };
  w.setHeader = (k, v) => { head[k.toLowerCase()] = v; };
  w.getHeader = k => head[k.toLowerCase()];
  w.result = new Promise(ok => w.on('finish', () => {
    const body = Buffer.concat(chunks); let json = null;
    if (/json/.test(head['content-type'] || '')) try { json = JSON.parse(body.toString('utf8')); } catch { /* 不是 JSON */ }
    ok({ status, headers: head, body, json });
  }));
  return w;
}
// 可以下載的成品（MCP 的 list_outputs／download 與專案頁）：評估簡報與成本表、電路圖冊與 I/O 表、匯出的網站與影片；隱藏檔不算
const OUTPUT_PLACES = [['docs/assessment', 1, /\.(pptx|xlsx|pdf|md)$/i], ['docs', 0, /^circuit-diagrams\.(pdf|md)$/i], ['docs/electrical', 0, /\.xlsx$/i], ['docs/mech', 0, /\.(step|csv|md|png)$/i], ['docs/mech/package', 0, /\.(step|xlsx|json)$/i], ['TEMP/exports', 1, /\.(zip|html|mp4)$/i]];
function listOutputs(dir) {
  const out = [];
  const walk = (rel, depth, re) => {
    const d = join(dir, ...rel.split('/')); if (!existsSync(d)) return;
    for (const n of readdirSync(d)) {
      if (n.startsWith('.')) continue;
      const p = `${rel}/${n}`; let st; try { st = statSync(join(d, n)); } catch { continue; }
      if (st.isDirectory()) { if (depth > 0) walk(p, depth - 1, re); }
      else if (re.test(n)) out.push({ path: p, size: st.size, at: new Date(st.mtimeMs).toISOString() });
    }
  };
  for (const [rel, depth, re] of OUTPUT_PLACES) walk(rel, depth, re);
  return out.sort((x, y) => y.at.localeCompare(x.at));
}

// Host 標頭 → 主機名稱（小寫、去掉 port 與 IPv6 的中括號、結尾的點）
export function hostName(header) {
  let h = String(header || '').trim().toLowerCase();
  if (h.startsWith('[')) h = h.slice(1, h.indexOf(']') < 0 ? undefined : h.indexOf(']'));
  else if (h.indexOf(':') === h.lastIndexOf(':')) h = h.replace(/:\d*$/, '');
  return h.replace(/\.$/, '');
}
// DNS rebinding 防護：瀏覽器打開惡意網站時，對方可以把自己的網域解析到 127.0.0.1，Origin 與 Host 都是對方的網域（同源檢查擋不到），
//   沒有帳號時 API 又不必登入。所以 Host 標頭只接受：本機名稱；開放給區網（host 不是本機）時再加上監聽的位址、這台電腦的名稱與網卡位址；
//   以及啟動時給的 allowedHosts（--allow-host 或環境變數 VS3D_ALLOWED_HOSTS，逗號分隔；例如區網 DNS 的別名）
export function allowedHostSet(host = '127.0.0.1', extra = []) {
  const set = new Set([...LOCAL]);
  if (!LOCAL.has(host)) {
    if (host && host !== '0.0.0.0' && host !== '::') set.add(hostName(host));
    set.add(hostname().toLowerCase());
    for (const list of Object.values(networkInterfaces())) for (const n of list || []) set.add(String(n.address).toLowerCase().replace(/%.*$/, ''));
  }
  for (const h of [...extra, ...String(process.env.VS3D_ALLOWED_HOSTS || '').split(',')]) if (String(h).trim()) set.add(hostName(h));
  return set;
}
const hostDenied = (req, allowed, res) => {
  if (allowed.has(hostName(req.headers.host))) return false;
  res.writeHead(421, { 'Content-Type': MIME['.txt'], 'Cache-Control': 'no-store' });
  res.end('Host 不在允許清單（防 DNS rebinding）：用 127.0.0.1 或 localhost 開啟；區網的別名請用 vs3d ui --allow-host <名稱> 加入');
  return true;
};

// 預覽的代理：把請求原封不動轉給只聽本機的 serve.mjs；有帳號時先看登入的 cookie（cookie 不分 port，所以主畫面登入後這裡也認得）
function previewProxy(target, { tls, auth, allowed }) {
  const handler = (req, res) => {
    if (hostDenied(req, allowed, res)) return;
    if (auth.enabled() && !auth.fromRequest(req)) { res.writeHead(401, { 'Content-Type': MIME['.html'] }); res.end('<meta charset="utf-8"><p>請先登入 3D工作室。</p>'); return; }
    // 剛啟動時 serve.mjs 可能還沒開始聽：GET／HEAD 連不上就每 250 ms 重試，最多約 5 秒
    const retry = req.method === 'GET' || req.method === 'HEAD';
    const send = (n = 0) => {
      const up = httpRequest({ host: '127.0.0.1', port: target, method: req.method, path: req.url, headers: { ...req.headers, host: `127.0.0.1:${target}` } },
        r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      up.on('error', e => {
        if (retry && e.code === 'ECONNREFUSED' && n < 20) return setTimeout(() => send(n + 1), 250);
        if (!res.headersSent) res.writeHead(502); res.end();
      });
      if (retry) up.end(); else req.pipe(up);
    };
    send();
  };
  return tls ? createHttpsServer(tls, handler) : createServer(handler);
}

// repo：本庫根目錄（本庫模式，計畫書 4.10）；給了就同時列出 project-site/ 的各站，專案代號用 @<名稱>
// host：預設只聽本機；要讓區網的其他電腦連就給 0.0.0.0：必須先有帳號，而且要 HTTPS（tls：{ cert, key } 或 { pfx, passphrase }），
//       只在測試時用 insecureHttp 跳過 HTTPS 的要求
// allowedHosts：Host 標頭另外接受的名稱（區網 DNS 的別名等；本機名稱、這台電腦的名稱與網卡位址不用列，見 allowedHostSet）
export async function startUi(ws, { port = 8780, log = console.log, repo = null, partsDb, host = '127.0.0.1', authFile, tls = null, insecureHttp = false, allowedHosts = [] } = {}) {
  const auth = createAuth({ ...(authFile ? { file: authFile } : {}), secure: !!tls });
  const allowed = allowedHostSet(host, allowedHosts);
  if (!LOCAL.has(host) && !auth.enabled()) throw new Error('要開放給其他電腦連線，先建立管理者帳號：node studio/vs3d.mjs users add <帳號> --level admin --password <密碼>');
  if (!LOCAL.has(host) && !tls && !insecureHttp) throw new Error('開放給其他電腦連線時要用 HTTPS：加 --pfx <憑證.pfx>（密碼放環境變數 VS3D_PFX_PASS）或 --cert <憑證.pem> --key <私鑰.pem>；只在測試時用 --insecure-http 跳過');
  if (!paths(ws).repo) initWorkspace(ws, { log, refreshCore: true });      // 部署版的工作區：core 比 app 舊就自動換新、規則檔重寫（開發機的工作區就是本庫，不動）
  const P = paths(ws), ffmpeg = findFfmpeg(), dist = join(STUDIO, 'ui', 'dist');
  const clients = new Set();
  const broadcast = (event, data) => { const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); };
  // 同時執行的代理數（系統設定 queue.parallel，內部產品化 A5）：啟動時讀一次，管理者改系統設定時再讀（見 'system' 的 API）
  let parallelN = systemDefaults()['queue.parallel'];
  const runner = createRunner(ws, {
    parallel: () => parallelN,
    env: partsDb ? { VS3D_DB: partsDb } : {},      // 佇列的子程序（提案確認後的 BOM 匯入、元件補全）和介面用同一個資料庫
    onLine: (id, line) => broadcast('line', { id, line }),
    onExit: (id, status) => {
      broadcast('exit', { id, status });
      // 元件補全的子程序結束了，工作卻還在排隊中或查詢中（被停止、當掉）：改成失敗
      if (id.startsWith('enrich:')) store().then(st => st?.enrich.failStale(id.slice(7), status === 'done' ? '執行結束但沒有結果' : '執行中斷')).catch(() => {});
    },
    onQueue: () => broadcast('queue', { running: runner.running, queue: runner.queue, parallel: runner.parallel }),
  });
  const renders = createRenderQueue();      // 光線追蹤影像，一次一件（和代理佇列分開）
  // 這個專案在不在佇列裡（執行中或排隊中）
  const busyWith = id => runner.isRunning(id) || runner.queue.some(q => q.id === id);
  // 介面寫入工作區的專案（回答、改組成）：前後各換一次活動記號，同時在跑的其他專案這輪結束時就不會把它當成越界還原（lib/isolation.mjs）
  const touching = (id, fn) => { const l = loc(id); if (!l.repo) touchProject(l.root, l.name); try { return fn(); } finally { if (!l.repo) touchProject(l.root, l.name); } };
  const reloadParallel = async () => { try { parallelN = (await parts()).system()['queue.parallel']; } catch { /* 資料庫開不了就用預設 */ } runner.refresh(); };

  // 3D 預覽：工作區 core 的 serve.mjs（工作區模式會從 projects/ 找專案）
  // serve.mjs 只聽本機（previewInner），對外的是代理（previewPort）
  const previewInner = await freePort();
  const preview = spawn(process.execPath, [join(P.core, 'tools', 'serve.mjs'), '--port', String(previewInner), '--host', '127.0.0.1', '--no-open'], { cwd: ws, windowsHide: true, stdio: 'ignore' });
  const previewServer = previewProxy(previewInner, { tls, auth, allowed }), previewPort = await freePort();
  await listen(previewServer, previewPort, host);

  // 本庫的站另開一個預覽伺服器（本庫 core 的 serve.mjs 從 project-site/ 找專案）
  const repoInner = repo ? await freePort() : 0;
  const repoPreview = repo ? spawn(process.execPath, [join(repo, 'core', 'tools', 'serve.mjs'), '--port', String(repoInner), '--host', '127.0.0.1', '--no-open'], { cwd: repo, windowsHide: true, stdio: 'ignore' }) : null;
  const repoServer = repo ? previewProxy(repoInner, { tls, auth, allowed }) : null, repoPort = repo ? await freePort() : 0;
  if (repoServer) await listen(repoServer, repoPort, host);
  const loc = raw => raw.startsWith('@') ? { root: repo, name: raw.slice(1), repo: true } : { root: ws, name: raw, repo: false };
  const Jof = raw => { const l = loc(raw); return projectPaths(l.root, l.name); };
  const start = (cmd, raw, args = [], by = '') => { const l = loc(raw); return runner.start(cmd, raw, args, { name: l.name, root: l.root, by }); };
  const repoIds = () => repo && existsSync(join(repo, 'project-site')) ? readdirSync(join(repo, 'project-site')).filter(n => existsSync(join(repo, 'project-site', n, 'project.json'))).map(n => '@' + n) : [];
  // 開發機（工作區就是本庫，P.repo）：專案只有本庫的站，名稱一律帶 @；部署版：工作區的專案＋本庫的站（有的話）
  const projectIds = () => P.repo ? repoIds() : [...(existsSync(P.projects) ? readdirSync(P.projects).filter(n => existsSync(join(P.projects, n, 'studio.json'))) : []), ...repoIds()];
  // 本庫的站：別的工具改過、還沒提交的檔案（清單一次算完；vs3d 執行中的站不算，那是代理正在改）
  const repoDirty = () => { try { return repo ? stationChanges(repo) : {}; } catch { return {}; } };
  const summary = (id, dirtyMap) => {
    const J = Jof(id), s = loadState(J), pj = readJson(join(J.dir, 'project.json'), {}), pending = loadQuestions(J).list.filter(q => !q.answered);
    let updated = 0; try { updated = statSync(J.state).mtimeMs; } catch { updated = statSync(J.dir).mtimeMs; }
    return { id, name: loc(id).name, repo: loc(id).repo, vs3d: loc(id).repo && existsSync(J.studioJson), coreRequests: coreRequestCount(J), branch: s.branch || null, flowActive: !!s.flowActive, title: pj.title || id, summary: pj.summary || '', stage: s.stage, segment: s.segment || 1, round: s.round, pending: pending.length, lastCheck: s.lastCheck && { ok: s.lastCheck.ok, quick: s.lastCheck.quick },
      render: s.render?.result || null, reviews: s.reviews || 0, updated, components: componentsOf(readJson(J.studioJson, {})), running: runner.isRunning(id),
      queued: (i => i < 0 ? 0 : i + 1)(runner.queue.findIndex(q => q.id === id)),      // 排隊中的第幾位（0 是沒在排隊）
      dirty: loc(id).repo && !runner.isRunning(id) ? ((dirtyMap || repoDirty())[loc(id).name] || []) : [] };
  };
  // 匯出的成品：TEMP/exports/ 底下的壓縮檔、HTML、影片（影片在子資料夾）
  const listExports = J => {
    const root = join(J.temp, 'exports'), out = [];
    const walk = (d, depth) => { if (!existsSync(d)) return; for (const n of readdirSync(d)) { if (n.startsWith('.')) continue; const f = join(d, n), st = statSync(f);
      if (st.isDirectory()) { if (depth < 1) walk(f, depth + 1); } else if (/\.(zip|html|mp4)$/i.test(n)) out.push({ path: rel(f), size: st.size, at: st.mtimeMs }); } };
    const rel = f => f.slice(J.dir.length + 1).split(/[\\/]/).join('/');
    walk(root, 0);
    return out.sort((x, y) => y.at - x.at);
  };
  const detail = id => {
    const J = Jof(id), s = loadState(J), qs = loadQuestions(J);
    // 執行中可能讀到寫一半的最後一行：略過壞行，不要讓整個專案頁回 500（dashboard.readRounds 也是這樣）
    const rounds = existsSync(J.rounds) ? readFileSync(J.rounds, 'utf8').trim().split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }) : [];
    const shotDir = s.shots && join(s.shots, loc(id).name), shots = shotDir && existsSync(shotDir) ? readdirSync(shotDir).filter(f => f.endsWith('.png') && !f.endsWith('.diff.png')).sort() : [];
    const rel = f => f.slice(J.dir.length + 1).replace(/\\/g, '/');
    // 可以取消的流程：本庫的站不是「完成」，或工作區的專案在完成第一段之後開始的流程（重新審查、補強、修改指令、第二段）
    const cancellable = s.stage !== 'done' || !!s.flowActive ? (loc(id).repo || !!s.flow || (s.segment || 1) === 2) : false;
    return {
      ...summary(id), cancellable, machine: hasMachine(J), state: s, rounds, questions: qs.list, invalid: qs.invalid,
      proposal: readText(join(J.plan, 'proposal.md')), segment2: readText(join(J.plan, 'segment2.md')),
      // 2D 規劃圖（lib/layout2d.mjs）：app 畫的俯視配置圖與代理畫的示意圖，介面用 <img> 顯示
      layout2d: existsSync(join(J.plan, LAYOUT_SVG)) ? { file: `.studio/plan/${LAYOUT_SVG}`, warnings: s.layout2d?.warnings || [] } : null,
      sketches: listSketches(J).ok.map(x => ({ ...x, file: `.studio/plan/${x.file}` })), agents: readText(J.agents), studio: readJson(J.studioJson, {}),
      // Office 抽取資料夾列出它的 text.md（資料夾本身不能開）
      docs: existsSync(J.docs) ? readdirSync(J.docs).map(f => f.endsWith('.extract') && existsSync(join(J.docs, f, 'text.md')) ? `${f}/text.md` : f) : [], shots: shots.map(f => rel(join(shotDir, f))),
      compare: existsSync(join(J.temp, 'render-compare', 'index.html')) ? 'TEMP/render-compare/index.html' : null,
      exports: listExports(J), outputs: listOutputs(J.dir), log: runner.history(id), previewUrl: `http://127.0.0.1:${loc(id).repo ? repoPort : previewPort}/${encodeURIComponent(loc(id).name)}/`,
    };
  };
  // 元件資料庫：第一次用到才載入（node:sqlite 需要 Node.js 22.13 以上，舊版本其他功能照常）
  //   同時有好幾個第一次呼叫（啟動時讀同時執行數、回收桶清理）時共用同一個 promise：分開 await 會建出兩個、其中一個關不掉
  //   伺服器關閉後就不再開（啟動時的背景工作晚一步才跑到時，不能在關閉後把資料庫開著）
  let partsApi = null, partsLoading = null, closed = false;
  const parts = async () => {
    if (closed) throw new Error('伺服器已關閉');
    return partsApi || (partsLoading ||= import('./parts-api.mjs').then(m => { if (closed) throw new Error('伺服器已關閉'); return (partsApi = m.createPartsApi(partsDb)); }).finally(() => { partsLoading = null; }));
  };
  // 專案成員（依專案分權限）：存在元件資料庫；資料庫開不了（Node 太舊）時當成沒有成員，所有一般帳號都能動
  const store = async () => { try { return (await parts()).store(); } catch { return null; } };
  const membersOf = async id => (await store())?.members(id) || [];
  // core 共用模型（元件庫的 3D 顯示）：本庫模式用本庫的 core，否則用工作區的；縮圖過期就在背景重拍，一次只跑一批
  const modelCore = repo ? join(repo, 'core') : P.core, catalogUrl = `http://127.0.0.1:${repo ? repoInner : previewInner}/core/catalog/`;      // 拍縮圖直接連本機的 serve.mjs
  let thumbJob = null, thumbError = '';
  const models = () => {
    const list = withThumbs(coreModels(modelCore)), stale = list.filter(m => m.stale);
    if (stale.length && !thumbJob) thumbJob = renderThumbs(modelCore, catalogUrl, stale).then(() => { thumbError = ''; }, e => { thumbError = String(e.message || e).split('\n')[0]; }).finally(() => { setTimeout(() => { thumbJob = null; }, thumbError ? 60000 : 0); });
    return { models: list, rendering: !!thumbJob, error: thumbError, catalogPort: repo ? repoPort : previewPort };
  };
  // 儀表板首頁：本庫的站用 core check 寫在 TEMP/ 的結果，工作區的專案用 vs3d 自己記的最近一次檢查
  const dashboard = async () => {
    const dirty = repoDirty(), list = projectIds().map(id => summary(id, dirty)).sort((x, y) => y.updated - x.updated);
    const repoChecks = repo ? checkStats(['check-quick.json', 'check-full.json'].map(f => { try { return readJson(join(repo, 'TEMP', f), null); } catch { return null; } }).filter(Boolean)) : {};
    const stations = list.map(p => {
      const s = loadState(Jof(p.id)), lc = s.lastCheck;
      const check = p.repo ? repoChecks[p.name] || null : lc ? { at: null, passed: Math.max(0, (lc.rows || 0) - lc.failures.length), failed: lc.failures.length, failures: lc.failures.map(f => ({ check: f.check, note: f.note || '' })) } : null;
      return { id: p.id, title: p.title, repo: p.repo, segment: p.segment, check, reviews: s.reviews || 0, must: s.reviewData ? s.reviewData.must.length : null, suggest: s.reviewData ? s.reviewData.suggest.length : null, render: s.render?.result || null };
    });
    let partsInfo;
    try { partsInfo = (await parts()).overview(); } catch (e) { partsInfo = { error: e.code === 'ERR_UNKNOWN_BUILTIN_MODULE' ? '元件資料庫需要 Node.js 22.13 以上' : String(e.message || e) }; }
    // 評估案（評估平台 Q6）：各專案最新的可行性結論
    let assessments = []; try { const ids = new Set(list.map(p => p.id)); assessments = ((await store())?.assess.verdicts() || []).filter(v => ids.has(v.project)); } catch { /* 資料庫開不了就不顯示 */ }
    return { projects: list, running: runner.running, queue: runner.queue, parallel: runner.parallel, agents: agentStats(list.map(p => ({ id: p.id, title: p.title, rounds: readRounds(Jof(p.id).rounds) })), { rates: await (async () => { try { return (await parts()).system()['budget.rates'] || {}; } catch { return {}; } })() }), stations, parts: partsInfo, assessments };
  };
  // 問題都回答完就排入續跑（已經在佇列裡就不重複排）
  const resumeIfReady = (id, by) => { const J = Jof(id); if (!busyWith(id) && !loadQuestions(J).list.some(q => !q.answered)) start('resume', id, [], by); };

  // 外部代理介面（MCP，lib/mcp.mjs）：工具呼叫用同一個 handler 在行程內執行，帶原請求的 Host 與 Authorization
  const mcp = createMcp({ version: readJson(join(STUDIO, '..', 'version.json'), null)?.version || 'dev' });
  const links = new Map();      // 下載連結：代碼 → { headers, path, until }（10 分鐘、用一次）
  const LINK_MS = 10 * 60e3;
  // 工程試算：另開 node 跑 core/tools/eng.mjs（本庫模式用本庫的 core），最多 60 秒
  const engCore = repo ? join(repo, 'core') : P.core;
  const eng = (tool, input) => new Promise((ok, no) => {
    const child = spawn(process.execPath, [join(engCore, 'tools', 'eng.mjs'), tool, ...(tool === 'robots' ? [] : ['-'])], { windowsHide: true });
    let out = '', err = ''; const timer = setTimeout(() => { child.kill(); no(new Error('工程試算超過 60 秒')); }, 60e3);
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8');      // 中文字可能剛好被切在兩塊資料中間
    child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { err += c; });
    child.on('error', e => { clearTimeout(timer); no(e); });
    child.on('close', () => { clearTimeout(timer); try { ok(JSON.parse(out)); } catch { no(new Error((err || out).trim().split('\n').slice(-2).join(' ') || '工程試算沒有結果')); } });
    child.stdin.end(tool === 'robots' ? '' : JSON.stringify(input));
  });

  const handler = async (req, res) => {
    if (hostDenied(req, allowed, res)) return;
    // 壞掉的 %xx 不能讓 decodeURIComponent 在 try 外面丟例外（async 處理函式沒接住的 rejection 會讓行程結束）：換成 NUL，之後一律找不到
    const dec = s => { try { return decodeURIComponent(s); } catch { return '\0'; } };
    const url = new URL(req.url, 'http://x'), seg = url.pathname.split('/').filter(Boolean).map(dec);
    const user = auth.fromRequest(req);
    const json = (code, v, headers = {}) => {
      // 操作紀錄：登入的人做了會改東西的請求
      if (user && req.method !== 'GET' && seg[0] === 'api' && seg[1] !== 'auth') auth.audit({ user: user.name, ...(user.via ? { via: user.via } : {}), method: req.method, path: url.pathname, status: code });
      res.writeHead(code, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(v));
    };
    // limit：位元組上限；先看 Content-Length，再邊讀邊數，超過就停（回應後關掉連線，不讀完剩下的內容）
    const tooLarge = () => { res.setHeader('Connection', 'close'); res.on('finish', () => req.destroy()); return Object.assign(new Error('too large'), { code: 'TOO_LARGE' }); };
    const body = async (limit = Infinity) => {
      if (Number(req.headers['content-length']) > limit) throw tooLarge();
      const chunks = []; let n = 0;
      for await (const c of req) { n += c.length; if (n > limit) throw tooLarge(); chunks.push(c); }
      return Buffer.concat(chunks);
    };
    const jbody = async () => { const b = await body(); return b.length ? JSON.parse(b.toString('utf8')) : {}; };
    // 送檔：先確認是一般檔案（不存在或是資料夾回 404），串流一律掛 error（讀檔失敗沒接住的話整個伺服器行程會結束）
    const sendFile = (file, headers) => {
      let st = null; try { st = statSync(file); } catch { /* 不存在 */ }
      if (!st?.isFile()) { res.writeHead(404, { 'Content-Type': MIME['.txt'] }); res.end('404'); return; }
      const s = createReadStream(file);
      s.on('error', () => { if (!res.headersSent) { res.writeHead(500, { 'Content-Type': MIME['.txt'] }); res.end('讀檔失敗'); } else res.destroy(); });
      s.once('open', () => { res.writeHead(200, headers); s.pipe(res); });
    };
    try {
      // 會改東西的請求如果是別的網站送來的（Origin 不是自己）就拒絕
      if (req.method !== 'GET' && req.headers.origin) { let o = ''; try { o = new URL(req.headers.origin).host; } catch { /* 不是網址 */ } if (o !== req.headers.host) return json(403, { error: '請求來源不符' }); }
      if (seg[0] === 'api' && seg[1] === 'auth') {
        const act = seg[2], post = req.method === 'POST', set = token => ({ 'Set-Cookie': auth.cookie(token) });
        try {
          if (act === 'me') return json(200, { required: auth.enabled(), user, roles: ROLE_LABEL });
          if (act === 'login' && post) { const v = await jbody(), r = auth.login(v.name, v.password, { ip: req.socket.remoteAddress }); auth.audit({ user: r.user.name, action: '登入' }); return json(200, { user: r.user }, set(r.token)); }
          if (act === 'logout' && post) return json(200, { ok: true }, set(''));
          if (act === 'setup' && post) {      // 建立第一個管理者：只有還沒有任何帳號時可以
            if (auth.enabled()) return json(400, { error: '已經有帳號了，請登入' });
            // 讀完內容後由 auth.setup 再檢查一次並建立（同步、不會被別的請求插隊）；上面的檢查只是提早拒絕
            const v = await jbody(); auth.setup(v); const r = auth.login(v.name, v.password);
            auth.audit({ user: r.user.name, action: '建立第一個管理者' }); return json(200, { user: r.user }, set(r.token));
          }
          // 個人 API 權杖（外部代理用）：只管自己的；建立與撤銷要用介面登入（權杖不能再生權杖）
          if (act === 'tokens') {
            if (!auth.enabled()) return json(400, { error: '還沒有帳號（單機模式）：本機的 MCP 不需要權杖' });
            if (!user) return json(401, { error: '請先登入' });
            if (req.method === 'GET') return json(200, { tokens: auth.tokens(user.name) });
            if (user.via === 'token') return json(403, { error: '權杖不能建立或撤銷權杖，請在介面登入後操作' });
            if (post && !seg[3]) { const v = await jbody(), t = auth.createToken(user.name, { label: v.label, days: v.days ?? undefined }); auth.audit({ user: user.name, action: `建立 API 權杖「${t.label}」` }); return json(200, t); }
            if (req.method === 'DELETE' && seg[3]) { const r = auth.revokeToken(user.name, seg[3]); auth.audit({ user: user.name, action: `撤銷 API 權杖 ${seg[3]}` }); return json(200, r); }
          }
          if (act === 'password' && post) {
            if (!user) return json(401, { error: '請先登入' });
            if (user.via === 'token') return json(403, { error: '權杖不能改密碼' });
            const v = await jbody(); auth.login(user.name, v.current); auth.update(user.name, { password: v.password });
            auth.audit({ user: user.name, action: '改密碼' }); return json(200, { ok: true }, set(auth.login(user.name, v.password).token));
          }
        } catch (e) { if (e instanceof AuthError) return json(e.status === 401 && act === 'password' ? 400 : e.status, { error: act === 'password' && e.status === 401 ? '目前的密碼不對' : e.message }); throw e; }
        return json(404, { error: '未知的 API' });
      }
      // 外部代理介面（MCP）：有帳號之後要帶權杖（Authorization: Bearer）；工具呼叫以同一個帳號在行程內走一般 API
      if (seg[0] === 'mcp' && seg.length === 1) {
        if (auth.enabled() && !user) return json(401, { error: '要帶個人 API 權杖：Authorization: Bearer <權杖>（在介面「帳號」頁建立）' }, { 'WWW-Authenticate': 'Bearer realm="vs3d"' });
        const headers = { host: req.headers.host, ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) };
        const call = async (method, path, b) => { const r = fakeRes(); await handler(fakeReq({ method, path, headers, body: b }), r); return r.result; };
        const link = path => {
          const now = Date.now(); for (const [k, v] of links) if (v.until < now) links.delete(k);
          const key = randomBytes(18).toString('base64url'); links.set(key, { headers, path, until: now + LINK_MS });
          return `${tls ? 'https' : 'http'}://${req.headers.host}/dl/${key}`;
        };
        return mcp.handle(req, res, { user, call, link, eng });
      }
      // MCP 給的下載連結：代碼本身就是憑證（用一次就作廢）；以建立連結的帳號重新走一次 API（權限、專案成員、操作紀錄照常）
      if (seg[0] === 'dl' && seg[1] && req.method === 'GET') {
        const l = links.get(seg[1]); links.delete(seg[1]);
        if (!l || l.until < Date.now()) { res.writeHead(404, { 'Content-Type': MIME['.txt'], 'Cache-Control': 'no-store' }); res.end('下載連結不存在、已經用過或過期了（10 分鐘內、只能用一次），請重新取得'); return; }
        return handler(fakeReq({ path: l.path, headers: l.headers }), res);
      }
      // 有帳號之後：API 與專案檔案都要登入；再看角色能不能做這個請求
      if (auth.enabled() && !user && (seg[0] === 'api' || seg[0] === 'files')) return json(401, { error: '請先登入' });
      if (user && seg[0] === 'api') { const why = denied(user.role, req.method, seg.slice(1)); if (why) return json(403, { error: why }); }
      // 權杖（外部代理）不能碰帳號、API 金鑰、備份與回收桶：外流時的影響限縮在專案與元件
      if (user?.via === 'token' && seg[0] === 'api' && ['users', 'secrets', 'backups', 'trash'].includes(seg[1])) return json(403, { error: '權杖不能管理帳號、API 金鑰、備份與回收桶，請在介面登入後操作' });
      if (seg[0] === 'api') {
        const [, a, id, b] = seg;
        if (a === 'users') {
          try {
            if (!id && req.method === 'GET') return json(200, { users: auth.list(), roles: ROLE_LABEL, audit: auth.recent(100), enabled: auth.enabled(), me: user?.name || null });
            if (!id && req.method === 'POST') return json(200, auth.create(await jbody()));
            if (id && req.method === 'PUT') return json(200, auth.update(id, await jbody()));
            if (id && req.method === 'DELETE') { if (user && id.toLowerCase() === user.name.toLowerCase()) return json(400, { error: '不能刪除自己的帳號' }); return json(200, auth.remove(id)); }
          } catch (e) { if (e instanceof AuthError) return json(e.status, { error: e.message }); throw e; }
          return json(404, { error: '未知的 API' });
        }
        if (a === 'models') {
          if (!id) return json(200, models());
          const f = thumbFile(id.replace(/[^\w-]/g, ''));
          if (b === 'thumb' && existsSync(f)) return sendFile(f, { 'Content-Type': MIME['.png'], 'Cache-Control': 'no-store' });
          return json(404, { error: '沒有這張渲染圖' });
        }
        if (a === 'events') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write(`event: hello\ndata: ${JSON.stringify({ running: runner.running, queue: runner.queue, parallel: runner.parallel })}\n\n`);
          clients.add(res); req.on('close', () => clients.delete(res)); return;
        }
        // options：介面的下拉選單（各 CLI 可選的模型與推理強度），不必呼叫 CLI
        if (a === 'info') return json(200, { options: Object.fromEntries(Object.values(ADAPTERS).filter(x => x.name !== 'fake').map(x => [x.name, { label: x.label, models: x.listModels(), efforts: x.efforts || [] }])), ws, repo, devRepo: P.repo, running: runner.running, queue: runner.queue, parallel: runner.parallel, ffmpeg: !!ffmpeg, previewPort, roles: ROLES });
        // 兩種 CLI：有沒有安裝＋目前的認證方式能不能用（訂閱帳號的登入，或 API 金鑰有沒有設定）
        if (a === 'doctor') {
          let system = {}; try { system = (await parts()).system(); } catch { /* 資料庫開不了就用預設 */ }
          return json(200, await Promise.all(Object.values(ADAPTERS).filter(x => x.name !== 'fake').map(async x => {
            const d = x.detect(), s = d.installed ? await authStatus(x.name, system) : { mode: authMode(x.name, system), loggedIn: false, detail: d.detail };
            return { name: x.name, label: x.label, models: x.listModels(), ...d, ...s, modeLabel: AUTH_MODES[s.mode] };
          })));
        }
        // 代理可以用的 skills（lib/skills.mjs）：GET 列出這台主機上找得到的 skill；選哪些存在系統設定 skills.list
        if (a === 'skills' && req.method === 'GET') { const { availableSkills } = await import('./skills.mjs'); return json(200, { available: Object.keys(availableSkills()).sort() }); }
        // 常見錯誤清單（lib/lessons.mjs）：GET 列出；PUT /api/lessons/<id> { text, disabled }；DELETE /api/lessons/<id>（唯讀帳號由 denied() 擋）
        if (a === 'lessons') {
          const L = await import('./lessons.mjs');
          try {
            if (id && req.method === 'PUT') return json(200, { item: L.updateLesson(id, await jbody()) });
            if (id && req.method === 'DELETE') { L.deleteLesson(id); return json(200, { deleted: id }); }
          } catch (e) { return json(400, { error: e.message }); }
          return json(200, { items: L.listLessons() });
        }
        // 回收桶（刪除的專案；只有管理者）：GET 列出；DELETE /api/trash/<項目> 永久刪除一個；POST /api/trash/purge { days } 刪掉超過幾天的
        if (a === 'trash') {
          try {
            if (id && req.method === 'DELETE') return json(200, { purged: purgeTrash(ws, { name: id }) });
            if (id === 'purge' && req.method === 'POST') { const d = Number((await jbody()).days); if (!(d >= 0)) return json(400, { error: '天數要是 0 以上的數字' }); return json(200, { purged: purgeTrash(ws, { olderThanDays: d }) }); }
          } catch (e) { return json(400, { error: e.message }); }
          return json(200, { items: listTrash(ws) });
        }
        // 資料備份（內部產品化 A3，只有管理者）：GET 列出備份資料夾裡的備份；POST 立即備份一次（用系統設定的資料夾與保留份數）
        if (a === 'backups') {
          const { backupData, listBackups } = await import('./backup.mjs'), { defaultPartsDb } = await import('./partsdb.mjs'), sys = (await parts()).system(), dir = sys['backup.dir'];
          if (req.method === 'POST') {
            if (!dir) return json(400, { error: '先在系統設定填「備份資料夾」' });
            try { backupData({ dataDir: dirname(partsDb || defaultPartsDb()), out: dir, keep: sys['backup.keep'], workspace: sys['backup.workspace'] && !P.repo ? ws : null, log }); } catch (e) { return json(500, { error: e.message }); }
          }
          return json(200, { dir, items: dir ? listBackups(dir).map(b => ({ name: b.name, at: b.at, parts: b.db?.parts, files: b.db?.files, projects: b.projects ?? null, copied: b.attachments?.copied ?? 0 })) : [] });
        }
        // API 金鑰（只有管理者，權限在 lib/auth.mjs 的 denied）：只回末四碼；PUT { key } 設定、DELETE 刪除
        if (a === 'secrets') {
          try {
            if (id && req.method === 'PUT') setKey(id, (await jbody()).key, user?.name || '');
            if (id && req.method === 'DELETE') setKey(id, null, user?.name || '');
          } catch (e) { return json(400, { error: e.message }); }
          return json(200, { keys: keyInfo(), providers: PROVIDERS, edition: edition(), subscription: subscriptionAllowed() });
        }
        if (a === 'settings') {
          if (req.method === 'PUT') { const v = await jbody(); writeJson(P.settings, { defaultCli: v.defaultCli || 'claude', roles: v.roles || {} }); }
          const ctx = loadRoleContext(P.settings, '', {});
          return json(200, { settings: readJson(P.settings, {}), resolved: Object.fromEntries(Object.keys(ROLES).map(r => [r, resolveRole(r, ctx)])) });
        }
        if (a === 'dashboard') return json(200, await dashboard());
        // 元件補全（lib/enrich.mjs）：建工作後排進代理佇列（vs3d enrich <元件> --job <id>）；結果待審核，逐欄採用
        if (a === 'enrich' || (a === 'parts' && b === 'enrich')) {
          const st = await store(); if (!st) return json(500, { error: '元件資料庫開不了（需要 Node.js 22.13 以上）' });
          const E = st.enrich, m = req.method, by = user?.name || '';
          const queue = job => {
            try { runner.start('enrich', `enrich:${job.code}`, ['--job', String(job.id), ...(partsDb ? ['--db', partsDb] : [])], { name: job.code, root: ws, by }); }
            catch (e) { E.finish(job.id, { error: e.message }); throw Object.assign(new Error(e.message), { status: 400 }); }
            return E.get(job.id);
          };
          try {
            return await st.withActor(by, async () => {
              if (a === 'parts' && m === 'POST') return json(200, queue(E.create(id, { fields: (await jbody()).fields || [], by })));
              if (id === 'batch' && m === 'POST') {
                const { MAX_BATCH } = await import('./enrich.mjs'), v = await jbody(), list = [...new Set(v.parts || [])];
                if (!list.length || list.length > MAX_BATCH) return json(400, { error: `一次可以補 1～${MAX_BATCH} 個元件` });
                const jobs = [], errors = [];
                for (const p of list) { try { jobs.push(queue(E.create(p, { fields: v.fields || [], by }))); } catch (e) { errors.push(`${p}：${e.message}`); } }
                return json(200, { jobs, errors });
              }
              if (!id && m === 'GET') return json(200, { jobs: E.list({ status: url.searchParams.get('status') || '', part: url.searchParams.get('part') || '' }) });
              if (id && !b && m === 'GET') return json(200, { ...E.get(id), sources: E.sources(E.get(id).part_id) });
              if (id && b === 'accept' && m === 'POST') { const v = await jbody(); return json(200, await E.accept(id, { keys: v.keys || [], price: !!v.price, files: v.files || [], by })); }
              if (id && !b && m === 'DELETE') {
                const j = E.get(id), q = runner.queue.find(x => x.id === `enrich:${j.code}`);
                if (j.status === 'queued' && q) runner.cancel(q.qid);
                return json(200, E.dismiss(id, by));
              }
              return json(404, { error: '未知的 API' });
            });
          } catch (e) { if (e.status) return json(e.status, { error: e.message }); throw e; }
        }
        // 光學計算（core/optics；引用的元件用元件庫的規格欄位補參數）：POST /api/optics/eval { setup }；唯讀帳號也可以算
        if (a === 'optics' && id === 'eval' && req.method === 'POST') {
          const st = await store(); if (!st) return json(500, { error: '元件資料庫開不了（需要 Node.js 22.13 以上）' });
          try { return json(200, st.aoi.evaluate((await jbody()).setup || {})); } catch (e) { if (e.status) return json(e.status, { error: e.message }); throw e; }
        }
        // 光線追蹤影像（lib/optics-render.mjs，開發書 W20）：POST /api/optics/render { setup, material?, defect?, size?, spp?, seed?, name? } 排入；
        // GET …/render 看佇列、…/render/:id 看狀態與量測值、…/render/:id/image.png 取影像；DELETE …/render/:id 取消。只看得到自己排的（管理者全部）
        if (a === 'optics' && id === 'render') {
          const by = user?.name || '', mine = j => j && (!user || user.role === 'admin' || j.by === by) ? j : null;
          if (!b && req.method === 'POST') {
            const st = await store(), v = await jbody();
            try { return json(200, renders.start({ ...v, setup: st ? st.aoi.evaluate(v?.setup || {}).setup : v?.setup }, { by, name: v?.name || '' })); } catch (e) { if (e.status) return json(e.status, { error: e.message }); throw e; }
          }
          if (!b && req.method === 'GET') { const l = renders.list(), only = j => mine(j) || (j && { status: j.status, position: j.position }); return json(200, { running: only(l.running), queue: l.queue.map(only) }); }
          const j = mine(renders.get(b)); if (!j) return json(404, { error: '找不到這個算圖工作（介面重新啟動後會清掉，重新算一次即可）' });
          if (req.method === 'DELETE') return json(200, renders.cancel(b));
          if (req.method !== 'GET') return json(405, { error: '不支援的方法' });
          if (!seg[4]) return json(200, j);
          const f = renders.file(b, seg[4]); if (!f) return json(404, { error: '找不到影像' });
          return sendFile(f, { 'Content-Type': MIME['.png'], 'Cache-Control': 'private, max-age=3600' });
        }
        if (a === 'stop' && req.method === 'POST') {
          // 同時可能有好幾筆在跑：帶 { id } 停那一筆；沒帶而且只有一筆在跑時停那一筆
          const v = await jbody().catch(() => ({})), list = runner.running, target = v?.id || (list.length === 1 ? list[0].id : null);
          if (!target) return json(400, { error: list.length ? '同時有好幾筆在執行，請指定要停止的專案' : '目前沒有在執行' });
          if (!runner.isRunning(target)) return json(404, { error: `${target} 沒有在執行` });
          if (!canEditProject(user, await membersOf(target))) return json(403, { error: '你不是執行中專案的成員，不能停止它' });
          return json(200, { stopped: runner.stop(target) });
        }
        // 代理佇列：GET 看執行中與排隊中的；DELETE /api/queue/:qid 取消排隊中的一筆（要是那個專案的成員）
        if (a === 'queue') {
          if (id && req.method === 'DELETE') {
            const item = runner.queued(id);
            if (!item) return json(404, { error: '找不到這筆排隊（可能已經開始執行）' });
            if (!canEditProject(user, await membersOf(item.id))) return json(403, { error: '你不是這個專案的成員，不能取消它的排隊' });
            const cancelled = runner.cancel(id);
            // 元件補全的工作：取消排隊不會有子程序結束（onExit），工作要在這裡改成失敗，不然永遠顯示「排隊中」
            if (cancelled && String(cancelled.id).startsWith('enrich:')) { const st = await store(); st?.enrich.failStale(cancelled.id.slice(7), '已取消排隊'); }
            return json(200, { cancelled });
          }
          return json(200, { running: runner.running, queue: runner.queue, parallel: runner.parallel });
        }
        if (a === 'uploads' && req.method === 'POST') {
          const token = (url.searchParams.get('token') || '').replace(/[^\w-]/g, '') || randomUUID(), name = basename(url.searchParams.get('name') || 'file');
          // 大小上限：系統設定的附件上限（CAD 檔用 CAD 的上限，其他用一般附件與 CAD 兩者較大的；影片、Office 檔不在元件附件的類型裡）
          let system = systemDefaults(); try { system = (await parts()).system(); } catch { /* 資料庫開不了就用預設 */ }
          const mb = CAD.test(name) ? system['attachment.cadMaxMB'] : Math.max(system['attachment.maxMB'], system['attachment.cadMaxMB']);
          let data; try { data = await body(mb * 1048576); } catch (e) { if (e.code === 'TOO_LARGE') return json(413, { error: `檔案超過上限 ${mb} MB（系統設定的附件上限）` }); throw e; }
          const dir = join(P.app, 'uploads', token); mkdirSync(dir, { recursive: true });
          const file = join(dir, name); writeFileSync(file, data);
          const files = [name];
          if (VIDEO.test(name) && ffmpeg) {     // 代理看不了影片：每 5 秒擷取一張影格，最多 30 張（非同步，不卡住其他請求；最多 5 分鐘）
            const stem = name.replace(/\.[^.]+$/, '');
            const code = await runAsync(ffmpeg, ['-loglevel', 'error', '-y', '-i', file, '-vf', 'fps=1/5', '-frames:v', '30', '-q:v', '3', join(dir, `${stem}-影格-%02d.jpg`)], 5 * 60e3);
            if (code === 0) files.push(...readdirSync(dir).filter(f => f.startsWith(`${stem}-影格-`)).sort());
          }
          // Office 檔在建立專案時才抽取（createProject）；舊格式先提示
          const notice = OLD_OFFICE.test(name) ? '舊版格式：代理讀不了，請另存成新格式（.pptx／.docx／.xlsx）後重新上傳'
            : OFFICE.test(name) ? '建立專案時會自動抽出文字與圖片' : CAD.test(name) ? '建立專案時會自動抽出尺寸與預覽圖' : '';
          return json(200, { token, files, notice });
        }
        // 匯入交接包：先用 /api/uploads 上傳 zip，再帶 token 呼叫
        if (a === 'import' && req.method === 'POST') {
          const v = await jbody(), dir = join(P.app, 'uploads', String(v.token || '').replace(/[^\w-]/g, ''));
          const zip = existsSync(dir) ? readdirSync(dir).find(f => /\.zip$/i.test(f)) : null;
          if (!zip) return json(400, { error: '請先上傳交接包（.zip）' });
          // 匯入直接在工作區建資料夾：代理執行中做會被每輪的雜湊比對當成越界寫入
          if (P.repo) return json(400, { error: '開發機直接在本庫 project-site/ 建站，沒有工作區可以匯入交接包（交接包只用於部署版）' });
          try {
            const r = await importHandoff(ws, join(dir, zip), { id: (v.name || '').trim() || undefined, log: () => {} });
            (await store())?.claimProject(r.id, user?.name);          // 匯入的人成為擁有者
            return json(200, { id: r.id, stage: r.stage, rounds: r.rounds });
          }
          catch (e) { return json(400, { error: e.message }); }
        }
        if (a === 'projects' && !id) {
          if (req.method === 'POST') {
            const v = await jbody();
            if (!/^[\w][\w .-]*$/.test(v.id || '')) return json(400, { error: '專案名稱請用英數、空白、- 或 _' });
            if (existsSync(projectPaths(ws, v.id).dir)) return json(400, { error: `專案已存在：${v.id}` });
            const newId = P.repo ? '@' + v.id : v.id;      // 開發機：建在本庫 project-site/（本庫模式的 new）
            const dir = v.token ? join(P.app, 'uploads', v.token.replace(/[^\w-]/g, '')) : null;
            const files = dir && existsSync(dir) ? readdirSync(dir).filter(f => !VIDEO.test(f)).map(f => join(dir, f)) : [];
            const promptFile = join(P.app, 'uploads', `${randomUUID()}.txt`); mkdirSync(join(P.app, 'uploads'), { recursive: true });
            writeFileSync(promptFile, v.prompt || '');
            const args = ['--title', v.title || v.id, '--prompt-file', promptFile, ...(files.length ? ['--files', ...files] : [])];
            if (v.clientNames) args.push('--private', v.clientNames);
            if (v.cli) args.push('--cli', v.cli);
            if (v.model) args.push('--model', v.model);
            if (v.effort) args.push('--effort', v.effort);
            if (v.autoApprove) args.push('--auto-approve');
            if (v.pick) args.push('--pick');
            if (v.components?.length) args.push('--components', v.components.join(','));
            let q; try { q = start('new', newId, args, user?.name || ''); } catch (e) { return json(400, { error: e.message }); }
            (await store())?.claimProject(newId, user?.name);         // 建立的人成為擁有者
            return json(200, { started: true, id: newId, ...q });
          }
          const members = (await store())?.allMembers() || {};
          const newer = (await store())?.bom.newerByProject() || {};      // BOM 裡有新版元件的行數
          return json(200, { projects: (d => projectIds().map(id => ({ ...summary(id, d), canEdit: canEditProject(user, members[id]), bomNewer: newer[id] || 0 })))(repoDirty()).sort((x, y) => y.updated - x.updated), running: runner.running, queue: runner.queue, parallel: runner.parallel });
        }
        if (a === 'projects' && id) {
          if (!projectIds().includes(id)) return json(404, { error: `找不到專案：${id}` });
          const members = await membersOf(id);
          if (!b && req.method === 'GET') return json(200, { ...detail(id), members, canEdit: canEditProject(user, members), canManage: canManageProject(user, members) });
          // 專案成員：看誰是成員、可以加哪些帳號；改成員要擁有者或管理者
          if (b === 'members') {
            if (req.method === 'PUT') {
              if (!canManageProject(user, members)) return json(403, { error: '只有專案的擁有者或管理者可以改成員' });
              const v = await jbody(), known = new Set(auth.names().map(u => u.name.toLowerCase()));
              const unknown = (v.members || []).filter(m => !known.has(String(m.user || '').toLowerCase()));
              if (unknown.length) return json(400, { error: `沒有這個帳號：${unknown.map(m => m.user).join('、')}` });
              try { return json(200, { members: (await store()).setMembers(id, v.members, user?.name) }); } catch (e) { return json(400, { error: e.message }); }
            }
            return json(200, { members, users: auth.names(), roles: MEMBER_LABEL, canManage: canManageProject(user, members) });
          }
          // 其他會改東西的請求：要是專案成員（沒有成員的專案所有一般帳號都可以）
          if (req.method !== 'GET' && !canEditProject(user, members)) return json(403, { error: '你不是這個專案的成員，只能看、不能執行或修改' });
          // BOM 與成本表（lib/bom.mjs）：GET /bom；/bom/items[/:行]；/bom/settings；/bom/new-versions；/bom/upgrade；/bom/snapshots[/:id]；/bom/compare/:快照
          if (b === 'bom') {
            const st = await store(); if (!st) return json(500, { error: '元件資料庫開不了（需要 Node.js 22.13 以上）' });
            const B = st.bom, [, , , , c, d] = seg, m = req.method;
            const ok = v => json(200, v), err = e => { if (e.status) return json(e.status, { error: e.message }); throw e; };
            try {
              return await st.withActor(user?.name, async () => {
                if (!c && m === 'GET') return ok(B.get(id) || { bom: null });
                if (c === 'items' && !d && m === 'POST') return ok(B.addItem(id, await jbody()));
                if (c === 'items' && d) {
                  if (B.itemProject(d) !== id) return json(404, { error: '這個專案的 BOM 沒有這一行' });
                  if (m === 'PUT') return ok(B.updateItem(d, await jbody()));
                  if (m === 'DELETE') return ok(B.deleteItem(d));
                }
                if (c === 'settings' && m === 'PUT') return ok(B.updateSettings(id, await jbody()));
                if (c === 'new-versions' && m === 'GET') return ok({ items: B.newVersions(id) });
                if (c === 'upgrade' && m === 'POST') { const v = await jbody(); return ok(B.upgrade(id, Array.isArray(v.ids) ? v.ids : 'all')); }
                if (c === 'snapshots' && !d && m === 'POST') return ok(B.snapshot(id, await jbody()));
                if (c === 'snapshots' && d && m === 'GET') { const s = B.getSnapshot(d); return s.bom.project === id ? ok(s) : json(404, { error: '找不到快照' }); }
                if (c === 'compare' && d && m === 'GET') return ok(B.compare(id, d));
                // xlsx：目前的成本表（/bom/xlsx）或快照（/bom/snapshots/:id/xlsx）
                if (m === 'GET' && (c === 'xlsx' || (c === 'snapshots' && d && seg[6] === 'xlsx'))) {
                  const data = c === 'xlsx' ? B.get(id) : B.getSnapshot(d);
                  if (!data || data.bom.project !== id) return json(404, { error: '找不到成本表' });
                  const { costWorkbook } = await import('./cost-xlsx.mjs'), title = summary(id).title;
                  const buf = costWorkbook(data, { title, subtitle: data.bom.status === 'snapshot' ? `快照「${data.bom.name}」（${data.bom.created_at.slice(0, 10)}）；新台幣、未稅為主；外幣依 ${data.settings.fxDate} 的匯率換算。` : '' });
                  const name = `成本表-${loc(id).name}${data.bom.status === 'snapshot' ? `-${data.bom.name}` : ''}-${new Date().toLocaleDateString('sv')}.xlsx`;
                  res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'no-store' });
                  res.end(buf); return;
                }
                return json(404, { error: '未知的 API' });
              });
            } catch (e) { return err(e); }
          }
          // 評估資料（lib/assess.mjs）：GET /assessment[?kind=&version=]；PUT /assessment { kind, content, data, note }（使用者在介面上改，存一版）；GET /assessment/check
          if (b === 'assessment') {
            const st = await store(); if (!st) return json(500, { error: '元件資料庫開不了（需要 Node.js 22.13 以上）' });
            const A = await import('./assess.mjs'), c = seg[4], q = url.searchParams;
            try {
              if (c === 'check' && req.method === 'GET') return json(200, { checks: A.checkProject(st, id, { components: A.componentsOf(readJson(Jof(id).studioJson, {})) }) });
              if (!c && req.method === 'GET' && q.get('kind') && q.get('version')) return json(200, st.assess.version(id, q.get('kind'), q.get('version')));
              if (!c && req.method === 'GET') return json(200, { components: A.componentsOf(readJson(Jof(id).studioJson, {})), kinds: A.KINDS, verdicts: A.VERDICTS, sections: A.FEAS_SECTIONS.map(x => x[0]),
                proposal: st.assess.latest(id, 'proposal'), feasibility: st.assess.latest(id, 'feasibility'),
                history: { proposal: st.assess.history(id, 'proposal'), feasibility: st.assess.history(id, 'feasibility') }, checks: A.checkProject(st, id, { components: A.componentsOf(readJson(Jof(id).studioJson, {})) }) });
              if (!c && req.method === 'PUT') {
                const v = await jbody(), names = readClientNames(ws), red = s => redactNames(String(s ?? ''), names);
                if (v.kind === 'feasibility') { const r = A.checkFeasibility(v.content, v.data); if (!r.ok) return json(400, { error: `可行性分析的格式不對：${r.errors.join('；')}` }); }
                return json(200, st.assess.save(id, v.kind, { content: red(v.content), data: JSON.parse(red(JSON.stringify(v.data || {}))), source: 'user', note: v.note || '在介面上修改', by: user?.name || '' }));
              }
            } catch (e) { if (e.status) return json(e.status, { error: e.message }); throw e; }
            return json(404, { error: '未知的 API' });
          }
          // 設計資料（lib/machine.mjs）：代理執行中只能看；衝突回 409（重新載入再改）
          if (b === 'machine') {
            const c = seg[4], J = Jof(id), post = req.method === 'POST', opt = { by: user?.name || '', busy: busyWith(id), names: readClientNames(ws) };
            try {
              if (!c && req.method === 'GET') return json(200, getMachine(J, opt));
              if (c === 'patches' && post) { const v = JSON.parse((await body(1024 * 1024)).toString('utf8') || '{}'); return json(200, touching(id, () => patchMachine(J, v, { ...opt, dry: v.dry === true }))); }
              if ((c === 'undo' || c === 'redo') && post) { const v = await jbody(); return json(200, touching(id, () => stepMachine(J, c, { ...opt, base: v.base }))); }
              // 影響與方案比較（lib/scenario.mjs）：成本表開不了時照樣算，成本那幾欄留空
              if (c === 'impact' || c === 'scenarios') {
                const S = await import('./scenario.mjs'), st = await store(), lines = st?.bom.get(id)?.lines ?? null, sid = seg[5], act = seg[6];
                const priceOf = code => { try { const p = st.getPart(code).prices[0]; return p && (p.currency || 'TWD') === 'TWD' ? p.unit_price : null; } catch { return null; } }, ev = { core: engCore, lines, priceOf };
                if (c === 'impact' && req.method === 'GET') return json(200, await S.impact(J, ev));
                if (c === 'scenarios' && !sid && req.method === 'GET') return json(200, await S.compareScenarios(J, ev));
                if (c === 'scenarios' && !sid && post) { const v = await jbody(); return json(200, S.saveScenario(J, { ...opt, name: v.name, note: v.note })); }
                if (c === 'scenarios' && sid && !act && req.method === 'DELETE') { S.deleteScenario(J, sid); return json(200, { ok: true }); }
                if (c === 'scenarios' && sid && act === 'apply' && post) { const v = await jbody(); return json(200, v.dry === true ? S.applyScenario(J, sid, { dry: true }) : touching(id, () => S.applyScenario(J, sid, { ...opt, base: v.base }))); }
              }
              // 一句話改設計（lib/prompt-edit.mjs）：執行走代理佇列，結果是待確認的提案；只有 apply 會改設計資料
              if (c === 'proposal') {
                const act = seg[5], idOk = x => /^[\w.-]{1,80}$/.test(x || '');
                if (!act && req.method === 'GET') return json(200, { proposal: E.getProposal(J) });
                const v = post ? await jbody() : {};
                if (!act && post) {
                  const text = String(v.text || '').trim(); if (!text || text.length > E.MAX_TEXT) return json(400, { error: text ? `最多 ${E.MAX_TEXT} 個字` : '請寫要改什麼' });
                  if (opt.busy) return json(423, { error: '這個專案已經在執行或排隊中' });
                  if (E.hasPending(J)) return json(409, { error: '還有一筆提案沒有處理，先套用或放棄' });
                  return json(200, start('design-edit', id, ['--text', text, ...(idOk(v.sel) ? ['--sel', v.sel] : []), ...(idOk(v.recipe) ? ['--recipe', v.recipe] : []), ...(partsDb ? ['--db', partsDb] : [])], opt.by));
                }
                if (act === 'apply' && post) return json(200, touching(id, () => E.applyProposal(J, v.id, opt)));
                if (act === 'discard' && post) { E.discardProposal(J, v.id); return json(200, { ok: true }); }
              }
              if (c === 'save' && post) { const v = await jbody(); return json(200, touching(id, () => saveVersion(J, { ...opt, note: v.note }))); }
              if (c === 'checks' && post) { const v = await jbody(); if (opt.busy) return json(423, { error: '這個專案已經在執行或排隊中' }); return json(200, start('check', id, v.full ? ['--full'] : [], opt.by)); }
            } catch (e) {
              if (e.code === 'TOO_LARGE') return json(413, { error: '修改紀錄超過上限 1 MB' });
              if (e instanceof SyntaxError) return json(400, { error: '內容不是合法的 JSON' });
              if (e.status) return json(e.status, { error: e.message, code: e.code, details: e.details, conflicts: e.conflicts });
              return json(400, { error: String(e.message || e) });
            }
            return json(404, { error: '未知的 API' });
          }
          // 專案組成：PUT /components { components }；加了 3D 而且還沒開發過時，下一次續跑開始第一段
          if (b === 'components' && req.method === 'PUT') {
            const A = await import('./assess.mjs'), J = Jof(id), sj = readJson(J.studioJson, {}), before = A.componentsOf(sj);
            let next; try { next = A.cleanComponents((await jbody()).components); } catch (e) { return json(400, { error: e.message }); }
            if (loc(id).repo) return json(400, { error: '本庫的站固定是 3D 動畫' });
            touching(id, () => writeJson(J.studioJson, { ...sj, components: next }));
            const s = loadState(J);
            if (next.includes('3d') && !before.includes('3d') && s.stage === 'done' && !s.buildStarted) writeJson(J.state, { ...s, stage: 'build' });
            return json(200, { components: next, resume: next.includes('3d') && !before.includes('3d') && !s.buildStarted });
          }
          // 評估報告：GET /report?format=html|pdf|md（直接下載，不留在主機；不得顯示的名稱換掉；記一筆操作紀錄）
          // 對話式修改的紀錄（B 項）：GET /chat → { items: [{ at, role: user|agent|app, text, images（專案相對路徑，TEMP/snap/…）, ok }] }
          if (b === 'chat' && req.method === 'GET') {
            const f = join(Jof(id).studio, 'chat.jsonl');
            const items = existsSync(f) ? readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
            return json(200, { items: items.slice(-200) });
          }
          if (b === 'report' && req.method === 'GET') {
            const st = await store(); if (!st) return json(500, { error: '元件資料庫開不了（需要 Node.js 22.13 以上）' });
            const R = await import('./report.mjs'), A = await import('./assess.mjs'), fmt = ['html', 'pdf', 'md'].includes(url.searchParams.get('format')) ? url.searchParams.get('format') : 'html';
            const J = Jof(id), s = loadState(J), shotDir = s.shots && join(s.shots, loc(id).name);
            const shots = shotDir && existsSync(shotDir) ? readdirSync(shotDir).filter(f => f.endsWith('.png') && !f.endsWith('.diff.png')).sort().map(f => join(shotDir, f)) : [];
            const d = R.reportData(st, { project: id, title: summary(id).title, components: A.componentsOf(readJson(J.studioJson, {})), shots });
            const names = readClientNames(ws), red = t => redactNames(t, names);
            let body, type;
            try {
              if (fmt === 'md') { body = red(R.reportMarkdown(d)); type = 'text/markdown; charset=utf-8'; }
              else { const html = red(R.reportHtml(d)); body = fmt === 'pdf' ? await R.reportPdf(html) : html; type = fmt === 'pdf' ? 'application/pdf' : 'text/html; charset=utf-8'; }
            } catch (e) { return json(500, { error: `報告產生失敗：${e.message}` }); }
            auth.audit({ user: user?.name || '', action: `匯出評估報告（${fmt}）`, project: id });
            const fname = `評估報告-${loc(id).name}-${new Date().toLocaleDateString('sv')}.${fmt}`;
            res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fname)}`, 'Cache-Control': 'no-store' });
            res.end(body); return;
          }
          // AOI 方案（lib/aoi.mjs）：GET｜POST /aoi；PUT｜DELETE /aoi/:id；POST /aoi/:id/choose（選用，元件加進 BOM）；GET｜POST /aoi/:id/place（放進設計資料）
          if (b === 'aoi') {
            const st = await store(); if (!st) return json(500, { error: '元件資料庫開不了（需要 Node.js 22.13 以上）' });
            const A = st.aoi, [, , , , c, d] = seg, m = req.method, ok = v => json(200, v);
            try {
              return await st.withActor(user?.name, async () => {
                if (!c && m === 'GET') return ok({ setups: A.list(id) });
                if (!c && m === 'POST') return ok(A.save(id, await jbody()));
                if (c && !d && m === 'PUT') return ok(A.save(id, await jbody(), c));
                if (c && !d && m === 'DELETE') return ok(A.delete(id, c));
                if (c && d === 'choose' && m === 'POST') return ok(A.choose(id, c));
                // 選用的方案放進設計資料（lib/optics-place.mjs）：GET 看可以放哪裡、POST { at, base, dry }
                if (c && d === 'place' && (m === 'GET' || m === 'POST')) {
                  const O = await import('./optics-place.mjs'), J = Jof(id); if (m === 'GET') return ok(await O.placeState(J, st, id, c, { core: engCore }));
                  const v = await jbody(), o = { at: v.at, base: v.base, core: engCore, by: user?.name || '', busy: () => busyWith(id), names: readClientNames(ws) };
                  return ok(v.dry === true ? await O.placeSetup(J, st, id, c, { ...o, dry: true }) : await O.placeSetup(J, st, id, c, { ...o, touch: f => touching(id, f) }));
                }
                return json(404, { error: '未知的 API' });
              });
            } catch (e) { if (e.status) return json(e.status, { error: e.message, code: e.code }); throw e; }
          }
          if (!b && req.method === 'DELETE') {
            const v = await jbody(), l = loc(id);
            if (l.repo) return json(400, { error: '本庫的站在版控裡，不能從這裡刪除（要移除請用 git）' });
            if (busyWith(id)) return json(400, { error: '這個專案正在執行或排隊中，先停止或取消排隊再刪除' });
            if (String(v.confirm || '') !== l.name) return json(400, { error: '請輸入專案名稱確認刪除' });
            try { const movedTo = deleteProject(ws, l.name); (await store())?.dropMembers(id); return json(200, { deleted: id, movedTo }); } catch (e) { return json(400, { error: e.message }); }
          }
          if (b === 'cancel' && req.method === 'POST') {
            if (busyWith(id)) return json(400, { error: '這個專案正在執行或排隊中，先按「停止」或取消排隊再取消流程' });
            const l = loc(id);
            try { return json(200, cancelFlow(l.root, l.name)); } catch (e) { return json(400, { error: e.message }); }
          }
          // 光學代理的進度（開發書 W22）：需求卡、等使用者回答的缺項、上一次修改的回覆
          if (b === 'optics' && req.method === 'GET') {
            const J = Jof(id), s = loadState(J), active = ['optics-design', 'optics-change'].includes(s.stage), doc = readJson(join(J.studio, 'optics', 'request.json'), null);
            return json(200, { active, busy: busyWith(id), card: s.opticsCard || doc?.card || null, request: s.opticsRequest || doc?.request || '', reply: s.opticsReply || null,
              questions: active ? loadQuestions(J).list.filter(q => !q.answered) : [] });
          }
          if (b === 'answer' && req.method === 'POST') {
            const v = await jbody(), J = Jof(id), q = loadQuestions(J).list.find(x => x.id === v.qid);
            if (!q) return json(404, { error: `找不到問題 ${v.qid}` });
            // 重送（按兩下、網路重試）：已經回答過就拒絕，不然站的 AGENTS.md「已拍板事項」會多記一行
            if (q.answered) return json(409, { error: `問題 ${v.qid} 已經回答過` });
            if (E.hasPending(J)) return json(409, { error: '「編輯」分頁還有一筆提案沒有處理，先套用或放棄，再回答問題' });      // 回答完會自動續跑，那時才擋就停在半路
            let parsed;
            try { parsed = String(v.text || '').trim() ? { choices: [], text: String(v.text).trim() } : parseChoice(q, (Array.isArray(v.choices) ? v.choices : []).map(i => Number(i) + 1).join(',')); }
            catch (e) { return json(400, { error: e.message }); }
            if (!parsed) return json(400, { error: '選「其他」時請輸入說明文字' });
            touching(id, () => recordAnswer(J, q, { ...parsed, note: v.note || '' }));      // 答案會寫進本專案的 AGENTS.md
            resumeIfReady(id, user?.name || '');
            return json(200, { ok: true, running: runner.running, queue: runner.queue, parallel: runner.parallel });
          }
          if (b === 'run' && req.method === 'POST') {
            const v = await jbody(), cmd = ['resume', 'review', 'render', 'stage2', 'export', 'handoff', 'change', 'chat', 'check', 'push', 'assess', 'optics'].includes(v.cmd) ? v.cmd : 'resume';
            // 有待確認的設計提案時不開始會改檔的流程：代理改完後，提案依據的內容就不對了
            if (!['check', 'export', 'handoff', 'push'].includes(cmd) && E.hasPending(Jof(id))) return json(409, { error: '「編輯」分頁還有一筆提案沒有處理，先套用或放棄' });
            if ((cmd === 'change' || cmd === 'chat' || cmd === 'assess' || cmd === 'optics') && !String(v.text || '').trim()) return json(400, { error: '請輸入要修改的內容' });
            if (cmd === 'optics' && Number.isInteger(v.setup)) { const st = await store(); if (st && !st.aoi.list(id).some(s => s.id === v.setup)) return json(404, { error: '這個光學方案已經不在了，請重新選一個' }); }
            const args = cmd === 'export' ? (v.formats || ['zip', 'html']).filter(f => ['zip', 'html', 'mp4'].includes(f)).map(f => '--' + f)
              : cmd === 'change' || cmd === 'chat' ? ['--text', String(v.text).trim(), ...(v.keepTiming ? ['--keep-timing'] : [])]
              : cmd === 'optics' ? ['--text', String(v.text).trim(), ...(Number.isInteger(v.setup) ? ['--setup', String(v.setup)] : [])]
              : cmd === 'assess' ? ['--text', String(v.text).trim()]
              : cmd === 'check' ? (v.full ? ['--full'] : [])
              : [...(v.pick ? ['--pick'] : []), ...(v.focus ? ['--focus', v.focus] : [])];
            try { return json(200, { started: true, ...start(cmd, id, args, user?.name || '') }); } catch (e) { return json(400, { error: e.message }); }
          }
        }
        if (['parts', 'prices', 'usages', 'suppliers', 'files', 'system', 'categories', 'links', 'fx'].includes(a)) {
          let api; try { api = await parts(); } catch (e) { return json(500, { error: e.code === 'ERR_UNKNOWN_BUILTIN_MODULE' ? '元件資料庫需要 Node.js 22.13 以上（內建 node:sqlite）' : String(e.message || e) }); }
          const r = await api.handle({ method: req.method, seg: seg.slice(1), query: url.searchParams, body: jbody, raw: body, user });
          if (a === 'system' && req.method !== 'GET' && r.code === 200) await reloadParallel();      // 同時執行數改了：名額變多時馬上補上排隊中的
          if (r.file) {      // 附件：下載，或圖片與 PDF 直接顯示（inline）
            return sendFile(r.file.path, { 'Content-Type': r.file.inline ? r.file.mime : 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
              'Content-Disposition': `${r.file.inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(r.file.name)}`, 'Cache-Control': 'no-store' });
          }
          return json(r.code, r.body);
        }
        return json(404, { error: '未知的 API' });
      }
      if (seg[0] === 'files' && seg[1]) {
        // 專案代號要是現有的專案：seg 已經 decode，%2F 會變成真的 ../，不檢查的話 J.dir 可以指到工作區外
        if (!projectIds().includes(seg[1])) { res.writeHead(404); res.end('404'); return; }
        // 每一段 decode 之後不能含 / \ : 或是 . ..（%2F、%5C 會在 decode 後變成分隔符號，..%2F 可以繞過下面的範圍比對）；
        //   正規化後的「相對於專案」路徑再比對允許的範圍，不拿原始字串比
        const J = Jof(seg[1]), parts = seg.slice(2);
        const bad = !parts.length || parts.some(p => !p || p === '.' || p === '..' || /[\\/:\0]/.test(p));
        const file = bad ? null : resolve(J.dir, ...parts), relPath = file ? relative(J.dir, file).split(sep).join('/') : '';
        if (!file || !relPath || relPath.startsWith('../') || relPath === '..' || isAbsolute(relPath) || !FILE_AREAS.test(relPath) || !inside(J.dir, file)) { res.writeHead(404); res.end('404'); return; }
        // SVG（代理畫的示意圖、使用者上傳的圖）直接開檔時不准執行腳本或載入外部資源：<img> 本來就不會執行，這裡擋直接開的情況
        const svg = extname(file).toLowerCase() === '.svg' ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:", 'X-Content-Type-Options': 'nosniff' } : {};
        return sendFile(file, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', ...svg });
      }
      // 前端（studio/ui/dist），單頁應用：找不到的路徑都回 index.html
      if (!existsSync(dist)) { res.writeHead(200, { 'Content-Type': MIME['.html'] }); res.end('<meta charset="utf-8"><p>前端還沒建置：<code>npm --prefix studio/ui install</code> 後 <code>npm --prefix studio/ui run build</code>。</p>'); return; }
      let file = normalize(join(dist, ...seg));
      if (!inside(dist, file) || !existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
      sendFile(file, { 'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': file.endsWith('index.html') ? 'no-store' : 'max-age=3600' });
    } catch (e) { json(500, { error: String(e.message || e) }); }
  };
  const server = tls ? createHttpsServer(tls, handler) : createServer(handler);
  await listen(server, port, host);
  // 回收桶自動清理：系統設定 trash.keepDays 大於 0 時，啟動時與之後每 12 小時清掉超過天數的
  const autoPurge = async () => {
    try {
      const days = (await parts()).system()['trash.keepDays'];
      if (days > 0) { const r = purgeTrash(ws, { olderThanDays: days }); if (r.length) log(`回收桶自動清理：永久刪除 ${r.map(x => x.name).join('、')}`); }
    } catch { /* 資料庫開不了就不清 */ }
  };
  reloadParallel();
  autoPurge(); const purgeTimer = setInterval(autoPurge, 12 * 3600e3); purgeTimer.unref();
  // 定期備份（內部產品化 A3，lib/backup.mjs）：系統設定 backup.dir 有填時，每小時看一次，距上次備份超過 backup.hours 就備份
  const autoBackup = async () => {
    try {
      const sys = (await parts()).system(), dir = sys['backup.dir'];
      if (!dir) return;
      const { backupData, listBackups } = await import('./backup.mjs'), last = listBackups(dir)[0];
      if (last?.at && Date.now() - new Date(last.at).getTime() < sys['backup.hours'] * 3600e3) return;
      const { defaultPartsDb } = await import('./partsdb.mjs');
      backupData({ dataDir: dirname(partsDb || defaultPartsDb()), out: dir, keep: sys['backup.keep'], workspace: sys['backup.workspace'] && !P.repo ? ws : null, log });
    } catch (e) { log(`⚠ 定期備份失敗：${String(e.message || e).split('\n')[0]}`); }
  };
  const backupTimer = setInterval(autoBackup, 3600e3); backupTimer.unref(); setTimeout(autoBackup, 60e3).unref();
  if (!LOCAL.has(host) && !tls) log('⚠ 介面用沒有加密的 HTTP 開放給其他電腦（--insecure-http），只適合測試。');
  log(`vs3d 介面：${tls ? 'https' : 'http'}://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/（${auth.enabled() ? '需要登入；' : ''}工作區 ${ws}${repo ? `；本庫 ${repo}（預覽 port ${repoPort}）` : ''}；預覽 port ${previewPort}；ffmpeg ${ffmpeg ? '可用' : '找不到，影片不會擷取影格'}）`);
  const close = () => { closed = true; clearInterval(purgeTimer); clearInterval(backupTimer); preview.kill(); repoPreview?.kill(); runner.stop(); renders.close(); partsApi?.close(); for (const c of clients) c.end(); server.close(); previewServer.close(); repoServer?.close(); };
  return { server, port, previewPort, close, runner };
}
