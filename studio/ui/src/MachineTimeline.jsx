// 編輯外殼下方的時間軸（平台升級 W30）：每個會動的設備一列，方塊是步驟；點方塊跳到它開始的時間並選取步驟。
// 開始與長度是 3D 那邊編譯設計資料得到的（由行程、速度、加速度算出），這裡只畫，不自己算。
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons.jsx';

const clock = t => { const d = Math.round(t * 10); return `${String(Math.floor(d / 600)).padStart(2, '0')}:${((d % 600) / 10).toFixed(1).padStart(4, '0')}`; };
// 刻度間隔：讓整條大約 6～14 格
const tickOf = s => [.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600].find(k => s / k <= 14) || 1200;

export function Timeline({ ready, time, step, onStep, onSeek, onPlay }) {
  const [zoom, setZoom] = useState(1), box = useRef(null), total = ready?.total || 1, rows = useMemo(() => {
    const m = new Map(); for (const s of ready?.timeline || []) { if (!m.has(s.actor)) m.set(s.actor, { id: s.actor, name: s.name, steps: [] }); m.get(s.actor).steps.push(s); } return [...m.values()];
  }, [ready]), bad = useMemo(() => new Set((ready?.problems || []).map(p => p.where)), [ready]), pct = v => `${Math.min(100, Math.max(0, v / total * 100))}%`, unit = tickOf(total / zoom);
  // 放大時播放頭保持在畫面內
  useEffect(() => { const el = box.current; if (!el || zoom === 1) return; const x = time.t / total * (el.scrollWidth - 120) + 120; if (x < el.scrollLeft + 130 || x > el.scrollLeft + el.clientWidth - 40) el.scrollLeft = x - el.clientWidth / 2; }, [time.t, zoom, total]);
  if (!ready) return <footer className="mtl"><p className="mute">3D 載入後顯示動作時間軸。</p></footer>;
  if (!rows.length) return <footer className="mtl"><p className="mute">還沒有排動作。動作寫在設計資料的 steps，可以用上面的「一句話改設計」請代理加，或由代理規劃。</p></footer>;
  const at = e => { const r = e.currentTarget.getBoundingClientRect(); onSeek(Math.min(total, Math.max(0, (e.clientX - r.left) / r.width * total))); };
  return <footer className="mtl">
    <div className="mtl-bar">
      <button onClick={() => onPlay(!time.playing)} aria-pressed={time.playing}><Icon name={time.playing ? 'pause' : 'play'} size={16} />{time.playing ? '暫停' : '播放'}</button>
      <b className="mtl-clock">{clock(time.t)}</b><span className="mute small">／ {clock(total)}</span>
      <input type="range" min="0" max={total} step="0.01" value={Math.min(time.t, total)} aria-label="流程時間" onChange={e => onSeek(+e.target.value)} />
      <span className="mute small">每個動作的時間由行程、速度與加速度算出</span>
      <button className="ghost" disabled={zoom <= 1} title={zoom <= 1 ? '已經是整段' : '縮小時間軸'} aria-label="縮小時間軸" onClick={() => setZoom(z => Math.max(1, z / 2))}>−</button><span className="small mute">{zoom}×</span><button className="ghost" disabled={zoom >= 16} title={zoom >= 16 ? '已經放到最大' : '放大時間軸'} aria-label="放大時間軸" onClick={() => setZoom(z => Math.min(16, z * 2))}>＋</button>
    </div>
    <div className="mtl-rows" ref={box}><div className="mtl-in" style={{ width: `${zoom * 100}%` }}>
      <div className="mtl-row ruler"><span /><div className="mtl-track" onPointerDown={at}>{Array.from({ length: Math.floor(total / unit) + 1 }, (_, i) => <i key={i} style={{ left: pct(i * unit) }}>{+(i * unit).toFixed(1)}</i>)}</div></div>
      {rows.map(r => <div className="mtl-row" key={r.id}><span title={r.name}>{r.name}</span><div className="mtl-track">{r.steps.map(s => { const ng = bad.has(s.id);
        return <button key={s.id} className={`${s.id === step ? 'on ' : ''}${ng ? 'ng ' : ''}${s.kind === 'wait' ? 'wait' : ''}`} aria-label={`${s.label}，${s.start.toFixed(1)} 秒`} style={{ left: pct(s.start), width: `max(3px, ${pct(s.dur)})` }} aria-pressed={s.id === step}
          title={`${s.label}\n${s.start.toFixed(2)}～${(s.start + s.dur).toFixed(2)} s（${s.dur.toFixed(2)} s）${ng ? '\n這一步做不到' : ''}`} onClick={() => onStep(s)}>{s.dur / total * zoom > .022 && <>{ng ? '⚠ ' : ''}{s.label}</>}</button>; })}</div></div>)}
      <div className="mtl-head" style={{ '--at': Math.min(1, time.t / total) }} aria-hidden="true" />
    </div></div>
  </footer>;
}
