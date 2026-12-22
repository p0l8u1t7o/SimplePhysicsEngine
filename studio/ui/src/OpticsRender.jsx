// 光線追蹤影像（開發書 W20、W22）：把幾個方案的模擬影像並排，下面列量測值。數字只讀算圖結果；沒算到的寫「—」。
// items：[{ key, name, setup }]（只放平台檢查通過的方案）；按「產生影像」才算，方案改了會提示要重算。
import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

export const contrastText = c => c == null ? '背景全黑' : Math.abs(c) >= 10 ? `亮 ${Math.round(c + 1)} 倍` : Math.abs(c) < 0.005 ? '0%' : `${c > 0 ? '+' : ''}${(c * 100).toFixed(0)}%`;
const pct = v => v == null ? '—' : `${(v * 100).toFixed(v < 0.01 && v > 0 ? 2 : 0)}%`;
const BUSY = ['queued', 'running'];

export function OpticsRender({ items, auto = false, onAuto }) {
  const [jobs, setJobs] = useState({}), [err, setErr] = useState('');
  const live = useRef({}); live.current = jobs;
  const same = (it, j) => j && j.sent === JSON.stringify(it.setup);
  const start = async list => {
    setErr('');
    for (const it of list) {
      try { const r = await api.opticsRender({ setup: it.setup, name: it.name }); setJobs(x => ({ ...x, [it.key]: { ...r, sent: JSON.stringify(it.setup) } })); }
      catch (e) { setErr(e.message); return; }
    }
  };
  // 代理交出方案後自動算一次
  useEffect(() => { if (auto && items.length) { onAuto?.(); start(items); } }, [auto, items.length]);
  const busy = Object.values(jobs).some(j => BUSY.includes(j.status));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(async () => {
      for (const [k, j] of Object.entries(live.current)) {
        if (!BUSY.includes(j.status)) continue;
        try { const r = await api.opticsRenderGet(j.id); setJobs(x => x[k]?.id === j.id ? { ...x, [k]: { ...x[k], ...r } } : x); }
        catch (e) { setJobs(x => ({ ...x, [k]: { ...x[k], status: 'failed', error: e.message } })); }
      }
    }, 700);
    return () => clearInterval(t);
  }, [busy]);
  const todo = items.filter(it => !same(it, jobs[it.key]) || ['failed', 'cancelled'].includes(jobs[it.key].status));
  const stop = () => Object.values(jobs).filter(j => BUSY.includes(j.status)).forEach(j => api.opticsRenderCancel(j.id).catch(e => setErr(e.message)));

  return <section className="card optics-rt" aria-label="模擬影像">
    <div className="bar"><h3 className="grow">模擬影像</h3>
      {busy && <button onClick={stop}>取消</button>}
      <button className="primary" disabled={!items.length || busy || !todo.length} title={!items.length ? '先設定相機、鏡頭、光源與工件材質' : !todo.length ? '影像已經是最新的' : ''} onClick={() => start(todo)}>{busy ? '計算中…' : todo.length < items.length ? '更新影像' : '產生影像'}</button></div>
    <p className="mute">用光線追蹤算出相機看到的樣子：上面是整個視野，下面是每個缺陷的原解析度特寫。材質還沒有用實拍校正，用來比較方案，不能取代打樣。</p>
    {err && <div className="notice bad">✗ {err}</div>}
    {!items.length && <p className="mute">相機、鏡頭、光源和工件材質都填好、計算結果沒有「不符合」，就能產生影像。</p>}
    <div className="rt-grid">{items.map(it => { const j = jobs[it.key], r = j?.result, url = n => `/api/optics/render/${j.id}/${n}`;
      return <figure key={it.key} className="rt-item"><figcaption><b>{it.name}</b>
        {r?.ok && <span className={`chip ${r.mode === 'raytrace' ? '' : 'warn'}`}>{r.mode === 'raytrace' ? '光線追蹤' : '！近似影像'}</span>}
        {r?.ok && !r.calibrated && <span className="chip">材質未校正</span>}
        {j && !same(it, j) && <span className="chip warn">！方案改過，請更新</span>}</figcaption>
        {!j ? <div className="rt-empty mute">還沒有影像</div>
          : BUSY.includes(j.status) ? <div className="rt-empty mute">{j.status === 'queued' ? `排隊第 ${j.position} 位` : '計算中…'}</div>
          : !r?.ok ? <div className="rt-empty bad">✗ {j.error || '算圖失敗'}</div>
          : <>
            <img src={url('image.png')} alt={`${it.name}：整個視野的模擬影像`} />
            {r.reason && <p className="warn">！{r.reason}</p>}
            <div className="rt-crops">{r.defects.map((d, i) => <div key={i}><img src={url(d.image)} alt={`${d.kind}特寫`} /><span>{d.kind}</span><b title="（缺陷 − 周圍）÷ 周圍，感測器線性值">{contrastText(d.contrast)}</b></div>)}</div>
            <table className="data"><tbody>
              <tr><td>背景均勻度</td><td className="num">{pct(r.uniformity)}</td></tr>
              <tr><td>過曝比例</td><td className="num">{pct(r.overexposed)}</td></tr>
            </tbody></table>
            {r.warnings?.map(w => <p key={w} className="mute">！{w}</p>)}
          </>}
      </figure>; })}</div>
  </section>;
}
