// 「編輯」分頁下方：改設計的影響、方案比較（平台升級 W35）。數字都由伺服器重算（studio/lib/scenario.mjs），這裡只顯示。
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const sec = v => v == null ? '—' : `${v.toFixed(2)} s`, twd = v => v == null ? '—' : `NT$${v.toLocaleString('en-US')}`;
const pace = r => r?.ct ?? r?.total;
const sum = (r, k) => (r?.recipes || []).reduce((a, x) => a + x[k].length, 0);
// 有前值而且不同時寫成「前 → 後」；better：-1 越小越好、1 越大越好、0 沒有好壞
function Change({ was, now, fmt, better = -1 }) {
  if (was === undefined || was === null || now === null || was === now) return <>{fmt(now)}</>;
  const good = better && Math.sign(now - was) === better;
  return <>{fmt(was)} → <b className={better ? (good ? 'ok' : 'warn') : ''}>{fmt(now)}</b></>;
}
function Problems({ r }) {
  const list = (r?.recipes || []).flatMap(x => [...x.problems.map(p => `${x.name || ''}：${p.where} ${p.message}`), ...x.layout.map(l => `${x.name || ''}：${l.name}${l.value ? `（${l.value}）` : ''}`)]);
  return list.length ? <details><summary>看是哪幾項</summary><ul className="small">{list.slice(0, 40).map((t, i) => <li key={i}>{t}</li>)}</ul></details> : null;
}
const Verified = ({ c }) => <span className={`chip ${c ? (c.ok ? 'ok' : 'bad') : 'warn'}`}>{c ? (c.ok ? `✓ 檢查通過${c.quick ? '（快速）' : ''}` : `✕ ${c.failures} 項沒過`) : '待重新驗證'}</span>;

/** version 改變（存檔、復原、別人改過）就重算；算好之前保留上一次的數字並標示「計算中」 */
export function Impact({ id, version, checked }) {
  const [r, setR] = useState(null), [busy, setBusy] = useState(true), [err, setErr] = useState(''), seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current; setBusy(true);
    const t = setTimeout(() => api.machineImpact(id).then(x => { if (n === seq.current) { setR(x); setErr(''); } }).catch(e => { if (n === seq.current) setErr(e.message); }).finally(() => { if (n === seq.current) setBusy(false); }), 150);
    return () => clearTimeout(t);
  }, [id, version]);
  const now = r?.now, was = r?.base && !r.base.error ? r.base : null, bom = now?.bom;
  return <section className="card impact" aria-busy={busy}>
    <h3>這次修改的影響 <small className="mute">{!r ? '' : r.base ? `和上次儲存的版本（第 ${r.base.rev} 版）比` : '內容和上次儲存的版本相同'}</small>{busy && <span className="chip run" role="status">計算中…</span>}</h3>
    {err && <p className="bad" role="alert">{err}</p>}
    {now?.error && <p className="bad" role="alert">算不出來：{now.error}{now.problems?.length > 0 && `（${now.problems.map(p => `${p.where} ${p.message}`).join('；')}）`}</p>}
    {now && !now.error && <dl className={busy ? 'stale' : ''}>
      {now.recipes.map((x, i) => <div key={x.id || i}><dt>{x.ct != null ? '節拍' : '整段動作'}{now.recipes.length > 1 && `　${x.name}`}</dt><dd><Change was={pace(was?.recipes.find(y => y.id === x.id))} now={pace(x)} fmt={sec} /></dd></div>)}
      <div><dt>做不到的動作</dt><dd className={sum(now, 'problems') ? 'bad' : ''}>{sum(now, 'problems') ? `${sum(now, 'problems')} 個` : '沒有'}</dd></div>
      <div><dt>空間檢核</dt><dd className={sum(now, 'layout') ? 'bad' : ''}>{sum(now, 'layout') ? `${sum(now, 'layout')} 項沒過` : '通過'}</dd></div>
      <div><dt>設計列出的採購與加工</dt><dd title={bom.cost?.unpriced.length ? `沒有單價：${bom.cost.unpriced.join('、')}` : '單價取自成本表，成本表沒有的用元件庫'}>{bom.cost ? <><Change was={was?.bom.cost?.total} now={bom.cost.total} fmt={twd} />{bom.cost.unpriced.length > 0 && <small className="warn">　{bom.cost.unpriced.length} 項沒有單價</small>}</> : '沒有成本表'}</dd></div>
      <div><dt>和成本表的差異</dt><dd className={bom.diffs?.length ? 'warn' : ''}>{!bom.diffs ? '—' : bom.diffs.length ? `${bom.diffs.length} 處` : '一致'}</dd></div>
      <div><dt>電控漏接</dt><dd className={now.electrical.length ? 'warn' : now.wired ? '' : 'mute'}>{!now.wired && !now.electrical.length ? '還沒做電控' : now.electrical.length ? `${now.electrical.length} 處` : '沒有'}</dd></div>
      <div><dt>干涉、扭矩等檢查</dt><dd><Verified c={checked} /></dd></div>
    </dl>}
    {now && !now.error && <Problems r={now} />}
    {r?.changes.length > 0 && <details><summary>改了 {r.changes.length} 處</summary><ul className="small">{r.changes.slice(0, 80).map((c, i) => <li key={i}>{c.text}</li>)}{r.changes.length > 80 && <li>…其餘 {r.changes.length - 80} 處</li>}</ul></details>}
    {bom?.diffs?.length > 0 && <details><summary>和成本表的差異（{bom.diffs.length}）</summary><ul className="small">{bom.diffs.map((d, i) => <li key={i}>{d.message}</li>)}</ul></details>}
  </section>;
}

