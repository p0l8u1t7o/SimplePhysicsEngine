// 設計資料 → 電控與 BOM（平台升級 W42）：I/O 表、電路圖資料、設備清單都從 machine.json 算出來，不另外手填一份。
//   axesOf(m)          軸與致動器：由動作步驟用到的可動狀態列出，行程與最高速度取自步驟
//   electricalPlan(m)  電路圖資料（和第二段 segment2.json 同一種寫法，studio 的 circuit.mjs 直接用）
//   bomOf(m)           這次要買或要做的東西：項目、內含的零件、電控裝置、線材，依元件編號或品名合併數量；既有設備不列
//   compareBom(rows, lines)  和平台的成本表比：少列、數量不同、成本表有但設計沒有
//   checkElectrical(m)       電控資料自己有沒有漏接：觸發、影像、電源、手臂控制器、訊號歸屬
// 純資料運算，Node 與網頁都能用；不含成本與圖號。
import { AXIS_DRIVES, DRIVES, DEVICE_KINDS, LINK_KINDS, stateOf } from './schema.js';

const list = (m, k) => m[k] || [];
const nameOf = (m, id) => { const o = list(m, 'devices').find(d => d.id === id) || list(m, 'items').find(i => i.id === id); return o?.name || id; };

/** 每個會動的狀態一筆：{ id, item, state, drive, existing, min, max, speed, accel }；drive 沒寫時是 null；沒寫起點（state）時 startUnknown，行程只算到動作的目標值（模型的預設位置這裡讀不到，不能當成 0）。兩種 checkElectrical 都會列出來 */
export function axesOf(m) {
  const out = new Map(), items = new Map(m.items.map(i => [i.id, i]));
  for (const s of list(m, 'steps')) {
    if (s.kind !== 'axis') continue;
    const it = items.get(s.actor); if (!it) continue;
    const state = stateOf(it, s) ?? 'pos', from = it.state?.[state], id = `${it.id}.${state}`;
    const a = out.get(id) || { id, item: it.id, state, drive: it.drives?.[state] ?? null, existing: !!it.existing, min: from ?? s.to.value, max: from ?? s.to.value, speed: 0, accel: null, ...(from === undefined ? { startUnknown: true } : {}) };
    a.min = Math.min(a.min, s.to.value); a.max = Math.max(a.max, s.to.value); a.speed = Math.max(a.speed, s.speed || 0); if (s.accel) a.accel = Math.max(a.accel || 0, s.accel);
    out.set(id, a);
  }
  return [...out.values()];
}
/** I/O 點加上端子與線號：設計資料有寫就照寫，沒寫的依種類依序編（XDI:01、W-DI00）；電路圖、I/O 表與 AutoSequence 骨架都用這一份 */
export function ioPoints(m) {
  const n = {}; return list(m, 'io').map(o => { const k = o.id.slice(0, 2); n[k] = (n[k] || 0) + 1; return { ...o, terminal: o.terminal || `X${k}:${String(n[k]).padStart(2, '0')}`, wire: o.wire || `W-${o.id}` }; });
}
const isAxis = a => a.drive === null || AXIS_DRIVES.includes(a.drive);

const SIZE = { isolator: [70, 90, 70], breaker: [54, 90, 70], contactor: [45, 85, 90], safety: [45, 100, 115], plc: [130, 100, 100], 'io-module': [60, 100, 80], 'robot-controller': [320, 180, 300], drive: [50, 170, 170], psu: [60, 125, 115], ups: [220, 90, 300],
  ipc: [220, 180, 380], 'light-controller': [160, 45, 120], switch: [45, 135, 105], valve: [160, 60, 80], terminal: [200, 60, 50], hmi: [270, 210, 50], other: [80, 80, 80] };
const ROW = { isolator: 1, breaker: 1, contactor: 1, psu: 1, plc: 2, 'io-module': 2, safety: 2, switch: 2, drive: 3, 'light-controller': 3, terminal: 4, ipc: 5, 'robot-controller': 5, ups: 5 };
const PANEL = new Set(['isolator', 'breaker', 'contactor', 'safety', 'plc', 'io-module', 'drive', 'psu', 'light-controller', 'switch', 'terminal', 'valve']);
const mark = o => o.existing ? '既有' : '新增';

