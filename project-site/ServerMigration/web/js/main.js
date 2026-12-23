// 主程式：舞台（core/ui/stage.js）＋播放列（core/ui/player.js）＋共用版面（core/ui/viewer-workspace.js）＋本站的視角、站別與面板。
// 場景與每個時間點的狀態全部來自 project.js，與 core 統一檢查用的是同一份。
// 網址參數 ?rack=B：機櫃 Type B（寬 900 × 深 1066 × 高 2300）；?server=1U：1U 伺服器（預設 Type A、2U；project.json 的 variants 用同一組參數）。
// 第二段：電控檢視器、配線視角與兩路 SIM 相機子畫面。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { batchScene } from '@core/ui/draw-batch.js';
import { createProject, STATIONS } from './project.js';
import { CART, LIFT, B1, B2, CONV, NG, RACK_X, RACK_TYPES, RAIL, CAB, SERVER, LEVELS, levelY } from './layout.js';
import { SOFT_LEGEND } from './cell.js';
import { RACK_CHANGE_S, RACK_DOCK_S } from './sequence.js';
import { createElectricalInspector } from '@core/electrical/electrical-inspector.js';
import { setElectricalCutaway } from '@core/electrical/electrical-cabinet.js';
import { routingLegend } from '@core/electrical/cable-routing.js';
import { createVisionOverlay } from '@core/ui/vision-overlay.js';
import { cameraFrame } from './vision.js';
import { preserveDeformingMeshes, panelVisibility } from './electrical-detail.js';

const qp = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const rackType = qp.get('rack') === 'B' ? 'B' : 'A';
const serverType = qp.get('server') === '1U' ? '1U' : '2U';

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [3600, 900, 0], radius: 5200 },
  camera: { near: 10, far: 60000 },
  controls: { minDistance: 300, maxDistance: 24000 },
  // 桌面特寫也要檢查完整標籤框，避免畫布邊緣的標籤蓋到側欄。
  declutter: true,
  quality: 'auto', ao: { radius: 80 },
});
const { renderer, scene, camera, controls } = stage;
const project = await createProject({ scene, rack: rackType, server: serverType });   // 載入時烘焙物理（物料流、夾持、推墊、懸垂線，約 2～4 s）
const { timeline, stationStart, robot, presentation } = project;
dressScene(scene, { surfaces: stage.quality !== 'low' });          // 倒角與表面細節：只影響畫面，檢查不變

// 追焦對象：手臂夾著的伺服器（沒有時取 B2 上那台）的中心
const focusPoint = () => project.focusTarget().getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(SERVER.L / 2, 0, 0));
const tcpWorld = () => robot.tcp.getWorldPosition(new THREE.Vector3());
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize,
  getFocus: focusPoint, focusOffset: [-900, 700, 1300],
  onFocus: () => { viewMode(''); stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});
installShell({ stage });   // 工具列的主題按鈕；3D 背景跟著換
preserveDeformingMeshes(scene);
const batch = qp.get('batch') === '0' ? null : batchScene(scene);
// 主鏡頭與夾具相機視野差異很大；逐物件剔除，避免子畫面也繪製整站。
if (batch) for (const mesh of batch.root.children) mesh.perObjectFrustumCulled = true;
// 只控制網頁端背板：剖視與透視都需顯示；關門時不繪製櫃內細節與陰影。
const updatePanelVisibility = panelVisibility(project.electrical.panel.group, project.electrical.shell.group);

