// 設計資料的格式與修改紀錄：node --test core/machine/test/machine.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findCycle, formatMachine, stateOf, validateMachine } from '../schema.js';
import { applyPatch, diffMachine, PatchError, rebasePatch } from '../patch.js';

const TEXT = readFileSync(new URL('./example.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const load = () => JSON.parse(TEXT);
const at = (m, id) => [...m.items, ...m.optics, ...m.io, ...m.steps].find(x => x.id === id);
const errorsOf = (edit, o) => { const m = load(); edit(m); return validateMachine(m, o).errors.map(e => `${e.where}：${e.message}`); };
const patch = (ops, base = 3) => ({ base, note: '測試', source: 'ui', ops });
const throws = (fn, code, re) => assert.throws(fn, e => e instanceof PatchError && e.code === code && (!re || re.test(e.message)));

test('範例通過檢查，而且就是固定格式', () => {
  assert.deepEqual(validateMachine(load()).errors, []);
  assert.equal(formatMachine(load()), TEXT);
});
test('固定格式和欄位順序無關，參數依名稱排序', () => {
  const m = load(), rev = o => Array.isArray(o) ? o.map(rev) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).reverse().map(([k, v]) => [k, rev(v)])) : o;
  assert.equal(formatMachine(rev(m)), TEXT);
});

const CASES = [
  ['不認得的欄位（例如成本）', m => { m.items[0].cost = 100; }, /BASE：不認得的欄位 cost/],
  ['缺必填欄位', m => { delete m.items[1].ref; }, /R1：缺 ref/],
  ['id 跨清單重複', m => { m.steps[0].id = 'R1'; }, /R1：id 重複/],
  ['pos 與 attach 都填', m => { at(m, 'R1').pos = [0, 0, 0]; }, /R1：pos 與 attach 要剛好填一個/],
  ['pos 與 attach 都沒填', m => { delete at(m, 'BASE').pos; }, /BASE：pos 與 attach/],
  ['座標不是數字', m => { at(m, 'BASE').pos = [0, null, 0]; }, /BASE：pos 要是 \[x, y, z\]/],
  ['依附的項目不存在', m => { at(m, 'R1').attach.to = 'NONE.top'; }, /R1：attach\.to 的項目不存在/],
  ['依附成循環', m => { const b = at(m, 'BASE'); delete b.pos; b.attach = { to: 'R1.flange', port: 'x' }; }, /互相依附成循環：(BASE → R1 → BASE|R1 → BASE → R1)/],
  ['沒有依據的時間', m => { delete at(m, 's20').basis; }, /s20：process 要有 dur 與 basis/],
  ['移動步驟手填時間', m => { at(m, 's30').dur = .4; }, /s30：只有 process 能填 dur/],
  ['目標填兩種', m => { at(m, 's30').to.pos = [0, 0, 0]; }, /s30：to 要剛好填一種目標/],
  ['速度使用率超過 1', m => { at(m, 's30').use = 1.2; }, /s30：use 要大於 0、不超過 1/],
  ['確認訊號用到輸出點', m => { at(m, 's10').confirm = ['DO00']; }, /s10：confirm 要用輸入訊號/],
  ['確認訊號不存在', m => { at(m, 's10').confirm = ['DI09']; }, /s10：confirm 的訊號不存在/],
  ['I/O 方向和編號不符', m => { at(m, 'DI00').dir = 'DO'; }, /DI00：dir DO 和編號不符/],
  ['步驟互等', m => { at(m, 's10').after = ['s20']; }, /步驟互相等待成循環/],
  ['等同一個 actor 後面的步驟', m => { at(m, 's30').after = ['s40']; }, /步驟互相等待成循環/],
  ['相機項目不存在', m => { at(m, 'OPT1').camera = 'CAM9'; }, /OPT1：camera 的項目不存在/],
  ['擴充程式指到站外', m => { m.ext = './js/../../x.js'; }, /machine：ext 要是/],
  ['格式版本不對', m => { m.format = 2; }, /machine：format 要是 1/],
];
for (const [name, edit, re] of CASES) test(`擋下：${name}`, () => { const e = errorsOf(edit); assert.ok(e.some(x => re.test(x)), e.join('\n') || '沒有錯誤'); });
test('壞掉的輸入回報錯誤、不丟例外', () => {
  for (const v of [null, [], 3, {}, { items: 5 }, { ...load(), items: [null, 3, { id: 5 }] }, { ...load(), steps: [{ id: 's', to: 3, after: 'x' }] }]) assert.equal(validateMachine(v).ok, false);
});
test('任何一格換成別的型別都只回報錯誤', () => {
  const src = load(), paths = []; src.items[0].drives = { pos: 'servo' }; src.io[0].drives = undefined;
  Object.assign(src.io.find(o => o.dir === 'DO'), { drives: { of: `${src.items[0].id}.pos`, action: 'extend' } });
  const walk = (o, p) => { for (const k of Object.keys(o)) { paths.push([...p, k]); if (o[k] && typeof o[k] === 'object') walk(o[k], [...p, k]); } }; walk(src, []);
  for (const p of paths) for (const v of [null, 5, 'x', true, [], {}, [null]]) {
    const m = structuredClone(src); let o = m; for (const k of p.slice(0, -1)) o = o[k]; o[p.at(-1)] = v;
    assert.doesNotThrow(() => validateMachine(m), `${p.join('.')} = ${JSON.stringify(v)}`);
  }
});
test('比較兩份：同一個 id 換到別的清單也寫得出修改紀錄', () => {
  const a = load(), b = load(); a.items.push({ id: 'SWAP', type: 'make', ref: 'local:x', pos: [0, 0, 0] }); a.recipes = [{ id: 'keep', name: '留著' }];
  b.recipes = [{ id: 'keep', name: '留著' }, { id: 'SWAP', name: '換清單' }]; b.rev = a.rev + 1;
  assert.deepEqual(applyPatch(a, { base: a.rev, note: '', source: 'ui', ops: diffMachine(a, b) }).machine, b);
  assert.deepEqual(applyPatch(b, { base: b.rev, note: '', source: 'ui', ops: diffMachine(b, a) }).machine, { ...a, rev: b.rev + 1 });
});
test('有模型說明時檢查參數名稱與範圍', () => {
  const metaOf = it => it.ref === 'conveyor' ? { params: { length: { min: 500, max: 1500 } } } : it.ref === 'camera' ? null : undefined, e = errorsOf(() => { }, { metaOf });
  assert.deepEqual(e.map(x => x.split('（')[0]), ['CV1：參數 length ＝ 1600 超出範圍 500～1500', 'CV1：conveyor 沒有參數 width', 'CAM1：找不到 市購元件 camera']);
});
test('一萬個步驟的長鏈不會堆疊溢位', () => assert.equal(findCycle(Array.from({ length: 1e4 }, (_, i) => i), i => i < 9999 ? [i + 1] : []), null));

