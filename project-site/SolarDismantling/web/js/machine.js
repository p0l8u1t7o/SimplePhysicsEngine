// 拆框機（使用者已購入的現場設備，userData.noBom）：依影片目測重建，尺寸見 layout.js 的 MACHINE（假設值）。
// 動作（set 的狀態，0～1）：
//   press 中央壓板下壓、clamp 四邊擺動壓指扣住鋁框上緣、pull 夾爪連同鋁框往外拉、open 承板再退開讓鋁框落下、
//   scrape 剝線盒刮刀由南往北推、belt 長框輸送帶行程（mm）。
// 餘料（2026-10-07 第二版）：夾爪驅動移到鋁框兩端外側（無桿缸），鋁框正下方的落料通道淨空；
//   長邊鋁框落到兩條輸送帶送往東側長框料車，短邊鋁框落入東西兩個抽屜料箱，接線盒經漏斗＋滑槽滑到北側料箱。
// 局部座標原點在機台中心地面；板放在機台上時，板原點（玻璃面中心）在 (0, GLASS_Y, 0)，長邊沿 X。
import * as THREE from 'three';
import { block, cylinder, tube, pipe, plate } from '@core/geom/shapes.js';
import { beltConveyor } from '@core/models/transport.js';
import { lightCurtain, boxSensor } from '@core/models/sensors.js';
import { MAT } from '@core/geom/materials.js';
import { bolts } from '@core/geom/hardware.js';
import { MACHINE as M, PANEL, GLASS_Y, SCRAP } from './layout.js';

const cream = new THREE.MeshStandardMaterial({ color: 0xe6dcc3, roughness: .7, metalness: .1 });     // 鋼構（米白烤漆）
const yellow = new THREE.MeshStandardMaterial({ color: 0xf0b416, roughness: .5, metalness: .15 });   // 夾爪、壓板（黃色）
const blue = new THREE.MeshStandardMaterial({ color: 0x1f5fb8, roughness: .45, metalness: .2 });     // 液壓站、料箱
const rubber = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: .9 });

// 斜板：從 a 到 b 的板（寬 w 沿 side 方向、厚 t），用來組漏斗、滑槽（全場檢查用有向包圍盒，所以斜放的板也檢查得準）
export function slab(parent, a, b, w, t, side, material) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), X = B.clone().sub(A), len = X.length(); X.normalize();
  const Z = new THREE.Vector3(...side).normalize(), Y = new THREE.Vector3().crossVectors(Z, X).normalize(); Z.crossVectors(X, Y);
  const m = block(parent, [len, t, w], [0, 0, 0], material);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); m.position.copy(A).add(B).multiplyScalar(.5);
  return m;
}
// 接線盒滑槽中心線（世界座標）：漏斗出口 → 機台北側外的料箱上方
export const CHUTE = { from: [SCRAP.funnel.x, 600, SCRAP.funnel.z - 40], to: [SCRAP.funnel.x, 380, -1250], w: 240 };
const BLADE_Y = GLASS_Y - PANEL.lam - 11;                 // 刮刀中心高度（與接線盒同高）
const SHELF_IN = { x: PANEL.L / 2 - 30, z: PANEL.W / 2 - 30 };   // 承板內緣（伸入鋁框下方 30 mm）

