// 設計資料範例的檢查（check.mjs 的 core · machine）：兩個配方各跑干涉與閃爍、倒序一致、手臂速度；
// 再到無頭瀏覽器編譯一次，步驟時間與每個零件的位置要和 Node 相同（差 ≤ 1e-6）。
//   node --import ./core/tools/register.mjs core/examples/machine/check.mjs [--no-browser]
import '../../verify/dom-stub.mjs';
import { createServer } from 'node:net';
import * as THREE from 'three';
import { verifyScene } from '../../verify/scene.mjs';
import { verifyDeterminism } from '../../verify/determinism.mjs';
import { verifyMotion } from '../../verify/motion.mjs';

const { createProject, RECIPES } = await import('./project.js'), { probe } = await import('./probe.js');
const fails = [], totals = [], TOL = 1e-6;
for (const { id } of RECIPES) {
  const scene = new THREE.Scene(), project = createProject({ scene, recipe: id }); totals.push(`${id} ${project.total.toFixed(2)} s`);
  for (const c of project.layoutChecks()) if (!c.ok) fails.push(`${id} ${c.name}：${c.value}`);
  const m = verifyMotion(project, scene, { gate: true }); if (!m.ok) fails.push(...m.failures.map(f => `${id} ${f}`));
  const s = verifyScene(project, scene); if (!s.ok) fails.push(`${id} 干涉 ${s.dynamic.length}＋${s.static.length}、重合面 ${s.zfight.length}：${[...s.dynamic, ...s.static, ...s.zfight].slice(0, 3).map(x => `${x.a} ↔ ${x.b}`).join('；')}`);
  const d = verifyDeterminism(project, scene); if (!d.ok) fails.push(`${id} 倒序不一致：${d.failures[0].object}`);
}
const same = (a, b) => {
  if (a.steps.length !== b.steps.length || a.pose.length !== b.pose.length) return Infinity;
  let max = Math.abs(a.total - b.total); a.steps.forEach((s, i) => { max = Math.max(max, s[0] === b.steps[i][0] ? 0 : Infinity, Math.abs(s[1] - b.steps[i][1]), Math.abs(s[2] - b.steps[i][2])); });
  a.pose.forEach((v, i) => { max = Math.max(max, Math.abs(v - b.pose[i])); }); return max;
};
let engine = '', worst = 0;
if (!process.argv.includes('--no-browser')) {
  const { startServer } = await import('../../tools/serve.mjs'), { openBrowser } = await import('../../tools/cdp.mjs');
  const port = await new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const server = await startServer({ port, quiet: true }), br = await openBrowser({ width: 1280, height: 720 });
  try {
    if (!await br.goto(`http://127.0.0.1:${port}/core/examples/machine/?pause`, '!!window.machineProbe', 120000)) fails.push('瀏覽器：頁面沒有載入完成');
    else {
      engine = (await br.send('Browser.getVersion')).result?.product || 'Chrome';
      for (const { id } of RECIPES) { const d = same(probe(id), await br.evaluate(`window.machineProbe(${JSON.stringify(id)})`)); worst = Math.max(worst, d); if (!(d <= TOL)) fails.push(`${id}：瀏覽器和 Node 的結果差 ${d}`); }
    }
    if (br.errors.length) fails.push(`瀏覽器錯誤：${br.errors.slice(0, 3).join('；')}`);
  } finally { await br.close(); server.close(); }
}
console.log(`${fails.length ? '✗' : '✓'} machine：${RECIPES.length} 個配方（${totals.join('、')}）干涉、倒序、手臂速度${engine ? `；Node（${process.version}）與 ${engine} 差 ${worst.toExponential(0)}` : ''}`);
for (const f of fails) console.log('   ' + f);
process.exit(fails.length ? 1 : 0);
