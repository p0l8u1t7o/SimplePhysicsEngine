// 審圖清單與量測表：判定規則、填好再讀回來、公式存在；不需要 build123d。
import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewBook, inspectionBook, rigMounts, iso2768m } from '../forms.mjs';
import { judge, readInspection, drift, report } from '../inspect.mjs';
import { readZip, xlsxSheets } from '../../../studio/lib/office.mjs';
import { zip } from '../../../studio/lib/xlsx-write.mjs';

const parts = [{ no: 'T-P01', name: 'plate', qty: 6, size: [100, 50, 10], material: 'A6061-T6', finish: '', use: { S1: 6 }, labels: ['S1-plate'], review: ['斜面'], section: false,
  measure: [{ item: '前視水平 外形', value: 100, unit: 'mm', need: false }, { item: 'H1 X（前視）', value: 20, unit: 'mm', need: true }, { item: 'H1 孔徑', value: 6.6, unit: 'mm', need: false }] }];
const book = () => inspectionBook({ title: '測試', version: 'v', data: 'abc', parts, mounts: [{ of: 'S1', item: '高度', value: 200, unit: 'mm', how: '' }], assemblies: ['S1'] });
// 模擬有人填表：把指定工作表的空格換成值
const fill = (buf, sheet, cells) => { const z = readZip(buf); return zip(z.names.map(n => { let t = z.text(n); if (n === `xl/worksheets/sheet${sheet}.xml`) for (const [ref, v] of Object.entries(cells)) { const re = new RegExp(`<c r="${ref}"[^>]*/>`); assert.match(t, re, ref); t = t.replace(re, typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`); } return [n, t]; })); };

test('判定：沒定公差不會是 OK，邊界算過，件數不足要講', () => {
  const j = o => judge({ design: 20, lower: -.1, upper: .1, values: [20.1], ...o });
  assert.equal(j(), 'OK'); assert.equal(j({ values: [19.89] }), 'NG'); assert.equal(j({ upper: null }), '未定公差'); assert.equal(j({ pieces: 4 }), '件數不足'); assert.equal(j({ values: [] }), '未量'); assert.equal(j({ values: [], need: false }), '不用量'); assert.equal(j({ design: null }), '不是數字');
  assert.equal(judge({ design: 3.3, lower: -.05, upper: .05, values: [3.3505] }), 'NG', '0.0505 進位成 0.051，和 Excel 一致'); assert.equal(judge({ design: 1000, lower: -.05, upper: .05, values: [1000.0504] }), 'OK');
});
test('空白的量測表：預先勾的是孔位，其他不用量', () => {
  const r = readInspection(book()); assert.equal(r.version, 'abc'); assert.deepEqual(r.size.map(x => x.result), ['不用量', '未量', '不用量']); assert.equal(r.size[1].pieces, 4); assert.equal(r.mount[0].result, '未量'); assert.equal(r.checks.length, 3); assert.deepEqual(r.bad, []);
  const s = readZip(book()).text('xl/worksheets/sheet2.xml'); assert.match(s, /COUNTA\(J5:M5\)&gt;COUNT\(J5:M5\)/); assert.match(s, /&lt;4,&quot;件數不足&quot;/);
});
test('填好再讀回來：超差、文字、上下偏差顛倒都列得出來', () => {
  let b = fill(book(), 2, { F6: -.1, G6: .1, J6: 20.2, K6: 20.05, F7: '－0.1', G7: '+0.1', J7: '6.6 mm', J5: '約100', P5: '重量' });
  b = fill(fill(b, 3, { E5: .5, F5: -.5, G5: 200 }), 4, { C4: '否', D4: '墊了 0.5 mm' });
  const r = readInspection(b), t = report(r); assert.equal(r.size[1].result, 'NG'); assert.deepEqual([r.size[2].lower, r.size[2].values, r.size[2].result], [-.1, [6.6], '件數不足']);
  assert.equal(r.bad.length, 2); assert.match(r.bad.join(), /不是數字：約100/); assert.match(r.bad.join(), /下偏差比上偏差大/); assert.match(t, /H1 X（前視）：設計 20，允許 -0\.1～0\.1，量到 20\.2（\+0\.2）/); assert.match(t, /墊了 0\.5 mm/);
});
test('要量：填什麼都算要量，留空或「否」才是不用量；設計值被改成文字、欄名空白都要講', () => {
  const r = readInspection(fill(book(), 2, { I5: 'V', I7: '否' })); assert.deepEqual(r.size.map(x => x.result), ['未量', '未量', '不用量']);
  const z = readZip(book()), b = zip(z.names.map(n => [n, n === 'xl/worksheets/sheet2.xml' ? z.text(n).replace(/<c r="E6"[^>]*>.*?<\/c>/, '<c r="E6" t="inlineStr"><is><t>約20</t></is></c>').replace(/(<row r="6".*?)(<\/row>)/s, '$1<c r="R6"><v>9</v></c>$2') : z.text(n)]));
  const q = readInspection(fill(b, 2, { F6: -.1, G6: .1, J6: 99 })); assert.equal(q.size[1].result, '不是數字'); assert.match(q.bad.join(), /設計值」不是數字：約20/); assert.match(q.bad.join(), /第 18 欄有值，但欄名是空白/);
});
test('同一類尺寸都往同一邊偏才列', () => {
  const s = (item, ...d) => ({ item, design: 10, values: d.map(v => 10 + v) });
  assert.deepEqual(drift([s('H1 孔徑', .05, .06, .05, .04), s('H2 孔徑', .04, .05, .05, .05), s('H1 X（前視）', .05, -.05, .04, -.04), s('H1 長孔寬', .1, .1, .1, .1, -1)]).map(d => [d.kind, d.n, d.median, d.unit]), [['孔 孔徑', 8, .05, 'mm']]);
  assert.deepEqual(drift([s('A1 斜面角度', ...Array(8).fill(.5), -9)]).map(d => [d.kind, d.unit]), []); assert.deepEqual(drift([s('A1 斜面角度', ...Array(8).fill(.5))]).map(d => [d.kind, d.unit]), [['斜面角度', '°']]);
});
test('審圖清單：每件一列，要特別看的有寫；公差欄留空', () => {
  const sh = xlsxSheets(readZip(reviewBook({ title: '測試', version: 'v', parts, issues: [{ part: 'T-P01', message: '壁太薄' }], confirm: ['量台面'] })));
  assert.deepEqual(sh.map(s => s.name), ['共通決定', '逐件審圖', '發包前確認']); const row = sh[1].rows.find(r => r.cells[0] === 'T-P01').cells; assert.match(row[7], /壁太薄[\s\S]*斜面/); assert.equal(row[8], undefined); assert.ok(sh[2].rows.some(r => r.cells[1] === '量台面'));
  const c = xlsxSheets(readZip(reviewBook({ title: '測試', version: 'v', parts, issues: [{ part: 'S1-plate ↔ S1-cam', message: '重疊 1 × 2 × 3 mm' }, { part: 'S9-cam ↔ S9-lens', message: '重疊 4 × 5 × 6 mm' }] })));
  assert.match(c[1].rows.find(r => r.cells[0] === 'T-P01').cells[7], /S1-plate ↔ S1-cam：重疊 1/, '互撞要寫在那一件'); assert.ok(c[2].rows.some(r => /S9-cam ↔ S9-lens：重疊 4/.test(r.cells[1])), '對不到加工件的也要列');
});
test('相機組的裝機量測：高度、左右、前後、傾角由設計資料算', () => {
  const c = Math.cos(20 * Math.PI / 180), s = Math.sin(20 * Math.PI / 180);
  const m = rigMounts({ table: 820, assemblies: [{ template: 'camera-rig', id: 'A', base: 'B', rig: { focus: [50, 20, 1120], camera: { o: [50, 20, 1020], ey: [0, s, -c] } } }, { template: 'parts', id: 'X' }] }, [{ label: 'B-base-plate', bbox: [[10, 5, 820], [90, 60, 835]] }], { A: { final: 3, finalWith: 'B-base-plate ↔ <frame<' }, C: { final: 9, finalWith: 'C-post ↔ A-slide' } });
  assert.deepEqual(m.map(x => x.value), [200, 40, 15, 20, 100, 3]); assert.match(m[5].how, /機架/);
});
test('ISO 2768-m 參考值', () => { assert.deepEqual([3, 6, 6.6, 30, 100, 319, 900, .3].map(iso2768m), [.1, .1, .2, .2, .3, .5, .8, null]); });
test('間隙取最小的：後面才排的組更近也算', () => {
  const m = rigMounts({ assemblies: [{ template: 'camera-rig', id: 'A', rig: { focus: [0, 0, 100], camera: { o: [0, 0, 0], ey: [0, 0, -1] } } }] }, [], { A: { final: 27, finalWith: 'A-base-plate ↔ <frame<' }, C: { final: 26, finalWith: 'C-post ↔ A-slide' } });
  assert.equal(m.at(-1).value, 26); assert.match(m.at(-1).how, /C-post/);
});
