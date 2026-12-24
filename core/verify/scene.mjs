// 全場干涉與閃爍檢查（所有專案共用）：直接用網頁同一份場景（web/js/project.js）。
// 1. 動態：沿動畫取樣，世界位置會變的零件對固定零件與其他會動零件做有向包圍盒（OBB）分離軸檢查。
//    同一剛體、直接相連的上下游關節、伸縮件、套筒、導軌滑座視為安裝關係不檢查。
// 2. 靜態：不同模組（或同模組不同工位）的固定零件互相穿插 → 架設位置相撞。
// 3. 重合面：兩零件有同向、同平面且面積重疊的面 → 深度互搶造成閃爍（對數深度緩衝也無法解決）。
// OBB 對圓柱、球為保守外框，曲面另以頂點射線複核；穿插門檻 2 mm。不是連續碰撞證明。
import * as THREE from 'three';
import { moduleAllowOf } from '../modules/contract.js';
import { obb, gap } from '../geom/obb.js';
import { countHits, plainMesh } from './tri-bvh.mjs';
export { obb, gap };       // 站的檢查從這裡引用

export const TOL = 2;                       // 預設穿插門檻 mm（設備尺度）
export const ZF = { dist: .6, area: 25 };    // 預設重合面：距離 mm、重疊面積 mm²

