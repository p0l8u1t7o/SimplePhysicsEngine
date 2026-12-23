// 物理適用性表（3D工作室內部產品化 B3，2026-12-19 拍板：新站必填、舊站不補）。
//   規劃角色在第一段提案時寫 .studio/plan/physics.json：七個項目每項寫用不用、原因（用的話寫怎麼做）；
//   新站（project.json 的 "strict": true）沒寫或寫不完整會退回；有評估＋成本的專案，提案確認時併進可行性分析（feasibility 的 data.physics）。
//   第一段完成後，app 讀站的 review/physics-checks.json、dynamics-checks.json，把有用到的項目的數字回填（比照排程節拍回填）。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from './util.mjs';

// [key, 名稱, 什麼時候要用, 用什麼做]
export const PHYSICS_ITEMS = [
  ['flow', '物料流', '輸送線上的工件間距、產能、堆料', 'core/physics 的 conveyors／spawners，analysis.flowStats'],
  ['drop', '掉落', '滑槽、落料、投料的落點與姿態', 'core/physics 的 drops／statics，analysis.landings'],
  ['pile', '堆積', '料箱堆積、隨機取料的可抓取件', 'core/physics 的 spawners，analysis.pileStats'],
  ['slip', '夾持滑移', '夾取或吸附在加減速時會不會滑', 'core/physics 的 grippers／holds，analysis.slip'],
  ['cable', '懸垂線', '拖鏈外的懸垂線、管線長度與下垂', 'core/physics/rope.js（XPBD 線材，physics 檢查看伸長率）'],
  ['fluid', '液體', '液面、晃動、灑出、填充', 'core/physics/fluid.js（PBF 粒子，physics 檢查看留在容器內的比例）'],
  ['torque', '手臂扭矩', '手臂搬重物、長工具、快速移動', 'verify.dynamics（MuJoCo 逆動力學，目前只有 VS-068 有參數；nachi-sra166 用 eng.mjs payload 算手腕靜態力矩與慣量）'],
];
const KEY = Object.fromEntries(PHYSICS_ITEMS.flatMap(([k, label]) => [[k, k], [label, k]]));
const LABEL = Object.fromEntries(PHYSICS_ITEMS.map(([k, label]) => [k, label]));
const text = v => v == null ? '' : String(v).trim();

export const physicsFile = J => join(J.plan, 'physics.json');
// physics.json 可以是陣列，或 { items: [...] }
export function readPhysicsTable(J) {
  if (!existsSync(physicsFile(J))) return null;
  const d = readJson(physicsFile(J), undefined);
  return Array.isArray(d) ? d : Array.isArray(d?.items) ? d.items : d === undefined ? undefined : d;
}

// 檢查表格：required（新站）時缺表或缺項是錯誤，否則只提醒
export function checkPhysicsTable(list, { required = false } = {}) {
  const errors = [], warnings = [], bad = required ? errors : warnings;
  if (list === null) { bad.push('沒有物理適用性表（.studio/plan/physics.json）：七個項目（' + PHYSICS_ITEMS.map(i => i[1]).join('、') + '）每項寫用不用與原因'); return { ok: !errors.length, errors, warnings }; }
  if (!Array.isArray(list)) { errors.push('physics.json 要是陣列：[{ "item": "物料流", "use": false, "reason": "…" }, …]'); return { ok: false, errors, warnings }; }
  const seen = new Set();
  list.forEach((x, i) => {
    const k = KEY[text(x?.item)], at = `physics.json 第 ${i + 1} 項${text(x?.item) ? `（${text(x.item)}）` : ''}`;
    if (!k) { errors.push(`${at}：item 只能是 ${PHYSICS_ITEMS.map(i => i[1]).join('、')}`); return; }
    if (seen.has(k)) errors.push(`${at}：重複`);
    seen.add(k);
    if (typeof x.use !== 'boolean') errors.push(`${at}：use 要是 true 或 false`);
    if (!text(x.reason)) errors.push(`${at}：要寫原因（用的話寫要看什麼數字，不用的話寫為什麼不需要）`);
  });
  const missing = PHYSICS_ITEMS.filter(([k]) => !seen.has(k)).map(i => i[1]);
  if (missing.length) bad.push(`物理適用性表缺少：${missing.join('、')}`);
  if (list.length && list.every(x => x?.use === false)) warnings.push('物理適用性表七項都不用：審查會核對每項的原因（有輸送、落料、料箱、夾取、懸垂線、液體或重負載手臂時通常至少有一項要用）');
  return { ok: !errors.length, errors, warnings };
}

