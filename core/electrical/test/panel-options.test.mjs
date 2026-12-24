// 電盤選項（1.54.0）：node --import ./core/tools/register.mjs --test core/electrical/test/panel-options.test.mjs
import '@core/verify/dom-stub.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cabinetShell, controlPanel } from '../electrical-cabinet.js';
import { component, controllerLeads, electricalDevice, robotController } from '../electrical-components.js';

const schedule = [{ y: 0, items: [component({ id: 'QF1', kind: 'breaker', title: '斷路器', size: [36, 75, 65], role: 'power', category: 'ac' }), component({ id: 'SW1', kind: 'switch', title: '交換器', size: [40, 80, 70], role: 'network', source: 'QF1' })] }];
const panelOf = (extra = {}) => controlPanel(new THREE.Group(), 'P', { center: [0, 200, 0], width: 700, height: 600, backZ: -40, schedule, ...extra });
const named = (g, re) => { const out = []; g.traverse(o => { if (re.test(o.name)) out.push(o); }); return out; };

test('端子台：預設 12 個不變；可改數量與節距，整排置中；放不下要報錯', () => {
  const d = panelOf(); assert.equal(d.ports.length, 12); assert.equal(d.ports[0][0], -5.5 * 25);
  const p = panelOf({ terminalCount: 13 });
  assert.equal(p.ports.length, 13); assert.equal(p.ports[6][0], 0); assert.equal(p.ports[1][0] - p.ports[0][0], 25);
  assert.equal(named(p.group, /^terminal \d+$/).length, 13);
  assert.equal(panelOf({ terminalCount: 40 }).ports.length, 40, '數量多時節距自動縮小');
  assert.throws(() => panelOf({ terminalCount: 30, terminalPitch: 25 }), /放不進/);
});

test('櫃內連線的起點落在實際的端子上', () => {
  const p = panelOf({ terminalCount: 5 }), w = named(p.group, /^NET \/ X1/)[0].userData.electricalWire.points[0];
  assert.ok(p.ports.some(q => Math.abs(q[0] - w[0]) < 1e-9));
});

test('雙門：左右對開，把手靠中間、鉸鏈在外側；不指定時照寬度', () => {
  const doors = extra => cabinetShell(new THREE.Group(), 'C', { center: [0, 0, 0], size: [600, 1700, 500], ...extra }).group.children.filter(o => /removable door/.test(o.name));
  assert.equal(doors({}).length, 1);
  const [l, r] = doors({ doors: 2 }), x = (g, n) => g.children.filter(o => o.name === n).map(o => o.position.x);
  assert.ok(x(l, 'door latch')[0] < 0 && x(l, 'door latch')[0] > -60 && x(r, 'door latch')[0] > 0 && x(r, 'door latch')[0] < 60);
  assert.ok(x(l, 'door hinge').every(v => v < -250) && x(r, 'door hinge').every(v => v > 250));
});

test('控制器側線：指定 sideClearance 時整段在機身外，起點可用櫃內元件', () => {
  const root = new THREE.Group(), p = panelOf(), rc = robotController(root, { at: [-110, -400, -30], floor: -460 });
  controllerLeads(root, rc, p, { sideClearance: 4, terminal: ['QF1', 'SW1'], servicePlane: 10 });
  const wires = named(root, /^RC service/); assert.deepEqual(wires.map(w => w.userData.electricalWire.from), ['QF1', 'SW1']);
  const body = new THREE.Box3().setFromObject(rc.children.find(o => o.userData.electricalBody));
  for (const w of wires) { const pts = w.userData.electricalWire.points;
    for (let i = 1; i < pts.length; i++) for (let k = 0; k <= 50; k++) assert.ok(!body.containsPoint(new THREE.Vector3().lerpVectors(new THREE.Vector3(...pts[i - 1]), new THREE.Vector3(...pts[i]), k / 50)), w.name); }
  assert.throws(() => controllerLeads(root, rc, p, { terminal: ['XX', 0] }), /沒有元件/);
});

test('ABB 外形：控制器與 I/O 模組可點選，尺寸照型錄；寫錯名稱要報錯', () => {
  const root = new THREE.Group(), c = robotController(root, { at: [0, 200, 0], model: 'omnicore-c30' });
  assert.deepEqual(c.userData.electrical.size, [449, 170, 443]); assert.equal(named(c, / \/ body$/).length, 1);
  const io = electricalDevice(root, component({ id: 'CTM1', kind: 'io', look: 'dsqc-io', title: 'DSQC', size: [70, 110, 110], role: 'io' }), [0, 0, 0]);
  const b = new THREE.Box3().setFromObject(io.children[0]); assert.equal(b.min.z, 0); assert.equal(b.max.z, 110);
  assert.throws(() => electricalDevice(root, { id: 'X', title: '', look: 'nope', size: [1, 1, 1] }, [0, 0, 0]), /沒有/);
  assert.throws(() => robotController(root, { at: [0, 0, 0], model: 'nope' }), /不認得/);
});
