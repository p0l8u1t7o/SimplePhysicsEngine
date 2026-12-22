// 編輯外殼（平台升級 W32、W30）：上方模式（配置｜動作｜方案）、左邊設備清單與元件庫、中間 3D（站的網頁加 ?edit=1）、右邊數值與影響、下方時間軸。
// 視窗 1440 px 以上三欄同時顯示、1024～1439 右欄可以收合、1024 以下只能檢視。
// 3D 裡放開滑鼠或在右邊改數值，都送成一筆修改紀錄（POST …/machine/patches），存檔後 3D 重新載入；衝突、代理執行中由伺服器擋下。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, sameHost } from './api.js';
import { Prompt } from './MachinePrompt.jsx';
import { Impact, Scenarios } from './MachineImpact.jsx';
import { Timeline } from './MachineTimeline.jsx';
import { StepPanel } from './MachineStep.jsx';
import { ThemeMenu } from './ThemeMenu.jsx';
import { useTheme } from './theme.js';
import { Num, num } from './Num.jsx';
import { pack, unpack } from '../../../core/edit/protocol.js';

const AXES = ['X', 'Y', 'Z'], s1 = v => `${v.toFixed(2)} s`;
const paceOf = r => r.ct ?? r.total;
const TYPE = { model: '市購元件', module: '機構模組', make: '加工件', work: '工件' };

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

const MODES = [['layout', '配置'], ['motion', '動作'], ['plans', '方案']];
function useMedia(q) { const [v, set] = useState(() => matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), on = () => set(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, [q]); return v; }

