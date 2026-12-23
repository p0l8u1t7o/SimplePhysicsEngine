// 電路圖接進第二段（3D工作室內部產品化 B1）：專案組成有「電路圖」（electrical）時，
//   第二段規劃的 segment2.json 另外寫 electrical（手臂與控制器、通訊交握、安全、軸、I/O）；
//   第二段完成後 app 把 segment2.json 轉成 docs/electrical/circuit-data.json（格式和本庫 5 站共用的 tools/circuit-drawings 相同），
//   跑 render.py（A3 PDF＋SVG 圖冊）與 verify.py（頁數、元件、軸、I/O 都有出現、文字不重疊），再寫 I/O 表 xlsx。
//   站有設計資料（web/machine.json 的 devices）時不讀 segment2.json，改由設計資料產生（lib/design.mjs；圖面只畫設計裡有的東西）。
//   Python 與 reportlab、pypdf 沒裝時只寫 circuit-data.json 與 I/O 表，並回報原因（和簡報樣板的做法相同）。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO, readJson, writeJson } from './util.mjs';
import { writeXlsx } from './xlsx-write.mjs';
import { LINK_KINDS } from '../../core/machine/schema.js';
import { designOf, designPlan, designCheck } from './design.mjs';

// render.py 的電源、安全與 I/O 頁會引用這些代號（本庫 5 站的慣例）；缺了只提醒
export const STANDARD_IDS = { QS1: '總電源隔離開關', QF1: '控制支路保護', QF2: '動力支路保護', PS1: '24 VDC 電源', K1: '監控接觸器', PLC1: '設備 PLC', IO1: '現場 I/O' };
// render.py 的電源與安全頁認得的新增候選代號（加 * 畫出）：QF3 輔助電源支路、K2 第二監控接觸器
export const CANDIDATE_IDS = ['QF3', 'K2'];
// render.py 依程式碼走特殊版面的代號：產生的代號要避開
const RESERVED_CODES = new Set(['WPM', 'DEP', 'PCB']);
const text = v => v == null ? '' : String(v).trim();
const isArr = Array.isArray;
const COMMON_NOTES = [
  '所有 X 端子、DI/DO 點序與 W 線號為本圖規劃代號，不是已選 PLC／原廠接頭腳位。',
  '現場 AC 電壓、相數、短路容量與接地系統待確認；不以圖上線數推定供電制式。',
  '安全回路只呈現功能架構，實際停止類別、安全等級與元件須依風險評估另行設計與驗證。',
  '元件尺寸取自 3D 的電盤規劃；型號未定的標「示意」，以最終選型與原廠資料為準。',
  '本圖由 3D工作室依第二段提案自動產生，是工程規劃圖，不是施工放行圖。',
];

const DESIGN_NOTES = [...COMMON_NOTES.slice(0, 3), '本圖由 3D工作室依設計資料（web/machine.json）自動產生，是工程規劃圖，不是施工放行圖；要改內容時改設計資料再重產。'];

// 專案代號（圖框與檔名用）：名稱的英數字取前 4 個大寫；避開保留代號
export function projectCode(id) {
  let c = String(id).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 4) || 'PRJ';
  if (RESERVED_CODES.has(c)) c += 'X';
  return c;
}

