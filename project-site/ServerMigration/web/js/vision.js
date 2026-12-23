// 相機疊圖使用場景座標投影；所有數值與判定均為 SIM，不能當成實測。
import * as THREE from 'three';
import { objectRegion, planeRegion } from '@core/ui/vision-overlay.js';
import { SERVERS } from './sequence.js';
import { B1, SERVER, levelY } from './layout.js';

export function cameraFrame(project, source, t) {
  const E=project.electrical, action=E.frame.action, st=project.timeline.sample(t);
  const id=source==='auto'?E.frame.cameraId:source, index=id==='CAM2'?1:0, camera=E.cameras[index], marks=[];
  let state='等待',result='SIM／示意 · 即時畫面；非實測', title=index?'夾具相機 f8 · 視野 377×451 mm':`B1 複判相機 f6 · 視野 ${project.format==='1U'?'945×821':'880×764'} mm`;
  if(index===0){
    const n=SERVERS.findIndex((_,i)=>{const v=st[`server${i+1}`];return v.mode!=='robot'&&Math.abs(v.x-B1.front)<2&&Math.abs(v.z+950)<2;});
    if(n>=0&&/影像複判/.test(action)){
      const sv=project.servers[n],s=st[`server${n+1}`],ng=SERVERS[n].result==='sn';state='取像';
      const handles=[];sv.root.traverse(o=>{if(o.name==='server handle')handles.push(o);});
      handles.slice(0,2).forEach((o,i)=>marks.push({points:objectRegion(o),status:'ok',label:`把手 ${i+1} 全開（示意）`}));
      const front=planeRegion(sv.root,0,SERVER.H/2+1,0,6,485);
      marks.push({points:front,line:[front[0],front[3]],status:'preview',label:'前緣／把手朝前'});
      marks.push({points:planeRegion(sv.root,70,SERVER.H/2+1,120,40,120),status:ng?'ng':'ok',label:ng?'SN NG（示意）':`${SERVERS[n].sn} · ${project.format} · 標籤朝向 OK`});
      result=`SIM／示意 · ${project.format} · ${ng?'SN 複判 NG；把手 2/2 全開':'把手 2/2 全開，方向 OK'}；前面板外觀由上游或人工負責`;
    }
  }else{
    const k=E.frame.railLevel, rack=project.cell.rack1;
    if(k&&/拉鉤勾住/.test(action)){
      const y=levelY(project.rack,k)+34;
      const pts=[[-.6,y-8,249],[-.6,y+8,285]].map(p=>rack.root.localToWorld(new THREE.Vector3(...p)));
      marks.push({points:pts,status:'ok',label:`L${k}＝目標層 L${k}`});state='層位辨識';result=`SIM／示意 · 層位 L${k} 一致；僅框目標層標籤`;
    }else if(k&&/放開拉鉤/.test(action)){
      const rail=rack.mids[k],y=levelY(project.rack,k);
      const pts=[[0,y-18,243],[18,y+18,248.5]].map(p=>rail.localToWorld(new THREE.Vector3(...p)));
      marks.push({points:pts,status:'ok',label:'+Z 中軌前端 · dy 0.00 / dz 0.00 mm（示意）'});
      state='中軌量測';result='SIM／示意 · +Z 相機 dy／dz＝0.00 mm；左右雷射伸出量 600／600 mm，差 0 mm；容許值待 POC';
    }else if(/中軌量測|前緣雷射/.test(action)){
      state='雷射讀值';result='SIM／示意 · 左右雷射伸出量 600／600 mm；相機本步不取像。L9：開場前已辨識（示意）';
    }else {state='即時預覽';result='SIM／示意 · 移動／插入中不疊量測框；−Z 中軌沒有相機量測';}
  }
  return {camera,title:`${title} · SIM／示意`,result,marks:{title:'SIM／示意',state,time:t,marks}};
}