export function MachineEditor({ id, title, previewUrl, canEdit: allowed, busy, running, onExit }) {
  const narrow = useMedia('(max-width: 1023px)'), wide = useMedia('(min-width: 1440px)'), canEdit = allowed && !narrow, { theme } = useTheme();
  const [mode, setMode] = useState('layout'), [panel, setPanel] = useState(true), [step, setStep] = useState(null), [time, setTime] = useState({ t: 0, playing: false });
  const [d, setD] = useState(null), [sel, setSel] = useState(null), [live, setLive] = useState(null), [ready, setReady] = useState(null), [clash, setClash] = useState(null);
  const [error, setError] = useState(''), [msg, setMsg] = useState(''), [note, setNote] = useState(''), [saving, setSaving] = useState(false), [recipe, setRecipe] = useState(''), [before, setBefore] = useState(null), [side, setSide] = useState(null), [adding, setAdding] = useState(null);
  const frame = useRef(null), url = useMemo(() => new URL(sameHost(previewUrl)), [previewUrl]), now = useRef({}); now.current = { d, ready, sel, saving, busy, canEdit, theme };
  const src = useMemo(() => { const u = new URL(url); u.searchParams.set('edit', '1'); u.searchParams.set('host', location.origin); u.searchParams.set('pause', '1'); u.searchParams.set('theme', now.current.theme || theme); if (recipe) u.searchParams.set('recipe', recipe); return u.href; }, [url, recipe]);
  const hold = !canEdit || busy, locked = hold || saving;      // 數值欄在存檔時不停用：停用會丟掉焦點與正在打的字，連續修改由下面的排隊處理
  const tell = useCallback((kind, body, rev = now.current.d?.rev) => { if (Number.isInteger(rev)) frame.current?.contentWindow?.postMessage(pack(kind, rev, body), url.origin); }, [url]);
  const rev = useRef(null), latest = useRef(null), jobs = useRef([]), working = useRef(false), asked = useRef(null);
  const load = useCallback(() => api.machine(id).then(x => { rev.current = x.rev; latest.current = x.machine; setD(x); return x; }).catch(e => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load, busy]);
  // 3D 顯示的版本和伺服器不同（代理或別人改過）：重新載入 3D，同一版只要求一次
  useEffect(() => {
    if (!d || !ready || saving || ready.rev === d.rev) return;
    const same = asked.current?.rev === d.rev;                                // 3D 還在載入時送的要求會遺失：回報舊版就再要一次，還是舊版才請人處理
    if (same && asked.current.ready === ready) return;
    if (same && asked.current.retried) { setError(`3D 載入的是第 ${ready.rev} 版，伺服器是第 ${d.rev} 版，請重新整理網頁`); return; }
    asked.current = { rev: d.rev, ready, retried: same }; tell('load', { reload: true, readOnly: !canEdit || busy, theme }, d.rev);
  }, [d, ready, saving]);   // eslint-disable-line

  // 所有修改走這裡：一次一筆，存檔中又送來的排在後面。全部存完才要 3D 重新載入新版；失敗（衝突等）把畫面退回伺服器上的版本，後面排隊的不再送
  const change = useCallback(async (fn, text) => {
    if (!now.current.d) return; jobs.current.push({ fn, text }); if (working.current) return;
    working.current = true; setSaving(true); setError(''); setMsg(''); if (now.current.ready) setBefore(paceOf(now.current.ready));
    let done = null, x = null;
    try {
      while (jobs.current.length) {
        const j = jobs.current.shift(), r = await j.fn(rev.current, done !== null); rev.current = done = r.rev; x = await load();      // 存一筆就重讀一次：下一筆才不會用舊的內容組
        setMsg(`${j.text}${r.rebased ? '（已接在別人剛做的修改後面）' : ''}`);
      }
      setClash(null);
    } catch (e) { const left = jobs.current.length; jobs.current = []; x = null; setError(`${e.message}${left ? `（後面還有 ${left} 筆修改沒有送出，請重做）` : ''}`); }
    if (!x) { x = await load(); if (jobs.current.length) { jobs.current = []; setError(v => `${v}（剛才接著做的修改也沒有送出，請重做）`); } }
    working.current = false; setLive(null); asked.current = { rev: x?.rev ?? done, ready: now.current.ready }; if (x) tell('load', { reload: true }, x.rev); else if (done) tell('load', { reload: true }, done);
    setSaving(false);
  }, [id, load, tell]);
  // ops 可以是函式：排在後面的修改送出時，用前一筆存完的內容組（例如連改 X、Y：第二筆的向量要包含第一筆）
  const patch = useCallback((ops, text) => change((base, later) => {
    const m = latest.current, get = o => o.path.split('.').reduce((x, k) => x?.[k], [m.items, m.steps || []].flat().find(x => x.id === o.id));
    return api.machinePatch(id, { base, note: text, ops: typeof ops === 'function' ? ops(m) : later ? ops.map(o => o.op === 'set' && 'was' in o ? { ...o, was: get(o) } : o) : ops });
  }, text), [change, id]);
  const walk = useCallback(dir => change(base => api.machineStep(id, dir, base), dir === 'undo' ? '已復原' : '已重做'), [change, id]);

  useEffect(() => {
    const on = e => {
      if (e.source !== frame.current?.contentWindow || e.origin !== url.origin) return;
      const m = unpack(e.data), c = now.current; if (!m) return;
      if (m.kind === 'report' && m.state === 'error') { setReady(null); setError(`3D 沒有載入：${m.message}`); return; }
      if (m.kind === 'report' && m.state === 'ready') {
        setReady(m); if (c.d && m.rev === c.d.rev) asked.current = null;
        if (c.d && m.rev !== c.d.rev && !working.current) load().then(x => x && x.rev === m.rev && tell('load', { readOnly: !c.canEdit || c.busy, theme: c.theme }, x.rev)); else tell('load', { readOnly: !c.canEdit || c.busy, theme: c.theme }, m.rev);
        return;
      }
      if (!c.d || m.rev !== c.d.rev) {                                        // 舊版畫面送來的不理；修改沒存到要說，3D 也要重新載入才不會停在「儲存中」
        if (c.d && m.kind === 'commit') { setError('3D 顯示的不是最新的設計，剛才那一筆沒有存；3D 會重新載入，請再做一次'); if (!working.current) load().then(x => x && tell('load', { reload: true }, x.rev)); }
        return;
      }
      if (m.kind === 'time') { setTime({ t: m.t, playing: !!m.playing }); setClash(x => x && Math.abs(x.t - m.t) > .05 ? null : x); return; }      // 干涉只比過那個時刻
      if (m.kind === 'report') setClash(m);
      if (m.kind === 'select' && m.id !== c.sel) { setSel(m.id); setLive(null); setClash(null); if (m.id) setMode(x => x === 'motion' ? 'layout' : x); }      // 重新載入後還原選取不算，免得改速度後跳回「配置」
      if (m.kind === 'preview' && 'add' in m) { if (!m.add) setAdding(null); return; }
      if (m.kind === 'preview' && 'params' in m) return;                       // 尺寸預覽的回報（重建花了多久）
      if (m.kind === 'preview') setClash(null);
      if (m.kind === 'preview') setLive({ id: m.id, field: m.field, value: m.value, gap: m.gap });
      if (m.kind === 'commit') { if (m.step) walk(m.step); else patch(m.ops, String(m.note || '移動設備').slice(0, 100)); }
    };
    addEventListener('message', on); return () => removeEventListener('message', on);
  }, [url, load, tell, patch, walk]);
  useEffect(() => { if (ready) tell('load', { readOnly: !canEdit || busy, theme }); }, [canEdit, busy, theme]);   // eslint-disable-line

  if (!d) return <div className="medit wait"><p className="mute">{error || '載入設計資料中…'}</p><button onClick={onExit}>‹ 返回專案</button></div>;
  const items = d.machine.items, it = items.find(x => x.id === sel), info = ready?.items.find(x => x.id === sel), field = info?.field || null;
  const add = (m, now) => { setError(''); setAdding(m.id); tell('preview', { add: { ref: m.id, type: 'model', name: m.name.slice(0, 80) }, now }); }, tab = side || (items.length ? 'items' : 'library');
  const params = it ? { ...Object.fromEntries(Object.entries(info?.params || {}).map(([k, p]) => [k, p.value])), ...(it.params || {}) } : {};
  const turn = () => { const r = [...(it.rot || [0, 0, 0])]; r[1] = ((r[1] + 270) % 360 + 360) % 360 - 180; patch([{ op: 'set', id: sel, path: 'rot', value: r, ...(it.rot ? { was: it.rot } : {}) }], `轉動 ${it.name || it.id}`); };
  const pick = x => { setSel(x); setLive(null); setClash(null); tell('select', { id: x }); };
  const value = it && field ? (live?.id === sel ? live.value : it[field] || [0, 0, 0]) : null, stored = it && field ? it[field] || [0, 0, 0] : null;
  const setVec = (key, i, v, text) => { const was = it[key], x0 = sel; patch(m => { const cur = (m.items.find(x => x.id === x0) || it)[key]; return [{ op: 'set', id: x0, path: key, value: (cur || [0, 0, 0]).map((x, k) => k === i ? v : x), ...(cur || was ? { was: cur || was } : {}) }]; }, text); };
  const partOf = s => { const [i, ...rest] = s.split('/'), n = items.find(x => x.id === i)?.name || i, p = rest.join('/').split('@')[0].split(':'); return p.length > 1 ? `${n}（${p[0]}）` : n; };
  const c = d.checked, recipes = d.machine.recipes || [], showRight = !narrow && (wide || panel), timeline = ready?.timeline || [], stepDef = (d.machine.steps || []).find(x => x.id === step) || null, stepInfo = timeline.find(x => x.id === step) || null;
  const seek = t => { setTime({ t, playing: false }); tell('time', { t }); }, pickStep = x => { if (!x) return; setStep(x.id); setMode(m => m === 'plans' ? m : 'motion'); if (!wide) setPanel(true); seek(x.start + Math.min(.001, x.dur)); };
  const arrows = e => { const i = MODES.findIndex(m => m[0] === mode), k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!k) return; e.preventDefault(); const n = MODES[(i + k + MODES.length) % MODES.length][0]; setMode(n); e.currentTarget.querySelector(`[data-mode="${n}"]`)?.focus(); };

  return <div className={`medit${showRight ? '' : ' no-right'}${narrow ? ' narrow' : ''}`}>
    <header className="bar medit-top">
      <button className="ghost" onClick={onExit} title="回到這個專案的其他分頁">‹ 專案</button><h2 title={title}>{title}</h2>
      <div className="seg" role="tablist" aria-label="模式" onKeyDown={arrows}>{MODES.map(([k, label]) => <button key={k} data-mode={k} role="tab" aria-selected={mode === k} tabIndex={mode === k ? 0 : -1} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{label}</button>)}</div>
      <button disabled={locked || !d.undo} title={d.undo ? `復原：${d.undo.note || '上一筆修改'}` : '沒有可以復原的修改'} onClick={() => walk('undo')}>↶ 復原</button>
      <button disabled={locked || !d.redo} title={d.redo ? `重做：${d.redo.note || '剛復原的修改'}` : '沒有可以重做的修改'} onClick={() => walk('redo')}>↷ 重做</button>
      {recipes.length > 1 && <select value={recipe} onChange={e => { setRecipe(e.target.value); setReady(null); setClash(null); setBefore(null); }} aria-label="配方">{recipes.map((r, i) => <option key={r.id} value={i ? r.id : ''}>{r.name}</option>)}</select>}
      {ready && <span className="chip" title={ready.ct ? '穩態節拍' : '從頭播到尾的時間；這一站沒有另外算穩態節拍'}>{!ready.steps ? '還沒有排動作' : <>{ready.ct ? '節拍' : '整段動作'} {before !== null && Math.abs(before - paceOf(ready)) > .005 ? `${s1(before)} → ` : ''}{s1(paceOf(ready))}</>}</span>}
      <span className={`chip ${c?.current ? (c.ok ? 'ok' : 'bad') : 'warn'}`}>{c?.current ? (c.ok ? '這一版檢查通過' : `這一版檢查有 ${c.failures.length} 項沒過`) : '這一版還沒檢查'}</span>
      <button disabled={locked} onClick={() => api.machineCheck(id, false).then(() => setMsg('檢查開始，結果會顯示在上面與「進度」分頁')).catch(e => setError(e.message))}>檢查</button>
      {running && <span className="chip run">● {running.cmd} 執行中</span>}
      <span className="grow" />
      {!narrow && <input value={note} onChange={e => setNote(e.target.value)} placeholder="這一版改了什麼（可不填）" aria-label="版本說明" disabled={locked || !d.unsaved} />}
      <button className="primary" disabled={locked || !d.unsaved} title={d.unsaved ? '提交 machine.json 這一個檔（本機）' : '沒有還沒儲存的修改'} onClick={() => api.machineSave(id, note).then(r => { setNote(''); setMsg(r.commit ? `已儲存版本 ${r.commit}（分支 ${r.branch}）` : '沒有改動'); load(); }).catch(e => setError(e.message))}>儲存版本</button>
      {!wide && !narrow && <button aria-pressed={panel} aria-expanded={panel} title={panel ? '收合右邊的數值欄' : '展開右邊的數值欄'} onClick={() => setPanel(x => !x)}>{panel ? '收合右欄 ›' : '‹ 展開右欄'}</button>}
      <ThemeMenu />
    </header>
    <div className="medit-notes">
    {narrow && <div className="notice warn">視窗寬度不到 1024 px：只能檢視。要修改請把視窗放寬，或換到電腦上。</div>}
    {busy && <div className="notice warn">代理或檢查正在執行，設計資料暫時只能看。</div>}
    {error && <div className="notice bad" role="alert">{error}</div>}
    {ready?.problems.length > 0 && <div className="notice warn"><b>這樣擺有 {ready.problems.length} 個動作做不到</b><ul className="files-list">{ready.problems.map((p, i) => <li key={i}>{p.where}：{p.message}</li>)}</ul></div>}
    </div>
    <div className="medit-cols">
      {!narrow && <div className="medit-side"><div className="seg" role="tablist"><button role="tab" aria-selected={tab === 'items'} className={tab === 'items' ? 'on' : ''} onClick={() => setSide('items')}>這一站（{items.length}）</button><button role="tab" aria-selected={tab === 'library'} className={tab === 'library' ? 'on' : ''} onClick={() => setSide('library')}>元件庫</button></div>
      {tab === 'library' ? <div className="medit-list"><Library disabled={locked || !ready} active={adding} onAdd={add} onCancel={() => { setAdding(null); tell('preview', { add: null }); }} /></div> :
      <div className="medit-list" role="listbox" aria-label="設備">{items.map(x => <button key={x.id} role="option" aria-selected={x.id === sel} className={x.id === sel ? 'on' : ''} onClick={() => pick(x.id)}><b>{x.name || x.id}</b><small className="mute">{TYPE[x.type]} · {x.id}</small></button>)}{!items.length && <p className="mute">還沒有設備，從「元件庫」拖進來。</p>}</div>}</div>}
      <main className="medit-view">
        <iframe ref={frame} className="frame" title="3D 編輯" src={src} />
        {ready?.views?.length > 0 && <div className="views" role="group" aria-label="視角">{ready.views.map(v => <button key={v.id} onClick={() => tell('view', { view: v.id })}>{v.name}</button>)}</div>}
        <p className="toast ok small" role="status" key={msg}>{!error && msg}</p>
        {!narrow && <Prompt id={id} version={d.hash} locked={locked} busy={busy} sel={sel} selName={it?.name || sel} recipe={recipe || null} onApply={change} />}
      </main>
      <aside className="medit-right" hidden={!showRight} aria-label="數值與影響">
      <div className="medit-props card">
        {mode === 'motion' ? <StepPanel step={stepDef} info={stepInfo} item={items.find(x => x.id === stepDef?.actor)} bad={(ready?.problems || []).filter(p => p.where === step)} locked={hold} steps={timeline} onPick={pickStep} onPatch={patch} /> : !it ? <p className="mute">在 3D 裡點選設備，或從左邊的清單選。選好後拖曳就能移動；方向鍵 1 mm、Shift 10 mm；R 轉 90°、Delete 刪除。</p> : <>
          <h3>{it.name || it.id}</h3>
          <p className="mute small">{TYPE[it.type]}　{it.ref}{it.part ? `　${it.part}` : ''}{it.attach ? `　裝在 ${items.find(x => x.id === it.attach.to.split('.')[0])?.name || it.attach.to}` : ''}</p>
          {value ? <fieldset disabled={hold}><legend>{field === 'pos' ? '位置（場景座標）' : '位置（相對安裝面）'}</legend>
            {AXES.map((a, i) => <Num key={a} label={a} unit="mm" value={stored[i]} live={value[i]} disabled={hold} onPreview={v => { const n = stored.map((x, k) => k === i ? v : x); setLive({ id: sel, field, value: n }); tell('preview', { id: sel, field, value: n }); }} onCommit={v => setVec(field, i, v, `移動 ${it.name || it.id}`)} />)}
          </fieldset> : <p className="mute small">{info?.why || '3D 載入後才能改位置'}</p>}
          {live?.gap && <p className={live.gap.gap < .05 ? 'warn' : 'mute'}>最近的設備：{live.gap.name}，{live.gap.gap < .05 ? '外框相碰（放開後會做精確比對）' : `${live.gap.gap.toFixed(0)} mm`}</p>}
          <fieldset disabled={hold}><legend>角度</legend>{AXES.map((a, i) => <Num key={a} label={`R${a}`} unit="°" value={(it.rot || [0, 0, 0])[i]} disabled={hold} onCommit={v => setVec('rot', i, v, `轉動 ${it.name || it.id}`)} />)}</fieldset>
          <div className="bar"><button disabled={locked} onClick={turn}>轉 90°</button><button className="danger" disabled={locked} onClick={() => patch([{ op: 'remove', id: sel }], `刪除 ${it.name || it.id}`)}>刪除</button></div>
          {Object.keys(params).length > 0 && <fieldset disabled={hold}><legend>尺寸參數</legend>{Object.entries(params).map(([k, v]) => { const p = info?.params?.[k] || {}, label = p.label || k; return <Num key={k} label={label} unit={p.unit || ''} value={v} min={p.min} max={p.max} disabled={hold} onPreview={n => tell('preview', { id: sel, params: n === num(v) ? null : { [k]: n } })} onCommit={n => patch([{ op: 'set', id: sel, path: `params.${k}`, value: n, ...(it.params?.[k] !== undefined ? { was: it.params[k] } : {}) }], `${it.name || it.id} 的${label}改成 ${n}`)} />; })}</fieldset>}
          {clash?.id === sel && (clash.list.length ? <div className="notice bad"><b>和別的設備撞到（{clash.list.length} 處，t＝{clash.t.toFixed(1)} s 這個時刻）</b><ul>{clash.list.map((x, i) => <li key={i} className="small">{partOf(x.a)} ↔ {partOf(x.b)}：穿插 {Math.abs(x.worst).toFixed(0)} mm</li>)}</ul></div> : <p className="ok small">t＝{clash.t.toFixed(1)} s 這個時刻沒有和別的設備撞到。整段動作要按「檢查」。</p>)}
        </>}
        {d.history.length > 0 && <details><summary>修改紀錄（{d.history.length}）</summary><ul className="small">{d.history.map((h, i) => <li key={i}>第 {h.rev} 版　{h.kind === 'undo' ? '復原：' : h.kind === 'redo' ? '重做：' : ''}{h.note || '（沒有說明）'}{h.by ? `（${h.by}）` : ''}</li>)}</ul></details>}
      </div>
      <Impact id={id} version={`${d.hash}${d.unsaved}`} checked={c?.current ? { ok: c.ok, quick: c.quick, failures: c.failures.length } : null} />
      </aside>
    </div>
    {mode === 'plans' ? <footer className="mtl plans"><Scenarios id={id} version={`${d.hash}${c?.at || ''}`} locked={locked} onApply={change} /></footer> : <Timeline ready={ready} time={time} step={step} onStep={pickStep} onSeek={seek} onPlay={v => { setTime(x => ({ ...x, playing: v })); tell('time', { play: v }); }} />}
  </div>;
}
