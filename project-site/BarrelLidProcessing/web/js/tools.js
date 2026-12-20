// 末端工具 4 支（快換盤工具側以下）、ATC 刀具（倒角刀、平刀）、工具架與刀具架、接管料架。
// 工具座標：原點在手臂法蘭面（快換盤手臂側 z 0～18 裝在手臂上），+Z 是工具前進方向；工具側快換盤 z 18～40、停放板 z 40～48。
// 工具在架上時停放板擱在兩支導軌上（沿導軌水平推入、拉出）；在手臂上時工具群組的世界矩陣＝手臂工具座。
// 市購品用 core 模型：相機 P-00132、環形光 P-00042、力覺感測器 P-00032；其餘（主軸、焊槍、夾頭、浮動頭）是新元件，在站裡暫代。
import * as THREE from 'three';
import { block, cylinder, rod, plate } from '@core/geom/shapes.js';
import { MAT, std } from '@core/geom/materials.js';
import { create as createCamera } from '@core/models/camera.js';
import { ringLight } from '@core/models/lights.js';
import { ftSensor } from '@core/models/sensors.js';
import { tagPart } from '@core/models/parts.js';
import { LAYOUT, TOOLS, TCP, Y, TOOL_Y, HOLES, ORDER, PIPE } from './spec.js';
import { lathe, holedDisk } from './lid.js';

const D2R = Math.PI / 180;
export const TOOL_MAT = {
  qc: std(0x8c96a0, .35, .8), qcArm: std(0x5f6973, .4, .7),
  body: std(0x2f3a45, .5, .4), bodyLight: std(0xb9c2ca, .45, .5),
  spindle: std(0xd4d9de, .3, .7), hood: std(0x799eb2, .3, .2, { transparent: true, opacity: .28, depthWrite: false }),
  brush: std(0x15191d, .9, 0),
  gun: std(0x6d7882, .4, .6), nozzle: std(0x8a8f94, .35, .8, { emissive: 0xff5a14, emissiveIntensity: 0 }),
  feeder: std(0x1f6fb2, .5, .3), rod: std(0xe8eef0, .4, 0),
  jaw: std(0x3c444c, .4, .7), chuck: std(0x9aa3ab, .35, .75),
  sensor: std(0x1d2126, .5, .3), laser: std(0xe0781f, .45, .3),
  cutter: std(0xc9a646, .25, .9), shank: std(0xb5bcc2, .25, .9), holder: std(0x4b545c, .35, .8),
  heat: std(0xffa040, .9, 0, { transparent: true, opacity: .32, depthWrite: false, emissive: 0xff6a20, emissiveIntensity: 1.2 }),
  beam: std(0xff3030, .5, 0, { transparent: true, opacity: .75, depthWrite: false, emissive: 0xff2020, emissiveIntensity: 1.5 }),
  fov: std(0x7fd0ff, .5, 0, { transparent: true, opacity: .12, depthWrite: false, side: THREE.DoubleSide }),
};

// 共同：工具側快換盤＋停放板
function base(g) {
  const qc = cylinder(g, 45, 22, [0, 0, 29], TOOL_MAT.qc, 'z', 32); qc.name = 'qc-tool';
  // 快換盤端面保留中央鎖緊區，氣接頭與訊號座分置兩側。
  for (const x of [-57, 57]) {
    cylinder(g, 8, 11, [x, -21, 34.5], TOOL_MAT.cutter, 'z', 6);
    cylinder(g, 5, 6, [x, -21, 26], TOOL_MAT.feeder, 'z', 12);
  }
  block(g, [42, 16, 13], [0, 57, 33.5], TOOL_MAT.body);
  block(g, [31, 8, 2], [0, 57, 26], TOOL_MAT.cutter);
  const park = block(g, [150, 150, 8], [0, 0, 44], TOOL_MAT.bodyLight); park.name = 'park-plate';
}
// 沿兩點的圓柱（工具座標）
const bar = (g, a, b, r, mat, name) => { const m = rod(g, a, b, r, mat, 16); if (name) m.name = name; return m; };

