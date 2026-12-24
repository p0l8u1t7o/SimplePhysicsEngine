// 評估簡報（lib/deck.mjs）：Markdown 章節、截圖挑選、給 Python 的資料（名稱遮蔽、成本分段）、步驟流程與動畫特寫（自動截圖、排版）、轉圖
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { mdSections, pickShots, deckData, findDeckKit, techData, siteSteps, stepsData, prepareSteps, renderScript, renderDeck, buildProjectDeck, outward, openDecisions, noRef } from '../lib/deck.mjs';
import { availableSkills } from '../lib/skills.mjs';
import { REPO, STUDIO } from '../lib/util.mjs';

const tmp = t => { const d = mkdtempSync(join(tmpdir(), 'deck-')); t.after(() => rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };
const put = (f, body = 'x', at = null) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); if (at) utimesSync(f, new Date(at), new Date(at)); return f; };

test('mdSections：章節取條列、拿掉 Markdown 標記、表格列併成一行（表頭列不收）；H1 文件標題不算章節', () => {
  const s = mdSections('# 配置提案：甲（第 2 版）\n\n採用樣式：x\n\n## 1. 製程流程\n\n- **入料**輸送\n- 視覺 `cam`\n\n## 2. 站位配置\n\n| 項目 | 尺寸 |\n|---|---|\n| 輸送線 | 4.5 m |\n| 龍門 | 2 m |\n');
  assert.deepEqual(s['製程流程'], ['入料輸送', '視覺 cam']);
  assert.deepEqual(s['站位配置'], ['輸送線：4.5 m', '龍門：2 m']);
  assert.deepEqual(Object.keys(s), ['製程流程', '站位配置']);      // 「配置提案：…」不會被當成「配置」章節
});

test('節拍分項最多 10 列（留最久的 9 步、照原順序，其餘併一列）；瓶頸是站的數字編號時改用最久的步驟', () => {
  const steps = Array.from({ length: 15 }, (_, i) => [`步驟 ${i + 1}`, i === 5 ? 100 : i === 13 ? 50 : 10]);
  const t = techData({ evidence: [{ tool: 'motion', topic: '節拍', result: { steps, total: 240 } }], cycle: { schedule: 240, bottleneck: '0' } }, {}, {});
  assert.equal(t.cycle.steps.length, 10);
  assert.deepEqual(t.cycle.steps.slice(0, 9).map(x => x[0]), ['步驟 1', '步驟 2', '步驟 3', '步驟 4', '步驟 5', '步驟 6', '步驟 7', '步驟 8', '步驟 14']);
  assert.deepEqual(t.cycle.steps[9], ['其餘 6 項（較短的步驟）', 60]);
  assert.equal(t.cycle.bottleneck, '步驟 6 100 s（42%）');
  assert.equal(techData({ cycle: { bottleneck: '焊接站' } }, {}, {}).cycle.bottleneck, '焊接站');
});

test('模擬與實機的界線：剛體物理只列這個專案有算的項目；沒列物理適用性、只有剛體依據時才全部列', () => {
  const lim = d => techData(d, {}, {}).limits.filter(x => x.startsWith('剛體物理')), ev = [{ tool: 'physics', topic: '滑移', result: {} }];
  const slip = lim({ evidence: ev, physics: [{ item: '掉落', use: false }, { item: '堆積', use: false }, { item: '夾持滑移', use: true }] });
  assert.equal(slip.length, 1);
  assert.match(slip[0], /，滑移只看趨勢/);
  assert.doesNotMatch(slip[0], /落點|堆積/);
  assert.match(lim({ evidence: ev })[0], /落點、堆積、滑移只看趨勢/);
  assert.deepEqual(lim({ physics: [{ item: '夾持滑移', use: false }] }), []);
});

test('pickShots：iso 優先、每個視角一張（時間最晚）、圖說拿掉時間', () => {
  const r = pickShots(['d/abb@37.2.png', 'd/iso@0.png', 'd/iso@116.4.png', 'd/line@14.4.png', 'd/zz@1.png', 'd/aa@2.png'], 3);
  assert.deepEqual(r.map(x => x.caption), ['iso', 'aa', 'abb']);
  assert.equal(r[0].path, 'd/iso@116.4.png');
});

test('pickShots：有電盤配線視角時排在全景後面', () => {
  assert.deepEqual(pickShots(['d/a@1.png', 'd/b@1.png', 'd/electrical@5.png', 'd/iso@0.png'], 3).map(x => x.caption), ['iso', 'electrical', 'a']);
});
test('pickShots：有視角名稱時圖說用中文名稱', () => {
  assert.deepEqual(pickShots(['d/iso@0.png', 'd/load@3.png'], 4, { iso: '全景', load: '上下料' }).map(x => x.caption), ['全景', '上下料']);
});

