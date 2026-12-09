// 快門產品：本體（含樞軸銷、撥桿銷、導線）、4 片葉片（小×2、大×2）、遮光板（程式內沿用 cover）。
// 本體座標：原點在本體頂面中心，x 沿寬、z 沿深（+z 朝作業員）、y 向上。單位 mm。
// 尺寸依客戶產品工程圖（2026-12-09：17.30 × 17.30 × 3.70、4-φ1.30 角孔、光圈 8.60 × 9.80、4-R0.50）
// 與放料規劃 DWG 的葉片、遮光板圖塊；銷徑、葉片腔、線圈、卡勾與導線擺法是示意，待樣品確認。
import * as THREE from 'three';
import { microTexture } from '@core/geom/surfaces.js';
import { BLADE_OUTLINE } from './blade-outline.js';

export const PART = {
  base: { w: 17.3, d: 17.3, h: 3.70, corner: 0.5, chamber: { half: 8.3, notch: 1.2 }, depth: 0.6, aperture: [8.6, 9.8, 1.6], holes: [7.45, 7.45, 0.65] },
  // 兩個樞軸（DWG 葉片圖塊的樞軸孔）：P1 前左、P2 後右（P2 的葉片是 P1 轉 180°）
  pivots: { P1: { x: -2.65, z: 7.05, yaw: 0 }, P2: { x: 2.65, z: -7.05, yaw: Math.PI } },
  pin: { pivotR: 0.32, driveR: 0.25, pivotTop: -0.05, driveTop: -0.10 },               // 葉片樞軸孔 φ0.72 → 銷 φ0.64、撥桿銷 φ0.50（銷徑為假設）
  // 葉片：slot＝撥桿銷中心（小、大葉片的長孔交會處），pick＝吸取點（C 形外側長邊中段，相對樞軸）
  blade: { t: 0.06, pitch: 0.08, gap: 0.02, holeR: 0.36, slot: { x: -2.12, z: 0.38 }, pick: { x: -3.75, z: -7.05 } },
  cover: { w: 17.1, d: 17.1, t: 0.2, float: 0.5, notch: 1.15 },   // 遮光板；放上時卡勾頂在本體邊緣，浮高 0.5 mm（卡勾為示意）
  coverPads: { x: [-6.6, 6.6], z: [-2.7, 2.7], w: 1.6, d: 2.4 },  // 避開沖孔的四個真空接觸面
  wire: { len: 27 },
};
/** 電測時葉片的關閉角度（繞樞軸，示意）；開啟＝DWG 圖塊的位置（光圈淨空） */
export const SHUTTER_CLOSE = -38 * Math.PI / 180;

/** 4 片葉片：疊放順序即組裝順序（作業標準書：小 → 大 → 大 → 小） */
export const BLADES = [
  { id: 'S1', name: '小葉片 A', kind: 'small', pivot: 'P1', layer: 0 },
  { id: 'L1', name: '大葉片 A', kind: 'large', pivot: 'P1', layer: 1 },
  { id: 'L2', name: '大葉片 B', kind: 'large', pivot: 'P2', layer: 2 },
  { id: 'S2', name: '小葉片 B', kind: 'small', pivot: 'P2', layer: 3 },
];

const matBase = new THREE.MeshStandardMaterial({ color: 0xaeb4ba, roughness: 0.43, metalness: 0.88, bumpMap: microTexture('brushed'), bumpScale: .003 });
const matFloor = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.55, metalness: 0.35 });
const matPin = new THREE.MeshStandardMaterial({ color: 0xe1e5ea, roughness: 0.18, metalness: 0.95 });
const matRotor = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.4, metalness: 0.6 });
const matCopper = new THREE.MeshStandardMaterial({ color: 0xc4834a, roughness: 0.28, metalness: 0.86 });
const matBladeS = new THREE.MeshStandardMaterial({ color: 0x39413f, roughness: 0.72, metalness: 0.22, bumpMap: microTexture('grain'), bumpScale: .0015 });
const matBladeL = new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.64, metalness: 0.28, bumpMap: microTexture('grain'), bumpScale: .0015 });
const matCover = new THREE.MeshStandardMaterial({ color: 0x161b20, roughness: 0.5, metalness: 0.55, bumpMap: microTexture('brushed'), bumpScale: .002 });
const matCut = new THREE.MeshStandardMaterial({ color: 0x70777d, roughness: .42, metalness: .8 });
const matRed = new THREE.MeshStandardMaterial({ color: 0xc8261e, roughness: 0.55 });
const matBlack = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.55 });
const matConn = new THREE.MeshStandardMaterial({ color: 0xf1efe6, roughness: 0.6 });
export const PART_MATERIALS = { matBladeS, matBladeL };