// ---------------------------------------------------------------- 視覺量測工具
function visionTool() {
  const g = new THREE.Group(); g.name = 'tool-vision'; base(g);
  block(g, [190, 44, 30], [0, 0, 63], TOOL_MAT.body).name = 'vision-bracket';
  // 相機（光軸 −Y → 工具 +Z），鏡頭前緣在 z 185，取像焦點 TCP.cam（工作距離 250）
  const cam = createCamera({ sensorW: 8.45, sensorH: 7.07, focal: 16, ring: 0, lensD: 30, lensL: 40, body: 44 });
  cam.root.rotation.x = -Math.PI / 2; cam.root.position.z = 185; g.add(cam.root);
  Object.assign(cam.root.userData, { coreModel: 'camera' }); tagPart(cam, 'P-00132');
  const ring = ringLight.create({ diameter: 92, bore: 50, height: 12, color:0xffffff, on:4 });
  ring.root.rotation.x = -Math.PI / 2; ring.root.position.z = 190; g.add(ring.root); tagPart(ring, 'P-00042');
  // 雷射位移計（+X）與渦電流感測器（−X），量同一圈的襯板面與 SUS 面
  block(g, [20, 24, 76], [70, 0, 116], TOOL_MAT.body).name = 'sensor-post';
  const laser = block(g, [36, 42, 63], [70, 0, 185.5], TOOL_MAT.laser); laser.name = 'laser-sensor';
  block(g, [20, 24, 46], [-70, 0, 101], TOOL_MAT.body).name = 'sensor-post';
  block(g, [34, 34, 40], [-70, 0, 144], TOOL_MAT.sensor).name = 'eddy-amp';
  cylinder(g, 9, 53, [-70, 0, 190.5], TOOL_MAT.chuck, 'z', 20).name = 'eddy-probe';
  // 效果：雷射光束、相機視野（不是實體）
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1, 8), TOOL_MAT.beam); beam.rotation.x = Math.PI / 2; beam.userData.fx = true; beam.visible = false; g.add(beam);
  const frame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(
    [[-66,-55], [66,-55], [66,55], [-66,55]].map(([x,y]) => new THREE.Vector3(x, y, TCP.cam[2] - 1))
  ), new THREE.LineBasicMaterial({ color: 0x00bfe7 }));
  const point = new THREE.Mesh(new THREE.CircleGeometry(3.8, 20), new THREE.MeshBasicMaterial({ color: 0xff1427 }));
  point.rotation.x = Math.PI;
  point.userData.fx = frame.userData.fx = true; g.add(point, frame);
  const fov = new THREE.Mesh(new THREE.ConeGeometry(65, 250, 4, 1, true), TOOL_MAT.fov); fov.rotation.x = -Math.PI / 2; fov.rotation.y = Math.PI / 4; fov.position.z = 185 + 125; fov.userData.fx = true; fov.visible = false; g.add(fov);
  return {
    key: 'vision', root: g, cam, ring,
    // 量測：光束從雷射頭（或渦電流頭）打到工件；mode 'capture'｜'meas'｜'laser'｜null
    set({ mode = null, light = 0 } = {}) {
      ring.set({ light }); frame.visible = mode === 'capture' || mode === 'scan' || mode === 'scan-result';
      fov.visible = frame.visible;
      point.visible = beam.visible = mode === 'meas' || mode === 'laser';
      if (beam.visible) { const x = mode === 'meas' ? -70 : 70, z0 = mode === 'meas' ? 217 : 217, z1 = 232; point.position.set(x, 0, z1 - .8); beam.position.set(x, 0, (z0 + z1) / 2); beam.scale.y = z1 - z0; }
    },
  };
}