// segment2.json 的電控資料檢查：{ errors, warnings }（required：專案組成有 electrical）
export function checkElectrical(seg2, { required = false } = {}) {
  const errors = [], warnings = [], bad = required ? errors : warnings;
  if (!seg2 || typeof seg2 !== 'object') { bad.push('沒有 segment2.json，或不是 JSON'); return { ok: !errors.length, errors, warnings }; }
  const comps = isArr(seg2.components) ? seg2.components : [], e = seg2.electrical;
  if (!comps.length) bad.push('segment2.json 的 components 是空的（電盤元件）');
  const ids = new Set();
  comps.forEach((c, i) => {
    const at = `components 第 ${i + 1} 項${text(c?.id) ? `（${c.id}）` : ''}`;
    if (!text(c?.id) || !text(c?.title) || !text(c?.kind)) errors.push(`${at} 要有 id、title、kind`);
    if (!isArr(c?.size) || c.size.length !== 3 || !c.size.every(v => Number(v) > 0)) errors.push(`${at} 的 size 要是 [寬, 高, 深]（mm）`);
    if (ids.has(c?.id)) errors.push(`${at} 的 id 重複`);
    ids.add(c?.id);
  });
  if (!e) { bad.push('segment2.json 沒有 electrical（電路圖用：robot、control、links、safety、axes、io）'); return { ok: !errors.length, errors, warnings }; }
  const io = isArr(e.io) ? e.io : [], axes = isArr(e.axes) ? e.axes : [];
  if (e.io !== undefined && !isArr(e.io)) errors.push('electrical.io 要是陣列');
  if (e.axes !== undefined && !isArr(e.axes)) errors.push('electrical.axes 要是陣列');
  const sig = new Set();
  io.forEach((r, i) => {
    const at = `electrical.io 第 ${i + 1} 項${text(r?.signal) ? `（${r.signal}）` : ''}`;
    if (!/^(DI|DO|AI|AO)\d{2,3}$/.test(text(r?.signal))) errors.push(`${at} 的 signal 要是 DI00、DO01、AI00 這種格式`);
    if (!text(r?.function)) errors.push(`${at} 要寫 function（用途）`);
    if (sig.has(r?.signal)) errors.push(`${at} 的 signal 重複`);
    sig.add(r?.signal);
  });
  const ax = new Set();
  axes.forEach((a, i) => {
    const at = `electrical.axes 第 ${i + 1} 項${text(a?.id) ? `（${a.id}）` : ''}`;
    if (!text(a?.id) || !text(a?.title)) errors.push(`${at} 要有 id 與 title`);
    if (ax.has(a?.id)) errors.push(`${at} 的 id 重複`);
    ax.add(a?.id);
  });
  if (!io.length) bad.push('electrical.io 是空的（電路圖的 I/O 頁與 I/O 表靠它）');
  (e.links || []).forEach((l, i) => { if (!(isArr(l) ? l.length >= 3 : text(l?.from) && text(l?.to))) errors.push(`electrical.links 第 ${i + 1} 項要有 from、to、signals`); });
  const odd = (isArr(e.candidates) ? e.candidates : []).map(text).filter(c => c && !CANDIDATE_IDS.includes(c));
  if (odd.length) warnings.push(`electrical.candidates 只認 ${CANDIDATE_IDS.join('、')}（${odd.join('、')} 不會畫出來；其他新增項寫進 components 或 added）`);
  const miss = Object.keys(STANDARD_IDS).filter(k => !ids.has(k));
  if (miss.length && !e.design) warnings.push(`電盤元件建議用本庫電路圖的慣例代號（缺 ${miss.join('、')}）：電源、安全與 I/O 頁會引用它們`);
  return { ok: !errors.length, errors, warnings };
}

// 背板分列：row（1 起）由上往下排在端子排下方。free: true 是裝在櫃外的裝置（現場接線盒、閥島、落地控制箱），不排進盤面；元件表照列
function panelRows(all, ph) {
  const comps = all.filter(c => c.free !== true);
  const rows = [...new Set(comps.map(c => Number(c.row) || 1))].sort((a, b) => a - b);
  const top = ph * 0.3 - 50, span = top + ph * 0.42;
  return rows.map((r, i) => ({ y: Math.round(top - span * (i + 0.5) / rows.length),
    items: comps.filter(c => (Number(c.row) || 1) === r).map(c => ({ id: c.id, kind: c.kind, title: c.title, size: c.size.map(Number), role: c.role || '', description: c.description || c.note || '',
      source: c.source ?? null, category: c.category || '', model: c.model || '示意' })) }));
}