const ROWS = r0 => [
  ...(r0?.recipes || []).map(x => [`${x.ct != null ? '節拍' : '整段動作'}${r0.recipes.length > 1 ? `　${x.name}` : ''}`, r => pace(r.recipes.find(y => y.id === x.id)), sec]),
  ['瓶頸', r => r.recipes.map(x => `${x.bottleneck ?? '—'} ${Math.round(x.util * 100)}%`).join('／'), null],
  ['做不到的動作', r => sum(r, 'problems'), v => `${v} 個`], ['空間檢核沒過', r => sum(r, 'layout'), v => `${v} 項`],
  ['採購與加工', r => r.bom.cost?.total ?? null, twd], ['　沒有單價', r => r.bom.cost?.unpriced.length ?? null, v => v == null ? '—' : `${v} 項`], ['和成本表的差異', r => r.bom.diffs?.length ?? null, v => v == null ? '—' : `${v} 處`], ['電控漏接', r => r.wired || r.electrical.length ? r.electrical.length : '還沒做', v => typeof v === 'number' ? `${v} 處` : v]];

/** onApply(fn, 說明)：由編輯器執行並重新載入 3D */
export function Scenarios({ id, version, locked, onApply }) {
  const [open, setOpen] = useState(true), [d, setD] = useState(null), [name, setName] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [ask, setAsk] = useState(null), seq = useRef(0);
  const load = useCallback(() => { const n = ++seq.current; setBusy(true); return api.scenarios(id).then(x => { if (n === seq.current) { setD(x); setErr(''); } }).catch(e => { if (n === seq.current) setErr(e.message); }).finally(() => { if (n === seq.current) setBusy(false); }); }, [id]);
  useEffect(() => { setAsk(null); if (open) load(); }, [open, version, load]);
  const run = p => p.then(load).catch(e => setErr(e.message)), cols = d?.columns || [], first = cols[0]?.result;
  return <details className="card scenarios" open={open} onToggle={e => setOpen(e.currentTarget.open)}><summary>方案比較{busy && open && <span className="chip run" role="status">計算中…</span>}</summary>
    <form className="bar" onSubmit={e => { e.preventDefault(); if (name.trim()) run(api.scenarioSave(id, { name }).then(() => setName(''))); }}>
      <input value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="方案名稱，例如：長行程" aria-label="方案名稱" disabled={locked} /><button disabled={locked || !name.trim()}>把目前的設計存成方案</button>
      <span className="mute small">同名會更新。方案只留在這台主機；每次打開都重新計算。</span></form>
    {err && <p className="bad" role="alert">{err}</p>}
    {cols.length === 1 && <p className="mute">還沒有方案。存一個目前的設計，改參數後再存一個，就能並排比較。</p>}
    {cols.length > 1 && <div className="scroll"><table className={`data compare${busy ? ' stale' : ''}`}><thead><tr><th scope="col">項目</th>{cols.map(c => <th key={c.id || 'now'} scope="col">{c.name}{c.note && <small className="mute"><br />{c.note}</small>}</th>)}</tr></thead><tbody>
      {(first && !first.error ? ROWS(first) : []).map(([label, get, fmt]) => <tr key={label}><th scope="row">{label}</th>{cols.map((c, i) => <td key={c.id || 'now'}>{c.result.error ? (label === '瓶頸' ? <span className="bad">算不出來：{c.result.error.slice(0, 60)}</span> : '—') : (() => {
        const v = get(c.result), v0 = get(first); return <>{fmt ? fmt(v) : v}{i > 0 && fmt && typeof v === 'number' && typeof v0 === 'number' && Math.abs(v - v0) > .004 && <small className={v < v0 ? 'ok' : 'warn'}>　{v > v0 ? '▲' : '▼'}{fmt(Math.abs(v - v0)).replace('NT$', '')}</small>}</>;
      })()}</td>)}</tr>)}
      <tr><th scope="row">干涉、扭矩等檢查</th>{cols.map(c => <td key={c.id || 'now'}><Verified c={c.checked} /></td>)}</tr>
      <tr><th scope="row">和目前的差異</th>{cols.map(c => <td key={c.id || 'now'} title={c.changes.slice(0, 20).map(x => x.text).join('\n')}>{!c.id ? '—' : c.changes.length ? `${c.changes.length} 處` : '相同'}</td>)}</tr>
      <tr><th scope="row"><span className="mute">操作</span></th>{cols.map(c => <td key={c.id || 'now'}>{c.id && <div className="bar"><button disabled={locked || !c.changes.length} onClick={() => setAsk(c)}>套用…</button><button className="ghost" disabled={locked} onClick={() => run(api.scenarioDelete(id, c.id))} aria-label={`刪除方案 ${c.name}`}>刪除</button></div>}</td>)}</tr>
    </tbody></table></div>}
    {ask && <div className="notice warn" role="alertdialog" aria-label="套用方案"><b>把目前的設計改成「{ask.name}」會改 {ask.changes.length} 處（可以復原）</b><ul className="files-list">{ask.changes.slice(0, 40).map((x, i) => <li key={i}>{x.text}</li>)}{ask.changes.length > 40 && <li>…其餘 {ask.changes.length - 40} 處</li>}</ul>
      <div className="bar"><button className="primary" disabled={locked} onClick={() => { const s = ask; setAsk(null); onApply(base => api.scenarioApply(id, s.id, { base }), `已套用方案「${s.name}」`); }}>套用</button><button onClick={() => setAsk(null)}>取消</button></div></div>}
  </details>;
}
