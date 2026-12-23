// PDF 頁面圖片與影片影格：給看不了影片、沒有 PDF 轉圖工具（pdftoppm）的代理 CLI 用。純 Node；影片要 ffmpeg。
//   docs/<原檔名>.extract/   text.md（每頁有沒有文字、對應的圖）＋ pageNN.png／.jpg；影片是 frameNN.jpg
//   PDF 只取出頁面裡內嵌的圖（掃描件、簡報轉存的 PDF 整頁就是一張圖），不排版、不抽文字：有文字的頁面代理直接讀原檔。
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { encodePng } from '../../core/tools/png.mjs';
import { findFfmpeg } from './util.mjs';

export const PDF = /\.pdf$/i;
export const VIDEO = /\.(mp4|mov|avi|mkv|m4v|webm)$/i;
// 上傳檔不可信：張數、像素、解壓後大小都設上限（網頁介面在伺服器行程裡同步解析）
const MIN_PX = 200, MAX_PX = 40e6, MAX_TOTAL_PX = 300e6, MAX_IMAGES = 60, MAX_PAGES = 1000, MAX_STREAM = 64e6, MAX_MS = 60e3, MAX_FRAMES = 30;
const pad2 = n => String(n).padStart(2, '0');

// ---- PDF 物件 ----
// 字典是無原型物件；參照是 { ref }、名稱是帶「/」的字串、文字是 { text }
function parser(s, i = 0) {
  const ws = () => { for (;;) { while (i < s.length && /[\0\t\n\f\r ]/.test(s[i])) i++; if (s[i] === '%') { while (i < s.length && !/[\r\n]/.test(s[i])) i++; } else return; } };
  function value(depth = 0) {
    if (depth > 60) throw new Error('PDF 結構太深');
    ws(); const c = s[i];
    if (c === undefined) return undefined;
    if (c === '<' && s[i + 1] === '<') {
      i += 2; const o = Object.create(null);
      for (;;) { ws(); if (i >= s.length) return o; if (s[i] === '>') { i += 2; return o; } const k = value(depth + 1); if (typeof k !== 'string' || k[0] !== '/') return o; o[k.slice(1)] = value(depth + 1); }
    }
    if (c === '[') { i++; const a = []; for (;;) { ws(); if (i >= s.length) return a; if (s[i] === ']') { i++; return a; } const v = value(depth + 1); if (v === undefined) return a; a.push(v); } }
    if (c === '(') { let d = 0; const st = i; for (; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '(') d++; else if (s[i] === ')' && !--d) { i++; break; } } return { text: s.slice(st + 1, i - 1) }; }
    if (c === '<') { const e = s.indexOf('>', i), h = s.slice(i + 1, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 1; return { text: Buffer.from(h.replace(/\s/g, ''), 'hex').toString('latin1') }; }
    if (c === '/') { const m = /^\/[^\0\t\n\f\r ()<>[\]{}/%]*/.exec(s.slice(i, i + 200)); i += m[0].length; return m[0]; }
    const r = /^(\d+)\s+(\d+)\s+R(?![A-Za-z])/.exec(s.slice(i, i + 40)); if (r) { i += r[0].length; return { ref: +r[1] }; }
    const w = /^[^\0\t\n\f\r ()<>[\]{}/%]+/.exec(s.slice(i, i + 80)); if (!w) { i++; return undefined; }
    i += w[0].length; return /^[-+.\d]/.test(w[0]) ? +w[0] : w[0] === 'true' ? true : w[0] === 'false' ? false : w[0] === 'null' ? null : { word: w[0] };
  }
  return { value, pos: () => i };
}

