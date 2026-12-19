// CI 的快速檢查入口：依這次改到的檔案決定要跑哪些站（GitHub Actions 的 pages.yml 用）。
//   node core/tools/ci-check.mjs --base <commit> (--core-only | --shard i/n)
// 規則（和 base 的差異）：
//   - 只改 project-site/<站>/ → 只跑那些站（--shard 時在改到的站裡輪流分組；這組分不到站就略過）；core 本身的檢查略過
//   - 改到其他地方（core/、tools/、.github/、scripts/、根目錄文件與設定）→ 全部站＋core 本身（和沒有 --base 時一樣）
//   - 沒給 --base、base 是全 0（新分支第一次推送）或 git diff 失敗 → 全部
// --dry-run 只印出判斷結果、不執行檢查；--head <commit> 換掉比對終點（預設 HEAD，測試規則用）。
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO, pickProjects } from './projects.mjs';

const argv = process.argv.slice(2);
const arg = k => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const base = arg('--base'), head = arg('--head') || 'HEAD', shardArg = arg('--shard'), coreOnly = argv.includes('--core-only'), dry = argv.includes('--dry-run');
if (!coreOnly && !shardArg) { console.error('用法：ci-check.mjs --base <commit> (--core-only | --shard i/n) [--dry-run]'); process.exit(2); }

function changedFiles(baseRef) {
  if (!baseRef || /^0+$/.test(baseRef)) return null;
  const r = spawnSync('git', ['diff', '--name-only', '-z', `${baseRef}...${head}`], { cwd: REPO, encoding: 'utf8' });
  if (r.status !== 0) return null;
  return r.stdout.split('\0').filter(Boolean);
}

// 改到的站名（資料夾名稱）；有站以外的改動時回傳 null＝全部
function selectSites(files) {
  if (!files) return null;
  const sites = new Set();
  for (const f of files) {
    const m = /^project-site\/([^/]+)\//.exec(f);
    if (m) sites.add(m[1]);
    else if (!f.startsWith('studio/')) return null;      // studio/ 不影響網站與檢查（pages.yml 也不為它觸發）
  }
  return [...sites];
}

const files = changedFiles(base), picked = selectSites(files);
const all = picked === null;
let checkArgs;
if (coreOnly) checkArgs = all ? ['--core-only'] : null;
else {
  const [k, n] = shardArg.split('/').map(Number);
  if (all) checkArgs = ['--shard', shardArg];
  else {
    const known = new Set(pickProjects([]).map(p => p.id));
    const mine = picked.filter(s => known.has(s)).sort().filter((_, i) => i % n === k - 1);   // 刪掉的站不在清單裡
    checkArgs = mine.length ? mine : null;
  }
}
console.log(`改動：${files ? `${files.length} 個檔` : '無法比對（全部跑）'}；${all ? '有站以外的改動或無法比對 → 全部' : `只改到站：${picked.join('、') || '（沒有）'}`}`);
if (!checkArgs) { console.log(`這組（${coreOnly ? 'core 本身' : '--shard ' + shardArg}）沒有要跑的檢查，略過`); process.exit(0); }
console.log(`執行：check.mjs --quick ${checkArgs.map(a => a.includes(' ') ? `"${a}"` : a).join(' ')}`);
if (dry) process.exit(0);
const r = spawnSync(process.execPath, [join(REPO, 'core', 'tools', 'check.mjs'), '--quick', ...checkArgs], { cwd: REPO, stdio: 'inherit' });
process.exit(r.status ?? 1);
