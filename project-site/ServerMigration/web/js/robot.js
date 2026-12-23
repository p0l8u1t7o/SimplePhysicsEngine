// C 站：NACHI SRA166（core 模型 core/models/robots/nachi-sra166.js）＋ 1.3 m 地軌＋上機夾具。
// 夾具座標 G：原點＝伺服器前面板中心（2U 高度中心），+X 往機櫃，Y 往上；夾具和伺服器全程不轉身（姿態目標＝單位四元數）。
//   法蘭在 G (−300, 220)，楔形轉接板 27°（法蘭軸往 +X 仰 27°）：J5 中心約在 G (−500, 118)。
// 夾具本體上偏（在伺服器頂面以上），伺服器底下只有托板與三段伸縮支撐梁；所有接觸面是軟材質（已拍板第 3 項）：
//   基準墊 ESD POM（推墊、基準側側夾）、ESD UHMW-PE（托板）；保護墊靜電消散型 PU（活動側側夾、支撐梁尖端、撥爪、關把手撥銷）。
// 動作件：滑座（托板＋側夾臂＋拉鉤，行程 400）、支撐梁、側夾開合、拉扣撥爪（扣住／拉住／外退）、中軌拉鉤、關把手撥爪 × 2。
import * as THREE from 'three';
import { createArm, K, LIMITS, SPEED, JOINTS, RATING, limitHits } from '@core/models/robots/nachi-sra166.js';
import { loadCell } from '@core/models/motion.js';
import { boxSensor } from '@core/models/sensors.js';
import { barLight } from '@core/models/lights.js';
import { create as createCamera } from '@core/models/camera.js';
import { tagPart } from '@core/models/parts.js';
import { block, cylinder, tube } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { SOFT } from './cell.js';
import { RAIL, GRIP, JB5, SERVER, trayLift } from './layout.js';

export { K, LIMITS, SPEED, JOINTS, RATING, limitHits };
const D2R = Math.PI / 180;
const FLOAT_MAT = new THREE.MeshStandardMaterial({ color: 0x287c85, metalness: .42, roughness: .34 });
const FORCE_MAT = [0xf2b647, 0x66b8ff].map(color => new THREE.MeshStandardMaterial({ color, metalness: .28, roughness: .38 }));
const GRIP_MAT = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: .6, roughness: .35 });   // 鋁合金夾具本體
const LENS = new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: .25, metalness: .1 });          // 雷射與光電的鏡頭窗（看得出光束方向）
// 中軌拉鉤指（滑座伸出時的 X）、放下時 Y 30～62、抬起時 Y 100～132
export const HOOK = { x: [342, 350], z: [228, 240], up: 70 };

