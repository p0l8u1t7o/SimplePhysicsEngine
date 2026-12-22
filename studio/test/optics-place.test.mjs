// 選用的 AOI 方案寫進設計資料（lib/optics-place.mjs，平台升級 W23）：場景、成本表、光學方案的元件編號一致
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO, git } from '../lib/util.mjs';
import { openPartsDb } from '../lib/partsdb.mjs';
import { getMachine, patchMachine, stepMachine } from '../lib/machine.mjs';
import { placeState, placeSetup, opticsFindings, planOf } from '../lib/optics-place.mjs';
import { sceneInventory, collectSolution, checkSolution } from '../lib/solution.mjs';

const core = join(REPO, 'core'), root = mkdtempSync(join(tmpdir(), 'vs3d-place-')), db = openPartsDb(':memory:'); after(() => { db.close?.(); rmSync(root, { recursive: true, force: true }); });
let n = 0;
function station(items = [{ id: 'CV', type: 'model', ref: 'conveyor', name: '輸送帶', pos: [0, 0, 0], params: { length: 1000 }, bom: '輸送帶' }]) {
  const dir = join(root, `st${++n}`); mkdirSync(dir); cpSync(join(core, 'template-machine', 'web'), join(dir, 'web'), { recursive: true }); writeFileSync(join(dir, 'AGENTS.md'), '# 測試\n');
  writeFileSync(join(dir, 'web', 'machine.json'), JSON.stringify({ format: 1, id: 'demo', rev: 1, title: '示範', items, optics: [], steps: [] })); git(dir, ['init', '-q']); git(dir, ['add', '-A']); git(dir, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'base']);
  return { J: { id: `P${n}`, dir, studio: join(dir, '.studio'), plan: join(dir, '.studio', 'plan'), agents: join(dir, 'AGENTS.md') }, P: `P${n}` };
}
const part = (name, attrs) => db.createPart({ name, attrs }).code;
const cam = part('5MP 相機', { 像素尺寸: '3.45', 水平像素: '2448', 垂直像素: '2048', 鏡頭接口: 'C' }), cam2 = part('12MP 相機', { 像素尺寸: '3.45', 水平像素: '4096', 垂直像素: '3000', 鏡頭接口: 'C' }), lens = part('0.35× 遠心鏡頭', { 鏡頭類型: '遠心', 倍率: '0.35', 最小光圈: '8', 鏡頭接口: 'C', 工作距離: '110' });
const ring = part('環形光', { 光源類型: '環形', 發光尺寸: '120', 建議工作距離: '40' }), dome = part('穹頂光', { 光源類型: '穹頂', 發光尺寸: '150', 建議工作距離: '15' });
const setup = (camera, light, o = {}) => ({ camera: { part: camera }, lens: { part: lens }, light: { part: light }, scene: { wd: 110, target: { w: 16, h: 12 }, defect: .05 }, ...o });
const codes = P => db.bom.get(P).lines.map(l => [l.code || l.name, l.qty]).sort();
const partsInScene = async J => { const r = await sceneInventory(core, J.dir); assert.equal(r.error, undefined, r.error); return JSON.stringify(r.list); };

