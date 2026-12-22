// 「編輯」分頁上方：用一句話改設計（平台升級 W36）。代理只提案，這裡列出差異與影響，按「套用」才寫入（studio/lib/prompt-edit.mjs）。
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const pace = r => r.ct ?? r.total, s = v => `${v.toFixed(2)} s`;
function Effect({ p }) {
  const { before, after } = p, bad = after.recipes.flatMap(r => r.problems.map(x => `${r.name || ''}：${x.where} ${x.message}`)), was = (before.recipes || []).reduce((a, r) => a + r.problems.length, 0), layout = after.recipes.flatMap(r => r.layout), cost = after.bom?.cost, cost0 = before.bom?.cost;
  return <>
    <p>{after.recipes.map(r => { const w = before.recipes?.find(x => x.id === r.id), same = w && Math.abs(pace(w) - pace(r)) < .005; return <span key={r.id || 'x'} className="chip">{r.ct != null ? '節拍' : '整段動作'}{after.recipes.length > 1 ? ` ${r.name}` : ''} {w && !same ? `${s(pace(w))} → ` : ''}{s(pace(r))}{same ? '（不變）' : ''}</span>; })}
      {cost && <span className="chip">採購與加工 {cost0 && cost0.total !== cost.total ? `NT$${cost0.total.toLocaleString('en-US')} → ` : ''}NT${cost.total.toLocaleString('en-US')}{cost0?.total === cost.total ? '（不變）' : ''}</span>}
      <span className={`chip ${bad.length ? 'bad' : 'ok'}`}>{bad.length ? `✕ ${bad.length} 個動作做不到${was ? `（原本 ${was} 個）` : ''}` : '✓ 動作都做得到'}</span>{layout.length > 0 && <span className="chip bad">✕ 空間檢核 {layout.length} 項沒過</span>}<span className="chip warn">干涉、扭矩套用後要重新檢查</span></p>
    {bad.length > 0 && <details><summary>做不到的動作</summary><ul className="small">{bad.slice(0, 30).map((t, i) => <li key={i}>{t}</li>)}{bad.length > 30 && <li>…其餘 {bad.length - 30} 個</li>}</ul></details>}
  </>;
}

/** version 改變、執行結束時重新讀提案；onApply(fn, 說明) 由編輯器執行並重新載入 3D */
export function Prompt({ id, version, locked, busy, sel, selName, recipe, onApply }) {
  const [p, setP] = useState(null), [text, setText] = useState(''), [err, setErr] = useState(''), [sent, setSent] = useState(false);
  const load = useCallback(() => api.proposal(id).then(r => setP(r.proposal)).catch(e => setErr(e.message)), [id]);
  useEffect(() => { load(); if (!busy) setSent(false); }, [load, version, busy]);
  const ask = t => { setErr(''); setSent(true); return api.proposalAsk(id, { text: t, sel, recipe }).then(() => { setText(''); setP(null); }).catch(e => { setErr(e.message); setSent(false); }); };
  const drop = () => api.proposalDiscard(id, p.id).then(() => { setP(null); setErr(''); }).catch(e => setErr(e.message));
  const waiting = sent && busy, pending = p?.status === 'ops';
  return <section className="card prompt" aria-label="用一句話改設計">
    <form className="bar" onSubmit={e => { e.preventDefault(); if (text.trim()) ask(text); }}>
      <input value={text} onChange={e => setText(e.target.value)} maxLength={1000} placeholder="用一句話改設計，例如：NG 出料皮帶加長 200 mm" aria-label="要改什麼" disabled={locked || pending} />
      <button className="primary" disabled={locked || pending || !text.trim()}>產生提案</button></form>
    <p className="mute small">{waiting ? '代理正在整理修改內容，完成後會列在這裡。' : pending ? '先處理下面這筆提案，再提下一個要求。' : `只會先列出差異，按「套用」才會改設計。${sel ? `「這個」指的是目前選取的 ${selName}。` : ''}`}</p>
    {err && <p className="bad" role="alert">{err}</p>}
    {p && !waiting && <div className={`notice ${p.status === 'failed' ? 'bad' : 'warn'}`} role="region" aria-label="提案">
      <p className="mute small">你說：{p.text}</p>
      {pending && <><b>提案：{p.summary}</b><ul className="files-list">{p.changes.map((c, i) => <li key={i}>{c.text}</li>)}</ul>
        {p.assumptions.length > 0 && <p>代理的假設：{p.assumptions.join('；')}</p>}<Effect p={p} />
        {p.stale && <p className="warn">提案之後設計又改過；套用時會檢查有沒有改到同一個欄位。上面的節拍與金額是提案當時算的。</p>}
        <div className="bar"><button className="primary" disabled={locked} onClick={() => onApply(() => api.proposalApply(id, p.id), `已套用：${p.summary}`)}>套用</button><button disabled={locked} onClick={drop}>放棄</button></div></>}
      {p.status === 'ask' && <><b>要先確認：{p.question}</b><div className="bar">{p.options.map(o => <button key={o} disabled={locked} onClick={() => ask(`${p.text}（補充：${o}）`.slice(0, 1000))}>{o}</button>)}<button className="ghost" disabled={locked} onClick={drop}>不用了</button></div></>}
      {p.status === 'no' && <><b>沒辦法這樣改：{p.reason}</b><div className="bar"><button className="ghost" disabled={locked} onClick={drop}>知道了</button></div></>}
      {p.status === 'failed' && <><b>沒有產生提案，設計沒有改變</b><p className="small">{p.error}</p><div className="bar"><button disabled={locked} onClick={() => ask(p.text)}>再試一次</button><button className="ghost" disabled={locked} onClick={drop}>關閉</button></div></>}
    </div>}
  </section>;
}