export function readPdf(buf) {
  const s = buf.toString('latin1');
  if (!/%PDF-/.test(s.slice(0, 1024))) throw new Error('不是 PDF');
  if (/\/Encrypt\s{0,8}(?:\d{1,10}\s{1,8}\d{1,5}\s{1,8}R|<<)/.test(s)) throw new Error('有密碼保護');
  const objs = new Map(), re = /(?<!\d)(\d{1,10})\s{1,8}(\d{1,5})\s{1,8}obj\b/g; let m;
  const get = v => { for (let n = 0; v?.ref !== undefined && n < 20; n++) v = objs.get(v.ref)?.v; return v; };
  while ((m = re.exec(s))) {                                      // 依檔案順序：同編號後面的（增量更新）蓋掉前面的
    const p = parser(s, re.lastIndex), v = p.value(); let q = p.pos(); const o = { v, pos: m.index };
    const st = /^\s*stream(\r\n|\n|\r)/.exec(s.slice(q, q + 40));
    if (st) { q += st[0].length; let len = v?.Length; if (typeof len !== 'number') len = get(len); if (typeof len !== 'number' || !/^\s*endstream/.test(s.slice(q + len, q + len + 20))) { const e = s.indexOf('endstream', q); len = (e < 0 ? s.length : e) - q; } o.at = q; o.len = len; q += len; }
    objs.set(+m[1], o); re.lastIndex = Math.max(q, re.lastIndex);
  }
  const list = v => v == null ? [] : Array.isArray(v) ? v : [v];
  const inflate = (d, max = MAX_STREAM) => inflateSync(d, { maxOutputLength: max, finishFlush: 2 });      // finishFlush：檔尾少幾個位元組也盡量解
  const raw = o => buf.subarray(o.at, o.at + o.len);
  const filters = d => list(get(d.Filter)).map(get);
  const data = (o, max) => { let d = raw(o); for (const f of filters(o.v)) { if (f === '/FlateDecode' || f === '/Fl') d = inflate(d, max); else return null; } return d; };
  // 壓縮物件流（PDF 1.5 以後）：和一般物件一樣，檔案後面的（增量更新）蓋掉前面的
  for (const o of [...objs.values()].filter(o => o.v?.Type === '/ObjStm' && o.at).sort((a, b) => a.pos - b.pos)) {
    let d = null; try { d = data(o); } catch { /* 壞掉的物件流：其他物件照樣讀 */ } if (!d) continue; const t = d.toString('latin1'), h = parser(t), n = get(o.v.N), first = get(o.v.First), heads = [];
    for (let k = 0; k < n; k++) { const id = h.value(), off = h.value(); if (typeof id !== 'number' || typeof off !== 'number') break; heads.push([id, off]); }
    for (const [id, off] of heads) if (!(objs.get(id)?.pos > o.pos)) objs.set(id, { v: parser(t, first + off).value(), pos: o.pos });
  }
  return { objs, get, list, data, raw, filters, inflate };
}

// 頁面樹依順序走；資源可以由上層繼承
function pages(pdf) {
  const { objs, get, list } = pdf, out = [], seen = new Set();
  const root = [...objs.values()].map(o => o.v).filter(v => v?.Type === '/Catalog').pop();
  const walk = (ref, res) => {
    if (ref?.ref !== undefined) { if (seen.has(ref.ref)) return; seen.add(ref.ref); }
    const v = get(ref); if (!v) return; const r = get(v.Resources) || res;
    if (v.Kids) for (const k of list(get(v.Kids))) walk(k, r); else out.push({ v, res: r });
  };
  if (root) walk(root.Pages);
  if (!out.length) for (const o of objs.values()) if (o.v?.Type === '/Page') out.push({ v: o.v, res: get(o.v.Resources) });
  return out;
}
const inherited = (pdf, v, key) => { for (let n = 0; v && n < 50; n++) { const x = pdf.get(v[key]); if (x != null) return x; v = pdf.get(v.Parent); } return null; };
// 頁面用到的東西：有沒有文字、內嵌圖（含包在表單物件 Form XObject 裡的）
function contents(pdf, page) {
  const { get, objs } = pdf, seen = new Set(), found = []; let text = false;
  const stream = ref => { const o = ref?.ref !== undefined ? objs.get(ref.ref) : null; return o?.at ? o : null; };
  // 解不開的內容流當成有文字：寧可請代理讀原檔，也不要說這頁是空的。同一段內容只解一次
  const drawsText = o => { if (o.text === undefined) { try { const d = pdf.data(o); o.text = !d || /\bT[jJ]\b/.test(d.toString('latin1')); } catch { o.text = true; } } return o.text; };
  const walk = (streams, res, depth) => {
    if (streams.some(o => o && drawsText(o))) text = true;
    for (const x of Object.values(get(res?.XObject) || {})) {
      const o = stream(x); if (!o || seen.has(o)) continue; seen.add(o);
      if (get(o.v.Subtype) === '/Form') { if (depth < 4) walk([o], get(o.v.Resources) || res, depth + 1); continue; }
      const w = get(o.v.Width), h = get(o.v.Height);
      if (get(o.v.Subtype) === '/Image' && w >= MIN_PX && h >= MIN_PX && w * h <= MAX_PX) found.push({ o, w, h });      // 小圖是商標、圖示
    }
  };
  const c = page.v.Contents, arr = get(c);
  walk((Array.isArray(arr) ? arr : [c]).map(stream), page.res, 0);
  return { text, found: found.sort((p, q) => q.w * q.h - p.w * p.h) };
}

