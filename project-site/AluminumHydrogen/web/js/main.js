// 主程式：舞台（core/ui/stage.js）＋播放列（core/ui/player.js）＋共用版面與相機視窗（core/ui/viewer-workspace.js）＋本站的視角、站別與面板。
// 場景與每個時間點的狀態全部來自 project.js，與 core 統一檢查用的是同一份。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { setElectricalCutaway } from '@core/electrical/electrical-cabinet.js';
import { routingLegend } from '@core/electrical/cable-routing.js';
import { createProject, STATIONS } from './project.js';
import { RX, VESSEL as VS, SKID, RACK, IBC, BUF, SEP, VAC, DRAIN, WATER, PERI, MFC, CTRL, CARTDOLLY, PROC } from './layout.js';
import { M } from './parts.js';
import { optimizeScene } from './optimize.js';

const qp = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [-300, 1000, -100], radius: 3600 },
  camera: { near: 5, far: 40000 },
  declutter: true,
  controls: { minDistance: 150, maxDistance: 16000 },
  quality: 'auto', ao: { radius: 60 },   // 40 太小：全機距離下只剩幾個像素，中畫質會把整面側板與控制箱算暗；80 太大：線槽上的細線旁會出現黑色虛線
});
const { renderer, scene, camera, controls } = stage;
const project = createProject({ scene });
const { timeline, stationStart, op } = project;
// 散熱水箱的鰭片（厚 1.5 mm、間距 16 mm）比畫面像素細，接觸陰影會畫出水波紋：標成透明件（不透明度仍是 1），就會在接觸陰影之後才畫，外觀不變
const finMat = M.alu.clone(); finMat.transparent = true; finMat.userData.surface = 'aluminium';
scene.getObjectByName('FC radiator').traverse(o => { if (o.isMesh && o.name.includes('radiator fin') && o.material === M.alu) o.material = finMat; });
dressScene(scene, { surfaces: stage.quality !== 'low' });   // 倒角與表面細節：只影響畫面，檢查不變；要在合併固定件之前做，合併後就認不出盒子與圓柱
// 網頁端合併固定件、小零件不投影（?merge=0 關閉；檢查用的 project.js 場景不受影響）
if (qp.get('merge') !== '0') {
  const r = optimizeScene(scene, project, { exclude: [...project.skid.panels, ...Object.values(project.skid.doors).map(d => d.root), project.elec.group] });
  console.info('[optimize]', r);
}

// ---------------------------------------------------------------- 槽內相機（運轉中的那一槽，從液面上方往下看燃料匣與氣泡；示意視角）
const tankCam = new THREE.PerspectiveCamera(58, 1.5, 10, 4000);
let camKey = 'A';
function aimTankCam(k) { const r = RX[k]; tankCam.position.set(r.x + (k === 'A' ? 70 : -70), 1395, r.z + 95); tankCam.lookAt(r.x, 820, r.z - 20); }
aimTankCam('A');

// ---------------------------------------------------------------- 共用版面
const opPos = () => { const s = timeline.tracks.op.sample(player?.T ?? 0); return V3(s.x, 1300, s.z); };
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize,
  getFocus: () => opPos(),
  focusOffset: [-900, 900, 1500],
  onFocus: () => { stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});
installShell({ stage });   // 工具列的主題按鈕；3D 背景跟著換

// ---------------------------------------------------------------- 視角
const VIEWS = {
  iso: [[3300, 3300, 4700], [-300, 950, 0]],
  front: [[300, 1700, 4200], [0, 1150, 300]],
  reactorA: [[-1750, 2750, 1350], [-262, 1350, 420]],
  rear: [[-2300, 2600, -2600], [-80, 900, -420]],
  power: [[-3100, 1900, 2700], [-1300, 900, 0]],
  control: [[2200, 2350, 1650], [680, 1450, -60]],
  top: [[-200, 7200, 300], [-200, 0, 0]],
  electrical: [[2000, 1650, 0], [700, 1560, 0]],
};
// 控制箱背板元件與箱內配線只有在「控制箱內部」視角（拆門）才看得到；平常不畫，省 draw call
const panelInternals = [project.elec.panel.group];
project.elec.group.traverse(o => { if (o.userData.panelFeed) panelInternals.push(o); });
function setPanelInternals(on) { for (const o of panelInternals) o.visible = on; }
function setView(name, instant = false) {
  const v = typeof VIEWS[name] === 'function' ? VIEWS[name]() : VIEWS[name]; if (!v) return;
  workspace.stopFollowing();
  setElectricalCutaway(scene, name === 'electrical');
  setPanelInternals(name === 'electrical');
  if (!shellTouched) { shell = !['reactorA', 'rear', 'top'].includes(name); applyDisplay(); }
  stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view], .viewlink').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------------------------------------------------------------- 顯示切換：槽體透視、外殼（側板與門）