// ---- 2D 形狀工具（輸入為 (x, z)；擠出方向 +y）----
function toShape(points, Cls = THREE.Shape) { const s = new Cls(); points.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z))); s.closePath(); return s; }
const arc = (cx, cz, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cz + r * Math.sin(a)]; });
/**
 * 本體外形：圓角方形（4-R0.50），indent < 半寬時在 ±x 側邊的 |z| 4～6.4 挖卡勾避讓槽（深到 x＝indent）
 */
function outerOutline(indent = Infinity) {
  const H = PART.base.w / 2, r = PART.base.corner, pts = [], notch = indent < H;
  pts.push(...arc(H - r, -H + r, r, -Math.PI / 2, 0, 4));
  if (notch) pts.push([H, -6.4], [indent, -6.4], [indent, -4], [H, -4], [H, 4], [indent, 4], [indent, 6.4], [H, 6.4]);
  pts.push(...arc(H - r, H - r, r, 0, Math.PI / 2, 4));
  pts.push(...arc(-H + r, H - r, r, Math.PI / 2, Math.PI, 4));
  if (notch) pts.push([-H, 6.4], [-indent, 6.4], [-indent, 4], [-H, 4], [-H, -4], [-indent, -4], [-indent, -6.4], [-H, -6.4]);
  pts.push(...arc(-H + r, -H + r, r, Math.PI, Math.PI * 1.5, 4));
  return pts;
}
/** 方形、四角繞角孔內凹（葉片腔、遮光板外形）：half 半寬、角孔中心 ±hx、內凹半徑 r */
function notchedSquare(half, hx, r) {
  const e = hx - Math.sqrt(Math.max(0, r * r - (half - hx) ** 2)), pts = [];
  [[1, -1], [1, 1], [-1, 1], [-1, -1]].forEach(([sx, sz], i) => {
    const A = i % 2 ? [sx * half, sz * e] : [sx * e, sz * half], B = i % 2 ? [sx * e, sz * half] : [sx * half, sz * e];
    const cx = sx * hx, cz = sz * hx, a0 = Math.atan2(A[1] - cz, A[0] - cx);
    let d = Math.atan2(B[1] - cz, B[0] - cx) - a0; d = Math.atan2(Math.sin(d), Math.cos(d));
    // 取經過中心側（離原點較近）的那一段弧
    const mid = a => [cx + r * Math.cos(a0 + a / 2), cz + r * Math.sin(a0 + a / 2)], alt = d > 0 ? d - 2 * Math.PI : d + 2 * Math.PI;
    const sweep = Math.hypot(...mid(d)) < Math.hypot(...mid(alt)) ? d : alt;
    pts.push(...arc(cx, cz, r, a0, a0 + sweep, 10));
  });
  return pts;
}
const chamberOutline = () => notchedSquare(PART.base.chamber.half, PART.base.holes[0], PART.base.chamber.notch);
function windowPath(x, z, w, d, r) {
  return toShape(roundRectPath(w,d,r).getPoints(6).map(p => [p.x+x, -p.y+z]), THREE.Path);
}
function roundRectPath(w, d, r, Cls = THREE.Path) {
  // Shape 座標為 (x, −z)；逆時針畫圓角矩形
  const p = new Cls(), x = w / 2, y = d / 2;
  p.moveTo(-x + r, -y); p.lineTo(x - r, -y); p.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  p.lineTo(x, y - r); p.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  p.lineTo(-x + r, y); p.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  p.lineTo(-x, -y + r); p.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return p;
}
function circlePath(x, z, r) { const p = new THREE.Path(); p.absarc(x, -z, r, 0, Math.PI * 2, true); return p; }
function extrude(shape, y0, y1, mat, curveSegments = 10) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments });
  g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}
