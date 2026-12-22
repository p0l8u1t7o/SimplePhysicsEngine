// 設計資料的修改紀錄（平台升級 W07）：畫面操作、提示詞與代理都用同一種格式改 machine.json，才能預覽、復原與比較。
//
//   { base: 12, note: '翻轉行程加長 40 mm', source: 'ui'|'prompt'|'agent'|'undo', ops: [ … ] }
//
//   { op: 'add', in: 'items', value: { id, … }, at? }        加一筆；at 是清單位置，省略＝最後
//   { op: 'remove', id }                                      刪一筆；還有別人引用時整筆紀錄會被擋下
//   { op: 'set', id, path: 'params.stroke', value, was? }     改一個欄位；不帶 value＝刪掉這個欄位；was 是修改前的值，不符就算衝突
//   { op: 'connect', id, to: 'BASE.top', port, offset? }      改成裝在別人的介面埠上（取代 pos）
// 整份資料的 title、ext 用 id '@'。陣列欄位（pos、after…）整個換掉，不改單一元素。
//
// 一筆紀錄全部成功或全部不套用；輸入的資料不會被改到。
import { LISTS, validateMachine } from './schema.js';

/** code：'conflict'（版本或舊值不符）、'invalid'（操作或結果不合格式，details 是 validateMachine 的 errors） */
export class PatchError extends Error {
  constructor(code, message, details = []) { super(message); this.name = 'PatchError'; this.code = code; this.details = details; }
}
const bad = m => { throw new PatchError('invalid', m); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every(k => own(b, k) && same(a[k], b[k]));
};
const DOC = '@', DOC_FIELDS = new Set(['title', 'ext']), SEGMENT = /^[A-Za-z][A-Za-z0-9_]*$/, RESERVED = new Set(['constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf']);

function find(m, id) {
  for (const list of LISTS) { const i = (m[list] || []).findIndex(o => o?.id === id); if (i >= 0) return { list, i, o: m[list][i] }; }
  return bad(`找不到 ${id}`);
}
function segments(path) {
  const p = typeof path === 'string' ? path.split('.') : [];
  if (!p.length || !p.every(k => SEGMENT.test(k) && !RESERVED.has(k))) bad(`path 不合格式（${path}）`);
  return p;
}
// 改一個欄位，回傳反向操作；中間的物件不存在時補上，復原時連同補上的一起拿掉
function setField(target, id, path, value) {
  const seg = segments(path);
  if (id === DOC ? !(seg.length === 1 && DOC_FIELDS.has(seg[0])) : seg[0] === 'id') bad(`${id} 的 ${path} 不能改`);
  let o = target;
  for (let i = 0; i < seg.length - 1; i++) {
    if (!own(o, seg[i])) {
      if (value === undefined) bad(`${id} 沒有 ${path}`);
      o[seg[i]] = {}; setIn(o[seg[i]], seg.slice(i + 1), value);
      return { op: 'set', id, path: seg.slice(0, i + 1).join('.') };
    }
    o = o[seg[i]]; if (!isObj(o)) bad(`${id} 的 ${seg.slice(0, i + 1).join('.')} 不是物件，不能改裡面的欄位`);
  }
  const k = seg[seg.length - 1], had = own(o, k), was = o[k];
  if (value === undefined) { if (!had) bad(`${id} 沒有 ${path}`); delete o[k]; } else o[k] = value;
  return had ? { op: 'set', id, path, value: was } : { op: 'set', id, path };
}
const setIn = (o, seg, v) => { seg.forEach((k, i) => { if (i === seg.length - 1) o[k] = v; else o = o[k] = {}; }); };
const getIn = (o, seg) => seg.reduce((x, k) => isObj(x) && own(x, k) ? x[k] : undefined, o);
const FIELDS = { add: ['op', 'in', 'value', 'at'], remove: ['op', 'id'], set: ['op', 'id', 'path', 'value', 'was'], connect: ['op', 'id', 'to', 'port', 'offset'] };

