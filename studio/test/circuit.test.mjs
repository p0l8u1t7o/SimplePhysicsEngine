// 電路圖工具：元件有寫 source（上游）的第二段資料照實際接法畫；沒寫的舊資料維持原來的輸出與畫法。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { REPO, writeJson, readJson } from '../lib/util.mjs';
import { buildCircuit, cabinetRowY, checkElectrical, circuitData, ELECTRICAL_PROMPT, ioWorkbook, sourceChain } from '../lib/circuit.mjs';

const python = process.env.VS3D_PYTHON || 'python';
const hasReportlab = spawnSync(python, ['-c', 'import reportlab, pypdf'], { encoding: 'utf8' }).status === 0;
const skip = !hasReportlab && '沒有 Python 的 reportlab／pypdf';
const clone = v => JSON.parse(JSON.stringify(v));
const c = (id, kind, title, source, category, extra = {}) => ({ id, kind, title, size: [40, 90, 70], source, category, row: 1, model: '示意', ...extra });

// 盤外 10 個接線盒（舊版面一頁只放得下 4 個）；負號是圖面字型沒有的 U+2212
const boxes = Array.from({ length: 10 }, (_, i) => c(`JB${i + 1}`, 'io', `現場接線盒 ${i + 1}`, 'PLC1', 'network', { free: true, size: [200, 300, 120], model: `位置 x −${i + 1}50` }));
const CHAIN = {
  cabinet: { panel: [800, 1000], rows: [{ row: 1, y: 200 }, { row: 2, y: 20 }, { row: 3, y: -200 }] },
  components: [
    c('QS1', 'isolator', '總電源開關', null, 'ac'), c('QF1', 'breaker', '控制支路', 'QS1', 'ac'), c('QF2', 'breaker', '伺服支路', 'QS1', 'ac'), c('QF4', 'breaker', '手臂支路', 'QS1', 'ac'), c('KM1', 'contactor', '伺服接觸器', 'QF2', 'ac'),
    c('PS1', 'psu', '24 V 控制電源', 'QF1', 'ac', { row: 2 }), c('PS2', 'psu', '24 V 煞車電源', 'QF1', 'ac', { row: 2 }), c('CP1', 'breaker', '24 V 分路保護', 'PS1', 'dc', { row: 2 }), c('KB1', 'contactor', '煞車繼電器 A', 'PS2', 'safety', { row: 2 }), c('KB2', 'contactor', '煞車繼電器 B', 'KB1', 'safety', { row: 2 }),
    c('PLC1', 'plc', '安全 PLC', 'QF1', 'ac', { row: 2 }), c('IO1', 'io', '主櫃 I/O', 'PLC1', 'network', { row: 2 }), c('SI1', 'safety', '安全輸入模組', 'PLC1', 'network', { row: 2 }), c('SQ1', 'safety', '安全輸出模組', 'PLC1', 'network', { row: 2 }), c('SW1', 'switch', '交換器', 'CP1', 'dc', { row: 2 }),
    c('D1', 'drive', '升降伺服', 'KM1', 'ac', { row: 3 }), c('V1', 'drive', '滾筒變頻器', 'QF2', 'ac', { row: 3 }), c('RC1', 'robot', '手臂控制器', 'QF4', 'ac', { free: true, size: [500, 700, 400] }), c('YB1', 'io', '升降煞車線圈', 'KB2', 'dc', { free: true }), ...boxes,
  ],
  power: { supply: '3φ 200 V', total: { main: '3P 50 A' }, branches: [{ id: 'QF1', load: 'PS1、PLC1', amps: 3.3, breaker: '2P 10 A', wire: '14 AWG' }, { id: 'QF4', load: 'RC1', amps: 22, breaker: '3P 40 A', wire: '8 AWG' }],
    dcBranches: [{ cp: 'CP1', no: 1, name: '主櫃模組', watts: 27.2, amps: 1.1, set: 2, loads: ['IO1', 'SI1', 'SQ1'] }, { cp: 'CP1', no: 2, name: '交換器 SW1', watts: 15, amps: 0.6, set: 2 }, { cp: 'CP1', no: 3, name: '備用' }], dcW: { PS1: { watts: 42.2, amps: 1.8, capacityW: 240, load: '18%' } } },
  electrical: {
    links: [{ from: 'PLC1', to: 'D1 → V1', signals: '位置命令；D1 的安全功能走網路（STO、SS1、SBC）' }], safety: { guards: 'ES1 急停、DL1 門鎖',
      functions: [{ id: 'SF-01', name: '急停', trigger: '急停 ES1', zone: '全線', reaction: '全線停', stopCategory: '1', plr: 'd（待正式風險評估）', inputs: ['DI700', 'DI701'], outputs: ['DO700', 'DO701'], reset: ['DI702'], network: 'D1 走 SS1' }, { id: 'SF-02', trigger: '門開', reaction: '全線停' }] },
    axes: [{ id: 'D1', title: '升降軸' }, { id: 'V1', title: '滾筒' }],
    io: [{ signal: 'DI000', function: '氣壓正常', device: 'IO1', location: '氣源組' }, { signal: 'DO000', function: '三色燈 紅', device: 'IO1', circuit: '24 V 燈' }, { signal: 'DO001', function: '狀態燈：可以進入（手臂已防護停止）', device: 'IO1' }, { signal: 'DI100', function: '在席', device: 'JB1' },
      { signal: 'DI700', function: '急停按鈕：急停 CH1', device: 'SI1', circuit: '乾接點 b 接點（附測試脈衝）' }, { signal: 'DI701', function: '急停按鈕：急停 CH2', device: 'SI1', circuit: '乾接點 b 接點（附測試脈衝）' }, { signal: 'DI702', function: '復歸按鈕', device: 'SI1', circuit: '乾接點 a 接點' },
      { signal: 'DO700', function: '變頻器 V1 STO：CH1', device: 'SQ1', module: 'SQ1-1' }, { signal: 'DO701', function: '變頻器 V1 STO：CH2', device: 'SQ1', module: 'SQ1-1' }],
  },
};
// 沒有 source 的舊資料
const LEGACY = { cabinet: { panel: [600, 800] }, components: [['QS1', 'isolator', 1], ['QF1', 'breaker', 1], ['QF2', 'breaker', 1], ['PS1', 'psu', 1], ['K1', 'contactor', 2], ['PLC1', 'plc', 2], ['IO1', 'io', 2]].map(([id, kind, row]) => ({ id, kind, title: `${id} 元件`, size: [40, 90, 70], row })),
  electrical: { links: [{ from: 'PLC1', to: 'IO1', signals: 'I/O' }], axes: [{ id: 'X1', title: 'X 軸' }], io: [{ signal: 'DI00', function: '到位' }, { signal: 'DO00', function: '氣缸' }] } };