// cell：手臂 root 掛的容器群組（不動、位置 0）。不要直接掛 scene：干涉檢查會把「安裝它的設備」當成整個場景，手臂底座和所有固定件都不比
export function createRobot(scene, { cell = scene } = {}) {
  // ---------------------------------------------------------------- 地軌（P-00371 示意；滑座跟著手臂 root 走）
  const rail = new THREE.Group(); rail.name = 'robot rail'; scene.add(rail);
  const L = RAIL.x1 - RAIL.x0, cx = (RAIL.x0 + RAIL.x1) / 2;
  block(rail, [L, 60, 900], [cx, 30, 0], MAT.steelDark).name = 'rail bed';
  for (const s of [-1, 1]) {
    const g = block(rail, [L - 60, 20, 40], [cx, 70, s * 280], MAT.steel); g.name = 'rail guide'; g.userData.guide = 'robot-rail';
  }
  block(rail, [L - 200, 20, 30], [cx, 70, -200], MAT.steel).name = 'rail rack gear';
  // 端擋左右各一塊（Z ±(214～250)、頂 Y 120，擋滑座板）：中間讓出夾具——插入 L1 起點時托板樑底面 Y 109，X 從 4285 起、Z 到 ±190
  for (const x of [RAIL.x0 + 30, RAIL.x1 - 30]) for (const s of [-1, 1]) block(rail, [60, 60, 36], [x, 90, s * 232], MAT.yellow).name = 'rail end stop';
  block(rail, [L - 100, 80, 110], [cx, 100, 395], MAT.steelDark).name = 'cable chain trough';      // 拖鏈槽（P-00375）：+Z 側、z 340～450
  // 第二段由 CH2 畫實體拖鏈；保留第一段同名參考點與 setBase 的原有軌跡。
  const chain = new THREE.Object3D(); chain.position.set(cx,155,395); chain.name='cable chain run'; rail.add(chain);

  // ---------------------------------------------------------------- 手臂（root 掛在不動的容器群組：IK 初始解用 root.position，容器在原點所以等於世界座標）
  const arm = createArm({ name: 'robot' });
  arm.root.position.set(RAIL.min, RAIL.top, RAIL.z); cell.add(arm.root);
  tagPart(arm.root, 'P-00370');
  const car = new THREE.Group(); car.name = 'rail carriage'; car.userData.on = 'robot-rail'; arm.root.add(car);
  block(car, [1100, 90, 640], [-37, -45, 0], MAT.steelBlue).name = 'rail carriage plate';
  for (const x of [-450, 380]) for (const s of [-1, 1]) block(car, [140, 30, 60], [x, -105, s * 280], MAT.steelDark).name = 'rail carriage block';
  // 地軌外部軸伺服＋減速機（P-00372，示意）：坐在滑座 −Z 側伸出的托架上、底座前段（局部 X 210～390、Z −530～−380、世界 Y 130～290），
  //   輸出小齒輪往內嚙合 z −200 的齒條。避開：底座底板（Z ±350）、J1 旋轉件（局部 Y ≥ 272、半徑 ≤ 345 的減速機環）、
  //   塔架封板（x ≤ 2199）、滾筒線內側樑（z −600）；托架底面和滑座底面齊平（世界 Y 110），離導軌頂（Y 80）30
  block(car, [180, 160, 150], [300, 10, -455], MAT.black).name = 'rail axis motor';
  block(car, [180, 20, 220], [300, -80, -430], MAT.steelDark).name = 'rail axis motor bracket';
  // 前臂閥島（P-00378）與夾具管線：管線從閥島沿手腕外側到夾具本體（懸垂段另用 rope 物理看下垂量）
  const fy = K.foreOff + 118;
  block(arm.j.j3, [260, 60, 120], [640, fy + 30, 0], MAT.steelBlue).name = 'valve island';
  for (let i = 0; i < 6; i++) block(arm.j.j3, [24, 18, 18], [530 + i * 40, fy + 69, 30], MAT.black).name = 'valve island valve';
  tube(arm.j.j3, [[280, fy + 20, 0], [450, fy + 30, 0], [510, fy + 30, 0]], 14, MAT.hose).name = 'forearm dress pack';

  // ---------------------------------------------------------------- 夾具
  const tool = new THREE.Group(); tool.name = 'gripper mount'; arm.flange.add(tool);
  tool.position.set(167.4, -332.2, 0); tool.rotation.z = -GRIP.wedge * D2R;                        // G 原點在法蘭座標 (167.4, −332.2)
  const tcp = new THREE.Object3D(); tcp.name = 'tcp'; tool.add(tcp);
  const G = new THREE.Group(); G.name = 'gripper'; tool.add(G);
  const [fx, fyG] = GRIP.flange, dir = new THREE.Vector2(Math.cos(GRIP.wedge * D2R), Math.sin(GRIP.wedge * D2R));
  // 楔形轉接板（法蘭面 27°）＋本體
  const wedge = cylinder(G, 95, 34, [fx + dir.x * 17, fyG + dir.y * 17, 0], MAT.steelDark, 'x', 32); wedge.rotation.z = Math.PI / 2 + GRIP.wedge * D2R; wedge.name = 'wedge adapter';   // 圓柱預設軸向 Y：先轉 90° 到 X，再仰 27°（盤面貼法蘭）
  // 圓盤下緣已貼進本體背面，只有上半和本體之間有楔形空隙：補強塊填在這裡（Y 218～265），再往下會插進 J6 法蘭（半徑 71）
  block(G, [60, 47, 170], [-268, 241.5, 0], MAT.steelDark).name = 'wedge adapter block';
  block(G, [170, 180, 400], [-175, 160, 0], GRIP_MAT).name = 'gripper body';
  // 夾具 I/O 盒 JB5（P-00380：IP67 遠端 I/O 模組 × 3，立放、沿 X 並排）＋底板；尺寸在 layout.js 的 JB5，頂面是懸垂線的線尾
  const jb5 = new THREE.Group(); jb5.name = 'gripper remote io'; jb5.position.set(...JB5.at); G.add(jb5);
  const [mt, mh, ml] = JB5.module, jbBot = -JB5.size[1] / 2;
  for (const s of [-1, 1]) block(jb5, [JB5.size[0], 2.5, 40], [0, jbBot + .75, s * 95], MAT.steelDark).name = 'remote io base';     // 固定條 × 2，Y 250～252.5：貼在本體頂面
  for (const i of [-1, 0, 1]) {
    const x = i * JB5.pitch, y = JB5.size[1] / 2 - mh / 2;
    block(jb5, [mt, mh, ml], [x, y, 0], MAT.steelBlue).name = 'remote io module';
    block(jb5, [2, mh - 12, ml - 16], [x + mt / 2 + 1, y, 0], MAT.black).name = 'remote io port face';                             // M12 接頭面朝側面（+X）
    for (let k = 0; k < 4; k++) block(jb5, [2, 5, 24], [x + mt / 2 + 2.5, y + 14, -81 + k * 54], MAT.green).name = 'remote io led';   // 狀態燈，嵌在接頭面上
  }
  // 滑座導軌（本體兩側往前伸到 X −650，避開手腕 Z ±124）＋滑座無桿缸（行程 400）＋氣管
  //   無桿缸裝在導軌正下方（Y 26～50）：導軌上方 Y 92 以上會碰到手腕 J5 外殼；前端停在 X −140，讓開停放位的關把手撥銷（X 約 −111）
  for (const s of [-1, 1]) {
    block(G, [170, 20, 50], [-175, 80, s * 225], GRIP_MAT).name = 'slide rail bracket';
    const r = block(G, [560, 20, 30], [-370, 80, s * 265], MAT.steel); r.name = 'slide rail'; r.userData.guide = 'gripper-slide';
    const c = block(G, [500, 24, 24], [-390, 38, s * 265], MAT.steelBlue); c.name = 'slide rodless cylinder'; c.userData.guide = 'gripper-slide';   // X −640～−140
    for (const x of [-646, -134]) block(G, [12, 30, 30], [x, 38, s * 265], MAT.steelDark).name = 'slide cylinder end cap';
    block(G, [20, 18, 30], [-134, 61, s * 265], MAT.steelDark).name = 'slide cylinder bracket';               // 前端蓋吊在導軌下
    // 氣管：JB5 旁的集管座（本體頂面）→ 本體側面 → 導軌座上的接頭（亮＝伸出、黑＝收回）
    //   +Z 側面裝相機（接頭到 X −191）與條形光（X 到 −210）：這一側的管往後移，從它們後面通過
    const px = s < 0 ? -155 : -231;
    block(G, [50, 12, 20], [px, 256, s * 147], MAT.steelDark).name = 'gripper air port';                      // Y 250～262、Z ±(137～157)
    tube(G, [[px + 12, 256, s * 156], [px + 12, 261, s * 180], [px + 11, 254, s * 203], [px + 10, 200, s * 204.5], [px + 10, 120, s * 212], [px + 10, 96, s * 232]], 4, MAT.hose).name = 'gripper air hose';
    tube(G, [[px - 12, 256, s * 156], [px - 12, 261, s * 180], [px - 11, 254, s * 203], [px - 11, 200, s * 204.5], [px - 11, 120, s * 212], [px - 11, 96, s * 232]], 4, MAT.black).name = 'gripper air hose';
  }
  // 浮動推送座＋荷重元（P-00376 示意：用圓柱荷重元模型）＋ESD POM 推墊
  const cells = [-1, 1].map(s => {
    const c = loadCell.create({ r: 28, h: 30, material: FORCE_MAT[s < 0 ? 0 : 1] }); c.root.position.set(-75, 150, s * 120); c.root.rotation.z = Math.PI / 2; G.add(c.root); tagPart(c, 'P-00376'); return c;
  });
  // 推板（X −60～−40）讓開關把手撥爪的掃掠範圍（撥爪繞 G (−7, ±235) 擺 0～100°：撥桿 Y 46～50、半徑到 111；撥銷 Y −40～46、半徑 105～113）：
  //   上板 Y 60～250 全寬（Z ±190，在撥桿之上 10）；下半只留中央腹板 Z ±116（撥銷外圈之外）。
  //   推墊（Z ±155～185，承壓面不變）在撥銷內圈以內：推墊座經前方薄橋（X −10.5～−8，在撥銷關閉位 X ≤ −16 之前；頂面 39 在撥桿底 46 之下）與腹板前伸段接回中央腹板
  block(G, [20, 190, 380], [-50, 155, 0], FLOAT_MAT).name = 'push float plate';
  block(G, [20, 65, 232], [-50, 27.5, 0], GRIP_MAT).name = 'push float plate web';
  for (const s of [-1, 1]) {
    block(G, [32.5, 13, 10], [-26.25, 32.5, s * 111], GRIP_MAT).name = 'push pad web arm';             // X −42.5～−10、Y 26～39、Z ±(106～116)
    block(G, [2.5, 44, 40], [-9.25, 17, s * 136], GRIP_MAT).name = 'push pad bridge';                  // X −10.5～−8、Y −5～39（撥桿底 46 之下 7）、Z ±(116～156)
    block(G, [32, 30, 30], [-24, 10, s * 170], GRIP_MAT).name = 'push pad seat';
    block(G, [8, 30, 30], [-4, 10, s * 170], SOFT.pom).name = 'push pad pom';
  }
  // 量測：中軌雷射 × 2（P-00281）、位置雷射 × 4（P-00382：AI410 在這裡，AI411～AI413 在滑座上）、把手齊平感測 × 2（P-00383）、相機（P-00132）＋條形光（P-00379）
  //   sensor()：盒型機身＋鏡頭窗；at＝機身中心、size＝機身（X、Y、Z）、axis／dir＝光束方向、lens＝鏡頭在發光面上的偏移。
  //   sights：每支的光束起點（發光面）與方向，tools/verify.mjs 用射線查「看不看得到對象」
  const sights = [];
  //   fold：光束先打反射鏡、再轉往這個方向（正向）
  const sensor = (id, parent, { size, at, axis, dir, lens = [0, 0, 0], ledY, part, fold = null }) => {
    const l = boxSensor.create({ w: size[0], h: size[1], d: size[2], ...(ledY === undefined ? {} : { ledY }) }); l.root.position.set(...at); parent.add(l.root); tagPart(l, part);
    const k = 'xyz'.indexOf(axis), o = [...lens]; o[k] = dir * size[k] / 2;
    const win = [8, 8, 8], pos = [...o]; win[k] = 2; pos[k] += dir * .5;
    block(l.root, win, pos, LENS).name = 'sensor lens';
    sights.push({ id, root: l.root, origin: new THREE.Vector3(...o), dir: new THREE.Vector3().setComponent(k, dir), fold: fold && new THREE.Vector3().setComponent('xyz'.indexOf(fold), 1) });
    return l;
  };
  // 中軌雷射（AI402、AI403）：在「放開拉鉤、確認中軌伸出量」時沿 +X 正對中軌前端（這時在 X 332、Z ±(243～248.5)、Y ±18），鏡頭 X −68、距離 400。
  //   機身放在關把手撥銷圈以內（圓心 (−7, ±235)、撥銷內緣半徑 104）、撥桿（Y 46～50）以下、1U 把手（到 Y −7）以上；
  //   支架從滑座導軌前端往前、再從撥桿停放位（100°）外側垂下來：Z ±(266～276) 在撥桿和張開的側夾墊（Z 282.5 起）之間。
  //   滑座只在側夾張開時移動，夾墊與側夾臂從支架外側通過；鏡頭往後移到 X −75 以後離撥銷 < 8，X −90 以後會被撥銷打到
  for (const s of [-1, 1]) {
    block(G, [30, 16, 10], [-75, 80, s * 271], GRIP_MAT).name = 'rail laser arm';                            // X −90～−60、接導軌前端面（X −90）
    block(G, [36, 82, 10], [-42, 47, s * 271], GRIP_MAT).name = 'rail laser hanger';                         // X −60～−24、Y 6～88
    block(G, [66, 28, 10], [-57, 20, s * 261], GRIP_MAT).name = 'rail laser holder';                         // X −90～−24、Y 6～34、Z ±(256～266)
    sensor(s < 0 ? 'AI402' : 'AI403', G, { size: [26, 36, 20], at: [-81, 20, s * 246], axis: 'x', dir: 1, lens: [0, -12, 0], part: 'P-00281' });   // Y 2～38、光軸 Y 8
  }
  // 位置雷射 AI410（X 前面板）：貼在 −Z 側（基準側）推墊座外側，沿 +X 看前面板 Y 8、Z −199，距離 30；1U 的前面板（Y ±22）也打得到，避開 +Z 側的指示燈
  block(G, [46, 20, 4], [-35, 10, -187], GRIP_MAT).name = 'position laser bracket';                          // X −58～−12、Z −189～−185（推墊座外側面）
  sensor('AI410', G, { size: [30, 26, 20], at: [-45, 12, -199], axis: 'x', dir: 1, lens: [0, -4, 0], part: 'P-00382' });   // X −60～−30、Y −1～25
  // 把手齊平感測（DI430、DI431）：距離設定型，沿 +X 看把手端部勾片的前面。機身前端 X −62、光軸 Z ±118、Y＝把手高度（2U −30、1U −14，和托板一起換位）。
  //   關到底時勾片前面在 X −21（距離 41）、端部前移 3 mm 時 38、開約 18° 以上勾片離開光軸、打到前面板（60 以上），視窗 41 ± 2 就分得出來。
  //   機身寬 10（Z ±(113～123)）：離勾片掃掠圈（半徑 121.3）3.5、離撥銷掃掠圈（113.3）11。支架從中央腹板背面垂下、夾在機身內側
  for (const s of [-1, 1]) {
    const fy = SERVER.handle.y;
    block(G, [6, 26 - (fy - 7), 12], [-63, (26 + fy - 7) / 2, s * 107], GRIP_MAT).name = 'flush sensor bracket';   // X −66～−60（腹板背面）、Z ±(101～113)
    block(G, [12, 14, 6], [-72, fy, s * 110], GRIP_MAT).name = 'flush sensor arm';                                // X −78～−66、機身內側面 Z ±113
    sensor(s < 0 ? 'DI430' : 'DI431', G, { size: [16, 14, 10], at: [-70, fy, s * 118], axis: 'x', dir: 1, ledY: -8, part: 'P-00383' });
  }
  const cam = createCamera({ sensorW: 7.07, sensorH: 8.45, focal: 8, ring: 0, body: 40, lensD: 28, lensL: 30 });
  cam.root.position.set(-95, 200, 225);
  cam.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,0,1),new THREE.Vector3(-1,0,0),new THREE.Vector3(0,-1,0)));
  G.add(cam.root); tagPart(cam, 'P-00132');
  const bar = barLight.create({ length: 120, axis: 'x', w: 40, h: 30, lensW: 34 }); bar.root.position.set(-150, 165, 230); G.add(bar.root); tagPart(bar, 'P-00379');
  // 關把手撥爪 × 2：擺動軸與把手樞軸同軸（G (−7, ±235)），撥銷（PU 套）在半徑 108、超前把手 3 mm
  const closers = [-1, 1].map(s => {
    // 推到底時擺動缸在機櫃立柱面內：Y 58～98 卡在本層中軌勾片（Y ≤ 56）與上一層中軌（Y ≥ 100.8，Type B 層距 118.8）之間；
    // 支架只在 Z ±(190～226)，不伸到中軌（Z ±243 以外）
    block(G, [50, 10, 36], [-15, 104, s * 208], GRIP_MAT).name = 'closer bracket';                       // Z ±(190～226)：讓抬起的拉鉤指（Z 228～240）通過
    cylinder(G, 12, 40, [-7, 78, s * 235], MAT.black, 'y', 16).name = 'closer actuator';                 // Z ±(223～247)：讓開拉鉤桿
    const g = new THREE.Group(); g.name = 'closer arm'; g.userData.cableHost = false; g.position.set(-7, 0, s * 235); G.add(g);
    cylinder(g, 6, 11, [0, 51.5, 0], MAT.steel, 'y', 12).name = 'closer shaft';
    block(g, [12, 4, 112], [-9, 48, -s * 54], GRIP_MAT).name = 'closer arm bar';
    // 撥銷下端：2U 到 Y −40；1U 托板上移，下端改到 −20（在托板頂面 −22.2 上方，仍蓋住把手高度帶 −21～−7）
    const pinLo = Math.max(-40, -SERVER.H / 2 + 2.2);
    block(g, [8, 46 - pinLo, 8], [-13, (46 + pinLo) / 2, -s * 108], SOFT.pu).name = 'closer pin pu';
    return { g, s };
  });

  // ---- 滑座：托板、側夾臂、拉扣撥爪、中軌拉鉤（offset：伸出 0、收回 −400）
  const slide = new THREE.Group(); slide.name = 'gripper slide'; slide.userData.on = 'gripper-slide'; slide.userData.cableHost = false; G.add(slide);
  // 托板與支撐梁：頂面對齊伺服器底面。1U 時整組上移 trayLift()（托板吊架 2 個孔位，換型時人工換位）
  const ty = trayLift(), bot = -SERVER.H2U / 2 + ty;                                                     // 托板頂面＝伺服器底面（夾具座標）
  for (const s of [-1, 1]) {
    // 滑塊 × 2／側（X −235～−195、−190～−150）：伸出到底時前滑塊離無桿缸前端缸座（X −144～−124）6 mm；收回時後滑塊（X −635）仍在導軌內、離後端蓋 5 mm
    for (const x of [-215, -170]) block(slide, [40, 18, 50], [x, 61, s * 265], MAT.steelDark).name = 'slide carriage';
    block(slide, [50, 29, 32], [-185, 36.5, s * 265], MAT.steelDark).name = 'slide cylinder carriage';   // 無桿缸滑塊（包住缸體 Y 22～51，接滑座滑塊）
    block(slide, [20, 16, 70], [-207, 58, s * 245], GRIP_MAT).name = 'slide cross beam';                 // X −217～−197、Z ±(210～280)、Y 50～66（端面、頂面都和滑塊錯開 ≥ 2 mm）：收回時讓開手腕叉
    block(slide, [20, 99.45, 20], [-205, .275, s * 200], GRIP_MAT).name = 'tray hanger';                  // Y −49.45～50（2 個孔位），Z ±(190～210) 避開手腕
    block(slide, [415, 16.55, 60], [-7.5, bot - 13.275, s * 160], GRIP_MAT).name = 'tray beam';
    block(slide, [200, 5, 60], [100, bot - 2.5, s * 160], SOFT.uhmw).name = 'tray pad uhmw';               // 頂面＝伺服器底面
  }
  block(slide, [20, 16.55, 260], [-205, -57.725, 0], GRIP_MAT).name = 'tray cross brace';                // 吊架下端橫撐不隨換型移動（收回時要在手腕叉下方）
  // 位置雷射 AI412（Y 前端底面）：掛在 −Z 側托板樑內側面，往上看伺服器底面 X 20，距離 28。
  //   往下的深度（底面下 50）受「過去 B2 途中從頂升中的伺服器上方通過」限制：X 24 處只容許 55（Type B）；X 2～24 離 B2 第一根支撐條（X 40～76）16
  block(slide, [22, 43, 6], [13, bot - 28.5, -127], GRIP_MAT).name = 'position laser bracket';               // Z −130～−124、底面下 7～50
  sensor('AI412', slide, { size: [22, 22, 24], at: [13, bot - 39, -112], axis: 'y', dir: 1, lens: [7, 0, 0], part: 'P-00382' });   // 底面下 28～50
  // 三段伸縮支撐梁（Z ±40，寬 80／66／52；套疊式：收回 200、伸出 600）。梁頂在底面下 3.55，只有尖端 PU 墊頂到伺服器底面；
  // 收回時整組在 X −400～−170，手腕轉動時低到 G Y −55 左右，所以梁不往 X 0 後方延伸
  const b1m = block(slide, [200, 20, 80], [100, bot - 13.55, 0], GRIP_MAT); b1m.name = 'support beam 1'; b1m.userData.guide = 'beam-12';   // X 0～200
  const beam2 = new THREE.Group(); beam2.name = 'support beam stage 2'; beam2.userData.cableHost = false; beam2.userData.on = 'beam-12'; slide.add(beam2);
  const b2m = block(beam2, [200, 16, 66], [100, bot - 13.55, 0], GRIP_MAT); b2m.name = 'support beam 2'; b2m.userData.guide = 'beam-23';
  const beam3 = new THREE.Group(); beam3.name = 'support beam stage 3'; beam3.userData.cableHost = false; beam3.userData.on = 'beam-23'; slide.add(beam3);
  block(beam3, [230, 12, 52], [115, bot - 13.55, 0], GRIP_MAT).name = 'support beam 3';                   // X 0～230（前端多出 30 放 PU 墊）
  block(beam3, [28, 7.55, 52], [216, bot - 3.775, 0], SOFT.pu).name = 'support beam tip pu';              // X 202～230，頂到伺服器底面
  // 位置雷射 AI413（Y 尾端底面）：裝在支撐梁最前端 −Z 側（跟第 3 段伸縮；梁伸出時量伺服器 X 617，和 AI412 的基線 597）。
  //   過去 B2 途中這裡離頂升中的伺服器頂面最近，往下只容許約 26（Type B），放不下直立的感測器：機身橫躺（光束沿 +Z），經 45° 反射鏡往上，光程約 25.4（鏡面厚 1.5）。
  //   全部在底面下 20.5 以內；Z −72 以內不碰 B2 支撐條（Z ±80 以外）；X 206 以後，梁收回時離第 1 段前端（X 200）6
  block(beam3, [24, 12.5, 2], [218, bot - 14.25, -27], GRIP_MAT).name = 'position laser bracket';            // 貼第 3 段側面（Z −26）、底面下 8～20.5
  block(beam3, [24, 1.5, 44], [218, bot - 19.75, -50], GRIP_MAT).name = 'position laser plate';              // Z −72～−28、底面下 19～20.5
  const mirror = block(beam3, [20, 1.5, 14], [217, bot - 12.5, -36], MAT.chrome); mirror.rotation.x = -Math.PI / 4; mirror.name = 'position laser mirror';
  sensor('AI413', beam3, { size: [22, 14, 22], at: [217, bot - 12, -61], axis: 'z', dir: 1, ledY: 6.5, part: 'P-00382', fold: 'y' });   // Z −72～−50、底面下 5～19（指示燈嵌在頂面，只凸出 0.5）
  // 側夾臂（Z ±(300～330)）：框架式（上樑、下樑、後立柱、中立柱、前立柱），從外側看得到夾墊、藍色拉扣與撥爪。
  // 夾墊：−Z 基準側 ESD POM、+Z 活動側 PU，只壓側面前段掛耳支架（X 20～110）
  const arms = [-1, 1].map(s => {
    const g = new THREE.Group(); g.name = 'clamp arm'; g.userData.cableHost = false; slide.add(g);
    block(g, [595, 20, 30], [82.5, 82, s * 315], GRIP_MAT).name = 'clamp arm top beam';                   // Y 72～92
    block(g, [360, 16, 30], [200, -32, s * 315], GRIP_MAT).name = 'clamp arm lower beam';                 // X 20～380、Y −40～−24
    for (const [x, w] of [[35, 30], [170, 20], [310, 20]]) block(g, [w, 96, 30], [x, 24, s * 315], GRIP_MAT).name = 'clamp arm post';   // 後、中、前立柱
    block(g, [70, 36, 48], [65, 0, s * 276], GRIP_MAT).name = 'clamp pad holder';                        // 比夾墊小一圈：從臂外側看得到軟墊邊緣
    block(g, [90, 60, 9.5], [65, 0, s * 247.25], s < 0 ? SOFT.pom : SOFT.pu).name = s < 0 ? 'clamp pad pom' : 'clamp pad pu';
    // 側夾缸（AirTAC 缸徑 20、行程 40）：裝在滑座橫梁外端，桿頭推側夾臂上樑
    cylinder(slide, 16, 20, [-205, 59.5, s * 290], MAT.black, 'z', 16).name = 'clamp cylinder';
    // 拉扣撥爪：X 滑台（往前拉 15，固定在側夾臂）＋外退缸（Z 外退 25）＋撥爪（隨滑台與外退缸動）
    // 滑台 X 342～380（和撥爪前緣齊平）：滑座收回 400 後所有零件都在前面板之後 ≥ 20 mm；吊桿往前拉 15 時仍在滑台範圍內
    block(g, [38, 10, 30], [361, 48, s * 287], MAT.steelDark).name = 'latch claw slide';                  // Y 43～53
    cylinder(g, 7, 28, [372, 62, s * 287], MAT.black, 'z', 12).name = 'latch claw out cylinder';         // Y 55～69
    const claw = new THREE.Group(); claw.name = 'latch claw'; claw.userData.cableHost = false; g.add(claw);
    block(claw, [14, 20, 32], [373, 0, s * 259], SOFT.pu).name = 'latch claw pu';
    block(claw, [12, 20, 22], [372, 0, s * 287], MAT.steelDark).name = 'latch claw carrier';
    block(claw, [10, 30, 10], [372, 25, s * 287], MAT.steelDark).name = 'latch claw hanger';              // Y 10～40，吊在滑台下
    // 位置雷射 AI411（Z 側面）：裝在 −Z 側（基準側，POM 墊剛性）側夾臂的中立柱前面，沿 +Z 看伺服器側面的內軌（X 200、Y 0、Z −242.5），夾緊時距離 30
    if (s < 0) {
      block(g, [10, 22, 40], [185, 0, -304], GRIP_MAT).name = 'position laser bracket';                    // X 180～190（中立柱前面）、Z −324～−284
      sensor('AI411', g, { size: [20, 26, 30], at: [200, 0, -287.5], axis: 'z', dir: 1, part: 'P-00382' });   // Z −302.5～−272.5
    }
    return { g, claw, s };
  });
  // 中軌拉鉤：滑座上的固定桿（Z ±(208～218)、Y 54～62，全在中軌 Z ±243 以內，伸進機櫃也不碰立柱與中軌），
  // 桿尖小缸只把鉤指升降 70；鉤指從內側勾中軌前端勾片後緣
  const hx = (HOOK.x[0] + HOOK.x[1]) / 2, hz = (HOOK.z[0] + HOOK.z[1]) / 2;
  const hooks = [-1, 1].map(s => {
    block(slide, [545, 8, 10], [77.5, 58, s * 213], GRIP_MAT).name = 'rail hook bar';                     // X −195～350（後端接滑座橫梁）
    block(slide, [10, 34, 10], [hx - 11, 79, s * 213], MAT.black).name = 'rail hook cylinder';           // Y 62～96：滑座收回時從撥爪支架（底面 Y 99）下方通過
    const g = new THREE.Group(); g.name = 'rail hook'; g.userData.cableHost = false; slide.add(g);
    block(g, [6, 8, 22], [hx, 59, s * 227], GRIP_MAT).name = 'rail hook web';                            // Z ±(216～238)
    block(g, [8, 32, 12], [hx, 46, s * hz], SOFT.pu).name = 'rail hook finger pu';                       // Y 30～62
    return g;
  });
  tagPart(G, 'P-00381');

  arm.apply();
  const solver = arm.createSolver({ tool, tcp });

  // 夾具狀態：slide 0 收回～1 伸出；beam 0～1；clamp 0 夾緊～1 張開；claw 0 外退～1 扣住；pull 0～1 往前拉 15 mm；hook 0 抬起～1 放下；closer 撥爪角（度，100 停放）
  function setGripper({ slide: sl = 0, beam = 0, clamp = 1, claw = 0, pull = 0, hook = 0, closer = 100 } = {}) {
    slide.position.x = -GRIP.slide * (1 - sl);
    beam2.position.x = 200 * beam; beam3.position.x = 400 * beam;
    for (const { g, claw: c, s } of arms) {
      g.position.z = s * GRIP.clampOpen * clamp;
      c.position.set(-GRIP.clawPull * pull, 0, s * GRIP.clawOut * (1 - claw));
    }
    for (const h of hooks) h.position.y = HOOK.up * (1 - hook);
    for (const { g, s } of closers) g.rotation.y = s * closer * D2R;
  }
  setGripper({});

  // 位姿：TCP＝伺服器前面板中心；底座位置 bx 由站決定（每個位置用新的 pose 物件）
  const pose = (x, y, z) => ({ target: new THREE.Vector3(x, y, z), rot: new THREE.Quaternion() });
  function setBase(bx) {
    arm.root.position.x = bx; arm.root.updateMatrixWorld(true);
    const anchor = cx, end = bx - 37;
    chain.scale.x = Math.max(1, Math.abs(end - anchor)); chain.position.x = (end + anchor) / 2;
  }
  return {
    arm, root: arm.root, tool, tcp, G, slide, arms, hooks, closers, cells, cam, bar, chain, sights,
    q: arm.q, setJoints: arm.setJoints, apply: arm.apply, setBase, setGripper, pose,
    solve: solver.solve, track: (p, seed) => solver.track(p, seed), error: solver.error, seeds: solver.seeds,
    hookX: (HOOK.x[0] + HOOK.x[1]) / 2,
  };
}
