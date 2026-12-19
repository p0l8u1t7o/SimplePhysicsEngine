// 外部代理介面（內部產品化 C2，2026-12-19）：把 3D工作室包成 MCP server，掛在 vs3d ui 的 /mcp（Streamable HTTP，只回 JSON，不開 SSE）。
//   同事在自己的 Claude Code 加上：claude mcp add --transport http studio https://<主機>:<port>/mcp --header "Authorization: Bearer <個人 API 權杖>"
//   就能「建案 → 回答問題 → 下載評估簡報」。權杖在介面「帳號」頁建立（lib/auth.mjs）；還沒有帳號的單機模式不需要權杖（只聽本機）。
// 工具呼叫一律轉成現有的 REST API（server.mjs 在行程內執行同一個處理函式），權限、專案成員、操作紀錄都和介面一樣；
//   這裡只做 JSON-RPC 與工具的參數、輸出整理，不直接動專案檔案。下載給的是 10 分鐘內、只能用一次的連結（/dl/<代碼>）。
// 協定：initialize、ping、tools/list、tools/call；通知（沒有 id）回 202；GET／DELETE 回 405（不提供伺服器推播與工作階段）。
import { COMPONENTS as ASSESS_COMPONENTS } from './assess.mjs';

export const PROTOCOL_VERSIONS =['2025-06-18', '2025-03-26', '2024-11-05'];
const BODY_LIMIT = 1 << 20;
const RUN_CMDS = ['resume', 'stage2', 'review', 'render', 'export', 'assess', 'change', 'check'];
const KINDS = { 'report-pdf': '評估報告 PDF', 'report-html': '評估報告 HTML', 'report-md': '評估報告 Markdown（直接回傳文字）', 'cost-xlsx': '目前的成本表 xlsx' };
const COMPONENTS = Object.keys(ASSESS_COMPONENTS);

export const INSTRUCTIONS = `3D工作室（自動化設備 3D 展示與評估平台）。一般流程：
1. create_project 建案（id 用英數；prompt 寫需求：工件、節拍、工站、限制）。建立後代理在主機上排隊執行。
2. get_project 看進度；有 questions 時照選項用 answer_question 回答（choices 是選項的 index，從 0 起；都不合適就寫 text）。全部回答完會自動續跑。
3. 第一段（3D 動畫）完成後，會出現第二段的確認問題；第二段完成後用 list_outputs 看成品（評估簡報 pptx、成本表 xlsx、電路圖 PDF、匯出的網站），用 download 取得下載連結（10 分鐘內有效、只能用一次，用 curl -o <檔名> "<網址>" 存檔）。
4. 選型與單價先查 search_parts；手臂可達、節拍、負載、物理適用性可以用 engineering_tool 試算。
注意：執行要花幾分鐘到幾十分鐘，不要密集輪詢（間隔 1 分鐘以上）。任何輸出都不得出現客戶名稱。`;

