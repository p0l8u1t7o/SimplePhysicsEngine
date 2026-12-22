// 把設計資料編譯成專案介面（平台升級 W08）：網頁、檢查、截圖、影片與匯出工具用的還是同一份 { total, apply, timeline, verify }。
//
//   import machine from '../machine.json' with { type: 'json' };
//   export const createProject = ({ scene, recipe }) => compileMachine(machine, { scene, recipe, local: { frame: { create: buildFrame } }, extend });
//
// 流程：檢查格式 → 依附關係由上往下建立零件 → 依時間先後排步驟（目標與逆解都用那一刻的實際位置算）→ 排完再檢查一次。
// 播放只看時間 t：每個 actor 一條時間軌，工件另有一條「由誰帶著」的軌；姿態在排程時就定下來，播放時不再判斷。
import * as THREE from 'three';
import { createTimeline } from '../anim/track.js';
import { MODELS } from '../models/index.js';
import { createRegistry } from './registry.js';
import { ptpMove, lineMove, axisMove } from './motion.js';
import { itemsOf, stateOf, stepDeps, stepsOf, STEP_KINDS, validateMachine } from './schema.js';
import { POS_TOL } from './arms.js';

const D2R = Math.PI / 180, DOWN = new THREE.Vector3(0, -1, 0), Z = new THREE.Vector3(0, 0, 1), ONE = new THREE.Vector3(1, 1, 1);
const LINE_STEP = 20, LINE_MIN = 6, LINE_MAX = 40;        // 直線的逆解子點：每 20 mm 一個，6～40 個
const LINE_JUMP = 45;                                     // 相鄰子點的關節差超過這個角度（度）就是中途翻了姿態
const GRAB_GAP = 5;                                       // 夾取時工作點離工件外框的容許距離 mm
const DOCK_TOL = .5, DOCK_DEG = .5;                          // 快換對接容許的偏差 mm、度
const split = s => { const i = s.indexOf('.'); return i < 0 ? [s, null] : [s.slice(0, i), s.slice(i + 1)]; };
const V = a => new THREE.Vector3(...a), euler = a => new THREE.Quaternion().setFromEuler(new THREE.Euler(...(a || [0, 0, 0]).map(v => v * D2R)));

/** 設計資料編譯失敗；details 是 [{ where, message }]（where 是項目或步驟的 id） */
export class MachineError extends Error {
  constructor(title, details) { super(`${title}：${details.slice(0, 5).map(d => `${d.where} ${d.message}`).join('；')}${details.length > 5 ? `…等 ${details.length} 項` : ''}`); this.name = 'MachineError'; this.details = details; }
}

/**
 * 只建立零件、不排動作：檢查格式後依 pos／attach 把 items 放進場景。compileMachine 用它；動作還沒寫進 steps 的站（試點轉換的第一步）也可以單獨用。
 * @returns {{ items: Map(id → { root, inst, set, states, ports, actions, arm, def, name }), order, portOf, registry }}
 */
