// 展示用靜態批次；原始元件、幾何與標記留在原階層，供選取與工程檢查。
import * as THREE from 'three';

// 只刪除線管直線段的冗餘環；彎頭、截面、法線及 UV 都沿用原始取樣。
// 誤差上限 0.001 mm，沒有減少圓周邊數，也沒有重算路徑。
export function compactTube(geometry) {
  if (geometry.type !== 'TubeGeometry' || !geometry.index) return geometry;
  const { tubularSegments: n, radialSegments } = geometry.parameters;
  const stride = radialSegments + 1, attrs = Object.entries(geometry.attributes);
  const retained = new Set([0, n]), stack = [[0, n]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = 1, split = -1;
    for (let i = a + 1; i < b; i++) {
      const t = (i - a) / (b - a);
      for (const [name, attr] of attrs) {
        const tolerance = name === 'position' ? .001 : .00001;
        for (let k = 0; k < stride * attr.itemSize; k++) {
          const p = a * stride * attr.itemSize + k, q = b * stride * attr.itemSize + k;
          const error = Math.abs(attr.array[i * stride * attr.itemSize + k]
            - (attr.array[p] + (attr.array[q] - attr.array[p]) * t)) / tolerance;
          if (error > worst) { worst = error; split = i; }
        }
      }
    }
    if (split !== -1) { retained.add(split); stack.push([a, split], [split, b]); }
  }
  if (retained.size === n + 1) return geometry;
  const rings = [...retained].sort((a, b) => a - b), out = new THREE.BufferGeometry();
  for (const [name, attr] of attrs) {
    const width = stride * attr.itemSize, values = new attr.array.constructor(rings.length * width);
    rings.forEach((ring, i) => values.set(attr.array.subarray(ring * width, (ring + 1) * width), i * width));
    out.setAttribute(name, new THREE.BufferAttribute(values, attr.itemSize, attr.normalized));
  }
  const indices = [];
  for (let i = 1; i < rings.length; i++) for (let j = 1; j <= radialSegments; j++) {
    const a = stride * (i - 1) + j - 1, b = stride * i + j - 1;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }
  out.setIndex(indices);
  return out;
}

export function batchElectrical(scene) {
  const root = scene.getObjectByName('electrical');
  if (!root) return [];
  const lamps = new Set();
  scene.traverse(o => { if (o.userData.electricalLed) lamps.add(o.userData.electricalLed); });
  const records = [], materialKeys = new Map();
  const materialKey = material => {
    if (material.map) return material.uuid; // 銘牌維持原貼圖，不做圖集重取樣。
    if (!materialKeys.has(material)) {
      const json = material.toJSON();
      delete json.uuid; delete json.metadata;
      materialKeys.set(material, JSON.stringify(json));
    }
    return materialKeys.get(material);
  };
  // 櫃內與櫃外分批，避免遠離鏡頭的線架讓整櫃失去視錐剔除。
  const cabinet = scene.getObjectByName('CB1');
  const anchors = new Map([[cabinet, [cabinet]], [root, [root]]]);
  // 移動座上的固定配線只在其父座標內合併，絕不跨越滑座、轉盤或手臂關節。
  const collect = object => {
    if (object === root) return;
    if (object.userData.cable || object.userData.electrical) {
      if (!anchors.has(object.parent)) anchors.set(object.parent, []);
      anchors.get(object.parent).push(object);
      return;
    }
    for (const child of object.children) collect(child);
  };
  collect(scene);
  for (const [anchor, branches] of anchors) {
    anchor.updateWorldMatrix(true, true);
    const inverse = anchor.matrixWorld.clone().invert(), buckets = new Map();
    const visit = object => {
      if (object !== anchor && object === cabinet) return;
      if (!object.visible || object.userData.fx || object.userData.electricalCover || object.userData.displayMutable) return;
      if (object.isMesh && !object.isInstancedMesh && !lamps.has(object)) {
        const material = object.material;
        if (!Array.isArray(material) && !material.transparent && !object.children.length) {
          // 連線材質由檢視器個別高亮，不能和其他連線共用批次。
          const key = [object.userData.electricalWire ? material.uuid : materialKey(material),
            object.castShadow, object.receiveShadow, object.renderOrder, object.layers.mask,
            Object.keys(object.geometry.attributes).sort().join(',')].join('/');
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(object);
        }
      }
      for (const child of object.children) visit(child);
    };
    branches.forEach(visit);
    for (const meshes of buckets.values()) {
      const parts = meshes.map(mesh => {
        const compact = compactTube(mesh.geometry);
        const geometry = compact.index ? compact.toNonIndexed() : compact.clone();
        if (compact !== mesh.geometry) compact.dispose();
        geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
        return geometry;
      });
      const geometry = new THREE.BufferGeometry();
      for (const [name, attr] of Object.entries(parts[0].attributes)) {
        const size = parts.reduce((sum, part) => sum + part.attributes[name].array.length, 0);
        const array = new attr.array.constructor(size); let offset = 0;
        for (const part of parts) { array.set(part.attributes[name].array, offset); offset += part.attributes[name].array.length; }
        geometry.setAttribute(name, new THREE.BufferAttribute(array, attr.itemSize, attr.normalized));
      }
      const first = meshes[0], batch = new THREE.Mesh(geometry, first.material);
      batch.name = 'electrical-display-batch';
      batch.castShadow = first.castShadow; batch.receiveShadow = first.receiveShadow;
      batch.renderOrder = first.renderOrder; batch.layers.mask = first.layers.mask;
      let vertex = 0;
      // 原物件保留 coreModel／partRef／routingHardware／electrical 等標記；批次記錄頂點來源。
      batch.userData.displaySources = meshes.map((mesh, i) => {
        const markers = [];
        for (let object = mesh; object && object !== scene; object = object.parent) {
          const data = {};
          for (const key of ['coreModel', 'coreModelPart', 'partRef', 'routingHardware', 'electricalBody', 'noBom']) {
            if (object.userData[key] !== undefined) data[key] = object.userData[key];
          }
          if (object.userData.electrical) data.componentId = object.userData.electrical.id;
          if (object.userData.electricalWire) data.electricalWire = object.userData.electricalWire;
          if (Object.keys(data).length) markers.push({ name: object.name, ...data });
        }
        const entry = { uuid: mesh.uuid, first: vertex, count: parts[i].attributes.position.count, markers };
        vertex += entry.count;
        return entry;
      });
      anchor.add(batch);
      for (const mesh of meshes) mesh.visible = false; // Three Raycaster 仍可直接命中原 electricalBody。
      parts.forEach(part => part.dispose());
      records.push({ batch, sources: meshes });
    }
  }
  // 電櫃座標固定。仍保留完整階層與原物件，不必每格重乘千餘個世界矩陣。
  cabinet.updateWorldMatrix(true, true);
  cabinet.traverse(object => { object.matrixAutoUpdate = false; object.matrixWorldAutoUpdate = false; });
  return records;
}
