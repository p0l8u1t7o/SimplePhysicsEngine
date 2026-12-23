// 展示電腦的幀率量測：任何一站的網址加 ?fps=1 就會自動播放，依序量高、中、低三個畫質級別，最後列表並可複製結果。
//   ?fps=1&sites=甲站,乙站,丙站   量完一站自動換下一站，最後一張表列出全部（各站的網址要在同一層）
//   ?fps=1&seconds=3               每一級量幾秒（預設 6，另外先暖機 1.5 秒）
// 由 exposeSim（core/ui/stage.js）載入；量測時畫質級別固定，不會自動降級。沒有開畫質分級的站只量「目前畫面」一列。
// 量的是實際出現的每一格：上限是螢幕更新率，所以 60 Hz 的螢幕最多 60 fps。
export const LEVELS = { high: '高', medium: '中', low: '低', now: '目前畫面' }, TARGET = 30;
const TOLERANCE = .5;      // 59.94 Hz 的螢幕隔一格畫一次是 29.97 fps，也算 30
export const passes = (r, target = TARGET) => r.fps >= target - TOLERANCE;
const KEY = 'spe-fps-bench', sleep = ms => new Promise(r => setTimeout(r, ms));

/** 每格毫秒 → { fps（平均）, slow（最慢 5% 格的門檻，毫秒）, frames }；卡住再久都算進去（切換分頁的那一段在 measure 就整段重量） */
export function summarize(list) {
  const a = list.filter(v => v > 0).sort((x, y) => x - y);
  if (!a.length) return { fps: 0, slow: 0, frames: 0 };
  return { fps: +(1000 * a.length / a.reduce((s, v) => s + v, 0)).toFixed(1), slow: +a[Math.min(a.length - 1, Math.floor(a.length * .95))].toFixed(1), frames: a.length };
}

/** 一站的結果 → 一句結論：哪一級達到 30 fps */
export function verdict(rows, target = TARGET) {
  const ok = rows.find(r => passes(r, target));
  if (!ok) return `各級都不到 ${target} fps`;
  if (ok.level === 'now') return `達到 ${target} fps`;
  return ok.level === 'high' ? `高畫質達到 ${target} fps` : `高畫質不到 ${target} fps，「${LEVELS[ok.level]}」才達到`;
}

/** 網址的 sites → 站名清單；目前這站不在清單裡時只量這一站 */
export function plan(qp, here) {
  const list = [...new Set((qp.get('sites') || '').split(',').map(s => s.trim()).filter(Boolean))];
  return list.includes(here) ? { list, index: list.indexOf(here) } : { list: [here], index: 0 };
}

export const report = ({ env, sites }) => [`幀率量測　${env.when}`, `顯示卡：${env.gpu}`, `瀏覽器：${env.browser}`, `螢幕：${env.screen}（縮放 ${env.dpr}）`, '',
  ['站', '3D 畫面（像素）', '畫質', '平均幀率', '最慢 5% 的一格'].join('\t'),
  ...sites.flatMap(s => s.rows.map(r => [s.id, s.canvas ?? '', LEVELS[r.level], `${r.fps} fps`, `${r.slow} ms`].join('\t'))), '', ...sites.map(s => `${s.id}：${verdict(s.rows)}`)].join('\n');

// Edge 的 userAgent 也有 Chrome/，要先認 Edg/
export const browserOf = ua => [/Edg\/[\d.]+/, /Firefox\/[\d.]+/, /Chrome\/[\d.]+/, /Version\/[\d.]+/].map(re => ua.match(re)?.[0]).find(Boolean) ?? ua;

function environment(stage) {
  const gl = stage.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info'), ua = navigator.userAgent;
  return { when: new Date().toLocaleString('zh-TW', { hour12: false }), gpu: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), browser: browserOf(ua),
    screen: `${screen.width} × ${screen.height}`, dpr: devicePixelRatio };
}
const canvasSize = stage => { const c = stage.renderer.domElement; return `${c.width} × ${c.height}`; };

function panel() {
  const el = document.createElement('dialog'); el.id = 'fpsBench';
  el.style.cssText = 'position:fixed;inset:auto auto 24px 24px;margin:0;z-index:9999;max-width:min(680px,calc(100vw - 48px));max-height:calc(100vh - 48px);overflow:auto;padding:16px 20px;border:1px solid GrayText;border-radius:12px;background:Canvas;color:CanvasText;font:14px/1.6 "Microsoft JhengHei",sans-serif';
  document.body.append(el); el.show(); return el;
}

