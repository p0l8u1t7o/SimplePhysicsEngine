// PDF 頁面圖片與影片影格（lib/media.mjs）：小型 PDF 直接在測試裡組出來。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodePng } from '../../core/tools/png.mjs';
import { extractPdf, extractMediaUploads } from '../lib/media.mjs';
import { findFfmpeg } from '../lib/util.mjs';
import { refImages } from '../lib/loop.mjs';

const dir = mkdtempSync(join(tmpdir(), 'vs3d-media-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));

const W = 240, H = 210;
const obj = (n, dict, data) => Buffer.concat([Buffer.from(`${n} 0 obj\n<< ${dict}${data ? ` /Length ${data.length}` : ''} >>\n`, 'latin1'), ...(data ? [Buffer.from('stream\n'), data, Buffer.from('\nendstream\n')] : []), Buffer.from('endobj\n')]);
const pdf = (...parts) => Buffer.concat([Buffer.from('%PDF-1.5\n'), ...parts, Buffer.from('trailer << /Root 1 0 R >>\n%%EOF')]);
const img = (extra, w = W, h = H) => `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} ${extra}`;
const page = (n, res, extra = '') => obj(n, `/Type /Page /Parent 2 0 R /Resources << ${res} >> ${extra}`);
const tree = (...kids) => [obj(1, '/Type /Catalog /Pages 2 0 R'), obj(2, `/Type /Pages /Kids [${kids.map(k => `${k} 0 R`).join(' ')}] /Count ${kids.length}`)];
const color = (x, y) => [x, y, (x + y) & 255];
// 每列一種 PNG 濾波（0～4）的 RGB 圖
function filtered() {
  const row = W * 3, px = Buffer.alloc(row * H), out = Buffer.alloc((row + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) color(x, y).forEach((c, k) => { px[y * row + x * 3 + k] = c; });
  for (let y = 0; y < H; y++) {
    const f = y % 5; out[y * (row + 1)] = f;
    for (let i = 0; i < row; i++) {
      const a = i >= 3 ? px[y * row + i - 3] : 0, b = y ? px[(y - 1) * row + i] : 0, c = i >= 3 && y ? px[(y - 1) * row + i - 3] : 0, q = a + b - c;
      const paeth = Math.abs(q - a) <= Math.abs(q - b) && Math.abs(q - a) <= Math.abs(q - c) ? a : Math.abs(q - b) <= Math.abs(q - c) ? b : c;
      out[y * (row + 1) + 1 + i] = px[y * row + i] - [0, a, b, (a + b) >> 1, paeth][f] & 255;
    }
  }
  return deflateSync(out);
}
const put = (name, buf) => { const f = join(dir, name); writeFileSync(f, buf); return f; };
const at = (p, x, y) => [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)];

test('PDF：頁面順序、五種列濾波、JPEG 原樣、索引色、小圖略過、有沒有文字', () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]), idx = Buffer.alloc(W / 8 * H, 0xf0);
  const f = put('a.pdf', pdf(...tree(9, 5, 7),
    // 頁面樹的順序（9、5、7）和檔案裡的順序不同
    page(5, '/XObject << /B 6 0 R /Logo 12 0 R >>'), obj(6, img('/Filter /DCTDecode /ColorSpace /DeviceRGB /BitsPerComponent 8'), jpg),
    page(7, '/Font << /F1 11 0 R >> /XObject << /C 8 0 R >>', '/Contents 13 0 R'), obj(8, img('/Filter /FlateDecode /ColorSpace [/Indexed /DeviceRGB 1 <0A0B0CF0E0D0>] /BitsPerComponent 1'), deflateSync(idx)),
    page(9, '/XObject << /A 10 0 R >>'), obj(10, img(`/Filter /FlateDecode /ColorSpace /DeviceRGB /BitsPerComponent 8 /DecodeParms << /Predictor 15 /Colors 3 /Columns ${W} >>`), filtered()),
    obj(11, '/Type /Font'), obj(12, img('/Filter /DCTDecode /ColorSpace /DeviceRGB /BitsPerComponent 8', 60, 40), jpg), obj(13, '/Filter /FlateDecode', deflateSync(Buffer.from('BT /F1 12 Tf (Hi) Tj ET')))));
  const out = join(dir, 'a.pdf.extract'), r = extractPdf(f, out, 'a.pdf');
  assert.deepEqual(r.images, ['page01.png', 'page02.jpg', 'page03.png']);
  assert.deepEqual(r.warnings, []);
  assert.match(r.summary, /3 頁、3 張圖（1 頁有文字，要讀原檔）/);
  const p = decodePng(readFileSync(join(out, 'page01.png'))); assert.deepEqual([p.width, p.height], [W, H]);
  for (const [x, y] of [[0, 0], [1, 1], [100, 57], [239, 209], [7, 103]]) assert.deepEqual(at(p, x, y), color(x, y), `${x},${y}`);
  assert.deepEqual(readFileSync(join(out, 'page02.jpg')), jpg);
  const q = decodePng(readFileSync(join(out, 'page03.png'))); assert.deepEqual([at(q, 0, 0), at(q, 5, 9)], [[0xf0, 0xe0, 0xd0], [0x0a, 0x0b, 0x0c]]);
  assert.match(readFileSync(join(out, 'text.md'), 'utf8'), /\| 3 \| 有 \| `page03\.png`/);
});

