// 各角色的提示詞。每輪提示＝共通開頭（位置、規則、可寫範圍）＋交接摘要＋角色任務。
import { join } from 'node:path';
import { readText, rel } from './util.mjs';
import { formatAnswers } from './questions.mjs';
import { PHYSICS_PROMPT } from './physics-fit.mjs';
import { ELECTRICAL_PROMPT } from './circuit.mjs';
import { PATTERN_PROMPT } from './patterns.mjs';
import { MECH_PROMPT } from './mech.mjs';
import { LAYOUT_PROMPT, LAYOUT_BUILD, LAYOUT_REVIEW } from './layout2d.mjs';

const ROLE_TITLE = { change: '依要求修改', optics: '光學方案（AOI）', plan: '規劃（配置提案）', build: '開發（第一段）', fix: '修正', review: '審查', render: '渲染與細節補強' };
const ROLE_TITLE2 = { plan: '第二段規劃（電控、電盤、配線、相機）', build: '開發（第二段）', fix: '修正（第二段）', review: '審查（第二段）', render: '渲染與細節補強 B（第二段）' };

// 看畫面（2026-11-14，core/tools/snap.mjs）：寫程式與審查的角色可以自己拍指定視角與時間的截圖，「改 → 看 → 改」
const SNAP_ROLES = new Set(['build', 'fix', 'render', 'change', 'review']);
// core 缺功能（2026-11-14，F 項）：寫程式的角色在站裡暫代時登記需求，app 每輪結束後併進 core 的需求清單
const CORE_REQ_ROLES = new Set(['build', 'fix', 'render', 'change']);
const coreReqLine = role => CORE_REQ_ROLES.has(role) ? ['- core 缺功能：先在專案裡暫代，再把需求寫到 `.studio/core-requests.json`（陣列，每筆 `{ "title": "一句話需求", "why": "現象", "workaround": "暫代的檔案與函式", "interface": "期望的 core API", "impact": "還有哪些站會用到" }`；已經寫過的不用刪），app 會登記給 core 維護者；不要改 core'] : [];
// 規劃角色上網查規格（D 項）：只查型錄與規格；查詢不能帶用戶名稱，數字要列出處並標「待確認」
const webLine = (role, web) => role === 'plan' && web ? [`- 上網查規格：可以用 WebSearch 查設備與零件的型錄、規格書；WebFetch 只能開這些廠商網站：${web.domains.slice(0, 12).join('、')}${web.domains.length > 12 ? ` 等 ${web.domains.length} 個` : ''}。**查詢字串與網址不得含用戶（客戶）名稱、專案名稱或需求原文**（app 會檢查，出現就記為違規）。從網路查到的尺寸、重量、速度、價格要在提案裡註明出處網址，並標「待確認」；查不到就用合理假設值，不要編。`] : [];
const snapLine = (J, role, web) => [...webLine(role, web), ...coreReqLine(role), ...(SNAP_ROLES.has(role) ? [`- 看畫面：\`node ../../core/tools/snap.mjs "${J.id}" --view <視角> --t <秒>\`（\`--list\` 列出視角與總長；一次最多 8 張，輸出在 \`TEMP/snap/\`，用讀檔工具打開圖片看）。改了外觀、配置或動作就拍來看，不要只靠想像；它會印出主控台錯誤。不要跑 \`ui-check\`、\`shots\` 或自己開伺服器；snap 執行失敗（例如沙箱開不了瀏覽器）就略過，app 結束後會拍完整截圖`] : [])];

// 規劃角色不能寫 review/，而快速檢查的各項會寫 review/*.json（2026-12-20 真代理實測：規劃角色照提示跑了快速檢查，6 個檔被判越界還原）
//   規劃角色只給不寫檔的用戶名稱檢查；其他角色照舊
const checkLine = (J, role) => role === 'plan'
  ? `- 用戶名稱檢查：\`node ../../core/tools/check.mjs "${J.id}" --quick --only names\`（規劃角色只跑這一項；其他檢查會寫 \`review/\`，那是開發的範圍，app 會在開發後檢查）`
  : `- 快速檢查：\`node ../../core/tools/check.mjs "${J.id}" --quick\``;

