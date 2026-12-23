// 主程式：場景、依絕對時間套用各設備狀態、側欄面板、視角、相機子畫面與焦點追隨。
// 共用元件：舞台與 3D 標籤（core/ui/stage.js）、播放列（core/ui/player.js）、相機子畫面與焦點追隨（core/ui/viewer-workspace.js）。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { createPlayer } from '@core/ui/player.js';
import { createViewerWorkspace } from '@core/ui/viewer-workspace.js';
import { installShell } from '@core/ui/shell/shell.js';
import { dressScene } from '@core/ui/dress.js';
import { createVisionOverlay } from '@core/ui/vision-overlay.js';
import { UPRIGHT, DECAP, BOOTH, WASTE, layoutChecks, ROBOT, LABEL, LYING, PAYLOAD, payloadAt, toWorld, fromWorld, OUTFEED, FILL, STAGING, WAREHOUSE, CLEAN, COLUMN } from './layout.js';
import { MAT } from '@core/geom/materials.js';
import { applyPlant } from './plant.js';
import { createProject } from './project.js';
import { STATIONS, DRUM_IDS, PRE_ID, DRUM_KEYS, LIQUID, SPRAY_S, SPRAY_SINGLE_S } from './sequence.js';
import { finishMaterials } from '@core/geom/hardware.js';
import { batchScene } from './draw-batch.js';

const qp = new URLSearchParams(location.search);
// ---------------------------------------------------------------- 場景（共用舞台，按需重繪：靜止時不重畫，狀態改變時 stage.invalidate）
const canvas = document.getElementById('c');
// 對數深度緩衝：場區約 65 m、細節到 mm，一般深度緩衝會讓貼地的分區、標線互搶深度而閃爍
// 外觀用 look 'workshop'（?dress=0 退回原本的 'plant'，方便比對）；太陽涵蓋填裝區、清洗區、道路與倉庫（不用 extent 推算，也不加霧）
const stage = createStage({
  canvas, qp, look: qp.get('dress') === '0' ? 'plant' : 'workshop', logDepth: true, onDemand: true,
  camera: { fov: 40, near: 100, far: 260000 },
  controls: { maxPolarAngle: Math.PI * .495, minDistance: 400, maxDistance: 140000 },
  sun: { position: [8000, 36000, 4000], target: [23000, 0, 19000], shadow: { mapSize: 4096, camera: { left: -34000, right: 34000, top: 34000, bottom: -34000, near: 2000, far: 90000 }, bias: -.0003, normalBias: 3 } },
  fill: { position: [44000, 18000, 52000] },
  quality: 'auto', ao: { radius: 60 }, declutter: true,   // 標籤多，重疊時留優先度高的
});
const { renderer, scene, camera, controls } = stage;
finishMaterials(renderer);
delete MAT.mesh.userData.sceneLight;   // 圍籬網片已換成 alphaTest 的不透明網格：淺色主題再調淡透明度會整片消失
// r160 的環境反射強度設在材質 envMapIntensity（finishMaterials）。

// ---------------------------------------------------------------- 物件（與 core 統一檢查共用 project.js）
const project = createProject({ scene });
const { plant, seq } = project;
const { building, agv, agv2, line, robot, washing, drums } = plant;
const total = seq.total;
dressScene(scene, { surfaces: stage.quality !== 'low' });   // 倒角與表面細節：只影響畫面，檢查不變

// 相機取像事件（子畫面自動切換用）
const shots = [];
for (const [key, cam, title] of [['labeler', line.labelCam, '貼標相機 · 桶塞定位／標籤檢查（模擬影像）'], ['decap', line.decapCam, '頂視相機 · 桶塞定位（模擬影像）']])
  for (const s of seq.tracks[key].steps) if (s.end.flash && !s.initial.flash) shots.push({ start: s.start, cam, title, result: s.sub });
shots.sort((a, b) => a.start - b.start);

// ---------------------------------------------------------------- 套用狀態（時間只由播放列推進，畫面一律經 applyState(T)）
let S = null, player = null, selectedView = 'iso';
const isPlaying = () => player ? player.playing : !qp.has('pause');
function applyState(T) {
  S = seq.sample(T); applyPlant(plant, S, { playing: isPlaying() });
  stage.invalidate(true); return S;
}