let xray = qp.get('xray') !== '0', shell = qp.get('shell') !== '0', shellTouched = qp.has('shell');
function applyDisplay() {
  M.skin.opacity = xray ? .3 : 1; M.skin.transparent = xray; M.skin.depthWrite = !xray; M.skin.needsUpdate = true;
  M.jacketSkin.opacity = xray ? .18 : 1; M.jacketSkin.transparent = xray; M.jacketSkin.depthWrite = !xray; M.jacketSkin.needsUpdate = true;
  for (const p of project.skid.panels) p.visible = shell;
  for (const d of Object.values(project.skid.doors)) d.root.visible = shell;
  $('xrayBtn').classList.toggle('on', xray); $('shellBtn').classList.toggle('on', shell);
  stage.invalidate?.(true);
}
$('xrayBtn').onclick = () => { xray = !xray; applyDisplay(); };
$('shellBtn').onclick = () => { shell = !shell; shellTouched = true; applyDisplay(); };

// ---------------------------------------------------------------- 3D 標籤
const label = (html, pos, priority = 0) => stage.addLabel(html, typeof pos === 'function' ? pos : () => pos, '', { anchor: 'above', priority });
label('產氫桶 A（60 L）', V3(RX.A.x, 1960, RX.A.z + 230), 5);
label('產氫桶 B（60 L）', V3(RX.B.x, 1960, RX.B.z + 230), 5);
label('緩衝桶 BT-1／BT-2', V3(BUF[0].x, 1400, (BUF[0].z + BUF[1].z) / 2), 3);
label('氣液分離器', V3(SEP.x, SEP.y1 + 80, SEP.z), 2);
label('MFC', V3(MFC.x, MFC.y + 90, MFC.z), 1);
label('真空泵', V3(VAC.x, 560, VAC.z), 1);
label('出水泵', V3(DRAIN.x, 600, DRAIN.z), 1);
label('純水槽', V3(WATER.x, 950, WATER.z), 1);
label('蠕動泵', V3(PERI.x, 520, PERI.z), 1);
label('燃料電池 5 kW', V3(RACK.x, 1150, RACK.z + RACK.d / 2), 4);
label('IT8010 電子負載', V3(RACK.x, 1260, RACK.z + RACK.d / 2), 2);
label('控制箱', V3(SKID.x1 + 160, CTRL.y + 430, 0), 3);
label('1000 L 廢液桶', V3(IBC.x, IBC.h + 120, IBC.z), 2);
label('燃料匣台車', V3(CARTDOLLY.x, 520, CARTDOLLY.z), 2);
label('排氣管（室外）', V3(-470, 3000, -680), 1);

