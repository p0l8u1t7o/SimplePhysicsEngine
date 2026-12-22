// tools/mech：沒有資料模組時略過；有 build123d 時用 parts 樣板產生一次，檢查 STEP、尺寸表、外框（世界 → CAD 座標）與站的 review。
// 製造包：檔案齊全、重跑雜湊不變、改過的包不覆蓋；草圖與設計檢查的反向測試在 faults.py。沒裝 build123d 的機器（CI）只跑前兩項。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildMech, findPython } from '../mech.mjs';
import { verifyPackage } from '../package.mjs';

function site(dataSrc) {
  const dir = mkdtempSync(join(tmpdir(), 'mech-'));
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ title: '測試站', summary: '', coreVersion: '0.0.0' }));
  if (dataSrc) { mkdirSync(join(dir, 'tools')); writeFileSync(join(dir, 'tools', 'mech-data.mjs'), dataSrc); }
  return dir;
}

test('站沒有 tools/mech-data.mjs：略過', async () => {
  const dir = site(null);
  try { assert.equal((await buildMech(dir, { log: () => {} })).status, 'skipped'); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('資料模組沒有 assemblies：失敗', async () => {
  const dir = site('export default () => ({ assemblies: [] });');
  try { assert.equal((await buildMech(dir, { log: () => {} })).status, 'failed'); } finally { rmSync(dir, { recursive: true, force: true }); }
});

const PY = findPython();
test('parts 樣板：STEP、尺寸表、外框與 review', { skip: !PY && '沒有裝 build123d 的 Python', timeout: 300000 }, async () => {
  const dir = site(`export default () => ({ title: '測試支架', prefix: 'T', assemblies: [{ template: 'parts', id: 'S1', frame: 'world', parts: [
    { name: 'plate', type: 'plate', size: [200, 100, 10], pos: [0, 500, 0], holes: [{ x: 80, y: 30, d: 6.6 }, { x: -80, y: 30, d: 9, cbore: [14, 5] }], slots: [{ x: 0, y: -20, w: 6.6, l: 20 }], material: 'A6061-T6', note: '轉接板' },
    { name: 'post', type: 'extrusion', from: [300, 0, 0], to: [300, 300, 0], s: 40 },
    { name: 'angle', type: 'angle', size: [40, 40, 120, 5], pos: [-300, 20, 0], rot: [0, 90, 0] },
    { name: 'block', type: 'block', size: [30, 30, 30], pos: [0, 15, 200] } ] }] });`);
  try {
    const r = await buildMech(dir, { quick: true, log: () => {} });
    assert.equal(r.status, 'done', r.message);
    const out = join(dir, 'docs', 'mech');
    for (const f of ['T-S1.step', 'T-all-mech.step', 'parts.csv', 'design-notes.md', 'shapes.json']) assert.ok(existsSync(join(out, f)), f);
    const shapes = Object.fromEntries(JSON.parse(readFileSync(join(out, 'shapes.json'), 'utf8')).map(s => [s.label, s]));
    // 世界 (x, y, z) → CAD (x, −z, y)：200 × 100 × 10 的板（厚度沿世界 z）在 CAD 是 X 200、Y 10、Z 100
    assert.deepEqual(shapes['S1-plate'].bbox, [[-100, -5, 450], [100, 5, 550]]);
    assert.ok(shapes['S1-plate'].volume < 200 * 100 * 10 && shapes['S1-plate'].volume > 200 * 100 * 10 - 4000, `孔與長孔扣掉體積：${shapes['S1-plate'].volume}`);
    assert.deepEqual(shapes['S1-post'].bbox.map(p => p[2]), [0, 300], '鋁擠型沿世界 y＝CAD Z');
    assert.deepEqual(shapes['S1-block'].bbox, [[-15, -215, 0], [15, -185, 30]]);
    const csv = readFileSync(join(out, 'parts.csv'), 'utf8');
    assert.match(csv, /S1-plate,A6061-T6,200 × 100 × 10,轉接板/);
    const review = JSON.parse(readFileSync(join(dir, 'review', 'mech.json'), 'utf8'));
    assert.equal(review.volumes['T-S1'].parts, 4);
    assert.equal(review.made.length, 4);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('草圖與設計檢查：故意放錯都抓得到，正常的不誤報', { skip: !PY && '沒有裝 build123d 的 Python', timeout: 300000 }, () => {
  const r = spawnSync(PY, [fileURLToPath(new URL('./faults.py', import.meta.url))], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout.trim().split('\n').pop());
  assert.deepEqual(o.features, { holes: 3, slots: 1, cutouts: 1, steps: 2 });
  assert.deepEqual(o.clean, []);
  for (const [k, got] of Object.entries(o.faults)) assert.ok(got.includes({ 'missing-number': 'missing-dim', 'missing-row': 'missing-dim', 'missing-tag': 'missing-dim' }[k] ?? k), `${k}：只抓到 ${got}`);
  assert.equal(o.broken.length, 2, '孔破邊、孔切到長孔');
  assert.deepEqual(o.brokenClean, []);
  assert.deepEqual(o.brokenEdge, [['Ø9', '零件外緣']]);
  assert.deepEqual(o.size.map(x => !!x), [true, false, true, false, false, true]);
  assert.deepEqual(o.twinSlot, [1, []], '兩片耳片對齊的長孔算一條，不誤報相通'); assert.deepEqual(o.shortStep, []);
  assert.equal(o.through, true, 'L 形件一片上的孔是貫穿');
});

test('製造包：不同的零件不併、人放的檔案不刪、同一組也查干涉、做不出來的孔要講', { skip: !PY && '沒有裝 build123d 的 Python', timeout: 300000 }, async () => {
  const plate = (name, x, y, o = {}) => ({ name, type: 'plate', size: [120, 80, 10], pos: [x, 500, 0], holes: [-1, 1].flatMap(i => [-1, 1].map(j => ({ x: i * y, y: j * 25, d: 6.6 }))), material: 'A6061-T6 黑色陽極', ...o });
  const src = parts => `export default () => (${JSON.stringify({ title: '測試', prefix: 'T', assemblies: [{ template: 'parts', id: 'S1', parts }] })});`;
  const good = site(src([plate('left', 0, 30), plate('right', 200, 45, { note: 'M6 ×4；定位銷 Ø6' }), plate('left', 400, 30, { note: '第二片' }), plate('hard', 600, 30, { material: 'A6061-T6 硬陽極' }), { name: 'post', type: 'extrusion', from: [800, 0, 0], to: [800, 300.5, 0], s: 40 }, { name: 'L', type: 'angle', size: [40, 40, 120, 5], pos: [1000, 100, 0] }]));
  const bad = site(src([plate('a', 0, 30), plate('b', 60, 30), plate('far', 400, 30, { holes: [{ x: 200, y: 0, d: 9 }] }), plate('edge', 800, 30, { holes: [{ x: 63.5, y: 0, d: 9 }] }), { name: 'L', type: 'angle', size: [40, 40, 120, 5], pos: [1000, 100, 0], holes: [{ x: 20, y: 0, d: 6.6 }] }]));
  const bar = (name, x, material) => ({ name, type: 'extrusion', from: [x, 0, 0], to: [x, 300, 0], s: 40, ...(material ? { material } : {}) }), bars = site("import { readFileSync } from 'node:fs'; import { join } from 'node:path'; export default ({ dir }) => JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8'));");
  try {
    const run = (d, o) => buildMech(d, { quick: true, pack: true, log: () => {}, ...o }), pk = join(good, 'docs', 'mech', 'package'), read = () => JSON.parse(readFileSync(join(pk, 'manifest.json'), 'utf8')), notes = () => JSON.parse(readFileSync(join(good, 'docs', 'mech', 'package.json'), 'utf8')).parts.map(p => p.note);
    const r = await run(good); assert.equal(r.status, 'done', r.message); assert.deepEqual(r.package.issues, []);
    assert.deepEqual(read().parts.map(p => [p.name, p.qty, p.finish]), [['left', 2, '黑色陽極'], ['right', 1, '黑色陽極'], ['hard', 1, '硬陽極'], ['post', 1, '型材原色陽極（市購）'], ['L', 1, '']]);
    assert.equal(read().parts[1].no, 'T-P02'); assert.deepEqual(notes(), ['第二片', 'M6 ×4；定位銷 Ø6', '', '', '']);
    assert.match(read().parts[3].process, /型材/); const csv = readFileSync(join(good, 'docs', 'mech', 'parts.csv'), 'utf8'); assert.match(csv, /長 300\.5/); assert.match(csv, /S1-left-2,/);
    const shape = JSON.parse(readFileSync(join(good, 'docs', 'mech', 'shapes.json'), 'utf8')).find(s => s.label === 'S1-L'); assert.deepEqual(shape.bbox, [[940, -20, 80], [1060, 20, 120]], '角鐵的外框以 pos 為中心');
    // 人放的檔案與改過的說明：重出兩次都還在
    writeFileSync(join(pk, '審圖意見.txt'), '孔距再確認'); writeFileSync(join(good, 'docs', 'mech', 'design-notes.md'), '工程師的補充');
    await run(good); const again = await run(good); assert.equal(again.status, 'done'); assert.equal(readFileSync(join(pk, '審圖意見.txt'), 'utf8'), '孔距再確認'); assert.deepEqual(verifyPackage(pk).extra, ['審圖意見.txt']); assert.ok(!read().files.some(f => f.path.includes('審圖')));
    assert.equal(readFileSync(join(good, 'docs', 'mech', 'design-notes.edited-1.md'), 'utf8'), '工程師的補充'); assert.ok(!existsSync(join(good, 'docs', 'mech', 'design-notes.edited-2.md')));
    assert.match((await run(good, { only: ['S1'] })).message, /不能和 --only/);
    const b = await run(bad); assert.equal(b.package.releasable, false); assert.deepEqual(b.package.issues.map(i => [i.kind, i.part]), [['clash', 'S1-a ↔ S1-b'], ['missing-hole', 'S1-far'], ['missing-hole', 'S1-edge'], ['missing-hole', 'S1-L']]);
    assert.ok(!existsSync(join(pk, '..', 'package.tmp')));
    // 沒跑完的那一次：人改過的說明下次仍要另存，不能被當成程式產生的
    const m = join(bars, 'docs', 'mech'), put = parts => writeFileSync(join(bars, 'data.json'), JSON.stringify({ title: '測試', prefix: 'T', assemblies: [{ template: 'parts', id: 'S1', parts }] }));
    put([bar('b1', 0, 'A6063-T5 黑色陽極'), bar('b2', 100, 'A6063-T5 本色陽極'), bar('b3', 200)]); const x = await run(bars); assert.equal(x.status, 'done', x.message);
    assert.deepEqual(JSON.parse(readFileSync(join(m, 'package', 'manifest.json'), 'utf8')).parts.map(p => [p.material, p.finish, p.qty]), [['鋁擠型 40×40 A6063-T5', '黑色陽極', 1], ['鋁擠型 40×40 A6063-T5', '本色陽極', 1], ['鋁擠型 40×40', '型材原色陽極（市購）', 1]]);
    writeFileSync(join(m, 'design-notes.md'), '人改的'); put([{ name: 'p', type: 'plate' }]); assert.equal((await run(bars)).status, 'failed'); assert.equal(readFileSync(join(m, 'design-notes.md'), 'utf8'), '人改的');
    put([bar('b1', 0)]); assert.equal((await run(bars)).status, 'done'); assert.equal(readFileSync(join(m, 'design-notes.edited-1.md'), 'utf8'), '人改的');
  } finally { for (const d of [good, bad, bars]) rmSync(d, { recursive: true, force: true }); }
});

test('camera-rig 樣板：共用一片底板、零件不重疊、螺絲都鎖得到；Z 行程不夠要講', { skip: !PY && '沒有裝 build123d 的 Python', timeout: 300000 }, async () => {
  const data = JSON.parse(readFileSync(new URL('./camera-rig.json', import.meta.url), 'utf8')), src = d => `export default () => (${JSON.stringify(d)});`;
  const dir = site(src(data)), high = structuredClone(data);
  // 台面抬高 90 mm：Z 滑塊降到最低時頂升塊會碰到 Y 滑板
  high.assemblies = high.assemblies.filter(a => a.id === 'B4-2'); high.table += 90; high.obstacles = [];
  const low = site(src(high));
  try {
    const [r, b] = await Promise.all([buildMech(dir, { quick: true, log: () => {} }), buildMech(low, { quick: true, log: () => {} })]);
    assert.equal(r.status, 'done', r.message);
    const out = join(dir, 'docs', 'mech'), read = f => JSON.parse(readFileSync(join(out, f), 'utf8')), names = read('shapes.json').map(s => s.label), review = JSON.parse(readFileSync(join(dir, 'review', 'mech.json'), 'utf8'));
    assert.deepEqual(names.filter(n => n.endsWith('base-plate')), ['B4-base-plate']);
    assert.deepEqual(review.clashes ?? [], []); assert.deepEqual(review.problems ?? [], []);
    for (const id of ['B4-1', 'B4-2']) { const c = review.assemblies[id].choice; assert.ok(c.final > 2 && c.gap > 2, JSON.stringify(c)); };
    assert.ok(!names.some(n => /B4-2-tilt/.test(n)) && names.some(n => /B4-1-tilt-gusset/.test(n)), '只有傾斜的那組有傾斜座');
    const p = JSON.parse(readFileSync(join(low, 'review', 'mech.json'), 'utf8')).problems ?? [];
    assert.ok(p.some(x => x.kind === 'travel'), `${b.status}：${JSON.stringify(p)}`);
  } finally { for (const d of [dir, low]) rmSync(d, { recursive: true, force: true }); }
});

test('製造包：檔案齊全、重跑雜湊不變、改過就不覆蓋；重疊的零件擋下發包', { skip: !PY && '沒有裝 build123d 的 Python', timeout: 300000 }, async () => {
  const src = x => `export default () => ({ title: '測試支架', prefix: 'T', assemblies: [
    { template: 'parts', id: 'S1', parts: [{ name: 'plate', type: 'plate', size: [200, 100, 10], pos: [0, 500, 0], holes: [{ x: 80, y: 30, d: 6.6 }], material: 'A6061-T6 黑色陽極', note: '轉接板' }, { name: 'rib-0', type: 'block', size: [20, 20, 30], pos: [0, 0, 0] }, { name: 'rib-1', type: 'block', size: [20, 20, 30], pos: [80, 0, 0] }] },
    { template: 'parts', id: 'S2', parts: [{ name: 'post', type: 'extrusion', from: [${x}, 400, 0], to: [${x}, 600, 0], s: 40, material: '鋁擠型 40×40（市購裁切）' }] }] });`;
  const dir = site(src(300)), other = site(src(90)), pk = join(dir, 'docs', 'mech', 'package');
  try {
    const r = await buildMech(dir, { quick: true, pack: true, log: () => {} });
    assert.equal(r.status, 'done', r.message);
    assert.deepEqual(r.package.issues, []);
    const read = () => JSON.parse(readFileSync(join(pk, 'manifest.json'), 'utf8')), m = read();
    assert.deepEqual(m.parts.map(p => [p.no, p.name, p.qty, p.material, p.finish]), [['T-P01', 'plate', 1, 'A6061-T6', '黑色陽極'], ['T-P02', 'rib', 2, 'A6061-T6', ''], ['T-P03', 'post', 1, '鋁擠型 40×40', '型材原色陽極（市購）']]);
    for (const p of m.parts) for (const f of p.files) assert.ok(existsSync(join(pk, f)), f);
    assert.ok(existsSync(join(pk, 'assembly.step')) && existsSync(join(pk, 'bom.xlsx')));
    assert.equal(readFileSync(join(pk, m.parts[0].files[2])).subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual([m.review.status, m.review.releasable, m.review.reviewedBy], ['draft', true, null]);
    assert.ok(verifyPackage(pk).ok);
    await buildMech(dir, { quick: true, pack: true, log: () => {} });
    assert.deepEqual(read().files, m.files, '資料沒變：每個檔案的雜湊都一樣');
    writeFileSync(join(pk, m.parts[0].files[1]), 'edited');
    assert.equal(verifyPackage(pk).ok, false);
    const again = await buildMech(dir, { quick: true, pack: true, log: () => {} });
    assert.equal(again.status, 'failed'); assert.match(again.message, /被改過/);
    assert.equal(readFileSync(join(pk, m.parts[0].files[1]), 'utf8'), 'edited');
    const bad = await buildMech(other, { quick: true, pack: true, log: () => {} });
    assert.equal(bad.package.releasable, false);
    assert.deepEqual(bad.package.issues.map(i => i.kind), ['clash']);
  } finally { for (const d of [dir, other]) rmSync(d, { recursive: true, force: true }); }
});
