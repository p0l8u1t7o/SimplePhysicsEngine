// 場景 ↔ BOM（check.mjs 的 bom，評估平台 Q9）：場景裡用到的共用模型，成本表（平台的 BOM）有沒有列。
//   場景：標 userData.coreModel 的物件（共用模型的根），自己或祖先標 userData.noBom（現場既有設備等，寫原因）的不算；有 userData.partRef（元件編號）的優先用編號比對，沒有才用模型 id 比對 BOM 行的元件 model_id。
//   BOM：環境變數 VS3D_BOM_JSON 指的檔（studio 跑檢查前寫出），或本庫的 studio（有本機資料庫時執行 vs3d parts bom @<站> --json）；都沒有就略過。
// 舊站只警告、不擋部署；新站（project.json 的 "strict": true）有落差就不通過：場景有、BOM 沒有（沒列進成本）；BOM 有模型、場景沒有（沒畫出來；軟體、備品這類不畫的在 BOM 標 noScene）。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

// 機構模組（core/modules，根群組 userData.coreModule，core 1.26.0）以模組為單位：模組根群組算一行（kind: 'module'，
//   model 是模組 id，partRef 是模組主檔的元件編號），模組裡的模型不另外算（它們在模組的 BOM 裡）。場景裡沒有模組時結果和原本相同。
// noBom 找到設計資料的項目為止：新設備裝在既有設備上時，不能跟著既有設備一起略過（1.43.0）
const skipBom = o => { for (let p = o; p; p = p.parent) { if (p.userData?.noBom) return true; if (p.userData?.machineItem) return false; } return false; };
export function sceneInventory(scene) {
  const out = [];
  // 設計資料的項目（compileMachine 標的 machineItem）各自算一項：裝在別的模型上時會是它的子物件，不能當成那個模型裡的零件（1.42.0）
  const inModule = o => { if (o.userData.machineItem) return false; for (let p = o.parent; p; p = p.parent) if (p.userData?.coreModule) return true; return false; };
  scene.traverse(o => {
    if (o.userData?.coreModule) {
      if (skipBom(o)) return;
      if (inModule(o)) return;                                             // 模組裡再包模組只算外層
      const path = []; for (let x = o; x && x.parent; x = x.parent) if (x.name) path.unshift(x.name);
      out.push({ model: o.userData.coreModule, kind: 'module', partRef: o.userData.partRef || null, path: path.join('/') });
      return;
    }
    if (!o.userData?.coreModel) return;
    if (inModule(o)) return;
    if (skipBom(o)) return;      // 現場既有、不在這次採購範圍的設備：userData.noBom = '原因'
    // 模型裡面又包模型（例如相機的鏡頭）只算外層；站自己裝在別的模型上的採購件（手臂工具上的滑台、滑座上的起子）
    // 有標元件編號 partRef 或 userData.bomCount，照常各算一項（1.51.0）
    if (!o.userData.machineItem && !o.userData.partRef && !o.userData.bomCount) for (let p = o.parent; p; p = p.parent) if (p.userData?.coreModel && !p.userData.coreModelPart) return;
    if (o.userData.coreModelPart) return;
    const path = []; for (let x = o; x && x.parent; x = x.parent) if (x.name) path.unshift(x.name);
    out.push({ model: o.userData.coreModel, partRef: o.userData.partRef || null, path: path.join('/') });
  });
  return out;
}

