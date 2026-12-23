// 修訂方案 v2 的主程式（?layout=v2，由 ../boot.js 載入）：沿用同一份 index.html 的頂列、側欄與播放列，
// 頂列的站別與視角、側欄卡片換成 v2 的內容。時間 → 場景一律經 project.apply(t)（沒有到位閘門，跳播與連續播放相同）。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { batchScene } from '@core/ui/draw-batch.js';
import { withDarkScene } from '@core/ui/scene-theme.js';
import { createProject } from '../project.js';
import { L2, nestTrayY } from './cell.js';

const qp = new URLSearchParams(location.search);
// look: 'workshop' 提供背景、廠房環境光、曝光與各燈的配色、強度；?dress=0 退回舊外觀（look 'cell'），曝光、環境光、天空光與主光強度用原本的值
const canvas = document.getElementById('c'), plain = qp.get('dress') === '0';
const stage = createStage({
  canvas, qp, look: 'workshop', ...(plain && { exposure: 1.0, envLight: 240, hemi: { intensity: .55 } }), fog: [7000, 14000], logDepth: false,
  camera: { fov: 42, near: 10, far: 30000 },
  controls: { enableDamping: true, dampingFactor: .08, maxPolarAngle: Math.PI * .49, minDistance: 150, maxDistance: 10000 },
  quality: 'auto', ao: { radius: 40 }, declutter: true,   // 接觸陰影；標籤重疊時留優先度高的
  sun: { ...(plain && { intensity: 1.6 }), position: [-2500, 4200, 2600], target: [0, 0, 0],
    shadow: { mapSize: 2048, camera: { left: -3000, right: 3000, top: 3000, bottom: -3000, near: 500, far: 12000 }, bias: -.0004, normalBias: .08 } },
  fill: { position: [2500, 2000, -2500] },
});
const { renderer, scene, camera, controls } = stage;

const project = createProject({ scene, layout: 'v2' });
const { cell, robot, sequence: seq, trays } = project;
const total = project.total;
dressScene(scene, { surfaces: stage.quality !== 'low' });   // 倒角與表面細節：只影響畫面，檢查不變
renderer.shadowMap.autoUpdate = false;   // 陰影貼圖一格只更新一次：主畫面和手臂相機共用

// ---------------------------------------------------------------- 頂列：標題、站別、視角
document.title = '軍規筆電 OQA 外觀檢測 — 修訂方案 v2（3D 模擬）';
document.querySelector('#topbar .title').textContent = '軍規筆電 OQA 外觀檢測 · 修訂方案 v2';
document.querySelector('#topbar .sub').textContent = '雙料車＋取放軸 · 取像門頂／底視 · 伺服轉台＋DENSO VS-068 · 2026-12-16 規劃';
const STATIONS = ['取盤', '取像門', '檢測位', '換盤放回'];
document.getElementById('stations').innerHTML = STATIONS.map((n, i) => `<button class="st" data-st="${i}"><span class="idx">${'PGIR'[i]}</span>${n}</button>`).join('');
const VIEW_LABELS = { iso: '全景', top: '俯視', carts: '料車', handler: '取放軸', gate: '取像門', nest: '檢測位', robot: '手臂', tray: '托盤特寫', sensor: '手臂取景' };
const viewsBar = document.querySelector('#topbar .views');
for (const b of viewsBar.querySelectorAll('button')) b.remove();
const sku = document.getElementById('sku'); if (sku) sku.hidden = true;
viewsBar.insertAdjacentHTML('afterbegin', Object.entries(VIEW_LABELS).map(([k, v]) => `<button data-view="${k}">${v}</button>`).join(''));

