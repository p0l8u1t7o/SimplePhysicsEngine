// 主程式：舞台（core/ui/stage.js）＋播放列（core/ui/player.js）＋共用版面（core/ui/viewer-workspace.js）＋本站的視角、區段與面板。
// 場景與每個時間點的狀態全部來自 project.js，與 core 統一檢查用的是同一份。
// 網址參數：?size=600（600×600 用 FOUP）、?ng=dim（殼體尺寸 NG）、?ng=leak（成品氣密 NG）、?ng=aoi（成品外觀 NG）；和 project.json 的 variants 相同。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { batchScene } from '@core/ui/draw-batch.js';
import { createArrivalGate } from '@core/anim/arrival.js';
import { createProject, STATIONS } from './project.js';
import { ARRIVAL } from './sequence.js';
import { SPEC, val, PARAM_ROWS } from './spec.js';

const qp = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const params = { size: qp.get('size') === '600' ? '600' : '510', ng: ['dim', 'leak', 'aoi'].includes(qp.get('ng')) ? qp.get('ng') : '' };

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [6400, 900, 2900], radius: 11500 }, camera: { near: 20, far: 90000 },
  controls: { minDistance: 300, maxDistance: 45000 }, quality: 'auto', ao: { radius: 160 },
});
const { renderer, scene, camera, controls } = stage;
const project = await createProject({ scene, ...params });
const { timeline, layout: L, plan: Q } = project;
dressScene(scene, { surfaces: stage.quality !== 'low' });

const center = o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize, getFocus: () => center(project.focusTarget()), focusOffset: [-1500, 1500, 2300],
  onFocus: () => { stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});
installShell({ stage });
const batch = qp.get('batch') === '0' ? null : batchScene(scene);

// ---------------------------------------------------------------- 視角：[相機位置, 注視點]
const px = L.P(3);
const VIEWS = {
  iso: [[-2600, 11200, 17800], [6500, 0, 2300]],
  top: [[6400, 21500, 2950], [6400, 0, 2900]],
  molding: [[-6300, 4500, 3000], [900, 800, -500]],
  cleaning: [[6300, 5000, -8200], [10600, 600, 200]],
  assembly: [[7300, 4900, 13300], [10250, 800, 5700]],
  test: [[-700, 4300, 11600], [4300, 800, 6500]],
  operator: [[px - 2250, 2500, 3250], [px - 550, 850, 5600]],
};
const ZVIEW = ['molding', 'cleaning', 'assembly', 'test']; let activeView = '', zone = 0, key = '', key2 = '';
function setView(name, instant = false) {
  const v = VIEWS[name]; if (!v) return;
  activeView = name; if (ZVIEW.includes(name)) zone = ZVIEW.indexOf(name); else if (name === 'operator') zone = 2; workspace.stopFollowing(); stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name)); key = key2 = ''; updatePanels(player.T);
}
document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------------------------------------------------------------- 3D 標籤：全景只顯示主要設備，靠近某一段時才顯示該段的工站
const V3 = (...a) => new THREE.Vector3(...a);
const label = (html, pos, zone, priority = 1) => stage.addLabel(html, () => { if (activeView !== ZVIEW[zone] && (priority < 2 || !['iso', 'top', ''].includes(activeView))) return null; return typeof pos === 'function' ? pos() : pos; }, '', { anchor: 'above', priority });
const st = (k, h) => V3(L.st[k].pos[0], h, L.st[k].pos[2]), N = L.line;
label('殼體射出機（示意）', V3(1200, 2550, -2650), 0, 3); label('門射出機（示意）', V3(4600, 1850, 2400), 0, 2); label('去澆口', st('degS', 1500), 0); label('冷卻整形治具 ×3', st('coolS1', 1450), 0); label('殼體尺寸與外觀檢測', V3(L.st.measS.pos[0] - 1150, 1800, 50), 0); label('NG 料車', st('ngS', 1350), 0); label('門冷卻架', V3(L.st.coolD0.pos[0] + L.coolIn, 1450, L.st.coolD0.pos[2]), 0);
label('濕洗腔', V3(N.wash, 1550, 0), 1, 2); label('除液腔（風刀）', V3(N.drain, 1550, 0), 1, 1); label('載具穿梭車', () => V3(project.view.state.shuttle.x, 1300, 0), 1); N.dryX.forEach((x, k) => label(`真空乾燥 ${k + 1}`, V3(x, 1450, N.dryZ[k]), 1, k === 3 ? 2 : 1)); label('傳遞窗', V3(N.winX, 1550, N.winZ), 1, 2);
label('齒排安裝', V3(L.P(1), 1500, L.zA), 2); label('翻轉鎖附站', V3(L.P(2), 2350, L.zA), 2, 2); label('墊圈（人工）', V3(L.P(3), 1500, L.zA), 2); label('濾網（人工）', V3(L.P(4), 1500, L.zA), 2); label('RFID', V3(L.P(5), 1500, L.zA), 2); label('合門', V3(L.P(6), 1500, L.zA), 2); label('latch 細件（人工）', V3(L.D.latch, 1300, L.zD), 2); label('門蓋板鎖附', V3(L.D.lock, 1600, L.zD), 2);
label('氣密測試', st('leak', 1500), 3); label('門功能測試', st('func', 1500), 3); label('Load Port 相容測試', V3(L.lp.x, 1650, L.lp.z), 3, 2); label('成品 AOI', V3(L.aoi.mastX, 2720, L.aoi.pos[2]), 3, 2); label('返修台（人工）', st('repair', 1500), 3); label('包裝台（人工）', st('pack', 1550), 3); label('出貨棧板', () => project.view.state.agv.has ? null : V3(L.pallet.x, 1000, L.pallet.z), 3, 2);
for (const [id, R] of Object.entries(project.robots)) label(`${id} ${R.spec.model}`, V3(R.base.pos[0], 2250, R.base.pos[2]), { R1: 0, R2: 0, R3: 2, R4: 2, R5: 2, R6: 3 }[id]);

