// 主程式：舞台（core/ui/stage.js）＋播放列（core/ui/player.js）＋共用版面（core/ui/viewer-workspace.js）＋本站的視角、站別與面板。
// 場景與每個時間點的狀態全部來自 project.js，與 core 統一檢查用的是同一份。
// 網址參數：?process=40（後段設備每塊加工秒數）、?vision=0（對照：關掉相機定位與補償，料件會擦到槽邊）。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { createVisionOverlay, planeRegion } from '@core/ui/vision-overlay.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { batchScene } from '@core/ui/draw-batch.js';
import { createArrivalGate } from '@core/anim/arrival.js';
import { createProject, STATIONS } from './project.js';
import { ARRIVAL } from './sequence.js';
import { SPEC, val, PARAM_ROWS, TRAY, D2R, budget, compose } from './spec.js';
import { YAW } from './scara.js';

const qp = new URLSearchParams(location.search), $ = id => document.getElementById(id);
const params = { process: Math.min(120, Math.max(5, +qp.get('process') || val(SPEC.tool.process))), vision: qp.get('vision') === '0' ? '0' : '1' };

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [300, 900, 400], radius: 3400 }, camera: { near: 5, far: 40000 },
  controls: { minDistance: 120, maxDistance: 15000 }, quality: 'auto', ao: { radius: 60 },
});
const { renderer, scene, camera, controls } = stage;
const project = await createProject({ scene, ...params });
const { timeline, stationStart, layout: L, plan: Q } = project, N = TRAY.n;
dressScene(scene, { surfaces: stage.quality !== 'low' });

const center = o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize, getFocus: () => center(project.focusTarget()), focusOffset: [-700, 700, -900],
  onFocus: () => { stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});
installShell({ stage });
const batch = qp.get('batch') === '0' ? null : batchScene(scene);

