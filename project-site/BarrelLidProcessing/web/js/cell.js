// 工作站固定設備與移動機構：安全圍籬、維修門、重載滑台＋伺服旋轉台＋桶蓋定位治具＋背光盤、電控櫃、集塵機、HMI 立柱、
// 安全光柵、廠內天車吊鉤＋法蘭螺栓孔吊具（天車本體不採購，標 noBom）、地面標示。位置照 .studio/plan/layout2d.json。
import * as THREE from 'three';
import { block, cylinder, meshPanel, plate, floorText, rod } from '@core/geom/shapes.js';
import { MAT, std } from '@core/geom/materials.js';
import { foot } from '@core/geom/hardware.js';
import { motor } from '@core/models/hardware.js';
import { hmi, signalTower, estop } from '@core/models/indicators.js';
import { lightCurtain } from '@core/models/sensors.js';
import { doorSwitch, frl } from '@core/models/motion.js';
import { tagPart } from '@core/models/parts.js';
import { slideProtection, cabinetTrim, collectorTrim } from './trim.js';
import { LAYOUT, LID, Y } from './spec.js';
import { lathe, boltXZ } from './lid.js';

const D2R = Math.PI / 180;
const CELL_MAT = {
  base: std(0x34506b, .55, .45), carriage: std(0x7d8a96, .4, .6), table: std(0x2b3640, .45, .5), tableTop: std(0xb8c0c7, .35, .7),
  fixture: std(0x3f6d8f, .5, .45), jaw: std(0xd28a2a, .45, .35), pin: MAT.chrome,
  backlight: std(0x20262c, .5, .3), diffuser: std(0xeef6ff, .4, 0, { emissive: 0xdff0ff, emissiveIntensity: .05 }),
  cabinet: std(0xd5dadf, .5, .2), dust: std(0x5c7a5a, .55, .3), crane: std(0xf2c230, .5, .25), hook: std(0x30353a, .45, .6),
  lifter: std(0xc2462e, .5, .35), wire: std(0x6a7076, .4, .8), tape: std(0xf2c230, .7, 0),
};

// 每台設備一個頂層群組（全場檢查以頂層群組名稱分模組）
const top = (scene, name) => { const g = new THREE.Group(); g.name = name; scene.add(g); return g; };

// ---------------------------------------------------------------- 安全圍籬（P-00083）＋維修門（門鎖 P-00082、急停 P-00080）
function fence(scene) {
  const F = LAYOUT.fence, g = top(scene, 'fence'); tagPart(g, 'P-00083');
  const post = (x, z) => { block(g, [50, F.h, 50], [x, F.h / 2, z], MAT.fence).name = 'fence-post'; };
  const run = (a, b) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 1250));
    for (let k = 0; k <= n; k++) post(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n);
    for (let k = 0; k < n; k++) {
      const u0 = k / n, u1 = (k + 1) / n, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
      const p0 = [a[0] + (b[0] - a[0]) * u0 + ux * 25, a[1] + (b[1] - a[1]) * u0 + uz * 25], p1 = [a[0] + (b[0] - a[0]) * u1 - ux * 25, a[1] + (b[1] - a[1]) * u1 - uz * 25];
      meshPanel(g, [p0[0], 100, p0[1]], [p1[0], F.h - 20, p1[1]], { name: 'fence-panel' });
    }
  };
  const G = F.gap + 5;
  run([F.x0, F.z0], [F.x1, F.z0]); run([F.x1, F.z0], [F.x1, -G]); run([F.x1, G], [F.x1, F.z1]);
  const D = LAYOUT.door, d0 = D.x - D.w / 2, d1 = D.x + D.w / 2;
  run([F.x1, F.z1], [d1, F.z1]); run([d0, F.z1], [F.x0, F.z1]); run([F.x0, F.z1], [F.x0, F.z0]);
  // 維修門（關閉）＋門鎖＋急停
  const dg = top(scene, 'door');
  meshPanel(dg, [d0 + 30, 60, F.z1], [d1 - 30, F.h - 40, F.z1], { name: 'door-leaf' });
  block(dg, [d1 - d0 - 60, 30, 30], [D.x, F.h - 40, F.z1 + 20], MAT.fence).name = 'door-frame';
  block(dg, [d1 - d0 - 60, 30, 30], [D.x, 60, F.z1 + 20], MAT.fence).name = 'door-frame';
  block(dg, [16, 160, 30], [d1 - 70, 1000, F.z1 + 30], MAT.black).name = 'door-handle';
  const sw = doorSwitch.create({ w: 40, h: 90, d: 30 }); sw.root.position.set(d1 + 2, 1150, F.z1 + 45); dg.add(sw.root); tagPart(sw, 'P-00082');
  const es = estop.create({ box: { size: [70, 70, 40] } }); es.root.position.set(d1 - 120, 1300, F.z1 + 60); dg.add(es.root); tagPart(es, 'P-00080');
  plate(dg, ['維修門（門鎖連動：開門即停機、焊槍降溫）'], 640, 60, [D.x, 1500, F.z1 + 8], 0);
  return { root: g, door: dg };
}

