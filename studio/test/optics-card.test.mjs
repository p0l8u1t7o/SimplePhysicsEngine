// 光學需求卡、方案檢查與後續修改（開發書 W22）。
//   node --test studio/test/optics-card.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FIELDS, MAX_ASK, applyAnswer, cardText, checkCard, checkChange, claimErrors, finishCard, missingOf, nextQuestions, readNumbers, resultDiff, sceneFrom } from '../lib/optics-card.mjs';
import { checkSetups, lockSpecs, specConflicts } from '../lib/aoi.mjs';
import { validateQuestion } from '../lib/questions.mjs';
import { openPartsDb } from '../lib/partsdb.mjs';
import { REQUESTS, INVENTED } from './fixtures/optics-requests.mjs';

const values = (t, kind) => readNumbers(t).filter(x => x.kind === kind).map(x => +x.value.toFixed(6));

test('讀數字：單位換算、相乘的尺寸、中文數字、條、每分鐘幾件', () => {
  assert.deepEqual(values('40×30 mm', 'length'), [40, 30]); assert.deepEqual(values('10 公分 × 8 公分', 'length'), [100, 80]);
  assert.deepEqual(values('50µm、50 μm、5 條、1.2 公尺', 'length'), [0.05, 0.05, 0.05, 1200]);
  assert.deepEqual(values('兩秒、半分鐘、十二秒、150ms', 'time'), [2, 30, 12, 0.15]);
  assert.ok(values('每分鐘 30 件', 'time').includes(2)); assert.ok(values('產能 1,200 UPH，每小時 1,200 件', 'time').includes(3));
  assert.deepEqual(values('200 mm/s，12 m/min', 'speed'), [200, 200]);
  assert.deepEqual(readNumbers('一次看一個'), [], '沒有單位的中文數字不算');
  // 件數不是沒寫單位的 30：不然「節拍 30 s」「缺陷 30 mm」都會被當成原文有寫
  for (const t of ['每分鐘 30 件', '30 件/分', '30pcs/min', '30 件／分鐘', '每分鐘 30 個', '30 ppm']) assert.deepEqual(readNumbers(t), [{ kind: 'time', value: 2 }], t);
  assert.deepEqual(readNumbers('1200 件/小時'), [{ kind: 'time', value: 3 }]); assert.deepEqual(readNumbers('一盤 24 顆'), []);
});

for (const [i, r] of REQUESTS.entries()) test(`需求 ${i + 1}：${r.text}`, () => {
  const { card, errors } = checkCard(r.card, r.text);
  assert.deepEqual(errors, []);
  for (const [k, v] of Object.entries(r.card)) assert.deepEqual([card[k].value, card[k].source], [v.value, 'user'], k);
  // 必要的缺項全部會問，一次最多 3 題
  assert.deepEqual(missingOf(card), r.ask);
  const asked = []; let round = 0;
  while (missingOf(card).length) {
    const qs = nextQuestions(card, { tag: `r${++round}` }); assert.ok(qs.length <= MAX_ASK && round <= 2);
    for (const q of qs) { assert.deepEqual(validateQuestion(q).errors, []); asked.push(q.id.split('-')[2]); assert.ok(applyAnswer(card, q, { choices: [q.options.length - 1] })); }
  }
  assert.deepEqual(asked, r.ask);
  finishCard(card);
  for (const [k, c] of Object.entries(card)) assert.equal(c.source, r.card[k] ? 'user' : '假設', `${k} 沒說過的都標假設`);
  // 亂編的代理：引句是原文但數字不在裡面、引句不是原文、自己標假設 → 一個都不會留下來
  for (const quote of [r.text, '使用者有說過']) {
    const bad = checkCard(Object.fromEntries(Object.entries(INVENTED).map(([k, value]) => [k, { value, source: 'user', quote }])), r.text);
    const same = quote === r.text ? Object.keys(INVENTED).filter(k => JSON.stringify(r.card[k]?.value) === JSON.stringify(INVENTED[k])) : [];      // 剛好猜對、原文也有的不算亂編
    assert.equal(bad.errors.length, Object.keys(INVENTED).length - same.length, bad.errors.join('\n')); assert.ok(Object.entries(bad.card).every(([k, c]) => c.value === null || same.includes(k)));
  }
  const self = checkCard(Object.fromEntries(Object.entries(INVENTED).map(([k, value]) => [k, { value, source: '假設' }])), r.text);
  assert.ok(Object.values(self.card).every(c => c.value === null), '預設值只能由平台給');
});