test('deckData：用戶名稱遮掉、站位不撞文件標題、成本依子系統分段', () => {
  const d = {
    title: '甲公司分揀機', at: new Date('2026-11-14T00:00:00Z'), shots: [], aoi: [],
    proposal: { version: 1, content: '# 配置提案\n\n## 製程流程\n\n- 甲公司的料先進輸送帶\n\n## 站位配置\n\n- 輸送線 4.5 m\n' },
    feasibility: { version: 2, verdict: '有條件可行', data: { verdict: '有條件可行', summary: '甲公司要先做 POC', conditions: ['間距 ≥ 150 mm'], risks: [{ risk: 'r', level: '高', mitigation: 'm' }] } },
    bom: { bom: { name: 'R1', updated_at: '2026-10-06T00:00:00Z' }, settings: { contingency: .15, tax: .05 },
      summary: { equipment: 100, labor: 50, laborDays: 2, contingency: 10, total: 160, low: 140, high: 190, taxed: 168, flags: {} },
      lines: [{ line: '1-01', section: '1 手臂', name: '手臂', qty: 1, unit: '台', subtotal: 80 }, { line: '1-02', section: '1 手臂', name: '夾爪', qty: 1, unit: '組', subtotal: 20 },
        { line: '2-01', section: '2 視覺', name: '相機', qty: 2, unit: '台', subtotal: 40 }] },
  };
  const x = deckData(d, { names: ['甲公司'] });
  assert.equal(x.title, '（用戶）分揀機');
  assert.equal(x.summary, '（用戶）要先做 POC');
  assert.deepEqual(x.process, ['（用戶）的料先進輸送帶']);
  assert.deepEqual(x.layout, ['輸送線 4.5 m']);
  assert.deepEqual(x.cost.sections, [{ name: '1 手臂', lines: 2, subtotal: 100 }, { name: '2 視覺', lines: 1, subtotal: 40 }]);
  assert.ok(!JSON.stringify(x).includes('甲公司'));
});

test('findDeckKit：VS3D_DECK_KIT 指到不完整的資料夾就回傳 null（只產生 xlsx）', () => {
  assert.equal(findDeckKit({ VS3D_DECK_KIT: 'Z:/no/such/kit' }), null);
});

test('簡報目視檢查與修改的提示：列出每頁圖片、輸出檔名、內容問題與修改範圍', async () => {
  const { taskPrompt } = await import('../lib/prompts.mjs');
  const J = { dir: 'D', id: 'X', repo: true, plan: 'D/.studio/plan', studio: 'D/.studio' }, base = { ws: 'W', J, adapter: {}, scope: 'S' };
  const p = taskPrompt('review', 'deckReview', { ...base, pngs: ['.studio/deck-render/slide-01.png', '.studio/deck-render/slide-02.png'], n: 2 });
  assert.match(p, /slide-02\.png/); assert.match(p, /\.studio\/reviews\/deck-2\.json/); assert.match(p, /"fix": "content"/);
  const q = taskPrompt('plan', 'deckRevise', { ...base, issues: [{ slide: 5, kind: 'overflow', where: '右欄', text: '很長的說明', suggestion: '縮短' }] });
  assert.match(q, /第 5 頁（overflow）右欄：很長的說明 → 縮短/); assert.match(q, /verdict）、成本金額與元件不要改/);
});

// ---------------------------------------------------------------- 公司樣板的位置
const kitAt = (root, at) => { put(join(root, 'assets', 'template.pptx'), 'x', at); put(join(root, 'scripts', 'zqdeck.py'), '# kit', at); put(join(root, 'SKILL.md'), '# kit', at); return root; };
test('findDeckKit：跳過資源回收筒，找得到同步外掛裡的樣板；同時有好幾份取最新的', t => {
  const home = tmp(t), skills = join(home, '.claude', 'skills'), plugins = join(home, '.claude', 'plugins', 'synced');
  assert.equal(findDeckKit({}, home), null, '沒有 .claude 資料夾');
  kitAt(join(skills, '.trash', '1796-x', 'zq-work-deck'), '2026-12-20'); kitAt(join(plugins, '.bucket-acct', 'zq-work-deck', 'skills', 'zq-work-deck'), '2026-12-21');
  assert.equal(findDeckKit({}, home), null, '只有刪掉的舊版');
  const synced = kitAt(join(plugins, 'acct', 'zq-work-deck', 'skills', 'zq-work-deck'), '2026-12-02');
  assert.equal(findDeckKit({}, home), synced);
  const local = kitAt(join(skills, 'synced', 'acct', 'zq-work-deck'), '2026-12-10');
  assert.equal(findDeckKit({}, home), local);
  assert.equal(findDeckKit({ VS3D_DECK_KIT: synced }, home), synced, '環境變數優先');
  assert.equal(availableSkills(null, { home })['zq-work-deck'], local, '給代理的 skills 用同一套找法');
});

// ---------------------------------------------------------------- 步驟特寫的資料
const STEP = (id, n, extra = {}) => ({ id, n, group: 'A', groupTitle: 'A 取料', title: `步驟 ${id}`, t: n * 2, seconds: 3.7, image: `0${n}-${id}.png`, points: [], marks: [], ...extra });
test('siteSteps：圖片轉絕對路徑、缺圖與空檔略過、圖片只從 docs/steps/ 拿；沒有或壞掉的 steps.json 回傳 null', t => {
  const J = { dir: tmp(t) }, dir = join(J.dir, 'docs', 'steps');
  assert.equal(siteSteps(J), null);
  put(join(dir, 'steps.json'), '{ "steps": [');
  assert.equal(siteSteps(J), null);
  put(join(dir, '01-a.png')); put(join(dir, '03-c.png'), ''); put(join(J.dir, 'secret.png'));
  put(join(dir, 'steps.json'), { title: '流程', source: 'h1', steps: [STEP('a', 1), STEP('b', 2), STEP('c', 3), STEP('d', 4, { image: '../../secret.png' }), null], warnings: ['w'] });
  const s = siteSteps(J);
  assert.deepEqual(s.steps.map(x => x.image), [join(dir, '01-a.png')]);
  assert.deepEqual(s.missing, ['b', 'c', 'd']);
  assert.deepEqual([s.title, s.source, s.warnings], ['流程', 'h1', ['w']]);
});

