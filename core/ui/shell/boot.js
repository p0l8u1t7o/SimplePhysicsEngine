// 新版展示外殼：畫面出來之前先決定主題，避免閃一下（平台升級 W37）。放在 <head>，一般 script，不是模組。
// 順序：網址 ?theme=light|dark（截圖、3D工作室的編輯畫面）→ 錄影（?movie）固定深色 → 使用者選過的 → 跟隨系統。切換在 shell.js。
(() => {
  const q = new URLSearchParams(location.search), ok = v => v === 'light' || v === 'dark'; let v = null; try { v = localStorage.getItem('vs3d-theme'); } catch { /* 隱私模式 */ }
  document.documentElement.dataset.theme = ok(q.get('theme')) ? q.get('theme') : q.has('movie') ? 'dark' : ok(v) ? v : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
})();
