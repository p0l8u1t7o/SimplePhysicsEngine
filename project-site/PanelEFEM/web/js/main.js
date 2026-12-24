// 主程式：舞台（core/ui/stage.js）＋播放列（core/ui/player.js）＋共用版面（core/ui/viewer-workspace.js）＋本站的視角、站別與面板。
// 場景與每個時間點的狀態全部來自 project.js，與 core 統一檢查用的是同一份。
// 網址參數：?size=600（600×600 面板）、?warp=3｜12（翹曲 ±mm）、?slots=6（6 槽／50 mm）；和 project.json 的 variants 相同。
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
import { SPEC, val, PARAM_ROWS, warpCases, warpAllow } from './spec.js';

const qp = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const params = { size: qp.get('size') === '600' ? '600' : '510', slots: qp.get('slots') === '6' ? 6 : 12, warp: [3, 12].includes(+qp.get('warp')) ? +qp.get('warp') : 0 };

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [300, 900, 0], radius: 3000 }, camera: { near: 5, far: 40000 },
  controls: { minDistance: 120, maxDistance: 15000 }, quality: 'auto', ao: { radius: 60 },
});
const { renderer, scene, camera, controls } = stage;
const project = await createProject({ scene, ...params });
const { timeline, stationStart, layout: L, plan: Q } = project;
dressScene(scene, { surfaces: stage.quality !== 'low' });

const center = o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize, getFocus: () => center(project.focusTarget()), focusOffset: [-900, 900, -1500],
  onFocus: () => { stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});
installShell({ stage });
const batch = qp.get('batch') === '0' ? null : batchScene(scene);

