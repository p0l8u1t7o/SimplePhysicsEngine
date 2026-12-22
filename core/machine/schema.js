// 設計資料 machine.json 的格式與檢查（平台升級 W07，2026-12-22 拍板）：一台機器由什麼組成、怎麼動、怎麼接。
// 網頁、Node 檢查與 3D工作室共用，不依賴 three。說明與完整範例見 ./README.md。
//
// 檔案放在站的 web/machine.json，會隨網站發布：不能放成本、圖號、公差（不認得的欄位一律當成錯誤，擋下順手加進去的資料）。
// 單位 mm、度、秒、kg；座標和場景相同（X 往東、Y 往上、Z 往南）。
import { PART_CODE } from '../modules/contract.js';

export const FORMAT = 1;
export const ITEM_TYPES = { model: '市購元件', module: '機構模組', make: '加工件', work: '工件' };
export const STEP_KINDS = {
  ptp: '手臂點到點', lin: '手臂直線', axis: '伺服軸或滑台', action: '模組的命名動作', process: '製程（時間另有依據）', wait: '等訊號',
};
/** 可以用 id 指認的清單；id 在整份資料裡不重複 */
export const LISTS = ['items', 'optics', 'devices', 'links', 'io', 'stations', 'recipes', 'steps'];
// 可動狀態由什麼推動：伺服、步進、一般馬達列成軸；其餘是致動器（電磁閥）
export const DRIVES = { servo: '伺服', 'rotary-servo': '旋轉伺服／直驅', stepper: '步進', motor: '一般馬達', cylinder: '氣缸', gripper: '氣動夾爪', vacuum: '真空' };
export const AXIS_DRIVES = ['servo', 'rotary-servo', 'stepper', 'motor'];
// 電控裝置的種類：代號字首照本庫電路圖的慣例（PLC1、RC1、IPC1…）
export const DEVICE_KINDS = {
  isolator: '電源隔離開關', breaker: '斷路器', contactor: '接觸器', safety: '安全控制器或安全繼電器', plc: 'PLC', 'io-module': 'I/O 模組', 'robot-controller': '手臂控制器', drive: '伺服驅動器', psu: '電源供應器', ups: 'UPS',
  ipc: '工控機', 'light-controller': '光源控制器', camera: '相機', light: '光源', switch: '網路交換器', hmi: '人機介面', valve: '電磁閥組', sensor: '感測器', terminal: '端子台與線槽', other: '其他',
};
export const LINK_KINDS = { io: 'I/O 訊號', trigger: '觸發', network: '網路', usb3: 'USB3', light: '光源輸出', power: '電源', safety: '安全訊號' };
const MOVES = new Set(['ptp', 'lin', 'axis']);

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const num = v => typeof v === 'number' && Number.isFinite(v);
const text = v => typeof v === 'string' && v.trim() !== '';
const ID = /^[A-Za-z][A-Za-z0-9_-]*$/, SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/, SIGNAL = /^(DI|DO|AI|AO)\d{2,3}$/;

