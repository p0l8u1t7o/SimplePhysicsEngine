// 第二段修正回歸：node --import ../../core/tools/register.mjs --test tools/segment2-detail.test.mjs
import '@core/verify/dom-stub.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { cable } from '@core/electrical/cable-routing.js';
import { batchScene } from '@core/ui/draw-batch.js';
import { setElectricalMode } from '@core/electrical/electrical-cabinet.js';
import { automaticCamera, refineElectricalDetails, preserveDeformingMeshes, panelVisibility } from '../web/js/electrical-detail.js';
import { createProject } from '../web/js/project.js';
import { cameraFrame } from '../web/js/vision.js';

test('自動相機的取像優先、並行 B 站與 NG 手臂動作', () => {
  const b = { station: 1, action: 'B1 置中' }, c = { station: 2, action: 'C 推入 3' };
  const hook = { station: 2, action: 'C 拉鉤勾住 L10 中軌' };
  assert.equal(automaticCamera([hook, { station: 1, action: 'B1 影像複判' }]), 'CAM1');
  assert.equal(automaticCamera([b, hook]), 'CAM2');
  assert.equal(automaticCamera([b, c]), 'CAM1');
  assert.equal(automaticCamera([c]), 'CAM2');
  assert.equal(automaticCamera([{ station: 4, action: 'NG 手臂移回 L11' }]), 'CAM2');
  assert.equal(automaticCamera([{ station: 0, action: 'A 升降' }, c]), 'CAM2');
  assert.equal(automaticCamera([]), 'CAM1');
});

test('固定短線沿原圓角取樣，保留檢查資料、半徑與端點', () => {
  for (const points of [[[0,0,0],[1000,0,0]], [[0,0,0],[800,0,0],[800,12,0],[800,12,300]]]) {
    const scene = new THREE.Scene(), g = cable(scene, 'test cable', points, { radius: 3, clips: 0 });
    const mesh = g.getObjectByName('test cable / jacket'), previous = mesh.geometry.parameters.path;
    const metadata = structuredClone(g.userData.cable);
    refineElectricalDetails(scene);
    assert.deepEqual(g.userData.cable, metadata);
    assert.equal(mesh.geometry.parameters.radius, 3);
    assert.ok(mesh.geometry.index.count < 64 * 8 * 6);
    const path = mesh.geometry.parameters.path;
    let k = 0;
    for (const { curve, steps } of path.parts) {
      assert.ok(previous.curves.includes(curve));
      for (let j = 0; j <= steps; j++) assert.ok(path.getPointAt((k + j) / path.steps).distanceTo(curve.getPoint(j / steps)) < 1e-7);
      k += steps;
    }
    assert.ok(path.getPointAt(0).distanceTo(new THREE.Vector3(...points[0])) < 1e-7);
    assert.ok(path.getPointAt(1).distanceTo(new THREE.Vector3(...points.at(-1))) < 1e-7);
    assert.equal(mesh.castShadow, false);
  }
});

test('合併繪製保留動態頂點、可見性與換材質；繪製後還原圖層', () => {
  const scene = new THREE.Scene(), material = new THREE.MeshStandardMaterial(), meshes = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(10,10,10), material); m.position.x = i * 30;
    scene.add(m); meshes.push(m);
  }
  meshes[3].userData.deforming = true;
  preserveDeformingMeshes(scene);
  const batch = batchScene(scene);
  assert.equal(batch.count, 3);
  batch.draw(() => {
    assert.equal(meshes[3].layers.mask, 1);
    scene.updateMatrixWorld(true); scene.onBeforeRender();
    assert.equal(meshes[0].layers.mask, 0);
    meshes[0].visible = false; scene.onBeforeRender();
    assert.equal(batch.root.children[0].getVisibleAt(0), false);
  });
  assert.ok(meshes.every(m => m.layers.mask === 1));
  meshes[1].material = material.clone();
  batch.draw(() => assert.equal(meshes[1].layers.mask, 1));
});

test('實際時間軸的 CAM2 即時預覽、取像 ROI 與貼板固定點', async () => {
  const scene = new THREE.Scene(), p = await createProject({ scene, headless: true, physics: false });
  for (const t of [219.65,303.12,386.58]) {
    p.apply(t);
    assert.equal(p.electrical.frame.cameraId, 'CAM2', `t=${t}`);
    const f = cameraFrame(p, 'auto', t);
    assert.equal(f.marks.state, '即時預覽'); assert.equal(f.marks.marks.length, 0);
  }
  p.apply(28.3); assert.equal(p.electrical.frame.cameraId, 'CAM1');
  assert.equal(cameraFrame(p, 'auto', 28.3).marks.marks.length, 4);
  for (const t of [68.7,74.95]) {
    p.apply(t); assert.equal(p.electrical.frame.cameraId, 'CAM2');
    assert.equal(cameraFrame(p, 'auto', t).marks.marks.length, 1);
  }
  p.apply(0); scene.updateMatrixWorld(true);
  const clamps = [];
  p.electrical.root.traverse(m => { if (/^JB1A .*cable clamp$/.test(m.name) && !m.name.includes('upper')) clamps.push(m); });
  assert.ok(clamps.length >= 9);
  for (const m of clamps) {
    const foot = m.localToWorld(new THREE.Vector3(...m.userData.support.a));
    assert.ok(Math.abs(foot.z + 497) < 1e-7, m.name);
  }
  const routes = ['現場端子 → JB1A', 'JB1A → FD2'].map(name => {
    const mesh = scene.getObjectByName(`${name} / jacket`), curve = mesh.geometry.parameters.path;
    return Array.from({ length: 4097 }, (_, i) => mesh.localToWorld(curve.getPointAt(i / 4096)));
  }).flat();
  const allClamps = [];
  p.electrical.root.traverse(m => { if (/^JB1A .*cable clamp$/.test(m.name)) allClamps.push(m); });
  for (const m of allClamps) {
    const tip = m.localToWorld(new THREE.Vector3(...m.userData.support.b));
    assert.ok(routes.some(v => v.distanceTo(tip) <= 3 + m.userData.support.radius), `線夾未接觸線材：${m.name} ${tip.toArray()}`);
  }
  assert.equal(p.electrical.panel.group.visible, true, '檢查場景不能隱藏背板');
  const updatePanel = panelVisibility(p.electrical.panel.group, p.electrical.shell.group);
  document.body.classList ??= { toggle() {} }; // core 的無頭 DOM stub 沒有 classList。
  for (const [mode, expected] of [['shell',false],['cutaway',true],['xray',true],['shell',false]]) {
    setElectricalMode(scene, mode, false); updatePanel();
    assert.equal(p.electrical.panel.group.visible, expected, mode);
  }
});
