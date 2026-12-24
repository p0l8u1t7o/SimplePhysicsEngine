// 評估簡報與成本表（2026-11-14 拍板，core/SITE-RULES.md「評估簡報與成本表」）：
//   新站完成第一段後，在開發機上把可行性評估與成本分析寫到站的 docs/assessment/（不進版控）：
//     <站>-評估簡報-<日期>.pptx   公司簡報樣板（zqdeck，Python＋python-pptx），內容由資料庫的提案、可行性分析、成本表、AOI 方案與 3D 截圖組成
//     <站>-成本表-<日期>.xlsx     和介面「成本表」分頁匯出的相同（cost-xlsx.mjs）
//   部署版維持 2026-10-06 的拍板：下載時才產生、不留在主機（呼叫端判斷，這裡只負責產生）。
//   公司樣板只留本機、不進版控：VS3D_DECK_KIT 指定的資料夾，或 ~/.claude/skills、~/.claude/plugins/synced 底下的 zq-work-deck
//   （裡面要有 assets/template.pptx 與 scripts/zqdeck.py）；找不到就只產生 xlsx 並回報原因。
//   步驟流程與動畫特寫（2026-12-23）：站有 deck-steps.json 時，產生前自動用 core/tools/steps.mjs 拍 docs/steps/（過期才拍），見 prepareSteps。
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { STUDIO, readJson, readText, run, walk } from './util.mjs';
import { reportData } from './report.mjs';
import { costWorkbook } from './cost-xlsx.mjs';
import { paths, redactNames, readClientNames, readProjectNames } from './workspace.mjs';
import { componentsOf } from './assess.mjs';
import { skillRoots, subdirs } from './skills.mjs';