// 去掉 PNG／TIFF 逐列濾波，回傳原始位元組
function unpredict(d, parms, w, comps, bits) {
  const pred = parms?.Predictor || 1; if (pred < 2) return d;
  const bpp = Math.max(1, comps * bits >> 3), row = Math.ceil(w * comps * bits / 8);
  if (pred === 2) { const o = Buffer.from(d); if (bits === 8) for (let y = 0; (y + 1) * row <= o.length; y++) for (let x = bpp; x < row; x++) o[y * row + x] = (o[y * row + x] + o[y * row + x - bpp]) & 255; return o; }
  const h = Math.floor(d.length / (row + 1)), out = Buffer.alloc(h * row);
  for (let y = 0; y < h; y++) {
    const f = d[y * (row + 1)], src = y * (row + 1) + 1, dst = y * row;
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0, b = y ? out[dst - row + x] : 0, c = x >= bpp && y ? out[dst - row + x - bpp] : 0;
      let p = 0; if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1; else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[dst + x] = (d[src + x] + p) & 255;
    }
  }
  return out;
}
// 一張內嵌圖 → { ext, data }；不支援的格式回傳 { skip }
function image(pdf, o) {
  const { get, list } = pdf, v = o.v, w = get(v.Width), h = get(v.Height), fs = pdf.filters(v);
  if (fs.at(-1) === '/DCTDecode') { const c = get(v.ColorSpace); if (c === '/DeviceCMYK' || Array.isArray(c) && get(c[0]) === '/ICCBased' && get(get(c[1])?.N) === 4) return { skip: 'CMYK 的 JPEG' }; let d = pdf.raw(o); for (const f of fs.slice(0, -1)) { if (f !== '/FlateDecode') return { skip: fs.join('') }; d = pdf.inflate(d, 200e6); } return { ext: '.jpg', data: d }; }
  if (fs.length !== 1 || fs[0] !== '/FlateDecode') return { skip: fs.join('') || '未壓縮' };
  let cs = get(v.ColorSpace), pal = null, comps; const bits = get(v.ImageMask) ? 1 : get(v.BitsPerComponent) ?? 8;
  const n = c => { c = get(c); if (c === '/DeviceGray' || c === '/CalGray') return 1; if (c === '/DeviceRGB') return 3; if (c === '/DeviceCMYK') return 4; const k = Array.isArray(c) ? get(c[0]) : null; return k === '/ICCBased' ? get(get(c[1])?.N) : k === '/CalRGB' || k === '/Lab' ? 3 : k === '/CalGray' || k === '/Separation' ? 1 : null; };
  if (Array.isArray(cs) && get(cs[0]) === '/Indexed') { const t = cs[3]?.ref !== undefined && pdf.objs.get(cs[3].ref)?.at ? pdf.data(pdf.objs.get(cs[3].ref)) : Buffer.from(get(cs[3])?.text || '', 'latin1'); pal = { n: n(cs[1]), t }; comps = 1; } else comps = cs == null ? 1 : n(cs);
  if (!comps || comps === 4 || pal && pal.n !== 3 && pal.n !== 1 || ![1, 2, 4, 8].includes(bits)) return { skip: '色彩空間或位元數' };
  const d = unpredict(pdf.data(o, (w * comps * bits / 8 + 2) * h + 1e6), get(list(get(v.DecodeParms))[0]), w, comps, bits), row = Math.ceil(w * comps * bits / 8), px = Buffer.alloc(w * h * 4, 255), max = (1 << bits) - 1;
  if (d.length < row * h) return { skip: '資料不完整' };
  const inv = get(v.Decode)?.[0] === 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const at = k => { const i = x * comps + k; if (bits === 8) return d[y * row + i]; const b = i * bits; return d[y * row + (b >> 3)] >> (8 - bits - (b & 7)) & max; };
    const q = (y * w + x) * 4;
    if (pal) { const i = at(0) * pal.n; for (let k = 0; k < 3; k++) px[q + k] = pal.t[i + (pal.n === 3 ? k : 0)] ?? 0; } else for (let k = 0; k < 3; k++) { const c = at(comps === 3 ? k : 0) * 255 / max; px[q + k] = inv ? 255 - c : c; }
  }
  return { ext: '.png', data: encodePng({ width: w, height: h, data: px }) };
}