test('修改：版本加 1、回報改到的 id、不動到輸入', () => {
  const m = load(), r = applyPatch(m, patch([{ op: 'set', id: 'CV1', path: 'params.length', value: 2000, was: 1600 }]));
  assert.equal(r.machine.rev, 4); assert.equal(at(r.machine, 'CV1').params.length, 2000); assert.deepEqual(r.changed, ['CV1']);
  assert.equal(formatMachine(m), TEXT);
});
const undoes = (name, ops) => test(`復原後逐字相同：${name}`, () => {
  const r = applyPatch(load(), patch(ops)); assert.notEqual(formatMachine({ ...r.machine, rev: 3 }), TEXT);
  const back = applyPatch(r.machine, r.inverse); assert.equal(back.machine.rev, 5); assert.equal(formatMachine({ ...back.machine, rev: 3 }), TEXT);
  assert.equal(formatMachine({ ...applyPatch(back.machine, back.inverse).machine, rev: 4 }), formatMachine(r.machine), '重做');
});
undoes('改參數', [{ op: 'set', id: 'CV1', path: 'params.length', value: 900 }]);
undoes('新增欄位（中間的物件也不存在）', [{ op: 'set', id: 'R1', path: 'params.pedestal', value: 200 }]);
undoes('刪掉欄位', [{ op: 'set', id: 'BASE', path: 'name' }]);
undoes('刪掉中間一筆並改別人的引用', [{ op: 'remove', id: 's20' }, { op: 'set', id: 's30', path: 'after', value: ['s10'] }]);
undoes('插到最前面', [{ op: 'add', in: 'steps', at: 0, value: { id: 's5', actor: 'R1', kind: 'ptp', to: { joints: { j1: 0 } } } }]);
undoes('改成依附（原本是 pos）', [{ op: 'connect', id: 'CAM1', to: 'BASE.top', port: 'mount', offset: [0, 300, 0] }]);
undoes('換依附對象並拿掉 offset', [{ op: 'connect', id: 'R1', to: 'CV1.side', port: 'mount' }]);
undoes('同一個欄位改兩次', [{ op: 'set', id: 'BASE', path: 'pos', value: [1, 0, 0] }, { op: 'set', id: 'BASE', path: 'pos', value: [2, 0, 0] }]);
undoes('改標題與刪掉唯一的光學設定', [{ op: 'set', id: '@', path: 'title', value: '新標題' }, { op: 'remove', id: 'OPT1' }]);

