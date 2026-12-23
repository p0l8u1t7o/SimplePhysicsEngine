// 主程式：舞台（core/ui/stage.js）＋播放列（core/ui/player.js）＋共用版面（core/ui/viewer-workspace.js）＋本專案的視角、站別與面板。
// 場景與每個時間點的狀態全部來自 project.js，電控與相機沿用同一個時間軸。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { createProject, LAYOUT, STATIONS } from './project.js';
import { CYCLE, CYCLE_ROWS, PROCESS, DEFECTS, INSPECTION, PENDING, TOOLS, TARGET, HOLES, Y } from './spec.js';
import { BOARD } from './section.js';
import { EXHAUST } from './cell.js';
import { prepareDisplay } from './render-budget.js';
import { createElectricalInspector } from '@core/electrical/electrical-inspector.js';
import { setElectricalCutaway } from '@core/electrical/electrical-cabinet.js';
import { routingLegend } from '@core/electrical/cable-routing.js';
import { createVisionOverlay } from '@core/ui/vision-overlay.js';
import { createVisionPresentation, drawScan } from './vision.js';

const qp = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [700, 900, 0], radius: 2700 },
  extraLights: [{ color: 0xffedda, intensity: .32, position: [2200, 2350, -1650], target: [750, 820, 0] }],
  camera: { near: 5, far: 40000 },
  controls: { minDistance: 150, maxDistance: 14000 },
  quality: 'auto', ao: { radius: 40 },
});
const { renderer, scene, camera, controls } = stage;
const project = await createProject({ scene });
const phone = !qp.has('movie') && matchMedia('(max-width: 600px), (max-height: 600px) and (pointer: coarse)').matches;
// 倒角與表面細節：只影響畫面，檢查不變。要在合併批次之前做。
// 渲染預算：電控小件與線槽有上千個零件，倒角在電盤視角也看不出來卻多 3.4 萬個三角面，只加表面細節；手機與低畫質全部不倒角
// 側吸罩的格柵條只有 4 mm 寬，倒角在畫面上不到 1 像素，反光會變成一段一段的虛線，不倒角
project.cell.dust.hood.traverse(o => { if (o.name === 'grille-bar') o.geometry.userData.dressed = true; });
const light = phone || stage.quality === 'low';
for (const o of [...scene.children]) dressScene(o, { bevel: light || o.name === 'electrical' ? 0 : .8, surfaces: !light });
prepareDisplay(stage, phone);
const { sequence: seq, stationStart } = project;

// ---------------------------------------------------------------- 共用版面：精簡版面、焦點追隨（◎ 追桶蓋上正在加工的孔）
const focusVec = new THREE.Vector3();
let selectedView = 'iso';
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize,
  getFocus: () => project.focusPoint(player.T, focusVec),
  focusOffset: [-500, 650, 700],
  onFocus: () => { selectedView = 'focus'; setElectricalCutaway(scene, false); closeUp = false; stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});
project.cell.marks.root.userData.sceneLight = { color: 0x9a6b00 };   // 黃色地面標線：淺色地坪上換深一點（地面文字由 floorText 自己標）
installShell({ stage });   // 工具列的主題按鈕；3D 背景跟著換

const visionOverlay = createVisionOverlay(), visionPresentation = createVisionPresentation(project);
// 使用共用視窗的顯示 checkbox；手動開關／獨立視窗優先，不在下一格被自動模式蓋回。
const autoCamera = $('autoCamera'), showCamera = $('showPip');
const manualCamera = () => { autoCamera.checked = false; stage.invalidate(); };
document.querySelector('.viewer-tools [aria-label="顯示／隱藏相機視窗"]').addEventListener('click', manualCamera);
document.querySelector('.camera-actions').addEventListener('click', manualCamera);
showCamera.addEventListener('change', manualCamera);
autoCamera.addEventListener('change', () => stage.invalidate());
// 主畫面的視野錐、量測光束等說明效果不應出現在感測器影像內。
const visionEffects = [];
project.tools.list.vision.root.traverse(o => { if (o.userData.fx) visionEffects.push(o); });
routingLegend();