test('PDF：物件流、表單物件裡的圖、不支援的壓縮列警告', () => {
  const inner = '/Type /Page /Resources << /XObject << /F 6 0 R >> >>', stm = `5 0 << ${inner} >>`;
  const f = put('b.pdf', pdf(...tree(5, 8), obj(4, `/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode`, deflateSync(Buffer.from(stm))),
    obj(6, '/Type /XObject /Subtype /Form /Resources << /XObject << /I 7 0 R >> >>', Buffer.from('q /I Do Q')), obj(7, img('/Filter /DCTDecode /ColorSpace /DeviceRGB /BitsPerComponent 8'), Buffer.from([0xff, 0xd8, 0xff, 0xd9])),
    page(8, '/XObject << /J 9 0 R >>'), obj(9, img('/Filter /JPXDecode'), Buffer.from('x'))));
  const r = extractPdf(f, join(dir, 'b.pdf.extract'), 'b.pdf');
  assert.deepEqual(r.images, ['page01.jpg']);
  assert.ok(r.warnings.some(w => /JPXDecode/.test(w)) && r.warnings.some(w => /1 頁沒有文字也沒有抽出圖/.test(w)), r.warnings.join());
});

test('整批處理：壞檔與加密只記警告、不留半成品；網頁已經擷取過影格的影片不重做', async () => {
  put('bad.pdf', Buffer.from('not a pdf')); put('lock.pdf', pdf(...tree(3), obj(3, '/Type /Page'), Buffer.from('trailer << /Encrypt 9 0 R >>'))); put('v.mp4', Buffer.from('x'));
  const { info, notes } = await extractMediaUploads(dir, ['bad.pdf', 'lock.pdf', 'v.mp4', 'v-影格-01.jpg', '規格.docx']);
  assert.ok(notes.some(n => /bad\.pdf 沒有抽出頁面圖片（不是 PDF）/.test(n)) && notes.some(n => /lock\.pdf.*密碼保護/.test(n)), notes.join('\n'));
  assert.ok(!existsSync(join(dir, 'bad.pdf.extract')) && !existsSync(join(dir, 'v.mp4.extract')));
  assert.match(info['v.mp4'], /影格/); assert.equal(info['規格.docx'], undefined);
});