// ---------------------------------------------------------------- 重載滑台（SL1）＋伺服旋轉台（T1）＋定位治具（FX1）＋背光盤（BL1）
export const CLAMP_ANGLES = [90, 210, 330];
export const LOCATE_PINS = [0, 8];                 // 定位銷插在第 0、8 個螺栓孔
function slide(scene) {
  const S = LAYOUT.slide, T = LAYOUT.table, Fx = LAYOUT.fixture, B = LAYOUT.backlight, g = top(scene, 'slide');
  const cx = (S.x0 + S.x1) / 2, L = S.x1 - S.x0;
  for (const z of [-290, 290]) block(g, [L, S.height, 120], [cx, S.height / 2, z], CELL_MAT.base).name = 'slide-beam';
  for (let x = S.x0 + 60; x < S.x1; x += 600) block(g, [100, S.height - 40, 460], [x, (S.height - 40) / 2, 0], CELL_MAT.base).name = 'slide-cross';
  for (const z of [-290, 290]) block(g, [L, 30, 34], [cx, S.height + 15, z], MAT.steel).name = 'slide-rail';
  const screw = cylinder(g, 16, L - 120, [cx, 200, 0], MAT.chrome, 'x', 20); screw.name = 'ball-screw'; screw.userData.guide = 'slide-screw';
  for (const x of [S.x0 + 40, S.x1 - 40]) block(g, [70, 90, 90], [x, 200, 0], MAT.steelDark).name = 'screw-support';
  const m = motor.create({ scale: .55 }); m.root.position.set(S.x1 + 105, 200 - 66, 0); m.root.rotation.y = Math.PI / 2; g.add(m.root);
  Object.assign(m.root.userData, { coreModel: 'motor' }); tagPart(m, 'P-00068');
  block(g, [120, 150, 140], [S.x1 + 105, 75, 0], CELL_MAT.base).name = 'motor-bracket';
  for (const x of [S.x0 + 80, cx, S.x1 - 80]) for (const z of [-290, 290]) foot(g, x, z + (z > 0 ? 110 : -110), 120);
  plate(g, ['重載滑台 行程 1200（示意）'], 420, 60, [cx, 130, 352], 0);

  // 滑座（沿 X 移動）
  const car = new THREE.Group(); car.name = 'slide-carriage'; car.userData.on = 'slide-screw'; g.add(car);
  block(car, [700, 30, 640], [0, 285, 0], CELL_MAT.carriage).name = 'carriage-plate';
  for (const dx of [-250, 250]) for (const z of [-290, 290]) block(car, [110, 20, 60], [dx, 260, z], MAT.steelDark).name = 'bearing-block';
  block(car, [90, 80, 70], [0, 230, 0], MAT.steelDark).name = 'ball-nut';
  // 旋轉台本體（固定在滑座上）＋台面（旋轉）
  block(car, [520, T.h - 30, 520], [0, S.carriageTop + (T.h - 30) / 2, 0], CELL_MAT.table).name = 'table-housing';
  block(car, [120, 90, 150], [-320, S.carriageTop + 45, 0], MAT.steelDark).name = 'table-motor';   // 旋轉台側掛伺服（含在旋轉台組）
  const rot = new THREE.Group(); rot.name = 'table-top'; rot.position.y = Y.table; car.add(rot);
  cylinder(rot, T.r, 30, [0, -15, 0], CELL_MAT.tableTop, 'y', 48).name = 'table-disk';
  // 治具：底板、6 支立柱、上環（Ø760／Ø580）、定位銷、三爪定心
  const y0 = Y.table;
  cylinder(rot, Fx.r, Fx.base, [0, Fx.base / 2, 0], CELL_MAT.fixture, 'y', 64).name = 'fixture-base';
  for (let k = 0; k < 6; k++) { const a = k * 60 * D2R; block(rot, [60, 270, 60], [345 * Math.cos(a), Fx.base + 135, 345 * Math.sin(a)], CELL_MAT.fixture).name = 'fixture-post'; }
  const ringH = Y.fixtureTop - (y0 + Fx.base + 270);
  const ring = new THREE.Mesh(lathe([[Fx.ringIn, 0], [Fx.r, 0], [Fx.r, ringH], [Fx.ringIn, ringH], [Fx.ringIn, 0]], 72), CELL_MAT.fixture);
  ring.position.y = Fx.base + 270; ring.name = 'fixture-ring'; ring.castShadow = ring.receiveShadow = true; rot.add(ring);
  const ft = Y.fixtureTop - y0;
  // 定位銷與夾爪座的底埋進治具上環幾 mm（底面不和桶蓋底面共面）
  for (const k of LOCATE_PINS) { const [x, z] = boltXZ(k); cylinder(rot, 9, 35, [x, ft + 12.5, z], CELL_MAT.pin, 'y', 16).name = 'locate-pin'; }
  const jaws = CLAMP_ANGLES.map(a => {
    const j = new THREE.Group(); j.rotation.y = -a * D2R; rot.add(j);
    block(j, [40, 42, 50], [374, ft + 19, 0], MAT.steelDark).name = 'clamp-body';
    const jg = new THREE.Group(); j.add(jg);
    const jaw = block(jg, [14, 45, 40], [7, ft + 24, 0], CELL_MAT.jaw); jaw.name = 'clamp-jaw';
    return jg;
  });
  // 背光盤（升降）：2 支薄型氣缸，桿長隨高度伸縮
  const cyls = [-170, 170].map(x => cylinder(rot, 28, 30, [x, Fx.base + 15, 0], MAT.steelDark, 'y', 24));
  cyls.forEach(c => { c.name = 'lift-cylinder'; });
  const rods = [-170, 170].map(x => { const r = cylinder(rot, 10, 1, [x, 0, 0], MAT.chrome, 'y', 16); r.name = 'lift-rod'; return r; });
  const bl = new THREE.Group(); bl.name = 'backlight'; rot.add(bl);
  cylinder(bl, B.r, B.t, [0, B.t / 2, 0], CELL_MAT.backlight, 'y', 64).name = 'backlight-body';
  const dif = cylinder(bl, B.r - 6, 2, [0, B.t + 1, 0], CELL_MAT.diffuser, 'y', 64); dif.name = 'backlight-diffuser';
  const protect = slideProtection(g, car, S);
  const blTop = 735 - y0, blLow = blTop - B.travel;            // 背光盤頂面（相對台面）：升起 y 735、降下 y 535
  return {
    root: g, car, rot,
    // x：治具中心的世界 X；turn：旋轉台角度（度）；back：背光盤 0 降下～1 升起；light：背光亮度；clamp：0 鬆開～1 夾緊
    set({ x, turn, back, light = 0, clamp }) {
      protect(x);
      car.position.x = x; rot.rotation.y = turn * D2R;
      const topY = blLow + (blTop - blLow) * back; bl.position.y = topY - B.t - 2;
      for (const r of rods) { const y0r = Fx.base + 30, y1r = bl.position.y; r.scale.y = y1r - y0r; r.position.y = (y0r + y1r) / 2; }
      for (const j of jaws) j.position.x = 338 - 7 * clamp;      // 爪內面：鬆開 r 338、夾緊 r 331（桶蓋外緣 r 330）
      CELL_MAT.diffuser.emissiveIntensity = .05 + light * 1.6;
    },
  };
}

