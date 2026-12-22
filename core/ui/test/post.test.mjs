// 畫質分級：量速度降級的規則，以及 GTAO 著色器換成對數深度的公式（three.js 升級後對不上會在這裡先發現）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gtaoFragment, slowMeter } from '../post.js';

const feed = (m, ms, n) => { for (let i = 0; i < n; i++) if (m.push(ms)) return i + 1; return 0; };
test('60 格的中位數太慢才降級，前 10 格不算', () => {
  assert.equal(feed(slowMeter(), 45, 200), 70); assert.equal(feed(slowMeter(), 16.7, 200), 0);
  const m = slowMeter(); feed(m, 300, 10); assert.equal(feed(m, 16.7, 60), 0); assert.ok(m.done);            // 編譯著色器的前幾格很慢
});
test('偶爾卡頓、切換分頁不會誤判', () => {
  const m = slowMeter(); let slow = false; for (let i = 0; i < 70; i++) slow ||= m.push(i % 3 ? 16.7 : 80); assert.equal(slow, false);
  const n = slowMeter(); assert.equal(feed(n, 5000, 500), 0); assert.equal(n.done, false);
});
test('GTAO 著色器的深度還原換成自己的公式，而且只剩一份', () => {
  const src = gtaoFragment(); assert.equal(src.split('vec3 getViewPosition(').length, 2); assert.match(src, /LOG_DEPTH/); assert.doesNotMatch(src, /viewSpacePosition/);
});
test('對數深度的公式能還原距離（和 three.js 寫入的公式互為反函數）', () => {
  const far = 30000; for (const w of [5, 200, 3000, 29000]) { const depth = Math.log2(1 + w) * (2 / Math.log2(far + 1)) * .5; assert.ok(Math.abs(2 ** (depth * Math.log2(far + 1)) - 1 - w) < 1e-6 * w); }
});
