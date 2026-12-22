import { useEffect, useRef, useState } from 'react';

export const num = v => +(+v).toFixed(3);
// 數字欄：打字時先預覽，Enter 或離開欄位才存；Esc 放棄。上下鍵 1、Shift＋上下鍵 10
// value 是已存檔的值，live 是 3D 拖曳中的預覽值（只顯示，不會清掉正在打的字）
export function Num({ label, value, live = value, unit, min, max, disabled, onPreview, onCommit }) {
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
