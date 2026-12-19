// 出料滑道＋整列單元的共用幾何（網頁、物理烘焙、檢查共用；不依賴 three 與 Rapier）。
// 滑道與整列單元在同一個斜面上：以定位座中心（nestZ、LAYOUT.lane.y）為樞紐繞 X 軸傾斜 TILT 度、上游高。
// 2026-12 core/physics 試算：原本水平的滑道沒有東西推工件，放開擋銷後工件不會滑進定位座；10° 時油面疊片（摩擦 0.12）可以自己滑下。
// 「平面座標」＝傾斜前的座標（y＝滑道面高 LAYOUT.lane.y、z 沿滑道）；toWorld 轉成世界座標。
import { LAYOUT } from './spec.js';
import { sin as dsin, cos as dcos } from '@core/math/dmath.js';

const LN = LAYOUT.lane, P = LAYOUT.press;
export const TILT = 10;                                          // 斜面角（度）
const RAD = TILT * Math.PI / 180, CT = dcos(RAD), ST = dsin(RAD);
export const laneX = k => P.x + (k - (LN.n - 1) / 2) * LN.pitch;
export const nestZ = part => LN.z1 - part.lanePitch / 2;         // 定位座中心（樞紐）
export const pinZ = part => nestZ(part) - part.len / 2 - 4.5;     // 分料擋銷中心
export const seatZ = part => LN.z1 - part.len / 2;               // 工件靠到擋塊時的中心
// 平面座標 → 世界座標
export function toWorld(part, x, y, z) {
  const zp = nestZ(part), dy = y - LN.y, dz = z - zp;
  return [x, LN.y + dy * CT - dz * ST, zp + dy * ST + dz * CT];
}
// 斜面（滑道面）在世界 z 處的高度
export const surfaceY = (part, z) => LN.y + (nestZ(part) - z) * ST / CT;
export const surfaceThickness = t => t / CT;                       // 板厚 t 在鉛直方向的厚度

// 擋銷與側推缸（平面座標）：擋銷中心 y、側推墊中心 x
export const PIN = { up: LN.y + 9, down: LN.y - 12 };
// 擋銷由定位座光纖觸發升起（2026-12 拍板，取代固定放下 0.7 s）：等待件中心離定位點 ≤ tol mm 且速度 < v mm/s 算檢到料，
// 再過 delay（光纖反應＋確認）升起擋銷、側推缸推靠；放下後 timeout 秒還沒檢到料就照樣升起並報警（滑道卡料、摩擦過大）。
// tol＝1 mm：等待件尾端離擋銷還有約 0.75 mm，擋銷升起不會頂到它（2 mm 時定子尾端會和擋銷面重疊 0.25 mm）。
export const DETECT = { tol: 1, v: 20, delay: .08, timeout: 1.5 };
// 檢到料的時刻（放下擋銷起算，或 null）→ 擋銷升起時刻與是否逾時
export const riseOf = detect => detect != null && detect <= DETECT.timeout ? { rise: detect + DETECT.delay, alarm: false } : { rise: DETECT.timeout, alarm: true };
export const pusherX = (part, k, retract) => {
  const push = laneX(k) - part.channel / 2 + part.w + .2 + 2;    // 推靠：工件推到西側基準壁，墊面留 0.2 mm
  const back = laneX(k) + part.channel / 2 + 4;                  // 退回：墊面縮進東側通道壁開窗
  return push + (back - push) * retract;
};
const ramp = (t, a, b) => t <= a ? 0 : t >= b ? 1 : (t - a) / (b - a);
// 某一列在時間 t 的擋銷放下量與側推退回量（0～1）。tg：手臂吸住定位座工件、tl：吸起離開定位座（擋銷開始放下）、
// rise：擋銷開始升起（tl 起算，riseOf 的結果）；擋銷升起後側推缸接著推靠
export function escapement(t, tg, tl, rise) {
  const pin = ramp(t, tl, tl + .05) - ramp(t, tl + rise, tl + rise + .05);
  const retract = ramp(t, tg - .15, tg - .05) - ramp(t, tl + rise + .05, tl + rise + .2);
  return { pin, retract };
}
export const flashAt = rise => rise + .25;                         // 定位座相機確認（側推夾好後），tl 起算，亮 0.15 s
// 手臂吸盤在定位座工件頂面的位置（世界座標）：工件推靠西側基準壁、靠到擋塊，吸盤偏工件本地 +z pz
export function nestPad(part, k, pz) {
  return toWorld(part, laneX(k) - (part.channel - part.w) / 2 + .2, LN.y + part.h, seatZ(part) + pz);
}