export function header({ ws, J, role, adapter, scope, segment = 1, web = null }) {
  const title = `# vs3d 任務：${(segment === 2 ? ROLE_TITLE2 : ROLE_TITLE)[role] || role}`;
  // 本庫模式：本庫既有的站，規則是根目錄 AGENTS.md＋本站 AGENTS.md（Claude Code 與 Codex 都會從 git 根目錄讀到）
  if (J.repo) return [title, '',
    `- 專案資料夾（你的工作目錄）：\`${J.dir}\`，本庫的站 \`${J.id}\``,
    `- 本庫：\`${ws}\`；core 在 \`${join(ws, 'core')}\`（不要修改：core 由主 session 負責，缺功能就在本站暫代，並把需求寫到 \`.studio/core-requests.json\`，app 會登記到 \`core/REQUESTS.md\`）`,
    `- 規則：本站的 \`AGENTS.md\`（規格與已拍板事項）、\`core/SITE-RULES.md\`（站實作規範：開工、實作規則、完成定義，必讀），以及本庫根目錄的 \`AGENTS.md\`（必讀；你是從本站資料夾啟動的子專案代理，只能改本站）`,
    `- 這一輪可以寫的範圍：${scope}`,
    `- **不要執行 git commit、checkout、restore、stash、reset、clean、switch**：使用者也在這個工作目錄工作，版本控制由 app 負責，每輪結束只提交本站的路徑`,
    `- shell 指令留在本站資料夾執行，不要 \`cd\` 到站外、也不要把輸出導到站外（會被權限擋下）：本庫的工具用相對路徑（例如 \`node ../../studio/vs3d.mjs parts search …\`），暫存輸出放本站的 \`TEMP/\``,
    checkLine(J, role),
    ...snapLine(J, role, web),
  ].join('\n');
  const lines = [
    title,
    '',
    `- 專案資料夾（你的工作目錄）：\`${J.dir}\`，專案名稱 \`${J.id}\``,
    `- 工作區：\`${ws}\`；core 在 \`${join(ws, 'core')}\`（唯讀，框架說明在 \`core/README.md\`）`,
    `- 規則：專案的 \`AGENTS.md\`、\`${join(ws, 'core', 'SITE-RULES.md')}\`（站實作規範，必讀），以及工作區的 \`${join(ws, 'AGENTS.md')}\`（app 管理下的特別規定，必讀）`,
    `- 這一輪可以寫的範圍：${scope}`,
    checkLine(J, role),
    ...snapLine(J, role, web),
  ];
  // Codex 只從 git 根目錄往下找 AGENTS.md，工作區規則直接附上
  if (!adapter.loadsParentRules) lines.push('', '## 工作區共通規則（全文）', '', readText(join(ws, 'AGENTS.md')).replace(/^# .*\n/, ''));
  return lines.join('\n');
}

export function handoff({ J, check, shotsDir, notes = [], violations = [], references = [] }) {
  const out = ['## 交接摘要', ''];
  out.push(`- 需求與已拍板事項：\`AGENTS.md\``);
  if (readText(join(J.plan, 'proposal.md'))) out.push(`- 配置提案：\`.studio/plan/proposal.md\``);
  if (readText(join(J.studio, 'lessons.md')).trim()) out.push(`- 常見錯誤清單：\`.studio/lessons.md\`（過去專案審查抓到的必修問題整理成的通則；動手前先看過，同樣的錯不要再犯。不要修改這個檔）`);
  if (readText(join(J.studio, 'parts-catalog.md'))) out.push(`- 元件資料庫清單：\`.studio/parts-catalog.md\`（過去專案用過的元件、規格與參考單價；選型、列元件表、估成本時先查，沿用的寫出元件編號，例如 P-00132；清單沒有的標「新元件」。不要修改這個檔）`);
  if (readText(join(J.studio, 'patterns.md'))) out.push(`- 方案樣式：\`.studio/patterns.md\`（公司過去同類專案整理的站位骨架、典型節拍、BOM 骨架與常見風險；規劃時當骨架，開發與審查時拿來對照。不要修改這個檔）`);
  if (readText(join(J.plan, 'segment2.md'))) out.push(`- 第二段提案：\`.studio/plan/segment2.md\`、\`.studio/plan/segment2.json\`；寫法見 \`core/examples/segment2/README.md\``);
  if (check) out.push(`- 最近一次檢查（${check.quick ? '快速' : '完整'}）：${check.ok ? '全部通過' : `${check.failures.length} 項失敗`}`);
  if (shotsDir) out.push(`- 截圖：\`${rel(J.dir, shotsDir)}\``);
  for (const n of notes) out.push(`- ${n}`);
  if (references.length) out.push(referencesText(references, J));
  if (violations.length) out.push('', '**上一輪有越界寫入，已被 app 還原，不要再寫這些路徑：**', ...violations.slice(0, 20).map(v => `- ${v.area}：${v.path}（${v.change}${v.restored ? '，已還原' : '，未能自動還原'}）`));
  return out.join('\n');
}

// 參考站（lib/references.mjs）：本庫已完成的站，唯讀，只看細節水準與寫法
const short = (s, n) => (s = String(s || '').replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n) + '…' : s;
export function referencesText(refs = [], J = {}) {
  if (!refs.length) return '';
  return ['- 參考站（本庫已完成的站，唯讀）：',
    ...refs.map(r => `  - \`${r.name}\`（${short(r.title, 30)}${r.summary ? `：${short(r.summary, 80)}` : ''}）：程式 \`${r.web}\`${r.docs?.length ? `；規格摘要 ${r.docs.map(d => `\`${d}\``).join('、')}` : ''}`),
    `  讀它們的 \`web/js/\` 看細節水準與寫法（設備的細部幾何、材質、標籤、視角、側欄說明），不要複製場景，不要套用它們的規格與已拍板事項，也不要改它們（寫入會被擋下）。它們的 \`docs/\`、\`.studio/\`、\`TEMP/\` 是使用者的本機資料，不要讀。${J.repo ? '' : '參考站用的是本庫的 core，版本可能和工作區的 core 不同：API 以工作區的 `core/README.md` 為準。'}`].join('\n');
}

// 只做 3D 的專案：元件表 parts.json（提案確認後匯入元件資料庫）
const PARTS_JSON = `另外寫一份元件表 \`.studio/plan/parts.json\`（使用者確認提案後，app 會把它匯入公司的元件資料庫）：列出提案裡要採購或選型的元件（手臂、夾爪、相機、鏡頭、光源、感測器、PLC、驅動、輸送等；自製的機架、治具不用列），格式如下。\`ref\` 是沿用的元件編號（查 \`.studio/parts-catalog.md\`）；資料庫沒有合用的就不要寫 \`ref\`，app 會新增成「待確認」的新元件。

\`\`\`json
{ "parts": [
  { "ref": "P-00132", "name": "工業相機", "qty": 2, "reason": "沿用：兩站各一台" },
  { "name": "環形光源", "brand": "", "model": "示意", "spec": "白光、外徑 90 mm", "category": "光源", "unit": "組", "qty": 2, "reason": "新元件：資料庫沒有合用的" }
] }
\`\`\`
`;

// 評估＋成本（評估平台 Q6）：可行性分析與 BOM（取代元件表 parts.json）；app 在提案確認前檢查結構（lib/assess.mjs）
const ASSESS_TASK = `另外寫可行性分析與 BOM（app 會先檢查格式，不對會退回給你改；使用者確認提案後存進公司的資料庫，BOM 變成成本表）。

**\`.studio/plan/feasibility.md\`**，章節（標題要含這些字）：

1. 結論：可行／有條件可行／不可行，一段話＋關鍵條件
2. 需求摘要與量化指標：節拍、精度、產品尺寸範圍、良率要求
3. 技術評估：各子系統（機構、手臂可達、物料流、視覺、電控、安全），每項寫做法、依據、餘裕；有物料流、掉落、料箱堆積或夾取穩定的問題時，寫出要做哪些物理模擬
4. 節拍核算：各步驟秒數、瓶頸、和目標的差距
5. 風險與對策
6. POC 項目：哪些要先打樣驗證、為什麼
7. 需要拍板的事、要到現場確認的事
8. 假設值清單：標「示意」的數字與依據

**\`.studio/plan/feasibility.json\`**（和 feasibility.md 一致；verdict 只能是「可行」「有條件可行」「不可行」，有條件可行一定要列 conditions；cycle 的數字是秒）：

\`\`\`json
{ "verdict": "有條件可行", "summary": "一段話的結論",
  "conditions": ["關鍵條件"], "metrics": [{ "name": "節拍", "target": "≤ 10 s", "estimate": "8.5 s" }],
  "cycle": { "target": 10, "estimate": 8.5 },
  "risks": [{ "risk": "風險", "level": "高", "mitigation": "對策" }], "poc": [{ "item": "打樣項目", "why": "原因" }],
  "decisions": ["還沒決定、要客戶拍板的事（已拍板的寫在 proposal.md，不放這裡）"], "assumptions": ["假設值與依據"],
  "evidence": [{ "topic": "節拍", "tool": "motion", "file": "evidence/cycle.json", "summary": "取放一輪 8.2 s，瓶頸是 PTP 移到放料 1.4 s" },
               { "topic": "取放點可達", "tool": "reach", "file": "evidence/reach.json", "summary": "4 個點都到得了，J5 最大 63°" }] }
\`\`\`

**數字要有計算依據**：節拍、手臂可達、手腕負載、物料流不要只憑經驗估，先用 core 的工程計算工具算（JSON 進出、同一份輸入結果相同；輸入格式寫在 \`../../core/tools/eng.mjs\` 開頭）：

\`\`\`
node ../../core/tools/eng.mjs robots                                                       支援的手臂與能用的工具
node ../../core/tools/eng.mjs reach   .studio/plan/evidence/reach-in.json --out .studio/plan/evidence/reach.json     工作點可達（IK，各點關節角）
node ../../core/tools/eng.mjs motion  .studio/plan/evidence/cycle-in.json --out .studio/plan/evidence/cycle.json     節拍分項（PTP／直線／單軸／等待）
node ../../core/tools/eng.mjs payload .studio/plan/evidence/load-in.json  --out .studio/plan/evidence/load.json      手腕負載力矩與峰值扭矩（VS-068）；NACHI SRA166 只算手腕靜態力矩與慣量（給 dynamicFactor 放大加減速、不能給 path）
node ../../core/tools/eng.mjs physics .studio/plan/evidence/flow-in.json  --out .studio/plan/evidence/flow.json      剛體物料流（產能、落點、料箱堆積、夾取滑移）
\`\`\`

- 結果檔放在 \`.studio/plan/evidence/\`，在 feasibility.json 的 \`evidence\` 列出（topic、tool、file 相對於 \`.studio/plan/\`、summary 一句話）；feasibility.md 的技術評估與節拍核算引用同一批數字。
- 有手臂就要有 reach，有估算節拍就要有 motion（沒有的話平台會提醒）。結果不通過時照實寫，並說明對策（換位置、換型號、改節拍），不要改輸入湊數字。
- 光學的數字照 AOI 方案的平台檢查（core/optics），元件選型與單價照元件清單；這兩項不必另外算。

**\`.studio/plan/bom.json\`**：提案裡要採購、加工、施工的每一項，依子系統分段（不用另外寫 parts.json）：

\`\`\`json
{ "items": [
  { "line": "3-01", "section": "3 視覺", "ref": "P-00132", "qty": 2, "reason": "沿用：兩站各一台" },
  { "line": "3-02", "section": "3 視覺", "name": "環形光源", "brand": "", "model": "示意", "spec": "白光、外徑 90 mm", "category": "光源", "unit": "組", "qty": 2, "estimate": 8000, "reason": "新元件" },
  { "line": "4-01", "section": "4 治具", "custom": true, "name": "定位治具", "spec": "SKD11", "qty": 2, "unit": "套", "estimate": 90000, "grade": "C" },
  { "line": "6-01", "section": "6 工程", "labor": "eng", "name": "機構設計", "qty": 30, "unit": "人日" }
] }
\`\`\`

- **市購品一律查元件清單** \`.studio/parts-catalog.md\`：有合用的就用 \`ref\` 寫元件編號；沒有的列成新元件（name、category、spec 或 brand／model，加 estimate 估價），app 會新增成「待確認」元件。
- \`custom: true\` 只能用在加工件、治具、機架、外罩這類自製品，要寫 estimate；市購品不能標成客製。
- \`labor\` 是工程人日：eng（工程師）或 tech（技術員），單價用公司費率，不用寫。
- **不要自己加總成本**：單價、預備費與稅由平台的成本表計算。
`;

// 審查：有評估＋成本的專案另外對照可行性與 BOM（評估平台 Q6）
// 物理適用性表（B3）：審查核對每項的原因與 3D 是否做到
const PHYSICS_REVIEW = '- 有 `.studio/plan/physics.json`（物理適用性表）時一起核對：標「不用」的原因是否站得住（場景裡有輸送、落料、料箱、夾取、懸垂線、液體或重負載手臂，卻寫不需要的列必修）；標「用」的項目 3D 是否真的做了（烘焙結果、`verify.dynamics`），沒做的列必修。\n';
const PATTERN_REVIEW = '- 提案寫了「採用樣式：<id>」時，對照 `.studio/patterns/<id>.md` 的常見風險與典型節拍：3D 沒處理到的風險、節拍明顯超出樣式範圍又沒說明原因的，寫在 summary 提醒；同時違反需求或已拍板事項的才列必修。\n';
const ASSESS_REVIEW ='- 這個專案有評估＋成本：另外讀 `.studio/plan/feasibility.md`、`feasibility.json` 與 `.studio/plan/bom-summary.md`（app 從資料庫寫出的成本表摘要）。必修另外看：可行性的結論、節拍與 3D 的排程、配置是否一致；BOM 有沒有漏列場景裡的設備，或列了場景沒有的設備；有 AOI 方案時是否符合檢測需求；feasibility.json 的 evidence（`.studio/plan/evidence/` 的工程計算結果）和 feasibility.md 的數字是否一致，節拍與可達是否只憑經驗沒有計算依據。\n';

// 評估簡報的步驟流程與動畫特寫（2026-12-23）：有評估＋成本的新站，3D 做完後由開發角色寫設定檔，截圖與排版由 app 做
const DECK_STEPS_PROMPT = `- 3D 做完、快速檢查通過後寫 \`deck-steps.json\`（和 \`project.json\` 放一起；評估簡報的「步驟流程」與「步驟特寫」頁用，截圖由 app 拍）：照製程順序挑 6～12 步並分組，每步對準正在做事的部位取特寫（\`camera\`＋\`anchor\`，不要整站全景），附 2～3 條帶數字的重點與 1～3 個標註；異常與換料的組別列在 \`branches\`。欄位見 \`core/README.md\`「步驟特寫」；\`node ../../core/tools/steps.mjs "<站>" --list\` 查事件與視角，\`--check\` 要通過`;

export const TASK = {
  plan: ({ components = ['3d'] } = {}) => `## 任務：配置提案

讀 \`AGENTS.md\` 的需求與 \`docs/\` 裡的資料（圖片、PDF 也要看；Office 檔、整頁是圖的 PDF 與影片看 app 抽出的 \`docs/<檔名>.extract/text.md\` 與同資料夾的圖片），寫出配置提案到 \`.studio/plan/proposal.md\`，章節如下。${PATTERN_PROMPT}

1. 製程流程：工站與順序
2. 站位配置：各設備的位置與尺寸範圍（mm）
3. 設備選型：手臂、相機、輸送等；先找 \`core/models\` 有沒有現成模型，並查元件資料庫清單（\`.studio/parts-catalog.md\`，有這個檔的話）有沒有過去用過的同類元件，沿用的寫出元件編號（例如 P-00132）；規格沒指定的用合理選型並標「示意」，清單裡沒有的標「新元件」
4. 節拍估算：各步驟秒數與總節拍
${components.includes('3d') ? '5. 第一段範圍：場景、排程、視角、播放列、手機與平板版面；列出這一段不做的事（電控、配線、相機子畫面屬於第二段）' : `5. 範圍：這個專案只做評估${components.includes('aoi') ? '與 AOI' : ''}，不做 3D 動畫（之後要做時會再加）`}${components.includes('aoi') ? '\n   視覺：設備選型列出相機、鏡頭、光源的初步選型與檢測項目（AOI 方案之後在光學工作台細化）' : ''}
6. 假設與待確認事項

另外寫 \`.studio/plan/spec-summary.md\`：規格摘要，8～20 行條列（資料來源、製程流程、主要設備與選型含元件編號、節拍、關鍵尺寸、假設值標「示意」）。提案確認後 app 會把它填進 \`AGENTS.md\` 的「規格摘要」（\`core/SITE-RULES.md\` 完成定義第 4 項）；提案改了就一起更新。

${components.includes('assess') ? ASSESS_TASK : PARTS_JSON}
${PHYSICS_PROMPT}
${LAYOUT_PROMPT}
資料裡如果出現用戶（客戶、委託方）的公司或品牌名稱，一行一個寫進 \`.studio/plan/client-names.txt\`（app 會加進名單，之後所有角色都不得顯示）；提案本身也改用中性描述。

需要使用者拍板的事（例如兩種站位方案、設備選型、規格不清楚的地方）寫成問題檔，一輪最多 4 題。
這一輪只寫 \`.studio/plan/\` 與 \`.studio/questions/\`，不要建立或修改網頁與程式檔。`,

  build: ({ components = [], J = {} } = {}) => `## 任務：第一段開發

依配置提案（\`.studio/plan/proposal.md\`）與 \`AGENTS.md\`「已拍板事項」，完成第一段：

- 場景：設備與工件寫在 \`web/js/project.js\`，能用 \`core/models\` 的模型就用；${J.repo ? '市購品用 `core/models` 的模型建立後以 `tagPart(group, \'P-xxxxx\')` 標元件編號（本庫的站沒有 `parts-models.js`，不用 `fromPart`），平台的 bom 檢查靠它對成本表；' : '元件庫有的設備用 `fromPart(\'P-xxxxx\')`（`core/models/parts.js`，清單在 `web/js/parts-models.js`）建立，模型根會帶 `partRef`，平台的 bom 檢查靠它對成本表；'}自己畫的設備用 \`tagPart(group, 'P-xxxxx')\` 標編號，現場既有、不採購的設備在根群組標 \`userData.noBom = '原因'\`
- 物理適用性表（\`.studio/plan/physics.json\`）標 \`use: true\` 的項目一定要做出來，app 第一段完成後會讀檢查結果回填數字：物料流、掉落、堆積、夾持滑移用 \`core/physics\`，懸垂線用 \`core/physics/rope.js\`，液體用 \`core/physics/fluid.js\`（烘焙結果放進 \`createProject\` 回傳的 \`physics\`），手臂扭矩宣告 \`verify.dynamics\`；做不到的寫問題檔說明，不要默默略過
- 有物料流、掉落、料箱堆積或夾取穩定要表現時，用 \`core/physics\`（預先烘焙，\`createProject\` 可以是 async；說明在 core 的 \`physics/README.md\`）；工作點用 \`core/robot/reach.js\` 的可達檢查放進 \`layoutChecks\`
${LAYOUT_BUILD}
- 排程：製程時間軸（\`createStepSequence\` 或 \`createTimeline\`），節拍符合提案
- 介面：站別按鈕、視角、3D 標籤、側欄說明（\`web/js/main.js\`；\`index.html\` 的版面骨架保留）
- 播放列與手機、平板精簡版面、\`?movie\` 錄影掛鉤（範本已接好，不要拿掉；錄影的追焦對象改成本專案的工件）
- \`tools/verify.mjs\` 改成本專案的製程規則檢查（例如節拍上限、放置位置）
- \`project.json\` 的 \`title\`、\`summary\`
${components.includes('assess') ? DECK_STEPS_PROMPT.replace('<站>', J.id || '<站>') + '\n' : ''}${components.includes('mech') ? MECH_PROMPT + '\n' : ''}
範本裡的示範龍門與工件要換成本專案的內容；範本的相機子畫面屬於第二段，第一段不要顯示（相機設備本身可以建模）。完成後跑快速檢查並修到通過。app 檢查通過後會截圖，再把截圖交給你自我檢查一次。`,

  fix: ({ check }) => `## 任務：修正檢查失敗

app 執行的檢查結果如下：

${check ? failureText(check) : '（沒有檢查結果）'}

找出根因並修正：不要用 allow 規則蓋掉真的干涉，閃爍要改幾何。修完跑快速檢查確認。`,

  // 第二段：電控、電盤、配線、相機子畫面、視覺疊圖（第一段已經使用者確認）
  plan2: ({ components = [] } = {}) => `## 任務：第二段規劃（電控、電盤、配線、相機）

第一段（場景、排程、視角、播放列、手機版面）已經完成並經使用者確認。讀 \`AGENTS.md\`（需求與已拍板事項）、\`.studio/plan/proposal.md\`（第一段提案）、\`docs/\` 的資料、現有的 \`web/js/\`，以及 \`core/examples/segment2/README.md\`（第二段的寫法、元件種類、相機模型與檢查），寫出：

**\`.studio/plan/segment2.md\`**，章節如下：

1. 電控架構：電源、PLC、I/O、通訊、安全、各軸驅動、視覺電腦；與各設備（手臂控制器、輸送、相機）的交握。PLC、安全元件、相機、鏡頭、光源等先查元件資料庫清單（\`.studio/parts-catalog.md\`，有這個檔的話），沿用的寫出編號，沒有的標「新元件」
2. 電盤：放在哪裡（不擋動線與維修、門打得開）、櫃體尺寸、背板元件分列（每列寬度要放得下）
3. 外露線路與拖鏈：每條線從哪裡到哪裡、沿什麼結構走；哪些軸要拖鏈、行程多少
4. 相機與光源：每台相機的用途、感光元件、焦距、工作距離與視野（要涵蓋工件加定位誤差）、安裝位置與支架、光源；相機子畫面要呈現什麼、何時取像、疊圖標記什麼
5. 不改的東西：第一段的節拍、動作、站位。真的需要改（例如要多一個步驟）先寫問題檔請使用者決定；使用者決定要改時，在 \`segment2.json\` 寫 \`scheduleChange\`：\`{ "summary": "一句話說明", "changes": ["要改的工序與動作，逐條"], "cycleBefore": 秒, "cycleAfter": 秒 }\`，提案確認卡會列出這項變更，使用者確認後開發才能照它改第一段（沒寫 \`scheduleChange\` 就一律不能改）
6. 假設與待確認事項（型號未定的標「示意」）

**\`.studio/plan/segment2.json\`**（開發角色照這份做）：

\`\`\`json
{
  "cabinet": { "center": [0, 0, 0], "size": [600, 900, 400], "panel": [500, 700] },
  "components": [
    { "id": "PLC1", "kind": "plc", "title": "設備 PLC", "size": [80, 90, 85], "role": "control", "category": "dc", "source": "PS1", "row": 1, "model": "示意" }
  ],
  "routes": [ { "name": "X 軸動力", "from": "D1", "to": "X 軸馬達", "via": "拖鏈 → 樑後側 → 腳柱 → 櫃頂接頭", "carrier": true } ],
  "cameras": [
    { "id": "CAM1", "purpose": "尺寸檢查", "sensor": [8.8, 6.6], "focal": 16, "workingDistance": 450, "fov": [248, 186], "at": [0, 0, 0], "aim": "down", "light": "環形光源", "trigger": "工件到位後 0.2 s" }
  ]
}
\`\`\`

\`kind\`、\`role\`、\`category\` 的可用值見 \`core/examples/segment2/README.md\`。裝在電盤外的裝置（現場接線盒、閥島、落地的控制箱）加 \`"free": true\`：不排進盤面圖，也不檢查是否在櫃內。
${components.includes('electrical') ? '\n' + ELECTRICAL_PROMPT + '\n' : ''}
另外寫一份元件表 \`.studio/plan/parts-segment2.json\`（使用者確認提案後，app 會把它匯入公司的元件資料庫）：列出第二段新增的採購元件（PLC、I/O、驅動器、安全元件、電源、相機、鏡頭、光源、視覺電腦等；線材與自製件不用列），格式如下。\`ref\` 是沿用的元件編號（查 \`.studio/parts-catalog.md\`）；資料庫沒有合用的就不要寫 \`ref\`，app 會新增成「待確認」的新元件。

\`\`\`json
{ "parts": [
  { "ref": "P-00132", "name": "工業相機", "qty": 2, "reason": "沿用：兩站各一台" },
  { "name": "環形光源", "brand": "", "model": "示意", "spec": "白光、外徑 90 mm", "category": "光源", "unit": "組", "qty": 2, "reason": "新元件：資料庫沒有合用的" }
] }
\`\`\`
需要使用者拍板的事（例如電盤放哪一側、相機數量、規格不清楚）寫成問題檔，一輪最多 4 題。
這一輪只寫 \`.studio/plan/\` 與 \`.studio/questions/\`，不要建立或修改網頁與程式檔。`,

  build2: () => `## 任務：第二段開發（電控、電盤、配線、相機）

依 \`.studio/plan/segment2.md\`、\`segment2.json\` 與 \`AGENTS.md\`「已拍板事項」，照 \`core/examples/segment2/README.md\` 的寫法完成第二段：

- 電控：\`web/js/electrical.js\`（參考 \`core/examples/segment2/segment2.js\`，import 改成 \`@core/…\`）：電盤櫃、背板元件表（\`component()\`）、穿板接頭、櫃內連線
- 外露線路與拖鏈：會動的軸用 \`carrier\`，在 \`apply(t)\` 設位置；固定線沿結構、地面或線槽走，不能懸空
- 相機與光源：\`core/models/camera.js\`；支架要接到結構上；相機線接到電盤
- 網頁：電控檢視器（⚡）、「電盤配線」視角（進入時剖視）、線材圖例、相機子畫面（\`renderCamera\`＋\`createVisionOverlay\` 疊圖，標「SIM／示意」），多台相機用 \`setSources\`
- \`project.js\` 的 \`verify.cables\` 宣告會動的機構與要讓開的零件（app 會做配線動態取樣）
- 側欄或面板加上電控與相機的說明（型號未定的標「示意」）
- 效能：電盤與線材會多出上千個零件。${BATCH_HINT}

**不能改第一段**：時間軸總長、事件、\`apply(t)\` 原有的狀態、會動物件的軌跡都要相同（可以新增欄位與會動的細節，例如拖鏈、光源亮度）；app 會比對第一段的排程指紋，不同就退回。唯一的例外是 \`segment2.json\` 的 \`scheduleChange\`（使用者確認提案時核准的排程變更）：照它改，而且只改它列的部分；app 會把排程差異交給審查核對，變更以外的改動（例如順手改了別的路徑或工序時間）會被列成必修。完成後跑快速檢查（含 \`electrical\`）並修到通過。app 檢查通過後會截圖，再把截圖交給你自我檢查一次。`,
};

// 第二段已核准的排程變更（segment2.json 的 scheduleChange）：一句話說明（確認卡、記錄用）
export function scheduleChangeText(sc) {
  if (!sc || typeof sc !== 'object') return String(sc || '');
  const head = sc.summary || sc.reason || [sc.step, sc.insert].filter(Boolean).join('：') || JSON.stringify(sc);
  const cyc = sc.cycleBefore != null && sc.cycleAfter != null ? `（節拍 ${sc.cycleBefore} → ${sc.cycleAfter} s）` : '';
  return head + cyc;
}

// 審查第二段時附上：已核准的排程變更＋app 比對到的排程差異，請審查角色核對差異都由這項變更解釋
export function scheduleReviewNote(sc, diff) {
  return ['', '', '## 已核准的第一段排程變更（核對）', '',
    '使用者確認第二段提案時核准了下面這項排程變更（`segment2.json` 的 `scheduleChange`，確認當時的版本）：', '',
    '```json', JSON.stringify(sc, null, 2), '```', '',
    diff ? [`app 比對第一段的排程指紋，差異摘要如下（完整在 \`.studio/segment2/schedule-diff.json\`）：`, '',
      ...(diff.summary?.length ? diff.summary : ['（摘要沒有事件層級的差異）']).map(x => `- ${x}`), '',
      '時間軸變長或變短時，固定比例取樣點上的軌跡都會跟著平移，這類差異本身不算問題。'].join('\n')
      : 'app 這次比對的排程指紋和第一段相同：變更可能還沒做。',
    '',
    '請核對：(1) 變更有照核准的內容做到（步驟、時間、節拍、畫面與側欄說明）；(2) 沒有變更以外的動作或時間改動（例如換了別的路徑、改了別的工序時間），有的話說明是不是為了這項變更必須做的。沒做到或有說不出理由的改動，列成必修（`target: "scene"`）。沒有必修時，app 會把目前的排程當成新的基準，之後的修改都要和它相同。',
  ].join('\n');
}

// 繪製次數太高時的第一步（2026-12-24：第二段電控讓 draw call 變 3 倍，開發與審查都沒想到 core 已有合併繪製，審查還要求站內自己寫一套）
const BATCH_HINT = 'draw call 太高時，先確認 `web/js/main.js` 有沒有接上 core 的合併繪製 `batchScene`（`core/ui/draw-batch.js`，寫法見 `core/README.md`「合併繪製」；會動的零件也能合併，不影響檢查），沒有就接上，不要在站內另寫合併程式。它不減少三角面：面數太高要降低管狀分段、簡化重複的小零件，或在看不到時不畫';
// 審查第二段時附上：和第一段結束時的效能比較（只警告，不擋流程）；超出預算的由審查角色判斷要不要列必修
//   cmp：comparePerf(第一段, 現在) 的結果；base／now：perf-check 的輸出（max、phoneFps）
export function perfReviewNote(cmp, base, now) {
  if (!base?.max || !now?.max) return '';
  const row = (label, k) => `| ${label} | ${base.max[k] ?? '—'} | ${now.max[k] ?? '—'} | ${base.max[k] ? (now.max[k] / base.max[k]).toFixed(2) + ' 倍' : '—'} |`;
  const warn = [...(cmp?.fails || []), ...(cmp?.notes || [])];
  return ['', '', '## 第二段效能（和第一段結束時比較，只供判斷）', '',
    '| 項目 | 第一段結束 | 目前 | 比例 |', '|---|---|---|---|',
    row('draw call（各視角最大）', 'calls'), row('三角面數（各視角最大）', 'triangles'), row('幾何數', 'geometries'),
    `| 手機幀率（fps） | ${base.phoneFps ?? '—'} | ${now.phoneFps ?? '—'} | ${base.phoneFps && now.phoneFps != null ? (now.phoneFps / base.phoneFps).toFixed(2) + ' 倍' : '—'} |`, '',
    warn.length ? ['超出預算（`studio.json` 的 `budget`，和補強守門用同一套）：', '', ...warn.map(x => `- ${x}`)].join('\n') : '沒有超出預算。', '',
    '數字來自 `core/tools/perf-check.mjs`（無頭瀏覽器、手機幀率是 CPU 降速 4 倍的量測）。app 只警告、不擋流程；請你判斷：效能明顯退步、手機會卡（例如幀率掉到 30 fps 以下）而且原因看得出來（例如電盤元件、線材沒有合併繪製）時，列成必修（`target: "scene"`），寫出原因與改法；可以接受的退步放進建議或摘要說明。',
    BATCH_HINT + '。',
  ].join('\n');
}

// 審查：看截圖、對照拍板事項與規則，輸出必修與建議補強
// 修改指令：使用者對已完成的專案（含本庫既有的站）下的一段要求
TASK.change = ({ request = '', lockSchedule = false }) => `## 任務：依使用者的要求修改

這個專案已經完成，使用者要求修改：

${request.split('\n').map(l => '> ' + l).join('\n')}

先讀 \`AGENTS.md\`（規格與已拍板事項）、\`README.md\` 與 \`web/js/\`，了解現在的做法，再照要求修改：

- 只改要求的部分，其他設備、動作、視角、面板維持原樣；要求和已拍板事項衝突時，寫問題檔問使用者，不要自己決定。
${lockSchedule ? '- **不能改節拍與動作**：時間軸總長、事件、\`apply(t)\` 原有的狀態、會動物件的軌跡都要和修改前相同（可以新增欄位與會動的細節）；app 會比對排程指紋，不同就退回。\n' : '- 可以改節拍與動作；改了的話同步更新側欄說明、\`layoutChecks()\` 與本站的 \`tools/verify.mjs\`。\n'}- 新的幾何不能撞到東西、不能和既有的面重合（scene 干涉、閃爍維持 0）；用得到 core 的模型與元件就用。
- 完成後跑快速檢查並修到通過；結束訊息列出改了哪些檔案、做了哪些假設。`;

TASK.review = ({ shots = [], refs = [], round = 1, segment = 1, request = '', components = ['3d'] }) => `## 任務：審查${request ? '修改後的' : segment === 2 ? '第二段（電控、電盤、配線、相機）' : '第一段'}成品（第 ${round} 次）
${request ? `\n這次審查的是依使用者要求修改後的結果。使用者的要求：\n\n${request.split('\n').map(l => '> ' + l).join('\n')}\n\n必修另外看：有沒有照要求做到、有沒有改到要求以外的東西。\n` : ''}

你是審查者，不是開發者：**不要修改任何專案檔案**，只寫審查結果。

請看下列截圖（用讀檔工具開啟圖片），並讀 \`AGENTS.md\` 的需求與「已拍板事項」、\`.studio/plan/proposal.md\`${segment === 2 ? '、`.studio/plan/segment2.md`／`segment2.json`、`core/examples/segment2/README.md`' : ''}、工作區規則，必要時讀 \`web/js/\` 的程式確認：

${shots.map(s => `- \`${s}\``).join('\n') || '- （沒有截圖）'}
${refs.length ? `\n使用者提供的參考資料（照片、圖面）：\n\n${refs.map(s => `- \`${s}\``).join('\n')}\n` : ''}
把結果寫成 \`.studio/reviews/review-${round}.json\`：

\`\`\`json
{
  "must": [
    { "id": "M1", "target": "scene", "issue": "違反了什麼（引用拍板事項或規則原文）", "evidence": "在哪裡看到（截圖檔名、檔案與函式）", "fix": "要怎麼改", "lesson": "給之後所有專案的一句通則（選填）" }
  ],
  "suggest": [
    { "id": "S1", "area": "材質｜細部幾何｜燈光｜鏡頭｜標籤｜其他", "item": "建議補強的具體內容", "priority": 1 }
  ],
  "summary": "一兩句總評"
}
\`\`\`

- **must（必修）只放違反已拍板事項、需求或工作區規則的問題**，例如順序做反、做了明講不做的東西、拍板的設備沒出現、畫面或檔案出現用戶名稱。外觀好不好看不算必修。
- 必修項的 **target**：\`scene\`（預設：要改網頁、程式或場景，交給修正角色）或 \`plan\`（場景不用動，只要改規劃文件：\`.studio/plan/\` 的提案、2D 配置資料、可行性分析、BOM，交給規劃角色；修正角色不能寫 \`.studio/plan/\`）。兩邊都要改的拆成兩項，各自寫清楚要改的地方。
- 必修項的 **lesson**：這個錯如果別的專案也可能犯，寫成一句通則（例如「夾爪閉合時不能和工件重疊，要留 1 mm 以上間隙」）；不要寫站名、用戶名稱、這個專案特有的尺寸或設備。只跟這個專案的拍板有關的就不寫。app 會把它累積到常見錯誤清單（\`.studio/lessons.md\`），之後的專案先看過。
- **suggest（建議補強）**只放外觀：材質、細部幾何（倒角、螺絲、溝槽、管線、標示）、燈光、鏡頭構圖、標籤樣式；不可以要求改節拍、動作或站位。priority 1 最重要、3 最次要，最多 15 項。有參考站的話，拿它們的細節水準當比較基準。
${components.includes('assess') && segment === 1 && !request ? ASSESS_REVIEW : ''}${segment === 1 && !request ? PHYSICS_REVIEW + PATTERN_REVIEW + LAYOUT_REVIEW : ''}${segment === 2 ? '- 第二段的必修另外看：提案列的電控元件、相機與光源有沒有做出來，位置與視野是否照提案；電盤是否擋到動線或門打不開；線路或相機懸空沒有固定；相機子畫面與疊圖有沒有呈現；第一段的內容有沒有被改壞。\n- 第二段的建議補強集中在電盤內部（線槽、標籤、端子）、線材（束帶、固定座、彎曲）、相機與光源外觀。\n' : ''}- 沒有問題就給空陣列。寫完檔案就結束。`;