// ---------------------------------------------------------------- 視角：[相機位置, 注視點]
const slotView = () => {                                                    // FOUP 槽內特寫：從介面板內側斜看目前這一槽的 fork 與上下 Tray 盤
  const s = project.view.state, right = s.robot.x > 0 && s.robot.th < 45, x = L.lpX[right ? 1 : 0], k = project.view.slot ?? 0, y = L.lpH + L.foup.slotY(k);
  return [[x + 60, y + 90, 420], [x - 20, y - 10, -140]];
};
const edgeView = () => {                                                    // 槽邊特寫：目前這一塊料件所屬凹槽的角落
  const s = project.view.state, i = Math.max(0, project.view.active), k = Math.max(0, project.pieces[i].findIndex((_, k) => s[`w${i + 1}_${k + 1}`].loc !== 'tray')), p = compose({ x: L.stage.x, z: L.stage.z, r: YAW }, TRAY.pockets[k]);
  return [[p.x - 190, L.stage.y + 120, p.z - 185], [p.x - 55, L.stage.y + 12, p.z - 40]];
};
const VIEWS = {
  iso: [[-5300, 3100, -350], [300, 760, 760]],
  front: [[300, 1500, -5000], [300, 1050, 0]],
  top: [[400, 7900, 560], [400, 0, 570]],
  robot: [[-2150, 2150, 900], [250, 960, 520]],
  handler: [[2350, 1980, -250], [1130, 1090, 860]],
  edge: edgeView,
  up: [[250, 1420, 560], [820, 1130, 1100]],
  tool: [[-1050, 1950, 2550], [900, 1130, 1780]],
  slot: slotView,
  agv: [[-1900, 1650, -2700], [-250, 850, -700]],
};
let activeView = '';
const roof = []; scene.traverse(o => { if (o.isMesh && (o.name.startsWith('ffu') || o.name === 'tool roof')) roof.push(o); });      // 俯視時藏起 FFU 與設備頂板才看得到裡面；只影響網頁顯示，檢查用的場景不變
function setView(name, instant = false) {
  const v = typeof VIEWS[name] === 'function' ? VIEWS[name]() : VIEWS[name]; if (!v) return;
  activeView = name; for (const m of roof) m.visible = name !== 'top'; workspace.stopFollowing(); stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------------------------------------------------------------- 3D 標籤
const CLOSE = ['slot', 'edge'], label = (html, pos, priority = 0) => stage.addLabel(html, () => CLOSE.includes(activeView) ? null : typeof pos === 'function' ? pos() : pos, '', { anchor: 'above', priority });
const V3 = (...a) => new THREE.Vector3(...a);
label('LP1 來源盒', V3(L.lpX[0], 1500, -120), 3); label('LP2 目的盒', V3(L.lpX[1], 1500, -120), 3);
label('Tray 平台', V3(L.stage.x + 250, L.stage.y + 40, L.stage.z - 260), 2);
label('SCARA＋下視相機', V3(L.scara.x, L.scara.y + 620, L.scara.z), 3);
label('上視相機', V3(L.up.x, L.up.lens + 30, L.up.z), 2);
label('後段製程設備（示意）', V3(L.tool.x, L.tool.h + 60, (L.tool.z0 + L.tool.z1) / 2), 3);
label('面板機器人', () => V3(project.robot.state.x, 1330, L.robotZ), 1);
for (const k of [0, 1]) label(`AGV-${k + 1}`, () => V3(project.agv[k].root.position.x, 560, project.agv[k].root.position.z - 360), 1);

// ---------------------------------------------------------------- 站別按鈕
const stationBar = $('stations');
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i; b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`;
  b.onclick = () => player.seekTo(stationStart[i]); stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 側欄：不隨時間變的部分
const VARIANTS = [['加工 20 s', {}], ['加工 40 s', { process: 40 }], ['對照：關掉相機補償', { vision: 0 }]], f2 = v => v.toFixed(2);
$('variants').innerHTML = VARIANTS.map(([name, p]) => { const on = (p.process ?? val(SPEC.tool.process)) === params.process && String(p.vision ?? 1) === params.vision; return `<a href="?${new URLSearchParams(p)}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${name}</a>`; }).join('');
const TAG = { 公開規格: 'pub', 待確認: 'tbd' }, show = o => o.v === null || o.v === undefined ? '待確認' : `${o.v}${o.unit ? ' ' + o.unit : ''}`;
$('params').innerHTML = PARAM_ROWS.map(([name, f]) => { const o = f(L); return `<tr title="${o.note || ''}"><td>${name}</td><td class="n">${o.v === null ? '—' : show(o)}</td><td><span class="tag ${TAG[o.src] || ''}">${o.src}</span></td></tr>`; }).join('');
const B = budget(undefined, project.vision), keep = val(SPEC.err.margin);
$('budget').innerHTML = B.rows.map(([n, v]) => `<tr><td>${n}</td><td class="n">±${f2(v)}</td></tr>`).join('') + `<tr class="sum"><td>最壞情況合計／統計值</td><td class="n">±${f2(B.worst)}／±${f2(B.rss)}</td></tr><tr class="sum"><td>單邊間隙 ${val(SPEC.tray.gap)} mm 扣掉後的餘裕</td><td class="n ${B.left < keep ? 'neg' : ''}">${f2(B.left)}</td></tr>`;
$('gapTable').innerHTML = `<tr><th>單邊間隙</th>${[.3, .4, .5, .8].map(g => `<th>${g}</th>`).join('')}</tr><tr><td>有相機補償</td>${[.3, .4, .5, .8].map(g => { const v = budget(g).left; return `<td class="n ${v < keep ? 'neg' : ''}">${f2(v)}</td>`; }).join('')}</tr><tr><td>沒有補償</td>${[.3, .4, .5, .8].map(g => `<td class="n neg">${f2(budget(g, false).left)}</td>`).join('')}</tr>`;
const checks = project.layoutChecks();
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}" title="${r.note || ''}">${r.ok ? '✓' : '✗'} ${r.name}<span>${r.value ?? ''}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
$('cycleTime').textContent = `${Q.cycle.toFixed(1)} s／塊`;
const slotCells = ['mapSrc', 'mapDst'].map(id => { const out = []; for (let i = L.slots - 1; i >= 0; i--) { const d = document.createElement('div'); $(id).appendChild(d); out[i] = d; } return out; });
const pocketCells = TRAY.pockets.map(() => { const d = document.createElement('div'); $('pockets').appendChild(d); return d; });
const SIG = ['REQ', 'READY', 'BUSY', 'COMPT'];
$('e84').innerHTML = [1, 2].map(k => `<b>LP${k}</b>` + SIG.map(s => `<span>${s}</span>`).join('')).join(''); const sigs = [...$('e84').querySelectorAll('span')];
// 機台操作面板：狀態列、Tray 盤六個凹槽、完成塊數、節拍（示意畫面）
const HMI = project.cell.panel;
const drawHmi = (status, alarm, i, cells, done) => HMI.draw((g, c) => {
  const k = c.width / 960, f = (px, w = 500) => { g.font = `${w} ${px * k}px "Microsoft JhengHei",sans-serif`; }, box = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x * k, y * k, w * k, h * k); }, text = (s, x, y, col) => { g.fillStyle = col; g.fillText(s, x * k, y * k); };
  box(0, 0, 960, 540, '#0f1b22'); box(0, 0, 960, 74, '#1b3440'); f(34, 700); text('Panel EFEM（示意）', 26, 49, '#e4eef2'); f(32, 700); text(status, 640, 49, alarm ? '#ff9c8f' : '#8fe3b8');
  f(28); text(i >= 0 ? `Tray 平台：第 ${i + 1} 盤` : 'Tray 平台：空', 40, 122, '#b8cad3');
  cells.forEach((c2, j) => box(40 + (j % TRAY.nc) * 190, 145 + Math.floor(j / TRAY.nc) * 190, 176, 176, { raw: '#c9b274', move: '#f0a43a', done: '#4fb7a5', bad: '#d9675a', none: '#22343d' }[c2]));
  f(28); text('完成', 670, 170, '#b8cad3'); f(84, 700); text(`${done}/${Q.trays * N}`, 666, 262, '#ffffff'); f(28); text('單塊節拍', 670, 350, '#b8cad3'); f(56, 700); text(`${Q.cycle.toFixed(1)} s`, 666, 418, '#ffffff');
});