test('有 source 的資料：檢查上下游，不要求固定代號 K1、K2', () => {
  const ok = checkElectrical(CHAIN, { required: true });
  assert.deepEqual([ok.ok, ok.errors, ok.warnings], [true, [], []]);
  assert.ok(checkElectrical(LEGACY).ok && !checkElectrical(LEGACY).warnings.length);
  assert.ok(checkElectrical({ ...LEGACY, components: LEGACY.components.slice(1) }).warnings.some(w => /慣例代號（缺 QS1）/.test(w)));      // 舊資料照舊提醒

  const bad = clone(CHAIN), by = id => bad.components.find(x => x.id === id);
  by('D1').source = 'KM9'; by('QF1').source = 'PS1';                                                                                    // 不存在；QF1 → PS1 → QF1 接成一圈
  by('RC1').source = 'QS1'; by('SW1').source = null;
  bad.power.dcBranches[0].cp = 'CP9'; bad.power.dcBranches[1].loads = ['SW9']; delete bad.power.dcBranches[2].name; bad.power.branches[0].id = 'QF9';
  bad.electrical.safety.functions[0].inputs.push('DI799'); delete bad.electrical.safety.functions[1].trigger; bad.electrical.io[0].device = 'IO9'; bad.electrical.candidates = ['K2'];
  const r = checkElectrical(bad, { required: true }), E = r.errors.join('\n'), W = r.warnings.join('\n');
  for (const re of [/D1：source「KM9」不是/, /接成一圈：QF1 → PS1 → QF1|接成一圈：PS1 → QF1 → PS1/, /cp「CP9」/, /loads 不是.*SW9/, /第 3 項要寫 name/, /id「QF9」/, /SF-01.*DI799/, /SF-02.*要有 id、trigger/]) assert.match(E, re);
  for (const re of [/沒有寫 source 的元件：SW1/, /device 不是.*IO9/, /candidates 的 K2 不會畫/]) assert.match(W, re);

  const bare = clone(CHAIN); bare.components.find(x => x.id === 'RC1').source = 'QS1';                                                  // 手臂控制器直接接總開關
  assert.deepEqual(sourceChain(bare.components).unprotected, ['RC1']);
  assert.match(checkElectrical(bare).warnings.join(), /找不到斷路器的控制器：RC1/);
  const wide = clone(CHAIN); wide.components[0].size = [700, 90, 70];
  assert.match(checkElectrical(wide).warnings.join(), /第 1 列元件總寬 916 mm，超過可用寬度 664 mm/);                                    // 700＋40×4＋14×4；0.83 × 800
  // 支路表的 loads：不存在的代號是錯誤；和 source 不同只提醒（面板走網路、電源寫在 loads 是正常的）。24 V 分路找不到電源、路號重複也提醒
  const pw = clone(CHAIN); pw.components.push(c('HMI1', 'ipc', '操作面板', 'SW1', 'network')); pw.power.branches[0].loads = ['PS1', 'PLC1', 'HMI1'];
  assert.deepEqual([checkElectrical(pw).errors, checkElectrical(pw).warnings], [[], []]);
  pw.power.branches[0].loads.push('D1', 'ZZ9'); pw.power.dcBranches[1].no = 1; pw.components.find(x => x.id === 'CP1').source = 'QF1';
  assert.match(checkElectrical(pw).errors.join(), /power\.branches 第 1 項的 loads 不是.*ZZ9/);
  for (const re of [/QF1 loads 有 D1，但 D1 的 source 接到 KM1 ← QF2/, /dcBranches 的 CP1 往上找不到 24 V 電源/, /重複的路：CP1 第 1 路/]) assert.match(checkElectrical(pw).warnings.join('\n'), re);
  assert.ok(!/loads 有 HMI1/.test(checkElectrical(pw).warnings.join()));
  assert.deepEqual(sourceChain(LEGACY.components), { chain: false, missing: [], loops: [], roots: [], unprotected: [] });
});

