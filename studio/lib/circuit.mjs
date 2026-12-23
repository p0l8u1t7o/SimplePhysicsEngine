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

// 沒有寫 source（上游）的舊資料：render.py 的電源、安全與 I/O 頁固定引用這些代號（本庫 5 站的慣例）；缺了只提醒。
//   有寫 source 的資料照實際上下游畫（tools/circuit-drawings/chain_sheets.py），不要求固定代號，改檢查 source（見 sourceChain）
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

// 控制器類：往上游找得到斷路器才算有支路保護（電路圖的主電源頁靠這條鏈）
const NEED_BREAKER = new Set(['robot', 'drive', 'plc', 'ipc', 'psu']);
const POWER_SWITCH = new Set(['isolator', 'breaker', 'contactor']);      // 串在電源線上的開關類（chain_sheets.py 的 SWITCH）
const SIGNAL = /^(DI|DO|AI|AO)\d{2,3}$/;

/** 元件的上下游（components[].source）：chain＝有寫 source；missing＝source 不存在；loops＝接成一圈；
 *  roots＝沒寫 source 又不是隔離開關、也不是設備外電源；unprotected＝控制器往上找不到斷路器 */
export function sourceChain(comps = []) {
  const by = new Map(comps.map(c => [text(c?.id), c])), src = c => text(c?.source);
  const out = { chain: comps.some(c => src(c)), missing: [], loops: [], roots: [], unprotected: [] };
  if (!out.chain) return out;
  const inLoop = new Set();
  for (const c of comps) {
    const id = text(c?.id), outside = c?.free === true && c?.kind === 'psu' && !src(c);
    if (src(c) && !by.has(src(c))) out.missing.push([id, src(c)]);
    if (!src(c) && c?.kind !== 'isolator' && !outside) out.roots.push(id);
    const path = [];
    let p = c, guarded = false;
    while (p && !path.includes(text(p.id))) { path.push(text(p.id)); if (p !== c && p.kind === 'breaker') guarded = true; p = by.get(src(p)); }
    if (p) { const ring = path.slice(path.indexOf(text(p.id))); if (!ring.some(i => inLoop.has(i))) out.loops.push([...ring, ring[0]]); ring.forEach(i => inLoop.add(i)); }
    else if (NEED_BREAKER.has(c?.kind) && !guarded && !outside) out.unprotected.push(id);
  }
  return out;
}

