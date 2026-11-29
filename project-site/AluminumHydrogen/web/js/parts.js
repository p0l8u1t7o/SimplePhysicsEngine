// 本站共用的小零件：材質、配管（圓角折線＋流動光點）、閥件、數位壓力計、儀表與文字。
// 這些在 core/models 沒有現成模型（製程用 2 通電磁閥、卡套球閥、安全閥、比例閥、數位壓力計、MFC），先在站裡暫代並登記到 core/REQUESTS.md。
import * as THREE from 'three';
import { block, cylinder, rod } from '@core/geom/shapes.js';
import { MAT, std, finished } from '@core/geom/materials.js';
import { liveScreen } from '@core/models/equipment.js';
import { mergeGeometries } from '@core/vendor/addons/utils/BufferGeometryUtils.js';

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const D2R = Math.PI / 180;

// ---------------------------------------------------------------- 材質
export const M = {
  ss: finished(std(0xc7cdd3, .26, .88), 'metal'),          // SUS316（拉絲）
  ssDark: std(0x8f979e, .35, .8),
  tube: std(0xd5dadf, .22, .9),                            // SUS316 無縫管
  paint: std(0x2f4b66, .55, .25),                          // 機架烤漆（深藍）
  panel: finished(std(0xd6dad6, .6, .12), 'polymer'),      // 側板烤漆（淺灰）
  panelDark: std(0x56606a, .6, .2),
  glass: new THREE.MeshStandardMaterial({ color: 0xa8cde8, roughness: .08, metalness: 0, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }),
  alu: finished(MAT.alu, 'metal'),
  brass: std(0xb08d48, .35, .8),
  coil: std(0x23272c, .55, .2),
  red: std(0xd8372d, .5, .1), orange: std(0xe57a22, .5, .1), blue: std(0x2a6fc0, .5, .15), yellow: std(0xf0c419, .45, .1),
  green: std(0x2e9a58, .5, .1), white: std(0xeef0f0, .5, .05), black: std(0x1c2024, .6, .15), rubber: std(0x15181b, .9, 0),
  gasket: std(0xc8452c, .7, 0),                            // 紅色矽膠墊（照片）
  ptfe: std(0xf1f1ec, .4, 0, { transparent: true, opacity: .55, depthWrite: false }),
  fcBody: finished(std(0xe8e9e4, .55, .1), 'polymer'),     // 燃料電池模組外殼（米白）
  rack: std(0x2c3137, .6, .35),
  hdpe: std(0xf2f2ea, .5, 0, { transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide }),
  plateAl: std(0xb9c3cb, .3, .75),
  plateSpent: std(0xe4e2da, .85, .05),                     // 反應後的氫氧化鋁殼
  // 槽體透視材質（main.js 可切換不透明）：深度不寫入，讓液面、氣泡、燃料匣看得到
  skin: new THREE.MeshStandardMaterial({ color: 0xc5ccd2, roughness: .25, metalness: .85, transparent: true, opacity: .34, depthWrite: false, side: THREE.DoubleSide }),
  jacketSkin: new THREE.MeshStandardMaterial({ color: 0x9fb4c4, roughness: .3, metalness: .7, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }),
  water: new THREE.MeshStandardMaterial({ color: 0x5fb5ee, roughness: .15, metalness: 0, transparent: true, opacity: .55, depthWrite: false, emissive: 0x0b3a63, emissiveIntensity: .35 }),
  slurry: new THREE.MeshStandardMaterial({ color: 0xc9cfd2, roughness: .6, metalness: 0, transparent: true, opacity: .8, depthWrite: false }),
  bubble: new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: .75, depthWrite: false }),
};
const shade = m => { m.castShadow = m.receiveShadow = true; return m; };

