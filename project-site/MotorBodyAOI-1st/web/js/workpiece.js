// 工件：本體（STEP 網格）與端蓋。零件原點依各自的 CAD；flatPose 給「平放在某個面上」的姿態。
import * as THREE from 'three';
import { std } from '@core/geom/materials.js';
import { decode } from '@core/geom/codec.js';
import { bodyGeometry } from './body.js';
import { COVER_MESH } from './endcover-mesh.js';
import { bodyPose, bandOnFlat } from './layout.js';

export const CV = { cx: (COVER_MESH.min[0] + COVER_MESH.max[0]) / 2, cy: (COVER_MESH.min[1] + COVER_MESH.max[1]) / 2, z0: COVER_MESH.min[2], z1: COVER_MESH.max[2] };
let cover = null;
const coverGeometry = () => {
  if (cover) return cover;
  const g = cover = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(decode(COVER_MESH.positions), v => v / 100), 3));
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(decode(COVER_MESH.index)), 1)); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
};
export function workMesh(kind, name) {
  const body = kind === 'body', m = new THREE.Mesh(body ? bodyGeometry() : coverGeometry(), body ? std(0xc9cfd4, .42, .55) : std(0xb9c0c6, .5, .5));
  m.name = name; m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true;
  if (body) m.userData.mass = .38;           // 本體約 0.38 kg（MotorBodyAOI-2nd 規格）；STEP 網格不封閉，動力學負載直接用這個值
  return m;
}
// 工件平放在高度 y 的面上、中心在 (x, z)、轉 yaw（°）：本體 O／F、端蓋正面朝上（O＝入料姿態）／翻面（F）
export function flatPose(kind, side, x, y, z, yaw) {
  if (kind === 'body') return bodyPose(side, [x, bandOnFlat(side, y), z], yaw);
  const up = side === 'O', yv = yaw * Math.PI / 180, X = new THREE.Vector3(Math.sin(yv), 0, Math.cos(yv)), Z = new THREE.Vector3(0, up ? 1 : -1, 0), Y = Z.clone().cross(X);
  const m = new THREE.Matrix4().makeBasis(X, Y, Z), c = new THREE.Vector3(CV.cx, CV.cy, up ? CV.z0 : CV.z1).applyMatrix4(m);
  return m.setPosition(new THREE.Vector3(x, y, z).sub(c));
}
