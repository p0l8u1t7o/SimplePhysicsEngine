// 現場配線完整性與兩槽氣彈簧全角度回歸；不代表實機選型或負載驗收。
import * as THREE from 'three';
import { strict as assert } from 'node:assert';
import { meshBounds, separatingGap } from '@core/verify/clearance.mjs';
import { checkCableScenarios } from '@core/verify/cables.mjs';
import { VESSEL as VS } from '../web/js/layout.js';

export function verifyField(project, scene) {
  const { fieldWiring: f, R, plant } = project;
  assert.equal(f.circuits.length, 35, '34 路設備配線加 1 路氣閥島控制線');
  assert.equal(new Set(f.circuits.map(c => c.name)).size, 35, '每一路都有唯一設備名稱');
  assert.equal(f.circuits.filter(c => c.power).length, 5, '兩組加熱包與三台泵的電源線');
  assert.equal(f.air.length, 4, '兩支雙動氣缸各有兩條氣管');
  assert.equal(Object.keys(plant.gauges).length, 7, '七顆壓力計都有實體');
  for (const c of f.circuits) {
    const branch = f.group.getObjectByName(c.name), trunk = f.group.getObjectByName(`${c.name} / trunk`);
    assert.ok(branch?.userData.cable && trunk?.userData.cable, `${c.name} 須有幹線及支線`);
    assert.deepEqual(trunk.userData.cable.points.at(-1), branch.userData.cable.points[0], `${c.name} 線槽出口連續`);
    assert.ok(branch.children.filter(m => m.userData.routingHardware === 'clamp').length >= 3, `${c.name} 支線至少三個線夾`);
  }
  const gasResults = {};
  project.apply(0);
  for (const [key, r] of Object.entries(R)) {
    assert.equal(r.gasSpring.userData.partRef, 'P-00322');
    assert.equal(r.gasSpring.userData.coreModel, undefined, '氣彈簧採站內幾何');
    const moving = [], obstacles = [];
    r.gasAxis.traverse(m => { if (m.isMesh) moving.push(m); });
    moving.push(r.lid.getObjectByName(`${key} gas spring lid arm`));
    // 鉸鏈座、噴嘴與 PSV 採保守 OBB；環狀鎖環另用半徑及高度檢查，避免把中空區當實心。
    scene.traverse(m => {
      if (m.isMesh && /hinge bracket|nozzle|PSV-.* (body|bonnet|outlet)/.test(m.name)) obstacles.push(m);
    });
    for (const cart of Object.values(project.carts)) cart.root.traverse(m => { if (m.isMesh) obstacles.push(m); });
    let minLength = Infinity, maxLength = 0, minGap = Infinity, minRingGap = Infinity, minLidGap = Infinity;
    for (let deg = 0; deg <= VS.lidOpen; deg++) {
      r.set({ lid: deg / VS.lidOpen, ring: deg ? 1 : 0, level: VS.coneTip, rate: 0, heat: 0, slurry: 0, coolFlow: 0 }, 0);
      scene.updateMatrixWorld(true);
      const eye = r.gasAxis.getObjectByName(`${key} gas spring rod eye`), length = eye.position.y + 5;
      minLength = Math.min(minLength, length); maxLength = Math.max(maxLength, length);
      assert.ok(length > 170 && length < 310, `${key} 氣彈簧不可壓到底或脫離套筒`);
      const pin = r.lid.getObjectByName(`${key} gas spring lid pin`).getWorldPosition(new THREE.Vector3());
      pin.x += r.side * 12; // 球眼接在臂板外側的橫銷端。
      const tip = r.gasAxis.localToWorld(new THREE.Vector3(0, length, 0));
      assert.ok(pin.distanceTo(tip) < 1e-8, `${key} ${deg} 度桿端必須留在槽蓋銷上`);
      for (const m of moving) for (const ob of obstacles) {
        const gap = separatingGap(meshBounds(m), meshBounds(ob)); minGap = Math.min(minGap, gap);
        assert.ok(gap > 0, `${key} ${deg} 度 ${m.name} 碰到 ${ob.name}: ${gap}`);
      }
      for (let j = 0; j <= 100; j++) {
        const p = new THREE.Vector3(0, length * j / 100, 0).applyQuaternion(r.gasAxis.quaternion).add(r.gasAxis.position);
        // 反算到槽蓋座標，檢查法蘭／凸耳的外包絡與圓頂；不讓合併凸耳的空白角落造成假碰撞。
        const lidPoint = r.lid.worldToLocal(r.group.localToWorld(p.clone()));
        for (const [y0, y1, radius] of [[VS.lid0, VS.lid1, Math.hypot(221, 28)], [VS.lid1, VS.lid1 + 52, 182]]) {
          const dy = Math.max(0, y0 - lidPoint.y, lidPoint.y - y1);
          if (dy >= 9) continue;
          const gap = Math.hypot(lidPoint.x, lidPoint.z) - Math.sqrt(81 - dy * dy) - radius;
          minLidGap = Math.min(minLidGap, gap);
          assert.ok(gap > 0, `${key} ${deg} 度氣彈簧必須讓開槽蓋實體`);
        }
        if (p.y < VS.ringY0 - 9 || p.y > VS.ringY1 + 9) continue;
        const dy = Math.max(0, VS.ringY0 - p.y, p.y - VS.ringY1);
        const gap = Math.hypot(p.x, p.z) - Math.sqrt(81 - dy * dy) - Math.hypot(242, 29);
        minRingGap = Math.min(minRingGap, gap);
        assert.ok(gap > 0, `${key} ${deg} 度氣彈簧必須讓開鎖環及凸耳`);
      }
    }
    gasResults[key] = { angles: 96, minLength, maxLength, minObstacleGap: minGap, minRingGap, minLidGap };
    project.apply(0);
  }
  // 主故事只開 A 槽；另取樣 B 槽完整開蓋，不能把未動作的 B 當作已驗證。
  const alternate = checkCableScenarios([{
    name: 'B lid maintenance sweep', scene, times: Array.from({ length: 96 }, (_, i) => i),
    obstacles: project.verify.cables.obstacles(),
    apply: deg => {
      project.apply(0);
      R.B.set({ lid: deg / VS.lidOpen, ring: deg ? 1 : 0, level: VS.coneTip, rate: 0, heat: 0, slurry: 0, coolFlow: 0 }, 0);
    },
  }], { minRoutes: 106 });
  assert.deepEqual(alternate.failures, [], 'B 槽維護全角度配線不得碰到活動件');
  project.apply(0);
  return { electricCircuits: 35, powerCircuits: 5, airTubes: 4, pressureGauges: 7, gasSprings: gasResults, alternateCableSweep: alternate.report };
}
