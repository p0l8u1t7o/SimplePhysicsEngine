// 固定鈑金與五金。以安裝面為基準，沿面為 u，朝外為 v，尺寸單位 mm。
import * as THREE from 'three';
import { block, cylinder } from '@core/geom/shapes.js';
import { MAT, finished } from '@core/geom/materials.js';

const sheet = finished(MAT.alu), edge = MAT.steelBlue, seal = MAT.steelDark;
const sides = [-1, 1];
const unit = new THREE.BoxGeometry();
const nut = new THREE.CylinderGeometry(8, 8, 10, 6);

// core 的場景檢查會略過 InstancedMesh：檢查時（headless）改成一般網格，這些細節才驗得到干涉與閃爍；網頁仍用實例。
let solid = false;
export function expandRepeats(on) { solid = !!on; }

function repeat(parent, name, geo, mat, rows) {
  if (solid) {
    for (const [x, y, z, w = 1, h = 1, d = 1] of rows) {
      const m = new THREE.Mesh(geo, mat); m.name = name; m.position.set(x, y, z); m.scale.set(w, h, d); parent.add(m);
    }
    return;
  }
  const mesh = new THREE.InstancedMesh(geo, mat, rows.length);
  mesh.name = name;
  rows.forEach(([x, y, z, w = 1, h = 1, d = 1], i) =>
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z)));
  parent.add(mesh);
}

function face(parent, alongX, plane, s) {
  const pos = (u, y, v) => alongX ? [u, y, plane + s * v] : [plane + s * v, y, u];
  const dims = (w, h, d) => alongX ? [w, h, d] : [d, h, w];
  function plate(name, mat, u, y, v, w, h, d) {
    block(parent, dims(w, h, d), pos(u, y, v), mat).name = name;
  }
  function port(u, y) {
    for (const [r, d, v, mat, n] of [[28, 6, 3, seal, 12], [22, 14, 13, sheet, 6], [15, 12, 26, edge, 12], [10, 2, 33, MAT.black, 12]]) {
      cylinder(parent, r, d, pos(u, y, v), mat, alongX ? 'z' : 'x', n).name = 'service fitting';
    }
  }
  return { plate, port, pos, dims };
}

function hatch(f, u, y, w, h, hand) {
  f.plate('service gasket', seal, u, y, 2, w, h, 4);
  f.plate('service cover', sheet, u, y, 7, w - 12, h - 12, 6);
  const x = u + hand * (w / 2 - 46), span = Math.min(65, h / 2 - 26);
  for (const s of sides) {
    f.plate('pull mount', seal, x, y + s * span, 19, 20, 16, 18);
    f.plate('cover hinge', MAT.steel, 2 * u - x - hand * 25, y + s * span, 15, 18, 28, 10);
  }
  f.plate('pull grip', seal, x, y, 34, 15, 2 * span + 18, 12);
}

export function chamberTrim(g, X, sx, sz, y0, top, doors) {
  const half = (X ? sx : sz) / 2, depth = (X ? sz : sx) / 2;
  // 頂蓋外圈退縮，讓開噴桿、風刀、指示燈與傳遞口上框。
  const cover = sx / 2 - 106, coverDepth = X ? 440 : sz - 220;
  block(g, [2 * cover + 22, 3, coverDepth + 12], [0, top + 1.5, 0], seal).name = 'roof seal';
  for (const s of sides) {
    block(g, [cover, 7, coverDepth], [s * (cover / 2 + 5), top + 6.5, 0], sheet).name = 'roof cover';
  }
  const anchors = [], h = top - y0 - 200;
  for (const s of sides) {
    const f = face(g, X, s * depth, s);
    for (const a of sides) {
      for (const b of sides) anchors.push([a * (sx / 2 - 35 + b * 46), 17, s * (sz / 2 + 10)]);
      f.plate('window jamb', sheet, a * (half - 24), y0 + 160 + h / 2, 6, 42, h, 12);
      f.plate('window seal', seal, a * (half - 50), y0 + 160 + h / 2, 3, 10, h, 6);
      f.plate('window bead', edge, 0, y0 + 160 + (a > 0 ? h - 9 : 9), 5, 2 * half - 110, 18, 10);
    }
    if (X) {
      hatch(f, -552, y0 + 80, 460, 132, 1);
      for (const u of [610, 708]) f.port(u, y0 + 80);
      if (s > 0) f.plate('wash legend rim', edge, 0, y0 + 80, .6, 490, 138, 1.2);
    } else if (doors.length === 1) {
      hatch(f, 0, y0 + 80, 610, 132, 1);
    } else {
      // 傳遞窗靠潔淨牆的一端保留淨空。
      hatch(f, -170, y0 + 80, 560, 132, 1);
    }
  }
  repeat(g, 'chamber anchors', nut, MAT.steel, anchors);
  if (doors.length === 1) {
    const s = -doors[0], f = face(g, true, s * sz / 2, s), y = (y0 + top) / 2;
    f.plate('dryer legend rim', edge, 0, y, .6, 500, 148, 1.2);
    for (const a of sides) hatch(f, a * 555, y, 410, top - y0 - 140, -a);
    for (const u of [-75, 75]) f.port(u, y + 160);
  }
}

