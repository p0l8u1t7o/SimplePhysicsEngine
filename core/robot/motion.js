// 手臂與軸的移動時間（core 1.24.0；原本 12 站各自寫 1.875 係數、梯形曲線）：網頁與 Node 檢查共用，不依賴 three。
//
// 五次 S 曲線 s(u) = 10u³ − 15u⁴ + 6u⁵（core/anim/track.js 的 smooth）：
//   峰值速度 = 1.875 × 平均速度  → 走 d 需要 T ≥ 1.875·d / vmax
//   峰值加速度 = 5.774 · d / T²   → 有加速度上限時另要 T ≥ √(5.774·d / amax)
// 梯形速度曲線（等加減速、可有等速段）：trapezoid(d, v, a) 回傳 { T, ease }。
//
// 手臂速度統一用 core 手臂模型的 RATING（rad/s；SCARA 的 d3 是 mm/s），兩種不要混用：
//   RATING.max   最高速度：超過就是做不到，motion 檢查以它為準
//   RATING.plan  規劃速度：排程預設用的較低速度（多半是最高速度的 50%）；RATING.speed 是它的舊名稱
// RATING.basis 寫最高速度的依據（SPEED_BASIS）。1.28 以前只有 speed，檢查把它當成額定速度，誤報了只超過規劃速度的站。
import { smooth } from '../anim/track.js';

export const S_PEAK_V = 1.875;      // 五次 S 曲線峰值速度 ÷ 平均速度
export const S_PEAK_A = 5.774;      // 五次 S 曲線峰值加速度係數（10/√3）

/** 五次 S 曲線走距離 d 的最短時間：速度上限 vmax，選填加速度上限 amax */
export function sCurveTime(d, vmax, amax) {
  d = Math.abs(d);
  if (!(vmax > 0)) throw new Error(`sCurveTime：vmax 要大於 0（收到 ${vmax}）`);
  return Math.max(S_PEAK_V * d / vmax, amax > 0 ? Math.sqrt(S_PEAK_A * d / amax) : 0);
}

/**
 * 點到點（PTP）：各軸同時起訖、取最慢的那軸
 * @param qa、qb  起訖關節角 { j1, j2, … }（rad；直動軸 mm）
 * @param speed  各軸速度上限（RATING.plan；要依最高速度的幾成規劃時用 RATING.max 加 use）
 * @param o.use  速度使用率（0～1，預設 1）；o.accel 各軸加速度上限（選填）；o.min 最短時間；o.joints 只看這些軸
 */
export function ptpTime(qa, qb, speed, { use = 1, accel = null, min = 0, joints = Object.keys(speed) } = {}) {
  let T = min;
  for (const n of joints) {
    if (qa[n] == null || qb[n] == null) continue;
    T = Math.max(T, sCurveTime(qb[n] - qa[n], speed[n] * use, accel?.[n]));
  }
  return T;
}

/** 直線（或單軸）移動走 dist 的最短時間：S 曲線、速度 v、選填加速度 a、最短 min */
export const linTime = (dist, v, { accel = 0, min = 0 } = {}) => Math.max(min, sCurveTime(dist, v, accel));

/**
 * 沿一串關節點連續走過去（直線移動取的 IK 子點）：整段共用一條五次 S 曲線，從靜止到靜止
 * 各段依「最慢那一軸要多久」分配路徑比例，所以經過子點時速度大小連續、不會在每個子點停一下。
 * 時間同時滿足各軸速度上限（1.875 × 總長）與加速度上限（用整段累計行程估）。
 * @param points  [起點, 子點…, 終點]，每點 { j1, … }；單位和 speed、accel 一致
 * @returns {{ T, at }}  at(u)：0～1 的時間比例 → 關節值
 */
export function chainPath(points, speed, { accel = null, min = 0, pace = 0, joints = Object.keys(speed) } = {}) {
  const sum = [0], travel = {};
  for (let i = 1; i < points.length; i++) {
    let w = pace; for (const n of joints) { const d = Math.abs(points[i][n] - points[i - 1][n]); w = Math.max(w, d / speed[n]); travel[n] = (travel[n] || 0) + d; }
    sum.push(sum[i - 1] + w);
  }
  const total = sum[sum.length - 1]; let T = Math.max(min, S_PEAK_V * total);
  if (accel) for (const n of joints) if (accel[n] > 0) T = Math.max(T, Math.sqrt(S_PEAK_A * travel[n] / accel[n]));
  return {
    T,
    at(u) {
      if (u >= 1 || total <= 0) return { ...points[points.length - 1] };
      const s = smooth(Math.max(0, u)) * total; let i = 1; while (i < sum.length - 1 && sum[i] < s) i++;
      const d = sum[i] - sum[i - 1], k = d > 0 ? (s - sum[i - 1]) / d : 1;
      return Object.fromEntries(joints.map(n => [n, points[i - 1][n] + (points[i][n] - points[i - 1][n]) * k]));
    },
  };
}