// segment2.json → circuit-data.json（render.py 的格式）
export function circuitData(seg2, { id, title, date = new Date().toLocaleDateString('sv'), revision = 'P01' } = {}) {
  const e = seg2.electrical || {}, comps = isArr(seg2.components) ? seg2.components : [];
  const [pw, ph] = isArr(seg2.cabinet?.panel) ? seg2.cabinet.panel.map(Number) : [600, 800];
  const n = { DI: 0, DO: 0, AI: 0, AO: 0 };
  const io = (e.io || []).map(r => {
    const kind = text(r.signal).slice(0, 2);
    n[kind] = (n[kind] || 0) + 1;
    return { signal: text(r.signal), terminal: text(r.terminal) || `X${kind}:${String(n[kind]).padStart(2, '0')}`, wire: text(r.wire) || `W-${text(r.signal)}`, function: text(r.function), circuit: text(r.circuit) || '24 V 現場訊號（選型假設）', ...(e.design ? { device: text(r.device), to: text(r.to) } : {}) };
  });
  const links = (e.links || []).map(l => isArr(l) ? l.slice(0, 3).map(text) : [text(l.from), text(l.to), text(l.signals || l.signal || '')]);
  const cams = isArr(seg2.cameras) ? seg2.cameras : [];
  return {
    project: id, code: projectCode(id), title: text(title) || id, revision, date, status: '工程規劃電路圖 / 非施工放行版',
    plan: e.design ? 'web/machine.json' : '.studio/plan/segment2.md', ...(e.design ? { design: e.design } : {}), robot: e.robot ?? null, control: text(e.control) || (comps.find(c => c.kind === 'plc') ? `${comps.find(c => c.kind === 'plc').id} 規劃平台` : '待選'),
    links, guards: text(e.safety?.guards ?? e.guards) || '防護門與急停：方案待確認',
    aux: text(e.aux) || (cams.length ? `${cams.map(c => c.id).join('、')}：依原廠電源設計` : '周邊設備依原廠電源設計'),
    // render.py 至少要一條 notes
    notes: (n => n.length ? n : ['假設與待確認事項見第二段提案（.studio/plan/segment2.md）。'])((e.notes || []).map(text).filter(Boolean)),
    added: (e.added || []).map(text).filter(Boolean),
    // 圖面上加 * 的新增候選代號（例如 QF3、K2）：明確寫空清單，render.py 才不會套用舊站固定畫的 QF3、K2
    candidates: CANDIDATE_IDS.filter(c => isArr(e.candidates) && e.candidates.map(text).includes(c)),
    components: comps.map(c => ({ id: c.id, title: c.title, model: c.model || '示意', role: c.description || c.note || c.role || '' })),
    references: (e.references || []).filter(r => isArr(r) && r.length >= 2).map(r => [text(r[0]), text(r[1])]),
    sources: e.design ? ['web/machine.json'] : ['.studio/plan/segment2.md', '.studio/plan/segment2.json'],
    common_notes: e.design ? DESIGN_NOTES : COMMON_NOTES,
    axes: (e.axes || []).map(a => ({ id: text(a.id), title: text(a.title), model: text(a.model) || '示意', role: text(a.role || a.description) || '軸功率、編碼器與煞車選型待確認。' })),
    // 驅動回路頁的運動命令來源與註記：明確寫出，render.py 才不會套用舊站固定的 EC1 與 Z 軸音圈說明
    drive_command: `${comps.find(c => c.id === 'EC1')?.id || comps.find(c => c.kind === 'plc')?.id || 'PLC1'} / 運動命令`,
    drive_notes: ['CMD 與安全線使用不同線束／端口；SAFE* 型式由最終驅動器及停止方案確認。', '抱閘、防墜及停止策略需依機構與驅動器規格補齊。'],
    io,
    drawing_style: { format: 'A3 landscape / coordinate frame', logo: 'TESTCODE', drawn_by: '3D工作室', designed_by: '待確認', checked_by: '待確認', approved_by: '待確認' },
    // 設計資料沒有寫電盤尺寸：不畫盤面配置，不自己假設一個電盤
    panels: comps.some(c => c.free !== true) && !e.design ? [{ profile: projectCode(id).toLowerCase(), width: pw, height: ph, rows: panelRows(comps, ph) }] : [],
  };
}

