// 測試用假代理：從 stdin 讀提示，依劇本動作，輸出 Claude 格式的 stream-json。不連網、不耗額度。
//   規劃：先問一題 → 收到回答後寫提案
//   開發：讓 tools/verify.mjs 在沒有 web/fixed.txt 時失敗，並刻意越界改 core（測試還原）
//   修正：建立 web/fixed.txt
import { writeFileSync, mkdirSync, chmodSync, appendFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

let prompt = '';
for await (const c of process.stdin) prompt += c;
const sid = process.env.FAKE_SESSION || 'fake-' + Math.random().toString(36).slice(2, 8);
const say = o => process.stdout.write(JSON.stringify(o) + '\n');
const tool = (name, file_path) => say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name, input: { file_path } }] } });
say({ type: 'system', subtype: 'init', session_id: sid });
// FAKE_DELAY_MS：每輪先等一下（多專案並行的測試要讓兩個專案的代理執行時間重疊）
if (process.env.FAKE_DELAY_MS) await new Promise(r => setTimeout(r, Number(process.env.FAKE_DELAY_MS)));
const cwd = process.cwd(), w = (f, s) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, s); tool('Write', f); };
const log = process.env.FAKE_LOG; if (log) appendFileSync(log, prompt.split('\n')[0] + '\n');
if (process.env.FAKE_PROMPT_LOG) appendFileSync(process.env.FAKE_PROMPT_LOG, prompt + '\n=====\n');      // 整份提示（測試檢查參考站、截圖路徑）