// 渲染與細節補強：只改「看起來」，不改「做了什麼」
TASK.render = ({ items = [], focus = '', round = 1, segment = 1 }) => `## 任務：渲染與細節補強${segment === 2 ? ' B（第二段）' : ''}（第 ${round} 次）

依下列審查建議，提升場景的外觀：材質（\`MAT\`、\`finished()\`、貼圖）、細部幾何（倒角、螺絲、溝槽、管線、標示）、燈光（\`look\`、\`extraLights\`、陰影範圍）、鏡頭（視角構圖）、標籤樣式。core 的 \`geom/finish.js\`、\`hardware.js\`、\`surfaces.js\`、\`perforated.js\` 可以直接用。

${items.map(x => `- **${x.id}**［${x.area || '其他'}］${x.item}`).join('\n') || '- （審查沒有具體建議，請自行找出最影響觀感的 3～5 處補強）'}
${focus ? `\n這次的處理範圍：${focus}\n` : ''}
**硬性限制**（app 會在你結束後檢查，任何一項沒過都會退回給你）：

- 不能改節拍與動作：時間軸總長、事件、\`apply(t)\` 回傳的原有狀態、會動物件的軌跡都要和補強前相同（可以新增欄位與會動的細節，例如拖鏈）。不要改有名稱的會動物件的名稱。
- 不能改配置：\`layoutChecks()\` 的結果要相同。${segment === 2 ? '\n- 不能改電控元件表、相機位置與視野；electrical 檢查（元件、連線、接頭、配線取樣）要維持通過。' : ''}
- 新細節不能撞到東西，也不能和既有的面重合（scene 干涉、閃爍要維持 0）。
- 效能預算：三角面數不超過補強前的 1.5 倍、draw call 不超過 1.3 倍，手機幀率不能明顯下降。重複的細節用共用幾何或 InstancedMesh。${BATCH_HINT}。
- 完成後跑快速檢查並修到通過。`;

