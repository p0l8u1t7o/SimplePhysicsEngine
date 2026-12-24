// 線材的截面分配：node --import ./core/tools/register.mjs --test core/electrical/test/cable-tube.test.mjs
import '@core/verify/dom-stub.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cable } from '../cable-routing.js';

const jacketOf = (points, radius = 3) => cable(new THREE.Group(), 't', points, { radius, clips: 0, ends: false }).children.find(o => o.userData.routingHardware === 'jacket');
const triangles = m => m.geometry.index.count / 3;
// 每個截面的中心到路徑的最短距離；路徑上每一點到最近管段的距離（切角會變大）
const centres = m => { const p = m.geometry.attributes.position, out = []; for (let i = 0; i < p.count; i += 9) { const c = new THREE.Vector3(); for (let k = 0; k < 8; k++) c.add(new THREE.Vector3().fromBufferAttribute(p, i + k)); out.push(c.divideScalar(8)); } return out; };
const worstCut = m => { const c = centres(m); return Math.max(...m.geometry.parameters.path.getPoints(24).map(q => Math.min(...c.slice(1).map((b, i) => new THREE.Line3(c[i], b).closestPointToPoint(q, true, new THREE.Vector3()).distanceTo(q))))); };

test('兩點直線只有兩個截面', () => { const m = jacketOf([[0, 0, 0], [500, 0, 0]]); assert.equal(triangles(m), 16); });

test('長線的短圓角不會被切掉，端點不變', () => {
  const pts = [[0, 0, 0], [4000, 0, 0], [4000, 300, 0], [4000, 300, 2500]], m = jacketOf(pts), c = centres(m);
  assert.ok(worstCut(m) < .25, `切角 ${worstCut(m)}`);
  assert.ok(triangles(m) <= 304, String(triangles(m)));
  assert.ok(c[0].distanceTo(new THREE.Vector3(...pts[0])) < 1e-3 && c.at(-1).distanceTo(new THREE.Vector3(...pts.at(-1))) < 1e-3);
});

test('共線的中間點不多花截面；檢查讀到的路徑仍是直線＋圓角', () => {
  const m = jacketOf([[0, 0, 0], [100, 0, 0], [300, 0, 0]]);
  assert.equal(triangles(m), 48);
  assert.ok(m.geometry.parameters.path.curves[0].isLineCurve3); assert.equal(m.geometry.type, 'TubeGeometry');
});
