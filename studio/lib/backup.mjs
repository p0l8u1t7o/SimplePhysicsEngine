// 資料備份與還原（內部產品化 A3，2026-12-19）：studio/data/（資料庫、附件、帳號、金鑰、操作紀錄、常見錯誤清單、元件補全的工作資料夾）
//   備份成 <備份資料夾>/studio-backup-<YYYYMMDD-HHMMSS>/：
//     studio.db       用 VACUUM INTO 寫出的一致副本（伺服器開著也可以備份）
//     files/          附件（內容定址 files/<SHA-256>）；和上一份備份相同的檔用硬連結，不重複佔空間
//     users.json、audit.jsonl、secrets.json、lessons.json、enrich/
//     workspace/      選用（--workspace）：工作區每個專案的 git 庫、docs/（上傳檔）、.studio/（狀態與紀錄），不含 TEMP/
//     manifest.json   時間、版本、資料庫雜湊、元件與附件數量、包含的項目
//   secrets.json 是 Windows DPAPI 加密：只有原本那個 Windows 使用者解得開，換機器或換帳號還原後要重新設定 API 金鑰。
//   不備份：thumbs/（可以重拍）、agent-home/（代理的工作階段與 skills 副本）、*.bak-*（資料庫升級前的備份）。
//   還原只寫到空的資料夾（或 --force）：之後用 --db <資料夾>/studio.db 驗證，確定沒問題再停掉伺服器、換掉原本的資料夾。
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { cpSync, copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaultPartsDb } from './partsdb.mjs';
import { readJson, now } from './util.mjs';

const FILES = ['users.json', 'audit.jsonl', 'secrets.json', 'lessons.json'];
const DIRS = ['enrich'];
const PREFIX = 'studio-backup-';
const stamp = (d = new Date()) => d.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
const sha256 = f => createHash('sha256').update(readFileSync(f)).digest('hex');

export const defaultDataDir = () => dirname(defaultPartsDb());

// 備份資料夾裡的備份，新的在前
export function listBackups(dir) {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory() && d.name.startsWith(PREFIX) && existsSync(join(dir, d.name, 'manifest.json')))
    .map(d => ({ name: d.name, path: join(dir, d.name), ...readJson(join(dir, d.name, 'manifest.json'), {}) }))
    .sort((a, b) => b.name.localeCompare(a.name));
}

function dbFacts(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const ok = db.prepare('PRAGMA integrity_check').get();
    const count = t => { try { return db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n; } catch { return null; } };
    return { integrity: Object.values(ok)[0], version: db.prepare('PRAGMA user_version').get().user_version, parts: count('parts'), files: count('files'), boms: count('boms') };
  } finally { db.close(); }
}