const str = (d, extra = {}) => ({ type: 'string', description: d, ...extra });
export const TOOLS = [
  { name: 'list_projects', title: '專案清單', description: '列出可以看的專案：階段、待回答問題數、是否執行中、最近一次檢查。', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'get_project', title: '專案狀態', description: '單一專案的階段、待回答的問題（含選項）、最近輸出、可下載的成品。', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { id: str('專案代號（list_projects 的 id）') }, required: ['id'], additionalProperties: false } },
  { name: 'create_project', title: '建立專案', description: '建立新專案並開始第一段（規劃 → 3D 開發 → 檢查）。代理會先提問題，之後用 get_project 查看。',
    inputSchema: { type: 'object', properties: {
      id: str('專案代號：英數開頭，可含空白、- 或 _', { pattern: '^[A-Za-z0-9_][\\w .-]*$', maxLength: 60 }),
      title: str('顯示名稱（中文可）；不得出現客戶名稱'),
      prompt: str('需求說明：工件、工站、節拍、空間與限制、要評估的項目'),
      components: { type: 'array', items: { type: 'string', enum: COMPONENTS }, description: `專案組成（預設 3d）：${Object.entries(ASSESS_COMPONENTS).map(([k, v]) => `${k} ${v}`).join('、')}` },
      auto_approve: { type: 'boolean', description: '提案自動通過（不在第一段結束時停下來等確認）' },
    }, required: ['id', 'prompt'], additionalProperties: false } },
  { name: 'answer_question', title: '回答問題', description: '回答 get_project 列出的一個問題。choices 是選項 index（從 0 起，多選題可給多個）；都不合適就改寫 text。',
    inputSchema: { type: 'object', properties: {
      id: str('專案代號'), qid: str('問題 id（get_project 的 questions[].qid）'),
      choices: { type: 'array', items: { type: 'integer', minimum: 0 }, description: '選項 index（從 0 起）' },
      text: str('自由回答（給了就不看 choices）'), note: str('補充說明（選填）'),
    }, required: ['id', 'qid'], additionalProperties: false } },
  { name: 'run_project', title: '執行指令', description: `對專案排入一個指令：resume 續跑、stage2 開始第二段、review 重新審查、render 渲染比對、export 匯出網站（zip＋html）、assess 補評估（要 text）、change 修改（要 text）、check 重跑檢查。`,
    inputSchema: { type: 'object', properties: { id: str('專案代號'), cmd: str('指令', { enum: RUN_CMDS }), text: str('change／assess 的內容') }, required: ['id', 'cmd'], additionalProperties: false } },
  { name: 'list_outputs', title: '成品清單', description: '列出專案可以下載的成品（評估簡報、成本表、電路圖、匯出的網站與影片）與可以即時產生的報告種類。', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { id: str('專案代號') }, required: ['id'], additionalProperties: false } },
  { name: 'download', title: '取得下載連結', description: '取得成品的下載連結（10 分鐘內、只能用一次）：path 用 list_outputs 列出的路徑，或 kind 指定即時產生的報告。report-md 直接回傳文字。',
    inputSchema: { type: 'object', properties: { id: str('專案代號'), path: str('list_outputs 的 path'), kind: str('即時產生的種類', { enum: Object.keys(KINDS) }) }, required: ['id'], additionalProperties: false } },
  { name: 'search_parts', title: '查元件', description: '查元件資料庫：選型、單價、哪些專案用過。關鍵字以空白分隔（全部都要符合）。', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { query: str('關鍵字，例如「伺服 400W」「相機 500萬」'), project: str('只看這個專案用過的（選填）'), limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多幾筆（預設 30）' } }, additionalProperties: false } },
  { name: 'engineering_tool', title: '工程試算', description: '工程計算（core/tools/eng.mjs）：reach 手臂可達、motion 移動時間、payload 負載與扭矩、physics 物理適用性、robots 列出支援的手臂。輸入格式見 core/tools/eng.mjs 開頭的說明。', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { tool: str('工具', { enum: ['reach', 'motion', 'payload', 'physics', 'robots'] }), input: { type: 'object', description: '工具的輸入（robots 不用）' } }, required: ['tool'], additionalProperties: false } },
];

class ToolError extends Error {}
const fail = msg => { throw new ToolError(msg); };
const text = v => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const enc = id => encodeURIComponent(id);

// API 回應 → 資料；錯誤狀態轉成工具錯誤（訊息沿用 API 的 error）
const need = r => {
  if (r.status >= 200 && r.status < 300) return r.json;
  fail(r.json?.error || `${r.status} ${r.body?.toString('utf8').slice(0, 200) || ''}`.trim());
};

function nextHint(d, pending) {
  if (pending.length) return `有 ${pending.length} 個問題待回答：用 answer_question（choices 是選項 index，從 0 起）`;
  if (d.running) return '執行中：過幾分鐘再用 get_project 查看（不要密集輪詢）';
  if (d.queued) return `排隊中（第 ${d.queued} 位）`;
  if (d.stage === 'done') return d.segment === 2 ? '已完成：用 list_outputs 看成品、download 取得連結' : '第一段完成：等第二段的確認問題，或用 run_project stage2 開始第二段';
  return `目前在「${d.stage}」階段，沒有在執行：可以用 run_project resume 續跑`;
}

