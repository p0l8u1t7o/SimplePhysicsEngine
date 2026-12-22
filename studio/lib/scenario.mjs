// 改設計之後的影響與方案比較（平台升級 W35）：節拍、做不到的動作、空間檢核、成本表差異、電控漏接，都由同一份設計資料算出來。
//   evaluate(J, …)      用 core/tools/machine-eval.mjs 試算（子行程，不改檔）；試點兩個配方約 0.5 秒
//   方案                 .studio/machine/scenarios.json（只留本機）：存一份當時的設計資料；比較時每次重算，不會顯示舊數字
//   applyScenario(J, …)  把目前的設計改成方案的內容，走一般的修改紀錄（可以復原）；dry 只列出會改什麼
// 干涉、扭矩等完整檢查不在這裡：只回報「這份內容有沒有檢查過」。
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { readJson, writeJson, now } from './util.mjs';
import { getMachine, patchMachine, savedMachine, contentHash } from './machine.mjs';
import { diffMachine } from '../../core/machine/patch.js';
import { describeOps } from '../../core/machine/describe.js';
import { compareBom } from '../../core/machine/electrical.js';
import { redactNames } from './workspace.mjs';

export const MAX_SCENARIOS = 12;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const fileOf = J => join(J.studio, 'machine', 'scenarios.json');
const listOf = J => readJson(fileOf(J), { list: [] }).list;

/** 試算一份設計資料；逾時或程式錯誤也回傳 { error }，不丟錯 */
export function runEval(core, dir, machine, { timeoutMs = 60e3, models = false } = {}) {
  return new Promise(ok => {
    const child = spawn(process.execPath, [join(core, 'tools', 'machine-eval.mjs'), dir, ...(models ? ['--models'] : [])], { windowsHide: true }); let out = '', err = '', late = false;
    const timer = setTimeout(() => { late = true; child.kill(); }, timeoutMs);
    for (const s of [child.stdout, child.stderr]) s.setEncoding('utf8');      // 中文字可能剛好被切在兩塊資料中間
    child.stdout.on('data', c => { out += c; }); child.stderr.on('data', c => { err += c; }); child.stdin.on('error', () => { }); child.on('error', e => { clearTimeout(timer); ok({ error: e.message, problems: [] }); });
    child.on('close', () => {
      clearTimeout(timer); const l = out.split('\n').find(x => x.startsWith('EVAL '));
      ok(l ? JSON.parse(l.slice(5)) : { error: late ? `試算超過 ${timeoutMs / 1000} 秒` : err.trim().split('\n').slice(-2).join(' ') || '試算沒有結果', problems: [] });
    });
    child.stdin.end(JSON.stringify(machine));
  });
}
/** 設計要買或要做的東西值多少（新台幣）：單價以平台成本表為準，成本表沒有的用元件庫；都沒有就算「沒有單價」，不當成 0 元 */
export function costOf(rows, lines, priceOf = () => null) {
  let total = 0; const unpriced = [];
  for (const r of rows) {
    const hit = lines.filter(l => !l.labor && (r.part ? l.code === r.part : !l.code && l.name === r.key)), whole = hit.find(l => l.unit === '式'), unit = hit.find(l => l.unit_twd != null)?.unit_twd ?? (hit.length ? null : r.part ? priceOf(r.part) : null);
    if (whole && whole.unit_twd != null) total += whole.unit_twd * Number(whole.qty); else if (unit != null) total += unit * r.qty; else unpriced.push(r.name);
  }
  return { total: Math.round(total), unpriced };
}

/** 完整的試算結果，加上成本表差異 */
export async function evaluate(J, machine, { core, lines = null, priceOf, models = false } = {}) {
  const r = await runEval(core, J.dir, machine, { models }); if (r.error) return r;
  const { bom, missing, ports, ...rest } = r;
  return { ...rest, bom: { count: bom.length, missing, diffs: lines ? compareBom(bom, lines).map(d => ({ kind: d.kind, message: d.message })) : null, cost: lines ? costOf(bom, lines, priceOf) : null } };
}
// 兩份設計之間改了什麼；最上層欄位不同（例如格式版本）時說明不能比
function changesOf(from, to, params) { try { return describeOps(from, diffMachine(from, to), { params }); } catch (e) { return [{ id: '@', kind: 'set', text: e.message }]; } }

