// 評估簡報與成本表（2026-11-14 拍板，core/SITE-RULES.md「評估簡報與成本表」）：
//   新站完成第一段後，在開發機上把可行性評估與成本分析寫到站的 docs/assessment/（不進版控）：
//     <站>-評估簡報-<日期>.pptx   公司簡報樣板（zqdeck，Python＋python-pptx），內容由資料庫的提案、可行性分析、成本表、AOI 方案與 3D 截圖組成
//     <站>-成本表-<日期>.xlsx     和介面「成本表」分頁匯出的相同（cost-xlsx.mjs）
//   部署版維持 2026-10-06 的拍板：下載時才產生、不留在主機（呼叫端判斷，這裡只負責產生）。
//   公司樣板只留本機、不進版控：VS3D_DECK_KIT 指定的資料夾，或 ~/.claude/skills 底下的 zq-work-deck
//   （裡面要有 assets/template.pptx 與 scripts/zqdeck.py）；找不到就只產生 xlsx 並回報原因。
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { STUDIO, readJson, readText } from './util.mjs';
import { reportData } from './report.mjs';
import { costWorkbook } from './cost-xlsx.mjs';
import { redactNames, readClientNames, readProjectNames } from './workspace.mjs';
import { componentsOf } from './assess.mjs';

const KIT_OK = d => d && existsSync(join(d, 'assets', 'template.pptx')) && existsSync(join(d, 'scripts', 'zqdeck.py'));
// 公司樣板的位置；找不到回傳 null
export function findDeckKit(env = process.env) {
  if (env.VS3D_DECK_KIT) return KIT_OK(env.VS3D_DECK_KIT) ? env.VS3D_DECK_KIT : null;
  const root = join(homedir(), '.claude', 'skills'), found = [];
  const walk = (d, depth) => {
    if (depth > 4 || !existsSync(d)) return;
    for (const n of readdirSync(d)) {
      const f = join(d, n);
      try { if (!statSync(f).isDirectory()) continue; } catch { continue; }
      if (n === 'zq-work-deck' && KIT_OK(f)) found.push(f); else walk(f, depth + 1);
    }
  };
  walk(root, 0);
  // 同步的 skill 可能有好幾份：取樣板最新的一份（決定性：同時間依路徑）
  return found.sort((a, b) => statSync(join(b, 'assets', 'template.pptx')).mtimeMs - statSync(join(a, 'assets', 'template.pptx')).mtimeMs || a.localeCompare(b))[0] || null;
}

