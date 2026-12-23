// 第二段只讀取第一段位置；元件資料與待確認條件由核准提案快照提供。
import * as THREE from 'three';
import { component, electricalDevice } from '@core/electrical/electrical-components.js';
import { cabinetShell, controlPanel, entryGland, panelFeed } from '@core/electrical/electrical-cabinet.js';
import { cable, carrier, cableTray, support, CABLE, solidMeshes } from '@core/electrical/cable-routing.js';
import { block, plate, decal, tube } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { safetyScanner, cabinetFan } from '@core/models/equipment.js';
import { estop } from '@core/models/indicators.js';
import { tagPart } from '@core/models/parts.js';
import { PLAN } from './electrical-plan.js';
import { installRouting } from './electrical-routing.js';
import { automaticCamera, refineElectricalDetails } from './electrical-detail.js';
import { createBeamTakeup } from './electrical-motion.js';
import { K } from './robot.js';
import { levelY, SERVER } from './layout.js';

export const SCHEDULE = PLAN.cabinet.rows.map(r => ({ y: r.y, items: PLAN.components.filter(c => !c.free && c.row === r.row).map(component) }));
const group = (parent, name) => { const g = new THREE.Group(); g.name = name; parent.add(g); return g; };
const named = (parent, name) => { const o = parent.getObjectByName(name); if (!o) throw new Error(`第二段找不到安裝點：${name}`); return o; };
const bodyMark = (o, spec, body = o.children.find(c => c.isMesh)) => { o.userData.electrical = component(spec); if (body) body.userData.electricalBody = true; return o; };

