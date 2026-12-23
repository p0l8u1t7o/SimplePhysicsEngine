// 主程式：舞台＋播放列＋共用版面與相機視窗＋本專案的方案切換、剖切、視角、站別與面板。
// 場景與每個時間點的狀態全部來自 project.js（與 core 統一檢查同一份）。網址參數：?plan=roll|turntable|cobot、?look=xray|cut|solid（預設透視）
// 生產時是完整的桶，手臂只從人孔進出；透視（桶身半透明）與剖切（同切半展示品）只是觀看方式。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { createProject, STATIONS, PLANS } from './project.js';
import { PROCESS, HOT_AIR, TANK, NECK_CLEAR, FIELD, TOOLS, COMPARE, THZ, CNC, ROD_WELD, NG_HANDLING, INSPECTION, DUAL, cycleEstimate, dualEstimate, seamLength } from './spec.js';
import { drawThz, seamVerdicts, THZ_DARK } from './thz-view.js';

const qp = new URLSearchParams(location.search), movie = qp.has('movie');
const $ = id => document.getElementById(id);
const planKey = PLANS[qp.get('plan')] ? qp.get('plan') : 'roll';
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// ---------------------------------------------------------------- 舞台
const canvas = $('c');
const stage = createStage({
  canvas, look: 'workshop', extent: { center: [-1000, 1200, 0], radius: 5200 }, declutter: true,
  camera: { near: 10, far: 60000 }, controls: { minDistance: 300, maxDistance: 22000 },
  quality: 'auto', ao: { radius: 40, thickness: 15 },
});
const { renderer, scene, camera, controls } = stage;
renderer.localClippingEnabled = true;
if (qp.get('dress') !== '0') scene.environmentRotation.y = Math.PI / 2;   // 環境光的大門天光轉到操作側：原本正對桶底，手腕相機往桶內看會整片泛白
const project = createProject({ scene, plan: planKey, c1: qp.get('c1'), c2: qp.get('c2'), nl: qp.get('nl'), handoff: qp.get('handoff') });
const SEAMS = project.seams;
const { timeline, stationStart, meta, plan } = project;
const LOOKS = { xray: '透視（完整桶）', cut: '剖切（示意）', solid: '不透明' };
let look = LOOKS[qp.get('look')] ? qp.get('look') : 'xray';
dressScene(scene, { surfaces: stage.quality !== 'low' });   // 倒角與表面細節：只影響畫面，檢查不變；在換成透視之前做，桶身才會當成金屬件加工
project.setLook(look);

// 透視的桶身是淺色半透明：淺色主題會融進背景，改用深一點的顏色（只有透視模式；剖切與不透明維持原色）
const GHOST_LIGHT = { shell: [0x84959f, .13], liner: [0xb4ab92, .11], manway: [0x74848e, .2], leg: [0x74848e, .32] };
const ghosts = project.cells.flatMap(c => Object.entries(GHOST_LIGHT).map(([name, [color, opacity]]) => { const m = c.tank.spin.getObjectByName(name).material; return { m, own: m.color.getHex(), color, opacity, was: 1 }; }));
let tinted = false;
function tintGhost(on = look === 'xray' && document.documentElement.dataset.theme === 'light') {
  if (on === tinted) return; tinted = on;
  for (const g of ghosts) { if (on) g.was = g.m.opacity; g.m.color.setHex(on ? g.color : g.own); g.m.opacity = on ? g.opacity : g.was; }
}

// ---------------------------------------------------------------- 共用版面
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize,
  getFocus: () => project.focus(), focusOffset: [700, 900, 1300],
  onFocus: () => { stage.cancelTween(); document.querySelectorAll('.views [data-view]').forEach(b => b.classList.remove('on')); },
});

installShell({ stage });   // 工具列的主題按鈕；3D 背景跟著換

// 兆赫波畫面的底、文字與波形跟著主題（B-scan 是模擬影像，固定深色）
let thzColors;
function syncTheme() {
  const css = getComputedStyle(document.documentElement), C = k => css.getPropertyValue('--' + k).trim();
  thzColors = Object.fromEntries(Object.keys(THZ_DARK).map(k => [k, C(k === 'bg' ? 'panel' : k)]));
  tintGhost(); stage.invalidate(true);
}
new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
syncTheme();