// ---------------------------------------------------------------- 視角：[相機位置, 注視點]
const slotView = () => {                                                    // FOUP 槽內特寫：從介面板內側斜看目前這一槽的 fork 與上下面板
  const s = project.view.state, right = s.robot.x > 0 && s.robot.th < 45, x = L.lpX[right ? 1 : 0], k = project.view.slot ?? 0, y = L.lpH + L.foup.slotY(k);
  return [[x + 60, y + 70, 420], [x - 20, y - 10, -140]];
};
const VIEWS = {
  iso: [[-3000, 2650, -3900], [200, 1000, -100]],
  front: [[300, 1500, -5000], [300, 1050, 0]],
  top: [[300, 6600, 60], [300, 0, 70]],
  robot: [[-2150, 2150, 900], [250, 960, 520]],
  slot: slotView,
  aligner: [[2350, 1900, -650], [L.aligner.x - 80, 1080, L.aligner.z]],
  agv: [[-1900, 1650, -2700], [-250, 850, -700]],
};
let activeView = '';
const roof = []; scene.traverse(o => { if (o.isMesh && o.name.startsWith('ffu')) roof.push(o); });      // 俯視時藏起 FFU 才看得到機內；只影響網頁顯示，檢查用的場景不變
function setView(name, instant = false) {
  const v = typeof VIEWS[name] === 'function' ? VIEWS[name]() : VIEWS[name]; if (!v) return;
  activeView = name; for (const m of roof) m.visible = name !== 'top'; workspace.stopFollowing(); stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------------------------------------------------------------- 3D 標籤
const label = (html, pos, priority = 0) => stage.addLabel(html, () => activeView === 'slot' ? null : typeof pos === 'function' ? pos() : pos, '', { anchor: 'above', priority });
const V3 = (...a) => new THREE.Vector3(...a);
label('LP1 來源盒', V3(L.lpX[0], 1500, -120), 3); label('LP2 目的盒', V3(L.lpX[1], 1500, -120), 3);
label('對位站（XYθ＋ID 讀取）', V3(L.aligner.x, L.aligner.y + 520, L.aligner.z), 2);
label('雙臂面板機器人', () => V3(project.robot.state.x, 1850, L.robotZ), 2);
label('FFU（俯視時隱藏）', () => activeView === 'top' ? null : V3(300, L.efem.h + 60, 600), 0);
for (const k of [0, 1]) label(`AGV-${k + 1}`, () => V3(project.agv[k].root.position.x, 560, project.agv[k].root.position.z - 360), 1);

// ---------------------------------------------------------------- 站別按鈕
const stationBar = $('stations');
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i; b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`;
  b.onclick = () => player.seekTo(stationStart[i]); stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 側欄：不隨時間變的部分
const VARIANTS = [['510×515・12 槽', {}], ['600×600', { size: 600 }], ['翹曲 ±3', { warp: 3 }], ['翹曲 ±12・12 槽', { warp: 12 }], ['翹曲 ±12・6 槽', { warp: 12, slots: 6 }]];
$('variants').innerHTML = VARIANTS.map(([name, p]) => { const on = (p.size ?? 510) === +params.size && (p.warp ?? 0) === params.warp && (p.slots ?? 12) === params.slots; return `<a href="?${new URLSearchParams(p)}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${name}</a>`; }).join('');
const TAG = { 公開規格: 'pub', 待確認: 'tbd' }, show = o => o.v === null || o.v === undefined ? '待確認' : `${o.v}${o.unit ? ' ' + o.unit : ''}`;
$('params').innerHTML = PARAM_ROWS.map(([name, f]) => { const o = f(L); return `<tr title="${o.note || ''}"><td>${name}</td><td class="n">${o.v === null ? '—' : show(o)}</td><td><span class="tag ${TAG[o.src] || ''}">${o.src}</span></td></tr>`; }).join('');
const wl = val(SPEC.panel.warpLimit), cell = v => `<td class="n ${v < 0 ? 'neg' : ''}">${v.toFixed(1)}</td>`;
$('warpTable').innerHTML = `<tr><th>槽距</th><th>容許 ±</th><th>反向</th><th>同向</th><th>隔槽</th></tr>` + [25, 50].map(p => { const c = warpCases(p, wl); return `<tr><td>${p}</td><td class="n">${warpAllow(p).toFixed(2)}</td>${cell(c.opposite)}${cell(c.same)}${cell(c.skip)}</tr>`; }).join('');
const checks = project.layoutChecks();
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}" title="${r.note || ''}">${r.ok ? '✓' : '✗'} ${r.name}<span>${r.value ?? ''}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
$('cycleTime').textContent = `${Q.cycle.toFixed(1)} s／片`;
const slotCells = ['mapSrc', 'mapDst'].map(id => { const out = []; for (let i = L.slots - 1; i >= 0; i--) { const d = document.createElement('div'); $(id).appendChild(d); out[i] = d; } return out; });
const SIG = ['REQ', 'READY', 'BUSY', 'COMPT'];
$('e84').innerHTML = [1, 2].map(k => `<b>LP${k}</b>` + SIG.map(s => `<span>${s}</span>`).join('')).join(''); const sigs = [...$('e84').querySelectorAll('span')];
// 機台操作面板：狀態列、兩盒的槽位圖、完成片數（示意畫面）
const HMI = project.cell.panel;
const drawHmi = (status, alarm, loc, done) => HMI.draw((g, c) => {
  const k = c.width / 960, f = (px, w = 500) => { g.font = `${w} ${px * k}px "Microsoft JhengHei",sans-serif`; }, box = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x * k, y * k, w * k, h * k); }, text = (s, x, y, col) => { g.fillStyle = col; g.fillText(s, x * k, y * k); };
  box(0, 0, 960, 540, '#0f1b22'); box(0, 0, 960, 74, '#1b3440'); f(34, 700); text('Panel EFEM（示意）', 26, 49, '#e4eef2'); f(32, 700); text(status, 640, 49, alarm ? '#ff9c8f' : '#8fe3b8');
  ['LP1 來源盒', 'LP2 目的盒'].forEach((name, n) => {
    f(28); text(name, 40 + n * 300, 122, '#b8cad3'); const h = 380 / L.slots;
    loc.forEach((p, i) => { const on = n ? p === 'dst' : p === 'src', bad = !n && alarm && Q.reject[i]; box(40 + n * 300, 520 - (i + 1) * h, 250, h - 5, bad ? '#d9675a' : on ? '#5fb7d4' : '#22343d'); });
  });
  f(28); text('完成', 670, 170, '#b8cad3'); f(84, 700); text(`${done}/${Q.picks.length}`, 666, 262, '#ffffff'); f(28); text('節拍', 670, 350, '#b8cad3'); f(56, 700); text(`${Q.cycle.toFixed(1)} s`, 666, 418, '#ffffff');
});