export function buildMachine(machine, { scene, local = {}, recipe } = {}) {
  const registry = createRegistry(local), { ok, errors } = validateMachine(machine, { metaOf: registry.metaOf });
  if (!ok) throw new MachineError('設計資料不合格式', errors);
  // ---------------------------------------------------------------- 零件：母體先建
  const run = recipe ?? machine.recipes?.[0]?.id ?? null;
  const items = new Map(), defs = new Map(itemsOf(machine, run).map(i => [i.id, i])), order = [];
  const visit = id => { if (order.includes(id)) return; const to = defs.get(id).attach?.to; if (to) visit(split(to)[0]); order.push(id); };
  machine.items.forEach(i => visit(i.id));
  const portOf = (ref, where) => {
    const [id, name] = split(ref), it = items.get(id), p = it?.ports.get(name);
    if (!p) throw new MachineError('設計資料', [{ where, message: `${id} 沒有介面埠 ${name}（可用：${[...it.ports.keys()].join('、')}）` }]);
    return p;
  };
  const carried = new Set(stepsOf(machine, run).filter(s => s.carry).map(s => s.carry.item));       // 會換手的項目：掛在場景根部，位置由「帶著它的物件」算
  // 零件自己的程式出錯時要講是哪個項目（站內零件常常只認得原本的那幾台，拿來多加一台就會這樣）
  const make = def => {
    try { return registry.create(def); } catch (e) {
      if (e instanceof MachineError) throw e;
      throw new MachineError('設計資料', [{ where: def.id, message: `${def.ref} 建立不了：${e.message}${def.ref.startsWith('local:') ? '（站內零件可能只認得原本的項目；要多加一台請用共用模型）' : ''}` }]);
    }
  };
  for (const id of order) {
    const def = defs.get(id), it = make(def), { root } = it;
    Object.assign(it, { id, def, name: def.name || id }); items.set(id, it);
    Object.assign(root.userData, { machineItem: id, ...(def.part ? { partRef: def.part } : {}), ...(MODELS.some(m => m.meta.id === def.ref) ? { coreModel: def.ref } : {}),
      ...(def.existing ? { noBom: '現場既有設備' } : def.type === 'work' ? { noBom: '工件，不是設備' } : {}) });
    let on = null; const pos = new THREE.Vector3(), quat = new THREE.Quaternion();
    if (def.attach) {
      // 兩個埠面對面貼合；rot 是貼合前在母體座標轉的角度，offset 是母體座標的位移
      const P = portOf(def.attach.to, id), C = portOf(`${id}.${def.attach.port}`, id);
      if (C.on !== root) throw new MachineError('設計資料', [{ where: id, message: `介面埠 ${def.attach.port} 會動，不能當安裝面` }]);
      quat.copy(euler(def.rot)).multiply(new THREE.Quaternion().setFromUnitVectors(V(C.dir).normalize(), V(P.dir).normalize().negate()));
      pos.copy(V(P.pos)).add(V(def.offset || [0, 0, 0])).sub(V(C.pos).applyQuaternion(quat)); on = P.on;
    } else { pos.set(...def.pos); quat.copy(euler(def.rot)); }
    if (carried.has(id)) {
      scene.add(root); root.matrixAutoUpdate = false;
      it.holds = [{ on, matrix: new THREE.Matrix4().compose(pos, quat, ONE), by: on ? split(def.attach.to)[0] : null }];
    } else { root.position.copy(pos); root.quaternion.copy(quat); (on || scene).add(root); }
    it.base = { ...it.states, ...(def.state || {}) };
  }
  return { items, order, portOf, registry };
}

/**
 * @param o.scene    three 的 Scene
 * @param o.local    站內自有零件 { 名稱: { meta?, create(params, { id }) } }（ref 是 local:名稱）
 * @param o.recipe   要跑的配方 id；省略＝第一個
 * @param o.extend   站內擴充 (project) => { apply?(t, 狀態), layoutChecks?(), verify? }：加顯示物件與特效用，不能改項目的位置與動作時間
 * @param o.strict   預設 true：有做不到的步驟就丟 MachineError。false（編輯中預覽用）照樣編譯，問題列在 problems
 */