// ---------------------------------------------------------------- 視角
const VIEWS = plan.views;
function setView(name, instant = false) {
  const v = typeof VIEWS[name] === 'function' ? VIEWS[name]() : VIEWS[name]; if (!v) return;
  workspace.stopFollowing();
  stage.goTo(v[0], v[1], instant);
  document.querySelectorAll('.views [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));

// ---------------------------------------------------------------- 3D 標籤
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const label = (html, pos, priority = 0) => stage.addLabel(html, pos, '', { anchor: 'above', priority });
const frameAt = (x, y, z) => () => project.tank.frame.localToWorld(V(x, y, z));
project.cells.forEach((c, i) => {
  const tag = project.dual ? `第 ${i + 1} 線 ` : '';
  label(`${tag}1000L 襯 PTFE 桶`, () => c.tank.frame.localToWorld(V(0, TANK.manway.top + 80, 0)), 3);
  label(project.dual ? `${tag}VS-068` : meta.arm === 'vs068' ? 'DENSO VS-068' : 'DENSO COBOTTA PRO 900', () => c.arm.root.getWorldPosition(V(0, 0, 0)).add(V(0, 260, 0)), 4);
});
label(`人孔（襯後內徑 ${Math.round(NECK_CLEAR * 2)}）`, frameAt(TANK.manway.flangeR, TANK.manway.top, 0), 1);
const shelf = () => project.plan.rackRoot.children.find(c => c.name === 'rack-shelf');
label(project.dual ? `穿梭工具架（${TOOLS.length} 支工具，兩線共用）` : `工具架（${TOOLS.length} 支工具）`, () => shelf() ? shelf().getWorldPosition(V(0, 0, 0)).add(V(0, 420, 0)) : V(0, 0, 0), 2);
label('電控櫃・熱風控制・兆赫波主機', () => plan.periphery.group.localToWorld(V(700, 2050, 0)), 1);
project.cells.forEach(c => label('人員接手（示意）', () => c.worker.visible ? c.worker.getWorldPosition(V(0, 0, 0)).add(V(0, 1850, 0)) : V(0, -1e5, 0), 5));
if (meta.key === 'roll') { label('開合式雙環迴轉架', V(150, 2000, 0), 3); label('懸吊 X 軸＋伸臂', V(-3300, 3050, 0), 2); }
if (meta.key === 'dual') { label('兩線並排（中心距 2 m）', V(150, 2300, 0), 3); }
if (meta.key === 'turntable') { label('立式轉台', V(0, 420, 900), 3); label('立柱懸臂（上下＋伸縮）', V(-3500, 5550, -650), 2); }
if (meta.key === 'cobot') { label('移動式門架（X 橫移＋Z 伸縮柱）', () => scene.getObjectByName('gantry').localToWorld(V(-700, 5900, 0)), 3); }
label('焊點', () => project.focus(), 2);

// ---------------------------------------------------------------- 站別按鈕
const stationBar = $('stations');
STATIONS.forEach((name, i) => {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = i;
  b.innerHTML = `<span class="idx">S${i + 1}</span>${name}`; b.onclick = () => player.seekTo(stationStart[i]);
  stationBar.appendChild(b);
});

// ---------------------------------------------------------------- 方案切換（重新載入）與剖切
const reload = (k, v) => { const q = new URLSearchParams(location.search); const kv = typeof k === 'object' ? k : { [k]: v }; for (const [a, b] of Object.entries(kv)) q.set(a, b); ['t', 'time', 'step', 'st'].forEach(x => q.delete(x)); location.search = q.toString(); };
const TAGCLS = { 採用: 'adopt', 評估: 'eval' };
$('plans').innerHTML = Object.values(PLANS).map(p => `<button data-plan="${p.key}" class="${p.key === planKey ? 'on' : ''}">${p.name}<small class="${TAGCLS[p.tag] ?? ''}">${p.tag}</small></button>`).join('');
$('plans').querySelectorAll('button').forEach(b => b.onclick = () => b.dataset.plan !== planKey && reload('plan', b.dataset.plan));
$('planDesc').textContent = meta.method;
$('planPros').innerHTML = meta.pros.map(s => `<li class="pro">＋ ${s}</li>`).join('') + meta.cons.map(s => `<li class="con">－ ${s}</li>`).join('');
$('specLine').textContent = `焊接位置：${meta.pose}・熱風 ${HOT_AIR.temp} °C（${HOT_AIR.tempNote}，${HOT_AIR.gun}）・拖嘴約 ${HOT_AIR.drag} mm、下壓 ${ROD_WELD.press} kgf`;

// 客戶反饋修訂摘要（2026-11-11 會議）
$('feedback').innerHTML = [
  '<b>採用 A 臥式迴轉</b>；B、C 保留為參考',
  `<b>工序 3 改 CNC 刀頭</b>：電主軸＋V 形銑刀＋靠模控深；全罩毛刷吸屑＋回程吸屑`,
  `<b>工序 4 UV 線雷射</b>：拖嘴後方即時量焊道寬度與高度，判熔接狀態`,
  `<b>工序 4 下壓 ${ROD_WELD.press} kgf</b>：熱風吹軟後定力下壓；NG 時切斷焊條`,
  '<b>雙工位＋第 2 台手臂</b>：同場地同時 2 桶，共用工具（方案 A2）',
  '<b>每道工序 NG 排除</b>：停機、三色燈與推播，通知人員接手',
  '<b>檢測方案</b>：兆赫波保留，比較 2D 視覺與雷射輪廓',
  '<b>桶內即時影像</b>（11/16 補充）：手腕相機不隨工具更換，每道工序都看得到；兆赫波時影像＋波形並列',
].map(s => `<li>${s}</li>`).join('');
$('cncInfo').innerHTML = `<p>${CNC.spindle}，${CNC.cutter}；${CNC.depth}。</p><ul class="pros">${CNC.chips.map(s => `<li class="pro">＋ ${s}</li>`).join('')}</ul>`;
$('ngTable').innerHTML = `<table><tr><th>工序</th><th>偵測</th><th>自動處置</th><th>人員接手</th></tr>${NG_HANDLING.map(r => `<tr data-step="${r.step}"><td>${r.step}</td><td>${esc(r.detect)}<br><span class="hint">NG：${esc(r.ng)}</span></td><td>${esc(r.auto)}</td><td>${esc(r.human)}</td></tr>`).join('')}</table><div class="note">共同：停止該線 → 安全退出 → 三色燈紅燈＋蜂鳴、HMI 顯示工序／焊道／位置／影像 → 推播通知 → 人員處理後按復歸</div>`;
$('inspect').innerHTML = `<table><tr><th>方式</th><th>看得到</th><th>看不到</th><th>成本</th><th>建議用途</th></tr>${INSPECTION.map(r => `<tr><td>${r.k}</td><td>${esc(r.sees)}</td><td>${esc(r.misses)}</td><td>${esc(r.cost)}</td><td>${esc(r.use)}</td></tr>`).join('')}</table>`;
const lookBox = $('looks');
lookBox.innerHTML = Object.entries(LOOKS).map(([k, n]) => `<button data-look="${k}">${n}</button>`).join('');
const setLook = k => { tintGhost(false); look = k; project.setLook(k); tintGhost(); project.apply(player.T); stage.invalidate(true); syncLook(); };
const syncLook = () => lookBox.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.look === look));
lookBox.querySelectorAll('button').forEach(b => b.onclick = () => setLook(b.dataset.look));
syncLook();

