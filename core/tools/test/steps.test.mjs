// 步驟特寫（core/tools/steps.mjs）：設定檔檢查、事件對時間、標註投影、來源雜湊、找物件；都不開瀏覽器
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as THREE from 'three';
import { closest, groupTitle, imageName, mergeResult, normalizeEvents, projectPoint, resolveTime, stepsSource, textWidth, validateSpec } from '../steps.mjs';
import { blockerOf, findObjects, pickEvents, visibleBox } from '../steps/page.js';

const step = (over = {}) => ({ id: 'a-pull', group: 'A', title: '薄拉板拉出伺服器', event: '拉出', view: 'a', points: ['重點'], marks: [{ object: 'tab', text: '拉扣' }], ...over });
const spec = (steps, over = {}) => ({ title: '步驟流程', query: '', groups: { A: 'A 取料' }, steps, ...over });
const problems = (over, top) => validateSpec(spec([step(over)], top)).problems;
const events = normalizeEvents([
  { time: 0, dur: 2, label: '拉板伸入' }, { time: 2, dur: 4, label: '拉板拉出伺服器' }, { time: 6, dur: 1, label: '升降台下降' },
  { time: 10, dur: 2, label: '拉板伸入' }, { time: 12, dur: 4, label: '拉板拉出伺服器' }], 20);

test('正確的設定檔沒有問題；約定裡的寫法都接受', () => {
  const full = step({ nth: 1, at: .6, span: { from: '拉板伸入', to: '拉出' }, view: undefined, camera: { anchor: 'server 2', pos: [340, 40, -600], look: [340, 10, -243] }, marks: [{ object: 'server latch tab', text: '藍色拉扣' }, { pos: [350, 0, -243], text: '拉扣撥爪' }] });
  const { view, ...camera } = full;
  assert.deepEqual(validateSpec(spec([step(), { ...camera, id: 'b', seconds: false }, { id: 'c', title: '用秒數', t: 3, view: 'iso' }])), { fatal: [], problems: [] });
});

test('整份不能用：不是物件、沒有步驟、query 不是字串', () => {
  for (const s of [null, [], {}, { steps: [] }, spec([step()], { query: 3 })]) assert.equal(validateSpec(s).fatal.length, 1);
});

test('不能拍的步驟標 skip', () => {
  const skips = [{ id: '../x' }, { id: undefined }, { t: 3 }, { event: undefined }, { event: '(' }, { event: undefined, t: -1 }, { nth: 0 }, { nth: 1.5 }, { at: 1.2 }, { view: undefined },
    { camera: { pos: [1, 2, 3], look: [0, 0, 0] } }, { view: undefined, camera: { pos: [1, 2], look: [0, 0, 0] } }, { view: undefined, camera: { pos: [1, 2, 3], look: [1, 2, 3] } }];
  for (const over of skips) assert.ok(problems(over).some(p => p.skip), JSON.stringify(over));
  const twice = validateSpec(spec([step(), step({ id: 'A-PULL' })])).problems;
  assert.deepEqual(twice.map(p => [p.index, p.skip]), [[1, true]], 'Windows 檔名不分大小寫，id 也不分');
});

test('超過字數、數量或寫錯欄位：算錯誤但照拍', () => {
  const notes = [{ title: '一二三四五六七八九十一二三四五' }, { points: ['1', '2', '3', '4'] }, { points: ['字'.repeat(35)] }, { group: 'Z' }, { seconds: 3 }, { span: { from: 'a' } }, { span: { from: '(', to: 'a' } }, { sceonds: false },
    { marks: Array(5).fill({ object: 'x', text: '字' }) }, { marks: [{ object: 'x', text: '一二三四五六七八九十一' }] }, { marks: [{ object: 'x', pos: [0, 0, 0], text: '字' }] }, { marks: [{ text: '字' }] }];
  for (const over of notes) { const p = problems(over); assert.equal(p.length, 1, JSON.stringify(over)); assert.equal(p[0].skip, false); }
  assert.equal(problems({ title: '一二三四五六七八九十一二三四', points: ['字'.repeat(34)] }).length, 0, '剛好在上限');
  assert.equal(validateSpec(spec(Array.from({ length: 17 }, (_, i) => step({ id: 's' + i })))).problems.length, 1);
  assert.equal(textWidth('1U 伺服器'), 4.5);
});