test('circuitData：帶出上下游、支路、24 V 分路、安全功能與 I/O 模組；舊資料的輸出不多欄位', () => {
  const cd = circuitData(CHAIN, { id: 'Chain', title: '有上游' }), get = id => cd.components.find(x => x.id === id);
  assert.deepEqual([get('QS1').source, get('D1').source, get('D1').category, get('D1').row, get('RC1').free, get('RC1').size], [null, 'KM1', 'ac', 3, true, [500, 700, 400]]);
  assert.deepEqual([cd.power.supply, cd.power.main, cd.power.branches.length, cd.power.dcBranches[0].loads, cd.power.dcBranches[2]], ['3φ 200 V', '3P 50 A', 2, ['IO1', 'SI1', 'SQ1'], { cp: 'CP1', no: 3, name: '備用' }]);
  assert.ok(!('loads' in cd.power.branches[0]));
  assert.deepEqual(circuitData({ ...CHAIN, power: { branches: [{ id: 'QF1', loads: ['PS1', 'PLC1'] }] } }, { id: 'L' }).power.branches, [{ id: 'QF1', loads: ['PS1', 'PLC1'] }]);
  assert.equal(cd.power.dc.PS1.capacityW, 240);
  assert.deepEqual(cd.safety.functions[0], { id: 'SF-01', name: '急停', trigger: '急停 ES1', zone: '全線', reaction: '全線停', stop: '1', plr: 'd（待正式風險評估）', inputs: ['DI700', 'DI701'], outputs: ['DO700', 'DO701'], reset: ['DI702'], network: 'D1 走 SS1' });
  assert.deepEqual(cd.safety.functions[1], { id: 'SF-02', trigger: '門開', reaction: '全線停' });                                         // 沒寫的欄位不補值
  assert.deepEqual([cd.io[0].device, cd.io[0].location, cd.io[7].module], ['IO1', '氣源組', 'SQ1-1']);
  assert.deepEqual(cd.axes.map(a => a.feedback), [undefined, false]);                                                                   // 變頻器沒有編碼器回授
  assert.equal(ioWorkbook(cd).subarray(0, 2).toString(), 'PK');
  const old = circuitData(LEGACY, { id: 'Old', title: '舊' });
  assert.ok(!('power' in old) && !('safety' in old) && !('rowsFrom' in old.panels[0]));
  assert.deepEqual([Object.keys(old.components[0]), Object.keys(old.io[0]), Object.keys(old.axes[0])], [['id', 'title', 'model', 'role'], ['signal', 'terminal', 'wire', 'function', 'circuit'], ['id', 'title', 'model', 'role']]);
  assert.deepEqual(old.panels[0].rows.map(r => r.y), [59, -204]);                                                                       // 平均分配：top 190、span 526
  for (const k of ['source', 'dcBranches', 'cabinet.rows', 'safety.functions', 'stopCategory', 'io[].device']) assert.ok(ELECTRICAL_PROMPT.includes(k), `提示詞沒有 ${k}`);
});