/** 電路圖資料：{ components, cabinet, electrical }，欄位和第二段的 segment2.json 相同 */
export function electricalPlan(m) {
  const dev = list(m, 'devices'), arms = dev.filter(d => d.kind === 'robot-controller'), plc = dev.find(d => d.kind === 'plc'), axes = axesOf(m).filter(a => isAxis(a) && !a.existing);        // 既有的軸不重畫驅動回路，只列在軸清單
  const cables = l => l.cable ? `；線材 ${[l.cable.name || l.cable.bom || l.cable.part, l.cable.length && `${l.cable.length} m`].filter(Boolean).join(' ')}` : '';
  const usedAxes = axesOf(m), title = a => `${nameOf(m, a.item)} ${a.state}`, aid = a => a.id.replace('.', '-').toUpperCase(), span = a => `${+a.min.toFixed(1)}～${+a.max.toFixed(1)}`;
  return {
    components: dev.filter(d => !['camera', 'light', 'sensor'].includes(d.kind)).map(d => ({ id: d.id, title: d.name, kind: d.kind, size: d.size || SIZE[d.kind] || SIZE.other, row: d.row || ROW[d.kind] || 4, ref: d.part || '', model: d.model || (d.existing ? '既有' : d.part || '示意'),
      role: d.kind, description: [mark(d), DEVICE_KINDS[d.kind], d.note].filter(Boolean).join('；'), panel: PANEL.has(d.kind) })),
    cameras: dev.filter(d => d.kind === 'camera').map(d => ({ id: d.id, title: d.name, ref: d.part || '' })),
    electrical: {
      robot: arms.length ? arms.map(a => `${a.id} ${a.name}`).join('、') : null,
      control: plc ? `${plc.id} / ${mark(plc)}` : '待選',
      links: list(m, 'links').map(l => ({ from: l.from, to: l.to, signals: `${LINK_KINDS[l.kind]}：${l.signals || '—'}${cables(l)}` })),
      safety: { guards: dev.filter(d => d.kind === 'safety').map(d => `${d.name}（${mark(d)}）`).join('、') || '沿用既有設備的急停與防護門：待對照圖面' },
      aux: dev.filter(d => ['ipc', 'ups', 'light-controller', 'camera'].includes(d.kind)).map(d => d.id).join('、') || '—',
      axes: axes.map(a => ({ id: aid(a), title: title(a), model: '示意', role: `行程 ${+(a.max - a.min).toFixed(1)}、最高速度 ${a.speed}（取自動作步驟）` })),
      io: ioPoints(m).map(o => ({ signal: o.id, function: o.function, device: o.device || '', to: o.to || '', circuit: [o.device && `${o.device}${o.to ? ` ↔ ${o.to}` : ''}`, o.circuit || '24 V 現場訊號（選型假設）', o.existing && '既有'].filter(Boolean).join('；'), terminal: o.terminal, wire: o.wire })),
      design: {                 // 逐條的原始資料：圖面只照這裡畫，不補設計沒有的元件
        devices: dev.map(d => ({ id: d.id, name: d.name, kind: d.kind, existing: !!d.existing, model: [d.model, d.part].filter(Boolean).join('／') || (d.existing ? '既有' : '待選') })),
        links: list(m, 'links').map(l => ({ id: l.id, from: l.from, to: l.to, kind: l.kind, signals: l.signals || '', existing: !!l.existing, cable: l.cable ? [l.cable.name || l.cable.bom, l.cable.part, l.cable.length && `${l.cable.length} m`].filter(Boolean).join(' ') : '' })),
        axes: usedAxes.map(a => ({ id: aid(a), title: title(a), drive: DRIVES[a.drive] || '待定', range: span(a), speed: String(a.speed), existing: a.existing })),
      },
      notes: ['本圖的元件、接線、軸與 I/O 由設計資料 machine.json 產生；要改時改設計資料再重產，不要直接改圖。', ...dev.filter(d => d.existing).length ? ['標「既有」的裝置沿用原設備，型號、端子與保護協調要對照原廠圖面。'] : []],
    },
  };
}

/** 這次要買或要做的東西：[{ key, part, name, qty, scene, from: [id] }]（scene：場景裡有畫）；key 是元件編號，沒有編號時是成本表的品名（bom）。工件與既有設備不列，既有設備裡新增的零件要列 */
export function bomOf(m) {
  const rows = new Map(), missing = [];
  const add = (o, id, qty) => {
    const key = o.part || o.bom; if (!key) { missing.push(id); return; }
    const r = rows.get(key) || { key, part: o.part || null, name: o.bom || o.name || o.part, qty: 0, scene: false, from: [] };
    r.qty += qty; if (o.ref) r.scene = true; if (!r.from.includes(id)) r.from.push(id); rows.set(key, r);
  };
  const inner = (o, n) => { for (const p of o.parts || []) if (!p.existing) add(p, o.id, (p.qty || 1) * n); };
  for (const i of m.items) { if (i.type === 'work') continue; if (!i.existing) add(i, i.id, 1); inner(i, 1); }
  for (const d of list(m, 'devices')) {
    const it = d.item && m.items.find(i => i.id === d.item);
    // 裝置對應到場景裡的項目：項目或它內含的零件已經算過同一個編號，就不重複算
    const counted = it && d.part && (it.part === d.part || (it.parts || []).some(p => p.part === d.part));
    if (!d.existing && !d.within && !counted) add(d, d.id, d.qty || 1);        // within：已經算在另一個裝置的品名裡
    inner(d, d.qty || 1);
  }
  for (const l of list(m, 'links')) if (l.cable && !l.existing && !l.cable.existing) add(l.cable, l.id, l.cable.qty || 1);
  return { rows: [...rows.values()], missing };
}