// Markdown 的章節 → { 標題: [條列文字] }；拿掉粗體、行內程式碼、連結等標記（簡報不轉 Markdown）
const plain = s => String(s).replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim();
//   H1 是文件標題（「配置提案：…（第 2 版）」），不算章節，底下到第一個 H2 前的文字也不收；表格的表頭列（下一行是 |---|）不收
export function mdSections(md) {
  const out = {}; let cur = null, inTable = false, first = -1;
  for (const raw of String(md || '').split(/\r?\n/)) {
    const h = /^(#{1,4})\s+(.*)$/.exec(raw);
    if (h) { inTable = false; cur = h[1].length === 1 ? null : plain(h[2]).replace(/^\d+[.、]\s*/, ''); if (cur) out[cur] = []; continue; }
    if (!cur || !raw.trim()) { inTable = false; continue; }
    if (/^\s*\|?\s*:?-{3,}/.test(raw)) { if (inTable && first === out[cur].length - 1) out[cur].pop(); first = -1; continue; }
    if (/^\s*\|/.test(raw)) {   // 表格列併成一行
      out[cur].push(raw.split('|').slice(1, -1).map(c => plain(c)).filter(Boolean).join('：'));
      first = inTable ? -1 : out[cur].length - 1; inTable = true; continue;
    }
    inTable = false;
    out[cur].push(plain(raw));
  }
  return out;
}
// 文件標題（「配置提案」「可行性分析」）不算章節，避免「配置」先撞到標題
const pick = (secs, re, n = 6) => (Object.entries(secs).find(([k]) => re.test(k) && !/提案$|可行性分析$|評估報告$/.test(k))?.[1] || []).filter(Boolean).slice(0, n);
const clip = (s, n = 70) => (s = String(s ?? '')).length > n ? s.slice(0, n - 1) + '…' : s;

// 簡報放 4 張截圖：shots.mjs 的檔名是 <視角>@<秒>.png；全景 iso 優先（取最後一張，設備都在動作中），每個視角一張
//   map- 開頭的視角是「取像對照」的配圖（mapShots），不算在這 4 張
const viewOf = p => basename(p, '.png').replace(/@[\d.]+$/, '');
//   labels：視角 id → 中文名稱（站的 web/index.html 的視角按鈕，見 viewLabels）；沒有的照 id
export function pickShots(paths, n = 4, labels = {}) {
  const byView = new Map();
  for (const p of [...paths].sort()) if (!viewOf(p).startsWith('map-')) byView.set(viewOf(p), p);      // 同一個視角留時間最晚的（依檔名排序）
  const views = [...byView.keys()].sort((a, b) => (b === 'iso') - (a === 'iso') || a.localeCompare(b));
  return views.slice(0, n).map(v => ({ path: byView.get(v), caption: labels[v] || v }));
}
// 站的視角名稱：web/index.html 的 <button data-view="iso">全景</button>
export function viewLabels(J) {
  const html = readText(join(J.dir, 'web', 'index.html')), out = {};
  for (const m of html.matchAll(/data-view="([\w-]+)"[^>]*>([^<]+)</g)) out[m[1]] = m[2].trim();
  return out;
}

export function mapShots(paths, n = 3) {
  const byView = new Map();
  for (const p of [...paths].sort()) if (viewOf(p).startsWith('map-')) byView.set(viewOf(p), p);
  return [...byView.keys()].sort().slice(0, n).map(v => ({ path: byView.get(v), caption: v.slice(4).replace(/^st(\d+)$/, '站 $1') }));   // 截圖檔名只留 ASCII：map-st3 → 站 3
}
// 提案裡標題含「對照」的章節（例：取像對照）：第一個 Markdown 表格 → 簡報的對照表頁（表頭＋列，最多 12 列）
export function mdTable(md, re = /對照/) {
  let on = false; const rows = [];
  for (const raw of String(md || '').split(/\r?\n/)) {
    const h = /^#{1,4}\s+(.*)$/.exec(raw);
    if (h) { if (rows.length) break; on = re.test(h[1]); continue; }
    if (!on) continue;
    if (/^\s*\|/.test(raw)) { if (!/^\s*\|?\s*:?-{3,}/.test(raw)) rows.push(raw.split('|').slice(1, -1).map(c => plain(c))); }
    else if (rows.length && raw.trim()) break;
  }
  return rows.length > 1 ? { headers: rows[0], rows: rows.slice(1, 13) } : null;
}

// 章節裡的條列（只取「- 」開頭的行，不含表格與段落）：手臂動作、瑕疵辨識的結論頁用
export function mdBullets(md, re, n = 10) {
  let on = false; const out = [];
  for (const raw of String(md || '').split(/\r?\n/)) {
    const h = /^#{1,4}\s+(.*)$/.exec(raw);
    if (h) { if (on && out.length) break; on = re.test(h[1]) && !/提案$|可行性分析$|評估報告$/.test(h[1]); continue; }
    if (on && /^\s*[-*+]\s+/.test(raw)) out.push(plain(raw));
  }
  return out.slice(0, n);
}

const TOOL_LABEL = { reach: '手臂可達', motion: '節拍分項', payload: '手腕負載', physics: '剛體物料流', optics: '光學', parts: '元件選型' };
// 技術評估頁的資料（B7）；沒有內容的部分給空值，Python 端略過該頁
export function techData(data, feas, d, red = s => s) {
  const ev = Array.isArray(data.evidence) ? data.evidence : [];
  const motion = ev.find(e => e?.tool === 'motion' && Array.isArray(e.result?.steps));
  const cy = data.cycle || {};
  // 節拍分項表一頁放得下 10 列（加表頭與合計）：步驟太多時留最久的 9 步（照原順序），其餘併成一列
  const all = motion ? motion.result.steps : [], MAX = 10;
  const keep = new Set(all.map((x, i) => [i, +x[1] || 0]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, MAX - 1).map(([i]) => i));
  const rest = all.filter((_, i) => !keep.has(i));
  const steps = all.length > MAX ? [...all.filter((_, i) => keep.has(i)), [`其餘 ${rest.length} 項（較短的步驟）`, +rest.reduce((a, [, sec]) => a + (+sec || 0), 0).toFixed(2)]] : all;
  // 排程回填的瓶頸是站名；站用數字編號（單一工作站）時沒有意義，改用工程計算裡最久的步驟
  const longest = all.length ? all.reduce((a, b) => (+b[1] > +a[1] ? b : a)) : null, tot = motion?.result.total;
  const bottleneck = cy.bottleneck != null && !/^\d+$/.test(String(cy.bottleneck)) ? String(cy.bottleneck)
    : longest ? `${longest[0]} ${(+longest[1]).toFixed(0)} s${tot ? `（${Math.round(longest[1] / tot * 100)}%）` : ''}` : '';
  const cycle = {
    steps: steps.map(([name, sec]) => [red(clip(name, 30)), sec]),
    total: motion?.result.total ?? null, target: motion?.result.target ?? cy.target ?? null,
    estimate: cy.estimate ?? null, schedule: cy.schedule ?? null, bottleneck: bottleneck ? red(clip(bottleneck, 40)) : '',
    notes: motion ? [] : pick(feas, /節拍/, 8).map(x => red(clip(x, 80))),
  };
  const physics = (Array.isArray(data.physics) ? data.physics : []).map(x => ({ item: red(x.item), use: !!x.use, reason: red(clip(x.reason, 50)), result: red(clip(x.result || '', 60)) }));
  const evidence = ev.filter(e => e?.topic).map(e => ({ topic: red(clip(e.topic, 20)), tool: TOOL_LABEL[e.tool] || red(e.tool || ''), summary: red(clip(e.summary || '', 60)), ok: e.result ? e.result.ok !== false : null }));
  const chosen = (d.aoi || []).filter(a => a.status === 'chosen');
  const optics = chosen.map(a => { const rs = a.result?.results || [], n = k => rs.filter(r => r.status === k).length; return red(`${clip(a.name, 30)}：通過 ${n('ok')} 項、注意 ${n('warn')} 項、不通過 ${n('fail')} 項`); });
  // 模擬與實機的界線：固定說明＋依這個專案用到的計算補上
  const used = new Set([...evidence.map(e => e.tool), ...physics.filter(x => x.use).map(x => x.item)]);
  const limits = [
    '3D 動畫的節拍來自排程：手臂用型錄速度乘使用率、五次 S 曲線，夾爪、氣缸、等待時間是假設值；實機要用控制器的實際加減速與路徑重新量測',
    '干涉檢查只比對 3D 外形（設備為示意模型），不含線材、管路、治具細節與安裝公差',
    ...(used.has('手臂扭矩') || used.has('手腕負載') ? ['手臂動力學參數與扭矩上限是估計值（只做量級評估），正式選型要用廠商的負載與力矩計算'] : []),
    ...([...used].some(x => /物料流|掉落|堆積|夾持滑移|剛體物料流/.test(x)) ? ['剛體物理用簡化形狀與假設的摩擦、彈性係數，落點、堆積與滑移只看趨勢，要以打樣驗證'] : []),
    ...(used.has('懸垂線') || used.has('液體') ? ['線材（XPBD）與液體（粒子）模擬是視覺化等級的近似，不代表實際張力、疲勞或流量'] : []),
    ...(optics.length ? ['光學方案的影像是 L1 計算＋L2 近似模擬，對比與可辨識度要用實際工件打光取像確認'] : []),
    '標「示意」的數字與尺寸以正式設計、現場量測與廠商報價為準',
  ];
  return { items: pick(feas, /技術評估|子系統/, 10).map(x => red(clip(x, 90))), cycle, physics, evidence, optics, limits };
}

// 給 Python 的資料（純 JSON；所有文字已遮掉用戶名稱）
export function deckData(d, { names = [] } = {}) {
  const red = s => redactNames(String(s ?? ''), names), f = d.feasibility, data = f?.data || {};
  const prop = mdSections(d.proposal?.content), feas = mdSections(f?.content);
  const b = d.bom, s = b?.summary;
  const sections = b ? [...new Set(b.lines.map(l => l.section || '（未分段）'))].map(name => {
    const ls = b.lines.filter(l => (l.section || '（未分段）') === name);
    return { name: red(name), lines: ls.length, subtotal: Math.round(ls.reduce((a, l) => a + (l.subtotal || 0), 0)) };
  }) : [];
  const out = {
    title: red(d.title), date: d.at.toISOString().slice(0, 10),
    verdict: f?.verdict || '', summary: red(data.summary || ''), conditions: (data.conditions || []).map(red),
    metrics: (data.metrics || []).map(m => ({ name: red(m.name), target: red(m.target ?? ''), estimate: red(m.estimate ?? '') })),
    cycle: data.cycle || null,
    risks: (data.risks || []).map(r => ({ risk: red(r.risk), level: red(r.level || ''), mitigation: red(r.mitigation) })),
    poc: (data.poc || []).map(p => ({ item: red(p.item), why: red(p.why || '') })),
    decisions: (data.decisions || []).map(red), assumptions: (data.assumptions || []).map(red),
    process: pick(prop, /製程|流程/).map(x => red(clip(x))), layout: pick(prop, /站位|配置/).map(x => red(clip(x))),
    equipment: pick(prop, /選型|設備/, 8).map(x => red(clip(x))), scope: pick(prop, /範圍/).map(x => red(clip(x))),
    requirement: pick(feas, /需求|指標/).map(x => red(clip(x))),
    cost: s ? { equipment: Math.round(s.equipment || 0), labor: Math.round(s.labor || 0), laborDays: s.laborDays || 0, option: Math.round(s.option || 0),
      contingency: Math.round(s.contingency || 0), total: Math.round(s.total || 0), low: Math.round(s.low || 0), high: Math.round(s.high || 0), taxed: Math.round(s.taxed || 0),
      contingencyRate: b.settings?.contingency ?? null, taxRate: b.settings?.tax ?? null, flags: s.flags || {}, sections, name: red(b.bom?.name || ''), updated: (b.bom?.updated_at || '').slice(0, 10) } : null,
    lines: b ? b.lines.map(l => ({ line: red(l.line), section: red(l.section || ''), name: red(clip(l.name, 40)), code: l.code || '', spec: red(clip([l.model, l.spec].filter(Boolean).join('｜'), 40)),
      qty: l.qty, unit: red(l.unit || ''), unit_twd: l.unit_twd == null ? null : Math.round(l.unit_twd), subtotal: Math.round(l.subtotal || 0), grade: l.grade || '', noPrice: (l.flags || []).includes('noPrice') })) : [],
    // 技術評估（B7）：子系統評估、節拍分項（工程計算依據或可行性的節拍核算）、物理適用性、工程計算依據、模擬與實機的界線
    tech: techData(data, feas, d, red),
    aoi: (d.aoi || []).filter(a => a.status === 'chosen').map(a => ({ name: red(a.name), rows: (a.result?.results || []).filter(r => r.status !== 'info' || r.value != null).slice(0, 10)
      .map(r => ({ label: red(r.label), value: r.value == null ? '—' : `${r.value}${r.unit ? ' ' + r.unit : ''}`, status: r.status || '', note: red(clip(r.note || '', 40)) })) })),
    shots: pickShots(d.shots, 4, d.viewLabels || {}),
    // 手臂動作與空間檢查（提案裡標題含「手臂動作」或「空間」的章節條列）
    motion: mdBullets(d.proposal?.content, /手臂動作|空間檢查/).map(x => red(clip(x, 90))),
    mapping: (() => { const t = mdTable(d.proposal?.content); return t && { headers: t.headers.map(red), rows: t.rows.map(r => r.map(c => red(clip(c, 40)))), figures: mapShots(d.shots) }; })(),
    // 瑕疵辨識評估：提案裡標題含「瑕疵」或「辨識」的章節表格＋站的光學模擬影像（docs/optics-sim/sim-*.png，見 simShots）
    defect: (() => { const t = mdTable(d.proposal?.content, /瑕疵|辨識/); return t && { headers: t.headers.map(red), rows: t.rows.map(r => r.map(c => red(clip(c, 40)))), notes: mdBullets(d.proposal?.content, /瑕疵|辨識/, 6).map(x => red(clip(x, 90))), figures: (d.sims || []).map(p => ({ path: p, caption: basename(p, '.png').replace(/^sim-/, '').replace(/^st(\d+)$/, '站 $1') })) }; })(),
    // 每面一頁（站的 docs/optics-sim/faces.json，見 simFaces）：文字遮掉用戶名稱，圖片路徑照用
    faces: (d.faces || []).map(p => ({ face: p.face, title: red(`面 ${p.face}　${p.name}`), sub: red(`站 ${p.station}｜${p.seg}｜${p.robot}｜相機 ${p.rig}｜判定：${p.verdictText}`), verdict: p.verdict,
      equip: [['相機', p.camera], ['鏡頭', p.lens], ['光源', p.light], ['頻閃', p.strobe]].map(([k, v]) => [k, red(clip(v, 60))]), how: (p.how || []).map(x => red(clip(x, 90))),
      images: p.images, captions: Object.fromEntries(Object.entries(p.captions || {}).map(([k, v]) => [k, red(clip(v, 60))])) })),
    versions: [d.proposal && `配置提案（存檔 v${d.proposal.version}${d.proposal.created_at ? '，' + String(d.proposal.created_at).slice(0, 10) : ''}）`, f && `可行性分析（存檔 v${f.version}${f.created_at ? '，' + String(f.created_at).slice(0, 10) : ''}）`, b && `成本表 ${red(b.bom?.name || '')}`].filter(Boolean),
  };
  return out;
}

// 簡報轉成每頁一張 PNG（G 項目視檢查用）：Windows 上用 PowerPoint 的 COM（Slide.Export，1280×720，檔名 slide-NN.png 不受 Office 語系影響）。
//   沒有 PowerPoint（或不是 Windows）回傳 { error }，呼叫端略過目視檢查並說明
export function renderDeck(pptx, outDir) {
  if (process.platform !== 'win32') return { error: '不是 Windows，沒有 PowerPoint 可以轉圖片' };
  rmSync(outDir, { recursive: true, force: true }); mkdirSync(outDir, { recursive: true });
  const q = s => `'${String(s).replace(/'/g, "''")}'`;
  const ps = [`$ErrorActionPreference = 'Stop'`, `$ppt = New-Object -ComObject PowerPoint.Application`,
    `try { $p = $ppt.Presentations.Open(${q(pptx)}, $true, $false, $false); foreach ($s in $p.Slides) { $s.Export((Join-Path ${q(outDir)} ('slide-{0:D2}.png' -f $s.SlideIndex)), 'PNG', 1280, 720) }; $p.Close() } finally { $ppt.Quit() }`].join('; ');
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 180000 });
  const pngs = existsSync(outDir) ? readdirSync(outDir).filter(f => /^slide-\d+\.png$/.test(f)).sort().map(f => join(outDir, f)) : [];
  if (!pngs.length) return { error: `PowerPoint 轉圖片失敗${r.stderr ? `（${r.stderr.trim().split('\n').pop().slice(0, 160)}）` : '（這台電腦可能沒有安裝 PowerPoint）'}` };
  return { pngs };
}