// 欄位的型別：[說明, 判斷]
const T = {
  text: ['要是文字', text],
  num: ['要是數字', num],
  pos: ['要是大於 0 的數字', v => num(v) && v > 0],
  nonneg: ['要是 0 以上的數字', v => num(v) && v >= 0],
  use: ['要大於 0、不超過 1', v => num(v) && v > 0 && v <= 1],
  vec3: ['要是 [x, y, z]', v => Array.isArray(v) && v.length === 3 && v.every(num)],
  ids: ['要是 id 陣列，不能重複', v => Array.isArray(v) && v.every(x => typeof x === 'string') && new Set(v).size === v.length],
  numbers: ['要是 { 名稱: 數字 }', v => isObj(v) && Object.keys(v).length > 0 && Object.values(v).every(num)],
  params: ['要是 { 參數: 數字 }', v => isObj(v) && Object.values(v).every(num)],
  bool: ['要是 true 或 false', v => typeof v === 'boolean'],
  count: ['要是 1 以上的整數', v => Number.isInteger(v) && v >= 1],
  drives: [`要是 { 狀態: ${Object.keys(DRIVES).join('／')} }`, v => isObj(v) && Object.keys(v).length > 0 && Object.values(v).every(x => x in DRIVES)],
  size: ['要是 [寬, 高, 深]（大於 0）', v => Array.isArray(v) && v.length === 3 && v.every(x => num(x) && x > 0)],
  sign: ['要是 1 或 −1', v => v === 1 || v === -1],
  one: list => [`要是 ${list.join('／')}`, v => list.includes(v)],
  match: (re, why) => [why, v => typeof v === 'string' && re.test(v)],
  obj: fields => ['要是物件', isObj, fields],
};
// 欄位表：{ 名稱: 型別 }，名稱後面加 ! 是必填。順序就是存檔的欄位順序（formatMachine）
const SENSOR_TYPES = ['reed', 'photoEye', 'proximity', 'vacuumSwitch', 'pressureSwitch', 'limitSwitch', 'inPosition', 'levelSwitch', 'other'];        // 和 AutoSequence 的 MD 相同
const ITEM = {
  'id!': T.match(ID, '要用英文字母開頭，只能有英數、_、-'), 'type!': T.one(Object.keys(ITEM_TYPES)), 'ref!': T.match(/^(local:)?[a-z0-9]+(-[a-z0-9]+)*$/, '要是模型或模組的 id，站內自有的用 local: 開頭'),
  name: T.text, part: T.match(PART_CODE, '要是元件編號（P-00000）'),
  pos: T.vec3, attach: T.obj({ 'to!': T.match(/^[^.]+\.[^.]+$/, '要是「項目.介面埠」'), 'port!': T.text }), offset: T.vec3, rot: T.vec3, params: T.params, state: T.numbers,
  existing: T.bool, bom: T.text, parts: ['要是陣列', Array.isArray], drives: T.drives, note: T.text,
};
// 設備裡面不另外列成項目的東西（支架上的相機、工控機裡的擴充卡）：只用來算 BOM
const PART = { part: ITEM.part, name: T.text, qty: T.count, bom: T.text, existing: T.bool, note: T.text };
const DEVICE = {
  'id!': ITEM['id!'], 'name!': T.text, 'kind!': T.one(Object.keys(DEVICE_KINDS)), item: T.text, part: ITEM.part, qty: T.count, bom: T.text, within: T.text, existing: T.bool, model: T.text, size: T.size, row: T.count, parts: ITEM.parts, note: T.text,
};
const LINK = { 'id!': ITEM['id!'], 'from!': T.text, 'to!': T.text, 'kind!': T.one(Object.keys(LINK_KINDS)), signals: T.text, cable: T.obj({ ...PART, length: T.pos }), existing: T.bool, note: T.text };
const OPTICS = {
  'id!': ITEM['id!'], name: T.text, 'camera!': T.text, lens: T.text, 'light!': T.text, 'wd!': T.pos, 'target!': T.obj({ 'w!': T.pos, 'h!': T.pos, heightRange: T.nonneg }), 'defect!': T.pos, material: T.text, note: T.text,
};
const IO = { 'id!': T.match(SIGNAL, '要是 DI00、DO01、AI00 這種格式'), 'dir!': T.one(['DI', 'DO', 'AI', 'AO']), 'function!': T.text, item: T.text, device: T.text, to: T.text, circuit: T.text, terminal: T.text, wire: T.text,
  sensor: T.obj({ 'type!': T.one(SENSOR_TYPES), of: T.match(/^[^.]+\.[^.]+$/, '要是「項目.狀態」'), at: T.text }), drives: T.obj({ 'of!': T.match(/^[^.]+\.[^.]+$/, '要是「項目.狀態」'), 'action!': T.text }), existing: T.bool, note: T.text };
