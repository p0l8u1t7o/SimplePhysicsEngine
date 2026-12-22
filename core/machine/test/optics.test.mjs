// 光學方案 → 設計資料（core/machine/optics.js，平台升級 W23）：node --import ./core/tools/register.mjs --test core/machine/test/optics.test.mjs
import '../../verify/dom-stub.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { validateMachine } from '../schema.js';
import { buildMachine } from '../compile.js';
import { bomOf } from '../electrical.js';
import { sceneInventory } from '../../verify/bom.mjs';
import { placeOptics, opticsDiff, opticsParts, missingFor } from '../optics.js';

const base = () => ({ format: 1, id: 'demo', rev: 1, items: [{ id: 'CV', type: 'model', ref: 'conveyor', name: '輸送帶', part: 'P-00001', pos: [400, 0, 200], params: { length: 1000 } }], optics: [], steps: [] });
const plan = (light, o = {}) => ({ name: '甲', wd: 110, setup: { camera: { pixel: 3.45, hPx: 2448, vPx: 2048 }, lens: { type: '遠心', magnification: .35 }, light: { distance: 40, ...light }, scene: { target: { w: 16, h: 12 }, defect: .05, material: '鏡面金屬' }, ...o },
  parts: { camera: { code: 'P-00011', name: '相機' }, lens: { code: 'P-00012', name: '鏡頭' }, light: { code: 'P-00013', name: '光源' } } });
