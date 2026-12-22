// 「編輯」分頁的端對端測試（手動執行，約 30 秒；會開無頭 Chrome）：
//   npm --prefix studio/ui run build
//   node studio/test/machine-e2e.mjs [--shots 資料夾] [--station 站] [--item 項目]
// 在暫存庫裡跑（machine-fixture.mjs），不會改到真正的站，也能測「儲存版本」。
import assert from 'node:assert/strict';
import { sleep } from '../lib/util.mjs';
import { start, opt, log } from './machine-fixture.mjs';

const ID = opt('--station') || 'MotorBodyAOI-1st', T = await start(ID), { browser, machine, post, until, shot, mouse, git } = T;
const text = "document.querySelector('.medit')?.innerText || ''";
const field = i => `document.querySelectorAll('.medit-props fieldset')[0].querySelectorAll('input')[${i}]`;
try {
  // 從清單選 → 數值欄 → 拖曳
  const target = opt('--item') || 'NG', first = machine().items.find(i => i.id === target), rev0 = machine().rev;
  await browser.evaluate(`[...document.querySelectorAll('.medit-list button')].find(b => b.innerText.endsWith('· ${target}')).click(); true`); await until(`!!${field(0)}`, '數值欄');
  await T.frameRect(); await sleep(400); await shot('selected');
  const rect = await T.frameRect();
  // 在畫面上掃一遍，找到點下去仍選著同一台設備的位置（各站視角不同，不寫死座標）
  let at = null; const names = {};
  scan: for (let gy = .2; gy < .85; gy += .06) for (let gx = .1; gx < .9; gx += .05) {
    const x = rect.x + rect.w * gx, y = rect.y + rect.h * gy; await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await sleep(25);
    const s = await browser.evaluate(`document.querySelector('.medit-list button.on small')?.textContent.split('· ')[1] || ''`); names[s] = (names[s] || 0) + 1;
    if (s === target) { at = { x, y }; break scan; }
  }
  assert.ok(at, `在 3D 裡點不到 ${target}：${JSON.stringify(names)}`); log(`3D 點選 ${target}`);
  const t1 = Date.now(); await mouse('mousePressed', at.x, at.y); for (let k = 1; k <= 12; k++) { await mouse('mouseMoved', at.x + k * 8, at.y + k * 3, { buttons: 1 }); }
  await sleep(120); const dragged = await browser.evaluate(`[0, 1, 2].map(i => +${'document.querySelectorAll(".medit-props fieldset")[0].querySelectorAll("input")[i]'}.value)`); log(`拖曳 12 次移動 ${Date.now() - t1 - 120} ms，預覽 ${dragged}`); await shot('dragging');
  assert.equal(machine().rev, rev0, '拖曳中不能寫檔'); assert.notDeepEqual(dragged, first.offset); assert.ok(dragged.every((v, i) => v === first.offset[i] || v % 10 === 0), '要在 10 mm 格線上'); assert.equal(dragged[1], first.offset[1]);
  await mouse('mouseReleased', at.x + 96, at.y + 36);
  const ms = await until(`/移動 /.test(document.querySelector('.medit [role=status]')?.innerText || '') && /(沒有和別的設備撞到|和別的設備撞到)/.test(${text})`, '存檔與重新載入'); log(`放開到 3D 更新並比對干涉 ${ms} ms`); await shot('moved');
  assert.equal(machine().rev, rev0 + 1, '一次拖曳一筆'); assert.deepEqual(machine().items.find(i => i.id === target).offset, dragged);

  // 復原：內容和一開始相同（版本號往前走）
  await browser.evaluate(`[...document.querySelectorAll('.medit .bar button')].find(b => b.innerText.includes('復原')).click(); true`); await until(`/已復原/.test(${text})`, '復原'); assert.deepEqual(machine().items.find(i => i.id === target), first);
  await browser.evaluate(`[...document.querySelectorAll('.medit .bar button')].find(b => b.innerText.includes('重做')).click(); true`); await until(`/已重做/.test(${text})`, '重做'); assert.deepEqual(machine().items.find(i => i.id === target).offset, dragged); log('復原、重做');

  // 方向鍵微調還沒送出（0.7 s 內）就做別的：點同一台、按 R、按 Ctrl＋Z，都不能默默丟掉或多退一步
  const key = async (k, code, modifiers = 0) => { for (const type of ['keyDown', 'keyUp']) await browser.send('Input.dispatchKeyEvent', { type, key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: code, modifiers }); };
  const it = () => machine().items.find(i => i.id === target), calm = async rev => { for (let i = 0; i < 120 && machine().rev < rev; i++) await sleep(50); assert.equal(machine().rev, rev); await until(`!document.querySelector('.medit-props fieldset')?.disabled && !/儲存中/.test(${text})`, '存完'); await sleep(1800); };
  const spot = [at.x + 96, at.y + 36], tap = async () => { await mouse('mousePressed', ...spot); await mouse('mouseReleased', ...spot); };
  let r0 = machine().rev, o0 = it().offset; await sleep(1500); await tap(); await sleep(200); assert.equal(machine().rev, r0, '只點選不寫檔');
  await key('ArrowRight', 39); await tap(); await calm(r0 + 1); assert.notDeepEqual(it().offset, o0, '微調後點同一台要存');
  o0 = it().offset; r0 = machine().rev; const rot0 = it().rot; await tap(); await key('ArrowRight', 39); await key('r', 82); await calm(r0 + 1); assert.notDeepEqual(it().offset, o0, '微調後按 R：移動要一起存'); assert.notDeepEqual(it().rot, rot0);
  r0 = machine().rev; await tap(); await key('ArrowRight', 39); await key('z', 90, 2); await sleep(1200); assert.equal(machine().rev, r0, 'Ctrl＋Z 只取消還沒送出的微調'); log('微調未送出時的操作');
  // 連改 X、Z：第二個不必等第一個存完，兩個都要留下
  o0 = it().offset; r0 = machine().rev; const typeIn = (i, v) => browser.evaluate(`(() => { const e = ${field(i)}; if (e.disabled) return 'disabled'; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '${v}'); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`), enter = i => browser.evaluate(`${field(i)}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true`);
  await typeIn(0, o0[0] + 7); await enter(0); await sleep(10); assert.equal(await typeIn(2, o0[2] + 9), true, '存檔時數值欄不能停用'); await enter(2); await calm(r0 + 2); assert.deepEqual(it().offset, [o0[0] + 7, o0[1], o0[2] + 9]); log('連續改兩個欄位');
  // 第一筆存完、3D 還在載入時送第二筆：重新載入的要求會遺失，要自己補送，不能停在舊版
  for (const gap of [60, 80, 100, 120]) {
    r0 = machine().rev; o0 = it().offset; await typeIn(0, o0[0] + 3); await enter(0); for (let i = 0; i < 200 && machine().rev === r0; i++) await sleep(5); await sleep(gap);
    await typeIn(2, o0[2] + 4); await enter(2); await calm(r0 + 2); await sleep(1500); assert.ok(!/請重新整理網頁/.test(await browser.evaluate(text)), `間隔 ${gap} ms 停在舊版`); assert.deepEqual(it().offset, [o0[0] + 3, o0[1], o0[2] + 4]);
  }
  log('3D 載入途中再改');

  // 兩人同時改：別人改了另一台 → 自動接上；別人改了同一個欄位 → 擋下，不會覆蓋
  const seen = machine().rev, other = machine().items.find(i => i.id === 'M2').offset;
  assert.equal((await post('/patches', { base: seen, note: 'B', ops: [{ op: 'set', id: 'M2', path: 'offset', value: [other[0], other[1] + 5, other[2]], was: other }] })).status, 200);
  const late = await post('/patches', { base: seen, note: 'A', ops: [{ op: 'set', id: target, path: 'offset', value: first.offset }] }); assert.equal(late.status, 200); assert.equal(late.rebased, true);
  assert.equal((await post('/patches', { base: seen, note: 'A2', ops: [{ op: 'set', id: 'M2', path: 'offset', value: [0, 0, 0] }] })).status, 409); assert.equal(machine().items.find(i => i.id === 'M2').offset[1], other[1] + 5); log('同時修改');

  // 別人改過之後，畫面上的下一筆：接得上就接上，3D 會更新到最新版
  await browser.evaluate(`[...document.querySelectorAll('.medit .bar button')].find(b => b.innerText.includes('轉 90')).click(); true`); await sleep(2500); await until(`!/3D 載入的是第|沒有存/.test(${text})`, '版本對齊');

  // 儲存版本：只提交 machine.json，開本機分支
  assert.match(git('status', '--porcelain'), /machine\.json/); const saved = await post('/save', { note: 'e2e' }); assert.ok(saved.commit, JSON.stringify(saved)); assert.match(git('show', '--stat', '--format=%s', 'HEAD'), /machine\.json \|/); assert.equal(git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').length, 1); assert.notEqual(git('branch', '--show-current').trim(), 'main'); log(`儲存版本 ${saved.commit}（${saved.branch}）`);
  console.log('✓ 編輯分頁端對端測試通過');
} catch (e) {
  console.log('✗ ' + (e.stack || e)); process.exitCode = 1; await shot('failure').catch(() => { });
  console.log(await browser.evaluate(text).catch(() => ''));
} finally {
  await T.close();
}
process.exit(process.exitCode || 0);
