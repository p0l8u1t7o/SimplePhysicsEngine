// machine.json 裡 ref 是 local:… 的零件（core/machine 的站內零件）。外形在 machine.js、robots.js、body-scene.js、workpiece.js。
import * as THREE from 'three';
import { TABLE, FRAME, INPUT, INDEX, OUT, DOCK, NO_BOM, machine, nestPos } from './layout.js';
import { buildFrame, buildInput, buildIndex, buildFlip, buildDock, buildOutfeed, buildCoverModule, buildIndicators } from './machine.js';
import { buildBodyTool, buildCoverTool, buildQuickChange, QC, TCP } from './robots.js';
import { buildCameraRig } from './body-scene.js';
import { workMesh, flatPose } from './workpiece.js';

const UP = [0, 1, 0], DOWN = [0, -1, 0];
const defOf = id => machine.items.find(i => i.id === id), originOf = d => d.pos ?? [d.offset[0], TABLE + d.offset[1], d.offset[2]];
// 外形函式都用世界座標畫：先畫在一個反向平移的群組裡，項目放到定位後剛好回到原來的世界座標
function placed(id, build) {
  const def = defOf(id), p = originOf(def), root = new THREE.Group(), world = new THREE.Group(); root.add(world);
  if (def.rot) world.quaternion.setFromEuler(new THREE.Euler(...def.rot.map(v => v * Math.PI / 180))).invert();
  world.position.set(-p[0], -p[1], -p[2]).applyQuaternion(world.quaternion);
  return { ...(build(world) || {}), root };
}
// 從 IN 取出來單獨成項目的既有設備：原本的群組標記帶不過來，要自己標
const existing = part => { part.root.userData.noBom = NO_BOM; return part; };
const local = (id, [x, y, z]) => { const p = originOf(defOf(id)); return [x - p[0], y - p[1], z - p[2]]; };

// 參數與狀態的名稱、單位、範圍：編輯分頁與提示詞修改用來顯示與擋掉不合理的值（外形由 layout.js 讀 machine.json，不是讀傳進來的參數）
const mm = (label, min, max) => ({ label, unit: 'mm', min, max }), st = (...names) => Object.fromEntries(names.map(n => [n, { value: 0 }]));
const META = {
  frame: { params: { x0: mm('左緣 X', -3000, 0), x1: mm('右緣 X', 0, 3000), z0: mm('主框後緣 Z', -2000, 0), z1: mm('前緣 Z', 0, 2000), cabinetZ0: mm('電控櫃後緣 Z', -2500, 0), height: mm('機台高度', 1200, 2600), table: mm('台面高度', 600, 1100), plate: mm('台面板厚', 10, 40) } },
  input: { params: { load: mm('上料停點 X', -2000, 0), ccd1: mm('CCD1 停點 X', -2000, 0), ccd2: mm('CCD2 停點 X', -2000, 0), pick: mm('取件停點 X', -2000, 0), nestTop: mm('治具面高度', 50, 400) } },
  'input-lane-1': { states: st('x') }, 'input-lane-2': { states: st('x') },
  'ccd-gantry': { params: { top: mm('橫梁高度', 400, 1000), z0: mm('橫移起點 Z', -600, 900), z1: mm('橫移終點 Z', -600, 900) }, states: st('y1', 'z1', 'y2', 'z2') },
  'index-table': { params: { r: mm('工位半徑', 100, 400), plateR: mm('轉盤半徑', 150, 500), pitch: mm('治具切向間距', 40, 200), top: mm('轉盤高度', 50, 400), nestTop: mm('治具面高度', 50, 450) }, states: st('th') },
  'flip-station': { params: { colX: mm('立柱 X', -200, 300), beamY: mm('橫梁高度', 400, 1000), park: mm('待命高度', 150, 700), turn: mm('翻轉高度', 150, 700), stroke: mm('滑台行程（單側）', 20, 300) }, states: st('x', 'py', 'rot', 'open', 'grip') },
  'tool-dock': { params: { pitch: mm('兩格間距', 100, 400) } },
  'outfeed-belt': { params: { length: mm('皮帶長度', 300, 3000), width: mm('皮帶寬度', 100, 600), top: mm('皮帶面高度', 50, 400), place: mm('放件位置（離入口）', 0, 1000) }, states: st('s') },
  'cover-module': { params: { present: mm('拍攝距離', 50, 400) } },
  'body-tool': { states: st('open') }, 'cover-tool': { states: st('open') },
  'camera-rig': { params: { lean: { label: '往 Robot-2 傾斜', unit: '°', min: 0, max: 45 } } },
};
const withMeta = parts => Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, { ...p, meta: { params: {}, states: {}, ...(META[k] || {}) } }]));

