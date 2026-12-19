// 方案樣式庫（3D工作室內部產品化 C3，2026-12-19）：從本庫各站依製程整理的站位骨架、典型節拍、BOM 骨架與常見風險（studio/patterns/patterns.json）。
//   - 挑選：專案 studio.json 的 patterns: ["small-assembly", …] 指定；寫 [] 或 false 就不用。
//     沒指定時自動挑：需求（AGENTS.md）、提案、docs/ 抽出的文字，和各樣式的關鍵字比對（只出現在少數樣式的字權重高），取分數最高的 1～2 個；結果是決定性的。
//   - 給代理：每次執行前寫 .studio/patterns.md（挑到的樣式寫全文，其他樣式列一行名稱與用途，代理可以改選）。
//   - 提案要寫一行「採用樣式：<id>」（沒有合適的寫「採用樣式：無」並說明原因）；app 在提案確認前檢查，沒寫就請規劃角色補一次。
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { STUDIO, readJson, readText, writeText } from './util.mjs';

export const PATTERNS_FILE = join(STUDIO, 'patterns', 'patterns.json');
export const PATTERN_MAX = 2;
const PHYS = { flow: '物料流', drop: '掉落', pile: '堆積', slip: '夾持滑移', cable: '懸垂線', fluid: '液體', torque: '手臂扭矩' };

let cache = null;
export function loadPatterns(file = PATTERNS_FILE) {
  if (file === PATTERNS_FILE && cache) return cache;
  const d = readJson(file, { patterns: [] });
  const list = Array.isArray(d?.patterns) ? d.patterns : [];
  if (file === PATTERNS_FILE) cache = list;
  return list;
}

// 資料檢查（測試用，改 patterns.json 後跑）：回傳錯誤清單；stations 給本庫的站名時順便檢查 refs 與 examples 的站存在
export function checkPatterns(list, { stations = null } = {}) {
  const errors = [], ids = new Set();
  if (!Array.isArray(list) || !list.length) return ['patterns 是空的'];
  for (const [i, p] of list.entries()) {
    const at = `第 ${i + 1} 個樣式${p?.id ? `（${p.id}）` : ''}`;
    if (!/^[a-z][a-z0-9-]*$/.test(String(p?.id || ''))) errors.push(`${at}：id 要是小寫英數與 -`);
    if (ids.has(p.id)) errors.push(`${at}：id 重複`);
    ids.add(p.id);
    for (const k of ['name', 'summary']) if (!String(p?.[k] || '').trim()) errors.push(`${at}：缺 ${k}`);
    if (!Array.isArray(p.keywords) || p.keywords.length < 5) errors.push(`${at}：keywords 至少 5 個`);
    else if (p.keywords.some(k => k !== String(k).toLowerCase().trim() || !k)) errors.push(`${at}：keywords 要小寫、不能有空白開頭結尾`);
    if (!Array.isArray(p.stations) || p.stations.length < 3 || p.stations.some(s => !s?.name || !s?.what)) errors.push(`${at}：stations 至少 3 站，每站要有 name 與 what`);
    if (!String(p.cycle?.range || '').trim() || !Array.isArray(p.cycle?.examples) || !p.cycle.examples.length) errors.push(`${at}：cycle 要有 range 與至少一個 examples`);
    if (!Array.isArray(p.bom) || !p.bom.length || p.bom.some(b => !b?.category || !b?.items)) errors.push(`${at}：bom 每項要有 category 與 items`);
    if (!Array.isArray(p.physics) || p.physics.some(x => !PHYS[x?.item])) errors.push(`${at}：physics 的 item 只能是 ${Object.keys(PHYS).join('、')}`);
    if (!Array.isArray(p.risks) || !p.risks.length) errors.push(`${at}：至少一條 risks`);
    if (!Array.isArray(p.refs) || !p.refs.length) errors.push(`${at}：至少一個 refs`);
    if (stations) for (const s of [...(p.refs || []), ...(p.cycle?.examples || []).map(e => e.site)]) if (!stations.includes(s)) errors.push(`${at}：本庫沒有站「${s}」`);
  }
  return errors;
}

// 分數：命中的關鍵字依「出現在幾個樣式」加權（只在一個樣式出現的字最重），同分依資料順序
export function rankPatterns(text, list = loadPatterns()) {
  const t = String(text || '').toLowerCase(), df = new Map();
  for (const p of list) for (const k of new Set(p.keywords)) df.set(k, (df.get(k) || 0) + 1);
  return list.map((p, i) => {
    const hits = [...new Set(p.keywords)].filter(k => t.includes(k));
    const score = Math.round(hits.reduce((a, k) => a + 1 / df.get(k), 0) * 1000) / 1000;
    return { ...p, score, hits, order: i };
  }).sort((a, b) => b.score - a.score || a.order - b.order);
}