const NAMED = { 'id!': ITEM['id!'], 'name!': T.text, note: T.text };
// 配方開始時和平常不同的項目（例如換線前手上裝的是另一支夾爪）：attach 整個換掉（連同 offset、rot），state 只蓋掉有寫的
const START = { 'item!': T.text, attach: ITEM.attach, offset: T.vec3, rot: T.vec3, state: T.numbers };
const RECIPE = { ...NAMED, start: ['要是陣列', Array.isArray] };
const HOLDER = T.match(/^[^.]+(\.[^.]+)?$/, '要是「項目」或「項目.介面埠」');
const STEP = {
  'id!': ITEM['id!'], recipe: T.text, station: T.text, 'actor!': T.text, 'kind!': T.one(Object.keys(STEP_KINDS)), name: T.text,
  to: T.obj({ port: T.match(/^[^.]+\.[^.]+$/, '要是「項目.介面埠」'), above: T.num, pos: T.vec3, rot: T.vec3, joints: T.numbers, value: T.num, state: T.text }),
  posture: T.obj({ elbow: T.sign, wrist: T.sign, shoulder: T.sign }), use: T.use, speed: T.pos, accel: T.pos, payload: T.nonneg, dur: T.pos, basis: T.text, after: T.ids, confirm: T.ids, carry: T.obj({ 'item!': T.text, 'by!': HOLDER }), label: T.text, sub: T.text, note: T.text,
};
const TOP = {
  'format!': T.one([FORMAT]), 'id!': T.match(SLUG, '要用小寫英數與連字號'), 'rev!': ['要是 0 以上的整數', v => Number.isInteger(v) && v >= 0], title: T.text,
  'items!': ['要是陣列', Array.isArray], optics: ['要是陣列', Array.isArray], devices: ['要是陣列', Array.isArray], links: ['要是陣列', Array.isArray], io: ['要是陣列', Array.isArray], stations: ['要是陣列', Array.isArray], recipes: ['要是陣列', Array.isArray], steps: ['要是陣列', Array.isArray],
  ext: T.match(/^\.\/js\/(?!.*\.\.)[\w./-]+\.js$/, '要是 ./js/ 底下的 .js 檔'),
};
const FIELDS = { items: ITEM, optics: OPTICS, devices: DEVICE, links: LINK, io: IO, stations: NAMED, recipes: RECIPE, steps: STEP };

function checkFields(o, fields, where, err) {
  if (!isObj(o)) { err(where, '要是物件'); return false; }
  const known = new Map(Object.keys(fields).map(k => [k.replace('!', ''), k]));
  for (const k of Object.keys(o)) if (!known.has(k)) err(where, `不認得的欄位 ${k}（可用：${[...known.keys()].join('、')}）`);
  for (const [k, key] of known) {
    if (o[k] === undefined) { if (key.endsWith('!')) err(where, `缺 ${k}`); continue; }
    const [why, ok, sub] = fields[key];
    if (!ok(o[k])) err(where, `${k} ${why}`); else if (sub) checkFields(o[k], sub, `${where}.${k}`, err);
  }
  return true;
}

/** axis 步驟動的是哪一個狀態：to.state 有寫就用；沒寫時，只寫了一個 drives 就是它，再來是第一個狀態。編譯、電控、AutoSequence 骨架都用這一份 */
export const stateOf = (it, s) => { const d = Object.keys(it.drives || {}); return s.to?.state ?? (d.length === 1 ? d[0] : Object.keys(it.state || {}).sort()[0]); };

// 找循環：next(id) → 相鄰的 id；回傳第一個循環的 id 清單（頭尾相同），沒有就是 null。用堆疊，不怕很長的步驟鏈
export function findCycle(ids, next) {
  const state = new Map();                              // 1＝在目前路徑上、2＝已查完
  for (const root of ids) {
    if (state.has(root)) continue;
    const path = [root], iters = [next(root)[Symbol.iterator]()]; state.set(root, 1);
    while (path.length) {
      const n = iters[iters.length - 1].next();
      if (n.done) { state.set(path.pop(), 2); iters.pop(); continue; }
      const s = state.get(n.value);
      if (s === 1) return [...path.slice(path.indexOf(n.value)), n.value];
      if (!s) { state.set(n.value, 1); path.push(n.value); iters.push(next(n.value)[Symbol.iterator]()); }
    }
  }
  return null;
}