const build = m => { const scene = new THREE.Scene(), b = buildMachine(m, { scene }); scene.updateMatrixWorld(true); return b.items; };
const at = (it, port) => { const p = it.ports.get(port), q = p.on.getWorldQuaternion(new THREE.Quaternion()); return { pos: new THREE.Vector3(...p.pos).applyMatrix4(p.on.matrixWorld), dir: new THREE.Vector3(...p.dir).applyQuaternion(q) }; };
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}：${a}，應該是 ${b}`);

test('每種光源：貼在介面埠上與寫座標的位置相同；相機在檢測面上方 wd、朝下；光源的距離與方向照方案', () => {
  const T = [400, build(base()).get('CV').inst.params.height, 200];
  for (const type of ['環形', '條形', '線光', '穹頂', '同軸', '背光', '平面']) {
    const a = placeOptics(base(), { ...plan({ type, size: 100 }), at: { port: 'CV.pick' } }), b = placeOptics(base(), { ...plan({ type, size: 100 }), at: { pos: T } });
    for (const r of [a, b]) { const v = validateMachine(r.machine); assert.ok(v.ok, `${type} ${JSON.stringify(v.errors)}`); }
    const A = build(a.machine), B = build(b.machine);
    for (const id of ['CAM1', 'LGT1']) { near(A.get(id).root.getWorldPosition(new THREE.Vector3()).distanceTo(B.get(id).root.getWorldPosition(new THREE.Vector3())), 0, .05, `${type} ${id} 兩種寫法的位置差`); near(Math.abs(A.get(id).root.getWorldQuaternion(new THREE.Quaternion()).dot(B.get(id).root.getWorldQuaternion(new THREE.Quaternion()))), 1, 1e-6, `${type} ${id} 角度`); }
    const c = at(A.get('CAM1'), 'lens'); near(c.pos.y - T[1], 110, 1e-6, '工作距離'); near(c.pos.x, 400, 1e-6, '相機 X'); near(c.dir.y, -1, 1e-6, '朝下');
    if (type === '同軸') continue;                                             // 同軸光從鏡筒側面進，不在工件上方
    const l = at(A.get('LGT1'), 'light'), to = new THREE.Vector3(...T).sub(l.pos); near(Math.abs(l.pos.y - T[1]), 40, .01, `${type} 距離`); near(l.dir.angleTo(to) * 180 / Math.PI, 0, .1, `${type} 朝向工件`);
  }
});
test('遠心鏡頭：相機子畫面的視野和光學計算相同', () => {
  const { machine } = placeOptics(base(), { ...plan({ type: '環形' }), at: { port: 'CV.pick' } }), cam = build(machine).get('CAM1').inst, [w, h] = cam.fieldOfView(110); near(w, 24.13, .02, '視野寬'); near(h, 20.19, .02, '視野高');
});
test('成本表：相機、鏡頭、光源各一列；數量大於 1 時多的列在 parts；沒有模型的點光記在相機項目', () => {
  const p = plan({ type: '環形' }, { quantity: { camera: 2, lens: 2, light: 3 } }), r = placeOptics(base(), { ...p, at: { port: 'CV.pick' } }), q = Object.fromEntries(bomOf(r.machine).rows.map(x => [x.key, x.qty]));
  assert.deepEqual([q['P-00011'], q['P-00012'], q['P-00013']], [2, 2, 3]); assert.deepEqual(opticsParts(r.machine, r.machine.optics[0]), { camera: 'P-00011', lens: 'P-00012', light: 'P-00013' }); assert.deepEqual(opticsDiff(r.machine, p).diffs, []);
  const s = placeOptics(base(), { ...plan({ type: '點光' }), at: { port: 'CV.pick' } }); assert.equal(s.machine.items.length, 2); assert.equal(s.machine.optics[0].light, 'P-00013'); assert.ok(validateMachine(s.machine).ok); assert.match(s.notes.join(), /沒有 3D 模型/);
  const bad = structuredClone(s.machine); bad.items[1].parts = []; assert.match(validateMachine(bad).errors.map(e => e.message).join(), /相機項目的 parts/);
});
test('場景清單：裝在輸送帶上的相機與光源各算一項，不會當成輸送帶的零件', () => {
  const { machine } = placeOptics(base(), { ...plan({ type: '環形' }), at: { port: 'CV.pick' } }), scene = new THREE.Scene(); buildMachine(machine, { scene });
  assert.deepEqual(sceneInventory(scene).map(x => [x.model, x.partRef]).sort(), [['camera', 'P-00011'], ['conveyor', 'P-00001'], ['ring-light', 'P-00013']]);
});
test('換方案：項目代號與檢測位置不變、型號換掉、列出不再使用的編號；自己加在相機上的線材留著', () => {
  const a = placeOptics(base(), { ...plan({ type: '環形' }), at: { port: 'CV.pick' } }).machine; a.items[1].offset[0] = 30; a.items[1].parts.push({ part: 'P-00077', name: '相機線' });
  const p = plan({ type: '條形', size: 80 }); p.name = '乙'; p.wd = 200; p.parts.camera = { code: 'P-00021', name: '新相機' }; p.parts.light = { code: 'P-00023', name: '條形光' };
  assert.equal(opticsDiff(a, p).diffs.length, 3); const r = placeOptics(a, { ...p, at: { group: 'OPT1' } });
  assert.deepEqual([r.group, r.camera, r.light, r.replaced], ['OPT1', 'CAM1', 'LGT1', ['P-00011', 'P-00013']]); assert.deepEqual(r.machine.items[1].offset, [30, 200, 0]); assert.equal(r.machine.items[2].offset[0], 30);
  assert.deepEqual(r.machine.items[1].parts.map(x => x.part), ['P-00077', 'P-00012']); assert.equal(r.machine.items.length, 3); assert.deepEqual(opticsDiff(r.machine, p).diffs, []); build(r.machine);
  // 另外再放一組：代號往後編
  assert.equal(placeOptics(r.machine, { ...p, at: { pos: [0, 800, 0] } }).group, 'OPT2');
});
test('相機已經裝到支架上：只換型號，位置不動；光源種類不同就要重新選位置', () => {
  const a = placeOptics(base(), { ...plan({ type: '環形' }), at: { port: 'CV.pick' } }).machine; a.items.push({ id: 'BR', type: 'model', ref: 'linear-axis', pos: [0, 900, 0] });
  Object.assign(a.items[1], { attach: { to: 'BR.carriage', port: 'mount' }, offset: [0, 0, 5] }); const p = plan({ type: '環形' }); p.wd = 150; p.parts.camera = { code: 'P-00021', name: '新相機' };
  const r = placeOptics(a, { ...p, at: { group: 'OPT1' } }); assert.deepEqual(r.machine.items[1].attach, { to: 'BR.carriage', port: 'mount' }); assert.equal(r.machine.items[1].part, 'P-00021'); assert.match(r.notes.join(), /110 改成 150/);
  assert.throws(() => placeOptics(a, { ...plan({ type: '穹頂' }), at: { group: 'OPT1' } }), /重新選位置/);
});
test('編號都對、但焦距或光源位置被改過：比對得出來，不會說一致', () => {
  const p = plan({ type: '環形' }), m = placeOptics(base(), { ...p, at: { port: 'CV.pick' } }).machine; assert.deepEqual(opticsDiff(m, p).diffs, []);
  const cam = structuredClone(m); cam.items[1].params.focal += 10; assert.match(opticsDiff(cam, p).diffs.join(), /相機的尺寸和方案不同（focal/);
  const moved = structuredClone(m); moved.items[2].offset[1] += 25; assert.deepEqual(opticsDiff(moved, p).diffs, ['光源的位置或方向和方案不同']);
  const both = structuredClone(m); both.items[1].offset[0] += 50; both.items[2].offset[0] += 50; assert.deepEqual(opticsDiff(both, p).diffs, [], '整組一起移動不算不同');
  const turned = structuredClone(m); turned.items[2].rot = [0, 0, 0]; assert.deepEqual(opticsDiff(turned, p).diffs, [], '轉回原方向'); turned.items[2].rot = [0, 90, 0]; assert.equal(opticsDiff(turned, p).diffs.length, 1);
  // 同一個光源元件的類型事後改過：有模型 ↔ 沒有模型都要說，不能當掉
  const dot = plan({ type: '點光' }), d = placeOptics(base(), { ...dot, at: { port: 'CV.pick' } }).machine; assert.deepEqual(opticsDiff(d, dot).diffs, []);
  assert.match(opticsDiff(d, p).diffs.join(), /光源種類：方案是 ring-light，設計資料是 沒有/); assert.match(opticsDiff(m, dot).diffs.join(), /光源種類：方案是 沒有/);
});
test('缺元件編號、檢測範圍、缺陷時說明缺什麼，不寫半套', () => {
  const p = plan({ type: '環形' }); delete p.parts.light; p.setup.scene = {}; assert.equal(missingFor(p).length, 3); assert.throws(() => placeOptics(base(), { ...p, at: { port: 'CV.pick' } }), /光源沒有引用.*檢測範圍.*最小缺陷/); assert.throws(() => placeOptics(base(), plan({})), /請選放在哪裡/);
});
