// 靜態 import 檢查：本機開得起來、發布後卻是 404 的引用要擋（2026-12-23 軍規站的公開網頁就是這樣壞的）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkProject, checkCorePages } from '../check-imports.mjs';

function site(main) {
  const web = mkdtempSync(join(tmpdir(), 'imports-')); mkdirSync(join(web, 'js'));
  writeFileSync(join(web, 'index.html'), '<script type="importmap">{"imports":{"three":"../core/vendor/three.module.js","three/addons/":"../core/vendor/addons/","@core/":"../core/"}}</script><script type="module" src="js/main.js"></script>');
  writeFileSync(join(web, 'js', 'main.js'), main);
  try { return checkProject({ id: 'demo', web }).missing; } finally { rmSync(web, { recursive: true, force: true }); }
}

test('引用不隨網站發布的 core 資料夾要擋', () => {
  for (const f of ['verify/scene.mjs', 'tools/projects.mjs']) {
    const m = site(`import * as x from '@core/${f}';\n`);
    assert.ok(m.some(s => s.includes(`/core/${f}`) && s.includes('不隨網站發布')), `${f}：${m}`);
  }
});
test('一般共用模組、即時干涉、動態載入的編輯器都可以引用', () => {
  assert.deepEqual(site("import { obb, gap } from '@core/geom/obb.js';\nimport '@core/twin/collisions.js';\nconst ed = await import('@core/edit/editor.js');\n"), []);
});
test('core 會發布的頁面都查得到，而且沒有缺檔', () => {
  const r = checkCorePages(), ids = r.map(p => p.id);
  for (const id of ['core/catalog/index.html', 'core/examples/physics/index.html', 'core/optics/view.html']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.some(id => /template|\/test\//.test(id)), ids.join());
  assert.deepEqual(r.flatMap(p => p.missing), []);
  assert.ok(r.every(p => p.modules > 0), JSON.stringify(r));
});
