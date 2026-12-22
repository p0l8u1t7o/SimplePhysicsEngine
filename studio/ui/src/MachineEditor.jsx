// 「編輯」分頁（平台升級 W32）：左邊設備清單、中間 3D（站的網頁加 ?edit=1）、右邊數值。
// 3D 裡放開滑鼠或在右邊改數值，都送成一筆修改紀錄（POST …/machine/patches），存檔後 3D 重新載入；衝突、代理執行中由伺服器擋下。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, sameHost } from './api.js';
import { Prompt } from './MachinePrompt.jsx';
import { Impact, Scenarios } from './MachineImpact.jsx';
import { pack, unpack } from '../../../core/edit/protocol.js';

const AXES = ['X', 'Y', 'Z'], num = v => +(+v).toFixed(3), s1 = v => `${v.toFixed(2)} s`;
const paceOf = r => r.ct ?? r.total;
const TYPE = { model: '市購元件', module: '機構模組', make: '加工件', work: '工件' };

// 數字欄：打字時先預覽，Enter 或離開欄位才存；Esc 放棄。上下鍵 1、Shift＋上下鍵 10
// value 是已存檔的值，live 是 3D 拖曳中的預覽值（只顯示，不會清掉正在打的字）
function Num({ label, value, live = value, unit, min, max, disabled, onPreview, onCommit }) {
  const [text, setText] = useState(null), shown = text ?? String(num(live)), ref = useRef(null);
  useEffect(() => { setText(null); }, [value]);
  const parse = t => { const v = Number(t); return t.trim() !== '' && Number.isFinite(v) && !(v < min) && !(v > max) ? v : null; };
  const put = t => { setText(t); const v = parse(t); if (v !== null) onPreview?.(v); };
  const done = () => { if (text === null) return; const v = parse(text); setText(null); if (v === null || v === num(value)) onPreview?.(value); else onCommit(v); };
  return <label className="num"><span>{label}</span>
    <input ref={ref} inputMode="decimal" value={shown} disabled={disabled} title={min !== undefined ? `${min}～${max} ${unit}` : undefined} aria-invalid={text !== null && parse(text) === null} onChange={e => put(e.target.value)} onBlur={done}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); done(); }
        if (e.key === 'Escape') { setText(null); onPreview?.(value); }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); put(String(num((parse(shown) ?? live) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)))); }
      }} /><i>{unit}</i></label>;
}

// 元件庫：core 的共用模型。拖進 3D 放開，或點一下再到 3D 點位置；「放到中央」給鍵盤用
function Library({ disabled, active, onAdd, onCancel }) {
  const [list, setList] = useState(null), [q, setQ] = useState(''), [err, setErr] = useState('');
  useEffect(() => { api.models().then(r => setList(r.models)).catch(e => setErr(e.message)); }, []);
  if (!list) return <p className="mute">{err || '載入元件庫中…'}</p>;
  const hit = list.filter(m => `${m.name} ${m.id} ${m.category}`.toLowerCase().includes(q.trim().toLowerCase())), groups = [...new Set(hit.map(m => m.category))];
  return <>
    <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜尋設備…" aria-label="搜尋元件庫" />
    <p className="mute small">拖進 3D，或點一下再到 3D 點位置。</p>
    {!hit.length && <p className="mute">找不到「{q}」</p>}
    {groups.map(g => <section key={g}><h4>{g}</h4>{hit.filter(m => m.category === g).map(m => <div key={m.id} className={`lib${active === m.id ? ' on' : ''}`} draggable={!disabled}
      onDragStart={e => { e.dataTransfer.setData('text/plain', m.id); e.dataTransfer.effectAllowed = 'copy'; onAdd(m, false); }} onDragEnd={e => { if (e.dataTransfer.dropEffect === 'none') onCancel(); }}>
      <button disabled={disabled} aria-pressed={active === m.id} onClick={() => active === m.id ? onCancel() : onAdd(m, false)}>{m.thumb ? <img src={`/api/models/${m.id}/thumb`} alt="" loading="lazy" draggable={false} /> : <i />}<span>{m.name}</span></button>
      <button className="ghost" disabled={disabled} title="放到畫面中央，再用數值調整" onClick={() => onAdd(m, true)}>放到中央</button></div>)}</section>)}
  </>;
}