// 專案可在 verify 設定裡標記：
//   物件 userData.fx         效果（噴霧、光束），不是實體
//   物件 userData.nonSolid  core 自己標的非實體（粒子流體、布料、雨雪與板面積雪、CFD 結果顯示），和 fx 一樣略過。
//                          不用 fluid／cloth 這類通用名稱判斷：站裡會用同名欄位放別的東西（例如酸鹼滴定的瓶子群組 userData.fluid 是液面物件）
//   物件 userData.guide = id 導軌；移動件 userData.on = id 在其上滑行
//   物件 userData.nested = 另一個關節物件：套筒式伸縮（內外管）
//   verify.compareFixed(a, b, ctx) → true：同一模組、同一工位的兩個固定件也要比（預設不比；例如同一區的鄰槽、外掛件對鄰設備）
export function verifyScene(project, scene, {
  dt, probes: nProbes = 60, zfightTimes = 11, strict = false, report = () => { },
} = {}) {
  const cfg = project.verify || {}, total = project.total;
  const DT = dt ?? cfg.dt ?? Math.max(.05, +(total / 400).toPrecision(2));
  // InstancedMesh 逐個實例展開成代理網格（同一份幾何；parent 指向原物件，不加進場景），每次取樣後同步矩陣
  const proxies = [], instOf = new Map();
  const sample = t => { project.apply(t); scene.updateMatrixWorld(true); for (const p of proxies) { const I = instOf.get(p); I.im.getMatrixAt(I.i, p.matrix); p.matrixWorld.multiplyMatrices(I.im.matrixWorld, p.matrix); } };
  const skip = cfg.skip || (() => false);

  // ---------------------------------------------------------------- 零件清單與分類
  // userData.deforming（core 1.27.0）：每格都在變形的網格（core/physics 線材視圖等），t=0 的形狀不代表之後，不進這裡的比對；
  // 它的間隙由產生它的模擬自己量（例如 ropeStats、rope 的 maxPenetration），數量記在結果的 deforming
  const meshes = []; let deforming = 0, instancesSkipped = 0;
  scene.traverse(o => {
    if (!o.isMesh || !o.geometry) return;
    for (let p = o; p; p = p.parent) { const u = p.userData; if (u.fx || u.nonSolid || skip(p)) return; }
    for (let p = o; p; p = p.parent) if (p.userData.deforming) { deforming++; return; }
    if (o.isInstancedMesh) {
      // 小五金（最大邊 < INST_MIN）與數量太多的陣列不展開，只記數量
      const n = o.instanceMatrix.count; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const size = Math.max(...o.geometry.boundingBox.getSize(new THREE.Vector3()).toArray()), M = new THREE.Matrix4(); o.getMatrixAt(0, M);
      if (n > INST_MAX || size * Math.max(M.getMaxScaleOnAxis(), 1e-6) < INST_MIN) { instancesSkipped += n; return; }
      for (let i = 0; i < n; i++) { const p = new THREE.Mesh(o.geometry, o.material); p.parent = o; p.matrixAutoUpdate = false; p.name = o.name; p.userData = o.userData; instOf.set(p, { im: o, i }); proxies.push(p); meshes.push(p); }
      return;
    }
    meshes.push(o);
  });
  // 設計資料（core/machine）的項目會掛在別的項目底下（手臂裝在底座上），所以以最近的項目（userData.machineItem）當一台設備；
  // 只看最上層的話，掛在同一個母體底下的設備彼此撞到也不會比
  const itemRoot = o => { for (let p = o; p && p !== scene; p = p.parent) if (p.userData.machineItem) return p; return null; };
  const topModule = o => { const it = itemRoot(o); if (it) return it.userData.machineItem; let p = o; while (p.parent && p.parent !== scene) p = p.parent; return p.name || 'misc'; };
  const moduleOf = o => cfg.moduleOf?.(o) ?? topModule(o);
  sample(0);
  const info = new Map(meshes.map(m => [m, { module: moduleOf(m), station: cfg.stationOf?.(m) ?? 'misc' }]));

  // 關節：局部矩陣在動畫中會變的物件；剛體 = 最近的關節祖先
  const objs = []; scene.traverse(o => objs.push(o)); objs.push(...proxies);
  const local0 = new Map(objs.map(o => [o, o.matrix.clone()])), joints = new Set();
  // verify.probeTimes（1.48.1）：流程很長（數十分鐘）的站，60 個等分時間點會漏掉只動幾秒的零件（腔門、氣缸），把它當成固定件；站可以另外給取樣時間
  // verify.sampleTimes（1.48.1）：等間隔之外再加的干涉取樣時間，給很長的流程在手臂擺動的那幾秒加密
  const at = []; for (let t = 0; t <= total + 1e-9; t += DT) at.push(t);
  if (cfg.sampleTimes?.length) { at.push(...cfg.sampleTimes.filter(t => t >= 0 && t <= total)); at.sort((a, b) => a - b); }
  // 探測時刻包含全部干涉取樣時刻：只看 60 個等分點時，長片裡 1～2 s 的伸出縮回會被當成固定件
  const probes = [...Array.from({ length: nProbes }, (_, i) => total * (i + .5) / nProbes), ...(cfg.probeTimes || []).filter(t => t >= 0 && t <= total), ...at];
  const sameMatrix = (a, b) => { for (let i = 0; i < 16; i++) if (Math.abs(a.elements[i] - b.elements[i]) > 1e-6) return false; return true; };   // 容差：浮點誤差不算會動
  for (const t of probes) { sample(t); for (const o of objs) if (!joints.has(o) && !sameMatrix(o.matrix, local0.get(o))) joints.add(o); }
  // 只在原地自轉的軸對稱零件（滾輪、輪轂）：世界中心與軸向都不變，視為固定。
  // 軸向也要比：繞別的軸公轉的關節殼（例如中心剛好在 J1 軸上的 J2 殼）中心不動但軸向會轉，它屬於上游剛體。
  const AXI = new Set(['CylinderGeometry', 'LatheGeometry', 'SphereGeometry', 'TorusGeometry']);
  const AXIS_COL = { CylinderGeometry: 1, LatheGeometry: 1, TorusGeometry: 2 };
  const axisOf = m => AXIS_COL[m.geometry.type] == null ? null : new THREE.Vector3().setFromMatrixColumn(m.matrixWorld, AXIS_COL[m.geometry.type]).normalize();
  const moved = new Set(), stretch = new Set(), c0 = new Map(), a0 = new Map();
  sample(0); for (const m of meshes) { c0.set(m, new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3())); if (AXI.has(m.geometry.type)) a0.set(m, axisOf(m)); }
  const s0 = new Map(objs.map(o => [o, o.scale.clone()]));
  for (const t of probes) {
    sample(t);
    for (const m of meshes) {
      if (!AXI.has(m.geometry.type) || moved.has(m)) continue;
      const a = a0.get(m), turned = a && Math.abs(axisOf(m).dot(a)) < .9999;
      if (turned || new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3()).distanceTo(c0.get(m)) > .5) moved.add(m);
    }
    for (const o of objs) if (!o.scale.equals(s0.get(o))) stretch.add(o);
  }
  const stretched = m => { for (let p = m; p && p !== scene; p = p.parent) if (stretch.has(p)) return true; return false; };   // 以中心對稱伸縮的圓柱中心不動，但不是自轉件
  const spinner = new Set(meshes.filter(m => AXI.has(m.geometry.type) && !moved.has(m) && !stretched(m)));
  // 快取：大型場景（數千個會動零件）每次重走子樹會讓檢查跑上數小時
  const sjCache = new Map(), bodyCache = new Map();
  const spinnerJoint = p => { if (sjCache.has(p)) return sjCache.get(p); let only = true; p.traverse(c => { if (c.isMesh && !spinner.has(c)) only = false; }); sjCache.set(p, only); return only; };
  // 自轉件本身不算關節，但仍屬於它所在的會動群組（例如繞自身軸轉的肩部屬於 J1）；只在固定群組裡的自轉件（滾輪）才是固定件
  const bodyOf = o => { if (!o) return null; if (bodyCache.has(o)) return bodyCache.get(o); let r = null; for (let p = spinner.has(o) ? o.parent : o; p && p !== scene; p = p.parent) if (joints.has(p) && !spinnerJoint(p)) { r = p; break; } bodyCache.set(o, r); return r; };
  // 移動件在指定導軌上：導軌 userData.guide = id，移動件（所屬剛體）userData.on = id
  const guideOn = (a, b) => { const A = bodyOf(a), B = bodyOf(b); return !!((A && A.userData.on && b.userData.guide === A.userData.on) || (B && B.userData.on && a.userData.guide === B.userData.on)); };
  const parentBody = b => bodyOf(b.parent);
  const movingSet = new Set(meshes.filter(m => bodyOf(m) && !spinner.has(m)));
  const moving = [...movingSet], fixed = meshes.filter(m => !bodyOf(m) || spinner.has(m));   // 自轉件外框不變，以固定件取樣即可
  const visible = o => { const I = instOf.get(o); if (I && (I.i >= I.im.count || Math.abs(o.matrix.determinant()) < 1e-9)) return false; for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  const ctx = { info, bodyOf, parentBody, moduleOf: m => info.get(m).module, scene };
  // 門檻可依模組調整（例如精密產品用 0.01 mm）：verify.thresholds = { 模組名: { tol, dist, area } }；兩零件取較嚴者
  const TH = cfg.thresholds || {};
  const th = m => TH[info.get(m)?.module] || {};
  // core/physics 烘焙的物體（祖先有 userData.physics）：接觸本來就有幾 mm 的穿透，和任何零件的穿插門檻放寬到 verify.physics.restTol（預設 8 mm）
  const phys = m => { for (let p = m; p; p = p.parent) if (p.userData.physics) return true; return false; }, PHYS = cfg.physics?.restTol ?? 8;
  const pair = (a, b) => { const A = th(a), B = th(b), tol = Math.min(A.tol ?? TOL, B.tol ?? TOL); return { tol: phys(a) || phys(b) ? Math.max(tol, PHYS) : tol, dist: Math.min(A.dist ?? ZF.dist, B.dist ?? ZF.dist), area: Math.min(A.area ?? ZF.area, B.area ?? ZF.area) }; };

  // ---------------------------------------------------------------- 允許的接觸（逐條說明原因）
  // 線材群組（cable-routing 的 userData.cable）：端點落在對方外框（放大「半徑＋30 mm」）裡就是接入。
  // 2026-11-08 起只放行端點附近：之前整對放行，長線只要一端在對方外框裡，沿線的穿插全部看不到（REQUESTS「cableEndIn」）
  const cableOf = m => { for (let p = m; p; p = p.parent) if (p.userData.cable) return p; return null; };
  // 只放行小型安裝五金本身（線夾、格蘭頭、護套、支撐柱）；線材外皮、線槽、拖鏈照常檢查
  const MOUNT = new Set(['clamp', 'gland', 'strain-relief', 'support']);
  const hardwareOf = m => MOUNT.has(m.userData.routingHardware) ? m : null;
  // 回傳落在 b 外框裡的端點（世界座標）與放行半徑；沒有就是 null
  function cableEndIn(a, b) {
    const c = cableOf(a); if (!c) return null;
    const pts = c.userData.cable.points; if (!Array.isArray(pts) || !pts.length) return null;   // 沒有端點資料的標記（例如舊版線材視圖的 cable: true）不放行
    const r = (c.userData.cable.radius || 3) + 30;
    const box = new THREE.Box3().setFromObject(b).expandByScalar(r);
    const ends = [pts[0], pts.at(-1)].map(q => new THREE.Vector3(...q).applyMatrix4(c.matrixWorld)).filter(p => box.containsPoint(p));
    return ends.length ? { ends, r2: r * r } : null;
  }
  // 確定穿插之後才判斷：端點附近（半徑＋30 mm）以外的取樣點都沒有在對方體內，才算接入
  function cableEndOnly(a, b, tol) {
    const e = [cableEndIn(a, b), cableEndIn(b, a)].filter(Boolean); if (!e.length) return false;
    const ends = e.flatMap(x => x.ends.map(p => ({ p, r2: x.r2 })));
    return !vertexInside(a, b, tol, p => ends.some(x => p.distanceToSquared(x.p) < x.r2));
  }
  // 固定件的 bodyOf 為 null：「同一剛體」必須是同一個非 null 關節，否則固定件之間、頂層移動件對所有固定件都會被放行。
  // 移動件只對「安裝它的上游零件」放行：上游剛體相同，且該零件就在移動件的父群組底下（同一台設備）。
  const inside = (o, root) => { for (let p = o; p; p = p.parent) if (p === root) return true; return false; };
  // 共用模型的根群組（userData.coreModel）只是包裝：模型裡的移動件視為裝在「模型所在的那一台設備」上，
  // 所以往上跳過這些根群組再判斷。站把自己畫的零件換成共用模型（多一層 root）後，安裝關係和換用前相同。
  // 場景裡沒有 coreModel 標記時 hostOf(A) 就是 A.parent，和原本的判定完全一樣。
  const hostOf = A => { let p = instOf.has(A) ? A.parent.parent : A.parent; while (p && p.userData.coreModel && !p.userData.machineItem && p.parent && p.parent !== scene) p = p.parent; return p; };
  // 會改 scale 的關節（液面、視管、伸縮件；液面通常連 position 一起改，讓底部固定）只對直接父群組（同一個模型實例）放行：
  // 之前一律跳過模型根群組往上找，儲槽的視管會對整個儲槽區（鄰槽）都放行（2026-11-08）
  // 移動件直接掛在場景底下：場景不是「裝著它的設備」，不能因此對所有固定件放行。
  // 1.43.0 只處理設計資料的項目（machineItem）；1.47.0 起涵蓋所有移動件（手臂底座、工件、台車直接 scene.add 的寫法）。
  // 舊規則才放行的組合另外記在結果的 unhosted：舊站只警告，新站（project.json 的 strict）算干涉
  const loose = A => hostOf(A) === scene;
  const mountedOn = (A, m) => !loose(A) && bodyOf(m) === parentBody(A) && inside(m, stretch.has(A) ? A.parent : hostOf(A));
  const sameMount = (A, B) => !loose(A) && !loose(B) && parentBody(A) === parentBody(B) && (parentBody(A) !== null || hostOf(A) === hostOf(B));
  // 1.47.0 之前會放行：A 直接掛在場景底下（不是設計資料的項目），對方是固定件；伸縮件（stretch）另外對同樣掛在場景底下的移動件放行
  const wasFree = A => loose(A) && !A.userData.machineItem;
  const oldFree = (a, b) => { const A = bodyOf(a), B = bodyOf(b); return !!((A && wasFree(A) && !B) || (B && wasFree(B) && !A) || (A && B && wasFree(A) && wasFree(B) && (stretch.has(A) || stretch.has(B)))); };
  // 機構模組（core/modules，根群組 userData.coreModule）：模組 meta.verify.allow 是模組內部已驗證的接觸，
  // 只在兩個零件屬於同一個模組實例時套用（最近的模組根群組相同）。模組根群組不是包裝：模組是一台設備，
  // 安裝關係（hostOf）不跳過它。場景裡沒有模組時不加這條，放行清單與原本相同。
  const moduleRootOf = m => { for (let p = m.parent; p && p !== scene; p = p.parent) if (p.userData.coreModule) return p; return null; };
  let hasModules = false; scene.traverse(o => { if (o.userData.coreModule) hasModules = true; });
  const moduleAllow = hasModules ? [{ why: '機構模組內部已驗證的接觸（core/modules 各模組的 meta.verify.allow，只限同一個模組實例裡的零件）', test: (a, b) => {
    const R = moduleRootOf(a); if (!R || R !== moduleRootOf(b)) return false;
    return moduleAllowOf(R.userData.coreModule).some(r => r.test(a, b, { ...ctx, root: R }));
  } }] : [];
  const ALLOW = [
    { why: '同一剛體或直接相連的關節（導軌、滑座、轉軸裝在上游零件上）', mount: true, test: (a, b) => { const A = bodyOf(a), B = bodyOf(b); return (A && A === B) || (A && mountedOn(A, b)) || (B && mountedOn(B, a)); } },
    { why: '伸縮連桿（鏈條、活塞桿等長度會變的零件）與同一載體上的零件相接', mount: true, test: (a, b) => { const A = bodyOf(a), B = bodyOf(b); return (A && stretch.has(A) && (mountedOn(A, b) || (B && sameMount(A, B)))) || (B && stretch.has(B) && (mountedOn(B, a) || (A && sameMount(A, B)))); } },
    { why: '線材（core/electrical cable）端點接入接頭、端子或格蘭頭（只放行端點附近「半徑＋30 mm」的穿插，沿線其他地方照常檢查）；線材沿線間隙由各專案的配線檢查負責', late: cableEndOnly },
    { why: '線夾、格蘭頭、護套、支撐柱等小型配線五金（userData.routingHardware）夾在安裝面上', test: (a, b) => !!(hardwareOf(a) || hardwareOf(b)) },
    { why: '套筒式伸縮軸：外管與內管標記為 nested', test: (a, b) => { const A = bodyOf(a), B = bodyOf(b); return !!(A && B && (A.userData.nested === B || B.userData.nested === A)); } },
    { why: '移動件在指定導軌上滑行（導軌 userData.guide，移動件 userData.on）', test: (a, b) => guideOn(a, b) },
    ...moduleAllow,
    ...(cfg.allow || []).map(r => ({ why: r.why, test: (a, b) => r.test(a, b, ctx) })),
  ];
  const allowed = (a, b) => ALLOW.find(r => r.test?.(a, b));
  // 同一個 InstancedMesh 的實例彼此不比；同一個父群組的平行陣列，同編號的實例是同一台（停放車的車身、輪胎）；同一條拖鏈（carrier）的鏈節、線芯、端座是同一組件。其他陣列和它旁邊的東西照比
  const carrierOf = m => { for (let p = m.parent; p && p !== scene; p = p.parent) if (p.userData.routingHardware === 'carrier') return p; return null; };
  const sameInst = (a, b) => { const A = instOf.get(a), B = instOf.get(b); if (!A && !B) return false; if (A && B && (A.im === B.im || (A.im.parent === B.im.parent && A.i === B.i && A.im.instanceMatrix.count === B.im.instanceMatrix.count))) return true; const c = carrierOf(a); return !!c && c === carrierOf(b); };
  // 只靠安裝關係放行（其他規則都不放行）、而且不是同一剛體
  // 同一個共用模型裡的關節（手臂上臂對前臂、氣缸桿對缸體）由 core 的 models 檢查負責，不在這裡列
  const mountOnly = (a, b) => { const A = bodyOf(a), B = bodyOf(b), M = modelOf(a); return !(A && A === B) && !(M && M === modelOf(b)) && !ALLOW.some(r => !r.mount && r.test?.(a, b)); };
  // 貼地示意件（管溝、標線、施工剖面）：不參與干涉，只保留重合面檢查
  const groundMark = o => { for (let p = o; p; p = p.parent) if (p.userData.groundMark) return true; return false; };
  // 最近的共用模型根群組；兩個零件分屬兩個互不包含的模型實例
  const modelOf = m => { for (let p = m.parent; p && p !== scene; p = p.parent) if (p.userData.coreModel || p.userData.robot) return p; return null; };      // robot：core 手臂模型的標記（tagArm）
  const twoModels = (a, b) => { const A = modelOf(a), B = modelOf(b); return !!(A && B && A !== B && !inside(A, B) && !inside(B, A)); };
  // 疑似穿插（舊站只警告，strict 站算不通過）：rule＝container 靠安裝關係放行但後來才穿進去、thin 穿過薄板、models 同模組兩個模型實例互疊、instanced 牽涉 InstancedMesh
  const suspects = new Map();
  const suspect = (rule, t, a, b, g) => {
    const key = a.m.id + '|' + b.m.id, cur = suspects.get(key), T = +t.toFixed(2);
    if (!cur) suspects.set(key, { rule, first: T, last: T, worst: g, a: desc(a), b: desc(b), count: 1 });
    else { cur.last = T; cur.count++; if (g < cur.worst) cur.worst = g; }
  };
  const lateAllowed = (a, b, tol) => ALLOW.find(r => r.late?.(a, b, tol));      // 確定有穿插之後才判斷的規則（看穿插的位置）

  // ---------------------------------------------------------------- 1. 動態
  report(`動態：${meshes.length} 個零件、${moving.length} 個會動、${joints.size} 個關節，每 ${DT} s 取樣`);
  const dyn = new Map(), free = new Map(); let samples = 0;
  // 固定件不會動，外框只算一次；但可見性會隨時間變（後來才出現的工件、治具、蓋板），所以每個取樣時刻各自判斷（2026-12-19：
  // 之前只收 t=0 看得到的固定件，之後才出現的固定件從來不和移動件比，t=0 之後被隱藏的反而照樣比）
  sample(0); const fixedObbs = fixed.filter(m => !groundMark(m)).flatMap(toObbs), fixedGrid = grid(fixedObbs);
  const desc = o => { const i = info.get(o.m); return `${i.module}${i.station !== 'misc' ? '/' + i.station : ''}/${o.m.name ? o.m.name + ':' : ''}${o.m.geometry.type.replace('Geometry', '')}@(${o.center.toArray().map(Math.round).join(',')}) ${o.half.map(h => Math.round(h * 2)).join('×')}`; };

  // 2. 靜態的候選（不同模組或同模組不同工位）：幾何和時間無關，先算一次；動態取樣時記下哪些組合曾經同時看得到
  const statCand = [];
  for (const a of fixedObbs) for (const b of fixedGrid.near(a)) {
    if (b.m.id <= a.m.id || !aabbHit(a, b) || sameInst(a.m, b.m)) continue;
    const ia = info.get(a.m), ib = info.get(b.m);
    const different = ia.module !== ib.module || (ia.station !== ib.station && ia.station !== 'misc' && ib.station !== 'misc');
    // 同模組同工位的固定件預設不比（組裝本來就互相接觸）；站可以用 verify.compareFixed(a, b, ctx) 指定要比的組合
    const adj = !different && !cfg.compareFixed?.(a.m, b.m, ctx);
    if ((adj && !twoModels(a.m, b.m)) || allowed(a.m, b.m)) continue;
    const P = pair(a.m, b.m), g = gap(a, b); if (g >= -P.tol) continue;
    const hit = !curved(a.m, b.m) || vertexInside(a.m, b.m, P.tol); if (!hit) continue;
    if (lateAllowed(a.m, b.m, P.tol)) continue;
    const rule = instOf.has(a.m) || instOf.has(b.m) ? 'instanced' : adj ? 'models' : hit === 'thin' ? 'thin' : null;
    statCand.push({ a, b, g, rule, seen: false, free: !strict && oldFree(a.m, b.m) });   // 自轉件（轉盤）算固定件，但所屬群組會動，也要分流
  }
  const markStat = () => { for (const c of statCand) if (!c.seen && visible(c.a.m) && visible(c.b.m)) c.seen = true; };

  // 頂點複核很貴：兩個零件的世界矩陣與幾何都和上次複核時完全相同，結果必然相同，直接沿用（停著相鄰的零件每個取樣點都會走到這裡）
  const insideMemo = new Map();
  const insideCached = (a, b, tol) => {
    const key = a.id + '|' + b.id, c = insideMemo.get(key), va = a.geometry.attributes.position?.version, vb = b.geometry.attributes.position?.version;
    if (c && c.ga === a.geometry && c.gb === b.geometry && c.va === va && c.vb === vb && c.ma.equals(a.matrixWorld) && c.mb.equals(b.matrixWorld)) return c.r;
    const r = vertexInside(a, b, tol);
    insideMemo.set(key, { ga: a.geometry, gb: b.geometry, va, vb, ma: a.matrixWorld.clone(), mb: b.matrixWorld.clone(), r });
    return r;
  };
  // 每個零件在哪些取樣點看得到（位元表）：安裝關係放行的組合第一次穿插時，用來判斷「之前同時看得到而且沒碰」
  const words = Math.ceil(at.length / 32), seenBits = new Map(meshes.map(m => [m, new Uint32Array(words)]));
  const clearBefore = (a, b, n) => { const A = seenBits.get(a), B = seenBits.get(b); for (let k = 0; k <= n >> 5; k++) { let w = A[k] & B[k]; if (k === n >> 5) w &= (1 << (n & 31)) - 1; if (w) return true; } return false; };
  const mounted = new Map();     // 安裝關係放行的組合：true＝第一次看得到就接觸（安裝面），false＝之後才穿進去
  for (const t of at) {
    sample(t); const n = samples++; markStat();
    for (const m of meshes) if (visible(m)) seenBits.get(m)[n >> 5] |= 1 << (n & 31);
    const mov = moving.filter(m => visible(m) && !groundMark(m)).flatMap(toObbs), movGrid = grid(mov);
    const vis = new Map(), fixedVisible = m => { let v = vis.get(m); if (v === undefined) vis.set(m, v = visible(m)); return v; };
    for (const a of mov) for (const b of [...fixedGrid.near(a), ...movGrid.near(a)]) {
      if (b.m === a.m || (movingSet.has(b.m) && b.m.id < a.m.id)) continue;   // 會動對會動只算一次
      if (!movingSet.has(b.m) && !fixedVisible(b.m)) continue;                 // 這個時刻沒顯示的固定件不比
      if (!aabbHit(a, b) || sameInst(a.m, b.m)) continue;
      const by = allowed(a.m, b.m), mk = by && a.m.id + '|' + b.m.id;
      if (by && (!by.mount || mounted.get(mk) === true || (!mounted.has(mk) && !mountOnly(a.m, b.m)))) continue;
      const P = pair(a.m, b.m), g = gap(a, b); if (g >= -P.tol) continue;
      const hit = !curved(a.m, b.m) || insideCached(a.m, b.m, P.tol); if (!hit) continue;              // 曲面件的外框偏保守，一律以實際頂點複核
      if (lateAllowed(a.m, b.m, P.tol)) continue;
      if (by) {
        if (!mounted.has(mk)) mounted.set(mk, !clearBefore(a.m, b.m, n));
        if (!mounted.get(mk)) suspect(instOf.has(a.m) || instOf.has(b.m) ? 'instanced' : 'container', t, a, b, g);
        continue;
      }
      if (instOf.has(a.m) || instOf.has(b.m)) { suspect('instanced', t, a, b, g); continue; }
      if (hit === 'thin') { suspect('thin', t, a, b, g); continue; }
      const list = oldFree(a.m, b.m) && !strict ? free : dyn, key = a.m.id + '|' + b.m.id, cur = list.get(key);
      if (!cur) list.set(key, { first: +t.toFixed(2), last: +t.toFixed(2), worst: g, a: desc(a), b: desc(b), count: 1 });
      else { cur.last = +t.toFixed(2); cur.count++; if (g < cur.worst) cur.worst = g; }
    }
  }

  // ---------------------------------------------------------------- 2. 靜態（不同模組或同模組不同工位）：曾經同時顯示的候選
  for (const c of statCand) if (c.seen && c.rule) suspects.set(c.a.m.id + '|' + c.b.m.id, { rule: c.rule, first: 0, last: +total.toFixed(2), worst: c.g, a: desc(c.a), b: desc(c.b), count: 1 });
  const stat = statCand.filter(c => c.seen && !c.free && !c.rule).map(c => ({ worst: +c.g.toFixed(1), a: desc(c.a), b: desc(c.b) }));
  for (const c of statCand) if (c.seen && c.free && !c.rule && !(free.get(c.a.m.id + '|' + c.b.m.id)?.worst <= c.g)) free.set(c.a.m.id + '|' + c.b.m.id, { first: 0, last: +total.toFixed(2), worst: c.g, a: desc(c.a), b: desc(c.b), count: 1 });

  // ---------------------------------------------------------------- 3. 重合面（閃爍）
  const zf = new Map();
  const look = m => { const t = m.material; return t ? [t.color?.getHexString(), t.map?.uuid, t.emissive?.getHexString(), t.opacity].join('|') : ''; };
  const zTimes = Array.from({ length: zfightTimes }, (_, i) => total * i / Math.max(1, zfightTimes - 1));
  for (const t of zTimes) {
    sample(t);
    const all = meshes.filter(m => !instOf.has(m) && visible(m)).filter(m => !(m.material?.transparent && m.material.depthWrite === false)).map(m => ({ ...obb(m), F: faces(m) })).filter(o => o.F.length);
    const gd = grid(all, 400);
    for (const a of all) for (const b of gd.near(a)) {
      if (b.m.id <= a.m.id || !aabbHit(a, b, 1) || a.m.material === b.m.material || look(a.m) === look(b.m)) continue;   // 外觀相同的面重合看不出差異
      if (guideOn(a.m, b.m)) continue;                        // 滑行件貼著導軌面是設計（同動態放行規則）
      for (const f of a.F) for (const g of b.F) {
        const dot = f.N.dot(g.N); if (Math.abs(dot) < .9999) continue;
        if (f.N.y < -.99 && f.C.y < 6) continue;              // 貼地朝下的底面看不到
        const P = pair(a.m, b.m);
        if (Math.abs(g.C.clone().sub(f.C).dot(f.N)) > P.dist) continue;
        if (dot < 0 && !f.both && !g.both) continue;          // 背對背的面不會同時畫出
        const area = overlapArea(f, g); if (area < P.area) continue;
        const key = a.m.id + '|' + b.m.id;
        if (!zf.has(key)) zf.set(key, { t: +t.toFixed(2), area: Math.round(area), a: desc(a), b: desc(b) });
      }
    }
  }

  // ---------------------------------------------------------------- 外圍（例如手臂掃掠，用來配置圍籬）
  const envelope = {};
  for (const mod of cfg.envelope || []) {
    const r = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (let t = 0; t <= total; t += Math.max(DT, total / 600)) {
      sample(t);
      for (const m of meshes) if (info.get(m).module === mod && visible(m)) { const b = new THREE.Box3().setFromObject(m); r.minX = Math.min(r.minX, b.min.x); r.maxX = Math.max(r.maxX, b.max.x); r.minY = Math.min(r.minY, b.min.y); r.maxY = Math.max(r.maxY, b.max.y); r.minZ = Math.min(r.minZ, b.min.z); r.maxZ = Math.max(r.maxZ, b.max.z); }
    }
    envelope[mod] = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v)]));
  }

  const worstFirst = list => [...list.values()].sort((a, b) => a.worst - b.worst).map(d => ({ ...d, worst: +d.worst.toFixed(1) }));
  return {
    ok: dyn.size === 0 && stat.length === 0 && zf.size === 0 && !(strict && suspects.size),
    meshes: meshes.length, ...(deforming ? { deforming } : {}), moving: moving.length, joints: joints.size, samples, dt: DT, total,
    dynamic: worstFirst(dyn),
    ...(free.size ? { unhosted: worstFirst(free) } : {}),
    ...(suspects.size ? { suspects: worstFirst(suspects) } : {}),
    ...(proxies.length || instancesSkipped ? { instances: proxies.length, instancesSkipped } : {}),
    static: stat.sort((a, b) => a.worst - b.worst),
    zfight: [...zf.values()],
    envelope,
    allowances: ALLOW.map(r => r.why),
    thresholds: TH,
    scope: `OBB 分離軸（穿插門檻 ${TOL} mm，可依模組調整，圓柱為保守外框、曲面以頂點複核）；動態每 ${DT} s 取樣；重合面檢查盒、倒角外殼、圓柱端面與平面，距離 < 0.6 mm、重疊 > 25 mm²、外觀不同者，取 ${zfightTimes} 個時刻。${deforming ? `另有 ${deforming} 個變形網格（userData.deforming）不在比對範圍，由各自的模擬量間隙。` : ''}不是連續碰撞證明。`,
  };
}

