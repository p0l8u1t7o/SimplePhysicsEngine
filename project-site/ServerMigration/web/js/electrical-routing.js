// 固定束線沿提案線槽，機構內的分支以父座標建置；線號對應完整路由表。
import * as THREE from 'three';
import { cable, CABLE, support } from '@core/electrical/cable-routing.js';
import { PLAN } from './electrical-plan.js';

export function installRouting(e, { scene, robot, lift, line, controls }) {
  const {root,devices,glands}=e, routes=[];
  const wire=(parent,name,points,color='signal',radius=3,ids=[])=>{
    const pts=points.filter((p,i)=>i===0||p.some((n,k)=>n!==points[i-1][k]));
    const g=cable(parent,name,pts,{radius,color:CABLE[color],clips:3});
    g.userData.logicalRoutes=ids.map(i=>PLAN.routes[i]); routes.push(g); return g;
  };
  const port=(id,parent=root,side=-1)=>{
    scene.updateMatrixWorld(true);
    const o=devices.get(id),s=o.userData.electrical.size;
    const p=new THREE.Vector3(side*s[0]*.28,-s[1]/2-3,s[2]*.65);
    o.localToWorld(p);parent.worldToLocal(p);return p.toArray();
  };
  // 櫃頂穿板後至 OT0；13 號直接接三色燈底座。
  for(const d of PLAN.cabinet.entries){
    const a=glands.get(d.id), color=['G1','G2','G4','G5','G6'].includes(d.id)?'power':'signal';
    if(d.id==='G13') wire(root,'G13 → TL1',[[a[0],1840,a[2]],[910,1840,1150],[910,1818,1150],[922,1818,1150]],color,d.wire,[42]);
    else wire(root,`${d.id} → OT0`,[[a[0],1840,a[2]],[a[0],1934,a[2]],[a[0],1934,840]],color,d.wire,PLAN.routes.flatMap((r,i)=>r.gland===d.id?[i]:[]));
  }
  // 線槽交接：槽內既有雙色束線與這些轉接段接續。
  const joins=[
    ['OT0 → FT1',[[550,1934,840],[550,2010,840],[550,2010,750]]],
    ['OT0 → VP6',[[1050,1934,840],[1050,1928,797]]],
    ['FT1 → OT1',[[1560,2010,750],[1560,2059,750]]],
    ['OT1 → VP1',[[1560,2059,-475],[1592,2059,-475],[1592,2055,-530]]],
    ['OT1 → VP7',[[1560,2059,-475],[1555,2059,-475],[1555,2055,-530]]],
    ['VP7 → OT2',[[1555,2510,-530],[1580,2519,-545]]],
    ['OT2 → VP2',[[1580,2519,-1425],[1580,2510,-1426]]],
    ['VP2 → FT3',[[1580,2056,-1426],[1580,2010,-1455]]],
    ['FT3 → VP3',[[3160,2010,-1455],[3160,2000,-1467]]],
    ['VP3 → ST1',[[3160,620,-1467],[3210,620,-1467],[3210,580,-1226]]],
    ['FT1 → VP4',[[2100,2010,1455],[2052,2000,1450]]],
    ['FT1 → VP5',[[5825,2010,1455],[5825,2000,1452]]],
    ['VP6 → FD1',[[1050,155,797],[1085,155,808],[1085,6,808]]],
    ['FD1 → CH2',[[1735,6,420],[1735,146,420],[2973,146,420],[2973,155,420]]],
    ['VP5 → FD3',[[5825,700,1452],[5840,700,1452],[5840,6,1452],[5840,6,1230]]],
  ];
  for(const [name,points]of joins) wire(root,name,points,'signal',3);
  // RC1 背面與 HMI 的接頭，避免把線直接插到櫃體中心。
  for(const [z,color,id] of [[830,'power',1],[820,'signal',2]]) wire(root,`RC1 rear ${color}`,[[1400,6,808],[1400,140,z],[1400,220,z],[1400,220,849]],color,4,[id,3]);
  wire(root,'VP4 → HMI1',[[2052,1660,1450],[2052,1660,1360],[1865,1660,1360],[1865,1550,1360]],'signal',3,[33]);
  // 現場接線盒端子位（本地底端子），最後一段直接接端子。
  const leads=[
    // 沿 VP1 上升、從封板頂的連續托架跨出，再貼封板外側下降。
    ['JB1A',[[1592,1100,-530],[1592,2020,-530],[1592,2020,-486],[2000,2020,-486],[2000,960,-486],[1700,960,-486]], [22]],
    ['JB2',[[3160,620,-1467],[3100,620,-1488],[3100,460,-1488],[2900,460,-1443]], [25]],
    ['VB2',[[3365,580,-1226],[3365,440,-1226],[3365,440,-1430]], [28,44]],
    ['JB3',[[5825,700,1452],[5850,540,1452],[5850,540,1150]], [29]],
    ['VB3',[[5825,900,1452],[5920,900,1452],[5920,836,1185]], [30,45]],
    ['FRL1',[[2100,2010,1000],[1940,2010,1000],[1940,930,1000],[1995,930,930]], [36]],
  ];
  for(const[id,points,ids]of leads)wire(root,`現場端子 → ${id}`,[...points,port(id)],id.startsWith('VB')?'air':'signal',3,ids);
  // 托架的腳鎖在封板外面 z=-497；跨越封板頂的短段也有承托，不靠空中束線。
  support(root,'JB1A upper cable rail',[1592,2008,-530],[1592,2008,-486],3);
  support(root,'JB1A upper cable rail',[1592,2008,-486],[2000,2008,-486],3);
  for(const x of [1592,1796,2000]) {
    support(root,'JB1A upper rail foot',[x,1980,-497],[x,1980,-486],3);
    support(root,'JB1A upper rail upright',[x,1980,-486],[x,2008,-486],3);
  }
  for(const x of [1620,1796,1960])support(root,'JB1A upper cable clamp',[x,2008,-486],[x,2020,-486],1.6);
  for(const y of [1000,1320,1640,1960])support(root,'JB1A guard cable clamp',[2000,y,-497],[2000,y,-486],1.6);
  for(const x of [1770,1850])support(root,'JB1A lower cable clamp',[x,960,-497],[x,960,-486],1.6);
  // A、B、D 固定端與支架走線。
  wire(root,'VP1 → CH1',[[1592,1292,-530],[1592,1292,-620],[1800,1292,-620],[1830,1292,-590]],'signal',5,[17,20,21]);
  wire(lift.car,'CH1 → JB1B',[[1950,0,-590],[1990,0,-590],[1990,-210,-575],port('JB1B',lift.car)],'signal',4,[17]);
  wire(lift.car,'JB1B → CH4',[port('JB1B',lift.car),[2085,-210,-575],[2085,-210,-950],[1676.25,-210,-950],[1676.25,-55,-950]],'signal',2,[18,19]);
  wire(root,'JB1A → FD2',[port('JB1A'),[1632.8,940,-486],[1500,940,-486],[1500,10,-486],[1500,10,-470]],'signal',3,[23]);
  for(const y of [100,380,660,900])support(root,'JB1A FD2 cable clamp',[1500,y,-497],[1500,y,-486],1.6);
  support(root,'JB1A FD2 entry clamp',[1580,940,-497],[1580,940,-486],1.6);
  const pcam=cam=>{const p=new THREE.Vector3(0,cam.params.lensL+cam.params.body*1.3+14,0);cam.root.localToWorld(p);return p.toArray();};
  scene.updateMatrixWorld(true);
  const cp=pcam(line.cam);
  wire(root,'CAM1 → IPC1 / G7',[[3160,1540,-1467],[3160,1632,-1467],[2340,1632,-1467],[2340,1632,-1040],[cp[0]+8,1632,-1040],[cp[0]+8,cp[1]+16,cp[2]],cp],'signal',3,[26]);
  for(const x of [2340,2750,3160])support(root,'B1 upper wire clamp',[x,1616,-1450],[x,1630,-1467],2);
  support(root,'CAM1 cross beam clamp',[2340,1620,-1040],[2340,1630,-1040],2);
  for(const [i,b]of line.bars.entries()){
    const p=b.root.position.toArray();wire(root,`LGT1.${i+1} → JB2`,[[2340,1632,-1467],[2390,1632,-1467],[2390,1632,p[2]+30],[2390,1485,p[2]+30],[p[0]+160,1485,p[2]+30],[p[0]+160,p[1],p[2]],[p[0]+150,p[1],p[2]]],'signal',2,[27]);
    support(root,`LGT1.${i+1} cable clamp`,[2350,1500,p[2]],[2390,1500,p[2]+30],1.6);
  }
  const sc=e.scanner.root,scPort=sc.localToWorld(new THREE.Vector3(0,60,-75)).toArray(),scBack=sc.localToWorld(new THREE.Vector3(0,60,-100)).toArray();
  wire(root,'JB3 → SC1',[[5840,6,1230],[5840,6,-835],[scBack[0],6,scBack[2]],scBack,scPort],'signal',3,[35]);
  // 本體相機以自身接頭引出，沿現有本體背側到 JB5；不新增夾具配重。
  wire(robot.G,'CAM2 → JB5',[[-191,200,225],[-211,200,225],[-211,278,225],[-80,278,225],[-80,283,80],[-102,283,80]],'signal',2,[7,14]);
  wire(robot.G,'JB5 → CH3 signal',[[-102,283,27],[-80,283,27],[-80,278,299],[-280,278,299],[-280,162,299],[-270,162,272]],'signal',3,[10,11]);
  // 手腕懸垂包沿用第一段的 JB5 頂面接頭；現場支路接 +X 面的 M12。
  // 既有懸垂包與本體氣管承載各缸支路：完整線號與內容可在清單查閱。
  const bind=(o,ids)=>{o.userData.logicalRoutes=ids.map(i=>PLAN.routes[i]);};
  bind(scene.getObjectByName('forearm dress pack'),[7,8,9,14,46]);
  bind(robot.G.getObjectByName('gripper remote io'),[10,11,12,13]);
  bind(e.chains.get('CH2').group,[4,5,7,8,44,45]);bind(e.chains.get('CH3').group,[10,11]);bind(e.chains.get('CH3-air').group,[46]);
  bind(e.chains.get('CH4').group,[18,19]);bind(e.chains.get('CH1').group,[17,20,21,43]);
  // 保留每條邏輯路由，對應束線與線槽；不把多芯束誤稱成單一芯線。
  root.userData.routeSchedule=PLAN.routes;
  return {routes};
}
