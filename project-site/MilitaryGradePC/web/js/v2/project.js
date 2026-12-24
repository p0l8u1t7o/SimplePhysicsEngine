// 修訂方案 v2（2026-12-16 規劃書）的專案介面：雙料車＋取放軸＋取像門＋伺服轉台＋VS-068 固定座。
// 由 ../project.js 在 params.layout === 'v2' 時呼叫；介面與 v1 相同（total、apply(t)、layoutChecks、verify）。
// apply(t) 只依 t 決定場景（沒有到位閘門，手臂在快取的關節解之間做關節空間插值）。
import * as THREE from 'three';
import { createNotebook, NB, selectSku, SKUS } from '../notebook.js';
import { createCellV2, createTray, createStandIn, L2, slotY, nestTrayY } from './cell.js';
import { createRobotV2, TOOL_PAYLOAD } from './robot.js';
import { createSequenceV2, SLOTS, READY_POSE } from './sequence.js';

const SKU = 'V110-STND';
const FOOT = 3.25;   // notebook root 在腳墊底面上 3.25 mm

export function createProjectV2({ scene, headless = false } = {}) {
  selectSku(SKU);
  // 先排程（手臂位姿規劃不需要場景），再建設備（HMI 顯示模擬節拍）
  const robot = createRobotV2({ position: new THREE.Vector3(L2.nestX, 0, L2.robotZ) });
  const seq = createSequenceV2({ robot, doors: SKUS[SKU] });
  const { tl } = seq;
  const cell = createCellV2(scene, { takt: seq.total });
  scene.add(robot.root);

  // ---------------------------------------------------------------- 托盤與產品
  // A＝N−1、B＝N、C＝N+1 用完整產品模型（護蓋 D1～D5 已由人員開到 100°、HDD 與電池門關閉），其他格用簡化模型
  const traysGroup = new THREE.Group(); traysGroup.name = 'trays'; scene.add(traysGroup);
  const live = {};
  for (const key of ['A', 'B', 'C']) {
    const t = createTray('tray ' + key); const nb = createNotebook();
    nb.root.position.y = FOOT; t.notebookMount.add(nb.root);
    for (const d of nb.doors) d.set(d.def.sealed || d.def.id === 'HDD' ? 0 : 1, 0);
    traysGroup.add(t.group); live[key] = { ...t, nb };
  }
  const standIn = (parent, x, y, z, name) => {
    const t = createTray(name, { lite: true }); t.group.position.set(x, y, z); t.notebookMount.add(createStandIn()); parent.add(t.group); return t;
  };
  const busy = new Set(Object.values(SLOTS));
  for (let i = 0; i < L2.cart.slots; i++) if (!busy.has(i)) standIn(traysGroup, L2.cartX[0], slotY(i), L2.cart.z, `cart A tray ${i + 1}`);
  for (let i = 0; i < L2.cart.slots; i++) standIn(traysGroup, L2.cartX[1], slotY(i), L2.cart.z, `cart B tray ${i + 1}`);

  // ---------------------------------------------------------------- 狀態 → 場景
  const H = L2.handler, nestY = nestTrayY;
  function placeTray(tray, where, h, theta) {
    const g = tray.group; g.rotation.set(0, 0, 0);
    if (where === 'up') g.position.set(h.x, h.y + H.forkDY, h.fu);
    else if (where === 'lo') g.position.set(h.x, h.y, h.fl);
    else if (where === 'nest') { g.position.set(L2.nestX, nestY, L2.backZ); g.rotation.y = theta; }
    else { const k = +where.split(':')[1]; g.position.set(L2.cartX[0], slotY(k), L2.cart.z); }
  }
  let S = null;
  function apply(t) {
    const st = tl.sample(t); S = st;
    const h = st.handler, theta = st.table.theta % (2 * Math.PI);
    cell.handler.set(h); cell.gate.set(st.gate.mode === 'ps' ? 2 : st.gate.mode === 'diffuse' ? 1 : 0); cell.nest.set(theta);
    for (const k of ['A', 'B', 'C']) placeTray(live[k], h[k], h, theta);
    const r = st.robot;
    if (r.from === r.to) robot.setPose(r.to); else robot.setBetween(r.from, r.to, r.u);
    robot.setFlash(r.flash);
    cell.tower.set('green');
    scene.updateMatrixWorld(true);
    return st;
  }
  // 目前動作（各軌正在進行的步驟）
  function activity(t) { return tl.activity(t).filter(s => s.action || s.sub); }

  // ---------------------------------------------------------------- 全場檢查設定
  const isUnder = (o, root) => { for (let p = o; p; p = p.parent) if (p === root) return true; return false; };
  const moduleOf = m => {
    if (isUnder(m, robot.root)) return 'robot';
    for (const k of ['A', 'B', 'C']) if (isUnder(m, live[k].group)) return 'tray ' + k;
    if (isUnder(m, traysGroup)) { let p = m; while (p.parent !== traysGroup) p = p.parent; return p.name; }
    if (isUnder(m, cell.handler.group)) return 'handler';
    if (isUnder(m, cell.gate.group)) return 'gate';
    if (isUnder(m, cell.nest.group)) return 'nest';
    // 其餘設備依 cell／occluders 底下的直接子群組分模組（料車、NG 料架、定位件、圍籬片、工作台、備用料車各自一個），
    // 不同設備的固定件才會互相比對。之前全歸成 'cell' 一個模組，備用料車插進卸車工作台也沒抓到（2026-12-21）
    const kids = isUnder(m, cell.occluders) ? cell.occluders.children : isUnder(m, cell.group) ? cell.group.children : null;
    if (kids) { let p = m; while (!kids.includes(p)) p = p.parent; return `${p.name || p.type}#${kids.indexOf(p)}`; }
    let p = m; while (p.parent && p.parent !== scene) p = p.parent; return p.name || 'misc';
  };

  // ---------------------------------------------------------------- 空間檢核（由網格量測）
  function layoutChecks() {
    const box = o => new THREE.Box3().setFromObject(o), rows = [];
    const row = (group, name, value, ok, note) => rows.push({ group, name, ok, value: +value.toFixed(1), note });
    apply(0);
    // 叉子縮回時的叉齒不得進入取像門與轉台的範圍（X 向移動不掃到）
    const prongs = [], gatePosts = [];
    cell.handler.group.traverse(o => { if (o.name === 'fork prong') prongs.push(o); });
    cell.gate.group.traverse(o => { if (o.isMesh && (o.name === 'gate post' || o.name.startsWith('gate bottom bar') || o.name.startsWith('gate top bar'))) gatePosts.push(o); });
    const prongMinZ = Math.min(...prongs.map(m => box(m).min.z)), gateMaxZ = Math.max(...gatePosts.map(m => box(m).max.z));
    row('取放軸', '縮回叉齒與取像門前緣 z 間隙', prongMinZ - gateMaxZ, prongMinZ - gateMaxZ > 10, 'mm，叉子縮回時');
    const nestFixed = []; cell.nest.group.traverse(o => { if (o.isMesh && !isUnder(o, cell.nest.rot)) nestFixed.push(o); });   // 不轉的部分：座台、旋轉台本體與馬達
    const nestMaxZ = Math.max(...nestFixed.map(m => box(m).max.z));
    row('取放軸', '縮回叉齒與轉台座 z 間隙', prongMinZ - nestMaxZ, prongMinZ - nestMaxZ > 10, 'mm');
    // 手臂所有拍照位姿都解得到（位置誤差 < 0.5 mm、姿態 < 0.2°）
    let worst = 0, worstAng = 0;
    for (const p of seq.allPoses) { const c = robot.solve(p); worst = Math.max(worst, c.position); worstAng = Math.max(worstAng, c.angle); }
    row('手臂', `拍照位姿可達（${seq.allPoses.length} 個）最大誤差`, worst, worst < .5 && worstAng < .2, `mm（姿態 ${worstAng.toFixed(2)}°）`);
    // 圍籬在手臂掃掠外（每 0.5 s 取樣）
    const parts = [...robot.armParts, ...robot.toolParts];
    let minZ = Infinity;
    for (let t = 0; t <= seq.total; t += .5) { apply(t); for (const m of parts) minZ = Math.min(minZ, box(m).min.z); }
    row('圍籬', '後圍籬與手臂掃掠間隙', minZ - L2.fence.z0, minZ - L2.fence.z0 > 100, 'mm，手臂外框取樣');
    // 節拍
    row('節拍', '模擬節拍（N 放上轉台 → N+1 放上轉台）', seq.total, seq.total <= 75, 's，設計目標 ≤ 75 s');
    apply(0);
    return rows;
  }

  return {
    layout: 'v2', total: seq.total, sku: SKU, sequence: seq, timeline: tl, cell, robot, trays: live, traysGroup,
    get state() { return S; }, apply, sample: apply, activity, layoutChecks,
    verify: {
      skip: o => o.isMesh && o.material?.transparent && o.material.depthWrite === false,
      moduleOf,
      // 托盤落在導軌／支柱、腳墊落在 PU 墊、壓條 PU 條壓住護蓋都是貼齊（穿插 < 0.2 mm），不需要放行規則
      allow: [],
      envelope: ['robot'],
      // VS-068 逆動力學（MuJoCo）：關節軌跡由排程取樣，末端負載見 robot.js 的 TOOL_PAYLOAD
      dynamics: { arms: [{ name: 'VS-068（取像）', spec: 'denso-vs068', payload: TOOL_PAYLOAD, sample: t => robot.jointsAt(tl.sample(t).robot) }] },
    },
  };
}
