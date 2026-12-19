// 機構設計包（B6）在 studio 的接線：專案組成、第一段開發提示、子行程執行（站沒有資料模組時略過、不擋流程）
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { COMPONENTS, cleanComponents } from '../lib/assess.mjs';
import { TASK } from '../lib/prompts.mjs';
import { buildMech } from '../lib/mech.mjs';

test('專案組成有 mech，順序照 COMPONENTS', () => {
  assert.equal(COMPONENTS.mech, '機構設計包');
  assert.deepEqual(cleanComponents('mech,3d'), ['3d', 'mech']);
});

test('第一段開發提示：有 mech 才要寫 tools/mech-data.mjs', () => {
  assert.match(TASK.build({ components: ['3d', 'mech'] }), /tools\/mech-data\.mjs/);
  assert.doesNotMatch(TASK.build({ components: ['3d'] }), /mech-data/);
});

test('buildMech：站沒有資料模組時回 skipped', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-mech-'));
  try {
    writeFileSync(join(dir, 'project.json'), JSON.stringify({ title: 't', summary: '', coreVersion: '0.0.0' }));
    const logs = [], r = await buildMech({ dir }, { log: m => logs.push(m) });
    assert.equal(r.status, 'skipped');
    assert.match(logs.join('\n'), /機構設計包/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