export function sceneText(r) {
  const dyn = tag => d => `${tag} ${d.worst} ${d.first}-${d.last}s ${d.a} <> ${d.b}`;
  return [...r.dynamic.map(dyn('DYN')), ...(r.unhosted || []).map(dyn('UNHOSTED')), ...(r.suspects || []).map(d => dyn('SUSPECT ' + d.rule)(d)), ...r.static.map(d => `STA ${d.worst} ${d.a} <> ${d.b}`), ...r.zfight.map(z => `ZF ${z.area}mm2 t=${z.t} ${z.a} <> ${z.b}`)].join('\n');
}

// ---------------------------------------------------------------- 幾何工具
// 配管（TubeGeometry）沿折線很長，整體外框會誤判；改成每一直管段一個 OBB
function pipeObbs(m) {
  const path = m.geometry.parameters.path, r = m.geometry.parameters.radius, out = [];
  const pts = path.curves ? path.curves.flatMap(c => c.isLineCurve3 ? [[c.v1, c.v2]] : c.getPoints(8).slice(1).map((q, i, a) => [i ? a[i - 1] : c.getPoint(0), q])) : path.getPoints(16).slice(1).map((q, i, a) => [i ? a[i - 1] : path.getPoint(0), q]);
  for (const [v1, v2] of pts) {
    const A = v1.clone().applyMatrix4(m.matrixWorld), B = v2.clone().applyMatrix4(m.matrixWorld), d = B.clone().sub(A), L = d.length(); if (L < 1) continue;
    const ax = d.normalize(), p1 = Math.abs(ax.y) < .9 ? new THREE.Vector3(0, 1, 0).cross(ax).normalize() : new THREE.Vector3(1, 0, 0).cross(ax).normalize(), p2 = ax.clone().cross(p1);
    const center = A.clone().add(B).multiplyScalar(.5), half = [L / 2, r, r], axes = [ax, p1, p2];
    const ext = [0, 1, 2].map(k => axes.reduce((s, v, i) => s + half[i] * Math.abs(v.getComponent(k)), 0));
    out.push({ m, center, half, axes, min: center.toArray().map((c, k) => c - ext[k]), max: center.toArray().map((c, k) => c + ext[k]) });
  }
  return out;
}
const toObbs = m => m.geometry.type === 'TubeGeometry' && m.geometry.parameters?.path ? pipeObbs(m) : [obb(m)];
const aabbHit = (a, b, pad = 0) => [0, 1, 2].every(k => a.min[k] - pad < b.max[k] && b.min[k] - pad < a.max[k]);
function grid(list, cell = 600) {
  const g = new Map();
  for (const o of list) for (let x = Math.floor(o.min[0] / cell); x <= Math.floor(o.max[0] / cell); x++) for (let z = Math.floor(o.min[2] / cell); z <= Math.floor(o.max[2] / cell); z++) { const k = x + ',' + z; if (!g.has(k)) g.set(k, []); g.get(k).push(o); }
  return { near(o) { const out = new Set(); for (let x = Math.floor(o.min[0] / cell); x <= Math.floor(o.max[0] / cell); x++) for (let z = Math.floor(o.min[2] / cell); z <= Math.floor(o.max[2] / cell); z++) for (const c of g.get(x + ',' + z) || []) out.add(c); return out; } };
}
// 曲面零件的 OBB 偏保守：外框重疊不深時，改以實際頂點是否落在對方封閉網格內複核（射線奇偶判定）
const isBox = m => ['BoxGeometry', 'ExtrudeGeometry'].includes(m.geometry.type);
const holed = m => m.geometry.type === 'ExtrudeGeometry' && [m.geometry.parameters.shapes].flat().some(sh => sh?.holes?.length);
const curved = (a, b) => !isBox(a) || !isBox(b) || holed(a) || holed(b);   // 曲面件與有開孔的擠出件：外框偏保守，以頂點複核
const _inv = new THREE.Matrix4(), _ray = new THREE.Ray(), ray = new THREE.Raycaster(), dirs = [new THREE.Vector3(1, .013, .007).normalize(), new THREE.Vector3(-.011, 1, .017).normalize()];
function inside(p, target, tol = TOL) {
  if (target.geometry.type === 'BoxGeometry') { const l = target.worldToLocal(p.clone()), q = target.geometry.parameters; return Math.abs(l.x) < q.width / 2 - tol && Math.abs(l.y) < q.height / 2 - tol && Math.abs(l.z) < q.depth / 2 - tol; }
  if (plainMesh(target)) { const inv = _inv.copy(target.matrixWorld).invert(); return dirs.every(d => countHits(target.geometry, _ray.set(p, d).applyMatrix4(inv)) % 2 === 1); }
  const mat = Array.isArray(target.material) ? target.material[0] : target.material, side = mat.side; mat.side = THREE.DoubleSide;
  let odd = true; for (const d of dirs) { ray.set(p, d); if (ray.intersectObject(target, false).length % 2 === 0) odd = false; }
  mat.side = side; return odd;
}
// 複核取樣點：頂點，加上三角形邊上每 EDGE_STEP mm 一點（2026-11-08 起）。只看頂點時，長方塊穿過圓柱、兩邊都沒有頂點
// 落在對方體內就會漏報（化學桶的側樑整支穿過收集桶就是這樣漏的）。每個網格最多 MAX_SAMPLES 點，超過就等距抽樣。
const EDGE_STEP = 20, MAX_SAMPLES = 1500;
const INST_MIN = 20, INST_MAX = 400;        // InstancedMesh 展開的下限（最大邊 mm）與數量上限
// 三角形的邊（本地座標，每 6 個數一條）：薄板落在兩個取樣點之間時，改用線段對方塊的相交
const edgeCache = new WeakMap();
function localEdges(geo) {
  if (edgeCache.has(geo)) return edgeCache.get(geo);
  const pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count, seen = new Set(), out = [], id = i => idx ? idx.getX(i) : i;
  for (let t = 0; t + 2 < n; t += 3) for (const [u, w] of [[0, 1], [1, 2], [2, 0]]) {
    const i = id(t + u), j = id(t + w), k = Math.min(i, j) * pos.count + Math.max(i, j); if (seen.has(k)) continue; seen.add(k);
    out.push(pos.getX(i), pos.getY(i), pos.getZ(i), pos.getX(j), pos.getY(j), pos.getZ(j));
  }
  const r = new Float32Array(out); edgeCache.set(geo, r); return r;
}
// m 的邊有沒有穿進薄方塊 t：厚度大於 2 倍門檻的方向內縮門檻；更薄的方向要整個穿透才算（只貼著表面不算）
function edgeThroughBox(m, t, tol, toT, skip) {
  const q = t.geometry.parameters, h = [q.width / 2, q.height / 2, q.depth / 2], thin = h.map(x => x <= tol), lim = h.map((x, k) => thin[k] ? x : x - tol);
  const E = localEdges(m.geometry), A = new THREE.Vector3(), B = new THREE.Vector3();
  for (let e = 0; e < E.length; e += 6) {
    A.set(E[e], E[e + 1], E[e + 2]).applyMatrix4(toT); B.set(E[e + 3], E[e + 4], E[e + 5]).applyMatrix4(toT);
    let lo = 0, hi = 1;
    for (let k = 0; k < 3 && lo < hi; k++) {
      const a = A.getComponent(k), d = B.getComponent(k) - a;
      if (Math.abs(d) < 1e-9) { if (Math.abs(a) >= lim[k]) hi = -1; continue; }
      const u = (-lim[k] - a) / d, v = (lim[k] - a) / d; lo = Math.max(lo, Math.min(u, v)); hi = Math.min(hi, Math.max(u, v));
    }
    if (lo >= hi) continue;
    if (thin.includes(true) && ![0, 1, 2].some(k => thin[k] && Math.abs(B.getComponent(k) - A.getComponent(k)) * (hi - lo) > 1.9 * h[k])) continue;
    if (skip && skip(A.clone().lerp(B, (lo + hi) / 2).applyMatrix4(t.matrixWorld))) continue;
    return true;
  }
  return false;
}
const sampleCache = new WeakMap();
function localSamples(geo) {
  if (sampleCache.has(geo)) return sampleCache.get(geo);
  const pos = geo.attributes.position, idx = geo.index, n = idx ? idx.count : pos.count, pts = [];
  const v = i => new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(i) : i);
  for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i));
  const seen = new Set();
  for (let t = 0; t + 2 < n; t += 3) {
    const ids = [idx ? idx.getX(t) : t, idx ? idx.getX(t + 1) : t + 1, idx ? idx.getX(t + 2) : t + 2];
    for (const [u, w] of [[0, 1], [1, 2], [2, 0]]) {
      const k = ids[u] < ids[w] ? ids[u] + ',' + ids[w] : ids[w] + ',' + ids[u]; if (seen.has(k)) continue; seen.add(k);
      const A = v(t + u), B = v(t + w), L = A.distanceTo(B), m = Math.floor(L / EDGE_STEP);
      for (let s = 1; s <= m; s++) pts.push(A.clone().lerp(B, s / (m + 1)));
    }
  }
  const step = Math.max(1, Math.ceil(pts.length / MAX_SAMPLES)), out = step > 1 ? pts.filter((_, i) => i % step === 0) : pts;
  sampleCache.set(geo, out); return out;
}
// skip(世界座標的點)：回傳 true 的取樣點不算（線材端點附近）
function vertexInside(a, b, tol = TOL, skip = null) {
  for (const [m, t] of [[a, b], [b, a]]) {
    if (t.geometry.parameters?.openEnded || t.geometry.type === 'PlaneGeometry') continue;   // 開放殼不是封閉體
    if (!m.geometry.attributes.position) continue;
    // 邊上的點是在網格本地座標取的：網格有縮放時本地 20 mm 不等於世界 20 mm，取樣會稀一點或密一點，判定方式不變。
    // 先把點換到對方的本地座標看在不在對方的包圍盒內（便宜），在盒內才做射線奇偶判定（昂貴）
    if (!t.geometry.boundingBox) t.geometry.computeBoundingBox();
    const tb = t.geometry.boundingBox, toT = new THREE.Matrix4().copy(t.matrixWorld).invert().multiply(m.matrixWorld), q = new THREE.Vector3();
    for (const p of localSamples(m.geometry)) {
      q.copy(p).applyMatrix4(toT);
      if (q.x < tb.min.x || q.x > tb.max.x || q.y < tb.min.y || q.y > tb.max.y || q.z < tb.min.z || q.z > tb.max.z) continue;
      const w = p.clone().applyMatrix4(m.matrixWorld);
      if (skip && skip(w)) continue;
      if (inside(w, t, tol)) return true;
    }
  }
  for (const [m, t] of [[a, b], [b, a]]) {
    const q = t.geometry.type === 'BoxGeometry' && t.geometry.parameters; if (!q || Math.min(q.width, q.height, q.depth) >= EDGE_STEP || !m.geometry.attributes.position) continue;
    if (edgeThroughBox(m, t, tol, new THREE.Matrix4().copy(t.matrixWorld).invert().multiply(m.matrixWorld), skip)) return 'thin';
  }
  return false;
}
function faces(m) {
  const g = m.geometry, p = g.parameters || {}, out = [];
  const M = m.matrixWorld, add = (c, n, u, v, hu, hv, both = false) => {
    const C = c.clone().applyMatrix4(M), N = n.clone().transformDirection(M), U = u.clone().transformDirection(M), Vv = v.clone().transformDirection(M);
    const s = new THREE.Vector3().setFromMatrixScale(M), su = u.clone().multiply(s).length(), sv = v.clone().multiply(s).length();
    out.push({ C, N, U, V: Vv, hu: hu * su, hv: hv * sv, both });
  };
  const mat = Array.isArray(m.material) ? m.material[0] : m.material, ds = mat?.side === THREE.DoubleSide;
  if (g.type === 'BoxGeometry') {
    const [w, h, d] = [p.width / 2, p.height / 2, p.depth / 2], X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
    for (const s of [-1, 1]) { add(X.clone().multiplyScalar(s * w), X.clone().multiplyScalar(s), Y, Z, h, d, ds); add(Y.clone().multiplyScalar(s * h), Y.clone().multiplyScalar(s), X, Z, w, d, ds); add(Z.clone().multiplyScalar(s * d), Z.clone().multiplyScalar(s), X, Y, w, h, ds); }
  } else if (g.type === 'ExtrudeGeometry') {        // 倒角外殼：平面區域內縮倒角半徑
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox, c = b.getCenter(new THREE.Vector3()), hs = b.getSize(new THREE.Vector3()).multiplyScalar(.5), r = g.parameters.options?.bevelEnabled === false ? 0 : g.parameters.options?.bevelSize || 0;
    const A = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)], H = hs.toArray();
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const j = (i + 1) % 3, k = (i + 2) % 3; add(c.clone().addScaledVector(A[i], s * H[i]), A[i].clone().multiplyScalar(s), A[j], A[k], H[j] - r, H[k] - r, ds); }
  } else if (g.type === 'CylinderGeometry' && !p.openEnded) {   // 圓柱端面（以內接正方形近似）
    const Y = new THREE.Vector3(0, 1, 0);
    for (const [s, r] of [[1, p.radiusTop], [-1, p.radiusBottom]]) if (r > 0) add(Y.clone().multiplyScalar(s * p.height / 2), Y.clone().multiplyScalar(s), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), r * .7, r * .7, ds);
  } else if (g.type === 'PlaneGeometry') {
    add(new THREE.Vector3(), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), p.width / 2, p.height / 2, ds);
  }
  return out;
}
// 同平面兩矩形的重疊面積（凸多邊形裁切）
function overlapArea(f, g) {
  const proj = q => { const d = q.clone().sub(f.C); return [d.dot(f.U), d.dot(f.V)]; };
  const corners = h => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => h.C.clone().addScaledVector(h.U, a * h.hu).addScaledVector(h.V, b * h.hv));
  const ccw = pts => { let s = 0; for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; s += x1 * y2 - x2 * y1; } return s >= 0 ? pts : pts.slice().reverse(); };
  let poly = ccw(corners(f).map(proj)); const cl = ccw(corners(g).map(proj));
  for (let i = 0; i < cl.length && poly.length; i++) {
    const [ax, ay] = cl[i], [bx, by] = cl[(i + 1) % cl.length], inside = ([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
    const next = [];
    for (let j = 0; j < poly.length; j++) {
      const P = poly[j], Q = poly[(j + 1) % poly.length], ip = inside(P), iq = inside(Q);
      if (ip) next.push(P);
      if (ip !== iq) { const dx = Q[0] - P[0], dy = Q[1] - P[1], den = (bx - ax) * dy - (by - ay) * dx; const t = den ? ((ax - P[0]) * (by - ay) - (ay - P[1]) * (bx - ax)) / -den : 0; next.push([P[0] + dx * t, P[1] + dy * t]); }
    }
    poly = next;
  }
  let a = 0; for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; a += x1 * y2 - x2 * y1; } return Math.abs(a) / 2;
}
