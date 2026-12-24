// 手臂區與穿梭車區的防護：圍籬、附鎖定的維修門、輸送開口、跨越梯，以及濾網站的頂升轉盤。外形是示意，座標在 spec.js 的 layoutOf。
// 開口本身的防護（隧道罩或光柵＋muting）與安全距離待風險評估，畫面只畫門楣。
import * as THREE from 'three';
import { MAT } from '@core/geom/materials.js';
import { meshPanel } from '@core/geom/shapes.js';
import { doorSwitch } from '@core/models/motion.js';
import { tagPart } from '@core/models/parts.js';
import { group, box, cyl } from './front.js';

const DARK = MAT.steelDark, TOP = 1900;

export function createGuards(scene, L) {
  const f = group(scene, 'fence', 0, 0, { partRef: 'P-00083' }), posts = new Set(), switches = [];
  let length = 0;
  const post = ([x, z]) => { const k = `${x},${z}`; if (posts.has(k)) return; posts.add(k); box(f, [50, 1950, 50], [x, 975, z], MAT.fence, 'fence post'); };
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const panel = (a, b, y0) => meshPanel(f, [a[0], y0, a[1]], [b[0], TOP, b[1]], { name: 'fence mesh' });
  // 直線段：每 1.5 m 內一根立柱
  const run = (a, b) => {
    const n = Math.ceil(dist(a, b) / 1500), at = i => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n].map(Math.round);
    for (let i = 0; i <= n; i++) post(at(i));
    for (let i = 0; i < n; i++) panel(at(i), at(i + 1), 150);
    length += dist(a, b);
  };
  // 輸送開口：門楣以上才有網
  const opening = (a, b, h) => {
    const X = a[1] === b[1], len = dist(a, b) - 50; post(a); post(b);
    box(f, X ? [len, 40, 40] : [40, 40, len], [(a[0] + b[0]) / 2, h + 20, (a[1] + b[1]) / 2], MAT.fence, 'opening header'); panel(a, b, h + 40); length += dist(a, b);
  };
  // 維修門：a 是門鎖側的立柱，從 a 看向 b 時把手在左手邊（區外）；門框＋擴張網，附鎖定的安全門鎖
  const gate = (a, b) => {
    post(a); post(b); const g = new THREE.Group(), w = dist(a, b), x0 = 35, x1 = w - 35; g.name = 'safety gate'; g.position.set(a[0], 0, a[1]); g.rotation.y = Math.atan2(a[1] - b[1], b[0] - a[0]); f.add(g);
    for (const y of [175, 1000, 1875]) box(g, [x1 - x0 - 84, 40, 40], [(x0 + x1) / 2, y, 0], MAT.steelBlue, 'gate rail');
    for (const x of [x0 + 21, x1 - 21]) box(g, [40, 1740, 40], [x, 1025, 0], MAT.steelBlue, 'gate stile');
    for (const [y0, y1] of [[196, 979], [1021, 1854]]) meshPanel(g, [x0 + 42, y0, 0], [x1 - 42, y1, 0], { name: 'gate mesh' });
    cyl(g, 11, 260, [x0 + 21, 1180, 42], DARK, 'y', 'gate handle');
    const sw = doorSwitch.create({ w: 40, h: 120, d: 34 }); sw.root.position.set(0, 1450, 43); g.add(sw.root); tagPart(sw, 'P-00082'); switches.push(sw);
  };
  for (const s of L.guard.lines) ({ run, opening, gate })[s.kind](s.a, s.b, s.h);
  return { root: f, switches, length: length / 1000, gates: switches.length };
}

// 跨越梯：平台跨過門輸送線，中段兩位作業員由這裡進出，不經過手臂區
export function createStile(scene, L) {
  const S = L.stile, g = group(scene, 'crossover stile', 0, 0, { partRef: S.part }), { x0, x1, z0, z1, top, tread, rise, steps } = S, w = x1 - x0, xm = (x0 + x1) / 2, zs = z0 + S.width;
  box(g, [w, 40, z1 - z0], [xm, top - 20, (z0 + z1) / 2], MAT.alu, 'stile deck');
  for (const x of [x0 + 25, x1 - 25]) for (const z of [z0 + 25, S.legZ, z1 - 25]) { box(g, [50, top - 52, 50], [x, (top - 52) / 2 + 12, z], MAT.frame, 'stile leg'); box(g, [90, 12, 90], [x, 6, z], DARK, 'stile foot'); }
  for (let i = 1; i <= steps; i++) {
    const y = top - rise * i, o = tread * (i - .5);
    box(g, [tread - 8, 30, S.width - 90], [x1 + o, y - 15, (z0 + zs) / 2], MAT.alu, 'stile tread');       // 內側（作業區）：沿輸送線方向下梯
    box(g, [w - 90, 30, tread - 8], [xm, y - 15, z1 + o], MAT.alu, 'stile tread');                        // 外側（走道）
  }
  // 梯側板：斜板兩片，底端落地
  const run = tread * steps, drop = rise * steps, len = Math.hypot(run, drop) - 60, a = Math.atan2(drop, run), y = top - drop / 2 - 70;
  for (const z of [z0 + 20, zs - 20]) box(g, [len, 120, 24], [x1 + run / 2, y, z], MAT.frame, 'stile stringer').rotation.z = -a;
  for (const x of [x0 + 20, x1 - 20]) box(g, [24, 120, len], [x, y, z1 + run / 2], MAT.frame, 'stile stringer').rotation.x = a;
  // 扶手：平台兩側
  const rail = (ax, len2, x, z) => { for (const h of [500, 1000]) cyl(g, 17, len2, [x, top + h, z], MAT.yellow, ax, 'stile rail', 12); };
  const stand = (x, z) => cyl(g, 17, 1000, [x, top + 500, z], MAT.yellow, 'y', 'stile stanchion', 12);
  rail('z', z1 - z0 - 40, x0 + 20, (z0 + z1) / 2); rail('z', z1 - zs - 40, x1 - 20, (zs + z1) / 2); rail('x', w - 80, xm, z0 + 20);
  for (const [x, z] of [[x0 + 20, z0 + 20], [x0 + 20, z1 - 20], [x1 - 20, zs + 20], [x1 - 20, z1 - 20], [x1 - 20, z0 + 20]]) stand(x, z);
  return { root: g };
}

// 濾網站的頂升轉盤：從滾筒間隙升起托住托盤的前後橫樑，轉 180° 讓殼體背面朝向作業員
export function createTurntable(scene, L, x, cw) {
  const g = group(scene, 'filter turntable', x, L.zA, { partRef: L.turn.part }), r = L.roll, head = new THREE.Group(); head.name = 'turntable head'; g.add(head);
  box(g, [120, 40, cw + 60], [0, r - 150, 0], MAT.frame, 'turntable beam'); for (const s of [-1, 1]) { box(g, [120, r - 142, 40], [0, (r - 142) / 2 + 12, s * (cw / 2 + 65)], MAT.frame, 'turntable post'); box(g, [170, 12, 80], [0, 6, s * (cw / 2 + 65)], DARK, 'turntable foot'); }
  cyl(g, 85, 70, [0, r - 95, 0], DARK, 'y', 'turntable drive', 28);
  cyl(head, 34, 50, [0, r - 53, 0], MAT.chrome, 'y', 'turntable spindle'); box(head, [170, 20, L.d + 30], [0, r - 18, 0], MAT.steelBlue, 'turntable bar');
  return { root: g, set: ({ up, r: turn }) => { head.position.y = up * (L.turn.lift + 8); head.rotation.y = turn * Math.PI; } };
}
