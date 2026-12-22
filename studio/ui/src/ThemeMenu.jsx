// 右上角的主題切換：跟隨系統／淺色／深色
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.jsx';
import { THEMES, setTheme, useTheme } from './theme.js';

export function ThemeMenu() {
  const { choice } = useTheme(), [open, setOpen] = useState(false), ref = useRef(null), now = THEMES.find(t => t[0] === choice);
  useEffect(() => {
    if (!open) return; const off = e => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false); };
    addEventListener('pointerdown', off); addEventListener('keydown', off); return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', off); };
  }, [open]);
  return <div className="user" ref={ref}>
    <button className="round" title={`主題：${now[1]}`} aria-label={`主題：${now[1]}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}><Icon name={now[2]} /></button>
    {open && <div className="user-menu" role="menu" aria-label="主題">{THEMES.map(([k, label, icon]) => <button key={k} role="menuitemradio" aria-checked={k === choice} onClick={() => { setTheme(k); setOpen(false); }}><Icon name={icon} size={16} />{label}{k === choice && <span className="tick">✓</span>}</button>)}</div>}
  </div>;
}