/** 和平台成本表的行（{ line, code, name, qty, unit, labor }）比；工資行不比，單位是「式」的行整筆計價，只看有沒有、不比數量。回傳 [{ kind: 'missing'|'qty'|'extra', key, message, want?, have?, line? }] */
export function compareBom(rows, lines) {
  const out = [], L = lines.filter(l => !l.labor && l.nature !== 'labor' && Number(l.qty) > 0), used = new Set();
  for (const r of rows) {
    const hit = L.filter(l => r.part ? l.code === r.part : !l.code && l.name === r.key); hit.forEach(l => used.add(l));
    const have = hit.reduce((a, l) => a + Number(l.qty), 0), from = r.from.join('、');
    if (!hit.length) out.push({ kind: 'missing', key: r.key, want: r.qty, have: 0, message: `設計有「${r.name}」${r.part ? `（${r.part}）` : ''} ×${r.qty}（${from}），成本表沒有` });
    else if (have !== r.qty && !hit.every(l => l.unit === '式')) out.push({ kind: 'qty', key: r.key, want: r.qty, have, line: hit[0].line, message: `「${r.name}」設計 ×${r.qty}（${from}），成本表 ×${have}（${hit.map(l => l.line).join('、')}）` });
  }
  for (const l of L) if (!used.has(l)) out.push({ kind: 'extra', key: l.code || l.name, have: Number(l.qty), line: l.line, message: `成本表 ${l.line}「${l.name}」×${l.qty} 在設計資料裡找不到` });
  return out;
}

/** 電控資料的漏接檢查：[{ id, message }]。沒有 devices 的資料（還沒做電控）回傳空清單 */
export function checkElectrical(m) {
  const dev = list(m, 'devices'), links = list(m, 'links'), io = list(m, 'io'), out = [], add = (id, message) => out.push({ id, message });
  if (!dev.length) return out;
  const to = (id, ...kinds) => links.filter(l => (l.to === id || l.from === id) && (!kinds.length || kinds.includes(l.kind)));
  const fed = id => to(id, 'power').some(l => l.to === id), signal = id => io.some(o => o.to === id);
  for (const d of dev) {
    if (d.existing) continue;
    if (d.kind === 'camera') {
      if (!to(d.id, 'usb3', 'network').length) add(d.id, '相機沒有接影像線（usb3 或 network）');
      if (!to(d.id, 'trigger').some(l => l.to === d.id) && !signal(d.id)) add(d.id, '相機沒有觸發來源（trigger 接線，或 I/O 的 to 指到它）');
      if (!fed(d.id) && !to(d.id, 'usb3').length) add(d.id, '相機沒有電源（power 接線；USB3 供電的不用）');
    } else if (d.kind === 'light') { if (!to(d.id, 'light', 'power').some(l => l.to === d.id)) add(d.id, '光源沒有接控制器或電源'); }
    else if (d.kind === 'light-controller') {
      if (!fed(d.id)) add(d.id, '光源控制器沒有電源');
      if (!to(d.id, 'trigger').some(l => l.to === d.id) && !signal(d.id)) add(d.id, '光源控制器沒有觸發來源');
      if (!to(d.id, 'light').length) add(d.id, '光源控制器沒有接光源');
    } else if (['ipc', 'plc', 'drive', 'switch', 'io-module', 'robot-controller'].includes(d.kind) && !fed(d.id)) add(d.id, `${DEVICE_KINDS[d.kind]}沒有電源`);
  }
  const arms = m.items.filter(i => /^(denso|fanuc|abb|yaskawa|kuka|epson)-/.test(i.ref));
  for (const a of arms) if (!dev.some(d => d.kind === 'robot-controller' && d.item === a.id)) add(a.id, `手臂 ${a.name || a.id} 沒有對應的控制器（devices 的 item）`);
  for (const o of io) if (!o.device) add(o.id, `訊號「${o.function}」沒有寫屬於哪一台控制器（device）`);
  const term = new Map(); for (const o of io) if (o.terminal) { const k = `${o.device || ''} ${o.terminal}`; if (term.has(k)) add(o.id, `端子 ${o.terminal} 和 ${term.get(k)} 重複`); else term.set(k, o.id); }
  const fn = new Map(); for (const o of io) { const k = `${o.dir} ${o.function}`; if (fn.has(k)) add(o.id, `用途和 ${fn.get(k)} 相同（${o.function}）`); else fn.set(k, o.id); }
  for (const a of axesOf(m)) { if (!a.drive) add(a.item, `${a.state} 沒有寫由什麼推動（drives）`); if (a.startUnknown) add(a.item, `${a.state} 沒有寫起點（state），行程只算到動作的目標值`); }
  const rows = bomOf(m); for (const id of rows.missing) add(id, '新增的項目沒有元件編號（part），也沒有成本表的品名（bom）');
  return out;
}
