// 第二段功能契約：相機與工件對位、示意判定時機、光源互斥、拖鏈端點連續與倒序顯示。
import '@core/verify/dom-stub.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createProject } from '../web/js/project.js';
import { createVisionPresentation } from '../web/js/vision.js';
import { HOLES, Y } from '../web/js/spec.js';

const scene = new THREE.Scene(), p = await createProject({scene}), view = createVisionPresentation(p);
const steps = p.sequence.steps, captures = steps.filter(s => s.sub.startsWith('取像：'));
assert.equal(captures.length,12,'定位與完工各六孔；方向掃描未改動第一段');
const fov = p.visionCamera.fieldOfView(250);
assert.ok(Math.abs(fov[0]-132.03125)<.001 && Math.abs(fov[1]-110.46875)<.001);
for (const step of captures) {
  const t = step.start + step.dur*.8, s=p.apply(t); scene.updateMatrixWorld(true);
  const v=view(t), h=p.lid.holes[s.focus];
  assert.ok(v.capture && v.title.includes('SIM／示意'));
  assert.ok(v.marks.marks.length>=2);
  for(const m of v.marks.marks) for(const point of m.points) assert.ok(point.toArray().every(Number.isFinite));
  const center=p.lid.root.localToWorld(new THREE.Vector3(h.x,p.lid.top,h.z));
  const cam=p.visionCamera.camera;
  const projection=center.clone().project(cam);
  assert.ok(Math.hypot(projection.x,projection.y)<.01,`${HOLES[s.focus].id} 必須在相機畫面中心`);
  const eye=cam.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(eye.y-Y.top-250)<.2,'250 mm 工作距離');
  const glow=p.cell.slide.rot.getObjectByName('backlight-diffuser').material.emissiveIntensity;
  assert.ok(step.station===1 ? glow>1 : glow<.1,'定位用背光、完工用環形光');
}
for(const t of [0,100,200,p.total]) {
  p.apply(t); const v=view(t);
  assert.equal(v.capture,false); assert.equal(v.marks.marks.length,0);
  assert.ok(!v.result.includes('OK'),'停放期間不可顯示檢測判定');
}
// 活動端在背光盤局部 y=12，隨 200 mm 升降同步；旋轉分度也一起檢查。
const lift=scene.getObjectByName('BL1 / 升降拖鏈');
const bl=p.cell.slide.rot.getObjectByName('backlight');
for(const t of [0,28,51,100,400,21.2,0]) {
  p.apply(t); scene.updateMatrixWorld(true);
  const end=lift.localToWorld(new THREE.Vector3(...lift.userData.carrier.points.at(-1)));
  const terminal=bl.localToWorld(new THREE.Vector3(32,12,-405));
  assert.ok(end.distanceTo(terminal)<.001,'背光盤線與拖鏈活動端相接');
}
const t=captures[0].start+captures[0].dur*.8;
p.apply(t);const before=JSON.stringify(view(t));p.apply(250);view(250);p.apply(t);
assert.equal(JSON.stringify(view(t)),before,'倒序跳播不得保留後段結果');
console.log('第二段功能通過：12 次取像、視野與對心、光源、停放無判定、升降端點、倒序顯示');
