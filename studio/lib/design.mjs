// 設計資料 → 電路圖、I/O 表、成本表（平台升級 W42）：站的 web/machine.json 有電控裝置（devices）時，這三樣都從它產生。
//   designOf(J)                  讀設計資料；沒有檔案、或還沒寫 devices 時回傳 null（照舊用第二段的 segment2.json）
//   designCheck(m, …)            設計資料自己的漏接、和成本表的差異、和已產生的電路圖資料是不是同一份內容
//   applyBom(db, project, m)     把差異補進平台的成本表：只加缺的行、改數量；單價、供應商、等級與說明留在平台，不會刪行
import { join } from 'node:path';
import { readJson, sha1 } from './util.mjs';
import { electricalPlan, bomOf, compareBom, checkElectrical } from '../../core/machine/electrical.js';
import { MACHINE } from './machine.mjs';

export { bomOf, compareBom };
export function designOf(J) { const m = readJson(join(J.dir, ...MACHINE.split('/')), null); return m?.devices?.length ? m : null; }
/** 電控內容的雜湊：位置、動作以外的改動（版本號、排版）不影響，用來判斷電路圖是不是最新的 */
export const planHash = m => sha1(JSON.stringify(electricalPlan(m)));
/** 電路圖資料的來源，格式和第二段的 segment2.json 相同，另外帶 design.hash */
export function designPlan(m) { const p = electricalPlan(m); p.electrical.design.hash = planHash(m); return p; }

// 電路圖資料和設計資料是同一份內容：雜湊之外也逐筆比 I/O、裝置、接線，手動改過 circuit-data.json 也看得出來
function sameCircuit(m, c) {
  const e = designPlan(m).electrical, io = l => JSON.stringify((l || []).map(o => [o.signal, o.function, o.device, o.to]));
  return JSON.stringify(c.design) === JSON.stringify(e.design) && io(c.io) === io(e.io);
}

/** 回傳 [{ id, topic, level, message }]，和 solution.mjs 的 checkSolution 同一種寫法 */
export function designCheck(m, { lines = null, circuit = null } = {}) {
  const out = checkElectrical(m).map(x => ({ id: `design:${x.id}`, topic: '設計資料', level: 'warn', message: `${x.id}：${x.message}` }));
  if (lines) for (const d of compareBom(bomOf(m).rows, lines)) out.push({ id: `design-bom:${d.key}`, topic: '設計資料 ↔ 成本表', level: 'warn', message: d.message });
  if (!circuit) out.push({ id: 'design-circuit', topic: '設計資料 ↔ 電路圖', level: 'info', message: '還沒有由設計資料產生電路圖與 I/O 表（vs3d circuit）' });
  else if (!sameCircuit(m, circuit)) out.push({ id: 'design-circuit', topic: '設計資料 ↔ 電路圖', level: 'warn', message: circuit.design ? '設計資料在產生電路圖之後改過，或電路圖資料被手動改過，要重產（vs3d circuit）' : '目前的電路圖不是由設計資料產生的，要重產（vs3d circuit）' });
  return out;
}

/**
 * 補進平台的成本表。apply = false 只列出會做什麼。
 * @returns { actions: [{ kind: 'add'|'qty', message }], manual: [訊息], snapshot }  manual 是要人決定的（成本表多出來的行、同一元件分好幾行）
 */
export function applyBom(db, project, m, { apply = false } = {}) {
  const { rows, missing } = bomOf(m), cur = db.bom.get(project), lines = cur?.lines || [], actions = [], todo = [];
  const manual = missing.map(id => `${id} 沒有元件編號也沒有品名，無法列進成本表`);
  for (const d of compareBom(rows, lines)) {
    const r = rows.find(x => x.key === d.key);
    if (d.kind === 'missing') {
      if (r.part && !db.findByCode(r.part)) { manual.push(`元件庫沒有 ${r.part}（${r.name}），先建元件再補`); continue; }
      actions.push({ kind: 'add', message: `加一行「${r.name}」${r.part ? `（${r.part}）` : '（客製件，單價待填）'} ×${r.qty}` });
      todo.push(() => db.bom.addItem(project, { ...(r.part ? { part: r.part } : { name: r.name }), qty: r.qty, no_scene: !r.scene, note: '由設計資料加入' }));
    } else if (d.kind === 'qty') {
      const hit = lines.filter(l => !l.labor && (r.part ? l.code === r.part : !l.code && l.name === r.key));
      if (hit.length > 1) { manual.push(`${d.message}；分在 ${hit.length} 行，請自己決定改哪一行`); continue; }
      actions.push({ kind: 'qty', message: `「${r.name}」數量 ${d.have} → ${d.want}` });
      todo.push(() => db.bom.updateItem(hit[0].id, { qty: d.want }));
    } else manual.push(d.message);
  }
  let snapshot = null;
  if (apply && todo.length) { if (cur) snapshot = db.bom.snapshot(project, { name: `設計資料第 ${m.rev} 版套用前`, note: `套用 ${todo.length} 項之前自動保存` }); for (const f of todo) f(); }
  return { actions, manual, snapshot };
}