const failureText = c => c.failures.map(f => [`- **${f.check}**：${f.note}`, ...f.detail.slice(0, 25).map(d => `    ${d}`)].join('\n')).join('\n');

// 對話式修改（2026-11-14，B 項）：續接同一個開發工作階段，使用者一句一句說，每句改完只跑快速檢查（不審查、不補強）
export const chatTurnPrompt = (message, { lockSchedule = false } = {}) => [
  '使用者接著說：', '', message.split('\n').map(l => '> ' + l).join('\n'), '',
  '照上面的意思修改（規則和修改指令相同：只改提到的部分，和已拍板事項衝突就寫問題檔問；改了外觀、配置或動作就用 snap.mjs 拍來看）。' +
  (lockSchedule ? '**不能改節拍與動作**（app 會比對排程指紋）。' : ''),
  '完成後跑快速檢查並修到通過。結束訊息直接回覆使用者：一兩句說做了什麼、要他確認什麼；不用列檔案清單。'].join('\n');
export const chatFirstNote = '這是**對話式修改**的第一句：之後使用者會在同一個工作階段接著說，每句改完 app 只跑快速檢查。結束訊息直接回覆使用者（一兩句說做了什麼、要他確認什麼）。';

// 評估簡報的逐頁目視檢查（2026-11-14，G 項）：審查角色看每頁的圖片，寫 .studio/reviews/deck-<n>.json
TASK.deckReview = ({ pngs = [], n = 1 }) => `## 任務：評估簡報逐頁目視檢查

app 用資料庫的配置提案、可行性分析與成本表產生了評估簡報（公司樣板），每頁轉成一張圖片（用讀檔工具逐頁打開看）：

${pngs.map(p => `- \`${p}\``).join('\n')}

