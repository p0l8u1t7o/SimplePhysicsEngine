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
  assert.deepEqual(o.size.map(x => !!x), [true, false, true, false]);
  assert.equal(o.through, true, 'L 形件一片上的孔是貫穿');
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