test('組名、分支與頁尾說明：組名要是文字；branches 要是 groups 的代號；note 的編號與合計要對得到步驟', () => {
  const two = over => validateSpec(spec([step(), step({ id: 'b' })], over)).problems.map(p => p.message);
  assert.deepEqual(two({ branches: ['A'], note: '步驟 {n:a-pull}～{n:b}，合計 {sum:a-pull..b} s' }), []);
  for (const groups of [{ A: { title: '取料' } }, { A: '' }, { A: 3 }]) assert.match(two({ groups }).join(), /groups\.A 要是文字/);
  for (const branches of ['A', ['Z'], [1]]) assert.match(two({ branches }).join(), /branches 要是 groups 裡的代號陣列/);
  assert.match(two({ note: '字'.repeat(61) }).join(), /note 太長/); assert.deepEqual(two({ note: '字'.repeat(60) }), []);
  for (const note of ['{n:zzz}', '{sum:b..a-pull}', '{sum:a-pull}', '{t:b}', '{}']) assert.match(two({ note }).join(), /note 的 .* 不對/, note);
  assert.match(two({ note: 3 }).join(), /note 要是文字/);
  assert.equal(groupTitle({ groups: { A: 'A 取料' } }, 'A'), 'A 取料'); assert.equal(groupTitle({ groups: { A: {} } }, 'A'), 'A', '寫錯時不會變成 [object Object]'); assert.equal(groupTitle({}, null), '');
});

test('事件整理：依時間排序、去掉沒名稱的、沒寫長度的算到下一個事件或總長', () => {
  assert.deepEqual(normalizeEvents([{ time: 5, dur: null, label: 'b' }, { time: 1, dur: null, label: 'a' }, { time: 2, dur: 1, label: '' }], 9), [{ time: 1, label: 'a', dur: 4 }, { time: 5, label: 'b', dur: 4 }]);
});

test('拍攝時間：nth、at；步驟長度預設用事件本身', () => {
  assert.deepEqual(resolveTime({ event: '拉出' }, events, 20), { t: 4, seconds: 4, errors: [], warnings: [] });
  assert.equal(resolveTime({ event: '拉出', nth: 2, at: .25 }, events, 20).t, 13);
  assert.equal(resolveTime({ event: '拉出', at: 0 }, events, 20).t, 2); assert.equal(resolveTime({ event: '拉出', at: 1 }, events, 20).t, 6);
  assert.deepEqual(resolveTime({ t: 7.5 }, [], 20), { t: 7.5, seconds: null, errors: [], warnings: [] });
  assert.equal(resolveTime({ event: '瞬間' }, [{ time: 1, dur: 0, label: '瞬間' }], 20).seconds, null);
  assert.equal(resolveTime({ event: '拉出', seconds: false }, events, 20).seconds, null);
});

test('span：from 取拍攝點之前最近的，to 取 from 之後第一個的結束', () => {
  const span = { from: '伸入', to: '拉出' };
  assert.equal(resolveTime({ event: '拉出', nth: 2, span }, events, 20).seconds, 6);
  assert.equal(resolveTime({ event: '下降', span }, events, 20).seconds, 6, '第一輪：0 → 6 s');
  assert.equal(resolveTime({ t: 11, span }, events, 20).seconds, 6, '用秒數拍也能算步驟長度');
  const late = resolveTime({ event: '下降', span: { from: '拉板伸入', to: '拉板伸入' } }, events, 20);
  assert.equal(late.seconds, 2); assert.equal(late.warnings.length, 1, '拍攝點在 span 之後要提醒');
});

test('找不到事件：說明原因並列出最接近的；步驟長度算不出來時照拍', () => {
  const none = resolveTime({ event: '拉板拉出主機' }, events, 20); assert.equal(none.t, null); assert.match(none.errors[0], /找不到事件「拉板拉出主機」；最接近的：「拉板拉出伺服器」/);
  const nth = resolveTime({ event: '拉出', nth: 3 }, events, 20); assert.equal(nth.t, null); assert.match(nth.errors[0], /只有 2 個，沒有第 3 個：2\.00 s「拉板拉出伺服器」12\.00 s/);
  assert.match(resolveTime({ event: '拉出' }, [], 20).errors[0], /讀不到事件/);
  assert.match(resolveTime({ t: 21 }, events, 20).errors[0], /超過動畫總長/);
  for (const [span, why] of [[{ from: '沒有', to: '拉出' }, /span\.from 找不到/], [{ from: '伸入', to: '沒有' }, /span\.to 找不到/], [{ from: '下降', to: '拉出' }, /之後/]]) {
    const r = resolveTime({ event: '拉出', span }, events, 20); assert.equal(r.t, 4); assert.equal(r.seconds, null); assert.match(r.errors[0], why);
  }
  assert.match(resolveTime({ event: '拉出', nth: 2, span: { from: '拉出', to: '下降' } }, events, 20).errors[0], /之前/);
  const wrong = resolveTime({ event: '拉出', span: { from: '(' } }, events, 20); assert.equal(wrong.t, 4); assert.equal(wrong.seconds, null);
});

