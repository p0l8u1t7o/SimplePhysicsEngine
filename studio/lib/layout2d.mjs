// 2D 規劃圖（2026-12-20 拍板）：規劃角色在提案時「選附」兩種圖，先讓使用者用 2D 看懂配置，再做 3D。
//   1. 配置資料 .studio/plan/layout2d.json：設備的位置、尺寸、旋轉、作業區與圍籬、物流方向。由 app 檢查格式、
//      提醒重疊與出界，畫成統一樣式的俯視圖 .studio/plan/layout2d.svg。提案確認後，第一段的開發角色照它的座標做，審查角色核對。
//   2. 自由示意圖 .studio/plan/sketches/*.svg：剖面、工序示意等，代理自己畫；app 只檢查大小與危險內容，介面用 <img> 顯示。
// 座標和 3D 場景同一套（mm）：X 往右、Z 往下（俯視，從 +Y 往下看；three.js 的 +Z 朝向觀看者），rot 是繞 Y 軸的角度（度，和 rotation.y 同號）。
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LAYOUT_FILE = 'layout2d.json', LAYOUT_SVG = 'layout2d.svg', SKETCH_DIR = 'sketches';
export const KINDS = { robot: '手臂', equipment: '設備', fixture: '治具與工作台', conveyor: '輸送', cabinet: '電控櫃', rack: '料架與工具架', crane: '吊具', person: '人員', area: '作業區（不算重疊）' };
export const ZONE_KINDS = { fence: '安全圍籬', work: '作業區', keepout: '禁入區', maintenance: '維修空間' };
const STYLE = {
  robot: ['#e3f1e8', '#217346'], equipment: ['#e6edf6', '#3d5f8f'], fixture: ['#f3ece0', '#8a6a35'], conveyor: ['#ececec', '#555555'],
  cabinet: ['#f0e6f2', '#7a4b85'], rack: ['#eef3e2', '#5f7a2e'], crane: ['#fdf0dc', '#b06d00'], person: ['#fde7e7', '#b33a3a'], area: ['none', '#6b8f71'],
};
const ZSTYLE = { fence: ['none', '#c0392b', '10 6'], work: ['#217346', '#217346', '6 4'], keepout: ['#e67e22', '#e67e22', '4 3'], maintenance: ['none', '#7f8c8d', '3 3'] };
const MAX_SKETCH = 1024 * 1024, MAX_SKETCHES = 6;
// 轉圖工具（規劃角色不能開瀏覽器，用它把圖轉成 PNG 自己看）：絕對路徑，工作區模式的專案不在本庫裡也能用
export const PREVIEW_TOOL = fileURLToPath(new URL('../tools/svg-png.mjs', import.meta.url)).replace(/\\/g, '/');

const num = v => typeof v === 'number' && Number.isFinite(v);
const pair = v => Array.isArray(v) && v.length === 2 && v.every(num);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const f1 = v => String(Math.round(v * 10) / 10 + 0);       // +0：-0 寫成 0（同一份資料逐字相同）

export const readLayout = J => { try { return JSON.parse(readFileSync(join(J.plan, LAYOUT_FILE), 'utf8')); } catch (e) { return existsSync(join(J.plan, LAYOUT_FILE)) ? { __error: e.message } : null; } };

// 一個設備的外框多邊形（世界座標 x、z）；圓用 16 邊形近似
export function outline(it) {
  const [cx, cz] = it.at, th = (it.rot || 0) * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
  if (it.shape === 'circle') { const r = it.r; return Array.from({ length: 16 }, (_, i) => { const a = i / 16 * 2 * Math.PI; return [cx + r * Math.cos(a), cz + r * Math.sin(a)]; }); }
  const [w, d] = it.size, pts = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  return pts.map(([dx, dz]) => [cx + dx * c + dz * s, cz - dx * s + dz * c]);
}
// 兩個凸多邊形的穿透深度（分離軸）；0 表示沒有重疊
function penetration(a, b) {
  let depth = Infinity;
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length], nx = z1 - z2, nz = x2 - x1, len = Math.hypot(nx, nz) || 1;
    const proj = p => p.map(([x, z]) => (x * nx + z * nz) / len), pa = proj(a), pb = proj(b);
    const o = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    if (o <= 0) return 0;
    depth = Math.min(depth, o);
  }
  return depth;
}
const bbox = pts => pts.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);

