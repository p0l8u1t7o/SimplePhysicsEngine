// 工件：SUS 法蘭底板＋PTFE 襯板（示意尺寸見 spec.js），以及每孔隨工序變化的部分：
//   錐面：襯板孔先做成錐面上緣的大小，錐面區的材料用 3 層錐殼補滿；切削每繞一圈拿掉一層（3 圈＝3 層），底下保留 1.0 mm 的環。
//   接管：插在孔裡（由襯板面插入、穿過 SUS 管孔向下），頂端高出襯板面 20 mm；焊後頂端（stub）隨切平縮短。
//   焊道：每孔 2 道環焊（自建的環管幾何，依弧長順序排列三角形，用 drawRange 顯示焊到哪裡）。
//   切平後：頂端與焊道切到和板面齊平，露出半透明帶藍的 PFA 環（照人工切平完成圖：管口圓孔、PFA 環、與板面齊平）。
// 桶蓋座標：原點在 SUS 底面中心，+Y 朝上；孔位 (r cos a, r sin a) → (x, z)。
import * as THREE from 'three';
import { std, finished } from '@core/geom/materials.js';
import { LID, HOLES, Y } from './spec.js';

const D2R = Math.PI / 180;
export const LID_MAT = {
  sus: finished(std(0xaab3bb, .32, .85), 'metal', .012),
  susEdge: std(0x8e979f, .4, .8),
  liner: std(0xf3f2ee, .62, 0),
  cone: std(0xe9e7df, .55, 0),
  pipe: std(0xf6f6f2, .45, 0),
  flush: new THREE.MeshPhysicalMaterial({ color: 0x83c8ed, transparent: true, opacity: .88, depthWrite: false, roughness: .25, metalness: 0, clearcoat: .6, clearcoatRoughness: .2 }),
};

