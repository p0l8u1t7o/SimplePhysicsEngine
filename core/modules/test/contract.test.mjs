// 機構模組契約（core/modules/contract.js，內部產品化 D1）：用一個只給測試用的示範模組（雙滑塊交錯）驗證
// 契約檢查、規格系列與設計變更、動作時間、modules 檢查、成本表盤點以模組為單位、模組內部放行只在同一實例裡生效。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { tagModule, validateModule, seriesCheck, moduleBom, action, moduleDefaults, MATURITY } from '../contract.js';
import { checkModule, paramSets } from '../../verify/modules.mjs';
import { verifyScene } from '../../verify/scene.mjs';
import { sceneInventory } from '../../verify/bom.mjs';
import { signalTower } from '../../models/indicators.js';

const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
const box = (parent, size, pos, name, color) => { const m = new THREE.Mesh(new THREE.BoxGeometry(...size), color ? new THREE.MeshStandardMaterial({ color }) : mat); m.position.set(...pos); m.name = name; parent.add(m); return m; };

const twinSlider = {
  meta: {
    id: 'test-twin-slider', name: '雙滑塊（測試用）', category: '測試', maturity: 'M1', source: ['測試'],
    params: { stroke: { value: 200, min: 100, max: 400, label: '行程', unit: 'mm' }, width: { value: 300, min: 200, max: 600 } },
    series: [{ name: 'S200', params: { stroke: { min: 100, max: 300 }, width: [300, 400] } }],
    states: { u: { value: 0, min: 0, max: 1 } },
    verify: { allow: [{ why: '兩個滑塊示意交錯（測試用）', test: (a, b) => [a.name, b.name].sort().join() === 'slider-a,slider-b' }] },
  },
  create(p = {}) {
    const P = { ...moduleDefaults(twinSlider.meta), ...p }, root = new THREE.Group(); root.name = 'twin slider';
    tagModule(root, twinSlider.meta, P);
    box(root, [P.width, 20, 100], [0, 10, 0], 'base');
    const ga = new THREE.Group(), gb = new THREE.Group(); root.add(ga, gb);
    box(ga, [40, 40, 40], [0, 60, 0], 'slider-a', 0xff0000); box(gb, [30, 30, 30], [0, 60, 3], 'slider-b', 0x00ff00);
    const set = s => { const x = ((s.u ?? 0) - .5) * P.stroke; ga.position.x = x; gb.position.x = -x; };
    set({ u: 0 });
    return {
      root, set,
      ports: [{ id: 'mount', kind: 'mount', pos: [0, 0, 0], dir: [0, -1, 0] }, { id: 'pick', kind: 'pick', pos: [-P.stroke / 2, 80, 0] }],
      actions: { move: action(P.stroke, 500, { a: 5000, note: '單趟' }) },
      bom: moduleBom(twinSlider.meta, P, [{ kind: 'buy', code: 'P-00001', name: '線性模組', qty: 2 }, { kind: 'make', name: '底板', qty: 1 }]),
      electrical: { axes: [{ id: 'A', kind: 'servo' }, { id: 'B', kind: 'servo' }], di: [{ id: 'HOME-A', note: '原點' }], do: [], cylinders: [], safety: [] },
    };
  },
};

test('契約：示範模組通過，常見錯誤會被列出', () => {
  assert.deepEqual(validateModule(twinSlider, twinSlider.create()), []);
  const bad = { meta: { ...twinSlider.meta, id: 'Bad_ID', maturity: 'M9', series: [] }, create: twinSlider.create };
  const e = validateModule(bad, null, { modelIds: [] });
  assert.ok(e.some(x => x.includes('meta.id')) && e.some(x => x.includes('maturity')));
  assert.ok(validateModule(twinSlider, null, { modelIds: ['test-twin-slider'] }).some(x => x.includes('重複')));
  const inst = twinSlider.create(); inst.ports.push({ id: 'pick', kind: 'door', pos: [0, 0] }); inst.bom.push({ kind: 'buy', code: 'X1', name: '螺絲', qty: 0 });
  const e2 = validateModule(twinSlider, inst);
  for (const k of ['重複', 'kind', 'pos', '元件編號', 'qty']) assert.ok(e2.some(x => x.includes(k)), k);
  assert.equal(Object.keys(MATURITY).join(), 'M0,M1,M2,M3');
});

