// 第二段功能契約：相機與工件對位、示意判定時機、光源互斥、拖鏈端點連續與倒序顯示。
import '@core/verify/dom-stub.mjs';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createProject } from '../web/js/project.js';
import { createVisionPresentation } from '../web/js/vision.js';
import { HOLES, Y, ORIENTATION, REAL, CYCLE, CYCLE_ROWS, PROCESS } from '../web/js/spec.js';

const scene = new THREE.Scene(), p = await createProject({scene}), view = createVisionPresentation(p);
const steps = p.sequence.steps, captures = steps.filter(s => s.sub.startsWith('取像：'));
assert.equal(captures.length,12,'定位與完工各六孔');
const scans = steps.filter(s => s.end.mode === 'scan');
const resultStep = steps.find(s => s.end.mode === 'scan-result');
assert.equal(scans.length,12,'每 30° 曝光，共 12 張');
assert.equal(REAL.locate,41.1);
assert.ok(Math.abs(CYCLE-1603.9)<1e-6);
assert.ok(Math.abs(CYCLE_ROWS.reduce((sum,r)=>sum+r[1],0)-CYCLE)<1e-6);
assert.equal(PROCESS[1].time,'41.1 s');
assert.ok(Math.abs(steps.filter(s=>s.orientationScan).reduce((sum,s)=>sum+s.real,0)-15)<1e-6,'新增掃描與轉位合計 15 s');
assert.ok(Math.abs(steps.filter(s=>s.sec==='locate' && !s.orientationScan).reduce((sum,s)=>sum+s.real,0)-26.1)<1e-6,'原定位測厚保留 26.1 s');
const observed = new Set();
for (const [i, step] of scans.entries()) {
  assert.equal(step.initial.turn,-180+i*30);
  assert.equal(step.end.turn,-150+i*30);
  assert.ok(Math.abs(30/step.real-45)<1e-6,'實際掃描速度 45°/s');
  for (const u of [.1,.5,.9]) {
    const t=step.start+step.dur*u, s=p.apply(t); scene.updateMatrixWorld(true);
    assert.ok(Math.abs(s.turn-(-180+(i+u)*30))<1e-6,'掃描全圈等速、無逐張停頓');
    const v=view(t), eye=p.visionCamera.camera.getWorldPosition(new THREE.Vector3());
    assert.ok(eye.distanceTo(new THREE.Vector3(550,1070,0))<.2,'掃描相機位置');
    const tangent=new THREE.Vector3(1,0,0).applyQuaternion(p.visionCamera.camera.getWorldQuaternion(new THREE.Quaternion()));
    assert.ok(Math.abs(tangent.z)>.999,'視野長邊沿切線');
    assert.ok(v.capture && v.title.includes(`方向掃描 ${i+1}/12`));
    assert.equal(v.scanTurn,-180+i*30,'子畫面保留每 30° 的曝光角');
    assert.ok(!v.result.includes('OK'),'12 張拍完前不得提前顯示成功');
    assert.ok(p.electrical.band.visible,'方向掃描帶應出現在主畫面');
    if (i===2) {
      assert.ok(v.circles.some(c=>c.partial && c.id==='H6'),'左緣裁切孔仍需顯示');
      assert.ok(v.result.includes('部分亮圓（不計）') && v.result.includes('完整亮圓 0 個'));
    }
    assert.ok(v.marks.marks.every(m=>m.status==='preview'));
    v.marks.marks.forEach(m=>observed.add(m.id));
    assert.ok(p.cell.slide.rot.getObjectByName('backlight-diffuser').material.emissiveIntensity>1);
  }
}
assert.deepEqual([...observed].sort(),['scan-H1','scan-H2','scan-H3','scan-H4','scan-H6'],'掃描帶內的五孔都被取像');
p.apply(resultStep.start+.1);
assert.ok(view(resultStep.start+.1).summary,'完成時切換比對示意圖');
assert.ok(view(resultStep.start+.1).result.includes('方向 +67.5°（第 3 個孔距）· 5/5 孔吻合'));
assert.ok(view(resultStep.start+.1).marks.marks.some(m=>m.id==='orientation-result' && m.status==='ok'));
assert.ok(resultStep.start<captures[0].start,'方向完成後才逐孔定位');
for (const step of steps) {
  assert.ok(Math.abs(step.initial.turn)<=ORIENTATION.limit && Math.abs(step.end.turn)<=ORIENTATION.limit,'所有分度與回原點都在 ±200°');
}
const fov = p.visionCamera.fieldOfView(250);
assert.ok(Math.abs(fov[0]-132.03125)<.001 && Math.abs(fov[1]-110.46875)<.001);
for (const step of captures) {
  const t = step.start + step.dur*.8, s=p.apply(t); scene.updateMatrixWorld(true);
  const v=view(t), h=p.lid.holes[s.focus];
  assert.equal(v.backlit,step.station===1,'只有定位取像切換暗底');
  assert.equal(p.electrical.band.visible,false,'逐孔取像時關閉方向掃描帶');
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
  if(step.station===7) {
    const marks=Object.fromEntries(v.marks.marks.map(m=>[m.id,m]));
    for(const id of ['outer','inner','sus-center','pfa-center','eccentricity','weld-roi-outer','weld-roi-inner']) assert.ok(marks[id],`完工檢查缺少 ${id}`);
    assert.equal(marks['sus-center'].status,'preview');
    assert.equal(marks['pfa-center'].status,'ok');
    assert.ok(marks['sus-center'].contour.length>=5 && marks['pfa-center'].contour.length>=5,'兩個圓心要有十字');
    const line=marks.eccentricity.line;
    assert.ok(Math.abs(line[0].distanceTo(line[1])-.08)<1e-6,'偏心線段連結兩個實際圓心');
    const detail=marks['eccentricity-detail'];
    assert.ok(detail.label.includes('×100') && Math.abs(detail.line[0].distanceTo(detail.line[1])-8)<1e-6,'放大對照要明示倍率且與 0.08 mm 同比例');
    assert.ok(marks.outer.label.includes('PFA 環外緣（錐面外徑）'));
    assert.ok(marks['weld-roi-outer'].contour[0].distanceTo(marks.outer.contour[0])>.5,'外觀 ROI 與擬合圓分開');
  }
}
for(const t of [0,...steps.filter(s=>s.end.tool!=='vision').map(s=>s.start+s.dur*.5),p.total]) {
  p.apply(t); const v=view(t);
  assert.equal(v.capture,false); assert.equal(v.marks.marks.length,0);
  assert.ok(!v.result.includes('OK'),'停放期間不可顯示檢測判定');
}
// 活動端在背光盤局部 y=12，隨 200 mm 升降同步；旋轉分度也一起檢查。
const lift=scene.getObjectByName('BL1 / 升降拖鏈');
const bl=p.cell.slide.rot.getObjectByName('backlight');
for(const t of [0,...scans.flatMap(s=>[s.start,s.start+s.dur*.5,s.start+s.dur]),28,51,100,400,21.2,0]) {
  p.apply(t); scene.updateMatrixWorld(true);
  const end=lift.localToWorld(new THREE.Vector3(...lift.userData.carrier.points.at(-1)));
  const terminal=bl.localToWorld(new THREE.Vector3(32,12,-405));
  assert.ok(end.distanceTo(terminal)<.001,'背光盤線與拖鏈活動端相接');
}
for(const step of [...scans,resultStep,...captures]) {
  const t=step.start+step.dur*.8;
  p.apply(t);const before=JSON.stringify(view(t));p.apply(p.total);view(p.total);p.apply(t);
  assert.equal(JSON.stringify(view(t)),before,'倒序跳播不得保留後段結果');
}
console.log('第二段功能通過：12 張方向掃描＋12 次逐孔取像、15 s 節拍增量、±200° 分度、視野與對心、同心度疊圖、光源、升降端點、倒序顯示');
console.log('截圖時間：'+JSON.stringify({scan:scans.map(s=>+(s.start+s.dur*.5).toFixed(3)),result:+(resultStep.start+.5).toFixed(3),inspect:+(captures.at(-1).start+.3).toFixed(3)}));
