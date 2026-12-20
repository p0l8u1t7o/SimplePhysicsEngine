// 孔剖面放大看板（×8，H6 1-1/2"，示意）：跟著 H6 的工序狀態變化（來料 → 錐面 3 圈 → 插管 → 焊接 2 道 → 切平）。
// 看板是說明用的展示物，不是設備（全場檢查略過 section 群組）。剖面座標 u（離孔軸，mm）、v（離 SUS 上面，mm）。
import * as THREE from 'three';
import { block, plate } from '@core/geom/shapes.js';
import { MAT, std } from '@core/geom/materials.js';
import { HOLES, LID, SECTION_HOLE } from './spec.js';
import { beadPasses } from './lid.js';

export const BOARD = { x: 2450, y: 820, z: -1150, w: 1180, h: 640, scale: 8 };
const H = HOLES[SECTION_HOLE], S = BOARD.scale, U = 62, V0 = -12;
const vBase = BOARD.y + 218;                                  // v = 0（SUS 上面）在看板上的高度
const P = (u, v) => [u * S, vBase + v * S];                   // 看板座標（相對看板中心 x）

const SEC_MAT = {
  sus: std(0x9aa4ad, .4, .6), liner: std(0xf1efe8, .6, 0), cone: std(0xd8d3c4, .6, 0), pipe: std(0xfafaf6, .5, 0),
  flush: std(0x79c7ed, .3, 0), board: std(0x24303a, .7, .1), frame: MAT.steelDark,
};

function poly(parent, pts, mat, z = 4) {
  const s = new THREE.Shape(pts.map(([u, v]) => new THREE.Vector2(...P(u, v))));
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }), mat);
  m.position.z = z; parent.add(m); return m;
}
function disk(parent, u, v, r, mat, z = 6) {
  const s = new THREE.Shape(); const [x, y] = P(u, v); s.absarc(x, y, r * S, 0, Math.PI * 2, false);
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false, curveSegments: 24 }), mat);
  m.position.z = z; parent.add(m); return m;
}
// 左右對稱各畫一份
const both = (fn) => [1, -1].map(sg => fn(sg));
const mir = (pts, sg) => pts.map(([u, v]) => [u * sg, v]);

