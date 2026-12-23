// 方案資料 solution.json 的第一步（3D工作室內部產品化 C1，2026-12-19）：格式＋一致性檢查器，不改任何來源。
//   收集：成本表（平台的 BOM）、場景（core 的 sceneInventory，預設情境）、電路圖資料（circuit-data.json：元件、軸、I/O）、
//         3D 排程的節拍（core 的 cycle）、規格摘要寫的節拍、可行性分析的估算節拍、物理適用性表。
//   整理成規劃書 3.3 草案格式的 solution.json（equipment、axes、io、cameras、cycle、physics），再交叉檢查：
//     數量（成本表行 ↔ 場景）、類別總數（手臂、相機、光源）、電控元件 ↔ 成本表、手臂數 ↔ 手臂控制器、伺服軸 ↔ 驅動、
//     場景的安全裝置 ↔ I/O 表、節拍（規格摘要 ↔ 3D 排程 ↔ 可行性）。
//   結果只列清單給人確認（第一步的完成定義：在既有站跑出不一致清單並逐項確認是真問題）；第二步才讓 BOM 與電控從它產生。
//   設備以機構模組為單位（模組編號＋參數）要等 D3 模組主檔，這一步不含。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJson, readText, run, STUDIO } from './util.mjs';
import { designOf, designCheck } from './design.mjs';

export const SOLUTION_FORMAT = 1;

// ---------------------------------------------------------------- 分類
// 場景的共用模型 id → 類別（只列交叉檢查用得到的；其他模型只比數量）
const SCENE_KIND = {
  'vision-camera': 'camera', camera: 'camera', 'code-reader': 'reader', 'laser-profiler': 'profiler',
  'bar-light': 'light', 'dome-light': 'light', 'ring-light': 'light', 'coax-light': 'light',
  'light-curtain': 'safety-device', 'safety-scanner': 'safety-device', 'door-switch': 'safety-device', estop: 'safety-device',
  hmi: 'hmi', 'signal-tower': 'tower', 'operator-pc': 'ipc',
  'linear-axis': 'servo', 'z-theta-spindle': 'servo', 'servo-nutrunner': 'servo', gantry: 'servo',
};
export const sceneKind = model => /^(denso|fanuc|nachi|abb|yaskawa|kuka|epson)-/.test(model) ? 'arm' : SCENE_KIND[model] || null;

// 成本表一行可以同時是幾種（例如「PLC 與安全」）：只看名稱與型號（規格常寫「裝在手臂上」、章節名稱涵蓋整節，都會誤判）
const BOM_KINDS = [
  // 手臂：配件行（線材、底座、治具、授權…）名稱也常帶「手臂」，排除
  ['arm', /^(?!.*(?:線材|護套|管理|底座|治具|夾爪|工具|授權|教導|程式)).*(?:手臂|scara|機械手|機器人|robot)/i],
  // 相機：支架、移動台、龍門這類周邊排除
  ['camera', /^(?!.*(?:支架|支座|治具|轉接|安裝板|移動台|龍門|線材)).*(?:相機|camera|攝影機)/i],
  ['light', /光源(?!控制)|環形光|條形光|同軸光|背光|穹頂光|面光源|打光/],
  ['light-controller', /光源控制|頻閃|光源(?:與|及)控制器/],
  ['plc', /PLC|可程式控制器|主控|KV-X|KV-8|FX5|S7-1[25]00/i],
  ['safety', /安全(?:控制|繼電器|模組|PLC)|PLC\s*與安全|與安全|安全雷射|光柵|門互鎖|安全迴路/i],
  ['hmi', /\bHMI\b|人機介面|觸控螢幕/i],
  ['ipc', /工控機|工業電腦|視覺主機|視覺電腦|\bIPC\b/i],
  ['servo', /伺服(?!電動起子)|驅動器|線性馬達|電動滑台|電動缸|直驅|DD 馬達/i],
];
export function bomKinds(l) {
  const t = [l.name, l.model].filter(Boolean).join(' ');
  const kinds = BOM_KINDS.filter(([, re]) => re.test(t)).map(([k]) => k);
  const sk = l.model_id ? sceneKind(l.model_id) : null;
  if (sk && !kinds.includes(sk)) kinds.unshift(sk);
  return kinds;
}