test('盤面列高：cabinet.rows 每列都合理才整組採用，否則整組平均分配並說明原因', () => {
  const rows = ys => ({ ...CHAIN, cabinet: { ...CHAIN.cabinet, rows: ys.map((y, i) => ({ row: i + 1, y })) } }), ys = s => circuitData(s, { id: 'R' }).panels[0].rows.map(r => r.y);
  assert.deepEqual(ys(CHAIN), [200, 20, -200]); assert.equal(circuitData(CHAIN, { id: 'R' }).panels[0].rowsFrom, 'cabinet');
  const even = [138, -85, -308];                                                                                                        // top＝0.3×1000−50＝250，span＝250＋420＝670
  assert.deepEqual(ys({ ...CHAIN, cabinet: { panel: [800, 1000] } }), even);
  for (const [y, why] of [[[200, 20, null], /第 3 列沒有 y/], [[200, 20], /第 3 列沒有 y/], [[200, 210, -200], /第 2 列的 y 沒有比上一列低/], [[250, 20, -200], /第 1 列碰到端子台/], [[200, 20, -470], /第 3 列超出背板下緣/]]) {
    assert.match(cabinetRowY(rows(y)).why, why); assert.deepEqual(ys(rows(y)), even);
    assert.ok(checkElectrical(rows(y)).warnings.some(w => /平均分配列高/.test(w) && why.test(w)));
  }
  assert.deepEqual(ys(rows([240, 20, -200])), [240, 20, -200]);                                                                         // 上緣 285＝端子台下緣，剛好不碰
  assert.deepEqual(cabinetRowY(LEGACY), { y: null, why: '' });                                                                          // 沒寫就不提醒
});

