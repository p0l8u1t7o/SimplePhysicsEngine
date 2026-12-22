// 光學光線追蹤（開發書 W20）：退回近似影像（沒安裝、逾時、失敗）、快取、取消、佇列一次一件；有裝 Mitsuba 時再驗證明暗場方向與各後端一致。
//   node --test studio/test/optics-rt.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareJob, renderOptics, cacheKey, findPython, status, materialBook } from '../../tools/optics-rt/optics-rt.mjs';
import { createRenderQueue } from '../lib/optics-render.mjs';
import { MATERIALS } from '../../core/optics/lighting.js';

const SETUP = {
  camera: { pixel: 3.45, hPx: 2448, vPx: 2048 }, lens: { type: '遠心', magnification: 0.35, fNumber: 8, wd: 110 }, light: { type: '同軸', size: 40, distance: 50 },
  scene: { wd: 110, target: { w: 20, h: 16 }, defect: 0.05, material: '鏡面金屬', background: '黑色塑膠' },
};
const LOW = { type: '環形', size: 200, distance: 20 };
const job = (over = {}, extra = {}) => prepareJob({ setup: { ...SETUP, ...over }, size: [256, 192], spp: 64, ...extra });
const tmp = t => { const d = mkdtempSync(join(tmpdir(), 'optics-rt-test-')); t.after(() => rmSync(d, { recursive: true, force: true })); return d; };
const clean = d => readdirSync(d).filter(x => x.startsWith('work-'));
// 假的算圖程式（用 node 跑）：寫一份 metrics.json；body 可以先等待或失敗
const fake = (dir, body) => { const f = join(dir, 'fake.mjs'); writeFileSync(f, `import { writeFileSync, appendFileSync } from 'node:fs'; import { join } from 'node:path'; const out = process.argv[3]; appendFileSync(${JSON.stringify(join(dir, 'calls.txt'))}, 'x');\n${body}`); return f; };
const OK = `writeFileSync(join(out, 'metrics.json'), JSON.stringify({ ok: true, mode: 'raytrace', backend: 'scalar', defects: [] })); console.log('{"ok":true}');`;

test('工作：材質與缺陷可以另外指定，視野用 core/optics 算；材質表涵蓋 core 的每一種材質、而且都還沒標成已校正', () => {
  const j = prepareJob({ setup: SETUP, material: '車削鋁', defect: { kind: '刮傷', w: 0.05, depth: 0.01 } });
  assert.equal(j.setup.scene.material, '車削鋁'); assert.deepEqual(j.size, [1024, 768]); assert.equal(j.spp, 256);
  assert.equal(j.defects.length, 1); assert.equal(j.defects[0].size, 0.05); assert.equal(j.defects[0].depth, 0.01);
  assert.ok(Math.abs(j.derived.fov[0] - 24.13) < 0.01);
  assert.equal(SETUP.scene.material, '鏡面金屬', '不改原本的方案');
  assert.equal(prepareJob({ setup: SETUP, size: [99999, 1], spp: 1e9 }).size[0], 2048, '尺寸與取樣數有上限');
  const book = materialBook();
  assert.deepEqual(Object.keys(MATERIALS).filter(k => !book.materials[k]), []);
  assert.ok(Object.values(book.materials).every(m => m.calibrated === false), '沒有實拍校正前都是未校正');
});

test('沒安裝：退回近似影像，標示近似、寫出安裝方式，不存成光線追蹤的快取', async t => {
  const root = tmp(t), old = process.env.OPTICS_PYTHON; delete process.env.OPTICS_PYTHON; t.after(() => { if (old) process.env.OPTICS_PYTHON = old; });
  if (findPython()) return t.skip('這台裝在 tools/optics-rt/.venv');
  const r = await renderOptics(job(), { root });
  assert.equal(r.mode, 'approx'); assert.equal(r.calibrated, false); assert.match(r.reason, /install/); assert.equal(r.overexposed, null, '近似影像沒有過曝比例，不補數字');
  assert.ok(existsSync(join(r.dir, 'image.png')) && existsSync(join(r.dir, 'defect-1.png')));
  assert.ok(r.defects.find(d => d.kind === '刮傷').contrast < 0, '同軸光照鏡面：刮傷比周圍暗');
  assert.equal((await renderOptics(job(), { root })).cached, false, '之後裝好了要能重算');
});

test('快取：相同輸入第二次不再執行；輸入改了就重算', async t => {
  const root = tmp(t), dir = tmp(t), opt = { root, python: process.execPath, script: fake(dir, OK) }, calls = () => readFileSync(join(dir, 'calls.txt'), 'utf8').length;
  assert.equal((await renderOptics(job(), opt)).cached, false);
  assert.equal((await renderOptics(job(), opt)).cached, true); assert.equal(calls(), 1);
  await renderOptics(job({}, { seed: 2 }), opt); assert.equal(calls(), 2);
  assert.equal(cacheKey({ a: 1, b: 2 }), cacheKey({ b: 2, a: 1 }), '欄位順序不影響');
  assert.deepEqual(clean(root), []);
});

