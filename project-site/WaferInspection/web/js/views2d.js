// 網頁的 2D 畫面（只在瀏覽器用）：wafer map、目前位置的取像時序、SIM 檢測影像、本機參考照片。
// 只讀 project 的資料與時間 T；尚未發生的結果（還沒取像、還沒處理完）一律不畫。
import { CELL_COLORS } from './wafer.js';
import { renderTile, DISPLAY_RES } from './inspection-sim.js';
import { PHOTO_NOTES } from './spec.js';

// wafer map 與時序的顏色讀 css/style.css 的 --plot-*（跟著網頁主題，每個主題讀一次）；檢測影像與參考照片固定深色，不用這裡的顏色
const PLOT = {}, FONT = '"Noto Sans TC", "Microsoft JhengHei", sans-serif';
function plotColors() {
  const theme = document.documentElement.dataset.theme; if (PLOT[theme]) return PLOT[theme];
  const css = getComputedStyle(document.documentElement), get = k => css.getPropertyValue('--' + k).trim();
  const K = { back: get('panel2'), fg: get('fg'), muted: get('muted'), warn: get('warn') };
  for (const k of ['wafer', 'die', 'pending', 'hatch', 'rim', 'edge', 'path', 'review', 'fov', 'truth', 'b', 'c', 'c-line', 'sel', 'move', 'settle', 'wait', 'bf', 'switch', 'df', 'xfer', 'calc', 'now']) K[k] = get('plot-' + k);
  return PLOT[theme] = K;
}
const hex = c => '#' + c.toString(16).padStart(6, '0');

