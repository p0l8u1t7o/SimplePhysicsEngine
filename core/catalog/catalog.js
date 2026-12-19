// 模型目錄：列出 core/models 登記的模型與 core/modules 登記的機構模組，可調參數、拖動狀態並看用法。
// 機構模組另外顯示成熟度、規格系列（超出時標「需設計變更」）、介面埠、動作時間、BOM 與電控（core 1.26.0）。
import * as THREE from 'three';
import { createStage, exposeSim } from '@core/ui/stage.js';
import { MODELS } from '@core/models/index.js';
import { MODULES } from '@core/modules/index.js';
import { MATURITY, PORT_KINDS, BOM_KINDS, seriesCheck } from '@core/modules/contract.js';

const $ = id => document.getElementById(id);
const stage = createStage({ canvas: $('c'), camera: { near: 5, far: 40000 }, exposure: 1.05, sun: { position: [-2000, 4000, 2500], target: [0, 0, 0], shadow: { mapSize: 2048, camera: { left: -3000, right: 3000, top: 3000, bottom: -3000, near: 500, far: 12000 } } } });
const { scene, camera } = stage;
const floor = new THREE.Mesh(new THREE.CircleGeometry(6000, 64), new THREE.MeshStandardMaterial({ color: 0x5d6770, roughness: .9 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = -1; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(12000, 60, 0x3a4652, 0x2a333c); grid.position.y = 0; scene.add(grid);

const defaults = spec => Object.fromEntries(Object.entries(spec || {}).map(([k, v]) => [k, v.value]));
let current = null, model = null, params = {}, state = {}, anim = false, phase = 0, tab = 'models';
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const table = rows => rows.length ? `<table class="kv">${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : '<p class="muted">（沒有）</p>';
const isModule = mod => MODULES.includes(mod);

function slider(host, key, s, value, onInput) {
  const row = document.createElement('label'); row.className = 'row';
  const step = s.step ?? ((s.max - s.min) / 200);
  row.innerHTML = `<span>${s.label || key}${s.unit ? `（${s.unit}）` : ''}</span><output>${value}</output><input type="range" min="${s.min}" max="${s.max}" step="${step}" value="${value}">`;
  const input = row.querySelector('input'), out = row.querySelector('output');
  input.oninput = () => { out.textContent = (+input.value).toFixed(step < 1 ? 2 : 0); onInput(+input.value); };
  host.appendChild(row); return input;
}

function build(fit = false) {
  if (model) scene.remove(model.root);
  model = current.create({ ...params });
  // 效果（光束、噴霧、保護區：userData.fx）不投影；其餘零件在目錄頁一律投影、受影
  const fx = o => { for (let p = o; p; p = p.parent) if (p.userData.fx) return true; return false; };
  model.root.traverse(o => { if (o.isMesh && !fx(o)) { o.castShadow = o.receiveShadow = true; } });
  // 原點在機身中心或安裝面的小件（HMI、感測器、按鈕…）與原點在上方的模型（並聯手臂、吸盤、浮動桿…）抬到地面上，
  // 避免下半部被地面遮住。狀態走到兩端時的最低點也算進去（往下伸的活塞桿、動平台）。
  const lowest = () => new THREE.Box3().setFromObject(model.root).min.y;
  let low = lowest();
  if (model.set) {
    const S = Object.entries(current.meta.states || {}), at = pick => Object.fromEntries(S.map(([k, s]) => [k, pick(s, k)]));
    for (const key of S.map(([k]) => k)) for (const end of ['min', 'max']) { model.set(at((s, k) => k === key ? s[end] : state[k])); low = Math.min(low, lowest()); }
  }
  if (low < 0) model.root.position.y = -low;
  scene.add(model.root); model.set?.(state); stage.invalidate(true);
  if (fit) frame();
  if (isModule(current)) moduleInfo();
}

// 機構模組的說明欄：跟參數有關的（介面埠、動作、BOM、電控）每次重建都重算
function moduleInfo() {
  const m = current.meta, mat = MATURITY[m.maturity] || {}, s = seriesCheck(m, params);
  const series = (m.series || []).map(x => esc(x.name)).join('、') || '（沒有，M0 概念）';
  $('maturity').innerHTML = `<p>${esc(m.maturity)} ${esc(mat.label)}（成本等級 ${esc(mat.grade)}，對客戶說「${esc(mat.say)}」）</p><p class="muted">規格系列：${series}</p>`
    + (s.inSeries === false ? `<p class="warn">需設計變更：超出 ${esc(s.series)}（${esc(s.outside.join('、'))}），成本表會多設計工時 ${m.designChangeDays ?? 5} 人日</p>` : s.inSeries ? `<p class="muted">在系列 ${esc(s.series)} 內</p>` : '');
  $('ports').innerHTML = table((model.ports || []).map(p => [esc(p.id), esc(PORT_KINDS[p.kind] || p.kind), esc(p.pos.map(v => Math.round(v)).join(', '))]));
  $('actions').innerHTML = table(Object.entries(model.actions || {}).map(([n, a]) => [esc(n) + (a.note ? `<span class="muted">（${esc(a.note)}）</span>` : ''), `${a.T.toFixed(2)} s`]));
  $('bom').innerHTML = table((model.bom || []).map(l => [esc(BOM_KINDS[l.kind] || l.kind), esc(l.name) + (l.code ? ` <span class="muted">${esc(l.code)}</span>` : ''), `${esc(l.qty)} ${esc(l.unit || '')}`]));
  const el = model.electrical || {}, n = k => (el[k] || []).length;
  $('electrical').innerHTML = `<p class="muted">軸 ${n('axes')}、DI ${n('di')}、DO ${n('do')}、氣缸 ${n('cylinders')}、安全元件 ${n('safety')}</p>`
    + table([...(el.axes || []).map(a => ['軸', esc(a.id), esc(a.kind)]), ...(el.cylinders || []).map(c => ['氣缸', esc(c.id), `Ø${esc(c.bore)} × ${esc(c.stroke)}`]), ...(el.safety || []).map(x => ['安全', esc(x.id), esc(x.kind)])]);
}
function frame() {
  const box = new THREE.Box3().setFromObject(model.root), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const d = Math.max(size.x, size.y, size.z, 80) * 1.6;      // 小件（吸盤、荷重元、按鈕）拉近一點，最小以 80 mm 取景
  stage.goTo([c.x - d * .8, c.y + d * .6, c.z + d], [c.x, c.y, c.z], true);
}

function select(mod) {
  current = mod; params = defaults(mod.meta.params); state = defaults(mod.meta.states); anim = false; $('animate').textContent = '▶ 來回動作';
  document.querySelectorAll('#list button').forEach(b => b.classList.toggle('on', b.dataset.id === mod.meta.id));
  $('title').textContent = mod.meta.name;
  $('params').innerHTML = Object.keys(mod.meta.params || {}).length ? '' : '<p class="muted">固定尺寸</p>';
  for (const [k, s] of Object.entries(mod.meta.params || {})) slider($('params'), k, s, params[k], v => { params[k] = v; build(); });
  $('states').innerHTML = Object.keys(mod.meta.states || {}).length ? '' : '<p class="muted">靜態模型</p>';
  $('animate').hidden = !Object.keys(mod.meta.states || {}).length;
  for (const [k, s] of Object.entries(mod.meta.states || {})) slider($('states'), k, s, state[k], v => { state[k] = v; model.set?.(state); stage.invalidate(true); });
  $('usage').textContent = mod.meta.usage || '';
  const src = [mod.meta.source].flat().filter(Boolean);
  $('source').textContent = src.length ? `${isModule(mod) ? '萃取自' : '原用於'} ${src.join('、')}` : 'core 內建';
  $('module').hidden = !isModule(mod);
  history.replaceState(null, '', '#' + (isModule(mod) ? 'module:' : '') + mod.meta.id);
  build(true);
}

// 依分類列出（分頁：模型／機構模組）
function fillList() {
  const list = tab === 'modules' ? MODULES : MODELS, cats = {};
  for (const m of list) (cats[m.meta.category] ||= []).push(m);
  $('list').innerHTML = '';
  for (const [cat, items] of Object.entries(cats)) {
    const h = document.createElement('h2'); h.textContent = cat; $('list').appendChild(h);
    for (const m of items) { const b = document.createElement('button'); b.textContent = m.meta.name + (isModule(m) ? `（${m.meta.maturity}）` : ''); b.dataset.id = m.meta.id; b.onclick = () => select(m); b.classList.toggle('on', m === current); $('list').appendChild(b); }
  }
  if (!list.length) $('list').innerHTML = '<p class="muted">還沒有登記的機構模組。第一批（機架與外罩、輸送入出料）從 MotorBodyAOI-1st、MotorBodyAOI-2nd、DRAM-Inspection 萃取後登記。</p>';
  $('count').textContent = tab === 'modules' ? `${MODULES.length} 個機構模組` : `${MODELS.length} 個模型、${Object.keys(cats).length} 個分類`;
  $('note-models').hidden = tab !== 'models'; $('note-modules').hidden = tab !== 'modules';
  $('filter').value = '';
}
function setTab(t) {
  tab = t;
  document.querySelectorAll('#tabs .tab').forEach(b => { const on = b.dataset.tab === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  fillList();
  const list = t === 'modules' ? MODULES : MODELS;
  if (list.length && !list.includes(current)) select(list[0]);
}
document.querySelectorAll('#tabs .tab').forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
// 搜尋：比對名稱、id、分類；沒有符合項目的分類標題一起藏起來
$('filter').oninput = () => {
  const q = $('filter').value.trim().toLowerCase(), all = [...MODELS, ...MODULES]; let head = null, any = false;
  const close = () => { if (head) head.hidden = !any; };
  for (const el of $('list').children) {
    if (el.tagName === 'H2') { close(); head = el; any = false; continue; }
    const m = all.find(x => x.meta.id === el.dataset.id); if (!m) continue;
    el.hidden = !!q && ![m.meta.name, m.meta.id, m.meta.category].some(s => s.toLowerCase().includes(q));
    if (!el.hidden) any = true;
  }
  close();
};
$('animate').onclick = () => { anim = !anim; $('animate').textContent = anim ? '⏸ 停止' : '▶ 來回動作'; };
{
  const h = location.hash.slice(1), mod = h.startsWith('module:') && MODULES.find(m => m.meta.id === h.slice(7));
  if (mod) { tab = 'modules'; setTab('modules'); select(mod); }
  else { fillList(); select(MODELS.find(m => m.meta.id === h) || MODELS[0]); }
}

stage.loop(dt => {
  if (!anim) return false;
  phase += dt * .4; const u = .5 - .5 * Math.cos(phase * Math.PI);
  for (const [k, s] of Object.entries(current.meta.states || {})) state[k] = s.min + (s.max - s.min) * u;
  model.set?.(state); return true;
});
exposeSim({ seekTo: () => { }, setView: id => { const m = MODELS.find(x => x.meta.id === id); if (m) select(m); }, views: MODELS.map(m => m.meta.id), total: 0, play: () => { anim = true; }, pause: () => { anim = false; } });