// ---------------------------------------------------------------- UI
const $ = id => document.getElementById(id);
const ui = Object.fromEntries(['payload', 'speed', 'cycleTime', 'phase', 'equip', 'drums', 'tanks', 'checks', 'chkCount', 'showDims', 'showFence', 'showLabels', 'showCeiling', 'xray', 'stations', 'focusTarget', 'focusStatus'].map(id => [id, $(id)]));
function focusPosition(key) {
  if (key === 'gripper') return robot.tool.localToWorld(new THREE.Vector3(0, 80, ROBOT.grip * .65));
  if (key === 'agv' || key === 'agv2') return plant[key].root.position.clone().add(new THREE.Vector3(0, 750, 0));
  if (key === 'gantry') return line.gantryPivot.getWorldPosition(new THREE.Vector3());
  // staging 群組本身不動（龍門是 sBridge.x、sTrolley.z），改取 stg 軌的 Z 軸位置（與 drumWorld 的 'stg' 同一點）
  if (key === 'stg') { const g = plant.filling.group.getObjectByName('staging'), p = S.st.stg; return g ? g.localToWorld(new THREE.Vector3(p.x, p.y, p.z)) : null; }
  if (key === 'auto') {
    key = ['robot', 'gantry', 'upender', 'upright', 'lying', 'stg', 'route'].map(mode => DRUM_KEYS.slice(0, 4).find(k => S.st[k].mode === mode)).find(Boolean)
      ?? DRUM_KEYS.slice(0, 4).find(k => S.st[k].water > 0 && S.st[k].mode === 'route');
  }
  const i = DRUM_KEYS.indexOf(key);
  return i >= 0 && drums[i].root.visible ? drums[i].root.position.clone() : null;
}
function gripperOffset() {
  const forward = new THREE.Vector3().setFromMatrixColumn(robot.tool.matrixWorld, 2); forward.y = 0; forward.normalize();
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), forward);
  const p = robot.tcp.getWorldPosition(new THREE.Vector3()), [lx, lz] = fromWorld('cell', p.x, p.z);   // 換回 cell 邏輯座標判斷是否在沖洗站內
  if (lz > BOOTH.z0 - 150 && lx < BOOTH.x1) return forward.multiplyScalar(-1850).addScaledVector(side, -350).add(new THREE.Vector3(0, 800, 0));
  return forward.multiplyScalar(-1320).addScaledVector(side, -1140).add(new THREE.Vector3(0, 960, 0));
}
ui.cycleTime.textContent = `一板 4 桶全流程 ${Math.round(total)} s（模擬時間）`;
// 手臂節拍：相鄰兩桶放回輸送線的間隔
const placed = seq.events.filter(e => e.label.endsWith('放回輸送線')).map(e => e.time), cycle = placed.at(-1) - placed.at(-2);
$('cycleNote').textContent = `AGV 從倉庫送一板待洗桶（4 桶）→ 清洗 → 頂面貼標 → 三碼比對分線 → 填裝鎖蓋 → 擦拭放行 → 組板 → AGV 送回倉庫。手臂一桶約 ${cycle.toFixed(0)} s，是整線瓶頸（約 ${Math.floor(3600 / cycle)} 桶／h）；填裝 3 分鐘／桶，4 線 × 4 位各自獨立啟動，產能遠大於清洗。雙孔進水每道 ${SPRAY_S.toFixed(1)} s（單孔 ${SPRAY_SINGLE_S.toFixed(0)} s）。`;
const VIEW_OF = { agv: 'road', gantry: 'gantry', label: 'label', upender: 'upender', decap: 'decap', robot: 'robot', waste: 'waste', top: 'toplabel', fill: 'fill', wipe: 'line1', stage: 'stage' };
for (const s of STATIONS) {
  const b = document.createElement('button'); b.className = 'st'; b.dataset.st = s.id; b.innerHTML = `<span class="idx">${s.short}</span>${s.name}`;
  b.onclick = () => { player.seekTo(seq.stationStart[s.id]); setView(VIEW_OF[s.id]); }; ui.stations.appendChild(b);
}
const EQUIP = [['agv', 'AGV-1 進料'], ['agv2', 'AGV-2 出料'], ['gantry', '龍門'], ['labeler', '側標讀碼'], ['upender', '翻桶機'], ['decap', '開蓋站'], ['robot', '清洗手臂'], ['booth', '沖洗站'], ['sump', '集液／泵'], ['scale', '秤重段'],
  ['topLab', '頂面貼標'], ['readers', '讀碼／三碼比對'], ['h00', 'L1 第 1 位'], ['h01', 'L1 第 2 位'], ['h02', 'L1 第 3 位'], ['h10', 'L2 第 1 位'], ['wiper0', 'L1 擦拭人員'], ['wiper1', 'L2 擦拭人員'], ['stg', '組板龍門']];