逐頁檢查下列問題，寫到 \`.studio/reviews/deck-${n}.json\`：

- **overflow**：文字超出框、被截斷、壓到頁尾色條或右上角標誌
- **overlap**：文字、表格、圖片互相重疊
- **empty**：一頁只有一兩行、或表格與清單是空的「（無）」「（提案未列）」
- **placeholder**：殘留假資料、TODO、XXX、英文欄位名稱
- **inconsistent**：同一個數字在不同頁不一致（總價、節拍、風險數），或和 \`AGENTS.md\`、配置提案矛盾
- **name**：出現用戶（客戶）名稱

\`\`\`json
{
  "issues": [
    { "slide": 3, "kind": "overflow", "where": "右欄第 2 點", "text": "頁面上的原文（前 30 字）", "fix": "content", "suggestion": "把站位配置的第 2 點縮到 30 字以內" }
  ],
  "summary": "一兩句總評"
}
\`\`\`

- \`fix\` 寫 \`content\`（改評估資料的文字或數字就能修，例如描述太長、數字矛盾）或 \`layout\`（版面產生器的問題，資料再短也修不好）。步驟流程與步驟特寫頁的文字和圖來自站的 \`deck-steps.json\`，不是評估資料：有問題一律寫 \`layout\`，並在 \`suggestion\` 寫明是第幾步、要改什麼。
- 只報看得到的問題，外觀好不好看不算；沒有問題就給空陣列。這一輪只寫 \`.studio/reviews/\`，寫完就結束。`;