// ---------------------------------------------------------------- ATC 電主軸
function spindleTool() {
  const g = new THREE.Group(); g.name = 'tool-spindle'; base(g);
  block(g, [110, 110, 50], [0, 0, 73], TOOL_MAT.body).name = 'spindle-clamp';
  cylinder(g, 40, 172, [0, 0, 184], TOOL_MAT.spindle, 'z', 32).name = 'spindle-body';
  for (let k = 0; k < 8; k++) cylinder(g, 44, 4, [0, 0, 112 + k * 14], TOOL_MAT.body, 'z', 32).name = 'spindle-fin';
  cylinder(g, 30, 18, [0, 0, 279], TOOL_MAT.chuck, 'z', 28).name = 'spindle-nose';
  // 吸屑罩＋毛刷（罩底在刀尖上方 30 mm）；氣動縮回 60 mm（換刀、對刀時讓開刀座）
  // lathe 的軸是 Y：轉成工具 Z（y → z）
  cylinder(g, 10, 14, [-39, -39, 105], TOOL_MAT.chuck, 'z', 6);
  cylinder(g, 7, 12, [-39, -39, 118], TOOL_MAT.sensor, 'z', 12);
  const hoodG = new THREE.Group(); hoodG.name = 'dust-hood-slide'; hoodG.userData.cableHost = false; g.add(hoodG);
  const hood = new THREE.Mesh(lathe([[44, 248], [56, 248], [56, 292], [44, 292], [44, 248]], 36), TOOL_MAT.hood); hood.rotation.set(Math.PI / 2, 0, 0); hood.name = 'dust-hood'; hoodG.add(hood);
  const brush = new THREE.Mesh(lathe([[46, 292], [54, 292], [54, 302], [46, 302], [46, 292]], 36), TOOL_MAT.brush); brush.rotation.set(Math.PI / 2, 0, 0); brush.name = 'dust-brush'; hoodG.add(brush);
  bar(hoodG, [46, 34, 262], [50, 92, 130], 10, TOOL_MAT.hood, 'dust-hose-stub');
  // 薄片切屑共用一份幾何。
  const N = 26, chip = new THREE.Object3D();
  const chips = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, .85, 5.2), std(0xfafafa, .62, 0), N); chips.userData.fx = true; chips.visible = false; chips.frustumCulled = false; g.add(chips);
  return {
    key: 'spindle', root: g, chips,
    // 主軸轉動時噴出的切屑：位置只由時間決定（不累加）；hood 0 罩下、1 縮回
    set({ spin = false, t = 0, hood = 0 } = {}) {
      hoodG.position.z = -60 * hood;
      chips.visible = spin; if (!spin) return;
      for (let i = 0; i < N; i++) {
        const ph = (t * 3.1 + i * .618) % 1, ang = i * 2.399 + t * 9, rr = 8 + ph * 32;
        chip.position.set(Math.cos(ang) * rr, Math.sin(ang) * rr, TCP.cutter[2] - 5 - ph * 45);
        chip.rotation.set(ang, ph * 12, i);
        chip.updateMatrix(); chips.setMatrixAt(i, chip.matrix);
      }
      chips.instanceMatrix.needsUpdate = true;
    },
  };
}
// ATC 刀具組（刀把＋刀具）：原點在刀把上緣（主軸鼻端面 z 288），+Z 朝刀尖；kind 'chamfer'（120° 倒角刀）／'flat'（Ø20 平刀）
export function cutter(kind, angle = 120) {
  const g = new THREE.Group(); g.name = `cutter-${kind}`; g.userData.cableHost = false;
  cylinder(g, 16, 18, [0, 0, 9], TOOL_MAT.holder, 'z', 24, 12).name = 'holder';     // 錐度刀把（radiusTop 12：+Z 端較細）
  if (kind === 'flat') { cylinder(g, 10, 26, [0, 0, 31], TOOL_MAT.cutter, 'z', 24).name = 'cutter'; }
  else {
    const half = angle / 2 * D2R, R = 8, hTip = R / Math.tan(half);
    cylinder(g, 8, 26 - hTip, [0, 0, 18 + (26 - hTip) / 2], TOOL_MAT.shank, 'z', 24).name = 'cutter-shank';
    // 三道排屑槽直接切入錐面輪廓，刀尖與刀長維持不變。
    const cone = new THREE.ConeGeometry(R, hTip, 48, 1, true);
    const pos = cone.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const f = [0, 1, 2].includes(i % 16) ? .56 : 1;
      pos.setXYZ(i, pos.getX(i) * f, pos.getY(i), pos.getZ(i) * f);
    }
    cone.computeVertexNormals();
    const tip = new THREE.Mesh(cone, TOOL_MAT.cutter); tip.rotation.x = Math.PI / 2; tip.position.z = 44 - hTip / 2; tip.name = 'cutter'; g.add(tip);
  }
  return g;
}