// ---------------------------------------------------------------- wafer map
export function drawWaferMap(ctx, W, H, pr, T, view = {}, selected = null) {
  const K = plotColors(); ctx.clearRect(0, 0, W, H); ctx.fillStyle = K.back; ctx.fillRect(0, 0, W, H);
  const p = pr.p, R = p.waferD / 2, s = (Math.min(W, H) / 2 - 14) / R, cx = W / 2, cy = H / 2;
  const X = x => cx + x * s, Yp = y => cy - y * s;
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R * s, 0, Math.PI * 2); ctx.fillStyle = K.wafer; ctx.fill(); ctx.clip();
  // die 格線
  ctx.strokeStyle = K.die; ctx.lineWidth = 1;
  for (let x = -Math.ceil(R / p.dieW) * p.dieW; x <= R; x += p.dieW) { ctx.beginPath(); ctx.moveTo(X(x), 0); ctx.lineTo(X(x), H); ctx.stroke(); }
  for (let y = -Math.ceil(R / p.dieH) * p.dieH; y <= R; y += p.dieH) { ctx.beginPath(); ctx.moveTo(0, Yp(y)); ctx.lineTo(W, Yp(y)); ctx.stroke(); }
  const st = pr.wafer.state;
  if (pr.valid) {
    const [sx, sy] = pr.plan.step;
    for (const q of pr.plan.positions) {
      ctx.fillStyle = hex(CELL_COLORS[st[q.k]] ?? 0x888888); ctx.globalAlpha = st[q.k] === 'pending' ? +K.pending : st[q.k] === 'skipped' ? .55 : .75;
      ctx.fillRect(X(q.x - sx / 2) + .5, Yp(q.y + sy / 2) + .5, sx * s - 1, sy * s - 1);
    }
    ctx.globalAlpha = 1;
    // 展示略過的斜線
    ctx.strokeStyle = K.hatch;
    for (const q of pr.plan.positions) if (st[q.k] === 'skipped') { ctx.beginPath(); ctx.moveTo(X(q.x - sx / 2), Yp(q.y - sy / 2)); ctx.lineTo(X(q.x + sx / 2), Yp(q.y + sy / 2)); ctx.stroke(); }
  }
  ctx.restore();
  // 邊緣排除區、外緣、缺口
  ctx.strokeStyle = K.edge; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.arc(cx, cy, (pr.plan.Rv ?? R) * s, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = K.rim; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, R * s, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1;
  ctx.fillStyle = K.rim; ctx.beginPath(); ctx.moveTo(cx - 5, cy + R * s); ctx.lineTo(cx + 5, cy + R * s); ctx.lineTo(cx, cy + R * s - 7); ctx.fill();
  if (!pr.valid) { ctx.fillStyle = K.warn; ctx.font = `26px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText('參數檢核失敗：未排掃描', cx, cy); ctx.textAlign = 'left'; return { X, Yp, s }; }
  // 路徑（已完成段）
  if (view.path !== false) {
    const doneN = pr.list.filter(k => pr.schedule.posTime.get(k).done <= T).length;
    ctx.strokeStyle = K.path; ctx.globalAlpha = .8; ctx.beginPath();
    pr.list.slice(0, doneN + 1).forEach((k, i) => { const q = pr.plan.positions[k]; i ? ctx.lineTo(X(q.x), Yp(q.y)) : ctx.moveTo(X(q.x), Yp(q.y)); }); ctx.stroke(); ctx.globalAlpha = 1;
    const r = pr.resultsAt(T);
    if (pr.review.length && T >= (pr.sequence.stationStart[4] ?? Infinity)) {
      ctx.strokeStyle = K.review; ctx.setLineDash([5, 4]); ctx.beginPath();
      const last = pr.plan.positions[pr.list.at(-1)]; ctx.moveTo(X(last.x), Yp(last.y)); pr.review.forEach(it => ctx.lineTo(X(it.at[0]), Yp(it.at[1]))); ctx.stroke(); ctx.setLineDash([]);
    }
    void r;
  }
  // 目前視野
  const cur = pr.sequence.sample(T).state;
  ctx.strokeStyle = K.fov; ctx.lineWidth = 2; const [fw, fh] = pr.plan.fov;
  ctx.strokeRect(X(cur.sx - fw / 2), Yp(cur.sy + fh / 2), fw * s, fh * s); ctx.lineWidth = 1;
  // A 真值（選擇顯示時）
  if (view.A) {
    ctx.strokeStyle = K.truth; ctx.setLineDash([3, 2]);
    for (const d of pr.scenario.defects) {
      ctx.beginPath();
      if (d.kind === 'line') { ctx.moveTo(X(d.a[0]), Yp(d.a[1])); ctx.lineTo(X(d.b[0]), Yp(d.b[1])); }
      else ctx.arc(X(d.at[0]), Yp(d.at[1]), Math.max(4, (d.kind === 'particle' ? 2 : d.r || 3) * s), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // B 候選（處理完成後才出現）、C 待人工確認
  const res = pr.resultsAt(T);
  if (view.B !== false) for (const c of res.cands) { ctx.strokeStyle = K.b; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(c.at[0]), Yp(c.at[1]), 6, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
  if (view.C !== false) for (const it of res.reviewed) { const x = X(it.at[0]), y = Yp(it.at[1]); ctx.fillStyle = K.c; ctx.strokeStyle = K['c-line']; ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath(); ctx.fill(); ctx.stroke(); }
  if (selected) { ctx.strokeStyle = K.sel; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(X(selected[0]), Yp(selected[1]), 10, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; }
  return { X, Yp, s, toWafer: (px, py) => [(px - cx) / s, (cy - py) / s] };
}

// ---------------------------------------------------------------- 目前位置的取像時序（移動 → 停穩 → 明場 → 切換 → 暗場；曝光一定在停穩之後）
// 上排是平台與曝光（圖例在第一行），下兩排是並行的傳輸與演算；紅線是目前時間
export function drawTiming(ctx, W, H, pr, T) {
  const K = plotColors(); ctx.clearRect(0, 0, W, H); ctx.fillStyle = K.back; ctx.fillRect(0, 0, W, H);
  ctx.font = `21px ${FONT}`; ctx.fillStyle = K.muted; ctx.textAlign = 'left';
  const cur = pr.sequence.sample(T), k = cur.state.pos, t = pr.schedule.posTime?.get(k);
  if (!pr.valid || !t || cur.state.phase !== '掃描取像') { ctx.fillText('掃描時顯示目前位置的取像時序', 12, H / 2 + 6); return; }
  const steps = pr.sequence.seq.steps.filter(s => s.end.pos === k && s.station === 3);
  const t0 = steps[0].start, t1 = Math.max(t.result, steps.at(-1).start + steps.at(-1).dur), span = t1 - t0, X = v => 10 + (v - t0) / span * (W - 20);
  const COL = { move: K.move, settle: K.settle, wait: K.wait, expBF: K.bf, switch: K.switch, expDF: K.df };
  let x = 12; const word = s => { ctx.fillText(s, x, 24); x += ctx.measureText(s).width; };
  ctx.fillStyle = K.fg; word(`P${k + 1}`); x += 14;
  for (const [n, c] of [['移動', K.move], ['停穩', K.settle], ['等待', K.wait], ['明場', K.bf], ['暗場', K.df]]) { ctx.fillStyle = c; ctx.fillRect(x, 9, 14, 14); x += 19; ctx.fillStyle = K.fg; word(n); x += 12; }
  ctx.fillStyle = K.muted; ctx.textAlign = 'right'; ctx.fillText(`${(span * 1000).toFixed(0)} ms`, W - 10, 24);
  for (const s of steps) { ctx.fillStyle = COL[s.end.mode] || K.switch; ctx.fillRect(X(s.start), 36, Math.max(2, X(s.start + s.dur) - X(s.start)), 26); }
  for (const [n, y, a, b, c] of [['傳輸', 72, t.exp[1], t.xfer, K.xfer], ['演算', 102, t.xfer, t.result, K.calc]]) {
    ctx.fillStyle = c; ctx.fillRect(X(a), y, Math.max(2, X(b) - X(a)), 20);
    ctx.fillStyle = K.fg; ctx.fillText(n, X(a) - 8 > 44 ? X(a) - 8 : X(b) + 50, y + 18);      // 文字放在長條左邊（左邊不夠寬才放右邊），不疊在顏色上
  }
  ctx.textAlign = 'left'; ctx.strokeStyle = K.now; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(T), 32); ctx.lineTo(X(T), H - 4); ctx.stroke();
}

// ---------------------------------------------------------------- SIM 檢測影像（顯示用重新產生，0.02 mm／px；同一份相機模擬函式）
const projectCaches = new WeakMap();
function tileImage(pr, k) {
  if (!projectCaches.has(pr)) projectCaches.set(pr, new Map());
  const tileCache = projectCaches.get(pr);
  const key = `${pr.scenarioId}|${k}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const q = pr.plan.positions[k], per = pr.per[k];
  const drops = pr.scenario.defects.filter(d => d.kind === 'drop' && Math.abs(d.at[0] - q.x) <= pr.plan.fov[0] / 2 && Math.abs(d.at[1] - q.y) <= pr.plan.fov[1] / 2).flatMap(d => d.ch);
  const img = renderTile(q.x, q.y, pr.plan.fov, pr.p, { defects: pr.scenario.defects, seed: 1 + k * 3, res: DISPLAY_RES, focusErr: per.focusErr, dof: pr.optics.dof, drop: drops });
  const out = {};
  for (const ch of ['BF', 'DF']) {
    const a = img[ch.toLowerCase()]; if (!a) { out[ch] = null; continue; }
    const c = document.createElement('canvas'); c.width = img.w; c.height = img.h;
    const g = c.getContext('2d'), d = g.createImageData(img.w, img.h);
    for (let i = 0; i < a.length; i++) {
      const v = a[i] * 255;
      d.data[i * 4] = ch === 'BF' ? img.rgb[0][i] * 255 : v * .88;
      d.data[i * 4 + 1] = ch === 'BF' ? img.rgb[1][i] * 255 : v * .94;
      d.data[i * 4 + 2] = ch === 'BF' ? img.rgb[2][i] * 255 : v;
      d.data[i * 4 + 3] = 255;
    }
    g.putImageData(d, 0, 0); out[ch] = c;
  }
  // 不保留像素的 Float32 副本；12 組畫布限制手機記憶體。
  out.geo = { x0: img.x0, y0: img.y0 }; if (tileCache.size >= 12) tileCache.delete(tileCache.keys().next().value);
  tileCache.set(key, out); return out;
}
// 畫布像素 ÷ 顯示寬度：影像上的說明文字乘上它，小窗裡也看得清楚（12 px 以上）；獨立視窗時頁面上的小窗是隱藏的，用 1
const unit = ctx => { const w = ctx.canvas.clientWidth; return w ? Math.max(1, ctx.canvas.width / w) : 1; };
export function drawSimImage(ctx, W, H, pr, T, k, { channel = 'BF', overlay = 'mark', A = false } = {}) {
  ctx.fillStyle = '#05080b'; ctx.fillRect(0, 0, W, H); const u = unit(ctx);
  const msg = (lines, color = '#8b98a8') => { ctx.fillStyle = color; ctx.font = `${Math.round(Math.max(W / 34, 12.5 * u))}px sans-serif`; ctx.textAlign = 'center'; lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * W / 26)); ctx.textAlign = 'left'; };
  if (!pr.valid) return msg(['參數檢核失敗：沒有影像']);
  if (k == null || k < 0) return msg(['尚未開始掃描']);
  if (!pr.list.includes(k)) return msg([`P${k + 1}：展示略過，未取像`, '（精簡模式不得當成已檢測）'], '#ffb020');
  const t = pr.schedule.posTime.get(k);
  if (T < t.exp[1]) return msg([`P${k + 1}：尚未取像`]);
  const tile = tileImage(pr, k), cv = tile[channel], g = tile.geo;
  if (!cv || (channel === 'DF' && T < t.exp[3])) return msg(!cv ? [`P${k + 1}：${channel === 'BF' ? '明場' : '暗場'}缺圖（影格未收到）`, '→ 待複檢'] : [`P${k + 1}：暗場尚未曝光`], !cv ? '#ff7ad9' : '#8b98a8');
  ctx.imageSmoothingEnabled = true; ctx.drawImage(cv, 0, 0, W, H);
  const sx = W / pr.plan.fov[0], sy = H / pr.plan.fov[1], X = x => (x - g.x0) * sx, Yp = y => (g.y0 - y) * sy;
  const per = pr.per[k], judged = T >= t.result;
  if (overlay === 'mark') {
    if (judged && per.status === 'recheck' || judged && per.status === 'missing') { ctx.fillStyle = 'rgba(255,164,43,.85)'; const h = 22 * u; ctx.fillRect(0, H - h, W, h); ctx.fillStyle = '#111'; ctx.font = `${12.5 * u}px sans-serif`; ctx.fillText('待複檢：' + per.reasons.join('；'), 8, H - 6 * u, W - 16); }
    const tags = [];      // 已經寫字的範圍：相鄰候選的文字會疊在一起時只留面積大的，外框全部都畫（放大視窗會看到比較多）
    if (judged) for (const b of per.blobs.filter(b => b.ch === channel).sort((a, b) => b.area - a.area)) {
      const pad = 4; ctx.strokeStyle = '#ff4a3a'; ctx.lineWidth = 2; ctx.strokeRect(X(b.box[0]) - pad, Yp(b.box[3]) - pad, (b.box[2] - b.box[0]) * sx + 2 * pad, (b.box[3] - b.box[1]) * sy + 2 * pad);
      ctx.font = `${12.5 * u}px sans-serif`; const s = `B 候選 ${b.area} px`, w = ctx.measureText(s).width + 6, h = 17 * u, x = Math.max(0, Math.min(X(b.box[0]) - pad, W - w)), y = Math.max(h, Yp(b.box[3]) - pad - 2);
      if (tags.some(t => x < t[0] + t[2] && t[0] < x + w && y < t[1] + h && t[1] < y + h)) continue;
      tags.push([x, y, w]); ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(x, y - h, w, h); ctx.fillStyle = '#ff8a7d'; ctx.fillText(s, x + 3, y - 4 * u);
    }
    if (!judged) { ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 0, 100 * u, 21 * u); ctx.fillStyle = '#c7d3df'; ctx.font = `${12.5 * u}px sans-serif`; ctx.fillText('傳輸／演算中…', 6 * u, 15 * u); }
    if (A) { ctx.strokeStyle = '#ff4dff'; ctx.setLineDash([4, 3]); for (const d of pr.scenario.defects) { ctx.beginPath(); if (d.kind === 'line') { ctx.moveTo(X(d.a[0]), Yp(d.a[1])); ctx.lineTo(X(d.b[0]), Yp(d.b[1])); } else if (d.at) ctx.arc(X(d.at[0]), Yp(d.at[1]), Math.max(8, (d.r || .2) * sx), 0, Math.PI * 2); ctx.stroke(); } ctx.setLineDash([]); }
  }
  ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(W - 206 * u, 0, 206 * u, 21 * u); ctx.fillStyle = '#ffd34d'; ctx.font = `${12 * u}px sans-serif`;
  ctx.fillText(`SIM 示意影像（缺陷寬度示意放大）`, W - 200 * u, 15 * u);
}

