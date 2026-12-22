#!/usr/bin/env node
// 部署版的建置（內部產品化 A2）：建前端 → 暫存 app（只取 git 追蹤的檔）→ 寫 studio/edition.json → 刪 lib/subscription.mjs
//   → 在暫存的 app 裡跑 `vs3d edition` 自我檢查 → 寫 version.json 與檔案清單 → 壓成 zip。
//   node studio/tools/build-deploy.mjs [--version X.Y.Z] [--out 資料夾] [--skip-ui] [--no-sites] [--with-ffmpeg] [--no-node] [--no-zip]
//
// 產出（<out>/<版本>/）：
//   app/                         程式本體（升級時整個換掉；不含 studio/data/、node_modules、TEMP、各站 docs/）
//     studio/                    vs3d 與介面（ui/dist 已建好）、edition.json＝deploy、沒有 lib/subscription.mjs
//     core/                      內附的 core（工作區的 core 從這裡複製）
//     tools/circuit-drawings/    第二段的電路圖冊（B1；需要 Python 與 reportlab、pypdf，沒裝就略過該項產出）
//     tools/mech/                機構設計包（B6；需要 Python 與 build123d，沒裝就只寫資料、略過 STEP）
//     tools/optics-rt/           光學光線追蹤（W20；需要另外安裝 Python 套件，沒裝就退回近似影像）
//     tools/bin/                 ffmpeg、ffprobe（--with-ffmpeg 才帶，約 300 MB；沒帶時用 PATH 或 FFMPEG_PATH）
//     project-site/              本庫的站（git 追蹤的檔，不含 docs/），給代理當參考站（--no-sites 不帶）
//     node/node.exe              可攜式 Node（這台建置機的 node；--no-node 不帶，改用主機安裝的 Node 22.13 以上）
//     requirements.txt、version.json、start-studio.cmd
//   files.json                   每個檔的 SHA-256 與大小（之後的升級包驗證用）
//   3D-Studio-<版本>.zip
// 資料一律在 app 外：start-studio.cmd 與服務設定帶 APP_DATA_DIR（預設 %ProgramData%\3D-Studio），
//   資料庫、附件、帳號、金鑰在 <APP_DATA_DIR>\data，工作區在 <APP_DATA_DIR>\workspace（studio/lib/util.mjs 的 dataDir、defaultWorkspace），
//   所以換掉 app 資料夾（覆蓋安裝、升級）不會動到資料。
// 安裝包（Inno Setup）、Windows 服務（WinSW）、遠端支援與網頁升級照 deploy-kit 範本做，範本到位後再接（見 PENDING.md）。
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync, readFileSync, statSync, copyFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { STUDIO, REPO, git } from '../lib/util.mjs';

const PRODUCT = '3D-Studio';
const args = process.argv.slice(2), flag = f => args.includes(f), val = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const today = new Date(), version = val('--version', `${today.getFullYear()}.${today.getMonth() + 1}.${today.getDate()}`);
const step = (p, msg) => console.log(`##progress ${p} ${msg}`);
const fail = msg => { console.log(`##error ${msg}`); process.exit(1); };
if (!/^\d+\.\d+\.\d+$/.test(version)) fail(`版本要是 X.Y.Z：${version}`);

const out = resolve(val('--out', join(REPO, 'TEMP', 'deploy'))), dest = join(out, version), app = join(dest, 'app');

// ---------------------------------------------------------------- 環境檢查（缺的一次列完）
step(2, '檢查建置環境');
const problems = [];
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) problems.push(`Node.js 要 22.13 以上（元件資料庫用內建 node:sqlite），目前 ${process.versions.node}`);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
if (!flag('--skip-ui') && spawnSync(npm, ['--version'], { shell: process.platform === 'win32', windowsHide: true }).status !== 0) problems.push('找不到 npm（建前端要用；或加 --skip-ui 沿用已建好的 studio/ui/dist）');
if (flag('--skip-ui') && !existsSync(join(STUDIO, 'ui', 'dist', 'index.html'))) problems.push('studio/ui/dist 還沒建置（拿掉 --skip-ui）');
if (flag('--with-ffmpeg') && !existsSync(join(REPO, 'tools', 'bin', 'ffmpeg.exe'))) problems.push('tools/bin/ffmpeg.exe 不在（scripts\\setup.ps1 -Ffmpeg 下載）');
if (problems.length) fail(problems.join('；'));
const dirty = git(REPO, ['status', '--porcelain', '--', 'studio', 'core', 'tools/circuit-drawings', 'tools/mech', 'tools/optics-rt']).trim();
if (dirty) console.log(`! 有未提交的改動，打包的是工作目錄裡的版本：\n${dirty}`);