// ---------------------------------------------------------------- 接管夾爪（浮動頭＋三爪夾頭）
function gripperTool() {
  const g = new THREE.Group(); g.name = 'tool-gripper'; base(g);
  cylinder(g, 40, 32, [0, 0, 64], TOOL_MAT.bodyLight, 'z', 32).name = 'float-head';
  block(g, [26, 14, 20], [44, 0, 64], TOOL_MAT.sensor).name = 'float-lock';
  cylinder(g, 50, 48, [0, 0, 104], TOOL_MAT.chuck, 'z', 36).name = 'chuck-body';
  const jaws = [90, 210, 330].map(a => {
    const j = new THREE.Group(); j.rotation.z = a * D2R; j.userData.cableHost = false; g.add(j);
    const m = block(j, [14, 16, 24], [0, 0, 142], TOOL_MAT.jaw); m.name = 'jaw'; return { j, m };
  });
  return {
    key: 'gripper', root: g,
    set({ jaw = 30 } = {}) { for (const { m } of jaws) m.position.x = jaw + 7; },   // jaw：爪內面半徑（mm）
  };
}

// ---------------------------------------------------------------- 熱風焊條焊槍（Axia80 只裝在這支）
export const WELD_INLET = [-95, 0, 95];                // 管束接入點（送條機上方的接頭頂端）
function weldTool() {
  const g = new THREE.Group(); g.name = 'tool-weld'; base(g);
  const ft = ftSensor.create({ thresholds: [20, 55] }); ft.root.position.z = 48; g.add(ft.root); tagPart(ft, 'P-00032');
  cylinder(g, 45, 12, [0, 0, 79], TOOL_MAT.qc, 'z', 32).name = 'ft-adapter';
  block(g, [90, 70, 120], [0, 0, 145], TOOL_MAT.body).name = 'weld-body';
  // 焊槍：焊嘴尖在 TCP.weld，槍身往外上方傾 35°（焊嘴朝管）
  // TCP（熱風焦點）在接管外側的錐面焊道上：接管軸在工具 −X 方向 R（焊道半徑）處；焊嘴本體從焦點後退 8 mm，不碰管壁
  const tip = new THREE.Vector3(...TCP.weld), dir = new THREE.Vector3(Math.sin(35 * D2R), 0, -Math.cos(35 * D2R));
  const p0 = tip.clone().addScaledVector(dir, 8), p1 = tip.clone().addScaledVector(dir, 40), p2 = p1.clone().addScaledVector(dir, 150);
  bar(g, p0.toArray(), p1.toArray(), 6, TOOL_MAT.nozzle, 'weld-nozzle');
  bar(g, p1.toArray(), p2.toArray(), 18, TOOL_MAT.gun, 'weld-gun');
  block(g, [55, 30, 26], [72, 0, 182], TOOL_MAT.body).name = 'gun-bracket';
  // 送條機與焊條導管：導管繞到焊嘴的切線方向（工具 −Y）後方，從接管外側下到滑靴（滑靴壓住焊條）
  block(g, [70, 60, 80], [-95, 0, 150], TOOL_MAT.feeder).name = 'rod-feeder';
  block(g, [16, 40, 50], [-52, 0, 150], TOOL_MAT.body).name = 'feeder-bracket';
  cylinder(g, 14, 20, [-95, 0, 105], TOOL_MAT.chuck, 'z', 20).name = 'hose-inlet';
  bar(g, [-80, -30, 190], [30, -30, 250], 2.6, TOOL_MAT.rod, 'rod-guide');
  bar(g, [30, -30, 250], [26, -14, 287], 2.6, TOOL_MAT.rod, 'rod-guide');
  block(g, [10, 10, 8], [26, -14, 291], TOOL_MAT.chuck).name = 'weld-shoe';        // 滑靴底比焊嘴焦點高 5 mm（不刮襯板面）
  // 紅外線測溫（看焊道）
  bar(g, [-30, 34, 214], [-6, 20, 262], 8, TOOL_MAT.sensor, 'ir-thermo');
  // 熱風（效果）
  // 熱風沿焊嘴軸向由亮轉淡，尾端落在接觸點附近。
  const jet = new THREE.CylinderGeometry(3, 10, 10, 16, 1, true);
  const colors = [];
  for (let i = 0; i < jet.attributes.position.count; i++) colors.push(1, .29, .035, jet.attributes.position.getY(i) > 0 ? .8 : 0);
  jet.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  const plume = new THREE.Mesh(jet, new THREE.MeshBasicMaterial({ transparent: true, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  plume.position.copy(tip).addScaledVector(dir, 3); plume.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  const halo = new THREE.Mesh(new THREE.RingGeometry(3, 16, 32), TOOL_MAT.heat);
  halo.rotation.x = Math.PI; halo.position.copy(tip);
  plume.userData.fx = halo.userData.fx = true; g.add(plume, halo);
  return {
    key: 'weld', root: g, ft,
    set({ heat = 0, force = 0 } = {}) {
      TOOL_MAT.nozzle.emissiveIntensity = heat * 1.6;
      plume.visible = heat > .5;
      // 板面熱暈投影到實際襯板高度，退槍及換工具時隱藏。
      halo.position.copy(tip).applyQuaternion(g.quaternion).add(g.position);
      halo.visible = plume.visible && Math.abs(halo.position.y - Y.top) < 8;
      halo.position.y = Y.top + .6;
      g.worldToLocal(halo.position);
      ft.setForce(force);
    },
  };
}

export function createTools() {
  const root = new THREE.Group(); root.name = 'tools';
  const list = { vision: visionTool(), spindle: spindleTool(), gripper: gripperTool(), weld: weldTool() };
  for (const t of Object.values(list)) { t.root.userData.cableHost = false; root.add(t.root); }
  const cutters = { chamfer: cutter('chamfer', 120), flat: cutter('flat') };
  for (const c of Object.values(cutters)) root.add(c);
  return { root, list, cutters };
}

// ---------------------------------------------------------------- 工具架（TR1）＋ ATC 刀具架與對刀器
// 前開式：每個停放位有一對沿 Z 的短導軌（從後樑往手臂側懸出），工具在法蘭高度 TOOL_Y＋8 水平推入、下放 8 mm 擱上導軌；
// 取出時提起 8 mm 再水平拉出（不用把工具提到導軌上方，手臂不必伸到又高又近、J5 到不了的位置）。
// 工具停放位置：slot x、z −650，工具座標原點在 TOOL_Y，工具 +Z 朝下（擺放方位 yaw：視覺工具轉 90°，支架長邊順著導軌）
export const RAIL_Z = [-800, -500];                 // 導軌前後端
export const CUTTER_SLOTS = Array.from({ length: 6 }, (_, k) => ({ x: 520, z: -800 + k * 60, y: 1012 }));
export const CUTTER_OF = { chamfer: 1, flat: 3 };   // 動畫用到的兩把刀放在第 2、4 位（其餘：70°、140° 倒角刀與備品）
export const SETTER = { x: 520, z: -470, y: 996 };
export function createToolRack() {
  const R = LAYOUT.toolRack, g = new THREE.Group(); g.name = 'tool-rack';
  const x0 = R.x - R.w / 2, x1 = R.x + R.w / 2, z0 = R.z - R.d / 2, z1 = R.z + R.d / 2;
  // 後立柱全高（撐後樑與懸臂導軌）；前立柱只到 760（工具最低點約 y 840，拉出時從上方通過）
  const FRONT_H = 760;
  for (const x of [x0 + 20, x1 - 20]) { block(g, [40, 1052, 40], [x, 526, z0 + 20], MAT.frame).name = 'rack-post'; block(g, [40, FRONT_H, 40], [x, FRONT_H / 2, z1 - 20], MAT.frame).name = 'rack-post'; }
  const railY = TOOL_Y - 48 - 20, rl = RAIL_Z[1] - RAIL_Z[0];
  block(g, [x1 - x0 - 80, 40, 30], [R.x, railY, z0 + 35], MAT.steelBlue).name = 'rack-beam';            // 後樑（兩支後立柱之間）
  block(g, [x1 - x0 - 80, 40, 30], [R.x, FRONT_H - 20, z1 - 20], MAT.steelBlue).name = 'rack-beam';     // 前下樑（在工具下方，不擋拉出）
  for (const T of Object.values(TOOLS)) for (const dx of [-77, 77]) block(g, [30, 40, rl], [T.slot + dx, railY, (RAIL_Z[0] + RAIL_Z[1]) / 2], MAT.steelBlue).name = 'tool-rail';
  block(g, [R.w - 4, 20, R.d - 4], [R.x, 290, R.z], MAT.steelDark).name = 'rack-shelf';
  // 焊槍停放位的隔熱板（掛在架後側立柱外）與高溫標示
  block(g, [260, 520, 8], [TOOLS.weld.slot, 800, z0 - 4], std(0x9aa3ab, .5, .6)).name = 'heat-shield';
  plate(g, ['高溫 > 300 °C'], 160, 40, [TOOLS.weld.slot + 50, 1010, z0 + 1.5], 0, { bg: '#f4c542', fg: '#161a20' });
  // 前樑與後樑分別提供正視、俯視辨識。
  const names = { weld: '熱風焊槍', gripper: '接管夾爪', spindle: 'ATC 主軸', vision: '視覺量測' };
  for (const [key, T] of Object.entries(TOOLS)) {
    const opt = { bg: key === 'weld' ? '#ffba48' : '#d3e8ef', fg: '#132a43', w: 480, h: 105, font: 'bold 68px "Microsoft JhengHei",sans-serif' };
    plate(g, [names[key]], 156, 34, [T.slot, FRONT_H - 20, z1 + 1], 0, opt);
    const tag = plate(g, [names[key]], 155, 28, [T.slot, railY + 21, z0 + 35], 0, opt);
    if (tag) tag.rotation.x = -Math.PI / 2;
  }
  block(g, [248, 6, 248], [TOOLS.weld.slot, 665, -684], MAT.alu);
  for (const x of [-371, -129]) block(g, [6, 126, 248], [x, 731, -684], MAT.steel);
  block(g, [236, 46, 4], [-250, 691, -562], MAT.steelDark);
  block(g, [6, 125, 42], [-129, 731, -829], MAT.steel);
  plate(g, ['⚠ 高溫'], 110, 36, [-250, 693, -559], 0, { bg: '#ffbf33', fg: '#301e0a' });
  // ATC 刀具架：直立板＋6 個刀座（懸臂環），刀具朝下掛
  block(g, [10, 120, 380], [620, 950, -640], MAT.steelDark).name = 'cutter-plate';
  block(g, [30, 600, 30], [620, 590, -650], MAT.frame).name = 'cutter-post';           // 刀具架立柱（從下層板起）
  for (const s of CUTTER_SLOTS) {
    const ring = new THREE.Mesh(lathe([[17.5, -10], [26, -10], [26, 10], [17.5, 10], [17.5, -10]], 28), MAT.alu); ring.position.set(s.x, s.y - 9 - 2, s.z); ring.name = 'cutter-socket'; g.add(ring);
    block(g, [50, 14, 16], [s.x + 26 + 25, s.y - 11, s.z], MAT.steelDark).name = 'socket-arm';
  }
  // 備品刀具（靜態）：70°、140° 倒角刀與備用刀
  [[0, 'chamfer', 70], [2, 'chamfer', 140], [4, 'chamfer', 120], [5, 'flat', 0]].forEach(([k, kind, ang]) => {
    const c = cutter(kind, ang || 120); c.name = 'cutter-spare'; c.rotation.x = Math.PI / 2; c.position.set(CUTTER_SLOTS[k].x, CUTTER_SLOTS[k].y, CUTTER_SLOTS[k].z); g.add(c);
  });
  // 對刀器
  block(g, [80, 30, 40], [SETTER.x + 35, 960, SETTER.z], MAT.steelDark).name = 'setter-arm';
  cylinder(g, 14, 22, [SETTER.x, SETTER.y - 11, SETTER.z], std(0x2a7a3a, .4, .4), 'y', 24).name = 'tool-setter';
  return { root: g };
}

// ---------------------------------------------------------------- 接管料架（PR1）
// 頂板開孔讓接管直立掛著（頂端高出 40 mm），底下各有一塊墊塊（高度依管長可調）。
// 頂板放低在 y 760（料架總高約 860）：頂板在 1000 時，最長的接管要提到 TCP 1350，手臂離基座近又高，J5 超過 ±120° 到不了
const TOP_Y = 760;
export const PIPE_TOP = TOP_Y + 55;
export function pipeSlot(i) { const k = ORDER.indexOf(i); return { x: LAYOUT.pipeRack.x - 225 + k * 90, z: LAYOUT.pipeRack.z - 70 }; }
export function createPipeRack(pipeMat) {
  const R = LAYOUT.pipeRack, g = new THREE.Group(); g.name = 'pipe-rack';
  const x0 = R.x - R.w / 2, x1 = R.x + R.w / 2, z0 = R.z - R.d / 2, z1 = R.z + R.d / 2;
  for (const x of [x0 + 20, x1 - 20]) for (const z of [z0 + 20, z1 - 20]) block(g, [40, TOP_Y, 40], [x, TOP_Y / 2, z], MAT.frame).name = 'rack-post';
  const spares = ['1/2"', '1/2"', '3/4"', '3/4"', '1"', '1-1/2"'];
  const holes = [];
  HOLES.forEach((h, i) => { const s = pipeSlot(i); holes.push({ x: s.x - R.x, z: s.z - R.z, r: h.ro + 3 }); });
  spares.forEach((sz, k) => holes.push({ x: -225 + k * 90, z: 70, r: PIPE[sz].od / 2 + 3 }));
  // 頂板：方形外框＋圓孔
  const s = new THREE.Shape(); s.moveTo(-R.w / 2, -R.d / 2); s.lineTo(R.w / 2, -R.d / 2); s.lineTo(R.w / 2, R.d / 2); s.lineTo(-R.w / 2, R.d / 2); s.closePath();
  for (const h of holes) { const p = new THREE.Path(); p.absarc(h.x, -h.z, h.r, 0, Math.PI * 2, true); s.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 15, bevelEnabled: false, curveSegments: 32 }); geo.rotateX(-Math.PI / 2);
  const top = new THREE.Mesh(geo, MAT.alu); top.position.set(R.x, TOP_Y, R.z); top.name = 'pipe-rack-top'; top.castShadow = top.receiveShadow = true; g.add(top);
  const SHELF = 380;
  block(g, [R.w - 4, 20, R.d - 4], [R.x, SHELF, R.z], MAT.steelDark).name = 'pipe-rack-shelf';
  // 墊塊與支柱（動畫用的 6 支在前排；後排是備品管，靜態）
  const stop = new THREE.InstancedMesh(new THREE.BoxGeometry(48, 25, 4), MAT.steelBlue, 12);
  g.add(stop);
  let index = 0;
  const pad = (x, z, len, size) => {
    const label = plate(g, [size], 74, 24, [x, TOP_Y + 16, z + 50], 0,
      { bg: '#193853', fg: '#f4fcff', w: 300, h: 96, font: 'bold 61px "Microsoft JhengHei",sans-serif' });
    if (label) label.rotation.x = -Math.PI / 2;
    stop.setMatrixAt(index++, new THREE.Matrix4().makeTranslation(x, PIPE_TOP - len + 12.5, z - 28));
    const yb = PIPE_TOP - len; block(g, [60, 10, 60], [x, yb - 5, z], MAT.steelBlue).name = 'pipe-pad'; block(g, [20, yb - 10 - SHELF - 10, 20], [x, (yb - 10 + SHELF + 10) / 2, z], MAT.frame).name = 'pad-post'; };
  HOLES.forEach((h, i) => { const sl = pipeSlot(i); pad(sl.x, sl.z, h.len, h.size); });
  spares.forEach((sz, k) => {
    const p = PIPE[sz], len = 240, x = R.x - 225 + k * 90, z = R.z + 70, ro = p.od / 2, ri = ro - p.wall;
    pad(x, z, len, sz);
    const m = new THREE.Mesh(lathe([[ri, -len], [ro, -len], [ro, 0], [ri, 0], [ri, -len]], 28), pipeMat); m.position.set(x, PIPE_TOP, z); m.name = 'spare-pipe'; m.castShadow = true; g.add(m);
  });
  plate(g, ['補料側'], 172, 36, [R.x, TOP_Y + 7, z1 + 1], 0, { bg: '#f5bc46', fg: '#172b3e' });
  plate(g, ['接管料架（依管徑分格）'], 300, 50, [R.x, TOP_Y - 60, z0 - 2], Math.PI, {});
  return { root: g };
}