// 方案比較（三案並陳）
$('compare').innerHTML = `<table><tr><th></th>${Object.values(PLANS).map(p => `<th class="${p.key === planKey ? 'on' : ''}">${p.name.split(' ')[0]}</th>`).join('')}</tr>${COMPARE.map(r => `<tr><td>${r.k}</td>${Object.keys(PLANS).map(k => `<td class="${k === planKey ? 'on' : ''}">${r[k]}</td>`).join('')}</tr>`).join('')}</table>`;

// 焊道排版（假設，可調）：改完重新載入，時間軸與工具路徑依新排版重排
const L = project.layout, lim = L.limits;
$('layout').innerHTML = `<label>下環縫 <input id="c1" type="number" min="${lim.min}" max="${lim.max - lim.gap}" step="10" value="${L.c1}"> mm</label>
<label>上環縫 <input id="c2" type="number" min="${lim.min + lim.gap}" max="${lim.max}" step="10" value="${L.c2}"> mm</label>
<label>縱縫 <select id="nl"><option value="1"${L.nl === 1 ? ' selected' : ''}>1 條</option><option value="2"${L.nl === 2 ? ' selected' : ''}>2 條（相隔 180°）</option></select></label>
<button id="applyLayout">套用</button><div class="note">高度從下切線（直筒下緣）量起；環縫 ${lim.min}～${lim.max} mm、兩環縫至少相距 ${lim.gap} mm（上限依手臂伸入深度與人孔間隙）</div>`;
$('applyLayout').onclick = () => reload({ c1: $('c1').value, c2: $('c2').value, nl: $('nl').value });

