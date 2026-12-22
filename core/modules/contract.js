// 機構模組的契約（core 1.26.0，內部產品化 D1）：元件（core/models）之上的一層，
// 由元件＋加工件組成、完成一個功能的機構（入料、翻轉、料盤供料…），對應公司真實的機構設計。
//
// 寫法沿用模型：模組檔案輸出 { meta, create(params) → inst }，在 core/modules/index.js 的 MODULES 登記。
//
// meta（靜態說明，目錄頁與 modules 檢查讀這裡）
//   id、name、category        id 用小寫英數與連字號，不能和 core/models 的模型 id 重複
//   maturity                 成熟度 'M0'～'M3'（MATURITY）；M0 概念沒有圖號，不檢查規格系列
//   source                   從哪幾站萃取：['MotorBodyAOI-1st', …]
//   params                   可調參數 { key: { value, min, max, step?, label?, unit? } }（同模型）
//   series                   真實設計有的規格系列 [{ name, params: { key: 值 | [值…] | { min, max } } }]；
//                            沒列在系列裡的參數不限制。參數落在所有系列外時模組照樣建得出來，但標「需設計變更」
//   limits                   工件尺寸與重量上限等說明（選填，目錄頁顯示）：{ workpiece: { w, d, h, mass } }
//   states                   可動狀態（同模型），modules 檢查從最小走到最大
//   designChangeDays         超出規格系列時成本表多的設計工時（人日，預設 5）
//   verify.allow             模組內部已驗證的接觸放行 [{ why, test(a, b, ctx) }]；只用在同一個模組實例裡的零件之間，
//                            要窄、逐條寫原因（ctx.root 是這個模組實例的根群組）
//   usage                    用法範例（目錄頁顯示）
//
// inst（create 回傳；跟參數有關的都在這裡算）
//   root                     根群組：用 tagModule(root, meta, params) 標記
//   set(state)               可動狀態（選填）
//   ports                    介面埠 [{ id, kind, pos: [x, y, z], dir?: [x, y, z], size?: [w, h, d], note? }]（root 座標，mm）
//                            kind：PORT_KINDS（取放點、輸送入出口、安裝面、佔地、維修空間、工具安裝面、工作點、輸送面）
//                            on：埠跟著哪個物件動（Object3D，pos、dir 改用它的座標）；省略＝root（core/machine 用）
//   actions                  命名的動作 { 名稱: { T, ease?, set?, note? } }，時間由行程與速度算（用下面的 action()），不手填；
//                            set：動作結束時的狀態 { 狀態: 值 }（core/machine 用它播放）
//   bom                      [{ kind: 'buy'|'make'|'labor', code?, model?, name, qty, unit? }]；用 moduleBom() 補設計變更工時
//   electrical               { axes: [{ id, kind, note? }], di: [{ id, note }], do: [{ id, note }],
//                              cylinders: [{ id, bore, stroke, note? }], safety: [{ id, kind, note? }] }
//
// 進版控並隨 Pages 發布的 core/modules/ 只放包絡加外觀細節等級的幾何（2026-12-19 拍板），
// 真實 CAD、圖面與成本只放元件庫（只留本機）。
import { sCurveTime, trapezoid } from '../robot/motion.js';

export const MATURITY = {
  M0: { label: '概念', grade: 'C', say: '示意' },
  M1: { label: '已設計', grade: 'B', say: '設計完成、未製作' },
  M2: { label: '已製作', grade: 'A', say: '有實績' },
  M3: { label: '已驗證', grade: 'A', say: '標準模組' },
};
export const PORT_KINDS = {
  pick: '取料點', place: '放料點', 'flow-in': '輸送入口', 'flow-out': '輸送出口',
  mount: '安裝面', footprint: '佔地', service: '維修空間', tool: '工具安裝面', tcp: '工作點', belt: '輸送面（隨輸送前進）',
};
export const BOM_KINDS = { buy: '市購件', make: '加工件', labor: '工時' };
export const PART_CODE = /^P-\d{5}$/;

export const moduleDefaults = meta => Object.fromEntries(Object.entries(meta.params || {}).map(([k, v]) => [k, v.value]));

// 模組內部的放行規則：tagModule 登記，core/verify/scene.mjs 依根群組的 coreModule 取用（函式不放進 userData）
const ALLOW = new Map();
export const moduleAllowOf = id => ALLOW.get(id) || [];

/** 規格系列判定：{ inSeries: true|false|null（M0 或沒有系列）, series: 符合的系列名稱, outside: [超出的參數] } */
export function seriesCheck(meta, params) {
  const list = meta.series || [];
  if (meta.maturity === 'M0' || !list.length) return { inSeries: null, series: null, outside: [] };
  const fits = (rule, v) => Array.isArray(rule) ? rule.includes(v) : rule && typeof rule === 'object' ? v >= rule.min && v <= rule.max : v === rule;
  let best = null;
  for (const s of list) {
    const outside = Object.entries(s.params || {}).filter(([k, rule]) => !fits(rule, params[k])).map(([k]) => k);
    if (!outside.length) return { inSeries: true, series: s.name, outside: [] };
    if (!best || outside.length < best.outside.length) best = { series: s.name, outside };
  }
  return { inSeries: false, series: best.series, outside: best.outside };
}

