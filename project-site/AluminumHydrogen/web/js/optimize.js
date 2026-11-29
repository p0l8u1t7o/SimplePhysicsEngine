// 網頁端效能最佳化（只在 main.js 呼叫；core 檢查用的 project.js 場景不經過這裡，干涉與倒序檢查照舊）。
// 1. 沿時間軸取樣：全程世界矩陣不變、一直可見、不透明、不是效果物件的網格視為固定件，依材質與陰影設定合併成一個網格，
//    大幅減少 draw call（材質在執行時改顏色或發光仍然有效，因為合併後共用同一個材質物件）。
// 2. 很小的零件不投影（陰影貼圖少畫一輪）。
// 會被切換顯示的群組（側板、門、電控箱可拆門與背板元件、三色燈）由 exclude 排除。
import * as THREE from 'three';
import { mergeGeometries } from '@core/vendor/addons/utils/BufferGeometryUtils.js';

const visibleChain = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
const flagged = (o, keys) => { for (let p = o; p; p = p.parent) if (keys.some(k => p.userData?.[k])) return true; return false; };

export function optimizeScene(scene, project, { samples = 24, exclude = [], shadowMin = 32 } = {}) {
  const excluded = new Set();
  for (const r of exclude) r?.traverse?.(o => excluded.add(o));
  const all = [];
  scene.traverse(o => { if (o.isMesh && !o.isInstancedMesh) all.push(o); });
  const candidates = all.filter(m => {
    if (excluded.has(m) || Array.isArray(m.material) || !m.material || m.material.transparent) return false;
    if (m.userData.fx || flagged(m, ['electricalCover', 'electrical', 'operatorProxy'])) return false;
    if (m.geometry.type === 'PlaneGeometry') return false;                       // 文字牌與螢幕：各自的貼圖，合併沒有好處
    return true;
  });
  const first = new Map(), keep = new Set(candidates);
  for (let i = 0; i < samples; i++) {
    project.apply(project.total * i / (samples - 1)); scene.updateMatrixWorld(true);
    for (const m of [...keep]) {
      if (!visibleChain(m)) { keep.delete(m); continue; }
      const e = m.matrixWorld.elements, f = first.get(m);
      if (!f) first.set(m, e.slice());
      else for (let k = 0; k < 16; k++) if (Math.abs(f[k] - e[k]) > 1e-6) { keep.delete(m); break; }
    }
  }
  // 依材質、陰影與頂點屬性分組
  const groups = new Map();
  for (const m of keep) {
    const g = m.geometry, attrs = Object.keys(g.attributes).sort().join(',');
    const key = [m.material.uuid, m.castShadow, m.receiveShadow, attrs, !!g.index, m.renderOrder].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  const root = new THREE.Group(); root.name = 'merged static'; scene.add(root);
  let merged = 0, created = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map(m => { const g = m.geometry.clone(); g.applyMatrix4(m.matrixWorld); for (const k of Object.keys(g.morphAttributes)) delete g.morphAttributes[k]; return g; });
    const geo = mergeGeometries(geos, false); geos.forEach(g => g.dispose());
    if (!geo) continue;
    geo.computeBoundingSphere();
    const src = list[0], mesh = new THREE.Mesh(geo, src.material);
    mesh.castShadow = src.castShadow; mesh.receiveShadow = src.receiveShadow; mesh.renderOrder = src.renderOrder; mesh.name = 'merged · ' + (src.name || src.material.type);
    root.add(mesh);
    for (const m of list) m.visible = false;                                      // 原件保留在場景樹（標籤、取點仍可用），只是不畫
    merged += list.length; created++;
  }
  // 小零件不投影
  let noShadow = 0;
  for (const m of all) {
    if (!m.visible || !m.castShadow) continue;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const s = m.getWorldScale(new THREE.Vector3()), r = m.geometry.boundingSphere.radius * Math.max(s.x, s.y, s.z);
    if (r < shadowMin) { m.castShadow = false; noShadow++; }
  }
  return { meshes: all.length, merged, created, noShadow };
}
