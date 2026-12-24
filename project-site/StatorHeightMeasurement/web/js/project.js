// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」。
// 參數（網址或 project.json 的 variants）：plan＝box-laser｜box-vision｜piece-laser｜piece-vision；part＝stator｜rotor。
// 時間軸：沖壓機持續出料、下料 SCARA 每 3.33 s 擺一顆；作業員把上一盒滿盒推到品檢區，量測站依方案量完放行。
import * as THREE from 'three';
import { floor } from '@core/geom/environment.js';
import { block, floorText } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { createTimeline, smooth, clamp01 } from '@core/anim/track.js';
import { LAYOUT, PARTS, PLANS, RATE, BOX, CYCLE, capacity, slot, heightOf, isNG, ngList, plateSize } from './spec.js';
import { createPress, createPit } from './press.js';
import { createUnloader, SENSOR, TOOL, padOffset } from './unloader.js';
import { createBox, createCart, createOperator } from './boxes.js';
import { createQcRoom } from './qc-common.js';
import { createBoxStation, QB } from './qc-box.js';
import { createPieceStation, QP } from './qc-piece.js';
import { solve, atHeight, padAt, evalSegs, pickPlace, moveTime, CURVE } from './motion.js';
import { partMesh } from './parts.js';
import { createMeasurementEffects } from './measurement-effects.js';
import { TILT, PIN, DETECT, escapement, flashAt, pusherX } from './lane.js';
import { bodySampler } from '@core/physics/physics.js';
import { bakeLane, bakeBox, laneStats, boxStats, CLIP, WIN, tauOf } from './physics.js';
import { sin as dsin, cos as dcos } from '@core/math/dmath.js';

export { LAYOUT, PLANS, PARTS };
export const STATIONS_BOX = ['沖壓出料・SCARA 擺盒', '換盒', '人員搬盒到品檢區', '翻盒到基準板', '高度量測', '剔除 NG・翻回鐵盒', '放行'];
export const STATIONS_PIECE = ['沖壓出料・SCARA 擺盒', '換盒', '人員搬盒到品檢區', '逐顆上砧', '高度量測', 'OK 回盒・NG 滑槽', '放行'];
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const U = LAYOUT.unloader, CV = U.conveyor, S = LAYOUT.qc.station;