// ---------------------------------------------------------------- 電控櫃（CB1，P-00076）＋ FRL（P-00072）
function cabinet(scene) {
  const C = LAYOUT.cabinet, g = top(scene, 'cabinet');
  const body = new THREE.Group(); g.add(body); tagPart(body, 'P-00076');
  block(body, [C.w, 100, C.d], [C.x, 50, C.z], MAT.black).name = 'cabinet-plinth';
  block(body, [C.w, C.h - 100, C.d], [C.x, 100 + (C.h - 100) / 2, C.z], CELL_MAT.cabinet).name = 'cabinet-body';
  const fx = C.x - C.w / 2 - 2;                                 // 門在 −X 側（圍籬外）
  for (const dz of [-C.d / 4, C.d / 4]) block(body, [4, C.h - 180, C.d / 2 - 12], [fx, 100 + (C.h - 100) / 2, C.z + dz], std(0xc9ced3, .45, .25)).name = 'cabinet-door';
  for (const dz of [-30, 30]) block(body, [14, 140, 16], [fx - 9, 1050, C.z + dz], MAT.black).name = 'cabinet-handle';
  plate(body, ['電控櫃（RC8A、KV-X、伺服驅動、IPC）'], 420, 60, [fx - 4, 1600, C.z], -Math.PI / 2);
  cabinetTrim(body, fx, C.z);
  const f = frl.create(); f.root.position.set(C.x, 1150, C.z + C.d / 2 + 44); g.add(f.root); tagPart(f, 'P-00072');
  block(g, [180, 30, 20], [C.x, 1150, C.z + C.d / 2 + 10], MAT.steelDark).name = 'frl-bracket';
  return { root: g };
}