export function createElectrical(scene, { robot, lift, line, controls, ngPort, fence, rack1, rack2, rackDock, type }) {
  const root = group(scene, 'electrical installation');
  const rigid = (parent, name, size, at, mat = MAT.steelDark) => { const m = block(parent, size, at, mat); m.name = name; return m; };
  // 只換主電盤外殼，控制器、底座與三色燈留在原位。
  for (const m of [...controls.root.children]) {
    if (m.position.x < 1060 && ['cabinet body', 'cabinet door', 'cabinet handle'].includes(m.name)) controls.root.remove(m);
    else if (m.position.x < 1060 && m.position.z > 1449) m.userData.electricalCover = true;
  }
  const C = PLAN.cabinet, top = C.center[1] + C.size[1] / 2, backZ = C.center[2] - C.size[2] / 2 + 3;
  const shell = cabinetShell(root, 'CB1 主電控櫃', { center: C.center, size: C.size, entries: C.entries, thickness: 12 });
  tagPart(shell.group, C.ref);
  // 門上既有急停盒及新增濾網有實際開口；分片建模，不用實心門板穿過附件。
  const doors=[];shell.group.traverse(m=>{if(m.isMesh&&m.name.endsWith(' / door'))doors.push(m);});
  for(const door of doors){
    const p=door.geometry.parameters,cx=C.center[0]+door.position.x,cy=C.center[1]+door.position.y;
    let rects=[[cx-p.width/2,cy-p.height/2,cx+p.width/2,cy+p.height/2]];
    for(const hole of [[214,1304,286,1396],[638,518,762,642]])rects=rects.flatMap(([x0,y0,x1,y1])=>{
      const a=Math.max(x0,hole[0]),b=Math.max(y0,hole[1]),c=Math.min(x1,hole[2]),d=Math.min(y1,hole[3]);
      if(a>=c||b>=d)return [[x0,y0,x1,y1]];
      return [[x0,y0,a,y1],[c,y0,x1,y1],[a,y0,c,b],[a,d,c,y1]].filter(r=>r[2]>r[0]&&r[3]>r[1]);
    });
    for(const [x0,y0,x1,y1]of rects)rigid(door.parent,'CB1 door section',[x1-x0,y1-y0,p.depth],[(x0+x1)/2-C.center[0],(y0+y1)/2-C.center[1],door.position.z],door.material);
    door.parent.remove(door);door.geometry.dispose();
  }
  const panel = controlPanel(root, 'CB1 背板', { center: [550, 990, 895], width: C.panel[0], height: C.panel[1], backZ, schedule: SCHEDULE });
  // core 目前固定 12 個端子；本站有 13 個進線孔，另加獨立端子，不共用電源與燈號入口。
  const lastPort=panel.ports.at(-1),extraPort=[lastPort[0]+25,lastPort[1],lastPort[2]];
  panel.ports.push(extraPort);
  rigid(panel.group,'terminal 13',[23,30,22],[162.5,450,20],MAT.steelBlue);
  rigid(panel.group,'terminal entry 13',[6,3,6],[162.5,462,20],MAT.black);
  for (let i = 0; i < 13; i++) plate(panel.group, [`X1:${i + 1}`], 22, 10, [(i - 5.5) * 25, 470, 34], 0);
  plate(panel.group, ['CB1 · 220 V / 三菱 iQ-R · SIM'], 600, 38, [0, 645, 4], 0);
  const devices = new Map(panel.devices), glands = new Map();
  C.entries.forEach((e, i) => {
    const at = [550 + e.x, top, 1150 + e.z]; glands.set(e.id, at);
    const gland = entryGland(root, e.id, { ...e, at, thickness: 12 });
    // 中空接頭由 feedthroughs 逐孔檢查，不能再把其外接方盒當成實心障礙物。
    gland.userData.routingHardware = 'feedthrough';
    const p = panel.ports[i];
    panelFeed(root, `${e.id} → X1:${i + 1}`, [at.map((v,k) => k === 1 ? v + 40 : v), [at[0], top - 65, at[2]], [at[0], top - 65, p[2]], [p[0], top - 65, p[2]], p], { radius: e.wire, color:[0,1,3,4,5].includes(i)?CABLE.power:CABLE.signal });
    plate(root, [e.id], 32, 14, [at[0], top + 13, at[2] + e.hole + 4], 0);
  });
  // 主櫃、控制器與 HMI 的維修細節；風扇屬既有電盤配套。
  for (const [x, y] of [[700, 580], [1400, 450]]) {
    const cover = group(controls.root, `vent cover ${x}`); if (x === 700) cover.userData.electricalCover = true;
    const fan = cabinetFan.create({ size: 120 }); fan.root.rotation.y = -Math.PI / 2; fan.root.position.set(x, y, 1458); cover.add(fan.root); tagPart(fan, 'P-00076');
    for (let j = -4; j <= 4; j++) rigid(cover, 'filter louver', [112, 3, 5], [x, y + j * 11, 1475], MAT.alu);
    plate(cover, ['FILTER · 示意'], 110, 18, [x, y - 80, 1470], 0);
  }
  for (const y of [350, 1050]) rigid(controls.root, 'RC1 hinge', [12, 35, 10], [1115, y, 1457], MAT.alu);
  plate(controls.root, ['RC1 · NACHI FD18 / FD20 待原廠'], 460, 45, [1400, 970, 1457], 0);

  const existing = {
    RC1: controls.root.children.find(m => m.name === 'cabinet body' && m.position.x > 1100),
    HMI1: controls.panel.root, JB5: named(robot.G, 'gripper remote io'), VI1: named(robot.arm.j.j3, 'valve island'),
    BCR1: line.reader.root, LGT1: line.bars[0].root, LGT2: robot.bar.root,
    ION1: named(line.root, 'ionizer'), TL1: controls.tower.root, TL2: ngPort.tower.root,
  };
  for (const c of PLAN.components.filter(c => c.free && c.id !== 'TR1')) {
    let o;
    if (c.useExisting) {
      o = existing[c.id]; if (!o) throw new Error(`缺少既有元件 ${c.id}`);
      // 單一網格不用搬父物件：掛在本體上即可，保留原指紋。
      bodyMark(o, c, c.id === 'JB5' ? o.children.filter(m => m.name === 'remote io module')[1] : undefined);
    } else {
      const parent = c.local?.parent === 'lift carriage' ? lift.car : c.local?.parent === 'arm.j.j3' ? robot.arm.j.j3 : root;
      const at = (c.local?.at || c.at).map(v => typeof v === 'number' ? v : K.foreOff + 163);
      const face = c.face || '+Z', xFace = face.endsWith('X'), size = xFace ? [c.size[2], c.size[1], c.size[0]] : c.size;
      const dir = new THREE.Vector3(xFace ? (face[0] === '+' ? 1 : -1) : 0, 0, xFace ? 0 : (face[0] === '-' ? -1 : 1));
      const mount = new THREE.Vector3(...at).addScaledVector(dir, -size[2] / 2);
      o = electricalDevice(parent, component({ ...c, size }), mount.toArray()); o.rotation.y = xFace ? dir.x * Math.PI / 2 : dir.z < 0 ? Math.PI : 0;
      // 這兩個箱體直接鎖在本站安裝板上，不再疊一塊埋入板內的通用 DIN 鞋。
      if(['JB1B','FRL1'].includes(c.id)){const shoe=o.getObjectByName('mounting shoe');shoe.parent.remove(shoe);shoe.geometry.dispose();}
      if (c.ref) tagPart(o, c.ref);
      for (const s of c.supports || []) rigid(root, `${c.id} ${s.name}`, s.size, s.at);
    }
    devices.set(c.id, o);
  }
  // 前臂原管線沿盒側繞行，保留名稱、父物件與順序。
  const oldDress = named(robot.arm.j.j3, 'forearm dress pack');
  const temporary = new THREE.Group();
  const revised = tube(temporary, [[280,K.foreOff+138,0],[270,K.foreOff+140,-155],[480,K.foreOff+140,-155],[510,K.foreOff+148,-75],[510,K.foreOff+148,0]],14,MAT.hose);
  oldDress.geometry.dispose(); oldDress.geometry = revised.geometry;

  // 線槽逐段依提案建置；垂直槽把寬度放在世界 X，深度放在世界 Z。
  const trays = new Map();
  for (const tr of PLAN.trays) {
    const points = (tr.points || [tr.a, tr.b]).map(p=>p.map((v,k)=>k===0&&tr.id==='VP1'?1592:k===0&&tr.id==='VP7'?1555:v)), segments = [];
    const add = (pts, suffix = '', width = tr.width) => {
      for (let i = 1; i < pts.length; i++) {
        const vertical = pts[i][0] === pts[i-1][0] && pts[i][2] === pts[i-1][2];
        const g = cableTray(root, `${tr.id}${suffix}.${i}`, pts[i-1], pts[i], { width, height:tr.height });
        if(vertical) {
          // 槽底朝結構，寬邊沿 X；避免把槽寬誤當成向柱內凸出的深度。
          const x=new THREE.Vector3().fromArray(pts[i]).sub(new THREE.Vector3().fromArray(pts[i-1])).normalize();
          const y=new THREE.Vector3(0,0,-1),z=x.clone().cross(y);
          g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
        }
        g.userData.description = tr.support; segments.push(g);
      }
    };
    add(points); if (tr.branch) add(tr.branch, '-branch', tr.branchWidth); if (tr.mirror) add(tr.mirror, '-mirror');
    trays.set(tr.id, segments);
    if (tr.lead) cable(root, tr.lead.title, tr.lead.points, { radius: tr.lead.radius, color: CABLE.power });
  }
  for (const x of [200, 900]) support(root, 'OT0 roof bracket', [x,1799,900],[x,1930,840],8);
  support(root, 'OT1 fence bracket',[1560,2000,750],[1560,2055,750],8);
  support(root, 'OT1 tower bracket',[1640,2075,-500],[1560,2055,-475],8);
  for(const y of [1100,1600,2000])support(root,'VP1 side clamp',[1616,y,-540],[1612,y,-540],2);
  support(root,'VP7 upper clamp',[1640,2450,-530],[1605,2450,-530],3);
  for (const z of [-1455,1455]) for (const x of [1250,2500,3750,4500,6250,7455]) support(root, 'fence tray bracket',[x,2005,Math.sign(z)*1500],[x,2008,z],5);

  // 新定長拖鏈；舊 chain 僅移除幾何，保留同名與軌跡。
  const trough = named(scene, 'cable chain trough'); trough.parent.remove(trough);
  cableTray(root, 'CH2 trough', [1800,100,420], [4300,100,420], { width:110, height:80 });
  const chains = new Map();
  for (const id of ['CH1','CH2','CH3','CH4']) {
    const d = PLAN.carriers.find(c => c.id === id), parent = id === 'CH3' ? robot.G : id === 'CH4' ? lift.car : root;
    const make = (origin, suffix = '') => carrier(parent, id + suffix, { ...d, origin, axis:d.axisDir,...(id==='CH3'?{colors:Array(3).fill(suffix?CABLE.air:CABLE.signal)}:{}) });
    // CH4 的端座比鏈節高：下降 2 mm，避開薄拉板碳纖板底面。
    const origin=d.origin.map((v,k)=>id==='CH4'&&k===1?v-2:v);
    const c = make(origin); chains.set(id,c);
    if (d.originMirror) chains.set('CH3-air',make(d.originMirror,'-air'));
    for(const key of d.originMirror?[id,'CH3-air']:[id]) {
      let lane=0;chains.get(key).group.traverse(m=>{
        // 每格改頂點的線芯不能使用 scene 的初始剛體外框快取；路徑仍由 verify.cables 全程檢查。
        if(m.userData.routingHardware==='carrier-cable'){m.userData.deforming=true;m.name=`${key} cable lane ${++lane}`;}
      });
    }
    if(id==='CH3') for(const key of ['CH3','CH3-air']) {
      // 前端光源外側只容許 38 mm 承托面；保持拖鏈本身的寬度與半徑。
      const guide=chains.get(key).group.getObjectByName(`${key} / continuous guide`),p=guide.geometry.parameters;
      guide.geometry.dispose();guide.geometry=new THREE.BoxGeometry(p.width,p.height,38);
    }
    if (id === 'CH4') { const guide = c.group.getObjectByName('CH4 / continuous guide'); guide?.parent.remove(guide); }
    for (const b of d.brackets || []) {
      const moving=b.parent==='gripper slide';
      // 移動端立板止於端座底面 Y=98，不插進端座。
      rigid(moving?robot.slide:robot.G,`${id} bracket`,moving?[b.size[0],28,b.size[2]]:b.size,moving?[b.at[0],84,b.at[2]]:b.at,MAT.alu);
    }
  }
  const ch2Follow = group(named(scene,'robot cell'),'CH2 moving mount'); ch2Follow.userData.cableHost = false;
  rigid(ch2Follow,'CH2 upright',[60,149,8],[-77,314.5,354],MAT.alu);
  // 寬 44：地軌走到底時拖鏈直段只剩 30 mm，固定板要短於 30 mm（單側）才不會頂到開始彎曲的鏈節
  rigid(ch2Follow,'CH2 top bracket',[44,8,111],[-77,393,409.5],MAT.alu);
  cable(ch2Follow,'CH2 → robot base',[[-77,405,420],[-100,405,500],[-510,405,500],[-510,340,0],[-490,340,0]],{radius:7,color:CABLE.sleeve,clips:0});
  rigid(ch2Follow,'CH2 tail cable rail',[260,4,10],[-280,394,500],MAT.alu);
  for(const x of [-170,-390]){
    support(ch2Follow,'CH2 tail rail upright',[x,240,340],[x,390,340],3);
    support(ch2Follow,'CH2 tail rail arm',[x,390,340],[x,390,500],3);
    support(ch2Follow,'CH2 tail cable clip',[x,396,500],[x,398,500],2);
  }
  cable(robot.arm.j.j2,'DP1 upper protected section',[[0,250,105],[0,250,145],[0,970,145],[0,970,105]],{radius:7,color:CABLE.sleeve,clips:2});
  cable(robot.arm.j.j3,'DP1 forearm protected section',[[290,K.foreOff,121],[290,K.foreOff,145],[830,K.foreOff,145],[830,K.foreOff,121]],{radius:6,color:CABLE.sleeve,clips:2});
  cable(robot.arm.j.j3,'DP1 → JB4',[[290,K.foreOff,145],[290,363,145],[325.6,363,145],[325.6,363,120]],{radius:3,color:CABLE.signal,clips:2});
  // 關節內部以原廠通道接續；外部固定段沿各連桿，由線夾固定。
  robot.arm.j.j2.getObjectByName('DP1 upper protected section').userData.description='DP1 上臂外部段；關節跨接、允許扭轉角與原廠走線支架待確認';
  support(lift.root,'CH1 fixed bracket',[1760,1292,-590],[1830,1292,-590],8);
  // 接線盒的安裝座，不增加夾具重量；JB4 位於前臂。
  rigid(robot.arm.j.j3,'JB4 mounting feet',[230,8,180],[390,K.foreOff+114,0],MAT.alu);
  rigid(lift.car,'JB1B mounting plate',[160,180,6],[2085,-100,-628],MAT.alu);
  for (const x of [2800,3000]) support(root,'JB2 bracket',[x,620,-1310],[x,620,-1365],6);
  support(root,'JB3 bracket post',[5780,700,1230],[5780,700,1150],6);
  support(root,'JB3 bracket shoe',[5780,700,1150],[5793,700,1150],6);

  const scanner = safetyScanner.create({ name:'SC1', size:[150,150,150], warn:1400, stop:900 });
  scanner.root.position.set(5900,225,-750); scanner.root.rotation.y = -Math.PI/4; root.add(scanner.root); tagPart(scanner,'P-00021');
  rigid(root,'SC1 floor bracket',[80,225,80],[5900,112.5,-750]); scanner.set({zones:0});
  bodyMark(scanner.root,{id:'SC1',title:'機櫃口區域掃描器（示意）',kind:'safety',size:[150,150,150],free:true,role:'safety',model:'P-00021，型號與涵蓋待選'},scanner.body);
  for (const d of PLAN.safetyDevices) {
    if (d.id.startsWith('ES')) {
      const e=estop.create({box:{size:[70,90,40]}}); e.root.position.set(...d.at); e.root.position.z+=d.id==='ES7'?-35:13; if(d.id==='ES7')e.root.rotation.y=Math.PI; root.add(e.root); tagPart(e,'P-00080');
    }
    if (d.id==='SG1') for(const b of d.boxes.filter(b=>!b.variant||b.variant===`Type ${type}`)) rigid(root,'SG1 side guard',b.size,b.at,MAT.steelDark);
    if (d.id.startsWith('PR') || d.id==='EN1') {
      const g=group(root,d.id); g.position.set(...d.at); if(d.id==='PR2')g.rotation.y=-Math.PI/2;
      rigid(g,`${d.id} enclosure`,[45,65,25],[0,0,d.id==='PR2'?-12.5:0]);
      const front=d.id==='PR2'?-29:-16;
      rigid(g,`${d.id} button`,[22,22,8],[0,0,front],MAT.green); plate(g,[d.id],35,12,[0,22,front-5],Math.PI);
    }
    if(d.id==='SP1') {
      plate(root,['SP1 · 可拆維修板','需工具拆卸 · 螺絲不脫落'],400,80,[3125,1100,-1505],Math.PI);
      for(const x of [2545,3705])for(const y of [180,1900])rigid(root,'SP1 captive fastener',[14,14,7],[x,y,-1507],MAT.alu);
    }
  }
  support(root,'PR2 mounting foot',[2125,1100,1000],[2130,1100,1000],3);
  support(root,'EN1 mounting foot',[25,1000,550],[34,1000,550],3);
  support(root,'EN1 mounting arm',[34,1000,550],[34,1000,600],3);
  support(root,'EN1 mounting shoe',[34,1000,600],[37.5,1000,600],3);
  for(const x of [980,6400])support(root,'pre-reset mounting foot',[x,1100,x===980?747:1497],[x,1100,x===980?732.5:1452.5],3);
  // 光電改量定位後的側面，兩口各兩側、避開開口光柵與移動路徑。
  const presence = fence.root.children.filter(m=>m.name==='presence sensor');
  [[1000,500,-1430],[1000,500,-470],[6800,500,-640],[6800,500,640]].forEach((p,i)=>{presence[i].position.set(...p);presence[i].userData.signal=`DI${720+i}`;});
  for (const rack of [rack1,rack2]) for(let k=1;k<=18;k++) decal(rack.root,36,16,[-.6,levelY(type,k)+34,267],[0,-Math.PI/2,0],[`L${String(k).padStart(2,'0')}`],{color:'#e8edf2',center:true,bold:true});
  // 對照本機平台 BOM R1：兩種長距離雷射已匯入，型號仍為示意。
  for(const s of robot.sights.filter(s=>['AI402','AI403'].includes(s.id))) { tagPart(s.root,'P-00407'); s.root.userData.bomLine='2-06'; }
  for(const s of rackDock.lasers) { tagPart(s.root,'P-00418'); s.root.userData.bomLine='5-03'; }

  const beamTakeup=createBeamTakeup(robot);
  let railReads=[], timeline;
  const setTimeline=value=>{timeline=value;railReads=timeline.events.flatMap(e=>{const m=(e.label||e.action||'').match(/拉鉤勾住 L(\d+) 中軌/);return m?[{time:e.time??e.start,level:Number(m[1])}]:[];});};
  const frame = { action:'', cameraId:'CAM1', railLevel:null };
  const set = (st,t,activity) => {
    chains.get('CH1').set(-lift.car.position.y); chains.get('CH2').set(robot.root.position.x-77);
    chains.get('CH3').set(robot.slide.position.x+200); chains.get('CH3-air').set(robot.slide.position.x+200);
    chains.get('CH4').set(-(named(lift.car,'pull plate').position.x+972)); ch2Follow.position.x=robot.root.position.x;
    frame.action=activity.join('、'); frame.cameraId=automaticCamera(timeline.activity(t));
    // 放開拉鉤時原排程已清空 rl；由事件表找本次目標，倒序跳播也不依賴上一格。
    frame.railLevel=Number(st.robot.rl.split(':')[1])||railReads.findLast(e=>e.time<=t)?.level||null;
    robot.bar.set(/拉鉤勾住|放開拉鉤/.test(frame.action)?1:.15);
    beamTakeup.update();
  };
  const obstacles = () => solidMeshes(scene).filter(m => {
    for(let p=m;p;p=p.parent) if(p.userData.fx||p.userData.operatorProxy||p.userData.routingHardware||p.userData.controlPanel||p.userData.deforming) return false;
    return !m.userData.electricalWire && m.geometry.attributes.position?.count > 0;
  });
  const result = { root,panel,shell,devices,glands,trays,chains,scanner,frame,set,setTimeline,obstacles,beamTakeup,cameras:[line.cam,robot.cam],plan:PLAN };
  result.routing = installRouting(result,{scene,robot,lift,line,controls});
  refineElectricalDetails(scene);
  return result;
}