// ---------------------------------------------------------------- 站別按鈕
const stationBar = $('stations');
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i;
  b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`; b.onclick = () => player.seekTo(stationStart[i]);
  stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 趨勢圖（緩衝壓力、燃料電池功率、UPS 負載；載入時沿時間軸取樣）
const N = 320, trend = [];
for (let i = 0; i <= N; i++) {
  const t = project.total * i / N, s = timeline.sample(t);
  const ups = s.grid.mains === 'off' ? Math.max(0, PROC.loadKw - s.fc.kw) : 0;
  trend.push({ t, p: s.buf.P, kw: s.fc.kw, ups, pa: s.A.P, pb: s.B.P });
}
// 顏色跟著主題（製程線的顏色和 P&ID、圖例共用 style.css 的 --f-*）；切換主題時重讀並重畫，暫停中也要
let trendColor = null;
function readTrendColor() { const css = getComputedStyle(document.documentElement), C = k => css.getPropertyValue('--' + k).trim(); trendColor = { back: C('panel2'), grid: C('line'), text: C('muted'), pa: C('f-a'), pb: C('f-b'), p: C('f-h2'), kw: C('ok'), ups: C('bad'), now: C('warn') }; }
readTrendColor();
new MutationObserver(() => { readTrendColor(); drawTrend(player.T); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
function drawTrend(T) {
  const c = $('trend'), x = c.getContext('2d'), W = c.width, H = c.height, K = trendColor;
  x.clearRect(0, 0, W, H); x.fillStyle = K.back; x.fillRect(0, 0, W, H);
  const X = t => 30 + (W - 38) * t / project.total, Yp = p => H - 14 - (H - 28) * (p + 1) / 7, Yk = k => H - 14 - (H - 28) * k / 5;
  x.strokeStyle = K.grid; x.lineWidth = 1;
  for (const p of [0, 2, 4, 6]) { x.beginPath(); x.moveTo(30, Yp(p)); x.lineTo(W - 8, Yp(p)); x.stroke(); }
  x.fillStyle = K.text; x.font = '23px Arial';   /* 畫布縮到約一半顯示，實際約 12 px */ for (const p of [0, 2, 4, 6]) x.fillText(p, 8, Yp(p) + 8);
  for (const k of stationStart) { x.strokeStyle = K.grid; x.beginPath(); x.moveTo(X(k), 6); x.lineTo(X(k), H - 12); x.stroke(); }
  const plot = (key, Y, col, w = 1.6) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); trend.forEach((d, i) => (i ? x.lineTo(X(d.t), Y(d[key])) : x.moveTo(X(d.t), Y(d[key])))); x.stroke(); };
  plot('pa', Yp, K.pa, 1.4); plot('pb', Yp, K.pb, 1.4); plot('p', Yp, K.p, 2.4); plot('kw', Yk, K.kw, 2.4); plot('ups', Yk, K.ups, 2);
  x.strokeStyle = K.now; x.lineWidth = 2; x.beginPath(); x.moveTo(X(T), 4); x.lineTo(X(T), H - 10); x.stroke();
}

// ---------------------------------------------------------------- 面板
const events = timeline.events;
const ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), stations: [...stationBar.children] };
$('cycleTime').textContent = `全程 ${project.total.toFixed(0)} s`;
const checks = project.layoutChecks?.() || [];
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}">${r.ok ? '✓' : '✗'} ${r.name}<span>${r.value ?? ''}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
$('legend').innerHTML = [['氫氣', 'h2'], ['純水', 'water'], ['泥漿／排液', 'slurry'], ['抽真空', 'vac'], ['排放', 'vent'], ['冷卻水', 'cool'], ['直流電力', 'power']]
  .map(([n, k]) => `<span><i style="background:var(--f-${k})"></i>${n}</span>`).join('');
let shown = '', valKey = '';
const fmtClock = s => { const a = Math.max(0, s), m = Math.floor(a / 60), ss = Math.floor(a % 60); return `${s < 0 ? 'T−' : 'T+'}${m}:${String(ss).padStart(2, '0')}`; };
const lampTxt = { green: '<b class="g">運轉</b>', yellow: '<b class="y">待命</b>', redBlink: '<b class="r">維護</b>', red: '<b class="r">維護</b>' };
function updatePanels(T, st) {
  st ||= project.apply(T);
  const act = timeline.activity(T), last = events.filter(e => e.start <= T + 1e-6).at(-1), station = last?.station ?? 0;
  const key = (act.length ? act.map(s => s.action).join('、') : last?.action) + '|' + station;
  if (key !== shown) {
    shown = key;
    const cur = act.filter(s => s.action);
    ui.action.textContent = cur.length ? cur.map(s => s.action).join('、') : last ? last.action : '待命';
    ui.substep.textContent = (cur.length ? cur : [last]).map(s => s?.sub).filter(Boolean).join('；');
    ui.stationName.textContent = `S${station + 1} ${STATIONS[station]}`;
    ui.stations.forEach((b, i) => { b.classList.toggle('active', i === station); b.classList.toggle('done', i < station); });
  }
  // 製程時鐘與縮時倍率
  const s = st.clk.s, dt = .5, rate = (timeline.tracks.clk.sample(Math.min(project.total, T + dt)).s - timeline.tracks.clk.sample(Math.max(0, T - dt)).s) / (2 * dt);
  const v = st.val, ups = st.grid.mains === 'off' ? Math.max(0, PROC.loadKw - st.fc.kw) : 0;
  const vk = [fmtClock(s), rate.toFixed(0), ...['A', 'B'].flatMap(k => [v[k].P.toFixed(2), v[k].T.toFixed(1), Math.round(v[k].fuel * 100), st[k].lamp]), v.buf.P2.toFixed(2), st.fc.kw.toFixed(2), st.fc.h2.toFixed(0), ups.toFixed(1), st.grid.mains].join('|');
  if (vk !== valKey) {
    valKey = vk;
    $('clockProc').textContent = fmtClock(s); $('clockRate').textContent = rate > 1.5 ? `縮時 ×${rate.toFixed(0)}` : '實時 ×1';
    const row = k => `<tr><th>槽 ${k}</th><td>${lampTxt[st[k].lamp] || ''}</td><td>${v[k].P.toFixed(2)}</td><td>${v[k].T.toFixed(1)}</td><td><span class="bar"><i style="width:${Math.round(v[k].fuel * 100)}%"></i></span>${Math.round(v[k].fuel * 100)}%</td></tr>`;
    $('vals').innerHTML = `<table><tr><th></th><th>狀態</th><th>barg</th><th>°C</th><th>燃料</th></tr>${row('A')}${row('B')}</table>
      <div class="kv"><span>緩衝桶</span><b>${v.buf.P2.toFixed(2)} barg</b><span>氫氣流量</span><b>${st.fc.h2.toFixed(0)} L/min</b>
      <span>燃料電池</span><b class="${st.fc.kw > .1 ? 'g' : ''}">${st.fc.kw.toFixed(2)} kW</b><span>UPS 承擔</span><b class="${ups > .1 ? 'r' : ''}">${ups.toFixed(1)} kW</b>
      <span>市電</span><b class="${st.grid.mains === 'on' ? 'g' : 'r'}">${st.grid.mains === 'on' ? '正常' : '中斷'}</b><span>廢液桶</span><b>${Math.round(st.ibc.level * 1000)} L</b></div>`;
  }
  // P&ID 用到泵、閥的 on 旗標，不在上面的 vk 裡，每格比對自己的 key
  updatePid(st);
  drawTrend(T);
  // 槽內相機跟著運轉中的槽
  const k = st.B.out && !st.A.out ? 'B' : 'A'; if (k !== camKey) { camKey = k; aimTankCam(k); }
}
// 簡化 P&ID：流動中的管線亮起
let pidKey = '';
function updatePid(st) {
  const on = { A: st.A.out && st.A.rate > .02, B: st.B.out && st.B.rate > .02, fc: st.fc.h2 > .5, vac: st.vacPump.on > .5, vent: (st.A.vent && st.A.P > .03) || (st.B.vent && st.B.P > .03), water: st.peri.on > .5, drain: st.drainPump.on > .5, pw: st.fc.kw > .05 };
  const key = Object.values(on).map(v => (v ? 1 : 0)).join('') + '|' + st.A.lamp + '|' + st.B.lamp;
  if (key === pidKey) return;
  pidKey = key;
  for (const [id, v] of Object.entries(on)) document.querySelectorAll(`#pid [data-f="${id}"]`).forEach(e => e.classList.toggle('on', !!v));
  document.querySelectorAll('#pid [data-lamp]').forEach(e => { e.dataset.state = st[e.dataset.lamp].lamp; });
}