test('stepsData：重新編號、文字遮掉用戶名稱、重點 3 條與標註 4 個為限、沒有秒數是 null', () => {
  const x = deckData({ title: 't', at: new Date('2026-12-23T00:00:00Z'), shots: [], aoi: [], steps: { title: '甲公司的流程', steps: [
    STEP('a', 2, { groupTitle: 'A 甲公司台車', title: '甲公司取料', image: 'D/01-a.png', points: ['甲公司 1', '2', '3', '4'],
      marks: [{ text: '甲公司拉扣', x: .5, y: 0 }, { text: '圖外', x: 1.2, y: .5 }, { text: '', x: .1, y: .1 }, { text: '沒座標' }, ...['1', '2', '3', '4'].map(text => ({ text, x: .1, y: .2 }))] }),
    STEP('c', 5, { seconds: null, image: 'D/05-c.png' }) ] } }, { names: ['甲公司'] });
  assert.ok(!JSON.stringify(x).includes('甲公司'));
  assert.deepEqual(x.steps.steps.map(s => [s.n, s.seconds]), [[1, 3.7], [2, null]]);
  assert.equal(x.steps.steps[0].points.length, 3);
  assert.deepEqual(x.steps.steps[0].marks.map(m => m.text), ['（用戶）拉扣', '1', '2', '3']);
  assert.equal(x.steps.steps[0].image, 'D/01-a.png');
  assert.equal(stepsData(null), null); assert.equal(stepsData({ steps: [] }), null);
});

test('stepsData：頁尾說明的編號照簡報、合計照排程；用到的步驟沒拍到或沒有時間就整句不放；分支步驟留記號', () => {
  const st = (steps, note) => stepsData({ title: 't', note, steps }), three = [STEP('a', 1), STEP('b', 2, { seconds: 4.25 }), STEP('c', 3, { branch: true })];
  assert.equal(st(three, '步驟 {n:b}～{n:c}，合計 {sum:a..b} s').note, '步驟 2～3，合計 8.0 s');
  assert.deepEqual(st(three, '').steps.map(s => s.branch), [false, false, true]);
  assert.equal(st(three.slice(1), '第 {n:b} 步').note, '第 1 步', '前面少一步時跟著重新編號');
  assert.equal(st([three[0], three[2]], '合計 {sum:a..c} s').note, '', '中間少一步，合計會少算');
  for (const note of ['{n:x}', '{sum:c..a}', '{其他}']) assert.equal(st(three, note).note, '', note);
  assert.equal(st([STEP('a', 1, { seconds: null })], '{sum:a..a} s').note, '');
});

test('提案的內部檔名不進簡報：括號拿掉、整句提到的不放；站位與選型有表格時照表格', () => {
  assert.deepEqual(openDecisions(['已拍板：前面板朝外', '設計決定（可再調整）：滑座 400 mm', ' 已定案：A 站', '要不要加第二台台車', '已知風險的處理方式']), ['要不要加第二台台車', '已知風險的處理方式']); assert.deepEqual(openDecisions(undefined), []);
  assert.equal(outward('換算 71.4% 覆蓋率（`evidence/reach.json`）'), '換算 71.4% 覆蓋率'); assert.equal(outward('座標以 layout2d.json 為準'), ''); assert.equal(outward('手臂 SRA166（core 模型）'), '手臂 SRA166'); assert.equal(outward('節拍 72.8 s（示意）'), '節拍 72.8 s（示意）'); assert.equal(outward('用 eng.mjs payload 估負載'), '用工程計算估負載');
  const rows = [...'AAAAAAAB'].map((s, i) => `| ${s} | 設備 ${i} | 型號 ${i} | 元件 ${i} |`), d = content => deckData({ title: 't', at: new Date('2026-12-23T00:00:00Z'), shots: [], aoi: [], proposal: { version: 1, content } }, { names: ['甲公司'] });
  const x = d(`## 1. 站位配置\n\n| ID | 設備 | 說明 |\n|---|---|---|\n| P1 | 台車 | 甲公司提供（見 layout2d.json） |\n\n## 2. 設備選型\n\n| 子系統 | 設備 | 選型 | 元件 |\n|---|---|---|---|\n${rows.join('\n')}\n| C | 設備 8 | 型號 8 | 元件 8 |\n`);
  assert.deepEqual(x.layoutTable, { headers: ['設備', '說明'], rows: [['台車', '（用戶）提供']] });
  assert.deepEqual(x.equipmentTable.headers, ['子系統', '設備', '選型']); assert.equal(x.equipmentTable.rows.length, 8);
  assert.deepEqual(x.equipmentTable.rows.map(r => r[0]).join(''), 'AAAAAABC', '每個子系統都有'); assert.deepEqual(x.equipmentTable.rest, ['設備 6：型號 6']);
  const list = d('## 站位配置\n\n- 台車在左\n\n## 設備選型\n\n- 手臂\n'); assert.ok(!list.layoutTable && !list.equipmentTable); assert.deepEqual([list.layout, list.equipment], [['台車在左'], ['手臂']]);
});