export function extractPdf(file, outDir, name) {
  const until = Date.now() + MAX_MS;
  const pdf = readPdf(readFileSync(file)), ps = pages(pdf), rows = [], images = [], warnings = [], skipped = new Set(); let textPages = 0, bare = 0, px = 0;
  if (!ps.length) throw new Error('找不到頁面');
  if (ps.length > MAX_PAGES) throw new Error(`超過 ${MAX_PAGES} 頁`);
  rmSync(outDir, { recursive: true, force: true }); mkdirSync(outDir, { recursive: true });
  ps.forEach((p, i) => {
    if (Date.now() > until) throw new Error(`處理超過 ${MAX_MS / 1000} 秒`);
    const { text, found } = contents(pdf, p); if (text) textPages++;
    const files = [];
    for (const { o, w, h } of found) {
      if (images.length >= MAX_IMAGES) { skipped.add(`超過 ${MAX_IMAGES} 張`); break; }
      if ((px += w * h) > MAX_TOTAL_PX) { skipped.add('圖太多太大'); break; }
      let r; try { r = image(pdf, o); } catch (e) { r = { skip: e.message }; }
      if (r.skip) { skipped.add(r.skip); continue; }
      const f = `page${pad2(i + 1)}${files.length ? '-' + (files.length + 1) : ''}${r.ext}`; writeFileSync(join(outDir, f), r.data); files.push(`\`${f}\`（${w} × ${h}）`); images.push(f);
    }
    if (!text && !files.length) bare++;
    const rot = ((inherited(pdf, p.v, 'Rotate') || 0) % 360 + 360) % 360; if (rot && files.length) files.push(`看圖時要順時針轉 ${rot}°`);
    rows.push(`| ${i + 1} | ${text ? '有' : '沒有'} | ${files.join('、') || '—'} |`);
  });
  if (skipped.size) warnings.push(`有些圖沒有抽出（${[...skipped].join('；')}）`);
  if (bare) warnings.push(`${bare} 頁沒有文字也沒有抽出圖（可能是向量圖），請另外提供截圖`);
  writeFileSync(join(outDir, 'text.md'), [`# ${name}（PDF，${ps.length} 頁）`, '由 vs3d 自動抽出頁面裡內嵌的圖。這裡不含文字內容：「文字」欄是「有」的頁面請讀原檔；「沒有」的頁面只有圖，看下面的圖檔。', '| 頁 | 文字 | 圖 |\n|---|---|---|\n' + rows.join('\n')].join('\n\n') + '\n');
  return { images, warnings, pages: ps.length, summary: `${ps.length} 頁、${images.length} 張圖${textPages ? `（${textPages} 頁有文字，要讀原檔）` : ''}` };
}