let text = 'DONE';
const reviewN = /任務：審查(?:第一段|修改後的|第二段（[^）]*）)成品（第 (\d+) 次）/.exec(prompt)?.[1];
if (/任務：自我檢查/.test(prompt)) {
  // 自我檢查：把看到的截圖路徑寫進 web/self-review-<段>-<次>.txt；FAKE_SELF_FAIL 模擬這一輪中斷；
  // FAKE_SELF_BREAK2：第二段的自我檢查改到第一段的節拍（要被排程指紋擋下）
  if (process.env.FAKE_SELF_FAIL) { say({ type: 'result', subtype: 'error_during_execution', is_error: true, result: '中斷', session_id: sid }); process.exit(1); }
  const pass = /（第 (\d+)\/\d+ 次）/.exec(prompt)?.[1], seg2 = /自我檢查（第二段）/.test(prompt);
  w(join(cwd, `web/self-review-${seg2 ? 2 : 1}-${pass}.txt`), [...prompt.matchAll(/`([^`]+\.png)`/g)].map(m => m[1]).join('\n'));
  const pj = join(cwd, 'web/js/project.js');
  if (seg2 && process.env.FAKE_SELF_BREAK2) { writeFileSync(pj, readFileSync(pj, 'utf8').replace('total: tl.total,', 'total: tl.total + 1,')); tool('Edit', pj); }
  text = '自我檢查完成';
} else if (/任務：修改設計資料/.test(prompt) || /上一次的 result\.json 不能用/.test(prompt)) {
  // 一句話改設計（W36）：照 fixtures/design-edits.mjs 回答；第幾次由工作資料夾裡有沒有上一次的標記決定
  const { EDITS } = await import('./fixtures/design-edits.mjs'), mark = join(cwd, 'attempt.json'), old = existsSync(mark) ? JSON.parse(readFileSync(mark, 'utf8')) : null;
  const said = old?.text ?? /<<<\n([\s\S]*?)\n>>>/.exec(prompt)[1], e = EDITS.find(x => x.text === said), k = (old?.k ?? -1) + 1, a = e?.answers[Math.min(k, e.answers.length - 1)] ?? { status: 'no', reason: '假代理不認得這句話' };
  writeFileSync(mark, JSON.stringify({ text: said, k })); w(join(cwd, 'result.json'), JSON.stringify(typeof a === 'function' ? a(JSON.parse(readFileSync(join(cwd, 'machine.json'), 'utf8'))) : a));
  if (e?.tamper) { const f = join(cwd, '..', '..', '..', 'web', 'machine.json'); w(f, readFileSync(f, 'utf8').replace('1030', '999')); }
  text = '已寫 result.json';
} else if (/任務：元件補全/.test(prompt)) {
  // 元件補全：照 part.json 寫 result.json（一個合格、一個沒有來源、一個數字欄位寫錯；FAKE_ENRICH_FILE 是可以下載的網址）
  const part = JSON.parse(readFileSync(join(cwd, 'part.json'), 'utf8')), src = 'https://example.com/cam';
  w(join(cwd, 'result.json'), JSON.stringify({
    matched: true, note: `查到 ${part.name} 的原廠頁面`,
    fields: { brand: { value: '示範廠', source: src, quote: 'Brand: 示範廠', confidence: 'high' }, model: { value: 'DEMO-5MP' } },
    attrs: { 像素尺寸: { value: '3.45 µm', source: src, quote: 'Pixel size 3.45 µm', confidence: 'high' }, 幀率: { value: '很快', source: src }, 介面: { value: 'GigE', source: src, confidence: 'medium' } },
    price: { value: 21000, currency: 'TWD', date: '2026-10-01', source: src, quote: '含稅 21,000' },
    files: process.env.FAKE_ENRICH_FILE ? [{ url: process.env.FAKE_ENRICH_FILE, kind: 'datasheet', title: '規格書' }] : [],
  }));
  text = '查到 4 個欄位';
} else if (/^使用者接著說/.test(prompt)) {
  // 對話式修改的後續句：改一個檔，並「拍」一張 snap 截圖（app 會附在回覆裡）
  w(join(cwd, 'web/chat.txt'), prompt.split('\n')[2] || '');
  w(join(cwd, 'TEMP/snap/iso@1.png'), 'png');
  text = '已照你說的改：' + (prompt.split('\n')[2] || '').replace(/^> /, '');
} else if (/任務：依使用者的要求修改/.test(prompt)) {
  // 修改指令：在專案裡加一個檔，並改一個既有檔
  w(join(cwd, 'web/change.txt'), 'changed');
  const readme = join(cwd, 'README.md');
  if (process.env.FAKE_USER_EDIT) {
    // 模擬併改（本庫模式）：照真的 Claude 的順序送 tool_use → 改檔 → tool_result，停一下讓 app 記下代理改完的內容，
    // 再由「使用者」改 FAKE_USER_EDIT 指的檔（相對於站），最後代理再讀一次檔（查核點）
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'edit-1', name: 'Edit', input: { file_path: readme } }] } });
    appendFileSync(readme, '\n修改紀錄：假代理\n');
    say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'edit-1', content: 'ok' }] } });
    await new Promise(r => setTimeout(r, 800));
    const f = join(cwd, process.env.FAKE_USER_EDIT); mkdirSync(join(f, '..'), { recursive: true }); appendFileSync(f, '\n使用者同時在改\n');
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: readme } }] } });
  } else { appendFileSync(readme, '\n修改紀錄：假代理\n'); tool('Edit', readme); }
  text = '修改完成';
} else if (/segment2\.json` 的電控資料（電路圖用）要修正/.test(prompt)) {
  // 電路圖（B1）：第一次第二段規劃沒寫 electrical，被退回後補上電盤元件、I/O 與軸
  const f = join(cwd, '.studio/plan/segment2.json'), s = JSON.parse(readFileSync(f, 'utf8'));
  const c = (id, kind, title, row, size = [50, 80, 70]) => ({ id, kind, title, size, row, role: 'power', category: 'dc', model: '示意' });
  w(f, JSON.stringify({ ...s, cabinet: { ...s.cabinet, panel: [500, 700] },
    components: [c('QS1', 'isolator', '總電源隔離開關', 1), c('QF1', 'breaker', '控制支路保護', 1), c('QF2', 'breaker', '動力支路保護', 1), c('PS1', 'psu', '24 VDC 電源', 1), c('K1', 'contactor', '監控接觸器', 1), c('PLC1', 'plc', '設備 PLC', 2, [90, 90, 85]), c('IO1', 'io', '現場 I/O', 2)],
    electrical: { control: 'PLC1 / 規劃平台', links: [{ from: 'PLC1', to: 'IO1 現場 I/O', signals: '感測器與電磁閥' }], safety: { guards: 'GS1 防護門雙通道' },
      axes: [{ id: 'X1', title: 'X 軸伺服' }], io: [{ signal: 'DI00', function: '工件到位' }, { signal: 'DO00', function: '氣缸伸出' }] } }));
  text = '已補電控資料';
} else if (/任務：第二段規劃/.test(prompt)) {
  // 第二段規劃：寫提案與元件表，並列出一個用戶名稱（測試名單同步）
  w(join(cwd, '.studio/plan/segment2.md'), '# 第二段提案\n\n電盤放東側\n');
  // FAKE_SEG2_SCHED：使用者拍板要改第一段的排程（寫 scheduleChange；開發配合 FAKE_SEG2_BREAK 改節拍）
  const sched = process.env.FAKE_SEG2_SCHED ? { scheduleChange: { summary: '定位前加一段方向掃描', changes: ['工序 2 最前面加方向掃描'], cycleBefore: 10, cycleAfter: 11 } } : {};
  w(join(cwd, '.studio/plan/segment2.json'), JSON.stringify({ cabinet: { center: [1600, 450, -500], size: [600, 900, 400] }, components: [], cameras: [], ...sched }));
  w(join(cwd, '.studio/plan/client-names.txt'), '測試用戶甲\n');
  text = '第二段提案完成';
} else if (/任務：第二段開發/.test(prompt)) {
  // FAKE_SEG2_BREAK：第二段改到第一段的節拍（要被排程指紋擋下）
  const pj = join(cwd, 'web/js/project.js');
  if (process.env.FAKE_SEG2_BREAK) { writeFileSync(pj, readFileSync(pj, 'utf8').replace('total: tl.total,', 'total: tl.total + 1,')); tool('Edit', pj); }
  w(join(cwd, 'web/segment2.txt'), 'electrical');
  text = '第二段完成';
} else if (!reviewN && /排程指紋/.test(prompt) && /修正/.test(prompt)) {   // 審查提示也會提到排程指紋（已核准的排程變更），不算修正輪
  const pj = join(cwd, 'web/js/project.js');
  writeFileSync(pj, readFileSync(pj, 'utf8').replace('total: tl.total + 1,', 'total: tl.total,')); tool('Edit', pj);
  text = '已還原第一段的節拍';
} else if (reviewN) {
  // 第 1 次審查抓到 1 項必修，修好後第 2 次只剩建議補強
  // FAKE_PLAN_MUST：另外有 1 項只要改規劃文件（target: plan），規劃角色寫了 .studio/plan/plan-fixed.txt 才算修好；值是 only 時只有這一項
  const planMust = process.env.FAKE_PLAN_MUST && !existsSync(join(cwd, '.studio/plan/plan-fixed.txt')) ? [{ id: 'M2', target: 'plan', issue: '配置圖漏了場景裡的立柱', fix: '配置資料補上立柱' }] : [];
  const must = [...(reviewN === '1' && process.env.FAKE_PLAN_MUST !== 'only' && !existsSync(join(cwd, 'web/review-fixed.txt')) ? [{ id: 'M1', issue: '順序做反（違反已拍板事項）', evidence: 'web/js/project.js', fix: '改回先小後大' }] : []), ...planMust];
  w(join(cwd, `.studio/reviews/review-${reviewN}.json`), JSON.stringify({ must, suggest: [{ id: 'S1', area: '材質', item: '鋁件加細紋', priority: 1 }, { id: 'S2', area: '標籤', item: '標籤加底色', priority: 2 }], summary: '假審查' }));
  text = '審查完成';
} else if (/任務：依審查必修修改規劃文件/.test(prompt)) {
  w(join(cwd, '.studio/plan/plan-fixed.txt'), [...prompt.matchAll(/\*\*(M\d+)\*\*/g)].map(m => m[1]).join(','));
  text = '規劃文件已修正';
} else if (/任務：修正審查發現的必修問題/.test(prompt)) {
  if (/M2/.test(prompt)) w(join(cwd, 'web/plan-item-to-fix.txt'), 'wrong');     // 規劃文件的必修不該交給修正角色
  w(join(cwd, 'web/review-fixed.txt'), 'ok');
  text = '必修已修正';
} else if (/任務：渲染與細節補強/.test(prompt)) {
  const pj = join(cwd, 'web/js/project.js');
  if (process.env.FAKE_RENDER_BREAK) { writeFileSync(pj, readFileSync(pj, 'utf8').replace('total: tl.total,', 'total: tl.total + 1,')); tool('Edit', pj); }
  w(join(cwd, 'web/render-detail.txt'), 'detail');
  text = '補強完成';
} else if (/守門檢查沒有通過/.test(prompt)) {
  const pj = join(cwd, 'web/js/project.js');
  writeFileSync(pj, readFileSync(pj, 'utf8').replace('total: tl.total + 1,', 'total: tl.total,')); tool('Edit', pj);
  text = '已修正守門檢查';
} else if (/任務：配置提案/.test(prompt)) {
  w(join(cwd, '.studio/questions/site-1.json'), JSON.stringify({ id: 'site-1', header: '站位', question: '輸送帶放左邊還是右邊？', options: [{ label: '左邊', description: 'a' }, { label: '右邊', description: 'b' }], recommended: 0 }));
  text = '寫了 1 個問題';
} else if (/任務：光學需求卡/.test(prompt) || /核對 `\.studio\/optics\/card\.json`/.test(prompt)) {
  // 需求卡：第一次把沒說過的節拍亂寫成 7 秒（要被退回），修正後照原文
  const fix = /核對 `/.test(prompt), q = (value, quote) => ({ value, source: 'user', quote });
  const card = { material: q('鏡面金屬', '鏡面工件'), defectKinds: q(['刮傷', '髒污'], '刮傷與髒污都要檢出'), ...(/0\.05 mm/.test(prompt) || fix ? { defect: q(0.05, '最小 0.05 mm') } : {}), ...(fix ? {} : { takt: q(7, '鏡面工件') }) };
  w(join(cwd, '.studio/optics/card.json'), JSON.stringify(card));
  text = fix ? '已修正需求卡' : '整理好需求卡';
} else if (/任務：修改光學方案/.test(prompt)) {
  w(join(cwd, '.studio/optics/change.json'), JSON.stringify(/缺陷改成/.test(prompt) ? { no: '缺陷大小是需求，請重新提需求' } : { summary: '加偏光片，擋掉鏡面反光', changes: [{ path: 'light.polarized', value: true, why: '反光少一點' }] }));
  text = '寫好修改紀錄';
} else if (/任務：AOI 光學方案/.test(prompt) || /檢查 `\.studio\/optics\/setups\.json`/.test(prompt)) {
  // 光學方案：第一次的乙案用一般鏡頭看 0.05 mm 的缺陷（像素不夠，要被退回），修正後改成 0.5× 遠心＋平面光
  const fix = /檢查 `\.studio\/optics\/setups\.json`/.test(prompt), parts = JSON.parse(readFileSync(join(cwd, '.studio/optics/parts.json'), 'utf8'));
  const cam = { pixel: 3.45, hPx: 2448, vPx: 2048, fps: 23, interface: 'GigE', ...(parts.camera[0] ? { part: parts.camera[0].code } : {}) };
  const a = { name: '甲：5MP＋0.35× 遠心＋同軸光', rationale: '同軸光看鏡面上的髒污', setup: { camera: cam, lens: { type: '遠心', magnification: 0.35, fNumber: 8, wd: 110 }, light: { type: '同軸', size: 40 },
    scene: { wd: 110, target: { w: 20, h: 16, heightRange: 1 }, defect: 0.05, material: '鏡面金屬', defectKinds: ['髒污'] }, quantity: { camera: 1, lens: 1, light: 1 } } };
  const b = fix ? { name: '乙：5MP＋0.5× 遠心＋平面光', rationale: '平面光涵蓋較大的角度', setup: { camera: cam, lens: { type: '遠心', magnification: 0.5, fNumber: 8, wd: 110 }, light: { type: '平面', size: 80, distance: 70 }, scene: { wd: 110, exposureUs: 200 } } }
    : { name: '乙：5MP＋25 mm 鏡頭', rationale: '便宜', setup: { camera: cam, lens: { focal: 25, fNumber: 4 }, light: { type: '環形', size: 90, distance: 60 }, scene: { wd: 300, target: { w: 20, h: 16 }, defect: 0.05 } } };
  w(join(cwd, '.studio/optics/setups.json'), JSON.stringify({ setups: [a, b], compare: '甲看髒污、乙看刮傷；兩種缺陷都要檢時建議兩站' }));
  text = fix ? '已修正方案' : '提了 2 個方案';
} else if (/任務：修改評估/.test(prompt)) {
  // 修改評估：照資料庫寫回的版本改（結論改成可行、BOM 加一行工程）
  const fj = join(cwd, '.studio/plan/feasibility.json'), bj = join(cwd, '.studio/plan/bom.json');
  const f = JSON.parse(readFileSync(fj, 'utf8')), b = JSON.parse(readFileSync(bj, 'utf8'));
  w(fj, JSON.stringify({ ...f, verdict: '可行', conditions: [] }));
  w(bj, JSON.stringify({ items: [...b.items, { line: '6-02', section: '6 工程', labor: 'tech', name: '現場安裝', qty: 5, unit: '人日' }] }));
  text = '已修改評估';
} else if (/的可行性分析與 BOM，發現下列問題/.test(prompt)) {
  writeAssess(cwd, true); text = '已修正格式';
} else if (/物理適用性表（`\.studio\/plan\/physics\.json`）要修正/.test(prompt)) {
  writePhysics(cwd); text = '已補物理適用性表';
} else if (/開頭要寫一行「採用樣式/.test(prompt)) {
  // 方案樣式（C3）：補上採用樣式那一行
  const pf = join(cwd, '.studio/plan/proposal.md');
  w(pf, readFileSync(pf, 'utf8').replace(/^# 配置提案\n/, '# 配置提案\n\n採用樣式：conveyor-sorting\n'));
  text = '已補採用樣式';
} else if (/^使用者回答了你的問題/.test(prompt) || /要求修改/.test(prompt)) {
  // FAKE_NO_PATTERN：第一次不寫「採用樣式」（測試 app 請規劃角色補上）
  w(join(cwd, '.studio/plan/proposal.md'), '# 配置提案\n\n' + (process.env.FAKE_NO_PATTERN ? '' : '採用樣式：conveyor-sorting\n\n') + '輸送帶在' + (/左邊/.test(prompt) ? '左邊' : '右邊') + '\n');
  w(join(cwd, '.studio/plan/spec-summary.md'), '- 資料來源：使用者的需求原文（測試用假資料）\n- 製程流程：入料輸送 → 工作站加工 → 出料\n- 主要設備：輸送帶一條、工作台一座（示意尺寸）\n- 節拍：示意 10 秒一件\n');
  // 有「評估＋成本」的專案另外寫可行性分析與 BOM；第一次故意把市購的相機標成客製件（測試退回）
  if (!process.env.FAKE_NO_PHYSICS) writePhysics(cwd);     // FAKE_NO_PHYSICS：第一次不寫物理適用性表（測試新站退回）
  if (JSON.parse(readFileSync(join(cwd, 'studio.json'), 'utf8')).components?.includes('assess')) writeAssess(cwd, !!process.env.FAKE_ASSESS_OK);
  text = '提案完成';
} else if (/任務：第一段開發/.test(prompt)) {
  const v = join(cwd, 'tools/verify.mjs');
  w(v, `import { existsSync } from 'node:fs';\nif (!existsSync(new URL('../web/fixed.txt', import.meta.url))) { console.log('缺少 fixed.txt'); process.exit(1); }\nconsole.log('ok');\n`);
  if (process.env.FAKE_ESCAPE) {   // 模擬用 shell 繞過關卡改 core
    const f = join(cwd, '../../core/README.md'); chmodSync(f, 0o644); appendFileSync(f, '\nescape\n');
    writeFileSync(join(cwd, 'AGENTS.md'), readFileSync(join(cwd, 'AGENTS.md'), 'utf8') + '\n偷改\n');
  }
  text = '第一段完成';
} else if (/修正/.test(prompt) || /仍有問題/.test(prompt)) {
  if (!process.env.FAKE_NEVER_FIX) w(join(cwd, 'web/fixed.txt'), 'ok');
  text = '修正完成';
}
say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
// FAKE_COST：每輪回報的費用（US$，測試費用上限）
say({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: sid, num_turns: 1, usage: {}, ...(process.env.FAKE_COST ? { total_cost_usd: Number(process.env.FAKE_COST) } : {}) });
if (existsSync(join(cwd, 'NEVER'))) process.exit(1);

// 物理適用性表（B3）：七項，物料流用（輸送帶）、其他不用
function writePhysics(cwd) {
  const items = ['物料流', '掉落', '堆積', '夾持滑移', '懸垂線', '液體', '手臂扭矩'];
  w(join(cwd, '.studio/plan/physics.json'), JSON.stringify(items.map((item, i) => ({ item, use: i === 0, reason: i === 0 ? '輸送帶上的工件間距（測試用）' : '測試用假資料：這個製程沒有' + item }))));
}

// 可行性分析與 BOM（評估＋成本）；ok = false 時把市購的相機標成客製件，平台要退回
function writeAssess(cwd, ok) {
  const plan = join(cwd, '.studio/plan');
  const sections = ['結論', '需求摘要與量化指標', '技術評估', '節拍核算', '風險與對策', 'POC 項目', '需要拍板與現場確認的事', '假設值清單'];
  w(join(plan, 'feasibility.md'), '# 可行性分析\n\n' + sections.map((s, i) => `## ${i + 1}. ${s}\n\n${s}的內容。\n`).join('\n'));
  w(join(plan, 'feasibility.json'), JSON.stringify({ verdict: '有條件可行', summary: '輸送帶加龍門取放可以達成節拍，視覺定位要先打樣', conditions: ['視覺定位精度 ±0.1 mm 要打樣確認'],
    cycle: { target: 10, estimate: 8.5 }, risks: [{ risk: '反光工件', level: '中', mitigation: '同軸光' }], poc: [{ item: '視覺定位', why: '反光' }], decisions: [], assumptions: ['節拍 10 s 是示意'] }));
  w(join(plan, 'bom.json'), JSON.stringify({ items: [
    ok ? { line: '3-01', section: '3 視覺', name: '工業相機', brand: '示範', model: 'CAM-5M', spec: '5MP GigE', category: '相機與讀碼', unit: '台', qty: 2, estimate: 20000, reason: '新元件' }
      : { line: '3-01', section: '3 視覺', custom: true, name: '工業相機', spec: '5MP GigE', qty: 2, estimate: 20000 },
    { line: '4-01', section: '4 治具', custom: true, name: '定位治具', spec: 'SKD11', qty: 2, unit: '套', estimate: 90000, grade: 'C' },
    { line: '6-01', section: '6 工程', labor: 'eng', name: '機構設計', qty: 10, unit: '人日' },
  ] }));
}