// 備份一次；回傳 manifest（含 path）。keep：留最新幾份（0＝不刪舊的）
export function backupData({ dataDir = defaultDataDir(), out, workspace = null, keep = 0, at = new Date(), log = () => {} } = {}) {
  if (!out) throw new Error('要指定備份資料夾');
  const db = join(dataDir, 'studio.db');
  if (!existsSync(db)) throw new Error(`找不到資料庫：${db}`);
  mkdirSync(out, { recursive: true });
  const prev = listBackups(out)[0];
  let dest = join(out, PREFIX + stamp(at));
  for (let i = 2; existsSync(dest); i++) dest = join(out, `${PREFIX}${stamp(at)}-${i}`);
  mkdirSync(dest);
  try {
    // 資料庫：VACUUM INTO 是交易一致的副本（寫入中的伺服器不受影響）
    const src = new DatabaseSync(db);
    try { src.exec(`VACUUM INTO '${join(dest, 'studio.db').replace(/'/g, "''")}'`); } finally { src.close(); }
    // 附件：上一份備份已經有同一個內容就用硬連結（檔名就是 SHA-256，內容不會變）
    let linked = 0, copied = 0;
    const fsrc = join(dataDir, 'files');
    if (existsSync(fsrc)) {
      mkdirSync(join(dest, 'files'));
      for (const f of readdirSync(fsrc)) {
        const from = join(fsrc, f), to = join(dest, 'files', f), old = prev && join(prev.path, 'files', f);
        if (!statSync(from).isFile()) continue;
        if (old && existsSync(old) && statSync(old).size === statSync(from).size) { try { linkSync(old, to); linked++; continue; } catch { /* 不同磁碟或不支援就複製 */ } }
        copyFileSync(from, to); copied++;
      }
    }
    const items = ['studio.db', ...(existsSync(fsrc) ? ['files'] : [])];
    for (const f of FILES) if (existsSync(join(dataDir, f))) { copyFileSync(join(dataDir, f), join(dest, f)); items.push(f); }
    for (const d of DIRS) if (existsSync(join(dataDir, d))) { cpSync(join(dataDir, d), join(dest, d), { recursive: true }); items.push(d); }
    // 工作區（選用）：每個專案的 git 庫與只留本機的 docs/、.studio/；TEMP/ 與 node_modules 不要
    let projects = 0;
    if (workspace && existsSync(join(workspace, 'projects'))) {
      const root = join(workspace, 'projects');
      for (const p of readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())) {
        cpSync(join(root, p.name), join(dest, 'workspace', 'projects', p.name), { recursive: true, filter: s => !/[\\/](TEMP|node_modules)([\\/]|$)/.test(s.slice(join(root, p.name).length)) });
        projects++;
      }
      for (const f of ['client-names.txt', 'settings.json']) if (existsSync(join(workspace, '.studio', f))) { mkdirSync(join(dest, 'workspace', '.studio'), { recursive: true }); copyFileSync(join(workspace, '.studio', f), join(dest, 'workspace', '.studio', f)); }
      items.push('workspace');
    }
    const facts = dbFacts(join(dest, 'studio.db'));
    if (facts.integrity !== 'ok') throw new Error(`備份的資料庫沒有通過 integrity_check：${facts.integrity}`);
    const manifest = { at: now(), from: dataDir, items, db: { sha256: sha256(join(dest, 'studio.db')), ...facts }, attachments: { linked, copied }, ...(workspace ? { workspace, projects } : {}) };
    writeFileSync(join(dest, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    log(`備份完成：${dest}（元件 ${facts.parts}、附件 ${linked + copied}（新複製 ${copied}）${workspace ? `、專案 ${projects}` : ''}）`);
    // 只留最新 keep 份
    const pruned = [];
    if (keep > 0) for (const b of listBackups(out).slice(keep)) { rmSync(b.path, { recursive: true, force: true }); pruned.push(b.name); }
    if (pruned.length) log(`刪除舊備份：${pruned.join('、')}`);
    return { ...manifest, path: dest, pruned };
  } catch (e) { rmSync(dest, { recursive: true, force: true }); throw e; }
}

// 還原到一個資料夾（要是空的，或 force）；檢查資料庫雜湊與 integrity_check。回傳 { to, db: facts, workspace? }
export function restoreData(backup, to, { force = false, log = () => {} } = {}) {
  const m = readJson(join(backup, 'manifest.json'), null);
  if (!m) throw new Error(`不是備份資料夾（沒有 manifest.json）：${backup}`);
  if (sha256(join(backup, 'studio.db')) !== m.db.sha256) throw new Error('備份的資料庫雜湊和 manifest 不同：檔案可能損壞');
  if (existsSync(to) && readdirSync(to).length && !force) throw new Error(`還原的目標資料夾不是空的：${to}（確定要覆蓋加 --force；伺服器開著時不要覆蓋它正在用的資料夾）`);
  mkdirSync(to, { recursive: true });
  for (const item of m.items.filter(i => i !== 'workspace')) cpSync(join(backup, item), join(to, item), { recursive: true });
  const facts = dbFacts(join(to, 'studio.db'));
  if (facts.integrity !== 'ok') throw new Error(`還原後的資料庫沒有通過 integrity_check：${facts.integrity}`);
  // 附件：資料庫記的每個 SHA-256 都要找得到檔
  const db = new DatabaseSync(join(to, 'studio.db'), { readOnly: true });
  let missing = [];
  try { missing = db.prepare('SELECT DISTINCT sha256 FROM files WHERE sha256 IS NOT NULL').all().map(r => r.sha256).filter(s => !existsSync(join(to, 'files', s))); } catch { /* 沒有 files 表 */ } finally { db.close(); }
  if (missing.length) throw new Error(`還原後缺 ${missing.length} 個附件檔：${missing.slice(0, 3).join('、')}`);
  log(`還原完成：${to}（元件 ${facts.parts}、附件 ${facts.files}）${m.items.includes('workspace') ? `；工作區的專案在 ${join(backup, 'workspace')}，要用時整個資料夾搬回工作區` : ''}`);
  if (m.items.includes('secrets.json')) log('注意：secrets.json 是 DPAPI 加密，只有原本的 Windows 使用者解得開；換機器或換帳號要重新設定 API 金鑰');
  return { to, db: facts, ...(m.items.includes('workspace') ? { workspace: join(backup, 'workspace') } : {}) };
}

