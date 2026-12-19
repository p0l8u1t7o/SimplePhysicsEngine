// 方案資料一致性（內部產品化 C1 第一步）：分類、規格摘要的節拍、整理成 solution.json、交叉檢查（不建場景，純資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bomKinds, circuitKind, sceneKind, specCycle, buildSolution, checkSolution, checkSolutionFormat, solutionMarkdown, SOLUTION_FORMAT } from '../lib/solution.mjs';

test('分類：成本表只看名稱與型號，配件與周邊不算手臂或相機', () => {
  assert.deepEqual(bomKinds({ name: '六軸工業手臂套裝', model: 'DENSO VS-068', model_id: 'denso-vs068' }), ['arm']);
  assert.deepEqual(bomKinds({ name: '手臂外部線材管理', model: '外部護套與固定件' }), []);
  assert.deepEqual(bomKinds({ name: '程式與通訊授權', model: 'RC8A 通訊選配', section: '手臂' }), []);
  assert.deepEqual(bomKinds({ name: 'S1／S3 XY 掃描龍門', model: '伺服 XY 相機移動台' }), ['servo']);
  assert.deepEqual(bomKinds({ name: '上視相機組', model: 'IDS GigE 5MP', model_id: 'camera' }), ['camera']);
  assert.deepEqual(bomKinds({ name: 'PLC 與安全', model: 'Keyence' }), ['plc', 'safety']);
  assert.deepEqual(bomKinds({ name: '安全控制與護罩', model: '安全控制＋機台防護' }), ['safety']);
  assert.deepEqual(bomKinds({ name: 'EtherCAT 主控、I/O 與 HMI', model: 'Keyence KV-X' }), ['plc', 'hmi']);
  assert.deepEqual(bomKinds({ name: '光源與頻閃控制', model: 'CCS 級' }), ['light', 'light-controller']);
  assert.equal(sceneKind('denso-hsr065'), 'arm');
  assert.equal(sceneKind('vision-camera'), 'camera');
  assert.equal(sceneKind('flex-feeder'), null);
  assert.equal(circuitKind({ id: 'GC1', title: '安全控制器' }), 'safety');
  assert.equal(circuitKind({ id: 'RC1', title: '手臂控制器' }), 'robot-controller');
  assert.equal(circuitKind({ id: 'LC1', title: '頻閃光源控制器' }), 'light-controller');
  assert.equal(circuitKind({ id: 'QF1', title: '控制支路保護' }), null);
});

test('規格摘要的節拍：只看規格摘要那一節，取節拍行的第一個秒數', () => {
  const md = '# 站\n\n## 範圍\n- 節拍 99 s（不是規格）\n\n## 規格摘要\n\n- 輸送：1.2 m\n- 節拍：一盤 20.6 s、另一配方 19.4 s\n\n## 已拍板事項\n- 節拍 30 s\n';
  assert.deepEqual(specCycle(md), { seconds: 20.6, text: '節拍：一盤 20.6 s、另一配方 19.4 s' });
  // 規格摘要是最後一節、CRLF 換行
  assert.equal(specCycle('## 規格摘要\r\n- 尺寸 3 × 7 × 1.5 mm、節拍約 54 s（53.94）\r\n').seconds, 54);
  assert.equal(specCycle('## 規格摘要\n- 沒寫節拍\n'), null);
  assert.equal(specCycle(''), null);
});

// 小站：手臂 1 支（沒標 coreModel，場景看不到）、相機 2 台、輸送一組三段、PLC 與安全、光源控制器沒列成本
const SRC = {
  project: '@demo',
  bom: { lines: [
    { line: '1-01', code: 'P-1', name: '六軸手臂', model: 'DENSO VS-068', model_id: 'denso-vs068', qty: 1, unit: '台' },
    { line: '2-01', code: 'P-2', name: '相機', model: 'GigE 5MP', model_id: 'vision-camera', qty: 2, unit: '台' },
    { line: '3-01', code: 'P-3', name: '輸送模組', model: '皮帶', model_id: 'edge-belt-conveyor', qty: 1, unit: '組' },
    { line: '3-02', code: 'P-4', name: 'X 線性軸', model: '線性馬達', model_id: 'linear-axis', qty: 2, unit: '軸' },
    { line: '3-03', code: 'P-5', name: '伺服自動調寬', model: '小功率伺服', qty: 1, unit: '組' },
    { line: '5-01', code: 'P-6', name: 'PLC 與安全', model: 'Keyence', qty: 1, unit: '套' },
    { line: '9-01', code: 'L-1', name: '安裝工時', qty: 10, unit: '時', labor: true },
  ] },
  scene: [
    { model: 'vision-camera', partRef: 'P-2', path: 'cam1' }, { model: 'vision-camera', partRef: 'P-2', path: 'cam2' },
    ...[1, 2, 3].map(i => ({ model: 'edge-belt-conveyor', partRef: null, path: `conv${i}` })),
    ...[1, 2, 3, 4, 5].map(i => ({ model: 'linear-axis', partRef: null, path: `ax${i}` })),
    { model: 'door-switch', partRef: null, path: 'door' }, { model: 'estop', partRef: null, path: 'estop' },
  ],
  circuit: { components: [{ id: 'PLC1', title: '設備 PLC' }, { id: 'GC1', title: '安全控制器' }, { id: 'RC1', title: '手臂控制器' }, { id: 'LC1', title: '頻閃光源控制器' }],
    axes: [], io: [{ signal: 'X0', function: '起動' }], guards: '急停、門互鎖' },
  cycle: { cycle: 20.61, bottleneck: 'S2' },
  spec: { seconds: 20.6, text: '節拍 20.6 s' },
  feasibility: null, physics: null,
};