/** 某個配方開始時的項目：套用配方的 start（安裝位置整組換掉、狀態只蓋掉有寫的） */
export const itemsOf = (m, recipe = null) => {
  const list = (m.recipes || []).find(r => r?.id === recipe)?.start, over = new Map((Array.isArray(list) ? list : []).filter(isObj).map(o => [o.item, o]));
  return m.items.map(i => {
    const o = over.get(i?.id); if (!o) return i;
    const { pos, attach, offset, rot, ...rest } = i, place = o.attach ? { attach: o.attach, ...(o.offset ? { offset: o.offset } : {}), ...(o.rot ? { rot: o.rot } : {}) } : Object.fromEntries(Object.entries({ pos, attach, offset, rot }).filter(([, v]) => v !== undefined));
    return { ...rest, ...place, ...(o.state || i.state ? { state: { ...i.state, ...o.state } } : {}) };
  });
};
/** 某個配方要跑的步驟（沒填 recipe 的步驟每個配方都跑）；沒有配方時就是全部 */
export const stepsOf = (m, recipe = null) => (m.steps || []).filter(s => s.recipe === undefined || s.recipe === recipe);

/**
 * 每個步驟開始前要先完成的步驟：同一個 actor 的前一步、after、要等的訊號。檢查循環與排程用同一份。
 * 等訊號：confirm 的訊號屬於別的項目（io.item），或 kind 是 wait 時，等那個項目在清單裡排在前面的最後一步做完；
 *   前面沒有步驟、或訊號沒寫 item，就是外部訊號：排程當成立即成立，列在 external。
 *   一般步驟的 confirm 如果是自己的訊號，代表「做完的確認」，不用等。
 * @param steps  stepsOf() 的結果
 * @returns Map(步驟 id → { deps: [步驟 id], external: [訊號 id] })
 */
export function stepDeps(m, steps) {
  const ids = new Set(steps.map(s => s.id)), io = new Map((m.io || []).map(o => [o.id, o])), last = new Map(), out = new Map();
  for (const s of steps) {
    const deps = [], external = [];
    if (last.has(s.actor)) deps.push(last.get(s.actor));
    if (Array.isArray(s.after)) for (const a of s.after) if (ids.has(a)) deps.push(a);
    if (Array.isArray(s.confirm)) for (const c of s.confirm) {
      const from = io.get(c)?.item;
      if (from === s.actor && s.kind !== 'wait') continue;
      if (last.has(from)) deps.push(last.get(from)); else external.push(c);
    }
    out.set(s.id, { deps: [...new Set(deps)], external }); last.set(s.actor, s.id);
  }
  return out;
}

/**
 * 檢查一份設計資料
 * @param m          machine.json 的內容
 * @param o.metaOf   選填 (項目) => meta | null | undefined：查得到 meta 時連同參數名稱與範圍、可動狀態的名稱一起檢查；null＝找不到這個 ref；undefined＝不檢查
 * @returns {{ ok, errors: [{ where, message }] }}  where 是項目的 id（或欄位位置）
 */
