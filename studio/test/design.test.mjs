// 設計資料 → 電路圖、I/O 表、成本表（lib/design.mjs，平台升級 W42）；成本表一律用記憶體資料庫，不碰真的資料
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { openPartsDb } from '../lib/partsdb.mjs';
import { designOf, designPlan, designCheck, applyBom } from '../lib/design.mjs';
import { buildCircuit, circuitData } from '../lib/circuit.mjs';
import { buildSolution, checkSolution } from '../lib/solution.mjs';
import { electricalMachine, electricalBom } from '../../core/machine/test/electrical-fixture.mjs';

const root = mkdtempSync(join(tmpdir(), 'vs3d-design-')), J = { id: 'Demo', dir: root, plan: join(root, '.studio', 'plan'), studio: join(root, '.studio') };
after(() => rmSync(root, { recursive: true, force: true }));
const put = m => { mkdirSync(join(root, 'web'), { recursive: true }); writeFileSync(join(root, 'web', 'machine.json'), JSON.stringify(m)); };
const parts = db => { for (let i = 1; i <= 10; i++) db.createPart({ name: `元件 ${i}`, unit: '個' }); };

test('沒有設計資料或沒有電控裝置時回傳 null（照舊用 segment2.json）', () => {
  assert.equal(designOf(J), null); const m = electricalMachine(); delete m.devices; put(m); assert.equal(designOf(J), null); put(electricalMachine()); assert.equal(designOf(J).id, 'demo');
});

test('電路圖資料：來源、裝置、接線都照設計；改設計或手動改圖面資料都看得出來', () => {
  const m = electricalMachine(), cd = circuitData(designPlan(m), { id: 'Demo', title: '示範' });
  assert.deepEqual(cd.sources, ['web/machine.json']); assert.deepEqual(cd.panels, []); assert.deepEqual(cd.io.map(r => [r.signal, r.device, r.to, r.wire]), [['DO00', 'RC1', 'CAM1', 'W-DO00'], ['DI00', 'PLC1', '', 'W-DI00']]);
  const lines = electricalBom(), check = (mm, c) => designCheck(mm, { lines, circuit: JSON.parse(JSON.stringify(c)) });
  assert.deepEqual(check(m, cd), []);
  const moved = electricalMachine(); moved.rev = 9; moved.items[1].pos = [1, 2, 3]; assert.deepEqual(check(moved, cd), [], '只改位置不用重產電路圖');
  const m2 = electricalMachine(); m2.io[1].function = '滑台極限'; assert.match(check(m2, cd)[0].message, /改過/);
  const cd2 = JSON.parse(JSON.stringify(cd)); cd2.io[0].to = ''; assert.match(check(m, cd2)[0].message, /改過/);
  const { design, ...old } = cd; assert.match(check(m, old)[0].message, /不是由設計資料產生/); assert.equal(designCheck(m, { lines })[0].level, 'info');
});

test('一致性檢查：有設計資料時逐項比，不再看名稱猜類別', () => {
  const m = electricalMachine(), lines = electricalBom(), sol = buildSolution({ project: 'demo', bom: { lines }, scene: [], circuit: circuitData(designPlan(m), { id: 'Demo' }) });
  assert.ok(checkSolution(sol).length > 0, '看名稱的規則在這份資料會誤報');
  sol.design = { rev: 1, findings: designCheck(m, { lines, circuit: circuitData(designPlan(m), { id: 'Demo' }) }) }; assert.deepEqual(checkSolution(sol), []);
  sol.design.findings = designCheck(m, { lines: lines.filter(l => l.code !== 'P-00009') }); assert.deepEqual(checkSolution(sol).filter(f => f.level === 'warn').map(f => f.id), ['design-bom:P-00009']);
});

test('成本表：預設只列差異；套用時補缺的行、改數量、先存快照，單價與多出來的行不動；再跑一次沒有事做', () => {
  const db = openPartsDb(':memory:'); try {
    parts(db); const m = electricalMachine(), B = db.bom;
    B.addItem('@Demo', { part: 'P-00002', qty: 3, unit_price: 1234, note: '人工議價' }); B.addItem('@Demo', { name: '人工加的一行', qty: 1, unit_price: 10 });
    const dry = applyBom(db, '@Demo', m); assert.equal(B.get('@Demo').lines.length, 2); assert.equal(dry.actions.length, 10); assert.equal(dry.snapshot, null);
    const r = applyBom(db, '@Demo', m, { apply: true }), L = B.get('@Demo').lines, cam = L.find(l => l.code === 'P-00002');
    assert.deepEqual([cam.qty, cam.price, cam.note], [1, 1234, '人工議價']); assert.ok(L.some(l => l.name === '人工加的一行')); assert.equal(L.length, 11); assert.ok(r.snapshot.id); assert.equal(B.snapshots('@Demo').length, 1);
    assert.equal(L.find(l => l.code === 'P-00005').no_scene, false); assert.equal(L.find(l => l.code === 'P-00007').no_scene, true); assert.ok(L.find(l => l.name === '相機支架').flags.includes('noPrice'));
    const again = applyBom(db, '@Demo', m, { apply: true }); assert.deepEqual(again.actions, []); assert.equal(again.snapshot, null); assert.match(again.manual.join(), /人工加的一行/);
  } finally { db.close(); }
});
test('成本表：元件庫沒有的編號、同一元件分成兩行，都交給人決定', () => {
  const db = openPartsDb(':memory:'); try {
    parts(db); const m = electricalMachine(); m.devices[3].part = 'P-00077'; db.bom.addItem('@Demo', { part: 'P-00002', qty: 1 }); db.bom.addItem('@Demo', { part: 'P-00002', qty: 1 });
    const t = applyBom(db, '@Demo', m, { apply: true }).manual.join('\n'); assert.match(t, /元件庫沒有 P-00077/); assert.match(t, /分在 2 行/); assert.deepEqual(db.bom.get('@Demo').lines.filter(l => l.code === 'P-00002').map(l => l.qty), [1, 1]);
  } finally { db.close(); }
});

const hasReportlab = spawnSync(process.env.VS3D_PYTHON || 'python', ['-c', 'import reportlab, pypdf'], { encoding: 'utf8' }).status === 0;
test('圖冊：產生 PDF 與 I/O 表並通過 verify.py，沒有畫出設計裡沒有的元件', { skip: !hasReportlab && '沒有 Python 的 reportlab／pypdf' }, () => {
  put(electricalMachine()); const r = buildCircuit(J, { title: '示範' });
  assert.ok(r.ok, r.errors.join('；')); assert.deepEqual(r.warnings, []); assert.ok(existsSync(r.pdf) && existsSync(r.xlsx));
  const svg = Array.from({ length: r.pages }, (_, i) => readFileSync(join(root, 'docs', 'electrical', `E${String(i + 1).padStart(2, '0')}.svg`), 'utf8')).join('\n');
  for (const id of ['GC1', 'K1', 'K2', 'QF1', 'QF2', 'QF3', 'IO1', 'SW1', 'S0']) assert.ok(!new RegExp(`\\b${id}\\b`).test(svg), `不該出現 ${id}`);
  for (const l of electricalMachine().links) assert.ok(svg.includes(`>${l.id}<`), `少了 ${l.id}`);
});