// 工時估算
const est = cycleEstimate(SEAMS);
$('estimate').innerHTML = `<table><tr><th>製程</th><th>工時</th></tr>${est.rows.map(r => `<tr><td>${r.name}</td><td>${r.min.toFixed(0)} 分</td></tr>`).join('')}<tr class="sum"><td>合計（含上下料 20 分）</td><td>${(est.sum / 60).toFixed(1)} 小時</td></tr></table>
<div class="note">焊道總長 ${est.metres.toFixed(2)} m（環縫 2 × ${(seamLength(SEAMS.find(s => s.kind === 'circ')) / 1000).toFixed(2)} m＋縱縫 ${L.nl} × ${(seamLength(SEAMS[0]) / 1000).toFixed(2)} m）；速度為假設值，以試焊決定。雙工位（A2）全自動約 ${(dualEstimate(SEAMS, { n: 20 }).perTank / 60).toFixed(1)} h／桶</div>`;

// 雙工位排程（實際工時估算，甘特圖取連續生產的前 4 桶）＋第 2 線接手點
if (project.dual) {
  $('dualCard').hidden = false;
  $('dualHandoff').innerHTML = Object.entries(DUAL.handoffs).map(([k, n]) => `<button data-h="${k}" class="${k === project.handoff ? 'on' : ''}" title="${n}">${k === 'all' ? '全部自動' : `第 2 線從${PROCESS.find(p => p.key === k).name}接手`}</button>`).join('');
  $('dualHandoff').querySelectorAll('button').forEach(b => b.onclick = () => b.dataset.h !== project.handoff && reload('handoff', b.dataset.h));
  const COL = { load: '#5d6b78', scan: '#4aa8ff', groove: '#c98a3b', rod: '#ff7a2a', flat: '#b9a46a', belt: '#f2c14e', thz: '#a070ff', unload: '#5d6b78' };
  const NAME = { load: '上下料', ...Object.fromEntries(PROCESS.map(p => [p.key, p.name])) };
  const d = dualEstimate(SEAMS, { n: 4, handoff: project.handoff }), d20 = dualEstimate(SEAMS, { n: 20, handoff: project.handoff });
  const span = d.span, row = line => `<div class="row"><span>第 ${line + 1} 線</span><div class="bar">${d.bars.filter(b => b.line === line).map(b => `<i style="left:${b.start / span * 100}%;width:${(b.end - b.start) / span * 100}%;background:${COL[b.key]}" title="桶 ${b.tank + 1}：${NAME[b.key] ?? '上下料'} ${Math.round(b.end - b.start)} 分"></i>`).join('')}</div></div>`;
  $('dualGantt').innerHTML = row(0) + row(1) + `<div class="legend">${Object.entries(NAME).map(([k, n]) => `<span><b style="background:${COL[k]}"></b>${n}</span>`).join('')}</div>
<div class="sum">前 4 桶約 ${(span / 60).toFixed(1)} h；連續生產平均約 <b>${(d20.perTank / 60).toFixed(1)} h／桶</b>（單臂 ${(est.sum / 60).toFixed(1)} h）。${DUAL.handoffs[project.handoff]}。兩線搶同一支工具時互鎖等待（動畫事件列標「等待」）。</div>`;
}

