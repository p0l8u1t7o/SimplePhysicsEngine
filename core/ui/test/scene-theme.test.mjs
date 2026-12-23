// 3D 主題：換成淺色只動背景、霧、地坪與格線；換回來和原本完全相同（平台升級 W30）
import '@core/verify/dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { floor } from '@core/geom/environment.js';
import { setElectricalMode } from '@core/electrical/electrical-cabinet.js';
import { applySceneTheme, withDarkScene, SCENE_THEMES } from '@core/ui/scene-theme.js';

test('來回切換：設備材質不變，原本的材質物件與顏色都還原', () => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x0d1117); scene.fog = new THREE.Fog(0x0d1117, 1, 2); const f = floor(scene, {}), part = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: 0x336699 })); scene.add(part);
  const was = { bg: scene.background, floor: f.mesh.material, grid: f.grid.material, color: f.mesh.material.color.getHex(), fog: scene.fog.color.getHex() }, stage = { scene, invalidate() { } };
  for (let i = 0; i < 2; i++) {
    assert.equal(applySceneTheme(stage, 'light'), 'light');
    assert.equal(scene.background.getHex(), SCENE_THEMES.light.background); assert.equal(scene.fog.color.getHex(), SCENE_THEMES.light.background); assert.equal(f.mesh.material.color.getHex(), SCENE_THEMES.light.floor); assert.equal(part.material.color.getHex(), 0x336699);
    assert.equal(was.floor.color.getHex(), was.color, '原本的材質不能被改到（可能和別的物件共用）');
    assert.equal(applySceneTheme(stage, 'dark'), 'dark');
    assert.equal(scene.background, was.bg); assert.equal(f.mesh.material, was.floor); assert.equal(f.grid.material, was.grid); assert.equal(scene.fog.color.getHex(), was.fog);
  }
  assert.equal(applySceneTheme(stage, 'nope'), 'dark');
});
test('標記 sceneLight 的物件與材質跟著換；共用材質、表面細節與未標記的不受影響', () => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0); const f = floor(scene, {}); f.mesh.material.onBeforeCompile = () => 'dress'; f.mesh.material.customProgramCacheKey = () => 'dress';
  const M = new THREE.MeshStandardMaterial({ color: 0xffff00, emissive: 0xffff00 }), G = new THREE.MeshStandardMaterial({ transparent: true, opacity: .22, userData: { sceneLight: { opacity: .1 } } }), mk = (m, p = scene) => { const o = new THREE.Mesh(new THREE.BoxGeometry(), m); p.add(o); return o; };
  const g = new THREE.Group(); g.userData.sceneLight = { color: 0x112233, emissive: 0 }; scene.add(g); const a = mk(M, g), b = mk(M, g), plain = mk(M), net = mk(G), stage = { scene };
  applySceneTheme(stage, 'light');
  assert.equal(a.material.color.getHex(), 0x112233); assert.equal(a.material.emissive.getHex(), 0); assert.equal(a.material, b.material, '同一種改法共用一份材質'); assert.equal(plain.material, M); assert.equal(M.color.getHex(), 0xffff00); assert.equal(net.material.opacity, .1); assert.equal(G.opacity, .22);
  assert.equal(f.mesh.material.onBeforeCompile(), 'dress', '地坪的表面細節要留著'); assert.equal(f.mesh.material.customProgramCacheKey(), 'dress');
  const lit = a.material; let seen; withDarkScene(scene, () => { seen = [a.material, scene.background.getHex()]; }); assert.deepEqual(seen, [M, 0]); assert.equal(a.material, lit); assert.equal(scene.background.getHex(), SCENE_THEMES.light.background);
  assert.throws(() => withDarkScene(scene, () => { throw new Error('x'); })); assert.equal(a.material, lit, '畫失敗也要換回來');
  applySceneTheme(stage, 'dark'); assert.equal(a.material, M); assert.equal(net.material, G);
});
test('標記 sceneLight 的電控外罩：換主題後切視角不會退回載入時的主題，透視與還原正常', () => {
  document.body.classList ??= { toggle() { } };
  for (const first of ['light', 'dark']) {
    const scene = new THREE.Scene(), stage = { scene }, M = new THREE.MeshStandardMaterial({ color: 0xd9dde0, transparent: true, opacity: .22, userData: { sceneLight: { color: 0x7d8a93, opacity: .42 } } }), g = new THREE.Group(), o = new THREE.Mesh(new THREE.BoxGeometry(), M);
    scene.background = new THREE.Color(0); g.userData.electricalCover = true; g.add(o); scene.add(g);
    const want = { light: .42, dark: .22 }, other = first === 'light' ? 'dark' : 'light', mode = m => setElectricalMode(scene, m, false);
    applySceneTheme(stage, first); mode('shell'); assert.equal(o.material.opacity, want[first]);
    applySceneTheme(stage, other); mode('shell'); assert.equal(o.material.opacity, want[other]);
    mode('xray'); assert.equal(o.material.opacity, .12); mode('xray'); assert.equal(o.material.opacity, .12); mode('cutaway'); assert.equal(g.visible, false); mode('shell'); assert.equal(g.visible, true); assert.equal(o.material.opacity, want[other]); assert.equal(M.opacity, .22);
  }
});
