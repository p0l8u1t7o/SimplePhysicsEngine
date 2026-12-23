// 讀回填好的量測表，整理成報告：超差、還沒量、還沒定公差，以及同一類尺寸有沒有往同一邊偏（用來修正設計或樣板）。
//   node tools/mech/inspect.mjs <站名、資料夾或 inspection.xlsx> [--json]
// 判定自己重算，不採用檔案裡的公式結果。報告寫在量測表旁邊的 inspection-report.md。結束碼：有超差、「否」或填寫有問題是 1，讀不到是 2，其他 0。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip, xlsxSheets } from '../../studio/lib/office.mjs';
import { SHEETS, PIECES } from './forms.mjs';

// 四捨五入到 0.001：先取 6 位去掉浮點誤差，和量測表的 Excel 公式一致
const round3 = v => { const x = Math.round(+(Math.abs(v) * 1000).toFixed(3)) / 1000; return v < 0 ? -x || 0 : x; };
const num = v => { const s = String(v ?? '').replace(/[＋]/g, '+').replace(/[−－]/g, '-').replace(/mm|°/g, '').trim(); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
// 表頭列（第一欄符合）以下的資料：{ 欄名: 值 }
function table(sheets, name, key, bad) {
  const sh = sheets.find(s => s.name === name); if (!sh?.rows) throw new Error(`量測表沒有「${name}」工作表`);
  const i = sh.rows.findIndex(r => r.cells[0] === key); if (i < 0) throw new Error(`「${name}」找不到表頭「${key}」`);
  const cols = sh.rows[i].cells, seen = new Set(), odd = new Set(Object.entries(cols).filter(([, c]) => c && (seen.has(c) || !seen.add(c))).map(([k]) => k));      // 欄名重複或空白的欄讀不到，裡面有值就要講
  for (const r of sh.rows.slice(i + 1)) for (const [k, v] of Object.entries(r.cells)) if (v !== '' && v != null && (!cols[k] || odd.has(k))) bad.push(`${name} 第 ${r.no} 列第 ${+k + 1} 欄有值，但欄名${cols[k] ? `「${cols[k]}」重複` : '是空白'}，沒有讀進來：${v}`);
  return sh.rows.slice(i + 1).map(r => ({ no: r.no, ...Object.fromEntries(Object.entries(cols).filter(([, c]) => c).filter(([k]) => !odd.has(k)).map(([k, c]) => [c, r.cells[k] ?? ''])) }));
}

/** 判定：設計值、上下偏差、量到的值、要量的件數 */
export function judge({ design, lower, upper, values, pieces = 1, need = true, broken = false }) {
  if (broken || !Number.isFinite(design)) return '不是數字';
  if (!values.length) return need ? '未量' : '不用量';
  if (lower == null || upper == null) return '未定公差';
  if (values.some(v => round3(v - design) < lower || round3(v - design) > upper)) return 'NG';
  return values.length < pieces ? '件數不足' : 'OK';
}

export function readInspection(buf) {
  const sheets = xlsxSheets(readZip(buf)), bad = [], broken = new Set(), get = (row, k, where) => { const v = num(row[k]); if (Number.isNaN(v) || (k === '設計值' && v == null)) { bad.push(`${where} 的「${k}」不是數字：${row[k]}`); broken.add(where); return null; } return v; };
  const version = (sheets[0].rows ?? []).flatMap(r => r.cells).find(c => /^資料版本 /.test(c ?? ''))?.slice(5) ?? null;
  const limits = (row, where) => { const lower = get(row, '下偏差', where), upper = get(row, '上偏差', where); if (lower != null && upper != null && lower > upper) bad.push(`${where} 的下偏差比上偏差大`); return { lower, upper }; };
  const size = table(sheets, SHEETS.size, '件號', bad).filter(r => r['件號']).map(r => {
    const where = `${SHEETS.size} 第 ${r.no} 列`, ks = Object.keys(r), piece = k => /^第 ?\d+ ?件$/.test(k), lo = ks.findIndex(piece), hi = ks.findLastIndex(piece);
    for (const k of ks.slice(lo, hi)) if (!piece(k) && r[k] !== '') { bad.push(`${where} 的「${k}」夾在量測值中間，但欄名不是「第 n 件」，沒有讀進來：${r[k]}`); broken.add(where); }
    const values = ks.filter(piece).map(k => get(r, k, where)).filter(v => v != null), x = { no: r['件號'], name: r['品名'], item: r['項目'], design: get(r, '設計值', where), ...limits(r, where), values, pieces: Math.min(+r['數量'] || 1, PIECES), need: !['', '否'].includes(String(r['要量'] ?? '').trim()), note: r['說明'] };
    return { ...x, result: judge({ ...x, broken: broken.has(where) }) };
  });
  const mount = table(sheets, SHEETS.mount, '組', bad).filter(r => r['組']).map(r => {
    const where = `${SHEETS.mount} 第 ${r.no} 列`, v = get(r, '實測', where), x = { no: r['組'], item: r['項目'], design: get(r, '設計值', where), unit: r['單位'], ...limits(r, where), values: v == null ? [] : [v], note: r['說明'] };
    return { ...x, result: judge({ ...x, broken: broken.has(where) }) };
  });
  const checks = table(sheets, '安裝確認', '組', bad).filter(r => r['組']).map(r => ({ no: r['組'], item: r['項目'], result: r['結果'], note: r['說明'] }));
  return { version, size, mount, checks, bad };
}

// 隨機誤差剛好這麼偏的機率（雙尾符號檢定）：n 個值裡至少 k 個同一邊
const chance = (n, k) => { let c = 1, s = 0; for (let i = 0; i <= n - k; i++) { s += c; c = c * (n - i) / (i + 1); } return Math.min(1, 2 * s / 2 ** n); };
/** 同一類尺寸有沒有系統性偏移：隨機發生的機率不到 1% 才列（至少要 8 個值都同一邊）；大小用中位數，不受單件做錯影響 */
export function drift(size) {
  const kinds = {}; for (const s of size) { const k = s.item.replace(/^A\d+ /, '').replace(/^[HSW]\d+ /, '孔 ').replace(/（.*$/, '').trim(); if (Number.isFinite(s.design)) for (const v of s.values) (kinds[k] ||= []).push(v - s.design); }
  return Object.entries(kinds).flatMap(([kind, d]) => {
    const up = d.filter(v => v > .001).length, down = d.filter(v => v < -.001).length, a = [...d].sort((x, y) => x - y), m = a.length >> 1, median = round3(a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2);
    return chance(up + down, Math.max(up, down)) < .01 && median * (up - down) > 0 ? [{ kind, n: d.length, median, side: Math.max(up, down), unit: /角度/.test(kind) ? '°' : 'mm' }] : [];
  });
}

export function report(r, { file = '' } = {}) {
  const n = (list, k) => list.filter(x => x.result === k).length, dev = x => x.values.map(v => { const d = round3(v - x.design); return `${v}（${d > 0 ? '+' : ''}${d}）`; }).join('、'), L = [`# 量測報告`, '', `- 來源：${file}`, `- 資料版本：${r.version ?? '（讀不到）'}`, ''];
  L.push('| 判定 | 尺寸 | 裝機 |', '|---|---|---|', ...['OK', 'NG', '未定公差', '件數不足', '未量', '不用量', '不是數字'].map(k => `| ${k} | ${n(r.size, k)} | ${n(r.mount, k)} |`), '');
  const sec = (title, rows) => { if (rows.length) L.push(`## ${title}`, '', ...rows.map(t => `- ${t}`), ''); };
  sec('填寫有問題的格子', r.bad);
  sec('超差', [...r.size, ...r.mount].filter(x => x.result === 'NG').map(x => `${x.no}${x.name ? ` ${x.name}` : ''}　${x.item}：設計 ${x.design}，允許 ${x.lower}～${x.upper}，量到 ${dev(x)}${x.note ? `；${x.note}` : ''}`));
  sec('安裝確認沒過', r.checks.filter(c => c.result === '否').map(c => `${c.no}　${c.item}${c.note ? `：${c.note}` : ''}`));
  sec('同一類尺寸往同一邊偏（可能要修正設計或樣板）', drift(r.size).map(d => `${d.kind}：中位數 ${d.median > 0 ? '+' : ''}${d.median} ${d.unit}（${d.n} 個值裡 ${d.side} 個同一邊）`));
  sec('有寫說明的項目', [...r.size, ...r.mount, ...r.checks].filter(x => x.note && x.result !== 'NG' && x.result !== '否').map(x => `${x.no}　${x.item}：${x.note}`));
  sec('還沒完成', [['未量', '要量的項目還沒量'], ['未定公差', '量了但沒有公差'], ['件數不足', '件數還沒量滿']].map(([k, t]) => [n(r.size, k) + n(r.mount, k), t]).filter(([c]) => c).map(([c, t]) => `${t}：${c} 項`).concat(r.checks.some(c => !['是', '否'].includes(c.result)) ? [`安裝確認還沒填：${r.checks.filter(c => !['是', '否'].includes(c.result)).length} 項`] : []));
  return L.join('\n');
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), arg = argv.find(a => !a.startsWith('--')), REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (!arg) { console.error('用法：node tools/mech/inspect.mjs <站名、資料夾或 inspection.xlsx> [--json]'); process.exit(2); }
  const file = [resolve(arg), join(resolve(arg), 'inspection.xlsx'), ...[resolve(arg), join(REPO, 'project-site', arg)].map(d => join(d, 'docs', 'mech', 'package', 'inspection.xlsx'))].find(f => /\.xlsx$/i.test(f) && existsSync(f));
  if (!file) { console.error(`✗ 找不到量測表：${arg}（先執行 node tools/mech/mech.mjs <站> --package）`); process.exit(2); }
  let r; try { r = readInspection(readFileSync(file)); } catch (e) { console.error(`✗ 讀不了 ${file}：${e.message}`); process.exit(2); }
  const mf = join(dirname(file), 'manifest.json'), m = existsSync(mf) ? JSON.parse(readFileSync(mf, 'utf8')) : null, now = m?.design?.data && [m.design.data, m.sizes].filter(Boolean).join('-');
  if (now && r.version !== now) r.bad.unshift(`量測表的資料版本是 ${r.version}，旁邊的製造包是 ${now}：設計值可能不同，先確認量的是哪一版`);
  const out = join(dirname(file), 'inspection-report.md'), ng = [...r.size, ...r.mount].filter(x => x.result === 'NG').length, no = r.checks.filter(c => c.result === '否').length, left = [...r.size, ...r.mount].filter(x => ['未量', '未定公差', '件數不足'].includes(x.result)).length + r.checks.filter(c => !['是', '否'].includes(c.result)).length;
  writeFileSync(out, report(r, { file: basename(file) }) + '\n');
  if (argv.includes('--json')) console.log(JSON.stringify({ ...r, drift: drift(r.size) }, null, 1));
  else console.log(`${ng || no || r.bad.length ? '✗' : left ? '－ 還沒量完：剩 ' + left + ' 項；目前' : '✓'} 超差 ${ng} 項、安裝確認沒過 ${no} 項、填寫有問題 ${r.bad.length} 格 → ${out}`);
  process.exit(ng || no || r.bad.length ? 1 : 0);
}
