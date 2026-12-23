// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」。
// L10 伺服器自動上機設備：A 升降取料＋滾筒 → B 緩存（置中、開把手、SN 讀碼、影像複判、NG 排料口）→ C NACHI SRA166＋地軌上機 → D 機櫃定位。
// 配置與尺寸在 layout.js，排程在 sequence.js，場景零件在 cell.js（設備）、robot.js（手臂與夾具）、rack.js（機櫃）、server.js（伺服器）。
// 情境（project.json 的 variants；網頁用 ?rack=B、?server=1U）：createProject({ scene, rack: 'B' })、createProject({ scene, server: '1U' })。
import { wrapHarness } from './finish.js';
import * as THREE from 'three';
import { block } from '@core/geom/shapes.js';
import { operator as operatorModel } from '@core/models/people.js';
import { createFloor, createFence, createControls, createEstops, createDock, createCart, createLift, createConveyorLine, createNgPort, createPalletJack, SOFT } from './cell.js';
import { createRobot, RATING, HOOK } from './robot.js';
import { createRack, createRackDock, railExtFor } from './rack.js';
import { createServer, SERVER_MAT } from './server.js';
import { createSequence, STATIONS, SERVERS, RACK_LOADED, LATER, INSERT_X, HOOK_TCP, FORCE_LIMIT, forceAt, JACK_GRIP, JACK_OUT, RACK_CHANGE_S, RACK_DOCK_S, ACC_H } from './sequence.js';
import { SERVER, CART, cartBottom, LIFT, RACK_X, RACK_TYPES, LEVELS, levelY, RAIL_EXT, GRIP, JB5, RAIL, NG, FENCE, CURTAIN_H, setFormat } from './layout.js';
import { bakeAll, BELT_V, CLAMP_N, DRAG_MU, ROPE_R } from './physics.js';
import { createRopeView } from '@core/physics/rope.js';
import { createElectrical } from './electrical.js';
import { guideWristHarness } from './electrical-motion.js';

export { STATIONS };
const pair = (a, b, f, g) => (f(a) && g(b)) || (f(b) && g(a));
const named = re => m => re.test(m.name);
const isServer = named(/^server /);
export const MU_GRIP = [.25, .3];                                // 夾持面摩擦係數（側夾 POM／PU、托板 UHMW-PE；待量測）