// 圓盤＋多個圓孔的擠出（厚度沿 +Y，底面在 y = 0）
export function holedDisk(R, holes, thickness, seg = 96) {
  const s = new THREE.Shape(); s.absarc(0, 0, R, 0, Math.PI * 2, false);
  for (const h of holes) { const p = new THREE.Path(); p.absarc(h.x, -h.z, h.r, 0, Math.PI * 2, true); s.holes.push(p); }
  const g = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false, curveSegments: seg });
  g.rotateX(-Math.PI / 2);
  return g;
}
// 迴轉體（profile：[[r, y], …] 封閉多邊形）
export const lathe = (profile, seg = 40) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
// 環管（焊道）：圓心在原點、半徑 R、管半徑 r，三角形依弧長順序排列，drawRange 可以只畫前一段弧
export function ringTube(R, r, arcSeg = 64, radSeg = 8, start = 0, direction = 1) {
  const pos = [], nor = [], idx = [];
  for (let i = 0; i <= arcSeg; i++) {
    const t = start + direction * i / arcSeg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    for (let k = 0; k < radSeg; k++) {
      const p = k / radSeg * Math.PI * 2, cp = Math.cos(p), sp = Math.sin(p);
      nor.push(cp * c, sp, cp * -s); pos.push((R + r * cp) * c, r * sp, (R + r * cp) * -s);
    }
  }
  for (let i = 0; i < arcSeg; i++) for (let k = 0; k < radSeg; k++) {
    const a = i * radSeg + k, b = i * radSeg + (k + 1) % radSeg, c = a + radSeg, d = b + radSeg;
    if (direction > 0) idx.push(a, c, b, b, c, d);
    else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  g.userData.perArc = radSeg * 6; g.userData.arcSeg = arcSeg;
  return g;
}

export const holeXZ = h => [h.r * Math.cos(h.a * D2R), h.r * Math.sin(h.a * D2R)];
export const boltXZ = k => { const a = (11.25 + 22.5 * k) * D2R, r = LID.bolt.pcd / 2; return [r * Math.cos(a), r * Math.sin(a)]; };

// 焊道兩道的位置（錐面截面內）：[半徑, 圓心高（相對 SUS 面＋殘留）, 管半徑]
export function beadPasses(h) {
  const slope = h.depth / h.run;                          // 錐面每 1 mm 徑向的高度
  const p1 = [h.ro + 2.6, 2.4, 2.5], p2 = [h.ro + 2.6 + 4.2, 2.4 + 4.2 * slope * .55 + 1.2, 2.7];
  return [p1, p2];
}

export function createLid() {
  const root = new THREE.Group(); root.name = 'lid';
  const sy = Y.susTop - Y.susBottom, top = Y.top - Y.susBottom, cb = Y.coneBottom - Y.susBottom;   // 桶蓋座標的高度
  // SUS 底板（螺栓孔＋6 個預開管孔）
  const bolts = Array.from({ length: LID.bolt.n }, (_, k) => { const [x, z] = boltXZ(k); return { x, z, r: LID.bolt.d / 2 }; });
  const pipeHoles = HOLES.map(h => { const [x, z] = holeXZ(h); return { x, z, r: h.rh }; });
  const sus = new THREE.Mesh(holedDisk(LID.r, [...bolts, ...pipeHoles], sy), LID_MAT.sus); sus.name = 'sus'; sus.castShadow = sus.receiveShadow = true; root.add(sus);
  // 上端面縮徑、外壁降高，以獨立斜面接合，保留孔位與底面外徑。
  const { position, normal } = sus.geometry.attributes;
  const bevel = 2.5, R = LID.r;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    if (position.getY(i) < sy - .01 || Math.hypot(x, z) < R - .01) continue;
    if (normal.getY(i) > .9) position.setXYZ(i, x * (1 - bevel / R), sy, z * (1 - bevel / R));
    else position.setY(i, sy - bevel);
  }
  root.add(new THREE.Mesh(lathe([[R, sy - bevel], [R - bevel, sy]], 192), LID_MAT.susEdge));
  // 膠層只在外緣示意，未計入製程測厚基準。
  root.add(new THREE.Mesh(lathe([[LID.linerR + .2, sy], [LID.linerR + .2, sy + .5], [LID.linerR, sy + .5]], 144), std(0xf5da86, .6, 0)));
  const bore = new THREE.MeshBasicMaterial({ color: 0x223649, side: THREE.BackSide });
  const edge = new THREE.MeshBasicMaterial({ color: 0x447b99 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xfaffff, toneMapped:false, transparent: true, depthWrite: false });
  // 襯板（孔做成錐面上緣的大小，錐面區另外用錐殼補滿）
  const linerHoles = HOLES.map(h => { const [x, z] = holeXZ(h); return { x, z, r: h.rc }; });
  const liner = new THREE.Mesh(holedDisk(LID.linerR, linerHoles, LID.liner), LID_MAT.liner); liner.name = 'liner'; liner.position.y = sy; liner.castShadow = liner.receiveShadow = true; root.add(liner);

  const holes = HOLES.map((h, i) => {
    const [x, z] = holeXZ(h), g = new THREE.Group(); g.name = `hole-${h.id}`; g.position.set(x, 0, z); root.add(g);
    // 保留 1.0 mm 的環（錐面底以下）
    const residual = new THREE.Mesh(lathe([[h.rh, sy], [h.rc, sy], [h.rc, cb], [h.rh, cb], [h.rh, sy]]), LID_MAT.liner); residual.name = 'residual'; g.add(residual);
    // 3 層錐殼：第 k 層在第 k-1 與第 k 個平行錐面之間
    const shells = [1, 2, 3].map(k => {
      const d = h.depth, run = h.run;
      const m = new THREE.Mesh(lathe([[h.rh, top - d * (k - 1) / 3], [h.rh, top - d * k / 3], [h.rh + run * k / 3, top], [h.rh + run * (k - 1) / 3, top], [h.rh, top - d * (k - 1) / 3]]), LID_MAT.cone);
      m.name = 'cone-shell'; g.add(m); return m;
    });
    // 接管：群組原點在接管頂端，軸向 −Y；本體到錐面底、頂端（stub）另外一段（切平時縮短）
    const pipe = new THREE.Group(); pipe.name = `pipe-${h.id}`; pipe.userData.cableHost = false;
    const stubH = LID.stub + h.depth;
    const body = new THREE.Mesh(lathe([[h.ri, -h.len], [h.ro, -h.len], [h.ro, -stubH], [h.ri, -stubH], [h.ri, -h.len]], 36), LID_MAT.pipe); body.name = 'pipe'; body.castShadow = true; pipe.add(body);
    const stubG = new THREE.Group(); stubG.name = 'pipe-stub-pivot'; stubG.position.y = -stubH; pipe.add(stubG);
    const stub = new THREE.Mesh(lathe([[h.ri, 0], [h.ro, 0], [h.ro, stubH], [h.ri, stubH], [h.ri, 0]], 36), LID_MAT.pipe); stub.name = 'pipe-stub'; stub.castShadow = true; stubG.add(stub);
    // 焊道（兩道）：每孔一份材質，溫度改顏色
    const beadMat = std(0xd9e8f0, .35, 0, { emissive: 0xff5a14, emissiveIntensity: 0 });
    const beads = beadPasses(h).map(([R, yc, r], k) => {
      // 依分度後的起焊方位排列三角形，第二道反向。重疊的末段不重畫。
      const start = ((k ? -190 : 190) - (h.a - 180)) * D2R;
      const geo = ringTube(R, r, 72, 8, start, k ? 1 : -1), m = new THREE.Mesh(geo, beadMat); m.name = 'bead'; m.position.y = cb + yc; m.visible = false; g.add(m); return m;
    });
    // 切平後的 PFA 環（與板面齊平）
    const flush = new THREE.Mesh(lathe([[h.ri, top], [h.ri, cb], [h.rh, cb], [h.rc, top], [h.ri, top]], 48), LID_MAT.flush); flush.name = 'flush'; flush.visible = false; g.add(flush);
    // 開口不封底。暗壁貼在管內側，與原管壁保持間距。
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(h.ri - .14, h.ri - .14, h.len - LID.stub - .4, 36, 1, true), bore);
    inner.position.y = top - (h.len - LID.stub) / 2;
    flush.add(inner);
    const rim = new THREE.Mesh(lathe([[h.rc, top + .12], [h.rc - .85, top + .12]], 64), edge);
    flush.add(rim);
    const light = new THREE.Mesh(new THREE.CircleGeometry(h.rh - .25, 40), glow);
    light.rotation.x = -Math.PI / 2; light.position.y = top + .24; light.userData.fx = true; g.add(light);
    return { h, i, light, group: g, x, z, residual, shells, pipe, stubG, stubH, beads, beadMat, flush };
  });

  // 每孔狀態：cone 0～3（已切的圈數）、weld 0～2（已焊的道數）、heat 0～1（焊道溫度）、flat 0～1（切平進度）
  function setHole(i, { light, cone = 0, weld = 0, heat = 0, flat = 0 }) {
    const H = holes[i];
    H.light.visible = light > .01; glow.opacity = light;
    H.shells.forEach((m, k) => { m.visible = cone < k + 1 - 1e-6; });
    H.beads.forEach((m, k) => {
      const u = Math.max(0, Math.min(1, weld - k));
      const n = Math.floor(Math.min(1, u * 380 / 360) * m.geometry.userData.arcSeg);
      m.visible = n > 0 && flat < 1 - 1e-6;
      m.geometry.setDrawRange(0, n * m.geometry.userData.perArc);
    });
    // 焊道顏色：熱時橘紅、冷卻後回到 PFA 的淡藍白
    H.beadMat.emissiveIntensity = heat * 1.4;
    H.beadMat.color.setRGB(.85 + .15 * heat, .91 - .45 * heat, .94 - .7 * heat);
    // 切平：頂端從高出 20 mm 縮到和板面齊平；完成後顯示 PFA 環
    const f = Math.max(0, Math.min(1, flat));
    H.stubG.scale.y = (H.h.depth + LID.stub * (1 - f)) / H.stubH;
    H.stubG.visible = f < 1 - 1e-6;
    H.flush.visible = f >= 1 - 1e-6;
  }
  return { root, sus, liner, holes, setHole, top, sy, cb };
}
