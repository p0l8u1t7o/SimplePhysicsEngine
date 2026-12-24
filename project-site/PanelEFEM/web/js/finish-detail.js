// 只處理本站外觀。共用模型的材質一律用快取複本，保留原本的動件與接觸面。
import * as THREE from 'three';
import { block, bevelBox, cylinder } from '@core/geom/shapes.js';
import { MAT, finished, std } from '@core/geom/materials.js';

const alloy = finished(MAT.alu), graphite = finished(MAT.steelDark);
const enamel = finished(std(0xdce4e7, .46, .16), 'polymer');
const accent = std(0x127e88, .4, .32);

function cover(parent, size, pos, name) {
  const m = bevelBox(...size, enamel, 3);
  m.position.set(...pos); m.name = name; parent.add(m);
}

export function finishPort(port, carrier) {
  const cabinet = port.root.getObjectByName('lp cabinet');
  const { width, height, depth } = cabinet.geometry.parameters;
  const face = cabinet.position.z - depth / 2, top = cabinet.position.y + height / 2;
  const root = port.root;
  for (const m of root.children) {
    if (m.name === 'lp cabinet' || m.name === 'lp interface plate') m.material = finished(m.material, 'polymer');
    if (m.name === 'lp dock rail') m.material = alloy;
  }
  // 燈列下方保留原本的 LP 編號，檢修蓋與飾條在編號下緣以外。
  block(root, [width - 54, 432, 2], [0, top - 445, face - 1], graphite).name = 'lp gasket';
  cover(root, [width - 70, 416, 8], [0, top - 445, face - 6], 'lp service cover');
  for (const s of [-1, 1]) {
    for (const k of [-1, 1]) {
      cylinder(root, 10, 3, [s * (width / 2 - 65), top - 445 + k * 176, face - 11.5], graphite, 'z', 8).name = 'lp captive bolt';
    }
    block(root, [130, 9, 2], [s * 265, top - 50, face - 1], accent).name = 'lp fascia stripe';
  }
  block(root, [154, 34, 3], [0, top - 297, face - 11.5], graphite).name = 'lp pull pocket';
  block(root, [138, 9, 6], [0, top - 288, face - 16], alloy).name = 'lp pull lip';
  for (let i = 0; i < 5; i++) {
    block(root, [280, 8, 2], [0, top - 600 + i * 19, face - 11], MAT.frame).name = 'lp louvre';
  }

  // 梳齒前端用淺色辨識，保留原有支撐面與槽距。立柱和齒片分色。
  let tip;
  for (const m of carrier.root.children.slice()) {
    if (m.name === 'foup comb post' || m.name === 'foup door frame') m.material = finished(m.material, 'polymer');
    if (m.name === 'foup support') {
      m.material = finished(MAT.frame, 'polymer');
      const { width: w, depth: d } = m.geometry.parameters;
      tip ??= block(null, [w - 4, 2.6, 1], [0, 0, 0], enamel);
      const marker = tip.clone();
      marker.name = 'comb tip';
      marker.position.set(m.position.x, m.position.y, m.position.z + d / 2 + .5);
      carrier.root.add(marker);
    }
  }
}

export function finishWindows(root, E, zIn, top) {
  const { x0, x1, z1, wallT } = E, mid = (z1 + zIn) / 2 + 2;
  for (const [x, s] of [[x0, -1], [x1, 1]]) {
    const outer = x + s * (wallT + 2);
    for (const y of [906, top - 11]) {
      block(root, [4, 22, z1 - zIn - 12], [outer, y, mid], graphite).name = 'glazing channel';
    }
    for (const z of [zIn + 18, z1 - 14]) {
      block(root, [4, top - 939, 20], [outer, (top + 895) / 2, z], graphite).name = 'glazing seal';
    }
    block(root, [4, 12, z1 - zIn - 12], [outer, 859, mid], accent).name = 'side accent';
    block(root, [4, 738, 7], [outer, 460, mid], MAT.frame).name = 'panel joint';
    for (const z of [mid - 54, mid + 54]) {
      block(root, [4, 138, 24], [outer, 700, z], graphite).name = 'flush pull';
    }
  }
}

// 沿原筒外壁車出薄環，中心留空給升降套筒。分段與筒身一致。
function collar(parent, bore, radius, height, y, material, name) {
  const h = height / 2;
  const profile = [[bore, -h], [radius, -h + 1], [radius, h - 1], [bore, h]];
  const m = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, v]) => new THREE.Vector2(r, v)), 40), material);
  m.name = name; m.position.y = y; m.castShadow = m.receiveShadow = true; parent.add(m);
}

export function finishAxes(walk, root, len) {
  for (const s of [-1, 1]) {
    block(root, [len - 32, 12, 3], [0, 50, s * 231.5], graphite).name = 'base channel';
    for (const k of [-1, 1]) {
      cylinder(walk, 10, 6, [s * 201, 141, k * 180], graphite, 'y', 6).name = 'carriage bolt';
    }
  }
  collar(walk, 128, 133, 18, 558, graphite, 'lift wiper housing');
  collar(walk, 128, 131, 9, 535, accent, 'lift band');
}

export function finishTable(xy, rot, y) {
  for (const s of [-1, 1]) {
    block(xy, [240, 9, 2], [0, 765, s * 161], graphite).name = 'table seam';
    for (const k of [-1, 1]) {
      cylinder(xy, 9, 5, [s * 134, 787, k * 134], graphite, 'y', 6).name = 'table bolt';
    }
    cylinder(rot, 8, 4, [s * 147, y - 88, 0], graphite, 'y', 8).name = 'cross bolt';
  }
  collar(rot, 120, 123, 9, 832, accent, 'rotary index band');
}
