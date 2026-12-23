// 3D 畫面的淺色／深色主題（平台升級 W30）：只換背景、霧、地坪與有標記的物件，其他設備的材質與燈光不變。
//   applySceneTheme(stage, 'light')；'dark' 是各站原本的樣子（第一次呼叫時記住，之後可以來回切換）。
// 沒有呼叫的站完全不受影響：目前只有 3D工作室的編輯畫面（core/edit/editor.js）和新版展示外殼（core/ui/shell/shell.js）使用。
// 地坪認名稱：core/geom/environment.js 的 floor() 建的 floor 與 floor-grid；站自己畫的地面不動。
// 給深色地坪設計的淺色物件（地面標線、地面文字、透明鈑金）在淺色主題會看不清楚，在物件、群組或材質上標記就會跟著換：
//   object.userData.sceneLight = { color: 0x8a6a00, opacity: .4 }      // 也可以寫 emissive（自發光的標線），三個都可省略；在 installShell 之前寫，標記本身不改變場景，檢查不受影響
// 換的是複製出來的材質，原本的材質（可能多件共用）不會被改到；材質在播放中會變色或變透明度的物件不要標。
import * as THREE from 'three';

export const SCENE_THEMES = { light: { background: 0xdfe5e2, floor: 0xc3cbc7, grid: 0xaab4af } };

const kept = new WeakMap();
// 複製材質：clone() 不會帶 onBeforeCompile（dressScene 的表面細節靠它），要自己接上
function copy(m, set) {
  const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile;
  if (Object.hasOwn(m, 'customProgramCacheKey')) c.customProgramCacheKey = m.customProgramCacheKey;
  set(c); return c;
}
function collect(scene) {
  const t = SCENE_THEMES.light, swaps = [], made = new Map();
  // 同一個材質、同一種改法只複製一份
  const add = (o, key, set) => { const m = o.material, k = `${m.uuid}|${key}`; if (!made.has(k)) made.set(k, copy(m, set)); swaps.push([o, m, made.get(k)]); };
  const walk = (o, mark) => {
    mark = o.userData.sceneLight ?? mark;
    if (o.material && !Array.isArray(o.material)) {
      const own = mark ?? o.material.userData?.sceneLight;
      if (o.name === 'floor' && o.isMesh) add(o, 'floor', c => c.color.set(t.floor));
      else if (o.name === 'floor-grid') add(o, 'grid', c => { c.vertexColors = false; c.color.set(t.grid); });      // 格線原本用頂點色（兩種深淺），淺色主題改成單一顏色
      else if (own) add(o, JSON.stringify(own), c => { if (own.color != null) c.color.set(own.color); if (own.emissive != null) c.emissive?.set(own.emissive); if (own.opacity != null) c.opacity = own.opacity; });
    }
    for (const k of o.children) walk(k, mark);
  };
  walk(scene, null);
  return { theme: 'dark', background: scene.background, fog: scene.fog?.color.clone() ?? null, light: new THREE.Color(t.background), swaps };
}
function show(scene, was, theme) {
  const on = theme === 'light'; was.theme = theme;
  scene.background = on ? was.light : was.background;
  if (scene.fog) scene.fog.color.copy(on ? was.light : was.fog);
  for (const [o, dark, light] of was.swaps) o.material = on ? light : dark;
}
/** 回傳實際套用的主題（'light'｜'dark'） */
export function applySceneTheme(stage, name) {
  const { scene } = stage, theme = SCENE_THEMES[name] ? name : 'dark';
  if (!kept.has(scene)) kept.set(scene, collect(scene));
  show(scene, kept.get(scene), theme); stage.invalidate?.(true); return theme;
}
/** 用原本的深色場景畫一次（模擬相機影像不該跟著網頁主題變亮），畫完換回目前的主題 */
export function withDarkScene(scene, draw) {
  const was = kept.get(scene); if (was?.theme !== 'light') return draw();
  show(scene, was, 'dark'); try { return draw(); } finally { show(scene, was, 'light'); }
}