// 量一段：每次都從頭播，三個級別量的是同一段動作；播到結尾就從頭再播，不會量到靜止畫面。
// 換到別的分頁或縮小視窗時，瀏覽器會停止畫圖，這一段要重來
async function measure(sim, seconds, say, text) {
  for (;;) {
    if (document.hidden) { say('量測暫停：請切回這個視窗，會重量這一段。'); while (document.hidden) await sleep(300); }
    let hidden = false, wake; const gone = new Promise(r => { wake = r; }), mark = () => { if (document.hidden) { hidden = true; wake(); } }; document.addEventListener('visibilitychange', mark);
    say(text); sim.seekTo(0); sim.play(); await sleep(1500);
    const list = []; let last = performance.now(); const end = last + seconds * 1000;
    while (last < end && !hidden) { const now = await Promise.race([new Promise(requestAnimationFrame), gone]); if (hidden) break; list.push(now - last); last = now; if (sim.T >= sim.total - 1e-6) { sim.seekTo(0); sim.play(); } }
    document.removeEventListener('visibilitychange', mark);
    if (!hidden) return summarize(list);
  }
}

export async function runBench(sim, { stage = globalThis.__coreStages?.[0], qp = new URLSearchParams(location.search) } = {}) {
  const here = decodeURIComponent(location.pathname.replace(/\/(index\.html)?$/, '').split('/').pop()), { list, index } = plan(qp, here), seconds = Math.min(60, Math.max(1, +qp.get('seconds') || 6)), el = panel();
  const say = text => { el.textContent = text; };
  let data = null; if (index) try { data = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* 前面的結果讀不到就只列這一站之後的 */ }
  for (let s = index ? 2 : 5; s; s--) { say(`幀率量測（${index + 1}／${list.length} ${here}）：${s} 秒後開始。請把視窗放到最大，量測中不要切換分頁或移動視窗；筆電請插上電源。`); await sleep(1000); }
  data ||= { sites: [] }; data.env = environment(stage);
  const levels = stage.quality ? ['high', 'medium', 'low'] : ['now'], rows = [], before = stage.quality;
  for (const level of levels) {
    if (level !== 'now') stage.setQuality(level);
    rows.push({ level, ...await measure(sim, seconds, say, `幀率量測（${index + 1}／${list.length} ${here}）：正在量「${LEVELS[level]}」…`) });
  }
  sim.pause(); if (before) stage.setQuality(before);
  data.sites = [...data.sites.filter(s => s.id !== here), { id: here, canvas: canvasSize(stage), rows }];
  try { sessionStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 存不下就只顯示這一站 */ }
  if (index + 1 < list.length) { say(`${here} 量完，換下一站：${list[index + 1]}`); await sleep(600); location.href = `../${encodeURIComponent(list[index + 1])}/${location.search}`; return data; }
  show(el, data); return data;
}

function show(el, data) {
  const make = (tag, text, parent = el) => { const x = document.createElement(tag); if (text != null) x.textContent = text; parent.append(x); return x; };
  el.textContent = ''; make('strong', '幀率量測完成'); make('div', data.env.gpu);
  const t = make('table'); t.style.cssText = 'border-collapse:collapse;margin:8px 0'; const line = (cells, tag) => { const tr = make('tr', null, t); for (const c of cells) make(tag, c, tr).style.cssText = 'text-align:left;padding:2px 14px 2px 0;border-bottom:1px solid GrayText'; };
  line(['站', '畫質', '平均幀率', '最慢 5% 的一格', `達到 ${TARGET} fps`], 'th');
  for (const s of data.sites) for (const r of s.rows) line([s.id, LEVELS[r.level], `${r.fps} fps`, `${r.slow} ms`, passes(r) ? '✓ 是' : '✕ 否'], 'td');
  const box = make('textarea', report(data)); box.readOnly = true; box.rows = 6; box.style.cssText = 'width:100%;box-sizing:border-box;font:12px/1.5 Consolas,monospace';
  const b = make('button', '複製結果'); b.type = 'button'; b.style.cssText = 'font:inherit;padding:6px 14px;margin-top:8px';
  b.onclick = async () => { box.select(); try { await navigator.clipboard.writeText(box.value); } catch { document.execCommand('copy'); } b.textContent = '✓ 已複製'; };
}