const sheets = (dir, pages) => Array.from({ length: pages }, (_, i) => { const s = readFileSync(join(dir, 'docs', 'electrical', `E${String(i + 1).padStart(2, '0')}.svg`), 'utf8'); return { title: s.match(/<title>(.*?)<\/title>/)[1].split(' / ').slice(1).join(' / '), text: [...s.matchAll(/<text [^>]*>(.*?)<\/text>/g)].map(m => m[1]) }; });
const page = (all, key) => all.filter(p => p.title.startsWith(key)).flatMap(p => p.text).join('\n');
// 從主電源圖的線段反推每個元件接在誰後面（不經過產圖程式的分組），用來和 source 對照
const wiring = (dir, pages) => {
  const up = {}, kinds = readJson(join(dir, 'docs', 'electrical', 'circuit-data.json')).components, name = t => kinds.map(x => x.id).sort((a, b) => b.length - a.length).find(i => t.startsWith(i) && !/^[A-Za-z0-9]/.test(t.slice(i.length)));
  for (let n = 1; n <= pages; n++) {
    const s = readFileSync(join(dir, 'docs', 'electrical', `E${String(n).padStart(2, '0')}.svg`), 'utf8');
    if (!/<title>[^<]* \/ 主電源圖/.test(s)) continue;
    const L = [...s.matchAll(/<line x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)" stroke="#cb00c9"/g)].map(m => m.slice(1).map(Number)), P = L.map((_, i) => i), find = i => { while (P[i] !== i) i = P[i]; return i; };
    const T = [...s.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]*)</g)].map(m => [+m[1], +m[2], m[3]]), on = (x, y, g) => x > Math.min(g[0], g[2]) - 0.6 && x < Math.max(g[0], g[2]) + 0.6 && y > Math.min(g[1], g[3]) - 0.6 && y < Math.max(g[1], g[3]) + 0.6;
    L.forEach((a, i) => L.forEach((b, j) => { if (i < j && (on(a[0], a[1], b) || on(a[2], a[3], b) || on(b[0], b[1], a) || on(b[2], b[3], a))) P[find(i)] = find(j); }));      // 端點落在另一條線上就相連
    const net = (x, y) => { const i = L.findIndex(g => on(x, y, g)); return i < 0 ? null : find(i); }, drive = new Map([[net(100, 230), name(T.filter(t => t[1] < 215 && name(t[2])).sort((a, b) => a[1] - b[1])[0][2])]]), sinks = [];
    for (const [x, y, t] of T) { const i = name(t), g = i && x > 240 && x < 690 && y > 200 && L.filter(l => l[1] === l[3] && l[1] > y && l[1] < y + 24 && x + 15 > l[0] && x + 13 < l[2]).sort((a, b) => a[1] - b[1])[0]; if (g) { drive.set(net(x + 54, g[1]), i); sinks.push([i, net(x + 14, g[1])]); } }      // 開關：左邊進、右邊出
    for (const m of s.matchAll(/<rect x="700" y="([\d.]+)" width="432" height="40"/g)) sinks.push([name(T.filter(t => t[0] === 710 && t[1] > +m[1] && t[1] < +m[1] + 20)[0][2]), net(700, +m[1] + 20)]);      // 負載方框
    for (const [i, v] of sinks) up[i] = drive.get(v) ?? '沒有接到開關';
  }
  return up;
};
const has = (t, id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(t);

test('有 source：主電源、24 V、安全、盤外元件照資料畫，漏畫與壓線檢查得出來', { skip }, () => {
  const root = mkdtempSync(join(tmpdir(), 'vs3d-circuit-')), J = { id: 'Chain', dir: root, plan: join(root, '.studio', 'plan') };
  try {
    writeJson(join(J.plan, 'segment2.json'), CHAIN);
    const r = buildCircuit(J, { title: '有上游' });
    assert.ok(r.ok, r.errors.join('；')); assert.deepEqual(r.warnings, []); assert.ok(existsSync(r.pdf) && existsSync(r.xlsx));
    const all = sheets(root, r.pages), main = page(all, '主電源圖'), low = page(all, '24 VDC'), safe = page(all, '安全');
    for (const id of ['QS1', 'QF1', 'QF2', 'QF4', 'KM1', 'D1', 'V1', 'RC1', 'PS1', 'PS2', 'PLC1']) assert.ok(has(main, id), `主電源圖沒有 ${id}`);
    assert.match(main, /3P 40 A/); assert.match(main, /8 AWG/);
    assert.deepEqual(wiring(root, r.pages), { QF1: 'QS1', QF2: 'QS1', QF4: 'QS1', KM1: 'QF2', PS1: 'QF1', PS2: 'QF1', PLC1: 'QF1', D1: 'KM1', V1: 'QF2', RC1: 'QF4' });
    for (const id of ['K1', 'K2', 'QF3']) assert.ok(!has(main, id), `主電源圖不該有 ${id}`);
    for (const id of ['CP1', 'PS1', 'PS2', 'SW1', 'KB1', 'KB2', 'YB1']) assert.ok(has(low, id), `24 V 圖沒有 ${id}`);
    assert.match(low, /主櫃模組/); assert.match(low, /接 IO1、SI1、SQ1/); assert.match(low, /備用/);
    for (const id of ['SI1', 'SQ1', 'SF-01', 'SF-02', 'DI700', 'DO701']) assert.ok(has(safe, id), `安全頁沒有 ${id}`);
    assert.ok(!has(safe, 'GC1')); assert.match(safe, /d（待/); assert.match(safe, /網路：D1/);
    const outside = all.filter(p => p.title.startsWith('盤外元件配置'));
    assert.ok(outside.length >= 2, '盤外元件要換頁'); for (const b of [...boxes.map(x => x.id), 'RC1', 'YB1']) assert.ok(has(outside.flatMap(p => p.text).join('\n'), b), `盤外元件頁沒有 ${b}`);
    assert.ok(all.some(p => p.text.join('\n').includes('位置 x -150')), '字型沒有的負號要換成有字形的');
    assert.ok(page(all, '盤面配置').includes('cabinet.rows'));
    assert.ok(page(all, '數位輸出接線').includes('Y-DO001 / 負載') && page(all, '安全輸出接線').includes('裝置輸入（原廠端子、公共端待核對）'));      // 說明提到防護停止的燈還是負載；STO 是裝置輸入

    // 圖產生之後資料多了元件與分路：verify.py 要列出漏畫的
    const file = join(root, 'docs', 'electrical', 'circuit-data.json'), cd = readJson(file), run = () => { spawnSync(python, [join(REPO, 'tools', 'circuit-drawings', 'verify.py'), '--data', file], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); return readJson(join(root, 'docs', 'electrical', 'verification.json')); };
    cd.components.push({ ...cd.components.find(x => x.id === 'QF2'), id: 'QF8' }); cd.power.dcBranches.push({ cp: 'CP1', no: 4, name: '新加的分路', watts: 5 }); cd.safety.functions.push({ id: 'SF-09', trigger: '新的' });
    writeJson(file, cd);
    const e = run().errors.join('\n'); for (const re of [/主電源圖沒有 QF8/, /CP1 第 4 路（新加的分路）/, /安全頁沒有 SF-09/]) assert.match(e, re);
    // 線穿過文字：在第一頁加一條線
    const svg = join(root, 'docs', 'electrical', 'E01.svg'), s = readFileSync(svg, 'utf8'), at = s.slice(s.lastIndexOf('<g ')).match(/<text x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"/);
    writeFileSync(svg, s.replace('</g></svg>', `<line x1="${+at[1] - 5}" y1="${+at[2] - at[3] * 0.3}" x2="${+at[1] + 20}" y2="${+at[2] - at[3] * 0.3}" stroke="#111111" stroke-width="0.5"/></g></svg>`));
    assert.ok(run().text_line_candidates.some(x => x.page === 'E01.svg'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// 代號改名：整份資料一起換（元件、分路、安全功能、接線說明）
const rename = (s, map) => JSON.parse(Object.entries(map).reduce((t, [a, b]) => t.replace(new RegExp(`(?<![A-Za-z0-9])${a}(?![A-Za-z0-9])`, 'g'), b), JSON.stringify(s)));

test('source 的邊界情況：支路表補的負載、下一級分路、找不到電源、代號改名、備用點、跨頁圖號', { skip }, () => {
  const root = mkdtempSync(join(tmpdir(), 'vs3d-circuit-')), J = { id: 'Edge', dir: root, plan: join(root, '.studio', 'plan') };
  const build = seg2 => { rmSync(join(root, 'docs'), { recursive: true, force: true }); mkdirSync(J.plan, { recursive: true }); writeJson(join(J.plan, 'segment2.json'), seg2); const r = buildCircuit(J, { title: '示範' }); assert.ok(r.ok, r.errors.join('；')); assert.ok(!r.warnings.some(w => /版面|重疊|壓到/.test(w)), r.warnings.join('；')); return [sheets(root, r.pages), r]; };
  try {
    const s = clone(CHAIN), E = s.electrical;
    s.components.push(c('HMI1', 'ipc', '操作面板', 'SW1', 'network'), c('LT9', 'light', '光源', 'PLC1', 'dc'));                            // 電源只寫在支路表；標 24 V 但上游是 PLC
    s.components.push(c('CP3', 'breaker', '子分路', 'CP1', 'dc'), c('CAM3', 'io', '子分路後的相機', 'CP3', 'dc'), c('CP9', 'breaker', '沒寫上游的分路', null, 'dc'), c('PS8', 'psu', '現場電源', null, 'ac', { free: true }), c('LT8', 'light', '現場光源', 'PS8', 'dc'));
    for (const i of [8, 9]) { s.components.push(c(`QF${i}`, 'breaker', `支路 ${i}`, 'QS1', 'ac', { free: true }), c(`D${i}`, 'drive', `伺服 ${i}`, `QF${i}`, 'ac', { free: true })); E.axes.push({ id: `D${i}`, title: `軸 ${i}` }); }
    s.power.branches[0].loads = ['PS1', 'PS2', 'PLC1', 'HMI1']; s.power.dcBranches.push({ cp: 'CP3', no: 1, name: '相機群', watts: 5, amps: 0.2, loads: ['CAM3'] }, { cp: 'CP9', no: 1, name: '不知道誰供電的負載', watts: 5 }, { cp: 'CP9', no: 2, name: '還沒算電流的接線盒', loads: ['JB2'] });
    s.power.dcBranches[0].loads.push(...boxes.map(x => x.id));                                                                          // 13 個負載：線邊寫不下，要全部列在註記
    E.io[0].function = '備用（不安裝）｜氣壓正常'; E.io[4].function = '急停按鈕：急停（把手側，按下的力量≦ 50 N） CH1';
    const [A, r] = build(rename(s, { QF4: 'QF-4', RC1: '手臂1', V1: 'v-1', SQ1: 'SQ-1', CP1: 'F.1', SW1: 'net1' })), main = page(A, '主電源圖'), low = page(A, '24 VDC'), drive = page(A, '驅動回路');
    const up = wiring(root, r.pages);
    assert.deepEqual([up.HMI1, up['手臂1'], up['v-1'], up.D1, up.D9, up['QF-4']], ['QF1', 'QF-4', 'QF2', 'KM1', 'QF9', 'QS1']); assert.match(main, /依支路表供電（source 寫 net1）/);
    assert.match(main, /沒有接到總開關、圖上不接線的元件：PS8 現場電源/);
    for (const re of [/接自 F\.1/, /相機群/, /電源待確認\*/, /不知道誰供電的負載/, /電流待定\*\n接 JB2/, /LT9 光源（上游 PLC1）/, /F\.1-1 接 IO1、SI1、SQ-1、JB1、.*JB10/, /現場光源/]) assert.match(low, re);
    assert.ok(!low.includes('W-P24-net1'), '分路名稱已經寫到的元件不重複畫（代號是小寫也一樣）');
    assert.ok(A.some(p => p.title === '主電源圖 / 2')); assert.match(drive, /QS1 → QF9（見 100-2）/); assert.match(drive, /安全停止：SQ-1 DO700、DO701（見 120）/); assert.equal(drive.split('安全停止介面待確認*').length, 3);      // 只有沒寫安全停止的 D8、D9
    const di = page(A, '數位輸入接線'); assert.ok(di.includes('備用點：現場元件未接') && !di.includes('B-DI000'));                                  // 備用點不畫感測器
    assert.deepEqual(A.flatMap(p => p.text).filter(t => /[（【「『≦≧]$/.test(t)), []);                                                    // 左括號、比較符號不留在行尾

    // 分組漏掉時檢查也要抓得到：把圖上的字拿掉再查
    const dir = join(root, 'docs', 'electrical'), pdf = join(root, 'docs', 'circuit-diagrams.pdf'), cd = readJson(join(dir, 'circuit-data.json'));
    const code = `import sys, json; sys.path.insert(0, sys.argv[1]); import chain_sheets as c; d = json.load(open(sys.argv[2], encoding='utf-8')); print(json.dumps(c.missing(d, [('主電源圖', ''), ('24 VDC 電源分配', '')])))`;
    const miss = d => { const f = join(root, 'd.json'); writeJson(f, d); const v = spawnSync(python, ['-c', code, join(REPO, 'tools', 'circuit-drawings'), f], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); assert.equal(v.status, 0, v.stderr); return JSON.parse(v.stdout).join('\n'); };
    assert.ok(existsSync(pdf)); const m = miss(cd); for (const re of [/主電源圖沒有 HMI1/, /主電源圖沒有 PS8/, /24 V 圖沒有 CP3$/m, /24 V 圖沒有 CP9 第 1 路/, /24 V 圖沒有 LT9/, /24 V 圖沒有 KB2/]) assert.match(m, re);
    cd.components.find(x => x.id === 'QF1').source = 'PS1'; assert.match(miss(cd), /source 接成一圈，圖面不完整：.*QF1/);

    // 只有一台外部電源、沒有交流主回路與分路表
    const [B] = build({ cabinet: CHAIN.cabinet, components: [c('PS1', 'psu', '外部 24 V', null, 'dc', { free: true }), c('IO1', 'io', 'I/O', 'PS1', 'dc')], power: { dcBranches: [] }, electrical: { io: [{ signal: 'DI00', function: '到位', device: 'IO1' }] } });
    assert.ok(has(page(B, '主電源圖'), 'PS1') && /分路與保護待分路表補上/.test(page(B, '24 VDC')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('只有安全控制器、沒有分路表與模組欄位也畫得出來；沒有 source 的舊資料維持固定版面', { skip }, () => {
  const root = mkdtempSync(join(tmpdir(), 'vs3d-circuit-')), J = { id: 'Bare', dir: root, plan: join(root, '.studio', 'plan') };
  const build = seg2 => { rmSync(join(root, 'docs'), { recursive: true, force: true }); mkdirSync(J.plan, { recursive: true }); writeJson(join(J.plan, 'segment2.json'), seg2); const r = buildCircuit(J, { title: '示範' }); assert.ok(r.ok, r.errors.join('；')); assert.ok(!r.warnings.some(w => /版面|重疊|壓到/.test(w)), r.warnings.join('；')); return sheets(root, r.pages); };
  try {
    const bare = { ...LEGACY, components: [...LEGACY.components.map(x => ({ ...x, category: 'ac', source: { QS1: null, QF1: 'QS1', QF2: 'QS1', PS1: 'QF1', K1: 'GC1', PLC1: 'PS1', IO1: 'PLC1' }[x.id] })), c('GC1', 'safety', '安全控制器', 'PS1', 'dc', { row: 2 }), c('UPS1', 'psu', '不斷電系統', 'QF2', 'ac'), c('IPC1', 'ipc', '視覺電腦', 'UPS1', 'ac')] };
    const A = build(bare);
    assert.ok(has(page(A, '主電源圖'), 'IPC1') && has(page(A, '安全'), 'GC1') && has(page(A, '安全'), 'K1') && /待分路表補上/.test(page(A, '24 VDC')));
    const B = build(LEGACY);
    assert.ok(has(page(B, '主電源圖'), 'K1') && B.some(p => p.title.startsWith('盤面配置 - ')) && !B.some(p => p.title.startsWith('盤外元件')));
    assert.match(page(B, '24 VDC'), /F06\*/);                                                                                            // 固定的六路
  } finally { rmSync(root, { recursive: true, force: true }); }
});