// ---------------------------------------------------------------- 側欄
document.getElementById('side').innerHTML = `
  <section class="card identity"><span class="eyebrow">ENGINEERING SIMULATION · v2</span><div id="phase">HOLD</div><p>人工開蓋＋托盤壓條 · 機內只取像不接觸</p><small>雙料車 15 格 ×2、取像門頂視＋底視、轉台四面＋手臂近拍。尺寸與速度是示意值，待機構設計與試拍確認。</small></section>
  <section class="card"><h3>目前動作</h3><div id="action" class="action">—</div><div id="substep" class="substep"></div></section>
  <section class="card"><h3>節拍 <span class="hint">模擬</span></h3>
    <div class="kv"><span>節拍（N → N+1 放上轉台）</span><b id="takt"></b></div>
    <div class="kv"><span>手臂＋轉台四面取像</span><b id="tInspect"></b></div>
    <div class="kv"><span>取放軸備好下一盤</span><b id="tReady"></b></div>
    <div class="kv"><span>換盤（雙層叉）</span><b id="tSwap"></b></div>
    <div class="kv"><span>手臂取像張數</span><b id="nShots"></b></div></section>
  <section class="card"><h3>檢測項目 <span class="hint" id="chkCount">0 / 0</span></h3><ul id="checklist" class="checklist"></ul></section>
  <section class="card small"><h3>顯示</h3>
    <label class="displayOption"><input id="showGuards" type="checkbox" checked>顯示圍籬／控制櫃／工作台</label>
    <label class="displayOption"><input id="showLabels" type="checkbox">顯示設備標籤</label></section>`;
const $ = id => document.getElementById(id);
const fmt = s => s.toFixed(1) + ' s';
$('takt').textContent = fmt(total); $('tInspect').textContent = fmt(seq.inspected); $('tReady').textContent = fmt(seq.handlerReady);
$('tSwap').textContent = fmt(total - seq.inspected); $('nShots').textContent = seq.shots + ' 張＋取像門 2 組';
$('cycleTime').textContent = `節拍 ${total.toFixed(1)} s（模擬）`;
// 檢測項目：取像門＋四面（依步驟時間判斷完成）
const robotSteps = seq.tl.tracks.robot.steps, gateSteps = seq.tl.tracks.gate.steps;
const checklist = [
  { id: 'gate', name: 'N+1 頂視＋底視（擴散光、四向光）', done: t => t >= gateSteps[gateSteps.length - 1].start },
  ...seq.faces.map(f => {
    const shots = robotSteps.filter(s => s.end.flash && s.end.to?.face === f.face.id);
    return { id: f.face.id, name: `N ${f.face.label}（${shots.length} 張）`, done: t => shots.length && t >= shots[shots.length - 1].start + shots[shots.length - 1].dur };
  }),
  { id: 'swap', name: '換盤：N 出、N+1 進', done: t => t >= seq.placed },
];
$('checklist').innerHTML = checklist.map(c => `<li data-id="${c.id}"><span class="box"></span><span>${c.name}</span></li>`).join('');

// ---------------------------------------------------------------- 標籤（重疊時留優先度高的；高度錯開，全景才不會互相擋掉）
stage.addLabel('料車 A（15 格）', () => new THREE.Vector3(L2.cartX[0], 1700, L2.cart.z), '', { priority: 2 });
stage.addLabel('料車 B（15 格）', () => new THREE.Vector3(L2.cartX[1], 1600, L2.cart.z), '', { priority: 2 });
stage.addLabel('取放軸（X＋Z＋雙層叉）', () => new THREE.Vector3(cell.handler.xCar.position.x + L2.handler.columnX, 2150, 0), '', { priority: 2 });
stage.addLabel('取像門 · 頂視＋底視', () => new THREE.Vector3(L2.gateX, 1780, L2.backZ), '', { priority: 2 });
stage.addLabel('伺服轉台', () => new THREE.Vector3(L2.nestX + 300, 690, L2.backZ), '', { priority: 1 });
stage.addLabel('DENSO VS-068', () => new THREE.Vector3(L2.nestX, 550, L2.robotZ), '', { priority: 2 });
stage.addLabel('NG 料格', () => new THREE.Vector3(L2.ng.x, 1100, L2.cart.z), '', { priority: 1 });

