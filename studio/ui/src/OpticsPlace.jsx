// 選用的方案放進 3D 設計（平台升級 W23）：選位置 → 預覽會改什麼 → 放進設計資料（web/machine.json）與成本表。
// 沒有設計資料的專案不顯示；放完可以在專案的「編輯」分頁移動位置或復原。
import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { Select } from './fields.jsx';

const XYZ = ['X', 'Y（高度）', 'Z'];
export function OpticsPlace({ project, setup, canEdit }) {
  const [s, setS] = useState(null), [to, setTo] = useState(''), [pos, setPos] = useState(['0', '900', '0']), [plan, setPlan] = useState(null), [busy, setBusy] = useState(''), [msg, setMsg] = useState('');
  const load = useCallback(() => api.aoiPlace(project, setup.id).then(r => { setS(r); setTo(t => t || (r.groups?.length ? `g:${r.groups[0].id}` : '')); }).catch(e => setMsg('✗ ' + e.message)), [project, setup.id, setup.updated_at]);
  useEffect(() => { setS(null); setTo(''); setPlan(null); setMsg(''); load(); }, [load]);
  useEffect(() => { setPlan(null); }, [to, pos]);
  if (!s?.has && !msg) return null;
  const at = to === 'xyz' ? { pos: pos.map(Number) } : to.startsWith('g:') ? { group: to.slice(2) } : to.startsWith('p:') ? { port: to.slice(2) } : null;
  const badPos = to === 'xyz' && pos.some(v => v.trim() === '' || !Number.isFinite(Number(v)));
  const why = !canEdit ? '你不是這個專案的成員' : s?.missing?.length ? '方案還缺資料' : s?.readOnly ? '代理正在執行這個專案' : !at ? '先選位置' : badPos ? '座標要填數字' : '';
  const go = async dry => {
    setBusy(dry ? 'dry' : 'go'); setMsg('');
    try {
      const r = await api.aoiPlace(project, setup.id, { at, dry, base: plan?.rev });
      if (dry) { setPlan(r); setBusy(''); return; }
      setPlan(null); setMsg(`✓ 已放進設計資料第 ${r.rev} 版（${r.group}）${r.bom.length ? `，成本表更新 ${r.bom.length} 項` : ''}`); setTo(`g:${r.group}`);
      await load();
    } catch (e) { setMsg('✗ ' + e.message); setPlan(null); }
    setBusy('');
  };
  const same = s?.has && s.placed && !s.findings.length;
  return <section className="card optics-place"><h3>放進 3D 設計<span className="chip">{setup.name}</span>{s?.has && <span className={`chip ${same ? 'ok' : 'warn'}`}>{same ? '✓ 場景、成本表、方案一致' : s.placed ? '！和方案不一致' : '！還沒放'}</span>}</h3>
    {msg && <div className={`notice ${msg.startsWith('✗') ? 'bad' : 'ok'}`}>{msg}</div>}
    {s?.has && <>
      {s.error && <p className="bad">✗ 目前的設計資料算不出來，找不到可以放的位置：{s.error}</p>}
      {s.missing.length > 0 && <p className="warn">！方案還缺：{s.missing.join('、')}。補好並儲存後才能放</p>}
      {s.placed && s.findings.length > 0 && <ul className="plain-list">{s.findings.map(f => <li key={f.id}>{f.message}</li>)}</ul>}
      <div className="bar">
        <label className="inline">檢測面 <Select value={to} onChange={setTo} options={[['', '（選位置）'], ...s.groups.map(g => [`g:${g.id}`, `換掉 ${g.id}「${g.name}」（位置不變）`]), ...s.ports.map(p => [`p:${p.ref}`, `${p.name}（${p.ref}）　X、Y、Z＝${p.pos.map(v => Math.round(v)).join('、')}`]), ['xyz', '自己填座標']]} /></label>
        {to === 'xyz' && XYZ.map((k, i) => <label className="inline" key={k}>{k} <input inputMode="decimal" className="short" aria-label={`檢測面 ${k}`} value={pos[i]} onChange={e => setPos(p => p.map((v, j) => j === i ? e.target.value : v))} /> mm</label>)}
        <span className="grow" />
        <button disabled={!!why || !!busy} title={why} onClick={() => go(true)}>{busy === 'dry' ? '計算中…' : '預覽'}</button>
        {plan && <button className="primary" disabled={!!busy} onClick={() => go(false)}>{busy === 'go' ? '寫入中…' : '放進設計'}</button>}
      </div>
      <p className="mute">相機的鏡頭前緣會在檢測面正上方，距離是方案的工作距離。放好後到專案的<a href={`#p/${encodeURIComponent(project)}`}>「編輯」分頁</a>可以移動或復原</p>
      {plan && <div className="place-plan">
        <div><b>設計資料</b><ul className="plain-list">{plan.changes.length ? plan.changes.map((c, i) => <li key={i}>{c}</li>) : <li>沒有不同</li>}</ul></div>
        <div><b>成本表</b><ul className="plain-list">{plan.bom.length ? plan.bom.map((c, i) => <li key={i}>{c}</li>) : <li>不用改</li>}</ul></div>
        {plan.notes.length > 0 && <div><b>要注意</b><ul className="plain-list">{plan.notes.map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
      </div>}
    </>}
  </section>;
}