// ---------------------------------------------------------------- 視角：[相機位置, 注視點]
const W = LAYOUT.work.x, R = LAYOUT.toolRack, Ld = LAYOUT.load;
const VIEWS = {
  iso: [[1000, 4200, 4500], [800, 650, -150]],     // 從前側（+Z）斜上方看：人員與 HMI 在畫面右側，不擋加工位
  work: phone && innerHeight>innerWidth
    ? [[894, 1890, 639], [736, 954, 0]]
    : [[1230, 1720, 930], [670, 962, 0]],
  weld: [[866, 1080, 314], [550, Y.top + 32, 0]],
  rack: [[600, 1980, 210], [120, 946, R.z]],      // 從加工位前上方看工具架（避開排氣風管的垂直段）
  load: [[5200, 4400, -2150], [Ld.x, 1280, 0]],     // 從圍籬外、剖面板上方看（人員在桶蓋後方，不擋視線）
  section: [[BOARD.x, BOARD.y + 330, BOARD.z + 1250], [BOARD.x, BOARD.y + 300, BOARD.z]],
  electrical: [[-4100, 1180, -565], [-1100, 1050, -248]], // 含櫃頂接頭、橋架與底層 RC8A／UPS
};
// 以分度完成後的孔心為基準，換孔才平移，環焊時鏡頭不隨腕部旋轉。
let closeUp = false, closeX = 550;
const offset = new THREE.Vector3();
function trackHole(s) {
  if (!closeUp) return;
  const x = s.focus >= 0 ? W - HOLES[s.focus].r : 550;
  if (x !== closeX) stage.shiftView(offset.set(x - closeX, 0, 0));
  closeX = x;
}
function setView(name, instant = false, { preserveElectricalSelection = false } = {}) {
  const v = VIEWS[name]; if (!v) return;
  selectedView = name;
  workspace.stopFollowing();
  // 總覽選回櫃內總開關；元件特寫仍保留使用者選的遠端接線盒。
  if (name === 'electrical' && !preserveElectricalSelection) {
    const select = document.querySelector('#electrical-inspector select');
    const mainSwitch = [...(select?.options || [])].find(o => o.textContent.startsWith('QS1 ·'));
    if (mainSwitch) select.value = mainSwitch.value;
  }
  setElectricalCutaway(scene, name === 'electrical');
  closeUp = name === 'weld'; closeX = 550;
  stage.goTo(v[0], v[1], instant);
  if (closeUp) trackHole(seq.sample(player.T).state);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------------------------------------------------------------- 3D 標籤
const label = (html, getPos, priority = 0) => stage.addLabel(html, getPos, '', { anchor: 'above', priority });
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const scanAnchor=V(W+200,Y.top+15,0);
label('方向掃描帶（示意） · R200 × 110 mm',()=>project.electrical.band.visible?scanAnchor:null,5);
label('VM-60B1 手臂（立座 H400）', V(0, 1900, 0), 3);
label('工具架（4 支工具＋ATC 刀座）', V(R.x - 60, 1080, R.z - 220), 2);   // 立柱頂 1052 上方；放低避開全景的手臂標籤，靠左避開加工位視角的工具列
label('接管料架', V(LAYOUT.pipeRack.x, 880, LAYOUT.pipeRack.z + 220), 2);
label('加工位：伺服旋轉台＋定位治具', V(W, 700, 420), 3);
label('上下料位（圍籬外）', V(Ld.x, 300, 780), 2);
// 天車本體（大樑 Y 4300）在全景畫面外：標籤跟著吊鉤走（吊鉤座頂約 hookY + 525）。
// 吊鉤升到 HOOK_UP 2300 時吊鉤座頂已出畫面，錨點夾在 Y 2450 以下（落在吊具／吊鉤上），全景時標籤才不會跑到畫布上緣外
const hookObj = project.cell.crane.hook;
const hookLabel = V(Ld.x, 0, 0);
label('廠內既有天車吊鉤（不採購）', () => hookLabel.setY(Math.min(hookObj.position.y + 620, 2450)), 1);
label('重載滑台 1200 mm', V(2300, 300, -420), 1);
label('安全光柵', V(LAYOUT.curtain.x, 1560, -LAYOUT.curtain.span / 2), 1);
label('操作台（HMI、急停）', V(LAYOUT.hmi.x, 1560, LAYOUT.hmi.z), 1);
label('電控櫃', V(LAYOUT.cabinet.x, 1880, LAYOUT.cabinet.z), 1);
label('集塵機', V(LAYOUT.dust.x, 1400, LAYOUT.dust.z), 1);
label('焊接局部排氣＋吸屑口', V(EXHAUST.x, EXHAUST.y + EXHAUST.h / 2 + 30, EXHAUST.z - 80), 1);
// 錨在吊點下方 400 mm（標籤框往上蓋住吊點與平衡器鋼索）：錨在吊點上方時全景投影貼著畫布上緣，標籤框會被推到畫布外
label('焊槍管束（平衡器吊掛）', V(LAYOUT.hosePick[0], LAYOUT.hosePick[1] - 400, LAYOUT.hosePick[2]), 1);

// ---------------------------------------------------------------- 站別按鈕
const stationBar = $('stations');
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i;
  b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`; b.onclick = () => player.seekTo(stationStart[i]);
  stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 面板（靜態內容）
const fmt = s => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(0).padStart(2, '0')}`; };
$('cycleTime').textContent = `節拍 ${CYCLE.toFixed(0)} s／片（動畫 ${project.total.toFixed(0)} s）`;
const maxRow = Math.max(...CYCLE_ROWS.map(r => r[1]));
$('cycleRows').innerHTML = CYCLE_ROWS.map(([n, s]) => `<li><span class="nm">${esc(n)}</span><span class="bar"><i style="width:${(s / maxRow * 100).toFixed(1)}%"${s === maxRow ? ' class="hot"' : ''}></i></span><span class="v">${s.toFixed(Number.isInteger(s) ? 0 : 1)} s</span></li>`).join('')
  + `<li class="sum"><span class="nm">合計（6 孔示意）</span><span class="bar"></span><span class="v">${CYCLE.toFixed(0)} s ≈ ${(CYCLE / 60).toFixed(1)} 分</span></li>`;
