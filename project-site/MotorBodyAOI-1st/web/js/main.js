// 主程式：舞台（core/ui/stage.js）＋播放列（core/ui/player.js）＋共用版面與相機視窗（core/ui/viewer-workspace.js）＋本站的視角、站別與面板。
// 場景與每個時間點的狀態全部來自 project.js，與 core 統一檢查用的是同一份。?mode=cover 切到端蓋（既有流程）。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { dressScene } from '@core/ui/dress.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { createProject, STATIONS, MODES } from './project.js';
import { NEW_CAMERAS, NEW_LIGHTS, SEGMENTS, RIGS } from './body-optics.js';
import { INPUT, INDEX, FLIP, OUT, COVER_MODULE, DOCK, TABLE, H_PRESENT } from './layout.js';

const qp = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const mode = (qp.get('recipe') ?? qp.get('mode')) === 'cover' ? 'cover' : 'body';

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [0, 900, 0], radius: 2400 },
  camera: { near: 5, far: 30000 },
  controls: { minDistance: 200, maxDistance: 12000 },
  quality: 'auto',
});
const { renderer, scene, camera, controls } = stage;
// ?edit=1：3D工作室的「編輯」分頁用；發布時這一行會變成 null（core/tools/dev-only.mjs）。做不到的動作列給編輯器看，不擋載入
const editor = qp.has('edit') ? (await import('@core/edit/editor.js'))?.createEditor({ qp }) : null;
const project = createProject({ scene, mode, strict: !editor });
dressScene(scene, { surfaces: stage.quality !== 'low' });   // 倒角與表面細節：只影響畫面，檢查與 CAD 不變；手機（low）只做倒角
const { timeline, stationStart, parts, optics } = project;

let curT = 0;
// ---------------------------------------------------------------- 共用版面：焦點追隨目前在手臂上的工件
const heldPart = () => {
  const k = Math.max(project.heldBy('R1', curT), project.heldBy('R2', curT)); if (k >= 0) return parts[k].mesh;
  return parts.find(p => p.mesh.visible)?.mesh ?? null;
};
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize,
  getFocus: () => { const m = heldPart(); return m ? new THREE.Vector3().setFromMatrixPosition(m.matrixWorld) : new THREE.Vector3(INDEX.c[0], TABLE + 200, INDEX.c[1]); },
  focusOffset: [-600, 450, 900],
  onFocus: () => { stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});
installShell({ stage });   // 工具列的主題按鈕；3D 背景跟著換

