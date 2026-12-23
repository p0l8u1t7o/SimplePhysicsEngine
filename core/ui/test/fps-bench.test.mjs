// 幀率量測頁：統計、結論與換站順序（畫面流程由 core/tools 的瀏覽器檢查實際跑）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, verdict, plan, report, passes, browserOf } from '../fps-bench.js';

test('幀率取平均，卡住的時間要算進去', () => {
  const a = Array(95).fill(16.7).concat(Array(5).fill(50)); assert.deepEqual(summarize(a), { fps: 54.5, slow: 50, frames: 100 }); assert.equal(summarize([]).fps, 0);
  const stall = summarize(Array(60).fill(16.7).concat(Array(4).fill(1200))); assert.ok(stall.fps < 12 && !passes(stall), '平常 60 fps、一直卡住 1 秒以上的電腦不能算通過'); assert.equal(summarize([1200, 1500]).fps, .7);
});
test('結論寫出哪一級才達到 30 fps', () => {
  const r = (...f) => f.map((fps, i) => ({ level: ['high', 'medium', 'low'][i], fps }));
  assert.match(verdict(r(45, 60, 60)), /^高畫質達到/); assert.match(verdict(r(20, 31, 50)), /「中」才達到/); assert.match(verdict(r(10, 12, 20)), /都不到/); assert.match(verdict([{ level: 'now', fps: 60 }]), /^達到/); assert.match(verdict(r(29.97, 60, 60)), /^高畫質達到/, '59.94 Hz 螢幕的一半也算');
});
test('網址列的站依序量；不在清單裡就只量自己', () => {
  const q = new URLSearchParams('fps=1&sites=A, shutter assembly,C'); assert.deepEqual(plan(q, 'shutter assembly'), { list: ['A', 'shutter assembly', 'C'], index: 1 }); assert.deepEqual(plan(q, 'X'), { list: ['X'], index: 0 }); assert.deepEqual(plan(new URLSearchParams('sites=A,A,B'), 'A').list, ['A', 'B'], '重複的站只量一次，不會在同一站打轉');
});
test('複製的文字每站每級一列', () => {
  const t = report({ env: { when: '', gpu: 'G', browser: 'B', screen: '1 × 1', dpr: 1 }, sites: [{ id: 'A', canvas: '8 × 6', rows: [{ level: 'high', fps: 40, slow: 30 }, { level: 'low', fps: 60, slow: 17 }] }] });
  assert.match(t, /A\t8 × 6\t高\t40 fps\t30 ms\nA\t8 × 6\t低\t60 fps\t17 ms/); assert.match(t, /A：高畫質達到 30 fps/);
});
test('Edge 不會寫成 Chrome', () => { assert.equal(browserOf('Mozilla/5.0 Chrome/143.0.0.0 Safari/537.36 Edg/143.0.1.0'), 'Edg/143.0.1.0'); assert.equal(browserOf('Mozilla/5.0 Chrome/143.0.0.0 Safari/537.36'), 'Chrome/143.0.0.0'); });