// kind：'body'（本體）或 'cover'（端蓋）。每次建場景呼叫一次：入料的三台設備（X1、X2、GAN）由 IN 一起畫好，再各自取走自己的部分
export function localParts(kind) {
  let input = null;
  const lane = i => ({ create: (_, { id }) => { const L = input.lanes[i], mid = (INPUT.load + INPUT.pick) / 2;
    return { ...existing(placed(id, g => { g.add(L.ax.root); })), set: ({ x }) => L.ax.set({ pos: x - mid }), ports: [{ id: 'nest', kind: 'place', pos: [0, 120, 0], dir: UP, on: L.car }] }; } });
  const tool = (build, suffix) => ({ create: (_, { id }) => { const rn = `R${id[1]}`, t = build(`${rn}-${suffix}`), tcp = suffix === 'cover-tool' ? TCP.cover : rn === 'R1' ? TCP.bodyO : TCP.bodyF;
    return { ...t, set: ({ open }) => t.setOpen(open), ports: [{ id: 'qc', kind: 'tool', pos: [0, 0, 0], dir: [0, 0, -1] }, { id: 'tcp', kind: 'tcp', pos: [0, 0, tcp - TCP.qc], dir: [0, 0, 1] }] }; } });
  return withMeta({
    frame: { create: (_, { id }) => ({ ...placed(id, g => { buildFrame(g); }), ports: [{ id: 'table', kind: 'mount', pos: [0, TABLE, 0], dir: UP }, { id: 'top', kind: 'mount', pos: [0, FRAME.h, 0], dir: UP }] }) },
    // 上料位：還沒輪到的料先放在這裡（畫面上不顯示）
    input: { create: (_, { id }) => ({ ...placed(id, g => (input = buildInput(g))), ports: [1, 2].map(k => ({ id: `load${k}`, kind: 'mount', pos: local(id, [INPUT.load, INPUT.nestTop, INPUT.lanes[k - 1]]), dir: UP })) }) },
    'input-lane-1': lane(0), 'input-lane-2': lane(1),
    // y1／y2：兩支橫移軸的世界 Z；z1／z2：升降軸往下的行程
    'ccd-gantry': { create: (_, { id }) => { const mid = (INPUT.gantryZ[0] + INPUT.gantryZ[1]) / 2;
      return { ...existing(placed(id, g => { for (const Y of input.ys) g.add(Y.y.root, Y.zc); })), set: s => input.ys.forEach((Y, i) => { const y = s[`y${i + 1}`]; Y.y.set({ pos: y - mid }); Y.zc.position.set(Y.x, INPUT.gantryY - 230, y); Y.zSlide.position.y = -s[`z${i + 1}`]; }) }; } },
    'index-table': { create: (_, { id }) => { const t = placed(id, buildIndex);
      // n1～n4：四個治具，n1 一開始在左工位；分度台每轉一次換下一個
      const ports = [0, 1, 2, 3].map(k => { const p = nestPos(180 + 90 * k, kind, 0); return { id: `n${k + 1}`, kind: 'place', pos: [p.x - INDEX.c[0], INDEX.nestTop, p.z - INDEX.c[1]], dir: UP, on: t.plate }; });
      return { ...t, set: ({ th }) => { t.plate.rotation.y = th * Math.PI / 180; }, ports: [{ id: 'mount', kind: 'mount', pos: [0, 0, 0], dir: DOWN }, ...ports] }; } },
    'flip-station': { create: (_, { id }) => { const f = placed(id, buildFlip); return { ...f, ports: [{ id: 'mount', kind: 'mount', pos: [0, 0, 0], dir: DOWN }, { id: 'grip', kind: 'place', pos: [0, 0, 0], dir: UP, on: f.rotor }] }; } },
    // use：這批要用的爪掛的格位；park：放回上一批的爪
    'tool-dock': { create: (_, { id }) => { const D = DOCK[`R${id[4]}`]; return { ...placed(id, g => { buildDock(g, `R${id[4]}`); }), ports: ['use', 'park'].map((k, i) => ({ id: k, kind: 'tool', pos: local(id, [D.x, D.y - 10, D.z[i]]), dir: DOWN })) }; } },
    'outfeed-belt': { create: (_, { id }) => { const L = OUT[id.toLowerCase()], b = placed(id, g => ({ belt: buildOutfeed(g, id.toLowerCase()) })), on = new THREE.Object3D(); on.name = 'belt port'; b.root.add(on);
      return { ...b, set: ({ s }) => { b.belt.set({ s }); on.position.x = s; }, ports: [{ id: 'mount', kind: 'mount', pos: [0, 0, 0], dir: DOWN }, { id: 'belt', kind: 'belt', pos: local(id, [OUT.placeX, OUT.top, L.z]), dir: UP, on }] }; } },
    'cover-module': { create: (_, { id }) => placed(id, g => buildCoverModule(g, id)) },
    indicators: { create: (_, { id }) => placed(id, buildIndicators) },
    'quick-change': { create: (_, { id }) => ({ root: buildQuickChange(`R${id[2]}-qc`), ports: [{ id: 'mount', kind: 'mount', pos: [0, 0, 0], dir: [0, 0, -1] }, { id: 'tool', kind: 'tool', pos: [0, 0, QC.robot], dir: [0, 0, 1] }] }) },
    'body-tool': tool(buildBodyTool, 'body-tool'),
    'cover-tool': tool(buildCoverTool, 'cover-tool'),
    'camera-rig': { create: (_, { id }) => placed(id, g => ({ unit: buildCameraRig(g, id) })) },
    // 工件：根部在底面中心、來料角度 0；網格依各自的 CAD 原點擺進去
    workpiece: { create: (_, { id }) => { const root = new THREE.Group(), mesh = workMesh(kind, `part-${id[1]}`); root.name = `work-${id[1]}`; mesh.matrix.copy(flatPose(kind, 'O', 0, 0, 0, 0)); root.add(mesh); return { root, mesh }; } },
  });
}
