// 內部產品化 A2：部署版的建置（studio/tools/build-deploy.mjs）與資料資料夾（APP_DATA_DIR）。
//   安裝包、Windows 服務、遠端支援與網頁升級等 deploy-kit 範本到位後再接；這裡驗證不靠範本的部分。
//   node --test studio/test/deploy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { STUDIO } from '../lib/util.mjs';

const nodeEval = (code, env) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: STUDIO, encoding: 'utf8', env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VS3D_|APP_)/.test(k))), ...env } });

test('A2 資料資料夾：APP_DATA_DIR 有設時資料庫、帳號、金鑰、縮圖、工作區都在它底下；VS3D_DATA_DIR 優先；都沒有就是 studio/data', () => {
  const code = `const u = await import('./lib/util.mjs'), p = await import('./lib/partsdb.mjs'), t = await import('./lib/thumbs.mjs'), l = await import('./lib/lessons.mjs'), a = await import('./lib/agent-auth.mjs');
    console.log(JSON.stringify({ data: u.dataDir(), db: p.defaultPartsDb(), thumbs: t.thumbsDir(), lessons: l.lessonsFile(), home: a.agentHome('claude'), ws: u.defaultWorkspace() }));`;
  const base = join(tmpdir(), 'vs3d-appdata');
  let r = nodeEval(code, { APP_DATA_DIR: base }), o = JSON.parse(r.stdout);
  assert.equal(o.data, join(base, 'data'));
  for (const k of ['db', 'thumbs', 'lessons', 'home']) assert.ok(o[k].startsWith(join(base, 'data')), `${k}：${o[k]}`);
  assert.equal(o.ws, join(base, 'workspace'));
  r = nodeEval(code, { APP_DATA_DIR: base, VS3D_DATA_DIR: join(base, 'other') }); o = JSON.parse(r.stdout);
  assert.equal(o.db, join(base, 'other', 'studio.db'));
  r = nodeEval(code, {}); o = JSON.parse(r.stdout);
  assert.equal(o.data, join(STUDIO, 'data'));
});

test('A2 建置：暫存的 app 是部署版（edition.json、沒有 subscription.mjs、自我檢查過）、不含資料與測試、有檔案清單', { skip: !existsSync(join(STUDIO, 'ui', 'dist', 'index.html')) && '前端還沒建置' }, () => {
  const out = mkdtempSync(join(tmpdir(), 'vs3d-deploy-'));
  try {
    const r = spawnSync(process.execPath, [join(STUDIO, 'tools', 'build-deploy.mjs'), '--version', '1.2.3', '--out', out, '--skip-ui', '--no-node', '--no-sites', '--no-zip'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /##done /); assert.match(r.stdout, /版本別：部署版/);
    const app = join(out, '1.2.3', 'app');
    assert.deepEqual(JSON.parse(readFileSync(join(app, 'studio', 'edition.json'), 'utf8')), { edition: 'deploy' });
    assert.ok(!existsSync(join(app, 'studio', 'lib', 'subscription.mjs')));
    for (const p of ['studio/data', 'studio/test', 'studio/ui/node_modules', 'core/review', 'project-site', 'node']) assert.ok(!existsSync(join(app, p)), p);
    for (const p of ['studio/ui/dist/index.html', 'core/VERSION', 'tools/circuit-drawings/render.py', 'tools/mech/mech.mjs', 'tools/optics-rt/optics-rt.mjs', 'studio/bench/cases/press-fit.json', 'start-studio.cmd', 'version.json']) assert.ok(existsSync(join(app, p)), p);
    const v = JSON.parse(readFileSync(join(app, 'version.json'), 'utf8'));
    assert.equal(v.version, '1.2.3'); assert.equal(v.product, '3D-Studio'); assert.equal(v.node, null);
    const list = JSON.parse(readFileSync(join(out, '1.2.3', 'files.json'), 'utf8'));
    assert.ok(list.files.length > 300 && list.files.every(f => /^app\//.test(f.path) && /^[0-9a-f]{64}$/.test(f.sha256)));
    // 版本格式不對就停
    const bad = spawnSync(process.execPath, [join(STUDIO, 'tools', 'build-deploy.mjs'), '--version', 'v1', '--out', out, '--skip-ui'], { encoding: 'utf8' });
    assert.equal(bad.status, 1); assert.match(bad.stdout, /##error 版本要是 X\.Y\.Z/);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