// 評估簡報有內容問題：規劃角色修改評估資料（app 已把資料庫的最新版寫回 .studio/plan/）
TASK.deckRevise = ({ issues = [] }) => `## 任務：依簡報檢查修改評估資料

app 用 \`.studio/plan/\` 的評估資料（\`proposal.md\`、\`feasibility.md\`、\`feasibility.json\`、\`bom.json\`，已寫回資料庫的最新版）產生評估簡報，目視檢查發現下列內容問題：

${issues.map(i => `- 第 ${i.slide} 頁（${i.kind}）${i.where || ''}：${i.text || ''} → ${i.suggestion || '請修正'}`).join('\n')}

只改造成這些問題的文字：描述太長就精簡（意思不變，條列每點 40 字以內），數字矛盾就以 \`AGENTS.md\` 與配置提案為準改一致；結論（verdict）、成本金額與元件不要改，除非問題就是它們。格式照原本的規劃任務。改完就結束，app 會重新匯入並產生簡報。`;

// 審查的必修項只要改規劃文件（target: plan）：規劃角色修改 .studio/plan/（評估資料已寫回資料庫的最新版），場景不動
TASK.reviewRevise = ({ items = [], assess = false }) => `## 任務：依審查必修修改規劃文件

第一段已經做好，審查發現下列問題要改的是 \`.studio/plan/\` 的規劃文件（場景不用動，修正角色不能寫這裡）：

${items.map(m => `- **${m.id}** ${m.issue || ''}${m.evidence ? `\n  - 依據：${m.evidence}` : ''}${m.fix ? `\n  - 要怎麼改：${m.fix}` : ''}`).join('\n')}

照上面改，讓規劃文件和做好的場景一致：${assess ? '`proposal.md`、`feasibility.md`、`feasibility.json`、`bom.json` 是資料庫目前的版本（使用者可能在介面上改過，以它為準）；' : '`proposal.md`；'}有 \`layout2d.json\` 的話設備的位置、尺寸照場景的程式（app 會重新檢查並重畫 \`layout2d.svg\`）。只改這些問題相關的內容，格式照原本的規劃任務${assess ? '（bom.json 沒要求改的行原樣保留，特別是 part_version、unit_price、currency、note、no_scene；不要自己加總成本）' : ''}；不要改已拍板的事，真的要改的寫問題檔。只寫 \`.studio/plan/\` 與 \`.studio/questions/\`，改完就結束。`;