// ---------------------------------------------------------------- 區段按鈕：跳到這一段第一次動作，並切到該段視角
const stationBar = $('stations'), stationStart = timeline.stationStart;
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i; b.innerHTML = `<span class="idx">Z${i + 1}</span>${name}`;
  b.onclick = () => { setView(ZVIEW[i]); player.seekTo(stationStart[i]); }; stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 側欄：不隨時間變的部分
const VARIANTS = [['510×515 正常', {}], ['600×600 用 FOUP', { size: 600 }], ['殼體尺寸 NG', { ng: 'dim' }], ['成品氣密 NG', { ng: 'leak' }], ['成品外觀 NG', { ng: 'aoi' }]];
$('variants').innerHTML = VARIANTS.map(([name, p]) => { const on = String(p.size ?? 510) === params.size && (p.ng ?? '') === params.ng; return `<a href="?${new URLSearchParams(p)}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${name}</a>`; }).join('');
const TAG = { 公開規格: 'pub', 待確認: 'tbd' }, show = o => o.v === null || o.v === undefined ? '待確認' : `${o.v}${o.unit ? ' ' + o.unit : ''}`;
$('params').innerHTML = PARAM_ROWS.map(([name, f]) => { const o = f(L); return `<tr title="${o.note || ''}"><td>${name}</td><td class="n">${o.v === null ? '—' : show(o)}</td><td><span class="tag ${TAG[o.src] || ''}">${o.src}</span></td></tr>`; }).join('');
const checks = project.layoutChecks();
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}" title="${r.note || ''}">${r.ok ? '✓' : '✗'} ${r.name}<span>${r.value ?? ''}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
$('cycleTime').textContent = `節拍 ${Q.takt.toFixed(0)} s／顆`;
const neck = Q.rows.find(r => r.key === Q.bottleneck), need = o => `<span class="tag tbd">${show(o)}</span>`;
$('capacity').innerHTML = [['設備能力產能', `${(3600 / Q.takt).toFixed(1)} 顆／小時`], ['瓶頸站', `${neck.id} ${neck.name}`], ['日產量目標', need(SPEC.demand.daily)], ['每日工時', need(SPEC.demand.hours)], ['人工站', `${Q.rows.filter(r => r.mode === '人工').length} 站`]].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');

// ---------------------------------------------------------------- 側欄：隨時間更新
const events = timeline.events, ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), stations: [...stationBar.children] };
const idx = [0, 1, 2], firstZone = events.map(e => e.start);
function updatePanels(t) {
  const end = t >= project.total - 1e-6, act = timeline.activity(t).filter(s => s.action), last = events[Math.max(0, firstZone.findLastIndex(x => x <= t + 1e-6))];
  const a = [...act.map(x => x.action), zone, end].join('|');
  if (a !== key) {
    key = a; const mine = act.filter(x => x.station === zone), main = mine.at(-1) ?? act.at(-1), rest = act.filter(x => x !== main);
    ui.action.textContent = main ? main.action : end ? '完成' : last?.action ?? '待命'; ui.stationName.textContent = main ? `Z${main.station + 1} ${STATIONS[main.station]}` : '';
    ui.substep.innerHTML = rest.slice(-4).map(x => `<div><b>Z${x.station + 1}</b> ${x.action}</div>`).join('') + (rest.length > 4 ? `<div>另有 ${rest.length - 4} 個動作同時進行</div>` : '');
    ui.stations.forEach((b, i) => { b.classList.toggle('active', i === zone); b.classList.toggle('done', end); });
  }
  const s = project.view.state, on = k => s['s' + k], made = idx.filter(k => on(k).vis).length, out = idx.filter(k => /^pal/.test(on(k).on)).length, ng = idx.filter(k => ['ngS', 'repair'].includes(on(k).on)).length;
  const now = {}; for (const v of Q.visits) if (v.start <= t && (v.end ?? Infinity) > t) now[v.unit] = (now[v.unit] || 0) + 1;
  const k2 = JSON.stringify([zone, now, made, out, ng]);
  if (k2 !== key2) {
    key2 = k2; $('zoneName').textContent = `Z${zone + 1} ${STATIONS[zone]}`;
    $('units').innerHTML = Q.rows.filter(r => r.zone === zone).map(r => { const n = now[r.key] || 0, w = Math.min(100, 100 * r.per / Q.takt); return `<li class="${n ? 'busy' : ''}${r.key === Q.bottleneck ? ' neck' : ''}"><span class="uid">${r.id}</span><span class="un">${r.name}<em class="${r.mode === '人工' ? 'man' : ''}">${r.mode}</em></span><span class="uv">${r.per > 0 ? r.per.toFixed(0) + ' s' : '—'}</span><i style="width:${w.toFixed(1)}%"></i></li>`; }).join('');
    $('live').innerHTML = [['在製殼體', `${made - out - ng} 個`], ['已上棧板', `${out} 顆`], ['冷卻治具（殼體／門）', `${now.coolS || 0}／${now.coolD || 0} 工位`], ['乾燥腔使用', `${now.dry || 0}／${val(SPEC.z2.dryN)} 腔`]].map(([x, y]) => `<dt>${x}</dt><dd>${y}</dd>`).join('');
    const alarm = on(1).on === 'ngS' ? '第 2 個殼體尺寸 NG：進 NG 料車，不進清洗' : on(1).on === 'repair' ? `第 2 顆成品${params.ng === 'aoi' ? '外觀' : '氣密'} NG：進返修台，不進包裝` : ''; $('alarm').hidden = !alarm; $('alarm').textContent = alarm;
  }
}

