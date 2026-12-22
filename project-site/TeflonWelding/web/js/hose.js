// 焊接管束（熱風管＋焊槍電源＋光纖，外套螺旋護套）：core/physics/rope.js（XPBD）預先烘焙，apply(t) 只取樣。
// 走線：上臂、前臂各用兩個管夾固定成直段（夾點之間的節點全部釘住、跟著連桿動），肘部（J3）與手腕（J4／J5）留自由彎；
// 尾端接到 J5 殼體後側的入口（示意），經手腕內通道（J6 迴轉接頭）到快換盤的手腕段（details.js 的 `wrist service`，靜態）。
// 為什麼不接在工具座上（原手腕段的起點）：J6 在循環裡轉 0～267°（C 案 −180～90°），自由彎會繞過手腕，tools/verify-hose.mjs 量到穿入手腕 40 mm；
// 接在 J5 殼體的 J6 迴轉接頭（半徑 74）也不行：焊條／焊帶焊槍的 LHS 21S 尾端接線盒在快換盤後方，跟著 J6 掃過半徑 69～141 mm，會撞到管束入口。
// 所以入口放在焊槍掃掠範圍之後（J5 殼體後側），手腕內通道與 J6 迴轉接頭是假設（VS-068 不是中空手腕，待確認）。
// 基座到上臂（J1／J2）仍走旋轉接頭與關節內通道（維持原設計）。
// 錨點的世界座標：建好排程後依時間軌取樣（載具、上料、手臂關節，每秒 HOSE.table 次），錨點函式在兩個取樣之間線性內插。
// 決定性：取樣只用 three.js 的矩陣運算（Math.sin／cos），Node 兩次烘焙逐位元相同（physics 檢查比這個）；Node 與瀏覽器之間可能差 1 ulp，畫面看不出來。
// 限制（rope.js）：線和線之間、線和手臂連桿之間不碰撞；不算扭轉；彎曲是「隔一點的距離」近似。桶壁、人孔頸不放進解算（只有地面），
// 管束與襯裡、人孔、熱風口的距離由 tools/verify-hose.mjs 逐節點量（四案都 > 94 mm，桶壁放進解算也不會起作用）；
// 自由彎甩進手臂連桿的深度另外記（B 案載具橫移、C 案肘部有短暫碰觸，夾到與靜止時壓進才算失敗）。
import * as THREE from 'three';
import { bakeRope, createRopeView, ropeStats } from '@core/physics/rope.js';
import { MAT } from '@core/geom/materials.js';
import { block } from '@core/geom/shapes.js';

export const HOSE = {
  radius: 11,              // 管束外半徑（Ø16 熱風管＋電源線＋光纖，螺旋護套後約 Ø22）
  seg: 20,                 // 節點間距 mm
  dt: 1 / 60, substeps: 8, hz: 30, table: 30,
  bend: 0.005, damping: 3, friction: 0.4,
  // 自由彎的長度＝max（整個循環兩端最遠距離 ×（1＋slack），肘部最大轉角 × bendR），再進位到節點間距；
  // 太短會被扯（伸長 > 3%）或折死，太長會甩動、垂向襯裡，取兩者之間
  slack: { elbow: 0.15, wrist: 0.1 }, bendR: 60,   // bendR：肘部自由彎的設計彎曲半徑（Ø22 管束取約 3D；實際軟管規格待確認）
  color: 0x343b44,
};

