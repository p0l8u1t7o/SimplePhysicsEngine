// 設計資料的讀寫與版本（平台升級 W31）：站的 web/machine.json 只透過這裡改，畫面操作、提示詞與代理共用同一套修改紀錄（core/machine/patch.js）。
//   - 每次套用寫回 machine.json（固定格式），並在 <專案>/.studio/machine/history.jsonl 記一筆（誰、何時、改了什麼、怎麼復原）；history 不進版控。
//   - 版本：machine.json 的 rev 每改一次加 1。送來的修改依據舊版時，中間的修改沒碰到同一個欄位就自動移到新版再套用，有碰到就回 409，不會互相覆蓋。
//   - 檔案在外面被改過（代理、編輯器、git 切換）：內容雜湊和最後一筆紀錄對不上，之前的修改不能再復原，也不能拿來移版本。
//   - 不自動 commit：按「儲存版本」才提交 machine.json 這一個檔（saveVersion）。
// 全部是同步操作，伺服器只有一個行程，所以同時送來的修改一定是一筆做完再做下一筆。
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { applyPatch, rebasePatch, PatchError } from '../../core/machine/patch.js';
import { formatMachine, validateMachine } from '../../core/machine/schema.js';
import { appendJsonl, readJson, writeJson, sha1, now } from './util.mjs';
import { redactNames } from './workspace.mjs';
import { commitFile, fileDirty, fileAtHead } from './repo.mjs';

export const MACHINE = 'web/machine.json';
const KEEP = 500;                                             // 紀錄檔最多留幾筆（超過就只留最近的一半）
const fail = (status, message, extra = {}) => { throw Object.assign(new Error(message), { status, ...extra }); };
const files = J => ({ machine: join(J.dir, ...MACHINE.split('/')), history: join(J.studio, 'machine', 'history.jsonl'), checked: join(J.studio, 'machine', 'checked.json') });
const hashOf = text => sha1(text.replaceAll('\r\n', '\n'));

/** 原始文字與寫回（lib/prompt-edit.mjs：確認代理沒有直接改這個檔） */
export const machineText = J => load(J).text;
export const restoreMachine = (J, text) => writeFileSync(files(J).machine, text);
/** 只看內容、不看第幾版：復原後的內容和原來相同，就算同一份 */
export const contentHash = m => sha1(formatMachine({ ...m, rev: 0 }));
/** 上次儲存（提交）的版本；還沒提交過回傳 null */
export function savedMachine(J) { const t = fileAtHead(J, MACHINE); try { return t ? JSON.parse(t) : null; } catch { return null; } }

export const hasMachine = J => existsSync(files(J).machine);
function load(J) {
  const F = files(J); if (!existsSync(F.machine)) fail(404, '這個專案沒有設計資料（web/machine.json）');
  const text = readFileSync(F.machine, 'utf8'); let machine;
  try { machine = JSON.parse(text.replace(/^﻿/, '')); } catch (e) { fail(422, `machine.json 不是合法的 JSON：${e.message}`); }
  return { machine, text, hash: hashOf(text) };
}
// 連得起來的紀錄：從最後一筆往前，每一筆的結果就是下一筆的起點，而且最後一筆的結果就是目前的檔案
function historyOf(J, hash) {
  const F = files(J), all = existsSync(F.history) ? readFileSync(F.history, 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }) : [], out = [];
  for (let want = hash, i = all.length - 1; i >= 0 && all[i].after === want; i--) { out.unshift(all[i]); want = all[i].before; }
  return { all, list: out };
}
// 復原與重做的堆疊：一般修改會清掉重做
function stacks(list) {
  const undo = [], redo = [];
  for (const e of list) if (e.kind === 'undo') { undo.pop(); redo.push(e); } else if (e.kind === 'redo') { redo.pop(); undo.push(e); } else { undo.push(e); redo.length = 0; }
  return { undo, redo };
}
const brief = e => e && { rev: e.rev, note: e.patch.note || '', source: e.patch.source || '', by: e.by || '', at: e.at, kind: e.kind, changed: e.changed };

