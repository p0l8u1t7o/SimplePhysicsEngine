// 滑台附屬件，尺寸為展示示意。所有伸縮量都從當下滑台中心反算。
import * as THREE from 'three';
import { MAT, std } from '@core/geom/materials.js';
import { block, cylinder, plate } from '@core/geom/shapes.js';
import { carrier, support } from '@core/electrical/cable-routing.js';

export function slideProtection(root, car, slide) {
  // 一整幅折布遮住雙軌與中央螺桿。谷底高於軌頂，端面距座板 3 mm。
  const pos = [], folds = 52;
  for (let i = 0; i < 2 * folds; i++) {
    const a = i / (2 * folds), b = (i + 1) / (2 * folds);
    const low = slide.railTop + 5, high = low + 14;
    const y = i % 2 ? high : low, h = i % 2 ? low : high;
    pos.push(a,y,-324, a,y,324, b,h,324, a,y,-324, b,h,324, b,h,-324);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mat = std(0x344455, .65, .15, { side: THREE.DoubleSide });
  const left = new THREE.Mesh(geo, mat), right = new THREE.Mesh(geo, mat);
  left.position.x = slide.x0;
  root.add(left, right);

  // 固定端與移動端各走一段直線，中間為半圓。弧長不變，彎頭走半行程。
  const fixed = 1350;
  const chain = carrier(root, 'CH1 / 滑台拖鏈', { origin: [0, 165, -395], fixed, min: 750, max: 1950, radius: 60, width: 48 });
  // 端座托架在鏈條側面；接到端塊的短支撐不與鏈條外殼重疊。
  block(car, [30, 8, 20], [-15, 273, -330], MAT.steelDark);
  block(root, [30, 8, 20], [fixed - 15, 90, -360], MAT.steelDark);
  support(car, 'CH1 / 活動端座托架', [-15,273,-340], [0,277,-395],4);
  support(root, 'CH1 / 固定端座托架', [fixed-15,90,-370], [fixed,157,-395],4);
  let lastX;
  return x => {
    // 滑台停止期間沿用同一組實例矩陣，避免每格重算與上傳。
    if (x === lastX) return;
    lastX = x;
    left.scale.x = x - 353 - slide.x0;
    right.position.x = x + 353; right.scale.x = slide.x1 - right.position.x;
    chain.set(x);
  };
}

export function cabinetTrim(body, fx, z) {
  const face = -Math.PI / 2;
  plate(body, ['CB-01   |   RC8A   •   KV-X'], 218, 46, [fx - 3, 1490, z - 150], face, { bg: '#1e374c', fg: '#eef6ff', w: 760 });
  plate(body, ['⚠  當心觸電'], 175, 54, [fx - 3, 1280, z + 150], face, { bg: '#ffd143', fg: '#151819' });
  block(body, [12, 106, 106], [fx - 8, 1110, z + 150], MAT.amber);
  cylinder(body, 38, 25, [fx - 26.5, 1110, z + 150], MAT.black, 'x', 24);
  block(body, [22, 67, 22], [fx - 50, 1110, z + 150], std(0xc42c1b, .45, .1)).rotation.x = .48;
  const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(9, 6, 164), MAT.alu, 24);
  body.add(slats);
  for (const [j, y] of [420, 1320].entries()) {
    block(body, [10, 190, 190], [fx - 7, y, z - 150], MAT.steelDark);
    for (let k = 0; k < 12; k++) slats.setMatrixAt(j * 12 + k, new THREE.Matrix4().makeTranslation(fx - 16.5, y - 77 + k * 14, z - 150));
  }
}

export function collectorTrim(g, { x, z }) {
  cylinder(g, 60, 32, [x, 940, z + 280], MAT.steelDark, 'z', 32);
  cylinder(g, 51, 4, [x, 940, z + 298], std(0xf8f5ed, .65, 0), 'z', 32);
  const marks = new THREE.InstancedMesh(new THREE.BoxGeometry(3, 9, 1), MAT.black, 13);
  for (let i = 0; i <= 12; i++) {
    const a = (i - 6) * Math.PI / 9;
    marks.setMatrixAt(i, new THREE.Matrix4().makeRotationZ(-a).setPosition(x + 43 * Math.sin(a), 940 + 43 * Math.cos(a), z + 301));
  }
  g.add(marks);
  block(g, [4, 40, 2], [x - 10, 957, z + 303], std(0xc42c1b, .4, 0)).rotation.z = .53;
  plate(g, ['ΔP   Pa'], 54, 19, [x, 920, z + 302], 0);
  for (const dx of [-76, 76]) block(g, [16, 24, 53], [x + dx, 451, z + 281], MAT.steelDark);
  cylinder(g, 12, 168, [x, 451, z + 319.5], MAT.chrome, 'x', 16);
}