// ---------------------------------------------------------------- 配管：折線在轉角處以 bend 半徑倒圓（二次曲線），回傳路徑供流動光點取樣
export function roundedPath(pts, R) {
  const P = pts.map(p => (p.isVector3 ? p.clone() : V(...p))), cp = new THREE.CurvePath();
  let cur = P[0].clone();
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], b = P[i], c = P[i + 1];
    const d1 = b.clone().sub(a), d2 = c.clone().sub(b), l1 = d1.length(), l2 = d2.length();
    d1.normalize(); d2.normalize();
    if (d1.dot(d2) > .9999) continue;
    const rr = Math.min(R, l1 / 2, l2 / 2);
    const p1 = b.clone().addScaledVector(d1, -rr), p2 = b.clone().addScaledVector(d2, rr);
    if (cur.distanceTo(p1) > 1e-6) cp.add(new THREE.LineCurve3(cur.clone(), p1));
    cp.add(new THREE.QuadraticBezierCurve3(p1, b.clone(), p2));
    cur = p2;
  }
  cp.add(new THREE.LineCurve3(cur, P.at(-1).clone()));
  return cp;
}
// 管線：一條 TubeGeometry（SUS316 管或軟管），name 給檢查報告
export function pipeRun(parent, pts, { r = 6.35, mat = M.tube, bend, name = 'pipe', radial = 10 } = {}) {
  const path = roundedPath(pts, bend ?? Math.max(r * 3.2, 20)), L = path.getLength();
  // 直段只需兩個端面；彎頭保留八段，不再依整條管長均勻切成大量短環。
  // 流動粒子仍取原始弧長路徑，因此流速、管端與製程狀態不變。
  const sections = [], samples = [];
  let segments = 0;
  for (const curve of path.curves) {
    const count = curve.isLineCurve3 ? 1 : 8;
    sections.push({ curve, first: segments, count }); segments += count;
    for (let i = 0; i < count; i++) samples.push(sections.at(-1));
  }
  class PipeSampling extends THREE.Curve {
    at(u) { const v = Math.min(segments, Math.max(0, u * segments)), section = samples[Math.min(segments - 1, Math.floor(v))]; return [section.curve, (v - section.first) / section.count]; }
    getPoint(u, target) { return this.getPointAt(u, target); }
    getPointAt(u, target) { const [curve, t] = this.at(u); return curve.getPoint(t, target); }
    getTangentAt(u, target) { const [curve, t] = this.at(u); return curve.getTangent(t, target); }
  }
  const mesh = shade(new THREE.Mesh(new THREE.TubeGeometry(new PipeSampling(), segments, r, radial, false), mat));
  // 檢查器沿原始逐段中心線建立 OBB；保留完整路徑，避免以少量整管取樣漏掉彎頭。
  mesh.geometry.parameters.path = path;
  mesh.name = name; parent.add(mesh);
  return { mesh, path, length: L, r };
}

// 流動光點：沿路徑移動的發光短段（InstancedMesh，標 fx 不參與檢查）。位置只由時間決定：s = (t·速度) mod 間距
const UP = V(0, 1, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _t = new THREE.Vector3();
export function flowDots(parent, path, { color, r = 7, spacing = 70, dash = 26, name = 'flow' } = {}) {
  const L = path.getLength(), n = Math.max(2, Math.floor(L / spacing));
  const geo = new THREE.CapsuleGeometry(r, dash, 2, 6);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .92, depthWrite: false, toneMapped: false });
  const im = new THREE.InstancedMesh(geo, mat, n); im.name = name; im.userData.fx = true; im.frustumCulled = false; im.renderOrder = 3;
  parent.add(im);
  // 弧長查表（取樣 2 mm 一點以內）
  const N = Math.max(32, Math.ceil(L / 8)), pos = [], tan = [];
  for (let i = 0; i <= N; i++) { const u = i / N; pos.push(path.getPointAt(u)); tan.push(path.getTangentAt(u)); }
  let lastOffset = NaN, lastDir = 0;
  function set(t, on, { speed = 260, dir = 1, color: c } = {}) {
    im.visible = !!on;
    mat.color.setHex(c ?? color);
    if (!on) { lastOffset = NaN; return; }
    const off = (((t * speed) % spacing) + spacing) % spacing;
    if (off === lastOffset && dir === lastDir) return; lastOffset = off; lastDir = dir;
    for (let i = 0; i < n; i++) {
      let s = i * spacing + off; s = dir > 0 ? s : L - s;
      const u = Math.min(1, Math.max(0, s / L)) * N, k = Math.min(N - 1, Math.floor(u)), f = u - k;
      _p.copy(pos[k]).lerp(pos[k + 1], f); _t.copy(tan[k]).lerp(tan[k + 1], f).normalize();
      _q.setFromUnitVectors(UP, _t); _m.compose(_p, _q, _s); im.setMatrixAt(i, _m);
    }
    im.instanceMatrix.needsUpdate = true;
  }
  set(0, false);
  return { mesh: im, set, length: L };
}