function cyl(parent, r, y0, y1, x, z, mat, seg = 18) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, y1 - y0, seg), mat);
  m.position.set(x, (y0 + y1) / 2, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}

/** 以樞軸為原點的平面旋轉（與 three.js 的 rotation.y 相同方向） */
export function rotY(x, z, a) { const c = Math.cos(a), s = Math.sin(a); return { x: x * c + z * s, z: -x * s + z * c }; }

/** 葉片在本體座標中的安裝位置：原點（吸取點、頂面）與 yaw；樞軸孔、長孔中心 */
export function bladeSeat(b) {
  const P = PART.pivots[b.pivot], B = PART.blade;
  const pick = rotY(B.pick.x, B.pick.z, P.yaw), slot = rotY(B.slot.x, B.slot.z, P.yaw);
  const y = -PART.base.depth + B.gap + b.layer * B.pitch + B.t;
  return { x: P.x + pick.x, y, z: P.z + pick.z, yaw: P.yaw, pivot: { x: P.x, z: P.z }, drive: { x: P.x + slot.x, z: P.z + slot.z } };
}
/** 撥桿銷位置（本體座標）：由葉片長孔反推 */
export function drivePin(pivotKey) { const P = PART.pivots[pivotKey], s = rotY(PART.blade.slot.x, PART.blade.slot.z, P.yaw); return { x: P.x + s.x, z: P.z + s.z }; }

