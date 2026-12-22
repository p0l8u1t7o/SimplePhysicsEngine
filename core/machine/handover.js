// 設計資料 → AutoSequence 骨架（平台升級 W44）：純資料運算，不讀寫檔案。輸出三份：
//   fragment  md-fragment.json：機台描述檔（MD 2.x）裡由本平台擁有的欄位——設備、I/O、軸、致動器、感測器、手臂、單元
//   design    design-values.json：軸行程、速度、加速度、手臂關節上限、致動器行程時間的設計建議值；第一次匯入時採用，之後以 AutoSequence 為準
//   sequence  sequence.json：每個配方的步驟、先後、確認訊號、估計時間與逾時建議（MD 沒有放動作順序的欄位）
// AutoSequence 擁有的欄位（address、tagName、connection、scene、travel、vMax、tasks…）不寫進 fragment；core/tools/autosequence.mjs 用它的 schema 逐欄確認。
// 沒有把握的內容（例如既有設備的軸由哪一台控制）寫進 provenance.assumptions，不當成事實。
import { ACTUATOR_DEFAULTS } from '../twin/md.js';
import { axesOf, ioPoints } from './electrical.js';
import { stepDeps } from './schema.js';

export const MD_SCHEMA = 'zqs.machine-description/2.0';
const zh = t => ({ 'zh-Hant': String(t).slice(0, 200) });
const tail = id => String(id).replace(/[^A-Za-z0-9_-]/g, '-').replace(/^[_-]+/, '').slice(0, 60);
const DEVICE = {        // 裝置種類 → MD 的設備種類與能力；沒列的（開關、端子台、光源本體…）控制程式碰不到，不輸出
  plc: ['Plc', ['word_memory', 'digital_io']], 'io-module': ['Other', []], 'robot-controller': ['Robot', ['robot']], drive: ['Motion', ['axis']], 'light-controller': ['Light', ['light']],
  ipc: ['Vision', ['vision_station']], camera: ['Camera', ['camera']], psu: ['PowerSupply', []],
};
const ACTUATOR = { cylinder: 'airCylinder', gripper: 'gripper', vacuum: 'vacuum', motor: 'other' }, MOTOR = { actions: ['run', 'stop'], states: ['stopped', 'running'] };
const ROTARY = new Set(['rotary-servo']), clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== ''));
const actionsOf = a => a.type === 'other' ? MOTOR : ACTUATOR_DEFAULTS[a.type];

/**
 * @param m           設計資料（要有 devices）
 * @param o.name      站的資料夾名稱（機台識別名稱）
 * @param o.arms      { 手臂項目 id: { vendor, model, joints: [名稱], linear: Set, limits: { j1: [min, max] }, speed: { j1: 度/s 或 mm/s } } }
 * @param o.schedule  { 配方 id: Map(步驟 id → { start, dur }) }：編譯後的時間；沒有就不寫時間與逾時
 * @param o.revision  這份設計的版次文字（例如 rev 4／提交編號）
 */