/** 標記模組根群組：coreModule、參數、成熟度、規格系列判定；並登記模組內部的放行規則 */
export function tagModule(root, meta, params) {
  const s = seriesCheck(meta, params);
  Object.assign(root.userData, {
    coreModule: meta.id, coreModuleParams: { ...params }, maturity: meta.maturity,
    ...(s.inSeries === false ? { designChange: `超出規格系列 ${s.series}：${s.outside.join('、')}` } : {}),
  });
  if (meta.verify?.allow?.length && !ALLOW.has(meta.id)) ALLOW.set(meta.id, meta.verify.allow);
  return root;
}

/** 動作時間：行程 stroke（mm 或 rad）、速度 v、選填加速度 a；profile 's'（五次 S 曲線，預設）或 'trap'（梯形）；dwell 停留、min 最短 */
export function action(stroke, v, { a = 0, profile = 's', dwell = 0, min = 0, note } = {}) {
  if (profile === 'trap') {
    if (!(a > 0)) throw new Error('action：梯形曲線要給加速度 a');
    const r = trapezoid(stroke, v, a);
    return { T: Math.max(min, r.T) + dwell, ease: r.ease, ...(note ? { note } : {}) };
  }
  return { T: Math.max(min, sCurveTime(stroke, v, a)) + dwell, ...(note ? { note } : {}) };
}

/** BOM：超出規格系列時補一行設計工時 */
export function moduleBom(meta, params, lines) {
  const s = seriesCheck(meta, params);
  return s.inSeries === false ? [...lines, { kind: 'labor', name: `設計變更（超出 ${s.series}：${s.outside.join('、')}）`, qty: meta.designChangeDays ?? 5, unit: '人日' }] : lines;
}

/** 契約檢查：回傳錯誤訊息陣列（空陣列＝通過）。inst 可省略，只查 meta */
export function validateModule(mod, inst = null, { modelIds = [] } = {}) {
  const e = [], m = mod?.meta || {};
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.id || '')) e.push(`meta.id 要用小寫英數與連字號（收到 ${m.id}）`);
  if (modelIds.includes(m.id)) e.push(`meta.id ${m.id} 和 core/models 的模型重複`);
  for (const k of ['name', 'category']) if (!m[k]) e.push(`meta.${k} 沒填`);
  if (!MATURITY[m.maturity]) e.push(`meta.maturity 要是 ${Object.keys(MATURITY).join('／')}（收到 ${m.maturity}）`);
  if (!Array.isArray(m.source)) e.push('meta.source 要是陣列（從哪幾站萃取）');
  for (const [k, p] of Object.entries(m.params || {})) if (![p.value, p.min, p.max].every(Number.isFinite) || p.value < p.min || p.value > p.max) e.push(`meta.params.${k} 要有 value／min／max，且 min ≤ value ≤ max`);
  for (const [k, s] of Object.entries(m.states || {})) if (![s.value, s.min, s.max].every(Number.isFinite)) e.push(`meta.states.${k} 要有 value／min／max`);
  for (const s of m.series || []) {
    if (!s.name) e.push('meta.series 每個系列要有 name');
    for (const k of Object.keys(s.params || {})) if (!(k in (m.params || {}))) e.push(`meta.series ${s.name} 的參數 ${k} 不在 meta.params`);
  }
  if (m.maturity && m.maturity !== 'M0' && !(m.series || []).length) e.push(`成熟度 ${m.maturity} 要有規格系列（meta.series）`);
  if (typeof mod?.create !== 'function') e.push('缺 create(params)');
  if (!inst) return e;

  if (inst.root?.userData?.coreModule !== m.id) e.push('root 沒有用 tagModule() 標記（userData.coreModule）');
  const vec = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const ids = new Set();
  for (const p of inst.ports || []) {
    if (!p.id || ids.has(p.id)) e.push(`介面埠 id 空白或重複（${p.id}）`); ids.add(p.id);
    if (!PORT_KINDS[p.kind]) e.push(`介面埠 ${p.id} 的 kind 要是 ${Object.keys(PORT_KINDS).join('／')}`);
    if (!vec(p.pos)) e.push(`介面埠 ${p.id} 的 pos 要是 [x, y, z]`);
    if (p.dir && !vec(p.dir)) e.push(`介面埠 ${p.id} 的 dir 要是 [x, y, z]`);
  }
  if (!(inst.ports || []).length) e.push('沒有介面埠（ports）：至少要有安裝面或佔地');
  for (const [n, a] of Object.entries(inst.actions || {})) if (!Number.isFinite(a?.T) || a.T < 0) e.push(`動作「${n}」的時間 T 要是 ≥ 0 的數字（用 action() 算）`);
  for (const l of inst.bom || []) {
    if (!BOM_KINDS[l.kind]) e.push(`BOM「${l.name}」的 kind 要是 ${Object.keys(BOM_KINDS).join('／')}`);
    if (!l.name || !(l.qty > 0)) e.push(`BOM 每行要有 name 與 qty > 0（${l.name || '沒有名稱'}）`);
    if (l.code && !PART_CODE.test(l.code)) e.push(`BOM「${l.name}」的元件編號格式不對（${l.code}）`);
  }
  const el = inst.electrical || {};
  for (const k of ['axes', 'di', 'do', 'cylinders', 'safety']) if (el[k] && !Array.isArray(el[k])) e.push(`electrical.${k} 要是陣列`);
  for (const c of el.cylinders || []) if (!(c.bore > 0 && c.stroke > 0)) e.push(`氣缸 ${c.id} 要有缸徑 bore 與行程 stroke`);
  return e;
}