// ---- 影片 ----
const run = (cmd, args, ms, cwd) => new Promise(ok => { const c = spawn(cmd, args, { cwd, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }), t = setTimeout(() => c.kill(), ms); let err = ''; c.stderr.on('data', d => { err = (err + d).slice(-20000); }); c.on('error', e => { clearTimeout(t); ok({ code: 1, err: e.message }); }); c.on('close', code => { clearTimeout(t); ok({ code, err }); }); });
/** 影片平均擷取影格（短片每秒一張，最多 30 張）：檔名 <prefix>NN.jpg，回傳檔名清單與間隔秒數 */
export async function captureFrames(file, dir, prefix, { ffmpeg = findFfmpeg() } = {}) {
  if (!ffmpeg) throw new Error('找不到 ffmpeg');
  file = resolve(file);
  const info = await run(ffmpeg, ['-hide_banner', '-i', file], 60e3), t = /Duration: (\d+):(\d+):([\d.]+)/.exec(info.err), dur = t ? t[1] * 3600 + t[2] * 60 + +t[3] : 150;
  const every = +Math.max(1, dur / MAX_FRAMES).toFixed(2);
  const r = await run(ffmpeg, ['-loglevel', 'error', '-y', '-i', file, '-vf', `fps=1/${every}`, '-frames:v', String(MAX_FRAMES), '-q:v', '3', `./${prefix.replace(/%/g, '%%')}%02d.jpg`], 5 * 60e3, dir);      // 在輸出資料夾裡執行：路徑的 % 會被當成流水號格式
  const files = readdirSync(dir).filter(f => f.startsWith(prefix) && /^\d+\.jpg$/.test(f.slice(prefix.length))).sort();
  if (r.code || !files.length) throw new Error(`擷取影格失敗：${r.err.trim().split('\n').at(-1) || '沒有影格'}`);
  return { files, every, duration: dur };
}

// 上傳檔整批處理（和 office.mjs 的 extractUploads 同樣的回傳格式）：{ info: { 檔名: 給代理看的附註 }, notes: [給使用者看的訊息] }
export async function extractMediaUploads(docs, names, opts = {}) {
  const info = {}, notes = [];
  for (const n of names) {
    const video = VIDEO.test(n); if (!video && !PDF.test(n)) continue;
    // 網頁上傳時已經擷取過（<檔名>-影格-NN.jpg）
    if (video && names.some(f => f.startsWith(n.replace(/\.[^.]+$/, '') + '-影格-'))) { info[n] = `影片；影格是同名的「-影格-」圖片`; continue; }
    const out = join(docs, n + '.extract');
    try {
      let r;
      if (video) {
        rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
        const f = await captureFrames(join(docs, n), out, 'frame', opts);
        writeFileSync(join(out, 'text.md'), `# ${n}（影片，${f.duration.toFixed(1)} 秒）\n\n由 vs3d 自動擷取：每 ${f.every} 秒一張，共 ${f.files.length} 張。\n\n${f.files.map((x, i) => `- \`${x}\`：約 ${(i * f.every).toFixed(1)} 秒`).join('\n')}\n`);
        r = { summary: `${f.files.length} 張影格`, warnings: [] };
      } else r = extractPdf(join(docs, n), out, n);
      info[n] = `${video ? '已擷取影格' : '已抽出頁面圖片'}：\`docs/${n}.extract/text.md\`，${r.summary}`;
      notes.push(`${n}：已抽出 ${r.summary} → docs/${n}.extract/`);
      for (const w of r.warnings) notes.push(`${n}：${w}`);
    } catch (e) {
      rmSync(out, { recursive: true, force: true });
      if (video) info[n] = '影片，沒有擷取影格';
      notes.push(`警告：${n} ${video ? '沒有擷取影格' : '沒有抽出頁面圖片'}（${e.message}），代理${video ? '看不了影片，請另外提供截圖' : '只能讀原檔'}`);
    }
  }
  return { info, notes };
}