// 電路圖資料的元件：依代號字首與名稱
const CIRCUIT_KINDS = [
  ['plc', c => /^PLC/i.test(c.id) || /PLC|可程式控制器/i.test(c.title)],
  ['safety', c => /^(GC|SR|SC|SF|SAFE)/i.test(c.id) || /安全(控制器|繼電器|模組|PLC)/.test(c.title)],
  ['robot-controller', c => /^RC\d/i.test(c.id) || /手臂控制器|機器人控制器/.test(c.title)],
  ['ipc', c => /^IPC/i.test(c.id) || /工控機|工業電腦|視覺電腦/.test(c.title)],
  ['light-controller', c => /^LC\d/i.test(c.id) || /光源控制器|頻閃/.test(c.title)],
  ['hmi', c => /^HMI/i.test(c.id) || /HMI|人機/.test(c.title)],
  ['servo', c => /^(SD|MD|SV|DRV|AX)\d/i.test(c.id) || /伺服驅動|驅動器/.test(c.title)],
];
export const circuitKind = c => (CIRCUIT_KINDS.find(([, f]) => f(c)) || [null])[0];
const SET_UNIT = /^(組|套|式|批|站)$/;
const KIND_LABEL = { arm: '手臂', camera: '相機', light: '光源', 'light-controller': '光源控制器', plc: 'PLC', safety: '安全控制', hmi: 'HMI', ipc: '視覺工控機', servo: '伺服驅動', 'robot-controller': '手臂控制器', 'safety-device': '安全裝置' };