export function validateMachine(m, { metaOf = () => undefined } = {}) {
  const errors = [], err = (where, message) => errors.push({ where, message });
  if (!checkFields(m, TOP, 'machine', err)) return { ok: false, errors };
  const lists = Object.fromEntries(LISTS.map(k => [k, Array.isArray(m[k]) ? m[k] : []])), seen = new Map(), by = {};
  for (const k of LISTS) {
    by[k] = new Map();
    lists[k].forEach((o, i) => {
      const where = isObj(o) && typeof o.id === 'string' ? o.id : `${k}[${i}]`;
      if (!checkFields(o, FIELDS[k], where, err) || typeof o.id !== 'string') return;
      if (seen.has(o.id)) err(where, `id 重複（${seen.get(o.id)} 與 ${k}）`); else { seen.set(o.id, k); by[k].set(o.id, o); }
    });
  }
  const item = id => by.items.has(id), ofPort = p => typeof p === 'string' ? p.split('.')[0] : '';

  for (const it of by.items.values()) {
    if ((it.pos === undefined) === (it.attach === undefined)) err(it.id, 'pos 與 attach 要剛好填一個');
    if (it.offset !== undefined && it.attach === undefined) err(it.id, 'offset 只能和 attach 一起用');
    if (it.attach && !item(ofPort(it.attach.to))) err(it.id, `attach.to 的項目不存在（${it.attach.to}）`);
    const meta = metaOf(it);
    if (meta === null) err(it.id, `找不到 ${ITEM_TYPES[it.type] || '項目'} ${it.ref}`);
    else if (meta && isObj(it.params)) for (const [k, v] of Object.entries(it.params)) {
      const p = meta.params?.[k];
      if (!p) err(it.id, `${it.ref} 沒有參數 ${k}（可用：${Object.keys(meta.params || {}).join('、') || '無'}）`);
      else if (num(v) && (v < p.min || v > p.max)) err(it.id, `參數 ${k} ＝ ${v} 超出範圍 ${p.min}～${p.max}`);
    }
    if (meta && isObj(it.state)) for (const k of Object.keys(it.state)) if (!meta.states?.[k]) err(it.id, `${it.ref} 沒有狀態 ${k}（可用：${Object.keys(meta.states || {}).join('、') || '無'}）`);
  }
  for (const r of by.recipes.values()) for (const [i, o] of (Array.isArray(r.start) ? r.start : []).entries()) {
    const where = `${r.id}.start[${i}]`; if (!checkFields(o, START, where, err)) continue;
    if (!item(o.item)) err(where, `item 的項目不存在（${o.item}）`);
    if (o.attach === undefined && o.state === undefined) err(where, '要填 attach 或 state');
    if (o.attach && !item(ofPort(o.attach.to))) err(where, `attach.to 的項目不存在（${o.attach.to}）`);
    if ((o.offset !== undefined || o.rot !== undefined) && o.attach === undefined) err(where, 'offset 與 rot 要和 attach 一起填');
    if (r.start.findIndex(x => x?.item === o.item) !== i) err(where, `${o.item} 重複`);
    const meta = by.items.has(o.item) ? metaOf(by.items.get(o.item)) : null;
    if (meta && isObj(o.state)) for (const k of Object.keys(o.state)) if (!meta.states?.[k]) err(where, `${o.item} 沒有狀態 ${k}`);
  }
  for (const r of by.recipes.size ? by.recipes.keys() : [null]) {
    const at = new Map(itemsOf({ items: lists.items, recipes: lists.recipes }, r).filter(isObj).map(i => [i.id, i])), hung = findCycle(by.items.keys(), id => { const to = ofPort(at.get(id)?.attach?.to); return item(to) ? [to] : []; });
    if (hung) { err(hung[0], `互相依附成循環：${hung.join(' → ')}`); break; }
  }

  // 鏡頭與沒有模型的光源不是單獨的項目：可以寫元件編號，但那個編號要在相機項目的 parts 裡
  const inCamera = o => new Set((Array.isArray(by.items.get(o.camera)?.parts) ? by.items.get(o.camera).parts : []).map(p => p?.part).filter(Boolean));
  for (const o of by.optics.values()) for (const k of ['camera', 'lens', 'light']) if (o[k] !== undefined && !item(o[k]) && (k === 'camera' || !inCamera(o).has(o[k]))) err(o.id, `${k} 的項目不存在（${o[k]}）${k === 'camera' ? '' : '；寫元件編號時要列在相機項目的 parts'}`);
  for (const o of by.io.values()) {
    if (typeof o.dir === 'string' && !o.id.startsWith(o.dir)) err(o.id, `dir ${o.dir} 和編號不符`);
    if (o.item !== undefined && !item(o.item)) err(o.id, `item 的項目不存在（${o.item}）`);
    if (o.device !== undefined && !by.devices.has(o.device)) err(o.id, `device 的電控裝置不存在（${o.device}）`);
    if (o.to !== undefined && !by.devices.has(o.to) && !item(o.to)) err(o.id, `to 的裝置或項目不存在（${o.to}）`);
  }
  // 電控：裝置對應的項目、接線兩端、內含的零件
  const parts = (o, where) => { if (Array.isArray(o.parts)) o.parts.forEach((p, i) => { if (checkFields(p, PART, `${where}.parts[${i}]`, err) && p.part === undefined && p.bom === undefined) err(`${where}.parts[${i}]`, '要填 part（元件編號）或 bom（成本表的品名）'); }); };
  for (const it of by.items.values()) parts(it, it.id);
  const moves = (o, k) => { const v = o[k]?.of; if (typeof v !== 'string') return; const [a, s] = v.split('.'), it = by.items.get(a); if (!it) err(o.id, `${k}.of 的項目不存在（${a}）`); else if (!isObj(it.drives) || !Object.hasOwn(it.drives, s)) err(o.id, `${k}.of 的 ${a} 沒有寫 ${s} 由什麼推動（drives）`); };
  for (const o of by.io.values()) { moves(o, 'sensor'); moves(o, 'drives'); if (o.sensor && !/^.I$/.test(o.dir)) err(o.id, 'sensor 只能寫在輸入'); if (o.drives && !/^.O$/.test(o.dir)) err(o.id, 'drives 只能寫在輸出'); }
  for (const d of by.devices.values()) { parts(d, d.id); if (d.item !== undefined && !item(d.item)) err(d.id, `item 的項目不存在（${d.item}）`); if (d.within !== undefined && (d.within === d.id || !by.devices.has(d.within))) err(d.id, `within 的裝置不存在（${d.within}）`); }
  for (const l of by.links.values()) {
    for (const k of ['from', 'to']) if (typeof l[k] === 'string' && !by.devices.has(l[k]) && !item(l[k])) err(l.id, `${k} 的裝置或項目不存在（${l[k]}）`);
    if (l.from === l.to) err(l.id, 'from 和 to 是同一個');
  }

  // 步驟
  const steps = [...by.steps.values()];
  for (const s of steps) {
    const e = why => err(s.id, why), to = isObj(s.to) ? s.to : null, actor = by.items.get(s.actor);
    if (!actor) e(`actor 的項目不存在（${s.actor}）`);
    for (const [k, list] of [['recipe', 'recipes'], ['station', 'stations']]) if (s[k] !== undefined && !by[list].has(s[k])) e(`${k} 不在 ${list} 裡（${s[k]}）`);
    if (MOVES.has(s.kind)) {
      if (!to) e(`${s.kind} 要有 to（目標）`);
      else {
        const goal = ['port', 'pos', 'joints', 'value'].filter(k => to[k] !== undefined);
        if (goal.length !== 1) e('to 要剛好填一種目標：port、pos、joints、value');
        if (s.kind === 'axis' ? goal[0] !== 'value' : goal[0] === 'value') e(s.kind === 'axis' ? 'axis 的目標要用 value' : 'value 只能用在 axis');
        if (to.above !== undefined && to.port === undefined) e('above 只能和 port 一起用');
        if (to.rot !== undefined && to.port === undefined && to.pos === undefined) e('rot 只能和 port 或 pos 一起用');
        if (to.state !== undefined && s.kind !== 'axis') e('state 只能用在 axis');
        if (to.port !== undefined && !item(ofPort(to.port))) e(`to.port 的項目不存在（${to.port}）`);
      }
      if (s.kind === 'ptp') { if ((s.speed === undefined) !== (s.accel === undefined)) e('ptp 的 speed 與 accel 要一起填（梯形速度；不填就依各軸的速度上限算）'); if (s.speed !== undefined && s.use !== undefined) e('speed 與 use 只能填一個'); }
      else if (s.speed === undefined) e(`${s.kind} 要有 speed（速度上限，${s.kind === 'lin' ? 'mm/s' : 'mm/s 或 °/s'}）`);
      if (s.kind === 'axis') { for (const k of ['use', 'payload', 'posture']) if (s[k] !== undefined) e(`axis 不能填 ${k}`); const names = Object.keys(metaOf(actor || {})?.states || {}); if (names.length && !names.includes(to?.state ?? (names.length === 1 ? names[0] : ''))) e(to?.state === undefined ? `${actor.ref} 有多個可動狀態，to 要寫 state（${names.join('、')}）` : `${actor.ref} 沒有狀態 ${to.state}（可用：${names.join('、')}）`); }
    } else for (const k of ['to', 'use', 'speed', 'accel', 'payload', 'posture']) if (s[k] !== undefined) e(`${s.kind} 不能填 ${k}`);
    if ((s.kind === 'action') !== (s.name !== undefined)) e(s.kind === 'action' ? 'action 要有 name（模組的動作名稱）' : 'name 只能用在 action');
    if (s.kind === 'process') { if (s.dur === undefined || s.basis === undefined) e('process 要有 dur 與 basis（時間的依據）'); }
    else if (s.dur !== undefined || s.basis !== undefined) e('只有 process 能填 dur 與 basis；其他步驟的時間由行程與速度算');
    if (s.kind === 'wait' && !(s.confirm?.length || s.after?.length)) e('wait 要有 confirm 或 after');
    if (Array.isArray(s.after)) for (const a of s.after) { const o = by.steps.get(a); if (!o) e(`after 的步驟不存在（${a}）`); else if (o.recipe !== undefined && o.recipe !== s.recipe) e(`after 的步驟 ${a} 屬於另一個配方（${o.recipe}）`); }
    if (Array.isArray(s.confirm)) for (const c of s.confirm) { const o = by.io.get(c); if (!o) e(`confirm 的訊號不存在（${c}）`); else if (o.dir !== 'DI' && o.dir !== 'AI') e(`confirm 要用輸入訊號（${c} 是 ${o.dir}）`); }
    if (isObj(s.carry)) { if (!item(s.carry.item)) e(`carry.item 的項目不存在（${s.carry.item}）`); if (!item(ofPort(s.carry.by))) e(`carry.by 的項目不存在（${s.carry.by}）`); else if (ofPort(s.carry.by) === s.carry.item) e('carry 不能讓項目帶著自己'); }
  }
  // 先後：每個配方各查一次（同一個 actor 依清單順序執行，加上 after 與要等的訊號，合起來不能成循環）
  for (const recipe of by.recipes.size ? by.recipes.keys() : [null]) {
    const list = steps.filter(s => s.recipe === undefined || s.recipe === recipe), before = stepDeps({ io: [...by.io.values()] }, list);
    const loop = findCycle(before.keys(), id => before.get(id).deps);
    if (loop) { err(loop[0], `步驟互相等待成循環：${loop.join(' → ')}（同一個 actor 依清單順序執行）`); break; }
  }
  return { ok: !errors.length, errors };
}