export function compareBom(inv, lines) {
  const withModel = lines.filter(l => l.model_id || l.code), used = new Map(), matchedScene = new Set();
  for (const s of inv) {
    // 同一元件可以分列多行（不同站別或用途）：先補滿前一行的數量，再對到下一行；都滿了就記在第一行
    const same = withModel.filter(l => s.partRef ? l.code === s.partRef : l.model_id === s.model);
    const hit = same.find(l => (used.get(l) || 0) < (l.qty ?? 1)) || same[0];
    if (hit) { used.set(hit, (used.get(hit) || 0) + 1); matchedScene.add(s); }
  }
  const group = list => Object.values(list.reduce((m, s) => { const k = s.partRef || s.model; (m[k] ||= { model: s.model, partRef: s.partRef, count: 0, paths: [] }).count++; m[k].paths.length < 3 && m[k].paths.push(s.path); return m; }, {}));
  const sceneOnly = group(inv.filter(s => !matchedScene.has(s)));
  const bomOnly = lines.filter(l => l.model_id && !l.no_scene && !used.has(l)).map(l => ({ line: l.line, code: l.code, model: l.model_id, name: l.name }));
  return { sceneModels: inv.length, bomLines: lines.length, matched: matchedScene.size, sceneOnly, bomOnly };
}

// BOM 的來源：VS3D_BOM_JSON，或本庫 studio 的命令列（站的資料夾往上兩層是本庫根目錄）
export function loadBom(dir) {
  const env = process.env.VS3D_BOM_JSON;
  // 來源會寫進 review（進版控、公開）：不記本機絕對路徑。平台匯出的站內 BOM 和直接查資料庫是同一份資料，寫同一個名稱
  if (env && existsSync(env)) return { source: resolve(env) === resolve(dir, '.studio', 'bom.json') ? `studio（@${basename(dir)}）` : basename(env), ...JSON.parse(readFileSync(env, 'utf8')) };
  const root = resolve(dir, '..', '..'), cli = join(root, 'studio', 'vs3d.mjs');
  if (!existsSync(cli) || !existsSync(join(root, 'studio', 'data', 'studio.db'))) return null;
  const r = spawnSync(process.execPath, [cli, 'parts', 'bom', '@' + basename(dir), '--json'], { encoding: 'utf8', cwd: root, windowsHide: true });
  if (r.status !== 0) return { missing: true };      // 有平台資料庫，但這站沒有成本表
  try { return { source: `studio（@${basename(dir)}）`, ...JSON.parse(r.stdout) }; } catch { return null; }
}

// strict（新站，project.json 的 "strict": true；core/SITE-RULES.md 完成定義第 6 項）：有落差、或本機有平台資料庫卻沒有成本表，就不通過。
//   舊站只警告。沒有平台資料庫（例如 CI）一律略過。
export function verifyBom(scene, dir, { strict = false } = {}) {
  const bom = loadBom(dir);
  if (!bom) return { ok: true, applicable: false };
  if (bom.missing) return strict ? { ok: false, applicable: true, strict, sceneModels: 0, bomLines: 0, matched: 0, sceneOnly: [], bomOnly: [],
    warnings: ['新站要有成本表：寫好 .studio/plan/bom.json 後執行 node studio/vs3d.mjs assess "<站>" --repo import（core/SITE-RULES.md「評估簡報與成本表」）'] } : { ok: true, applicable: false };
  const r = compareBom(sceneInventory(scene), bom.lines || []);
  const warnings = [...r.sceneOnly.map(s => `場景有 ${s.partRef || s.model} ×${s.count}（${s.paths[0] || ''}），成本表沒有：沒列進成本，或建立模型時沒帶 partRef`),
    ...r.bomOnly.map(b => `成本表 ${b.line} ${b.code} ${b.name}（模型 ${b.model}）場景裡沒有：沒畫出來；不畫的在 BOM 標 noScene`)];
  // 新站的評估簡報（docs/ 只留本機）：還沒產生只提醒，不擋（樣板與 Python 不一定每台都有）
  const notes = strict && !(existsSync(join(dir, 'docs', 'assessment')) && readdirSync(join(dir, 'docs', 'assessment')).some(f => f.endsWith('.pptx')))
    ? ['還沒有評估簡報：3D 完成、截圖拍好後執行 node studio/vs3d.mjs assess "<站>" --repo deck（輸出到 docs/assessment/）'] : [];
  return { ok: !strict || !warnings.length, applicable: true, ...(strict ? { strict } : {}), source: bom.source, ...r, warnings: [...warnings, ...notes] };
}
