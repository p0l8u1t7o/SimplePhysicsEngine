// 選用的 AOI 方案寫進設計資料（平台升級 W23）：相機、鏡頭、光源 → web/machine.json 的 items 與 optics，再把成本表的這幾行換成同一組元件。
//   placeState(J, db, project, id, …)   有沒有設計資料、可以放在哪裡（朝上的介面埠）、已經有的光學組、和方案哪裡不一樣
//   placeSetup(J, db, project, id, …)   放進去：先試算（位置與模型建得起來才寫），走一般的修改紀錄，可以在「編輯」分頁復原；dry 只列出會改什麼
//   opticsFindings(m, plan, lines)      場景（設計資料）、成本表、光學方案的元件編號是不是同一組，給方案資料一致性用
// 計算都在 core/machine/optics.js；沒有設計資料的專案維持原本的做法（選用只加成本表）。
import { getMachine, patchMachine, hasMachine } from './machine.mjs';
import { runEval } from './scenario.mjs';
import { diffMachine } from '../../core/machine/patch.js';
import { describeOps } from '../../core/machine/describe.js';
import { bomOf } from '../../core/machine/electrical.js';
import { placeOptics, opticsDiff, opticsParts, missingFor } from '../../core/machine/optics.js';

export const SECTION = 'AOI 視覺';
const KIND = { camera: '相機', lens: '鏡頭', light: '光源' };
const fail = (status, message, extra = {}) => { throw Object.assign(new Error(message), { status, ...extra }); };
/** 方案 → core/machine/optics.js 的 plan；規格每次由元件庫重新補，不用存檔時的舊結果 */
export function planOf(db, row) { const r = db.aoi.evaluate(row.data); return { name: row.name, status: r.status, setup: { ...r.setup, quantity: row.data.quantity }, parts: Object.fromEntries(Object.entries(r.parts).map(([k, p]) => [k, { code: p.code, name: p.name }])), wd: r.derived?.wd }; }
const rowOf = (db, project, id) => { const s = db.aoi.get(id); if (s.project !== String(project)) fail(404, '這個方案不是這個專案的'); return s; };

/** 場景、成本表、光學方案的元件編號比對；一致時是空的。只查光學的三樣，其他的由 design-bom 查 */
export function opticsFindings(m, plan, lines = null) {
  const out = [], add = (id, message) => out.push({ id: `optics:${id}`, topic: '光學方案 ↔ 設計資料', level: 'warn', message }), { group, diffs } = opticsDiff(m, plan);
  if (!group) { add('none', `選用的方案「${plan.name}」還沒放進設計資料（光學工作台的「放進 3D 設計」）`); return out; }
  diffs.forEach((d, i) => add(`${group}-${i + 1}`, `${group}　${d}`));
  if (lines) {
    const rows = bomOf(m).rows, codes = new Map((m.optics || []).flatMap(o => Object.entries(opticsParts(m, o)).filter(([, c]) => c).map(([k, c]) => [c, k])));
    for (const [code, k] of codes) {
      const want = rows.find(r => r.part === code)?.qty; if (!want) continue;            // 既有設備不列成本表
      const have = lines.filter(l => l.code === code).reduce((a, l) => a + Number(l.qty), 0);
      if (have !== want) add(`bom-${code}`, `${KIND[k]} ${code}：設計資料 ×${want}，成本表${have ? ` ×${have}` : '沒有'}`);
    }
    const now = new Set(Object.values(plan.parts).map(p => p.code));                       // 剛選用、還沒放進設計的不算舊的
    for (const l of stale(m, lines)) if (!now.has(l.code)) add(`bom-${l.code}`, `成本表 ${l.line}「${l.name}」（${l.code}）是之前選用的方案加的，設計資料已經沒有用到`);
  }
  return out;
}
// 由「選用」加進成本表、現在設計資料沒有用到的行；人自己加的行不算
const stale = (m, lines) => { const used = new Set(bomOf(m).rows.map(r => r.part)); return lines.filter(l => l.section === SECTION && /^AOI 方案「/.test(l.reason || '') && l.code && !used.has(l.code)); };

export async function placeState(J, db, project, id, { core } = {}) {
  const row = rowOf(db, project, id); if (!hasMachine(J)) return { has: false };
  const plan = planOf(db, row), { machine, rev, ok, errors, readOnly } = getMachine(J), ev = ok ? await runEval(core, J.dir, machine) : { error: errors[0]?.message };
  return { has: true, rev, readOnly, missing: missingFor(plan), error: ev.error || '', ports: ev.ports || [], groups: (machine.optics || []).map(o => ({ id: o.id, name: o.name || o.id, ...opticsParts(machine, o) })),
    findings: opticsFindings(machine, plan, db.bom.get(project)?.lines ?? []), placed: !!machine.optics?.length };
}

