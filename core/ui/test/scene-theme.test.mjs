// 3D 主題：換成淺色只動背景、霧、地坪與格線；換回來和原本完全相同（平台升級 W30）
import '@core/verify/dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { floor } from '@core/geom/environment.js';
import { applySceneTheme, SCENE_THEMES } from '@core/ui/scene-theme.js';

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
