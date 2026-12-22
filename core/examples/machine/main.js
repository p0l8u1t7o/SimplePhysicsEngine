// 設計資料範例的網頁：?recipe=ng 換配方、?view=pick 指定視角、?pause 不自動播放。
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { createProject, RECIPES, STATIONS } from './project.js';
import { probe } from './probe.js';

const qp = new URLSearchParams(location.search), $ = id => document.getElementById(id), canvas = $('c');
const recipe = RECIPES.some(r => r.id === qp.get('recipe')) ? qp.get('recipe') : RECIPES[0].id;
const stage = createStage({ canvas, look: 'cell', extent: { center: [100, 700, -200], radius: 1800 }, camera: { near: 5, far: 30000 }, controls: { minDistance: 200, maxDistance: 12000 } });
const { renderer, scene, camera, controls } = stage, project = createProject({ scene, recipe }), { timeline, steps, stationStart } = project;
const workspace = createViewerWorkspace({ camera, controls, canvas, resize: stage.resize, onFocus: () => stage.cancelTween() });

const VIEWS = { iso: [[1500, 2000, 2300], [100, 850, -150]], pick: [[-700, 1500, 900], [0, 950, -100]], camera: [[-1100, 1250, 700], [-400, 1000, 0]], top: [[100, 3800, -190], [100, 0, -200]] };
function setView(name, instant = false) {
  const v = VIEWS[name]; if (!v) return; workspace.stopFollowing(); stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => { b.onclick = () => setView(b.dataset.view); });

STATIONS.forEach((name, i) => { const b = document.createElement('button'); b.className = 'st'; b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`; b.onclick = () => player.seekTo(stationStart[i]); $('stations').appendChild(b); });
for (const r of RECIPES) $('recipe').add(new Option(r.name, r.id, false, r.id === recipe));
$('recipe').onchange = e => { const u = new URL(location.href); u.searchParams.set('recipe', e.target.value); location.href = u; };
$('count').textContent = `${steps.length} 步`; $('cycleTime').textContent = `節拍 ${project.total.toFixed(1)} s`;
const rows = steps.map(s => {
  const li = document.createElement('li'), b = document.createElement('b'), sub = document.createElement('span');
  b.textContent = `${s.start.toFixed(2)} s　${s.label}`; sub.textContent = `${s.dur.toFixed(2)} s：${s.basis}${s.external.length ? `（外部訊號 ${s.external.join('、')}）` : ''}`;
  li.append(b, sub); li.onclick = () => player.seekTo(s.start); $('steps').appendChild(li); return li;
});
for (const c of project.layoutChecks()) { const li = document.createElement('li'), v = document.createElement('span'); li.className = c.ok ? 'ok' : 'ng'; li.textContent = `${c.ok ? '✓' : '✗'} ${c.name}`; v.textContent = c.value; li.appendChild(v); $('checks').appendChild(li); }

const player = createPlayer({
  total: project.total, apply: project.apply, events: timeline.events.map(e => ({ time: e.start, label: e.action })),
  onChange: T => { steps.forEach((s, i) => rows[i].classList.toggle('on', T >= s.start && T < s.start + s.dur)); stage.invalidate(true); },
});
// 相機視窗：CAM1 的實際視野（光軸與視角來自 machine.json 的參數）
const cam = project.items.get('CAM1').inst;
function render() { workspace.renderCamera({ renderer, scene, camera: cam.camera, aspect: cam.aspect, title: '上視相機（CAM1）' }); workspace.renderOverview(renderer, scene); }
setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true); $('loading').classList.add('hide');
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(); return changed; }, { render });
exposeSim({ seekTo: player.seekTo, setView, views: VIEWS, total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart, project });
window.machineProbe = probe;