// ---- 幾何建構 ----
export function createBase() {
  const g = new THREE.Group(); g.name = 'shutter-base';
  const B = PART.base, H = B.w / 2, [hx, hz, hr] = B.holes;
  const corners = [[hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz]];
  // 下層本體：光圈與四角孔貫穿
  const low = toShape(outerOutline()); low.holes.push(roundRectPath(...B.aperture)); corners.forEach(([x, z]) => low.holes.push(circlePath(x, z, hr)));
  g.add(extrude(low, -B.h, -2, matBase, 12));
  // 兩個內凹線圈腔（示意）
  const coils = [{ x: -1.4, z: -5.9 }, { x: 1.4, z: 5.9 }];
  const middle = toShape(outerOutline()); middle.holes.push(roundRectPath(...B.aperture));
  corners.forEach(([x,z]) => middle.holes.push(circlePath(x,z,hr)));
  coils.forEach(({x,z}) => middle.holes.push(windowPath(x,z,8.7,1.7,.25)));
  g.add(extrude(middle, -2, -1.3, matBase, 12));
  for(const [y0,y1,indent] of [[-1.3,-.9,H-.35],[-.9,-B.depth-.04,H-.15]]) {
    const relieved=toShape(outerOutline(indent));relieved.holes=middle.holes;
    g.add(extrude(relieved,y0,y1,matBase,12));
  }
  // 黑色底板（葉片滑動面）：葉片腔形狀，含光圈
  const floorShape = toShape(chamberOutline()); floorShape.holes.push(roundRectPath(...B.aperture));
  coils.forEach(({x,z}) => floorShape.holes.push(windowPath(x,z,8.7,1.7,.25)));
  // 底面比上層框底面高 0.01 mm：兩個底面重合會深度互搶（隱藏面，但仍是重合面）
  g.add(extrude(floorShape, -B.depth - 0.03, -B.depth, matFloor, 12));
  // 上層框：外框減葉片腔（腔的四角繞開角孔）
  const rim = toShape(outerOutline(H - .15)); rim.holes.push(toShape(chamberOutline(), THREE.Path)); corners.forEach(([x, z]) => rim.holes.push(circlePath(x, z, hr)));
  g.add(extrude(rim, -B.depth - 0.04, 0, matBase, 12));
  // 轉子座、樞軸銷、撥桿銷
  for (const key of ['P1', 'P2']) {
    const P = PART.pivots[key], D = drivePin(key);
    cyl(g, 1.1, -B.depth - 0.01, -B.depth + 0.01, P.x, P.z, matRotor, 24);   // 頂面高出底板 0.01 mm，仍在最低葉片底面（−0.58）之下
    cyl(g, PART.pin.pivotR, -B.depth, PART.pin.pivotTop, P.x, P.z, matPin, 16).name = 'pivot-' + key;
    cyl(g, PART.pin.driveR, -B.depth, PART.pin.driveTop, D.x, D.z, matPin, 14).name = 'drive-' + key;
    const bearing = new THREE.Mesh(new THREE.TorusGeometry(.8,.08,6,28),matCut);
    bearing.rotation.x = Math.PI/2; bearing.scale.z=.1; bearing.position.set(P.x,-B.depth+.006,P.z); g.add(bearing);
  }
  // Lathed fine ridges represent lacquered copper turns without hundreds of separate rings.
  for (const [i,{x,z}] of coils.entries()) {
    const profile = [];
    for(let n=0;n<=144;n++) profile.push(new THREE.Vector2(.52 + .035*Math.cos(n*Math.PI/2), -3.7+n*7.4/144));
    const winding = new THREE.Mesh(new THREE.LatheGeometry(profile,16),matCopper);
    winding.rotation.z = Math.PI/2; winding.position.set(x,-1.27,z); winding.name = 'actuator-winding-'+i;
    winding.castShadow = winding.receiveShadow = true; g.add(winding);
    for(const side of [-1,1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(.64,.64,.28,20),matRotor);
      cap.rotation.z=Math.PI/2; cap.position.set(x+side*3.9,-1.27,z); g.add(cap);
    }
  }
  // 側面螺孔（示意）
  for (const x of [-H - 0.01, H + 0.01]) for (const y of [-1.2, -2.9]) {
    const h = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), matFloor); h.position.set(x, y, 0); h.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2; g.add(h);
  }
  // 線圈座（−x 側）與紅黑導線、白色連接器（WB0812H-2P，導線約 27 mm）
  // 線圈座頂面在 −1.48：遮光板 −x 側卡勾（底端 −1.45）放到底時從上方經過
  const terminal = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.82, 5.0), matRotor); terminal.position.set(-H - 0.5, -2.39, 2.8); g.add(terminal);
  for(const z of [2.2,3.4]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(.37,12,8),matPin);
    pad.scale.set(.55,.8,1); pad.position.set(-H-1.28,-2.2,z); g.add(pad);
  }
  // 紅黑導線（27 ± 3 mm，軟線、沒有固定形狀）＋WB0812H-2P 接頭。三種形狀之間內插（userData.setWire(u)）：
  //   u＝0 鬆放：料盤與組裝治具裡收在本體 −x 側旁的 U 彎（客戶料盤格距 24 mm；實際擺法待樣品確認）
  //   u＝0.5 收攏：電測治具的撥線梳合攏，導線與接頭被收進導線槽（z 2.8 ± 1.5）
  //   u＝1 拉直：拉線叉把接頭往外推到導線拉直，接頭插合面朝 −x 等探針頭
  const W = WIRE, loose = [[-9.85,-2.2,2.8],[-10.9,-2.4,2.8],[-11.3,-2.5,0.5],[-11.3,-2.6,-5.5],[-12.1,-2.6,-7.0],[-12.9,-2.6,-5.5],[-12.9,-2.6,2.5],[-12.4,-2.7,5.2]];
  const gathered = loose.map(([x,y,z],i) => [i < 2 ? x : x - 1.2 - i * 0.9, y, W.z + (z - W.z) * 0.1]);
  const straight = loose.map(([x,y],i) => [i < 2 ? [-9.85,-10.9][i] : -10.9 + (W.rear + 10.9) * (i - 1) / (loose.length - 2), i < 2 ? y : -2.75, W.z]);
  const tubeOf = (pts, side) => {
    const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
    const off = Array.from({length:65},(_,n)=>{ const t=n/64,p=c.getPoint(t),d=c.getTangent(t); return p.add(new THREE.Vector3(-d.z,0,d.x).normalize().multiplyScalar(side)); });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(off),96,.22,8,false);
  };
  const strands = [matRed,matBlack].map((mat,i) => {
    const side = i ? -.32 : .32, shapes = [loose, gathered, straight].map(pts => tubeOf(pts, side));
    const m = new THREE.Mesh(shapes[0].clone(), mat); m.name = 'harness-' + i; m.castShadow = true; g.add(m);
    m.userData.shapes = shapes.map(geo => ({ pos: geo.attributes.position.array.slice(), nor: geo.attributes.normal.array.slice() }));
    return m;
  });
  const conn = new THREE.Group(); conn.name = 'harness-connector'; g.add(conn);
  const housing = new THREE.Mesh(new THREE.BoxGeometry(CONNECTOR.w, CONNECTOR.h, CONNECTOR.l), matConn); housing.name = 'harness-connector'; conn.add(housing);
  for (const x of [-.4, .4]) {
    const socket = new THREE.Mesh(new THREE.PlaneGeometry(.5,.8),matBlack);
    socket.position.set(x, 0, CONNECTOR.l / 2 + .015); conn.add(socket);   // 插合面（本地 +z），離外殼端面 0.015 mm，不重合
  }
  // 接頭三種姿態：鬆放時插合面朝 +z；收攏、拉直時沿導線槽、插合面朝 −x（繞 y 轉 −90°）
  const cPose = [
    { p: CONNECTOR.center, yaw: 0 },
    { p: [gathered.at(-1)[0] - CONNECTOR.l / 2, -2.95, W.z], yaw: -Math.PI / 2 },
    { p: [W.rear - CONNECTOR.l / 2, -2.95, W.z], yaw: -Math.PI / 2 },
  ];
  const lerp3 = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
  g.userData.setWire = u => {
    u = Math.min(1, Math.max(0, u)); const k = u < .5 ? 0 : 1, t = u < .5 ? u * 2 : (u - .5) * 2;
    for (const m of strands) {
      const A = m.userData.shapes[k], B = m.userData.shapes[k + 1], pos = m.geometry.attributes.position, nor = m.geometry.attributes.normal;
      for (let j = 0; j < pos.array.length; j++) { pos.array[j] = A.pos[j] + (B.pos[j] - A.pos[j]) * t; nor.array[j] = A.nor[j] + (B.nor[j] - A.nor[j]) * t; }
      pos.needsUpdate = nor.needsUpdate = true; m.geometry.computeBoundingBox(); m.geometry.computeBoundingSphere();
    }
    conn.position.set(...lerp3(cPose[k].p, cPose[k + 1].p, t)); conn.rotation.y = cPose[k].yaw + (cPose[k + 1].yaw - cPose[k].yaw) * t;
    g.userData.wire = u;
  };
  g.userData.setWire(0);
  return g;
}
/** 連接器（本體座標，鬆放時）：中心、插合面（+z 面）、外殼寬 w（插合面寬）、高 h、長 l（沿導線） */
export const CONNECTOR = { center: [-12.4, -2.7, 6.7], face: 8.2, w: 2.4, h: 1.4, l: 3.0 };
/** 導線（本體座標）：長 27 ± 3 mm（本體邊到接頭外端）；電測治具導線槽中心 z、拉直時接頭後端（導線側）x */
export const WIRE = { len: 27, z: 2.8, rear: -(17.3 / 2) - 27 + 3.0 };