export function MachineEditor({ id, previewUrl, canEdit, busy }) {
  const [d, setD] = useState(null), [sel, setSel] = useState(null), [live, setLive] = useState(null), [ready, setReady] = useState(null), [clash, setClash] = useState(null);
  const [error, setError] = useState(''), [msg, setMsg] = useState(''), [note, setNote] = useState(''), [saving, setSaving] = useState(false), [recipe, setRecipe] = useState(''), [before, setBefore] = useState(null), [side, setSide] = useState(null), [adding, setAdding] = useState(null);
  const frame = useRef(null), url = useMemo(() => new URL(sameHost(previewUrl)), [previewUrl]), now = useRef({}); now.current = { d, ready, sel, saving, busy, canEdit };
  const src = useMemo(() => { const u = new URL(url); u.searchParams.set('edit', '1'); u.searchParams.set('host', location.origin); u.searchParams.set('pause', '1'); if (recipe) u.searchParams.set('recipe', recipe); return u.href; }, [url, recipe]);
  const locked = !canEdit || busy || saving;
  const tell = useCallback((kind, body, rev = now.current.d?.rev) => { if (Number.isInteger(rev)) frame.current?.contentWindow?.postMessage(pack(kind, rev, body), url.origin); }, [url]);
  const load = useCallback(() => api.machine(id).then(x => { setD(x); return x; }).catch(e => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load, busy]);

  // 所有修改走這裡：一次一筆。成功就要 3D 重新載入新版；失敗（衝突等）把畫面退回伺服器上的版本
  const change = useCallback(async (fn, text) => {
    const c = now.current; if (c.saving || !c.d) return; now.current.saving = true; setSaving(true); setError(''); setMsg('');
    if (c.ready) setBefore(paceOf(c.ready));
    try { const r = await fn(c.d.rev); await load(); setLive(null); setClash(null); setMsg(`${text}${r.rebased ? '（已接在別人剛做的修改後面）' : ''}`); tell('load', { reload: true }, r.rev); }
    catch (e) { setError(e.message); setLive(null); const x = await load(); if (x) tell('load', { reload: true }, x.rev); }
    finally { setSaving(false); }
  }, [load, tell]);
  const patch = useCallback((ops, text) => change(base => api.machinePatch(id, { base, note: text, ops }), text), [change, id]);
  const step = useCallback(dir => change(base => api.machineStep(id, dir, base), dir === 'undo' ? '已復原' : '已重做'), [change, id]);

  useEffect(() => {
    const on = e => {
      if (e.source !== frame.current?.contentWindow || e.origin !== url.origin) return;
      const m = unpack(e.data), c = now.current; if (!m) return;
      if (m.kind === 'report' && m.state === 'error') { setReady(null); setError(`3D 沒有載入：${m.message}`); return; }
      if (m.kind === 'report' && m.state === 'ready') {
        setReady(m); if (c.d && m.rev !== c.d.rev) load().then(x => x && tell('load', { reload: x.rev !== m.rev, readOnly: !c.canEdit || c.busy }, x.rev)); else tell('load', { readOnly: !c.canEdit || c.busy }, m.rev);
        return;
      }
      if (!c.d || m.rev !== c.d.rev) return;                                  // 舊版畫面送來的，不理
      if (m.kind === 'report') setClash(m);
      if (m.kind === 'select') { setSel(m.id); setLive(null); setClash(null); }
      if (m.kind === 'preview' && 'add' in m) { if (!m.add) setAdding(null); return; }
      if (m.kind === 'preview' && 'params' in m) return;                       // 尺寸預覽的回報（重建花了多久）
      if (m.kind === 'preview') setLive({ id: m.id, field: m.field, value: m.value, gap: m.gap });
      if (m.kind === 'commit') { if (m.step) step(m.step); else patch(m.ops, String(m.note || '移動設備').slice(0, 100)); }
    };
    addEventListener('message', on); return () => removeEventListener('message', on);
  }, [url, load, tell, patch, step]);
  useEffect(() => { if (ready) tell('load', { readOnly: !canEdit || busy }); }, [canEdit, busy]);   // eslint-disable-line

  if (!d) return <p className="mute">{error || '載入設計資料中…'}</p>;
  const items = d.machine.items, it = items.find(x => x.id === sel), info = ready?.items.find(x => x.id === sel), field = info?.field || null;
  const add = (m, now) => { setError(''); setAdding(m.id); tell('preview', { add: { ref: m.id, type: 'model', name: m.name.slice(0, 80) }, now }); }, tab = side || (items.length ? 'items' : 'library');
  const params = it ? { ...Object.fromEntries(Object.entries(info?.params || {}).map(([k, p]) => [k, p.value])), ...(it.params || {}) } : {};
  const turn = () => { const r = [...(it.rot || [0, 0, 0])]; r[1] = ((r[1] + 270) % 360 + 360) % 360 - 180; patch([{ op: 'set', id: sel, path: 'rot', value: r, ...(it.rot ? { was: it.rot } : {}) }], `轉動 ${it.name || it.id}`); };
  const pick = x => { setSel(x); setLive(null); setClash(null); tell('select', { id: x }); };
  const value = it && field ? (live?.id === sel ? live.value : it[field] || [0, 0, 0]) : null, stored = it && field ? it[field] || [0, 0, 0] : null;
  const setVec = (key, base, i, v, text) => patch([{ op: 'set', id: sel, path: key, value: base.map((x, k) => k === i ? v : x), ...(it[key] ? { was: it[key] } : {}) }], text);
  const partOf = s => { const [i, ...rest] = s.split('/'), n = items.find(x => x.id === i)?.name || i, p = rest.join('/').split('@')[0].split(':'); return p.length > 1 ? `${n}（${p[0]}）` : n; };
  const c = d.checked, recipes = d.machine.recipes || [];

  return <div className="medit">
    <div className="bar">
      <button disabled={locked || !d.undo} title={d.undo ? `復原：${d.undo.note || '上一筆修改'}` : '沒有可以復原的修改'} onClick={() => step('undo')}>↶ 復原</button>
      <button disabled={locked || !d.redo} title={d.redo ? `重做：${d.redo.note || '剛復原的修改'}` : '沒有可以重做的修改'} onClick={() => step('redo')}>↷ 重做</button>
      {recipes.length > 1 && <select value={recipe} onChange={e => { setRecipe(e.target.value); setReady(null); setBefore(null); }} aria-label="配方">{recipes.map((r, i) => <option key={r.id} value={i ? r.id : ''}>{r.name}</option>)}</select>}
      {ready && <span className="chip" title={ready.ct ? '穩態節拍' : '從頭播到尾的時間；這一站沒有另外算穩態節拍'}>{!ready.steps ? '還沒有排動作' : <>{ready.ct ? '節拍' : '整段動作'} {before !== null && Math.abs(before - paceOf(ready)) > .005 ? `${s1(before)} → ` : ''}{s1(paceOf(ready))}</>}</span>}
      <span className={`chip ${c?.current ? (c.ok ? 'ok' : 'bad') : 'warn'}`}>{c?.current ? (c.ok ? '這一版檢查通過' : `這一版檢查有 ${c.failures.length} 項沒過`) : '這一版還沒檢查'}</span>
      <button disabled={locked} onClick={() => api.machineCheck(id, false).then(() => setMsg('檢查開始，結果會顯示在上面與「進度」分頁')).catch(e => setError(e.message))}>檢查</button>
      <span className="grow ok small" role="status">{!error && msg}</span>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="這一版改了什麼（可不填）" aria-label="版本說明" disabled={locked || !d.unsaved} />
      <button className="primary" disabled={locked || !d.unsaved} title={d.unsaved ? '提交 machine.json 這一個檔（本機）' : '沒有還沒儲存的修改'} onClick={() => api.machineSave(id, note).then(r => { setNote(''); setMsg(r.commit ? `已儲存版本 ${r.commit}（分支 ${r.branch}）` : '沒有改動'); load(); }).catch(e => setError(e.message))}>儲存版本</button>
    </div>
    <Prompt id={id} version={d.hash} locked={locked} busy={busy} sel={sel} selName={it?.name || sel} recipe={recipe || null} onApply={change} />
    {busy && <div className="notice warn">代理或檢查正在執行，設計資料暫時只能看。</div>}
    {error && <div className="notice bad" role="alert">{error}</div>}
    {ready?.problems.length > 0 && <div className="notice warn"><b>這樣擺有 {ready.problems.length} 個動作做不到</b><ul className="files-list">{ready.problems.map((p, i) => <li key={i}>{p.where}：{p.message}</li>)}</ul></div>}
    <div className="medit-cols">
      <div className="medit-side"><div className="seg" role="tablist"><button role="tab" aria-selected={tab === 'items'} className={tab === 'items' ? 'on' : ''} onClick={() => setSide('items')}>這一站（{items.length}）</button><button role="tab" aria-selected={tab === 'library'} className={tab === 'library' ? 'on' : ''} onClick={() => setSide('library')}>元件庫</button></div>
      {tab === 'library' ? <div className="medit-list"><Library disabled={locked || !ready} active={adding} onAdd={add} onCancel={() => { setAdding(null); tell('preview', { add: null }); }} /></div> :
      <div className="medit-list" role="listbox" aria-label="設備">{items.map(x => <button key={x.id} role="option" aria-selected={x.id === sel} className={x.id === sel ? 'on' : ''} onClick={() => pick(x.id)}><b>{x.name || x.id}</b><small className="mute">{TYPE[x.type]} · {x.id}</small></button>)}{!items.length && <p className="mute">還沒有設備，從「元件庫」拖進來。</p>}</div>}</div>
      <iframe ref={frame} className="frame" title="3D 編輯" src={src} />
      <div className="medit-props card">
        {!it ? <p className="mute">在 3D 裡點選設備，或從左邊的清單選。選好後拖曳就能移動；方向鍵 1 mm、Shift 10 mm；R 轉 90°、Delete 刪除。</p> : <>
          <h3>{it.name || it.id}</h3>
          <p className="mute small">{TYPE[it.type]}　{it.ref}{it.part ? `　${it.part}` : ''}{it.attach ? `　裝在 ${items.find(x => x.id === it.attach.to.split('.')[0])?.name || it.attach.to}` : ''}</p>
          {value ? <fieldset disabled={locked}><legend>{field === 'pos' ? '位置（場景座標）' : '位置（相對安裝面）'}</legend>
            {AXES.map((a, i) => <Num key={a} label={a} unit="mm" value={stored[i]} live={value[i]} disabled={locked} onPreview={v => { const n = stored.map((x, k) => k === i ? v : x); setLive({ id: sel, field, value: n }); tell('preview', { id: sel, field, value: n }); }} onCommit={v => setVec(field, stored, i, v, `移動 ${it.name || it.id}`)} />)}
          </fieldset> : <p className="mute small">{info?.why || '3D 載入後才能改位置'}</p>}
          {live?.gap && <p className={live.gap.gap < .05 ? 'warn' : 'mute'}>最近的設備：{live.gap.name}，{live.gap.gap < .05 ? '外框相碰（放開後會做精確比對）' : `${live.gap.gap.toFixed(0)} mm`}</p>}
          <fieldset disabled={locked}><legend>角度</legend>{AXES.map((a, i) => <Num key={a} label={`R${a}`} unit="°" value={(it.rot || [0, 0, 0])[i]} disabled={locked} onCommit={v => setVec('rot', it.rot || [0, 0, 0], i, v, `轉動 ${it.name || it.id}`)} />)}</fieldset>
          <div className="bar"><button disabled={locked} onClick={turn}>轉 90°</button><button className="danger" disabled={locked} onClick={() => patch([{ op: 'remove', id: sel }], `刪除 ${it.name || it.id}`)}>刪除</button></div>
          {Object.keys(params).length > 0 && <fieldset disabled={locked}><legend>尺寸參數</legend>{Object.entries(params).map(([k, v]) => { const p = info?.params?.[k] || {}, label = p.label || k; return <Num key={k} label={label} unit={p.unit || ''} value={v} min={p.min} max={p.max} disabled={locked} onPreview={n => tell('preview', { id: sel, params: n === num(v) ? null : { [k]: n } })} onCommit={n => patch([{ op: 'set', id: sel, path: `params.${k}`, value: n, ...(it.params?.[k] !== undefined ? { was: it.params[k] } : {}) }], `${it.name || it.id} 的${label}改成 ${n}`)} />; })}</fieldset>}
          {clash?.id === sel && (clash.list.length ? <div className="notice bad"><b>和別的設備撞到（{clash.list.length} 處，t＝{clash.t.toFixed(1)} s 這個時刻）</b><ul>{clash.list.map((x, i) => <li key={i} className="small">{partOf(x.a)} ↔ {partOf(x.b)}：穿插 {Math.abs(x.worst).toFixed(0)} mm</li>)}</ul></div> : <p className="ok small">這個時刻沒有和別的設備撞到。整段動作要按「檢查」。</p>)}
        </>}
        {d.history.length > 0 && <details><summary>修改紀錄（{d.history.length}）</summary><ul className="small">{d.history.map((h, i) => <li key={i}>第 {h.rev} 版　{h.kind === 'undo' ? '復原：' : h.kind === 'redo' ? '重做：' : ''}{h.note || '（沒有說明）'}{h.by ? `（${h.by}）` : ''}</li>)}</ul></details>}
      </div>
    </div>
    <Impact id={id} version={`${d.hash}`} checked={c?.current ? { ok: c.ok, quick: c.quick, failures: c.failures.length } : null} />
    <Scenarios id={id} version={`${d.hash}${c?.at || ''}`} locked={locked} onApply={change} />
  </div>;
}