// ---------------------------------------------------------------- 面板
const events = timeline.events;
const ui = { action: $('action'), substep: $('substep'), stationName: $('stationName'), stations: [...stationBar.children] };
$('cycleTime').textContent = `動畫 ${Math.round(project.total)} s（實際約 ${(est.sum / 60).toFixed(1)} h／桶）`;
const checks = project.layoutChecks?.() || [];
project.apply(0);
$('checks').innerHTML = checks.map(r => `<li class="${r.ok ? 'ok' : 'ng'}">${r.ok ? '✓' : '✗'} ${r.name}<span>${r.value ?? ''}</span></li>`).join('');
$('checkCount').textContent = `${checks.filter(r => r.ok).length} / ${checks.length}`;
// 焊道狀態：每道焊道 × 每道製程的進度
const seamBox = $('seams');
seamBox.innerHTML = `<table><tr><th></th>${PROCESS.map(p => `<th>${p.name.replace(' ', '').slice(0, 2)}</th>`).join('')}</tr>${project.cells.map(c => SEAMS.map(s => `<tr data-seam="${c.pf}${s.id}"><td>${project.dual ? `L${c.k + 1} ` : ''}${s.name}</td>${PROCESS.map(p => `<td><i data-p="${p.key}"></i></td>`).join('')}</tr>`).join('')).join('')}</table>`;
const bars = project.cells.flatMap(c => SEAMS.flatMap(s => PROCESS.map(p => ({ seam: c.pf + 'seam-' + s.id, field: FIELD[p.key], el: seamBox.querySelector(`tr[data-seam="${c.pf}${s.id}"] i[data-p="${p.key}"]`), v: -1 }))));
const rodMon = $('rodMon');
let rodHtml = '';
const defectEl = $('defect'), verdictEl = $('thzVerdict');
let verdictHtml = '';
$('thzPrinciple').innerHTML = `<p>探頭打出 0.1～3 THz 的皮秒脈衝。PTFE／PFA 對兆赫波幾乎透明、SUS 全反射，每個介面（折射率改變處）各反射一個回波；回波時間差 Δt 換算厚度 d = c·Δt／2n。</p><p>PFA 焊層與 PTFE 折射率幾乎相同（${THZ.n.pfa}／${THZ.n.ptfe}），熔合良好時交界幾乎沒有回波；氣孔或未熔合是一層空氣（n = 1），會多出一道相位反轉的強回波。</p><ul class="crit">${THZ.criteria.map(c => `<li>${c}</li>`).join('')}</ul>`;
let shown = '';
function updatePanels(T) {
  const act = timeline.activity(T).filter(s => s.action), last = events.filter(e => e.start <= T + 1e-6).at(-1), station = last?.station ?? 0;
  const key = act.map(s => s.action).join('、') + '|' + (last?.sub ?? '') + '|' + station + '|' + (T >= project.total - 1e-6);
  if (key !== shown) {
    shown = key;
    ui.action.textContent = act.length ? act.map(s => s.action).join('、') : T >= project.total - 1e-6 ? '完成' : last?.action ?? '待命';
    ui.substep.textContent = act.map(s => s.sub).filter(Boolean).join('、') || last?.sub || '';
    ui.stationName.textContent = `S${station + 1} ${STATIONS[station]}`;
    ui.stations.forEach((b, i) => { b.classList.toggle('active', i === station); b.classList.toggle('done', i < station || T >= project.total - 1e-6); });
  }
  // 進度條每 1% 才改一次 DOM（每格改樣式會讓側欄重排，手機幀率掉很多）
  const st = timeline.sample(T);
  for (const b of bars) {
    const v = Math.round(st[b.seam][b.field] * 100);
    if (v !== b.v) { b.v = v; b.el.style.setProperty('--v', v / 100); b.el.className = v >= 100 ? 'done' : v > 0 ? 'run' : ''; }
  }
  // 工序 4 即時監控（第 1 線；數值四捨五入到 0.1 才更新 DOM）
  const rm = project.rodMonitor(T), W = ROD_WELD.window;
  const rh = rm ? `<div><span>焊道寬度</span>${rm.width.toFixed(1)} mm</div><div><span>允收</span>${W.width.join('～')} mm</div><div><span>凸起高度</span>${rm.height.toFixed(1)} mm</div><div><span>允收</span>${W.height.join('～')} mm</div><div><span>下壓力</span>${rm.press} N（${ROD_WELD.press} kgf）</div><div><span>熱風</span>${rm.temp ? rm.temp + ' °C' : '待機'}</div><div class="state ${rm.ng || rm.cut ? 'ng' : 'ok'}">${rm.ng ? 'NG：熔接寬度不足 → 停止、切斷焊條' : rm.cut ? '焊條已切斷，等待人員處理' : '熔接正常（UV 線雷射 1 kHz）'}</div>`
    : `<div class="state">焊條熔接時顯示：UV 線雷射（${ROD_WELD.uv.wavelength} nm）在拖嘴後方約 ${ROD_WELD.uv.lag} mm 量焊道寬度與高度；下壓 ${ROD_WELD.press} kgf（${ROD_WELD.pressN} N）、浮動 ±${ROD_WELD.float} mm（示意）</div>`;
  if (rh !== rodHtml) { rodHtml = rh; rodMon.innerHTML = rh; }
  const def = !(st['seam-' + THZ.defect.seam].i >= THZ.defect.u);
  if (defectEl.hidden !== def) defectEl.hidden = def;
  // 兆赫波判定（文字有變才更新）
  const vt = seamVerdicts(project.thzAt(T), SEAMS).map(v => `<li><span>${v.s.name}</span><b class="${v.tone}">${v.text}</b></li>`).join('');
  if (vt !== verdictHtml) { verdictHtml = vt; verdictEl.innerHTML = vt; }
}

