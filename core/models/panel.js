// 面板級封裝（PLP）載具：Panel FOUP（panelFoup）與 Panel FOUP Load Port（panelLoadPort）。
// 外形、槽數、槽距取自公開產品規格；門、定位銷（kinematic coupling）、支撐、latch 的位置與大小公開資料沒有數字，
// 一律是示意（待 SEMI E181／E182 本文），不可拿來做介面設計。
// 兩個模型共用 foupGeometry()：門、開口、定位銷、槽位只算一次，換尺寸時才會一起變。
import * as THREE from 'three';
import { block, cylinder, decal } from '../geom/shapes.js';
import { MAT } from '../geom/materials.js';
import { defaults } from './util.js';

const group = (name, id) => { const g = new THREE.Group(); g.name = name; g.userData.coreModel = id; return g; };
const part = (name, id, parent) => { const g = new THREE.Group(); g.name = name; Object.assign(g.userData, { coreModelPart: id, cableHost: false }); parent.add(g); return g; };
const mat = (color, roughness, metalness, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const SHELL = mat(0x9fc3d1, .18, 0, { transparent: true, opacity: .34, depthWrite: false, side: THREE.DoubleSide });   // 半透明 PC：看得到槽內面板
const SHELL_FRAME = mat(0x55646e, .5, .05), DOOR = mat(0x6b7a85, .48, .05), COMB = mat(0x23282d, .55, .1), BASE = mat(0x3b444b, .55, .1);
const LP_PAINT = mat(0xe4e8ea, .45, .1), LAMP_OFF = mat(0x3a4148, .5, .1);

// 尺寸組合：'510'（510×515 面板）外形是公開產品規格；'600'（600×600）沒有公開外形，由 510 等比放大（示意）
export const PANEL_SIZES = {
  510: { panelW: 510, panelD: 515, w: 600, d: 620, h: 438, lpDepth: 739 },
  600: { panelW: 600, panelD: 600, w: 706, d: 729, h: 515, lpDepth: 810 },
};

// FOUP 局部座標：原點＝底部支承面中心，+Y 向上，+Z 是門（開口）方向。
export function foupGeometry(p = {}) {
  const S = PANEL_SIZES[p.size ?? 510] ?? PANEL_SIZES[510], P = { slots: 12, pitch: 25, slot1: 75, wall: 8, ...S, ...p };
  const front = P.d / 2, shellTop = P.h - 38;
  return {
    ...P, front, shellTop,
    baseY: 12,                                                   // 底板底面（輸送軌底面在 0）
    open: { x: P.w / 2 - 22, y0: 40, y1: shellTop - 8 },          // 殼體開口（半寬、下緣、上緣）
    door: { x: P.w / 2 - 25, y0: 43, y1: shellTop - 11, z0: front - 42, z1: front - 10 },
    panelZ: -front + P.wall + 20 + P.panelD / 2,                  // 面板中心
    slotY: i => P.slot1 + i * P.pitch,                            // 第 i 槽（0 起）支撐頂面＝面板底面
    combX: P.panelW / 2 - 18,                                     // 支撐內緣（面板兩側各搭 18 mm）
    pins: [[-150, 130], [150, 130], [0, -160]],                   // 定位銷（示意）
    latch: [-P.w * .24, P.w * .24],                               // latch key 的 X（示意）
  };
}

// ---------------------------------------------------------------- Panel FOUP
export const panelFoup = {
  meta: {
    id: 'panel-foup', name: 'Panel FOUP（面板級封裝載具）', category: '物流、工件', source: 'PanelEFEM',
    params: {
      size: { value: 510, min: 510, max: 600, step: 90, label: '面板尺寸（510＝510×515、600＝600×600）' },
      slots: { value: 12, min: 6, max: 12, step: 6, label: '槽數' },
      pitch: { value: 25, min: 25, max: 50, step: 25, unit: 'mm', label: '槽距（12 槽用 25、6 槽用 50）' },
    },
    states: { latch: { value: 0, min: 0, max: 1, label: 'latch（0 上鎖、1 開鎖）' } },
    options: {
      door: '要不要裝門（預設 true；產線上還沒合門的殼體給 false）', combs: '要不要裝支撐（預設 true）', base: '要不要裝底板（預設 true）', flange: '要不要裝頂部凸緣（預設 true）',
      shellMaterial: '殼體材質（預設半透明 PC）', name: 'root 的名稱（預設 panel-foup）',
    },
    usage: "import { panelFoup, foupGeometry } from '@core/models/panel.js';\nconst f = panelFoup.create({ size: 510, slots: 12, pitch: 25 }); parent.add(f.root);   // 原點：底部支承面中心，+Z 是門\nf.door（門群組，Load Port 開門時由站移動位置）、f.geo.slotY(i)（第 i 槽支撐頂面）、f.geo.panelZ（面板中心）；f.set({ latch: 1 })",
  },
  create(p = {}) {
    const P = { ...defaults(panelFoup.meta), ...p }, G = foupGeometry(P), id = 'panel-foup';
    const root = group(P.name ?? id, id), shell = P.shellMaterial ?? SHELL, { w, d, wall, front, shellTop } = G;
    const inner = w / 2 - wall, bodyH = shellTop - 30, midY = 30 + bodyH / 2, named = (m, n) => { m.name = n; return m; };
    // 殼體：側壁、背壁、頂板、底板；側壁外的補強肋
    for (const s of [-1, 1]) {
      named(block(root, [wall, bodyH, d - 44], [s * (w / 2 - wall / 2), midY, -22], shell), 'foup shell side');
      for (const k of [-.3, 0, .3]) named(block(root, [5, bodyH - 60, 10], [s * (w / 2 + 2.6), midY, k * d - 20], SHELL_FRAME), 'foup rib');
    }
    named(block(root, [w - 2 * wall, bodyH, wall], [0, midY, -front + wall / 2], shell), 'foup shell back');
    named(block(root, [w - 2 * wall, wall, d - 44 - wall], [0, shellTop - wall / 2, -22 + wall / 2], shell), 'foup shell top');
    named(block(root, [w - 2 * wall, wall, d - 44 - wall], [0, 34, -22 + wall / 2], SHELL_FRAME), 'foup shell bottom');
    // 門框（氣密面）
    const f0 = front - 44, fz = f0 + 22;
    for (const s of [-1, 1]) named(block(root, [22, shellTop - 30, 44], [s * (w / 2 - 11), midY, fz], SHELL_FRAME), 'foup door frame');
    named(block(root, [w - 44, 10, 44], [0, 35, fz], SHELL_FRAME), 'foup door frame');
    named(block(root, [w - 44, 8, 44], [0, shellTop - 4, fz], SHELL_FRAME), 'foup door frame');
    // 底板：定位座、AGV 輸送軌
    if (P.base !== false) {
      named(block(root, [w - 60, 18, d - 80], [0, 21, -10], BASE), 'foup base plate');
      for (const s of [-1, 1]) named(block(root, [30, 12, d - 120], [s * (w / 2 - 50), 6, -10], MAT.ppSolid), 'foup conveyor rail');
    }
    // 頂部凸緣（OHT 抓取用）
    if (P.flange !== false) {
      named(block(root, [170, 24, 170], [0, shellTop + 12, 0], BASE), 'foup flange neck');
      named(block(root, [270, 14, 270], [0, shellTop + 31, 0], BASE), 'foup top flange');
    }
    // 支撐（兩側齒排）：每槽一片，立柱貼側壁；支撐面畫低 0.7 mm，放上面板時兩個面才不會重合閃爍
    if (P.combs !== false) for (const s of [-1, 1]) {
      const len = G.panelD - 80, cw = inner - 9 - G.combX;
      for (const k of [-1, 1]) named(block(root, [8, G.slotY(G.slots - 1) - 38 + 12, 26], [s * (inner - 4.5), (38 + G.slotY(G.slots - 1) + 12) / 2, G.panelZ + k * len * .34], COMB), 'foup comb post');
      for (let i = 0; i < G.slots; i++) named(block(root, [cw, 4, len], [s * (G.combX + cw / 2), G.slotY(i) - 2.7, G.panelZ], COMB), 'foup support');
    }
    // 門
    let door = null; const keys = [];
    if (P.door !== false) {
      const D = G.door, dh = D.y1 - D.y0, cy = (D.y0 + D.y1) / 2;
      door = part('foup door', id, root);
      named(block(door, [2 * D.x, dh, D.z1 - D.z0], [0, cy, (D.z0 + D.z1) / 2], DOOR), 'foup door body');
      named(block(door, [2 * D.x - 60, 14, 1.6], [0, D.y0 + 30, D.z1 + .8], SHELL_FRAME), 'foup door trim');
      named(block(door, [2 * D.x - 60, 14, 1.6], [0, D.y1 - 30, D.z1 + .8], SHELL_FRAME), 'foup door trim');
      for (const x of G.latch) {
        cylinder(door, 26, 1.6, [x, cy, D.z1 + .8], SHELL_FRAME, 'z', 32).name = 'foup latch ring';
        const k = part('foup latch key', id, door); k.position.set(x, cy, D.z1 + 2);
        block(k, [30, 7, 1.6], [0, 0, 0], MAT.steel).name = 'foup latch slot'; keys.push(k);
      }
    }
    function set(v) { const latch = v !== null && typeof v === 'object' ? v.latch : v; if (latch !== undefined) for (const k of keys) k.rotation.z = latch * Math.PI / 2; }
    set({ latch: P.latch ?? 0 });
    return { root, params: P, geo: G, door, keys, set };
  },
};

// ---------------------------------------------------------------- Panel FOUP Load Port
// 局部座標：原點＝地面、介面板（BOLTS 面）前表面與中心線的交點；−Z 是操作側（FOUP 從這側來），+Z 是 EFEM 內側。
// FOUP 停妥（dock＝1）時 FOUP 原點在 (0, loadH, −d/2)、門面朝 +Z。門：pull 往內拉 62 mm → down 往下降，開口就讓出來。
export const LOAD_PORT = { width: 793, height: 1433, loadH: 900, dockStroke: 70, pull: 62, pinH: 42, plate: 12 };
export const panelLoadPort = {
  meta: {
    id: 'panel-load-port', name: 'Panel FOUP Load Port', category: '物流、工件', source: 'PanelEFEM',
    params: {
      size: { value: 510, min: 510, max: 600, step: 90, label: '面板尺寸（510＝510×515、600＝600×600）' },
      loadH: { value: 900, min: 850, max: 950, step: 10, unit: 'mm', label: 'FOUP 支承面高度' },
    },
    states: {
      dock: { value: 0, min: 0, max: 1, label: '載台前進（docking）' },
      clamp: { value: 0, min: 0, max: 1, label: '夾持' },
      latch: { value: 0, min: 0, max: 1, label: 'latch key（1＝開鎖）' },
      pull: { value: 0, min: 0, max: 1, label: '門往內拉' },
      down: { value: 0, min: 0, max: 0, label: '門下降（要先往內拉；站裡用 0～1）' },
    },
    options: { name: 'root 的名稱（預設 panel-load-port）', label: '前面的編號文字（例如 LP1）' },
    usage: "import { panelLoadPort } from '@core/models/panel.js';\nconst lp = panelLoadPort.create({ size: 510, label: 'LP1' }); parent.add(lp.root);   // 原點：地面、介面板前表面；+Z 是 EFEM 內側\nlp.set({ dock, clamp, latch, pull, down, lamps: { load: true } });\nlp.foupPos(dock) → FOUP 原點（局部座標）；lp.doorOffset({ pull, down }) → 門相對關閉位置的 [y, z] 位移",
  },
  create(p = {}) {
    const P = { ...defaults(panelLoadPort.meta), ...p }, G = foupGeometry({ size: P.size }), id = 'panel-load-port', L = LOAD_PORT;
    const root = group(P.name ?? id, id), W = L.width, H = L.height, T = L.plate, y0 = P.loadH, named = (m, n) => { m.name = n; return m; };
    const depthFront = G.lpDepth - 119, hole = { x: G.open.x + 6, y0: y0 + G.open.y0 - 5, y1: y0 + G.open.y1 + 4 };
    const drop = G.door.y1 - G.door.y0 + 95;                                                  // 門下降行程：門頂低於第 1 槽取片高度
    // 介面板（中央開口）
    for (const s of [-1, 1]) named(block(root, [W / 2 - hole.x, H, T], [s * (W / 2 + hole.x) / 2, H / 2, T / 2], LP_PAINT), 'lp interface plate');
    named(block(root, [2 * hole.x, hole.y0, T], [0, hole.y0 / 2, T / 2], LP_PAINT), 'lp interface plate');
    named(block(root, [2 * hole.x, H - hole.y1, T], [0, (H + hole.y1) / 2, T / 2], LP_PAINT), 'lp interface plate');
    // 前方機櫃與載台導軌
    const cz = -depthFront / 2 - 1, top = y0 - 78;
    named(block(root, [W - 40, top - 110, depthFront - 40], [0, 110 + (top - 110) / 2, cz], LP_PAINT), 'lp cabinet');
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { cylinder(root, 16, 80, [sx * (W / 2 - 70), 70, cz + sz * (depthFront / 2 - 70)], MAT.steel, 'y', 20).name = 'lp foot stem'; cylinder(root, 32, 30, [sx * (W / 2 - 70), 15, cz + sz * (depthFront / 2 - 70)], MAT.black, 'y', 24).name = 'lp foot'; }
    for (const s of [-1, 1]) named(block(root, [26, 18, depthFront - 90], [s * 230, top + 9, cz], MAT.steel), 'lp dock rail');
    named(block(root, [W - 120, 3, 3], [0, top - 90, cz - depthFront / 2 + 18.6], MAT.steelBlue), 'lp trim');
    // 狀態燈
    const lamps = {}; ['present', 'placed', 'clamped', 'load', 'unload', 'auto', 'alarm'].forEach((k, i) => {
      const m = block(root, [34, 14, 4], [-162 + i * 54, top - 50, cz - depthFront / 2 + 18], LAMP_OFF); m.name = 'lp lamp ' + k; lamps[k] = m;
    });
    if (P.label) decal(root, 170, 70, [0, top - 170, cz - depthFront / 2 + 17], [0, Math.PI, 0], [P.label], { bg: '#1f4e8c', color: '#ffffff', center: true, bold: true });
    // 載台（docking 滑台）：三支定位銷、兩支夾持爪
    const stage = part('lp dock stage', id, root), pinTop = y0 + G.baseY, deckTop = pinTop - L.pinH, sz0 = -G.d / 2;
    named(block(stage, [G.w - 90, 24, G.d - 90], [0, deckTop - 12, sz0], MAT.alu), 'lp stage plate');
    for (const s of [-1, 1]) named(block(stage, [44, deckTop - 24 - top - 18, G.d - 200], [s * 230, (deckTop - 24 + top + 18) / 2, sz0], MAT.steelDark), 'lp stage carriage');
    for (const [x, z] of G.pins) cylinder(stage, 13, L.pinH, [x, deckTop + L.pinH / 2, sz0 + z], MAT.chrome, 'y', 24, 7).name = 'lp kinematic pin';
    const clamp = part('lp clamp', id, stage);
    for (const s of [-1, 1]) named(block(clamp, [26, 16, 40], [s * 60, deckTop + 8.2, sz0 + 40], MAT.steelBlue), 'lp clamp hook');
    // 門開啟機構：lift（升降）→ pull（前後）
    const railX = W / 2 - 26, zr = T;
    for (const s of [-1, 1]) { const r = block(root, [20, y0 + 40 - 260, 22], [s * railX, (y0 + 40 + 260) / 2, zr + 11], MAT.steel); r.name = 'lp door lift rail'; r.userData.guide = 'lp-lift'; }
    named(block(root, [W - 100, 90, 60], [0, 200, zr + 30.5], MAT.steelDark), 'lp door drive');
    const lift = part('lp door lift', id, root), dy = y0 + (G.door.y0 + G.door.y1) / 2;
    for (const s of [-1, 1]) {
      const c = block(lift, [28, 90, 24], [s * railX, y0 - 60, zr + 34.5], MAT.steelDark); c.name = 'lp door carriage'; c.userData.on = 'lp-lift';
      named(block(lift, [18, dy - y0 + 120, 24], [s * (railX - 6), (dy + y0) / 2 + 15, zr + 58.6], MAT.steelDark), 'lp door arm');
      const g = block(lift, [6, 26, 86], [s * (railX - 18.2), dy, zr + 62], MAT.steel); g.name = 'lp pull rail'; g.userData.guide = 'lp-pull';
    }
    const pull = part('lp door pull', id, lift);
    named(block(pull, [2 * G.door.x - 24, G.door.y1 - G.door.y0 - 24, 22], [0, dy, 11], MAT.alu), 'lp door opener');
    const beam = block(pull, [2 * (railX - 21.4), 40, 12], [0, dy, 28.2], MAT.steelDark); beam.name = 'lp opener beam'; beam.userData.on = 'lp-pull';
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) cylinder(pull, 20, 9.6, [sx * G.door.x * .72, dy + sy * (G.door.y1 - G.door.y0) * .3, -5], MAT.black, 'z', 24, 15).name = 'lp door cup';
    const keys = G.latch.map(x => { const k = part('lp latch key', id, pull); k.position.set(x, dy, -3.2); block(k, [26, 6, 6], [0, 0, 0], MAT.chrome).name = 'lp latch blade'; return k; });
    // mapping 感測：門下降時由上往下掃過每一槽（反射式，光束是效果）
    const yMap = y0 + G.door.y1 + 7, reach = 76 + G.front - (G.panelZ + G.panelD / 2) + 12, map = part('lp mapping', id, pull);
    for (const s of [-1, 1]) {
      named(block(map, [16, 30, 14], [s * 90, y0 + G.door.y1 - 7, 29.4], MAT.steelDark), 'lp mapping bracket');
      named(block(map, [12, 8, 46], [s * 90, yMap + 6, 37.4], MAT.black), 'lp mapping head');
      const b = cylinder(map, 1.6, reach, [s * 90, yMap + 6, 14 - reach / 2], new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: .7 }), 'z', 8); b.name = 'lp mapping beam'; b.userData.fx = true; b.castShadow = false; b.visible = false;
      map.userData.beams = [...(map.userData.beams || []), b];
    }
    const S = { dock: 0, clamp: 0, latch: 0, pull: 0, down: 0 };
    function set(v = {}) {
      for (const k in S) if (v[k] !== undefined) S[k] = v[k];
      stage.position.z = (S.dock - 1) * L.dockStroke; clamp.position.y = S.clamp * (L.pinH - 16.6); lift.position.y = -S.down * drop; pull.position.z = S.pull * L.pull;
      for (const k of keys) k.rotation.z = S.latch * Math.PI / 2;
      if (v.map !== undefined) for (const b of map.userData.beams) b.visible = !!v.map;
      if (v.lamps) for (const k in lamps) lamps[k].material = v.lamps[k] ? (k === 'alarm' ? MAT.red : k === 'load' || k === 'unload' ? MAT.amber : MAT.green) : LAMP_OFF;
    }
    set({ dock: 0 });
    return {
      root, params: P, geo: G, stage, clamp, lift, pull, keys, lamps, drop, hole, set,
      foupPos: (dock = 1) => [0, y0, -G.d / 2 + (dock - 1) * L.dockStroke],
      doorOffset: ({ pull: a = 0, down: b = 0 } = {}) => [-b * drop, a * L.pull],
      mapY: (down = 0) => yMap + 6 - down * drop,          // mapping 光束高度（掃到第幾槽由站用它換算時間）
    };
  },
};