test('最接近的候選：英文打錯字、中文換字、正規表示式符號都排得出來', () => {
  assert.equal(closest('tool-welder', ['fence', 'tool-rack', 'tool-weld'])[0], 'tool-weld');
  assert.equal(closest('^H\\d 焊接$', ['H1 切平', 'H1 焊接（每孔 2 道）', '天車'])[0], 'H1 焊接（每孔 2 道）');
  assert.deepEqual(closest('xyz', ['甲', '乙', '甲'], 2), ['甲', '乙'], '都不像時照順序列');
});

test('標註投影和 three.js 相同：左上角 0,0；圖外與相機後面分得出來', () => {
  const cam = new THREE.PerspectiveCamera(40, 1.6, 2, 20000); cam.position.set(500, 700, 900); cam.lookAt(100, 50, -30); cam.updateMatrixWorld();
  const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).toArray();
  const mid = projectPoint(m, [100, 50, -30]); assert.ok(Math.abs(mid.x - .5) < 1e-9 && Math.abs(mid.y - .5) < 1e-9 && mid.inside);
  for (const p of [[150, 120, 20], [0, 0, 0], [260, 300, 100]]) { const v = new THREE.Vector3(...p).project(cam), r = projectPoint(m, p); assert.ok(Math.abs(r.x - (v.x + 1) / 2) < 1e-9 && Math.abs(r.y - (1 - v.y) / 2) < 1e-9); }
  assert.ok(projectPoint(m, [100, 200, -30]).y < .5, '往上的點 y 比較小');
  assert.deepEqual(projectPoint(m, [900, 1400, 1900]), { x: null, y: null, behind: true, inside: false });
  assert.equal(projectPoint(m, [100, 50, 5000]).inside, false);
});

test('來源雜湊：程式、設計資料、設定檔改了就變；換行符號與其他檔案不影響', () => {
  const dir = mkdtempSync(join(tmpdir(), 'steps-test-')), copy = dir + '-crlf'; try {
    mkdirSync(join(dir, 'web', 'js', 'v2'), { recursive: true }); writeFileSync(join(dir, 'web', 'js', 'project.js'), 'a\nb');
    assert.equal(stepsSource(dir), null, '沒有設定檔');
    writeFileSync(join(dir, 'deck-steps.json'), '{\n}'); const base = stepsSource(dir); assert.match(base, /^[0-9a-f]{16}$/);
    cpSync(dir, copy, { recursive: true }); writeFileSync(join(copy, 'web', 'js', 'project.js'), 'a\r\nb'); writeFileSync(join(copy, 'deck-steps.json'), '{\r\n}'); writeFileSync(join(copy, 'project.json'), '{}');
    assert.equal(stepsSource(copy), base);
    const seen = new Set([base]), changed = why => { const s = stepsSource(dir); assert.ok(!seen.has(s), why); seen.add(s); };
    writeFileSync(join(dir, 'web', 'js', 'project.js'), 'a\nc'); changed('改程式'); writeFileSync(join(dir, 'web', 'js', 'v2', 'x.js'), ''); changed('子資料夾多一個空檔');
    writeFileSync(join(dir, 'web', 'machine.json'), '{}'); changed('設計資料'); writeFileSync(join(dir, 'deck-steps.json'), '{ }'); changed('設定檔');
    const other = join(copy, 'other.json'); writeFileSync(other, '{\n}'); assert.equal(stepsSource(copy, other), base, '--spec 指定的檔案只看內容');
  } finally { for (const d of [dir, copy]) rmSync(d, { recursive: true, force: true }); }
});

test('只重拍部分步驟：沿用其他步驟；其他步驟過期時 source 留空，之後會整批重拍', () => {
  const s = (id, n, t) => ({ id, n, t, image: imageName(n - 1, id) }), old = { source: 'x', size: [1280, 800], steps: [s('a', 1, 1), s('b', 2, 2)], warnings: ['[a] 舊', '[b] 舊'] };
  const next = { source: 'x', size: [1280, 800], steps: [s('b', 2, 5)], warnings: ['[b] 新'] };
  const r = mergeResult(old, next, ['b']); assert.equal(r.source, 'x'); assert.deepEqual(r.steps.map(q => [q.id, q.t]), [['a', 1], ['b', 5]]); assert.deepEqual(r.warnings, ['[a] 舊', '[b] 新']);
  assert.equal(mergeResult(old, { ...next, source: 'y' }, ['b']).source, ''); assert.equal(mergeResult(old, { ...next, size: [1920, 1200] }, ['b']).source, ''); assert.equal(mergeResult(null, next, ['b']).source, '');
  assert.deepEqual(mergeResult(old, { ...next, steps: [] }, ['b']).steps.map(q => q.id), ['a'], '重拍失敗的步驟不留舊圖');
  assert.equal(imageName(0, 'a-pull'), '01-a-pull.png');
});