// ---------------------------------------------------------------- 播放列
const player = createPlayer({
  total: project.total,
  apply: T => project.apply(T),
  events: events.map(e => ({ time: e.start, label: `S${e.station + 1} · ${e.action}` })),
  onChange: (T, st) => { updatePanels(T, st); stage.invalidate?.(true); },
});

function render() {
  if (stage.quality === 'medium') stage.lights.sun.shadow.normalBias = 8;   // 中畫質的陰影貼圖減半（一格約 7 mm），不加大偏移，百葉與鰭片附近會有斑駁的假陰影；每格檢查，自動降級時也會套用
  workspace.renderCamera({ renderer, scene, camera: tankCam, title: `產氫桶 ${camKey} 內部（透視示意）`, result: ui.action.textContent, marks: { time: player.T } });
  workspace.renderOverview(renderer, scene, stage.render);
}

applyDisplay();
setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true);
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
routingLegend();
$('loading').classList.add('hide');
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(); return changed; }, { render });

exposeSim({ seekTo: player.seekTo, setView, views: Object.keys(VIEWS).filter(v => v !== 'electrical'), total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart, project });

// ---------------------------------------------------------------- 錄影（?movie）
if (qp.has('movie')) {
  const { installMovie } = await import('@core/movie/movie.js');
  let movieTime = 0;
  const movieOffsets = [[3300, 2300, 3600], [-1400, 1050, 2300], [-1100, 850, 1800], [1250, 900, 1800], [-1400, 1100, 2200], [-1400, 750, -1700], [-1250, 1100, 1900], [-1300, 1200, -1900]];
  installMovie({
    project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)),
    title: document.querySelector('.brand .title')?.textContent || document.title,
    scene, renderer, camera, controls, render, setView, total: project.total,
    steps: timeline.events.map(e => ({ ...e, offset: movieOffsets[e.station] || movieOffsets[0] })),
    sample: t => { movieTime = t; const st = project.apply(t); updatePanels(t, st); },
    // 錄影取樣不推進 player.T；焦點必須讀當次 sample 的時間。
    focus: () => {
      const s = timeline.sample(movieTime);
      if (s.op.hold) { const c = s[s.op.hold]; return V3(c.x, c.y + 180, c.z); }
      if (s.op.hand !== 'none' || s.op.moving) return V3(s.op.x, 1300, s.op.z);
      if (movieTime < 7) return V3(RACK.x, 950, RACK.z);
      if (movieTime >= project.t.t3 && movieTime < project.t.t4) return V3(RX.B.x, 1100, RX.B.z);
      return V3(-150, 1200, 200);
    },
    offset: [-1300, 1100, 2000],
  });
}