ui.equip.innerHTML = EQUIP.map(([k, n]) => `<div class="row" data-k="${k}"><span class="name"><i></i>${n}</span><span class="act"></span></div>`).join('');
ui.drums.innerHTML = DRUM_IDS.map((id, k) => `<div class="d" data-k="${k}"><span class="id">${id} · 液體 ${LIQUID[k]}</span><span class="state"></span><span class="tags"></span></div>`).join('')
  + `<div class="d pre"><span class="id">${PRE_ID}（組板 A 原有）</span><span class="state"></span></div>`;
const TANKS = [['WA', '#c77b34'], ['WB', '#8c6bd6'], ['R', '#3f93d1'], ['F', '#57b3e6']];   // 液體代表色（和 3D 儲槽同色系，兩個主題都看得清楚）
ui.tanks.innerHTML = TANKS.map(([k, c]) => `<div class="tank" data-k="${k}"><span>${WASTE.tanks[k].name}</span><span class="bar"><i style="background:${c}"></i></span><span class="v"></span></div>`).join('');
const checks = layoutChecks();
ui.checks.innerHTML = checks.map(c => `<li class="${c.ok ? '' : 'ng'}"><span class="mk">${c.ok ? '✓' : '!'}</span><span><b>${c.group}｜${c.name}</b><small>${c.value}</small></span></li>`).join('');
ui.chkCount.textContent = `${checks.filter(c => c.ok).length} / ${checks.length} 通過`;

ui.showDims.onchange = () => { building.dims.visible = ui.showDims.checked; };
ui.showFence.onchange = () => { line.fences.visible = ui.showFence.checked; };
ui.showCeiling.onchange = () => { building.ceiling.visible = ui.showCeiling.checked; };
$('wallCutaway').onchange = e => building.setWallCutaway(e.target.checked);
$('cutaway').onchange = e => {
  for (const m of [MAT.pp, MAT.tankW]) { m.transparent = e.target.checked; m.opacity = e.target.checked ? .2 : 1; m.depthWrite = !e.target.checked; m.needsUpdate = true; }
};
ui.xray.onchange = () => drums.forEach(d => d.setXray(ui.xray.checked));
// 面板操作後重繪一格（勾選類操作可能改變陰影）
for (const type of ['input', 'change', 'click', 'keydown']) $('app').addEventListener(type, () => stage.invalidate(type === 'change'));

// ---------------------------------------------------------------- 相機子畫面與焦點追隨（viewer-workspace）
// 焦點目標由頂列「焦點」選單決定；◎（追隨焦點）跟著它移動。目標離線時 getFocus 回傳 null，viewer-workspace 保持視角不動。
const FAR = 6000, FOCUS_OFFSET = new THREE.Vector3(-2200, 1800, 2400);
// 對準時的鏡頭偏移：離目標遠時拉近到預設偏移，已在附近則保留目前的觀看方向與距離
function focusOffsetFor(key) {
  if (camera.position.distanceTo(controls.target) <= FAR) return camera.position.clone().sub(controls.target);
  return key === 'gripper' ? gripperOffset() : FOCUS_OFFSET.clone();
}
function markFocusView() {
  stage.cancelTween();
  selectedView = 'focus';
  document.querySelectorAll('.views button[data-view]').forEach(b => b.classList.remove('on'));
}
const workspace = createViewerWorkspace({
  camera, controls, canvas, resize: stage.resize, focusNear: 100,
  getFocus: () => focusPosition(ui.focusTarget.value),
  focusOffset: () => focusOffsetFor(ui.focusTarget.value).toArray(),
  onFocus: markFocusView,
});
// 每次跳轉／每格：目標離線（桶已出線、尚未進場）時保持視角，重新出現時 viewer-workspace 會平移視角回到目標
const followFocus = () => workspace.follow();
// 單次對準：追隨中則以新目標重新開始追隨
function focusOnce() {
  if (workspace.following) { workspace.startFollowing(); return; }
  const key = ui.focusTarget.value, p = focusPosition(key);
  markFocusView(); if (!p) return;
  stage.goTo(p.clone().add(focusOffsetFor(key)).toArray(), p.toArray(), true);
}
$('focusNow').onclick = focusOnce;
ui.focusTarget.onchange = followFocus;
function startFollow(key = ui.focusTarget.value) { ui.focusTarget.value = key; workspace.startFollowing(); }