test('規格系列：系列內不標記；超出時標「需設計變更」並補設計工時', () => {
  assert.equal(seriesCheck(twinSlider.meta, { stroke: 250, width: 400 }).inSeries, true);
  const out = seriesCheck(twinSlider.meta, { stroke: 400, width: 300 });
  assert.equal(out.inSeries, false); assert.deepEqual(out.outside, ['stroke']);
  const inst = twinSlider.create({ stroke: 400 });
  assert.match(inst.root.userData.designChange, /S200：stroke/);
  assert.equal(inst.bom.at(-1).kind, 'labor'); assert.equal(inst.bom.at(-1).qty, 5);
  assert.equal(twinSlider.create().root.userData.designChange, undefined);
  assert.equal(seriesCheck({ ...twinSlider.meta, maturity: 'M0' }, { stroke: 999 }).inSeries, null);
  assert.deepEqual(paramSets(twinSlider.meta).map(s => [s.label, s.params.stroke, s.params.width]), [['預設', 200, 300], ['S200#1', 100, 300], ['S200#2', 300, 400]]);
});

test('動作時間：S 曲線與梯形，同一組參數結果相同', () => {
  assert.equal(action(200, 500).T, 1.875 * 200 / 500);
  const t = action(1000, 500, { a: 2500, profile: 'trap', dwell: .1 });
  assert.ok(Math.abs(t.T - (1000 / 500 + 500 / 2500 + .1)) < 1e-12);
  assert.equal(t.ease(0), 0); assert.ok(Math.abs(t.ease(1) - 1) < 1e-12);
  assert.throws(() => action(100, 500, { profile: 'trap' }));
});

test('modules 檢查：示範模組三組參數都通過（模組內部的交錯由 meta.verify.allow 放行）', () => {
  const r = checkModule(twinSlider, { modelIds: [] });
  assert.equal(r.ok, true, JSON.stringify(r, null, 1));
  assert.equal(r.sets.length, 3);
});

test('全場檢查：模組內部放行只限同一個實例；沒有放行規則的模組照常報干涉', () => {
  // 兩台疊在同一處，A 只留 slider-a、B 只留 slider-b：名稱符合放行規則，但不在同一個實例裡，必須報出來
  const scene = new THREE.Scene(), a = twinSlider.create(), b = twinSlider.create();
  for (const [inst, name] of [[a, 'slider-b'], [b, 'slider-a']]) { const m = inst.root.getObjectByName(name); m.parent.remove(m); }
  scene.add(a.root, b.root);
  const project = { total: 1, apply(t) { a.set({ u: t }); b.set({ u: t }); }, verify: { dt: .02 } };
  const r = verifyScene(project, scene, { probes: 20, zfightTimes: 3 });
  assert.ok(r.allowances.some(w => w.includes('機構模組內部')));
  assert.equal(r.dynamic.length, 1, JSON.stringify(r.dynamic));
  assert.deepEqual([r.dynamic[0].a, r.dynamic[0].b].map(s => s.split('/')[1].split(':')[0]).sort(), ['slider-a', 'slider-b']);

  const one = new THREE.Scene(), c = twinSlider.create(); one.add(c.root);
  const ok = verifyScene({ total: 1, apply(t) { c.set({ u: t }); }, verify: { dt: .02 } }, one, { probes: 20, zfightTimes: 3 });
  assert.equal(ok.dynamic.length, 0);

  const plain = new THREE.Scene(), d = twinSlider.create(); delete d.root.userData.coreModule; plain.add(d.root);
  const no = verifyScene({ total: 1, apply(t) { d.set({ u: t }); }, verify: { dt: .02 } }, plain, { probes: 20, zfightTimes: 3 });
  assert.ok(no.dynamic.length > 0, '沒有模組標記就沒有模組放行');
  assert.ok(!no.allowances.some(w => w.includes('機構模組內部')), '場景沒有模組時放行清單不變');
});

test('成本表盤點：模組算一行，模組裡的模型不另外算；模組外的模型照常算', () => {
  const scene = new THREE.Scene(), m = twinSlider.create(); m.root.userData.partRef = 'P-00999';
  m.root.add(signalTower.create().root); scene.add(m.root);
  const outside = signalTower.create(); outside.root.name = 'tower'; scene.add(outside.root);
  const inv = sceneInventory(scene);
  assert.deepEqual(inv.map(x => [x.model, x.kind || 'model', x.partRef]), [['test-twin-slider', 'module', 'P-00999'], ['signal-tower', 'model', null]]);
});