const bladeGeoCache = {};
function bladeShape(kind) { return toShape(BLADE_OUTLINE[kind].outline); }
function bladeGeometry(kind) {
  if (bladeGeoCache[kind]) return bladeGeoCache[kind];
  const B = PART.blade, s = bladeShape(kind);
  s.holes.push(circlePath(0, 0, B.holeR), toShape(BLADE_OUTLINE[kind].slot, THREE.Path));
  const g = new THREE.ExtrudeGeometry(s, { depth: B.t, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(-Math.PI / 2); g.translate(-B.pick.x, -B.t, -B.pick.z);   // 原點＝吸取點、頂面
  return (bladeGeoCache[kind] = g);
}
/** 葉片：群組原點＝吸嘴吸取點（葉片頂面）；樞軸孔在本地 (−pick.x, −pick.z) */
export function createBlade(kind) {
  const g = new THREE.Group(); g.name = 'blade-' + kind;
  const m = new THREE.Mesh(bladeGeometry(kind), kind === 'small' ? matBladeS : matBladeL); m.castShadow = m.receiveShadow = true; g.add(m);
  return g;
}
/** 葉片外形（群組座標，(x, z)），供相機標記描邊 */
export function bladeOutline(kind) { const B = PART.blade; return BLADE_OUTLINE[kind].outline.map(([x, z]) => ({ x: x - B.pick.x, z: z - B.pick.z })); }
/** 葉片在料盤格內的外形中心（相對吸取點）：料格以外形置中 */
export function bladeCenter(kind) {
  const o = bladeOutline(kind), xs = o.map(p => p.x), zs = o.map(p => p.z);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
}
/** 葉片本地的樞軸孔、長孔中心（群組座標） */
export function bladeHoles() { const B = PART.blade; return { pivot: { x: -B.pick.x, z: -B.pick.z }, slot: { x: B.slot.x - B.pick.x, z: B.slot.z - B.pick.z } }; }

/** 遮光板的沖孔（本體座標）：光圈、兩個樞軸避讓孔、3 個小槽（DWG 遮光板圖塊） */
export const COVER_HOLES = {
  pivots: [[-2.65, 7.05, .375], [2.65, -7.05, .375]],
  slots: [[7.75, -5.15, .4, 1.8], [-7.0, 1.16, 1.4, .36], [-5.46, 3.72, .5, 1.34]],
};
export function createCover() {
  const g = new THREE.Group(); g.name = 'cover';
  const C = PART.cover, s = toShape(notchedSquare(C.w / 2, PART.base.holes[0], C.notch)); s.holes.push(roundRectPath(...PART.base.aperture));
  for (const [x, z, r] of COVER_HOLES.pivots) s.holes.push(circlePath(x, z, r));
  for (const [x, z, w, d] of COVER_HOLES.slots) s.holes.push(windowPath(x, z, w, d, Math.min(w, d) * .4));
  const plate = extrude(s, -C.t, 0, [matCover,matCut], 12); plate.name='stamped-cover'; g.add(plate);
  // 4 個卡勾：折向下、卡入本體側邊（示意；作業標準書只要求貼平，卡勾待樣品確認）
  const H = PART.base.w / 2;
  for (const side of [-1,1]) for(const z of [-5.2,5.2]) {
    const clip=new THREE.Group();clip.name='cover-clip';clip.userData.side=side;g.add(clip);
    const tab = new THREE.Mesh(new THREE.BoxGeometry(C.t, 1.3, 2.2), matCover); tab.position.set(side*H,-.8,z);tab.castShadow=true;clip.add(tab);
    const hook=new THREE.Mesh(new THREE.BoxGeometry(.35,.2,2.0),matCover);hook.position.set(side*(H-.075),-1.3,z);clip.add(hook);
    const bridge=new THREE.Mesh(new THREE.BoxGeometry(1,.2,2.2),matCover);bridge.position.set(side*(H-.05),-.1,z);bridge.scale.x=.3;bridge.name='clip-bridge';g.add(bridge);
    clip.userData.bridge=bridge;
  }
  return g;
}

export function setCoverFlex(cover,gap) {
  // A schematic spring deflection: ramp on the lead-in, snap into the relief.
  const flex=gap>=.095 && gap<1.5 ? Math.min(.2,(1.5-gap)/.3*.2) : 0, H = PART.base.w / 2;
  for(const clip of cover.children.filter(c=>c.name==='cover-clip')) {
    const side=clip.userData.side;clip.position.x=side*flex;
    const bridge=clip.userData.bridge;bridge.scale.x=.3+flex;bridge.position.x=side*(H-.05+flex/2);
  }
}

/**
 * 成品（本體＋4 片葉片＋遮光板）：料盤中已完成的格子、電測治具上的前一顆。
 * 葉片掛在樞軸群組上，userData.setShutter(c) 以 c（0＝開、1＝關）轉動葉片示意快門動作。
 */
export function createAssembly({ blades = true, cover = true } = {}) {
  const g = new THREE.Group(); g.name = 'assembly'; g.add(createBase());
  const hinges = [];
  if (blades) for (const b of BLADES) {
    const s = bladeSeat(b), P = PART.pivots[b.pivot], hinge = new THREE.Group();
    hinge.position.set(P.x, s.y, P.z); hinge.rotation.y = s.yaw; g.add(hinge); hinges.push({ hinge, yaw: s.yaw });
    const m = createBlade(b.kind); m.position.set(PART.blade.pick.x, 0, PART.blade.pick.z); hinge.add(m);
  }
  if (cover) { const c = createCover(); c.position.y = PART.cover.t; g.add(c); }
  g.userData.setShutter = c => { for (const h of hinges) h.hinge.rotation.y = h.yaw + c * SHUTTER_CLOSE; };
  g.userData.setWire = u => g.children[0].userData.setWire(u);
  return g;
}