test('選用 → 放進設計資料：場景、成本表、光學方案是同一組編號；預覽不寫檔；可以復原', async () => {
  const { J, P } = station(), s = db.aoi.save(P, { name: '甲', data: setup(cam, ring) }), o = { core, at: { port: 'CV.pick' } };
  const st = await placeState(J, db, P, s.id, { core }); assert.equal(st.error, ''); assert.deepEqual([st.has, st.placed, st.missing], [true, false, []]); assert.ok(st.ports.some(p => p.ref === 'CV.pick')); assert.ok(!st.ports.some(p => p.ref === 'CV.belt'), '會動的埠不能放相機');
  await assert.rejects(placeSetup(J, db, P, s.id, { ...o, base: 1 }), /先選用/); db.aoi.choose(P, s.id);
  const dry = await placeSetup(J, db, P, s.id, { ...o, dry: true }); assert.equal(getMachine(J).rev, 1); assert.ok(dry.changes.length >= 3); assert.match(dry.notes.join(), /支架/);
  const r = await placeSetup(J, db, P, s.id, { ...o, base: 1 }); assert.equal(r.rev, 2); assert.deepEqual(r.findings, []);
  const scene = await partsInScene(J); for (const c of [cam, ring]) assert.ok(scene.includes(c), `場景要有 ${c}`);
  assert.deepEqual(codes(P), [[cam, 1], [lens, 1], [ring, 1]].sort()); assert.equal(getMachine(J).machine.optics[0].lens, lens);
  const sol = await collectSolution({ J, coreDir: core, db, pkey: P, scene: false }); assert.deepEqual(checkSolution(sol.solution).filter(f => f.id.startsWith('optics:')), []);
  stepMachine(J, 'undo', { base: 2 }); assert.equal(getMachine(J).machine.items.length, 1);
  const after_ = await collectSolution({ J, coreDir: core, db, pkey: P, scene: false }); assert.match(checkSolution(after_.solution).map(f => f.message).join(), /還沒放進設計資料/);
});
test('換選另一個方案：同一個位置換型號，成本表拿掉舊的、先存快照；人自己加的行不動', async () => {
  const { J, P } = station(), a = db.aoi.save(P, { name: '甲', data: setup(cam, ring) }), b = db.aoi.save(P, { name: '乙', data: setup(cam2, dome, { quantity: { light: 2 } }) });
  db.aoi.choose(P, a.id); await placeSetup(J, db, P, a.id, { core, at: { port: 'CV.pick' }, base: 1 }); db.bom.addItem(P, { name: '自己加的支架', qty: 1, section: 'AOI 視覺' });
  db.aoi.choose(P, b.id); const st = await placeState(J, db, P, b.id, { core }); assert.match(st.findings.map(f => f.message).join('\n'), new RegExp(`相機：方案是 ${cam2}，設計資料是 ${cam}`));
  const r = await placeSetup(J, db, P, b.id, { core, at: { group: 'OPT1' }, base: 2 }); assert.deepEqual(r.findings, []); assert.ok(r.snapshot);
  assert.deepEqual(codes(P), [[cam2, 1], [dome, 2], [lens, 1], ['自己加的支架', 1]].sort()); const m = getMachine(J).machine; assert.equal(m.items.length, 3); assert.equal(m.items[2].ref, 'dome-light');
  const scene = await partsInScene(J); assert.ok(scene.includes(cam2) && scene.includes(dome) && !scene.includes(cam) && !scene.includes(ring));
});
test('擋下來的情況：位置不存在、版本舊、不符合的方案、沒有設計資料、代理執行中、別的專案', async () => {
  const { J, P } = station(), s = db.aoi.save(P, { name: '甲', data: setup(cam, ring) }), bad = db.aoi.save(P, { name: '太小', data: setup(cam, ring, { scene: { wd: 110, target: { w: 90, h: 60 }, defect: .05 } }) }); db.aoi.choose(P, s.id);
  const go = o => placeSetup(J, db, P, s.id, { core, at: { port: 'CV.pick' }, base: 1, ...o });
  await assert.rejects(go({ at: { port: 'CV.nope' } }), /沒有介面埠/); await assert.rejects(go({ at: {} }), /請選放在哪裡/); await assert.rejects(go({ busy: true }), /代理正在執行/); let asked = 0; await assert.rejects(go({ busy: () => ++asked > 1 }), /代理正在執行/, '試算途中代理開始執行'); assert.equal(getMachine(J).rev, 1); patchMachine(J, { base: 1, ops: [{ op: 'set', id: 'CV', path: 'pos', value: [10, 0, 0] }] }); await assert.rejects(go({}), /第 2 版/);
  db.aoi.choose(P, bad.id); await assert.rejects(placeSetup(J, db, P, bad.id, { core, at: { port: 'CV.pick' }, base: 2 }), /沒有通過光學檢查/); await assert.rejects(placeState(J, db, 'Other', s.id, { core }), /不是這個專案/);
  assert.deepEqual(await placeState({ dir: join(root, 'none'), studio: join(root, 'none') }, db, P, s.id, { core }), { has: false }); assert.equal(getMachine(J).machine.items.length, 1);
});
test('手動改了設計資料或成本表：一致性檢查指出是哪一樣', async () => {
  const { J, P } = station(), s = db.aoi.save(P, { name: '甲', data: setup(cam, ring) }); db.aoi.choose(P, s.id); await placeSetup(J, db, P, s.id, { core, at: { pos: [0, 900, 0] }, base: 1 });
  patchMachine(J, { base: 2, ops: [{ op: 'set', id: 'CAM1', path: 'part', value: cam2 }] }); db.bom.updateItem(db.bom.get(P).lines.find(l => l.code === lens).id, { qty: 3 });
  const f = opticsFindings(getMachine(J).machine, planOf(db, db.aoi.get(s.id)), db.bom.get(P).lines).map(x => x.message).join('\n'); assert.match(f, /相機：方案是/); assert.match(f, new RegExp(`鏡頭 ${lens}：設計資料 ×1，成本表 ×3`)); assert.match(f, new RegExp(`相機 ${cam2}：設計資料 ×1，成本表沒有`)); assert.doesNotMatch(f, /沒有用到/, '剛選用的方案不算舊的');
  const other = opticsFindings(getMachine(J).machine, { ...planOf(db, db.aoi.get(s.id)), parts: { camera: { code: cam2 }, lens: { code: lens }, light: { code: ring } } }, db.bom.get(P).lines).map(x => x.message).join('\n'); assert.match(other, new RegExp(`${cam}）是之前選用的方案加的`));
});