// 子畫面來源（viewer-workspace 的來源選單）：自動（依最近一次取像事件切換貼標／桶口相機）、指定相機或清洗夾具
workspace.setSources([{ id: 'label', label: '貼標相機' }, { id: 'decap', label: '桶口相機' }, { id: 'gripper', label: '清洗夾具' }], { onChange: () => stage.invalidate() });
const vision = createVisionOverlay(), gripperCam = new THREE.PerspectiveCamera(42, 1.5, 30, 25000);
const ROI = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
// 模擬檢測標記：畫面內各桶的 2" 與 3/4" 桶塞位置（取像後 4 秒內標示定位結果）
function bungMarks(fresh) {
  const out = [];
  drums.forEach((d, k) => {
    if (!d.root.visible) return;
    const s = S.st[DRUM_KEYS[k]];
    for (const [kind, name, closed, r] of [['big', '2"', s.capBig, 45], ['small', '3/4"', s.capSmall, 30]]) {
      const c = d.bungWorld(kind);
      out.push({ points: ROI.map(([a, b]) => c.clone().add(new THREE.Vector3(a * r, 0, b * r))), status: fresh ? 'ok' : 'preview', label: fresh ? `${name} ${closed ? '桶塞定位' : '桶口已開'}` : '' });
    }
  });
  return out;
}
function renderPip() {
  const T = player.T, source = workspace.source, gripper = source === 'gripper';
  const shot = shots.filter(s => s.start <= T).at(-1);
  const sensor = gripper ? gripperCam : source === 'decap' ? line.decapCam : source === 'label' ? line.labelCam : shot?.cam || line.labelCam;
  if (gripper) { const target = focusPosition('gripper'); gripperCam.position.copy(target).add(gripperOffset()); gripperCam.lookAt(target); }
  const fresh = !gripper && !!shot && shot.cam === sensor && T - shot.start < 4;
  const name = gripper ? '清洗夾具' : sensor === line.decapCam ? '桶口相機' : '貼標相機';
  const fenceVisible = line.fences.visible; line.fences.visible = false; batch?.refresh(...line.fenceGroups);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, canvas.clientWidth, canvas.clientHeight);
  workspace.renderCamera({
    renderer, scene, dark: true, camera: sensor, vision, aspect: 1.5, title: `${name} · 即時視野`,
    result: gripper ? `夾爪閉合 ${(S.st.grip.jaw * 100).toFixed(0)}% · 防脫扣隨爪同步開合` : fresh ? shot.result : '即時畫面 · 等待檢測觸發（模擬訊號）',
    marks: { title: name, state: gripper ? '即時' : fresh ? '取像' : '預覽', time: T, marks: gripper ? [] : bungMarks(fresh) },
  });
  line.fences.visible = fenceVisible; batch?.refresh(...line.fenceGroups);
}

// ---------------------------------------------------------------- 播放列（core/ui/player.js）
player = createPlayer({
  total, speeds: [.25, 8], apply: applyState, onChange: followFocus,
  events: seq.events.map(e => { const st = STATIONS.find(s => s.id === e.station); return { time: e.time, label: `${st.short} ${st.name} · ${e.label}` }; }),
});
const seekTo = t => player.seekTo(t);

