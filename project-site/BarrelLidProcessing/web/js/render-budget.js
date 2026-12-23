// 僅供展示端使用。保留原始場景供排程、干涉與 BOM 檢查。
import * as THREE from 'three';
import { batchStatic } from '@core/geom/surfaces.js';
import { batchElectrical } from './electrical-batch.js';

// 只收固定設備的直接子網格，跳過貼紙、透明件、實例與子機構。
// 同材質分批時保留原本的投影與受影設定。
function batchFixtures(root) {
  const buckets = new Map();
  for (const mesh of root.children) {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.children.length || !mesh.visible) continue;
    const mat = mesh.material;
    if (Array.isArray(mat) || mat.map || mat.transparent || !mesh.geometry.attributes.uv) continue;
    const key = [mat.uuid, mesh.castShadow, mesh.receiveShadow].join('/');
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(mesh);
  }
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const group = new THREE.Group();
    group.add(...meshes);
    batchStatic(group);
    const merged = group.children[0];
    merged.castShadow = meshes[0].castShadow;
    merged.receiveShadow = meshes[0].receiveShadow;
    root.add(merged);
  }
}

export function prepareDisplay(stage, phone) {
  const { scene, renderer, lights } = stage;
  for (const name of ['tool-rack', 'pipe-rack', 'fence', 'door', 'dust-collector', 'hmi-stand', 'light-curtain', 'hose-boom', 'floor-marks']) {
    const root = scene.getObjectByName(name);
    if (root) batchFixtures(root);
  }
  if (!phone) return batchElectrical(scene);

  // 手機保留抗鋸齒、即時陰影與所有可見零件。DOM 標籤維持裝置解析度。
  renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), 1.25));
  lights.sun.shadow.mapSize.set(1024, 1024);
  const size = new THREE.Vector3();
  scene.traverse(mesh => {
    if (!mesh.isMesh || !mesh.castShadow || mesh.isInstancedMesh) return;
    const geo = mesh.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    geo.boundingBox.getSize(size).multiply(mesh.scale);
    // 省略小五金的獨立投影，仍保留本體及其他零件投在它上面的陰影。
    if (Math.max(size.x, size.y, size.z) < 100) mesh.castShadow = false;
  });
  return batchElectrical(scene);
}