// 有 source 的資料：上下游、支路表、24 V 分路、安全功能的對照檢查
function checkChain(seg2, comps, ids, sig, errors, warnings) {
  const e = seg2.electrical || {}, P = seg2.power || {}, ch = sourceChain(comps);
  for (const [id, s] of ch.missing) errors.push(`components 的 ${id}：source「${s}」不是 components 裡的代號`);
  for (const l of ch.loops) errors.push(`components 的 source 接成一圈：${l.join(' → ')}`);
  if (ch.roots.length) warnings.push(`沒有寫 source 的元件：${ch.roots.join('、')}（電路圖畫不出它的上游）`);
  if (!ch.loops.length && !ch.missing.length && ch.unprotected.length) warnings.push(`往上游找不到斷路器的控制器：${ch.unprotected.join('、')}（source 要接到它的支路斷路器，或接到有斷路器保護的電源）`);
  if (!comps.some(c => c?.kind === 'isolator')) warnings.push('components 沒有總電源隔離開關（kind: isolator）：主電源圖從它開始畫');
  const cand = isArr(e.candidates) ? e.candidates.map(text).filter(c => CANDIDATE_IDS.includes(c) && !ids.has(c)) : [];
  if (cand.length) warnings.push(`electrical.candidates 的 ${cand.join('、')} 不會畫：元件有寫 source 時電源圖照上下游畫，要畫就寫進 components 並寫 source`);
  const list = (v, at) => { if (v !== undefined && !isArr(v)) { errors.push(`${at} 要是陣列`); return []; } return v || []; };
  const by = new Map(comps.map(c => [text(c?.id), c])), up = c => by.get(text(c?.source));
  // 往上只經過開關類的那一段電源線（接成一圈也會停）：via 是途中的開關，top 是再上去的元件
  const feed = c => { const via = []; let p = up(c); while (p && POWER_SWITCH.has(p.kind) && !via.includes(p)) { via.push(p); p = up(p); } return { via: via.map(x => text(x.id)), top: p }; };
  list(P.branches, 'power.branches').forEach((b, i) => {
    if (!ids.has(b?.id)) errors.push(`power.branches 第 ${i + 1} 項的 id「${text(b?.id)}」不是 components 裡的代號`);
    const loads = list(b?.loads, `power.branches 第 ${i + 1} 項的 loads`).map(text), odd = loads.filter(v => !ids.has(v));
    if (odd.length) errors.push(`power.branches 第 ${i + 1} 項的 loads 不是 components 裡的代號：${odd.join('、')}`);
    for (const v of loads.filter(v => ids.has(v))) { const f = feed(by.get(v)); if (f.via.length && f.top?.kind !== 'psu' && !f.via.includes(text(b.id))) warnings.push(`power.branches 的 ${text(b.id)} loads 有 ${v}，但 ${v} 的 source 接到 ${f.via.join(' ← ')}（電路圖照 source 畫）`); }
  });
  list(P.dcBranches, 'power.dcBranches').forEach((b, i) => {
    if (!ids.has(b?.cp)) errors.push(`power.dcBranches 第 ${i + 1} 項的 cp「${text(b?.cp)}」不是 components 裡的代號`);
    if (!text(b?.name)) errors.push(`power.dcBranches 第 ${i + 1} 項要寫 name（負載；備用寫「備用」）`);
    const odd = list(b?.loads, `power.dcBranches 第 ${i + 1} 項的 loads`).map(text).filter(v => !ids.has(v));
    if (odd.length) errors.push(`power.dcBranches 第 ${i + 1} 項的 loads 不是 components 裡的代號：${odd.join('、')}`);
  });
  const ways = isArr(P.dcBranches) ? P.dcBranches.map(b => [text(b?.cp), text(b?.no)]) : [], lost = [...new Set(ways.map(w => w[0]))].filter(v => by.has(v) && by.get(v).kind !== 'psu' && feed(by.get(v)).top?.kind !== 'psu');
  if (lost.length) warnings.push(`power.dcBranches 的 ${lost.join('、')} 往上找不到 24 V 電源（kind: psu）：電路圖標「電源待確認」`);
  const same = [...new Set(ways.filter((w, i) => ways.findIndex(x => x[0] === w[0] && x[1] === w[1]) !== i).map(w => `${w[0]} ${w[1] ? `第 ${w[1]} 路` : '沒有寫 no'}`))];
  if (same.length) warnings.push(`power.dcBranches 有重複的路：${same.join('、')}（端子與線號會相同，no 寫第幾路）`);
  list(e.safety?.functions, 'electrical.safety.functions').forEach((f, i) => {
    const at = `electrical.safety.functions 第 ${i + 1} 項${text(f?.id) ? `（${f.id}）` : ''}`;
    if (!text(f?.id) || !text(f?.trigger)) errors.push(`${at} 要有 id、trigger`);
    const odd = [f?.inputs, f?.outputs, f?.reset, f?.standardIo].flatMap(v => isArr(v) ? v : [v]).map(text).filter(v => SIGNAL.test(v) && !sig.has(v));
    if (odd.length) errors.push(`${at} 引用的信號不在 electrical.io：${[...new Set(odd)].join('、')}`);
  });
  // 可用寬度 0.83 × 背板寬是 core controlPanel 的限制：超過的話 3D 也會擋
  const inside = comps.filter(c => c?.free !== true && isArr(c?.size)), usable = panelSize(seg2)[0] * 0.83;
  for (const r of [...new Set(inside.map(c => Number(c.row) || 1))].sort((a, b) => a - b)) {
    const row = inside.filter(c => (Number(c.row) || 1) === r), total = row.reduce((n, c) => n + (Number(c.size[0]) || 0), 14 * (row.length - 1));
    if (total > usable) warnings.push(`盤面第 ${r} 列元件總寬 ${Math.round(total)} mm，超過可用寬度 ${Math.round(usable)} mm（分成多列、加寬背板，盤外的元件標 free: true）`);
  }
  const dev = [...new Set((isArr(e.io) ? e.io : []).map(r => text(r?.device)).filter(d => d && !ids.has(d)))];
  if (dev.length) warnings.push(`electrical.io 的 device 不是 components 裡的代號：${dev.join('、')}`);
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
    if (!SIGNAL.test(text(r?.signal))) errors.push(`${at} 的 signal 要是 DI00、DO01、AI00 這種格式`);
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
  const rows = cabinetRowY(seg2);
  if (rows.why) warnings.push(`cabinet.rows 的 y 沒有採用（${rows.why}），盤面圖改為平均分配列高`);
  const chain = !e.design && comps.some(c => text(c?.source));
  if (chain) checkChain(seg2, comps, ids, sig, errors, warnings);
  const miss = Object.keys(STANDARD_IDS).filter(k => !ids.has(k));
  if (miss.length && !e.design && !chain) warnings.push(`電盤元件建議用本庫電路圖的慣例代號（缺 ${miss.join('、')}）：電源、安全與 I/O 頁會引用它們`);
  return { ok: !errors.length, errors, warnings };
}

