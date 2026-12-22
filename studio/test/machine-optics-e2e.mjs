// 光學方案放進 3D 設計的端對端測試（手動執行，約 25 秒，平台升級 W23）：空的站放一條輸送帶 → 選用方案 → 選位置、預覽、放進設計
// → 「編輯」分頁看得到 → 換選另一個方案 → 場景、成本表、光學方案一致，站的檢查（干涉、格式）通過。
//   npm --prefix studio/ui run build
//   node studio/test/machine-optics-e2e.mjs [--shots 資料夾]
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { start, log } from './machine-fixture.mjs';

const T = await start('OpticsE2E', { blank: true }), { browser, machine, until, shot } = T, base = (await browser.evaluate('location.origin'));
const call = async (method, path, body) => { const r = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new Error(`${path}：${j.error}`); return j; };
const P = `/api/projects/${encodeURIComponent('@OpticsE2E')}`, card = `document.querySelector('.optics-place')`, press = text => browser.evaluate(`(() => { const b = [...${card}.querySelectorAll('button')].find(x => x.textContent === '${text}'); if (!b || b.disabled) throw new Error('按不到 ${text}：' + b?.title); b.click(); return true; })()`);
const pick = v => browser.evaluate(`(() => { const e = ${card}.querySelector('select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, '${v}'); e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const choose = name => browser.evaluate(`(() => { const r = [...document.querySelectorAll('.optics table.data tbody tr')].find(x => x.innerText.includes('${name}')); r.querySelector('button[title^="其他方案"]').click(); return true; })()`);
const bom = async () => (await call('GET', `${P}/bom`)).lines.map(l => `${l.code}×${l.qty}`).sort();
try {
  const cv = await call('POST', '/api/parts', { name: '輸送帶' }), mk = async (name, attrs) => (await call('POST', '/api/parts', { name, attrs })).code;
  await T.post('/patches', { base: machine().rev, source: 'ui', ops: [{ op: 'add', in: 'items', value: { id: 'CV1', type: 'model', ref: 'belt-conveyor', name: '輸送帶', part: cv.code, pos: [0, 0, 0] } }] });
  const cam = await mk('5MP 相機', { 像素尺寸: '3.45', 水平像素: '2448', 垂直像素: '2048', 鏡頭接口: 'C' }), lens = await mk('0.35× 遠心鏡頭', { 鏡頭類型: '遠心', 倍率: '0.35', 最小光圈: '8', 鏡頭接口: 'C', 工作距離: '110' });
  const ring = await mk('環形光', { 光源類型: '環形', 發光尺寸: '120', 建議工作距離: '40' }), bar = await mk('條形光', { 光源類型: '條形', 發光尺寸: '100', 建議工作距離: '60' });
  const save = (name, light) => call('POST', `${P}/aoi`, { name, data: { camera: { part: cam }, lens: { part: lens }, light: { part: light }, scene: { wd: 110, target: { w: 16, h: 12 }, defect: .05, material: '霧面金屬' } } });
  await save('甲：環形光', ring); await save('乙：條形光', bar);
  await browser.evaluate(`location.hash = 'optics'; true`); await until(`!!document.querySelector('.optics')`, '光學工作台');
  await until(`(() => { const e = document.querySelector('.optics .head select'), o = [...e.options].find(x => x.value === '@OpticsE2E'); if (!o) return false; if (e.value !== o.value) { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, o.value); e.dispatchEvent(new Event('change', { bubbles: true })); } return document.querySelectorAll('.optics table.data tbody tr').length >= 2; })()`, '選專案');
  assert.ok(!await browser.evaluate(`!!${card}`), '還沒選用時不顯示');
  await choose('甲：環形光'); await until(`${card}?.innerText.includes('還沒放')`, '選用後出現「放進 3D 設計」'); log('選用甲案');
  await until(`${card}.innerText.includes('CV1.pick')`, '位置清單'); await pick('p:CV1.pick'); await press('預覽'); await until(`!!${card}.querySelector('.place-plan')`, '預覽'); assert.equal(machine().optics?.length ?? 0, 0, '預覽不寫檔');
  await browser.evaluate(`${card}.scrollIntoView({ block: 'center' }); true`); await shot('preview');
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await until(`document.documentElement.dataset.theme === 'light'`, '淺色'); await shot('preview-light'); await browser.send('Emulation.setEmulatedMedia', { features: [] });
  await press('放進設計'); await until(`${card}.innerText.includes('✓ 場景、成本表、方案一致')`, '放進設計後一致');
  assert.deepEqual(machine().items.map(i => [i.id, i.ref]), [['CV1', 'belt-conveyor'], ['CAM1', 'camera'], ['LGT1', 'ring-light']]); assert.deepEqual(await bom(), [cam, lens, ring].map(c => `${c}×1`).sort()); log('甲案放進設計，成本表一致'); await shot('placed');
  await choose('乙：條形光'); await until(`${card}?.innerText.includes('乙：條形光') && ${card}.innerText.includes('和方案不一致')`, '換選後指出不一致'); await until(`${card}.querySelector('select').value === 'g:OPT1'`, '預設換掉原本那一組'); await press('預覽'); await until(`!!${card}.querySelector('.place-plan')`, '預覽'); await shot('swap'); await press('放進設計');
  await until(`${card}.innerText.includes('✓ 場景、成本表、方案一致')`, '換方案後一致'); assert.equal(machine().items[2].ref, 'bar-light'); assert.equal(machine().items[2].part, bar); assert.deepEqual(await bom(), [cam, lens, bar].map(c => `${c}×1`).sort()); log('換成乙案，成本表拿掉環形光');
  // 編輯分頁：3D 有相機與光源；站的檢查
  await browser.evaluate(`location.hash = 'p/' + encodeURIComponent('@OpticsE2E'); true`); await until(`[...document.querySelectorAll('.tabs button')].some(b => b.textContent === '編輯')`, '專案頁'); await browser.evaluate(`[...document.querySelectorAll('.tabs button')].find(b => b.textContent === '編輯').click(); true`);
  await until(`(document.querySelector('.medit')?.innerText || '').includes('CAM1')`, '編輯分頁列出相機'); await until(`/還沒有排動作|(節拍|整段動作) [0-9]/.test(document.querySelector('.medit')?.innerText || '')`, '3D 載入'); await new Promise(r => setTimeout(r, 800)); await shot('edit');
  const c = spawnSync(process.execPath, [join(T.dir, 'core', 'tools', 'check.mjs'), 'OpticsE2E', '--only', 'scene'], { cwd: T.dir, encoding: 'utf8', env: { ...process.env, VS3D_BOM_JSON: '' } }); assert.equal(c.status, 0, c.stdout + c.stderr); log('站的干涉檢查通過');
  console.log('✓ 光學方案放進 3D 設計端對端測試通過');
} catch (e) { console.log('✗ ' + e.message); process.exitCode = 1; await shot('failure').catch(() => {}); console.log(await browser.evaluate(`document.querySelector('.optics-place')?.innerText || document.body.innerText.slice(0, 500)`).catch(() => '')); }
finally { await T.close(); }
