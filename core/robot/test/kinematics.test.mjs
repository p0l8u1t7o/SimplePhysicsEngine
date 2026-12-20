// IK 的連續旋轉軸（core/robot/kinematics.js 1.28.0）：unwrapToward 與 ik.solve 的 near
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { unwrapToward } from '../kinematics.js';
import { createVM60B1, LIMITS } from '../../models/robots/denso-vm60b1.js';

const D = Math.PI / 180;

test('unwrapToward：平移整數圈到限位內最接近參考值的一組；沒給參考的軸不動', () => {
  const q = unwrapToward({ j1: 0.5, j6: -170 * D }, { j6: 175 * D }, LIMITS);
  assert.ok(Math.abs(q.j6 - 190 * D) < 1e-9, `j6 ${q.j6 / D}`);
  assert.equal(q.j1, 0.5);
  // 超出限位的等價解不採用（±360）：參考 350° 時 -20° 只能平移到 340°
  assert.ok(Math.abs(unwrapToward({ j6: -20 * D }, { j6: 350 * D }, LIMITS).j6 - 340 * D) < 1e-9);
  assert.ok(Math.abs(unwrapToward({ j6: 300 * D }, { j6: -300 * D }, LIMITS).j6 + 60 * D) < 1e-9);
});

test('ik.solve 的 near：同一個姿態的等價初值解完，J6 回到參考附近（不跳一圈）；沒給 near 時行為不變', () => {
  const arm = createVM60B1(); arm.root.updateMatrixWorld(true);
  const tcp = new THREE.Object3D(); tcp.position.set(0, 0, 120); arm.tool.add(tcp);
  arm.set({ j1: 10, j2: -20, j3: 60, j4: 5, j5: 50, j6: 170 }); arm.root.updateMatrixWorld(true);
  const target = tcp.getWorldPosition(new THREE.Vector3()), quat = arm.tool.getWorldQuaternion(new THREE.Quaternion());
  // 初值的 J6 少一圈（-190°，姿態相同）
  const seed = () => arm.set({ j1: 10, j2: -20, j3: 60, j4: 5, j5: 50, j6: -190 });
  seed(); arm.ik.solve(tcp, target, quat, 60);
  assert.ok(Math.abs(arm.q.j6 / D + 190) < 0.5, `沒有 near：j6 ${arm.q.j6 / D}`);
  seed(); arm.ik.solve(tcp, target, quat, 60, { near: { j6: 175 * D } });
  assert.ok(Math.abs(arm.q.j6 / D - 170) < 0.5, `near：j6 ${arm.q.j6 / D}`);
  assert.ok(tcp.getWorldPosition(new THREE.Vector3()).distanceTo(target) < 0.1);
});
