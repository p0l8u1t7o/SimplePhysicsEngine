// 編輯外殼與主題的端對端測試（平台升級 W30）：試點站的複本、無頭 Chrome。node studio/test/machine-shell-e2e.mjs [--shots 資料夾]
import assert from 'node:assert/strict';
import { start, log } from './machine-fixture.mjs';
import { sleep } from '../lib/util.mjs';

const ID = 'MotorBodyAOI-1st', T = await start(ID), { browser, machine, until, shot } = T, ev = x => browser.evaluate(x);
const click = async expr => { assert.ok(await ev(`(() => { const b = ${expr}; if (!b || b.disabled) return false; b.click(); return true; })()`), `按不到：${expr}`); };
const size = async (w, h) => { await browser.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep(500); };
const shown = sel => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.left >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })()`);
const theme = async name => { await click(`document.querySelector('[aria-label^="主題"]')`); await sleep(100); await click(`[...document.querySelectorAll('[role=menuitemradio]')].find(b => b.textContent.includes('${name}'))`); await sleep(700); };
const spill = () => ev(`document.documentElement.scrollWidth - innerWidth`);
try {
  // 1440 px：三欄與時間軸同時在畫面裡
  await size(1440, 900); for (const s of ['.medit-side', '.medit-view iframe', '.medit-right', '.mtl', '.prompt form']) assert.ok(await shown(s), `1440 px 看不到 ${s}`); assert.ok(await spill() <= 0, '1440 px 橫向溢出');
  assert.equal(await ev(`getComputedStyle(document.querySelector('.side')).display`), 'none', '編輯時側欄要收起來');
  await theme('淺色'); assert.equal(await ev('document.documentElement.dataset.theme'), 'light'); assert.equal(await ev(`localStorage.getItem('vs3d-theme')`), 'light'); await shot('light'); log('1440 px 淺色：三欄、時間軸、指令列都在');

  // 時間軸：點動作會跳時間、切到動作模式並顯示這一步
  const blocks = await ev(`document.querySelectorAll('.mtl-track button').length`); assert.ok(blocks > 50, `時間軸只有 ${blocks} 個動作`);
  const pick = `[...document.querySelectorAll('.mtl-track button')].find(b => b.title.includes('～') && parseFloat(b.title.split('\\n')[1]) > 3)`, at = await ev(`parseFloat(${pick}.title.split('\\n')[1])`);
  await click(pick); await until(`!!document.querySelector('.medit-props dl.kv')`, '步驟內容'); const secs = `(() => { const [m, s] = document.querySelector('.mtl-clock').textContent.split(':'); return +m * 60 + +s; })()`;
  await sleep(300); assert.ok(Math.abs(await ev(secs) - at) < .11, '時間沒有跳到動作的開始'); assert.equal(await ev(`document.querySelector('[data-mode=motion]').getAttribute('aria-selected')`), 'true');
  await click(`document.querySelector('.mtl-bar button')`); await sleep(1500); const t1 = await ev(secs); assert.ok(t1 > at + .5, `播放後時間沒有前進（${t1}）`); await click(`document.querySelector('.mtl-bar button')`); log(`時間軸 ${blocks} 個動作；點選、播放正常`);

  // 改一個有速度的動作：存檔、節拍重算、可以復原
  const m0 = machine(), first = m0.steps.find(s => s.kind === 'lin' && !s.recipe) || m0.steps.find(s => s.kind === 'lin'), rev = m0.rev;
  await ev(`(async () => { for (const b of document.querySelectorAll('.mtl-track button')) { b.click(); await new Promise(r => setTimeout(r, 15)); if (document.querySelector('.medit-props .num span')?.textContent === '速度') return true; } return false; })()`);
  const id = await ev(`document.querySelector('.medit-props p.small').textContent.trim().split(/\\s+/).at(-1)`), was = machine().steps.find(s => s.id === id).speed;
  await ev(`(() => { const e = document.querySelector('.medit-props .num input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${was / 2}'); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await ev(`document.querySelector('.medit-props .num input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true`);
  await until(`/速度 .*→/.test(document.querySelector('.medit [role=status]').textContent)`, '存檔'); assert.equal(machine().steps.find(s => s.id === id).speed, was / 2); assert.equal(machine().rev, rev + 1); await until(`document.querySelectorAll('.mtl-track button').length > 50`, '重新載入'); await sleep(1500); assert.equal(await ev(`document.querySelector('[data-mode=motion]').getAttribute('aria-selected')`), 'true', '存檔後要留在「動作」'); await shot('motion');
  await click(`[...document.querySelectorAll('.medit-top button')].find(b => b.textContent.includes('復原'))`); await until(`/已復原/.test(document.querySelector('.medit').innerText)`, '復原'); assert.equal(machine().steps.find(s => s.id === id).speed, was); log(`動作 ${id}（${first ? 'lin' : ''}）速度 ${was} → ${was / 2} 並復原`);

  // 鍵盤：方向鍵換模式；方案模式
  await ev(`document.querySelector('[data-mode=motion]').focus(); true`); for (const type of ['keyDown', 'keyUp']) await browser.send('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await until(`document.activeElement?.dataset?.mode === 'plans' && !!document.querySelector('.scenarios form')`, '鍵盤切到方案'); await click(`document.querySelector('[data-mode=layout]')`);

  // 深色：介面與 3D 一起換，不重新載入 3D
  await until(`!!document.querySelector('.mtl-track button')`, '回到配置'); const frameLoads = `performance.getEntriesByType('resource').filter(r => r.initiatorType === 'iframe').length`, n0 = await ev(frameLoads);
  await theme('深色'); assert.equal(await ev('document.documentElement.dataset.theme'), 'dark'); assert.equal(await ev(frameLoads), n0); await shot('dark');
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }); await theme('跟隨系統'); assert.equal(await ev('document.documentElement.dataset.theme'), 'light'); assert.equal(await ev(`localStorage.getItem('vs3d-theme')`), null);
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }); await sleep(300); assert.equal(await ev('document.documentElement.dataset.theme'), 'dark', '跟隨系統要即時更新'); log('主題：淺色、深色、跟隨系統');

  // 1200 px：右欄可以收合；900 px：只能檢視
  await size(1200, 800); assert.ok(await spill() <= 0, '1200 px 橫向溢出'); assert.ok(await shown('.medit-right')); await shot('1200'); await click(`[...document.querySelectorAll('.medit-top button')].find(b => b.textContent.includes('收合右欄'))`); await sleep(200); assert.equal(await shown('.medit-right'), false); assert.ok(await ev(`document.querySelector('.medit-view').clientWidth`) > 900);
  await size(900, 800); assert.ok(await spill() <= 0, '900 px 橫向溢出'); assert.match(await ev(`document.querySelector('.medit').innerText`), /只能檢視/); for (const s of ['.medit-side', '.prompt', '.medit-right']) assert.equal(await shown(s), false, `900 px 不該有 ${s}`); await shot('900');

  // 離開編輯：回到專案頁，側欄恢復
  await size(1440, 900); await click(`[...document.querySelectorAll('.medit-top button')].find(b => b.textContent.includes('專案'))`); await until(`!!document.querySelector('.tabs') && getComputedStyle(document.querySelector('.side')).display !== 'none'`, '返回專案'); await sleep(500); await shot('project-dark');
  await ev(`location.hash = '#home'; true`); await sleep(1500); await shot('home-dark'); await ev(`location.hash = '#parts'; true`); await sleep(1500); await shot('parts-dark');
  console.log('✓ 編輯外殼與主題端對端測試通過');
} catch (e) { await shot('failure').catch(() => { }); throw e; } finally { await T.close(); }