export function createSection() {
  const root = new THREE.Group(); root.name = 'section'; root.userData.fx = true;
  root.position.set(BOARD.x, 0, BOARD.z);
  // 立架與底板
  block(root, [80, BOARD.y + BOARD.h, 60], [-BOARD.w / 2 + 60, (BOARD.y + BOARD.h) / 2, -40], SEC_MAT.frame);
  block(root, [80, BOARD.y + BOARD.h, 60], [BOARD.w / 2 - 60, (BOARD.y + BOARD.h) / 2, -40], SEC_MAT.frame);
  block(root, [BOARD.w, BOARD.h, 10], [0, BOARD.y + BOARD.h / 2, 0], SEC_MAT.board);
  plate(root, [`說明用（非設備）  ｜  孔剖面 ×${S}（H6 1-1/2"，示意）`], 1000, 56, [0, BOARD.y + BOARD.h - 48, 6], 0, { bg: '#24303a', fg: '#e8eef3', w: 1800, h: 100, font: 'bold 56px "Noto Sans TC","Microsoft JhengHei",sans-serif' });

  const sy = LID.liner, cb = LID.residual, d = H.depth, run = H.run;
  // 波浪線代表省略的鋼板厚度，保留帶與襯板共用邊界。
  const yellow = new THREE.MeshBasicMaterial({ color: 0xffd25a });
  const ink = new THREE.MeshBasicMaterial({ color: 0x173b53 });
  const cut = Array.from({ length: 49 }, (_, i) => [H.rh + (U - H.rh) * i / 48, V0 + Math.sin(i * Math.PI / 8)]);
  both(sg => {
    poly(root, mir([...cut, [U, 0], [H.rh, 0]], sg), SEC_MAT.sus);
    poly(root, mir([[H.rh, 0], [H.rc, 0], [H.rc, cb], [H.rh, cb]], sg), yellow);
    poly(root, mir([[H.rc, 0], [U, 0], [U, sy], [H.rc, sy], [H.rh, cb], [H.rc, cb]], sg), SEC_MAT.liner);
  });
  // 錐面 3 層（第 k 層在第 k−1 與第 k 個平行錐面之間）
  const shells = [1, 2, 3].map(k => both(sg => poly(root, mir([[H.rh, sy - d * (k - 1) / 3], [H.rh, sy - d * k / 3], [H.rh + run * k / 3, sy], [H.rh + run * (k - 1) / 3, sy]], sg), SEC_MAT.cone)));
  // 接管：本體（到錐面底）＋頂端（切平時縮短）
  const pipeBody = both(sg => poly(root, mir([[H.ri, -24], [H.ro, -24], [H.ro, cb], [H.ri, cb]], sg), SEC_MAT.pipe, 7));
  const stub = both(sg => { const g = new THREE.Group(); g.position.y = vBase + cb * S; root.add(g);
    const s = new THREE.Shape([[H.ri, 0], [H.ro, 0], [H.ro, 1], [H.ri, 1]].map(([u, v]) => new THREE.Vector2(u * S * sg, v)));
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }), SEC_MAT.pipe); m.position.z = 7; g.add(m); return g; });
  // 焊道兩道（剖面上是兩個圓）
  const beadMat = std(0xd9e8f0, .35, 0, { emissive: 0xff5a14, emissiveIntensity: 0 });
  const beads = beadPasses(H).map(([R, yc, r]) => both(sg => disk(root, R * sg, cb + yc, r, beadMat, 8)));
  // 切平後：PFA 環與板面齊平
  const flush = both(sg => poly(root, mir([[H.ro, sy], [H.ro, cb], [H.rh, cb], [H.rc, sy]], sg), SEC_MAT.flush, 8));
  both(sg => {
    flush.push(poly(root, mir([[H.ri, cb], [H.ro, cb], [H.ro, sy], [H.ri, sy]], sg), SEC_MAT.pipe, 8));
    flush.push(poly(root, mir([[H.ro - .22, cb], [H.ro + .22, cb], [H.ro + .22, sy], [H.ro - .22, sy]], sg), ink, 12));
  });
  // 孔軸（虛線）
  for (let v = V0; v < 27; v += 4) block(root, [2, 2 * S * .5, 2], [0, vBase + (v + 1) * S, 6], MAT.amber);

  // 工序條（看板上半部）：目前這一孔做到哪一步，亮的是目前步驟
  const STEPS = ['① 來料', '② 錐面 3 圈', '③ 插管', '④ 焊接 2 道', '⑤ 切平'], SW = 196, SG = 18;
  const steps = STEPS.map((s, k) => {
    const x = (k - 2) * (SW + SG), y = BOARD.y + BOARD.h - 115, o = { w: 512, h: 128, font: 'bold 50px "Noto Sans TC","Microsoft JhengHei",sans-serif' };
    const dim = plate(root, [s], SW, 56, [x, y, 14], 0, { ...o, bg: '#33414d', fg: '#8fa3b3' });
    const lit = plate(root, [s], SW, 56, [x, y, 14.5], 0, { ...o, bg: '#f2b33d', fg: '#161a20' });
    if (k < STEPS.length - 1) block(root, [SG - 6, 6, 2], [x + SW / 2 + SG / 2, y, 6], MAT.amber);
    return { dim, lit };
  });
  // 尺寸界線向孔左側引出，箭頭由外向內，避免遮住 8 mm 寬的色帶。
  const line = (a, b, mat = yellow) => {
    const [x, y] = P(...a), [X, Y] = P(...b);
    const stroke = block(root, [Math.hypot(X - x, Y - y), 2.4, .6], [(x + X) / 2, (y + Y) / 2, 16], mat);
    stroke.rotation.z = Math.atan2(Y - y, X - x);
    return stroke;
  };
  for (const [v, sign] of [[0, -1], [cb, 1]]) {
    line([-H.rc, v], [-66, v]);
    poly(root, [[-65, v], [-65.8, v + sign * 2], [-64.2, v + sign * 2]], yellow, 15);
    line([-65, v + sign * 2], [-65, v + sign * 17]);
  }
  line([-65, -17], [-61, -19]);
  const caption = (text, u, v, width, fg = '#ecf5ff', bg = '#203340') =>
    plate(root, [text], width, 36, [...P(u, v), 20], 0, { bg, fg, w: width * 3, h: 108, font: 'bold 69px "Microsoft JhengHei",sans-serif' });
  caption('保留 1.0 mm（錐面底至 SUS）', -44, -19, 300, '#ffda68');
  caption('SUS 底板', 48, -5, 142);
  caption('PTFE / PFA  6.5 mm', 48, 11, 236);
  caption('錐面 ' + H.angle + '°', -48, 11, 154);
  const beadLabel = caption('焊道 × 2', 40, 19, 134, '#98dfff');
  const leader = line([37, 16.5], [H.ro + 5, 7.5]);
  const outlet = caption('接管向下穿出 SUS ↓', 45, -19, 242);
  const show = (arr, on) => arr.forEach(m => { m.visible = on; });
  return {
    root, labels: [],
    // cone 0～3、pipe 是否已插入、weld 0～2、heat 0～1、flat 0～1
    set({ cone = 0, pipe = false, weld = 0, heat = 0, flat = 0 }) {
      shells.forEach((pair, k) => show(pair, cone < k + 1 - 1e-6));
      const done = flat >= 1 - 1e-6;
      leader.visible = weld > .02;
      if (beadLabel) beadLabel.visible = leader.visible;
      if (outlet) outlet.visible = pipe;
      show(pipeBody, pipe); show(stub, pipe && !done);
      const top = (LID.liner - cb) + LID.stub * (1 - Math.min(1, Math.max(0, flat)));
      stub.forEach(g => { g.scale.y = top * S; });
      beads.forEach((pair, k) => show(pair, pipe && weld > k + .02 && !done));
      beadMat.emissiveIntensity = heat * 1.4; beadMat.color.setRGB(.85 + .15 * heat, .91 - .45 * heat, .94 - .7 * heat);
      show(flush, done);
      const cur = flat > 1e-6 ? 4 : weld > 1e-6 ? 3 : pipe ? 2 : cone > 1e-6 ? 1 : 0;
      steps.forEach(({ dim, lit }, k) => { if (lit) lit.visible = k === cur; if (dim) dim.visible = k !== cur; });
    },
  };
}
