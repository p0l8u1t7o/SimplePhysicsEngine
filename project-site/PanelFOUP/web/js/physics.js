// 物理（core/physics 烘焙，Rapier 決定性版）：對應 .studio/plan/physics.json 標 use:true 的「夾持滑移」。
//   殼體放在清洗載具與組裝托盤上時沒有夾持，只靠墊塊摩擦。看輸送時殼體相對載具滑了多少：
//     1. 正常加減速（spec.js 的輸送加速度）
//     2. 穿梭車最高速時急停，載具上有擋塊
//     3. 對照組：同樣急停、拿掉擋塊，一定要滑得比擋塊間隙多；沒滑代表模型沒有意義，也代表擋塊不需要
// 只做分析，不放進畫面。近似：殼體是同質量的實心方塊、急停是等減速、摩擦係數取 spec.js（示意）。手臂吸盤的夾持另外用公式算（project.js 的 layoutChecks）。
import { bake } from '@core/physics/physics.js';
import { slip } from '@core/physics/analysis.js';
import { SPEC, val } from './spec.js';

const DT = 1 / 960, SETTLE = .3, Y = 500, PLATE = 20;
// 位移：靜置 → 等加速到 v → 等速 .3 s → 等減速到 0
const travel = (v, a, d) => t => { const u = Math.max(0, t - SETTLE), ta = v / a, tc = ta + .3, x1 = v * ta / 2; if (u < ta) return a * u * u / 2; if (u < tc) return x1 + v * (u - ta); const w = Math.min(v / d, u - tc); return x1 + v * .3 + v * w - d * w * w / 2; };

function spec(L, name, { v, a, d, stops }) {
  const m = val(SPEC.product.shell) * L.kg, H = L.shellTop, size = [L.d, H, L.w], mu = val(SPEC.move.mu), gap = val(SPEC.move.stopGap), x = travel(v, a, d), end = SETTLE + v / a + .3 + v / d;
  const pose = (dx, y) => t => ({ pos: [x(t) + dx, y, 0], rot: [0, 0, 0] });
  return {
    name, duration: end + .8, dt: DT, seed: 1, prediction: 2,
    kinematics: [{ id: 'carrier', shape: 'box', size: [L.d + 200, PLATE, L.w + 100], friction: mu, pose: pose(0, Y - PLATE / 2) }, ...(stops ? [-1, 1].map(s => ({ id: 'stop' + s, shape: 'box', size: [20, 24, L.w], friction: mu, pose: pose(s * (L.d / 2 + gap + 10), Y + 12) })) : [])],
    drops: [{ id: 'shell', t: 0, pos: [0, Y + H / 2 + .1, 0], rot: [0, 0, 0], velocity: [0, 0, 0], item: { name: '殼體', shape: 'box', size, density: m / (size[0] * size[1] * size[2] / 1e9), friction: mu, restitution: 0 } }],
  };
}
export async function bakeSlip(L) {
  const v = val(SPEC.move.shuttle), a = val(SPEC.move.acc), stop = v / val(SPEC.move.stopTime);
  const list = [
    [await bake(spec(L, '載具正常加減速：殼體滑移', { v, a, d: a, stops: true })), 'normal'],
    [await bake(spec(L, '載具急停：有擋塊', { v, a, d: stop, stops: true })), 'estop'],
    [await bake(spec(L, '對照組：載具急停、沒有擋塊（應該滑開）', { v, a, d: stop, stops: false })), 'control'],
  ];
  const results = Object.fromEntries(list.map(([b, key]) => [key, +slip(b, 'shell', 'carrier', { from: SETTLE - .05, to: b.duration }).max.toFixed(2)]));
  return { list: list.map(r => r[0]), results: { ...results, gap: val(SPEC.move.stopGap) } };
}