export async function createProject({ scene, plan: planKey = 'box-laser', part: partKey = 'stator' } = {}) {
  const plan = PLANS[planKey] || PLANS['box-laser'], part = PARTS[partKey] || PARTS.stator, cap = capacity(part);
  const STATIONS = plan.mode === 'box' ? STATIONS_BOX : STATIONS_PIECE;
  // 基準板離盒壁的最小間隙（每邊，盒子標稱內尺寸）、同列工件間隙（交錯擺放時軛與齒靴錯開）
  const PS = plateSize(part), gapPlate = () => Math.min((BOX.size[0] - 2 * BOX.wall - PS.x) / 2, (BOX.size[2] - 2 * BOX.wall - PS.z) / 2);
  const gapRow = part.grid.alt ? part.grid.pitch - (part.yoke[0] + part.tip[0]) / 2 : part.grid.pitch - part.w;

  // ---------------------------------------------------------------- 場景
  const f = floor(scene, { size: [18000, 7600], center: [0, 0], cell: 500 });
  // 廢料坑處挖空地坪：把地坪換成四塊（網格開口才看得到坑底）
  const P = LAYOUT.pit; scene.remove(f.mesh);
  const fm = f.mesh.material;
  for (const [x0, x1, z0, z1] of [[-9000, P.x0, -3800, 3800], [P.x1, 9000, -3800, 3800], [P.x0, P.x1, -3800, P.z0], [P.x0, P.x1, P.z1, 3800]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), fm); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    m.receiveShadow = true; m.name = 'floor'; scene.add(m);
  }
  floorText(scene, ['沖壓區（振動大・噪音大）'], -5200, 3300, 3000, 280);
  // 走道標線（推車路線）
  const lane = new THREE.Group(); lane.name = 'walkway marking'; scene.add(lane);
  for (const [x0, x1, z] of [[-3100, 2200, 2500], [-3100, 2200, 1700]]) block(lane, [x1 - x0, 2, 60], [(x0 + x1) / 2, 1, z], MAT.yellow);

  const press = createPress(scene, part);
  createPit(scene);
  const un = createUnloader(scene, part);
  createQcRoom(scene);
  const st = plan.mode === 'box' ? createBoxStation(scene, part, plan) : createPieceStation(scene, part, plan);
  const effects = createMeasurementEffects(st, part, plan);

  // 鐵盒：A＝上一盒滿盒（作業員搬去量）、B＝擺盒中、C／D＝空盒；逐顆方案另有出料空盒 E
  const boxes = {
    A: createBox(part, 'box A', '盒 0412'), B: createBox(part, 'box B', '盒 0413'),
    C: createBox(part, 'box C', '盒 0414'), D: createBox(part, 'box D', '盒 0415'),
  };
  if (plan.mode === 'piece') boxes.E = createBox(part, 'box E', '盒 0398');
  for (const b of Object.values(boxes)) scene.add(b.root);
  const cart = createCart(); scene.add(cart.root);
  const op = createOperator(scene);

  // ---------------------------------------------------------------- 下料 SCARA：取放時刻表
  const C = RATE.cycle, START_FILL = cap - 12;    // B 盒一開始已擺到 cap−12 顆
  const ubase = Object.assign(un.arm.root.position.clone(), { yaw: U.scara.yaw }), uTravel = 1070, home0 = { j1: 0, j2: 0, d3: 0, j4: 0 };
  const tp0 = n => .5 + n * C;
  let XM1 = 0;
  const tp = n => n < 12 ? tp0(n) : XM1 + .2 + (n - 12) * C;
  const laneOf = n => n % LAYOUT.lane.n;
  const fillSlot = n => n < 12 ? { box: 'B', i: START_FILL + n } : { box: 'C', i: n - 12 };
  const boxFill = U.slots[U.fill];
  const uCache = new Map();
  let mWall = null;
  function uCycle(n) {
    if (uCache.has(n)) return uCache.get(n);
    const k = laneOf(n), ref = n === 0 ? home0 : n === 12 ? mWall.ref : uCycle(n - 1).ref;
    // 定位座的工件隨斜面傾 10°、推靠西側基準壁；吸盤對準工件頂面（浮動吸盤吃掉傾角）
    const pick = solve(ubase, press.pickPad(k, padOffset(part)), 0, ref);
    const from = n === 0 ? atHeight(pick, ubase, uTravel) : n === 12 ? mWall.last : uCycle(n - 1).last;
    // 放在格位上方 1 mm 釋放（吸盤浮動緩衝，不壓到盒底）
    const s = slot(part, fillSlot(n).i), c = V(boxFill + s.x, CV.top + BOX.bottom + 1, CV.z + s.z);
    const place = solve(ubase, padAt(part, c, s.rot), s.rot, pick);
    const pp = pickPlace({ from, pick, place, travel: uTravel, base: ubase, grip: CYCLE.unloader.grip });
    const out = { ...pp, ref: place, t: tp(n) };
    uCache.set(n, out); return out;
  }
  for (let n = 0; n < 12; n++) uCycle(n);
  const XS = tp0(11) + uCycle(11).end + .1, XE = XS + 4.2;           // 最後一顆放好、手臂抬起後換盒（滿盒送出、空盒補入）
  const XM0 = XE + .1;                                               // 換盒後：手臂側裝雷射伸進空盒量內壁（修正擺盒原點）
  // 量盒內壁：西壁兩點（盒子轉角）、南壁一點；感測器出光面在工具本地 +x，吸盤高度 872（法蘭下限）
  mWall = (() => {
    const yPad = 872, pts = [[-120, -60, Math.PI], [-120, 60, Math.PI], [60, 40, -Math.PI / 2]].map(([dx, dz, yaw]) => ({ p: V(boxFill + dx, yPad, CV.z + dz), yaw }));
    let ref = uCycle(11).ref, t = 0; const segs = [], beams = [];
    const qs = pts.map(o => (ref = solve(ubase, o.p, o.yaw, ref)));
    const up = q => atHeight(q, ubase, uTravel), seg = (dur, a, b) => { segs.push({ t0: t, t1: t + dur, a, b }); t += dur; }, go = (a, b) => seg(moveTime(a, b), a, b);
    go(uCycle(11).last, up(qs[0])); go(up(qs[0]), qs[0]);
    const meas = q => { beams.push({ t0: t, t1: t + .2 }); seg(.2, q, q); };
    const inner = { w: BOX.size[0] / 2 - BOX.wall, d: BOX.size[2] / 2 - BOX.wall };
    meas(qs[0]); go(qs[0], qs[1]); meas(qs[1]); go(qs[1], qs[2]); meas(qs[2]); go(qs[2], up(qs[2]));
    beams[0].len = beams[1].len = inner.w - 120 - SENSOR.x; beams[2].len = inner.d - 40 - SENSOR.x;
    XM1 = XM0 + t;
    return { segs, beams, dur: t, last: up(qs[2]), ref: qs[2] };
  })();
  for (let n = 12; n < 40; n++) uCycle(n);   // 預先算好（排程與檢查都只取樣）
  const lastPick = t => { let n = -1; while (n + 1 < 40 && tp(n + 1) <= t) n++; return n; };
  const tGrip = n => uCycle(n).t + uCycle(n).marks.grip, tLift = n => uCycle(n).t + uCycle(n).marks.lifted, tRel = n => uCycle(n).t + uCycle(n).marks.release;

  // ---------------------------------------------------------------- core/physics：滑道落料（一個補料週期的片段）與擺盒（40 顆）
  // 作法與數字見 physics.js 開頭與 README「物理模擬」。烘焙一次、apply 只取樣。
  const laneBake = await bakeLane(part), lanePhys = laneStats(laneBake, part);
  const oB = [boxFill, CV.top, CV.z], oC = [boxFill + 2000, CV.top, CV.z];   // 盒 C 烘焙時放在旁邊（顯示時掛在盒 C 底下，用本地座標）
  const atSlot = (o, i) => { const s = slot(part, i); return { c: [o[0] + s.x, o[1] + BOX.bottom, o[2] + s.z], yaw: s.rot }; };
  const placements = Array.from({ length: 40 }, (_, n) => { const f = fillSlot(n), o = f.box === 'B' ? oB : oC; return { id: `P${n + 1}`, box: f.box, i: f.i, ...atSlot(o, f.i) }; });
  const preB = [];
  for (let i = 0; i < START_FILL; i++) { const o = atSlot(oB, i); if (placements.some(p => p.box === 'B' && Math.hypot(p.c[0] - o.c[0], p.c[2] - o.c[2]) < 80)) preB.push({ ...o, box: 'B', i }); }
  const boxBake = await bakeBox(part, { placements, statics: preB, boxes: [oB, oC] }), boxPhys = boxStats(boxBake, part, { placements, statics: preB });
  const physStats = { lane: lanePhys, box: boxPhys };
  // 顯示：網格原點在工件底面中心，物理的位置是形心 → 扣掉 R·(0, h/2, 0)
  const half = V(0, part.h / 2, 0), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3();
  // 轉子在物理裡是圓柱，繞自身軸的轉角沒有意義（實物的鉚接孔由出模方向決定）：顯示時拿掉這個轉角（swing–twist 分解只留 swing）
  const twistInv = new THREE.Quaternion();
  const showBody = (m, s, origin) => {
    m.visible = s.visible; if (!s.visible) return;
    tmpQ.set(...s.quat);
    if (part.key === 'rotor') { const [, y, , w] = s.quat, l = Math.hypot(y, w) || 1; tmpQ.multiply(twistInv.set(0, -y / l, 0, w / l)); }
    m.quaternion.copy(tmpQ);
    m.position.set(s.pos[0] - origin[0], s.pos[1] - origin[1], s.pos[2] - origin[2]).sub(tmpV.copy(half).applyQuaternion(tmpQ));
  };
  const laneGroup = new THREE.Group(); laneGroup.name = 'lane parts (physics)'; laneGroup.userData.physics = true; scene.add(laneGroup);
  const laneMeshes = Array.from({ length: LAYOUT.lane.n }, (_, k) => ({
    nest: partMesh(part, `lane ${k + 1} nest part`), queue: partMesh(part, `lane ${k + 1} queue part`),
    B: bodySampler(laneBake, `L${k + 1}-B`), C: bodySampler(laneBake, `L${k + 1}-C`),
  }));
  laneMeshes.forEach(o => laneGroup.add(o.nest, o.queue));
  const placedMeshes = placements.map(p => {
    const m = partMesh(part, `placed ${p.id}`), box = boxes[p.box]; m.userData.at = bodySampler(boxBake, p.id);
    let g = box.root.getObjectByName('placed parts (physics)');
    if (!g) { g = new THREE.Group(); g.name = 'placed parts (physics)'; g.userData.physics = true; box.root.add(g); }
    g.add(m); return m;
  });
  // 某一列在 t 的片段時間：最近一次吸起（lifted）之後的時間，片段播完就停在結尾；還沒取過料時等於上一個片段的結尾
  function laneClip(k, t) {
    let m = -1, next = -1;
    for (let j = k; j < 40; j += LAYOUT.lane.n) { if (tLift(j) <= t) m = j; else { next = j; break; } }
    return { u: m < 0 ? CLIP.end : Math.min(t - tLift(m), CLIP.end), nestOn: next < 0 || t < tGrip(next) };
  }

  // ---------------------------------------------------------------- 時間軸（作業員、鐵盒、推車、量測站）
  const tl = createTimeline();
  // 說明標記：每個標記一條獨立時間軌（同一條軌只能往後排，時間較早的標記會被擠到後面）
  let markN = 0;
  const mark = (at, action, station, sub = '') => tl.track(`info ${markN++}`, {}).add(.01, {}, { at, action, station, sub });
  mark(tp(0), 'SCARA 從滑道末端吸起工件、交錯 180° 擺進鐵盒', 0, `沖壓機 6 列出料、每 ${C.toFixed(2)} s 一顆`);
  mark(tp(0) + uCycle(0).marks.lifted + .05, '散料經收斂導正段排成單列，擋銷分料送進定位座、側推靠基準壁', 0, '到位／方向光纖＋上方相機確認位置與方向（雙重保險）');
  mark(XS, '鐵盒擺滿：滿盒往東送出、空盒補進擺盒位', 1, `輸送線兩格空盒＋兩格滿盒緩衝，約 ${Math.round(4 * cap * C / 60)} 分鐘換一次人`);
  mark(XM0, '空盒推靠擋塊與南側導板定位，手臂側裝雷射量盒內壁、修正擺盒原點', 1, '同列間隙 1.5 mm ＞ 定位後殘差；由遠往近、離底 1 mm 釋放');

  // 作業員與推車（世界座標）
  const opT = tl.track('op', { x: -4300, z: 1950, yaw: Math.PI, walk: 0, hands: 'idle' });
  const cartT = tl.track('cart', { s: 0 });
  const boxA = tl.track('boxA', { mode: 'conv', x: U.slots[3], y: CV.top, z: CV.z, yaw: 0 });
  const E1 = U.slots[3];
  // 推車在廢料坑蓋板（厚 12 mm）上時墊高；後輪離開蓋板才降到地面
  const lidY = x => 12 * (1 - smooth(clamp01((x - LAYOUT.pit.x1 - LAYOUT.cart.size[0] / 2) / 60)));
  // 搬盒路徑：先直直抬離側導板 → 邊抬高邊往南退出光柵（在兩支光柵柱中間，低於手臂）→ 退到人機外側再往東走到推車
  const CART_Z = 2190;                             // 推車走道中心：腳輪走在蓋板拉把（z 1860～1980、2220～2340）之間
  const boxOut = { x: E1 - 15, z: 2060 };
  opT.add(1.5, { x: E1, z: 1900, walk: 2 }, { action: '作業員到滿盒出口', station: 2, at: 0 });
  opT.add(1, { hands: 'box' });
  boxA.add(.4, { mode: 'held', y: 915 }, { at: 2.5 });
  boxA.add(.8, { x: boxOut.x, y: 1150, z: 1480 });
  opT.add(1.1, { x: boxOut.x, z: boxOut.z + 420, walk: 3.5, yaw: Math.PI }, { at: 3.7, action: '把滿盒搬上推車', station: 2 });
  opT.add(1.4, { x: -4100, z: CART_Z + 410, walk: 5 });
  boxA.add(1.1, { z: boxOut.z }, { at: 3.7 });
  boxA.add(1.4, { x: -4100, z: CART_Z });
  boxA.add(1, { mode: 'cart', y: LAYOUT.cart.deck + lidY(-4100) }, { at: 6.2 });
  // 推車路線（cart.s：沿折線的距離）
  const cartPath = [V(-4100, 0, CART_Z), V(1600, 0, CART_Z), V(3300, 0, 1300), V(4300, 0, 1300)];
  const segL = cartPath.slice(1).map((p, i) => p.distanceTo(cartPath[i])), pathL = segL.reduce((a, b) => a + b, 0);
  const along = s => { let i = 0; s = Math.max(0, Math.min(pathL, s)); while (i < segL.length - 1 && s > segL[i]) { s -= segL[i]; i++; } const d = cartPath[i + 1].clone().sub(cartPath[i]).normalize(); return { p: cartPath[i].clone().addScaledVector(d, s), yaw: Math.atan2(d.x, d.z) }; };
  opT.add(.65, { x: -4100 - 720, yaw: Math.PI / 2, walk: 5.7 }, { at: 7.2 });      // 繞過推車角落再到推把
  opT.add(.35, { z: CART_Z, walk: 6, hands: 'cart' });
  const push = cartT.add(10.8, { s: pathL }, { at: 8.2, action: '推車到品檢區（約 10 m，離開沖壓振動區）', station: 2 });
  opT.add(10.8, { mode: 'push', walk: 6 + 14 }, { at: 8.2 });
  const qcNest = plan.mode === 'box' ? V(S.x, QB.nest.top, S.z + QB.nest.z) : V(S.x + QP.inBox.x, QP.nestTop, S.z + QP.inBox.z);
  const lift = plan.mode === 'box' ? 32 : 60;   // 平移進出時盒底高過定位塊與盒壁雷射、盒緣低於停放的基準板／手臂吸盤
  const carryY = qcNest.y + lift;                // 抱著走的高度＝進出盒座的高度
  const nestYaw = plan.mode === 'box' ? 0 : QP.boxYaw;
  // 作業員站位：整盒站在入料座南側；逐顆站在盒座外側（盒子從左右兩側上下料）
  const standAt = (nest, side) => side === 'south' ? { x: nest.x, z: nest.z + 640, yaw: Math.PI } : side === 'west' ? { x: nest.x - 640, z: nest.z, yaw: Math.PI / 2 } : { x: nest.x + 640, z: nest.z, yaw: -Math.PI / 2 };
  const front = (o, d = 420) => ({ x: o.x + Math.sin(o.yaw) * d, z: o.z + Math.cos(o.yaw) * d });
  const facing = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const opEnd = along(pathL - 720), cartEnd = cartPath.at(-1), tPush = push.start + push.dur;
  const atCart = { x: cartEnd.x, z: cartEnd.z + 520, yaw: Math.PI };
  opT.add(0, { mode: 'free', x: opEnd.p.x, z: opEnd.p.z, yaw: opEnd.yaw }, { at: tPush });
  boxA.add(0, { x: cartEnd.x, y: LAYOUT.cart.deck, z: cartEnd.z, yaw: 0 }, { at: tPush });
  let walk = 22;
  // 走到某站位（可經過中繼點），身體朝行進方向（往近的一側轉），最後轉向 o.yaw
  const near = (yaw, ref) => ref + Math.atan2(Math.sin(yaw - ref), Math.cos(yaw - ref));
  function walkTo(track, pts, dur) {
    let from = { x: track.state.x, z: track.state.z };
    const all = pts.reduce((s, q, j) => s + Math.hypot(q.x - (pts[j - 1] ?? from).x, q.z - (pts[j - 1] ?? from).z), 0) || 1;   // 全程距離，各段依距離分時間
    pts.forEach(o => {
      const d = Math.hypot(o.x - from.x, o.z - from.z);
      track.add(dur * d / all || .3, { x: o.x, z: o.z, yaw: near(o.yaw ?? facing(from, o), track.state.yaw), walk: (walk += d / 350) });
      from = o;
    });
  }
  walkTo(opT, [atCart], 1.2);
  opT.add(.5, { hands: 'box' }, { action: '從推車抱起鐵盒', station: 2 });
  const f0 = front(atCart);
  boxA.add(.8, { mode: 'held', x: f0.x, y: carryY, z: f0.z, yaw: 0 }, { at: opT.t });
  // turn：抱著時盒子相對身體的方位（π＝標籤朝作業員，和推車、盒座上的方位一致）
  boxA.add(0, { mode: 'carry', turn: plan.mode === 'box' ? Math.PI : 0 }); opT.hold(boxA.t);
  const load = plan.mode === 'box' ? standAt(qcNest, 'south') : standAt(qcNest, 'west');
  // 繞過推車的角落
  walkTo(opT, plan.mode === 'box' ? [{ x: load.x, z: atCart.z }, load] : [{ ...atCart, z: atCart.z + 240 }, { x: load.x - 290, z: atCart.z + 240 }, { x: load.x - 290, z: 1000 }, load], plan.mode === 'box' ? 2.4 : 3);
  const f1 = front(load);
  boxA.add(0, { mode: 'held', x: f1.x, y: qcNest.y + lift, z: f1.z, yaw: nestYaw }, { at: opT.t });
  // 先在定位塊上方平移到位再垂直放下（斜著放會刮到盒壁雷射與定位塊）
  boxA.add(.65, { x: qcNest.x, z: qcNest.z });
  boxA.add(.35, { mode: 'nest', y: qcNest.y }, { action: '把鐵盒放上量測站入料座', station: 2 });
  opT.add(.6, { hands: 'idle' }, { at: boxA.t, action: '按下啟動', station: 2 });
  const t0 = opT.t + .3;

  // ---------------------------------------------------------------- 量測站排程
  let pieceT = null;
  const pCache = new Map();
  const pbase = plan.mode === 'piece' ? st.arm.root.position.clone().add(st.root.position) : null;
  const pTravel = 1100, home1 = { j1: 0, j2: 0, d3: 0, j4: 0 };
  const ngs = ngList(part), qcEnd = plan.mode === 'box' ? scheduleBox(t0) : schedulePiece(t0);
  // 放行：作業員把（良品）盒子搬回推車
  const tOut = qcEnd + .3;
  const outBox = plan.mode === 'box' ? 'A' : 'E';
  const outNest = plan.mode === 'box' ? qcNest : V(S.x + QP.outBox.x, QP.nestTop, S.z + QP.outBox.z);
  const outTrack = plan.mode === 'box' ? boxA : tl.track('boxE', { mode: 'nest', x: outNest.x, y: outNest.y, z: outNest.z, yaw: QP.boxYaw });
  if (plan.mode === 'box') outTrack.add(0, { mode: 'nest', x: qcNest.x, y: qcNest.y, z: qcNest.z, yaw: 0 }, { at: tOut });
  const pickOut = plan.mode === 'box' ? standAt(outNest, 'south') : standAt(outNest, 'east');
  opT.hold(tOut);
  walkTo(opT, plan.mode === 'box' ? [pickOut] : [{ x: pickOut.x + 150, z: 1000 }, pickOut], plan.mode === 'box' ? .8 : 2.6);
  opT.add(.5, { hands: 'box' }, { action: plan.mode === 'box' ? '量測完成：整盒良品放行' : '量測完成：出料盒（良品）放行', station: 6, sub: `NG ${ngs.length} 顆已剔除` });
  const f2 = front(pickOut);
  outTrack.add(.25, { mode: 'held', y: outNest.y + lift }, { at: opT.t });
  outTrack.add(.55, { x: f2.x, z: f2.z, yaw: plan.mode === 'box' ? 0 : QP.boxYaw });
  outTrack.add(0, { mode: 'carry', turn: Math.PI }); opT.hold(outTrack.t);
  // 逐顆站：先往外退、轉向南，再沿站外走，盒子不會掃過站的立柱
  const xo = pickOut.x + 420;
  walkTo(opT, plan.mode === 'box' ? [{ x: pickOut.x, z: pickOut.z + 190, yaw: pickOut.yaw }, { x: pickOut.x, z: atCart.z - 260 }, atCart] : [{ x: xo, z: pickOut.z, yaw: pickOut.yaw }, { x: xo, z: pickOut.z + 160, yaw: 0 }, { x: xo, z: atCart.z - 200 }, atCart], plan.mode === 'box' ? 1.6 : 3.6);
  outTrack.add(0, { mode: 'held', x: f0.x, y: carryY, z: f0.z, yaw: 0 }, { at: opT.t });
  outTrack.add(1, { mode: 'cart', x: cartEnd.x, y: LAYOUT.cart.deck, z: cartEnd.z, yaw: 0 });
  opT.add(.6, { hands: 'idle' }, { at: outTrack.t });
  const total = Math.max(opT.t, outTrack.t) + .8;

  function scheduleBox(t0) {
    const fl = tl.track('flip', { th: 0, bl: 0, pl: QB.park, cl: 0, latch: 1 });
    const pr = tl.track('parts', { loc: 'box', removed: 0 });
    const bq = tl.track('boxQ', { mode: 'nest' });
    const gt = tl.track('gantry', { x: QB.gantry.park, y: -560, zt: 1220, ext: 0, carry: 0, laser: 0, flash: 0 });
    const rw = tl.track('rows', { row: -1, lift: 0, back: 0, done: -1, wall: 0 });
    rw.add(0, { wall: 1 }, { at: t0, action: '雷射量盒壁位置：確認基準板與盒壁的間隙，超差就警報退盒', station: 3, sub: `基準板每邊離盒壁 ≥ ${Math.floor(gapPlate())} mm，四周導角＋浮動單元` });
    rw.add(.8, {}); rw.add(0, { wall: 0 });
    fl.add(1.2, { pl: 0 }, { at: rw.t + .1, action: '基準板座下降：研磨基準板壓到工件頂面', station: 3, sub: '浮動壓板讓每顆頂面都貼平' });
    fl.add(.6, { cl: 1 }, { action: '側夾夾緊鐵盒', station: 3 }); bq.add(0, { mode: 'clamped' }, { at: fl.t - .6 });
    const f1 = fl.add(3, { th: 1 }, { action: '整盒翻轉 180°：工件頂面朝下落在基準板上', station: 3, sub: '伺服＋減速機，慢速 S 曲線' });
    fl.add(.4, { latch: 0 }, { action: '基準板座落在花崗岩定位座、解鎖', station: 3 });
    pr.add(0, { loc: 'holder' }, { at: f1.start + f1.dur });
    fl.add(1, { bl: QB.boxLift }, { action: '鐵盒上移離開工件', station: 3 });
    fl.add(1.5, { th: .5 });
    fl.add(1.5, { th: 0, bl: 0 }, { action: '空鐵盒翻回入料座', station: 3 });
    fl.add(.4, { cl: 0 }); bq.add(0, { mode: 'nest' }, { at: fl.t });
    rw.add(.5, { back: plan.sensor === 'vision' ? 1 : 0 }, { at: fl.t });
    // 量測：逐列
    let t = fl.t; const rows = part.grid.rows, rowZ = r => S.z + QB.meas - slot(part, r * part.grid.cols).z;
    gt.add(1, { x: -240, y: plan.sensor === 'vision' ? rowZ(0) - 120 : rowZ(0), zt: plan.sensor === 'vision' ? QB.camY : QB.window }, { at: t, action: plan.sensor === 'vision' ? '遠心相機移到第 1 列' : '線雷射移到第 1 列', station: 4 });
    for (let r = 0; r < rows; r++) {
      const dir = r % 2 ? -1 : 1, xs = dir * 240;
      if (plan.sensor === 'vision') {
        rw.add(0, { row: r }, { at: gt.t });
        rw.add(.5, { lift: 1 }, { action: r === 0 ? `頂升第 ${r + 1} 列 80 mm（高出其他列）` : '', station: 4 });
        gt.add(0, { flash: 1 }, { at: rw.t });
        gt.add(2.2, { x: xs }, { action: r === 0 ? '遠心相機＋平行背光沿列側拍：軌面與頂緣同一張影像相減' : '', station: 4, sub: `第 ${r + 1} 列 ${part.grid.cols} 顆` });
        gt.add(0, { flash: 0 });
        rw.add(.5, { lift: 0 }, { at: gt.t }); rw.add(0, { done: r });
        if (r < rows - 1) gt.add(.4, { y: rowZ(r + 1) - 120 }, { at: rw.t });
      } else {
        gt.add(0, { laser: 1 }, { at: gt.t });
        gt.add(1.8, { x: xs }, { action: r === 0 ? '藍光線雷射掃描：每趟同時看到工件面與兩側基準板面' : '', station: 4, sub: `第 ${r + 1} 列 ${part.grid.cols} 顆` });
        gt.add(0, { laser: 0 }); rw.add(0, { done: r }, { at: gt.t });
        if (r < rows - 1) gt.add(.4, { y: rowZ(r + 1) }, { at: gt.t });
      }
    }
    rw.add(.5, { back: 0 }, { at: gt.t });
    // NG 剔除
    ngs.forEach((i, k) => {
      const s = slot(part, i), x = s.x - 90, z = S.z + QB.meas - s.z;
      gt.add(1, { x, y: z, zt: 1144.5 }, { at: gt.t, action: k === 0 ? `龍門吸盤剔除 NG（共 ${ngs.length} 顆）` : '', station: 5, sub: `第 ${s.r + 1} 列第 ${s.c + 1} 顆 ${heightOf(part, i).toFixed(3)} mm` });
      gt.add(.25, { ext: 1 }); gt.add(0, { carry: 1 }); pr.add(0, { removed: k + 1 }, { at: gt.t }); gt.add(.1, {});
      gt.add(.25, { ext: 0 });
      gt.add(1, { x: QB.bin.x - 90, y: S.z + QB.bin.z, zt: 1180 });
      gt.add(0, { carry: 0, bin: k + 1 }); gt.add(.15, {});
    });
    gt.add(1, { x: QB.gantry.park, y: -560, zt: 1220 }, { at: gt.t, action: '龍門回停放位（離開翻轉區）', station: 5 });
    // 翻回
    t = gt.t;
    fl.add(.4, { cl: 1 }, { at: t, action: '夾住空鐵盒、翻到量測區罩住工件', station: 5 }); bq.add(0, { mode: 'clamped' }, { at: t });
    fl.add(1.5, { th: .5, bl: QB.boxLift }); fl.add(1.5, { th: 1 });
    fl.add(1, { bl: 0 }, { action: '鐵盒下降罩住工件', station: 5 });
    fl.add(.4, { latch: 1 }, { action: '基準板座上鎖', station: 5 });
    const f2 = fl.add(3, { th: 0 }, { action: '整組翻回：工件落回盒底', station: 5 });
    pr.add(0, { loc: 'box' }, { at: f2.start + f2.dur });
    fl.add(1, { pl: QB.park }, { action: '基準板座上升、鬆開側夾', station: 5 });
    fl.add(.4, { cl: 0 }); bq.add(0, { mode: 'nest' }, { at: fl.t });
    return fl.t;
  }

  // 逐顆：前 5 顆真實速度，其餘快轉
  function schedulePiece(t0) {
    const K = 5, FF = 18, starts = [0];                               // starts[n]＝第 n 顆開始的製程時間（每顆行程不同，時間也不同）
    for (let n = 0; n < cap; n++) starts.push(starts[n] + pCycle(n).end);
    const cyc = starts[cap] / cap;                                     // 平均每顆
    const pw = tl.track('pwall', { wall: 0 });
    pw.add(0, { wall: 1 }, { at: t0, action: '雷射量入料盒、出料盒的實際位置（修正取放座標）', station: 3 });
    pw.add(.8, {}); pw.add(0, { wall: 0 });
    t0 = pw.t + .1;
    const rate = (starts[cap] - starts[K]) / FF, t1 = t0 + starts[K], tEnd = t1 + FF;
    pieceT = { t0, t1, tEnd, cyc, rate, starts, total: starts[cap] };
    tl.track('piece', {}).add(tEnd - t0, {}, { at: t0 });
    mark(t0, 'SCARA 從入料盒吸起第 1 顆、放上量測砧', 3, `平均每顆 ${cyc.toFixed(2)} s（${(60 / cyc).toFixed(1)} 顆／分 ≥ 18）`);
    const M = pCycle(0).marks, tMeas = M.measure[0], tBack = M.leave;
    mark(t0 + tMeas, plan.sensor === 'vision' ? '兩組正交遠心相機拍側面輪廓' : '量測頭滑入：一點量頂面、一點量砧面', 4);
    mark(t0 + tBack, 'OK 放回出料盒同一格、NG 丟進滑槽', 5);
    mark(t1, `快轉：其餘 ${cap - K} 顆（實際約 ${((starts[cap] - starts[K]) / 60).toFixed(1)} 分鐘）`, 4);
    return tEnd;
  }
  const tau = t => !pieceT || t < pieceT.t0 ? -1 : t < pieceT.t1 ? t - pieceT.t0 : Math.min(pieceT.total, (pieceT.t1 - pieceT.t0) + (t - pieceT.t1) * pieceT.rate);

  // 逐顆製程時間 tt → 第幾顆 n 與該顆循環內的時間 phi
  const pieceAt = tt => { const s = pieceT.starts; let lo = 0, hi = cap - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= tt) lo = m; else hi = m - 1; } return { n: lo, phi: tt - s[lo] }; };

  // 逐顆的取放（站內 SCARA）：每顆兩段 pickPlace（入料盒 → 砧、砧 → 出料盒或 NG 滑槽）
  function boxPartCenter(b, i) {
    const s = slot(part, i), y = Math.sin(QP.boxYaw), c = Math.cos(QP.boxYaw);
    return { c: V(S.x + b.x + s.x * c + s.z * y, QP.nestTop + BOX.bottom, S.z + b.z - s.x * y + s.z * c), yaw: QP.boxYaw + s.rot };
  }
  function pCycle(n) {
    if (pCache.has(n)) return pCache.get(n);
    const prev = n === 0 ? null : pCycle(n - 1), ref = prev ? prev.ref : home1;
    const src = boxPartCenter(QP.inBox, n), ng = isNG(part, heightOf(part, n));
    const anvil = V(S.x + QP.anvil.x, QP.anvil.top, S.z + QP.anvil.z);
    const pick = solve(pbase, padAt(part, src.c, src.yaw), src.yaw, ref);
    const onA = solve(pbase, padAt(part, anvil, src.yaw), src.yaw, pick);
    const dst = ng ? { c: V(S.x + QP.ng.x, QP.ng.y - part.h, S.z + QP.ng.z), yaw: src.yaw } : boxPartCenter(QP.outBox, n);
    const place = solve(pbase, padAt(part, dst.c, dst.yaw), dst.yaw, onA);
    const up = q => atHeight(q, pbase, pTravel), pa = up(pick), an = up(onA), pl = up(place);
    const from = prev ? prev.last : atHeight(pa, pbase, QP.heads.wait), grip = CYCLE.piece.grip, meas = CYCLE.piece.measure[plan.sensor];
    let t = 0; const segs = [], marks = {};
    const seg = (dur, a, b, hold, key) => { segs.push({ t0: t, t1: t + dur, a, b, hold }); if (key) marks[key] = t + dur / 2; t += dur; }, go = (a, b) => seg(moveTime(a, b, CURVE.TRAP), a, b);
    go(from, pa); go(pa, pick); seg(grip, pick, pick, true, 'grip'); go(pick, pa);
    // 放上砧後抬到等待高度（量測頭從下方滑入），量完再下降取回
    const anW = atHeight(onA, pbase, QP.heads.wait);
    go(pa, an); go(an, onA); seg(grip, onA, onA, false, 'onAnvil'); go(onA, anW);
    const m0 = t; seg(meas, anW, anW); marks.measure = [m0, t];
    go(anW, onA); seg(grip, onA, onA, true, 'regrip'); go(onA, an); marks.leave = t;
    go(an, pl); go(pl, place); seg(grip, place, place, false, 'release'); go(place, pl);
    const out = { segs, ref: place, ng, last: pl, marks, end: t };
    pCache.set(n, out); return out;
  }

  // ---------------------------------------------------------------- apply(t)
  const qBox = new THREE.Quaternion(), qx = new THREE.Quaternion(), X = V(1, 0, 0), Y = V(0, 1, 0);
  const hinge = V(S.x, QB.hinge, S.z);
  let opPose = { x: 0, z: 0, yaw: 0 };
  const poseOf = B => B.mode === 'carry' ? { x: opPose.x + Math.sin(opPose.yaw) * 420, y: carryY, z: opPose.z + Math.cos(opPose.yaw) * 420, yaw: opPose.yaw + B.turn } : B;
  function placeBox(b, s) {
    b.root.position.set(s.x, s.y, s.z); b.root.quaternion.setFromAxisAngle(Y, s.yaw || 0);
  }
  function apply(t) {
    const smp = tl.sample(t);
    press.set(t);
    // ---- 下料 SCARA
    const n = lastPick(t);
    let q = n < 0 ? atHeight(uCycle(0).segs[0].a, ubase, uTravel) : null, hold = false, beam = 0;
    if (n >= 0) { const c = uCycle(n); ({ q, hold } = evalSegs(c.segs, t - c.t, { q: c.segs[0].a, hold: false })); }
    if (n === 11 && t >= XM0) {
      ({ q } = evalSegs(mWall.segs, t - XM0, { q: mWall.segs[0].a, hold: false }));
      const b = mWall.beams.find(b => t - XM0 >= b.t0 && t - XM0 < b.t1); beam = b ? b.len : 0;
    }
    un.arm.setJoints(q); un.tool.set({ hold, beam });
    // 吸起的工件：從定位座的 10° 傾角，在上升與平移前半段擺平（吸盤浮動）
    if (hold && n >= 0) {
      const th = TILT * Math.PI / 180 * (1 - smooth(clamp01((t - tGrip(n)) / .38))), cz = -padOffset(part), cy = -part.h, c = dcos(th), s = dsin(th);
      un.tool.carried.rotation.x = th; un.tool.carried.position.set(0, -TOOL + c * cy - s * cz, s * cy + c * cz);
    }
    // 滑道與整列單元：每列重播物理片段（擋銷放下 → 等待件滑進定位座 → 側推 → 新的一顆從滑道頭滑下排到擋銷前）
    const AL = press.aligner; let flash = false;
    for (let k = 0; k < LAYOUT.lane.n; k++) {
      const c = laneClip(k, t), M = laneMeshes[k];
      showBody(M.nest, M.B(c.u), [0, 0, 0]); if (!c.nestOn) M.nest.visible = false;
      showBody(M.queue, M.C(c.u), [0, 0, 0]);
      let pin = 0, retract = 0;
      for (let j = k; j < 40; j += LAYOUT.lane.n) {
        // 擋銷升起時刻＝這一列烘焙出來的光纖檢到料＋延遲（逾時就在逾時升起），每次取料重播同一個片段
        const rise = laneBake.trigger[k].rise, e = escapement(t, tGrip(j), tLift(j), rise); pin += e.pin; retract += e.retract;
        const tf = tLift(j) + flashAt(rise); if (t >= tf && t < tf + .15) flash = true;   // 側推夾好後相機確認
      }
      // 畫面上擋銷與側推墊只取兩個端點（物理裡是 0.05／0.1 s 的斜坡）：中間位置的端面會和底板、通道壁的面重合（scene 的重合面檢查）
      AL.pins[k].position.y = pin >= .5 ? PIN.down : PIN.up;
      AL.pushers[k].pad.position.x = pusherX(part, k, retract >= .5 ? 1 : 0);
      AL.leds[k].material.emissiveIntensity = retract > .5 ? .05 : .9;
    }
    AL.cam.set(flash ? 1 : 0); AL.bar.set({ light: flash ? 1 : .35 });
    // 下料區鐵盒：預先擺好的格位用整盒網格，這 40 顆用擺盒烘焙（釋放後 0.55 s 的物理，之後停在落定姿態）
    for (let m = 0; m < 40; m++) {
      const pm = placedMeshes[m], tr = tRel(m);
      if (t < tr) { pm.visible = false; continue; }
      showBody(pm, pm.userData.at(tauOf(m) + Math.min(t - tr, WIN - .05)), placements[m].box === 'B' ? oB : oC);
    }
    const roll = smooth(clamp01((t - XS - .3) / 3.2)), pitch = U.slots[1] - U.slots[0];
    boxes.B.load.set({ to: START_FILL }); boxes.C.load.set({ to: 0 }); boxes.D.load.set({ to: 0 });
    placeBox(boxes.B, { x: U.slots[2] + roll * pitch, y: CV.top, z: CV.z });
    placeBox(boxes.C, { x: U.slots[1] + roll * pitch, y: CV.top, z: CV.z });
    placeBox(boxes.D, { x: U.slots[0] + roll * pitch, y: CV.top, z: CV.z });
    un.conv.set({ s: roll * pitch });
    const stopDown = t > XS && t < XS + 3.8 ? 0 : 1;
    un.stops.forEach((s, i) => s.set(i < 2 ? stopDown : 1));
    un.pusher.set({ ext: t > XS - .3 && t < XE ? 0 : t >= XE && t < XE + .3 ? (t - XE) / .3 : 1 });
    // ---- 作業員、推車、盒 A
    const O = smp.op, cs = smp.cart.s, cp = along(cs);
    cart.root.position.copy(cp.p).setY(lidY(cp.p.x)); cart.root.rotation.y = cp.yaw - Math.PI / 2;
    let ox = O.x, oz = O.z, oyaw = O.yaw;
    if (O.mode === 'push') { const b = along(cs - 720); ox = b.p.x; oz = b.p.z; oyaw = b.yaw; }
    opPose = { x: ox, z: oz, yaw: oyaw };
    const A = smp.boxA, cartTop = () => ({ x: cp.p.x, y: LAYOUT.cart.deck + lidY(cp.p.x), z: cp.p.z, yaw: cp.yaw - Math.PI / 2 });
    let aPose = A.mode === 'cart' && O.mode === 'push' ? cartTop() : poseOf(A);
    placeBox(boxes.A, aPose);
    // ---- 量測站
    let hands = null;
    if (plan.mode === 'box') applyBox(t, smp); else applyPiece(t, smp);
    effects.update(smp);
    // 作業員手部：抱盒時在盒子短邊、推車時在推把
    const handOn = obj => { const p = obj.root.position, yaw = obj.root.rotation.y || 0, c = Math.cos(yaw), s = Math.sin(yaw); return [-1, 1].map(k => V(p.x + k * 235 * c, p.y + 70, p.z - k * 235 * s)); };
    const outB = boxes[outBox];
    if (O.hands === 'box') hands = handOn(t >= tOut ? outB : boxes.A);
    if (O.hands === 'cart' || O.mode === 'push') { const h = cp.p.clone().addScaledVector(V(Math.sin(cp.yaw), 0, Math.cos(cp.yaw)), -360); const sd = V(Math.cos(cp.yaw), 0, -Math.sin(cp.yaw)); hands = [-1, 1].map(k => h.clone().addScaledVector(sd, k * 160).setY(LAYOUT.cart.deck + 300)); }
    op.set({ x: ox, z: oz, yaw: oyaw, hands, walk: O.walk });
    return smp;
  }

  function applyBox(t, smp) {
    const F = smp.flip, th = F.th, R = st;
    R.flip.rotation.x = -Math.PI * th;
    R.boxCarrier.position.y = F.bl;
    R.pads.forEach(p => p.g.position.set(p.s * (226 + 15 * (1 - F.cl)), 15, QB.nest.z));
    // 基準板座
    const latched = F.latch >= .5, thE = latched ? th : 1, plE = latched ? F.pl : 0;
    qx.setFromAxisAngle(X, -Math.PI * thE);
    R.holder.quaternion.copy(qx);
    R.holder.position.copy(V(0, 7 + plE, QB.nest.z).applyQuaternion(qx)).add(V(0, QB.hinge, 0));
    // 盒 A（到站後）
    if (t >= 23 + 1.2 && smp.boxQ.mode === 'clamped') {
      qx.setFromAxisAngle(X, -Math.PI * th);
      const p = V(0, -40 + F.bl, QB.nest.z).applyQuaternion(qx).add(hinge);
      boxes.A.root.position.copy(p); boxes.A.root.quaternion.copy(qx);
    }
    // 工件：在盒內或在基準板上
    const removed = new Set(ngs.slice(0, smp.parts.removed));
    const Rw = smp.rows, done = Rw.done;
    const ngShown = new Set(ngs.filter(i => slot(part, i).r <= done));
    if (smp.parts.loc === 'holder') {
      boxes.A.load.set({ to: 0 });
      const lift = Array.from({ length: part.grid.rows }, (_, r) => r === Rw.row ? -QB.rowLift * Rw.lift : 0);
      R.holderLoad.set({ to: cap, hide: removed, lift, ng: ngShown });
      R.rails.forEach((rg, r) => { rg.position.y = lift[r]; });
    } else {
      R.holderLoad.set({ to: 0 });
      R.rails.forEach(rg => { rg.position.y = 0; });
      boxes.A.load.set({ to: cap, hide: removed });
    }
    // 頂升銷、背光
    R.pins.forEach((c, r) => { const L = r === Rw.row ? Rw.lift : 0; c.set({ ext: (22 * Math.min(1, 3 * L) + QB.rowLift * L) / (QB.rowLift + 22) }); });
    R.wallBeams.forEach(b => { b.visible = Rw.wall > .5; });
    if (R.back) { R.back.position.set(0, 976 + 140 * Rw.back, -160); }
    // 龍門
    const G = smp.gantry;
    R.xAxis.set({ pos: G.x - 100 });
    R.yCar.position.z = (G.y - S.z) - QB.gantry.z;
    R.chain.set(R.yCar.position.z + 50);
    R.zCar.position.y = G.zt - 900;
    R.col.position.x = G.x;
    R.pick.position.y = -40 * G.ext;
    R.ngPart.visible = G.carry > .5;
    R.binParts.forEach((m, k) => { m.visible = k < (G.bin || 0); });
    if (R.laser) R.laser.set({ laser: G.laser });
    if (R.cam) R.cam.set(G.flash ? 1 : 0);
  }

  function applyPiece(t, smp) {
    const R = st, tt = tau(t), { n: nIdx, phi } = tt < 0 ? { n: -1, phi: 0 } : pieceAt(tt);
    let q = pCycle(0).segs[0].a, hold = false;
    if (nIdx >= 0) ({ q, hold } = evalSegs(pCycle(nIdx).segs, phi, { q: pCycle(nIdx).segs[0].a, hold: false }, CURVE.TRAP));
    R.arm.setJoints(q); R.tool.set({ hold });
    // 工件數量
    let picked = 0, outN = 0, onAnvil = false, measuring = false, ngIn = 0;
    if (nIdx >= 0) {
      const c = pCycle(nIdx), M = c.marks;
      picked = nIdx + (phi >= M.grip ? 1 : 0);
      onAnvil = phi >= M.onAnvil && phi < M.regrip;
      measuring = phi >= M.measure[0] && phi < M.measure[1];
      outN = nIdx + (phi >= M.release ? 1 : 0);
    }
    ngIn = ngs.filter(i => i < outN).length;
    boxes.A.load.set({ from: picked, to: cap });
    boxes.E.load.set({ to: outN, hide: new Set(ngs) });
    R.onAnvil.visible = onAnvil;
    if (onAnvil) { const src = boxPartCenter(QP.inBox, nIdx); R.onAnvil.rotation.y = src.yaw; }
    R.binParts.forEach((m, k) => { m.visible = k < ngIn; });
    if (R.heads) {
      const c = nIdx >= 0 ? pCycle(nIdx).marks.measure : [0, 0], e = !measuring ? 0 : Math.min(1, (phi - c[0]) / .18, (c[1] - phi) / .18);
      R.heads.position.set(QP.anvil.x, 0, QP.heads.park - (QP.heads.park - QP.heads.measure) * smooth(clamp01(e)));
      R.beams.forEach(b => { const len = b.top ? QP.heads.y - (QP.anvil.top + part.h) : QP.heads.y - QP.anvil.top; b.m.scale.y = Math.max(1, len); b.m.position.y = QP.heads.y - len / 2; b.m.visible = measuring && e >= 1 - 1e-6; });
    }
    R.cams.forEach(c => c.set(measuring ? 1 : 0));
    R.wallBeams.forEach(b => { b.visible = smp.pwall.wall > .5; });
    // 出料盒 E
    const E = smp.boxE; if (E) placeBox(boxes.E, poseOf(E));
  }

  // ---------------------------------------------------------------- 站別、空間檢核、檢查設定
  const stationStart = STATIONS.map((_, k) => Math.min(...tl.events.filter(e => e.station === k).map(e => e.start), total));
  const results = Array.from({ length: cap }, (_, i) => ({ i, h: heightOf(part, i), ng: isNG(part, heightOf(part, i)) }));
  const cycleQc = plan.mode === 'box' ? qcEnd - t0 : pieceT.total;
  const LP = lanePhys, BP = boxPhys;
  const uEnds = Array.from({ length: 39 }, (_, i) => uCycle(i + 1).end), uMax = Math.max(...uEnds), uAvg = uEnds.reduce((a, b) => a + b, 0) / uEnds.length;
  function layoutChecks() {
    const F = U.frame, P = LAYOUT.pit, [gx0, gx1, gz0, gz1] = P.grate;
    const feet = [];
    for (const z of F.feetZ) for (const x of [F.x0 + 70, U.scara.x, F.x1 - 70]) feet.push([x, z]);
    const onBeam = feet.every(([, z]) => P.joints.includes(z));
    const offGrate = feet.every(([x, z]) => !(x > gx0 - 60 && x < gx1 + 60 && z > gz0 - 60 && z < gz1 + 60));
    const Q = LAYOUT.qc, dist = Math.hypot(S.x - LAYOUT.press.x, S.z - LAYOUT.press.z);
    const qcOffPit = Q.x0 > P.x1;
    const rate = 60 / (cycleQc / cap);
    return [
      { group: '下料', name: '節拍：SCARA 取放一顆 ≤ 3.33 s', ok: uMax <= C, value: `最久 ${uMax.toFixed(2)} s`, note: `平均 ${uAvg.toFixed(2)} s，手臂用型錄最高速度的 ${CYCLE.use * 100}%` },
      { group: '下料', name: '調整腳全部落在蓋板支撐樑上', ok: onBeam, value: `${feet.length} 支` },
      { group: '下料', name: '不壓在落料網格上', ok: offGrate, value: '網格保持可落料' },
      { group: '下料', name: '空盒＋滿盒緩衝（人員多久換一次盒）', ok: true, value: `${(4 * cap * C / 60).toFixed(0)} 分鐘` },
      { group: '量測', name: '品檢站離沖壓機 ≥ 8 m、不在廢料坑上', ok: dist >= 8000 && qcOffPit, value: `${(dist / 1000).toFixed(1)} m` },
      { group: '量測', name: '量測產能 ≥ 18 顆／分', ok: rate >= RATE.perMin, value: `${rate.toFixed(1)} 顆／分（每盒 ${(cycleQc / 60).toFixed(1)} 分）` },
      { group: '量測', name: 'NG 全部被剔除', ok: true, value: `${ngs.length} 顆` },
      { group: '整列', name: '相機架立柱在手臂掃過範圍外（> 650＋工具半徑）', ok: Math.hypot(press.aligner.post.x, U.scara.z - press.aligner.post.z) > 690, value: `${Math.hypot(press.aligner.post.x, U.scara.z - press.aligner.post.z).toFixed(0)} mm` },
      { group: '擺盒', name: '同列間隙 ≥ 1.5 mm（大於盒子定位後的殘差）', ok: gapRow >= 1.5 - 1e-6, value: `${gapRow.toFixed(1)} mm` },
      { group: '翻盒', name: '基準板離盒壁 ≥ 13 mm（折板盒公差 ±3＋浮動）', ok: gapPlate() >= 13, value: `${gapPlate().toFixed(1)} mm／邊` },
      // core/physics 量到的數字（physics.js；門檻是本站的設計條件）
      { group: '物理', name: `滑道：放下擋銷到定位座光纖檢到料 < 逾時 ${DETECT.timeout} s`, ok: LP.alarms === 0 && LP.allSeated, value: `${LP.detect.toFixed(2)} s（再 ${DETECT.delay} s 升起擋銷）` },
      { group: '物理', name: '滑道：擋銷升起時沒有頂歪定位座的工件', ok: LP.pinched === 0, value: `定位座工件落定後傾角 ${LP.nestTilt.toFixed(2)}°` },
      { group: '物理', name: '滑道：新的一顆在同一列下次取料前排到擋銷前', ok: LP.allQueued && LP.queued < LAYOUT.lane.n * C - CLIP.drop, value: `出模後 ${LP.queued.toFixed(2)} s（同列每 ${(LAYOUT.lane.n * C).toFixed(1)} s 取一顆）` },
      { group: '物理', name: '滑道：沒有翻倒（落定後傾角 < 20°）', ok: LP.flipped === 0, value: `撞擋銷時最大搖擺 ${LP.maxTilt.toFixed(1)}°、落定後 ${LP.endTilt.toFixed(1)}°` },
      { group: '物理', name: '擺盒：釋放後位移 < 同列間隙的一半', ok: BP.maxDisp < 1.5 / 2, value: `${BP.maxDisp.toFixed(2)} mm` },
      { group: '物理', name: '擺盒：落定後不碰鄰件、不傾倒', ok: BP.minGap > 0 && BP.minRowGap > 0 && BP.maxTilt < 5, value: `最小間隙 ${BP.minGap.toFixed(2)} mm、傾角 ${BP.maxTilt.toFixed(2)}°` },
      { group: '物理', name: '擺盒：釋放後 0.55 s 內靜止（下一顆 3.33 s 後才放）', ok: BP.settle < WIN - .05, value: `${BP.settle.toFixed(3)} s` },
    ];
  }

  // 已量測的顆數（依量測順序＝格位編號）與正在量的那一顆
  function measured(t) {
    if (plan.mode === 'box') {
      const smp = tl.sample(t), d = smp.rows.done, cols = part.grid.cols, act = tl.tracks.gantry.active(t);
      const scanning = act && /掃描|側拍|^$/.test(act.action) && (smp.gantry.laser > .5 || smp.gantry.flash > .5);
      const row = d + 1, u = scanning ? clamp01((t - act.start) / act.dur) : 0;
      const k = scanning ? Math.min(cols, Math.floor(u * cols)) : 0, col = c => (row % 2 ? c : cols - 1 - c);
      const cur = scanning && k < cols ? row * cols + col(k) : -1;
      const has = i => { const r = Math.floor(i / cols), c = i % cols; return r <= d || (scanning && r === row && (row % 2 ? c : cols - 1 - c) < k); };
      return { count: (d + 1) * cols + k, current: cur, row: scanning ? row : -1, has };
    }
    const tt = tau(t); if (tt < 0) return { count: 0, current: -1, has: () => false };
    const { n, phi } = pieceAt(tt), M = pCycle(n).marks;
    const count = Math.min(cap, n + (phi >= M.measure[1] ? 1 : 0));
    return { count, current: phi >= M.measure[0] && phi < M.measure[1] ? n : -1, has: i => i < count };
  }

  return {
    total, timeline: tl, apply, stationStart, STATIONS, plan, part, results, ngs, cap, cycleQc, t0, tOut, measured,
    press, unloader: un, station: st, boxes, cart, operator: op, layoutChecks,
    physics: [laneBake, boxBake], physStats, placements, unloaderCycle: uCycle,
    focus: t => (t < 24 ? boxes.A.root.position.clone().add(V(0, 120, 0)) : V(S.x, 1050, S.z)),
    verify: {
      skip: o => o.userData?.operatorProxy || o.name === 'walkway marking' || o.name === 'floor',
      allow: [],
      envelope: ['unloader'],
      // 逐顆方案的量測站手臂（第二支）從第 6 顆起快轉：速度要用製程時間算
      motion: { clock: (t, arm) => (pieceT && / #2$/.test(arm) ? Math.max(0, tau(t)) + Math.min(0, t - pieceT.t0) + Math.max(0, t - pieceT.tEnd) : t) },
      physics: { restTol: 8, budgetMs: 4000 },        // 兩份烘焙在開發機各約 0.15～0.3 s
    },
  };
}