export function createDismantler(scene) {
  const root = new THREE.Group(); root.name = 'dismantler'; root.position.set(M.x, 0, M.z);
  root.userData.noBom = '使用者已購入的拆框機（現場既有設備）';
  scene.add(root);
  const hx = M.L / 2 - M.post / 2, hz = M.W / 2 - M.post / 2, p = M.post, top = M.top;

  // ---------------------------------------------------------------- 籠架
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(root, [p, top - p, p], [sx * hx, p + (top - p) / 2, sz * hz], cream);   // 四角立柱
  for (const sz of [-1, 1]) {
    block(root, [M.L, p, p], [0, p / 2, sz * hz], cream);                       // 底座長樑
    block(root, [M.L, p, p], [0, top - p / 2, sz * hz], cream);                 // 頂部長樑（南面＝入料側開口上緣）
    block(root, [M.L - 2 * p, 100, p], [0, 830, sz * hz], cream);               // 檯面側樑（夾爪油壓缸的座）
  }
  for (const sx of [-1, 1]) {
    block(root, [p, p, M.W - 2 * p], [sx * hx, p / 2, 0], cream);               // 底座短樑
    block(root, [p, p, M.W - 2 * p], [sx * hx, top - p / 2, 0], cream);         // 頂部短樑
    block(root, [p, 100, M.W - 2 * p], [sx * hx, 830, 0], cream);               // 檯面端樑
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bolts(root, [[sx * hx, 8, sz * hz]], 14);
  // 中央橫樑（壓板油壓缸）
  block(root, [160, 120, M.W - 2 * p], [0, top - 60, 0], cream);
  cylinder(root, 85, 300, [0, top - 120 - 150, 0], MAT.steelDark, 'y', 28);     // 壓板油壓缸缸體（掛在橫樑下）
  const PRESS_TOP = top - 420;                                                   // 缸體下緣（活塞桿出口）
  // 層壓板支撐軌（兩支，避開接線盒與刮刀行程）
  const railTop = GLASS_Y - PANEL.lam, railX = [-450, 750];
  for (const z of [-250, 250]) {
    block(root, [railX[1] - railX[0], 50, 100], [(railX[0] + railX[1]) / 2, railTop - 25, z], yellow).name = 'support rail';
    for (const x of [-300, 150, 650]) block(root, [60, railTop - 50 - p, 60], [x, p + (railTop - 50 - p) / 2, z], cream);
  }
  for (const x of [-300, 150, 650]) block(root, [60, p, M.W - 2 * p], [x, p / 2, 0], cream);   // 支撐軌腳的地樑

  // ---------------------------------------------------------------- 四邊夾爪：承板＋滑座（隨 pull、open 外移）＋擺動壓指（clamp）
  // n：外法向；along：沿邊方向；len：長度；inner：承板內緣到中心的距離
  const SIDES = [
    { n: [0, 0, 1], len: 1500, inner: SHELF_IN.z }, { n: [0, 0, -1], len: 1500, inner: SHELF_IN.z },
    { n: [1, 0, 0], len: 840, inner: SHELF_IN.x }, { n: [-1, 0, 0], len: 840, inner: SHELF_IN.x },
  ];
  const jaws = SIDES.map((s, i) => {
    const g = new THREE.Group(); g.name = `jaw ${i}`; root.add(g);
    const alongX = s.n[0] === 0, sgn = s.n[0] + s.n[2];
    const at = (a, y, d) => alongX ? [a, y, sgn * d] : [sgn * d, y, a];          // 沿邊、高、離中心距離 → 局部座標
    const size = (a, h, d) => alongX ? [a, h, d] : [d, h, a];
    block(g, size(s.len, 30, 100), at(0, M.tableY - 15, s.inner + 50), yellow).name = 'jaw shelf';
    block(g, size(s.len, 60, 74), at(0, M.tableY - 30, s.inner + 137), yellow).name = 'jaw carriage';
    // 擺動壓指：樞軸在承板外緣上方，clamp＝1 時壓指朝內蓋住鋁框上緣，0 時翻到外側
    const pivot = new THREE.Group(); pivot.position.set(...at(0, GLASS_Y + PANEL.lip + 10, s.inner + 120)); g.add(pivot);
    const finger = block(pivot, size(s.len - 300, 20, 120), [0, 0, 0], yellow); finger.name = 'jaw finger';
    finger.position.set(...(alongX ? [0, 0, -sgn * 60] : [-sgn * 60, 0, 0]));         // 由樞軸往內 120 mm
    for (const a of [-s.len / 2 + 60, s.len / 2 - 60]) block(g, size(40, GLASS_Y + PANEL.lip - M.tableY + 10, 40), at(a, (M.tableY + GLASS_Y + PANEL.lip + 10) / 2, s.inner + 120), yellow).name = 'jaw post';
    // 驅動：兩支無桿缸放在鋁框兩端的外側（長邊在 x ±880、短邊在 z ±520），滑座伸出的連接臂帶動夾爪；
    // 鋁框正下方（落料通道）不放任何驅動件。外拉 120＋退開 80 共 200 mm 行程。
    const armA = alongX ? 825 : 480, armL = alongX ? 150 : 120;
    for (const sign of [-1, 1]) {
      block(g, size(armL, 60, 74), at(sign * armA, M.tableY - 30, s.inner + 137), yellow).name = 'jaw arm';
      const a = sign * (alongX ? 880 : 520);
      const slider = block(g, size(40, 20, 40), at(a, 830, s.inner + 120), MAT.steelDark); slider.name = 'jaw drive slider';
      slider.userData.on = `jaw-drive-${i}`;
      const b0 = s.inner + 94, b1 = (alongX ? hz : hx) - 50;                 // 缸體尾端貼在檯面側樑／端樑內側面
      const body = block(root, size(40, 30, b1 - b0), at(a, 805, (b0 + b1) / 2), MAT.alu); body.name = 'jaw drive body';
      body.userData.guide = `jaw-drive-${i}`;
    }
    return { g, pivot, n: new THREE.Vector3(...s.n), alongX, sgn };
  });

  // ---------------------------------------------------------------- 中央壓板
  const press = new THREE.Group(); press.name = 'press'; root.add(press);
  block(press, [500, 40, 400], [0, 20 + 10, 0], yellow).name = 'press pad';
  block(press, [480, 10, 380], [0, 5, 0], rubber).name = 'press rubber';
  const rod = cylinder(press, 40, 1, [0, 0, 0], MAT.chrome, 'y', 20); rod.name = 'press rod';
  // 四支導桿沿壓板升降，固定襯套座由頂部小橫樑支撐。
  for (const z of [-140, 140]) {
    block(root, [460, 40, 65], [0, 1850, z], cream).name = 'press guide bridge';
    for (const x of [-180, 180]) {
      cylinder(press, 14, 920, [x, 510, z], MAT.chrome, 'y', 16).name = 'press guide rod';
      cylinder(root, 25, 60, [x, 1810, z], MAT.steelDark, 'y', 16).name = 'press guide bush';
      bolts(press, [[x - 35, 55, z]], 7);
    }
  }

  // ---------------------------------------------------------------- 剝線盒刮刀：無桿缸（core linearAxis）沿 Z，刮刀臂伸到接線盒那一排
  const scraperX = -760;
  block(root, [80, 40, 900], [scraperX, 820, 0], MAT.steelDark).name = 'scraper axis';
  const scraper = new THREE.Group(); scraper.name = 'scraper'; root.add(scraper);
  block(scraper, [90, 30, 120], [scraperX, 855, 0], yellow).name = 'scraper carriage';
  // 刮刀臂：滑座上的立柱（x −740～−700）→ 刮刀高度的連接塊 → 刮刀（x −700～−520，涵蓋接線盒 −670～−530）
  block(scraper, [40, BLADE_Y - 11 - 870, 40], [scraperX + 40, (870 + BLADE_Y - 11) / 2, 40], yellow).name = 'scraper arm';
  block(scraper, [40, 22, 70], [scraperX + 40, BLADE_Y, 25], yellow).name = 'scraper arm';
  block(scraper, [180, 22, 20], [scraperX + 150, BLADE_Y, 0], MAT.chrome).name = 'scraper blade';

  // ---------------------------------------------------------------- 餘料：長框輸送帶（南北）、短框抽屜料箱（東西）、接線盒漏斗＋滑槽
  const C = SCRAP.conveyor, belts = [-1, 1].map(sgn => {
    const top = C.top, len = C.x[1] - C.x[0] - 60, xc = (C.x[0] + C.x[1]) / 2;
    const b = beltConveyor.create({ length: len, width: C.width, top, rollerR: 30, name: `frame conveyor ${sgn > 0 ? 'S' : 'N'}`,   // 長度扣掉兩端滾筒半徑：帶面端緣就是 C.x（和 scrap-physics 的帶面一致）
      sides: [{ h: 60, t: 16, y: top - 40, z: C.width / 2 + 8, material: MAT.frame },
        { h: 20, t: 8, y: top + 10, z: C.width / 2 + 4, length: 2050, x: C.x[0] + 1025 - xc, material: MAT.alu }],   // 擋邊只做到機台東端樑前
      legs: { x: [-780 - xc, -xc, 800 - xc, 1420 - xc], size: [50, top - 70, 50], foot: false } });
    b.root.position.set(xc, 0, sgn * C.z); root.add(b.root);
    return b;
  });
  const bins = [-1, 1].map(sgn => {
    const B = SCRAP.bin, g = new THREE.Group(); g.name = `frame bin ${sgn > 0 ? 'E' : 'W'}`; root.add(g);
    const xc = sgn * (B.x[0] + B.x[1]) / 2, w = B.x[1] - B.x[0], d = B.z[1] - B.z[0], h = B.y[1] - B.y[0];
    block(g, [w, 10, d], [xc, B.y[0] + 5, 0], MAT.steel).name = 'bin floor';
    for (const s2 of [-1, 1]) block(g, [w, h, 6], [xc, B.y[0] + h / 2, s2 * (d / 2 - 3)], MAT.steel).name = 'bin side';
    for (const s2 of [-1, 1]) block(g, [6, h - 10, d - 12], [xc + s2 * (w / 2 - 3), B.y[0] + 10 + (h - 10) / 2, 0], MAT.steel).name = 'bin side';
    block(g, [w, B.y[0], d - 100], [xc, B.y[0] / 2, 0], cream).name = 'bin stand';
    block(g, [200, 40, 30], [xc, B.y[0] + h - 60, B.z[0] - 15], MAT.black).name = 'bin handle';   // 由北側抽出
    return g;
  });
  // 接線盒漏斗（四片斜板）與滑槽（底板＋兩側板）
  const F = SCRAP.funnel, fr = F.r, fs = F.throat;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const side = dx ? [0, 0, 1] : [1, 0, 0];
    slab(root, [F.x + dx * fr, F.top, F.z + dz * fr], [F.x + dx * fs, F.spout, F.z + dz * fs], 2 * fr, 6, side, MAT.steel).name = 'funnel plate';
  }
  const [cx0, cy0, cz0] = CHUTE.from, [cx1, cy1, cz1] = CHUTE.to;
  slab(root, [cx0, cy0, cz0], [cx1, cy1, cz1], CHUTE.w, 8, [1, 0, 0], MAT.steel).name = 'chute floor';
  for (const sgn of [-1, 1]) slab(root, [cx0 + sgn * (CHUTE.w / 2 + 4), cy0 + 50, cz0], [cx1 + sgn * (CHUTE.w / 2 + 4), cy1 + 50, cz1], 100, 8, [0, 1, 0], MAT.steel).name = 'chute side';
  // 長框料車（東側機外，可叉運）、接線盒料箱（北側機外）
  const scrapOut = new THREE.Group(); scrapOut.name = 'scrap carts'; scene.add(scrapOut);
  const box = (name, [x0, x1], [z0, z1], h, y0 = 0, mat = blue) => {
    const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    block(scrapOut, [w, 12, d], [xc, y0 + 6, zc], mat).name = name + ' floor';
    for (const s2 of [-1, 1]) block(scrapOut, [w, h, 8], [xc, y0 + h / 2, zc + s2 * (d / 2 - 4)], mat).name = name + ' wall';
    for (const s2 of [-1, 1]) block(scrapOut, [8, h - 12, d - 16], [xc + s2 * (w / 2 - 4), y0 + 12 + (h - 12) / 2, zc], mat).name = name + ' wall';
  };
  const K = SCRAP.cart;
  box('frame cart', K.x, K.z, K.h - 140, 140, MAT.steelBlue);
  for (const x of [K.x[0] + 150, K.x[1] - 150]) for (const z of [K.z[0] + 150, K.z[1] - 150]) {
    cylinder(scrapOut, 50, 40, [x, 50, z], MAT.black, 'x', 16).name = 'cart caster';
    block(scrapOut, [60, 40, 60], [x, 120, z], MAT.steelDark).name = 'cart caster mount';
  }
  const T = SCRAP.tote;
  box('jbox tote', T.x, T.z, T.h, 0, blue);
  // 料位感測：長框料車上緣、接線盒料箱上緣（反射式，滿料通知人員換車）
  const level = [boxSensor.create(), boxSensor.create()];
  level[0].root.position.set(K.x[1] - 60, K.h + 12, K.z[0] + 4); scrapOut.add(level[0].root);
  level[1].root.position.set((T.x[0] + T.x[1]) / 2, T.h + 12, T.z[0] + 4); scrapOut.add(level[1].root);

  // ---------------------------------------------------------------- 液壓站（頂部西北角）與電控箱
  block(root, [800, 20, 700], [-950, top + 10, -500], cream);                                  // 平台
  block(root, [700, 420, 520], [-950, top + 20 + 210, -500], blue).name = 'hydraulic tank';
  cylinder(root, 130, 360, [-1100, top + 440 + 180, -500], blue, 'y', 28);                      // 馬達
  cylinder(root, 150, 30, [-1100, top + 440 + 375, -500], MAT.steelDark, 'y', 28);
  block(root, [160, 120, 160], [-800, top + 440 + 60, -420], MAT.steelDark);                    // 閥組
  // 高壓／回油雙管：由閥組外側下行，沿北側立柱與檯面下方供應四組夾爪。
  for (const o of [-14, 14]) {
    tube(root, [[-715, 2450, -420 + o], [-500, 2410, -420 + o], [-280, 2160, -420 + o], [-180, 1770, -260 + o], [-90, 1740 + o, 0]], 9, rubber, 36).name = 'press hydraulic hose';
    const lane = o < 0 ? 0 : 18, rx = SHELF_IN.x + 390 + lane, rz = SHELF_IN.z + 390 + lane, feedY = lane ? 620 : 650;
    pipe(root, [[-800 + o, 2450, -505], [-800 + o, 2450, -990], [-1250 + o, 2450, -990], [-1250 + o, feedY, -990], [-rx, feedY, -990], [-rx, feedY, -rz]], 7, 0x567ca0, 0x252c33).mesh.name = 'hydraulic supply header';
    pipe(root, [[-rx, feedY, -rz], [rx, feedY, -rz], [rx, feedY, rz], [-rx, feedY, rz], [-rx, feedY, -rz]], 7, 0x567ca0, 0x252c33).mesh.name = 'jaw hydraulic ring';
  }
  // 後側清運口保留開放空間，以安全光柵示意防護界線；不宣稱已完成安全驗證。
  const guard = lightCurtain.create({ span: 2700, height: 1750, w: 30, d: 30, beam: { opacity: .025 }, name: 'rear safety curtain' });
  guard.root.position.set(0, 150, -975); root.add(guard.root);
  plate(root, ['FRAME DISMANTLER', 'HYDRAULIC / AUTO'], 360, 70, [650, 1895, 951], 0);
  for (const x of [-1250, 1250]) bolts(root, [[x, 1880, 956], [x, 1920, 956]], 9, 'z');
  block(root, [160, 640, 420], [-M.L / 2 - 80, 1020, -640], MAT.cabinet).name = 'control box';      // 掛在西端樑外側
  for (let i = 0; i < 6; i++) cylinder(root, 14, 10, [-M.L / 2 - 165, 1250 - Math.floor(i / 2) * 70, -700 + (i % 2) * 120], [MAT.green, MAT.red, MAT.amber][i % 3], 'x', 16);

  // ---------------------------------------------------------------- 狀態
  const PRESS_UP = M.pressUp, PRESS_DOWN = GLASS_Y;
  function set({ press: pr = 0, clamp = 0, pull = 0, open = 0, scrape = 0, belt = 0 } = {}) {
    const out = pull * M.pull + open * M.open;
    for (const j of jaws) {
      j.g.position.copy(j.n).multiplyScalar(out);
      const ang = (1 - clamp) * Math.PI;                    // 0：扣住；π：翻到外側
      if (j.alongX) j.pivot.rotation.x = j.sgn * ang; else j.pivot.rotation.z = -j.sgn * ang;
    }
    const y = PRESS_UP + (PRESS_DOWN - PRESS_UP) * pr;      // 壓板底面高度
    press.position.y = y;
    const len = PRESS_TOP - (y + 50);
    rod.scale.y = len; rod.position.y = 50 + len / 2;
    scraper.position.z = M.scrapeZ[0] + (M.scrapeZ[1] - M.scrapeZ[0]) * scrape;
    for (const b of belts) b.set({ s: belt });
  }
  set();
  return { root, set, jaws, press, scraper, belts, bins, level, bladeZ: s => M.scrapeZ[0] + (M.scrapeZ[1] - M.scrapeZ[0]) * s };
}
