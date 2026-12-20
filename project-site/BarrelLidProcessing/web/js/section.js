// 孔剖面放大看板（×8，H6 1-1/2"，示意）：跟著 H6 的工序狀態變化（來料 → 錐面 3 圈 → 插管 → 焊接 2 道 → 切平）。
// 看板是說明用的展示物，不是設備（全場檢查略過 section 群組）。剖面座標 u（離孔軸，mm）、v（離 SUS 上面，mm）。
import * as THREE from 'three';
import { block, plate } from '@core/geom/shapes.js';
import { MAT, std } from '@core/geom/materials.js';
import { HOLES, LID, SECTION_HOLE } from './spec.js';
import { beadPasses } from './lid.js';

export const BOARD = { x: 2450, y: 820, z: -1150, w: 1180, h: 640, scale: 8 };
const H = HOLES[SECTION_HOLE], S = BOARD.scale, U = 62, V0 = -22;
const vBase = BOARD.y + 150;                                  // v = 0（SUS 上面）在看板上的高度
const P = (u, v) => [u * S, vBase + v * S];                   // 看板座標（相對看板中心 x）

const SEC_MAT = {
  sus: std(0x9aa4ad, .4, .6), liner: std(0xf1efe8, .6, 0), cone: std(0xd8d3c4, .6, 0), pipe: std(0xfafaf6, .5, 0),
  flush: std(0xb9d7ea, .3, 0), board: std(0x24303a, .7, .1), frame: MAT.steelDark,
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
  plate(root, [`孔剖面放大 ×${S}（H6 1-1/2"，示意）`], 720, 56, [0, BOARD.y + BOARD.h - 48, 6], 0, { bg: '#24303a', fg: '#e8eef3', w: 1280, h: 100, font: 'bold 56px "Noto Sans TC","Microsoft JhengHei",sans-serif' });

  const sy = LID.liner, cb = LID.residual, d = H.depth, run = H.run;
  // SUS（只畫上方 22 mm，下面截斷）；襯板＝整片減掉錐面三角（含錐面外側留下的斜面與底部保留 1 mm 環）
  both(sg => poly(root, mir([[H.rh, V0], [U, V0], [U, 0], [H.rh, 0]], sg), SEC_MAT.sus));
  both(sg => poly(root, mir([[H.rh, 0], [U, 0], [U, sy], [H.rh + run, sy], [H.rh, cb]], sg), SEC_MAT.liner));
  // 錐面 3 層（第 k 層在第 k−1 與第 k 個平行錐面之間）
  const shells = [1, 2, 3].map(k => both(sg => poly(root, mir([[H.rh, sy - d * (k - 1) / 3], [H.rh, sy - d * k / 3], [H.rh + run * k / 3, sy], [H.rh + run * (k - 1) / 3, sy]], sg), SEC_MAT.cone)));
  // 接管：本體（到錐面底）＋頂端（切平時縮短）
  const pipeBody = both(sg => poly(root, mir([[H.ri, V0], [H.ro, V0], [H.ro, cb], [H.ri, cb]], sg), SEC_MAT.pipe, 7));
  const stub = both(sg => { const g = new THREE.Group(); g.position.y = vBase + cb * S; root.add(g);
    const s = new THREE.Shape([[H.ri, 0], [H.ro, 0], [H.ro, 1], [H.ri, 1]].map(([u, v]) => new THREE.Vector2(u * S * sg, v)));
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false }), SEC_MAT.pipe); m.position.z = 7; g.add(m); return g; });
  // 焊道兩道（剖面上是兩個圓）
  const beadMat = std(0xd9e8f0, .35, 0, { emissive: 0xff5a14, emissiveIntensity: 0 });
  const beads = beadPasses(H).map(([R, yc, r]) => both(sg => disk(root, R * sg, cb + yc, r, beadMat, 8)));
  // 切平後：PFA 環與板面齊平
  const flush = both(sg => poly(root, mir([[H.ri, sy], [H.ri, cb], [H.rh, cb], [H.rc, sy]], sg), SEC_MAT.flush, 8));
  // 孔軸（虛線）
  for (let v = V0; v < 30; v += 4) block(root, [2, 2 * S * .5, 2], [0, vBase + (v + 1) * S, 6], MAT.amber);

  // 工序條（看板上半部）：目前這一孔做到哪一步，亮的是目前步驟
  const STEPS = ['① 來料', '② 錐面 3 圈', '③ 插管', '④ 焊接 2 道', '⑤ 切平'], SW = 196, SG = 18;
  const steps = STEPS.map((s, k) => {
    const x = (k - 2) * (SW + SG), y = BOARD.y + BOARD.h - 150, o = { w: 512, h: 128, font: 'bold 50px "Noto Sans TC","Microsoft JhengHei",sans-serif' };
    const dim = plate(root, [s], SW, 56, [x, y, 6], 0, { ...o, bg: '#33414d', fg: '#8fa3b3' });
    const lit = plate(root, [s], SW, 56, [x, y, 6.5], 0, { ...o, bg: '#f2b33d', fg: '#161a20' });
    if (k < STEPS.length - 1) block(root, [SG - 6, 6, 2], [x + SW / 2 + SG / 2, y, 6], MAT.amber);
    return { dim, lit };
  });
  plate(root, ['同一孔的剖面隨工序變化（左右對稱半剖面）'], 520, 36, [0, BOARD.y + BOARD.h - 210, 6], 0, { bg: '#24303a', fg: '#b9c8d4', w: 1024, h: 72, font: '40px "Noto Sans TC","Microsoft JhengHei",sans-serif' });
  const show = (arr, on) => arr.forEach(m => { m.visible = on; });
  // 標籤位置（世界座標），main.js 掛 3D 標籤用
  const W = (u, v) => new THREE.Vector3(BOARD.x + u * S, vBase + v * S, BOARD.z + 12);
  const labels = [
    ['SUS 底板（來料已開管孔）', W(50, -14)],
    ['PTFE/PFA 襯板 6.5 mm', W(50, sy + .5)],
    [`錐面 ${H.angle}°`, W(-(H.rc + 16), sy + 1)],
    ['保留 1.0 mm ↑（錐面底到 SUS）', W(-(H.rh + run * .5), -4.5)],
    ['接管（由襯板面插入）', W(-(H.ro + .5), -12)],
    ['焊道 2 道', W(H.ro + 6.5, cb + 6)],
  ];
  return {
    root, labels,
    // cone 0～3、pipe 是否已插入、weld 0～2、heat 0～1、flat 0～1
    set({ cone = 0, pipe = false, weld = 0, heat = 0, flat = 0 }) {
      shells.forEach((pair, k) => show(pair, cone < k + 1 - 1e-6));
      const done = flat >= 1 - 1e-6;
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