function applyOp(m, op) {
  if (!isObj(op) || !own(FIELDS, op.op)) bad(`不認得的操作（${op?.op}）；可用：${Object.keys(FIELDS).join('、')}`);
  for (const k of Object.keys(op)) if (!FIELDS[op.op].includes(k)) bad(`${op.op} 不認得 ${k}`);
  if (op.op === 'add') {
    if (!LISTS.includes(op.in)) bad(`add 的 in 要是 ${LISTS.join('／')}（收到 ${op.in}）`);
    if (!isObj(op.value) || typeof op.value.id !== 'string') bad('add 的 value 要是有 id 的物件');
    const list = m[op.in] ||= [], at = op.at ?? list.length;
    if (!Number.isInteger(at) || at < 0 || at > list.length) bad(`add 的位置 ${op.at} 不在 0～${list.length}`);
    list.splice(at, 0, op.value);
    return { ids: [op.value.id], inverse: [{ op: 'remove', id: op.value.id }] };
  }
  if (op.op === 'remove') { const { list, i, o } = find(m, op.id); m[list].splice(i, 1); return { ids: [op.id], inverse: [{ op: 'add', in: list, value: o, at: i }] }; }
  if (op.op === 'set') {
    const target = op.id === DOC ? m : find(m, op.id).o;
    if (own(op, 'was') && !same(getIn(target, segments(op.path)), op.was)) throw new PatchError('conflict', `${op.id} 的 ${op.path} 已經被改過（預期 ${JSON.stringify(op.was)}，現在是 ${JSON.stringify(getIn(target, segments(op.path)))}）`);
    return { ids: [op.id], inverse: [setField(target, op.id, op.path, op.value)] };
  }
  const { list, o } = find(m, op.id); if (list !== 'items') bad(`connect 只能用在 items（${op.id}）`);
  const inverse = []; for (const [k, v] of [['pos', undefined], ['offset', op.offset], ['attach', { to: op.to, port: op.port }]]) if (v !== undefined || own(o, k)) inverse.unshift(setField(o, op.id, k, v));
  return { ids: [op.id], inverse };
}

/** 只套用一個操作，直接改 m，不檢查整份格式（lib/prompt-edit.mjs 逐筆核對代理的結果用） */
export const applyOne = (m, op) => { applyOp(m, structuredClone(op)); return m; };

/**
 * 套用一筆修改紀錄
 * @param o  轉給 validateMachine（metaOf）
 * @returns {{ machine, inverse, changed }}  machine 的 rev 加 1；inverse 是復原用的修改紀錄（再套用就回到原內容，rev 仍往前加）；changed 是改到的 id
 */
export function applyPatch(machine, patch, o = {}) {
  if (!isObj(patch) || !Array.isArray(patch.ops) || !patch.ops.length) bad('修改紀錄要有 ops');
  if (patch.base !== machine.rev) throw new PatchError('conflict', `版本不符：修改依據第 ${patch.base} 版，現在是第 ${machine.rev} 版`);
  const m = structuredClone(machine), undo = [], ids = new Set();
  for (const op of structuredClone(patch.ops)) { const r = applyOp(m, op); undo.unshift(...r.inverse); r.ids.forEach(i => ids.add(i)); }
  m.rev = machine.rev + 1;
  const { ok, errors } = validateMachine(m, o);
  if (!ok) throw new PatchError('invalid', `修改後不合格式：${errors.slice(0, 5).map(e => `${e.where} ${e.message}`).join('；')}${errors.length > 5 ? `…等 ${errors.length} 項` : ''}`, errors);
  return { machine: m, inverse: structuredClone({ base: m.rev, note: `復原：${patch.note || ''}`, source: 'undo', ops: undo }), changed: [...ids] };
}

// 一個操作碰到的位置：[id, 欄位路徑]；空路徑＝整筆
const touches = op => op.op === 'add' ? [[op.value?.id, '']] : op.op === 'remove' ? [[op.id, '']]
  : op.op === 'connect' ? ['pos', 'attach', 'offset'].map(k => [op.id, k]) : [[op.id, op.path]];
const overlap = (a, b) => a === b || a === '' || b === '' || a.startsWith(b + '.') || b.startsWith(a + '.');
/**
 * 版本不符時，把修改紀錄移到新版本上：中間的修改沒碰到同一個欄位才可以
 * 有指定清單位置的 add 會跟著中間的增刪換算；換算不出來就算衝突
 * @param since  patch.base 之後、依序套用過的修改紀錄；帶 inverse（applyPatch 回傳的）才知道別人刪的是第幾個
 * @returns {{ patch } | { conflicts: [說明] }}  移過去的紀錄仍要再 applyPatch 一次才算數
 */