test('回答：選項、多選、自己輸入（看不懂就再問）', () => {
  const { card } = checkCard({}, ''), qs = Object.fromEntries([...nextQuestions(card, { tag: 'a' }), ...nextQuestions(Object.fromEntries(['target', 'wd'].map(k => [k, { value: null }]).concat(['defectKinds', 'defect', 'material'].map(k => [k, { value: 1 }]))), { tag: 'b' })].map(q => [q.id.split('-')[2], q]));
  assert.ok(applyAnswer(card, qs.defectKinds, { choices: [0, 1] })); assert.deepEqual(card.defectKinds.value, ['刮傷', '髒污']); assert.equal(card.defectKinds.source, 'user');
  assert.equal(applyAnswer(card, qs.defect, { choices: [], text: '越小越好' }), false); assert.equal(card.defect.value, null);
  assert.ok(applyAnswer(card, qs.defect, { choices: [], text: '80 µm' })); assert.equal(card.defect.value, 0.08);
  assert.ok(applyAnswer(card, qs.material, { choices: [], text: '拋光過的不鏽鋼' })); assert.equal(card.material.value, '鏡面金屬');
  assert.ok(applyAnswer(card, qs.target, { choices: [], text: '8x6 公分' })); assert.deepEqual(card.target.value, [80, 60]);
  assert.ok(applyAnswer(card, qs.wd, { choices: [3] })); assert.deepEqual([card.wd.value, card.wd.source], [200, '假設']);
  assert.ok(cardText(finishCard(card)).includes('工作距離：200 mm（假設）'));
  assert.match(nextQuestions({ defect: { value: null }, ...Object.fromEntries(['defectKinds', 'material', 'target', 'wd'].map(k => [k, { value: 1 }])) }, { retry: ['defect'] })[0].question, /看不懂/);
});

test('方案檢查：需求不能被代理改掉、元件規格以元件庫為準、說明不能寫結果數字、指定的工作距離不能改', t => {
  const dir = mkdtempSync(join(tmpdir(), 'optics-card-')), db = openPartsDb(join(dir, 'p.db')); t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const cats = []; (function walk(ns) { for (const n of ns) { cats.push(n); walk(n.children || []); } })(db.categories.tree().nodes);
  const add = (name, cat, attrs) => db.createPart({ name, category_id: cats.find(c => c.name === cat).id, attrs });
  const cam = add('5MP 相機', '相機與讀碼', { 像素尺寸: '3.45', 水平像素: '2448', 垂直像素: '2048', 幀率: '23', 介面: 'GigE' });
  const card = finishCard(checkCard({ ...REQUESTS[0].card, target: { value: [20, 16], source: 'user', quote: '20×16 mm' }, wd: { value: 110, source: 'user', quote: '工作距離 110 mm' } }, [REQUESTS[0].text, '20×16 mm 工作距離 110 mm']).card);
  const setup = (over = {}) => ({ camera: { part: cam.code, pixel: 1 }, lens: { type: '遠心', magnification: 0.35, fNumber: 8, wd: 110 }, light: { type: '同軸', size: 40, distance: 50 }, scene: { wd: 500, defect: 5, target: { w: 1, h: 1 }, defectKinds: [], cocPx: 99 }, ...over });
  const f = join(dir, 's.json'), run = (setups, compare = '甲較簡單') => { writeFileSync(f, JSON.stringify({ setups, compare })); return checkSetups(db, f, card); };
  const ok = run([{ name: '甲：5MP＋0.35× 遠心', rationale: '同軸光看鏡面', setup: setup() }, { name: '乙', rationale: '同軸光', setup: setup({ light: { type: '平面', size: 80, distance: 70 } }) }]);
  assert.deepEqual(ok.errors, []); const s = ok.setups[0].setup;
  assert.deepEqual([s.scene.defect, s.scene.target.w, s.scene.wd, s.scene.defectKinds, s.scene.cocPx, s.scene.material], [0.05, 20, 110, ['刮傷', '髒污'], undefined, '鏡面金屬']);
  assert.equal(s.camera.pixel, undefined); assert.match(ok.dropped[0], /像素|pixel/); assert.equal(lockSpecs(db, { camera: { pixel: 1 } }).setup.camera.pixel, 1, '沒引用元件的規格照寫');
  // 後續修改：和元件規格不同的退回，不默默拿掉；沒改到的（使用者自己覆寫的）不管
  const over = { camera: { part: cam.code, pixel: 1 }, light: { type: '環形', size: 60 } }; assert.match(specConflicts(db, over, ['camera.pixel', 'light.size']).join(), /pixel 是 3\.45.*換一個/); assert.deepEqual(specConflicts(db, over, ['light.size', 'scene.wd']), []);
  const claim = run([{ name: '甲', rationale: '對比可達 85%，解析度約 10 µm/px', setup: setup() }, { name: '乙', rationale: '', setup: setup() }], '甲的視野有 24 mm');
  assert.ok(claim.errors.length >= 3, claim.errors.join('\n'));
  assert.deepEqual(claimErrors('5MP 相機配 0.35× 遠心鏡頭，2/3 吋，F8，藍光 465 nm'), []);
  for (const t of ['高解析度 12MP 相機', '加大視野：改用 0.35× 遠心', '對比甲案 5MP', '景深不夠時改 F8', '視野用 50 mm 鏡頭', '對比 2 個方案', '解析度改用 500 萬像素', '視野改用 0.35 倍的鏡頭']) assert.deepEqual(claimErrors(t), [], t);
  for (const t of ['視野 24×20 mm', '解析度用 12MP 可到 10 μm', '對比 0.8', '景深約 5 mm', '檢出率 99.5%', '每像素 10 µm', '對比提高 3 倍', '解析度提高 2 倍', '對比是原方案的 2.5 倍']) assert.ok(claimErrors(t).length, t);
  assert.equal(sceneFrom({ ...card, wd: { value: 200, source: '假設' } }, { wd: 110 }).wd, 110, '工作距離是假設時可以依鏡頭調整');
});