// ---------------------------------------------------------------- 前端
if (!flag('--skip-ui')) {
  step(10, '建置前端（studio/ui）');
  const r = spawnSync(npm, ['--prefix', join(STUDIO, 'ui'), 'run', 'build'], { stdio: 'inherit', shell: process.platform === 'win32', windowsHide: true });
  if (r.status !== 0) fail('前端建置失敗');
}

// ---------------------------------------------------------------- 暫存 app：只取 git 追蹤的檔（docs/、data/、node_modules、TEMP 都不會進來）
step(30, `暫存 app 到 ${app}`);
rmSync(dest, { recursive: true, force: true });
const areas = ['core', 'studio', 'tools/circuit-drawings', 'tools/mech', 'tools/optics-rt', 'requirements.txt', ...(flag('--no-sites') ? [] : ['project-site'])];
const tracked = git(REPO, ['ls-files', '-z', '--', ...areas]).split('\0').filter(Boolean)
  .filter(f => !/^studio\/(test|bench\/results)\//.test(f) && f !== 'studio/lib/subscription.mjs' && !/^studio\/data\//.test(f) && !/^core\/review\//.test(f) && existsSync(join(REPO, f)));
for (const f of tracked) { mkdirSync(dirname(join(app, f)), { recursive: true }); copyFileSync(join(REPO, f), join(app, f)); }
cpSync(join(STUDIO, 'ui', 'dist'), join(app, 'studio', 'ui', 'dist'), { recursive: true });
if (flag('--with-ffmpeg')) for (const b of ['ffmpeg.exe', 'ffprobe.exe']) if (existsSync(join(REPO, 'tools', 'bin', b))) { mkdirSync(join(app, 'tools', 'bin'), { recursive: true }); copyFileSync(join(REPO, 'tools', 'bin', b), join(app, 'tools', 'bin', b)); }
if (!flag('--no-node')) { mkdirSync(join(app, 'node'), { recursive: true }); copyFileSync(process.execPath, join(app, 'node', process.platform === 'win32' ? 'node.exe' : 'node')); }

// ---------------------------------------------------------------- 版本別：部署版，沒有訂閱帳號的程式
step(55, '寫入版本別（部署版）並移除訂閱帳號的程式');
writeFileSync(join(app, 'studio', 'edition.json'), JSON.stringify({ edition: 'deploy' }, null, 2) + '\n');
rmSync(join(app, 'studio', 'lib', 'subscription.mjs'), { force: true });
const commit = git(REPO, ['rev-parse', '--short', 'HEAD']).trim(), coreVersion = readFileSync(join(REPO, 'core', 'VERSION'), 'utf8').trim();
writeFileSync(join(app, 'version.json'), JSON.stringify({ product: PRODUCT, version, builtAt: new Date().toISOString(), commit, core: coreVersion, dirty: !!dirty, node: flag('--no-node') ? null : process.versions.node }, null, 2) + '\n');
writeFileSync(join(app, 'start-studio.cmd'), [
  '@echo off',
  'rem 3D工作室（部署版）手動啟動：資料在 APP_DATA_DIR（預設 %ProgramData%\\3D-Studio），不在程式資料夾裡',
  'rem 第一次用：node\\node.exe studio\\vs3d.mjs users add <帳號> --level admin --password <密碼>，再用 --host 0.0.0.0 與 --pfx 開放給區網',
  'setlocal',
  'if "%APP_DATA_DIR%"=="" set "APP_DATA_DIR=%ProgramData%\\3D-Studio"',
  'set "APP_INSTALL_DIR=%~dp0"',
  'set "NODE=%~dp0node\\node.exe"',
  'if not exist "%NODE%" set "NODE=node"',
  '"%NODE%" "%~dp0studio\\vs3d.mjs" ui --no-open %*',
  '',
].join('\r\n'));

// ---------------------------------------------------------------- 自我檢查：在暫存的 app 裡跑（不受這台機器的環境變數影響）
step(65, '自我檢查（vs3d edition、語法、介面設定）');
const nodeBin = flag('--no-node') ? process.execPath : join(app, 'node', process.platform === 'win32' ? 'node.exe' : 'node');
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VS3D_|APP_DATA_DIR|APP_INSTALL_DIR)/.test(k)));
const run = (...a) => spawnSync(nodeBin, a, { cwd: app, encoding: 'utf8', env: { ...cleanEnv, APP_DATA_DIR: join(dest, 'selftest-data') }, windowsHide: true });
let r = run(join(app, 'studio', 'vs3d.mjs'), 'edition');
if (r.status !== 0 || !/部署版/.test(r.stdout) || !/訂閱帳號功能：沒有/.test(r.stdout)) fail(`vs3d edition 沒過：\n${r.stdout}${r.stderr}`);
console.log(r.stdout.trim());
// 部署版的系統設定預設值：同時執行 2、只用 API 金鑰、規劃角色預設不上網；資料寫在 APP_DATA_DIR 而不是程式資料夾
r = run('--input-type=module', '-e', `
  const { systemDefaults } = await import(${JSON.stringify(pathToFileURL(join(app, 'studio', 'lib', 'settings.mjs')).href)});
  const { dataDir, defaultWorkspace } = await import(${JSON.stringify(pathToFileURL(join(app, 'studio', 'lib', 'util.mjs')).href)});
  const s = systemDefaults(); console.log(JSON.stringify({ parallel: s['queue.parallel'], claude: s['agents.auth.claude'], codex: s['agents.auth.codex'], web: s['web.planSearch'], dataDir: dataDir(), ws: defaultWorkspace() }));`);