// 檢查：errors 要退回給規劃角色修正；warnings 只提醒（寫在提案頁與記錄）
export function checkLayout(d) {
  const errors = [], warnings = [];
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, errors: ['layout2d.json 要是一個物件（{ "items": [...] }）'], warnings };
  if (d.__error) return { ok: false, errors: [`layout2d.json 不是合法 JSON：${d.__error}`], warnings };
  if (d.format !== undefined && d.format !== 1) errors.push('format 目前只能是 1');
  const items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) errors.push('items 要是非空陣列（每個設備一筆）');
  const ids = new Set();
  items.forEach((it, i) => {
    const tag = `items[${i}]${it?.id ? `（${it.id}）` : ''}`;
    if (!it || typeof it !== 'object') { errors.push(`${tag} 要是物件`); return; }
    if (typeof it.id !== 'string' || !it.id.trim()) errors.push(`${tag} 缺 id（短代號，例如 R1、S1）`);
    else if (ids.has(it.id)) errors.push(`${tag} 的 id 重複`); else ids.add(it.id);
    if (typeof it.name !== 'string' || !it.name.trim()) errors.push(`${tag} 缺 name`);
    if (!pair(it.at)) errors.push(`${tag} 的 at 要是 [x, z]（mm）`);
    if (it.kind !== undefined && !KINDS[it.kind]) errors.push(`${tag} 的 kind 只能是 ${Object.keys(KINDS).join('、')}`);
    if (it.shape !== undefined && !['rect', 'circle'].includes(it.shape)) errors.push(`${tag} 的 shape 只能是 rect 或 circle`);
    if (it.shape === 'circle') { if (!num(it.r) || it.r <= 0) errors.push(`${tag} 是圓，r（半徑 mm）要是正數`); }
    else if (!pair(it.size) || it.size.some(v => v <= 0)) errors.push(`${tag} 的 size 要是 [寬 X, 深 Z]（mm，正數）`);
    if (it.rot !== undefined && !num(it.rot)) errors.push(`${tag} 的 rot 要是數字（度）`);
    if (it.reach !== undefined && (!num(it.reach) || it.reach <= 0)) errors.push(`${tag} 的 reach 要是正數（手臂臂展 mm）`);
    if (it.h !== undefined && (!num(it.h) || it.h < 0)) errors.push(`${tag} 的 h 要是數字（高度 mm）`);
  });
  items.forEach((it, i) => { if (it?.on !== undefined && !ids.has(it.on)) errors.push(`items[${i}]（${it.id}）的 on 指到不存在的 ${it.on}`); });
  (Array.isArray(d.zones) ? d.zones : d.zones === undefined ? [] : (errors.push('zones 要是陣列'), [])).forEach((z, i) => {
    if (!z || !Array.isArray(z.points) || z.points.length < 3 || !z.points.every(pair)) errors.push(`zones[${i}] 的 points 要是至少 3 個 [x, z]`);
    if (z && z.kind !== undefined && !ZONE_KINDS[z.kind]) errors.push(`zones[${i}] 的 kind 只能是 ${Object.keys(ZONE_KINDS).join('、')}`);
  });
  (Array.isArray(d.flows) ? d.flows : d.flows === undefined ? [] : (errors.push('flows 要是陣列'), [])).forEach((f, i) => {
    const pts = f?.points;
    if (pts !== undefined) { if (!Array.isArray(pts) || pts.length < 2 || !pts.every(pair)) errors.push(`flows[${i}] 的 points 要是至少 2 個 [x, z]`); }
    else for (const k of ['from', 'to']) if (!ids.has(f?.[k])) errors.push(`flows[${i}] 的 ${k} 要是 items 裡的 id（或改給 points）`);
  });
  if (d.floor !== undefined && !(d.floor && pair(d.floor.x) && pair(d.floor.z) && d.floor.x[0] < d.floor.x[1] && d.floor.z[0] < d.floor.z[1])) errors.push('floor 要是 { "x": [最小, 最大], "z": [最小, 最大] }');
  if (errors.length) return { ok: false, errors, warnings };

  // 重疊：同一層的設備不該互相穿入。疊放（旋轉台上的治具、滑台上的旋轉台）用 on 指到底下那個；作業區、人員不算
  const solid = items.filter(it => (it.kind || 'equipment') !== 'area' && it.kind !== 'person');
  const parentOf = new Map(items.map(it => [it.id, it.on])), chain = id => { const out = []; for (let p = parentOf.get(id), n = 0; p && n < 20; p = parentOf.get(p), n++) out.push(p); return out; };
  const polys = new Map(solid.map(it => [it.id, outline(it)]));
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j];
    if (chain(a.id).includes(b.id) || chain(b.id).includes(a.id)) continue;
    const p = penetration(polys.get(a.id), polys.get(b.id));
    if (p > 1) warnings.push(`${a.id}（${a.name}）和 ${b.id}（${b.name}）重疊約 ${Math.round(p)} mm；疊放的設備用 "on": "<底下的 id>" 標出`);
  }
  if (d.floor) for (const it of items) {
    const [x0, z0, x1, z1] = bbox(outline(it));
    if (x0 < d.floor.x[0] - 1 || x1 > d.floor.x[1] + 1 || z0 < d.floor.z[0] - 1 || z1 > d.floor.z[1] + 1) warnings.push(`${it.id}（${it.name}）超出 floor 的範圍`);
  }
  return { ok: true, errors, warnings };
}

