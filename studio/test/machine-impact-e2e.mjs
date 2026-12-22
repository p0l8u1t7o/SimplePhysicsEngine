// 「編輯」分頁的參數預覽、影響面板與方案比較（平台升級 W35，手動執行，約 20 秒；會開無頭 Chrome）：
//   npm --prefix studio/ui run build
//   node studio/test/machine-impact-e2e.mjs [--shots 資料夾]
import assert from 'node:assert/strict';
import { sleep } from '../lib/util.mjs';
import { start, log } from './machine-fixture.mjs';

const T = await start('MotorBodyAOI-1st'), { browser, machine, until, shot } = T, ev = x => browser.evaluate(x);
const text = "document.querySelector('.medit')?.innerText || ''", impact = "document.querySelector('.impact')";
const fieldOf = label => `[...document.querySelectorAll('.medit-props .num')].find(l => l.querySelector('span').textContent === ${JSON.stringify(label)})?.querySelector('input')`;
const type = (label, v) => ev(`(() => { const e = ${fieldOf(label)}; e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(String(v))}); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const settled = label => until(`${impact} && ${impact}.getAttribute('aria-busy') === 'false' && ${impact}.querySelectorAll('dd').length > 5`, label);
try {
  await settled('第一次試算'); assert.match(await ev(`${impact}.innerText`), /內容和上次儲存的版本相同/); assert.match(await ev(`${impact}.innerText`), /13\.31 s|13\.32 s/);
  // 打字時只重建這一台；離開欄位才存檔
  await ev(`window.__ms = []; addEventListener('message', e => { if (e.data?.kind === 'preview' && 'params' in e.data) __ms.push([e.data.params, e.data.ms]); }); [...document.querySelectorAll('.medit-list button')].find(b => b.innerText.endsWith('· NG')).click(); true`);
  await until(`!!${fieldOf('皮帶長度')}`, '尺寸參數'); const rev = machine().rev; await type('皮帶長度', 1200); await until('__ms.length > 0', '尺寸預覽'); const [params] = (await ev('__ms')).at(-1);      // 試點的零件是站內自製的，存檔後才更新外形；即時預覽在 machine-line-e2e 測
  assert.deepEqual(params, { length: 1200 }); assert.equal(machine().rev, rev, '預覽不能寫檔'); await sleep(200); await shot('param-preview');
  const t0 = Date.now(); await ev(`${fieldOf('皮帶長度')}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true`); await until(`/和上次儲存的版本（第 ${rev} 版）比/.test(${impact}?.innerText || '') && ${impact}.getAttribute('aria-busy') === 'false'`, '影響重算'); log(`存檔到影響算完 ${Date.now() - t0} ms`); assert.ok(Date.now() - t0 < 3000);
  assert.equal(machine().items.find(i => i.id === 'NG').params.length, 1200); assert.match(await ev(`${impact}.innerText`), /改了 1 處/); assert.match(await ev(`${impact}.innerText`), /待重新驗證/);
  // 存成方案 → 復原 → 再存 → 並排 → 套用
  await ev(`document.querySelector('[data-mode=plans]').click(); true`); const save = async n => { await ev(`(() => { const e = document.querySelector('.scenarios form input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(n)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await until(`!document.querySelector('.scenarios form button').disabled`, '可以存方案'); await ev(`document.querySelector('.scenarios form button').click(); true`); await until(`[...document.querySelectorAll('.scenarios thead th')].some(x => x.textContent.startsWith(${JSON.stringify(n)}))`, `方案 ${n}`); };
  await save('長皮帶'); await until(`![...document.querySelectorAll('.medit-top button')].find(b => b.textContent.includes('復原')).disabled`, '可以復原'); await ev(`[...document.querySelectorAll('.medit-top button')].find(b => b.textContent.includes('復原')).click(); true`); await until(`/已復原/.test(${text})`, '復原'); await save('原案');
  await until(`document.querySelectorAll('.scenarios thead th').length === 4 && !document.querySelector('.scenarios table.stale')`, '並排'); await ev(`true`); await shot('scenarios');
  const t = await ev(`document.querySelector('.scenarios').innerText`); assert.match(t, /節拍/); assert.match(t, /1 處/); assert.match(t, /相同/);
  await ev(`[...document.querySelectorAll('.scenarios td button')].find(b => b.textContent.startsWith('套用') && !b.disabled).click(); true`); await until(`!!document.querySelector('.scenarios [role=alertdialog]')`, '套用前的預覽'); assert.match(await ev(`document.querySelector('.scenarios [role=alertdialog]').innerText`), /皮帶長度 1030 → 1200 mm/); const before = machine().rev; assert.equal(machine().items.find(i => i.id === 'NG').params.length, 1030, '確認前不能改');
  await shot('apply-preview'); await ev(`document.querySelector('.scenarios [role=alertdialog] button.primary').click(); true`); await until(`/已套用方案/.test(${text})`, '套用'); assert.equal(machine().rev, before + 1); assert.equal(machine().items.find(i => i.id === 'NG').params.length, 1200);
  await until(`!document.querySelector('.scenarios table.stale') && ${impact}.getAttribute('aria-busy') === 'false'`, '套用後重算');
  // 版面：不會撐出整頁的水平捲軸
  assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true);
  console.log('✓ 參數預覽、影響與方案比較通過');
} catch (e) { console.log('✗ ' + (e.stack || e)); process.exitCode = 1; await shot('failure').catch(() => { }); console.log((await ev(text).catch(() => '')).slice(-2500)); }
finally { await T.close(); }
process.exit(process.exitCode || 0);
