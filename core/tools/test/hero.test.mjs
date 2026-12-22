// 離線主圖：圖檔裡的設計版本寫得進去、讀得回來，而且圖本身不變
import test from 'node:test'; import assert from 'node:assert/strict'; import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
import { designVersion, pngText, pngWithText } from '../hero.mjs'; import { decodePng, encodePng } from '../png.mjs';
test('PNG 文字區塊：中文讀寫一致，像素不變', () => {
  const data = Buffer.from(new Uint8Array(4 * 3 * 4)).map((_, i) => i % 4 === 3 ? 255 : i * 5), png = Buffer.from(encodePng({ width: 4, height: 3, data })), text = '{"commit":"abc＋未提交的改動"}', out = pngWithText(png, 'spe-hero', text);
  assert.equal(pngText(out, 'spe-hero'), text); assert.equal(pngText(png, 'spe-hero'), null); assert.equal(pngText(out, 'spe-her'), null);
  assert.deepEqual([...decodePng(out).data], [...decodePng(png).data]);
});
test('設計版本：machine.json 優先，換行符號不影響', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hero-test-')); try {
    assert.equal(designVersion(dir), null); mkdirSync(join(dir, 'js')); writeFileSync(join(dir, 'js/project.js'), 'a\nb'); assert.equal(designVersion(dir).file, 'js/project.js');
    writeFileSync(join(dir, 'machine.json'), '{\n}'); const v = designVersion(dir); assert.equal(v.file, 'machine.json'); writeFileSync(join(dir, 'machine.json'), '{\r\n}'); assert.deepEqual(designVersion(dir), v);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