// 專案的截圖：指定的資料夾，或 3D工作室最近一次截圖（state.shots/<站>），或 VS Code 端照 SITE-RULES 拍的 TEMP/<站>-shots/
export function projectShots(J, { shotsDir = null, state = null } = {}) {
  const cands = [shotsDir, state?.shots && join(state.shots, J.id), join(dirname(dirname(J.dir)), 'TEMP', `${J.id}-shots`, J.id), join(dirname(dirname(J.dir)), 'TEMP', `${J.id}-shots`)].filter(Boolean);
  for (const dir of cands) {
    if (!existsSync(dir)) continue;
    const pngs = readdirSync(dir).filter(f => f.endsWith('.png') && !f.endsWith('.diff.png')).sort().map(f => join(dir, f));
    if (pngs.length) return pngs;
  }
  return [];
}
// 依專案產生（命令列 vs3d assess <站> deck 與第一段完成後的自動產生共用）
// 站的光學模擬影像（站自己的工具產生到 docs/optics-sim/sim-<名>.png，只留本機）；最多 4 張
export function simShots(J) {
  const dir = join(J.dir, 'docs', 'optics-sim');
  return existsSync(dir) ? readdirSync(dir).filter(f => /^sim-.*\.png$/.test(f)).sort().slice(0, 4).map(f => join(dir, f)) : [];
}
// 站的每面一頁資料（站自己的工具產生 docs/optics-sim/faces.json＋圖片，只留本機）：圖片路徑轉成絕對路徑，缺圖的頁略過
//   每頁：{ face, name, seg, station, robot, rig, verdict, verdictText, camera, lens, light, strobe, how: [...], images: { body, sim, hole, scratch, clip? }, captions }
export function simFaces(J) {
  const dir = join(J.dir, 'docs', 'optics-sim'), j = readJson(join(dir, 'faces.json'), null);
  const REQUIRED = ['body', 'sim', 'hole', 'scratch'];      // clip（拍攝動畫 GIF）選配：沒有就不放
  return (j?.pages || []).map(p => ({ ...p, images: Object.fromEntries(Object.entries(p.images || {}).map(([k, v]) => [k, join(dir, v)]).filter(([k, f]) => REQUIRED.includes(k) || existsSync(f))) }))
    .filter(p => REQUIRED.every(k => p.images[k] && existsSync(p.images[k])));
}
export function buildProjectDeck(db, ws, J, { shotsDir = null, outDir, log = () => {} } = {}) {
  const pj = readJson(join(J.dir, 'project.json'), {}), state = readJson(J.state, {});
  return buildAssessmentDeck(db, { project: J.repo ? '@' + J.id : J.id, name: J.id, title: pj.title || J.id, components: componentsOf(readJson(J.studioJson, {})),
    shots: projectShots(J, { shotsDir, state }), viewLabels: viewLabels(J), sims: simShots(J), faces: simFaces(J), outDir, names: [...new Set([...readClientNames(ws), ...readProjectNames(J)])] });
}