export function autosequenceSkeleton(m, { name, arms = {}, schedule = {}, revision = `machine.json rev ${m.rev}` } = {}) {
  const unit = 'U-MAIN', items = new Map(m.items.map(i => [i.id, i])), devs = m.devices || [], links = m.links || [], io = ioPoints(m), assumptions = [], skipped = [];
  const mcName = tail(name || m.id).replace(/^[^A-Za-z]+/, ''), title = id => items.get(id)?.name || id;
  const dev = id => `dev-${tail(id)}`, ioId = id => `io-${tail(id)}`, out = devs.filter(d => DEVICE[d.kind]);
  const plc = out.find(d => d.kind === 'plc'), assume = (entity, fields, note) => assumptions.push({ entity, fields, note: zh(note) });

  // ---- 軸與致動器：同一個可動狀態只會是其中一種
  const used = axesOf(m), moving = new Map(), axes = [], actuators = [], values = { axes: [], actuators: [], robots: [] };
  for (const a of used) {
    if (a.drive === null) { skipped.push(`${a.id}：設計資料沒有寫由什麼推動（drives）`); continue; }
    const label = `${title(a.item)} ${a.state}`, type = ACTUATOR[a.drive];
    if (type) { const id = `act-${tail(a.id.replace('.', '-'))}`; actuators.push(clean({ id, name: zh(label), type, unit, ...(type === 'other' ? MOTOR : {}) })); moving.set(a.id, { id, type, a }); continue; }
    const id = `ax-${tail(a.id.replace('.', '-'))}`, own = out.find(d => d.kind === 'drive' && d.item === a.item) || out.find(d => d.kind === 'drive'), host = own || plc, rotary = ROTARY.has(a.drive);
    if (!host) { skipped.push(`${a.id}：設計資料沒有軸控制器，也沒有 PLC`); continue; }
    axes.push({ id, name: zh(label), device: dev(host.id), unit, kind: rotary ? 'rotary' : 'linear', posUnit: rotary ? 'deg' : 'mm' }); moving.set(a.id, { id, type: 'axis', a });
    if (!own) assume(id, ['device'], `設計資料沒有列軸控制器，先掛在 ${host.name}；要對照${a.existing ? '原設備的' : ''}電控圖面`);
    values.axes.push(clean({ id, posUnit: rotary ? 'deg' : 'mm', index: axes.filter(x => x.device === dev(host.id)).length - 1, travel: [+a.min.toFixed(3), +a.max.toFixed(3)], vMax: a.speed, aMax: a.accel || undefined, existing: a.existing || undefined }));
  }
  const axisHosts = new Set(axes.map(a => a.device)), ioHosts = new Set(io.map(o => dev(o.device || plc?.id)));

  // ---- 設備：能力依實際用到的補上（手臂控制器有 I/O 才宣告 digital_io）
  const parent = d => { const l = d.kind === 'camera' && links.find(k => ['usb3', 'network'].includes(k.kind) && [k.from, k.to].includes(d.id)), other = l && (l.from === d.id ? l.to : l.from); return other && devs.find(x => x.id === other)?.kind === 'ipc' ? dev(other) : d.kind === 'io-module' && plc ? dev(plc.id) : undefined; };
  const devices = out.map(d => { const [category, caps] = DEVICE[d.kind], id = dev(d.id);
    return clean({ id, name: zh(d.name), category, capabilities: [...new Set([...caps, ...(ioHosts.has(id) ? ['digital_io', ...(io.some(o => dev(o.device || plc?.id) === id && /^A/.test(o.dir)) ? ['analog_io'] : [])] : []), ...(axisHosts.has(id) ? ['axis'] : [])])], model: d.model, attachedTo: parent(d), ...(d.existing ? { description: zh(`既有設備${d.note ? `；${d.note}` : ''}`) } : d.note ? { description: zh(d.note) } : {}) }); });

  // ---- I/O 與感測器
  const known = new Set(devices.map(d => d.id)), points = [], sensors = [];
  for (const o of io) {
    const host = dev(o.device || plc?.id); if (!known.has(host)) { skipped.push(`${o.id}：控制器 ${o.device || '（沒寫）'} 不在輸出的設備裡`); continue; }
    const act = o.drives && moving.get(o.drives.of), at = o.sensor?.of && moving.get(o.sensor.of);
    points.push(clean({ id: ioId(o.id), device: host, dir: o.dir, unit, function: zh(o.function), signalCode: o.id, terminal: o.terminal, wire: o.wire, drives: act && act.type !== 'axis' ? { actuator: act.id, action: o.drives.action } : undefined }));
    if (!/^.I$/.test(o.dir)) continue;
    sensors.push(clean({ id: `sen-${tail(o.id)}`, type: o.sensor?.type || 'other', io: ioId(o.id), ...(at && at.type !== 'axis' ? { actuator: at.id, at: o.sensor.at } : at ? { axis: at.id } : {}) }));
    if (!o.sensor?.type) assume(`sen-${tail(o.id)}`, ['type'], '設計資料沒有寫感測器型式（io 的 sensor）');
  }

  // ---- 手臂
  const robots = [];
  for (const [id, A] of Object.entries(arms)) {
    const c = devs.find(d => d.kind === 'robot-controller' && d.item === id); if (!c) { skipped.push(`${id}：手臂沒有對應的控制器`); continue; }
    const held = [...new Set([...m.items, ...(m.recipes || []).flatMap(r => (r.start || []).map(s => ({ ...items.get(s.item), ...s, id: s.item })))].filter(i => i.attach?.to?.split('.')[0] === id).map(i => i.id).concat((m.steps || []).filter(s => s.carry && s.carry.by.split('.')[0] === id && items.get(s.carry.item)?.type !== 'work').map(s => s.carry.item)))];
    const rb = `rb-${tail(id)}`, J = A.joints.map(n => n.toUpperCase());
    robots.push(clean({ id: rb, name: zh(title(id)), device: dev(c.id), vendor: A.vendor, model: A.model, unit, joints: J.map(name => ({ name })), tools: held.length ? held.map(t => ({ name: t.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32), title: zh(title(t)) })) : undefined }));
    values.robots.push({ id: rb, joints: A.joints.map((n, i) => ({ name: J[i], range: A.limits[n].map(v => +v.toFixed(3)), vMax: +A.speed[n].toFixed(3) })) });
  }

  // ---- 動作順序
  const entity = id => arms[id] ? `rb-${tail(id)}` : [...moving.values()].find(x => x.a.item === id)?.id ?? null, recipes = (m.recipes?.length ? m.recipes : [{ id: 'default', name: '預設' }]).map(r => {
    const T = schedule[r.id] || new Map(), own = (m.steps || []).filter(s => !s.recipe || s.recipe === r.id), deps = stepDeps(m, own), steps = own.map(s => {
      const before = deps.get(s.id).deps, t = T.get(s.id), k = s.kind === 'axis' ? moving.get(`${s.actor}.${s.to?.state ?? Object.keys(items.get(s.actor)?.state || {})[0] ?? 'pos'}`) : null;
      const target = s.kind === 'axis' ? (k && k.type !== 'axis' ? { value: s.to.value } : { position: s.to.value }) : s.to ? clean({ joints: s.to.joints, port: s.to.port, above: s.to.above, pos: s.to.pos, rot: s.to.rot }) : undefined;
      return clean({ id: s.id, label: s.label, station: s.station, actor: k?.id ?? entity(s.actor) ?? undefined, item: s.actor, kind: s.kind, name: s.name, target, speed: s.speed, after: before.length ? before : undefined, confirm: s.confirm?.map(ioId),
        carry: s.carry, ...(t ? { duration: +t.dur.toFixed(3), timeout: timeoutFor(t.dur) } : {}) });
    });
    for (const s of steps) if (s.duration > 0 && !s.confirm && s.actor && !s.actor.startsWith('rb-') && !s.actor.startsWith('ax-')) s.unconfirmed = true;        // 氣動動作沒有到位訊號
    return { id: r.id, name: r.name, steps };
  });
  for (const a of actuators) { const move = recipes.flatMap(r => (m.steps || []).filter(s => s.kind === 'axis' && moving.get(`${s.actor}.${s.to?.state ?? Object.keys(items.get(s.actor)?.state || {})[0] ?? 'pos'}`)?.id === a.id).map(s => schedule[r.id]?.get(s.id)?.dur)).filter(v => v > 0);
    if (move.length) values.actuators.push({ id: a.id, travelTime: Object.fromEntries(actionsOf(a).actions.map(n => [n, +Math.max(...move).toFixed(3)])) }); }

  const fragment = clean({ schema: MD_SCHEMA, machine: { id: `mc-${mcName}`, name: mcName, units: [unit] },
    units: [{ id: unit, name: zh(m.title || name || m.id), stations: (m.stations || []).map(s => s.id), description: zh('整台設備先當成一個單元；要分開啟停時再拆') }],
    devices, ...(axes.length ? { axes } : {}), ...(points.length ? { io: points } : {}), ...(actuators.length ? { actuators } : {}), ...(sensors.length ? { sensors } : {}), ...(robots.length ? { robots } : {}),
    provenance: clean({ createdBy: 'SPE', speProject: name, speRevision: revision, sources: ['web/machine.json'], assumptions: assumptions.length ? assumptions : undefined }) });
  return { fragment, skipped,
    design: { format: 1, machine: fragment.machine.id, revision, note: '設計建議值，不是實測。第一次匯入時採用，之後以 AutoSequence 為準。travel 是動作用到的範圍，不是機械行程。', ...values },
    sequence: { format: 1, machine: fragment.machine.id, revision, note: 'duration 是 3D 模擬的秒數；timeout 是建議值（時間的 2 倍，至少多 1 秒），要依現場調整。', stations: m.stations || [], recipes } };
}
/** 逾時建議：估計時間的 2 倍，而且至少多 1 秒，進位到 0.5 秒 */
export const timeoutFor = dur => Math.ceil(Math.max(dur * 2, dur + 1) * 2 - 1e-9) / 2;