// 俯視圖 SVG：格線（500 mm）、設備（依種類上色，id 標在中間）、手臂臂展、區域、物流箭頭、整體尺寸、比例尺、右側的設備清單。
//   只用 checkLayout 通過的資料；同一份資料輸出逐字相同
export function renderLayoutSvg(d, { title } = {}) {
  const items = d.items, zones = d.zones || [], flows = d.flows || [];
  const all = [...items.flatMap(outline), ...zones.flatMap(z => z.points), ...flows.flatMap(f => f.points || []),
    ...items.filter(it => it.reach).flatMap(it => [[it.at[0] - it.reach, it.at[1] - it.reach], [it.at[0] + it.reach, it.at[1] + it.reach]])];
  if (d.floor) all.push([d.floor.x[0], d.floor.z[0]], [d.floor.x[1], d.floor.z[1]]);
  const [x0, z0, x1, z1] = bbox(all), span = Math.max(x1 - x0, z1 - z0, 500);
  const S = 900 / span;                                  // 圖面約 900 px 寬
  const M = 70, W = Math.round((x1 - x0) * S) + 2 * M, H = Math.round((z1 - z0) * S) + 2 * M + 40, LW = 330;
  const X = x => f1(M + (x - x0) * S), Z = z => f1(M + 40 + (z - z0) * S);
  const pts = p => p.map(([x, z]) => `${X(x)},${Z(z)}`).join(' ');
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W + LW} ${Math.max(H, 120 + items.length * 22)}" font-family="'Microsoft JhengHei','Noto Sans TC',sans-serif" font-size="13">`,
    `<title>${esc(title || d.title || '配置圖')}</title>`,
    '<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#c0392b"/></marker>',
    '<pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="#e67e22" stroke-width="2" opacity="0.5"/></pattern></defs>',
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<text x="${M}" y="28" font-size="18" font-weight="bold">${esc(title || d.title || '配置圖（俯視）')}</text>`,
    `<text x="${M}" y="48" fill="#666">單位 mm；格線 500 mm；X 往右、Z 往下（俯視）${d.note ? '；' + esc(d.note) : ''}</text>`];
  // 格線
  const g0x = Math.ceil(x0 / 500) * 500, g0z = Math.ceil(z0 / 500) * 500;
  for (let x = g0x; x <= x1; x += 500) out.push(`<line x1="${X(x)}" y1="${Z(z0)}" x2="${X(x)}" y2="${Z(z1)}" stroke="${x === 0 ? '#bbbbbb' : '#eeeeee'}"/>`);
  for (let z = g0z; z <= z1; z += 500) out.push(`<line x1="${X(x0)}" y1="${Z(z)}" x2="${X(x1)}" y2="${Z(z)}" stroke="${z === 0 ? '#bbbbbb' : '#eeeeee'}"/>`);
  // 標籤最後一起畫在最上層，互相避讓（疊在同一中心的設備、物流標籤壓到小設備的編號；2026-12-20 實測）
  const itemLabels = [], zoneLabels = [], flowLabels = [];
  // 區域（圍籬在最上層畫邊線，填色的區域在設備底下）
  for (const zn of zones) {
    const [fill, stroke, dash] = ZSTYLE[zn.kind || 'work'];
    out.push(`<polygon points="${pts(zn.points)}" fill="${zn.kind === 'keepout' ? 'url(#hatch)' : fill}" fill-opacity="${fill === 'none' ? 0 : 0.08}" stroke="${stroke}" stroke-width="${zn.kind === 'fence' ? 2.5 : 1.5}" stroke-dasharray="${dash}"/>`);
    if (zn.label || zn.name) { const [bx0, bz0] = bbox(zn.points); zoneLabels.push({ x: +X(bx0) + 4, y: +Z(bz0) - 5, text: zn.label || zn.name, size: 12, fill: stroke }); }
  }
  // 手臂臂展
  for (const it of items) if (it.reach) out.push(`<circle cx="${X(it.at[0])}" cy="${Z(it.at[1])}" r="${f1(it.reach * S)}" fill="none" stroke="#217346" stroke-width="1" stroke-dasharray="5 4" opacity="0.7"/>`);
  // 設備：底下的先畫（on 的鏈越長越晚畫）
  const depth = it => { let n = 0; for (let p = it.on; p && n < 20; p = items.find(x => x.id === p)?.on) n++; return n; };
  for (const it of [...items].sort((a, b) => depth(a) - depth(b))) {
    const [fill, stroke] = STYLE[it.kind || 'equipment'], dash = it.kind === 'area' ? ' stroke-dasharray="6 4"' : '';
    const shape = it.shape === 'circle' ? `<circle cx="${X(it.at[0])}" cy="${Z(it.at[1])}" r="${f1(it.r * S)}"` : `<polygon points="${pts(outline(it))}"`;
    out.push(`${shape} fill="${fill}" fill-opacity="${fill === 'none' ? 0 : 0.9}" stroke="${stroke}" stroke-width="1.5"${dash}/>`);
    const [bx0, bz0, bx1, bz1] = bbox(outline(it)), small = Math.min(bx1 - bx0, bz1 - bz0) * S < 26;
    itemLabels.push({ x: +X(it.at[0]), y: +Z(it.at[1]) + (small ? -(bz1 - bz0) * S / 2 - 4 : 4), text: it.id, size: 13, fill: stroke, bold: true, anchor: 'middle', depth: depth(it) });
  }
  // 物流
  for (const fl of flows) {
    const line = fl.points || [items.find(x => x.id === fl.from).at, items.find(x => x.id === fl.to).at];
    out.push(`<polyline points="${pts(line)}" fill="none" stroke="#c0392b" stroke-width="2" marker-end="url(#arr)"/>`);
    if (fl.label) { const m = line[Math.floor((line.length - 1) / 2)], n = line[Math.floor((line.length - 1) / 2) + 1]; flowLabels.push({ x: (+X(m[0]) + +X(n[0])) / 2, y: (+Z(m[1]) + +Z(n[1])) / 2 - 6, text: fl.label, size: 12, fill: '#c0392b', anchor: 'middle' }); }
  }
  // 上層的設備（疊在最上面的）先佔中心，其他依序往下或往上讓開；白色描邊讓字壓在線上也看得清楚
  out.push(...placeLabels([...itemLabels.sort((a, b) => b.depth - a.depth), ...flowLabels, ...zoneLabels]));
  // 整體尺寸（設備與區域的外框，不含臂展、作業區與人員）與比例尺：站在圍籬外的操作員不是設備佔地，算進去會看成超過限寬
  const sized = [...items.filter(it => it.kind !== 'area' && it.kind !== 'person').flatMap(outline), ...zones.flatMap(z => z.points)];
  const [ex0, ez0, ex1, ez1] = bbox(sized.length ? sized : items.flatMap(outline));
  const yb = f1(+Z(z1) + 28), xr = f1(+X(x1) + 28);
  out.push(`<line x1="${X(ex0)}" y1="${yb}" x2="${X(ex1)}" y2="${yb}" stroke="#333" marker-start="url(#arr)" marker-end="url(#arr)"/>`,
    `<text x="${f1((+X(ex0) + +X(ex1)) / 2)}" y="${f1(+yb + 16)}" text-anchor="middle">${Math.round(ex1 - ex0)}</text>`,
    `<line x1="${xr}" y1="${Z(ez0)}" x2="${xr}" y2="${Z(ez1)}" stroke="#333" marker-start="url(#arr)" marker-end="url(#arr)"/>`,
    `<text x="${f1(+xr + 6)}" y="${f1((+Z(ez0) + +Z(ez1)) / 2)}">${Math.round(ez1 - ez0)}</text>`,
    `<line x1="${M}" y1="${f1(H - 14)}" x2="${f1(M + 1000 * S)}" y2="${f1(H - 14)}" stroke="#333" stroke-width="3"/><text x="${f1(M + 1000 * S + 6)}" y="${f1(H - 10)}">1 m</text>`);
  // 右側清單
  const lx = W + 10;
  out.push(`<text x="${lx}" y="${M + 10}" font-weight="bold">設備清單</text>`);
  items.forEach((it, i) => {
    const y = M + 34 + i * 22, [fill, stroke] = STYLE[it.kind || 'equipment'];
    const size = it.shape === 'circle' ? `Ø${Math.round(it.r * 2)}` : `${Math.round(it.size[0])}×${Math.round(it.size[1])}`;
    out.push(`<rect x="${lx}" y="${y - 11}" width="14" height="14" fill="${fill === 'none' ? '#ffffff' : fill}" stroke="${stroke}"/>`,
      `<text x="${lx + 20}" y="${y}"><tspan font-weight="bold" fill="${stroke}">${esc(it.id)}</tspan> ${esc(it.name.length > 16 ? it.name.slice(0, 16) + '…' : it.name)} <tspan fill="#888" font-size="11">${size}</tspan></text>`);
  });
  out.push('</svg>');
  return out.join('\n') + '\n';
}

// 標籤避讓：估字寬（中日韓字 1 個字高、其他 0.6），和已放好的標籤重疊就上下移動，最多移 4 格，都撞到就放原位
const textWidth = (t, size) => [...String(t)].reduce((w, c) => w + (c.codePointAt(0) > 0x2e80 ? 1 : 0.6), 0) * size;
function placeLabels(list) {
  const boxes = [], out = [];
  for (const l of list) {
    const w = textWidth(l.text, l.size), x0 = l.anchor === 'middle' ? l.x - w / 2 : l.x, box = off => [x0 - 1, l.y + off - l.size, x0 + w + 1, l.y + off + 3];
    const off = [0, 15, -15, 30, -30, 45, -45, 60, -60].find(o => { const b = box(o); return !boxes.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]); }) ?? 0;
    boxes.push(box(off));
    out.push(`<text x="${f1(l.x)}" y="${f1(l.y + off)}"${l.anchor ? ` text-anchor="${l.anchor}"` : ''} font-size="${l.size}"${l.bold ? ' font-weight="bold"' : ''} fill="${l.fill}" stroke="#ffffff" stroke-width="3" paint-order="stroke">${esc(l.text)}</text>`);
  }
  return out;
}

// 自由示意圖：列出可以顯示的檔與被略過的原因。代理寫的 SVG 不能有腳本、事件屬性、外部連結與 foreignObject
//   （介面用 <img> 顯示本來就不會執行腳本；直接開檔時伺服器也加 CSP，這裡多擋一層）
export function listSketches(J) {
  const dir = join(J.plan, SKETCH_DIR), ok = [], skipped = [];
  if (!existsSync(dir)) return { ok, skipped };
  for (const f of readdirSync(dir).filter(f => f.toLowerCase().endsWith('.svg')).sort()) {
    const file = join(dir, f), size = statSync(file).size;
    if (ok.length >= MAX_SKETCHES) { skipped.push({ file: f, why: `超過 ${MAX_SKETCHES} 張` }); continue; }
    if (size > MAX_SKETCH) { skipped.push({ file: f, why: '超過 1 MB' }); continue; }
    const s = readFileSync(file, 'utf8');
    const why = !/<svg[\s>]/i.test(s) ? '不是 SVG' : /<script[\s>]/i.test(s) ? '含 <script>' : /\son[a-z]+\s*=/i.test(s) ? '含事件屬性（on…=）'
      : /<foreignObject/i.test(s) ? '含 foreignObject' : /(href|src)\s*=\s*["']\s*(https?:|javascript:|file:|\/\/)/i.test(s) ? '含外部連結' : null;
    if (why) skipped.push({ file: f, why }); else ok.push({ file: `${SKETCH_DIR}/${f}`, title: (/<title>([^<]{1,80})<\/title>/i.exec(s)?.[1] || f.replace(/\.svg$/i, '')).trim() });
  }
  return { ok, skipped };
}

// 提案確認前（lib/loop.mjs）：有 layout2d.json 就檢查並畫圖；回傳 null 表示這個專案沒有附配置資料
export function buildLayout(J, { title } = {}) {
  const d = readLayout(J);
  if (!d) return null;
  const r = checkLayout(d);
  if (r.ok) writeFileSync(join(J.plan, LAYOUT_SVG), renderLayoutSvg(d, { title }));
  return { ...r, items: r.ok ? d.items.length : 0 };
}

export const LAYOUT_PROMPT = `**2D 規劃圖（選附，建議附）**：讓使用者先用 2D 看懂配置，再確認提案。有附的話，提案確認後第一段的 3D 場景會照它的座標做，審查也會核對。