// ---------------------------------------------------------------- 視角
const at = (f, [x, y, z]) => { const [wx, wz] = toWorld(f, x, z); return [wx, y, wz]; };
const fv = (f, cam, look) => [at(f, cam), at(f, look)];
const VIEWS = {
  iso: [[-9000, 30000, 52000], [21000, 0, 17000]], top: [[22500, 78000, 19500], [22500, 0, 19490]],
  fill: [[-5000, 9500, 19500], [6200, 600, 7400]], clean: [[12500, 11000, 22500], [19500, 600, 8500]],
  road: [[6000, 11000, 30000], [16000, 0, 16500]], warehouse: [[19000, 17000, 50000], [37000, 0, 30000]],
  gantry: [[19200, 4300, 9300], [14800, 1100, 12700]],   // 清洗區龍門在南牆邊，從東北側室內看
  label: fv('front', [6300, 2600, 7600], [7550, 850, 9750]), upender: fv('front', [8400, 3600, 7400], [10900, 1000, 10100]),
  decap: fv('cell', [9700, 3300, 8900], [11290, 1350, 11000]), robot: fv('cell', [6200, 5600, 10200], [9900, 1100, 13400]),
  booth: fv('cell', [7600, 2800, 12000], [9400, 1350, 14700]), weigh: fv('cell', [10150, 1500, 12650], [11292, 650, 13400]),
  waste: fv('util', [1500, 4300, 11600], [5000, 800, 14600]),
  toplabel: [[19400, 3300, 7800], [OUTFEED.x, 1300, OUTFEED.topLabel - 200]],
  line1: [[6600, 4200, 3000], [3000, 1000, 8200]], stage: [[-2200, 2700, 11450], [1500, 700, 14300]],
};
const highlightView = name => document.querySelectorAll('.views button[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name));
function setView(name, instant = false) {
  if (!VIEWS[name] && name !== 'follow' && name !== 'gripper') return;
  workspace.stopFollowing();
  if (name === 'follow') {   // 跟隨 #1：先放到第 1 桶斜上方，再交給焦點追隨
    const p = focusPosition('drum0');
    if (p) stage.goTo(p.clone().add(new THREE.Vector3(-2600, 2200, 2600)).toArray(), p.toArray(), true);
    startFollow('drum0');
  } else if (name === 'gripper') {
    const t = focusPosition('gripper');
    stage.goTo(t.clone().add(gripperOffset()).toArray(), t.toArray(), instant);
  } else stage.goTo(...VIEWS[name], instant);
  selectedView = name; highlightView(name);
}
document.querySelectorAll('.views button[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
// 手動轉動視角時中止視角轉場
controls.addEventListener('start', () => stage.cancelTween());

// ---------------------------------------------------------------- 3D 標籤（stage.addLabel；位置函式回傳 null 時隱藏）
// 設備標籤立在標示點上方（anchor 'above'，不遮住設備）；尺寸標註置中在尺寸線上
// priority：標籤重疊時先保留尺寸（勾選「尺寸」才有，是使用者要看的），再來是站名（S0～S7）與倉儲，其次 AGV、裝填區，結構柱最先讓位
const P = (x, y, z) => { const v = new THREE.Vector3(x, y, z); return () => v; };
const showLabel = pos => () => ui.showLabels.checked ? pos() : null;
const label = (html, pos, priority = 2) => stage.addLabel(html, showLabel(pos), '', { anchor: 'above', priority });
const Pw = (f, x, y, z) => { const [wx, wz] = toWorld(f, x, z); return P(wx, y, wz); };
label('<b>填裝區</b> 4 線 × 4 填裝位（原洗桶區）', P(6200, 3600, 3000));
label('<b>清洗區</b> 自行規劃 13.5 × 15.52 m', P(19500, 4400, 900), 1);
label('<b>倉庫</b> W 30 × L 20 × H 5 m', P(39000, 5600, 23000));
label('<b>AGV-1</b> 進料', () => agv.root.position.clone().add(new THREE.Vector3(0, 2500, 0)), 1);
label('<b>AGV-2</b> 出料', () => agv2.root.position.clone().add(new THREE.Vector3(0, 2500, 0)), 1);
label('<b>S2</b> 棧板站＋龍門翻轉夾爪', Pw('front', 4800, 3600, 9050));
label('<b>S3</b> 側標＋讀碼', Pw('front', LABEL.x, 2350, LYING.z + 500));
label('<b>S4</b> 90° 翻桶機', Pw('front', 10500, 1700, 9500));
label('<b>S5</b> 自動開蓋站', Pw('cell', UPRIGHT.x, 2900, DECAP.z));
label('<b>S6</b> FANUC R-2000iC/165F', Pw('cell', ROBOT.x, 2700, ROBOT.z - 300));
label('<b>S6</b> 沖洗站', Pw('cell', 9500, 2950, BOOTH.z0 + 200));
label('<b>S7</b> 廢液回收', Pw('util', 5000, 2500, 14300));
label('<b>S8</b> 頂面貼標（3 張）', P(OUTFEED.x, 2700, OUTFEED.topLabel));
label('<b>S9</b> 三碼比對＋分線', P(FILL.reader, 2300, FILL.distZ));
FILL.lines.forEach((x, i) => label(`<b>L${i + 1}</b> 液體 ${FILL.liquids[i]}`, P(x, 3300, FILL.frame[0])));
label('<b>S11</b> 暫存區組板龍門', P(1800, 4100, 12400));
label('NG 暫存', P(FILL.ng.x, 1700, FILL.ng.z0), 1);
label('料倉 · 4 種液體', P((FILL.tank[0] + FILL.tank[2]) / 2, 2300, FILL.tank[1]), 1);
label('結構柱', P(COLUMN.x, 2600, COLUMN.z), 0);
for (const d of building.dimLabels) stage.addLabel(d.text, () => ui.showDims.checked ? d.pos : null, 'dim', { priority: 3 });

// ---------------------------------------------------------------- 面板更新
// 播放中每格都會呼叫：內容沒變就不寫，避免每格重排整個側欄
const put = (el, html) => { if (el.put !== html) { el.put = html; el.innerHTML = html; } };
function drawHud() {
  const T = player.T, st = S.st, act = seq.activity(T);
  ui.phase.textContent = T >= total - 2 ? 'COMPLETE · 本棧板 4 桶完成' : player.playing ? `AUTO · 執行中 ${+ui.speed.value}×` : 'HOLD · 暫停';
  for (const row of ui.equip.children) {
    const s = act[row.dataset.k]; row.classList.toggle('on', !!s);
    put(row.lastElementChild, s ? `${s.action}${s.sub ? `<small>${s.sub}</small>` : ''}` : '待命');
  }
  for (const row of ui.drums.children) {
    if (row.classList.contains('pre')) { put(row.querySelector('.state'), st.preA.state); continue; }
    const s = st['drum' + row.dataset.k];
    put(row.querySelector('.state'), s.state);
    put(row.querySelector('.tags'), [
      [s.label ? (s.read ? `讀碼 OK · ${s.chem === 'acid' ? '酸性' : '鹼性'}` : '已貼標') : '未貼標', s.read],
      [s.capBig || s.capSmall ? '桶蓋未開' : '桶口已開', !s.capBig && !s.capSmall],
      [`沖洗 ${s.rinse}/3`, s.rinse === 3 && s.mode !== 'robot'],
      [s.weighG >= 0 ? `殘水 ${s.weighG} g OK` : s.dry ? `熱風吹乾（附著 ${s.film.toFixed(0)} g）` : s.film > 0 ? `附著水 ${s.film.toFixed(0)} g` : `桶內水 ${s.water.toFixed(1)} L`, s.weighG >= 0],
      [`頂標 ${s.top}/3`, s.top === 3],
      [s.weighG >= 0 && s.water > 0 ? `液體 ${LIQUID[+row.dataset.k]} ${s.water.toFixed(0)} L` : '未填裝', s.water >= 199],
      [s.torque ? '扭力 OK' : '未鎖蓋', s.torque],
    ].map(([t, ok]) => `<span class="tag ${ok ? 'ok' : ''}">${t}</span>`).join(''));
  }
  // 手臂負載：夾持中的桶＋桶內水量
  const heldKey = DRUM_IDS.map((_, k) => 'drum' + k).find(k => st[k].mode === 'robot'), pl = payloadAt(heldKey ? st[heldKey].water : 0, !!heldKey);
  for (const [k, v, lim, unit] of [['kg', pl.kg, PAYLOAD.rated, 'kg'], ['j5', pl.j5, PAYLOAD.moment.j5, 'N·m'], ['j6', pl.j6, PAYLOAD.moment.j6, 'N·m'], ['i5', pl.i5, PAYLOAD.inertia.j5, 'kg·m²']]) {
    const row = ui.payload.querySelector(`[data-k="${k}"]`), r = v / lim, bar = row.querySelector('i'); bar.style.width = Math.min(100, r * 100).toFixed(1) + '%';
    bar.className = r > .9 ? 'high' : r > .7 ? 'mid' : ''; put(row.querySelector('.v'), `${v.toFixed(unit === 'kg·m²' ? 1 : 0)} / ${lim}`);
  }
  for (const row of ui.tanks.children) { const k = row.dataset.k, v = st.tanks[k], cap = WASTE.tanks[k].cap; row.querySelector('i').style.width = (v / cap * 100).toFixed(1) + '%'; put(row.querySelector('.v'), `${v.toFixed(0)} L`); }
  const ACT_OF = { label: 'labeler', waste: 'sump', top: 'topLab', fill: 'h00', wipe: 'wiper0', stage: 'stg' };
  document.querySelectorAll('#stations .st').forEach(b => b.classList.toggle('active', !!act[ACT_OF[b.dataset.st] || b.dataset.st]));
  const focusName = ui.focusTarget.selectedOptions[0].textContent, present = !!focusPosition(ui.focusTarget.value);
  ui.focusStatus.textContent = workspace.following ? (present ? '追蹤中 · ' + focusName : '目標已離開產線') : selectedView === 'focus' ? (present ? '焦點 · ' + focusName : '目標已離開產線') : '自由視角';
  $('diagnostics').textContent = JSON.stringify({ T, total, playing: player.playing, view: selectedView, following: workspace.following, agv: st.agv, agv2: st.agv2, gantry: st.gantry, stg: st.stg, drums: DRUM_IDS.map((_, k) => st['drum' + k].state), robot: S.robot.err || null });
}

// ---------------------------------------------------------------- 繪製（stage.loop 只在有變化時呼叫）
function draw() {
  washing.tick(player.T);
  // 暫停不會重新呼叫 apply：三色燈依目前播放狀態補更新，與 HUD 的 AUTO／HOLD 一致
  line.setTower(player.playing ? 'run' : 'wait');
  followFocus();
  drawHud(); stage.updateLabels(true);
  if (batch) batch.draw(renderViews); else renderViews();
}
// 主畫面先畫、順便更新陰影，相機子畫面沿用同一張陰影圖（子畫面會藏圍籬，反過來的話主畫面會少了圍籬的影子）
function renderViews() { workspace.renderOverview(renderer, scene, stage.render); renderPip(); }

building.group.traverse(o => { if (o.material === MAT.floor) o.name = 'floor'; });   // 室內地坪用 core floor() 的名稱，淺色主題才會跟著換
installShell({ stage });   // 工具列的主題按鈕；3D 背景與有標記的物件跟著換（換完會要求重繪）
const batch = qp.get('batch') === '0' ? null : batchScene(scene);   // 同材質的零件合併繪製（?batch=0 關閉，比對用）
setView(qp.get('view') || 'iso', true);
if (qp.has('dims')) { ui.showDims.checked = true; building.dims.visible = true; }
if (qp.has('cam')) { const a = qp.get('cam').split(',').map(Number); if (a.length === 6) stage.goTo(a.slice(0, 3), a.slice(3), true); }
$('loading').classList.add('hide');
stage.loop(dt => player.update(dt), { render: draw });

// 焦點與相機視窗的相容介面（舊版 view-controls 的成員，給 tools/review-camera.mjs 與除錯用）
const pipFrame = $('pipFrame');
const focus = {
  get enabled() { return workspace.following; }, get target() { return ui.focusTarget.value; },
  start: startFollow, stop: () => workspace.stopFollowing(), snap: followFocus, update: followFocus, once: focusOnce,
};
const cameraWindow = {
  layout: () => dispatchEvent(new Event('resize')),
  get state() { const r = pipFrame.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, expanded: pipFrame.classList.contains('expanded'), visible: !pipFrame.hidden }; },
  get viewport() { return $('pipImage').getBoundingClientRect(); },
  get source() { return workspace.source; },
  get visible() { return !pipFrame.hidden; },
};
exposeSim({
  seekTo, setView, views: Object.keys(VIEWS), play: () => { player.play(); stage.invalidate(true); }, pause: () => { player.pause(); stage.invalidate(true); },
  get T() { return player.T; }, seq, get state() { return S; }, robot, total, focus, cameraWindow, camera, controls, focusPosition, player, workspace, stage,
});

// ---------------------------------------------------------------- 錄影（?movie：core/movie 依步驟逐格取樣運鏡；core/tools/export-mp4.mjs 用 ?movie&auto 全自動輸出 MP4）
// 只在 ?movie 時執行，一般網頁行為不變。stage 在 ?movie 時不啟動畫面迴圈，每格由錄影程式呼叫 sample(t) 再 render()。
if (qp.has('movie')) {
  const { installMovie } = await import('@core/movie/movie.js');
  // 錄影步驟：seq.events 是各設備動作的起點（多軌並行、彼此重疊）；錄影要時間連續、不重疊的片段，
  // 所以以事件起點切段，片段內的畫面仍是當下全廠設備的真實並行狀態。
  //  · 片段不到 MIN_SEG 秒就有下一事件：由下一事件接手（起點不變），避免鏡頭來回甩。
  //  · 非清洗站的事件做完 HOLD 秒後手臂仍夾著桶在清洗（整線瓶頸）：切出一段回到清洗手臂。
  //  · 手臂清洗中的 AGV 單獨動作（送空棧板、回倉庫充電）不另切鏡頭。
  const MIN_SEG = 2, HOLD = 6, AT_BOOTH = new Set(['robot', 'waste']);
  const stName = id => { const s = STATIONS.find(x => x.id === id); return `${s.short} ${s.name}`; };
  const heldAt = t => { const st = seq.sample(t).st; return DRUM_IDS.findIndex((_, k) => st['drum' + k].mode === 'robot'); };
  const segs = [];
  const cut = (start, station, action) => {
    const last = segs.at(-1);
    if (last && start - last.start < MIN_SEG) Object.assign(last, { station, action });
    else segs.push({ start, station, action });
  };
  seq.events.forEach((e, i) => {
    if (e.station === 'agv' && heldAt(e.time) >= 0) return;
    cut(i ? e.time : 0, e.station, `${stName(e.station)} · ${e.label}`);
    const next = seq.events[i + 1]?.time ?? total, back = e.time + e.dur + HOLD;
    if (AT_BOOTH.has(e.station) || next - back < MIN_SEG) return;
    const k = heldAt(back);
    if (k >= 0) cut(back, 'robot', `${stName('robot')} · ${DRUM_IDS[k]} 沖洗、抽乾與熱風吹乾`);
  });
  // AGV 在道路與倉庫之間：從南側高處拉遠拍（步驟的 offset，錄影程式在切換時平滑過渡）
  const AGV_OFFSET = [-2500, 7000, 9000];
  const steps = segs.map((s, i) => ({ ...s, dur: (segs[i + 1]?.start ?? total) - s.start, ...(s.station === 'agv' || s.station === 'stage' ? { offset: AGV_OFFSET } : {}) }));

  // 追焦對象：依目前片段的站別，看該站正在處理的桶（或設備）；目標暫時不在時用該站的固定點
  let movieT = 0;
  // 鏡頭偏移（由西北斜上方看，沖洗站開口朝北，約 4.4 m）；AGV 段落另外帶 offset
  const OFFSET = [-2200, 2800, -2600], O = new THREE.Vector3(...OFFSET), WIDE = .6, up = new THREE.Vector3(0, 400, 0);
  // 拉遠：注視點沿偏移方向往鏡頭移 WIDE 倍，目標仍在畫面中心，鏡頭變成 (1 + WIDE) 倍距離、更高
  const wide = p => p.addScaledVector(O, WIDE);
  const drumIn = (...modes) => {
    for (const m of modes) { const k = DRUM_KEYS.findIndex(key => S.st[key].mode === m); if (k >= 0 && drums[k].root.visible) return drums[k].root.position.clone().add(up); }
    return null;
  };
  const V3 = (f, x, y, z) => { const [wx, wz] = toWorld(f, x, z); return new THREE.Vector3(wx, y, wz); };
  const FIXED = {
    label: V3('front', LABEL.x, LYING.y, LYING.z), upender: V3('front', UPRIGHT.x, 900, LYING.z),
    decap: V3('cell', UPRIGHT.x, UPRIGHT.top + 600, DECAP.z), top: new THREE.Vector3(OUTFEED.x, 1300, OUTFEED.topLabel),
    fill: new THREE.Vector3(FILL.lines[0], 1300, FILL.pos[1]), wipe: new THREE.Vector3(FILL.lines[0], 1300, FILL.pos[1]),
  };
  function movieFocus() {
    const station = steps.findLast(s => s.start <= movieT)?.station ?? 'agv';
    // AGV 與入庫在貨架、懸臂吊旁：拉遠到約 7 m、高約 5.2 m，鏡頭在貨架頂層桶（約 3.75 m）與吊臂之上，不穿過貨架、桶與吊臂
    if (station === 'agv') return agv.root.position.clone().add(new THREE.Vector3(0, 750, 0));
    if (station === 'stage' && !drumIn('stg')) return agv2.root.position.clone().add(new THREE.Vector3(0, 750, 0));
    if (station === 'stage') return drumIn('stg');
    if (station === 'top' || station === 'fill' || station === 'wipe') return drumIn('route') ?? FIXED[station].clone();
    if (station === 'gantry') return drumIn('gantry') ?? line.gantryPivot.getWorldPosition(new THREE.Vector3());
    if (station === 'upender') return drumIn('upender') ?? FIXED.upender.clone();
    if (AT_BOOTH.has(station)) return drumIn('robot') ?? focusPosition('gripper');
    return FIXED[station].clone();
  }


  installMovie({
    project: decodeURIComponent(location.pathname.split('/').filter(Boolean).at(-1)),   // 網址的專案資料夾名稱
    title: document.querySelector('.brand .title')?.textContent || document.title,
    far: 150000,   // 廠房以 mm 計、全景距離約 30 m（錄影預設 16 m 是工作站尺度）
    scene, renderer, camera, controls, setView, total, steps,
    // 與網頁同一路徑取樣（seq.sample → applyPlant）；錄影中視為自動運轉（燈塔亮運轉燈）
    sample: t => { movieT = t; S = seq.sample(t); applyPlant(plant, S, { playing: true }); },
    render: () => {
      washing.tick(movieT);
      // 按需重繪時陰影不自動更新（stage 設 shadowMap.autoUpdate = false）；錄影每格都重算陰影，不依賴下一格補正
      renderer.shadowMap.needsUpdate = true;
      renderer.setScissorTest(false);
      if (batch) batch.draw(() => stage.render()); else stage.render();   // 和網頁同一套畫法（含接觸陰影）
    },
    focus: movieFocus,
    offset: OFFSET,
  });
}