// ---------------------------------------------------------------- 視角
const nestC = [L2.nestX, nestTrayY + 40, L2.backZ];
const views = {
  iso: [[3000, 3000, 3600], [-200, 700, -300]],
  top: [[-150, 6200, 400], [-150, 700, -400]],
  handler: [[1900, 2600, 1700], [-400, 800, -150]],
  gate: [[-150, 1650, -1450], [L2.gateX, 950, L2.backZ]],
  carts: [[-2300, 1500, 2300], [-820, 900, 560]],
  nest: [[1350, 1450, -1050], nestC],   // 從 +x 側看（取放軸立柱在 z 0，不擋）
  robot: [[1500, 1700, -400], [L2.nestX, 950, -1050]],
  tray: [[650, 1200, -100], nestC],
};
let selected = 'iso';
function setView(name, instant = false) {
  workspace.stopFollowing();
  if (!views[name] && name !== 'sensor') return;
  selected = name; controls.enabled = name !== 'sensor';
  document.querySelectorAll('.views button').forEach(b => b.classList.toggle('on', b.dataset.view === name));
  if (name === 'sensor') { stage.cancelTween(); return; }
  const [p, t] = views[name]; stage.goTo(p, t, instant);
}
document.querySelectorAll('.views button').forEach(b => b.onclick = () => {
  if (b.dataset.view === 'sensor') {
    player.pause();
    if (!project.state?.robot.flash) { const s = robotSteps.find(s => s.end.flash && s.start >= player.T) || robotSteps.find(s => s.end.flash); if (s) seekTo(s.start + s.dur / 2); }
  }
  setView(b.dataset.view);
});

// ---------------------------------------------------------------- 面板
const ui = { phase: $('phase'), action: $('action'), substep: $('substep'), chk: $('checklist'), chkCount: $('chkCount'), guards: $('showGuards'), labels: $('showLabels'), prog: $('progBar') };
let T = 0, S = null;
function drawHud(playing) {
  const act = project.activity(T);
  const main = act.find(s => s.track === 'robot' && s.action) || act.find(s => s.action) || act[0];
  ui.action.textContent = main ? (main.action || main.sub) : '—';
  ui.substep.textContent = act.filter(s => s !== main && s.action).map(s => s.action).join(' ／ ');
  ui.phase.textContent = T >= total ? 'COMPLETE · 換盤完成' : playing ? 'AUTO · 執行中' : 'HOLD · 暫停';
  let done = 0; for (const li of ui.chk.children) { const ok = checklist.find(c => c.id === li.dataset.id).done(T); li.classList.toggle('done', !!ok); li.querySelector('.box').textContent = ok ? '✓' : ''; if (ok) done++; }
  ui.chkCount.textContent = `${done} / ${checklist.length}`;
  cell.occluders.visible = ui.guards.checked;
  // 站別：取放軸正在做的事（取放軸停著等換盤時算檢測位）
  const hs = seq.tl.tracks.handler, hi = hs.find(T), hstep = hi < 0 ? null : hs.steps[hi], st = hstep && T < hstep.start + hstep.dur ? hstep.station ?? 2 : 2; document.querySelectorAll('#stations .st').forEach(b => b.classList.toggle('active', +b.dataset.st === st));
  ui.prog.style.width = T / total * 100 + '%';
  stage.updateLabels(ui.labels.checked && selected !== 'sensor');
  $('diagnostics').textContent = JSON.stringify({ time: T, total, handler: S?.handler, theta: S?.table.theta, gate: S?.gate.mode, flash: S?.robot.flash, pose: S?.robot.to?.name });
}
function render() { if (batch) batch.draw(renderFrame); else renderFrame(); }
function renderFrame() {
  renderer.shadowMap.needsUpdate = true; drawHud(player.playing);
  const w = canvas.clientWidth, h = canvas.clientHeight, caption = $('sensorCaption'), sensor = selected === 'sensor';
  caption.hidden = !sensor; renderer.setScissorTest(false); renderer.setViewport(0, 0, w, h);
  if (sensor) {
    const ph = Math.min(h, w / 1.5), pw = ph * 1.5; renderer.clear(); renderer.setViewport((w - pw) / 2, (h - ph) / 2, pw, ph); withDarkScene(scene, () => renderer.render(scene, robot.inspectionCam));   // 模擬影像：不跟著淺色主題變亮
    caption.textContent = '手臂鏡頭 · 3:2 完整視野 · 模擬影像';
  } else workspace.renderOverview(renderer, scene, stage.render);
  const flash = !!S?.robot.flash;
  workspace.renderCamera({ renderer, scene, dark: true, camera: robot.inspectionCam, title: '手臂相機 · 側面近拍', result: flash ? `本幀取像 · ${S.robot.to.name}` : '即時預覽／移動中' });
  renderer.setViewport(0, 0, w, h);
}
const workspace = createViewerWorkspace({ camera, controls, canvas, resize: stage.resize, focusOccluders: [cell.occluders],
  getFocus: () => trays.B.group.getWorldPosition(new THREE.Vector3()), focusOffset: [-420, 380, 520],
  onFocus: () => { stage.cancelTween(); selected = 'focus'; controls.enabled = true; document.querySelectorAll('.views button').forEach(b => b.classList.remove('on')); } });