// ---------------------------------------------------------------- 視角：[相機位置, 注視點]（照桌面寫；窄畫布由 stage 自動拉遠）
const T = RACK_TYPES[rackType];
// 跟著 TCP 的視角：B2 取件（TCP 在 −Z）從手臂側（+Z）拍；插入（中心線）與 NG 口（+Z）從輸送線側（−Z）拍，避開 NG 口頂板與圍籬網
// 相機 X 不超過機櫃前緣前 150 mm：NG 拉回時手臂靠近機櫃，避免機櫃側板擋在鏡頭前
const follow = (dx, dy, dz, tdx = 0, tdz = 0) => () => {
  const p = tcpWorld(), side = p.z < -300 ? 1 : -1, t = p.clone().add(new THREE.Vector3(tdx, 0, side * tdz));
  const c = t.clone().add(new THREE.Vector3(dx, dy, side * dz)); c.x = Math.min(c.x, RACK_X - 150);
  return [c.toArray(), t.toArray()];
};
// 只在 A 站近拍淡化近側結構，保留背側與所有取料件。
const { lift, fence, cart1, cart2 } = project.cell;
const tip = lift.car.getObjectByName('pull plate'), fade = [], ghost = new Map();
function dim(m, view = 'a') {
  const base = m.material;
  if (!ghost.has(base)) {
    const soft = base.clone();
    soft.transparent = true; soft.depthWrite = false; soft.opacity = .075;
    ghost.set(base, soft);
  }
  fade.push({ m, base, soft: ghost.get(base), view });
}
const box = new THREE.Box3();
for (const root of [lift.root, fence.root, scene.getObjectByName('estops')]) root.traverse(m => {
  if (!m.isMesh || Array.isArray(m.material)) return;
  box.setFromObject(m);
  if (root === fence.root && box.min.x > 2400 && box.max.z < -1450) dim(m, 'gripper');
  else if ((box.max.x < 2250 && box.min.z >= -640 && box.max.z < -350) ||
           (box.max.x < 110 && box.min.z < -300)) dim(m);
});
for (const cart of [cart1, cart2]) cart.traverse(m => {
  if (m.isMesh && m.position.z > 200 && ['cart post', 'cart shelf angle'].includes(m.name)) dim(m);
});
// 近側導條高於支撐條，特寫時透視導條，保留支撐面本身的綠色。
project.cell.ngPort.root.traverse(m => {
  if (m.name === 'ng side guide' && m.position.z > NG.z) dim(m, 'ng');
});
const floorWords = scene.getObjectByName('floor area').children.filter(m => m.material?.map?.isCanvasTexture && m.renderOrder === 2);
// 俯視圖使用固定字級，窄畫面也能讀取配置圖代號。
let activeView = '';
for (const [id, x, z] of [['CD', CART.x, CART.z], ['LIFT', LIFT.x, LIFT.z], ['CV', 3580, CONV.z],
  ['B1', B1.front + 450, CONV.z], ['B2', B2.front + 450, CONV.z], ['TR', 3000, 310],
  ['NG', (NG.x0 + NG.x1) / 2, NG.z], ['RD', RACK_X + T.D / 2, 0]]) {
  const point = new THREE.Vector3(x, 0, z);
  const badge = stage.addLabel(id, () => activeView === 'top' ? point : null, '', { priority: 4 });
  Object.assign(badge.el.style, { background: '#103b48', color: '#f4fffc', font: 'bold 11px Arial', padding: '3px 5px', borderRadius: '3px' });
}
const anchor = new THREE.Vector3(), delta = new THREE.Vector3();
function viewMode(name) {
  activeView = name;
  for (const { m, base, soft, view } of fade) m.material = name === view ? soft : base;
  anchor.set(tip.position.x, lift.car.position.y, 0);
}
function trackLift() {
  if (activeView !== 'a') return;
  delta.set(tip.position.x, lift.car.position.y, 0).sub(anchor);
  if (delta.lengthSq()) { stage.shiftView(delta); anchor.add(delta); }
}
controls.addEventListener('start', () => viewMode(''));
controls.addEventListener('change', () => {
  const angle = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  for (const m of floorWords) m.rotation.z = angle;
});
const VIEWS = {
  electrical: [[100,1600,4100],[550,1050,1150]],
  'cable-a': [[750,1900,550],[1800,1200,-590]],
  'cable-rail': [[4300,1300,1400],[3000,200,420]],
  'gripper-io': follow(-750,650,950),
  iso: [[8800, 5200, 5600], [3750, 650, -100]],
  // 從操作側斜看前面板與軟爪，跳播時也跟著尖端。
  a: () => {
    const x = tip.position.x, y = lift.car.position.y;
    return [[x - 345, y + 155, -405], [x + 95, y + 25, CART.z]];
  },
  b: [[3550, 4100, -1460], [3550, 780, -650]],
  ng: [[5190, 1150, 2460], [5275, 1035, 1060]],
  // 插入：相機高度跟著這一台的目標層（沒有持件時跟 TCP）；注視點在 TCP 與機櫃前緣中間：推墊、中軌、機櫃前緣都入鏡，高層也不切到夾具
  side: () => {
    const p = tcpWorld(), lv = presentation.held?.level;
    const y = lv ? levelY(rackType, lv) : Math.max(400, Math.min(2200, p.y));
    const tx = (Math.max(4400, Math.min(RACK_X, p.x)) + RACK_X) / 2;
    return [[tx - 1000, y + 750, -1450], [tx, y + 80, 0]];
  },
  rack: [[4850, 1750, -1250], [5900, 1150, 0]],
  // 夾具：從前下方斜拍（伺服器前面板側、低於 TCP），推墊、托板墊、側夾墊、撥爪都入鏡。
  // B2 從圍籬外偏側面看，避免沿輸送線拍到 B1 門架。
  gripper: () => {
    const p = tcpWorld(), atB2 = p.z < -300, t = p.clone().add(new THREE.Vector3(105, 90, 0));
    const c = p.clone().add(new THREE.Vector3(atB2 ? -440 : -610, atB2 ? 0 : -115, atB2 ? -1170 : -1040)); c.x = Math.min(c.x, RACK_X - 150);
    return [c.toArray(), t.toArray()];
  },
  latch: () => {                                                       // 藍色拉扣正側面：注視 TCP＋(340, 10, 側面 243)、相機 TCP＋(340, 40, 側面 600)
    const p = tcpWorld(), side = p.z < -300 ? 1 : -1;
    return [p.clone().add(new THREE.Vector3(340, 40, side * 600)).toArray(), p.clone().add(new THREE.Vector3(340, 10, side * 243)).toArray()];
  },
  top: [[3750, 10500, 10], [3750, 0, 0]],
};
function setView(name, instant = false) {
  const v = typeof VIEWS[name] === 'function' ? VIEWS[name]() : VIEWS[name]; if (!v) return;
  workspace.stopFollowing();
  viewMode(name);
  setElectricalCutaway(scene, name === 'electrical');
  project.electrical.scanner.set({zones:name==='cable-rail'});
  stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
const electricalInspector = createElectricalInspector({scene,camera,controls,canvas,title:'伺服器自動上機設備',onEnter:()=>setView('electrical',true),onExit:()=>setView('iso',true)});
routingLegend();
const visionOverlay=createVisionOverlay();
workspace.setSources([{id:'CAM1',label:'CAM1 · B1 複判'},{id:'CAM2',label:'CAM2 · 層位／中軌'}],{onChange:()=>stage.invalidate(true)});

// ---------------------------------------------------------------- 3D 標籤：標籤底邊在點上方；priority 大者在窄畫布避讓時優先顯示
const label = (html, pos, priority = 0) => stage.addLabel(html,
  () => ['top', 'ng', 'a', 'gripper', 'latch'].includes(activeView) ? null : pos, '', { anchor: 'above', priority });
const gapPoint = new THREE.Vector3(NG.x1 - 230, NG.bottoms[0] + SERVER.H2U + NG.gap / 2, NG.z + NG.depth / 2);
stage.addLabel('2U 上方餘隙 40 mm', () => activeView === 'ng' ? gapPoint : null);
label('A 取料（升降＋薄拉板）', new THREE.Vector3((LIFT.table[0] + LIFT.table[1]) / 2, LIFT.height + 80, CART.z), 3);
label('層架台車', new THREE.Vector3(CART.x - 700, 2000, CART.z - 400), 1);
label('B1 置中・開把手・SN 讀碼', new THREE.Vector3(B1.front + SERVER.L / 2, 1800, CONV.z), 2);
label('B2 取料台', new THREE.Vector3(B2.front + SERVER.L / 2, CONV.top + 300, CONV.z - 380), 2);
label('NG 排料口（2 層）', new THREE.Vector3((NG.x0 + NG.x1) / 2, NG.bottoms[1] + 400, NG.z), 2);
label('NACHI SRA166＋地軌', new THREE.Vector3((RAIL.x0 + RAIL.x1) / 2, 300, 520), 3);
label(`機櫃 Type ${rackType}（${T.W}×${T.D}×${T.H}）・${serverType}`, new THREE.Vector3(RACK_X + T.D / 2, T.H + 80, 0), 3);
label('電控區（圍籬外）', new THREE.Vector3(CAB.x, CAB.h + 80, CAB.z), 0);

// ---------------------------------------------------------------- 站別按鈕（跳到該站第一個步驟）
const stationBar = $('stations');
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i;
  b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`; b.onclick = () => player.seekTo(stationStart[i]);
  stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 面板
const events = timeline.events;
const ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), stations: [...stationBar.children] };
// 節拍：全部是排程（sequence.js 的 marks）算出來的值
const TK = project.tact;
$('cycleTime').textContent = `C 站 ${TK.c} s／台`;
$('tact').innerHTML = [
  ['C 自動上機（瓶頸，中層 L10）', `${TK.c} s／台`],
  ['A 取料（示範第 1～4 層）', `${TK.a} s／台`],
  ['A 取料（升降 900 mm）', `${TK.aRef} s／台`],
  ['B 緩存・掃碼', `${TK.b} s／台`],
  [`整櫃 18 台（含換櫃 ${RACK_CHANGE_S} s、機櫃夾緊與層位識別 ${RACK_DOCK_S} s，示意）`, `約 ${TK.rack} min`],
  [`換台車期間手臂不停（換台車 ${TK.swap.swapS} s，示意）`, `餘裕 ${TK.swap.margin} s`],
  ['插入 NG 退回（過壓 → 空中軌推回）', `${TK.ngIn} s`],
  ['SN NG（取件 → 推進排料口）', `${TK.ngSn} s`],
].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
$('softLegend').innerHTML = SOFT_LEGEND.map(l => `<li><i style="background:${l.color}"></i><b>${l.name}</b><span>${l.use}</span></li>`).join('');
$('rackType').textContent = `Type ${rackType}・${serverType}`;
// 機櫃／伺服器切換：保留另一個參數
const linkFor = (rack, server) => `?${new URLSearchParams({ ...(rack === 'B' ? { rack } : {}), ...(server === '1U' ? { server } : {}) })}`;
document.querySelectorAll('.rackSwitch a[data-rack]').forEach(a => { a.href = linkFor(a.dataset.rack, serverType); a.classList.toggle('on', a.dataset.rack === rackType); });
document.querySelectorAll('.rackSwitch a[data-server]').forEach(a => { a.href = linkFor(rackType, a.dataset.server); a.classList.toggle('on', a.dataset.server === serverType); });
const levelCells = [];
for (let k = LEVELS; k >= 1; k--) { const d = document.createElement('div'); d.className = 'lv'; d.textContent = `L${k}`; $('levels').appendChild(d); levelCells[k] = d; }
const checks = project.layoutChecks?.() || [];
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}">${r.ok ? '✓' : '✗'} ${r.name}<span>${r.value ?? ''}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
const STATE_TEXT = { done: '已上機', open: '中軌已拉出', mount: '上機中', skip: '插入 NG 留空', empty: '空' };
// 層位顏色圖例：和格子同一組 class、同一份文字
$('levelLegend').innerHTML = ['done', 'open', 'mount', 'skip'].map(k => `<span><i class="lv ${k}"></i>${STATE_TEXT[k]}</span>`).join('');
let shown = '', shownSide = '';
function updatePanels(t) {
  const act = timeline.activity(t).filter(s => s.action), last = events.filter(e => e.start <= t + 1e-6).at(-1), station = last?.station ?? 0;   // 沒有名稱的步驟（訊號復位）不列
  const key = act.map(s => s.action).join('、') + '|' + station + '|' + (t >= project.total - 1e-6);
  if (key !== shown) {
    shown = key;
    ui.action.textContent = act.length ? act.map(s => s.action).join('、') : t >= project.total - 1e-6 ? '完成' : '待命';
    ui.substep.textContent = act.map(s => s.sub).filter(Boolean).join('、');
    ui.stationName.textContent = `S${station + 1} ${STATIONS[station]}`;
    ui.stations.forEach((b, i) => { b.classList.toggle('active', i === station); b.classList.toggle('done', i < station || t >= project.total - 1e-6); });
  }
  const P = presentation, side = P.levels.map(l => l.state[0]).join('') + '|' + Math.round(P.force) + '|' + P.ng;
  if (side === shownSide) return; shownSide = side;
  for (const l of P.levels) { const c = levelCells[l.k]; c.className = `lv ${l.state}`; c.title = `L${l.k}：${STATE_TEXT[l.state]}`; }
  $('rackInfo').textContent = `已上機 ${P.levels.filter(l => l.state === 'done').length}／18　NG 口 ${P.ng} 台`;
  const pct = Math.min(100, P.force / (P.limit * 1.2) * 100);
  $('forceBar').style.width = `${pct}%`; $('forceBar').classList.toggle('over', P.force > P.limit);
  $('forceText').textContent = P.force ? `${P.force.toFixed(0)} N（過壓門檻 ${P.limit} N，數值待量測）` : `推入時顯示（過壓門檻 ${P.limit} N，示意）`;
}

// ---------------------------------------------------------------- 播放列（標準元素 playBtn／restartBtn／speed／timeline／clock／stepSelect／previous／next／loop）
const player = createPlayer({
  total: project.total,
  apply: t => project.apply(t),
  events: events.map(e => ({ time: e.start, label: `S${e.station + 1} · ${e.action}` })),
  onChange: t => { trackLift(); updatePanels(t); stage.invalidate(true); },
});

// 同一批繪製包含主畫面、相機子畫面；材質、剖視、閃光仍由原物件控制。
function render() {
  updatePanelVisibility();
  if (batch) batch.draw(renderFrame); else renderFrame();
}
function renderFrame() {
  scene.updateMatrixWorld(true);
  const frame=cameraFrame(project,workspace.source,player.T);
  electricalInspector.update({time:player.T,playing:player.playing,action:project.electrical.frame.action,motion:true,vision:frame.marks.state==='取像'||frame.marks.state==='中軌量測'});
  workspace.renderCamera({renderer,scene,camera:frame.camera.camera,aspect:frame.camera.aspect,vision:visionOverlay,title:frame.title,result:frame.result,marks:frame.marks});
  workspace.renderOverview(renderer, scene, stage.render);
}

setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true);
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
$('loading').classList.add('hide');
// ?movie 時 stage 不啟動迴圈（交給錄影程式）
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(); return changed; }, { render });

exposeSim({ seekTo: player.seekTo, setView, views: VIEWS, total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart, project });

// ---------------------------------------------------------------- 錄影（?movie：core/movie 依時間軸步驟運鏡；core/tools/export-mp4.mjs 用 ?movie&auto 全自動輸出 MP4）
if (qp.has('movie')) {
  const { installMovie } = await import('@core/movie/movie.js');
  installMovie({
    project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)),   // 網址的專案資料夾名稱
    title: document.querySelector('.brand .title')?.textContent || document.title,
    scene, renderer, camera, controls, render, setView, total: project.total, steps: timeline.events,
    sample: t => { project.apply(t); trackLift(); updatePanels(t); },
    focus: focusPoint,                                                                   // 追焦對象：伺服器
    offset: [-1100, 900, 1600],
  });
}