// 介面的伺服器模組載得起來：打包清單漏了資料夾（例如 tools/ 底下新加的工具）時在這裡就停
{ const s = run('--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(join(app, 'studio', 'lib', 'server.mjs')).href)}); process.exit(0);`); if (s.status !== 0) fail(`介面的伺服器模組載入失敗（打包清單可能漏了檔案）：\n${s.stdout}${s.stderr}`); }
let facts; try { facts = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { fail(`讀不到部署版的設定：${r.stdout}${r.stderr}`); }
const expect = { parallel: 2, claude: 'apiKey', codex: 'apiKey', web: false };
for (const [k, v] of Object.entries(expect)) if (facts[k] !== v) fail(`部署版的預設值 ${k} 應該是 ${v}，實際 ${facts[k]}`);
if (!facts.dataDir.startsWith(join(dest, 'selftest-data')) || !facts.ws.startsWith(join(dest, 'selftest-data'))) fail(`資料或工作區沒有放在 APP_DATA_DIR：${facts.dataDir}、${facts.ws}`);
rmSync(join(dest, 'selftest-data'), { recursive: true, force: true });
if (existsSync(join(app, 'studio', 'data'))) fail('app 裡不能有 studio/data/');

// ---------------------------------------------------------------- 檔案清單與 zip
step(80, '寫檔案清單');
const list = [];
const walk = (d, base = '') => { for (const n of readdirSync(d).sort()) { const f = join(d, n), rel = base ? `${base}/${n}` : n; if (statSync(f).isDirectory()) walk(f, rel); else list.push(rel); } };
walk(app);
const files = list.map(rel => { const data = readFileSync(join(app, rel)); return { path: `app/${rel}`, sha256: createHash('sha256').update(data).digest('hex'), size: data.length }; });
writeFileSync(join(dest, 'files.json'), JSON.stringify({ format: 1, product: PRODUCT, version, createdAt: new Date().toISOString(), files }, null, 2) + '\n');
let zipFile = null;
if (!flag('--no-zip')) {
  step(90, '壓縮');
  const { writeZip } = await import(pathToFileURL(join(REPO, 'core', 'tools', 'zip.mjs')).href);
  zipFile = join(dest, `${PRODUCT}-${version}.zip`);
  writeZip(zipFile, [{ name: 'files.json', data: readFileSync(join(dest, 'files.json')) }, ...list.map(rel => ({ name: `app/${rel}`, data: readFileSync(join(app, rel)) }))]);
}
const mb = n => (n / 1048576).toFixed(1);
console.log(`✓ 部署版 ${version}：${files.length} 個檔、${mb(files.reduce((s, f) => s + f.size, 0))} MB${zipFile ? `；zip ${mb(statSync(zipFile).size)} MB` : ''}`);
console.log(`##done ${zipFile || app}`);