// ---------------------------------------------------------------- 集塵機（DC1，新元件）＋風管＋加工位側吸罩
export const EXHAUST = { x: 1020, y: 960, z: -470, w: 420, h: 280 };    // 側吸罩前面中心（面朝 +Z、對著旋轉台；在工具架那一側、手臂工作範圍外）
function dust(scene) {
  const D = LAYOUT.dust, g = top(scene, 'dust-collector');
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) block(g, [50, 260, 50], [D.x + dx * 250, 130, D.z + dz * 250], MAT.steelDark).name = 'dust-leg';
  block(g, [D.w, 60, D.d], [D.x, 290, D.z], CELL_MAT.dust).name = 'dust-hopper';
  cylinder(g, 270, 820, [D.x, 730, D.z], CELL_MAT.dust, 'y', 40).name = 'dust-filter';
  cylinder(g, 150, 160, [D.x, 1220, D.z], MAT.steelBlue, 'y', 32).name = 'dust-fan';
  collectorTrim(g, D);
  // 風管：集塵機頂 → 升到 2200（高過電控櫃與圍籬）→ 沿手臂後方往 −Z → 沿後側圍籬正上方（z −1200）走到加工位旁 → 轉進圍籬、垂直下到側吸罩
  // 側吸罩同時吸錐面／切平的切屑與焊接時 PTFE 的分解氣體；風管走後側，不擋前側的觀看視線
  const H = EXHAUST, duct = std(0x8a949c, .5, .4);
  const hy = H.y + H.h / 2, hz = H.z - 80;
  const F = LAYOUT.fence, FZ = F.z0, DY = 2200;
  // 直管段＋彎頭（球）：不用平滑曲線，避免轉角外凸
  const pts = [[D.x, 1300, D.z], [D.x, DY, D.z], [D.x, DY, FZ], [H.x, DY, FZ], [H.x, DY, hz], [H.x, hy - 10, hz]];
  for (let k = 1; k < pts.length; k++) rod(g, pts[k - 1], pts[k], 55, duct, 20).name = 'dust-duct';
  for (let k = 1; k < pts.length - 1; k++) { const e = new THREE.Mesh(new THREE.SphereGeometry(55, 20, 12), duct); e.position.set(...pts[k]); e.name = 'dust-duct-elbow'; e.castShadow = true; g.add(e); }
  // 支撐：後側圍籬立柱頂（x −800、275）的支架＋鞍座
  for (const x of [F.x0, (F.x0 + F.x1) / 2]) { block(g, [40, DY - 55 - F.h - 2, 40], [x, F.h + 2 + (DY - 55 - F.h - 2) / 2, FZ], MAT.steelDark).name = 'duct-support'; block(g, [40, 10, 130], [x, DY - 60, FZ], MAT.steelDark).name = 'duct-saddle'; }
  plate(g, ['集塵機（PTFE 切屑＋焊接排氣）'], 380, 60, [D.x - D.w / 2 - 2, 900, D.z], -Math.PI / 2);
  // 側吸罩（箱體＋前面格柵＋銘牌）＋落地支架；和風管同一模組（風管插進罩頂是接頭）
  // 配置代號 EX1；BOM 5-02 焊接局部排氣與活性碳過濾（P-00363）
  const hood = new THREE.Group(); hood.name = 'exhaust-hood'; g.add(hood); hood.userData.coreModel = 'exhaust-hood'; tagPart(hood, 'P-00363');
  block(hood, [H.w, H.h, 160], [H.x, H.y, hz], std(0x9aa3ab, .45, .5)).name = 'exhaust-hood';
  const gy = H.y - 30, gh = H.h - 100;
  block(hood, [H.w - 40, gh, 4], [H.x, gy, H.z + 2], std(0x2a3038, .6, .3)).name = 'exhaust-grille';
  for (let k = 1; k < 8; k++) block(hood, [4, gh, 6], [H.x - (H.w - 40) / 2 + k * (H.w - 40) / 8, gy, H.z + 5], MAT.steelDark).name = 'grille-bar';
  plate(hood, ['焊接局部排氣＋吸屑口'], 300, 40, [H.x, H.y + H.h / 2 - 32, H.z + 1], 0, { w: 768, h: 102 });
  block(hood, [60, H.y - H.h / 2 - 16, 60], [H.x, 16 + (H.y - H.h / 2 - 16) / 2, hz], MAT.frame).name = 'hood-stand';
  block(hood, [300, 16, 300], [H.x, 8, hz], MAT.steelDark).name = 'hood-stand-foot';
  return { root: g, hood };
}