export function compileMachine(machine, { scene, local = {}, recipe, extend = null, strict = true } = {}) {
  const { items, order, portOf, registry } = buildMachine(machine, { scene, local, recipe });
  if (recipe !== undefined && !(machine.recipes || []).some(r => r.id === recipe)) throw new MachineError('設計資料', [{ where: 'recipes', message: `沒有配方 ${recipe}` }]);
  if (!!machine.ext !== !!extend) throw new MachineError('設計資料', [{ where: 'ext', message: machine.ext ? '有寫擴充程式，但沒有傳入 extend' : '傳入了 extend，但資料沒寫 ext' }]);
  recipe ??= machine.recipes?.[0]?.id ?? null;
  const steps = stepsOf(machine, recipe), problems = [], problem = (where, message) => problems.push({ where, message });

  // ---------------------------------------------------------------- 狀態與播放
  const tl = createTimeline(), actors = new Set(steps.map(s => s.actor));
  for (const id of order) { const it = items.get(id); if (actors.has(id)) it.track = tl.track(id, it.base); if (it.holds) it.holder = tl.track(`${id}@`, { ref: 'h0' }); }
  const still = order.map(id => items.get(id)).filter(it => it.set && (it.track ? false : it.arm || it.def.state));
  // 物件 o 屬於哪一個會換手的項目（往上找到場景根部的那一個）
  const looseOf = o => { let top = o; while (top && top.parent && top.parent !== scene) top = top.parent; const it = items.get(top?.userData.machineItem); return it?.holds ? it : null; };
  function apply(t) {
    const st = tl.sample(t);
    for (const it of still) it.set(it.base);
    for (const id of order) { const it = items.get(id); if (it.track && it.set) it.set(st[id]); }
    scene.updateMatrixWorld(true);
    const done = new Set();
    const place = it => {
      if (done.has(it)) return; done.add(it);
      const h = it.holds[+st[`${it.id}@`].ref.slice(1)], under = h.on && looseOf(h.on); if (under) place(under);
      it.root.matrix.copy(h.matrix); if (h.on) it.root.matrix.premultiply(h.on.matrixWorld);
      it.root.updateMatrixWorld(true);
    };
    for (const id of order) if (items.get(id).holds) place(items.get(id));
    return st;
  }

  // ---------------------------------------------------------------- 手臂的工作點：目前裝在法蘭上、第一個有 tcp 埠的項目；沒有就是法蘭
  const heldBy = (o, arm, st) => { for (let p = o; p;) { if (p === arm.tool) return true; const it = !p.parent || p.parent === scene ? items.get(p.userData.machineItem) : null; p = it?.holds ? it.holds[+st[`${it.id}@`].ref.slice(1)].on : p.parent; } return false; };
  const frameOf = p => new THREE.Matrix4().multiplyMatrices(p.on.matrixWorld, new THREE.Matrix4().compose(V(p.pos), new THREE.Quaternion().setFromUnitVectors(Z, V(p.dir).normalize()), ONE));
  function markerOf(it, st) {
    const arm = it.arm; let port = it.ports.get('flange');
    for (const id of order) { const p = [...items.get(id).ports.values()].find(x => x.kind === 'tcp'); if (p && heldBy(p.on, arm, st)) { port = p; break; } }
    it.marker ||= new THREE.Object3D(); arm.tool.add(it.marker);
    new THREE.Matrix4().copy(arm.tool.matrixWorld).invert().multiply(frameOf(port)).decompose(it.marker.position, it.marker.quaternion, new THREE.Vector3());
    it.marker.updateMatrixWorld(true); return it.marker;
  }
  // 步驟的目標：工作點的世界位置與姿態。先朝向（埠的反方向；pos 預設朝下），再依 rot 轉；above 沿埠的朝外方向退開
  function goalOf(to) {
    if (to.port === undefined) return { pos: V(to.pos), quat: euler(to.rot).multiply(new THREE.Quaternion().setFromUnitVectors(Z, DOWN)) };
    const p = portOf(to.port), dir = V(p.dir).normalize(), F = p.on.getWorldQuaternion(new THREE.Quaternion());
    return { pos: V(p.pos).addScaledVector(dir, to.above || 0).applyMatrix4(p.on.matrixWorld), quat: F.multiply(euler(to.rot)).multiply(new THREE.Quaternion().setFromUnitVectors(Z, dir.negate())) };
  }

  // ---------------------------------------------------------------- 排程：開始時間最早的先排，所以算目標時別的 actor 已經排到那一刻
  const deps = stepDeps(machine, steps), stations = (machine.stations || []).map(s => s.id), report = [], ends = new Map(), targets = [];
  function run(s, t) {
    const it = items.get(s.actor), T = it.track, from = { ...T.state }, fail = why => problem(s.id, why);
    let move = { T: 0, basis: '等前面的步驟或訊號' }, to = {};
    if (s.kind === 'process') move = { T: s.dur, basis: s.basis };
    else if (s.kind === 'action') {
      const a = it.actions[s.name];
      if (!a) fail(`${it.name} 沒有動作 ${s.name}（可用：${Object.keys(it.actions).join('、') || '無'}）`); else { move = { ...a, basis: a.note || '模組依行程與速度計算' }; to = a.set || {}; }
    } else if (s.kind === 'axis') {
      const k = stateOf({ drives: it.def.drives, state: T.state }, s);
      if (!(k in T.state)) fail(`${it.name} 沒有可動狀態 ${k ?? ''}`); else { to = { [k]: s.to.value }; move = axisMove(from[k], s.to.value, s); }
    } else if (s.kind !== 'wait') {
      const arm = it.arm;
      if (!arm) fail(`${it.name} 不是手臂（或這個型號還沒有逆解），不能用 ${s.kind}`);
      else if (s.to.joints) {
        const bad = Object.keys(s.to.joints).filter(n => !arm.joints.includes(n)); to = { ...from, ...s.to.joints };
        if (bad.length) fail(`${it.name} 沒有關節 ${bad.join('、')}`); else if (!arm.within(to)) fail('關節角超出可動範圍');
        if (s.kind === 'ptp') move = ptpMove(arm, from, to, s);
      }
      if (arm && (s.kind === 'lin' || !s.to.joints)) {
        const st = apply(t), marker = markerOf(it, st), posture = s.posture || {};
        const a = { pos: marker.getWorldPosition(new THREE.Vector3()), quat: marker.getWorldQuaternion(new THREE.Quaternion()) };
        let b;
        if (s.to.joints) { arm.set(to); b = { pos: marker.getWorldPosition(new THREE.Vector3()), quat: marker.getWorldQuaternion(new THREE.Quaternion()) }; arm.set(from); } else b = goalOf(s.to);
        if (s.kind === 'ptp') {
          const r = arm.solve(marker, b.pos, b.quat, from, posture);
          if (r.ok) { to = r.q; move = ptpMove(arm, from, to, s); } else fail(`到不了目標：${r.why}`);      // 失敗就留在原地，後面的步驟才不會跟著全錯
        } else {
          const dist = a.pos.distanceTo(b.pos), n = Math.min(LINE_MAX, Math.max(LINE_MIN, Math.ceil(dist / LINE_STEP - 1e-6))), pts = [from]; let why = '';
          for (let i = 1; i <= n && !why; i++) {
            const r = i === n && s.to.joints ? { ok: true, q: to } : arm.solve(marker, a.pos.clone().lerp(b.pos, i / n), a.quat.clone().slerp(b.quat, i / n), pts[i - 1], { follow: true });
            const jump = arm.joints.find(k => !arm.linear.has(k) && Math.abs(r.q[k] - pts[i - 1][k]) > LINE_JUMP);
            if (!r.ok) why = `直線走到 ${Math.round(i / n * 100)}% 時到不了：${r.why}`; else if (jump) why = `直線走到 ${Math.round(i / n * 100)}% 時 ${jump.toUpperCase()} 要翻轉，改用 ptp 或換手肘方向`;
            pts.push(r.q);
          }
          if (why) { fail(why); to = {}; } else { to = pts[pts.length - 1]; move = lineMove(arm, pts, dist, s); }
        }
        if (s.to.port && Object.keys(to).length) targets.push({ s, it, local: arm.tool.worldToLocal(marker.getWorldPosition(new THREE.Vector3())), turn: arm.tool.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(marker.getWorldQuaternion(new THREE.Quaternion())) });
      }
      if (move.error) fail(move.error);
    }
    const label = s.label || `${it.name}：${STEP_KINDS[s.kind].split('（')[0]}`;
    const row = T.add(move.T, to, { at: t, action: s.label, sub: s.sub, ease: move.ease, motion: move.at ? (e, u = 1) => move.at(u) : undefined, station: stations.length && s.station ? stations.indexOf(s.station) : undefined });
    row.id = s.id; const end = row.start + row.dur; ends.set(s.id, end);
    report.push({ id: s.id, actor: s.actor, kind: s.kind, label, station: s.station ?? null, start: row.start, dur: row.dur, basis: move.basis, external: deps.get(s.id).external });
    return end;
  }
  function carry(s, t) {
    const [by, name] = split(s.carry.by), it = items.get(s.carry.item), st = apply(t), port = name ? portOf(s.carry.by, s.id) : null, on = port ? port.on : items.get(by).root;
    for (let o = on; o;) { const l = looseOf(o); if (!l) break; if (l === it) return problem(s.id, `${it.name} 不能掛在自己帶著的東西上`); o = l.holds[+st[`${l.id}@`].ref.slice(1)].on; }
    if (port && (port.kind === 'tcp' || port.kind === 'belt' || port.kind === 'place')) {
      const p = port.kind === 'belt' ? null : V(port.pos).applyMatrix4(on.matrixWorld), box = new THREE.Box3().setFromObject(it.root), far = p ? box.distanceToPoint(p) : 0;
      if (far > GRAB_GAP) problem(s.id, `${it.name} 離 ${s.carry.by} 還有 ${far.toFixed(0)} mm，夾不到`);
    }
    // 快換對接：兩側的盤要面對面貼合、角度對齊（和 attach 不寫 offset、rot 的姿態相同），否則工具會歪著掛上去
    const key = port?.kind === 'tool' && [...it.ports.values()].find(p => p.kind === 'tool' && p.on === it.root && p.id !== 'flange');
    if (key) {
      const quat = new THREE.Quaternion().setFromUnitVectors(V(key.dir).normalize(), V(port.dir).normalize().negate()), pos = V(port.pos).sub(V(key.pos).applyQuaternion(quat));
      const p = new THREE.Vector3(), q = new THREE.Quaternion(); new THREE.Matrix4().copy(on.matrixWorld).invert().multiply(it.root.matrixWorld).decompose(p, q, new THREE.Vector3());
      const off = p.distanceTo(pos), turn = q.angleTo(quat) * 180 / Math.PI;
      if (off > DOCK_TOL || turn > DOCK_DEG) problem(s.id, `${it.name} 和 ${s.carry.by} 沒有對齊：差 ${off.toFixed(1)} mm、${turn.toFixed(1)}°`);
    }
    it.holds.push({ on, by, matrix: new THREE.Matrix4().copy(on.matrixWorld).invert().multiply(it.root.matrixWorld) });
    it.holder.add(0, { ref: `h${it.holds.length - 1}` }, { at: t });
  }
  const left = new Map(steps.map((s, i) => [s.id, { s, i, n: deps.get(s.id).deps.length, t: 0 }])), next = new Map(steps.map(s => [s.id, []])), queue = [];
  for (const [id, d] of deps) for (const k of d.deps) next.get(k).push(id);
  for (const w of left.values()) if (!w.n) queue.push({ t: 0, carry: false, w });
  while (queue.length) {
    let k = 0; queue.forEach((q, i) => { const m = queue[k]; if (q.t < m.t || (q.t === m.t && (q.carry !== m.carry ? q.carry : q.w.i < m.w.i))) k = i; });
    const { t, w, carry: hand } = queue.splice(k, 1)[0];
    if (hand) { carry(w.s, t); continue; }
    const end = run(w.s, t);
    if (w.s.carry) queue.push({ t: end, carry: true, w });
    for (const id of next.get(w.s.id)) { const x = left.get(id); x.t = Math.max(x.t, end); if (!--x.n) queue.push({ t: x.t, carry: false, w: x }); }
  }

  // ---------------------------------------------------------------- 排完再查：走到時目標還在不在原處（輸送帶還在動、別人把它移走）
  for (const { s, it, local, turn } of targets) {
    apply(ends.get(s.id)); const goal = goalOf(s.to), d = local.clone().applyMatrix4(it.arm.tool.matrixWorld).distanceTo(goal.pos), a = it.arm.tool.getWorldQuaternion(new THREE.Quaternion()).multiply(turn).angleTo(goal.quat) * 180 / Math.PI;
    if (d > POS_TOL * 2) problem(s.id, `走到時目標已經移開 ${d.toFixed(1)} mm：等它停下來再走（after 或 confirm）`);
    else if (a > DOCK_DEG) problem(s.id, `走到時目標已經轉開 ${a.toFixed(1)}°：等它停下來再走（after 或 confirm）`);
  }
  for (const it of items.values()) if (it.marker) it.marker.removeFromParent();
  if (strict && problems.length) throw new MachineError('設計資料有做不到的動作', problems);
  report.sort((a, b) => a.start - b.start); apply(0);

  // ---------------------------------------------------------------- 專案介面
  const itemOf = o => { for (let p = o; p; p = p.parent) if (p.userData.machineItem) return items.get(p.userData.machineItem); return null; };
  // 帶著工件的項目可以碰到它；手臂直接帶著的（快換的工具）只放行法蘭那一段，工具撞到自己手臂的其他部分仍然會抓到
  const holds = (a, b, ctx) => { const x = itemOf(a), y = itemOf(b); return !!x?.holds && !!y && x !== y && x.holds.some(h => h.by === y.id && (!y.arm || ctx.bodyOf(b) === ctx.bodyOf(h.on))); };
  const loads = steps.filter(s => s.payload && items.get(s.actor).arm?.dynamics).reduce((m, s) => m.set(s.actor, Math.max(m.get(s.actor) || 0, s.payload)), new Map());
  const project = {
    machine, recipe, scene, timeline: tl, items, registry, steps: report, problems, apply,
    total: tl.total || 1, stationStart: tl.stationStart,
    layoutChecks: () => [
      { group: '設計資料', name: '每個步驟都做得到', ok: !problems.length, value: problems.length ? problems.map(p => `${p.where} ${p.message}`).join('；') : `${steps.length} 步` },
      { group: '設計資料', name: '外部訊號（模擬時當成立即成立）', ok: true, value: [...new Set(report.flatMap(r => r.external))].join('、') || '沒有' },
    ],
    verify: {
      allow: [{ why: '工件、工具和帶著它的項目接觸（步驟的 carry）', test: (a, b, ctx) => holds(a, b, ctx) || holds(b, a, ctx) }],
      ...(loads.size ? { dynamics: { arms: [...loads].map(([id, mass]) => { const it = items.get(id); return { name: it.name, spec: it.arm.dynamics, step: .02, payload: { mass, com: [0, 0, 0] }, sample: t => { const q = it.track.sample(t); return Object.fromEntries(it.arm.joints.map(n => [n, q[n] * D2R])); } }; }) } } : {}),
    },
  };
  return extend ? withExtension(project, extend) : project;
}