// ---------------------------------------------------------------- 收集
// 規格摘要（AGENTS.md）裡「節拍」那一行的第一個秒數；找不到回傳 null
export function specCycle(agentsMd) {
  const m = String(agentsMd || '').match(/^##+ *規格摘要[^\n]*\n([\s\S]*?)(?=\n##+ |(?![\s\S]))/m);
  for (const l of (m ? m[1] : '').split('\n').filter(x => /節拍|CT\b|週期/.test(x))) {
    const n = l.match(/(\d+(?:\.\d+)?)\s*(?:s|秒)(?![a-z])/i);
    if (n) return { seconds: +n[1], text: l.replace(/^[-*\s]+/, '').trim().slice(0, 160) };
  }
  return null;
}

// 場景清單：另開 node 行程（core 的 register 解析 three 與 @core/）；失敗回傳 { error }
export async function sceneInventory(coreDir, dir) {
  const r = await run(process.execPath, ['--no-warnings', '--import', pathToFileURL(join(coreDir, 'tools', 'register.mjs')).href, join(STUDIO, 'lib', 'solution-scene.mjs'), coreDir], { cwd: dir });
  const line = r.out.split(/\r?\n/).find(l => l.startsWith('INVENTORY '));
  return line ? { list: JSON.parse(line.slice(10)) } : { error: r.out.trim().split('\n').slice(-5).join('\n') };
}

// 電路圖資料：本庫的站在 docs/electrical/，studio 專案由第二段產生在 .studio/plan/ 或 docs/electrical/
export function findCircuit(dir) {
  for (const f of [join(dir, 'docs', 'electrical', 'circuit-data.json'), join(dir, '.studio', 'plan', 'circuit-data.json'), join(dir, 'docs', 'circuit-data.json')]) if (existsSync(f)) return { file: f, data: readJson(f, null) };
  return null;
}

// ---------------------------------------------------------------- 整理成 solution.json
// src：{ project, bom: { lines } | null, scene: [inventory] | null, circuit: data | null, cycle: { cycle, total, bottleneck } | null, spec: { seconds } | null, feasibility: data | null, physics: [] | null }
export function buildSolution(src) {
  const lines = (src.bom?.lines || []).filter(l => !l.labor && l.nature !== 'labor' && Number(l.qty) > 0);
  const scene = src.scene || [], used = new Set();
  const equipment = lines.map(l => {
    const hits = scene.filter(s => (s.partRef && s.partRef === l.code) || (!s.partRef && l.model_id && s.model === l.model_id));
    hits.forEach(s => used.add(s));
    // matchBy：partRef（場景標了料號，各行分開算）或 model（只靠模型 id，同模型的幾行共用同一批場景物件）
    const matchBy = !hits.length ? null : hits.some(s => s.partRef) ? 'partRef' : 'model';
    return { id: l.line, source: 'bom', name: l.name, code: l.code || null, model: l.model || null, modelId: l.model_id || null, kinds: bomKinds(l), qty: Number(l.qty), unit: l.unit || '',
      noScene: !!l.no_scene, scene: src.scene ? hits.length : null, matchBy };
  });
  // 場景有、成本表對不上的模型（依模型分組）
  const extra = {};
  for (const s of scene.filter(s => !used.has(s))) (extra[s.partRef || s.model] ||= { model: s.model, partRef: s.partRef, count: 0, paths: [] }).count++, extra[s.partRef || s.model].paths.length < 3 && extra[s.partRef || s.model].paths.push(s.path);
  for (const e of Object.values(extra)) equipment.push({ id: `scene:${e.partRef || e.model}`, source: 'scene', name: e.model, code: e.partRef, model: null, modelId: e.model, kinds: [sceneKind(e.model)].filter(Boolean), qty: null, scene: e.count, paths: e.paths });
  const cd = src.circuit;
  const components = (cd?.components || []).map(c => ({ id: c.id, title: c.title || '', model: c.model || '', kind: circuitKind(c) }));
  return {
    format: SOLUTION_FORMAT, project: src.project,
    sources: { bom: !!src.bom, scene: !!src.scene, circuit: !!cd, cycle: !!src.cycle, spec: !!src.spec, feasibility: !!src.feasibility },
    equipment,
    electrical: cd ? { components, guards: typeof cd.guards === 'string' ? cd.guards : Array.isArray(cd.guards) ? cd.guards.join('、') : '', axes: (cd.axes || []).map(a => ({ id: a.id || a.axis || a.name, title: a.title || a.function || a.name || '' })), io: (cd.io || []).map(x => ({ id: x.signal || x.id, function: x.function || '' })) } : null,
    cameras: equipment.filter(e => e.kinds.includes('camera')).map(e => ({ id: e.id, code: e.code, name: e.name, qty: e.qty, scene: e.scene })),
    cycle: { schedule: src.cycle?.cycle ?? null, bottleneck: src.cycle?.bottleneck ?? null, spec: src.spec?.seconds ?? null, specText: src.spec?.text ?? null, feasibility: src.feasibility?.cycle?.estimate ?? null },
    physics: Array.isArray(src.physics) ? src.physics.map(p => ({ topic: p.item, use: !!p.use, reason: p.reason || '', result: p.result || null })) : null,
  };
}

// 格式檢查（第二步讓代理或產生器寫 solution.json 時用）：回傳錯誤清單
export function checkSolutionFormat(s) {
  const errors = [], isArr = Array.isArray;
  if (!s || typeof s !== 'object') return ['solution.json 要是物件'];
  if (s.format !== SOLUTION_FORMAT) errors.push(`format 要是 ${SOLUTION_FORMAT}`);
  if (!isArr(s.equipment)) errors.push('equipment 要是陣列');
  else s.equipment.forEach((e, i) => {
    if (!e?.id) errors.push(`equipment 第 ${i + 1} 項沒有 id`);
    if (e.qty != null && !(Number.isFinite(e.qty) && e.qty >= 0)) errors.push(`equipment ${e.id || i + 1} 的 qty 要是 0 以上的數字`);
    if (!isArr(e.kinds)) errors.push(`equipment ${e.id || i + 1} 的 kinds 要是陣列`);
  });
  const ids = (s.equipment || []).map(e => e?.id).filter(Boolean), dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  if (dup.length) errors.push(`equipment 的 id 重複：${[...new Set(dup)].join('、')}`);
  if (s.electrical != null && (!isArr(s.electrical.components) || !isArr(s.electrical.io))) errors.push('electrical 要有 components 與 io 陣列');
  for (const k of ['schedule', 'spec', 'feasibility']) if (s.cycle?.[k] != null && !(s.cycle[k] > 0)) errors.push(`cycle.${k} 要是正數`);
  return errors;
}

// ---------------------------------------------------------------- 交叉檢查
// 回傳 [{ id, topic, level: 'warn'|'info', message }]；id 是穩定的代號，確認過不是問題的可以記在站的 studio.json 的 solutionIgnore
export function checkSolution(s, { ignore = [], cycleTolerance = 0.1 } = {}) {
  const out = [], add = (id, topic, level, message) => { if (!ignore.includes(id)) out.push({ id, topic, level, message }); };
  for (const f of [...s.design?.findings || [], ...s.optics?.findings || []]) add(f.id, f.topic, f.level, f.message);        // 設計資料（machine.json）↔ 成本表、電路圖
  const eq = s.equipment, bomEq = eq.filter(e => e.source === 'bom'), sum = (list, k) => list.reduce((a, e) => a + (e[k] || 0), 0);
  const comps = s.electrical?.components || [];

  // 數量：成本表行（有對到場景的）數量 ≠ 場景數量；同一個模型 id 有好幾行（例如 X、Y 軸都是 linear-axis）時合計比
  if (s.sources.scene) {
    const groups = {};
    for (const e of bomEq.filter(e => e.scene > 0)) (groups[e.matchBy === 'model' ? `model:${e.modelId}` : `line:${e.id}`] ||= []).push(e);
    for (const list of Object.values(groups)) {
      const qty = sum(list, 'qty'), n = list[0].scene;
      // 單位是「組、套、式」的行一行可能含好幾個：只請人核對
      const set = list.every(e => SET_UNIT.test(e.unit));
      if (qty !== n) add(`qty:${list.map(e => e.id).join('+')}`, '數量', set ? 'info' : 'warn', `${set ? '（成套計價，一組可能含多個）' : ''}成本表 ${list.map(e => `${e.id}「${e.name}」${e.qty}${e.unit ? ' ' + e.unit : ''}`).join('＋')}，場景畫了 ${n} 個（${list[0].modelId || list[0].code}）`);
    }
  }

  // 有設計資料時，類別總數與電控元件已經逐項對過編號（上面），下面這些看名稱猜類別的規則不再跑，免得誤報
  const byName = !s.design;
  // 類別總數：手臂、相機、光源（成本表數量合計 ↔ 場景數量，不管模型 id 有沒有對上）
  if (byName && s.sources.bom && s.sources.scene) for (const k of ['arm', 'camera', 'light']) {
    // 光源：「相機組」「光源與頻閃控制」這類成套的行不算（數量對不上光源個數）
    const of = e => e.kinds.includes(k) && !(k === 'light' && (e.kinds.includes('camera') || e.kinds.includes('light-controller')));
    const b = sum(bomEq.filter(e => of(e) && !e.noScene), 'qty'), n = sum(eq.filter(of), 'scene');
    const lines = bomEq.filter(of).map(e => e.id).join('、') || '—';
    // 場景一個都沒認出：較早的共用模型（手臂、camera、gantry）不標 coreModel（core/MIGRATION.md 1.10.0），場景清單看不到，只請人核對
    if (b !== n && n === 0 && b) add(`kind:${k}`, '類別總數', 'info', `${KIND_LABEL[k]}：成本表合計 ${b}（${lines}），場景清單沒有認出任何一個（較早的共用模型不標 coreModel，或沒用共用模型）`);
    else if (b !== n && (b || n)) add(`kind:${k}`, '類別總數', 'warn', `${KIND_LABEL[k]}：成本表合計 ${b}（${lines}），場景 ${n}`);
  }

  if (byName && s.electrical) {
    // 電控元件 ↔ 成本表
    for (const k of ['plc', 'safety', 'ipc', 'light-controller', 'hmi', 'servo']) {
      // 伺服：電路圖可能把各軸列在 axes（驅動器不另列元件）
      const c = [...comps.filter(x => x.kind === k), ...(k === 'servo' ? s.electrical.axes : [])], b = bomEq.filter(e => e.kinds.includes(k));
      if (c.length && !b.length && s.sources.bom) add(`elec-bom:${k}`, '電控 ↔ 成本表', 'warn', `電路圖有${KIND_LABEL[k]}（${c.map(x => x.id).join('、')}），成本表沒有對應的行`);
      if (!c.length && b.length && ['plc', 'safety', 'servo'].includes(k)) add(`bom-elec:${k}`, '電控 ↔ 成本表', 'warn', `成本表有${KIND_LABEL[k]}（${b.map(e => e.id).join('、')}），電路圖沒有對應的元件`);
    }
    // 手臂數 ↔ 手臂控制器
    // 場景沒認出手臂（例如模型沒標 coreModel）時改用成本表數量，那個落差已由 kind:arm 列出，不重複報
    const sceneArms = s.sources.scene ? sum(eq.filter(e => e.kinds.includes('arm')), 'scene') : 0;
    const arms = sceneArms || sum(bomEq.filter(e => e.kinds.includes('arm')), 'qty'), rc = comps.filter(x => x.kind === 'robot-controller').length;
    if (arms !== rc && (arms || rc)) add('arm-rc', '電控 ↔ 場景', 'warn', `手臂 ${arms} 支，電路圖的手臂控制器 ${rc} 台`);
    // 伺服軸 ↔ 驅動（電路圖有列軸時）
    const axes = s.electrical.axes.length, drives = sum(bomEq.filter(e => e.kinds.includes('servo')), 'qty');
    if (axes && s.sources.bom && axes !== drives) add('axes-drives', '電控 ↔ 成本表', 'info', `電路圖列了 ${axes} 軸，成本表伺服／驅動類合計 ${drives}（一行可能含多軸，請核對）`);
    // 場景的安全裝置 ↔ 電路圖的防護裝置（guards）：安全頁固定畫急停，防護裝置依 guards 畫在專用安全通道，不在一般 I/O 表
    const guards = [s.electrical.guards, ...s.electrical.io.map(x => x.function), ...comps.map(c => c.title)].join('\n');
    const dev = eq.filter(e => e.kinds.includes('safety-device') && e.scene > 0);
    const need = [['door-switch', /門|互鎖/, '門開關'], ['light-curtain', /光柵|光幕/, '光柵'], ['safety-scanner', /雷射掃描|區域掃描|scanner/i, '安全雷射掃描器']];
    for (const [model, re, label] of need) if (dev.some(e => e.modelId === model) && !re.test(guards))
      add(`safety-io:${model}`, '電控 ↔ 場景', 'warn', `場景有${label}，電路圖的防護裝置（guards）、I/O 與元件都沒有提到`);
    if (dev.length && !comps.some(c => c.kind === 'safety')) add('safety-ctrl', '電控 ↔ 場景', 'warn', `場景有安全裝置（${dev.map(e => e.modelId).join('、')}），電路圖沒有安全控制器或安全繼電器`);
  }

  // 節拍
  const c = s.cycle, diff = (a, b) => Math.abs(a - b) / Math.max(a, b);
  if (c.spec != null && c.schedule != null && diff(c.spec, c.schedule) > cycleTolerance)
    add('cycle-spec', '節拍', 'warn', `規格摘要寫 ${c.spec} s，3D 排程的每件節拍 ${c.schedule} s（差 ${Math.round(diff(c.spec, c.schedule) * 100)}%）；規格摘要那一行：${c.specText}`);
  if (c.feasibility != null && c.schedule != null && diff(c.feasibility, c.schedule) > cycleTolerance)
    add('cycle-feas', '節拍', 'warn', `可行性分析估算 ${c.feasibility} s，3D 排程 ${c.schedule} s（差 ${Math.round(diff(c.feasibility, c.schedule) * 100)}%）`);
  if (c.schedule == null && (c.spec != null || c.feasibility != null)) add('cycle-none', '節拍', 'info', '3D 排程沒有每件節拍（core 的 cycle 分析需要 stations 與重複的循環），沒辦法和規格摘要比');
  return out;
}

export function solutionMarkdown(s, findings) {
  const src = Object.entries(s.sources).filter(([, v]) => v).map(([k]) => ({ bom: '成本表', scene: '場景', circuit: '電路圖資料', cycle: '3D 排程節拍', spec: '規格摘要', feasibility: '可行性分析' }[k])).join('、');
  return [`# 方案資料一致性：${s.project}`, '', `來源：${src || '（沒有）'}。只列清單，不改任何來源；確認過不是問題的項目，把代號加進 studio.json 的 \`solutionIgnore\`。`, '',
    findings.length ? '| 代號 | 項目 | 等級 | 說明 |\n|---|---|---|---|\n' + findings.map(f => `| \`${f.id}\` | ${f.topic} | ${f.level === 'warn' ? '不一致' : '請核對'} | ${f.message.replace(/\|/g, '／')} |`).join('\n') : '沒有發現不一致。', '',
    `設備 ${s.equipment.length} 項（成本表 ${s.equipment.filter(e => e.source === 'bom').length}、場景另有 ${s.equipment.filter(e => e.source === 'scene').length}）；電控元件 ${s.electrical?.components.length ?? '—'}、I/O ${s.electrical?.io.length ?? '—'}；節拍：3D ${s.cycle.schedule ?? '—'} s、規格摘要 ${s.cycle.spec ?? '—'} s、可行性 ${s.cycle.feasibility ?? '—'} s。`, ''].join('\n');
}

// ---------------------------------------------------------------- 一次跑完（命令列與介面用）
// J：projectPaths；coreDir：這個專案用的 core；db：元件資料庫（可為 null）；pkey：資料庫的專案代號；runCycleFn：取 3D 節拍（checks.mjs 的 runCycle）
export async function collectSolution({ J, coreDir, db = null, pkey, runCycleFn = null, scene: wantScene = true }) {
  const notes = [];
  const b = db ? db.bom.get(pkey) : null;
  let inv = null;
  if (wantScene) { const r = await sceneInventory(coreDir, J.dir); if (r.error) notes.push(`場景沒有建出來：${r.error.split('\n')[0]}`); else inv = r.list; }
  const circuit = findCircuit(J.dir);
  let cycle = null;
  if (runCycleFn) { const c = await runCycleFn().catch(e => ({ ok: false, error: String(e.message || e) })); if (c.ok && Number.isFinite(c.cycle)) cycle = c; }
  const fe = db ? db.assess.latest(pkey, 'feasibility') : null;
  const sol = buildSolution({ project: pkey, bom: b ? { lines: b.lines } : null, scene: inv, circuit: circuit?.data || null, cycle, spec: specCycle(readText(J.agents)), feasibility: fe?.data || null,
    physics: readJson(join(J.plan, 'physics.json'), null) });
  if (!b) notes.push('沒有成本表（平台的 BOM）');
  if (!circuit) notes.push('沒有電路圖資料（circuit-data.json）');
  const m = designOf(J);
  if (m) sol.design = { rev: m.rev, findings: designCheck(m, { lines: b?.lines || null, circuit: circuit?.data || null }) };
  // 選用的 AOI 方案和設計資料、成本表用的是不是同一組元件；沒有設計資料的專案不查
  const chosen = db?.aoi.list(pkey).find(s => s.status === 'chosen'), mm = readJson(join(J.dir, 'web', 'machine.json'), null);
  if (chosen && mm) try { const O = await import('./optics-place.mjs'), found = O.opticsFindings(mm, O.planOf(db, chosen), b?.lines || []); sol.optics = { findings: found }; } catch (e) { notes.push(`選用的光學方案沒辦法比對：${e.message}`); }
  return { solution: sol, notes };
}
