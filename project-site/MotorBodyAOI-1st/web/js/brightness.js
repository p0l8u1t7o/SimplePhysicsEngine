// 各拍攝姿態、各面的照度與光源亮度設定（使用者 2026-12-01 第 6 點：本體不同對焦平面的取像亮度不同，光控器要隨之換亮度）。
// 做法：光源發光點（optics-plan.js 的 lightPoints，第 φ 張繞工件軸轉 −φ）對面上每個三角形的照度 Σ cosθ／d²，依面積平均；
//   同一台相機以照度最高的面當 100%，其他面的亮度設定＝100% × E_ref／E（光源對同一材質的灰階正比於照度），上限 500%（頻閃過驅動）。
//   超過上限的面改用加長曝光或第二張（hdr 標記）。只算幾何（距離與入射角），不含材質反射率與遮擋；打樣時用標準樣品校正後鎖進配方。
// 光源控制器（OPT DPA2024E-8 可程式觸發，32 步）：每次觸發依序列表切換通道與亮度（每個姿態一組、軸向姿態的靜態張可各自不同）。
import { bodyData, faceTriangles } from './body.js';
import { derive, lightPoints, rotZ, frameAngles } from './optics-plan.js';
import { BODY_CAMERAS, SEGMENTS } from './body-optics.js';

export const MAX_BRIGHT = 500;

export function brightnessPlan(cameras = BODY_CAMERAS) {
  const d = bodyData(), ft = faceTriangles(), rows = [];
  for (const cam of cameras) {
    const dv = derive(cam), L0 = lightPoints(cam, dv), angles = frameAngles(cam);
    for (const fno of cam.faces) {
      let eSum = 0, aSum = 0, dSum = 0, zMin = 1e9, zMax = -1e9;
      for (const t of ft[fno].tris) {
        const p = [0, 1, 2].map(k => d.cen[t * 3 + k]), n = [0, 1, 2].map(k => d.nor[t * 3 + k]);
        let e = 0, dd = 0;
        for (const phi of angles) {
          for (const Lw of L0) {
            const L = rotZ(Lw, phi), w = L.map((c, i) => c - p[i]), l = Math.hypot(...w), c = (w[0] * n[0] + w[1] * n[1] + w[2] * n[2]) / l;
            if (c > 0) e += c / (l * l);
          }
          const C = rotZ(dv.pos, phi), F = rotZ(dv.fwd, phi), z = (p[0] - C[0]) * F[0] + (p[1] - C[1]) * F[1] + (p[2] - C[2]) * F[2];
          dd += z;
          // 景深範圍只算這一張看得到（面朝相機 ≤ 70°）的三角形
          const v = C.map((c, i) => c - p[i]), vl = Math.hypot(...v);
          if ((v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / vl > .34) { zMin = Math.min(zMin, z); zMax = Math.max(zMax, z); }
        }
        const a = d.area[t]; eSum += a * e / angles.length; dSum += a * dd / angles.length; aSum += a;
      }
      // boost：幾何照度算不到的光學效果（例：同軸光下面 7 落在暗場，要提亮另拍一張）
      const boost = SEGMENTS.find(s => s.id === cam.seg)?.boost?.[fno] ?? 1;
      rows.push({ seg: cam.seg, rig: cam.rig, face: fno, E: eSum / aSum * 1e4 / L0.length / boost, dist: dSum / aSum, depth: Math.max(0, zMax - zMin) });
    }
  }
  // 每台相機以照度最高的面為 100%
  for (const rig of new Set(rows.map(r => r.rig))) {
    const rs = rows.filter(r => r.rig === rig), ref = Math.max(...rs.map(r => r.E));
    for (const r of rs) {
      const want = 100 * ref / r.E;
      r.rel = Math.round(r.E / ref * 100) / 100;
      r.bright = Math.round(Math.min(want, MAX_BRIGHT));
      r.hdr = want > MAX_BRIGHT;                           // 超過過驅動上限：加長曝光或多拍一張
      r.E = Math.round(r.E * 1000) / 1000; r.dist = Math.round(r.dist); r.depth = Math.round(r.depth * 10) / 10;
    }
  }
  return rows;
}

// 序列表（每個姿態的觸發序列）：同一姿態裡照度差 ≥ 1.5 倍的面拆成不同亮度的兩張（同一停連拍），其他面共用一張
export function strobeSequence(rows = brightnessPlan()) {
  return SEGMENTS.map(s => {
    const rs = rows.filter(r => r.seg === s.id).sort((a, b) => a.bright - b.bright), steps = [];
    for (const r of rs) {
      const last = steps.at(-1);
      if (last && r.bright / last.bright < 1.5) last.faces.push(r.face);
      else steps.push({ bright: r.bright, faces: [r.face], hdr: r.hdr });
    }
    return { seg: s.id, rig: s.rig, steps };
  });
}