// 站內擴充：可以加顯示物件、特效與檢查列；動到項目的位置或播放長度就丟錯
function withExtension(project, extend) {
  const roots = [...project.items.values()].map(it => it.root), total = project.total, base = project.apply;
  const ext = extend(project) || {}, times = Array.from({ length: 7 }, (_, i) => total * i / 6);
  const apply = t => { const st = base(t); ext.apply?.(t, st); return st; };
  const snap = f => times.map(t => { f(t); project.scene.updateMatrixWorld(true); return roots.map(r => r.matrixWorld.toArray()); });
  const a = snap(base), b = snap(apply), moved = [...project.items.values()].filter((_, k) => a.some((f, i) => f[k].some((v, j) => Math.abs(v - b[i][k][j]) > 1e-6)));
  if (moved.length || project.timeline.total > total) throw new MachineError('擴充程式不能改設計資料', moved.length ? moved.map(it => ({ where: it.id, message: '位置被改掉了，改 machine.json' })) : [{ where: 'ext', message: '動作時間變長了，改 machine.json 的 steps' }]);
  apply(0);
  const { layoutChecks, verify } = project, dyn = ext.verify?.dynamics || verify.dynamics;
  return { ...project, ...ext, apply, total, layoutChecks: () => [...layoutChecks(), ...(ext.layoutChecks?.() || [])], verify: { ...verify, ...(ext.verify || {}), allow: [...verify.allow, ...(ext.verify?.allow || [])], ...(dyn ? { dynamics: dyn } : {}) } };
}