export function createMcp({ version = '0.0.0' } = {}) {
  const tools = {
    async list_projects(_, c) {
      const d = need(await c.call('GET', '/api/projects'));
      return text({ projects: d.projects.map(p => ({ id: p.id, title: p.title, stage: p.stage, segment: p.segment, pending: p.pending, running: p.running, queued: p.queued, components: p.components, lastCheck: p.lastCheck, canEdit: p.canEdit })), parallel: d.parallel });
    },
    async get_project({ id }, c) {
      const d = need(await c.call('GET', `/api/projects/${enc(id)}`));
      const pending = (d.questions || []).filter(q => !q.answered).map(q => ({ qid: q.id, header: q.header, question: q.question, multiSelect: !!q.multiSelect, recommended: q.recommended,
        options: q.options.map((o, index) => ({ index, label: o.label, ...(o.description ? { description: o.description } : {}) })) }));
      return text({ id: d.id, title: d.title, stage: d.stage, segment: d.segment, round: d.round, running: d.running, queued: d.queued, canEdit: d.canEdit,
        components: d.components, lastCheck: d.lastCheck, render: d.render, questions: pending, outputs: d.outputs || [],
        log: (d.log || []).slice(-20).map(l => typeof l === 'string' ? l : l?.line ?? JSON.stringify(l)), next: nextHint(d, pending) });
    },
    async create_project({ id, title, prompt, components, auto_approve }, c) {
      if (!String(prompt || '').trim()) fail('prompt 要寫需求說明');
      const d = need(await c.call('POST', '/api/projects', { id, title: title || id, prompt, ...(components?.length ? { components } : {}), ...(auto_approve ? { autoApprove: true } : {}) }));
      return text({ id: d.id, started: d.started, queued: d.queued ?? null, next: `用 get_project（id: "${d.id}"）查看進度；規劃角色會先提問題` });
    },
    async answer_question({ id, qid, choices = [], text: t = '', note = '' }, c) {
      need(await c.call('POST', `/api/projects/${enc(id)}/answer`, { qid, choices, text: t, note }));
      return text({ ok: true, next: '已記錄。全部回答完會自動續跑；用 get_project 查看' });
    },
    async run_project({ id, cmd, text: t }, c) {
      if (!RUN_CMDS.includes(cmd)) fail(`cmd 只能是 ${RUN_CMDS.join('、')}`);
      const d = need(await c.call('POST', `/api/projects/${enc(id)}/run`, { cmd, ...(t ? { text: t } : {}) }));
      return text({ started: !!d.started, queued: d.queued ?? null, next: '已排入佇列；用 get_project 查看' });
    },
    async list_outputs({ id }, c) {
      const d = need(await c.call('GET', `/api/projects/${enc(id)}`));
      return text({ files: d.outputs || [], kinds: KINDS, next: '用 download（path 或 kind）取得下載連結' });
    },
    async download({ id, path, kind }, c) {
      if (!path === !kind) fail('path 與 kind 擇一');
      if (kind === 'report-md') {
        const r = await c.call('GET', `/api/projects/${enc(id)}/report?format=md`); need(r);
        return text(r.body.toString('utf8').slice(0, 200000));
      }
      let url, filename;
      if (kind) {
        if (!KINDS[kind]) fail(`kind 只能是 ${Object.keys(KINDS).join('、')}`);
        if (kind === 'cost-xlsx') { const b = need(await c.call('GET', `/api/projects/${enc(id)}/bom`)); if (!b?.bom) fail('這個專案還沒有成本表'); }
        else need(await c.call('GET', `/api/projects/${enc(id)}`));      // 先確認專案存在、看得到
        const api = kind === 'cost-xlsx' ? `/api/projects/${enc(id)}/bom/xlsx` : `/api/projects/${enc(id)}/report?format=${kind.slice(7)}`;
        filename = kind === 'cost-xlsx' ? '成本表.xlsx' : `評估報告.${kind.slice(7)}`;
        url = c.link(api);
      } else {
        const d = need(await c.call('GET', `/api/projects/${enc(id)}`)), f = (d.outputs || []).find(o => o.path === path);
        if (!f) fail(`沒有這個成品：${path}（用 list_outputs 看可以下載的路徑）`);
        filename = path.split('/').pop();
        url = c.link(`/files/${enc(id)}/${path.split('/').map(enc).join('/')}`);
      }
      return text({ url, filename, expiresInSeconds: 600, singleUse: true, next: `curl -o "${filename}" "${url}"` });
    },
    async search_parts({ query = '', project = '', limit = 30 }, c) {
      const q = new URLSearchParams({ q: query, project, limit: String(Math.max(1, Math.min(100, Number(limit) || 30))) });
      const d = need(await c.call('GET', `/api/parts?${q}`));
      return text({ total: d.total, parts: d.parts.map(p => ({ code: p.code, name: p.name, model: p.model || '', brand: p.brand || '', category: p.category || '', status: p.status || '',
        price: p.unit_price == null ? null : { value: p.unit_price, currency: p.currency, grade: p.grade || '' }, unit: p.unit || '', projects: p.projects })) });
    },
    async engineering_tool({ tool, input }, c) {
      return text(await c.eng(tool, input || {}));
    },
  };

  // 一則 JSON-RPC 訊息 → 回應物件（通知回 null）
  async function message(m, ctx) {
    const reply = result => ({ jsonrpc: '2.0', id: m.id, result }), error = (code, msg) => ({ jsonrpc: '2.0', id: m?.id ?? null, error: { code, message: msg } });
    if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return error(-32600, '不是有效的 JSON-RPC 2.0 請求');
    if (m.id === undefined) return null;                 // 通知（notifications/initialized 等）
    switch (m.method) {
      case 'initialize': {
        const want = m.params?.protocolVersion;
        return reply({ protocolVersion: PROTOCOL_VERSIONS.includes(want) ? want : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'vs3d-studio', title: '3D工作室', version }, instructions: INSTRUCTIONS });
      }
      case 'ping': return reply({});
      case 'tools/list': return reply({ tools: TOOLS });
      case 'tools/call': {
        const name = m.params?.name, args = m.params?.arguments ?? {};
        if (!tools[name]) return error(-32602, `沒有這個工具：${name}`);
        if (typeof args !== 'object' || Array.isArray(args)) return error(-32602, 'arguments 要是物件');
        try { return reply(await tools[name](args, ctx)); }
        catch (e) { return reply({ ...text(e instanceof ToolError ? e.message : `執行失敗：${e.message}`), isError: true }); }
      }
      default: return error(-32601, `不支援的方法：${m.method}`);
    }
  }

  // ctx：{ call(method, path, body) → { status, json, body }, link(path) → 網址, eng(tool, input) → 結果 }
  async function handle(req, res, ctx) {
    const send = (code, v, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(v === undefined ? '' : JSON.stringify(v)); };
    if (req.method !== 'POST') return send(405, { error: '只支援 POST（Streamable HTTP，不提供伺服器推播）' }, { Allow: 'POST' });
    let raw = ''; let n = 0;
    for await (const c of req) { n += c.length; if (n > BODY_LIMIT) return send(413, { jsonrpc: '2.0', id: null, error: { code: -32600, message: '請求太大' } }); raw += c; }
    let body; try { body = JSON.parse(raw); } catch { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON 格式不對' } }); }
    if (Array.isArray(body)) {                            // 2025-03-26 的批次
      const out = (await Promise.all(body.map(m => message(m, ctx)))).filter(Boolean);
      return out.length ? send(200, out) : send(202);
    }
    const out = await message(body, ctx);
    return out ? send(200, out) : send(202);
  }
  return { handle, tools };
}