test('整理成 solution.json：成本表行對到場景、場景多出的模型另列、工時不算', () => {
  const s = buildSolution(SRC);
  assert.equal(s.format, SOLUTION_FORMAT);
  assert.deepEqual(checkSolutionFormat(s), []);
  const byId = Object.fromEntries(s.equipment.map(e => [e.id, e]));
  assert.ok(!byId['9-01'], '工時不是設備');
  assert.equal(byId['2-01'].scene, 2); assert.equal(byId['2-01'].matchBy, 'partRef');
  assert.equal(byId['3-01'].scene, 3); assert.equal(byId['3-01'].matchBy, 'model');
  assert.equal(byId['1-01'].scene, 0);
  assert.equal(byId['scene:door-switch'].scene, 1);
  assert.deepEqual(byId['scene:door-switch'].kinds, ['safety-device']);
  assert.equal(s.cameras.length, 1);
  assert.equal(s.electrical.components.find(c => c.id === 'GC1').kind, 'safety');
  assert.deepEqual(s.cycle, { schedule: 20.61, bottleneck: 'S2', spec: 20.6, specText: '節拍 20.6 s', feasibility: null });
});

test('交叉檢查：數量、類別、電控、節拍；成套計價與看不到的手臂只請人核對', () => {
  const s = buildSolution(SRC), f = checkSolution(s), by = Object.fromEntries(f.map(x => [x.id, x]));
  assert.equal(by['qty:3-01'].level, 'info', '單位「組」：一組可能含三段');
  assert.equal(by['qty:3-02'].level, 'warn', '線性軸 2 軸，場景 5 個');
  assert.equal(by['kind:arm'].level, 'info', '手臂模型沒標 coreModel');
  assert.ok(!by['kind:camera'], '相機 2 = 2');
  assert.equal(by['elec-bom:light-controller'].level, 'warn');
  assert.equal(by['bom-elec:servo'].level, 'warn', '成本表有伺服調寬，電路圖沒有驅動也沒有軸');
  assert.ok(!by['arm-rc'], '場景看不到手臂時用成本表數量：1 支 = 1 台控制器');
  assert.ok(!by['safety-io:door-switch'], 'guards 有門互鎖');
  assert.ok(!by['safety-ctrl']);
  assert.ok(!by['cycle-spec'], '20.6 與 20.61 在 10% 內');
  // 電路圖列了軸就算有伺服；忽略清單
  const s2 = buildSolution({ ...SRC, circuit: { ...SRC.circuit, axes: [{ id: 'W1', title: '調寬' }] } });
  assert.ok(!checkSolution(s2).some(x => x.id === 'bom-elec:servo'));
  assert.ok(!checkSolution(s, { ignore: ['qty:3-02'] }).some(x => x.id === 'qty:3-02'));
});

test('交叉檢查：安全裝置沒進電路圖、節拍差太多、同模型多行合計比', () => {
  const src = { ...SRC, circuit: { ...SRC.circuit, guards: '急停', components: SRC.circuit.components.filter(c => c.id !== 'GC1') }, spec: { seconds: 30, text: '節拍 30 s' },
    bom: { lines: [...SRC.bom.lines, { line: '3-04', code: 'P-7', name: 'Y 線性軸', model: '線性馬達', model_id: 'linear-axis', qty: 3, unit: '軸' }] } };
  const f = checkSolution(buildSolution(src)), ids = f.map(x => x.id);
  assert.ok(ids.includes('safety-io:door-switch'));
  assert.ok(ids.includes('safety-ctrl'));
  assert.ok(ids.includes('cycle-spec'));
  assert.ok(!ids.some(x => x.startsWith('qty:3-02')), 'X 2＋Y 3 = 場景 5');
  const md = solutionMarkdown(buildSolution(src), f);
  assert.match(md, /方案資料一致性：@demo/);
  assert.match(md, /`cycle-spec`/);
});

test('格式檢查：抓出缺欄位與重複代號', () => {
  assert.deepEqual(checkSolutionFormat(null), ['solution.json 要是物件']);
  const e = checkSolutionFormat({ format: 1, equipment: [{ id: 'a', kinds: [], qty: -1 }, { id: 'a', kinds: [] }], cycle: { schedule: 0 } });
  assert.ok(e.some(x => /qty/.test(x)));
  assert.ok(e.some(x => /重複/.test(x)));
  assert.ok(e.some(x => /cycle.schedule/.test(x)));
});