test('逾時與失敗：結束行程、退回近似影像並寫明原因', async t => {
  const root = tmp(t), dir = tmp(t);
  const slow = await renderOptics(job(), { root, python: process.execPath, script: fake(dir, 'setTimeout(() => {}, 60000);'), timeoutMs: 700 });
  assert.equal(slow.mode, 'approx'); assert.match(slow.reason, /超過 1 秒/);
  const bad = await renderOptics(job(), { root, python: process.execPath, script: fake(dir, `console.log('{"ok":false,"error":"沒有可用的後端"}'); process.exitCode = 5;`) });
  assert.equal(bad.mode, 'approx'); assert.match(bad.reason, /沒有可用的後端/);
  assert.deepEqual(clean(root), []);
});

test('線掃描或缺參數：說明原因，不給影像', async t => {
  const root = tmp(t);
  const r = await renderOptics(prepareJob({ setup: { ...SETUP, camera: { ...SETUP.camera, lineScan: true } } }), { root, python: join(root, 'none') });
  assert.equal(r.ok, false); assert.match(r.error, /線掃描/);
});

test('取消：執行中的行程結束、不留半成品', async t => {
  const root = tmp(t), dir = tmp(t), ac = new AbortController();
  setTimeout(() => ac.abort(), 400);
  await assert.rejects(renderOptics(job(), { root, python: process.execPath, script: fake(dir, 'setTimeout(() => {}, 60000);'), signal: ac.signal }), { name: 'AbortError' });
  assert.deepEqual(readdirSync(root), []);
});

test('佇列：一次一件、依序；排隊中與執行中都能取消；每人有上限；只給影像檔名', async t => {
  const root = tmp(t); let now = 0, max = 0; const order = [];
  const render = (j, { signal }) => new Promise((ok, no) => { now++; max = Math.max(max, now); order.push(j.seed); const end = f => { now--; f(); }, tm = setTimeout(() => end(() => ok({ ok: true, mode: 'raytrace', dir: root, defects: [] })), 60);
    signal.addEventListener('abort', () => { clearTimeout(tm); end(() => no(Object.assign(new Error('x'), { name: 'AbortError' }))); }); });
  const q = createRenderQueue({ root, render }), put = (seed, by = 'a') => q.start({ setup: SETUP, seed }, { by });
  const [a, b, c] = [put(1), put(2), put(3)];
  assert.equal(a.status, 'running'); assert.equal(c.position, 2);
  q.cancel(b.id); q.cancel(a.id);
  for (let i = 0; i < 100 && q.get(c.id).status !== 'done'; i++) await new Promise(r => setTimeout(r, 20));
  assert.deepEqual([a, b, c].map(x => q.get(x.id).status), ['cancelled', 'cancelled', 'done']); assert.deepEqual(order, [1, 3]); assert.equal(max, 1);
  assert.equal(q.get(c.id).result.dir, undefined, '不把本機路徑傳給介面');
  writeFileSync(join(root, 'image.png'), 'x'); writeFileSync(join(root, 'job.json'), '{}');
  assert.ok(q.file(c.id, 'image.png')); assert.equal(q.file(c.id, 'job.json'), null); assert.equal(q.file(c.id, '../image.png'), null);
  assert.throws(() => { for (let i = 0; i < 12; i++) put(10 + i, 'b'); }, { status: 429 });
  await q.close();
});

// ---- 真的算：有裝 Mitsuba 才跑（CI 沒裝就略過） ----
const engine = findPython() ? await status() : { installed: false };
const real = { skip: engine.installed ? false : '沒有安裝 Mitsuba' };
const by = (r, k) => r.defects.find(d => d.kind === k);

test('明場、暗場的方向：同軸光照鏡面刮傷變暗、低角度環形光刮傷變亮；背光只看輪廓', real, async t => {
  const root = tmp(t);
  const bright = await renderOptics(job(), { root }), dark = await renderOptics(job({ light: LOW }), { root }), back = await renderOptics(job({ light: { type: '背光', size: 60, distance: 30 } }), { root });
  assert.equal(bright.mode, 'raytrace'); assert.ok(by(bright, '刮傷').contrast < -0.5 && by(bright, '髒污').contrast < -0.5); assert.ok(bright.uniformity > 0.9);
  assert.equal(dark.exposure.rule, 'dark'); assert.ok(by(dark, '刮傷').contrast > 5 && by(dark, '髒污').contrast > 1);
  assert.equal(by(back, '刮傷').contrast, null, '背光時工件全黑'); assert.equal(back.uniformity, null); assert.ok(by(back, '缺件').signal > 0.3, '缺件的地方透光');
  for (const r of [bright, dark]) { assert.equal(r.calibrated, false); assert.ok(existsSync(join(r.dir, 'linear.exr')) && existsSync(join(r.dir, 'image.png'))); }
  assert.equal((await renderOptics(job(), { root })).cached, true);
});

test('沒有 GPU 時改用 CPU，結果和 GPU 一致（對比差 5 個百分點以內）', real, async t => {
  const root = tmp(t), a = await renderOptics(job({}, { material: '車削鋁' }), { root });
  process.env.OPTICS_RT_BACKEND = 'scalar'; t.after(() => { delete process.env.OPTICS_RT_BACKEND; });
  const b = await renderOptics(job({}, { material: '車削鋁' }), { root });
  assert.equal(b.backend, 'scalar'); assert.notEqual(a.key, b.key);
  for (const k of ['刮傷', '髒污']) assert.ok(Math.abs(by(a, k).contrast - by(b, k).contrast) < 0.05, `${k}：${by(a, k).contrast} vs ${by(b, k).contrast}`);
});