export function rebasePatch(patch, since) {
  const conflicts = [];
  if (since.some((p, i) => p.base !== patch.base + i)) throw new Error('rebasePatch：since 要是 base 之後連續的修改紀錄');
  const theirs = since.flatMap(p => p.ops.flatMap(touches));
  for (const [id, path] of patch.ops.flatMap(touches)) for (const [i2, p2] of theirs) if (id === i2 && overlap(path, p2)) conflicts.push(`${id}${path ? ` 的 ${path}` : ''} 同時被別人改過`);
  // 清單位置：別人在前面加一筆就往後移一格、刪一筆就往前移一格。自己也動了同一個清單好幾次時，位置互相牽連，不猜
  const ops = patch.ops.map(op => {
    if (op.op !== 'add' || op.at === undefined) return op; let at = op.at;
    const mine = patch.ops.filter(o => (o.op === 'add' && o.in === op.in) || o.op === 'remove').length;
    for (const p of since) {
      const back = new Map((p.inverse?.ops || []).filter(o => o.op === 'add').map(o => [o.value?.id, o]));
      for (const o of p.ops) {
        if (o.op === 'add' && o.in === op.in) { if (mine > 1) { at = null; break; } if (o.at !== undefined && o.at < at) at++; }
        if (o.op === 'remove') { const w = back.get(o.id); if (!w || (w.in === op.in && mine > 1)) { at = null; break; } if (w.in === op.in && w.at < at) at--; }
      }
      if (at === null) { conflicts.push(`${op.value?.id} 要放的位置：${op.in} 的順序同時被別人改過`); break; }
    }
    return at === null ? op : { ...op, at };
  });
  return conflicts.length ? { conflicts: [...new Set(conflicts)] } : { patch: { ...patch, base: patch.base + since.length, ops } };
}

// 兩個值的差異：物件逐欄比到最小的欄位；欄位名稱不能當 path 的（例如含連字號）改成整個換掉上一層
function fieldOps(id, a, b, path, out) {
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !same(a[k], b[k]) && (path || k !== 'id'));
  if (path && keys.some(k => !SEGMENT.test(k) || RESERVED.has(k))) { out.push({ op: 'set', id, path, value: b, was: a }); return; }
  for (const k of keys) {
    const p = path ? `${path}.${k}` : k;
    if (!own(b, k)) out.push({ op: 'set', id, path: p, was: a[k] });
    else if (isObj(a[k]) && isObj(b[k])) fieldOps(id, a[k], b[k], p, out);
    else out.push({ op: 'set', id, path: p, value: b[k], ...(own(a, k) ? { was: a[k] } : {}) });
  }
}
/**
 * 從 a 改成 b 要做的操作（方案比較、代理改完整份檔案時用）；applyPatch(a, { base: a.rev, ops }) 的內容和 b 相同，只有 rev 不同。
 * 沒有差異時回傳空陣列。
 */
export function diffMachine(a, b) {
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!LISTS.includes(k) && k !== 'rev' && !DOC_FIELDS.has(k) && !same(a[k], b[k])) bad(`${k} 不同，不能寫成修改紀錄`);
  fieldOps(DOC, Object.fromEntries([...DOC_FIELDS].filter(k => own(a, k)).map(k => [k, a[k]])), Object.fromEntries([...DOC_FIELDS].filter(k => own(b, k)).map(k => [k, b[k]])), '', out);
  const home = m => new Map(LISTS.flatMap(l => (m[l] || []).map(o => [o.id, l]))), inA = home(a), inB = home(b);
  // 先刪（全部清單，換清單的 id 才不會在補上時還在）、再依 b 的順序補上與搬位置；留下來的逐欄比。整批一起檢查，所以中途引用不到的東西沒關係
  for (const l of LISTS) for (const o of a[l] || []) if (inB.get(o.id) !== l) out.push({ op: 'remove', id: o.id });
  for (const l of LISTS) {
    const now = (a[l] || []).filter(o => inB.get(o.id) === l), order = now.map(o => o.id);
    (b[l] || []).forEach((o, i) => {
      if (order[i] === o.id) { fieldOps(o.id, now.find(x => x.id === o.id), o, '', out); return; }
      const at = order.indexOf(o.id); if (at >= 0) { out.push({ op: 'remove', id: o.id }); order.splice(at, 1); }
      out.push({ op: 'add', in: l, value: o, at: i }); order.splice(i, 0, o.id);
    });
  }
  return structuredClone(out);
}
