// 情境的網址參數：node --import ./core/tools/register.mjs --test core/tools/test/variants.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { variantQuery, findVariant } from '../projects.mjs';

test('沒寫 query 時由 params 轉成同名參數', () => {
  assert.equal(variantQuery({ params: { size: '600', warp: 3 } }), '&size=600&warp=3');
  assert.equal(variantQuery({ params: { fault: true, ng: false, x: null } }), '&fault=1');
  assert.equal(variantQuery({}), '');
});
test('query 優先於 params', () => {
  assert.equal(variantQuery({ query: 'result=NG', params: { ng: true } }), '&result=NG');
  assert.equal(variantQuery({ query: '?a=1' }), '&a=1');
  assert.equal(variantQuery({ query: '', params: { ng: true } }), '');
});
test('情境名稱打錯時列出可用的', () => {
  assert.throws(() => findVariant({ id: 'X', variants: [{ name: 'NG' }] }, 'ng'), /沒有情境「ng」（有：NG）/);
});