test('整筆成功或整筆不套用', () => {
  const m = load(); throws(() => applyPatch(m, patch([{ op: 'set', id: 'CV1', path: 'params.length', value: 900 }, { op: 'remove', id: 'CAM1' }])), 'invalid', /LGT1|OPT1|DO00/);
  assert.equal(formatMachine(m), TEXT);
});
test('版本或舊值不符是衝突', () => {
  throws(() => applyPatch(load(), patch([{ op: 'remove', id: 's40' }], 2)), 'conflict');
  throws(() => applyPatch(load(), patch([{ op: 'set', id: 'CV1', path: 'params.length', value: 1, was: 5 }])), 'conflict');
});
test('不能改 id、不能碰原型鏈、不認得的操作與欄位都擋下', () => {
  for (const op of [{ op: 'set', id: 'R1', path: 'id', value: 'R2' }, { op: 'set', id: 'R1', path: '__proto__.x', value: 1 }, { op: 'set', id: 'R1', path: 'constructor.x', value: 1 },
    { op: 'set', id: '@', path: 'rev', value: 9 }, { op: 'set', id: 'BASE', path: 'pos.0', value: 9 }, { op: 'set', id: 'BASE', path: 'params.none' }, { op: 'toString' }, { op: 'remove', id: 'R1', force: true },
    { op: 'remove', id: 'NONE' }, { op: 'add', in: 'costs', value: { id: 'x' } }, { op: 'add', in: 'items', at: 99, value: { id: 'x' } }, { op: 'connect', id: 's10', to: 'BASE.top', port: 'mount' }]) throws(() => applyPatch(load(), patch([op])), 'invalid');
  assert.equal({}.x, undefined);
});
test('版本落後時：沒碰到同一處可以移上去，碰到就列出衝突', () => {
  const a = patch([{ op: 'set', id: 'CV1', path: 'params.length', value: 900 }]), b = patch([{ op: 'set', id: 'CV1', path: 'params.width', value: 400 }]);
  const m1 = applyPatch(load(), a).machine, moved = rebasePatch(b, [a]).patch, m2 = applyPatch(m1, moved).machine;
  assert.deepEqual(at(m2, 'CV1').params, { length: 900, width: 400 });
  assert.equal(rebasePatch(a, [a]).conflicts.length, 1);
  assert.equal(rebasePatch(b, [patch([{ op: 'remove', id: 'CV1' }])]).conflicts.length, 1);
  assert.equal(rebasePatch(patch([{ op: 'connect', id: 'CAM1', to: 'BASE.top', port: 'm' }]), [patch([{ op: 'set', id: 'CAM1', path: 'pos', value: [0, 0, 0] }])]).conflicts.length, 1);
  assert.throws(() => rebasePatch(b, [{ ...a, base: 7 }]));
});
test('版本落後時，指定位置的新增跟著別人的增刪換算；換算不出來算衝突，不插到錯的地方', () => {
  const m0 = load(), ids = m => m.items.map(i => i.id), spare = id => ({ id, type: 'model', ref: 'conveyor', pos: [0, 0, 9000] });
  const run = ops => { const p = patch(ops), r = applyPatch(m0, p); return { m: r.machine, since: { ...p, inverse: r.inverse } }; };
  const mine = patch([{ op: 'add', in: 'items', at: 3, value: spare('ZZ') }]), before = ids(m0)[3];           // 要放在 before 的前面
  const more = run([{ op: 'add', in: 'items', at: 0, value: spare('AA') }]), r1 = rebasePatch(mine, [more.since]).patch;
  const after = ids(applyPatch(more.m, r1).machine); assert.equal(after[after.indexOf('ZZ') + 1], before);
  const less = run([{ op: 'add', in: 'items', at: 1, value: spare('BB') }]), base = applyPatch(less.m, patch([{ op: 'remove', id: 'BB' }], less.m.rev));
  const mine2 = { ...patch([{ op: 'add', in: 'items', at: 4, value: spare('ZZ') }], less.m.rev) }, want = ids(less.m)[4], r2 = rebasePatch(mine2, [{ base: less.m.rev, ops: [{ op: 'remove', id: 'BB' }], inverse: base.inverse }]).patch;
  const a2 = ids(applyPatch(base.machine, r2).machine); assert.equal(a2[a2.indexOf('ZZ') + 1], want);
  assert.equal(rebasePatch(mine2, [{ base: less.m.rev, ops: [{ op: 'remove', id: 'BB' }] }]).conflicts.length, 1, '不知道別人刪的是第幾個');
  assert.equal(rebasePatch(patch([{ op: 'add', in: 'items', at: 1, value: spare('Y1') }, { op: 'add', in: 'items', at: 2, value: spare('Y2') }]), [more.since]).conflicts.length, 2);
});
test('狀態與驅動方式的寫法順序不影響存檔內容，也不影響沒寫狀態名稱時用哪一個', () => {
  const a = load(), b = load(); a.items[0].state = { open: 1, x: 2 }; b.items[0].state = { x: 2, open: 1 }; assert.equal(formatMachine(a), formatMachine(b));
  assert.equal(stateOf(a.items[0], {}), stateOf(b.items[0], {}));
});