// ---------------------------------------------------------------- 播放列
const player = createPlayer({
  total: project.total,
  apply: T => project.apply(T),
  events: events.map(e => ({ time: e.start, label: `S${e.station + 1} · ${e.action}` })),
  onChange: T => { updatePanels(T); stage.invalidate(true); },
  qp: movie ? new URLSearchParams(qp + '&pause') : qp, speeds: [.25, 4, .25], speed: 1,
});

// 觀察視角：焊點特寫（跟著 TCP，從桶軸方向看焊點；不是實際相機，選單裡標示意）
const weldCam = new THREE.PerspectiveCamera(38, 1.5, 10, 6000);
function aimWeldCam() {
  const tcp = project.focus(), f = project.tank.frame, axis = f.localToWorld(V(0, 0, 0)).sub(f.localToWorld(V(0, 1, 0))).normalize();
  const p = project.tank.frame.worldToLocal(tcp.clone()), radial = f.localToWorld(V(p.x, p.y, p.z)).sub(f.localToWorld(V(0, p.y, 0))).normalize();
  const tangent = new THREE.Vector3().crossVectors(axis, radial).normalize();
  weldCam.position.copy(tcp).addScaledVector(radial, -390).addScaledVector(axis, -180).addScaledVector(tangent, 160);
  weldCam.up.copy(axis.clone().negate()); weldCam.lookAt(tcp);
}
// 桶內即時影像（2026-11-16 客戶補充）：第 1 線手臂的手腕相機（不隨工具更換，每道工序都看得到）
const liveCam = new THREE.PerspectiveCamera(62, 1.5, 8, 6000);
const camView = project.cells[0].W.camView;
// frac：畫面內容往左移的比例（相對整個視窗寬）；filmOffset 依 three 的投影公式換算（視窗寬 = aspect × 2 tan(fov/2)，底片寬 = filmGauge）
function aimLiveCam(frac = 0, aspect = 1.5) {
  camView.updateWorldMatrix(true, false); camView.matrixWorld.decompose(liveCam.position, liveCam.quaternion, liveCam.scale);
  liveCam.filmOffset = frac * aspect * 2 * Math.tan(liveCam.fov * Math.PI / 360) * liveCam.filmGauge;
}
// 兆赫波檢測時：右側疊一張波形畫面（以相機視窗的覆蓋層畫，左側維持即時影像）
const THZ_SPLIT = .45;                                     // 左 45% 即時影像、右 55% 波形
const thzOverlay = (() => {
  const host = document.createElement('div'); host.style.cssText = 'inset:0;pointer-events:none';
  const cv = document.createElement('canvas'); cv.style.cssText = 'width:100%;height:100%;display:block'; host.append(cv);
  const ctx = cv.getContext('2d'); let z = null;
  return {
    host, set(v) { z = v; }, hide() { host.style.display = 'none'; },
    draw(sensor, rect) {
      host.style.display = '';
      const k = Math.min(devicePixelRatio, 2), w = Math.round(rect.width * k), h = Math.round(rect.height * k);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
      if (!z) return;
      const x0 = Math.round(w * THZ_SPLIT);
      ctx.translate(x0, 0); drawThz(ctx, w - x0, h, z, SEAMS, thzColors, k); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = thzColors.line; ctx.fillRect(x0 - 1, 0, 2, h);
    },
  };
})();
// 相機視窗來源：即時影像（預設）／即時影像＋兆赫波（自動模式在兆赫波檢測到卸料前）／焊點特寫（觀察視角，示意）
let source = 'auto';
workspace.setSources([{ id: 'live', label: '桶內即時影像（手腕相機）' }, { id: 'thz', label: '即時影像＋兆赫波波形' }, { id: 'close', label: '焊點特寫（觀察視角，示意）' }], { onChange: v => { source = v; } });
const thzStart = stationStart[STATIONS.indexOf('兆赫波檢測')], thzEnd = stationStart[STATIONS.indexOf('卸料')];
// 相機影像固定用深色場景畫（桶身也換回原色），不跟著網頁主題變亮
function shoot(o) { const was = tinted; tintGhost(false); try { workspace.renderCamera({ renderer, scene, dark: true, vision: thzOverlay, marks: { time: player.T }, ...o }); } finally { tintGhost(was); } }
function render() {
  const show = source === 'auto' ? (player.T >= thzStart && player.T < thzEnd ? 'thz' : 'live') : source;
  if (show === 'thz') {
    // 波形區的比例沿用原畫面（1.45）：整個視窗寬高比 = 1.45／右側比例
    const aspect = 1.45 / (1 - THZ_SPLIT);
    thzOverlay.set(project.thzAt(player.T)); aimLiveCam(.5 - THZ_SPLIT / 2, aspect);
    shoot({ camera: liveCam, title: '桶內即時影像＋兆赫波（反射式時域）', result: ui.action.textContent, aspect });
  } else if (show === 'close') {
    thzOverlay.set(null); aimWeldCam();
    shoot({ camera: weldCam, title: '焊點特寫（觀察視角，示意）', result: ui.action.textContent });
  } else {
    thzOverlay.set(null); aimLiveCam();
    shoot({ camera: liveCam, title: '桶內即時影像（手腕相機）', result: ui.action.textContent });
  }
  workspace.renderOverview(renderer, scene, stage.render);
}

setView(qp.get('view') in VIEWS ? qp.get('view') : 'iso', true);
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6 && a.every(Number.isFinite)) stage.goTo(a.slice(0, 3), a.slice(3), true); }
$('loading').classList.add('hide');
stage.loop(dt => { const changed = player.update(dt); workspace.follow(); stage.updateLabels(); return changed; }, { render });

exposeSim({ seekTo: player.seekTo, setView, views: VIEWS, total: project.total, play: player.play, pause: player.pause, get T() { return player.T; }, stationStart, project, setLook });

// ---------------------------------------------------------------- 錄影（?movie：core/movie 依時間軸步驟運鏡）
if (movie) {
  const { installMovie } = await import('@core/movie/movie.js');
  installMovie({
    project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)),
    title: `${document.querySelector('.brand .title')?.textContent || document.title} · ${meta.name}`,
    scene, renderer, camera, controls, render, setView, total: project.total, steps: events.map(e => ({ ...e, text: e.action })),
    sample: t => { project.apply(t); updatePanels(t); },
    focus: () => project.focus(),
    offset: [900, 1100, 1500],
    far: 60000,                                                 // 片頭全景距離超過預設的 16 m，設備會被遠裁切面切掉
  });
}
