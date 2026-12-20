// 品質檢查：由 app 自己執行工作區 core 的 check.mjs（不採信代理自己回報的「已通過」），整理失敗摘要回送代理。
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { paths, projectPaths } from './workspace.mjs';
import { compareFingerprints } from '../../core/verify/fingerprint-compare.mjs';
import { run, readJson, writeJson, freePort } from './util.mjs';

// check.mjs 的輸出：「✗ <專案> · <項目>  <說明>  (1.2 s)」後面接 5 格縮排的細節
const ROW = /^([✓✗]) (.+?) · (.+?)  (.*?)\s*\(([\d.]+) s\)$/;

export function parseCheckOutput(out) {
  const rows = [];
  for (const l of out.split(/\r?\n/)) {
    const m = ROW.exec(l);
    if (m) { rows.push({ ok: m[1] === '✓', project: m[2], check: m[3], note: m[4].trim(), seconds: +m[5], detail: [] }); continue; }
    if (rows.length && /^ {5}/.test(l)) rows.at(-1).detail.push(l.slice(5));
  }
  return rows;
}

export async function runChecks(ws, id, { quick = true } = {}) {
  const P = paths(ws), J = projectPaths(ws, id), port = await freePort();
  const args = [join(P.core, 'tools', 'check.mjs'), id, ...(quick ? ['--quick'] : [])];
  const t0 = Date.now();
  // bom 檢查要比對的成本表：資料庫的 BOM 寫到 .studio/bom.json（本庫的站專案代號是 @<名稱>；沒有 BOM 就不寫，檢查自己略過）
  const env = { UI_PORT: String(port) };
  try {
    const { openPartsDb, defaultPartsDb } = await import('./partsdb.mjs'), db = openPartsDb(defaultPartsDb());
    try { const b = db.bom.get(J.repo ? '@' + id : id); if (b) { writeJson(join(J.studio, 'bom.json'), { project: id, lines: b.lines }); env.VS3D_BOM_JSON = join(J.studio, 'bom.json'); } } finally { db.close(); }
  } catch { /* 資料庫開不了就不比對 BOM */ }
  const r = await run(process.execPath, args, { cwd: ws, env });
  const rows = parseCheckOutput(r.out);
  const saved = readJson(join(J.temp, quick ? 'check-quick.json' : 'check-full.json'), null);
  // 輸出解析不到任何項目（例如 project.js 語法錯誤讓 check.mjs 直接崩潰）也算失敗
  const failures = rows.filter(x => !x.ok);
  if (r.code && !failures.length) failures.push({ ok: false, project: id, check: 'check.mjs', note: `exit ${r.code}`, detail: r.out.trim().split('\n').slice(-20) });
  return { ok: r.code === 0 && rows.length > 0, quick, rows, failures, saved, seconds: +((Date.now() - t0) / 1000).toFixed(1), out: r.out };
}

export function failureSummary(c) {
  if (c.ok) return `${c.quick ? '快速' : '完整'}檢查全部通過（${c.rows.length} 項）。`;
  return [`${c.quick ? '快速' : '完整'}檢查有 ${c.failures.length} 項失敗（共 ${c.rows.length || '?'} 項）：`,
    ...c.failures.map(f => [`- **${f.check}**：${f.note}`, ...f.detail.slice(0, 25).map(d => `    ${d}`)].join('\n'))].join('\n');
}

// 排程指紋（含 layoutChecks 結果）：core/verify/run.mjs fingerprint 印出的一行 JSON；多情境時取全部情境
// 節拍分析（core/anim/cycle.js）：{ ok, total, cycle, bottleneck, stations }；工作區複製的 core 比較舊、沒有 cycle 時回傳 ok: false
export async function runCycle(ws, id) {
  const P = paths(ws), J = projectPaths(ws, id);
  const r = await run(process.execPath, ['--no-warnings', '--import', pathToFileURL(join(P.core, 'tools', 'register.mjs')).href, join(P.core, 'verify', 'run.mjs'), 'cycle'], { cwd: J.dir });
  const line = r.out.split(/\r?\n/).find(l => l.startsWith('CYCLE '));
  return line ? { ok: true, ...JSON.parse(line.slice(6)) } : { ok: false, error: r.out.trim().split('\n').slice(-5).join('\n') };
}

export async function runFingerprint(ws, id) {
  const P = paths(ws), J = projectPaths(ws, id);
  const r = await run(process.execPath, ['--no-warnings', '--import', pathToFileURL(join(P.core, 'tools', 'register.mjs')).href, join(P.core, 'verify', 'run.mjs'), 'fingerprint'], { cwd: J.dir });
  const line = r.out.split(/\r?\n/).find(l => l.startsWith('FINGERPRINT '));
  if (!line) return { ok: false, error: r.out.trim().split('\n').slice(-8).join('\n') };
  const j = JSON.parse(line.slice(12));
  return { ok: true, variants: j.variants || [{ variant: '預設', ...j }] };
}

export function compareRenderFingerprint(base, now) {
  if (!now.ok) return [`排程指紋無法產生：${now.error}`];
  const fails = [];
  for (const b of base.variants) {
    const n = now.variants.find(x => x.variant === b.variant);
    if (!n) { fails.push(`情境 ${b.variant} 不見了`); continue; }
    const tag = base.variants.length > 1 ? `［${b.variant}］` : '';
    fails.push(...compareFingerprints(b, n).diffs.map(d => tag + d));
    if (JSON.stringify(b.layout) !== JSON.stringify(n.layout)) {
      const changed = b.layout.filter((x, i) => JSON.stringify(x) !== JSON.stringify(n.layout[i])).map(x => x[1]);
      fails.push(`${tag}空間檢核結果改變：${changed.join('、') || `項目數 ${b.layout.length} → ${n.layout.length}`}`);
    }
  }
  return fails;
}

