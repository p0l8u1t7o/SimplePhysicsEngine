// 用另一份設計資料試算一站（平台升級 W35、W36）：不改站的檔案，也不寫 review。
//   node core/tools/machine-eval.mjs <站的資料夾> [--models] < machine.json      沒有給內容（空的 stdin）就用站裡的 web/machine.json；--models 多回傳可以新增的共用模型 [{ id, name, params: [名稱] }]
// 輸出一行 EVAL {…}：{ rev, params: { 項目: { 參數: 範圍與名稱 } }, recipes: [{ id, name, total, ct, bottleneck, util, steps, problems: [{ where, message }], layout: [沒過的空間檢核] }], bom: [成本表該有的列], missing, electrical: [漏接], wired: 有沒有做電控, ports: [可以當檢測面的介面埠：{ ref, item, name, port, kind, pos }], error? }
// 只做編譯與空間檢核；干涉、扭矩等完整檢查仍要跑 check.mjs。
import '../verify/dom-stub.mjs';
import * as mod from 'node:module';
import { resolve as loaderResolve } from './loader.mjs';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (typeof mod.registerHooks !== 'function') { console.error('需要 Node.js 22.15 以上'); process.exit(2); }
const dir = resolve(process.argv[2] || '.'), url = pathToFileURL(join(dir, 'web', 'machine.json')).href, given = readFileSync(0, 'utf8').trim();
mod.registerHooks({ resolve: loaderResolve, load: (u, c, next) => given && u.split('?')[0] === url ? { format: 'json', source: given, shortCircuit: true } : next(u, c) });

const print = o => console.log('EVAL ' + JSON.stringify(o)), log = console.log;
console.log = console.info = console.warn = () => { };                     // 站的程式印的東西不混進結果
let out;
try {
  const THREE = await import('three'), { cycleReport } = await import('../anim/cycle.js'), { bomOf, checkElectrical } = await import('../machine/electrical.js'), { validateMachine } = await import('../machine/schema.js');
  const m = JSON.parse(given || readFileSync(new URL(url), 'utf8')), v = validateMachine(m);
  if (!v.ok) throw Object.assign(new Error('設計資料不合格式'), { problems: v.errors });
  const name = s => m.stations?.find(x => x.id === s)?.name ?? m.stations?.[Number(s)]?.name ?? s;      // 站別有的寫編號、有的寫 id
  const { createProject } = await import(pathToFileURL(join(dir, 'web', 'js', 'project.js')).href), recipes = [], parts = new Map(), ports = [];
  for (const r of m.recipes?.length ? m.recipes : [{ id: null, name: '預設' }]) {
    const scene = new THREE.Scene(), p = await createProject({ scene, headless: true, strict: false, ...(r.id ? { recipe: r.id, mode: r.id } : {}) }), c = cycleReport(p);
    for (const it of p.items?.values?.() || []) if (it.meta?.params && Object.keys(it.meta.params).length) parts.set(it.id, it.meta.params);
    if (!recipes.length && p.items?.values) {           // 檢測面：不會動、朝上的埠，不含輸送的出入口。會換手的項目、工件、掛在會動的埠上的項目不列
      scene.updateMatrixWorld(true); const dir = new THREE.Vector3(), q = new THREE.Quaternion(), still = it => !it.holds && it.def?.type !== 'work' && (!it.def?.attach || (() => { const [a, b] = it.def.attach.to.split('.'), up = p.items.get(a); return !!up && up.ports.get(b)?.on === up.root && still(up); })());
      for (const it of p.items.values()) if (it.ports && it.def && still(it)) for (const x of it.ports.values()) {
        if (x.on !== it.root || x.kind.startsWith('flow') || x.dir[1] < .999 || dir.set(...x.dir).applyQuaternion(it.root.getWorldQuaternion(q)).y < .999) continue;
        ports.push({ ref: `${it.id}.${x.id}`, item: it.id, name: it.name, port: x.id, kind: x.kind, pos: new THREE.Vector3(...x.pos).applyMatrix4(it.root.matrixWorld).toArray().map(v => +v.toFixed(1)) });
      }
    }
    const ct = Number.isFinite(p.ct) ? p.ct : Number.isFinite(p.cycleTime) ? p.cycleTime : null;
    recipes.push({ id: r.id, name: r.name || r.id, total: +p.total.toFixed(3), ct: ct === null ? null : +ct.toFixed(3), bottleneck: name(c.bottleneck), util: c.stations[0]?.util ?? 0, steps: p.steps?.length ?? 0,
      problems: (p.problems || []).map(x => ({ where: x.where, message: x.message })), layout: (p.layoutChecks?.() || []).filter(x => !x.ok && x.name !== '每個步驟都做得到').map(x => ({ group: x.group || '', name: x.name, value: x.value === undefined ? '' : String(x.value).slice(0, 200) })) });
  }
  const params = Object.fromEntries([...parts].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).map(([k, x]) => [k, { label: x.label, unit: x.unit, min: x.min, max: x.max, value: x.value }]))]));
  const b = bomOf(m); out = { rev: m.rev, recipes, params, bom: b.rows, missing: b.missing, electrical: checkElectrical(m), wired: !!m.devices?.length, ports };
  if (process.argv.includes('--models')) { const { MODELS } = await import('../models/index.js'); out.models = MODELS.map(x => ({ id: x.meta.id, name: x.meta.name, params: Object.keys(x.meta.params || {}) })); }
} catch (e) { out = { error: String(e?.message || e), problems: (e?.problems ?? e?.details ?? []).slice(0, 20).map(x => ({ where: x.where, message: x.message })) }; }
console.log = log; print(out); process.exit(0);
