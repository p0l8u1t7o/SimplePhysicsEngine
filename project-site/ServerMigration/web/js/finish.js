// 以零件局部座標繪製表面細節。相同尺寸共用貼圖與材質，保留原有碰撞包絡。
import * as THREE from 'three';

const finishes = new Map();
function finish(key, base, w, h, paint) {
  if (finishes.has(key)) return finishes.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  paint(ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mat = base.clone();
  mat.map = map; mat.bumpMap = map; mat.bumpScale = .45;
  finishes.set(key, mat);
  return mat;
}

// 只在指定面展開 UV，兩側拉扣的箭頭都指向世界 −X。
function face(mesh, axis, sign = 0) {
  const { position: p, normal: n, uv } = mesh.geometry.attributes;
  const width = mesh.geometry.parameters.width;
  for (let i = 0; i < p.count; i++) {
    const d = n.getComponent(i, axis);
    if (!d || (sign && d !== sign)) uv.setXY(i, 0, 0);
    else if (axis === 2) uv.setX(i, .5 + p.getX(i) / width);
  }
}

export function markLatch(mesh, side) {
  face(mesh, 2, side);
  mesh.material = finish('tab', mesh.material, 256, 128, c => {
    c.fillStyle = '#6eaaff'; c.fillRect(0, 0, 256, 128);
    c.beginPath(); c.moveTo(16, 64); c.lineTo(84, 20); c.lineTo(84, 108); c.closePath();
    c.fillStyle = '#edfaff'; c.fill(); c.strokeStyle = '#17468b'; c.lineWidth = 5; c.stroke();
    for (let x = 104; x < 236; x += 10) {
      c.fillStyle = '#163f80'; c.fillRect(x, 18, 6, 92);
      c.fillStyle = '#b6e6ff'; c.fillRect(x + 6, 18, 3, 92);
    }
  });
  mesh.material.color.set(0xffffff);
}

export function railPattern(mesh, slot = null) {
  face(mesh, 2);
  const w = mesh.geometry.parameters.width;
  mesh.material = finish(slot === null ? 'outer' : 'inner', mesh.material, 2048, 96, c => {
    c.scale(2048 / w, 96 / mesh.geometry.parameters.height);
    c.fillStyle = '#28323e';
    if (slot !== null) {
      c.beginPath(); c.roundRect(slot - 36, 9, 58, 18, 8); c.fill();
    } else {
      for (let x = 65; x < w - 40; x += 75) {
        c.beginPath(); c.roundRect(x, 6, 17, 7, 3.5); c.fill();
        c.beginPath(); c.arc(x + 8, 30, 3.5, 0, Math.PI * 2); c.fill();
      }
    }
  });
}

export function rackHoles(mesh) {
  face(mesh, 0);
  const h = mesh.geometry.parameters.height;
  mesh.material = finish('post' + h, mesh.material, 32, 4096, c => {
    c.scale(32 / 18, 4096 / h);
    for (let y = 6.35; y < h - 5; y += 44.45) {
      for (const dy of [0, 15.875, 31.75]) {
        if (y + dy > h - 5) break;
        c.fillStyle = '#596470'; c.fillRect(3.75, h - y - dy - 5.25, 10.5, 10.5);
        c.clearRect(4.5, h - y - dy - 4.5, 9, 9);
      }
    }
  });
  mesh.material.alphaTest = .45;
}

// 沿原物理線束的節點排列護套與束帶，不改半徑、取樣或每幀更新。
export function wrapHarness(mesh, nodes) {
  const geo = mesh.geometry, radial = geo.attributes.position.count / nodes;
  const uv = new Float32Array(nodes * radial * 2);
  for (let i = 0; i < nodes; i++) for (let k = 0; k < radial; k++) {
    const j = 2 * (i * radial + k);
    uv[j] = i / (nodes - 1); uv[j + 1] = k / radial;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  mesh.material = finish('wrap', mesh.material, 1024, 128, c => {
    c.fillStyle = '#295378'; c.fillRect(0, 0, 1024, 128);
    for (let x = -24; x < 1024; x += 24) {
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 24, 128);
      c.strokeStyle = '#10283d'; c.lineWidth = 9; c.stroke();
      c.strokeStyle = '#7d9fb7'; c.lineWidth = 3; c.stroke();
    }
    for (const x of [48, 340, 670, 954]) {
      c.fillStyle = '#121c26'; c.fillRect(x, 0, 22, 128);
      c.fillStyle = '#edbb57'; c.fillRect(x + 4, 0, 14, 128);
    }
  });
  mesh.material.color.set(0xffffff);
}