$('cycleNote').textContent = `焊接是瓶頸；每多一孔約加 180 s，約 12 孔以內在暫訂 ${TARGET / 60} 分內。`;
$('process').innerHTML = PROCESS.map(p => `<li><b>${p.no}. ${esc(p.name)}</b><span>${esc(p.equip)}</span><span class="pm">${esc(p.param)}</span><span class="tm">${esc(p.time)}</span></li>`).join('');
$('tools').innerHTML = Object.values(TOOLS).map(t => `<li><b>${esc(t.name)}</b> ${t.mass} kg<span>${esc(t.parts)}</span></li>`).join('');
$('inspect').innerHTML = INSPECTION.map(r => `<li><b>${esc(r[0])}</b><span>${esc(r[1])}・${esc(r[2])}・${esc(r[3])}</span></li>`).join('');
$('defects').innerHTML = DEFECTS.map(r => `<li><b>${esc(r[0])}｜${esc(r[1])}</b><span>${esc(r[2])}</span></li>`).join('');
$('pending').innerHTML = PENDING.map(s => `<li>${esc(s)}</li>`).join('');
const checks = project.layoutChecks?.() || [];
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}" title="${esc(r.note || '')}">${r.ok ? '✓' : '✗'} ${esc(r.group ? r.group + '：' : '')}${esc(r.name)}<span>${esc(r.value ?? '')}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;