// ---------------------------------------------------------------- 側欄：隨時間更新
const events = timeline.events, ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), stations: [...stationBar.children] };
let k1 = '', k2 = '', k3 = '';
function updatePanels(t) {
  const end = t >= project.total - 1e-6, act = timeline.activity(t).filter(s => s.action), last = events.filter(e => e.start <= t + 1e-6).at(-1), station = (act.at(-1) ?? last)?.station ?? 0;
  const v = project.view, s = v.state, seen = i => i < L.slots && (s.lp1.map ? project.lp[0].mapY(s.lp1.down) < L.lpH + L.foup.slotY(i) : s.lp1.down > .99 || t > Q.ready[0].open);
  const alarm = Q.reject.some(Boolean) && t >= Q.ready[0].open;
  const a = act.map(x => x.action).join('、') + station + end + alarm;
  if (a !== k1) {
    k1 = a; ui.action.textContent = act.length ? act.map(x => x.action).join('、') : end ? '完成' : last?.action ?? '待命'; ui.substep.textContent = [...new Set(act.map(x => x.sub).filter(Boolean))].join('、');
    ui.stationName.textContent = `S${station + 1} ${STATIONS[station]}`; ui.stations.forEach((b, i) => { b.classList.toggle('active', i === station && !end); b.classList.toggle('done', end || t > stationStart[i] && i < station); });
    $('alarm').hidden = !alarm; if (alarm) $('alarm').textContent = `翹曲超限：第 ${Q.reject.flatMap((r, i) => r ? [i + 1] : []).join('、')} 槽不取（容許 ±${Q.limit.toFixed(2)} mm），請換 6 槽載具或隔槽放片`;
  }
  const loc = Q.warps.map((_, i) => s['p' + (i + 1)].loc), key = loc.join('') + Q.warps.map((_, i) => +seen(i)).join('');
  if (key !== k2) {
    k2 = key; const w = i => !seen(i) ? '未量' : Q.warps[i] ? (Q.warps[i] > 0 ? '+' : '') + Q.warps[i] + ' mm' : '平整';
    loc.forEach((p, i) => {
      const bad = Q.reject[i] && seen(i), mv = ['A', 'B', 'al'].includes(p); slotCells[0][i].className = bad ? 'bad' : p === 'src' ? 'full' : mv ? 'move' : 'empty'; slotCells[0][i].innerHTML = `<span>${i + 1}</span><span>${bad ? w(i) + ' 超限' : p === 'src' ? w(i) : mv ? '搬送中' : '已取'}</span>`;
      slotCells[1][i].className = p === 'dst' ? 'full' : 'empty'; slotCells[1][i].innerHTML = `<span>${i + 1}</span><span>${p === 'dst' ? '已放' : '空'}</span>`;
    });
  }
  const done = loc.filter(p => p === 'dst').length, gap = v.gapUp === null && v.gapDown === null ? null : [v.gapUp, v.gapDown];
  const row = gap ? `${gap.map(g => g === null ? '—' : g.toFixed(1)).join('／')} mm` : '—';
  const kg = [project.full - project.mass * loc.filter(p => p !== 'src').length, (L.slots === 6 ? val(SPEC.foup.empty6) : val(SPEC.foup.empty12)) + project.mass * done];
  const html = [['fork 間隙（上／下）', row], ['已完成', `${done}／${Q.picks.length} 片`], ['單片節拍', `${Q.cycle.toFixed(1)} s`], ['產能', `${Math.round(3600 / Q.cycle)} UPH`], ['LP1 FOUP 重量', `${kg[0].toFixed(1)}／${val(SPEC.loadPort.rated)} kg`], ['LP2 FOUP 重量', `${kg[1].toFixed(1)}／${val(SPEC.loadPort.rated)} kg`]].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('') + s.e841.step + s.e842.step;
  if (html !== k3) {
    k3 = html; $('live').innerHTML = html.slice(0, -2); $('slotHint').textContent = `${L.slots} 槽・槽距 ${L.foup.pitch} mm`;
    [s.e841.step, s.e842.step].forEach((n, k) => SIG.forEach((_, i) => sigs[k * 4 + i].classList.toggle('on', n >= i + 1)));
drawHmi(alarm ? `翹曲超限 ${Q.reject.filter(Boolean).length} 片` : end ? '完成' : t < Q.moveStart ? '準備中' : t < Q.robotDone ? '搬送中' : '退盒中', alarm, loc, done);
  }
}

// ---------------------------------------------------------------- 播放列；到位閘門：設備沒到位（門沒開妥、對位沒完成）時時間不前進，規則在 sequence.js 的 INTERLOCKS
let state = project.view.state;
const gate = createArrivalGate({ ...ARRIVAL, total: project.total, error: () => ({ interlock: project.interlocks(state).length }), blocked: e => e.interlock > 0, step: () => ({ start: 0, dur: project.total }), sample: t => { state = project.apply(t); }, timeoutText: '互鎖未解除 · 請檢查設備到位訊號' });
const player = createPlayer({
  total: project.total, speeds: [.25, 8, .25], speed: 1, advance: gate.advance,
  apply: (t, { seek } = {}) => { if (seek) gate.reset(); state = project.apply(t); return state; },
  events: events.map(e => ({ time: e.start, label: `S${e.station + 1} · ${e.action}` })),
  onChange: t => { updatePanels(t); stage.invalidate(true); },
});

// 對位相機（虛擬畫面）與主畫面
const frame = () => {
  scene.updateMatrixWorld(true);
  const fan = project.aligner.fan.filter(m => m.visible); fan.forEach(m => m.visible = false);     // 視野光錐是給人看的示意，相機自己拍不到
  workspace.renderCamera({ renderer, scene, camera: project.aligner.cam[0].camera, title: '對位角落相機（虛擬）', result: state.align.busy ? '取像／修正' : '待料', marks: { time: player.T } });
  fan.forEach(m => m.visible = true);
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
    scene, renderer, camera, controls, render, setView, total: project.total, steps: timeline.events, targetSeconds: 120,
    sample: t => { state = project.apply(t); updatePanels(t); }, focus: () => center(project.focusTarget()), offset: [-1300, 1200, -2100],
  });
}