// 指定任務（不照角色名稱挑）：簡報檢查用審查角色、簡報修改用規劃角色
export const taskPrompt = (role, task, ctx) => [header({ ...ctx, role }), handoff(ctx), TASK[task](ctx)].join('\n\n');

export function rolePrompt(role, ctx) {
  const key = ctx.segment === 2 && TASK[role + '2'] ? role + '2' : role;   // 第二段有自己的規劃與開發任務
  if (!TASK[key]) throw new Error(`角色 ${role} 尚未提供提示`);
  return [header({ ...ctx, role }), handoff(ctx), TASK[key](ctx)].join('\n\n');
}

// 續接：使用者回答問題後
export const answersPrompt = (answers, ctx) => [
  '使用者回答了你的問題：', '', formatAnswers(answers), '',
  ctx?.violations?.length ? handoff(ctx) : '',
  '請依回答繼續原本的任務；如果還有必須由使用者決定的事，再寫問題檔後結束。',
].filter(Boolean).join('\n');

// 續接：同一個修正工作階段的下一輪
export const fixAgainPrompt = (check, ctx) => [
  ctx?.violations?.length ? handoff(ctx) : '',
  `app 重新執行檢查，仍有問題：`, '', failureText(check), '', '請繼續修正，修完跑快速檢查確認。',
].filter(Boolean).join('\n');