// I/O 表 xlsx：I/O、軸、電盤元件三個工作表
export function ioWorkbook(cd) {
  const H = v => ({ v, s: 'head' }), D = cd.design, name = i => { const d = D.devices.find(x => x.id === i); return d ? `${i} ${d.name}` : i; }, mark = x => x.existing ? '既有' : '新增';
  if (D) return writeXlsx([
    { name: 'I/O', cols: [10, 24, 12, 14, 40, 28, 44], freeze: 'A2', rows: [['信號', '控制器', '端子', '線號', '用途', '現場裝置', '回路／備註'].map(H), ...cd.io.map(r => [r.signal, name(r.device), r.terminal, r.wire, r.function, r.to ? name(r.to) : '', r.circuit])] },
    { name: '接線', cols: [12, 12, 30, 30, 50, 34, 8], freeze: 'A2', rows: [['線號', '種類', '起點', '終點', '訊號', '線材', '狀態'].map(H), ...D.links.map(l => [l.id, LINK_KINDS[l.kind], name(l.from), name(l.to), l.signals, l.cable, mark(l)])] },
    { name: '軸與致動器', cols: [16, 34, 24, 20, 12, 8], freeze: 'A2', rows: [['代號', '用途', '型式', '行程', '最高速度', '狀態'].map(H), ...D.axes.map(a => [a.id, a.title, a.drive, a.range, a.speed, mark(a)])] },
    { name: '裝置', cols: [10, 34, 34, 8], freeze: 'A2', rows: [['代號', '名稱', '型號／元件編號', '狀態'].map(H), ...D.devices.map(d => [d.id, d.name, d.model, mark(d)])] },
  ]);
  return writeXlsx([
    { name: 'I/O', cols: [10, 12, 14, 36, 40], freeze: 'A2', rows: [['信號', '端子', '線號', '用途', '回路／型式'].map(H), ...cd.io.map(r => [r.signal, r.terminal, r.wire, r.function, r.circuit])] },
    { name: '軸', cols: [10, 24, 24, 50], freeze: 'A2', rows: [['代號', '名稱', '型號', '說明'].map(H), ...cd.axes.map(a => [a.id, a.title, a.model, a.role])] },
    { name: '電盤元件', cols: [10, 24, 28, 50], freeze: 'A2', rows: [['代號', '名稱', '型號', '說明'].map(H), ...cd.components.map(c => [c.id, c.title, c.model, c.role])] },
  ]);
}

// 電控元件與成本表：segment2 元件標了元件編號（ref）卻不在 BOM 的，回傳提醒
export function electricalBomGaps(seg2, bomLines = []) {
  const codes = new Set(bomLines.map(l => l.code).filter(Boolean));
  return (seg2?.components || []).filter(c => /^P-\d+$/.test(text(c.ref)) && !codes.has(c.ref)).map(c => `${c.id}「${c.title}」引用 ${c.ref}，成本表沒有這個元件`);
}

// 不加 -I：render.py 要從腳本資料夾載入 cad_sheets.py（腳本是本庫自己的，不是外部資料）
const py = (python, script, args) => spawnSync(python, [join(REPO, 'tools', 'circuit-drawings', script), ...args],
  { encoding: 'utf8', windowsHide: true, cwd: join(REPO, 'tools', 'circuit-drawings'), env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, timeout: 300000 });

