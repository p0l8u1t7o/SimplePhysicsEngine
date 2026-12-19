// 機構模組檢查（core 1.26.0，內部產品化 D1）：每個登記在 core/modules/index.js 的模組，
//   1. 契約：meta 與 create 回傳的 root、介面埠、動作、BOM、電控格式（contract.js 的 validateModule）
//   2. 規格系列：預設參數與每個系列的端點（值、清單每一項、範圍的最小與最大）都建得出來，判定和系列一致
//   3. 決定性：同一組參數建兩次，介面埠、動作時間、BOM、電控逐項相同
//   4. 全場檢查：狀態從最小走到最大，會動零件干涉、重合面閃爍（模組 meta.verify.allow 只在模組內部放行）
// 還沒有模組時照常通過。BOM 的元件編號是否存在於元件庫，等 D3 模組主檔再查（這裡只查格式）。
//   node --import ./tools/register.mjs verify/modules.mjs      （在 core 資料夾）
import './dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODULES } from '../modules/index.js';
import { MODELS } from '../models/index.js';
import { validateModule, seriesCheck, moduleDefaults } from '../modules/contract.js';
import { verifyScene } from './scene.mjs';

// 要建的參數組：預設＋每個系列的端點（沒列在系列裡的參數用預設值）
export function paramSets(meta) {
  const base = moduleDefaults(meta), out = [{ label: '預設', params: base }];
  for (const s of meta.series || []) {
    const ends = Object.entries(s.params || {}).map(([k, r]) => [k, Array.isArray(r) ? r : r && typeof r === 'object' ? [r.min, r.max] : [r]]);
    const n = Math.max(1, ...ends.map(([, v]) => v.length));
    for (let i = 0; i < n; i++) out.push({ label: `${s.name}#${i + 1}`, series: s.name, params: { ...base, ...Object.fromEntries(ends.map(([k, v]) => [k, v[Math.min(i, v.length - 1)]])) } });
  }
  return out;
}

const pure = inst => JSON.stringify({ ports: inst.ports, actions: Object.fromEntries(Object.entries(inst.actions || {}).map(([k, a]) => [k, { T: a.T, note: a.note }])), bom: inst.bom, electrical: inst.electrical });

export function checkModule(mod, { modelIds = MODELS.map(m => m.meta.id) } = {}) {
  const meta = mod.meta, row = { id: meta.id, name: meta.name, maturity: meta.maturity, ok: true, errors: [], sets: [] };
  row.errors.push(...validateModule(mod, null, { modelIds }));
  for (const ps of paramSets(meta)) {
    const set = { label: ps.label };
    try {
      const inst = mod.create({ ...ps.params }), errs = validateModule(mod, inst, { modelIds });
      if (ps.series) { const s = seriesCheck(meta, ps.params); if (s.inSeries === false) errs.push(`系列 ${ps.series} 的端點被判成超出系列（${s.outside.join('、')}）`); }
      if (pure(inst) !== pure(mod.create({ ...ps.params }))) errs.push('同一組參數建兩次，介面埠、動作、BOM 或電控不同（不是決定性）');
      const scene = new THREE.Scene(); scene.add(inst.root);
      const states = Object.entries(meta.states || {});
      const project = {
        total: 1,
        apply(t) { if (inst.set) inst.set(Object.fromEntries(states.map(([k, s]) => [k, s.min + (s.max - s.min) * t]))); },
        verify: { dt: .02 },
      };
      const r = verifyScene(project, scene, { probes: 20, zfightTimes: 5 });
      Object.assign(set, { meshes: r.meshes, dynamic: r.dynamic, zfight: r.zfight, static: r.static });
      if (!r.ok) errs.push(`全場檢查：干涉 ${r.dynamic.length}、靜態 ${r.static.length}、重合面 ${r.zfight.length}`);
      set.errors = errs;
    } catch (e) { set.errors = [String(e.stack || e).split('\n').slice(0, 3).join(' | ')]; }
    row.sets.push(set);
  }
  row.ok = !row.errors.length && row.sets.every(s => !s.errors.length);
  return row;
}

const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const results = MODULES.map(m => checkModule(m));
  for (const row of results) {
    console.log(`${row.ok ? '✓' : '✗'} ${row.id}（${row.name}，${row.maturity}）：${row.sets.length} 組參數`);
    for (const e of row.errors) console.log('   ', e);
    for (const s of row.sets) for (const e of s.errors) console.log(`    [${s.label}] ${e}`);
  }
  if (!results.length) console.log('✓ 還沒有登記的機構模組（core/modules/index.js）');
  mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../review/modules.json', import.meta.url), JSON.stringify(results, null, 2));
  process.exit(results.every(r => r.ok) ? 0 : 1);
}