// 端子台在背板中心上方 0.3 × 高、半高 15 mm（core 的 controlPanel 固定位置）
const terminalBottom = ph => ph * 0.3 - 15;
const panelSize = seg2 => isArr(seg2?.cabinet?.panel) ? seg2.cabinet.panel.map(Number) : [600, 800];

// cabinet.rows[].y（背板中心為 0，和 3D 相同）：每一列都有數值、由上往下遞減、元件都在背板內且低於端子台，才整組採用；
//   只要一列不合就整組不用，不混用指定值與平均值。回傳 { y: Map | null, why: 不採用的原因 }
export function cabinetRowY(seg2) {
  const spec = seg2?.cabinet?.rows, ph = panelSize(seg2)[1];
  if (!isArr(spec) || !spec.some(r => r?.y != null)) return { y: null, why: '' };
  const comps = (isArr(seg2.components) ? seg2.components : []).filter(c => c?.free !== true && isArr(c?.size));
  const rows = [...new Set(comps.map(c => Number(c.row) || 1))].sort((a, b) => a - b), y = new Map();
  for (const r of rows) {
    const v = spec.find(s => Number(s?.row) === r)?.y;
    if (typeof v !== 'number' || !Number.isFinite(v)) return { y: null, why: `第 ${r} 列沒有 y` };
    const half = Math.max(...comps.filter(c => (Number(c.row) || 1) === r).map(c => Number(c.size[1]) || 0)) / 2, last = [...y.values()].at(-1);
    if (last !== undefined && v >= last) return { y: null, why: `第 ${r} 列的 y 沒有比上一列低` };
    if (v + half > terminalBottom(ph)) return { y: null, why: `第 ${r} 列碰到端子台` };
    if (v - half < -ph / 2) return { y: null, why: `第 ${r} 列超出背板下緣` };
    y.set(r, v);
  }
  return { y: y.size ? y : null, why: '' };
}

