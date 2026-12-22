// 本專案自有檢查：製程上的規則寫在這裡；通用的干涉、閃爍、倒序一致由 core 統一檢查負責。每個配方都要編譯得過、每一步都做得到。
//   node --import ../../core/tools/register.mjs tools/verify.mjs
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createProject, RECIPES } from '../web/js/project.js';

const failures = [], totals = {};
for (const recipe of RECIPES.length ? RECIPES.map(r => r.id) : [undefined]) {
  try { const p = createProject({ scene: new THREE.Scene(), recipe }); totals[recipe || 'default'] = +p.total.toFixed(2); }
  catch (e) { failures.push(`${recipe || '預設'}：${e.message}`); }
}
const result = { ok: !failures.length, totals, failures };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