// 上緣避開載具與穿梭輪，分段護蓋間留出接縫。
export function guards(g, X, mid, len, cross, offset, y, height) {
  const rows = [], n = Math.ceil(len / 1150), pitch = len / n;
  for (const s of sides) {
    const f = face(g, X, cross + s * offset, s);
    f.plate('rail lip', edge, mid, y + height / 2 - 6, 3, len - 16, 12, 6);
    for (let i = 0; i < n; i++) {
      const u = mid + (i - (n - 1) / 2) * pitch;
      rows.push([...f.pos(u, y - 7, 2), ...f.dims(pitch - 12, height - 22, 4)]);
    }
  }
  repeat(g, 'rail shields', unit, sheet, rows);
}

export function portal(g, x, z, depth, width, top, footX, footZ) {
  const bolts = [];
  for (const s of sides) {
    const f = face(g, true, s * (z + depth / 2), s);
    f.plate('column cover', sheet, x, top / 2, 3, width - 18, top - 96, 6);
    f.plate('column channel', edge, x, top / 2, 8, 16, top - 144, 4);
    for (const a of sides) for (const b of sides)
      bolts.push([x + a * (footX / 2 - 16), 17, s * z + b * (footZ / 2 - 16)]);
  }
  repeat(g, 'portal anchors', nut, MAT.steel, bolts);
}

export function testerTrim(g, sw, sd, H) {
  const front = face(g, true, sd + 20, 1);
  for (const a of sides) {
    hatch(front, a * (sw + 8) / 2, H / 2 + 20, sw - 6, H - 206, -a);
    const f = face(g, false, a * (sw + 30), a);
    f.plate('cabinet fascia', sheet, 0, H / 2 + 20, 3, 2 * sd - 24, H - 212, 6);
    const slots = Array.from({ length: 7 }, (_, i) => [...f.pos(0, 198 + 20 * i, 7.5), 3, 8, sd]);
    repeat(g, 'cabinet louvers', unit, seal, slots);
    for (const b of sides) block(g, [12, 22, 54], [a * (sw - 24), 23, b * (sd - 60)], MAT.steel).name = 'cabinet shoe';
  }
  const rear = face(g, true, -sd - 20, -1);
  for (const s of sides) rear.plate('tester legend rim', edge, 0, 420 + s * 65, 3, 450, 14, 6);
  for (const u of [-72, 72]) rear.port(u, 248);
}

export function partition(g, X, mid, len, cross, H) {
  const n = Math.ceil(len / 1550), rows = [];
  for (const s of sides) {
    const f = face(g, X, cross + s * 15, s);
    for (let i = 0; i <= n; i++) {
      const u = mid + (i / n - .5) * (len - 44);
      rows.push([...f.pos(u, (H + 820) / 2, 7), ...f.dims(40, H - 1044, 14)]);
    }
    for (const y of [916, H - 96]) f.plate('glazing rail', edge, mid, y, 7.5, len - 4, 32, 15);
  }
  repeat(g, 'glazing mullions', unit, sheet, rows);
}