/** 目前的內容與狀態。checked：最近一次檢查是不是這個版本做的 */
export function getMachine(J, { busy = false } = {}) {
  const { machine, hash } = load(J), { list } = historyOf(J, hash), { undo, redo } = stacks(list), v = validateMachine(machine), c = readJson(files(J).checked, null);
  return { machine, rev: machine.rev, hash, ok: v.ok, errors: v.errors, readOnly: busy, unsaved: fileDirty(J, MACHINE), undo: brief(undo.at(-1)) || null, redo: brief(redo.at(-1)) || null,
    history: list.slice(-30).map(brief).reverse(), checked: c && { ok: c.ok, quick: c.quick, at: c.at, rev: c.rev, failures: c.failures, current: c.hash === hash } };
}
function write(J, before, next, entry, names) {
  const F = files(J), text = formatMachine(next), hash = hashOf(text);
  if (names.length && redactNames(text, names) !== text) fail(400, '內容含有客戶名稱，不能寫進設計資料（會隨網站發布）');
  const tmp = `${F.machine}.tmp-${process.pid}`;              // 先寫暫存檔再改名：寫到一半當機也不會留下壞掉的檔案
  try { writeFileSync(tmp, text); renameSync(tmp, F.machine); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  appendJsonl(F.history, { ...entry, at: now(), rev: next.rev, before, after: hash });
  const { all } = historyOf(J, hash); if (all.length > KEEP) { mkdirSync(dirname(F.history), { recursive: true }); writeFileSync(F.history, all.slice(-KEEP / 2).map(e => JSON.stringify(e)).join('\n') + '\n'); }
}
const translate = fn => { try { return fn(); } catch (e) { if (e instanceof PatchError) fail(e.code === 'conflict' ? 409 : 400, e.message, { code: e.code, details: e.details }); throw e; } };

/**
 * 套用一筆修改紀錄
 * @param o.dry   true：只算結果與檢查，不寫檔
 * @returns { rev, machine, changed, rebased, dry }；依據的版本太舊而且碰到同一個欄位時丟 409（conflicts 列出是哪些）
 */
export function patchMachine(J, patch, { dry = false, by = '', busy = false, names = [] } = {}) {
  if (busy && !dry) fail(423, '代理正在執行這個專案，設計資料暫時只能看');
  const { machine, hash } = load(J); let p = { base: patch?.base, note: String(patch?.note || '').slice(0, 200), source: ['ui', 'prompt', 'agent'].includes(patch?.source) ? patch.source : 'ui', ops: patch?.ops }, rebased = false;
  if (Number.isInteger(p.base) && p.base < machine.rev && Array.isArray(p.ops)) {
    const { list } = historyOf(J, hash), since = list.filter(e => e.rev > p.base).map(e => ({ ...e.patch, inverse: e.inverse }));
    if (since.length !== machine.rev - p.base) fail(409, `設計資料在外面被改過（依據第 ${p.base} 版，現在是第 ${machine.rev} 版），請重新載入再改`, { code: 'conflict' });
    const r = translate(() => rebasePatch(p, since)); if (r.conflicts) fail(409, `和別人的修改衝突：${r.conflicts.join('；')}。請重新載入再改`, { code: 'conflict', conflicts: r.conflicts });
    p = r.patch; rebased = true;
  }
  const r = translate(() => applyPatch(machine, p));
  if (!dry) write(J, hash, r.machine, { kind: 'edit', by, patch: p, inverse: r.inverse, changed: r.changed }, names);
  return { rev: r.machine.rev, machine: r.machine, changed: r.changed, rebased, dry };
}
/** 復原（dir = 'undo'）或重做（'redo'）最近一筆；base 是畫面看到的版本，不是最新就拒絕，不會誤復原別人剛做的修改 */
export function stepMachine(J, dir, { base, by = '', busy = false, names = [] } = {}) {
  if (busy) fail(423, '代理正在執行這個專案，設計資料暫時只能看');
  const { machine, hash } = load(J); if (base !== machine.rev) fail(409, `設計資料已經是第 ${machine.rev} 版，請重新載入再${dir === 'undo' ? '復原' : '重做'}`, { code: 'conflict' });
  const e = stacks(historyOf(J, hash).list)[dir].at(-1); if (!e) fail(400, dir === 'undo' ? '沒有可以復原的修改' : '沒有可以重做的修改');
  const patch = { ...e.inverse, base: machine.rev, note: e.kind === 'edit' ? e.patch.note : e.note ?? '', source: 'undo' }, r = translate(() => applyPatch(machine, patch));
  write(J, hash, r.machine, { kind: dir, by, note: patch.note, patch, inverse: r.inverse, changed: r.changed }, names);
  return { rev: r.machine.rev, machine: r.machine, changed: r.changed };
}
/** 某個時間之後，使用者（畫面、提示詞、復原）有沒有改過：只看連得到目前檔案的紀錄。整批還原代理的改動時用來決定要不要保留這個檔 */
export function editedSince(J, at) {
  if (!hasMachine(J)) return 0; let h; try { h = load(J).hash; } catch { return 0; }
  return historyOf(J, h).list.filter(e => e.at >= at).length;
}
/** 儲存版本：只提交 machine.json；本庫模式不在本站的流程分支上時先開一個本機分支。沒有改動回傳 commit: null */
export function saveVersion(J, { note = '', by = '', busy = false, names = [] } = {}) {
  if (busy) fail(423, '代理正在執行這個專案，等它結束再儲存版本');
  const { machine } = load(J), text = redactNames(String(note), names).replace(/\s+/g, ' ').trim().slice(0, 120);
  return commitFile(J, MACHINE, `${J.id}: design data rev ${machine.rev}${text ? ` (${text})` : ''}${by ? `\n\nEdited-by: ${by}` : ''}`);
}
/** 檢查跑完記下是哪個版本（vs3d check 呼叫）：before 是檢查開始前的雜湊，檢查途中又被改過就不記 */
export const machineHash = J => hasMachine(J) ? load(J).hash : null;
export function recordCheck(J, before, c) {
  if (!before || machineHash(J) !== before) return;
  const { machine } = load(J); writeJson(files(J).checked, { hash: before, content: contentHash(machine), rev: machine.rev, ok: c.ok, quick: c.quick, at: now(), failures: c.failures.map(f => ({ check: f.check, note: f.note || '' })) });
}