test('後續修改：只能改白名單、換元件不留舊規格、列出前後差異、需求不能從這裡改', () => {
  const data = { camera: { part: 'P-00001' }, lens: { part: 'P-00002', focal: 25, fNumber: 8 }, light: { type: '環形', size: 60, distance: 90 }, scene: { wd: 300, defect: 0.1 } };
  const c = checkChange({ summary: '加偏光片擋掉反光', changes: [{ path: 'light.polarized', value: true, why: '反光少一點' }, { path: 'light.distance', value: 30, why: '改成低角度' }, { path: 'lens.part', value: 'P-00009' }] }, data);
  assert.deepEqual(c.errors, []); assert.deepEqual(c.lines.slice(0, 2), ['偏光片：（沒設） → 有（反光少一點）', '光源距離：90 → 30（改成低角度）']);
  assert.equal(c.data.light.polarized, true); assert.deepEqual(c.data.lens, { part: 'P-00009', fNumber: 8 }); assert.equal(data.light.polarized, undefined, '原方案不動');
  for (const bad of [[{ path: 'scene.defect', value: 1 }], [{ path: 'light.type', value: '雷射' }], [{ path: 'light.distance', value: 'x' }], [], [{ path: 'light.distance', value: 90 }], [{ path: '__proto__.x', value: 1 }]]) assert.ok(checkChange({ changes: bad }, data).errors.length, JSON.stringify(bad));
  assert.ok(checkChange({ summary: '對比提高到 80%', changes: [{ path: 'light.distance', value: 30 }] }, data).errors.length);
  // 換元件和其他欄位一起改：先寫哪一個結果都一樣
  const both = [{ path: 'light.distance', value: 77 }, { path: 'light.part', value: 'P-00009' }, { path: 'lens.fNumber', value: 11 }, { path: 'lens.part', value: 'P-00008' }], a1 = checkChange({ summary: '換', changes: both }, data).data, a2 = checkChange({ summary: '換', changes: [...both].reverse() }, data).data;
  assert.deepEqual(a1, a2); assert.equal(a1.light.part, 'P-00009'); assert.equal(a1.light.distance, 77); assert.equal(a1.lens.fNumber, 11);
  // 不指定元件：沿用元件庫補過的規格再改
  const free = checkChange({ summary: '改穹頂', changes: [{ path: 'light.type', value: '穹頂' }, { path: 'light.part', value: null }] }, { ...data, light: { part: 'P-00007', distance: 40 } }, { ...data, light: { part: 'P-00007', distance: 40, type: '環形', size: 120 } });
  assert.deepEqual([free.errors, free.data.light], [[], { distance: 40, type: '穹頂', size: 120 }]);
  assert.match(checkChange({ no: '缺陷大小是需求' }, data).no, /需求/); assert.ok(checkChange(null, data).errors.length);
  assert.deepEqual(resultDiff([{ key: 'a', label: '均勻度', value: 50, unit: '%' }, { key: 'b', label: '景深', value: 1 }], [{ key: 'a', label: '均勻度', value: 80, unit: '%' }, { key: 'b', label: '景深', value: 1 }]), ['均勻度：50 → 80 %']);
  assert.ok(Object.values(FIELDS).every(f => f.essential || f.def !== undefined));
});