// AGENTS.md 只取「需求」「規格摘要」「已拍板事項」三節：範本的「範圍」等通用規則每個專案都一樣，會把計分帶偏；認不出章節時用全文
export function requestText(md) {
  const s = String(md || ''), parts = s.split(/^(?=## )/m), keep = parts.filter(p => /^## .*(需求|規格摘要|已拍板)/.test(p));
  if (!keep.length) return s;
  const head = parts[0].startsWith('## ') ? '' : parts[0].split('\n').filter(l => !/^本檔是/.test(l)).join('\n');   // 標題與一句說明
  return [head, ...keep].join('\n');
}

// 挑選用的文字：需求、提案、docs/ 抽出的文字（每個最多 20,000 字）
function projectText(J) {
  const parts = [requestText(readText(J.agents)), readText(join(J.plan, 'proposal.md'))];
  if (existsSync(J.docs)) for (const d of readdirSync(J.docs).filter(f => f.endsWith('.extract')).sort()) parts.push(readText(join(J.docs, d, 'text.md')).slice(0, 20000));
  return parts.join('\n');
}

// { list: [樣式], how: 'set'｜'auto'｜'off', unknown: [指定了但不存在的 id] }
export function pickPatterns({ J, studioJson = {}, max = PATTERN_MAX, list = loadPatterns(), text = null }) {
  const set = studioJson.patterns;
  if (set === false || (Array.isArray(set) && !set.length) || !list.length) return { list: [], how: 'off', unknown: [] };
  if (Array.isArray(set)) {
    const ids = set.map(String);
    return { list: ids.map(id => list.find(p => p.id === id)).filter(Boolean), how: 'set', unknown: ids.filter(id => !list.some(p => p.id === id)) };
  }
  const ranked = rankPatterns(text ?? projectText(J), list), top = ranked[0]?.score || 0;
  // 至少命中相當於一個專屬關鍵字；第二個要有第一個的一半以上才列
  const picked = ranked.filter((p, i) => p.score >= 1 && (i === 0 || p.score >= top / 2)).slice(0, max);
  return { list: picked, how: 'auto', unknown: [] };
}

// 一個樣式的全文（Markdown）
export function patternMarkdown(p) {
  const lines = [`## ${p.id}：${p.name}`, '', p.summary, '', '**站位骨架**', '', '| 站 | 做什麼 | 典型設備 |', '|---|---|---|',
    ...p.stations.map(s => `| ${s.name} | ${s.what} | ${s.equipment || '—'} |`), '',
    `**典型節拍**：${p.cycle.range}`, ...(p.cycle.basis ? ['', p.cycle.basis] : []), '',
    ...p.cycle.examples.map(e => `- ${e.site}：${e.value}${e.note ? `（${e.note}）` : ''}`), '',
    '**BOM 骨架**（實際元件查 `.studio/parts-catalog.md`）', '', ...p.bom.map(b => `- ${b.category}：${b.items}`), '',
    `**物理適用性**：${p.physics.length ? p.physics.map(x => `${PHYS[x.item]}（${x.note}）`).join('；') : '同類案子通常都不用，仍要逐項寫原因'}`, '',
    '**常見風險**', '', ...p.risks.map(r => `- ${r}`), '',
    `**本庫的例子**：${p.refs.join('、')}`, ''];
  return lines.join('\n');
}

export const patternsDoc = J => join(J.studio, 'patterns.md');
// 寫 .studio/patterns.md（挑到的全文＋其他樣式一行）與 .studio/patterns/<id>.md（每個樣式的全文）；不用樣式時刪掉舊檔。回傳挑到的 id
export function writePatternsDoc(J, pick, list = loadPatterns()) {
  const f = patternsDoc(J), dir = join(J.studio, 'patterns');
  rmSync(dir, { recursive: true, force: true });
  if (pick.how === 'off') { rmSync(f, { force: true }); return []; }
  for (const p of list) writeText(join(dir, `${p.id}.md`), `# 方案樣式（app 產生；不要修改這個檔）\n\n${patternMarkdown(p)}`);
  const ids = pick.list.map(p => p.id), others = list.filter(p => !ids.includes(p.id));
  writeText(f, ['# 方案樣式（公司過去同類專案的整理，app 產生；不要修改這個檔）', '',
    '規劃時先看：選一個最接近的樣式當骨架，在提案開頭寫一行「採用樣式：<id>」；沒有合適的寫「採用樣式：無」並說明原因。',
    '站位、節拍或 BOM 和樣式不同的地方，在提案裡說明為什麼（例如節拍要求更短、工件更重）。節拍數字是各站的模擬值，不是實機承諾。', '',
    ...(pick.list.length ? [pick.how === 'set' ? '下面是 studio.json 指定的樣式。' : '下面是 app 依需求自動挑的樣式（不一定對：不合適就從「其他樣式」改選，或寫「無」）。', '', ...pick.list.map(patternMarkdown)]
      : ['app 沒有從需求挑出明顯符合的樣式：從下面的清單選一個最接近的，或寫「採用樣式：無」。', '']),
    '## 其他樣式（全文在 `.studio/patterns/<id>.md`）', '', ...others.map(p => `- ${p.id}：${p.name}——${p.summary}`), ''].join('\n'));
  return ids;
}

// 提案裡的「採用樣式：<id>」：回傳 id、'none'（寫「無」）或 null（沒寫）
export function citedPattern(text, list = loadPatterns()) {
  const m = String(text || '').match(/採用樣式\s*[:：][\s`「『*]*([A-Za-z][\w-]*|無)/);
  if (!m) return null;
  if (m[1] === '無') return 'none';
  const id = m[1].toLowerCase();
  return list.some(p => p.id === id) ? id : null;
}

// 提示用（規劃任務）
export const PATTERN_PROMPT = '先看方案樣式 `.studio/patterns.md`（有這個檔的話）：選一個最接近的樣式當骨架，**提案開頭寫一行「採用樣式：<id>」**（沒有合適的寫「採用樣式：無」並說明原因）；站位、節拍或 BOM 和樣式不同的地方說明為什麼。';
