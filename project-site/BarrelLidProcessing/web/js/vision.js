// 相機顯示資料只依目前步驟建立；尚未取像不顯示 OK，所有數值均標為示意。
import * as THREE from 'three';
import { HOLES, ORIENTATION } from './spec.js';

export function createVisionPresentation(project) {
  const world = (h, x = 0, z = 0, turn = null) => {
    const p = new THREE.Vector3(h.x + x, project.lid.top + .4, h.z + z);
    return turn === null ? project.lid.root.localToWorld(p)
      : p.applyAxisAngle(new THREE.Vector3(0, 1, 0), (turn - ORIENTATION.offset) * Math.PI / 180).add(project.lid.root.position);
  };
  const circle = (h, r, turn = null) => Array.from({length:49}, (_,i) => world(h, r*Math.cos(i*Math.PI/24), r*Math.sin(i*Math.PI/24), turn));
  const cross = (h, size, status, label, id) => ({
    id, status, label, points:[world(h,-size,-size),world(h,size,size)],
    contour:[world(h,-size,0),world(h,size,0),world(h),world(h,0,-size),world(h,0,size)],
  });
  // 以工件局部座標保存定位基準；由排程重建取得時機，跳播不依賴上一格留下的結果。
  const references = project.lid.holes.map((h, i) => ({ x:h.x, z:h.z,
    time:project.sequence.steps.find(step => step.station === 1 && step.end.mode === 'capture' && step.end.focus === i).start,
  }));
  return t => {
    const { state:s, step } = project.sequence.sample(t);
    const active = s.tool === 'vision', scan = active && ['scan', 'scan-result'].includes(s.mode);
    const holeCapture = active && s.mode === 'capture' && s.focus >= 0, capture = scan || holeCapture;
    const inspect = step?.station === 7;
    const h = s.focus >= 0 ? project.lid.holes[s.focus] : null, dims = s.focus >= 0 ? HOLES[s.focus] : null;
    const mode = !active ? '停放於工具架' : scan ? `方向掃描 ${s.scanFrame}/12${s.mode === 'scan-result' ? ' · 完成' : ''}`
      : holeCapture ? `${inspect ? '完工檢查' : '定位'} ${dims.id}` : s.mode === 'meas' ? '三點測厚中' : '移動中／等待';
    const marks = [], circles = [];
    const scanTurn = scan ? ORIENTATION.start + (s.scanFrame - 1) * 30 : null;
    if (scan) {
      // 亮圓依這張曝光時的轉台角投影，與即時轉台分開，確保每 30° 保留一張影像。
      const camera = project.visionCamera.camera; camera.updateMatrixWorld(true);
      project.lid.holes.forEach((hole, i) => {
        const center = world(hole,0,0,scanTurn), uv = center.clone().project(camera);
        if (uv.z < -1 || uv.z > 1) return;
        const r = world(hole,HOLES[i].rh,0,scanTurn).project(camera).sub(uv);
        const ry = Math.hypot(r.x * camera.aspect, r.y), rx = ry / camera.aspect;
        const x = Math.abs(uv.x), y = Math.abs(uv.y);
        if (Math.hypot(Math.max(0,x-1)/rx, Math.max(0,y-1)/ry) >= 1) return;
        const partial = x + rx > 1 || y + ry > 1;
        circles.push({x:uv.x, y:uv.y, ry, partial, id:HOLES[i].id});
        if (x > 1 || y > 1) return;
        const contour = circle(hole, HOLES[i].rh, scanTurn);
        marks.push({id:`scan-${HOLES[i].id}`, points:[center], contour, status:'preview', label:partial ? '部分亮圓（不計）' : `亮圓 ${HOLES[i].id} · ${scanTurn}°（示意）`});
      });
      if (s.mode === 'scan-result') {
        const center = new THREE.Vector3(s.slide - ORIENTATION.radius, project.lid.root.position.y + project.lid.top, 0);
        marks.push({id:'orientation-result',points:[center],status:'ok',label:'方向 +67.5°（第 3 個孔距）· 5/5 孔吻合（示意）'});
      }
    }
    if (holeCapture) {
      // 完工擬合中心相對定位 SUS 基準偏移 0.08 mm（示意），外緣與中心使用同一組座標。
      const fitted = inspect ? { x:h.x + .08, z:h.z } : h;
      const outer = circle(fitted, inspect ? dims.rc : dims.rh);
      marks.push({ id:'outer', points:outer, contour:outer, status:'ok', label:inspect ? 'PFA 環外緣（錐面外徑）' : `SUS 孔 Ø${(dims.rh*2).toFixed(1)}（示意）` });
      if (inspect) {
        const inner = circle(h,dims.ri); marks.push({id:'inner',points:inner,contour:inner,status:'preview',label:'管口內孔（示意）'});
        const reference = references[s.focus];
        if (t >= reference.time) {
          marks.push(cross(reference,4,'preview','定位時存下的 SUS 圓心（示意）','sus-center'));
          marks.push(cross(fitted,2,'ok','PFA 外緣擬合圓心（示意）','pfa-center'));
          const centers = [world(reference), world(fitted)];
          marks.push({id:'eccentricity',points:centers,line:centers,status:'ok',label:'偏心 0.08 mm ≤ 0.2 OK（示意）'});
          // 0.08 mm 在完整視野小於一個顯示像素：左下角加明示 ×100 的圓心對照，原位十字與線段仍保留。
          const q = project.visionCamera.camera.getWorldQuaternion(new THREE.Quaternion());
          const right = new THREE.Vector3(1,0,0).applyQuaternion(q), up = new THREE.Vector3(0,1,0).applyQuaternion(q);
          const origin = centers[0].clone().addScaledVector(right,-48).addScaledVector(up,-36);
          const end = origin.clone().add(centers[1].clone().sub(centers[0]).multiplyScalar(100));
          const detailCross = (p,status,id) => ({id,status,points:[p],contour:[
            p.clone().addScaledVector(right,-2),p.clone().addScaledVector(right,2),p,
            p.clone().addScaledVector(up,-2),p.clone().addScaledVector(up,2),
          ]});
          marks.unshift(
            {id:'eccentricity-detail',points:[origin,end],line:[origin,end],status:'ok',label:'圓心對照 ×100：藍 SUS／綠 PFA（示意）'},
            detailCross(origin,'preview','sus-detail'), detailCross(end,'ok','pfa-detail'),
          );
        }
        // 外觀 ROI 的內、外邊界獨立於外緣擬合圓，涵蓋切平後的焊道環帶。
        const roiOuter = circle(h,dims.rc-1), roiInner = circle(h,dims.ro+1);
        marks.push({id:'weld-roi-outer',points:roiOuter,contour:roiOuter,status:'ok',label:'焊道外觀環形 ROI（示意）'});
        marks.push({id:'weld-roi-inner',points:roiInner,contour:roiInner,status:'ok'});
      } else {
        marks.push(cross(h,4,'ok','SUS 圓心／保存基準（示意）','sus-center'));
        const center = project.lid.root.localToWorld(new THREE.Vector3(h.x,project.lid.top+.4,h.z));
        const expected = center.clone().add(new THREE.Vector3(-.31,0,.18));
        marks.push({ points:[expected.clone().add(new THREE.Vector3(-1,0,-1)),expected.clone().add(new THREE.Vector3(1,0,1))], line:[expected,center],status:'preview',label:'CAD 圓心（示意）' });
        for (let i=0;i<3;i++) { const a=i*Math.PI*2/3,r=dims.rc+6;
          const p=project.lid.root.localToWorld(new THREE.Vector3(h.x+r*Math.cos(a),project.lid.top+.4,h.z+r*Math.sin(a)));
          marks.push({points:[p.clone().add(new THREE.Vector3(-1,0,-1)),p.clone().add(new THREE.Vector3(1,0,1))],status:'preview',label:`測厚 ${i+1} 待量`});
        }
      }
    }
    const point = /^測厚 (\d)\/3/.exec(step?.sub || '');
    const measured = active && s.mode === 'meas' && point ? +point[1] - 1 + (project.sequence.sample(t).u > .99 ? 1 : 0) : 0;
    const thickness = ['6.48','6.51','6.50'].slice(0,measured).join('／');
    const result = scan ? (s.mode === 'scan-result' ? 'SIM／示意：方向 +67.5°（第 3 個孔距）· 5/5 孔吻合 · OK'
      : `SIM／示意：曝光角 ${scanTurn}° · 完整亮圓 ${circles.filter(c=>!c.partial).length} 個${circles.some(c=>c.partial) ? " · 部分亮圓（不計）" : ""} · 方向比對中，尚未判定`)
      : holeCapture ? (inspect ? 'SIM／示意：SUS 基準 ↔ PFA 外緣圓心，偏心 0.08 mm ≤ 0.2 OK；外觀 OK' : 'SIM／示意：dx +0.31／dy −0.18 mm；三點厚度待量')
      : active && s.mode === 'meas' ? `SIM／示意：測厚 ${measured}/3 完成${thickness ? '，'+thickness+' mm' : ''}；殘留設定 1.0 mm`
      : s.tool === 'weld' ? `SIM／示意：下壓 ${s.force.toFixed(1)} N；測溫訊號示意，無焊接監看相機` : 'SIM／示意：等待取像，不作判定';
    return {capture, scanTurn, backlit:holeCapture && !inspect, circles, summary:s.mode === 'scan-result', title:`手臂相機 f16 · 視野 132×110 mm · ${mode} · SIM／示意`, result, marks:{title:'桶蓋視覺（示意）',state:mode,time:t,marks}};
  };
}

