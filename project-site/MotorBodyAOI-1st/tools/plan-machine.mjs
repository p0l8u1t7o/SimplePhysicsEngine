// 重新規劃動作並寫回 web/machine.json 的 steps（連同配方的起始狀態與手臂待命姿態）。改了設備位置、相機或夾爪之後要跑一次。
//   node core/tools/run.mjs MotorBodyAOI-1st tools/plan-machine.mjs            重新規劃並寫檔
//   node core/tools/run.mjs MotorBodyAOI-1st tools/plan-machine.mjs --check    只比對：machine.json 的動作和重新規劃的結果相同（快速檢查會跑）
// 兩種模式各用一個子行程規劃（各約 10～20 秒）。
import '@core/verify/dom-stub.mjs';
import { fork } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { formatMachine } from '@core/machine/schema.js';
import { STATIONS, MODES } from '../web/js/flow.js';

const KINDS = ['body', 'cover'], FILE = fileURLToPath(new URL('../web/machine.json', import.meta.url));
if (process.send && KINDS.includes(process.argv[2])) {
  const { planRecipe } = await import('./plan/planner.js'), { timeline, ...plan } = planRecipe(process.argv[2]);
  process.send(plan, () => process.exit(0)); await new Promise(() => { });
}
const plans = await Promise.all(KINDS.map(k => new Promise((ok, fail) => {
  const c = fork(fileURLToPath(import.meta.url), [k], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }); let r = null;
  c.on('message', m => { r = m; }); c.on('error', fail); c.on('exit', code => code || !r ? fail(new Error(`${k} 規劃失敗（結束碼 ${code}）`)) : ok(r));
})));
const text = readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n'), old = JSON.parse(text), home = plans[0].home;
const next = { ...old,
  items: old.items.map(i => home[i.id] ? { ...i, state: home[i.id] } : i),
  stations: ['swap', 'infeed', 'shoot3', 'index', 'shoot4', 'outfeed'].map((id, i) => ({ id, name: STATIONS[i] })),
  recipes: plans.map(p => ({ id: p.kind, name: MODES[p.kind], start: p.start })),
  steps: plans.flatMap(p => p.steps) };
const same = formatMachine(next) === text;
for (const p of plans) console.log(`${MODES[p.kind]}：${p.steps.length} 步，規劃總長 ${p.total.toFixed(2)} s、節拍 ${p.ct.toFixed(2)} s，逆解最大誤差 ${p.ik.err.toFixed(2)} mm／${p.ik.ang.toFixed(2)}°`);
if (process.argv.includes('--check')) {
  console.log(same ? 'machine.json 的動作和規劃結果相同' : '✗ machine.json 的動作和重新規劃的結果不同：改了設備位置或規劃規則後，要重跑 tools/plan-machine.mjs');
  process.exit(same ? 0 : 1);
}
if (!same) writeFileSync(FILE, formatMachine({ ...next, rev: old.rev + 1 }));
console.log(same ? '沒有改變' : `已寫入 web/machine.json（rev ${old.rev + 1}）`);