installShell({ stage });   // 工具列的主題按鈕；3D 背景跟著換
const batch = qp.get('batch') === '0' ? null : batchScene(scene);   // 同材質的零件合併繪製（?batch=0 關閉，比對用）

// ---------------------------------------------------------------- 播放
let ready = false, quiet = false;
const player = createPlayer({ total, qp, loop: true,
  events: seq.events.map(e => ({ ...e, label: `${STATIONS[e.station] ?? ''} · ${e.label}` })),
  apply(t) { T = t; S = project.apply(t); return S; },
  onChange(t, s, { seek }) { if (ready && !quiet && seek) render(); } });
const seekTo = t => player.seekTo(t);
document.querySelectorAll('#stations .st').forEach(b => b.onclick = () => seekTo(seq.stationStart[+b.dataset.st] || 0));
setView('iso', true); stage.resize();
const sim = exposeSim({ seekTo, pause: () => player.pause(), play: () => player.play(), setView, views: [...Object.keys(views), 'sensor'], total, project, robot,
  jump(st, view, off = 0) { seekTo((seq.stationStart[st] || 0) + off); if (view) setView(view, true); }, stationStart: seq.stationStart, events: seq.events, player,
  get state() { return S; }, get T() { return T; } });
if (qp.has('st')) sim.jump(+qp.get('st'), qp.get('view'), +(qp.get('t') || 0)); else if (qp.has('view')) setView(qp.get('view'), true);
if (qp.has('t') && !qp.has('st')) { player.pause(); seekTo(+qp.get('t')); }
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
S = project.apply(T);
$('loading').classList.add('hide'); ready = true; render();
stage.loop(dt => player.update(dt), { render });

if (qp.has('movie')) {
  player.pause();
  const { installMovie } = await import('@core/movie/movie.js');
  const sampleQuiet = t => { quiet = true; try { player.seekTo(t); } finally { quiet = false; } };
  // 錄影分段：事件依時間排成首尾相接的段落（四條軌平行，不能直接用某一軌的步驟）
  const ev = seq.events.filter((e, i, a) => i === 0 || e.time > a[i - 1].time + .05);
  const steps = ev.map((e, i) => ({ start: e.time, dur: (ev[i + 1]?.time ?? total) - e.time, action: e.label, station: e.station }));
  installMovie({ project: 'MilitaryGradePC', title: '軍規筆電 OQA · 修訂方案 v2', scene, renderer, camera, controls, render, setView, total, steps, sample: sampleQuiet,
    focus: () => trays.B.group.getWorldPosition(new THREE.Vector3()), offset: [-900, 800, 1300] });
}