// 以曝光當下相機的投影繪製二值背光示意，完成後切換成工件座標的比對圖。
export function drawScan(ctx,w,h,v,holes) {
  ctx.save();
  ctx.fillStyle='#13212d'; ctx.fillRect(0,0,w,h);
  ctx.translate(w/2,h/2); ctx.scale(h/480,h/480);
  const arc = (x,y,r) => { ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); };
  ctx.font='bold 21px sans-serif'; ctx.textAlign='center';
  if (v.summary) {
    ctx.strokeStyle='#244756'; ctx.lineWidth=77; arc(0,0,140); ctx.stroke();
    ctx.fillStyle='#b6fada'; ctx.fillText('方向比對示意',0,-12); ctx.fillText('+67.5°   5 / 5',0,18);
    holes.forEach(({x,z},i)=>{
      if (Math.abs(HOLES[i].r-ORIENTATION.radius)>55) return;
      arc(x*.7,z*.7,HOLES[i].rh*.7); ctx.fillStyle='#ffffff'; ctx.fill();
      ctx.fillStyle='#86edcd'; ctx.fillText(HOLES[i].id,x*.7,z*.7-22);
    });
  } else {
    for (const c of v.circles) {
      const x=c.x*w/h*240, y=-c.y*240, r=c.ry*240;
      arc(x,y,r); ctx.fillStyle='#f5ffff'; ctx.fill();
      ctx.setLineDash(c.partial?[10,7]:[]); ctx.strokeStyle=c.partial?'#b5c1cd':'#48e4ce';
      ctx.lineWidth=4; arc(x,y,r+6); ctx.stroke();
    }
    ctx.fillStyle='#b9d4de';
    ctx.fillText(v.circles.some(c=>c.partial)?'部分亮圓（不計）':v.circles.length?'完整亮圓':'視野內無亮圓',0,215);
  }
  ctx.restore();
}
