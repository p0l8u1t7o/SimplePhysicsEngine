// 把播放結果取樣成數字：Node 與瀏覽器各算一次再比對（check.mjs）。只用 machine 的項目，不含地坪與面板。
import * as THREE from 'three';
import { createProject } from './project.js';

export function probe(recipe, frames = 25) {
  const scene = new THREE.Scene(), p = createProject({ scene, recipe }), pose = [];
  for (let i = 0; i <= frames; i++) { p.apply(p.total * i / frames); scene.updateMatrixWorld(true); for (const it of p.items.values()) it.root.traverse(o => { if (o.isMesh) pose.push(...o.matrixWorld.elements); }); }
  return { total: p.total, steps: p.steps.map(s => [s.id, s.start, s.dur]), pose };
}
