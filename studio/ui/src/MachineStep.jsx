// 「動作」模式的右欄（平台升級 W30）：選取步驟的時間、依據與可以改的速度。改了之後節拍由編譯重算；做不到的動作會列在上面。
import { Num, num } from './Num.jsx';

export const KIND = { ptp: '關節移動', lin: '直線移動', axis: '單軸移動', action: '機構動作', process: '製程時間', wait: '等待' };
// 每種步驟可以改的欄位：[欄位, 名稱, 單位, 下限, 上限]
const FIELDS = (s, axisUnit) => s.kind === 'process' ? [['dur', '時間', 's', .001, 3600]]
  : s.kind === 'ptp' ? (s.speed !== undefined ? [['speed', '速度', '°/s', .1, 2000], ['accel', '加速度', '°/s²', .1, 20000]] : [['use', '速度上限的比例', '', .05, 1]])
  : s.kind === 'lin' ? [['use', '速度上限的比例', '', .05, 1], ['speed', '速度', 'mm/s', .1, 5000], ['accel', '加速度', 'mm/s²', .1, 50000]]
  : s.kind === 'axis' ? [['speed', '速度', `${axisUnit}/s`, .1, 10000], ['accel', '加速度', `${axisUnit}/s²`, .1, 100000]] : [];

export function StepPanel({ step, info, item, bad, locked, steps, onPick, onPatch }) {
  if (!step) return <p className="mute">在下面的時間軸點一個動作，可以看它怎麼算出來，也可以改速度或製程時間。</p>;
  const fields = FIELDS(step, info?.unit || 'mm').filter(([k]) => step[k] !== undefined || (k === 'use' && step.kind === 'ptp')), i = steps.findIndex(s => s.id === step.id);
  return <>
    <h3>{step.label || info?.label || KIND[step.kind]}</h3>
    <p className="mute small">{KIND[step.kind] || step.kind}　{item?.name || step.actor}　{step.id}</p>
    {info && <dl className="kv"><div><dt>開始</dt><dd>{info.start.toFixed(2)} s</dd></div><div><dt>長度</dt><dd>{info.dur.toFixed(2)} s</dd></div>{info.basis && <div className="wide"><dt>時間的依據</dt><dd>{info.basis}</dd></div>}</dl>}
    {bad.length > 0 && <div className="notice bad"><b>⚠ 這一步做不到</b><ul>{bad.map((p, k) => <li key={k} className="small">{p.message}</li>)}</ul></div>}
    {fields.length > 0 ? <fieldset disabled={locked}><legend>可以改的數值</legend>{fields.map(([k, label, unit, min, max]) => <Num key={k} label={label} unit={unit} min={min} max={max} value={step[k] ?? 1} disabled={locked}
      onCommit={v => onPatch([{ op: 'set', id: step.id, path: k, value: v, ...(step[k] !== undefined ? { was: step[k] } : {}) }], `${step.label || info?.label || step.id}：${label} ${num(step[k] ?? 1)} → ${num(v)}${unit}`.slice(0, 100))} />)}</fieldset>
      : <p className="mute small">{step.kind === 'action' ? '這個動作的時間由機構的行程與速度算出，要改就選取機構調整尺寸參數。' : '這一步沒有可以直接改的數值。'}</p>}
    {(step.after || step.confirm) && <p className="mute small">{step.after?.length ? `要等：${step.after.join('、')}` : ''}{step.confirm?.length ? `　確認：${step.confirm.join('、')}` : ''}</p>}
    <div className="bar"><button disabled={i <= 0} onClick={() => onPick(steps[i - 1])}>‹ 上一步</button><button disabled={i < 0 || i >= steps.length - 1} onClick={() => onPick(steps[i + 1])}>下一步 ›</button></div>
  </>;
}