/** 梯形速度曲線：回傳 { T, ease }，ease(u) 是 0～1 的正規化位置（距離太短時退化成三角形曲線） */
export function trapezoid(d, v, a) {
  d = Math.abs(d);
  if (d < 1e-9) return { T: 0, ease: u => u };
  if (d < v * v / a) {
    const t1 = Math.sqrt(d / a), T = 2 * t1;
    return { T, ease: u => { const t = u * T; return t < t1 ? 0.5 * a * t * t / d : 1 - 0.5 * a * (T - t) ** 2 / d; } };
  }
  const ta = v / a, T = d / v + ta;
  return { T, ease: u => { const t = u * T; return t < ta ? 0.5 * a * t * t / d : t < T - ta ? (0.5 * a * ta * ta + v * (t - ta)) / d : 1 - 0.5 * a * (T - t) ** 2 / d; } };
}

/** 正規化梯形速度的位置曲線（u、s 都是 0～1）：加速段比例 r、等速段、減速段 r */
const trapCache = new Map();
export function trapEase(r) {
  const key = r.toFixed(9); if (trapCache.has(key)) return trapCache.get(key);
  const vp = 1 / (1 - r);
  const f = u => u <= 0 ? 0 : u >= 1 ? 1 : u < r ? vp * u * u / (2 * r) : u > 1 - r ? 1 - vp * (1 - u) * (1 - u) / (2 * r) : vp * (u - r / 2);
  trapCache.set(key, f); return f;
}

export { smooth as sCurve };

// ---------------------------------------------------------------- 手臂標記（motion 檢查自動找手臂用）
/** 最高速度的依據 */
export const SPEED_BASIS = { catalog: '型錄', assumed: '假設' };
/**
 * 手臂的速度資料
 * @param max   各軸最高速度；deg 為 true 時單位是 °/s（不能用在有直動軸的手臂），否則 rad/s、直動軸 mm/s
 * @param plan  各軸規劃速度（rad/s、mm/s），省略時等於 max
 * @param basis、source  最高速度的依據（SPEED_BASIS）與出處
 */
export function armRating({ max, deg = false, plan = null, basis, source = '' }) {
  if (!SPEED_BASIS[basis]) throw new Error(`armRating：basis 要是 ${Object.keys(SPEED_BASIS).join('／')}（收到 ${basis}）`);
  const m = Object.freeze(Object.fromEntries(Object.entries(max).map(([k, v]) => [k, deg ? v * Math.PI / 180 : v]))), p = plan || m;
  for (const k of Object.keys(m)) if (!(m[k] > 0) || !(p[k] > 0) || p[k] > m[k] * 1.001) throw new Error(`armRating：${k} 的規劃速度 ${p[k]} 要大於 0，且不超過最高速度 ${m[k]}`);
  return Object.freeze({ max: m, plan: p, speed: p, basis, source });
}

// core 手臂模型在建立時呼叫 tagArm(root, …)：root.userData.robot = { model, joints, limits, speed, max, basis, linear }，
// read() 從關節群組的實際旋轉讀回目前角度（站自己直接轉關節群組也讀得到）。read 不列舉：clone／JSON 時自動略過。
//   limits：度（直動軸 mm）；rating：armRating()（寫進 speed＝規劃速度、max、basis）；沒有 rating 時用 speed，並當成最高速度；linear：直動軸名稱
export function tagArm(root, { model, joints, limits, rating = null, speed = rating?.plan, linear = [], read }) {
  const info = { model, joints: [...joints], limits: Object.fromEntries(joints.map(n => [n, [...limits[n]]])), speed: { ...speed }, max: { ...(rating?.max || speed) }, basis: rating?.basis || null, linear: [...linear] };
  Object.defineProperty(info, 'read', { value: read, enumerable: false });
  root.userData.robot = info;
  return info;
}
// 六軸（core 的 DENSO／FANUC 模型）：J1 繞 Y、J2／J3／J5 繞 Z、J4／J6 繞 X
export const sixAxisReader = j => () => ({ j1: j.j1.rotation.y, j2: j.j2.rotation.z, j3: j.j3.rotation.z, j4: j.j4.rotation.x, j5: j.j5.rotation.z, j6: j.j6.rotation.x });