// 正規化成七項（依固定順序，item 用中文名稱）；回填與簡報用
export function normalizePhysics(list) {
  if (!Array.isArray(list)) return [];
  const by = Object.fromEntries(list.filter(x => KEY[text(x?.item)]).map(x => [KEY[text(x.item)], x]));
  return PHYSICS_ITEMS.filter(([k]) => by[k]).map(([k]) => ({ ...by[k], item: LABEL[k] }));
}

// review JSON：單一方案是 { rows, applicable }，多方案是 { variants: [...] }
const runsOf = r => !r ? [] : Array.isArray(r.variants) ? r.variants : [r];

// 從站的檢查結果整理每個物理項目的數字（第一段完成後回填）：{ flow: '…', torque: '…' }；沒有對應結果的項目不出現
export function physicsResults(dir) {
  const out = {}, rv = f => readJson(join(dir, 'review', f), null);
  const ph = runsOf(rv('physics-checks.json')).filter(r => r.applicable !== false);
  const rows = ph.flatMap(r => (r.rows || []).map(x => ({ ...x, variant: runsOf(rv('physics-checks.json')).length > 1 ? r.variant : '' })));
  const tag = x => x.variant ? `[${x.variant}] ` : '';
  const rigid = rows.filter(x => (x.kind || 'rigid') === 'rigid');
  if (rigid.length) {
    const s = rigid.map(x => `${tag(x)}${x.name}：${x.bodies} 個物體、靜止穿透 ${x.rest} mm`).join('；');
    for (const k of ['flow', 'drop', 'pile', 'slip']) out[k] = `剛體烘焙 ${s}`;
  }
  const rope = rows.filter(x => x.kind === 'rope');
  if (rope.length) out.cable = rope.map(x => `${tag(x)}${x.name}：最大伸長 ${((x.stretch || 0) * 100).toFixed(1)}%`).join('；');
  const fluid = rows.filter(x => x.kind === 'fluid');
  if (fluid.length) out.fluid = fluid.map(x => `${tag(x)}${x.name}：${x.particles} 顆粒子、密度誤差 ${((x.density || 0) * 100).toFixed(1)}%${x.contained != null ? `、留在容器內 ${(x.contained * 100).toFixed(1)}%` : ''}`).join('；');
  const dynAll = runsOf(rv('dynamics-checks.json')), dyn = dynAll.filter(r => r.applicable !== false);
  const peaks = dyn.flatMap(r => (r.rows || []).filter(x => /峰值扭矩/.test(x.name)).map(x => ({ ...x, variant: dynAll.length > 1 ? r.variant : '', pct: +((String(x.note || '').match(/(\d+)% of/) || [])[1] || NaN) })));
  if (peaks.length) {
    const top = peaks.filter(p => Number.isFinite(p.pct)).sort((a, b) => b.pct - a.pct)[0] || peaks[0];
    const wrist = dyn.flatMap(r => (r.rows || []).filter(x => /負載力矩/.test(x.name)));
    out.torque = `峰值扭矩最高 ${tag(top)}${top.group ? top.group + ' ' : ''}${top.name} ${top.value} N·m${Number.isFinite(top.pct) ? `（額定的 ${top.pct}%）` : ''}${wrist.length ? `；手腕負載力矩${wrist.filter(w => !w.ok).length ? ` 有 ${wrist.filter(w => !w.ok).length} 項超過` : '都在容許內'}` : ''}`;
  }
  return out;
}

// 回填：表格每項加 result（有數字）或 missing（宣告要用、但 3D 沒有對應的烘焙或宣告）；回傳 { table, filled, missing }
export function backfillPhysics(list, results) {
  const table = normalizePhysics(list), filled = [], missing = [];
  for (const x of table) {
    const k = KEY[x.item];
    if (results[k]) { x.result = results[k]; if (x.use) filled.push(x.item); }
    else if (x.use) { x.result = '宣告要用，但 3D 沒有對應的烘焙或檢查宣告'; missing.push(x.item); }
    else delete x.result;
  }
  return { table, filled, missing };
}

// 寫回 .studio/plan/physics.json（保持陣列格式）
export const writePhysicsTable = (J, table) => writeJson(physicsFile(J), table);

// 提示用：表格格式說明
export const PHYSICS_PROMPT = `**\`.studio/plan/physics.json\`（物理適用性表，新站必填）**：下列七項每項都要列，寫用不用與原因（用的話寫要看什麼數字、用什麼做；不用的話寫為什麼不需要，不要一律填「不需要」）：

${PHYSICS_ITEMS.map(([, label, when, how]) => `- ${label}：${when}（${how}）`).join('\n')}

\`\`\`json
[{ "item": "物料流", "use": true, "reason": "輸送線每分鐘 30 件，要看間距與堆料" },
 { "item": "掉落", "use": false, "reason": "工件由手臂放到治具，沒有落料" }]
\`\`\`
`;