- 配置資料 \`.studio/plan/layout2d.json\`：app 會畫成統一樣式的俯視圖 \`layout2d.svg\`（放在提案頁），並檢查格式、提醒重疊與出界。座標和 3D 場景同一套（mm）：X 往右、Z 往下（從上往下看），\`rot\` 是繞垂直軸的角度（度，和 three.js 的 rotation.y 同號）。

\`\`\`json
{ "format": 1, "title": "配置圖（俯視）",
  "floor": { "x": [-1500, 3000], "z": [-1500, 1500] },
  "items": [
    { "id": "R1", "name": "六軸手臂", "kind": "robot", "shape": "circle", "at": [0, 0], "r": 250, "reach": 1300, "partRef": "P-00027" },
    { "id": "T1", "name": "旋轉台", "kind": "fixture", "shape": "circle", "at": [750, 0], "r": 250, "on": "SL1" },
    { "id": "SL1", "name": "重載滑台", "kind": "conveyor", "at": [1500, 0], "size": [2400, 700] },
    { "id": "OP", "name": "上下料作業區", "kind": "area", "at": [1950, 0], "size": [1500, 1500] }
  ],
  "zones": [{ "kind": "fence", "label": "安全圍籬 H1800", "points": [[-800, -1200], [1350, -1200], [1350, 1200], [-800, 1200]] }],
  "flows": [{ "from": "OP", "to": "T1", "label": "工件進出" }] }
\`\`\`

  - \`kind\`：${Object.entries(KINDS).map(([k, v]) => `\`${k}\`（${v}）`).join('、')}；\`shape\`：\`rect\`（\`size: [寬 X, 深 Z]\`）或 \`circle\`（\`r\`）。疊放的設備（滑台上的旋轉台、台上的治具）用 \`"on": "<底下的 id>"\`，不算重疊。
  - \`zones\` 的 \`kind\`：${Object.entries(ZONE_KINDS).map(([k, v]) => `\`${k}\`（${v}）`).join('、')}；\`flows\` 用 \`from\`／\`to\`（id）或 \`points\`。
  - id 和提案、BOM、3D 的設備對得起來；有元件編號的寫 \`partRef\`。
- **畫完自己看**：\`node "${PREVIEW_TOOL}" --layout .studio/plan/layout2d.json .studio/plan/sketches\` 用 app 同一套檢查印出錯誤與提醒，並把俯視圖和示意圖轉成 PNG 到 \`.studio/plan/preview/\`；用讀檔工具打開看，文字擠在一起、壓到線或超出圖框就調整再轉一次。
- 自由示意圖 \`.studio/plan/sketches/*.svg\`（最多 ${MAX_SKETCHES} 張、每張 1 MB 內）：剖面、工序順序、治具示意等配置圖畫不出來的東西；用 \`<title>\` 寫圖名，標註尺寸與「示意」。不能有 \`<script>\`、事件屬性、外部連結或 \`foreignObject\`（會被略過）。
`;
export const LAYOUT_BUILD = '- 有 `.studio/plan/layout2d.json`（2D 配置圖，使用者看過的版本）時，場景的設備位置、尺寸與方向照它的座標做（mm，X、Z 同一套，`rot` 就是 rotation.y 的度數）；要偏離的話（例如干涉、可達不夠）在結束訊息說明改了哪個設備、改多少、為什麼';
export const LAYOUT_REVIEW = '- 有 `.studio/plan/layout2d.svg`（提案時給使用者看的 2D 配置圖，資料在 `layout2d.json`）時，對照俯視截圖核對設備的相對位置、方向與整體佔地：漏做的設備、位置或方向明顯不同又沒說明原因的列必修。\n';
