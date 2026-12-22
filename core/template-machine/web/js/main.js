// 主程式：舞台、播放列、共用版面與面板。場景與動作全部來自 machine.json（project.js 編譯），和 core 統一檢查用的是同一份。
// ?recipe= 換配方、?view= 指定視角、?pause 不自動播放；?edit=1 由 3D工作室的「編輯」分頁使用。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { dressScene } from '@core/ui/dress.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { createProject, RECIPES, STATIONS } from './project.js';

const qp = new URLSearchParams(location.search), $ = id => document.getElementById(id), canvas = $('c');
const recipe = RECIPES.some(r => r.id === qp.get('recipe')) ? qp.get('recipe') : RECIPES[0]?.id;
const stage = createStage({ canvas, look: 'workshop', extent: { center: [0, 700, 0], radius: 5000 }, camera: { near: 5, far: 60000 }, controls: { minDistance: 200, maxDistance: 25000 }, quality: 'auto' });
const { renderer, scene, camera, controls } = stage;
const editor = qp.has('edit') ? (await import('@core/edit/editor.js'))?.createEditor({ qp }) : null;   // 發布時會變成 null（core/tools/dev-only.mjs）
const project = createProject({ scene, recipe, strict: !editor }), { timeline } = project;
dressScene(scene, { surfaces: stage.quality !== 'low' });
const workspace = createViewerWorkspace({ camera, controls, canvas, resize: stage.resize, onFocus: () => stage.cancelTween() });
installShell({ stage });

// ---------------------------------------------------------------- 視角：依設備的範圍自動取景；要固定視角時改成 [相機位置, 注視點]
const box = [...project.items.values()].reduce((b, it) => b.expandByObject(it.root), new THREE.Box3());
if (box.isEmpty()) box.set(new THREE.Vector3(-1500, 0, -800), new THREE.Vector3(1500, 1500, 800));
const c = box.getCenter(new THREE.Vector3()), R = Math.max(1500, box.getSize(new THREE.Vector3()).length()), at = (x, y, z) => [[c.x + x * R, c.y + y * R, c.z + z * R], c.toArray()];
const VIEWS = { iso: at(-.75, .75, .95), front: at(0, .35, 1.25), side: at(1.25, .35, 0), top: at(0, 1.5, .002) };
function setView(name, instant = false) {
  const v = VIEWS[name]; if (!v) return; workspace.stopFollowing(); stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => { b.onclick = () => setView(b.dataset.view); });

// ---------------------------------------------------------------- 站別、配方與面板
const events = timeline.events, start = STATIONS.map((_, k) => events.find(e => e.station === k)?.start ?? 0), stationBar = $('stations');
STATIONS.forEach((name, i) => { const b = document.createElement('button'), n = document.createElement('span'); b.className = 'st'; n.className = 'idx'; n.textContent = `S${i + 1}`; b.append(n, name); b.onclick = () => player.seekTo(start[i]); stationBar.appendChild(b); });
if (RECIPES.length > 1) { for (const r of RECIPES) $('recipe').add(new Option(r.name, r.id, false, r.id === recipe)); $('recipeCard').hidden = false; $('recipe').onchange = e => { const u = new URL(location.href); u.searchParams.set('recipe', e.target.value); location.href = u; }; }
$('cycleTime').textContent = events.length ? `節拍 ${project.total.toFixed(1)} s` : '還沒有排動作';
const checks = project.layoutChecks();
for (const r of checks) { const li = document.createElement('li'), v = document.createElement('span'); li.className = r.ok ? 'ok' : 'ng'; li.textContent = `${r.ok ? '✓' : '✗'} ${r.name}`; v.textContent = r.value ?? ''; li.append(v); $('checks').append(li); }
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
let shown = '';
function updatePanels(T) {
  const act = timeline.activity(T).filter(s => s.action), station = events.filter(e => e.start <= T + 1e-6).at(-1)?.station ?? 0, text = act.map(s => s.action).join('、') || (events.length && T >= project.total - 1e-6 ? '完成' : '待命');
  if (text + station === shown) return; shown = text + station; $('action').textContent = text; $('substep').textContent = act.map(s => s.sub).filter(Boolean).join('、'); $('stationName').textContent = STATIONS[station] ? `S${station + 1} ${STATIONS[station]}` : '';
  [...stationBar.children].forEach((b, i) => b.classList.toggle('active', i === station));
}
const player = createPlayer({ total: project.total, apply: project.apply, events: events.map(e => ({ time: e.start, label: e.action })), onChange: T => { updatePanels(T); stage.invalidate(true); } });

// ---------------------------------------------------------------- 相機視窗：場景裡第一台相機的實際視野
const cam = [...project.items.values()].find(it => it.inst.camera);
function render() { if (cam) workspace.renderCamera({ renderer, scene, camera: cam.inst.camera, aspect: cam.inst.aspect, title: cam.name }); workspace.renderOverview(renderer, scene, stage.render); }

setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true);
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
$('loading').classList.add('hide');
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(); return changed; }, { render });
exposeSim({ seekTo: player.seekTo, setView, views: VIEWS, total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart: start, project });
editor?.attach({ stage, project, player, canvas });

// ---------------------------------------------------------------- 錄影（?movie）
if (qp.has('movie')) {
  const { installMovie } = await import('@core/movie/movie.js');
  installMovie({ project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)), title: document.querySelector('.brand .title')?.textContent || document.title,
    scene, renderer, camera, controls, render, setView, total: project.total, steps: events.length ? events : [{ start: 0, dur: project.total, action: '全景', station: 0 }], sample: t => { project.apply(t); updatePanels(t); }, focus: () => c.clone(), offset: [-900, 800, 1200] });
}
