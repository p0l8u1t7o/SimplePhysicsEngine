// 元件庫拖曳與吸附的端對端測試（手動執行，約 40 秒）：從空的站開始，用滑鼠排出一條四設備產線——兩段輸送帶對接、手臂、夾爪裝到法蘭。
//   npm --prefix studio/ui run build
//   node studio/test/machine-line-e2e.mjs [--shots 資料夾]
import assert from 'node:assert/strict';
import { sleep } from '../lib/util.mjs';
import { start, log } from './machine-fixture.mjs';

const T = await start('LineE2E', { blank: true }), { browser, machine, until, shot, mouse } = T, text = "document.querySelector('.medit')?.innerText || ''";
const rev = () => machine().rev, click = expr => browser.evaluate(`(() => { const b = ${expr}; if (!b) throw new Error('找不到按鈕'); b.click(); return true; })()`);
const tab = name => click(`[...document.querySelectorAll('.medit .seg button')].find(b => b.textContent.startsWith('${name}'))`);
const lib = id => `[...document.querySelectorAll('.medit .lib')].find(d => d.innerText.trim().startsWith('${id}'))`;
const done = async (before, label) => { for (let i = 0; rev() === before; i++) { if (i > 100) throw new Error(`${label} 沒有存檔`); await sleep(100); } await until(`(document.querySelector('.medit [role=status]')?.innerText || '').length > 0 && !document.querySelector('.medit button.primary').disabled`, label); await sleep(900); };
const t0 = Date.now(); let ops = 0;
try {
  await tab('元件庫'); await until(`document.querySelectorAll('.medit .lib').length > 60`, '元件庫清單'); const r = await T.frameRect(), at = (x, y) => [r.x + r.w * x, r.y + r.h * y]; await sleep(300); await shot('library');

  // 1. 點一下元件，再點 3D：放在地上，10 mm 格線
  let v = rev(); await click(`${lib('平皮帶輸送')}.querySelector('button')`); await sleep(400); let p = at(.42, .6); await mouse('mouseMoved', ...p); await sleep(200); await shot('ghost'); await mouse('mousePressed', ...p); await mouse('mouseReleased', ...p); await done(v, '加入輸送帶'); ops++;
  const c1 = machine().items[0]; assert.equal(c1.type, 'model'); assert.equal(c1.pos[1], 0); assert.ok(c1.pos.every(x => x % 10 === 0), c1.pos); log(`${c1.id} 放在 ${c1.pos}`);

  // 2. 真的用拖放：第二段輸送帶靠近第一段的出口時自動對接
  v = rev(); await browser.evaluate(`${lib('平皮帶輸送')}.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: new DataTransfer() })); true`); await sleep(400);
  const drag = (type, x, y) => browser.send('Input.dispatchDragEvent', { type, x, y, data: { items: [{ mimeType: 'text/plain', data: 'belt-conveyor' }], dragOperationsMask: 1 } });
  await drag('dragEnter', ...at(.5, .6)); let snapped = null;
  // 往右掃，直到新的這一段和第一段對接（視角由場景大小決定，不寫死座標）
  await drag('dragOver', ...at(.9, .5)); await sleep(100);
  for (let y = .42; y < .62 && !snapped; y += .008) for (let x = .58; x < .8 && !snapped; x += .008) { await drag('dragOver', ...at(x, y)); const f = await frameText(); if (/對接/.test(f)) snapped = at(x, y); }
  assert.ok(snapped, '找不到對接的位置'); await shot('snap'); await drag('drop', ...snapped); await done(v, '對接輸送帶'); ops++;
  const c2 = machine().items[1], len = Math.abs(c2.pos[0] - c1.pos[0]); assert.equal(c2.pos[2], c1.pos[2]); assert.ok(len > 100, c2.pos); log(`${c2.id} 對接在 ${c2.pos}（中心距 ${len}）`);

  // 3. 手臂：先放到中央（鍵盤也能用的方式），再用數值移到輸送帶後面
  v = rev(); await tab('元件庫'); await click(`[...${lib('DENSO VS-068')}.querySelectorAll('button')].at(-1)`); await done(v, '加入手臂'); ops++;
  const arm = machine().items[2]; assert.match(arm.ref, /vs068/); v = rev();
  await until(`document.querySelectorAll('.medit-props .num input').length > 5`, '手臂的數值欄');
  await browser.evaluate(`(() => { const i = document.querySelectorAll('.medit-props .num input')[2], set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; i.focus(); set.call(i, '${c1.pos[2] - 700}'); i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await sleep(100);
  await browser.evaluate(`document.querySelectorAll('.medit-props .num input')[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true`);
  await done(v, '數值移動手臂'); ops++; assert.equal(machine().items[2].pos[2], c1.pos[2] - 700); log(`${arm.id} 移到 ${machine().items[2].pos}`);

  // 4. 夾爪：移到手臂上就裝在法蘭
  v = rev(); await tab('元件庫'); await click(`${lib('平行夾爪')}.querySelector('button')`); await sleep(400); let flange = null;
  for (let y = .2; y < .8 && !flange; y += .03) for (let x = .2; x < .9 && !flange; x += .02) { await mouse('mouseMoved', ...at(x, y)); await sleep(12); if (/裝在 .*VS-068/.test(await frameText())) flange = at(x, y); }
  assert.ok(flange, '找不到手臂'); await mouse('mousePressed', ...flange); await mouse('mouseReleased', ...flange); await done(v, '裝夾爪'); ops++;
  assert.deepEqual(machine().items[3].attach, { to: `${arm.id}.flange`, port: 'mount' }); await shot('line'); log(`${machine().items[3].id} 裝在 ${arm.id}.flange`);

  // 改尺寸：打字時只重建這一台（100 ms 內），不寫檔；Esc 恢復
  await click(`[...document.querySelectorAll('.medit .seg button')].find(b => b.textContent.startsWith('這一站'))`); await click(`[...document.querySelectorAll('.medit-list button')].find(b => b.innerText.endsWith('· ${c1.id}'))`);
  const size = `[...document.querySelectorAll('.medit-props fieldset')].at(-1).querySelector('input')`; await until(`document.querySelectorAll('.medit-props fieldset').length === 3`, '尺寸參數'); v = rev(); const was = JSON.stringify(machine().items), key = ev => `${size}.dispatchEvent(new KeyboardEvent('keydown', { key: '${ev}', shiftKey: true, bubbles: true })); true`;
  await browser.evaluate(`window.__ms = []; addEventListener('message', e => { if (e.data?.kind === 'preview' && 'params' in e.data) __ms.push([e.data.params, e.data.ms, !!e.data.skipped]); }); true`);
  for (let i = 0; i < 20; i++) await browser.evaluate(key('ArrowUp')); await until('__ms.length >= 20', '尺寸預覽'); await shot('size-preview'); const ms = await browser.evaluate('__ms'); assert.ok(ms.every(x => x[1] < 100 && !x[2]), JSON.stringify(ms.slice(0, 4))); log(`尺寸預覽 20 次，最慢 ${Math.max(...ms.map(x => x[1]))} ms`);
  await browser.evaluate(key('Escape')); await until('__ms.at(-1)[0] === null', '恢復'); assert.equal(rev(), v); assert.equal(JSON.stringify(machine().items), was); await click(`[...document.querySelectorAll('.medit-list button')].find(b => b.innerText.endsWith('· ${machine().items[3].id}'))`);

  // 被引用的設備不能刪；沒被引用的可以，復原後內容相同
  const all = JSON.stringify(machine().items); assert.equal((await T.post('/patches', { base: rev(), ops: [{ op: 'remove', id: arm.id }] })).status, 400); assert.equal(JSON.stringify(machine().items), all);
  v = rev(); await click(`[...document.querySelectorAll('.medit-props button')].find(b => b.textContent === '刪除')`); await done(v, '刪除夾爪'); assert.equal(machine().items.length, 3);
  v = rev(); await click(`[...document.querySelectorAll('.medit .bar button')].find(b => b.innerText.includes('復原'))`); await done(v, '復原'); assert.equal(JSON.stringify(machine().items), all);
  log(`四台設備 ${ops} 個操作（程式操作 ${((Date.now() - t0) / 1000).toFixed(0)} s，不是人的操作時間）`); console.log('✓ 排產線端對端測試通過');
} catch (e) {
  console.log('✗ ' + (e.stack || e)); process.exitCode = 1; await shot('failure').catch(() => { }); console.log((await browser.evaluate(text).catch(() => '')).slice(0, 400)); console.log(await frameText().catch(() => ''), browser.errors.slice(0, 5));
} finally { await T.close(); }
process.exit(process.exitCode || 0);

// iframe 裡的提示列（不同 port，父頁讀不到，用 DevTools 的隔離環境讀）
async function frameText() {
  if (!frameText.ctx || frameText.rev !== rev()) {
    const tree = await browser.send('Page.getFrameTree'), f = tree.result.frameTree.childFrames?.[0]?.frame; const w = await browser.send('Page.createIsolatedWorld', { frameId: f.id, worldName: 'e2e' }); frameText.ctx = w.result.executionContextId; frameText.rev = rev();
  }
  const r = await browser.send('Runtime.evaluate', { contextId: frameText.ctx, expression: `document.getElementById('edit-tip')?.textContent || ''`, returnByValue: true }); return r.result?.result?.value || '';
}