// ---------------------------------------------------------------- HMI 立柱（HMI P-00221、三色燈 P-00084、急停 P-00080）
function hmiStand(scene) {
  const H = LAYOUT.hmi, g = top(scene, 'hmi-stand');
  block(g, [300, 20, 300], [H.x, 10, H.z], MAT.steelDark).name = 'hmi-base';
  block(g, [100, 1240, 100], [H.x, 640, H.z], MAT.frame).name = 'hmi-post';
  const panel = hmi.create({ display: true, w: 300, h: 220 }); panel.root.position.set(H.x, 1360, H.z - 82); panel.root.rotation.set(-.2, Math.PI, 0); g.add(panel.root); tagPart(panel, 'P-00221');
  block(g, [120, 160, 60], [H.x, 1340, H.z - 30], MAT.steelDark).name = 'hmi-arm';
  block(g, [160, 120, 90], [H.x, 1040, H.z - 95], std(0xd9dde0, .5, .2)).name = 'button-box';
  const es = estop.create(); es.root.position.set(H.x - 40, 1040, H.z - 140); es.root.rotation.y = Math.PI; g.add(es.root); tagPart(es, 'P-00080');
  const rs = estop.create({ reset: 1, collarR: 13, capR: 10, capH: 14 }); rs.root.position.set(H.x + 40, 1040, H.z - 140); rs.root.rotation.y = Math.PI; g.add(rs.root); tagPart(rs, 'P-00080');
  const tower = signalTower.create({ poleH: 220 }); tower.root.position.set(H.x, 1280, H.z + 20); g.add(tower.root); tagPart(tower, 'P-00084');
  block(g, [60, 20, 60], [H.x, 1270, H.z + 20], MAT.steelDark).name = 'tower-base';
  return { root: g, panel, tower };
}

// ---------------------------------------------------------------- 安全光柵（LC1／LC2，P-00081）
function curtain(scene) {
  const C = LAYOUT.curtain, g = top(scene, 'light-curtain');
  const lc = lightCurtain.create({ span: C.span, height: C.h, axis: 'z', brackets: { ys: [120, C.h - 120] } }); lc.root.position.set(C.x, 0, 0); g.add(lc.root); tagPart(lc, 'P-00081');
  for (const z of [-C.span / 2, C.span / 2]) block(g, [70, 12, 48], [C.x, 6, z], MAT.steelDark).name = 'curtain-foot';
  return { root: g, lc };
}

