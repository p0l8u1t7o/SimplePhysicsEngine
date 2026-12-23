// 逐層干涉與可達：動畫只示範 L9～L12，這裡把示範的 4 台換到其他樓層（含低樓層的插入 NG），手臂動作整段做場景干涉檢查。
//   node --import ../../core/tools/register.mjs tools/levels.mjs            三種組合 × 8 組樓層，結果寫進 review/levels.json
//   node --import ../../core/tools/register.mjs tools/levels.mjs A 2U NG1   只跑一組（給子行程用，也可以單獨查）
// 取樣：手臂每走 50 mm、夾具任一動作走 15%、或最久 2 s 取一次。A 站升降、台車、人員、拖板車、第二座機櫃和手臂走的路徑無關，
//   已由 core 的 scene 檢查涵蓋，這裡略過。
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { execFile } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const COMBOS = [['A', '2U'], ['B', '2U'], ['A', '1U']];
// n＝正常插 Ln、L(n+1)、L(n+3)，插入 NG 在 L(n+2)；NGk＝插入 NG 在 Lk。每組隔 3 層：最後一台拉完中軌回待命位，不經過 B2，所以要重疊才查得到每一層回 B2
const GROUPS = ['1', '4', '7', '10', '13', '15', 'NG1', 'NG2'];
const STEP = 50, FAR = new Set(['floor area', 'estops', 'cart dock', 'carts', 'pallet jack cell', 'lift', 'operator', 'rack 2']);
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

async function one(rack, server, mode) {
  const { verifyScene } = await import('@core/verify/scene.mjs');
  const S = await import('../web/js/sequence.js'), ng = /^NG(\d+)$/.exec(mode), n = ng ? +ng[1] : +mode;
  // NGk：前面兩台放 L17、L18，第 2 台完成後改拉 Lk 中軌（上機是由下往上，Lk 上方不能先有伺服器）
  const lv = ng ? [17, 18, n, n + 1] : [n, n + 1, n + 2, n + 3];
  S.SERVERS.filter(s => s.level).forEach((s, i) => { s.level = lv[i]; });
  if (ng) S.SERVERS[1].nextPull = n;
  S.RACK_LOADED.splice(0, 99, ...range(1, n - 1)); S.LATER.splice(0, 99, ...(ng ? [] : range(n + 4, 18)));
  const { createProject } = await import('../web/js/project.js');
  const scene = new THREE.Scene(), p = await createProject({ scene, headless: true, rack, server, physics: false });
  const KEYS = ['slide', 'beam', 'clamp', 'claw', 'pull', 'hook'], times = [];
  for (let t = 0, last = null; t <= p.seq.cEnd; t += .02) {
    const q = p.timeline.sample(t).robot;
    if (last && t - last.t < 2 && Math.hypot(q.tx - last.tx, q.ty - last.ty, q.tz - last.tz) < STEP && KEYS.every(k => Math.abs(q[k] - last[k]) < .15) && Math.abs(q.closer - last.closer) < 15) continue;
    last = { ...q, t }; times.push(t);
  }
  // verifyScene 用固定間隔取樣：把「第幾個取樣點」當成時間交給它，回報時再換回秒
  const at = i => times[Math.min(times.length - 1, Math.max(0, Math.round(i)))], skip = p.verify.skip;
  const view = { ...p, total: times.length - 1, apply: i => p.apply(at(i)), verify: { ...p.verify, dt: 1, skip: o => FAR.has(o.name) || !!skip?.(o) } };
  const r = verifyScene(view, scene, { strict: true, zfightTimes: 1, probes: Math.min(400, times.length) });
  const reach = p.seq.poses.filter(o => o.err.position > .5 || o.err.angle > .05).map(o => `${o.action}：姿態誤差 ${o.err.position.toFixed(1)} mm／${o.err.angle.toFixed(2)}°`);
  const hits = [...r.dynamic.map(d => `${at(d.first).toFixed(1)} s ${d.a} ✕ ${d.b}：${d.worst} mm`), ...r.static.map(d => `固定件 ${d.a} ✕ ${d.b}：${d.worst} mm`)];
  return { samples: times.length, reach, hits };
}

const [rack, server, mode] = process.argv.slice(2);
if (mode) {
  const r = await one(rack, server, mode); process.stdout.write('\n@@' + JSON.stringify(r) + '\n');
} else {
  const self = fileURLToPath(import.meta.url), reg = new URL('../../../core/tools/register.mjs', import.meta.url).href;
  const jobs = COMBOS.flatMap(([a, b]) => GROUPS.map(g => [a, b, g])), out = {}, failures = [];
  const run = job => new Promise(done => execFile(process.execPath, ['--import', reg, self, ...job], { maxBuffer: 1 << 26 }, (e, so) => {
    const key = `Type ${job[0]}・${job[1]}・${job[2].startsWith('NG') ? `插入 NG 在 L${job[2].slice(2)}` : `L${job[2]}～L${+job[2] + 3}`}`, line = so.split('\n').find(l => l.startsWith('@@'));
    if (!line) failures.push(`${key}：檢查沒有跑完（${String(e?.message ?? '').split('\n')[0]}）`);
    else { const r = JSON.parse(line.slice(2)); out[key] = { samples: r.samples, reach: r.reach.length, hits: r.hits.length }; failures.push(...[...r.reach, ...r.hits.slice(0, 12)].map(x => `${key}：${x}`)); }
    done();
  }));
  const next = async () => { for (let j; (j = jobs.shift());) await run(j); };
  await Promise.all([next(), next()]);                            // 同時最多 2 個，避免佔滿整機
  const groups = Object.fromEntries(Object.keys(out).sort().map(k => [k, out[k]])), result = { ok: !failures.length, failures, groups };
  mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../review/levels.json', import.meta.url), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 1));
  process.exit(result.ok ? 0 : 1);
}
