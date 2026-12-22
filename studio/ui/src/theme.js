// 介面主題（平台升級 W30）：跟隨系統（預設）｜淺色｜深色。選擇記在這個瀏覽器（localStorage vs3d-theme），顏色在 styles.css 的兩組色票。
import { useEffect, useState } from 'react';

const KEY = 'vs3d-theme', EVENT = 'vs3d-theme';
export const THEMES = [['system', '跟隨系統', 'monitor'], ['light', '淺色', 'sun'], ['dark', '深色', 'moon']];
const dark = () => matchMedia('(prefers-color-scheme: dark)');
export const choice = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; } };
export const resolved = () => { const c = choice(); return c === 'system' ? (dark().matches ? 'dark' : 'light') : c; };
function apply() { document.documentElement.dataset.theme = resolved(); dispatchEvent(new Event(EVENT)); }
export function setTheme(v) { try { if (v === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch { /* 隱私模式：只在這次有效 */ } apply(); if (choice() !== v) { document.documentElement.dataset.theme = v; dispatchEvent(new Event(EVENT)); } }

/** 目前的主題 { choice, theme }；系統主題改變、別的分頁切換時會更新 */
export function useTheme() {
  const read = () => ({ choice: choice(), theme: document.documentElement.dataset.theme }), [v, setV] = useState(read);
  useEffect(() => {
    const on = () => setV(read()), sys = dark(), store = e => { if (e.key === KEY) apply(); };
    addEventListener(EVENT, on); addEventListener('storage', store); sys.addEventListener('change', apply);
    return () => { removeEventListener(EVENT, on); removeEventListener('storage', store); sys.removeEventListener('change', apply); };
  }, []);
  return v;
}