/** 目前內容的影響：和「上次儲存的版本」（git）比；兩邊都重算 */
export async function impact(J, o = {}) {
  const cur = getMachine(J), saved = savedMachine(J), differ = saved && contentHash(saved) !== contentHash(cur.machine);
  const [now_, base] = await Promise.all([evaluate(J, cur.machine, o), differ ? evaluate(J, saved, o) : null]);
  return { rev: cur.rev, now: now_, base: differ ? { rev: saved.rev, ...base } : null, changes: differ ? changesOf(saved, cur.machine, now_.params || base.params) : [] };
}

/** 把目前的內容存成方案；同名就更新 */
export function saveScenario(J, { name, note = '', by = '', names = [] } = {}) {
  const clean = t => redactNames(String(t ?? ''), names).replace(/\s+/g, ' ').trim(), n = clean(name).slice(0, 40); if (!n) fail(400, '方案要有名稱');
  const { machine, ok } = getMachine(J), list = listOf(J), old = list.find(x => x.name === n); if (!ok) fail(400, '設計資料不合格式，不能存成方案');
  if (!old && list.length >= MAX_SCENARIOS) fail(400, `方案最多 ${MAX_SCENARIOS} 個，請先刪掉不用的`);
  const id = old?.id || `S${Math.max(0, ...list.map(x => Number(x.id.slice(1)))) + 1}`, s = { id, name: n, note: clean(note).slice(0, 200), by, at: now(), machine };
  writeJson(fileOf(J), { list: old ? list.map(x => x === old ? s : x) : [...list, s] }); return { id, name: n, updated: !!old };
}
export function deleteScenario(J, id) { const list = listOf(J), next = list.filter(x => x.id !== id); if (next.length === list.length) fail(404, `沒有方案 ${id}`); writeJson(fileOf(J), { list: next }); }
/** 套用方案：和目前內容不同的地方寫成一筆修改紀錄。dry：只列出會改什麼 */
export function applyScenario(J, id, { base, dry = false, ...o } = {}) {
  const s = listOf(J).find(x => x.id === id), cur = getMachine(J); if (!s) fail(404, `沒有方案 ${id}`);
  if (!dry && base !== cur.rev) fail(409, `設計資料已經是第 ${cur.rev} 版，請重新載入再套用`);
  let ops; try { ops = diffMachine(cur.machine, s.machine); } catch (e) { fail(400, e.message); }
  const changes = describeOps(cur.machine, ops); if (dry || !ops.length) return { rev: cur.rev, changes, dry, same: !ops.length };
  return { ...patchMachine(J, { base: cur.rev, note: `套用方案「${s.name}」`, source: 'ui', ops }, o), changes };
}
/** 目前內容與每個方案並排：每一欄都重算，一次最多跑 3 個子行程 */
export async function compareScenarios(J, o = {}) {
  const cur = getMachine(J), list = listOf(J), cols = [{ id: null, name: '目前的設計', rev: cur.rev, machine: cur.machine }, ...list], out = [];
  const checked = readJson(join(J.studio, 'machine', 'checked.json'), null);
  for (let i = 0; i < cols.length; i += 3) out.push(...await Promise.all(cols.slice(i, i + 3).map(c => evaluate(J, c.machine, o))));
  const params = Object.assign({}, ...out.map(r => r.params || {}));
  return { rev: cur.rev, max: MAX_SCENARIOS, columns: cols.map((c, i) => {
    const { params: _, ...result } = out[i], known = checked && checked.content === contentHash(c.machine);
    return { id: c.id, name: c.name, note: c.note || '', by: c.by || '', at: c.at || null, result, changes: c.id ? changesOf(cur.machine, c.machine, params) : [], checked: known ? { ok: checked.ok, quick: checked.quick, failures: checked.failures.length } : null };
  }) };
}