// ---------------------------------------------------------------- 本機參考照片（客戶提供；未經演算法處理）
export function drawPhoto(ctx, W, H, photo, { overlay = 'mark', manual = [] } = {}) {
  ctx.fillStyle = '#05080b'; ctx.fillRect(0, 0, W, H); const u = unit(ctx);
  if (!photo) { ctx.fillStyle = '#8b98a8'; ctx.font = `${Math.round(Math.max(W / 34, 12.5 * u))}px sans-serif`; ctx.textAlign = 'center'; ['用右側「本機參考照片」載入圖片', '（只在本機瀏覽器顯示，不上傳）'].forEach((s, i) => ctx.fillText(s, W / 2, H / 2 + (i - .5) * 20 * u)); ctx.textAlign = 'left'; return null; }
  const k = Math.min(W / photo.img.width, H / photo.img.height), w = photo.img.width * k, h = photo.img.height * k, ox = (W - w) / 2, oy = (H - h) / 2;
  ctx.drawImage(photo.img, ox, oy, w, h);
  const note = PHOTO_NOTES.find(n => n.file === photo.name && n.size[0] === photo.img.width);
  if (overlay === 'mark') {
    const marks = [...(note?.marks || []).map(m => ({ ...m, kind: '客戶' })), ...manual.map(m => ({ ...m, kind: '本機' }))];
    ctx.font = `${12.5 * u}px sans-serif`;
    for (const m of marks) {
      const x = ox + m.at[0] * k, y = oy + m.at[1] * k;
      ctx.strokeStyle = '#ffe14d'; ctx.lineWidth = 2; ctx.strokeRect(x - 18, y - 18, 36, 36);
      ctx.fillStyle = 'rgba(0,0,0,.6)'; const txt = `${m.kind === '客戶' ? 'C 人工標記（客戶紅色箭頭）' : 'C 人工註記'}：${m.text || '待確認'}`; const w = ctx.measureText(txt).width + 10, tx = x + 20 + w > W ? Math.max(0, x - 20 - w) : x + 20; ctx.fillRect(tx, y - 18 * u, w, 18 * u);
      ctx.fillStyle = '#ffe14d'; ctx.fillText(txt, tx + 5, y - 5 * u);
    }
  }
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, 0, W, 40 * u); ctx.fillStyle = '#c7d3df'; ctx.font = `${12 * u}px sans-serif`;
  ctx.fillText(`客戶參考照片 ${photo.name}（${photo.img.width}×${photo.img.height}）`, 8, 15 * u, W - 16);
  ctx.fillText('未經演算法處理；黃框是人工／示意標記；點畫面可加註記', 8, 32 * u, W - 16);
  return { ox, oy, k };
}