// 各手臂的夾點（連桿局部座標，與 details.js addArmServices 的原走線同一側；折線，節點沿折線每 seg 釘一點）：
//   upper：上臂（j2）；fore：前臂（j3，延伸到 J4 殼體上方，縮短手腕自由彎）；clampU／clampF：管夾位置（在連桿外殼上）；
//   inlet：J5 殼體（j5）後側的入口，管束由 +Z 往下接入；入口與上方一點都在焊槍尾端掃掠範圍（x ≥ −36，C 案 −6）之後
//   肘部：兩端都靠近 J3 軸（跨距小），而且在 J3 軸向離關節蓋 ≥ 14 mm 的平面上（VS-068 z = 100、COBOTTA z = 108；肘蓋都是 ±75），自由彎不會掃進肘部；
//   COBOTTA 原本也是 z = 100，J1 帶著手臂甩時自由彎會被上臂與前臂夾到（2026-12-22 量到），往外移 8 mm 後不會；
//   肘部轉角大（VS-068 J3 −59～90°，前臂與上臂的夾角變化約 149°），自由彎長度由彎曲半徑決定
function routeOf(arm, compact) {
  const L = arm.L, fx = L.fore - L.wrist1;                  // fx：J4 在前臂座標的位置
  // wU／wF：上臂、前臂外殼的半寬（z），管夾的支架從這裡伸出
  if (compact) return {
    upper: [[42, 140, 74], [42, L.upper - 130, 74], [42, L.upper - 30, 108]], wU: 60, clampU: [0, 1],
    fore: [[30, L.foreOffset, 108], [140, L.foreOffset, 66], [fx - 10, L.foreOffset, 66], [fx + 50, L.foreOffset, 66]], wF: 48, clampF: [1, 2],
    inlet: [-30, 0, 64], from: [-30, 0, 84],
  };
  return {
    upper: [[-22, 30, 118], [-22, L.upper - 90, 118], [-22, L.upper - 30, 100]], wU: 55, clampU: [0, 1],
    fore: [[30, L.foreOffset, 100], [fx - 20, L.foreOffset, 100], [fx + 40, L.foreOffset, 84]], wF: 45, clampF: [0, 1],
    inlet: [-56, 0, 60], from: [-56, 0, 80],
  };
}

// 折線上的釘點：從起點沿折線每 seg 一點（最後不足一段的部分交給下一段自由彎）
function pinsOn(link, pts, seg) {
  const P = pts.map(p => new THREE.Vector3(...p)), out = [];
  let need = 0;                                              // 下一個釘點還要走多遠
  for (let k = 0; k + 1 < P.length; k++) {
    const d = P[k + 1].clone().sub(P[k]), len = d.length(); d.normalize();
    let s = need;
    for (; s <= len + 1e-9; s += seg) out.push({ link, local: P[k].clone().addScaledVector(d, s) });
    need = s - len;
  }
  return out;
}

// 同一個 process 裡同一排程的烘焙共用（統一檢查會對同一方案建很多次場景；烘焙結果只由排程決定）
const CACHE = new Map();