// ---------------------------------------------------------------- 播放列；到位閘門：開模、升降台、托盤、Load Port 沒到位時時間不前進，規則在 sequence.js 的 INTERLOCKS
// 流程將近一小時，多數時間在等射出、冷卻與乾燥：手臂都沒動作時自動快轉（可取消），時間軸仍是真實秒數
const arms = []; for (const s of Object.keys(project.robots).flatMap(id => timeline.tracks[id].steps).filter(s => s.dur > 0).map(s => [s.start, s.start + s.dur]).sort((a, b) => a[0] - b[0])) { const q = arms.at(-1); if (q && s[0] <= q[1] + 2) q[1] = Math.max(q[1], s[1]); else arms.push([...s]); }
const SKIP = 6, skipping = t => $('skip').checked && !arms.some(([a, b]) => t >= a - 1 && t < b);
let state = project.view.state;
const gate = createArrivalGate({ ...ARRIVAL, total: project.total, error: () => ({ interlock: project.interlocks(state).length }), blocked: e => e.interlock > 0, step: () => ({ start: 0, dur: project.total }), sample: t => { state = project.apply(t); }, timeoutText: '互鎖未解除 · 請檢查設備到位訊號' });
const player = createPlayer({
  total: project.total, speeds: [1, 60, 1], speed: 10,
  advance: (t, dt) => { if (!skipping(t)) return gate.advance(t, dt); const next = arms.find(([a]) => a - 1 > t)?.[0] ?? project.total; return gate.advance(t, Math.max(dt, Math.min(dt * SKIP, next - 1 - t))); },
  apply: (t, { seek } = {}) => { if (seek) gate.reset(); state = project.apply(t); return state; },
  events: events.map(e => ({ time: e.start, label: `Z${e.station + 1} · ${e.action}` })),
  onChange: t => { updatePanels(t); stage.invalidate(true); },
});

// 殼體量測站的相機（虛擬畫面，預設收起）與主畫面
const frame = () => {
  scene.updateMatrixWorld(true);
  const fin = state.R6.zone === 'aoi' || (activeView === ZVIEW[3] && !state.measS.scan);
  workspace.renderCamera({ renderer, scene, camera: (fin ? project.z4.aoi : project.z1.measS).cam.camera, title: fin ? '成品 AOI 相機（虛擬）' : '殼體檢測相機（虛擬）', result: fin ? (state.aoi.shot ? '取像中' : state.aoi.ng ? 'NG' : '待料') : state.measS.scan ? '掃描中' : state.measS.aoi ? '外觀檢測中' : '待料', marks: { time: player.T } });
  workspace.renderOverview(renderer, scene, stage.render);
};
const render = () => batch ? batch.draw(frame) : frame();

setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true);
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
$('loading').classList.add('hide');
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(); return changed; }, { render });
exposeSim({ seekTo: player.seekTo, setView, views: VIEWS, total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart, project });

// ---------------------------------------------------------------- 錄影（?movie）
if (qp.has('movie')) {
  const { installMovie } = await import('@core/movie/movie.js');
  installMovie({
    project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)), title: document.querySelector('.brand .title')?.textContent || document.title,
    scene, renderer, camera, controls, render, setView, total: project.total, steps: timeline.events, targetSeconds: 180,
    sample: t => { state = project.apply(t); updatePanels(t); }, focus: () => center(project.focusTarget()), offset: [-1900, 1800, 3000],
  });
}