export async function createProject({ scene, rack = 'A', server = '2U', physics: withPhysics = true } = {}) {
  const type = RACK_TYPES[rack] ? rack : 'A', T = RACK_TYPES[type];
  const format = setFormat(server);                              // 一定要在建立任何零件之前（伺服器高度、台車層數、托板高度）
  createFloor(scene);
  const fence = createFence(scene);
  const controls = createControls(scene);
  createEstops(scene);
  const dock = createDock(scene);
  // 會整台移動的設備（手臂、伺服器、台車、機櫃、拖板車）各放進一個不動的容器群組（位置 0）：
  //   core 的干涉檢查只對「安裝移動件的設備」放行，直接掛 scene 時整個場景都算它的安裝設備，和固定件的碰撞全被放過
  const holder = name => { const g = new THREE.Group(); g.name = name; scene.add(g); return g; };
  const robotCell = holder('robot cell'), serversG = holder('servers'), cartsG = holder('carts'), racksG = holder('racks'), jackCell = holder('pallet jack cell');
  const cart1 = createCart(cartsG, 'cart 1');
  const cart2 = createCart(cartsG, 'cart 2');
  // 第二台滿車：示意伺服器（簡化外形，只看得到外殼與前面板）
  for (let k = 1; k <= CART.levels; k++) {
    block(cart2, [SERVER.L - 4, SERVER.H, SERVER.body * 2], [CART.front - CART.x + (SERVER.L + 4) / 2, cartBottom(k) + SERVER.H / 2, 0], SERVER_MAT.chassis).name = 'cart server';
    block(cart2, [4, SERVER.H, SERVER.body * 2], [CART.front - CART.x + 2, cartBottom(k) + SERVER.H / 2, 0], SERVER_MAT.bezel).name = 'cart server bezel';
  }
  const lift = createLift(scene);
  const line = createConveyorLine(scene);
  const ngPort = createNgPort(scene);
  const rackDock = createRackDock(scene, type);
  const rack1 = createRack({ type, name: 'rack', filled: RACK_LOADED, later: LATER });
  const rack2 = createRack({ type, name: 'rack 2' });
  racksG.add(rack1.root, rack2.root);
  const jack = createPalletJack(jackCell, { grip: JACK_GRIP });
  const robot = createRobot(scene, { cell: robotCell });
  const servers = SERVERS.map(S => { const s = createServer({ name: `server ${S.id}`, label: S.sn }); serversG.add(s.root); return s; });
  const op = operatorModel.create({ name: 'operator' }); scene.add(op.root);
  const electrical = createElectrical(scene, { robot, lift, line, controls, ngPort, fence, rack1, rack2, rackDock, type });

  const seq = createSequence(robot, { rack: type });
  const { tl, marks, tact } = seq;
  electrical.setTimeline(tl);

  // ---------------------------------------------------------------- 物理（core/physics 烘焙，載入時一次）
  // 剛體三項只做分析（結果進空間檢核與側欄）；懸垂線放進畫面
  const phys = withPhysics ? await bakeAll({ robot, seq, total: tl.total }) : null;
  const physics = phys?.list ?? null;
  const ropeView = phys ? createRopeView(phys.rope, { color: 0x2b6cb0, name: 'gripper dress pack' }) : null;
  if (ropeView) { wrapHarness(ropeView.mesh, phys.rope.nodes); scene.add(ropeView.root); }

  // ---------------------------------------------------------------- 套用時間 t
  const _p = new THREE.Vector3();
  const presentation = { force: 0, limit: FORCE_LIMIT, levels: [], ng: 0, lines: [], tower: 'green', mode: '' };
  let hmiKey = '';
  function apply(t) {
    const st = tl.sample(t), R = st.robot, K = st.rack, C = st.carts, O = st.operator, V = st.conv;
    robot.setBase(R.bx); robot.setJoints(R); robot.setGripper(R);
    robot.tcp.getWorldPosition(_p);
    lift.set(st.lift);
    line.set({ s: V.s, stop1: V.stop1, stop2: 1, center: V.center, opener: { lift: V.olift, angle: V.oang }, comb: st.b2.comb });
    line.reader.set(V.scan); line.cam.set({ light: .3 + .7 * V.flash }); line.bars.forEach(b => b.set(V.flash > .5 ? 1 : .15));
    dock.clamps.forEach(c => c.set(C.dock)); dock.sensors.forEach(s => s.set(C.c1x === CART.x || C.c2x === CART.x));
    cart1.position.set(C.c1x, 0, C.c1z); cart2.position.set(C.c2x, 0, C.c2z);
    // 機櫃：中軌伸出量＝排程值，和該層伺服器、拉鉤的位置取較小／跟隨
    const ext = {};
    for (let k = 1; k <= LEVELS; k++) ext[k] = K['e' + k];
    servers.forEach((s, i) => {
      const S = st['server' + (i + 1)], held = S.mode === 'robot';
      const p = held ? _p.clone() : new THREE.Vector3(S.x + (S.rk ? K.r1 : 0), S.y, S.z);
      s.root.position.copy(p); s.root.visible = !(S.rk && K.show2 >= .5);
      s.set({ handle: S.handle, latch: held ? R.pull : 0, ng: S.ng > .5 });
      const lv = SERVERS[i].level;
      if (lv && Math.abs(p.z) < 2 && Math.abs(p.y - levelY(type, lv)) < 2 && p.x > INSERT_X - 1 && !S.rk) ext[lv] = Math.min(ext[lv], railExtFor(p.x - INSERT_X));
    });
    const [rl, rlk] = R.rl.split(':');
    if (rl === 'hook') ext[+rlk] = Math.min(RAIL_EXT, Math.max(0, RACK_X + 10 - (_p.x + HOOK.x[0])));
    if (rl === 'push') ext[+rlk] = Math.min(RAIL_EXT, Math.max(0, RACK_X - (_p.x + HOOK.x[1])));
    const show = Object.fromEntries(LATER.map(k => [k, K['sh' + k]]));
    rack1.set({ ext, show }); rack1.root.position.x = RACK_X + K.r1; rack1.root.visible = K.show2 < .5;
    rack2.set({}); rack2.root.position.x = RACK_X + K.r2; rack2.root.visible = K.show2 >= .5;
    rackDock.lasers.forEach(l => l.set(K.laser));
    rackDock.clamps.forEach(c => c.set(K.clamp));
    // 拖板車：貨叉在機櫃底下，跟著機櫃走；退出貨叉時往 +X 拉離
    const jackX = RACK_X + (K.show2 >= .5 ? K.r2 : K.r1) + T.D + K.jout * JACK_OUT;
    jack.set({ x: jackX, jack: K.jack, visible: K.jackOn > .5 });
    // 人員：推拉台車時兩手搭在台車把手；拉機櫃時雙手握拖板車把手
    let hands = null;
    if (O.hold === 'c1' || O.hold === 'c2') { const cx = O.hold === 'c1' ? C.c1x : C.c2x, cz = O.hold === 'c1' ? C.c1z : C.c2z; const hx = Math.abs(O.x - cx) > Math.abs(O.z - cz) ? cx + Math.sign(O.x - cx) * 560 : O.x, hz = Math.abs(O.x - cx) > Math.abs(O.z - cz) ? O.z : cz + Math.sign(O.z - cz) * 330; hands = [[hx, 950, hz - 160], [hx, 950, hz + 160]]; }
    if (O.hold === 'r1' || O.hold === 'r2') hands = [[jackX + JACK_GRIP, jack.gripY, -170], [jackX + JACK_GRIP, jack.gripY, 170]];
    op.set({ x: O.x, z: O.z, yaw: O.yaw, walk: O.walk, moving: O.moving, bend: O.hold ? .15 : 0, hands: hands ?? [null, null] });

    // ---- 訊號、指示燈、HMI（只由時間決定）
    const held = servers.findIndex((_, i) => st['server' + (i + 1)].mode === 'robot');
    const insertNg = SERVERS[held]?.result === 'insert';
    const force = R.push && held >= 0 ? forceAt(_p.x, insertNg) : 0;
    const ngCount = SERVERS.filter((S, i) => S.ng !== undefined && st['server' + (i + 1)].mode === 'free' && Math.abs(st['server' + (i + 1)].z - NG.z) < 1).length;
    const ngStop = marks.ngStart !== undefined && t >= marks.ngStart && t < marks.ngEnd;
    const cartChange = t >= marks.cartEmpty && t < marks.cartDone;
    const tower = ngStop && t < marks.ngStart + 2 ? 'red' : ngStop || cartChange || K.clamp < .99 ? 'yellow' : 'green';
    controls.tower.set(tower);
    ngPort.tower.set(ngCount >= 2 ? 'yellow' : 'green');
    fence.lc1.set({ blocked: 0 }); fence.lc2.set({ blocked: 0 });
    // 層位：已上機／插入 NG 留空／上機中（夾具推入中、中軌已退回、還沒交給機櫃）／中軌已拉出／空
    const heldS = held >= 0 ? SERVERS[held] : null, heldP = held >= 0 ? servers[held].root.position : null;
    const levels = [], ngLevel = SERVERS.find(S => S.result === 'insert')?.level;
    for (let k = 1; k <= LEVELS; k++) {
      const inRack = RACK_LOADED.includes(k) || (LATER.includes(k) && show[k] >= 1) || SERVERS.some((S, i) => S.level === k && st['server' + (i + 1)].rk);
      const mounting = heldS?.level === k && heldP.x > INSERT_X - 1 && Math.abs(heldP.z) < 2 && Math.abs(heldP.y - levelY(type, k)) < 2;
      levels.push({ k, state: K.show2 >= .5 ? 'empty' : inRack ? 'done' : k === ngLevel && t >= marks.ngStart ? 'skip' : mounting ? 'mount' : ext[k] > 1 ? 'open' : 'empty' });
    }
    const act = tl.activity(t).filter(s => s.action).map(s => s.action);
    const lines = [`伺服器自動上機　Type ${type}・${format}`, R.mode || '待命', force ? `插入力 ${force.toFixed(0)} N（門檻 ${FORCE_LIMIT} N，示意）` : act[0] || '待命',
      `已上機 ${levels.filter(l => l.state === 'done').length}／18　NG 口 ${ngCount} 台`, ngCount >= 2 ? 'NG 口滿 2 台：請從 NG 取出門取出' : cartChange ? '換車模式：A 站停止、換台車中（手臂繼續）' : K.jackOn > .5 ? '換櫃模式：機櫃側停止、換櫃中' : K.ff ? '快轉：L13～L18（畫面壓縮）' : ''];
    const key = lines.join('|');
    if (key !== hmiKey) { controls.panel.drawText(lines); hmiKey = key; }
    Object.assign(presentation, { force, levels, ng: ngCount, lines, tower, mode: R.mode, held: heldS });
    ropeView?.apply(t);
    if(ropeView) guideWristHarness(ropeView,robot);
    electrical.set(st, t, act);
    return st;
  }
  apply(0);

  // ---------------------------------------------------------------- 持件搬運的加速度（所有持件、側夾夾緊的直線段）
  // TCP 位置（排程的 tx／ty／tz，沿實際路徑）取二次差分；回傳橫向（Z）最大 |a|、往 −X 的最大加速度（伺服器有離開推墊的趨勢）、垂直往下最大加速度
  let gripCache = null;
  function gripLoads() {
    if (gripCache) return gripCache;
    const h = ACC_H, rows = [];
    for (const s of seq.rt.steps) {
      if (!s.lin || s.dur < 3 * h) continue;
      const mid = seq.rt.sample(s.start + s.dur / 2);
      if (!mid.hold || mid.clamp > .5) continue;
      let az = 0, axNeg = 0, ayDown = 0;
      for (let t = s.start + h; t < s.start + s.dur - h; t += h) {
        const a = seq.rt.sample(t - h), b = seq.rt.sample(t), c = seq.rt.sample(t + h);
        const acc = k => (a[k] - 2 * b[k] + c[k]) / (h * h) / 1000;
        az = Math.max(az, Math.abs(acc('tz'))); axNeg = Math.max(axNeg, -acc('tx')); ayDown = Math.max(ayDown, -acc('ty'));
      }
      rows.push({ action: s.action, start: s.start, az, axNeg, ayDown });
    }
    const worst = k => rows.reduce((m, r) => r[k] > m[k] ? r : m, rows[0]);
    const z = worst('az'), x = worst('axNeg'), y = worst('ayDown');
    const m = SERVER.kg, g = 9.81;
    const latMargin = CLAMP_N / (m * z.az);
    // 前後：側夾兩側夾持力與托板承重的摩擦（垂直往下加速時托板正向力變小，取最壞）
    const fric = mu => mu * (2 * CLAMP_N + m * (g - y.ayDown));
    const lonMargin = MU_GRIP.map(mu => fric(mu) / (m * x.axNeg));
    gripCache = { rows, z, x, y, latMargin, lonMargin };
    return gripCache;
  }

  // ---------------------------------------------------------------- 手腕負載（平面估算，同提案：J5 力臂取水平距離、J6 取到法蘭軸的垂直距離，保守值）
  function wristLoads() {
    const g = 9.81, d = GRIP.wedge * Math.PI / 180, F = GRIP.flange, J5 = [F[0] - 225 * Math.cos(d), F[1] - 225 * Math.sin(d)];
    const loads = [[GRIP.kg, GRIP.com], [SERVER.kg, [SERVER.L / 2, 0]]];
    // J5 取合成質心到 J5 的空間距離（任何姿態的保守值，和 core/tools/eng.mjs payload 同一個算法）
    const M = loads.reduce((a, [m]) => a + m, 0), C = [0, 1].map(i => loads.reduce((a, [m, c]) => a + m * c[i], 0) / M);
    const m5 = M * g * Math.hypot(C[0] - J5[0], C[1] - J5[1]) / 1000 * 1.3;
    const m6 = loads.reduce((a, [m, c]) => a + m * g * Math.abs((c[0] - F[0]) * Math.sin(d) - (c[1] - F[1]) * Math.cos(d)) / 1000, 0) * 1.3;
    return { m5, m6, p5: m5 / RATING.moment.j5 * 100, p6: m6 / RATING.moment.j6 * 100 };
  }

  // ---------------------------------------------------------------- 空間檢核
  function layoutChecks() {
    const rows = [], save = { ...robot.q }, bx0 = robot.root.position.x;
    const reach = (name, x, y, z, bx) => {
      robot.setBase(bx); const r = robot.solve(robot.pose(x, y, z), seq.rt.base);
      const ok = r.err.position <= 1 && r.err.angle <= .1;
      robot.setJoints(r); robot.setGripper({ slide: 1, beam: 1, clamp: 0 });
      const box = new THREE.Box3().setFromObject(robot.root);
      rows.push({ group: '手臂可達', name, ok, value: ok ? `誤差 ${r.err.position.toFixed(2)} mm、底座 ${bx}` : `差 ${r.err.position.toFixed(1)} mm` });
      return { r, box };
    };
    const bxFor = x => Math.min(RAIL.max, Math.max(RAIL.min, x - 2100));
    reach('B2 取件', seq.B2P.x, seq.B2P.y, seq.B2P.z, seq.B2P.bx);
    for (const k of [0, 1]) reach(`NG 口${k ? '上' : '下'}層`, NG.front, NG.bottoms[k] + SERVER.H / 2, NG.z, 3000);
    let top = 0, hose = 0, zmin = 0, zmax = 0;
    for (const k of [1, 9, LEVELS]) {
      const y = levelY(type, k);
      for (const x of [INSERT_X, 5000, RACK_X]) {
        const { box } = reach(`L${k} 插入（前面板 x ${x}）`, x, y, 0, bxFor(x));
        hose = Math.max(hose, robot.G.getWorldPosition(new THREE.Vector3()).y + JB5.at[1] + JB5.size[1] / 2 + ROPE_R);   // 懸垂線在 JB5 頂面的接頭（線往下垂，最高點就在這裡）
        top = Math.max(top, box.max.y); zmin = Math.min(zmin, box.min.z); zmax = Math.max(zmax, box.max.z);
      }
      if (k > 1) reach(`L${k} 拉中軌（拉鉤位）`, HOOK_TCP, y, 0, bxFor(HOOK_TCP));
    }
    const worst = Math.max(...seq.poses.map(p => p.err.position)), worstA = Math.max(...seq.poses.map(p => p.err.angle));
    rows.push({ group: '手臂可達', name: `排程內 ${seq.poses.length} 段直線（逐點 IK）`, ok: worst <= 1 && worstA <= .1, value: `最大誤差 ${worst.toFixed(2)} mm／${worstA.toFixed(3)}°` });
    robot.setBase(bx0); robot.setJoints(save);
    rows.push({ group: '高度', name: '手臂與夾具最高點 ≤ 2600 mm（L1／L9／L18 插入）', ok: Math.max(top, hose) <= 2600, value: `${Math.round(top)} mm、懸垂線接頭頂 ${Math.round(hose)} mm（廠房淨高 2700）` });
    // 所有設備的最高點（實際網格外框）：固定設備＋升降台升到最高層，加上手臂與夾具（上一列的插入姿態）；不含對方的機櫃、台車、拖板車與人員
    const ET = equipmentTop(), armTop = Math.max(top, hose);
    const allTop = Math.max(ET.y, armTop), allName = ET.y >= armTop ? ET.name : hose > top ? '夾具懸垂線接頭' : '手臂與夾具';
    rows.push({ group: '高度', name: '所有設備（不含對方的機櫃、台車與人員）最高點 ≤ 2600 mm（廠房淨高 2700）', ok: allTop <= 2600,
      value: `${Math.round(allTop)} mm（${allName}）；固定設備最高 ${Math.round(ET.y)} mm（${ET.name}）、升降塔含馬達 ${Math.round(ET.tower)} mm` });
    // 地軌馬達：底座走完行程（2400～3700）時和塔架封板、內隔柵、滾筒線、手臂底座與 J1 旋轉件的最小間隙
    const RM = railMotorClearance();
    rows.push({ group: '空間', name: '地軌馬達與減速機：底座 2400～3700 全行程離塔架封板、內隔柵、滾筒線、手臂底座與 J1 旋轉件 ≥ 20 mm', ok: RM.gap >= 20,
      value: `最小 ${RM.gap.toFixed(0)} mm（${RM.with}，底座 ${RM.bx}）` });
    // 機構間隙（實際網格逐點量，不靠安裝關係放行）：關把手撥爪、輸送線擋塊、B1 置中桿、夾具滑座
    const CC = closerClearance();
    rows.push({ group: '空間', name: '關把手撥桿與撥銷全行程（0～100°）離推板、感測器 ≥ 5 mm', ok: CC.gap >= 5, value: `最小 ${CC.gap.toFixed(1)} mm（${CC.with}，撥爪 ${CC.at}°）` });
    const SC = stopperClearance();
    rows.push({ group: '空間', name: '輸送線擋塊（擋板與缸體）全行程離滾筒 ≥ 5 mm', ok: SC.gap >= 5, value: `最小 ${SC.gap.toFixed(1)} mm（${SC.with}，${SC.at}）` });
    const BC = centeringClearance();
    rows.push({ group: '空間', name: 'B1 置中桿與置中墊全行程離條形光 ≥ 20 mm', ok: BC.gap >= 20, value: `最小 ${BC.gap.toFixed(1)} mm（${BC.with}）` });
    const SL = slideClearance();
    rows.push({ group: '空間', name: '夾具滑座走到兩端時滑塊離無桿缸缸座與端蓋 ≥ 3 mm', ok: SL.gap >= 3, value: `最小 ${SL.gap.toFixed(1)} mm（${SL.with}，${SL.at}）` });
    rows.push({ group: '圍籬', name: '插入時手臂橫向包絡在圍籬內（±1500）', ok: zmin > -FENCE_HALF && zmax < FENCE_HALF, value: `z ${Math.round(zmin)}～${Math.round(zmax)} mm` });
    // 負載：夾具重量（逐項估算）、手腕靜態力矩 × 動態係數 1.3；關節扭矩待原廠確認（core 沒有 SRA166 的連桿質量與慣量）
    const W = wristLoads();
    rows.push({ group: '負載', name: `夾具重量 ≤ 管制上限 ${GRIP.kgLimit} kg（逐項估算）`, ok: GRIP.kg <= GRIP.kgLimit, value: `${GRIP.kg} kg、質心 G (${GRIP.com[0]}, ${GRIP.com[1]}) mm＝法蘭前 ${GRIP.com[0] - GRIP.flange[0]}、下 ${GRIP.flange[1] - GRIP.com[1]} mm` });
    rows.push({ group: '負載', name: `夾具 ${GRIP.kg} kg＋伺服器 ${SERVER.kg} kg ≤ ${RATING.payload} kg`, ok: GRIP.kg + SERVER.kg <= RATING.payload, value: `${+(GRIP.kg + SERVER.kg).toFixed(2)} kg` });
    rows.push({ group: '負載', name: `J5 力矩 × 1.3 ≤ ${RATING.moment.j5} N·m`, ok: W.m5 <= RATING.moment.j5, value: `${W.m5.toFixed(0)} N·m（${W.p5.toFixed(0)}%，關節扭矩待原廠確認）` });
    rows.push({ group: '負載', name: `J6 力矩 × 1.3 ≤ ${RATING.moment.j6} N·m（保守）`, ok: W.m6 <= RATING.moment.j6, value: `${W.m6.toFixed(0)} N·m（${W.p6.toFixed(0)}%，關節扭矩待原廠確認）` });
    // 夾持力餘裕：所有持件、側夾夾緊的直線段
    const GL = gripLoads();
    rows.push({ group: '夾持', name: `橫向夾持力餘裕：${CLAMP_N} N ÷（${SERVER.kg} kg × 持件最大橫向加速度）≥ 2`, ok: GL.latMargin >= 2,
      value: `${GL.latMargin.toFixed(2)} 倍（${GL.z.az.toFixed(2)} m/s²，${GL.z.action}；共 ${GL.rows.length} 段持件直線）` });
    rows.push({ group: '夾持', name: `前後摩擦餘裕：μ ${MU_GRIP.join('～')}（待量測）×（側夾 2 × ${CLAMP_N} N＋托板承重）÷（${SERVER.kg} kg × 往 −X 最大加速度）≥ 2；拉扣撥爪不當搬運受力件`, ok: Math.min(...GL.lonMargin) >= 2,
      value: `${GL.lonMargin.map(v => v.toFixed(1)).join('～')} 倍（${GL.x.axNeg.toFixed(2)} m/s²，${GL.x.action}）` });
    // 空間
    rows.push({ group: '空間', name: '設備邊界 3.0 × 7.5 m', ok: FENCE.pts.every(([x, z]) => x >= 0 && x <= 7500 && Math.abs(z) <= 1500), value: '圍籬在邊界內' });
    if (phys) {
      const { flow: f, grip: g, push: p, rope: r } = phys.results;
      rows.push({ group: '物理', name: `物料流：止擋回彈、相鄰件間距（滾筒 ${BELT_V} mm/s，3 台同時在線）`, ok: f.bounceB1 < 20 && f.minGap > 50, value: `B1 回彈 ${f.bounceB1} mm、B2 回彈 ${f.bounceB2} mm；最小間距 ${f.minGap} mm；B1→B2 ${f.b1ToB2} s` });
      rows.push({ group: '物理', name: '夾持定位間隙（正向卡住的剛性模型，< 0.1 mm）：只證明治具面把伺服器定住，不能證明摩擦夾得住（夾得住看「夾持力餘裕」）', ok: g.max < .1, value: `最大 ${g.max} mm、結束 ${g.final} mm（${g.window[0]}～${g.window[1]} s）` });
      rows.push({ group: '物理', name: `推墊防竄：放開後伺服器不離開推墊（滑軌等效拖曳 ${DRAG_MU}，待量測）`, ok: p.maxGap < 1, value: `最大分離 ${p.maxGap} mm（${p.at} s）；推墊最大減速 ${p.padDecel} m/s²` });
      rows.push({ group: '物理', name: '懸垂線（閥島→夾具）：伸長 < 3%、不進機櫃前緣', ok: r.stretch < 3 && r.rackClear > 0, value: `線長 ${r.length} mm、伸長 ${r.stretch}%、下垂 ${r.sag} mm、離機櫃前緣 ${r.rackClear} mm` });
    }
    // 夾具收回：滑座收回 400 後，側夾臂、撥爪、滑台、托板、拉鉤等滑座上的零件都要在前面板（夾具 X 0）之後 ≥ 10 mm
    const RB = retractedFront();
    rows.push({ group: '空間', name: '滑座收回後所有零件在前面板之後 ≥ 10 mm（側夾臂、撥爪與滑台、托板、拉鉤）', ok: RB.x <= -10, value: `最前端 X ${RB.x.toFixed(1)} mm（${RB.name}）` });
    // 換台車：空車拉出時不碰承接台、升降台與承接台上的伺服器
    const CG = cartClearance();
    rows.push({ group: '空間', name: '換台車：空車拉出時離承接台、升降台與台上的伺服器 > 0', ok: CG.gap > 0, value: `最小間隙 ${CG.gap.toFixed(0)} mm（${CG.with}，${CG.t.toFixed(1)} s）` });
    // 安全：光柵上緣高過台車與機櫃最高層的危險點（ISO 13855：不能從光柵上方伸入）
    const danger = Math.max(cartBottom(CART.levels) + SERVER.H, levelY(type, LEVELS) + SERVER.H / 2);
    rows.push({ group: '安全', name: `光柵上緣 ${CURTAIN_H} mm 高過台車與機櫃最高層的危險點`, ok: CURTAIN_H > danger, value: `危險點最高 ${Math.round(danger)} mm；網目 ${FENCE.mesh} mm` });
    // 節拍：排程計算值（只檢查 C 站仍是瓶頸，數字照實報）
    rows.push({ group: '節拍', name: 'C 站每台（正常品，中層 L10，排程計算值）是瓶頸：A、B 站每台都比 C 站短', ok: tact.a < tact.c && tact.b < tact.c,
      value: `C ${tact.c} s、A ${tact.a} s（升降 900 mm 時 ${tact.aRef} s）、B ${tact.b} s；整櫃 18 台約 ${tact.rack} min（含換櫃 ${RACK_CHANGE_S} s、機櫃夾緊與層位識別 ${RACK_DOCK_S} s，示意）` });
    const SW = tact.swap;
    rows.push({ group: '節拍', name: `換台車期間手臂不停：緩存（手上、B2、B1 各 1 台＋承接台上的最後一台）撐過換台車 ${SW.swapS} s（示意）＋新台車第一台走到 B2`, ok: SW.margin >= 0,
      value: `餘裕 ${SW.margin} s（緩存可用 ${SW.buffer} s；需要 ${SW.swapS}＋${SW.firstToB2} s）` });
    return rows;
  }
  // 滑座收回時（slide 0、支撐梁收回、側夾張開、撥爪外退）滑座上所有網格在夾具座標的最大 X
  function retractedFront() {
    robot.setGripper({ slide: 0, beam: 0, clamp: 1, claw: 0, pull: 0, hook: 0, closer: 100 });
    robot.G.updateMatrixWorld(true);
    const inv = robot.G.matrixWorld.clone().invert(), box = new THREE.Box3();
    let x = -Infinity, name = '';
    robot.slide.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.boundingBox || o.geometry.computeBoundingBox();
      box.copy(o.geometry.boundingBox).applyMatrix4(inv.clone().multiply(o.matrixWorld));
      if (box.max.x > x) { x = box.max.x; name = o.name; }
    });
    return { x, name };
  }
  // 換台車期間（台車空 → 新台車夾緊），空台車外形和承接台（升降台）、伺服器的最小 X 間隙
  function cartClearance() {
    const cb = new THREE.Box3(), ob = new THREE.Box3();
    let gap = Infinity, withName = '', at = 0;
    for (let t = marks.cartEmpty; t <= marks.cartDone; t += .1) {
      apply(t); scene.updateMatrixWorld(true);
      cb.setFromObject(cart1);
      const others = [['升降台', lift.car], ...servers.map(s => [s.root.name, s.root])];
      for (const [n, o] of others) {
        if (!o.visible) continue;
        ob.setFromObject(o);
        if (ob.max.z < cb.min.z || ob.min.z > cb.max.z || ob.max.y < cb.min.y || ob.min.y > cb.max.y) continue;   // 高度或 Z 不重疊就不會碰
        const g = ob.min.x - cb.max.x;
        if (g < gap) { gap = g; withName = n; at = t; }
      }
    }
    return { gap, with: withName, t: at };
  }
  // ---- 網格外框工具（世界座標，用幾何外框套 matrixWorld，不含子物件）
  // InstancedMesh（螺栓等）用含所有實例的外框，不然只會得到原點附近單一實例的外框
  const localBox = o => { if (o.isInstancedMesh) { o.boundingBox || o.computeBoundingBox(); return o.boundingBox; } o.geometry.boundingBox || o.geometry.computeBoundingBox(); return o.geometry.boundingBox; };
  const meshBox = (o, b) => b.copy(localBox(o)).applyMatrix4(o.matrixWorld);
  const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  // 兩外框的距離：分開時取各軸間隙的合成，重疊時取最小穿插深度（負值）
  const boxGap = (a, c) => {
    const d = ['x', 'y', 'z'].map(k => Math.max(c.min[k] - a.max[k], a.min[k] - c.max[k])), out = d.filter(v => v > 0);
    return out.length ? Math.hypot(...out) : Math.max(...d);
  };
  const MOVERS = ['robot cell', 'servers', 'carts', 'racks', 'pallet jack cell', 'operator'];
  // 所有設備最高點：固定設備（升降台升到最高層）；對方的機櫃、台車、拖板車與人員不算，手臂另外由插入姿態算
  function equipmentTop() {
    const b = new THREE.Box3(), save = tl.sample(0).lift;
    lift.set({ top: cartBottom(CART.levels), tip: LIFT.plateHome });
    scene.updateMatrixWorld(true);
    let y = 0, name = '', tower = 0;
    for (const c of scene.children) {
      if (MOVERS.includes(c.name) || c.name === 'gripper dress pack') continue;
      c.traverse(o => {
        if (!o.isMesh || !shown(o)) return;
        meshBox(o, b);
        if (b.max.y > y) { y = b.max.y; name = o.name || o.parent?.name || c.name; }
        if (c === lift.root) tower = Math.max(tower, b.max.y);
      });
    }
    lift.set(save);
    return { y, name, tower };
  }
  // 地軌馬達（含減速機座）在底座 2400～3700 全行程的最小間隙：對所有固定設備（外框）、手臂底座（root 直屬網格）、
  //   J1 旋轉件（J1 轉座上的每個網格各自繞 J1 軸掃出的圓柱：半徑取外框角點最大值、高度取外框）
  function railMotorClearance() {
    const bx0 = robot.root.position.x, motor = [], fixed = [], base = [], b = new THREE.Box3(), c = new THREE.Box3();
    robot.root.traverse(o => { if (o.isMesh && /^rail axis motor/.test(o.name)) motor.push(o); });
    for (const ch of scene.children) if (!MOVERS.includes(ch.name) && ch.name !== 'floor area' && ch.name !== 'gripper dress pack') ch.traverse(o => { if (o.isMesh && shown(o)) fixed.push(o); });
    const baseWalk = o => { if (o === robot.arm.j.j1 || o.name === 'rail carriage') return; if (o.isMesh) base.push(o); o.children.forEach(baseWalk); };
    robot.root.children.forEach(baseWalk);
    // J1 轉座上的零件（不含 J2 以後的連桿）：外框轉到手臂局部座標（J1 繞 Y 轉，半徑與高度不變）
    const j1 = robot.arm.j.j1, j2 = robot.arm.j.j2, sweeps = [];
    robot.root.updateMatrixWorld(true);
    const toRoot = robot.root.matrixWorld.clone().invert();
    const walk = o => {
      if (o === j2) return;
      if (o.isMesh) {
        b.copy(localBox(o)).applyMatrix4(toRoot.clone().multiply(o.matrixWorld));
        let r = 0; for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) r = Math.max(r, Math.hypot(x, z));
        sweeps.push({ r, y0: b.min.y, y1: b.max.y });
      }
      o.children.forEach(walk);
    };
    walk(j1);
    let gap = Infinity, withName = '', at = 0;
    const take = (g, n, bx) => { if (g < gap) { gap = g; withName = n; at = bx; } };
    for (let bx = RAIL.min; bx <= RAIL.max + 1e-6; bx += 25) {
      robot.setBase(bx); scene.updateMatrixWorld(true);
      for (const m of motor) {
        meshBox(m, b);
        for (const o of fixed) take(boxGap(b, meshBox(o, c)), `${o.parent?.name || ''} ${o.name}`.trim(), bx);
        if (bx === RAIL.min) {
          for (const o of base) take(boxGap(b, meshBox(o, c)), '手臂底座', bx);
          // 對 J1 掃掠圓柱：馬達外框（手臂局部）到 J1 軸的最近水平距離、和掃掠高度範圍的垂直間隙
          const l = b.clone().applyMatrix4(robot.root.matrixWorld.clone().invert());
          const rx = Math.max(l.min.x, 0, -l.max.x), rz = Math.max(l.min.z, 0, -l.max.z), rm = Math.hypot(rx, rz);
          for (const s of sweeps) {
            const dr = rm - s.r, dy = Math.max(s.y0 - l.max.y, l.min.y - s.y1);
            take(dr > 0 || dy > 0 ? Math.hypot(Math.max(dr, 0), Math.max(dy, 0)) : Math.max(dr, dy), `J1 旋轉件（半徑 ${Math.round(s.r)}、局部 Y ${Math.round(s.y0)}～${Math.round(s.y1)}）`, bx);
          }
        }
      }
    }
    robot.setBase(bx0); scene.updateMatrixWorld(true);
    return { gap, with: withName, bx: at };
  }
  // ---- 網格間的實際距離：在 a 的外框表面逐點取樣（間距 ≤ 2 mm），每點到 b 外框（b 的局部座標）的有號距離取最小；負值＝穿插深度。
  //   兩者都是盒子時誤差在取樣間距內；圓柱（滾筒）用外接盒，偏保守
  const _p0 = new THREE.Vector3(), _m = new THREE.Matrix4();
  function surfacePoints(a) {
    const bb = localBox(a), pts = [], s = new THREE.Vector3(), mn = bb.min, mx = bb.max;
    bb.getSize(s);
    const n = k => Math.max(1, Math.ceil(s[k] / 2));
    const nx = n('x'), ny = n('y'), nz = n('z');
    const L = (i, m, k) => mn[k] + s[k] * i / m;
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (const z of [mn.z, mx.z]) pts.push(new THREE.Vector3(L(i, nx, 'x'), L(j, ny, 'y'), z));
    for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) for (const y of [mn.y, mx.y]) pts.push(new THREE.Vector3(L(i, nx, 'x'), y, L(k, nz, 'z')));
    for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) for (const x of [mn.x, mx.x]) pts.push(new THREE.Vector3(x, L(j, ny, 'y'), L(k, nz, 'z')));
    return pts;
  }
  const ptsCache = new Map();
  function meshDist(a, b) {
    if (!ptsCache.has(a)) ptsCache.set(a, surfacePoints(a));
    const bb = localBox(b), c = bb.getCenter(new THREE.Vector3()), h = bb.getSize(new THREE.Vector3()).multiplyScalar(.5);
    _m.copy(b.matrixWorld).invert().multiply(a.matrixWorld);
    let d = Infinity;
    for (const p of ptsCache.get(a)) {
      _p0.copy(p).applyMatrix4(_m).sub(c);
      const qx = Math.abs(_p0.x) - h.x, qy = Math.abs(_p0.y) - h.y, qz = Math.abs(_p0.z) - h.z;
      const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)), ins = Math.min(Math.max(qx, qy, qz), 0);
      d = Math.min(d, out + ins);
    }
    return d;
  }
  // 最近的一對（先用世界外框篩掉 margin 以外的）
  function nearest(movers, targets, margin = 60) {
    const A = new THREE.Box3(), B = new THREE.Box3();
    let gap = Infinity, withName = '';
    for (const a of movers) {
      meshBox(a, A).expandByScalar(margin);
      for (const b of targets) {
        if (!A.intersectsBox(meshBox(b, B))) continue;
        const d = meshDist(a, b);
        if (d < gap) { gap = d; withName = `${a.name} ↔ ${b.name || b.parent?.name}`; }
      }
    }
    return { gap, with: withName };
  }
  const meshesOf = (root, skip = () => false) => { const out = []; const walk = o => { if (skip(o)) return; if (o.isMesh) out.push(o); o.children.forEach(walk); }; walk(root); return out; };
  // 關把手撥爪：撥桿、撥銷在 0～100° 逐 2° 量，對夾具上所有固定零件（推板、推墊、感測器…；不含撥爪自己的軸、擺動缸、支架與滑座）
  function closerClearance() {
    const arms = robot.closers.map(c => c.g);
    const movers = arms.flatMap(g => meshesOf(g)).filter(m => /^closer (arm bar|pin pu)$/.test(m.name));
    const targets = meshesOf(robot.G, o => o === robot.slide || arms.includes(o)).filter(m => !/^closer (actuator|bracket)$/.test(m.name));
    let gap = Infinity, withName = '', at = 0;
    for (let a = 0; a <= 100; a += 2) {
      robot.setGripper({ closer: a }); robot.root.updateMatrixWorld(true);
      const r = nearest(movers, targets);
      if (r.gap < gap) { gap = r.gap; withName = r.with; at = a; }
    }
    robot.setGripper({}); robot.root.updateMatrixWorld(true);
    return { gap, with: withName, at };
  }
  // 擋塊：擋板與缸體在降下、半程、升起三個位置，對全部滾筒
  function stopperClearance() {
    let gap = Infinity, withName = '', at = '';
    // 滾筒繞自身軸轉動不改變形狀，但轉過的外框（OBB）角落會伸進間隙：量測時先把轉角歸零，量完還原
    const rot = line.conv.rollers.map(r => r.rotation.clone());
    line.conv.set({ s: 0 });
    for (const [i, st] of line.stops.entries()) for (const up of [0, .5, 1]) {
      st.set(up); line.root.updateMatrixWorld(true);
      const r = nearest(meshesOf(st.root), line.conv.rollers);
      if (r.gap < gap) { gap = r.gap; withName = r.with; at = `${i ? 'B2' : 'B1'} 擋塊${up === 1 ? '升起' : up === 0 ? '降下' : '半程'}`; }
    }
    line.stops.forEach(s => s.set(1));
    line.conv.rollers.forEach((r, i) => r.rotation.copy(rot[i])); line.root.updateMatrixWorld(true);
    return { gap, with: withName, at };
  }
  // B1 置中桿與置中墊（退回與推到位）對條形光（外殼與發光面）
  function centeringClearance() {
    const movers = meshesOf(line.root).filter(m => /^b1 centering (rod|pu)$/.test(m.name));
    const targets = line.bars.flatMap(b => meshesOf(b.root));
    let gap = Infinity, withName = '';
    for (const center of [0, 1]) {
      line.set({ center }); line.root.updateMatrixWorld(true);
      const r = nearest(movers, targets, 200);
      if (r.gap < gap) ({ gap, with: withName } = r);
    }
    line.set({}); line.root.updateMatrixWorld(true);
    return { gap, with: withName };
  }
  // 夾具滑座：伸出到底（slide 1）與收回到底（slide 0）時，滑塊與無桿缸滑塊對缸座、端蓋
  function slideClearance() {
    const movers = meshesOf(robot.slide).filter(m => /^slide (carriage|cylinder carriage)$/.test(m.name));
    const targets = meshesOf(robot.G, o => o === robot.slide).filter(m => /^slide cylinder (bracket|end cap)$/.test(m.name));
    let gap = Infinity, withName = '', at = '';
    for (const slide of [1, 0]) {
      robot.setGripper({ slide }); robot.root.updateMatrixWorld(true);
      const r = nearest(movers.filter(m => m.name === 'slide carriage'), targets);
      if (r.gap < gap) { gap = r.gap; withName = r.with; at = slide ? '伸出到底' : '收回到底'; }
    }
    robot.setGripper({}); robot.root.updateMatrixWorld(true);
    return { gap, with: withName, at };
  }
  const FENCE_HALF = 1500;

  const pads = named(/^(push pad pom|tray pad uhmw|support beam tip pu|clamp pad (pom|pu)|latch claw pu|closer pin pu|rail hook finger pu)$/);
  return {
    total: tl.total, timeline: tl, apply, layoutChecks, gripLoads, wristLoads, stationStart: tl.stationStart, cycleTime: seq.cycle, tact,
    robot, servers, seq, rack: type, rackType: T, format, presentation, physics, physicsResults: phys?.results ?? null, cell: { lift, line, dock, ngPort, controls, fence, cart1, cart2, rack1, rack2, jack },
    soft: SOFT, electrical, visionCamera: line.cam,
    // 追焦對象：手臂夾著的伺服器；沒有時取 B2 上的那台
    focusTarget: () => { const h = presentation.held; return servers[h ? h.id - 1 : 0].root; },
    verify: {
      cables: { obstacles: electrical.obstacles, interval: .2 },
      allow: [
        { why: '夾具的軟墊（推墊、托板、支撐梁尖端、側夾、撥爪、撥銷、拉鉤指）接觸伺服器或中軌勾片', test: (a, b) => pair(a, b, pads, m => isServer(m) || /^rack mid rail tab$/.test(m.name)) },
        { why: '伺服器放在台車角鋼、承接台滾輪、輸送滾筒、B2 支撐條、NG 口支撐條上；被拉板軟爪、置中墊、撥指、止擋接觸', test: (a, b) => pair(a, b, isServer, named(/^(cart shelf angle|lift roller|pull claw pu|b1 centering pu|b1 opener finger|b2 comb pad|ng support strip|stop blade)$/)) || (pair(a, b, isServer, m => m.parent?.parent?.userData?.coreModel === 'conveyor' || m.parent?.userData?.coreModel === 'conveyor')) },
        { why: '伺服器內軌在機櫃中軌內滑動、已上機的伺服器坐在滑軌上', test: (a, b) => pair(a, b, isServer, named(/^rack (mid rail|outer rail)$/)) },
        { why: '地軌滑座坐在導軌上（手臂底座與滑座一起走）', test: (a, b) => pair(a, b, named(/^rail carriage (block|plate)$/), named(/^rail (guide|bed)$/)) },
      ],
      physics: physics ? { restTol: 8, budgetMs: 10000, stretchTol: .03 } : undefined,
      // 手臂扭矩：core 沒有 SRA166 的連桿質量與慣量，只用 layoutChecks 的手腕靜態力矩＋動態係數 1.3，關節扭矩待原廠確認
      envelope: ['robot cell'],
      skip: o => !!o.userData?.operatorProxy,
      dt: .1,
    },
  };
}
