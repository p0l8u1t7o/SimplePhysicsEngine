// 步驟的時間（平台升級 W08）：行程、速度、加速度 → 秒。純計算，不碰場景；每個函式都回傳 { T, …, basis }，basis 是給人看的依據。
// 角度用度、直動軸用 mm。手臂的速度上限：預設是規劃速度（RATING.plan），步驟有 use 時是最高速度 × use。
import { chainPath, ptpTime, sCurveTime, trapezoid, SPEED_BASIS } from '../robot/motion.js';

const R2D = 180 / Math.PI;
export const ACCEL_TIME = .25;           // 手臂型錄多半沒有加速度：假設這個時間加速到最高速度（和 MotorBodyAOI-1st 相同），basis 會註明「估」
const up = (t, step) => Math.ceil(t / step - 1e-9) * step;
const r = (v, d = 0) => +v.toFixed(d);

/** 手臂的速度與加速度上限（度、mm） */
export function armLimits(arm, use) {
  const deg = o => Object.fromEntries(arm.joints.map(n => [n, arm.linear.has(n) ? o[n] : o[n] * R2D])), max = deg(arm.rating.max), plan = deg(arm.rating.plan);
  return { max, speed: use ? Object.fromEntries(arm.joints.map(n => [n, max[n] * use])) : plan, accel: Object.fromEntries(arm.joints.map(n => [n, max[n] / ACCEL_TIME])) };
}
const how = (arm, use) => `${use ? `最高速度的 ${r(use * 100)}%` : '規劃速度'}${arm.rating.basis === 'catalog' ? '' : `（最高速度是${SPEED_BASIS[arm.rating.basis]}值）`}，加速度估 ${ACCEL_TIME} s 到最高速度`;
const unit = (arm, n) => arm.linear.has(n) ? 'mm' : '°';

/** 點到點。speed＋accel 有給時：行程最長的那一軸走梯形速度（等速段是 speed），其他軸同步 */
export function ptpMove(arm, from, to, { use, speed, accel } = {}) {
  const L = armLimits(arm, use), d = n => Math.abs(to[n] - from[n]);
  if (speed) {
    const main = arm.joints.reduce((m, n) => d(n) > d(m) ? n : m), move = trapezoid(d(main), speed, accel), peak = Math.min(speed, Math.sqrt(d(main) * accel));
    const over = arm.joints.filter(n => d(n) > 0 && peak * d(n) / d(main) > L.max[n] * 1.001);
    return { T: move.T, ease: move.ease, basis: `${main.toUpperCase()} ${r(d(main), 1)}${unit(arm, main)}，等速 ${r(speed)}${unit(arm, main)}/s（梯形）`, ...(over.length ? { error: `${over.map(n => n.toUpperCase()).join('、')} 超過最高速度` } : {}) };
  }
  const time = n => sCurveTime(d(n), L.speed[n], L.accel[n]), slow = arm.joints.reduce((m, n) => time(n) > time(m) ? n : m);
  return { T: up(ptpTime(from, to, L.speed, { accel: L.accel }), .01), basis: `${slow.toUpperCase()} ${r(d(slow), 1)}${unit(arm, slow)}，${how(arm, use)}` };
}

/** 直線：points 是沿直線的逆解（含起點）；dist 是工作點走的距離 mm。工作點全程不超過 speed；某一段關節來不及時，那一段放慢 */
export function lineMove(arm, points, dist, { use, speed, accel } = {}) {
  const L = armLimits(arm, use), want = sCurveTime(dist, speed, accel), path = chainPath(points, L.speed, { accel: L.accel, min: want, pace: dist / speed / Math.max(1, points.length - 1) });
  return { T: up(path.T, .001), at: path.at, basis: `直線 ${r(dist, 1)} mm，${r(speed)} mm/s${path.T > want + 1e-9 ? `；受關節限制拉長（${how(arm, use)}）` : ''}` };
}

/** 伺服軸、滑台、輸送、夾爪開合：有加速度走梯形，沒有走五次 S 曲線（speed 是峰值） */
export function axisMove(from, to, { speed, accel }) {
  const d = Math.abs(to - from), basis = `行程 ${r(d, 2)}，速度 ${r(speed, 1)}${accel ? `、加速度 ${r(accel)}（梯形）` : '（S 曲線峰值）'}`;
  if (accel) { const m = trapezoid(d, speed, accel); return { T: m.T, ease: m.ease, basis }; }
  return { T: sCurveTime(d, speed), basis };
}