// 產生簡報與成本表。project：資料庫裡的專案代號（本庫的站是 @<名稱>）；outDir：輸出資料夾（站的 docs/assessment/）
//   回傳 { pptx, xlsx, warnings }；沒有任何評估資料時丟出錯誤
export function buildAssessmentDeck(db, { project, name, title, components = [], shots = [], viewLabels = {}, sims = [], faces = [], outDir, names = [], kit = findDeckKit(), python = process.env.VS3D_PYTHON || 'python' }) {
  const d = { ...reportData(db, { project, title, components, shots }), shots, viewLabels, sims, faces };      // reportData 只留前 6 張；簡報自己挑（pickShots）
  if (!d.feasibility && !d.bom) throw new Error(`${project} 還沒有可行性分析與成本表：先寫 .studio/plan/ 的評估檔並匯入（vs3d assess <站> --repo import）`);
  mkdirSync(outDir, { recursive: true });
  const stamp = d.at.toISOString().slice(0, 10).replace(/-/g, ''), base = `${name}-${'評估簡報'}-${stamp}`, warnings = [];
  const out = { pptx: null, xlsx: null, warnings };
  if (d.bom) {
    const xlsx = join(outDir, `${name}-成本表-${stamp}.xlsx`);
    writeFileSync(xlsx, costWorkbook(d.bom, { title: redactNames(title, names) }));
    out.xlsx = xlsx;
  } else warnings.push('沒有成本表，跳過 xlsx');
  if (!d.feasibility) warnings.push('沒有可行性分析：簡報只有成本與截圖');
  if (!d.shots.length) warnings.push('沒有 3D 截圖：先跑 shots.mjs（或由 3D工作室完成檢查與截圖）再產生，簡報才有配置畫面');
  if (!kit) { warnings.push('找不到公司簡報樣板（zq-work-deck）：設環境變數 VS3D_DECK_KIT 指到含 assets/template.pptx 與 scripts/zqdeck.py 的資料夾；這次只產生 xlsx'); return out; }
  const json = join(outDir, `.${base}.json`), pptx = join(outDir, `${base}.pptx`);
  writeFileSync(json, JSON.stringify(deckData(d, { names }), null, 1));
  try {
    const r = spawnSync(python, ['-I', join(STUDIO, 'tools', 'assessment_deck.py'), kit, json, pptx], { encoding: 'utf8', windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    if (r.error) warnings.push(`執行 Python 失敗（${r.error.code || r.error.message}）：需要 Python 與 python-pptx（requirements.txt）；這次只產生 xlsx`);
    else if (r.status !== 0) warnings.push(`簡報產生失敗：${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`);
    else out.pptx = pptx;
  } finally { rmSync(json, { force: true }); }
  return out;
}