test('隨機 1,000 筆修改，全部復原後逐字相同', () => {
  let s = 20261222; const rnd = n => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor(s / 2 ** 32 * n); }, pick = a => a[rnd(a.length)];
  let m = load(), n = 0, rejected = 0, next = 0; const undo = [], kinds = {};
  const make = () => {
    const it = pick(m.items), st = m.steps?.length ? pick(m.steps) : null, id = `N${next++}`;
    return pick([
      () => ({ op: 'set', id: it.id, path: `params.p${rnd(4)}`, value: rnd(1000) / 8 }),
      () => ({ op: 'set', id: it.id, path: `params.p${rnd(4)}` }),
      () => ({ op: 'set', id: it.id, path: 'pos', value: [rnd(99), rnd(99), rnd(99)] }),
      () => ({ op: 'set', id: it.id, path: pick(['name', 'note', 'rot']), value: pick(['甲', '乙', [0, 90, 0]]) }),
      () => ({ op: 'connect', id: it.id, to: `${pick(m.items).id}.top`, port: 'mount', ...(rnd(2) ? { offset: [rnd(9), 0, 0] } : {}) }),
      () => ({ op: 'add', in: 'items', at: rnd(m.items.length + 1), value: { id, type: 'make', ref: 'local:part', pos: [rnd(99), 0, 0] } }),
      () => ({ op: 'add', in: 'steps', at: rnd((m.steps?.length || 0) + 1), value: { id, actor: it.id, kind: 'ptp', to: { pos: [0, rnd(99), 0] }, ...(st && rnd(2) ? { after: [st.id] } : {}) } }),
      () => ({ op: 'remove', id: pick([it, st || it]).id }),
      () => ({ op: 'set', id: st?.id || it.id, path: 'use', value: rnd(12) / 10 }),
    ])();
  };
  while (n < 1000) {
    const before = formatMachine(m), p = patch(Array.from({ length: 1 + rnd(3) }, make), m.rev);
    try { const r = applyPatch(m, p); undo.push([r.inverse, before]); m = r.machine; n++; p.ops.forEach(o => { kinds[o.op] = (kinds[o.op] || 0) + 1; }); }
    catch (e) { if (!(e instanceof PatchError)) throw e; rejected++; assert.equal(formatMachine(m), before, '被擋下的修改不能留下痕跡'); }
  }
  for (const k of ['add', 'remove', 'set', 'connect']) assert.ok(kinds[k] > 50, `${k} 只試到 ${kinds[k]} 次`);
  assert.ok(rejected > 100);
  while (undo.length) { const [inv, before] = undo.pop(); m = applyPatch(m, inv).machine; assert.equal(formatMachine({ ...m, rev: JSON.parse(before).rev }), before); inv.base = m.rev; if (undo.length) undo[undo.length - 1][0].base = m.rev; }
  assert.equal(formatMachine({ ...m, rev: 3 }), TEXT);
});
