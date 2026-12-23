// 製造包的收尾（mech.mjs --package 呼叫）：Python 端已寫 assembly.step、parts/、drawings/，這裡寫 bom.xlsx、review.xlsx（審圖清單）、inspection.xlsx（量測表）與 manifest.json，並列出不能發包的原因。
// 狀態一律是草稿：審核人、發行日期留空，由工程師填；有未解決的問題時 releasable 是 false。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { join, relative, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { writeXlsx } from '../../studio/lib/xlsx-write.mjs';
import { FORMS, reviewBook, inspectionBook, rigMounts } from './forms.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sha = b => createHash('sha256').update(b).digest('hex');
const git = (...a) => { const r = spawnSync('git', ['-C', REPO, ...a], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
export const KIND = { clash: '零件互相干涉', 'missing-hole': '孔沒有做出來', 'size-mismatch': '尺寸表與 STEP 不一致', 'split-solid': '實體斷開', 'broken-hole': '孔互相切到', 'no-material': '材質未指定', 'step-readback': 'STEP 讀回不符',
  'text-overlap': '草圖文字重疊', 'text-on-line': '草圖文字壓線', 'text-direction': '草圖文字方向錯誤', 'text-small': '草圖文字太小', 'out-of-frame': '草圖超出圖框', 'table-overflow': '草圖表格超出', 'missing-dim': '草圖漏標尺寸', 'wrong-dim': '草圖尺寸錯誤' };

// 設計版本：設計資料的 rev、core 版本、commit、輸入資料的雜湊（資料沒變，版本就沒變）
export function designVersion(dir, dataJson) {
  const m = join(dir, 'web', 'machine.json');
  return { machineRev: existsSync(m) ? JSON.parse(readFileSync(m, 'utf8')).rev ?? null : null, core: readFileSync(join(REPO, 'core', 'VERSION'), 'utf8').trim(),
    commit: git('rev-parse', '--short', 'HEAD'), dirty: !!git('status', '--porcelain', '--', dir, join(REPO, 'tools', 'mech')), data: sha(dataJson).slice(0, 12) };
}
export const versionText = v => [v.machineRev != null && `設計資料 rev ${v.machineRev}`, `core ${v.core}`, `資料 ${v.data}`].filter(Boolean).join('、');

// 這一包由程式產生的檔案；資料夾裡其他檔案（審圖意見、標註過的 PDF）是人放的，不列進 manifest、也不刪
const generated = m => new Set(['assembly.step', 'bom.xlsx', ...FORMS, ...(m.parts ?? []).flatMap(p => p.files ?? [])]);
function listFiles(folder, d = '') { return readdirSync(join(folder, d), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).flatMap(e => { const p = d ? `${d}/${e.name}` : e.name; return e.isDirectory() ? listFiles(folder, p) : [p]; }); }
// 重出之前清掉上一包：只刪上一份 manifest 列出、而且是程式產生的檔案。有人改過檔案、或審核狀態已經不是草稿時不動，回傳原因
export function clearPackage(folder) {
  const f = join(folder, 'manifest.json'), had = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
  // 上一份 manifest 沒列、但同名的表單是人放的，不能蓋掉
  const placed = FORMS.filter(n => existsSync(join(folder, n)) && !had?.files?.some(x => x.path === n));
  if (placed.length) return `資料夾裡的 ${placed.join('、')} 不是上一包產生的，不覆蓋；先改名或搬走：${relative(REPO, folder)}`;
  if (had) {
    const m = had, list = [], edited = [], ours = generated(m);
    if (m.review?.status !== 'draft') return `上一包的審核狀態是「${m.review?.status}」，不覆蓋；先把資料夾改名或搬走：${relative(REPO, folder)}`;
    for (const x of m.files ?? []) {
      if (!ours.has(x.path)) continue;
      const p = resolve(folder, x.path);
      if (relative(folder, p).startsWith('..') || !existsSync(p)) continue;
      if (sha(readFileSync(p)) === x.sha256) list.push(p); else edited.push(x.path);
    }
    if (edited.length) return `上一包有 ${edited.length} 個檔案被改過或填過（${edited.slice(0, 3).join('、')}），不覆蓋；先把資料夾改名或搬走：${relative(REPO, folder)}`;
    for (const p of list) rmSync(p);
    rmSync(f);
  }
  mkdirSync(folder, { recursive: true });
  return null;
}

const useText = use => Object.entries(use).map(([k, n]) => `${k} ×${n}`).join('、');

export function writePackage(folder, pk, { site, title, version, clashes = [], tools, data = {}, shapes = [], choices = {} }) {
  const issues = [...clashes.map(c => ({ kind: 'clash', part: `${c.a} ↔ ${c.b}`, message: `重疊 ${c.size.join(' × ')} mm` })), ...pk.issues];
  const by = {}; for (const i of issues) (by[i.part] ||= []).push(`${KIND[i.kind] ?? i.kind}：${i.message}`);
  const head = a => a.map(v => ({ v, s: 'head' })), w = v => ({ v, s: 'wrap' });
  const note = [{ v: `草稿，未發行　${versionText(version)}`, s: 'note' }];
  writeFileSync(join(folder, 'bom.xlsx'), writeXlsx([
    { name: '加工件', cols: [11, 22, 20, 18, 7, 22, 24, 20, 48, 40], freeze: 'A4', rows: [[{ v: `${title}　加工件清單`, s: 'title' }], note,
      head(['件號', '品名', '材質', '表面處理', '數量', '外形（mm）', '加工方式', '用在', '說明', '要確認的事']),
      ...pk.parts.map(p => [p.no, w(p.name), w(p.material || '未指定'), w(p.finish || '未指定'), p.qty, w(p.size.join(' × ')), w(p.process), w(useText(p.use)), w(p.note),
        w([...(by[p.no] ?? []), ...p.labels.flatMap(l => by[l] ?? []), ...(p.review.length ? [`${p.review.join('、')}以 STEP 為準`] : [])].join('\n'))])] },
    { name: '市購品', cols: [40, 8, 40], freeze: 'A4', rows: [[{ v: '市購品（外形示意，不出圖）', s: 'title' }], note, head(['零件', '數量', '用在']), ...pk.market.map(m => [w(m.name), m.qty, w(useText(m.use))]),
      [], [{ v: '螺絲、T 型螺帽、定位銷等五金沒有建模，不在表內；規格見加工件的說明欄。', s: 'note' }]] },
    { name: '待處理', cols: [22, 40, 70], freeze: 'A4', rows: [[{ v: `不能發包的原因（${issues.length} 項）`, s: 'title' }], note, head(['種類', '零件', '說明']), ...issues.map(i => [w(KIND[i.kind] ?? i.kind), w(i.part), w(i.message)])] },
  ], { title: `${title} BOM 草稿`, created: new Date(Date.UTC(2000, 0, 1)) }));      // 時間固定：內容沒變，雜湊就不變
  const ids = (data.assemblies ?? []).map(a => a.id), sizes = sha(JSON.stringify(pk.parts.map(p => [p.no, p.qty, p.measure]))).slice(0, 6);      // 樣板程式改了尺寸但設計資料沒變時，靠它分辨量測表是哪一版
  writeFileSync(join(folder, 'review.xlsx'), reviewBook({ title, version: versionText(version), parts: pk.parts, issues, confirm: data.confirm }));
  writeFileSync(join(folder, 'inspection.xlsx'), inspectionBook({ title, version: versionText(version), data: version.data, sizes, parts: pk.parts, mounts: [...rigMounts(data, shapes, choices), ...(data.mounts ?? [])], assemblies: ids }));
  const ours = generated(pk), files = listFiles(folder).filter(p => ours.has(p)).map(p => { const b = readFileSync(join(folder, p)); return { path: p, bytes: b.length, sha256: sha(b) }; });
  const manifest = { format: 1, site, title, design: version, sizes, tools: { ...tools, node: process.versions.node },
    review: { status: 'draft', releasable: issues.length === 0, reviewedBy: null, reviewedAt: null, note: '草稿：公差、螺紋、表面粗糙度與強度由工程師審圖時決定；沒有審核前不可發包' },
    issues, parts: pk.parts.map(({ labels, note: _n, measure: _m, ...p }) => ({ ...p, labels })), market: pk.market, files };
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  return manifest;
}

// 核對一包：檔案有沒有缺、被改過、多出來；審圖清單與量測表本來就是給人填的，填過列在 filled、不算錯
export function verifyPackage(folder) {
  const m = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')), bad = [], filled = [];
  for (const x of m.files) { const p = join(folder, x.path); if (FORMS.includes(x.path) && existsSync(p)) { if (sha(readFileSync(p)) !== x.sha256) filled.push(x.path); continue; } if (!existsSync(p)) bad.push({ path: x.path, problem: '不見了' }); else if (sha(readFileSync(p)) !== x.sha256) bad.push({ path: x.path, problem: '內容和 manifest 不同' }); }
  const known = new Set(['manifest.json', ...m.files.map(x => x.path)]), extra = listFiles(folder).filter(p => !known.has(p));      // 人放進來的檔案：列出來，不算錯
  return { ok: !bad.length, bad, filled, extra, releasable: m.review.releasable, issues: m.issues };
}
