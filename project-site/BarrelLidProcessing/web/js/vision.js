// 相機顯示資料只依目前步驟建立；尚未取像不顯示 OK，所有數值均標為示意。
import * as THREE from 'three';
import { HOLES } from './spec.js';

export function createVisionPresentation(project) {
  const circle = (h, r) => Array.from({length:49}, (_,i) => project.lid.root.localToWorld(new THREE.Vector3(h.x + r*Math.cos(i*Math.PI/24), project.lid.top + .4, h.z + r*Math.sin(i*Math.PI/24))));
  return t => {
    const { state:s, step } = project.sequence.sample(t);
    const active = s.tool === 'vision', capture = active && s.mode === 'capture' && s.focus >= 0;
    const inspect = step?.station === 7;
    const h = s.focus >= 0 ? project.lid.holes[s.focus] : null, dims = s.focus >= 0 ? HOLES[s.focus] : null;
    const mode = !active ? '停放於工具架' : capture ? `${inspect ? '完工檢查' : '定位'} ${dims.id}` : s.mode === 'meas' ? '三點測厚中' : '移動中／等待';
    const marks = [];
    if (capture) {
      const outer = circle(h, inspect ? dims.rc : dims.rh);
      marks.push({ points:outer, contour:outer, status:'ok', label:inspect ? '焊道外緣 ROI（示意）' : `SUS 孔 Ø${(dims.rh*2).toFixed(1)}（示意）` });
      if (inspect) {
        const inner = circle(h,dims.ri); marks.push({points:inner,contour:inner,status:'preview',label:'管口內孔（示意）'});
      } else {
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
    const result = capture ? (inspect ? 'SIM／示意：偏心 0.08 mm ≤ 0.2；外觀 OK' : 'SIM／示意：dx +0.31／dy −0.18 mm；三點厚度待量')
      : active && s.mode === 'meas' ? `SIM／示意：測厚 ${measured}/3 完成${thickness ? '，'+thickness+' mm' : ''}；殘留設定 1.0 mm`
      : s.tool === 'weld' ? `SIM／示意：下壓 ${s.force.toFixed(1)} N；測溫訊號示意，無焊接監看相機` : 'SIM／示意：等待取像，不作判定';
    return {capture, title:`SIM／示意 · ${mode} · 手臂相機 f16 · 視野 132×110 mm`, result, marks:{title:'桶蓋視覺（示意）',state:mode,time:t,marks}};
  };
}