// ---------------------------------------------------------------- 側欄：隨時間更新
const events = timeline.events, ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), stations: [...stationBar.children] };
let k1 = '', k2 = '', k3 = '';
const signed = v => `${v >= 0 ? '+' : ''}${f2(Math.abs(v) < .005 ? 0 : v)}`, triple = m => `${signed(m.x)}／${signed(m.z)}／${signed(m.r / D2R)}°`;
function updatePanels(t) {
  const end = t >= project.total - 1e-6, act = timeline.activity(t).filter(s => s.action), last = events.filter(e => e.start <= t + 1e-6).at(-1), main = act.filter(s => s.track === 'scara').at(-1) ?? act.at(-1), station = (main ?? last)?.station ?? 0;
  const v = project.view, s = v.state, i = v.active, bad = project.scraped, hit = [...bad.values()].some(x => t >= x);
  const a = act.map(x => x.action).join('、') + station + end + hit;
  if (a !== k1) {
    k1 = a; ui.action.textContent = main ? main.action : end ? '完成' : last?.action ?? '待命'; ui.substep.textContent = [...new Set([main?.sub, ...act.filter(x => x !== main).map(x => x.action)].filter(Boolean))].join('、');
    ui.stationName.textContent = `S${station + 1} ${STATIONS[station]}`; ui.stations.forEach((b, j) => { b.classList.toggle('active', j === station && !end); b.classList.toggle('done', end || t > stationStart[j] && j < station); });
    $('alarm').hidden = !hit; if (hit) $('alarm').textContent = `對照組：已有 ${[...bad.values()].filter(x => t >= x).length} 塊料件擦到凹槽邊緣（沒有相機補償）`;
  }
  const mapped = i2 => s.lp1.map ? project.lp[0].mapY(s.lp1.down) < L.lpH + L.foup.slotY(i2) : s.lp1.down > .99 || t > Q.ready[0].open;
  const loc = Array.from({ length: L.slots }, (_, j) => s['p' + (j + 1)]?.loc ?? null), st = j => { const w = s[`w${i + 1}_${j + 1}`]; return i < 0 ? 'none' : bad.has(i * N + j) && t >= bad.get(i * N + j) ? 'bad' : w.loc !== 'tray' ? 'move' : w.done === 1 ? 'done' : 'raw'; }, cells = TRAY.pockets.map((_, j) => st(j));
  let done = 0; for (let j = 0; j < Q.trays; j++) for (let k = 0; k < N; k++) { const w = s[`w${j + 1}_${k + 1}`]; if (w.done === 1 && w.loc === 'tray') done++; }
  const where = TRAY.pockets.map((_, j) => i < 0 ? '' : s[`w${i + 1}_${j + 1}`].loc), key = loc.join() + loc.map((_, j) => +mapped(j)).join('') + cells.join() + where.join() + i + (s.mc.run > .5);
  if (key !== k2) {
    k2 = key;
    loc.forEach((p, j) => {
      const mv = ['A', 'B', 'st'].includes(p), seen = mapped(j); slotCells[0][j].className = !seen ? 'empty' : p === 'src' ? 'full' : mv ? 'move' : 'empty'; slotCells[0][j].innerHTML = `<span>${j + 1}</span><span>${!seen ? '未掃描' : p === null ? '空' : p === 'src' ? '未加工' : p === 'st' ? '加工中' : mv ? '搬送中' : '已取'}</span>`;
      slotCells[1][j].className = p === 'dst' ? 'full' : 'empty'; slotCells[1][j].innerHTML = `<span>${j + 1}</span><span>${p === 'dst' ? '完工' : '空'}</span>`;
    });
    const TXT = { none: '—', raw: '未加工', done: '完成', bad: '擦邊' }, run = s.mc.run > .5; pocketCells.forEach((d, j) => { d.className = cells[j]; d.innerHTML = `<b>${j + 1}</b><span>${cells[j] === 'move' ? (where[j] === 'chuck' ? (run ? '加工中' : '在載台') : '搬送中') : TXT[cells[j]]}</span>`; });
    $('trayHint').textContent = i < 0 ? '平台上沒有盤' : `第 ${i + 1} 盤`;
  }
  // 定位與補償：Tray 盤偏差（拍完兩個基準點後）、料件在吸嘴上的偏移與補償量、料件對槽邊的間隙
  const m = v.measure && i === v.measure.tray ? v.measure : null, e = v.edge, pose = i >= 0 ? s['p' + (i + 1)] : null, fixed = i >= 0 && project.vision && events.some(x => x.event?.kind === 'mark' && x.event.tray === i && x.event.j === 1 && x.start + x.dur <= t);
  const rows = [['Tray 盤偏差 X／Y／θ', !project.vision ? '沒有量測' : fixed ? triple(pose) : '—'], ['料件在吸嘴上的偏移', !project.vision ? '沒有量測' : m ? triple(m) : '—'], ['補償量', !project.vision ? '0' : m ? triple({ x: -m.x, z: -m.z, r: -m.r }) : '—'], ['料件對槽邊間隙', e ? `${f2(e.gap)} mm` : '—', e && e.gap < 0]];
  const html = rows.map(([n, x, ng]) => `<dt>${n}</dt><dd class="${ng ? 'bad' : ''}">${x}</dd>`).join('') + '|' + [['已完成', `${done}／${Q.trays * N} 塊`], ['單塊節拍', `${Q.cycle.toFixed(1)} s`], ['後段設備', s.mc.run > .5 ? '加工中' : s.mc.out > .999 ? '載台在收料位置' : s.mc.door > .001 ? '載台進出' : '待機'], ['Tray 平台真空', s.stage.vac > .5 ? '建立' : '關閉']].map(([n, x]) => `<dt>${n}</dt><dd>${x}</dd>`).join('') + '|' + s.e841.step + s.e842.step;
  if (html !== k3) {
    const [h1, h2] = html.split('|'); k3 = html; $('comp').innerHTML = h1; $('live').innerHTML = h2; $('slotHint').textContent = `${L.slots} 槽・槽距 ${L.foup.pitch} mm`;
    [s.e841.step, s.e842.step].forEach((n, k) => SIG.forEach((_, j) => sigs[k * 4 + j].classList.toggle('on', n >= j + 1)));
    drawHmi(hit ? '料件擦邊' : end ? '完成' : t < Q.moveStart ? '準備中' : t < Q.robotDone ? '自動運轉' : '退盒中', hit, i, cells, done);
  }
}