// 成本表：設計資料用到的這幾個編號補上或改數量；之前選用、現在沒用到的行拿掉。先存快照
function syncBom(db, project, m, plan, apply) {
  const lines = db.bom.get(project)?.lines || [], rows = bomOf(m).rows, codes = Object.entries(plan.parts), acts = [], todo = [];
  let n = lines.filter(l => /^V-\d+$/.test(l.line)).length;
  for (const [k, p] of codes) {
    const want = rows.find(r => r.part === p.code)?.qty, hit = lines.filter(l => l.code === p.code), have = hit.reduce((a, l) => a + Number(l.qty), 0); if (!want || have === want) continue;
    if (!hit.length) { acts.push(`成本表加「${p.name}」（${p.code}）×${want}`); todo.push(() => db.bom.addItem(project, { part: p.code, qty: want, line: `V-${String(++n).padStart(2, '0')}`, section: SECTION, reason: `AOI 方案「${plan.name}」的${KIND[k]}` })); }
    else if (hit.length === 1) { acts.push(`成本表「${p.name}」數量 ${have} → ${want}`); todo.push(() => db.bom.updateItem(hit[0].id, { qty: want })); }
    else acts.push(`成本表「${p.name}」分成 ${hit.length} 行，數量合計 ${have}、設計要 ${want}，請自己決定改哪一行`);
  }
  for (const l of stale(m, lines)) if (!codes.some(([, p]) => p.code === l.code)) { acts.push(`成本表拿掉「${l.name}」（${l.code}）：之前選用的方案加的，現在沒有用到`); todo.push(() => db.bom.deleteItem(l.id)); }
  if (!apply || !todo.length) return { acts, snapshot: null };
  const snapshot = lines.length ? db.bom.snapshot(project, { name: `放進「${plan.name}」之前`, note: `更新 ${todo.length} 行之前自動保存` }) : null; for (const f of todo) f();
  return { acts, snapshot };
}

/** o：{ at, base, dry, core, by, busy, names, touch }；busy 可以是函式：試算要幾秒，寫檔前會再查一次；touch 包住寫檔的那一步（伺服器用來記下是平台改的）；at 見 core/machine/optics.js */
export async function placeSetup(J, db, project, id, { at = {}, base, dry = false, core, touch = f => f(), ...o } = {}) {
  const row = rowOf(db, project, id); if (!hasMachine(J)) fail(400, '這個專案沒有設計資料（web/machine.json），選用只會更新成本表');
  if (!dry && row.status !== 'chosen') fail(400, '先選用這個方案，再放進設計資料');
  const busy = () => typeof o.busy === 'function' ? !!o.busy() : !!o.busy, free = () => { if (!dry && busy()) fail(423, '代理正在執行這個專案，設計資料暫時只能看'); }; free();
  const cur = getMachine(J), plan = planOf(db, row); if (!cur.ok) fail(400, `設計資料不合格式：${cur.errors[0]?.message}`);
  if (plan.status === 'fail') fail(400, '這個方案沒有通過光學檢查，先修到沒有「不符合」');
  if (!dry && base !== cur.rev) fail(409, `設計資料已經是第 ${cur.rev} 版，請重新預覽再放`, { code: 'conflict' });
  let r; try { r = placeOptics(cur.machine, { ...plan, at }); } catch (e) { fail(400, e.message); }
  // 先試算：介面埠不存在、模型建不起來就不寫
  const [ev, was] = await Promise.all([runEval(core, J.dir, r.machine), runEval(core, J.dir, cur.machine)]); if (ev.error) fail(400, `放不進去：${ev.problems?.[0]?.message || ev.error}`);
  const list = e => (e.recipes || []).flatMap(x => [...x.problems.map(p => `${p.where} ${p.message}`), ...x.layout.map(p => `${p.name}${p.value ? `：${p.value}` : ''}`)]), known = new Set(list(was)), fresh = [...new Set(list(ev))].filter(x => !known.has(x));
  const ops = diffMachine(cur.machine, r.machine), changes = describeOps(cur.machine, ops, { params: ev.params }).map(c => c.text), notes = [...r.notes, ...fresh.map(x => `放了之後沒過：${x}`)];
  if (dry) return { dry, rev: cur.rev, group: r.group, changes, bom: syncBom(db, project, r.machine, plan, false).acts, notes };
  free(); if (rowOf(db, project, id).status !== 'chosen') fail(409, '試算的時候改選了別的方案，請重新預覽再放', { code: 'conflict' });
  const done = ops.length ? touch(() => patchMachine(J, { base, note: `放進光學方案「${plan.name}」`, source: 'ui', ops }, { ...o, busy: false })) : cur, b = syncBom(db, project, r.machine, plan, true);
  return { rev: done.rev, group: r.group, changes, bom: b.acts, snapshot: b.snapshot?.name || null, notes, findings: opticsFindings(done.machine, plan, db.bom.get(project)?.lines ?? []) };
}
