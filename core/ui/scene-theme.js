// 3D 畫面的淺色／深色主題（平台升級 W30）：只換背景、霧與地坪，設備的材質與燈光不變。
//   applySceneTheme(stage, 'light')；'dark' 是各站原本的樣子（第一次呼叫時記住，之後可以來回切換）。
// 沒有呼叫的站完全不受影響：目前只有 3D工作室的編輯畫面（core/edit/editor.js）和新版展示外殼（core/ui/shell.js）使用。
// 地坪認名稱：core/geom/environment.js 的 floor() 建的 floor 與 floor-grid；站自己畫的地面不動。
import * as THREE from 'three';

export const SCENE_THEMES = { light: { background: 0xdfe5e2, floor: 0xc3cbc7, grid: 0xaab4af } };

const kept = new WeakMap();
/** 回傳實際套用的主題（'light'｜'dark'） */
export function applySceneTheme(stage, name) {
  const { scene } = stage, theme = SCENE_THEMES[name] ? name : 'dark', t = SCENE_THEMES[name];
  if (!kept.has(scene)) {
    const floors = [], grids = []; scene.traverse(o => { if (o.name === 'floor' && o.isMesh && !Array.isArray(o.material)) floors.push([o, o.material]); if (o.name === 'floor-grid') grids.push([o, o.material]); });
    kept.set(scene, { background: scene.background, fog: scene.fog?.color.clone() ?? null, floors, grids });
  }
  const was = kept.get(scene), made = m => { const c = m.clone(); c.userData.sceneTheme = true; return c; };
  scene.background = t ? new THREE.Color(t.background) : was.background;
  if (scene.fog) scene.fog.color.copy(t ? new THREE.Color(t.background) : was.fog);
  for (const [o, m] of was.floors) { drop(o); if (t) { o.material = made(m); o.material.color.set(t.floor); } else o.material = m; }
  // 格線原本用頂點色（兩種深淺），淺色主題改成單一顏色
  for (const [o, m] of was.grids) { drop(o); if (t) { o.material = made(m); o.material.vertexColors = false; o.material.color.set(t.grid); } else o.material = m; }
  stage.invalidate?.(true); return theme;
}
const drop = o => { if (o.material.userData?.sceneTheme) o.material.dispose(); };
