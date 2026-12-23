// NACHI SRA166：模型的臂長與限位要對得上型錄 R7201E-3 的動作範圍圖
import '../../verify/dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createArm, K, LIMITS, J3_ABS, limitHits } from '../robots/nachi-sra166.js';

const D = Math.PI / 180, arm = createArm(), p = new THREE.Vector3();
const J5 = (j2, j3) => { arm.setJoints({ j1: 0, j2: j2 * D, j3: j3 * D, j4: 0, j5: 0, j6: 0 }); return arm.j.j5.getWorldPosition(p).clone(); };
const phi = Math.atan2(K.foreOff, K.fore) / D, near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m}：${a.toFixed(1)}，型錄 ${b}`);

test('動作範圍和型錄的外形圖相符（J5 中心）', () => {
  near(J5(-80, 80 - phi).x, 2654, 1, '最大伸展');
  near(J5(0, 90 - phi).y, 3007, 1, '最高點');
  near(J5(-80, -10 - phi).y, -331, 1, '最低點');
  const back = J5(LIMITS.j2[1], J3_ABS[1] - LIMITS.j2[1]);
  near(-back.x, 1830, 1.5, '背側'); near(back.y, 1642, 1.5, '背側最遠點的高度');
  arm.setJoints({ j1: 0, j2: 0, j3: 0, j4: 0, j5: 0, j6: 0 });
  near(arm.flange.getWorldPosition(p).x, 1160 + 305 + 225, 1e-6, '零位法蘭面');
});

test('J2／J3 連動限位', () => {
  const q = (j2, j3) => ({ j1: 0, j2: j2 * D, j3: j3 * D, j4: 0, j5: 0, j6: 0 });
  assert.deepEqual(limitHits(q(60, 90)), []);
  assert.deepEqual(limitHits(q(60, 95)), ['j2＋j3']);
  assert.deepEqual(limitHits(q(-81, 0)), ['j2']);
});

test('逆解：地軌移動、底座旋轉都到得了，回傳的解在限位內', () => {
  const tool = new THREE.Group(); arm.flange.add(tool); const tcp = new THREE.Object3D(); tool.add(tcp); tcp.position.x = 250;
  const s = arm.createSolver({ tool, tcp });
  for (const [x, yaw] of [[0, 0], [-700, 0], [300, 90]]) {
    arm.root.position.set(x, 0, 0); arm.root.rotation.y = yaw * D; arm.root.updateMatrixWorld(true);
    for (const y of [300, 1200, 2250]) {
      const c = s.solve({ target: new THREE.Vector3(x + 1700, y, 300), rot: new THREE.Quaternion() });
      assert.ok(c.err.position < .1 && c.err.angle < .05, `x ${x}、底座 ${yaw}°、高 ${y}：差 ${c.err.position} mm`);
      assert.deepEqual(limitHits(c), []);
    }
  }
});