// ---------------------------------------------------------------- 產生簡報前自動拍
// 假的截圖工具：stepsSource 用設定檔與 web/js 的內容；執行時記一次，照 mode 檔成功、部分成功或失敗
const TOOL = `import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
export function stepsSource(dir) { return 'h' + readFileSync(join(dir, 'deck-steps.json'), 'utf8') + readFileSync(join(dir, 'web', 'js', 'project.js'), 'utf8'); }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ws = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), dir = join(ws, 'projects', process.argv[2]), out = join(dir, 'docs', 'steps');
  appendFileSync(join(ws, 'calls.txt'), process.argv.slice(2).join(' ') + ' @ ' + (process.cwd().length === join(ws).length) + '\\n');
  const mode = existsSync(join(ws, 'mode')) ? readFileSync(join(ws, 'mode'), 'utf8') : '';
  if (mode === 'crash') { console.log('✗ 頁面載入逾時：window.sim 沒有就緒'); process.exit(1); }
  mkdirSync(out, { recursive: true }); writeFileSync(join(out, '01-a.png'), 'x');
  writeFileSync(join(out, 'steps.json'), JSON.stringify({ title: 'T', source: stepsSource(dir), steps: [{ id: 'a', n: 1, title: 'a', image: '01-a.png' }], warnings: mode === 'partial' ? ['[b] 找不到事件「拉」'] : [] }));
  if (mode === 'partial') process.exit(1);
}
`;
const site = (t, { config = true, tool = TOOL } = {}) => {
  const ws = tmp(t), dir = join(ws, 'projects', 'S'), logs = [];
  put(join(ws, 'studio-workspace.json'), {}); mkdirSync(join(ws, 'core', 'tools'), { recursive: true });
  put(join(dir, 'web', 'js', 'project.js'), 'v1'); put(join(dir, 'project.json'), { title: '站' });
  if (tool) put(join(ws, 'core', 'tools', 'steps.mjs'), tool);
  if (config) put(join(dir, 'deck-steps.json'), { steps: [] });
  const J = { id: 'S', dir, ws, studio: join(dir, '.studio'), state: join(dir, '.studio', 'state.json'), studioJson: join(dir, 'studio.json') };
  return { ws, J, logs, calls: () => existsSync(join(ws, 'calls.txt')) ? readFileSync(join(ws, 'calls.txt'), 'utf8').trim().split('\n').length : 0, run: () => prepareSteps(ws, J, { log: m => logs.push(m) }) };
};
test('prepareSteps：沒有 deck-steps.json、core 沒有截圖工具，都只加警告', async t => {
  const none = await site(t, { config: false }).run();
  assert.equal(none.steps, null); assert.match(none.warnings.join(), /沒有 deck-steps\.json：簡報沒有步驟流程與動畫特寫/);
  const old = site(t, { tool: null }), r = await old.run();
  assert.equal(r.steps, null); assert.equal(r.warnings.length, 1); assert.match(r.warnings[0], /core 沒有 tools\/steps\.mjs.*簡報沒有步驟流程/);
  put(join(old.J.dir, 'docs', 'steps', '01-a.png')); put(join(old.J.dir, 'docs', 'steps', 'steps.json'), { steps: [STEP('a', 1)] });
  const kept = await old.run();
  assert.equal(kept.steps.steps.length, 1); assert.match(kept.warnings[0], /沿用現有的截圖/);
});

test('prepareSteps：沒拍過、缺圖、來源改過才重拍；沒有變就不拍', async t => {
  const s = site(t);
  let r = await s.run();
  assert.equal(r.steps.steps.length, 1); assert.deepEqual(r.warnings, []); assert.equal(s.calls(), 1); assert.match(s.logs[0], /還沒拍過/);
  await s.run(); assert.equal(s.calls(), 1, '沒有變');
  put(join(s.J.dir, 'web', 'js', 'project.js'), 'v2'); await s.run(); assert.equal(s.calls(), 2, '程式改過'); assert.match(s.logs[1], /改過/);
  rmSync(join(s.J.dir, 'docs', 'steps', '01-a.png')); await s.run(); assert.equal(s.calls(), 3, '缺圖');
  // 工具沒有 stepsSource：比檔案時間；而且不能為了找它而把整個工具執行一次
  put(join(s.ws, 'core', 'tools', 'steps.mjs'), "import { appendFileSync } from 'node:fs'; appendFileSync(new URL('../../calls.txt', import.meta.url), 'x\\n'); process.exit(1);\n");
  put(join(s.J.dir, 'deck-steps.json'), { steps: [] }, '2026-01-01'); put(join(s.J.dir, 'web', 'js', 'project.js'), 'v2', '2026-01-01');
  await s.run(); assert.equal(s.calls(), 3, '檔案都比截圖舊');
  put(join(s.J.dir, 'web', 'js', 'project.js'), 'v2', '2100-01-01');
  r = await s.run(); assert.equal(s.calls(), 4); assert.match(r.warnings[0], /沿用上次拍的截圖/);
});

test('prepareSteps：截圖失敗只加警告（說明原因），有上次的就沿用；部分步驟失敗時用拍到的', async t => {
  const s = site(t);
  put(join(s.ws, 'mode'), 'crash');
  let r = await s.run();
  assert.equal(r.steps, null); assert.match(r.warnings[0], /沒有拍成，簡報沒有步驟流程.*頁面載入逾時/);
  put(join(s.ws, 'mode'), 'partial');
  r = await s.run();
  assert.equal(r.steps.steps.length, 1); assert.deepEqual(r.warnings, ['步驟特寫：[b] 找不到事件「拉」']);
  put(join(s.ws, 'mode'), 'crash'); put(join(s.J.dir, 'web', 'js', 'project.js'), 'v3');
  r = await s.run();
  assert.equal(r.steps.steps.length, 1); assert.equal(r.warnings.length, 1); assert.match(r.warnings[0], /沿用上次拍的截圖（畫面可能過期）.*頁面載入逾時/);
});