const ff = findFfmpeg();
test('影片：擷取影格並列出時間；壞掉的影片只記警告', { skip: ff ? false : '沒有 ffmpeg' }, async () => {
  assert.equal(spawnSync(ff, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=duration=4:size=160x120:rate=10', '-pix_fmt', 'yuv420p', join(dir, '100% 測試.mp4')], { windowsHide: true }).status, 0);
  put('壞.mp4', Buffer.from('x'));
  const { info, notes } = await extractMediaUploads(dir, ['100% 測試.mp4', '壞.mp4']), out = join(dir, '100% 測試.mp4.extract');
  assert.equal(readdirSync(out).filter(f => /^frame\d+\.jpg$/.test(f)).length, 4, notes.join('\n'));
  assert.match(readFileSync(join(out, 'text.md'), 'utf8'), /4\.0 秒[\s\S]*每 1 秒一張，共 4 張[\s\S]*`frame04\.jpg`：約 3\.0 秒/);
  assert.match(info['100% 測試.mp4'], /已擷取影格/); assert.equal(info['壞.mp4'], '影片，沒有擷取影格');
});

test('PDF：異常與惡意的檔案不會卡住，後面的更新蓋掉前面的', () => {
  const t0 = Date.now(), jpg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]), dct = img('/Filter /DCTDecode /ColorSpace /DeviceRGB /BitsPerComponent 8');
  // 物件流宣告十億個物件、一長串數字、互相參照的頁面與表單
  const evil = put('evil.pdf', pdf(...tree(5, 2, 5), obj(4, '/Type /ObjStm /N 1000000000 /First 4', Buffer.from('77 0 << >>')), Buffer.from('1'.repeat(2e6) + '\n'),
    page(5, '/XObject << /F 6 0 R /I 7 0 R >>'), obj(6, '/Type /XObject /Subtype /Form /Resources << /XObject << /F 6 0 R >> >>', Buffer.from('q')), obj(7, dct, jpg)));
  assert.deepEqual(extractPdf(evil, join(dir, 'evil.pdf.extract'), 'evil.pdf').images, ['page01.jpg']);
  // 解壓後超過圖片應有的大小：當成壞圖略過，不配置大量記憶體
  const bomb = put('bomb.pdf', pdf(...tree(5), page(5, '/XObject << /I 7 0 R >>'), obj(7, img('/Filter /FlateDecode /ColorSpace /DeviceGray /BitsPerComponent 8'), deflateSync(Buffer.alloc(5e7)))));
  assert.deepEqual(extractPdf(bomb, join(dir, 'bomb.pdf.extract'), 'bomb.pdf').images, []);
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
  // 增量更新：檔案後面的物件流換掉第 5 號頁面（改用 8 號圖）；頁面旋轉寫進說明
  const stm = '5 0 << /Type /Page /Rotate 90 /Resources << /XObject << /I 8 0 R >> >> >>', jpg2 = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xd9]);
  const upd = put('upd.pdf', pdf(...tree(5), page(5, '/XObject << /I 7 0 R >>'), obj(7, dct, jpg), obj(8, dct, jpg2), obj(9, '/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode', deflateSync(Buffer.from(stm)))));
  extractPdf(upd, join(dir, 'upd.pdf.extract'), 'upd.pdf');
  assert.deepEqual(readFileSync(join(dir, 'upd.pdf.extract', 'page01.jpg')), jpg2);
  assert.match(readFileSync(join(dir, 'upd.pdf.extract', 'text.md'), 'utf8'), /順時針轉 90°/);
  // 內容流解不開：當成有文字，請代理讀原檔
  const odd = put('odd.pdf', pdf(...tree(5), page(5, '', '/Contents 6 0 R'), obj(6, '/Filter /LZWDecode', Buffer.from('x'))));
  assert.match(extractPdf(odd, join(dir, 'odd.pdf.extract'), 'odd.pdf').summary, /1 頁有文字，要讀原檔/);
});

test('審查參考圖：第一層的圖優先，其他來源平均分配、等距取樣', () => {
  const docs = join(dir, 'refs'), many = (d, n, name) => { mkdirSync(d, { recursive: true }); for (let i = 1; i <= n; i++) writeFileSync(join(d, name(String(i).padStart(2, '0'))), 'x'); };
  many(docs, 2, n => `照片${n}.png`); many(docs, 30, n => `影片-影格-${n}.jpg`); many(join(docs, 'a.pdf.extract'), 8, n => `page${n}.png`); many(join(docs, 'b.docx.extract'), 2, n => `image${n}.png`);
  const r = refImages({ docs }).map(f => f.slice(docs.length + 1).replace(/\\/g, '/')), count = p => r.filter(f => f.startsWith(p)).length;
  assert.equal(r.length, 12); assert.deepEqual(r.slice(0, 2), ['照片01.png', '照片02.png']);
  assert.deepEqual([count('影片-'), count('a.pdf'), count('b.docx')], [4, 4, 2]);
  assert.deepEqual(r.filter(f => f.startsWith('a.pdf')), ['a.pdf.extract/page01.png', 'a.pdf.extract/page03.png', 'a.pdf.extract/page05.png', 'a.pdf.extract/page07.png']);
  assert.deepEqual(refImages({ docs: join(dir, '沒有') }), []);
});