const KIT_OK = d => d && existsSync(join(d, 'assets', 'template.pptx')) && existsSync(join(d, 'scripts', 'zqdeck.py'));
// 公司樣板的位置；找不到回傳 null。skill 可能直接放在 skills/，也可能是同步來的外掛（plugins/synced/<帳號>/<外掛>/skills/zq-work-deck）；
//   資源回收筒（.trash）裡的是刪掉的舊版，不能用（subdirs 會跳過）
export function findDeckKit(env = process.env, home = homedir()) {
  if (env.VS3D_DECK_KIT) return KIT_OK(env.VS3D_DECK_KIT) ? env.VS3D_DECK_KIT : null;
  const found = [];
  const look = (d, depth) => {
    if (depth > 5) return;
    for (const n of subdirs(d)) { const f = join(d, n); if (n === 'zq-work-deck' && KIT_OK(f)) found.push(f); else look(f, depth + 1); }
  };
  for (const root of Object.values(skillRoots(home))) look(root, 0);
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
// 給客戶的簡報不放內部檔名與開發用語（layout2d.json、.studio/…、core/…、「core 模型盤點」）：eng.mjs 指令改寫成「工程計算」，拿掉提到內部檔名的括號；括號外還有的整句不要（回傳空字串）
const INTERNAL = /[\w-]+\.(?:md|json|svg|mjs|js)\b|\banalysis\.\w+|\.studio\b|\b(?:core|sketches|evidence)\/|core 模型/;
export const outward = s => { const t = String(s ?? '').replace(/\s*(?:node\s+)?(?:core\/tools\/)?eng\.mjs(?:\s+[a-z]+)?\s*/g, '工程計算').replace(/（[^（）]*）/g, m => INTERNAL.test(m) ? '' : m).trim(); return INTERNAL.test(t) ? '' : t; };
// 物理表的結果只留這一項自己的情境（平台把全部剛體情境寫進每一項）；沒有對應的模擬時回傳空字串，表格改放原因，不放平台內部的訊息
const PHYS_NAME = { 物料流: /物料流|輸送/, 掉落: /掉落|落料|滑槽/, 堆積: /堆/, 夾持滑移: /夾持|滑移|防竄/ };
export function physicsResult(item, result) {
  const s = String(result ?? ''); if (/^宣告要用/.test(s)) return '';
  const re = PHYS_NAME[item], head = '剛體烘焙 '; if (!re || !s.startsWith(head)) return s;
  const parts = s.slice(head.length).split('；'), own = parts.filter(x => re.test(x));
  return '剛體模擬：' + (own.length ? own : parts).join('；');
}
// 「需要拍板」只放還沒決定的事：規劃角色有時把已拍板、已定案的紀錄也寫進 decisions，不放給客戶看
export const openDecisions = list => (list || []).filter(s => !/^\s*(?:已(?:拍板|決定|定案|確認)|設計決定)/.test(String(s ?? '')));
// 需求表最後一欄是文件裡的章節（「3.5 節」「3D 排程（第 4 節）」「—」），離開文件看不懂，不放進簡報
export const noRef = s => String(s).replace(/（(?:見)?第? ?[\d.]+ ?節）/g, '').replace(/(?:：(?:—|-|[\d.]+ ?節))+$/, '');
// 文件標題（「配置提案」「可行性分析」）不算章節，避免「配置」先撞到標題
const pick = (secs, re, n = 6) => (Object.entries(secs).find(([k]) => re.test(k) && !/提案$|可行性分析$|評估報告$/.test(k))?.[1] || []).map(outward).filter(Boolean).slice(0, n);
const clip = (s, n = 70) => (s = String(s ?? '')).length > n ? s.slice(0, n - 1) + '…' : s;

// 簡報放 4 張截圖：shots.mjs 的檔名是 <視角>@<秒>.png；全景 iso 優先（取最後一張，設備都在動作中），其次是電盤配線 electrical（有第二段的站），每個視角一張
//   map- 開頭的視角是「取像對照」的配圖（mapShots），不算在這 4 張
const viewOf = p => basename(p, '.png').replace(/@[\d.]+$/, '');
//   labels：視角 id → 中文名稱（站的 web/index.html 的視角按鈕，見 viewLabels）；沒有的照 id
export function pickShots(paths, n = 4, labels = {}) {
  const byView = new Map();
  for (const p of [...paths].sort()) if (!viewOf(p).startsWith('map-')) byView.set(viewOf(p), p);      // 同一個視角留時間最晚的（依檔名排序）
  const rank = v => (i => i < 0 ? 9 : i)(['iso', 'electrical'].indexOf(v));
  const views = [...byView.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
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
export function mdTable(md, re = /對照/, max = 12) {
  let on = false; const rows = [];
  for (const raw of String(md || '').split(/\r?\n/)) {
    const h = /^#{1,4}\s+(.*)$/.exec(raw);
    if (h) { if (rows.length) break; on = re.test(h[1]); continue; }
    if (!on) continue;
    if (/^\s*\|/.test(raw)) { if (!/^\s*\|?\s*:?-{3,}/.test(raw)) rows.push(raw.split('|').slice(1, -1).map(c => plain(c))); }
    else if (rows.length && raw.trim()) break;
  }
  return rows.length > 1 ? { headers: rows[0], rows: rows.slice(1, max + 1) } : null;
}

// 設備選型表（要有「設備」與「選型」兩欄；元件編號與依據不放）：正文最多 8 列，每個子系統（第一欄）先各取一列、再照順序補滿；其餘放備忘稿。沒有這種表格回傳 null，改用章節的條列
function equipmentTable(md) {
  const t = mdTable(md, /選型|設備/, 40), a = t?.headers.findIndex(h => /設備|項目/.test(h)) ?? -1, b = t?.headers.findIndex(h => /選型|型號/.test(h)) ?? -1;
  if (a < 0 || b < 0) return null;
  const cols = [...(a > 0 ? [0] : []), a, b], rows = t.rows.map(r => cols.map(i => outward(r[i]))).filter(r => r.every(Boolean));
  const first = rows.findIndex.bind(rows), lead = rows.map((r, i) => first(x => x[0] === r[0]) === i), order = rows.map((_, i) => i).sort((i, j) => lead[j] - lead[i] || i - j);
  const main = new Set(order.slice(0, 8));
  return rows.length ? { headers: cols.map(i => t.headers[i]), rows: rows.filter((_, i) => main.has(i)), rest: rows.filter((_, i) => !main.has(i)).map(r => r.slice(-2).join('：')) } : null;
}
// 站位配置表（要有「設備」欄）：拿掉代號欄，說明裡的內部檔名也拿掉；有步驟流程時「站位配置」單獨一頁用
const layoutTable = md => {
  const t = mdTable(md, /站位|配置/, 24), keep = t?.headers.map((h, i) => /^(?:id|代號|編號)$/i.test(h) ? -1 : i).filter(i => i >= 0) ?? [];
  return t?.headers.some(h => /設備/.test(h)) && keep.length > 1 ? { headers: keep.map(i => t.headers[i]), rows: t.rows.map(r => keep.map(i => outward(r[i]))) } : null;
};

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

// 步驟流程與動畫特寫（簡報的「步驟流程總覽」「步驟特寫」頁）：站的 docs/steps/（core/tools/steps.mjs 照 deck-steps.json 拍的，只留本機）。
//   圖片路徑轉成絕對路徑，缺圖的步驟略過（列在 missing）；沒有或讀不懂 steps.json 回傳 null
export function siteSteps(J) {
  const dir = join(J.dir, 'docs', 'steps'), missing = [];
  let j = null; try { j = readJson(join(dir, 'steps.json'), null); } catch { /* 寫到一半或格式壞掉：當成沒有，會重拍 */ }
  if (!Array.isArray(j?.steps)) return null;
  const size = f => { try { return statSync(f).size; } catch { return 0; } };
  const steps = j.steps.filter(s => s && typeof s === 'object').map(s => ({ ...s, image: s.image ? join(dir, basename(String(s.image))) : '' }))
    .filter(s => { const ok = s.image && size(s.image) > 0; if (!ok) missing.push(String(s.id || s.title || s.n || '?')); return ok; });
  return { title: String(j.title || ''), note: String(j.note || ''), source: String(j.source || ''), steps, missing, warnings: Array.isArray(j.warnings) ? j.warnings.map(String) : [] };
}
// 設定檔裡的步驟代號（沒有 id 的寫第幾步）；用來找出沒有拍到的步驟
const specIds = J => { try { return (readJson(join(J.dir, 'deck-steps.json'), {}).steps ?? []).map((s, i) => String(s?.id ?? `第 ${i + 1} 步`)); } catch { return []; } };
// 截圖的來源雜湊：用截圖工具自己的 stepsSource（兩邊同一套算法）；工具沒有這個函式就回傳 null，改比檔案時間
async function stepsHash(tool, dir) {
  try {
    if (!/export\s+(?:async\s+)?(?:function|const)\s+stepsSource\b/.test(readText(tool))) return null;
    return await (await import(pathToFileURL(tool).href)).stepsSource(dir) || null;
  } catch { return null; }
}
const newerThanSteps = J => {
  const at = f => { try { return statSync(f).mtimeMs; } catch { return 0; } }, js = join(J.dir, 'web', 'js'), mine = at(join(J.dir, 'docs', 'steps', 'steps.json'));
  return [join(J.dir, 'deck-steps.json'), join(J.dir, 'web', 'machine.json'), ...(existsSync(js) ? walk(js).map(r => join(js, r)) : [])].some(f => at(f) > mine);
};
// 產生簡報前備好步驟特寫：有 deck-steps.json 而截圖還沒拍、缺圖或過期時先執行截圖工具。失敗只加警告，照樣出簡報（用拍到的，或上次的）
//   回傳 { steps, warnings }；steps 是 siteSteps 的結果或 null
export async function prepareSteps(ws, J, { log = () => {}, timeout = 10 * 60e3 } = {}) {
  const warnings = [], few = (list, n = 5) => [...list.slice(0, n), ...(list.length > n ? [`…另有 ${list.length - n} 則`] : [])];
  if (!existsSync(join(J.dir, 'deck-steps.json'))) return { steps: null, warnings: ['沒有 deck-steps.json：簡報沒有步驟流程與動畫特寫（格式見 core/README.md「步驟特寫」）'] };
  const tool = join(paths(ws).core, 'tools', 'steps.mjs');
  let before = siteSteps(J), old = '';
  if (!existsSync(tool)) warnings.push(`這裡的 core 沒有 tools/steps.mjs（core 版本較舊），不能拍步驟特寫：${before ? '沿用現有的截圖' : '簡報沒有步驟流程與動畫特寫'}`);
  else {
    const hash = await stepsHash(tool, J.dir), stale = s => hash ? s.source !== hash : newerThanSteps(J);
    const why = !before ? '還沒拍過' : before.missing.length ? `缺 ${before.missing.length} 張圖` : stale(before) ? '站的程式或設定改過' : '';
    if (why) {
      log(`  拍步驟特寫（${why}）…`);
      const r = await run(process.execPath, [tool, J.id], { cwd: ws, signal: AbortSignal.timeout(timeout) }), now = siteSteps(J);
      if (!now || stale(now)) {      // 工具沒有寫出新的 steps.json
        old = now ? '，沿用上次拍的截圖（畫面可能過期）' : '，簡報沒有步驟流程與動畫特寫';
        const why2 = r.out.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('✗')).slice(-2).join('；') || r.out.trim().split(/\r?\n/).pop()?.slice(0, 160) || '沒有輸出';
        warnings.push(`步驟特寫沒有拍成${old}：${why2}`);
      }
      before = now;
    }
  }
  if (before) {
    // 簡報會重新編號，看不出少了哪一步：沒有圖的步驟（事件、視角找不到，或圖檔不見）一定全部列出來，不受下面的則數限制
    const have = new Set(before.steps.map(s => String(s.id))), lost = [...new Set([...specIds(J).filter(id => !have.has(id)), ...before.missing])];
    if (lost.length) warnings.push(`步驟特寫：這 ${lost.length} 步沒有圖，簡報略過：${lost.join('、')}`);
    if (!old) warnings.push(...few(before.warnings).map(w => `步驟特寫：${w}`));
    if (!before.steps.length) warnings.push('步驟特寫沒有可用的截圖：簡報沒有步驟流程與動畫特寫');
  }
  return { steps: before?.steps.length ? before : null, warnings };
}
// 總覽頁尾的說明：{n:步驟 id} 換成簡報上的編號，{sum:id..id} 換成這幾步的時間合計（秒，由排程算）；用到的步驟有缺就整句不放，免得數字錯
function stepsNote(st) {
  let ok = true; const at = id => st.steps.findIndex(s => s.id === id);
  const note = String(st.note || '').replace(/\{(?:n:([\w-]+)|sum:([\w-]+)\.\.([\w-]+))\}/g, (_, n, from, to) => {
    if (n) { ok &&= at(n) >= 0; return at(n) + 1; }
    const a = at(from), b = at(to), part = a >= 0 && b >= a ? st.steps.slice(a, b + 1) : [];
    if (!part.length || part.some(s => typeof s.seconds !== 'number') || part.at(-1).n - part[0].n !== part.length - 1) { ok = false; return ''; }
    return part.reduce((t, s) => t + s.seconds, 0).toFixed(1);
  });
  return ok && !/[{}]/.test(note) ? note : '';
}
// 給 Python 的步驟資料：重新編號 1、2、3…（中間有步驟沒拍到時總覽與特寫的編號才連續），文字遮掉用戶名稱
export function stepsData(st, red = s => String(s ?? '')) {
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null, unit = v => num(v) != null && v >= 0 && v <= 1;
  if (!st?.steps?.length) return null;
  return { title: red(st.title || ''), note: red(stepsNote(st)), steps: st.steps.slice(0, 16).map((s, i) => ({
    n: i + 1, branch: s.branch === true, group: red(s.group ?? ''), groupTitle: red(s.groupTitle || ''), title: red(s.title || s.id || ''), t: num(s.t), seconds: num(s.seconds), image: s.image,
    points: (Array.isArray(s.points) ? s.points : []).filter(Boolean).slice(0, 3).map(p => red(p)),
    marks: (Array.isArray(s.marks) ? s.marks : []).filter(m => m?.text && unit(m.x) && unit(m.y)).slice(0, 4).map(m => ({ text: red(m.text), x: m.x, y: m.y })),
  })) };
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
    steps: steps.map(([name, sec]) => [red(clip(name, 70)), sec]),
    total: motion?.result.total ?? null, target: motion?.result.target ?? cy.target ?? null,
    estimate: cy.estimate ?? null, schedule: cy.schedule ?? null, bottleneck: bottleneck ? red(clip(bottleneck, 70)) : '',
    notes: motion ? [] : pick(feas, /節拍/, 8).map(x => red(clip(x, 80))),
  };
  const physics = (Array.isArray(data.physics) ? data.physics : []).map(x => ({ item: red(x.item), use: !!x.use, reason: red(clip(outward(x.reason), 300)), result: red(clip(outward(physicsResult(x.item, x.result)), 300)) }));
  const evidence = ev.filter(e => e?.topic).map(e => ({ topic: red(clip(e.topic, 60)), tool: TOOL_LABEL[e.tool] || red(e.tool || ''), summary: red(clip(e.summary || '', 300)), ok: e.result ? e.result.ok !== false : null }));
  const chosen = (d.aoi || []).filter(a => a.status === 'chosen');
  const optics = chosen.map(a => { const rs = a.result?.results || [], n = k => rs.filter(r => r.status === k).length; return red(`${clip(a.name, 30)}：通過 ${n('ok')} 項、注意 ${n('warn')} 項、不通過 ${n('fail')} 項`); });
  // 模擬與實機的界線：固定說明＋依這個專案用到的計算補上
  const used = new Set([...evidence.map(e => e.tool), ...physics.filter(x => x.use).map(x => x.item)]);
  // 只列這個專案真的有算的項目（2026-12-24：只算滑移的站也寫了「落點、堆積」，和物理適用性那一頁矛盾）
  const rigidOf = xs => [[/物料流|掉落/, '落點'], [/物料流|堆積/, '堆積'], [/物料流|夾持滑移/, '滑移']].filter(([re]) => xs.some(x => re.test(x))).map(x => x[1]);
  const rigidUsed = rigidOf(physics.filter(x => x.use).map(x => x.item));
  const rigid = rigidUsed.length ? rigidUsed : rigidOf(evidence.map(e => e.tool));      // 剛體依據的標籤固定是「剛體物料流」，分不出算的是哪一種；有列物理適用性就以它為準
  const limits = [
    '3D 動畫的節拍來自排程：手臂用型錄速度乘使用率、五次 S 曲線，夾爪、氣缸、等待時間是假設值；實機要用控制器的實際加減速與路徑重新量測',
    '干涉檢查只比對 3D 外形（設備為示意模型），不含線材、管路、治具細節與安裝公差',
    ...(used.has('手臂扭矩') || used.has('手腕負載') ? ['手臂動力學參數與扭矩上限是估計值（只做量級評估），正式選型要用廠商的負載與力矩計算'] : []),
    ...(rigid.length ? [`剛體物理用簡化形狀與假設的摩擦、彈性係數，${rigid.join('、')}只看趨勢，要以打樣驗證`] : []),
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
  const redTable = t => t && { headers: t.headers.map(red), rows: t.rows.map(r => r.map(red)), ...(t.rest ? { rest: t.rest.map(red) } : {}) };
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
    decisions: openDecisions(data.decisions).map(outward).filter(Boolean).map(red), assumptions: (data.assumptions || []).map(red),
    process: pick(prop, /製程|流程/).map(x => red(clip(x))), layout: pick(prop, /站位|配置/).map(x => red(clip(x))),
    equipment: pick(prop, /選型|設備/, 8).map(x => red(clip(x))),
    layoutTable: redTable(layoutTable(d.proposal?.content)), equipmentTable: redTable(equipmentTable(d.proposal?.content)), scope: pick(prop, /範圍/).map(x => red(clip(x))),
    requirement: pick(feas, /需求|指標/).map(x => red(clip(noRef(x), 140))),
    cost: s ? { equipment: Math.round(s.equipment || 0), labor: Math.round(s.labor || 0), laborDays: s.laborDays || 0, option: Math.round(s.option || 0),
      contingency: Math.round(s.contingency || 0), total: Math.round(s.total || 0), low: Math.round(s.low || 0), high: Math.round(s.high || 0), taxed: Math.round(s.taxed || 0),
      contingencyRate: b.settings?.contingency ?? null, taxRate: b.settings?.tax ?? null, flags: s.flags || {}, sections, name: red(b.bom?.name || ''), updated: (b.bom?.updated_at || '').slice(0, 10) } : null,
    lines: b ? b.lines.map(l => ({ line: red(l.line), section: red(l.section || ''), name: red(clip(l.name, 60)), code: l.code || '', spec: red(clip([l.model, l.spec].filter(Boolean).join('｜'), 200)),
      qty: l.qty, unit: red(l.unit || ''), unit_twd: l.unit_twd == null ? null : Math.round(l.unit_twd), subtotal: Math.round(l.subtotal || 0), grade: l.grade || '', noPrice: (l.flags || []).includes('noPrice') })) : [],
    // 技術評估（B7）：子系統評估、節拍分項（工程計算依據或可行性的節拍核算）、物理適用性、工程計算依據、模擬與實機的界線
    tech: techData(data, feas, d, red),
    aoi: (d.aoi || []).filter(a => a.status === 'chosen').map(a => ({ name: red(a.name), rows: (a.result?.results || []).filter(r => r.status !== 'info' || r.value != null).slice(0, 10)
      .map(r => ({ label: red(r.label), value: r.value == null ? '—' : `${r.value}${r.unit ? ' ' + r.unit : ''}`, status: r.status || '', note: red(clip(r.note || '', 40)) })) })),
    shots: pickShots(d.shots, 4, d.viewLabels || {}),
    // 步驟流程總覽與步驟特寫（siteSteps）；沒有就是 null，不出頁
    steps: stepsData(d.steps, red),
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
//   PowerPoint 只有一個執行個體：使用者已經開著時，New-Object 拿到的就是他的那一個。所以只關自己開的簡報，
//   而且本來沒有在執行、關掉後也沒有別的簡報開著（轉圖期間使用者可能開了檔）時才 Quit。
//   沒有視窗的 POWERPNT 可能是上一次轉圖正在結束：最多等 5 秒，免得誤認成使用者開的而留下沒人關的程式
export function renderScript(pptx, outDir) {
  const q = s => `'${String(s).replace(/'/g, "''")}'`;
  return [`$ErrorActionPreference = 'Stop'`, `$procs = { @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue) }`,
    `& $procs | Where-Object { $_.MainWindowHandle -eq 0 } | ForEach-Object { [void]$_.WaitForExit(5000) }`, `$running = @(& $procs).Count -gt 0`,
    `$ppt = New-Object -ComObject PowerPoint.Application`, `$p = $null`,
    `try { $p = $ppt.Presentations.Open(${q(pptx)}, $true, $false, $false); foreach ($s in $p.Slides) { $s.Export((Join-Path ${q(outDir)} ('slide-{0:D2}.png' -f $s.SlideIndex)), 'PNG', 1280, 720) } }`
      + ` finally { if ($p) { try { $p.Close() } catch { } }; if (-not $running -and $ppt.Presentations.Count -eq 0) { $ppt.Quit() } }`].join('; ');
}
export function renderDeck(pptx, outDir) {
  if (process.platform !== 'win32') return { error: '不是 Windows，沒有 PowerPoint 可以轉圖片' };
  let r, dir = null;
  try {
    rmSync(outDir, { recursive: true, force: true }); mkdirSync(outDir, { recursive: true });
    // 開複本：使用者可能正開著同一份簡報，關閉時不能關到他的視窗。複本放系統暫存區：PowerPoint 卡住沒放開時，不會擋到下次清空 outDir
    dir = mkdtempSync(join(tmpdir(), 'vs3d-deck-'));
    const copy = join(dir, 'render.pptx');
    copyFileSync(pptx, copy);
    r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', renderScript(copy, outDir)], { encoding: 'utf8', windowsHide: true, timeout: 180000 });
  } catch (e) { return { error: `轉圖前準備檔案失敗（${e.code || e.message}）` }; }
  finally { try { if (dir) rmSync(dir, { recursive: true, force: true }); } catch { /* 還被 PowerPoint 占用：留在系統暫存區 */ } }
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
export async function buildProjectDeck(db, ws, J, { shotsDir = null, outDir, log = () => {}, kit = findDeckKit(), python } = {}) {
  const pj = readJson(join(J.dir, 'project.json'), {}), state = readJson(J.state, {}), project = J.repo ? '@' + J.id : J.id;
  // 會出簡報（有樣板、有評估資料）才拍步驟特寫
  const st = kit && (db.assess.latest(project, 'feasibility') || db.bom.get(project)) ? await prepareSteps(ws, J, { log }) : { steps: null, warnings: [] };
  const r = buildAssessmentDeck(db, { project, name: J.id, title: pj.title || J.id, components: componentsOf(readJson(J.studioJson, {})),
    shots: projectShots(J, { shotsDir, state }), viewLabels: viewLabels(J), sims: simShots(J), faces: simFaces(J), steps: st.steps, outDir, names: [...new Set([...readClientNames(ws), ...readProjectNames(J)])], kit, ...(python ? { python } : {}) });
  r.warnings.unshift(...st.warnings);
  return r;
}

// 產生簡報與成本表。project：資料庫裡的專案代號（本庫的站是 @<名稱>）；outDir：輸出資料夾（站的 docs/assessment/）
//   回傳 { pptx, xlsx, warnings }；沒有任何評估資料時丟出錯誤
export function buildAssessmentDeck(db, { project, name, title, components = [], shots = [], viewLabels = {}, sims = [], faces = [], steps = null, outDir, names = [], kit = findDeckKit(), python = process.env.VS3D_PYTHON || 'python' }) {
  const d = { ...reportData(db, { project, title, components, shots }), shots, viewLabels, sims, faces, steps };      // reportData 只留前 6 張；簡報自己挑（pickShots）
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
    // -I 會忽略 PYTHONIOENCODING，要用 -X utf8，錯誤訊息的中文才不會變亂碼
    const r = spawnSync(python, ['-I', '-X', 'utf8', join(STUDIO, 'tools', 'assessment_deck.py'), kit, json, pptx], { encoding: 'utf8', windowsHide: true });
    if (r.error) warnings.push(`執行 Python 失敗（${r.error.code || r.error.message}）：需要 Python 與 python-pptx（requirements.txt）；這次只產生 xlsx`);
    else if (r.status !== 0) warnings.push(`簡報產生失敗：${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`);
    else out.pptx = pptx;
  } finally { rmSync(json, { force: true }); }
  return out;
}