test('prepareSteps：設定檔有、截圖沒有的步驟全部列出來，不受訊息則數限制', async t => {
  const s = site(t); put(join(s.J.dir, 'deck-steps.json'), { steps: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => ({ id })) });
  let r = await s.run(); assert.deepEqual(r.warnings, ['步驟特寫：這 7 步沒有圖，簡報略過：b、c、d、e、f、g、h']);
  put(join(s.ws, 'mode'), 'crash'); put(join(s.J.dir, 'web', 'js', 'project.js'), 'v2');
  r = await s.run(); assert.equal(r.warnings.length, 2); assert.match(r.warnings[1], /這 7 步沒有圖/, '沿用上次的截圖時也要列');
});

test('buildProjectDeck：先拍步驟特寫再產生，警告併在一起；沒有評估資料或樣板時不拍', async t => {
  const s = site(t), feas = { version: 1, verdict: '可行', content: '', data: { verdict: '可行', summary: 'x' } };
  const db = f => ({ assess: { latest: (_, kind) => kind === 'feasibility' ? f : null }, bom: { get: () => null }, aoi: { list: () => [] } }), out = join(s.ws, 'out'), logs = [];
  await assert.rejects(buildProjectDeck(db(null), s.ws, s.J, { outDir: out, kit: 'K' }), /還沒有可行性分析與成本表/);
  let r = await buildProjectDeck(db(feas), s.ws, s.J, { outDir: out, kit: null });
  assert.equal(s.calls(), 0); assert.match(r.warnings.join(), /找不到公司簡報樣板/);
  put(join(s.ws, 'mode'), 'partial');
  r = await buildProjectDeck(db(feas), s.ws, s.J, { outDir: out, kit: 'K', python: join(s.ws, 'no-python'), log: m => logs.push(m) });
  assert.equal(s.calls(), 1); assert.match(logs.join(), /拍步驟特寫/);
  assert.match(r.warnings[0], /^步驟特寫：\[b\]/); assert.match(r.warnings.join(), /執行 Python 失敗/);
});