// 背板分列：row（1 起）由上往下排在端子排下方。free: true 是裝在櫃外的裝置（現場接線盒、閥島、落地控制箱），不排進盤面；元件表照列
//   列高優先用 cabinet.rows 的 y（見 cabinetRowY），沒有或不合理時平均分配
function panelRows(all, ph, given = null) {
  const comps = all.filter(c => c.free !== true);
  const rows = [...new Set(comps.map(c => Number(c.row) || 1))].sort((a, b) => a - b);
  const top = ph * 0.3 - 50, span = top + ph * 0.42;
  return rows.map((r, i) => ({ y: given?.get(r) ?? Math.round(top - span * (i + 0.5) / rows.length),
    items: comps.filter(c => (Number(c.row) || 1) === r).map(c => ({ id: c.id, kind: c.kind, title: c.title, size: c.size.map(Number), role: c.role || '', description: c.description || c.note || '',
      source: c.source ?? null, category: c.category || '', model: c.model || '示意' })) }));
}

// 變頻器推的感應馬達沒有編碼器回授：驅動回路頁不畫回授線。資料可以明確寫 axes[].feedback
const openLoop = (a, comps) => typeof a.feedback === 'boolean' ? !a.feedback : /變頻/.test(`${text(a.model)} ${text(comps.find(c => c.id === a.id)?.title)}`);
const num = v => v === null || v === '' || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null;
const drop = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''));
const cell = v => isArr(v) ? v.map(text).filter(Boolean) : text(v);

// 電源資料：AC 支路表、24 V 分路表、每台 24 V 電源的負載合計（主電源圖與 24 V 圖用；沒有就回傳 null）
function powerData(P) {
  if (!P || typeof P !== 'object') return null;
  const branches = (isArr(P.branches) ? P.branches : []).map(b => drop({ id: text(b.id), load: text(b.load), loads: isArr(b.loads) && b.loads.length ? b.loads.map(text) : null, amps: num(b.amps), breaker: text(b.breaker), wire: text(b.wire) }));
  const dcBranches = (isArr(P.dcBranches) ? P.dcBranches : []).map(b => drop({ cp: text(b.cp), no: num(b.no) ?? text(b.no), name: text(b.name), watts: num(b.watts), amps: num(b.amps), set: num(b.set), loads: isArr(b.loads) && b.loads.length ? b.loads.map(text) : null, note: text(b.note) }));
  const dc = Object.fromEntries(Object.entries(P.dcW || {}).filter(([, v]) => v && num(v.capacityW) !== null).map(([k, v]) => [k, drop({ watts: num(v.watts), amps: num(v.amps), capacityW: num(v.capacityW), load: text(v.load) })]));
  return branches.length || dcBranches.length ? drop({ supply: text(P.supply), main: text(P.total?.main), transformer: text(P.total?.transformer), branches, dcBranches, dc }) : null;
}

// 安全功能表：inputs、outputs、reset、plr、停止類別有寫才帶（圖面不替缺的欄位補值）
const safetyFunctions = e => (isArr(e.safety?.functions) ? e.safety.functions : []).map(f => drop({ id: text(f.id), name: text(f.name), trigger: text(f.trigger), zone: text(f.zone), reaction: text(f.reaction),
  stop: text(f.stop ?? f.stopCategory), plr: text(f.plr ?? f.PLr), inputs: f.inputs === undefined ? null : cell(f.inputs), outputs: f.outputs === undefined ? null : cell(f.outputs), reset: f.reset === undefined ? null : cell(f.reset), network: text(f.network), standardIo: f.standardIo === undefined ? null : cell(f.standardIo), note: text(f.note) }));