// ---------------------------------------------------------------- 播放列；到位閘門：設備沒到位（門沒開妥、載台沒到、SCARA 沒退出）時時間不前進，規則在 sequence.js 的 INTERLOCKS
let state = project.view.state;
const gate = createArrivalGate({ ...ARRIVAL, total: project.total, error: () => ({ interlock: project.interlocks(state).length }), blocked: e => e.interlock > 0, step: () => ({ start: 0, dur: project.total }), sample: t => { state = project.apply(t); }, timeoutText: '互鎖未解除 · 請檢查設備到位訊號' });
const player = createPlayer({
  total: project.total, speeds: [.25, 8, .25], speed: 1, advance: gate.advance,
  apply: (t, { seek } = {}) => { if (seek) gate.reset(); state = project.apply(t); return state; },
  events: events.map(e => ({ time: e.start, label: `S${e.station + 1} · ${e.action}` })),
  onChange: t => { updatePanels(t); stage.invalidate(true); },
});

// ---------------------------------------------------------------- 相機視窗：自動依取像事件切換下視、上視；疊圖標出凹槽、料件輪廓與偏移
const overlay = createVisionOverlay(), shots = events.filter(e => e.event);
workspace.setSources([{ id: 'down', label: '下視相機（SCARA）' }, { id: 'up', label: '上視相機（固定）' }], { onChange: () => stage.invalidate(true) });
const PW = val(SPEC.piece.w), PL = val(SPEC.piece.l);
function cameraView(t) {
  if (!shots.length) return { src: workspace.source === 'up' ? 'up' : 'down', title: workspace.source === 'up' ? '上視相機（虛擬畫面）' : '下視相機（虛擬畫面）', result: '對照組：不使用相機', marks: { title: '不使用相機', state: '停用', time: t, marks: [] } };
  const s = project.view.state, i = project.view.active, cur = shots.findIndex(e => e.start + e.dur + val(SPEC.cam.calcT) >= t), next = cur < 0 ? shots.at(-1) : shots[cur], near = Math.abs(t - next.start) < 1.6 ? next : shots[Math.max(0, (cur < 0 ? shots.length : cur) - 1)];
  const src = workspace.source === 'auto' ? (near.event.kind === 'up' ? 'up' : 'down') : workspace.source, live = t >= next.start - .01 && t <= next.start + next.dur + val(SPEC.cam.calcT) && (next.event.kind === 'up') === (src === 'up'), marks = [];
  if (src === 'down' && i >= 0) {
    project.tray[i].updateMatrixWorld(true);
    TRAY.marks.forEach((m, j) => marks.push({ points: planeRegion(project.tray[i], m.x, TRAY.h + 1, m.z, 14, 14), status: live && next.event.kind === 'mark' ? 'ok' : 'pending', label: `基準點 ${j + 1}` }));
    if (live && next.event.kind === 'pocket') { const p = TRAY.pockets[next.event.k], c = planeRegion(project.tray[i], p.x, TRAY.h, p.z, TRAY.pw, TRAY.pl); marks.push({ points: c, contour: [...c, c[0]], status: 'preview', label: `凹槽 ${next.event.k + 1}` }); const w = s[`w${i + 1}_${next.event.k + 1}`]; if (w.loc === 'tray') { const q = planeRegion(project.pieces[i][next.event.k].root, 0, val(SPEC.piece.t), 0, PW, PL); marks.push({ points: q, contour: [...q, q[0]], status: 'ok', label: `料件 ΔX ${signed(w.x)}　ΔY ${signed(w.z)} mm` }); } }
  } else if (src === 'up' && i >= 0) {
    const k = TRAY.pockets.findIndex((_, j) => s[`w${i + 1}_${j + 1}`].loc === 'noz');
    if (k >= 0) { const q = planeRegion(project.pieces[i][k].root, 0, 0, 0, PW, PL), w = Q.measure.find(m => m.tray === i && m.k === k && m.t >= t - .5); marks.push({ points: q, contour: [...q, q[0]], status: live ? 'ok' : 'pending', label: live && w ? `量測 ΔX ${signed(w.x)}　ΔY ${signed(w.z)} mm　Δθ ${signed(w.r / D2R)}°` : '料件輪廓' }); }
  }
  return { src, title: src === 'up' ? '上視相機（虛擬畫面）' : '下視相機（虛擬畫面）', result: live ? next.action : '待機', marks: { title: src === 'up' ? '料件在吸嘴上的偏移' : '凹槽與料件位置', state: live ? '取像' : '預覽', time: t, marks } };
}
const frame = () => {
  scene.updateMatrixWorld(true);
  const c = cameraView(player.T), cam = c.src === 'up' ? project.bench.cam : project.scara.cam;
  workspace.renderCamera({ renderer, scene, camera: cam.camera, vision: overlay, title: c.title, result: c.result, marks: c.marks });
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
    scene, renderer, camera, controls, render, setView, total: project.total, steps: timeline.events, targetSeconds: 150,
    sample: t => { state = project.apply(t); updatePanels(t); }, focus: () => center(project.focusTarget()), offset: [-900, 900, -1200],
  });
}
