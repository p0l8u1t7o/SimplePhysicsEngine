// 旋轉台、點雷射位移計、離子風棒：node --import ./core/tools/register.mjs --test core/models/test/rotary-sensor.test.mjs
import '@core/verify/dom-stub.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { rotaryTable } from '../motion.js';
import { displacementSensor } from '../sensors.js';
import { ionizerBar } from '../equipment.js';

const boxOf = o => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); };
const near = (a, b, tol = .01) => assert.ok(Math.abs(a - b) < tol, `${a} ≠ ${b}`);

test('旋轉台：頂面高度、中空淨空、角度單位是度；承板會把安裝原點墊高', () => {
  const t = rotaryTable.create({ r: 200, height: 160, bore: 60, motor: false });
  near(boxOf(t.root).max.y, 160); near(boxOf(t.root).min.y, 0); assert.equal(t.topY, 160);
  t.root.traverse(m => { if (!m.isMesh) return; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) assert.ok(Math.hypot(p.getX(i), p.getZ(i)) > 59.9, m.name); });
  t.set({ angle: 90 }); near(t.spin.rotation.y, Math.PI / 2); t.set(-45); near(t.spin.rotation.y, -Math.PI / 4);
  const q = rotaryTable.create({ plate: [540, 440, 16], height: 140 }); assert.equal(q.topY, 156); near(q.table.getWorldPosition(new THREE.Vector3()).y, 156);
  assert.throws(() => rotaryTable.create({ r: 50, bore: 45 }), /中空孔/);
});

test('稜線的法線是銳利的（不會被平均成圓角）', () => {
  const t = rotaryTable.create({ bore: 60, motor: false }), n = t.root.getObjectByName('rotary table disk').geometry.attributes.normal;
  for (let i = 0; i < n.count; i++) { const y = Math.abs(n.getY(i)); assert.ok(y < 1e-3 || y > .999, String(y)); }
});

test('位移計：斜裝時量測點跟著轉，光束只在 on 時顯示', () => {
  const s = displacementSensor.create({ tilt: 90, h: 30, d: 20 }), p = s.target(50);
  near(p.z, 80.6); near(p.y, 6 - 4); assert.equal(s.beam.visible, false); s.set({ on: 1 }); assert.equal(s.beam.visible, true); s.set(false); assert.equal(s.beam.visible, false);
});

test('離子風棒：噴針數與吊架頂', () => {
  const b = ionizerBar.create({ length: 720, tilt: 13, hang: 80 }); let n = 0; b.root.traverse(o => { if (o.name === 'ionizer emitter') n++; });
  assert.equal(n, 15); near(boxOf(b.root).max.y, 80);
});