// 沿方向向量擺放的群組：本地 +Y 對準 dir
export function aligned(parent, at, dir, name) {
  const g = new THREE.Group(); g.name = name || 'fitting'; g.position.set(...at);
  g.quaternion.setFromUnitVectors(UP, V(...dir).normalize()); parent.add(g); return g;
}
// 管接頭（卡套螺帽）：沿管軸的六角
export function fitting(parent, at, dir, r = 6.35, name = 'compression fitting') {
  const g = aligned(parent, at, dir, name);
  const n = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.9, r * 1.9, r * 3, 6), M.ssDark); n.name = name; g.add(shade(n)); return g;
}

// ---------------------------------------------------------------- 2 通電磁閥（1/2"，直動式，前後卡套）：at 在管路上、dir 是管軸方向、up 是線圈方向
export function solenoidValve2(parent, at, dir, { up = [0, 1, 0], tag = '', name = 'XV' } = {}) {
  const g = new THREE.Group(); g.name = name; g.position.set(...at); parent.add(g);
  const x = V(...dir).normalize(), y = V(...up).normalize(), z = x.clone().cross(y).normalize();
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  block(g, [56, 40, 42], [0, 0, 0], M.ss).name = name + ' body';
  for (const s of [-1, 1]) cylinder(g, 12, 18, [s * 36, 0, 0], M.ssDark, 'x', 6).name = name + ' fitting';
  cylinder(g, 9, 14, [0, 27, 0], M.ss, 'y', 12);                                       // 閥蓋
  cylinder(g, 23, 52, [0, 60, 0], M.coil, 'y', 18).name = name + ' coil';             // 線圈
  block(g, [30, 30, 22], [0, 66, 30], M.black).name = name + ' DIN connector';       // DIN 接頭
  const led = cylinder(g, 4, 3, [0, 74, 41.5], std(0x224422, .4, 0, { emissive: 0x29ff70, emissiveIntensity: 0 }), 'z', 10);
  led.name = name + ' LED';
  return { root: g, set(open) { led.material.emissiveIntensity = open ? 2.2 : 0; led.material.color.setHex(open ? 0x52ff8f : 0x224422); } };
}
// 卡套球閥（手動）：把手平行管軸＝開
export function ballValve(parent, at, dir, { up = [0, 1, 0], size = 1, open = true, color = M.red, name = 'ball valve' } = {}) {
  const g = new THREE.Group(); g.name = name; g.position.set(...at); parent.add(g);
  const x = V(...dir).normalize(), y = V(...up).normalize(), z = x.clone().cross(y).normalize();
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const s = size;
  cylinder(g, 17 * s, 44 * s, [0, 0, 0], M.ss, 'x', 16).name = name + ' body';
  for (const k of [-1, 1]) cylinder(g, 11 * s, 20 * s, [k * 31 * s, 0, 0], M.ssDark, 'x', 6).name = name + ' nut';
  cylinder(g, 5 * s, 18 * s, [0, 24 * s, 0], M.ssDark, 'y', 8);
  const h = new THREE.Group(); h.position.set(0, 34 * s, 0); g.add(h);
  block(h, [92 * s, 6, 16 * s], [36 * s, 0, 0], color).name = name + ' lever';
  h.rotation.y = open ? 0 : Math.PI / 2;
  return { root: g, handle: h, set(o) { h.rotation.y = o ? 0 : Math.PI / 2; } };
}
// 安全閥（彈簧式，角型）：入口朝 −Y（本地），出口朝 +X
export function reliefValve(parent, at, { yaw = 0, name = 'PSV' } = {}) {
  const g = new THREE.Group(); g.name = name; g.position.set(...at); g.rotation.y = yaw; parent.add(g);
  cylinder(g, 15, 30, [0, 15, 0], M.brass, 'y', 6);
  cylinder(g, 22, 40, [0, 50, 0], M.brass, 'y', 16).name = name + ' body';
  cylinder(g, 13, 30, [26, 50, 0], M.brass, 'x', 12).name = name + ' outlet';
  cylinder(g, 16, 70, [0, 105, 0], M.brass, 'y', 16, 12).name = name + ' bonnet';
  cylinder(g, 10, 16, [0, 148, 0], M.red, 'y', 12);
  block(g, [46, 5, 8], [18, 144, 0], M.ssDark);
  return { root: g, outlet: V(41, 50, 0) };
}
// 比例式電動閥（球閥＋電動致動器，開度指示）
export function propValve(parent, at, dir, { name = 'PV' } = {}) {
  const v = ballValve(parent, at, dir, { name, color: M.black });
  v.handle.visible = false;
  block(v.root, [70, 62, 62], [0, 70, 0], M.blue).name = name + ' actuator';
  const dome = new THREE.Mesh(new THREE.SphereGeometry(18, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(0xf5d63a, .3, 0, { transparent: true, opacity: .85 }));
  dome.position.set(0, 101, 0); v.root.add(dome);
  const pointer = block(v.root, [28, 4, 5], [0, 104, 0], M.red);
  return { root: v.root, set(open) { pointer.rotation.y = open * Math.PI / 2; } };
}
// 熱電偶頭（鋁接線頭＋保護管）
export function thermocouple(parent, at, dir, { name = 'TE' } = {}) {
  const g = aligned(parent, at, dir, name);
  cylinder(g, 6, 70, [0, 35, 0], M.ssDark, 'y', 10);
  cylinder(g, 22, 34, [0, 86, 0], M.alu, 'y', 16).name = name + ' head';
  cylinder(g, 23, 8, [0, 107, 0], M.alu, 'y', 16);
  cylinder(g, 7, 22, [0, 86, 26], M.black, 'z', 10);
  return g;
}

// ---------------------------------------------------------------- 數位壓力計（顯示值由時間決定，畫面只在數值改變時重畫）
export function digitalGauge(parent, at, facing, { name = 'PG', unit = 'barg', tag = '' } = {}) {
  const g = new THREE.Group(); g.name = name; g.position.set(...at); g.rotation.y = facing; parent.add(g);
  cylinder(g, 8, 40, [0, -36, 0], M.ssDark, 'y', 6);                              // 螺紋接頭
  cylinder(g, 42, 34, [0, 0, 0], M.ss, 'z', 28).name = name + ' case';
  cylinder(g, 38, 3, [0, 0, 18], M.black, 'z', 28);
  const scr = liveScreen(56, 28, 192, 96);
  scr.mesh.position.set(0, 6, 20.6); g.add(scr.mesh);
  block(g, [10, 6, 3], [-14, -20, 19], M.black); block(g, [10, 6, 3], [14, -20, 19], M.black);
  function set(v, state = 'ok') {
    scr.draw(v.toFixed(2) + state, (ctx, w, h) => {
      ctx.fillStyle = state === 'alarm' ? '#3a0d0d' : '#0b1a12'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = state === 'alarm' ? '#ff6a5a' : '#8fffb8'; ctx.font = 'bold 50px Consolas,monospace'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText(v.toFixed(2), w - 10, h * .42);
      ctx.font = '22px Arial'; ctx.fillStyle = '#9fc9ad'; ctx.textAlign = 'left'; ctx.fillText(tag || name, 6, h * .84);
      ctx.textAlign = 'right'; ctx.fillText(unit, w - 8, h * .84);
    });
  }
  return { root: g, set };
}
// 機身文字牌（平貼，Node 端沒有 DOM 時回傳 null）
export function label(parent, lines, w, h, pos, rotY = 0, { bg = '#f0f2f3', fg = '#14212c', font = 46 } = {}) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const ctx = c.getContext('2d'); ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const L = Array.isArray(lines) ? lines : [lines], fs = Math.min(font, c.height / L.length * .7);
  ctx.font = `bold ${fs}px "Noto Sans TC","Microsoft JhengHei",sans-serif`;
  L.forEach((s, i) => ctx.fillText(s, c.width / 2, c.height * (i + .5) / L.length, c.width - 20));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: .6 }));
  m.position.set(...pos); m.rotation.y = rotY; m.name = 'label'; m.userData.fx = true; parent.add(m); return m;
}
export { block, cylinder, rod };

// 僅由呼叫端明確指定「相對群組固定」且同名的實體；保留名稱與一般 Mesh，讓干涉檢查仍能看見。
export function batchNamedStatic(root, names) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert(), buckets = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || !names.includes(o.name) || Array.isArray(o.material) || o.material.transparent) return;
    const key = `${o.name}|${o.material.uuid}|${o.castShadow}|${o.receiveShadow}`;
    if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(o);
  });
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map(m => m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld)));
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach(g => g.dispose());
    if (!geometry) throw new Error('Static geometry attributes differ');
    const source = meshes[0], mesh = new THREE.Mesh(geometry, source.material);
    mesh.name = source.name; mesh.castShadow = source.castShadow; mesh.receiveShadow = source.receiveShadow;
    Object.assign(mesh.userData, source.userData, { batchedParts: meshes.length });
    for (const m of meshes) { m.removeFromParent(); m.geometry.dispose(); }
    root.add(mesh);
  }
}
