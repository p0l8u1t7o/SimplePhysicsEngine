// 新版展示外殼（平台升級 W37）：新站與試點用，舊站保留原本的介面。版面骨架（#topbar、#side、#bottombar）和舊站相同，只換樣式並加上淺色／深色主題。
//   <head> 裡：<script src="../core/ui/shell/boot.js"></script> 與 <link rel="stylesheet" href="../core/ui/shell/shell.css">（放在站自己的 style.css 之前）
//   const workspace = createViewerWorkspace(…);  installShell({ stage });      // 在工具列加「主題」按鈕，並讓 3D 背景跟著換
import { applySceneTheme } from '../scene-theme.js';

const KEY = 'vs3d-theme', NAMES = { system: '跟隨系統', light: '淺色', dark: '深色' }, ICONS = { system: '◐', light: '☀', dark: '☾' }, NEXT = { system: 'light', light: 'dark', dark: 'system' };
export function installShell({ stage, qp = new URLSearchParams(location.search) }) {
  const root = document.documentElement, sys = matchMedia('(prefers-color-scheme: dark)'), fixed = ['light', 'dark'].includes(qp.get('theme')) || qp.has('movie');   // 網址指定時不跟著使用者的選擇變
  const read = () => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; } };
  let choice = fixed ? root.dataset.theme : read(), button = null;
  function apply() {
    if (!fixed || choice !== root.dataset.theme) root.dataset.theme = choice === 'system' ? (sys.matches ? 'dark' : 'light') : choice;
    applySceneTheme(stage, root.dataset.theme);
    if (button) { button.textContent = ICONS[choice]; button.title = `主題：${NAMES[choice]}（按一下換成${NAMES[NEXT[choice]]}）`; button.setAttribute('aria-label', `主題：${NAMES[choice]}`); }
  }
  const bar = document.querySelector('.viewer-tools');
  if (bar) { button = document.createElement('button'); button.type = 'button'; button.id = 'themeBtn'; button.onclick = () => { choice = NEXT[choice]; try { if (choice === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice); } catch { /* 隱私模式：只在這次有效 */ } apply(); }; bar.append(button); }
  sys.addEventListener('change', () => { if (choice === 'system') apply(); });
  apply();
  return { get theme() { return root.dataset.theme; } };
}