// ---------------------------------------------------------------- 廠內天車（既有，noBom）＋法蘭螺栓孔吊具（LT1，自製加工件）
export const CRANE_PINS = [2, 7, 13];              // 吊具鉤爪插在第 2、7、13 個螺栓孔（避開定位銷的 0、8）
export const LIFT_DROP = 250;                       // 吊具輪轂底面到 SUS 上面的高度
function crane(scene) {
  const g = top(scene, 'crane'); g.userData.noBom = '廠內既有天車（不採購）；吊具 LT1 是自製加工件（BOM 4-08）';
  const L = LAYOUT.load;
  block(g, [400, 360, 1600], [L.x, 4300, L.z], CELL_MAT.crane).name = 'crane-girder';
  block(g, [520, 260, 420], [L.x, 3990, L.z], CELL_MAT.crane).name = 'crane-trolley';
  cylinder(g, 120, 300, [L.x, 3990, L.z + 260], MAT.steelDark, 'z', 24).name = 'crane-drum';
  const hook = new THREE.Group(); hook.name = 'crane-hook'; g.add(hook);
  const wires = [-40, 40].map(dx => { const w = cylinder(g, 6, 1, [L.x + dx, 0, L.z], CELL_MAT.wire, 'y', 10); w.name = 'crane-wire'; return w; });
  // 吊鉤（座標：輪轂底面為原點）
  block(hook, [200, 200, 110], [0, 470, 0], CELL_MAT.hook).name = 'hook-block';
  const hk = new THREE.Mesh(new THREE.TorusGeometry(48, 13, 10, 24, Math.PI * 1.5), CELL_MAT.hook); hk.position.y = 330; hk.rotation.z = Math.PI * .75; hk.name = 'hook'; hook.add(hk);
  cylinder(hook, 16, 120, [0, 220, 0], CELL_MAT.hook, 'y', 12).name = 'hook-shank';
  // 吊具：輪轂、三支臂、三支腳＋插銷
  cylinder(hook, 60, 90, [0, 45, 0], CELL_MAT.lifter, 'y', 32).name = 'lifter-hub';
  const ring = new THREE.Mesh(new THREE.TorusGeometry(30, 7, 8, 20), CELL_MAT.hook); ring.position.y = 120; ring.name = 'lifter-shackle'; hook.add(ring);
  for (const k of CRANE_PINS) {
    const [x, z] = boltXZ(k), a = Math.atan2(z, x), r = Math.hypot(x, z);
    const arm = block(hook, [r - 40, 40, 40], [(r + 40) / 2 * Math.cos(a), 40, (r + 40) / 2 * Math.sin(a)], CELL_MAT.lifter); arm.rotation.y = -a; arm.name = 'lifter-arm';
    const y0 = -LIFT_DROP + 5, y1 = 20;                              // 腳：臂下緣到 SUS 上面上方 5 mm
    block(hook, [34, y1 - y0, 34], [x, (y0 + y1) / 2, z], CELL_MAT.lifter).name = 'lifter-leg';
    cylinder(hook, 8, 36, [x, -LIFT_DROP + 5 - 18, z], CELL_MAT.pin, 'y', 12).name = 'lifter-pin';
  }
  plate(g, ['廠內既有天車（示意，不採購）'], 520, 70, [L.x, 4300, L.z + 802], 0);
  return {
    root: g, hook,
    set({ y }) {
      hook.position.set(L.x, y, L.z);
      for (const w of wires) { const y0 = y + 575, y1 = 3860; w.scale.y = y1 - y0; w.position.y = (y0 + y1) / 2; }
    },
  };
}

// ---------------------------------------------------------------- 地面標示（油漆，不是實體）
function marks(scene) {
  const g = top(scene, 'floor-marks'); g.userData.fx = true;
  const O = { x0: 1360, x1: 2700, z0: -750, z1: 750 };
  const line = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const m = block(g, [L, 1.5, 60], [(a[0] + b[0]) / 2, .9, (a[1] + b[1]) / 2], CELL_MAT.tape); m.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]); m.castShadow = false; };
  line([O.x0, O.z0], [O.x1, O.z0]); line([O.x1, O.z0], [O.x1, O.z1]); line([O.x1, O.z1], [O.x0, O.z1]);
  floorText(g, ['上下料作業區', '（天車涵蓋範圍待確認）'], 2250, 560, 760, 170, { y: 2 });
  floorText(g, ['吊物下方禁止站人'], 2250, -560, 640, 110, { y: 2, fg: '#ffcf4a' });
  return { root: g };
}

export function createCell(scene) {
  const f = fence(scene), s = slide(scene), c = cabinet(scene), d = dust(scene), h = hmiStand(scene), lc = curtain(scene), cr = crane(scene), mk = marks(scene);
  return { fence: f, slide: s, cabinet: c, dust: d, hmi: h, curtain: lc, crane: cr, marks: mk };
}