// 審查的必修項交給修正角色
export const mustFixPrompt = (must, ctx) => [
  rolePromptHeader(ctx),
  '## 任務：修正審查發現的必修問題', '',
  '審查者比對已拍板事項與規則後，發現以下問題，請逐項修正（不要順便做外觀補強）：', '',
  ...must.map(m => `- **${m.id}**：${m.issue}\n  依據／位置：${m.evidence || '—'}\n  建議改法：${m.fix || '—'}`), '',
  '修完跑快速檢查並修到通過。',
].join('\n');
const rolePromptHeader = ctx => [header({ ...ctx, role: 'fix' }), handoff(ctx)].join('\n\n');

// 補強沒過守門檢查時回送同一個補強工作階段
export const renderGuardPrompt = (fails, ctx) => [
  ctx?.violations?.length ? handoff(ctx) : '',
  '補強後的守門檢查沒有通過，請修正以下問題（保留其他補強成果）：', '',
  ...fails.map(f => `- ${f}`), '',
  '修完跑快速檢查確認。',
].filter(Boolean).join('\n');

// 使用者要求部分退回
export const renderRevisePrompt = (text, ctx) => [
  ctx?.violations?.length ? handoff(ctx) : '',
  `使用者看過補強前後對照，要求調整：\n\n${text}\n\n其餘補強保留。改完跑快速檢查確認，硬性限制同前。`,
].filter(Boolean).join('\n');

// 自我檢查（開發後、審查前）：同一個開發工作階段看自己成品的截圖，修掉明顯不對或粗糙的地方。
// fresh：沒有續接到開發的工作階段（換了 CLI 或認證方式）時，前面補上共通開頭與交接摘要
export function selfReviewPrompt(ctx) {
  const { shots = [], pass = 1, total = 1, segment = 1, fresh = false, references = [] } = ctx, seg2 = segment === 2;
  const items = seg2 ? [
    '- `segment2.json` 列的電控元件、電盤、相機與光源沒做出來，或位置、朝向和提案不同',
    '- 線路、拖鏈、相機或支架懸空沒有固定，穿進別的設備；電盤擋到動線或門打不開',
    '- 相機子畫面、疊圖、電控檢視器沒有呈現，或標籤、側欄說明和畫面對不上',
  ] : [
    '- 提案列的設備、工件、治具沒做出來，或數量、位置、朝向和提案不同',
    '- 零件懸空沒有支撐、穿進別的設備、比例明顯不對',
    '- 看起來很空或很粗糙的區域：只有方塊、該有的機架、外罩、輸送與管線細節沒做',
    '- 工站沒有標籤、側欄說明和畫面對不上、預設視角看不到重點',
  ];
  const head = fresh ? [header({ ...ctx, role: 'build' }), handoff(ctx)]
    : [ctx.violations?.length ? handoff(ctx) : '', references.length ? referencesText(references, ctx.J) : ''].filter(Boolean);
  return [
    ...head.flatMap(x => [x, '']),
    `## 任務：自我檢查${seg2 ? '（第二段）' : ''}（第 ${pass}/${total} 次）`, '',
    `你的${seg2 ? '第二段' : '第一段'}開發通過了 app 的檢查。下面是 app 剛拍的成品截圖，用讀檔工具逐張開啟來看：`, '',
    ...(shots.length ? shots.map(s => `- \`${s}\``) : ['- （沒有截圖）']), '',
    `對照 \`.studio/plan/${seg2 ? 'segment2.md' : 'proposal.md'}\`${seg2 ? '、`segment2.json`' : ''}、\`AGENTS.md\` 的需求與「已拍板事項」${references.length ? '，以及參考站的完成度' : ''}，找出明顯不對或看起來粗糙的地方並修正，例如：`, '',
    ...items, '',
    '- **不要改使用者決定的事**：`AGENTS.md`「已拍板事項」與確認過的提案（站位、選型、流程）照舊；真的需要改就寫問題檔。',
    '- 這一輪不是外觀補強：材質、燈光、倒角這類細部美化之後有補強角色處理，這裡只修明顯的缺漏與錯誤。',
    seg2 ? '- **不能改第一段**：時間軸總長、事件、`apply(t)` 原有的狀態、會動物件的軌跡都要相同；app 會比對第一段的排程指紋，不同就退回。`segment2.json` 有 `scheduleChange`（使用者核准的排程變更）時，只照它改。'
      : '- 改到節拍或動作的話，同步更新側欄說明、`layoutChecks()` 與 `tools/verify.mjs`。',
    '- 改完跑快速檢查並修到通過。結束訊息條列：看到哪些問題、改了什麼；畫面沒有要改的就直接說沒有。',
  ].join('\n');
}

// 問題檔格式錯誤時回送
export const invalidQuestionsPrompt = invalid => [
  '你寫的問題檔格式有誤，app 無法顯示給使用者：', '',
  ...invalid.map(x => `- \`.studio/questions/${x.file}\`：${x.errors.join('；')}`), '',
  '請依工作區 AGENTS.md「問題檔」的格式修正後結束。',
].join('\n');