// ---------------------------------------------------------------- 視角：[相機位置, 注視點]
const VIEWS = {
  iso: [[-2300, 2500, 3100], [0, 900, 0]],
  input: [[-1250, 1800, 1750], [-950, 950, 300]],
  st3: [[-1500, 1700, 250], [-560, 1100, -400]],
  index: [[380, 1790, 1100], [INDEX.c[0], 950, INDEX.c[1] - 120]],
  st4: [[1500, 1700, 250], [520, 1100, -400]],
  out: [[1900, 1600, 1300], [1000, 950, 200]],
  top: [[0, 4600, 10], [0, 0, 0]],
  // 取像對照的配圖（簡報用）：從上方斜看台面支撐架上的相機（兩台相機不重疊）
  'map-st3': [[-900, 2500, 250], [-580, 1000, -400]],
  'map-st4': [[1350, 2400, -250], [500, 1000, -400]],
};
function setView(name, instant = false) {
  const v = VIEWS[name]; if (!v) return;
  const mapview = name.startsWith('map-');   // 取像對照配圖：藏起面板與相機小窗，3D 畫面占滿
  if (document.body.classList.contains('mapview') !== mapview) { document.body.classList.toggle('mapview', mapview); dispatchEvent(new Event('resize')); }
  workspace.stopFollowing();
  stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------------------------------------------------------------- 模式切換（重新載入頁面）
document.querySelectorAll('[data-mode]').forEach(b => {
  b.classList.toggle('on', b.dataset.mode === mode);
  b.onclick = () => { const u = new URL(location.href); if (b.dataset.mode === 'cover') u.searchParams.set('mode', 'cover'); else u.searchParams.delete('mode'); location.href = u; };
});

// ---------------------------------------------------------------- 3D 標籤
const label = (html, p, priority = 0) => stage.addLabel(html, p, '', { anchor: 'above', priority });
label('雙入料＋CCD1／CCD2', new THREE.Vector3(INPUT.gantryX, INPUT.gantryY + 110, INPUT.gantryZ[1]), 2);
label('分度台', new THREE.Vector3(INDEX.c[0], INDEX.nestTop + 60, INDEX.c[1] + INDEX.plateR), 2);
label('翻轉站', new THREE.Vector3(FLIP.base[0], FLIP.beamY + 110, FLIP.base[1]), 1);
label('Pass', new THREE.Vector3(OUT.x[1] - 150, OUT.top + 40, OUT.pass.z), 1);
label('NG', new THREE.Vector3(OUT.x[1] - 150, OUT.top + 40, OUT.ng.z), 1);
label('換爪區', new THREE.Vector3(DOCK.R1.x, DOCK.R1.y + 60, DOCK.R1.z[0]), 0);
label('換爪區', new THREE.Vector3(DOCK.R2.x, DOCK.R2.y + 60, DOCK.R2.z[0]), 0);
label('既有端蓋模組', new THREE.Vector3(...COVER_MODULE.M1.cam).add(new THREE.Vector3(0, 120, 0)), 0);
label('既有端蓋模組', new THREE.Vector3(...COVER_MODULE.M2.cam).add(new THREE.Vector3(0, 120, 0)), 0);
label('站 3（新增 2 台）', new THREE.Vector3(-570, H_PRESENT + 200, -420), 2);
label('站 4（新增 2 台）', new THREE.Vector3(510, H_PRESENT + 200, -400), 2);
// 本體模式：每台新增相機的編號、感光元件與負責的面（取像對照）
if (mode !== 'cover') for (const c of NEW_CAMERAS) label(`${c.id}｜${c.sensor.replace('MP', ' MP')}｜面 ${c.faces.join('、')}`, new THREE.Vector3(RIGS[c.id].at[0], RIGS[c.id].focusY - c.wd - 40, RIGS[c.id].at[1]), 2);

// ---------------------------------------------------------------- 站別按鈕
const stationBar = $('stations');
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i;
  b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`; b.onclick = () => player.seekTo(stationStart[i]);
  stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 面板
const events = timeline.events;
const ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), stations: [...stationBar.children] };
$('modeName').textContent = MODES[mode];
$('cycleTime').textContent = `穩態節拍 ${project.ct.toFixed(1)} s`;
const checks = project.layoutChecks?.() || [];
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}">${r.ok ? '✓' : '✗'} ${r.name}<span>${r.value ?? ''}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
$('newCams').innerHTML = NEW_CAMERAS.map(c => `<tr data-cam="${c.id}"><td>${c.id}</td><td>${c.sensor}</td><td>${c.lens.split('＋')[0]}</td><td>${c.faces.join('、')}（${c.segs.length} 個姿態）</td></tr>`).join('');
// 拍攝姿態與亮度（每個姿態、每張的亮度序列；同一停的多張用「／」）
const strobe = project.strobe ?? [];
$('poses').innerHTML = SEGMENTS.map(s => { const q = strobe.find(x => x.seg === s.id); return `<tr data-seg="${s.id}"><td>${s.id}</td><td>${s.rig}</td><td>${s.faces.join('、')}</td><td>${q ? q.steps.map(x => `${x.bright}%`).join('／') : '—'}</td></tr>`; }).join('');
const poseRows = [...document.querySelectorAll('#poses tr')];
$('newLights').innerHTML = NEW_LIGHTS.map(l => `<tr><td>${l.name}</td><td>${l.qty}</td><td>${l.use}</td></tr>`).join('');
const camRows = [...document.querySelectorAll('#newCams tr')];
let shown = '';
// 兩站各一條拍攝軌（可能同時拍）
const shotSegs = T => { const s = timeline.sample(T); return [s.shot3.seg, s.shot4.seg].filter(Boolean); };
function updatePanels(T) {
  const act = timeline.activity(T).filter(s => s.action), last = events.filter(e => e.start <= T + 1e-6).at(-1), station = last?.station ?? 0;
  const segs = shotSegs(T), seg = segs.join(',');
  const key = act.map(s => s.action).join('、') + '|' + station + '|' + seg + '|' + (T >= project.total - 1e-6);
  if (key === shown) return; shown = key;
  ui.action.textContent = act.length ? [...new Set(act.map(s => s.action))].join('、') : T >= project.total - 1e-6 ? '完成' : '待命';
  ui.substep.textContent = act.map(s => s.sub).filter(Boolean).join('、');
  ui.stationName.textContent = `S${station + 1} ${STATIONS[station]}`;
  ui.stations.forEach((b, i) => { b.classList.toggle('active', i === station); b.classList.toggle('done', i < station || T >= project.total - 1e-6); });
  for (const r of camRows) r.classList.toggle('on', segs.some(x => NEW_CAMERAS.find(c => c.id === r.dataset.cam)?.segs.includes(x)));
  for (const r of poseRows) r.classList.toggle('on', segs.includes(r.dataset.seg));
}

// ---------------------------------------------------------------- 播放列
const player = createPlayer({
  total: project.total,
  apply: T => project.apply(T),
  events: events.map(e => ({ time: e.start, label: `S${e.station + 1} · ${e.action}` })),
  onChange: T => { curT = T; updatePanels(T); stage.invalidate(true); },
});

// ---------------------------------------------------------------- 相機視窗：拍攝中的新增相機（本體）；端蓋模式看既有模組
// 小窗顯示哪一段只由時間決定（不記上一次看過的相機，連播與跳播結果相同）：
// 拍攝中取最早開始的那一段（兩站同時拍時維持先開始的那台）；沒有拍攝時顯示下一段要用的相機，之後沒有就第一台
const shotTracks = [timeline.tracks.shot3, timeline.tracks.shot4];
const shotList = shotTracks.flatMap(t => t.steps.filter(s => s.end.seg)).sort((a, b) => a.start - b.start);
function viewSeg(T) {
  const cur = shotTracks.map(t => t.at(T).step).filter(s => s?.end.seg).sort((a, b) => a.start - b.start);
  if (cur.length) return { seg: cur[0].end.seg, active: true };
  return { seg: shotList.find(s => s.start > T)?.end.seg ?? null, active: false };
}
const coverCam = new THREE.PerspectiveCamera(30, 1.3, 20, 6000);
function render() {
  const { seg: viewed, active } = viewSeg(player.T), seg = active ? viewed : null;
  if (mode === 'body') {
    const id = NEW_CAMERAS.find(c => c.segs.includes(viewed))?.id ?? NEW_CAMERAS[0].id;
    const u = optics.units[id], s = SEGMENTS.find(x => x.id === seg);
    workspace.renderCamera({ renderer, scene, camera: u.viewCam, title: `${id} ${RIGS[id].name}`, result: s ? `拍攝中：${s.name}` : '待拍', marks: { time: player.T }, aspect: u.dv.fovW / u.dv.fovH });
  } else {
    const mk = viewed === 'M2' ? 'M2' : 'M1', M = COVER_MODULE[mk];
    coverCam.position.set(...M.cam); coverCam.lookAt(...M.present);
    workspace.renderCamera({ renderer, scene, camera: coverCam, title: `既有端蓋檢測模組 ${mk}（示意）`, result: seg ? '拍攝中' : '待拍', marks: { time: player.T } });
  }
  workspace.renderOverview(renderer, scene, stage.render);
}

setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true);
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
// ?clip：錄拍攝動畫片段（tools/face-clips.mjs，評估簡報用）——藏起面板、站別列、相機小窗與 3D 標籤，畫面占滿
if (qp.has('clip')) { document.body.classList.add('mapview', 'clipview'); dispatchEvent(new Event('resize')); }
$('loading').classList.add('hide');
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(); return changed; }, { render });

exposeSim({ seekTo: player.seekTo, setView, views: VIEWS, total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart, project });
editor?.attach({ stage, project, player, canvas });

// ---------------------------------------------------------------- 錄影（?movie）
if (qp.has('movie')) {
  const { installMovie } = await import('@core/movie/movie.js');
  installMovie({
    project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)),
    title: document.querySelector('.brand .title')?.textContent || document.title,
    scene, renderer, camera, controls, render, setView, total: project.total, steps: timeline.events,
    sample: t => { curT = t; project.apply(t); updatePanels(t); },   // curT 給 heldPart：錄影時焦點才會跟工件
    focus: () => { const m = heldPart(); return m ? new THREE.Vector3().setFromMatrixPosition(m.matrixWorld) : new THREE.Vector3(INDEX.c[0], TABLE + 200, INDEX.c[1]); },
    offset: [-900, 800, 1200],
  });
}
