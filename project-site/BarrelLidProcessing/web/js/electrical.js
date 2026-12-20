// 第二段：電盤、固定線槽、移動端配線。沿用第一段所有機構與座標；不建立新落地支架。
import * as THREE from 'three';
import { component, electricalDevice, robotController } from '@core/electrical/electrical-components.js';
import { cabinetShell, controlPanel, entryGland, panelFeed } from '@core/electrical/electrical-cabinet.js';
import { cable, cableTray, support, carrier, solidMeshes, CABLE } from '@core/electrical/cable-routing.js';
import { block, plate } from '@core/geom/shapes.js';
import { Y } from './spec.js';
import { MAT } from '@core/geom/materials.js';
import { tagPart } from '@core/models/parts.js';
import { ELECTRICAL as E } from './electrical-spec.js';
import { panelDetails, glandKit, junctionDetails, harnessDetails, floorCover } from './electrical-details.js';

export const SCHEDULE = E.cabinet.rows.map(r => ({ y: r.y, items: E.components.filter(c => c.row === r.row).map(component) }));
const spec = id => E.components.find(c => c.id === id);
const partIds = { PLC1: 'P-00065', IO1: 'P-00067', MC1: 'P-00066', SC1: 'P-00078', SW1: 'P-00086', VL1: 'P-00039', IPC1: 'P-00172', TB1: 'P-00226', UPS1: 'P-00077' };