// ---------------------------------------------------------------- 面板（隨時間）
const ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), real: $('realClock'), ratio: $('ratio'), stations: [...stationBar.children] };
let shown = '';
function updatePanels(T) {
  const inf = project.info(T), done = T >= project.total - 1e-6, station = inf.step?.station ?? 0;
  ui.real.textContent = `${fmt(inf.real)} / ${fmt(CYCLE)}`;
  ui.ratio.textContent = inf.ratio > 1.05 ? `動畫壓縮 ×${inf.ratio.toFixed(inf.ratio < 10 ? 1 : 0)}` : '實際速度';
  const key = `${inf.label?.start}|${inf.step?.start}|${done}`;
  if (key === shown) return; shown = key;
  ui.action.textContent = done ? '完成，下一片' : inf.label?.action || '待命';
  ui.substep.textContent = inf.step?.sub || '';
  ui.stationName.textContent = `S${station + 1} ${STATIONS[station]}`;
  ui.stations.forEach((b, i) => { b.classList.toggle('active', i === station); b.classList.toggle('done', i < station || done); });
}

// ---------------------------------------------------------------- 播放列
const events = seq.events;
const player = createPlayer({
  total: project.total,
  apply: T => { const s = project.apply(T); trackHole(s); return s; },
  events: events.map(e => ({ time: e.time, label: `S${e.station + 1} · ${e.label}` })),
  onChange: T => { updatePanels(T); stage.invalidate(true); },
});

window.addEventListener('electrical-view',e=>project.electrical.setDuctView(e.detail.mode!=='shell'));
const electricalInspector = createElectricalInspector({ scene, camera, controls, canvas,
  onEnter: () => setView('electrical', true, { preserveElectricalSelection: true }), onExit: () => setView('iso', true), title:'桶蓋襯板加工站（配置示意）' });
document.querySelector('#electrical-inspector [data-overview]').onclick = () => setView('electrical', true);
let movieTime = null;
const silhouette = new THREE.MeshBasicMaterial({color:0x17232e,side:THREE.DoubleSide});
const surfaces = [];
project.lid.root.traverse(m => {
  if (m.isMesh && !m.userData.fx) surfaces.push([m,m.material]);
});
function render() {
  const time = movieTime ?? player.T, v = visionPresentation(time), cam = project.visionCamera;
  electricalInspector.update({time,playing:player.playing,action:ui.action.textContent,motion:player.playing,vision:v.capture});
  if (autoCamera.checked) showCamera.checked = v.capture && !['section', 'electrical'].includes(selectedView)
    && !document.body.classList.contains('viewer-compact');
  if (v.scanTurn !== null) {
    workspace.renderImage({...v, time, aspect:cam.aspect, draw:(ctx,w,h)=>drawScan(ctx,w,h,v,project.lid.holes)});
  } else {
    const visible = visionEffects.map(o => o.visible);
    visionEffects.forEach(o => { o.visible = false; });
    if (v.backlit) for (const [mesh] of surfaces) mesh.material = silhouette;
    try { workspace.renderCamera({renderer,scene,camera:cam.camera,aspect:cam.aspect,vision:visionOverlay,dark:true,...v}); }
    finally {
      if (v.backlit) for (const [mesh,material] of surfaces) mesh.material = material;
      visionEffects.forEach((o, i) => { o.visible = visible[i]; });
    }
  }
  workspace.renderOverview(renderer, scene, stage.render);
}

setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true);
if (qp.has('cam')) { closeUp = false; const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
$('loading').classList.add('hide');
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(selectedView !== 'electrical'); return changed; }, { render });

exposeSim({ seekTo: player.seekTo, setView, views: VIEWS, total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart, project });

// ---------------------------------------------------------------- 錄影（?movie：依有名稱的步驟分鏡，追焦正在加工的孔）
if (qp.has('movie')) {
  const { installMovie } = await import('@core/movie/movie.js');
  let movieT = 0;
  const named = seq.steps.filter(s => s.action);
  const chapters = named.map((s, k) => ({ start: s.start, dur: (named[k + 1]?.start ?? project.total) - s.start, action: s.action, station: s.station }));
  installMovie({
    project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)),
    title: document.querySelector('.brand .title')?.textContent || document.title,
    scene, renderer, camera, controls, render, setView, total: project.total, steps: chapters,
    sample: t => { movieT = movieTime = t; trackHole(project.apply(t)); updatePanels(t); },
    focus: () => project.focusPoint(movieT, new THREE.Vector3()),
    offset: [-700, 750, 950],
  });
}
