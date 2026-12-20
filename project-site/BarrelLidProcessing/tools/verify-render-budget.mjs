// 展示批次的選取、狀態與標記回歸；不以此取代瀏覽器 FPS 與截圖驗收。
import '../../../core/verify/dom-stub.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createProject } from '../web/js/project.js';
import { batchElectrical, compactTube } from '../web/js/electrical-batch.js';
import { fingerprint } from '../../../core/verify/fingerprint.mjs';
import { compareFingerprints } from '../../../core/verify/fingerprint-compare.mjs';
import { setElectricalMode } from '../../../core/electrical/electrical-cabinet.js';
document.body.classList = { toggle() {} }; // core 的 Node DOM stub 沒有 body.classList。

const scene = new THREE.Scene(), project = await createProject({ scene, headless: true });
const before = fingerprint(project, scene);
project.apply(28); scene.updateMatrixWorld(true);
const originals = new Map(), devices = [], bodies = [], wires = [], covers = [];
scene.traverse(o => {
  originals.set(o, { parent: o.parent, geometry: o.geometry, data: { ...o.userData }, material: o.material });
  if (o.userData.electrical) devices.push([o, new THREE.Box3().setFromObject(o)]);
  if (o.userData.electricalBody) bodies.push(o);
  if (o.userData.electricalWire) wires.push(o);
  if (o.userData.electricalCover) covers.push(o);
});
const triangles = geometry => (geometry.index?.count ?? geometry.attributes.position.count) / 3;
const records = batchElectrical(scene), sources = new Set(records.flatMap(r => r.sources));
assert(records.length > 0);
for (const { batch, sources: meshes } of records) {
  assert.equal(batch.userData.displaySources.length, meshes.length);
  meshes.forEach((source, index) => {
    const entry = batch.userData.displaySources[index];
    assert.equal(entry.uuid, source.uuid);
    let device = source;
    while (device && !device.userData.electrical) device = device.parent;
    if (device) assert(entry.markers.some(m => m.componentId === device.userData.electrical.id));
    if (source.userData.routingHardware) assert(entry.markers.some(m => m.routingHardware === source.userData.routingHardware));
  });
}
for (const [o, saved] of originals) {
  assert.equal(o.parent, saved.parent, '原階層不能被批次搬走');
  assert.equal(o.geometry, saved.geometry, '原始工程幾何須保留');
  assert.deepEqual(o.userData, saved.data, '工程與 BOM 標記須保留');
  assert.equal(o.material, saved.material);
}
for (const [device, bounds] of devices) {
  assert(new THREE.Box3().setFromObject(device).equals(bounds), device.name + ' 選取外框改變');
  const lamp = device.userData.electricalLed;
  if (lamp) { assert(!sources.has(lamp)); assert(lamp.visible); }
}
// 檢視器直接對 electricalBody 做 raycast，visible=false 仍必須命中。
for (const body of bodies) {
  const center = new THREE.Box3().setFromObject(body).getCenter(new THREE.Vector3());
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
  const ray = new THREE.Raycaster(center.clone().addScaledVector(facing, 2000), facing.negate());
  assert(ray.intersectObject(body, false).length > 0, body.name + ' 無法選取');
}
for (const wire of wires) {
  const record = records.find(r => r.sources.includes(wire));
  if (!record) continue;
  assert(record.sources.every(o => o.material === wire.material), '不同連線不能共用高亮材質');
  const previous = wire.material.emissive.getHex();
  wire.material.emissive.setHex(0x123456);
  assert.equal(record.batch.material.emissive.getHex(), 0x123456);
  wire.material.emissive.setHex(previous);
}
for (const mode of ['cutaway', 'xray', 'shell']) {
  setElectricalMode(scene, mode, false);
  project.electrical.setDuctView(mode !== 'shell');
  for (const cover of covers) assert.equal(cover.visible, mode !== 'cutaway');
  for (const { sources: meshes } of records) for (const mesh of meshes) {
    for (let o = mesh; o; o = o.parent) assert(!o.userData.electricalCover && !o.userData.displayMutable);
  }
}
const after = fingerprint(project, scene);
assert.deepEqual(compareFingerprints(before, after, { tol: 0 }), { ok: true, diffs: [] });
assert.deepEqual(before.states, after.states);
// 長直線須能減面；彎頭仍保有原環，不重新離散化中心線。
const straight = new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(), new THREE.Vector3(0, 1000, 0)), 64, 3, 8);
const compact = compactTube(straight);
assert.equal(triangles(compact), 16);
straight.computeBoundingBox(); compact.computeBoundingBox();
assert(straight.boundingBox.equals(compact.boundingBox));
const originalTriangles = [...sources].reduce((n, m) => n + triangles(m.geometry), 0);
const displayTriangles = records.reduce((n, r) => n + triangles(r.batch.geometry), 0);
console.log(JSON.stringify({ ok: true, devices: devices.length, selectableBodies: bodies.length,
  wires: wires.length, originalMeshes: sources.size, batches: records.length,
  originalTriangles, displayTriangles, total: before.total, events: before.events.length,
  fingerprint: 'unchanged; tolerance 0 mm' }));