// ---------------------------------------------------------------- 存檔
const order = (o, fields) => {
  const out = {};
  for (const key of Object.keys(fields)) { const k = key.replace('!', ''); if (o[k] === undefined) continue; const sub = fields[key][2]; out[k] = sub && isObj(o[k]) ? order(o[k], sub) : o[k]; }
  for (const k of Object.keys(o)) if (!(k in out) && o[k] !== undefined) out[k] = o[k];      // 不認得的欄位留著，交給 validateMachine 報錯，不默默丟掉
  return out;
};
const sorted = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
/** 固定欄位順序、每個項目一行的 JSON：內容相同就逐字相同，git 的差異也只有改到的項目 */
export function formatMachine(m) {
  const top = order(m, TOP), lines = [];
  for (const [k, v] of Object.entries(top)) {
    if (k !== 'items' && Array.isArray(v) && !v.length) continue;            // 空清單等於沒有這個清單：加一筆再復原後逐字相同
    if (!LISTS.includes(k) || !Array.isArray(v)) { lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}`); continue; }
    const rows = v.map(o => {
      if (!isObj(o)) return `    ${JSON.stringify(o)}`;
      const x = order(o, FIELDS[k]); for (const f of ['params', 'state', 'drives']) if (isObj(x[f])) x[f] = sorted(x[f]); if (isObj(x.to?.joints)) x.to = { ...x.to, joints: sorted(x.to.joints) };
      return `    ${JSON.stringify(x)}`;
    });
    lines.push(`  ${JSON.stringify(k)}: [${rows.length ? `\n${rows.join(',\n')}\n  ` : ''}]`);
  }
  return `{\n${lines.join(',\n')}\n}\n`;
}