// 排程變更的摘要（給審查角色核對已核准的排程變更）：總長、新增與拿掉的事件（名稱＋站別，不看時刻）、時刻有變的事件數。
// 軌跡差異在固定比例的取樣點上比，總長一變幾乎每個會動的物件都會「不同」，所以這裡只列事件層級的差異。
export function scheduleDiffSummary(base, now) {
  if (!now?.ok) return [];
  const out = [];
  for (const b of base.variants) {
    const n = now.variants.find(x => x.variant === b.variant); if (!n) continue;
    const tag = base.variants.length > 1 ? `［${b.variant}］` : '';
    const key = e => `${e[1] || '（無名稱）'}${e[2] != null ? `＠${e[2]}` : ''}`, bag = list => { const m = new Map(); for (const e of list) m.set(key(e), (m.get(key(e)) || 0) + 1); return m; };
    const A = bag(b.events || []), B = bag(n.events || []);
    const minus = (x, y) => [...x].flatMap(([k, c]) => Array(Math.max(0, c - (y.get(k) || 0))).fill(k));
    const added = minus(B, A), removed = minus(A, B);
    if (Math.abs(b.total - n.total) > .001) out.push(`${tag}時間軸總長 ${b.total} → ${n.total} s（${n.total > b.total ? '+' : ''}${(n.total - b.total).toFixed(2)} s）`);
    if (added.length) out.push(`${tag}新增事件 ${added.length} 筆：${added.slice(0, 20).join('、')}${added.length > 20 ? '…' : ''}`);
    if (removed.length) out.push(`${tag}拿掉的事件 ${removed.length} 筆：${removed.slice(0, 20).join('、')}${removed.length > 20 ? '…' : ''}`);
    // 事件時刻位移：兩邊同名事件依順序配對，算 新時刻 − 舊時刻，連續相同位移的併成一段。
    //   只插入一段新步驟時，插入點之後的事件應該都位移同一個量；位移量在某處又變了，代表那附近還有沒名稱的子步驟改了時間或動作
    const pool = new Map(); for (const e of n.events || []) { const k = key(e); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(e); }
    const runs = [];
    for (const e of b.events || []) {
      const m = pool.get(key(e))?.shift(); if (!m) continue;
      const d = Math.round((m[0] - e[0]) * 100) / 100, last = runs.at(-1);
      if (last && Math.abs(last.d - d) <= .02) { last.n++; last.to = e; } else runs.push({ d, n: 1, from: e, to: e });
    }
    const moved = runs.filter(r => Math.abs(r.d) > .02);
    if (moved.length) {
      const fmt = r => `${r.from[0]} s「${r.from[1] || '（無名稱）'}」起 ${r.n} 筆位移 ${r.d > 0 ? '+' : ''}${r.d} s`;
      out.push(`${tag}事件時刻位移 ${runs.length} 段：${runs.slice(0, 8).map(fmt).join('；')}${runs.length > 8 ? '…' : ''}${new Set(moved.map(r => r.d)).size > 1 ? '（位移量不只一種：核准的變更以外，位移量改變的地方附近可能還有時間或動作改動）' : ''}`);
    }
  }
  return out;
}

// 效能：core/tools/perf-check.mjs（各視角 renderer.info、手機直向幀率）
export async function runPerf(ws, id, outFile) {
  const P = paths(ws), port = await freePort();
  const r = await run(process.execPath, [join(P.core, 'tools', 'perf-check.mjs'), id, '--port', String(port), '--out', outFile], { cwd: ws });
  const line = r.out.split(/\r?\n/).find(l => l.startsWith('PERF '));
  return line ? JSON.parse(line.slice(5)) : { errors: [r.out.trim().split('\n').slice(-5).join('\n')] };
}

// 預算：三角面 ≤ base × trianglesRatio、draw call ≤ base × drawCallsRatio、手機幀率 ≥ base × 0.8（絕對值低於 phoneMinFps 只提示）
export function comparePerf(base, now, budget = {}) {
  const { trianglesRatio = 1.5, drawCallsRatio = 1.3, phoneMinFps = 30 } = budget, fails = [], notes = [];
  if (!now?.max) return { fails: [`效能量測失敗：${(now?.errors || []).join('；')}`], notes };
  const ratio = (k, lim, label) => { const b = base.max[k] || 1, r = now.max[k] / b; if (r > lim) fails.push(`${label} ${base.max[k]} → ${now.max[k]}（${r.toFixed(2)} 倍，上限 ${lim} 倍）`); };
  ratio('triangles', trianglesRatio, '三角面數');
  ratio('calls', drawCallsRatio, 'draw call');
  if (base.phoneFps && now.phoneFps != null && now.phoneFps < base.phoneFps * .8) fails.push(`手機幀率 ${base.phoneFps} → ${now.phoneFps} fps（低於補強前的 80%）`);
  if (now.phoneFps != null && now.phoneFps < phoneMinFps) notes.push(`手機幀率 ${now.phoneFps} fps 低於 ${phoneMinFps} fps（無頭瀏覽器＋CPU 降速 4 倍的量測，只供參考）`);
  return { fails, notes };
}

export async function takeShots(ws, id, outDir) {
  const P = paths(ws), port = await freePort();
  const r = await run(process.execPath, [join(P.core, 'tools', 'shots.mjs'), id, '--out', outDir, '--port', String(port)], { cwd: ws });
  return { ok: r.code === 0, out: r.out, dir: outDir };
}