test('事件來源：時間軸、步驟序列、只掛在 window.sim 的站、沒有事件的站', () => {
  assert.deepEqual(pickEvents({ project: { timeline: { events: [{ start: 1, dur: 2, action: '取料', motion() { } }] } }, steps: [{ start: 0, dur: 1, action: '別的' }] }), [{ time: 1, dur: 2, label: '取料' }]);
  assert.deepEqual(pickEvents({ project: { sequence: { events: [{ time: 1, dur: 2, label: '取料' }] } } }), [{ time: 1, dur: 2, label: '取料' }]);
  assert.deepEqual(pickEvents({ project: { timeline: { events: [] } }, seq: { events: [{ time: 3, label: '放料' }] } }), [{ time: 3, dur: null, label: '放料' }]);
  assert.deepEqual(pickEvents({ chapters: [{ t: [2, 6], name: '全線概觀' }] }), [{ time: 2, dur: 4, label: '全線概觀' }]);
  assert.deepEqual(pickEvents({}), []);
});

const mat = () => new THREE.MeshStandardMaterial(), cube = (name, x, size = 10, material = mat()) => { const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), material); m.name = name; m.position.x = x; return m; };
test('找物件：完全相符優先、其次正規表示式，只取看得見的（含上層隱藏）', () => {
  const scene = new THREE.Scene(), box = new THREE.Group(); box.name = 'server 2'; box.add(cube('server 2 latch', 0)); const off = new THREE.Group(); off.visible = false; off.add(cube('server 2', 5), cube('spare (1)', 5)); scene.add(off, box);
  assert.deepEqual(findObjects(scene, 'server 2').hits, [box]);
  assert.deepEqual(findObjects(scene, '^server \\d').hits.map(o => o.name), ['server 2', 'server 2 latch']);
  assert.deepEqual(findObjects(scene, 'spare (1)'), { hits: [], hidden: true }); assert.deepEqual(findObjects(scene, 'none ('), { hits: [], hidden: false });
});

test('包圍盒只算看得見的零件；沒有面的物件用原點', () => {
  const g = new THREE.Group(), hidden = cube('b', 100); hidden.visible = false; g.add(cube('a', 20), hidden); g.position.y = 3; g.updateMatrixWorld(true);
  assert.deepEqual(visibleBox(g).getCenter(new THREE.Vector3()).toArray(), [20, 3, 0]);
  const empty = new THREE.Object3D(); empty.position.set(1, 2, 3); empty.updateMatrixWorld(); assert.deepEqual(visibleBox(empty).getCenter(new THREE.Vector3()).toArray(), [1, 2, 3]);
  const many = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), mat(), 2); [0, 10].forEach((x, i) => many.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)));
  assert.equal(visibleBox(many).getCenter(new THREE.Vector3()).x, 5); many.setMatrixAt(1, new THREE.Matrix4().makeTranslation(30, 0, 0)); assert.equal(visibleBox(many).getCenter(new THREE.Vector3()).x, 15, '重複件移動後要重算');
});

test('擋住的零件：自己、透明件、隱藏件不算', () => {
  const scene = new THREE.Scene(), target = cube('target', 0), cam = new THREE.PerspectiveCamera(40, 1.6, 1, 5000); cam.position.set(300, 0, 0); cam.lookAt(0, 0, 0); scene.add(target); cam.updateMatrixWorld();
  const look = () => { scene.updateMatrixWorld(true); return blockerOf(scene, cam, new THREE.Vector3(), target, visibleBox(target)); };
  assert.equal(look(), null);
  const glass = cube('glass', 60, 10, new THREE.MeshStandardMaterial({ transparent: true, opacity: .2 })), off = cube('off', 80); off.visible = false; scene.add(glass, off); assert.equal(look(), null);
  scene.add(cube('behind', -60)); assert.equal(look(), null); scene.add(cube('wall', 150)); assert.equal(look(), 'wall');
  assert.equal(blockerOf(scene, cam, new THREE.Vector3(145, 0, 0)), 'wall', '座標點也會檢查'); assert.equal(blockerOf(scene, cam, new THREE.Vector3(155, 0, 0)), null, '點在零件表面上不算擋住');
});