// segment2.json → circuit-data.json（render.py 的格式）。元件有寫 source 時多帶上下游、支路與安全功能，圖面照實際接法畫
export function circuitData(seg2, { id, title, date = new Date().toLocaleDateString('sv'), revision = 'P01' } = {}) {
  const e = seg2.electrical || {}, comps = isArr(seg2.components) ? seg2.components : [];
  const [pw, ph] = panelSize(seg2), rowY = e.design ? null : cabinetRowY(seg2).y;
  const chain = !e.design && comps.some(c => text(c.source)), power = chain ? powerData(seg2.power) : null, functions = e.design ? [] : safetyFunctions(e);
  const n = { DI: 0, DO: 0, AI: 0, AO: 0 };
  const io = (e.io || []).map(r => {
    const kind = text(r.signal).slice(0, 2);
    n[kind] = (n[kind] || 0) + 1;
    return { signal: text(r.signal), terminal: text(r.terminal) || `X${kind}:${String(n[kind]).padStart(2, '0')}`, wire: text(r.wire) || `W-${text(r.signal)}`, function: text(r.function), circuit: text(r.circuit) || '24 V 現場訊號（選型假設）', ...(e.design ? { device: text(r.device), to: text(r.to) } : chain ? drop({ device: text(r.device), module: text(r.module), location: text(r.location) }) : {}) };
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
    components: comps.map(c => ({ id: c.id, title: c.title, model: c.model || '示意', role: c.description || c.note || c.role || '',
      ...(chain ? { source: text(c.source) || null, kind: text(c.kind), category: text(c.category), size: c.size.map(Number), ...(c.free === true ? { free: true } : { row: Number(c.row) || 1 }) } : {}) })),
    ...(power ? { power } : {}), ...(functions.length ? { safety: { functions } } : {}),
    references: (e.references || []).filter(r => isArr(r) && r.length >= 2).map(r => [text(r[0]), text(r[1])]),
    sources: e.design ? ['web/machine.json'] : ['.studio/plan/segment2.md', '.studio/plan/segment2.json'],
    common_notes: e.design ? DESIGN_NOTES : COMMON_NOTES,
    axes: (e.axes || []).map(a => ({ id: text(a.id), title: text(a.title), model: text(a.model) || '示意', role: text(a.role || a.description) || '軸功率、編碼器與煞車選型待確認。',
      ...(chain && openLoop(a, comps) ? { feedback: false } : {}) })),
    // 驅動回路頁的運動命令來源與註記：明確寫出，render.py 才不會套用舊站固定的 EC1 與 Z 軸音圈說明
    drive_command: `${comps.find(c => c.id === 'EC1')?.id || comps.find(c => c.kind === 'plc')?.id || 'PLC1'} / 運動命令`,
    drive_notes: ['CMD 與安全線使用不同線束／端口；SAFE* 型式由最終驅動器及停止方案確認。', '抱閘、防墜及停止策略需依機構與驅動器規格補齊。'],
    io,
    drawing_style: { format: 'A3 landscape / coordinate frame', logo: 'TESTCODE', drawn_by: '3D工作室', designed_by: '待確認', checked_by: '待確認', approved_by: '待確認' },
    // 設計資料沒有寫電盤尺寸：不畫盤面配置，不自己假設一個電盤
    panels: comps.some(c => c.free !== true) && !e.design ? [{ profile: projectCode(id).toLowerCase(), width: pw, height: ph, rows: panelRows(comps, ph, rowY), ...(rowY ? { rowsFrom: 'cabinet' } : {}) }] : [],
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
  const dev = !cd.design && cd.io.some(r => r.device);
  return writeXlsx([
    { name: 'I/O', cols: [10, ...(dev ? [10] : []), 12, 14, 36, 40], freeze: 'A2', rows: [['信號', ...(dev ? ['模組'] : []), '端子', '線號', '用途', '回路／型式'].map(H), ...cd.io.map(r => [r.signal, ...(dev ? [r.module || r.device || ''] : []), r.terminal, r.wire, r.function, r.circuit])] },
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
  if (res.text_line_candidates?.length) warnings.push(`文字壓到線或框 ${res.text_line_candidates.length} 處（${res.text_line_candidates.slice(0, 3).map(o => `${o.page}：${o.text}`).join('；')}），要目視確認`);
  out.ok = !out.errors.length;
  log(`  電路圖：${pages} 頁、元件 ${res.components}、軸 ${res.axes}、I/O ${res.io_points}${out.ok ? '，檢查通過' : `，${out.errors.length} 個問題`}`);
  return out;
}

// 提示用：segment2.json 的 electrical 範例
export const ELECTRICAL_PROMPT = `這個專案的組成有「電路圖」：\`segment2.json\` 另外寫 \`electrical\`，第二段完成後 app 會產生 A3 電路圖冊（\`docs/circuit-diagrams.pdf\`）與 I/O 表 xlsx。元件有元件編號的寫 \`ref\`（成本表要有同一個元件）。

**電源圖照元件的上下游畫**，所以每個元件都要寫 \`source\`（上游元件的代號；只有總電源開關與設備外的電源寫 \`null\`）與 \`category\`（\`ac\` 交流主回路、\`dc\` 24 V、\`network\` 網路、\`safety\` 安全、\`signal\` 訊號）：總電源開關（\`kind: isolator\`）→ 各支路斷路器（\`breaker\`）→ 接觸器（\`contactor\`，有才寫）→ 驅動器、控制器、24 V 電源（\`psu\`）→ 24 V 負載。手臂控制器、PLC、驅動器、電腦與電源往上都要找得到斷路器；兩個接點串聯時，後一個的 \`source\` 寫前一個。代號照慣例（QS 總開關、QF 斷路器、KM 接觸器、PS 電源、CP 24 V 分路保護、PLC、IO、D 驅動器、RC 手臂控制器），數量照實際需要，不必湊固定的代號。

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
  "added": ["QF3 輔助電源支路：配線規劃新增項，需同步成本表"]
}
\`\`\`
I/O 每一點都要列（感測器、氣缸、指示燈、交握），signal 不重複；端子與線號不用寫，app 會依序編。

下面的欄位有資料就寫，電路圖會照著畫；不確定的不要編，圖面會標「待補」：

- \`io[].device\`：接到哪個模組（components 的代號，例如 \`"IO1"\`、\`"JB2"\`、安全模組 \`"SI1"\`）；\`io[].location\`：感測器或閥的位置。安全點的 device 寫安全模組，逐點接線會另外成頁。
- \`electrical.safety.functions\`：安全功能表，每項 \`{ "id": "SF-01", "name": "急停", "trigger": "ES1～ES3", "zone": "全線", "reaction": "停下來做什麼", "stopCategory": "1", "plr": "d（待正式風險評估）", "inputs": ["DI700"], "outputs": ["DO700"], "reset": ["DI726"] }\`；inputs、outputs、reset 引用的信號要在 io 裡。
- \`axes[].feedback\`：沒有編碼器回授的軸（例如變頻器推感應馬達）寫 \`false\`。
- \`cabinet.rows\`：背板各列的中心高度 \`{ "row": 1, "y": 260 }\`（背板中心為 0，由上往下遞減；端子台固定在 0.3 × 背板高，元件要低於它），和 3D 用同一組數字；少一列或不合理時整組不用，圖面改平均分配。
- \`power\`（和 \`electrical\` 同一層）：\`supply\` 進線制式；\`branches\` 交流支路 \`{ "id": "QF1", "load": "供應誰", "loads": ["PS1", "PLC1"], "amps": 3.3, "breaker": "2P 10 A", "wire": "14 AWG" }\`；\`dcBranches\` 24 V 分路 \`{ "cp": "CP1", "no": 1, "name": "負載", "loads": ["IO1"], "watts": 27, "amps": 1.1, "set": 2 }\`（備用的 name 寫「備用」）；兩種 loads 都寫 components 的代號：元件只有一個 \`source\`，操作面板這類 \`source\` 寫網路、電源另外接的，靠 loads 才畫得出它的電源；\`dcW\` 每台 24 V 電源的合計 \`{ "PS1": { "watts": 197, "capacityW": 240, "load": "82%" } }\`。

\`added\` 是相對 3D 與成本表新增的規劃項（寫進圖冊說明）。還沒確定的元件也寫進 components（model 標「示意」）並寫 \`source\`，才會出現在電源圖上。`;