// 產生電路圖：回傳 { ok, data, xlsx, pdf, pages, errors, warnings }；python：VS3D_PYTHON 或 python
export function buildCircuit(J, { title = '', python = process.env.VS3D_PYTHON || 'python', bomLines = null, log = () => {} } = {}) {
  const m = designOf(J), seg2 = m ? designPlan(m) : readJson(join(J.plan, 'segment2.json'), null), warnings = [];
  const chk = checkElectrical(seg2, { required: true });
  if (!chk.ok) return { ok: false, errors: chk.errors, warnings: chk.warnings };
  warnings.push(...chk.warnings);
  if (m) warnings.push(...designCheck(m, { lines: bomLines }).filter(f => f.id !== 'design-circuit').map(f => `${f.topic}：${f.message}`));
  else if (bomLines) warnings.push(...electricalBomGaps(seg2, bomLines));
  const dir = join(J.dir, 'docs', 'electrical'); mkdirSync(dir, { recursive: true });
  const cd = circuitData(seg2, { id: J.id, title }), data = join(dir, 'circuit-data.json'), xlsx = join(dir, `${J.id}-IO表.xlsx`);
  writeJson(data, cd);
  writeFileSync(xlsx, ioWorkbook(cd));
  const out = { ok: true, data, xlsx, pdf: null, pages: 0, errors: [], warnings };
  const r = py(python, 'render.py', ['--data', data]);
  if (r.error) { warnings.push(`執行 Python 失敗（${r.error.code || r.error.message}）：需要 Python 與 reportlab、pypdf（requirements.txt）；這次只寫了 circuit-data.json 與 I/O 表`); return out; }
  const pages = +((r.stdout.match(/(\d+) pages;/) || [])[1] || 0);
  if (r.status !== 0 && !pages) { out.ok = false; out.errors.push(`電路圖產生失敗：${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`); return out; }
  if (/layout issues found/i.test(r.stderr + r.stdout) || r.status !== 0) warnings.push('render.py 回報版面問題（文字超出或表格太長），見 TEMP/circuit-review/layout-checks.json');
  out.pdf = join(J.dir, 'docs', 'circuit-diagrams.pdf'); out.pages = pages;
  const v = py(python, 'verify.py', ['--data', data]);
  const res = readJson(join(dir, 'verification.json'), null);
  if (!res) { out.ok = false; out.errors.push(`電路圖檢查沒有結果：${(v.stderr || v.stdout).trim().split('\n').slice(-2).join(' ')}`); return out; }
  out.errors.push(...res.errors);
  if (res.text_overlap_candidates?.length) warnings.push(`文字重疊候選 ${res.text_overlap_candidates.length} 處（${res.text_overlap_candidates.slice(0, 3).map(o => `${o.page}：${o.a}／${o.b}`).join('；')}），要目視確認`);
  out.ok = !out.errors.length;
  log(`  電路圖：${pages} 頁、元件 ${res.components}、軸 ${res.axes}、I/O ${res.io_points}${out.ok ? '，檢查通過' : `，${out.errors.length} 個問題`}`);
  return out;
}

// 提示用：segment2.json 的 electrical 範例
export const ELECTRICAL_PROMPT = `這個專案的組成有「電路圖」：\`segment2.json\` 另外寫 \`electrical\`，第二段完成後 app 會產生 A3 電路圖冊（\`docs/circuit-diagrams.pdf\`）與 I/O 表 xlsx。電盤元件的代號照慣例：${Object.entries(STANDARD_IDS).map(([k, v]) => `${k}（${v}）`).join('、')}；元件有元件編號的寫 \`ref\`（成本表要有同一個元件）。

\`\`\`json
"electrical": {
  "robot": "VS-068 / RC8A",
  "control": "PLC1 / 規劃平台",
  "links": [{ "from": "PLC1", "to": "SW1 → RC1", "signals": "任務、Ready、Busy、Done、Fault" }],
  "safety": { "guards": "GS1 防護門雙通道、ES1 急停" },
  "aux": "IPC1、CAM1：依原廠電源設計",
  "axes": [{ "id": "X1", "title": "X 軸伺服驅動", "model": "示意", "role": "伺服功率級與回授；功率、煞車待確認" }],
  "io": [{ "signal": "DI00", "function": "載盤進站到位", "circuit": "24 V PNP 三線感測器（選型假設）" },
         { "signal": "DO00", "function": "止擋氣缸伸出", "circuit": "24 V 電磁閥線圈" }],
  "notes": ["力覺訊號送原廠力控介面，不接一般 DI"],
  "added": ["QF3 輔助電源支路：配線規劃新增項，需同步成本表"],
  "candidates": ["QF3"]
}
\`\`\`
I/O 每一點都要列（感測器、氣缸、指示燈、交握），signal 不重複；端子與線號不用寫，app 會依序編。\`added\` 是相對 3D 與成本表新增的規劃項（寫進圖冊說明）；\`candidates\` 是還沒列進 components、要在電源與安全頁以 \`*\` 標出的候選代號，只認 QF3（輔助／儀器電源支路）與 K2（第二監控接觸器），沒有就省略。`;