test('core 的截圖工具：設定檔的說明在 core/README.md，stepsSource 讀得到（工具還沒有時略過）', { skip: !existsSync(join(REPO, 'core', 'tools', 'steps.mjs')) && '這個 core 沒有 steps.mjs' }, async t => {
  assert.match(readFileSync(join(REPO, 'core', 'README.md'), 'utf8'), /^## 步驟特寫/m);
  const { stepsSource } = await import('../../core/tools/steps.mjs'), dir = tmp(t);
  put(join(dir, 'deck-steps.json'), '{}'); put(join(dir, 'web', 'js', 'project.js'), 'a'); const a = stepsSource(dir);
  put(join(dir, 'web', 'js', 'project.js'), 'b');
  assert.ok(a && a !== stepsSource(dir));
});

// ---------------------------------------------------------------- 轉圖不關掉使用者的 PowerPoint
// 用假的 New-Object／Get-Process 跑真正的指令稿：running＝本來就在執行、others＝關掉自己的簡報後還開著幾份、fail＝開檔失敗
test('renderScript：本來沒在執行、也沒有別的簡報開著時才 Quit；自己的簡報一定關', { skip: process.platform !== 'win32' && '只在 Windows 轉圖' }, () => {
  const run = ({ running = false, others = 0, fail = false }) => {
    const mock = `$script:log = @(); $script:open = ${others}
function Get-Process { ${running ? "[pscustomobject]@{ MainWindowHandle = 1 }" : ''} }
function New-Object { param($ComObject)
  $pres = [pscustomobject]@{}
  $pres | Add-Member ScriptProperty Count { $script:open }
  $pres | Add-Member ScriptMethod Open { ${fail ? "throw 'bad file'" : ''}; $script:open++; $p = [pscustomobject]@{ Slides = @() }; $p | Add-Member ScriptMethod Close { $script:log += 'close'; $script:open-- }; $p }
  $app = [pscustomobject]@{ Presentations = $pres }; $app | Add-Member ScriptMethod Quit { $script:log += 'quit' }; $app }
try { ${renderScript("C:/it's.pptx", 'C:/out')} } catch { $script:log += 'error' }; $script:log -join ','`;
    const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', mock], { encoding: 'utf8', windowsHide: true });
    return r.stdout.trim() || r.stderr;
  };
  assert.equal(run({}), 'close,quit');
  assert.equal(run({ running: true }), 'close', '使用者開著 PowerPoint（可能還沒開檔）');
  assert.equal(run({ others: 1 }), 'close', '轉圖期間使用者開了別的簡報');
  assert.equal(run({ running: true, fail: true }), 'error');
  assert.equal(run({ fail: true }), 'quit,error');
});

test('renderDeck：清不掉上次的圖片時回傳原因，不丟例外', { skip: process.platform !== 'win32' && '只在 Windows 轉圖' }, t => {
  const dir = tmp(t); assert.match(renderDeck(join(dir, 'none.pptx'), join(dir, 'out')).error, /^轉圖前準備檔案失敗（ENOENT）$/);
  const file = put(join(dir, 'file')); assert.match(renderDeck(put(join(dir, 'a.pptx')), join(file, 'out')).error, /^轉圖前準備檔案失敗（/);
});

test('開發提示：有評估＋成本才要寫 deck-steps.json；簡報檢查把步驟頁的問題標成 layout', async () => {
  const { TASK } = await import('../lib/prompts.mjs');
  assert.match(TASK.build({ components: ['assess', '3d'], J: { id: 'Demo', repo: true } }), /`deck-steps\.json`[^\n]*steps\.mjs "Demo" --list/);
  assert.doesNotMatch(TASK.build({ components: ['3d'], J: { id: 'Demo' } }), /deck-steps/);
  assert.match(TASK.deckReview({}), /deck-steps\.json`，不是評估資料：有問題一律寫 `layout`/);
});

// ---------------------------------------------------------------- 兩種頁的排版（tools/step_pages.py）
const PY = process.env.VS3D_PYTHON || 'python', py = (code, args = []) => spawnSync(PY, ['-I', '-X', 'utf8', '-c', code, ...args], { encoding: 'utf8', windowsHide: true });
const hasPy = py('print(1)').status === 0, kit = findDeckKit(), hasPptx = hasPy && py('import pptx, PIL').status === 0;
const HEAD = 'import sys, json, random, math; sys.path.insert(0, sys.argv[1]); import step_pages as S\n';
test('步驟頁的分頁與標註位置（純計算）', { skip: !hasPy && '沒有 Python' }, () => {
  const r = py(HEAD + `
def st(gs): return [{"n": i + 1, "group": g, "title": "t"} for i, g in enumerate(gs)]
def shape(pages): return [len(p) for p in pages]
print(json.dumps({
  "over": [shape(S.overview_pages(st(g))) for g in ("A" * 12, "A" * 13, "AAAAABBBBBBBBBBB", "A" * 16, "AAAAAABBBBBBBB")],
  "close": [shape(S.closeup_pages(st(g))) for g in ("A", "AABBCCD", "AAABB", "AAABBB", "ABCDE", "A" * 16)],
  "text": [S.fit("拉扣往外撥 6 mm", 20), S.fit("一二三四五六七八九十", 6), S.short_group("A 取料：不離開支撐面"), S.seconds_text(3.74), S.seconds_text(123.4), S.seconds_text(None), S.seconds_text(True)],
  "wrap": [len(S.wrap("重量全程由台車滑軌與薄拉板承接", 8)), S.wrap("往外撥 6\\u00a0mm，確認", 5)],
}, ensure_ascii=False))
`, [join(STUDIO, 'tools')]);
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.over, [[12], [8, 5], [8, 8], [8, 8], [6, 8]]);
  assert.deepEqual(j.close, [[1], [2, 2, 2, 1], [2, 1, 2], [2, 2, 2], [2, 2, 1], Array(8).fill(2)]);
  assert.deepEqual(j.text, ['拉扣往外撥 6\u00a0mm', '一二三四五…', 'A 取料', '3.7 s', '123 s', '', '']);
  assert.equal(j.wrap[0], 2); assert.ok(j.wrap[1].some(l => l.includes('6\u00a0mm')), '數字和單位在同一行');
  // 標註：1～4 個隨機點（含擠在一起與貼邊）200 組，標籤在圖內、不蓋住任何標註點、不互相重疊、引線不穿過別的標籤
  const m = py(HEAD + `
rnd = random.Random(7); bad = []; crossed = 0; W, H = 5.63, 5.63 / 1.6
for k in range(200):
    n = 1 + k % 4; c = (rnd.random(), rnd.random()); tight = k % 3 == 0
    ms = [{"text": "一二三四五六七八九十"[: rnd.randint(2, 10)], "x": min(1, max(0, c[0] + rnd.uniform(-.05, .05))) if tight else rnd.random(), "y": min(1, max(0, c[1] + rnd.uniform(-.05, .05))) if tight else rnd.random()} for _ in range(n)]
    ps = S.place_labels(ms, W, H)
    if any(p is None for p in ps): bad.append([k, "none"]); continue
    pts = [p["p"] for p in ps]
    for i, p in enumerate(ps):
        x, y, w, h = p["box"]
        if x < 0 or y < 0 or x + w > W or y + h > H: bad.append([k, "outside"])
        if any(S._box_dist(q, p["box"]) < S.RING for q in pts): bad.append([k, "covers"])
        for j, q in enumerate(ps):
            if j != i and S._seg_hits_box(q["p"], q["anchor"], p["box"], 0): bad.append([k, "leader"])
            if j > i and not S._boxes_apart(p["box"], q["box"], 0): bad.append([k, "overlap"])
            if j > i and S._cross(p["p"], p["anchor"], q["p"], q["anchor"]): crossed += 1
print(json.dumps([bad, crossed]))
`, [join(STUDIO, 'tools')]);
  assert.equal(m.status, 0, m.stderr);
  assert.deepEqual(JSON.parse(m.stdout), [[], 0]);
});

// 真的用公司樣板產生：頁序、頁數、字級、不出界、引線黏在標籤與圓圈上（公司樣板只在本機，CI 略過）
const png = async (w, h) => {
  const { deflateSync, crc32 } = await import('node:zlib'), u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); return Buffer.concat([u32(data.length), body, u32(crc32(body))]); };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([8, 0, 0, 0, 0])])), chunk('IDAT', deflateSync(Buffer.alloc((w + 1) * h, 200))), chunk('IEND', Buffer.alloc(0))]);
};
const INSPECT = `
import json, sys
from pptx import Presentation
from pptx.util import Emu
out = []
for s in Presentation(sys.argv[1]).slides:
    title = next((x.text_frame.text for x in s.shapes if x.is_placeholder and x.has_text_frame), "")
    d = {"title": title.split("\\n")[0], "names": [x.name for x in s.shapes], "sizes": [], "over": [], "loose": 0, "text": " ".join(x.text_frame.text for x in s.shapes if x.has_text_frame), "descr": [], "photo": []}
    for x in s.shapes:
        if x.is_placeholder: continue
        l, t, r, b = (Emu(v).inches for v in (x.left, x.top, x.left + x.width, x.top + x.height))
        if l < 0.66 or t < 1.2 or r > 12.49 or b > 7.13: d["over"].append([x.name, round(l, 2), round(t, 2), round(r, 2), round(b, 2)])
        if x.has_text_frame: d["sizes"] += [q.font.size.pt for p in x.text_frame.paragraphs for q in p.runs if q.font.size and q.text.strip()]
        if x.name.startswith("引線") and len(x._element.xpath(".//a:stCxn | .//a:endCxn")) != 2: d["loose"] += 1
        if x.name.startswith("特寫"):
            d["descr"].append(x._element.xpath(".//p:cNvPr")[0].get("descr")); d["photo"].append([round(Emu(x.width).inches, 2), round(Emu(x.height).inches, 2)])
    out.append(d)
print(json.dumps(out, ensure_ascii=False))
`;
test('公司樣板的步驟頁：頁序、頁數、字級、邊界、可編輯的標註', { skip: !(kit && hasPptx) && '沒有公司樣板或 python-pptx' }, async t => {
  const dir = tmp(t), img = put(join(dir, 'a.png'), await png(1280, 800)), wide = put(join(dir, 'b.png'), await png(1600, 700));
  const build = (steps, extra = {}, first = '製程流程與站位配置') => {
    const json = put(join(dir, 'd.json'), { title: '站', date: '2026-12-23', process: ['a'], equipment: ['b'], ...extra, steps: steps && { title: '步驟流程', note: extra.note, steps } }), out = join(dir, 'd.pptx');
    const r = spawnSync(PY, ['-I', '-X', 'utf8', join(STUDIO, 'tools', 'assessment_deck.py'), kit, json, out], { encoding: 'utf8', windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
    const q = py(INSPECT, [out]); assert.equal(q.status, 0, q.stderr);
    const all = JSON.parse(q.stdout), a = all.findIndex(p => p.title === first), b = all.findIndex(p => p.title === '主要設備選型');
    assert.ok(a > 0 && b > a); return all.slice(a + 1, b);
  };
  assert.deepEqual(build(null), [], '沒有步驟就沒有這兩種頁');
  const make = (n, groups, extra = () => ({})) => Array.from({ length: n }, (_, i) => ({ n: i + 1, group: groups[i] || '', groupTitle: groups[i] ? `${groups[i]} 組：說明` : '', title: `步驟名稱 ${i + 1}`, seconds: 2 + i, image: i % 5 === 4 ? wide : img, points: ['重點一', '重點二'], marks: [], ...extra(i) }));
  const long = i => ({ title: '很長的步驟名稱會換行也可能被截短，連同 AMR 與 42U 機櫃一起說明', seconds: i % 2 ? null : 125.5, points: Array(3).fill('這一條重點超過三十四個字，用來確認換行之後不會壓到頁尾的來源註記，也不會超出欄寬'),
    marks: [0, 1, 2, 3].map(k => ({ text: '一二三四五六七八九十', x: .45 + .05 * (k % 2), y: .5 + .04 * (k >> 1) })) });
  for (const [steps, pages] of [[make(1, ''), 1], [make(3, ''), 3], [make(7, 'AABBCCD'), 5], [make(12, 'AAAABBCCCCCD'), 7], [make(16, 'AAAAABBCCCCCDEEE', long), 11]]) {
    const got = build(steps), all = got.flatMap(p => p.names);
    assert.equal(got.length, pages, `${steps.length} 步`);
    for (const p of got) { assert.deepEqual(p.over, [], p.title); assert.ok(Math.min(...p.sizes) >= 10, p.title); assert.equal(p.loose, 0); assert.match(p.text, /3D 動畫截圖（示意）/); }
    assert.equal(all.filter(n => n.startsWith('引線')).length, steps.reduce((a, s) => a + s.marks.length, 0));
    assert.equal(all.filter(n => n.startsWith('編號')).length, steps.length * (steps.length > 1 ? 2 : 1));
  }
  const p7 = build(make(7, 'AABBCCD'));
  assert.deepEqual(p7.map(p => p.title), ['步驟流程', 'A 組：說明', 'B 組：說明', 'C 組：說明', 'D 組：說明']);
  assert.match(p7[0].text, /時間是 3D 排程計算值/); assert.deepEqual(p7[1].descr, ['步驟 1 步驟名稱 1', '步驟 2 步驟名稱 2']); assert.deepEqual(p7[1].photo[0], [5.63, 3.52]);
  const none = build(make(2, 'AA', () => ({ seconds: null })));
  assert.ok(none.every(p => !/時間/.test(p.text)), '沒有秒數就不提時間');
  // 提案有表格：站位配置單獨一頁、不再列製程流程；頁尾說明；分支步驟前後不畫箭頭
  const table = { headers: ['設備', '說明'], rows: Array.from({ length: 5 }, (_, i) => [`設備 ${i}`, '很長的說明會換行，超過兩行才截短。'.repeat(i + 1)]) };
  const p6 = build(make(6, 'AABBNN', i => ({ branch: i > 3 })), { layoutTable: table, equipmentTable: { ...table, rest: ['其他'] }, note: '步驟 1～4 是一台的循環' }, '站位配置');
  assert.deepEqual(p6[0].names.filter(n => n.startsWith('箭頭')), ['箭頭 1', '箭頭 2', '箭頭 3']); assert.match(p6[0].text, /步驟 1～4 是一台的循環。3D 動畫截圖（示意）；時間是/);
  const core = py('import json, sys; from pptx import Presentation; c = Presentation(sys.argv[1]).core_properties; print(json.dumps([c.title, c.author, c.last_modified_by, str(c.created)[:10]], ensure_ascii=False))', [join(dir, 'd.pptx')]);
  const [title, author, by, created] = JSON.parse(core.stdout); assert.match(title, /站/); assert.deepEqual([author, by, created], ['', '', '2026-12-23'], '不留樣板作者的帳號');
});

test('noRef：需求條列不留文件的章節編號', () => {
  assert.equal(noRef('良率：99.5%：要試產統計：3.5 節'), '良率：99.5%：要試產統計');
  assert.equal(noRef('機櫃：Type A：兩型都相容：—'), '機櫃：Type A：兩型都相容');
  assert.equal(noRef('節拍：74.8 s：3D 排程（第 4 節）'), '節拍：74.8 s：3D 排程');
  assert.equal(noRef('分 3 節伸縮：600 mm'), '分 3 節伸縮：600 mm');
  assert.equal(outward('看滑移量（analysis.slip）與最低點（rope.js，看伸長率）'), '看滑移量與最低點');
});

test('physicsResult：只留這一項的情境；沒有對應的模擬時不放平台內部訊息', async () => {
  const { physicsResult } = await import('../lib/deck.mjs');
  const all = '剛體烘焙 [預設] 物料流（3 台）：穿透 0.4 mm；[預設] 夾持滑移（B2）：穿透 0 mm；[TypeB] 物料流（3 台）：穿透 0.5 mm';
  assert.equal(physicsResult('物料流', all), '剛體模擬：[預設] 物料流（3 台）：穿透 0.4 mm；[TypeB] 物料流（3 台）：穿透 0.5 mm');
  assert.equal(physicsResult('夾持滑移', all), '剛體模擬：[預設] 夾持滑移（B2）：穿透 0 mm');
  assert.equal(physicsResult('物料流', '剛體烘焙 情境一：穿透 0 mm'), '剛體模擬：情境一：穿透 0 mm');
  assert.equal(physicsResult('手臂扭矩', '宣告要用，但 3D 沒有對應的烘焙或檢查宣告'), '');
  assert.equal(physicsResult('懸垂線', '最大伸長 2.1%'), '最大伸長 2.1%');
});

test('brandModel：型號已經以廠牌開頭就不重複', async () => {
  const { brandModel } = await import('../lib/bom.mjs');
  assert.equal(brandModel('Keyence', 'Keyence SR-X 系列'), 'Keyence SR-X 系列');
  assert.equal(brandModel('NACHI', 'SRA166'), 'NACHI SRA166');
  assert.equal(brandModel('AirTAC', ''), 'AirTAC');
  assert.equal(brandModel('', '示意'), '示意');
});

test('簡報表格依欄寬換行、依行數分頁：放得下兩三行的內容不截短，太長時收在句子結尾', { skip: !(kit && hasPptx) && '沒有公司樣板或 python-pptx' }, () => {
  const long = '約 28.6 min（含換櫃 300 s，示意），約 38 台／時；最高層 76.9 s、最低層 80.6 s', huge = '第一句說明做法與條件，長度超過放得下的三分之一，所以收在這裡。' + '後面還有很長的補充說明文字'.repeat(30);
  const code = `import sys, json
sys.path[:0] = [sys.argv[1] + '/scripts', 'studio/tools']
sys.stdout.reconfigure(encoding='utf-8')
from zqdeck import Deck
from assessment_deck import flow_tables, brief
d = Deck(); long, huge = json.loads(sys.argv[2])
n = flow_tables(d, 't', ['a', 'b'], [[str(i), long] for i in range(20)], [3, 6], size=12)
t = [next(x for x in s.shapes if x.has_table) for s in list(d.prs.slides)[-n:]]
print(json.dumps([n, sum(len(x.table.rows) - 1 for x in t), all(r.cells[1].text.replace('\\u00a0', ' ') == long for x in t for r in list(x.table.rows)[1:]), max(x.top + x.height for x in t) / 914400, brief(huge, 40, 2)], ensure_ascii=False))`;
  const py = process.env.VS3D_PYTHON || 'python', r = spawnSync(py, ['-c', code, findDeckKit(), JSON.stringify([long, huge])], { cwd: REPO, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
  assert.equal(r.status, 0, r.stderr);
  const [n, rows, whole, bottom, cut] = JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
  assert.ok(n >= 2); assert.equal(rows, 20); assert.ok(whole); assert.ok(bottom < 6.8, `表格底 ${bottom}`); assert.equal(cut, '第一句說明做法與條件，長度超過放得下的三分之一，所以收在這裡');
});