// cells：project.js 的工位；key：快取鍵（方案＋焊道排版＋接手點）
export function createHoses({ scene, cells, total, key, compact }) {
  const out = [];
  for (const cell of cells) {
    const { W, cp, T, tank } = cell, arm = W.arm, j = arm.j, R = routeOf(arm, compact), S = HOSE.seg;
    // 節點：上臂直段 → 肘部自由彎 → 前臂直段 → 手腕自由彎 → J5 殼體後側兩點（由上往下接入入口）
    const up = pinsOn(j.j2, R.upper, S), fo = pinsOn(j.j3, R.fore, S);
    const inlet = new THREE.Vector3(...R.inlet);
    const tl = pinsOn(j.j5, [R.from, R.inlet], S);
    const pins = [...up, ...fo, ...tl];
    const P = pins.length, ck = `${key}|${cell.k}`;
    let cached = CACHE.get(ck);
    if (!cached) {
      // ---- 錨點取樣表（世界座標，Float64）：只取這一線的載具、上料、手臂時間軌
      const RATE = HOSE.table, K = Math.ceil(total * RATE) + 1, table = new Float64Array(K * P * 3), v = new THREE.Vector3();
      let lastLoad = '', turn = 0;
      for (let k = 0; k < K; k++) {
        const t = Math.min(total, k / RATE), ld = T.load.sample(t), car = T.carrier.sample(t), q = T.arm.sample(t);
        const lk = `${ld.k}|${ld.open}|${ld.clamp}`; if (lk !== lastLoad) { cp.setLoad(ld, tank); lastLoad = lk; }
        cp.setCarrier(car.s, car.lat); W.set(q);
        turn = Math.max(turn, Math.abs(90 - q.j3));            // 肘部轉角：J3 = 90° 時前臂與上臂成一直線
        W.tool.updateWorldMatrix(true, false);
        for (let i = 0; i < P; i++) { v.copy(pins[i].local).applyMatrix4(pins[i].link.matrixWorld); const o = (k * P + i) * 3; table[o] = v.x; table[o + 1] = v.y; table[o + 2] = v.z; }
      }
      const at = i => t => { const f = Math.max(0, Math.min(K - 1, t * RATE)), a = Math.floor(f), b = Math.min(K - 1, a + 1), u = f - a, oa = (a * P + i) * 3, ob = (b * P + i) * 3;
        return [table[oa] + (table[ob] - table[oa]) * u, table[oa + 1] + (table[ob + 1] - table[oa + 1]) * u, table[oa + 2] + (table[ob + 2] - table[oa + 2]) * u]; };
      // ---- 自由彎長度：兩端釘點在整個循環的最遠距離
      const dmax = (i0, i1) => { let m = 0; for (let k = 0; k < K; k++) { const a = (k * P + i0) * 3, b = (k * P + i1) * 3; m = Math.max(m, Math.hypot(table[b] - table[a], table[b + 1] - table[a + 1], table[b + 2] - table[a + 2])); } return m; };
      const iE = up.length - 1, iF = up.length, iW = up.length + fo.length - 1, iT = up.length + fo.length;
      const dE = dmax(iE, iF), dW = dmax(iW, iT);
      const nE = Math.ceil(Math.max(dE * (1 + HOSE.slack.elbow), turn * Math.PI / 180 * HOSE.bendR) / S), nW = Math.ceil(dW * (1 + HOSE.slack.wrist) / S);
      // 節點編號：釘點之間插入自由彎的節點
      const idx = [];
      up.forEach((_, i) => idx.push(i));
      fo.forEach((_, i) => idx.push(up.length - 1 + nE + i));
      const fEnd = up.length - 1 + nE + fo.length - 1;
      tl.forEach((_, i) => idx.push(fEnd + nW + i));
      const n = idx.at(-1);
      const spec = {
        name: cells.length > 1 ? `焊接管束（第 ${cell.k + 1} 線）` : '焊接管束', length: n * S, segments: n, radius: HOSE.radius, duration: total,
        dt: HOSE.dt, substeps: HOSE.substeps, hz: HOSE.hz, bend: HOSE.bend, damping: HOSE.damping, friction: HOSE.friction,
        anchors: pins.map((_, i) => ({ at: idx[i] / n, pos: at(i) })),
        colliders: [{ shape: 'plane', y: 0 }],
      };
      const rope = bakeRope(spec);
      cached = { rope, info: { length: n * S, segments: n, elbow: { nodes: nE, length: nE * S, maxSpan: Math.round(dE), maxTurn: Math.round(turn) }, wrist: { nodes: nW, length: nW * S, maxSpan: Math.round(dW) }, pinned: P, ...ropeStats(rope) } };
      CACHE.set(ck, cached);
    }
    const view = createRopeView(cached.rope, { color: HOSE.color, name: cells.length > 1 ? `weld-hose-${cell.k + 1}` : 'weld-hose' });
    view.mesh.castShadow = false; view.root.userData.module = 'hose'; scene.add(view.root);
    // 管夾（上臂、前臂直段兩端各一個；示意）：跟著連桿
    for (const [link, ws, pts, at] of [[j.j2, R.wU, R.upper, R.clampU], [j.j3, R.wF, R.fore, R.clampF]]) for (const p of at.map(i => new THREE.Vector3(...pts[i]))) {
      const z1 = p.z + HOSE.radius + 4;                       // 管夾包住管束外側，支架接回連桿外殼
      const c = block(link, [24, 24, z1 - ws], [p.x, p.y, (z1 + ws) / 2], MAT.steelDark); c.name = 'hose-clamp'; c.userData.routingHardware = 'clamp'; c.castShadow = false;
    }
    // 入口接頭（J5 殼體後側，示意）：管束端頭插進接頭；接頭前緣停在焊槍掃掠範圍之前
    const port = block(j.j5, [36, 26, 20], [inlet.x + 5, 0, inlet.z - 16], MAT.steel); port.name = 'hose-inlet'; port.castShadow = false;
    out.push({ cell, rope: cached.rope, view, info: cached.info });
  }
  return { list: out, bakes: out.map(h => h.rope), apply(t) { for (const h of out) h.view.apply(t); } };
}