export function createElectrical(scene, { cell, arm, tools }) {
  const root = new THREE.Group(); root.name = 'electrical'; scene.add(root);
  const cab = new THREE.Group(); cab.name = 'CB1'; cab.position.set(...E.cabinet.center); cab.rotation.y = -Math.PI / 2; root.add(cab);
  const shell = cabinetShell(cab, 'CB1 / 電控櫃', { center: [0, 0, 0], size: E.cabinet.size, entries: E.cabinet.entries, thickness: 20 });
  // 提案指定雙門；核心在 W600 只建單門，本站改成兩片可拆門（維修半徑各 300）。
  const singleDoor = shell.group.children.find(g => g.name.includes('removable door'));
  shell.group.remove(singleDoor);
  for (const x of [-150, 150]) {
    const door = new THREE.Group(); door.userData.electricalCover = true; shell.group.add(door);
    block(door, [292, 1670, 3], [x, -10, 248.5], MAT.alu).name = 'CB1 / split door';
    block(door, [14, 140, 16], [x < 0 ? -30 : 30, 100, 258], MAT.black);
  }
  const pocket=shell.group.children.at(-1);
  block(pocket,[222,222,4],[150,-370,244.5],MAT.steelDark);
  block(pocket,[204,268,1],[150,-340,242],MAT.alu);
  block(pocket,[220,142,3],[150,-410,239.5],MAT.black);
  const print=plate(pocket,['CB1   /   E-01','WIRING DIAGRAM'],185,65,[150,-269,240.4],Math.PI);
  if (print) print.material.side=THREE.DoubleSide;
  const panel = controlPanel(cab, 'CB1 / 控制背板', { center: [0, 170, -205], width: 560, height: 1300, backZ: -247, schedule: SCHEDULE });
  for (const [id, o] of panel.devices) if (partIds[id]) tagPart(o, partIds[id]);
  Object.assign(panel.devices.get('QS1').userData.electrical, { description: '三相 220 V 60 Hz 已確認；約 14 kVA、開關容量示意。' });
  const rc = robotController(cab, { at: [-110, -780, -240], floor: -846 });
  Object.assign(rc.userData.electrical, spec('RC1'));
  const net = (name, from, to, points, category) => {
    const g = cable(cab, name, points, {radius:2,color:category === 'ac' ? CABLE.power : CABLE.signal,clips:0,ends:false});
    g.children[0].userData.electricalWire = {from,to,points,category};
  };
  const pin = id => { const d=panel.devices.get(id), s=d.userData.electrical;
    return [d.position.x+s.size[0]*.28,170+d.position.y-s.size[1]/2-3,-190+s.size[2]*.65]; };
  // RC8A 的前方端子下引後才繞向背板；核心 controllerLeads 對此低層板會穿過機身。
  for (const [i, from] of ['QF1','SW1'].entries()) {
    const p = pin(from), x = -292 - i * 2, y = p[1]-15;
    net(`RC1 / ${i ? '網路' : '電源'}`,from,'RC1',[p,[p[0],y,p[2]],[p[0],y,-185],[x,y,-185],[x,-835,-185],[x,-835,-25],[-110,-835,-25],[-110,-830,-25]],i ? 'network' : 'ac');
  }
  const ups = electricalDevice(cab, component(spec('UPS1')), [195, -728, -240]); tagPart(ups, 'P-00077');
  block(cab, [154, 4, 404], [195, -845, -40], MAT.steelDark).name = 'UPS shelf';
  { const p=pin('QF5'),y=p[1]-15; net('UPS1 / 控制支路','QF5','UPS1',[p,[p[0],y,p[2]],[p[0],y,-185],[-278,y,-185],[-278,-700,-185],[-278,-700,175],[195,-700,175],[195,-700,164]],'ac'); }
  const setDuctView=panelDetails(cab,panel,rc,ups);
  glandKit(cab,E.cabinet.entries);
  const feedColors = [CABLE.power, CABLE.power, CABLE.power, CABLE.signal, CABLE.power, CABLE.power, CABLE.power, CABLE.signal, CABLE.power, CABLE.signal];
  const glandWorld = [];
  E.cabinet.entries.forEach((e, i) => {
    entryGland(cab, `${e.id} / ${e.use}`, { at: [e.x, 850, e.z], ...e, thickness: 20 });
    const p = panel.ports[i];
    panelFeed(cab, `${e.id} / 頂板到端子`, [[e.x, 890, e.z], [e.x, 790, e.z], [e.x, 790, p[2]], [p[0], 790, p[2]], p], { radius: e.wire, color: feedColors[i] });
    glandWorld.push([-1100 - e.z, 1840, -700 + e.x]);
  });
  // 外接盒貼在既有立座／滑座上。電氣模型原點在背面，因此先換算半深。
  const jb1 = electricalDevice(root, component(spec('JB1')), [-315, 200, -30]);
  const jb2 = electricalDevice(cell.slide.car, component(spec('JB2')), [310, 360, -310]);
  for (const jb of [jb1, jb2]) { jb.userData.cableHost = false; junctionDetails(jb); plate(jb, [jb.userData.electrical.id + ' 遠端 I/O／閥島（示意）'], 160, 30, [0, 0, jb.userData.electrical.size[2] + 5]); }
  block(root, [20, 220, 180], [-260, 200, 120], MAT.steelDark).name = 'JB1 mount';

  // 固定線槽：附蓋地槽可剖視；上方線架有櫃頂支腳與 HB1 托架。
  for (const tr of E.trays) {
    // 垂直槽的寬度沿 Z 展開，外移才能讓兩條內建線都位於 HB1 表面外。
    const ps = tr.id === 'VP1' ? [[-470,40,-855],[-470,2440,-855]]
      : tr.id === 'FD1' ? [[-470,35,-820],[-470,35,0],[-310,35,0]]
      : tr.id === 'ST1' ? [[300,120,-370],[2750,120,-370]] : tr.points || [tr.a, tr.b];
    for (let i = 1; i < ps.length; i++) {
      cableTray(root, tr.id, ps[i - 1], ps[i], { width: tr.width, height: tr.height });
      if (tr.kind === 'floorDuct') {
        const a = new THREE.Vector3(...ps[i - 1]), b = new THREE.Vector3(...ps[i]);
        if (tr.id === 'FD2') a.x += 65; // 交會口不跨壓 FD1 中間隔板。
        const lid = block(root, [a.distanceTo(b), 3, tr.width + 2], a.clone().add(b).multiplyScalar(.5).add(new THREE.Vector3(0, tr.height / 2 + 2, 0)).toArray(), MAT.steelDark);
        lid.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x); lid.userData.electricalCover = true;
        floorCover(lid,tr.id==='FD1' && i===2);
      }
    }
  }
  for (const z of [-900, -520]) support(root, 'OT0 / 櫃頂支腳', [-1050, 1800, z], [-1050, 1929, z], 10);
  support(root, 'OT1 / HB1 托架', [-510, 1929, -930], [-510, 1950, -930], 8);
  support(root, 'OT2 / 圍籬托架', [-800, 1800, -440], [-800, 1940, -440], 8);
  cableTray(root, 'OT2 / 下降', [-800, 1950, -440], [-800, 1810, -440]);
  for (const x of [400, 1100, 1800, 2500]) support(root, 'ST1 / 滑台托架', [x, 120, -350], [x, 100, -365], 5);
  for (const x of [850, 1400, 1950]) support(root, 'CH1 / 導槽托架', [x, 145, -350], [x, 150, -395], 5);
  for (const y of [500,1400,2100]) support(root, 'VP1 / 立柱槽固定座', [-470,y,-890],[-470,y,-855],3);
  for (const y of [100,300]) support(root, 'R1 / 基座線固定座', [-250,y,0],[-273,y,0],3);
  support(root, 'R1 / 頂部接線托架', [-200,400,0],[-200,438,0],4);
  for (const y of [350,850,1250]) support(root, 'HMI / 立柱線夾', [1600,y,950],[1600,y,974],3);
  for (const y of [300,900,1500]) support(root, 'LC2 / 圍籬線夾', [1378,y,580],[1390,y,530],3);
  support(root, 'HB1 / 管束供給線托架', [-65,2460,-516],[-65,2360,-450],4);

  // 櫃頂從垂直出線漸轉入線架。大線徑在槽口上方繞入，避免被 110 mm 高差限制。
  const route = (parent, name, ps, radius = 3, color = CABLE.signal) => {
    const index=glandWorld.indexOf(ps[0]);
    if (index<0) return cable(parent,name,ps,{radius,color,clips:3});
    const [x,y,z]=ps[0], R=Math.max(70,12*radius);
    const level=Math.max(1950,y+R+8);
    const tail=ps.slice(3);
    // G1 接到廠務端。G2 的接頭已與橫架同列，直接沿 X 進架。
    if (index===0) tail[0]=[-990,level,-980];
    if (index===1) tail.shift();
    const lead=new THREE.Vector3(tail[0][0]-x,0,tail[0][2]-z).normalize();
    const start=new THREE.Vector3(x,level-R,z);
    const elbow=new THREE.Curve();
    elbow.getPoint=(t,out=new THREE.Vector3())=>{
      const a=t*Math.PI/2;
      out.copy(start).addScaledVector(lead,R*(1-Math.cos(a)));
      out.y+=R*Math.sin(a);
      return out;
    };
    const exit=elbow.getPoint(1);
    tail[0]=[tail[0][0],level,tail[0][2]];
    const group=cable(parent,name,[exit.toArray(),...tail],{radius,color,clips:3,ends:false});
    const tube=group.children[0], curve=new THREE.CurvePath();
    curve.add(new THREE.LineCurve3(new THREE.Vector3(x,y,z),start));
    curve.add(elbow);
    for (const segment of tube.geometry.parameters.path.curves) curve.add(segment);
    // 外皮與檢查點共用完整路徑。入口每條線獨立繪製，避免長線跨過彎頭。
    tube.geometry.dispose();
    tube.geometry=new THREE.TubeGeometry(curve,Math.ceil(curve.getLength()/14),radius,8,false);
    const data=group.userData.cable;
    data.points=curve.getPoints(12).map(p=>p.toArray());
    data.length=curve.getLength();
    return group;
  };
  // 櫃頂接頭先垂直離開，再進 OT0；橋架沿 HB1 的外側下降。
  const trunk = (i, lane = 0) => {
    const a = glandWorld[i];
    return [a, [a[0], 1950, a[2]], [-1050, 1950, a[2]], [-1050, 1950, -930 + lane], [-550, 1950, -930 + lane], [-550, 1950, -850], [-470 + lane, 1950, -850], [-470 + lane, 35, -850]];
  };
  const slidePath = i => [...trunk(i, 12), [-458, 35, -395], [280, 35, -395], [280, 120, -365], [310, 120, -365]];
  const fencePath = i => {
    const a = glandWorld[i]; return [a, [a[0], 1950, a[2]], [-1050, 1950, a[2]], [-1050, 1950, -440], [-800, 1950, -440], [-800, 1838, -440]];
  };
  route(root, 'G1 / 廠務電源 3φ 220 V', [glandWorld[0], [-1150, 1950, -940], [-1050, 1950, -940], [-1050, 1950, -980]], 12, CABLE.power);
  plate(root, ['往廠務配電（位置示意）', '3φ 220 V 60 Hz'], 260, 65, [-1050, 2030, -980]);
  route(root, 'G2 / RC8A → 手臂基座', [...trunk(1, -12), [-482, 35, 0], [-285, 35, 0], [-285, 450, 0], [-160, 450, 0]], 11, CABLE.power);
  route(root, 'G3 / 主軸動力 → JB1', [...trunk(2, -2), [-472, 35, 120], [-380, 35, 120], [-380, 190, 120], [-370, 190, 120]], 8, CABLE.power);
  route(root, 'G4 / IPC 專用 GigE・量測 → JB1', [...trunk(3, 15), [-455, 35, 145], [-385, 35, 145], [-385, 220, 145], [-370, 220, 145]], 8);
  route(root, 'G5 / 滑台固定馬達', [...slidePath(4), [2750, 120, -365], [2860, 120, -365], [2860, 120, -100], [2860, 134, -85]], 7, CABLE.power);
  // G6 從導槽外側升高後由左接入固定端，避開底板與拖鏈回彎。
  route(root, 'G6 / CH1 固定端', [...slidePath(5), [1210,120,-365], [1250,120,-442], [1270,180,-442], [1300,174,-395], [1350,165,-395]], 9, CABLE.power);
  const wp = trunk(6, 0); wp.pop();
  route(root, 'G7 / HC1 → 焊槍懸垂管束', [...wp, [-470, 2360, -850], [-65, 2360, -450], [-25, 2360, -450], [-25,2370,-450]], 9, CABLE.power);
  route(root, 'G8 / 安全與 HMI', [...fencePath(7), [-800, 1850, 1200], [1350, 1850, 1200], [1410, 1850, 1200], [1410, 40, 1200], [1600, 40, 1200], [1600, 40, 980], [1600, 1350, 980], [1600, 1350, 950]], 6);
  route(root, 'LC2 / OSSD', [[1350, 1850, 1200], [1390, 1850, 1200], [1390, 1850, 530], [1390, 60, 530], [1370, 60, 530]], 3);
  route(root, 'DR1 / 門鎖與急停', [[650, 1850, 1200], [690, 1850, 1245], [690, 1150, 1245], [675, 1150, 1245]], 3);
  route(root, 'G9 / 集塵機動力', [...fencePath(8), [-800, 1838, 650], [-840, 1800, 650], [-840, 1000, 650], [-870, 1000, 650]], 5, CABLE.power);
  route(root, 'G10 / LC1 OSSD', [...slidePath(9), [1390, 120, -365], [1390, 120, -395], [1390, 30, -395], [1390, 30, -530], [1390, 60, -530], [1370, 60, -530]], 4);
  // 氣管：冷卻氣在洩壓閥上游分出。固定支線沿同一橋架，不穿過櫃體。
  const airTop = [[-1020, 1150, -356], [-990, 1150, -345], [-990, 1950, -345], [-1050, 1950, -440], [-1050, 1950, -930], [-550, 1950, -930], [-550, 1950, -850], [-490, 1950, -850]];
  route(root, 'FRL / 洩壓後 → JB1', [...airTop, [-490, 35, -850], [-490, 35, 100], [-380, 35, 100], [-380, 160, 100], [-370, 160, 100]], 4, CABLE.air);
  route(root, 'FRL / 冷卻氣（洩壓上游）', [...airTop, [-490, 2360, -850], [-65, 2360, -450], [-25, 2360, -450],[-25,2370,-450]], 4, CABLE.air);
  // 橋架之間的短跨接與垂直線沿既有表面加固定服務導軌，不另設落地柱。
  for (const [name, a, b] of [
    ['HB1 橋架連接', [-550,1950,-930], [-550,1950,-850]],
    ['HB1 橋架轉接', [-550,1950,-850], [-470,1950,-850]],
    ['滑台地槽上升', [280,20,-395], [280,120,-365]],
    ['馬達尾端線槽', [2750,120,-365], [2860,120,-100]],
    ['HMI 地槽', [1410,40,1200], [1600,40,1200]],
    ['HMI 地槽轉接', [1600,40,1200], [1600,40,980]],
    ['LC1 地槽', [1390,30,-395], [1390,30,-530]],
    ['氣管櫃側導軌', [-990,1150,-345], [-990,1950,-345]],
    ['HB1 吊臂線槽', [-470,2400,-850], [-65,2400,-450]],
  ]) cableTray(root, name, a, b, { width: 34, height: 16 });

  // 滑座出鏈後沿側緣進 JB2，再分支至旋轉台馬達；端頭只插入接頭數 mm。
  route(cell.slide.car, 'CH1 / 移動端 → JB2', [[0,285,-395], [0,315,-395], [310,315,-395], [310,360,-340], [310,360,-322]], 5);
  route(cell.slide.car, 'JB2 / 旋轉台馬達', [[310,330,-310], [310,315,-340], [-320,315,-340], [-320,345,-90], [-320,345,-75]], 4, CABLE.power);
  cableTray(cell.slide.car, 'JB2 / 滑座邊線槽', [-325,315,-340], [325,315,-340], { width: 30, height: 16 });
  route(cell.slide.car, 'JB2 / 旋轉台內部通道入口', [[275,360,-210],[270,360,-210],[270,360,-100]], 3);
  plate(cell.slide.car, ['中空內部通道／扭轉線（未展開，示意）'], 260, 28, [280,405,-180], Math.PI/2);
  // 軸內穿線不穿畫實體外殼；入口與出口分開示意，內部空間及扭轉壽命待旋轉台 CAD 確認。
  route(cell.slide.rot, '治具 / 內部通道出口 → BL1', [[0,28,0],[80,28,0],[80,28,-405],[0,28,-405]], 3);

  // 手臂 core 已有上臂與前臂保護段；工具線接到快換接點，關節內部通路為示意。
  route(arm.tool, 'QC / 手臂側訊號模組', [[0,57,-20],[0,57,14]], 3);
  const vision = tools.list.vision;
  route(vision.root, 'CAM1 / GigE＋觸發 → QC', [[0,0,82],[0,35,82],[0,57,82],[0,57,50]], 3);
  route(vision.root, 'CAM1 / 環形光頻閃', [[0,57,50],[0,57,60],[0,55,175],[0,50,182]], 2);
  route(vision.root, 'CAM1 / 雷射與渦電流屏蔽線', [[0,57,50],[0,30,85],[-70,30,85],[-70,30,144],[-70,22,144]], 2);
  // 背光盤升降同樣使用定長拖鏈。裝在治具內側，讓開插管與兩支升降氣缸。
  const lift = carrier(cell.slide.rot, 'BL1 / 升降拖鏈', { origin: [0, 0, -405], axis: [0,-1,0], rise: [1,0,0], fixed: -175, min: -265, max: -65, radius: 16, width: 12 });
  support(cell.slide.rot, 'BL1 / 拖鏈支架', [0,20,-380],[0,20,-405],5);
  support(cell.slide.rot, 'BL1 / 固定端立架', [0,20,-405],[0,175,-405],5);
  route(cell.slide.rot, 'BL1 / 治具固定線', [[0,30,-405],[0,175,-405]], 3);
  const bl = cell.slide.rot.getObjectByName('backlight');
  route(bl, 'BL1 / 拖鏈移動端 → 背光盤', [[32,12,-405],[32,12,-330],[32,12,-290]], 3);
  support(bl, 'BL1 / 移動端支架', [32,12,-282],[32,12,-405],4);
  for (const g of [cell.slide.car, cell.slide.rot, vision.root]) g.userData.cableHost = false;
  harnessDetails(root,arm);
  const obstacles = () => {
    const roots = ['robot','tools','slide','lid','pipes','tool-rack','pipe-rack','dust-collector','hose-boom','fence','door','hmi-stand','cabinet','light-curtain','crane'];
    return [...roots.flatMap(n => { const o = scene.getObjectByName(n); return o ? solidMeshes(o) : []; }), ...solidMeshes(shell.group)]
      .filter(m => !m.userData.fx && !m.material?.transparent && !m.userData.electricalCover);
  };
  const band=new THREE.Mesh(new THREE.RingGeometry(145,255,128),
    new THREE.MeshBasicMaterial({color:0x149cc7,transparent:true,opacity:.22,depthWrite:false}));
  band.rotation.x=-Math.PI/2; band.userData.fx=true;
  root.add(band);
  const halo=new THREE.Mesh(new THREE.RingGeometry(25,54,64),
    new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.54,side:THREE.DoubleSide,depthWrite:false,blending:THREE.AdditiveBlending}));
  halo.userData.fx=true; halo.position.z=191.5; vision.root.add(halo);
  const diffuser = cell.slide.rot.getObjectByName('backlight-diffuser');
  let liftCoordinate = NaN;
  return { root, panel, shell, band, setDuctView, camera: vision.cam, obstacles, set(s) {
    // 停在同一高度時沿用已算好的鏈節及線材；升降、倒序與跳播仍使用原公式。
    const coordinate = -65 - 200 * s.back;
    if (coordinate !== liftCoordinate) { lift.set(coordinate); liftCoordinate = coordinate; }
    const capture = s.tool === 'vision' && ['capture', 'scan', 'scan-result'].includes(s.mode);
    band.position.set(s.slide,Y.top+.65,0);
    band.visible = capture && s.mode!=='capture';
    halo.visible = capture && !s.light;
    vision.ring.set({light:capture && !s.light ? 1 : 0});
    diffuser.material.emissiveIntensity = .05 + (capture && s.light ? 1.6 : 0);
  } };
}
