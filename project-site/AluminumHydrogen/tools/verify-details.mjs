// 細節補強回歸：比對可見狀態、材質與粒子矩陣；不以 core 的矩陣檢查代替材質檢查。
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createProject } from '../web/js/project.js';
import { verifyField } from './verify-field.mjs';

const scene = new THREE.Scene(), project = createProject({ scene });
const times = [0, 7, 20, 32, 62, 70, 75, 75.00001, 88, 112, 128, 132, 135, 148, 156, 162, 166, 170, 175, 180, 186, 190, 200, project.total];
function snapshot(t) {
  project.apply(t); scene.updateMatrixWorld(true);
  const values = [];
  scene.traverse(o => {
    if (!o.isMesh) return;
    let visible = true;
    for (let p = o; p; p = p.parent) visible &&= p.visible;
    if (!visible) { values.push([o.name, false]); return; }
    const mats = [o.material].flat().map(m => [m.color?.getHex(), m.opacity, m.roughness, m.metalness, m.emissive?.getHex(), m.emissiveIntensity]);
    values.push([o.name, true, o.matrixWorld.toArray(), mats,
      o.isInstancedMesh ? [o.count, Array.from(o.instanceMatrix.array.slice(0, o.count * 16))] : null]);
  });
  return values;
}
const expected = times.map(snapshot);
for (const i of [...times.keys()].reverse()) assert.deepEqual(snapshot(times[i]), expected[i], `倒序可見狀態 t=${times[i]}`);
for (let i = 0; i < times.length; i++) {
  project.apply(project.total); assert.deepEqual(snapshot(times[i]), expected[i], `跳播可見狀態 t=${times[i]}`);
}
// 原排程的製程值逐 0.05 s 雜湊；可傳入補強前記錄作嚴格比對。
const hash = createHash('sha256');
for (let i = 0; i <= Math.ceil(project.total * 20); i++) hash.update(JSON.stringify(project.apply(Math.min(project.total, i / 20))));
const processHash = hash.digest('hex'), baseline = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : null;
if (baseline) {
  assert.equal(processHash, baseline.processHash, '製程狀態與補強前一致');
  assert.equal(project.total, baseline.total, '總時間不變');
  assert.deepEqual(project.stationStart, baseline.stationStart, '八站起點不變');
  assert.deepEqual(JSON.parse(JSON.stringify(project.timeline.events)), baseline.events, '排程事件不變');
}
const shells = [];
scene.traverse(o => { if (/^[AB] vessel shell$/.test(o.name)) shells.push(o); });
assert.equal(shells.length, 2, '兩座槽體外殼必須實際加入場景');
let pipeRings = 0;
for (const { run } of Object.values(project.plant.lines)) {
  const geometry = run.mesh.geometry, radial = geometry.parameters.radialSegments;
  const vertices = geometry.attributes.position, center = new THREE.Vector3(), point = new THREE.Vector3();
  let ring = 0;
  const checkRing = expected => {
    center.set(0, 0, 0);
    for (let j = 0; j < radial; j++) center.add(point.fromBufferAttribute(vertices, ring * (radial + 1) + j));
    center.multiplyScalar(1 / radial);
    assert.ok(center.distanceTo(expected) < .001, `${run.mesh.name} 管環 ${ring} 偏離原中心線`);
    ring++; pipeRings++;
  };
  for (const curve of run.path.curves) {
    const count = curve.isLineCurve3 ? 1 : 8;
    for (let i = 0; i < count; i++) checkRing(curve.getPoint(i / count));
  }
  checkRing(run.path.getPoint(1));
  assert.equal(ring, geometry.parameters.tubularSegments + 1, '管環數量完整');
}
scene.traverse(o => {
  if (!o.isMesh) return;
  assert.ok(o.geometry.attributes.position.array.every(Number.isFinite), `${o.name} 不可有無效頂點`);
  if (o.geometry.type === 'TubeGeometry' && o.name.endsWith(' line')) {
    assert.ok(o.geometry.parameters.path.curves?.length > 0, `${o.name} 必須保留逐段碰撞路徑`);
  }
});
const field = verifyField(project, scene);
const report = { ok: true, visualSamples: times.length, processSamples: Math.ceil(project.total * 20) + 1, field,
  processHash, baselineCompared: !!baseline, shells: shells.length, pipeRings, total: project.total,
  scope: 'Node 可見矩陣、材質、粒子與製程回歸；不代表瀏覽器畫面、FPS 或實機驗收' };
writeFileSync(new URL('../review/detail-checks.json', import.meta.url), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