/** 把骨架與設計建議值合成一份完整的 MD（AutoSequence 第一次匯入時的樣子；驗證用） */
export function mergeSkeleton({ fragment, design }) {
  const by = (k, id) => design[k].find(x => x.id === id) || {};
  return { ...fragment,
    ...(fragment.axes ? { axes: fragment.axes.map(a => { const v = by('axes', a.id); return { ...a, index: v.index, travel: v.travel, vMax: v.vMax, aMax: v.aMax ?? v.vMax * 4 }; }) } : {}),       // 沒有加速度的軸：先當成 0.25 秒加速到最高速度
    ...(fragment.actuators ? { actuators: fragment.actuators.map(a => { const v = by('actuators', a.id); return v.travelTime ? { ...a, travelTime: v.travelTime } : a; }) } : {}),
    ...(fragment.robots ? { robots: fragment.robots.map(r => { const v = by('robots', r.id); return { ...r, joints: r.joints.map((j, i) => ({ ...j, range: v.joints[i].range, vMax: v.joints[i].vMax })) }; }) } : {}) };
}

/** fragment 裡不屬於本平台的欄位：schemas 是 { 檔名（不含路徑）: schema }；回傳 [路徑]。擁有者以 AutoSequence 的 x-owner 為準 */
export function ownerViolations(fragment, schemas) {
  const root = schemas['machine-description.schema.json'], bad = [];
  const resolve = (s, base) => { while (s?.$ref) { const [file, frag] = s.$ref.split('#'); const doc = file ? schemas[file.split('/').at(-1)] : base; if (!doc) return [null, base]; base = doc; s = frag ? frag.split('/').slice(1).reduce((o, k) => o?.[k], doc) : doc; } return [s, base]; };
  const walk = (v, s0, base0, path) => {
    const [s, base] = resolve(s0, base0); if (!s) return;
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, s.items, base, `${path}[${x?.id || i}]`)); return; }
    if (!v || typeof v !== 'object' || !s.properties) return;
    for (const [k, x] of Object.entries(v)) { const p = s.properties[k], at = path ? `${path}.${k}` : k; if (!p) { bad.push(`${at}（schema 沒有這個欄位）`); continue; } const own = [].concat(p['x-owner'] || 'SPE'); if (!own.includes('SPE')) bad.push(`${at}（${own.join('、')} 擁有）`); else walk(x, p, base, at); }
  };
  walk(fragment, root, root, ''); return bad;
}
