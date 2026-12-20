// 共用模型的根群組都標 userData.coreModel（bom 檢查與走線靠它認得；1.28.0 補上相機與標準件）
import test from 'node:test';
import assert from 'node:assert/strict';
import { create as camera } from '../camera.js';
import { motor, sensor, foot, gauge } from '../hardware.js';

test('相機與標準件的根群組帶 coreModel＝模型 id', () => {
  assert.equal(camera({ ring: 0 }).root.userData.coreModel, 'camera');
  for (const M of [motor, sensor, foot, gauge]) assert.equal(M.create().root.userData.coreModel, M.meta.id);
});
