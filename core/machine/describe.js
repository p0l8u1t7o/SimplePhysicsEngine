// 修改紀錄 → 看得懂的一行一行說明（平台升級 W35、W36）：方案比較、套用前的預覽用。純文字運算，Node 與網頁都能用。
import { LISTS } from './schema.js';

const LIST_NAME = { items: '設備', optics: '光學', devices: '電控裝置', links: '接線', io: 'I/O 點', stations: '站別', recipes: '配方', steps: '步驟' };
const FIELD = { name: '名稱', pos: '位置', offset: '位置', rot: '角度', attach: '安裝位置', ref: '型式', part: '元件編號', dur: '時間', basis: '時間依據', use: '速度比例', speed: '速度', accel: '加速度', after: '前置步驟', confirm: '確認訊號', to: '目標', state: '初始狀態', existing: '既有設備', start: '起始配置', function: '功能', title: '標題', note: '說明', kind: '種類' };
const UNIT = { pos: 'mm', offset: 'mm', rot: '°', dur: 's' };

const num = v => String(+v.toFixed(3));
const show = v => v === undefined ? '（未設定）' : typeof v === 'number' ? num(v) : typeof v === 'boolean' ? (v ? '是' : '否') : typeof v === 'string' ? v
  : Array.isArray(v) ? (v.every(x => typeof x === 'number') ? `(${v.map(num).join(', ')})` : v.length ? v.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('、') : '（空）') : JSON.stringify(v);
const cut = (t, n = 80) => t.length > n ? `${t.slice(0, n)}…` : t;

/**
 * @param machine  修改前的設計資料
 * @param ops      修改紀錄的 ops
 * @param params   { 項目 id: { 參數: { label, unit } } }（core/tools/machine-eval.mjs 的 params），沒有就顯示參數代號
 * @returns [{ id, kind: 'add'|'remove'|'set', text }]
 */
export function describeOps(machine, ops, { params = {} } = {}) {
  const all = new Map(LISTS.flatMap(l => (machine[l] || []).map(o => [o.id, { l, o }]))), out = [];
  const nameOf = id => { const o = all.get(id)?.o; return !o ? id : o.name && o.name !== id ? `${o.name}（${id}）` : id; };
  const at = to => { const [i, p] = String(to).split('.'); return `${nameOf(i)}${p ? ` 的 ${p}` : ''}`; };
  const removed = new Set(ops.filter(o => o.op === 'remove').map(o => o.id));
  for (const op of ops) {
    if (op.op === 'add') {
      const v = op.value, moved = removed.has(v.id), where = v.attach ? `，裝在 ${at(v.attach.to)}` : v.pos ? `，位置 ${show(v.pos)} mm` : '';
      out.push({ id: v.id, kind: moved ? 'set' : 'add', text: moved ? `${nameOf(v.id)} 改變順序或內容` : `新增${LIST_NAME[op.in] || ''} ${v.name && v.name !== v.id ? `${v.name}（${v.id}）` : v.id}${where}` });
    } else if (op.op === 'remove') { if (!ops.some(o => o.op === 'add' && o.value?.id === op.id)) out.push({ id: op.id, kind: 'remove', text: `刪除${LIST_NAME[all.get(op.id)?.l] || ''} ${nameOf(op.id)}` }); }
    else if (op.op === 'connect') out.push({ id: op.id, kind: 'set', text: `${nameOf(op.id)} 改裝在 ${at(op.to)}${op.offset ? `，偏移 ${show(op.offset)} mm` : ''}` });
    else {
      const seg = String(op.path).split('.'), target = op.id === '@' ? machine : all.get(op.id)?.o, was = seg.reduce((x, k) => x?.[k], target), p = seg[0] === 'params' && seg[1] ? params[op.id]?.[seg[1]] : null;
      const label = p?.label || (seg[0] === 'params' && seg[1] ? `參數 ${seg.slice(1).join('.')}` : seg[0] === 'state' && seg[1] ? `初始 ${seg[1]}` : `${FIELD[seg[0]] || seg[0]}${seg.length > 1 ? `.${seg.slice(1).join('.')}` : ''}`), unit = p?.unit ?? (seg.length === 1 ? UNIT[seg[0]] : '') ?? '';
      const val = seg[0] === 'attach' && seg.length === 1 ? v => v ? at(v.to) : show(v) : show;
      out.push({ id: op.id, kind: 'set', text: `${op.id === '@' ? '整份資料' : nameOf(op.id)}：${label} ${cut(val(was))} → ${cut(val(op.value))}${unit ? ` ${unit}` : ''}` });
    }
  }
  return out;
}
