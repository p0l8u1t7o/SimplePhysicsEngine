// 進入點：依網址參數 layout 載入現行方案（main.js）或 2026-12-16 修訂方案（v2/main.js），並在頂列加上方案切換選單。
// 兩個 import 都寫成字串常數，check-imports 與單一 HTML 匯出才追得到。
const qp = new URLSearchParams(location.search);
const v2 = qp.get('layout') === 'v2';
const views = document.querySelector('#topbar .views');
if (views) {
  views.insertAdjacentHTML('beforeend', `<select id="layout" aria-label="方案"><option value="">現行方案 · 五站載具線</option><option value="v2">修訂方案 v2 · 料車＋轉台</option></select>`);
  const sel = document.getElementById('layout'); sel.value = v2 ? 'v2' : '';
  sel.onchange = () => { const q = new URLSearchParams(location.search); if (sel.value) q.set('layout', sel.value); else q.delete('layout'); q.delete('sku'); location.search = q.toString(); };
}
if (v2) await import('./v2/main.js');
else await import('./main.js');
