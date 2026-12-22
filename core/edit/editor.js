// 網頁裡的編輯器（平台升級 W32）：只在 ?edit=1 時由站的 main.js 動態載入，不隨網站發布（core/tools/dev-only.mjs）。
//   const editor = qp.has('edit') ? (await import('@core/edit/editor.js')).createEditor({ qp }) : null;   // 要在 createProject 之前：載入失敗也要能回報
//   editor?.attach({ stage, project, player, canvas });
// 從 3D工作室的元件庫拖進來（或點一下再點 3D）就是新增設備；拖曳時依序吸附輸送出入口、台面或地面、對齊線、格線。
// 點選設備 → 再拖曳它就沿水平面移動（10 mm 格線，Alt 暫停吸附）；方向鍵 1 mm、Shift 10 mm，PageUp／PageDown 上下，R 轉 90°，Delete 刪除，Esc 取消。
// 這裡只算位置、不寫檔：放開後送一筆修改紀錄給父視窗（3D工作室），存檔後父視窗要求重新載入，時間、視角與選取會保留。
import * as THREE from 'three';
import { pack, unpack, hostOrigin } from './protocol.js';
import { GRID, snapTo, movable, valueOf, toParent, place, moveOps, meshesOf, boxesOf, boundOf, nearest, portsOf, snapDelta, seat, newId } from './placement.js';
import { createRegistry } from '../machine/registry.js';
import { LISTS } from '../machine/schema.js';
import { applySceneTheme } from '../ui/scene-theme.js';

const KEEP = `vs3d-edit:${location.pathname}`, ACCENT = 0x2f9bff, WARN = 0xffa726;
const store = { get() { try { return JSON.parse(sessionStorage.getItem(KEEP)) || {}; } catch { return {}; } }, set(v) { try { sessionStorage.setItem(KEEP, JSON.stringify(v)); } catch { /* 隱私模式 */ } } };

export function createEditor({ qp = new URLSearchParams(location.search) } = {}) {
  const origin = window.parent === window ? null : hostOrigin(qp.get('host') || '', location.hostname);
  let rev = 0, readOnly = !origin, ctx = null, sel = null, drag = null, keyTimer = 0, waiting = false, adding = null, nextSel = null, theme = store.get().theme ?? qp.get('theme'), told = '';
  // 載入中的底色跟著主題，重新載入時才不會閃一下
  const embedCss = document.createElement('style'); document.head.append(embedCss);
  const waitCss = theme === 'light' ? 'html body,html body #loading{background:#dfe5e2;color:#3b4a42}' : ''; embedCss.textContent = origin ? waitCss : '';
  const post = (kind, body) => { if (origin) window.parent.postMessage(pack(kind, rev, body), origin); };
  const fail = e => post('report', { state: 'error', message: String(e?.message || e), problems: (e?.problems || e?.details || []).slice(0, 20) });
  addEventListener('error', e => { if (!ctx) fail(e.error || e.message); });
  addEventListener('unhandledrejection', e => { if (!ctx) fail(e.reason); });

  const paint = () => { if (document.documentElement.dataset.theme) document.documentElement.dataset.theme = theme; applySceneTheme(ctx.stage, theme); };
  // 目前時間：播放中每 0.1 s 回報一次，停著時有變才報（時間軸在 3D工作室那邊）
  function tellTime() { const { player } = ctx, k = `${player.T.toFixed(3)}/${player.playing}`; if (k === told) return; told = k; post('time', { t: +player.T.toFixed(3), playing: player.playing }); }
  const reload = () => { if (ctx) { const { camera, controls } = ctx.stage; store.set({ theme, t: ctx.player.T, cam: [...camera.position.toArray(), ...controls.target.toArray()], sel: nextSel ?? sel?.it.id ?? null }); } location.reload(); };
  addEventListener('message', e => {
    if (!origin || e.source !== window.parent || e.origin !== origin) return;
    const m = unpack(e.data); if (!m) return;
    if (m.kind === 'load') { if (m.theme) { theme = m.theme; if (ctx) paint(); } readOnly = !!m.readOnly; waiting = false; if (m.reload) reload(); else { nextSel = null; if (ctx && m.rev === rev) cancel(); hud(); } return; }
    if (!ctx || m.rev !== rev) return;
    if (m.kind === 'select') { stopAdd(false); select(m.id, false); }
    if (m.kind === 'time') { const { player } = ctx; if ('t' in m) { player.pause(); player.seekTo(m.t); } if ('play' in m) { if (m.play) { if (sel) cancel(); player.play(); } else player.pause(); } tellTime(); return; }
    if (m.kind === 'view') { document.querySelector(`.views [data-view="${CSS.escape(m.view)}"]`)?.click(); return; }
    if (m.kind === 'preview' && 'add' in m) { if (m.add && !readOnly && !waiting) startAdd(m.add, !!m.now); else stopAdd(false); return; }
    if (m.kind === 'preview' && 'params' in m) { stopAdd(false); select(m.id, false); if (sel && !readOnly) reshape(m.params); return; }
    if (m.kind === 'preview') { stopAdd(false); select(m.id, false); if (sel?.can.ok && sel.can.field === m.field && !readOnly) { sel.value = [...m.value]; show(false); } }
  });

  // ---------------------------------------------------------------- 畫面：選取外框與小字
  const box = new THREE.Box3Helper(new THREE.Box3(), ACCENT); box.visible = false; box.userData.fx = true; box.name = 'edit selection'; box.material.depthTest = false; box.renderOrder = 999;
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: WARN, depthTest: false })); lines.userData.fx = true; lines.name = 'edit guides'; lines.visible = false; lines.renderOrder = 999; lines.frustumCulled = false;
  // 對齊線：畫在地面附近，穿過整個場景
  function guide(list, y) {
    lines.visible = list.length > 0; if (!list.length) return; const R = 20000;
    lines.geometry.dispose(); lines.geometry = new THREE.BufferGeometry().setFromPoints(list.flatMap(l => l.axis === 'x' ? [new THREE.Vector3(l.at, y, -R), new THREE.Vector3(l.at, y, R)] : [new THREE.Vector3(-R, y, l.at), new THREE.Vector3(R, y, l.at)]));
  }
  const tip = document.createElement('div');
  tip.style.cssText = `position:absolute;left:50%;${origin ? 'top:58px' : 'bottom:92px'};transform:translateX(-50%);z-index:60;padding:6px 12px;border-radius:6px;background:rgba(12,16,22,.9);color:#e8edf2;font:13px/1.5 system-ui,"Microsoft JhengHei",sans-serif;pointer-events:none;white-space:nowrap;max-width:92%;overflow:hidden;text-overflow:ellipsis`;
  tip.id = 'edit-tip'; tip.setAttribute('role', 'status'); tip.hidden = true;
  const fmt = v => v.map(x => +x.toFixed(1)).join('、');
  let snapNote = '';
  function hud(gap) {
    if (!ctx) return; tip.hidden = false;
    if (waiting) tip.textContent = '儲存中…';
    else if (adding) tip.textContent = `${adding.def.name}　${adding.where ? `${adding.where}${snapNote}　點一下放下，R 轉 90°，Esc 取消` : '移到台面或地面上'}`;
    else if (!sel) tip.textContent = readOnly ? '只能看：點選設備可以看它的位置' : '點選設備，再拖曳移動（10 mm 格線，按住 Alt 不吸附）';
    else tip.textContent = `${sel.it.name}　${sel.can.ok ? `X、Y、Z＝${fmt(sel.value)}${snapNote}` : sel.can.why}${gap ? `　最近：${gap.name} ${gap.gap < .05 ? '外框相碰' : `${gap.gap.toFixed(0)} mm`}` : ''}`;
    box.material.color.setHex(gap && gap.gap < .05 ? WARN : ACCENT); ctx.stage.invalidate();
  }
  const outline = () => { box.visible = !!sel; if (sel) { box.box.copy(boundOf(boxesOf(meshesOf(sel.it, { nested: true })))); ctx.stage.invalidate(true); } };

  // ---------------------------------------------------------------- 選取與移動
  function select(id, tell = true) {
    if ((sel?.it.id ?? null) === id) return;
    if (keyTimer) { commit(); if (waiting) { nextSel = id ?? ''; return; } }      // 方向鍵微調還沒送出：先存，重新載入後再選新的
    if (sel) restore();
    const it = id === null ? null : ctx.project.items.get(id);
    if (!it) sel = null; else { const can = movable(it, ctx.project), value = can.ok ? valueOf(it, can.field) : [0, 0, 0]; sel = { it, can, was: value, value: [...value], home: it.root.position.clone(), others: null, boxes: null }; }
    outline(); hud(); if (tell) post('select', { id: sel?.it.id ?? null });
  }
  // 尺寸參數的預覽：只重建選到的這一個項目，原本的外形先藏起來；掛在它上面的設備等存檔後重新載入才會跟著動
  function reshape(params) {
    const T0 = performance.now(), { it } = sel;
    if (sel.shaped) { it.root.remove(sel.shaped.root); sel.shaped.hidden.forEach(o => { o.visible = true; }); sel.shaped = null; }
    // 站內自有零件可能直接讀 machine.json、或共用同一批物件，重建一個會弄亂場景：只有標了 live 的才預覽，其他等存檔重新載入
    if (params && it.def.ref.startsWith('local:') && !it.live) { tip.textContent = `${it.name}　按 Enter 或離開欄位後更新外形`; post('preview', { id: it.id, params, ms: 0, skipped: true }); return; }
    if (params) {
      let made; try { made = ctx.project.registry.create({ ...it.def, params: { ...(it.def.params || {}), ...params } }); made.set?.({ ...it.base, ...(it.track?.sample(ctx.player.T) || {}) }); }
      catch (e) { tip.textContent = `這個尺寸建不出來：${e.message}`; outline(); return; }
      const hidden = [], hide = o => { if (o !== it.root && o.userData.machineItem) return; if (o !== it.root && (o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.visible) { o.visible = false; hidden.push(o); } o.children.forEach(hide); }, port = it.def.attach?.port;
      hide(it.root); if (port && made.ports.has(port) && it.ports.has(port)) made.root.position.set(...it.ports.get(port).pos.map((v, i) => v - made.ports.get(port).pos[i]));      // 安裝面不動，外形往外長
      delete made.root.userData.machineItem; it.root.add(made.root); it.root.updateMatrixWorld(true); sel.shaped = { root: made.root, hidden };
    }
    sel.others = null; outline(); hud(); post('preview', { id: it.id, params, ms: +(performance.now() - T0).toFixed(1) });
  }
  const restore = () => { if (sel?.shaped) reshape(null); if (sel?.can.ok) { sel.value = [...sel.was]; place(sel.it, sel.home, sel.was, sel.was); } };
  function cancel() { clearTimeout(keyTimer); keyTimer = 0; drag = null; snapNote = ''; lines.visible = false; if (ctx) ctx.stage.controls.enabled = true; restore(); outline(); }
  // 其他設備的外框：開始移動時算一次。它裝在上面的母體一定相碰，不比；掛在它上面的項目會跟著走，也不比
  function neighbours() {
    if (sel.others) return; const { it } = sel, base = it.def.attach?.to.split('.')[0], riding = new Set();
    it.root.traverse(o => { if (o.userData.machineItem) riding.add(o.userData.machineItem); });
    const held = o => { for (let i = o; i?.def.attach; i = ctx.project.items.get(i.def.attach.to.split('.')[0])) if (riding.has(i.def.attach.to.split('.')[0])) return true; return false; };
    sel.boxes = boxesOf(meshesOf(it, { nested: true })); sel.others = [];
    for (const o of ctx.project.items.values()) { if (riding.has(o.id) || o.id === base || held(o)) continue; const boxes = boxesOf(meshesOf(o)); if (boxes.length) sel.others.push({ id: o.id, name: o.name, boxes, bound: boundOf(boxes), ports: portsOf(o) }); }
    sel.from = it.root.getWorldPosition(new THREE.Vector3()); sel.shape = { ports: portsOf(it), bound: boundOf(sel.boxes) };
  }
  const reach = () => Math.min(150, Math.max(15, ctx.stage.camera.position.distanceTo(ctx.stage.controls.target) * .02));      // 看得遠時吸附範圍大一點
  const snapText = s => s.kind === 'port' ? `　對接 ${s.name}` : s.kind === 'line' ? `　對齊 ${s.name}` : '';
  function show(tell = true) {
    neighbours(); place(sel.it, sel.home, sel.was, sel.value);
    const d = sel.it.root.getWorldPosition(new THREE.Vector3()).sub(sel.from), gap = nearest(sel.boxes, d, sel.others);
    outline(); hud(gap);
    if (tell) post('preview', { id: sel.it.id, field: sel.can.field, value: sel.value, gap }); else post('preview', { id: sel.it.id, field: sel.can.field, value: sel.value, gap, echo: true });
  }
  function commit() {
    clearTimeout(keyTimer); keyTimer = 0; if (!sel?.can.ok) return;
    const ops = moveOps(sel.it, sel.can.field, sel.was, sel.value); if (!ops.length) { hud(); return; }
    waiting = true; lines.visible = false; hud(); post('commit', { note: `移動 ${sel.it.name}`, ops });
  }
  const send = (note, ops) => { waiting = true; hud(); post('commit', { note, ops }); };
  const turned = rot => { const r = [...(rot || [0, 0, 0])]; r[1] = ((r[1] + 90 + 180) % 360 + 360) % 360 - 180; return r; };

  // ---------------------------------------------------------------- 新增設備：跟著指標的預覽物件，放下時寫成一筆 add
  function startAdd({ ref, type, name }, now) {
    stopAdd(false); if (sel) { cancel(); select(null); }
    const used = new Set(LISTS.flatMap(k => (ctx.project.machine[k] || []).map(o => o.id))), names = new Set([...ctx.project.items.values()].map(i => i.name)); let label = name;
    for (let n = 2; names.has(label); n++) label = `${name} ${n}`;
    const def = { id: newId(ref, used), type, ref, name: label };
    let made; try { made = createRegistry().create({ ...def }); } catch (e) { post('report', { state: 'error', message: `建不出 ${name}：${e.message}` }); return; }
    made.root.userData.fx = true; made.root.visible = false; ctx.stage.scene.add(made.root); made.root.updateMatrixWorld(true);
    const boxes = () => boxesOf(meshesOf({ root: made.root, def }, { nested: true, all: true }));
    adding = { def, made, rot: [0, 0, 0], where: '', at: null, boxes, others: [...ctx.project.items.values()].map(o => { const b = boxesOf(meshesOf(o)); return { id: o.id, name: o.name, bound: boundOf(b), ports: portsOf(o), n: b.length }; }).filter(o => o.n) };
    hud(); if (now) { const t = ctx.stage.controls.target; aimAdd(null, new THREE.Vector3(t.x, 0, t.z)); drop(); }
  }
  function stopAdd(tell = true) { if (!adding) return; ctx.stage.scene.remove(adding.made.root); adding = null; snapNote = ''; lines.visible = false; box.visible = false; hud(); if (tell) post('preview', { add: null }); ctx.stage.invalidate(true); }
  function aimAdd(hit, ground, free = false) {
    const { made } = adding, at = seat(made, hit, ground, free ? 1 : GRID); adding.at = at; adding.last = [hit, ground, free]; snapNote = ''; lines.visible = false; made.root.visible = !!at; box.visible = !!at; adding.where = '';
    if (!at) { hud(); return; }
    const mount = made.ports.get('mount'), rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(...adding.rot.map(v => v * Math.PI / 180))), world = new THREE.Vector3(), q = rot.clone();
    const name = at.attach && ctx.project.items.get(at.attach.to.split('.')[0]);
    if (at.attach) {
      // 和 core/machine/compile.js 的貼合算法相同：兩個埠面對面
      const P = name.ports.get(at.attach.to.split('.')[1]), on = P.on; on.updateWorldMatrix(true, false);
      q.multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...mount.dir).normalize(), new THREE.Vector3(...P.dir).normalize().negate()));
      world.set(...P.pos).add(new THREE.Vector3(...(at.offset || [0, 0, 0]))).sub(new THREE.Vector3(...mount.pos).applyQuaternion(q)).applyMatrix4(on.matrixWorld); q.premultiply(on.getWorldQuaternion(new THREE.Quaternion()));
      adding.where = `裝在 ${name.name}`;
    } else {
      made.root.position.set(0, 0, 0); made.root.quaternion.copy(q); made.root.updateMatrixWorld(true);
      if (!free) {
        const s = snapDelta(new THREE.Vector3(ground.x, 0, ground.z), { ports: portsOf(made), bound: boundOf(adding.boxes()) }, adding.others, reach());
        at.pos = [s.x ?? at.pos[0], 0, s.z ?? at.pos[2]].map(v => +v.toFixed(1)); snapNote = snapText(s); guide(s.lines, 5);
      }
      world.set(...at.pos); adding.where = '放在地面';
    }
    made.root.position.copy(world); made.root.quaternion.copy(q); made.root.updateMatrixWorld(true); box.box.copy(boundOf(adding.boxes())); hud(); ctx.stage.invalidate(true);
  }
  function drop() {
    if (!adding?.at || waiting) return; const { def, at, rot } = adding, value = { ...def, ...at, ...(rot.some(v => v) ? { rot } : {}) };
    nextSel = def.id; const { made } = adding; adding = null; made.root.userData.fx = true; lines.visible = false; snapNote = ''; send(`加入 ${def.name}`, [{ op: 'add', in: 'items', value }]); post('preview', { add: null });
  }

  // 放在 3D工作室裡時，站自己的面板、播放列與相機小窗都收起來：那些功能由工作室的外殼提供，畫布占滿
  function embed() {
    const all = 'left:0!important;top:0!important;right:auto!important;bottom:auto!important;width:100%!important;height:100%!important';
    embedCss.textContent += `body.vs3d-embed :is(#topbar,#side,#left,#bottombar,.viewer-tools,#pipFrame,#electrical-inspector,#routing-legend){display:none!important} body.viewer-workspace.vs3d-embed #app #c{${all}}`;
    document.body.classList.add('vs3d-embed');
    const pip = document.getElementById('showPip'); if (pip?.checked) { pip.checked = false; pip.dispatchEvent(new Event('change')); }
    ctx.stage.resize(); dispatchEvent(new Event('resize'));
  }

  function attach({ stage, project, player, canvas }) {
    ctx = { stage, project, player }; rev = project.machine.rev; if (origin) embed(); if (theme) paint(); stage.scene.add(box, lines); canvas.parentElement.appendChild(tip);
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(), hit = new THREE.Vector3(), editable = () => sel?.can.ok && !readOnly && !waiting;
    const aim = e => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(ndc, stage.camera); };
    const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible || p.userData.fx) return false; return true; };
    const clear = o => [o.material].flat().every(m => m?.transparent && m.opacity < .9);
    const itemAt = e => {
      aim(e);
      for (const h of ray.intersectObject(stage.scene, true)) {
        if (!h.object.isMesh || !shown(h.object) || clear(h.object)) continue;      // 隔著門板的玻璃點裡面的設備
        for (let p = h.object; p; p = p.parent) if (p.userData.machineItem) return { id: p.userData.machineItem, point: h.point, chain: h.object };
        return null;                                             // 先打到地坪等不屬於設備的東西
      }
      return null;
    };
    const under = (o, root) => { for (let p = o; p; p = p.parent) if (p === root) return true; return false; };
    // 新設備：視線打到的設備（含朝上的面）與地面交點
    const floor0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const aimGhost = e => {
      aim(e); let hit = null;
      for (const h of ray.intersectObject(stage.scene, true)) {
        if (!h.object.isMesh || !shown(h.object) || clear(h.object)) continue; let p = h.object; while (p && !p.userData.machineItem) p = p.parent;
        if (p) hit = { it: project.items.get(p.userData.machineItem), point: h.point, normal: h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3() }; break;
      }
      const g = ray.ray.intersectPlane(floor0, new THREE.Vector3()); aimAdd(hit, g && g.length() < 60000 ? g : null, e.altKey);
    };
    canvas.addEventListener('dragover', e => { if (!adding) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; aimGhost(e); });
    canvas.addEventListener('drop', e => { if (!adding) return; e.preventDefault(); aimGhost(e); drop(); });
    let down = null;
    // 捕捉階段先看：按在已選取的設備上才是拖曳，其他情況交給視角控制
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return; down = { x: e.clientX, y: e.clientY };
      if (adding || !editable()) return;
      const h = itemAt(e); if (!h || !under(h.chain, sel.it.root)) return;
      e.stopImmediatePropagation(); e.preventDefault(); player.pause(); clearTimeout(keyTimer); keyTimer = 0;
      canvas.setPointerCapture(e.pointerId); stage.controls.enabled = false; stage.cancelTween();
      neighbours(); plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), h.point); drag = { start: h.point.clone(), base: [...sel.value], moved: false };
    }, true);
    canvas.addEventListener('pointermove', e => {
      if (adding && !e.buttons) { aimGhost(e); return; }
      if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return; drag.moved = true;
      aim(e); if (!ray.ray.intersectPlane(plane, hit) || hit.distanceTo(stage.camera.position) > 60000) return;
      const world = hit.clone().sub(drag.start), d = toParent(sel.it, world), raw = drag.base.map((v, i) => v + d.getComponent(i));
      // 只吸附真的在動的方向：母體轉過角度時高度也不會被取整
      sel.value = snapTo(raw, e.altKey ? 1 : GRID, [0, 1, 2].filter(i => Math.abs(d.getComponent(i)) > 1e-6)); snapNote = ''; lines.visible = false;
      if (!e.altKey) {
        // 世界座標的位移一律從「這次載入時的位置」算（sel.shape 是那時量的）；沒吸到的方向用格線的結果
        const back = v => new THREE.Vector3(...v.map((x, i) => x - sel.was[i])).applyQuaternion(sel.it.root.parent.getWorldQuaternion(new THREE.Quaternion())), total = back(drag.base).add(world), s = snapDelta(total, sel.shape, sel.others, reach());
        if (s.kind) { const g = back(sel.value), w = toParent(sel.it, new THREE.Vector3(s.x ?? g.x, g.y, s.z ?? g.z)); sel.value = snapTo(sel.was.map((v, i) => v + w.getComponent(i)), .1); snapNote = snapText(s); guide(s.lines, sel.shape.bound.min.y + 5); }
      }
      show();
    });
    const release = e => {
      const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4; down = null;
      if (drag) { const { moved } = drag; drag = null; stage.controls.enabled = true; if (moved || moveOps(sel.it, sel.can.field, sel.was, sel.value).length) { commit(); return; } }      // 沒拖但方向鍵微調還沒送出：點一下同一個設備也要存
      if (click && adding && e.type === 'pointerup') { aimGhost(e); drop(); return; }
      if (click && e.type === 'pointerup') { const h = itemAt(e); if (!waiting) select(h?.id ?? null); }
    };
    canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', () => { down = null; if (drag) { cancel(); hud(); } });

    addEventListener('keydown', e => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); if (keyTimer) { cancel(); hud(); return; } if (!readOnly && !waiting && !drag) { waiting = true; hud(); post('commit', { step: k === 'y' || e.shiftKey ? 'redo' : 'undo' }); } return; }
      if (e.key === 'Escape' && adding) { e.preventDefault(); stopAdd(); return; }
      if (k === 'r' && adding) { e.preventDefault(); adding.rot = turned(adding.rot); if (adding.last) aimAdd(...adding.last); return; }
      if (e.key === 'Escape' && sel) { e.preventDefault(); if (drag || keyTimer) { cancel(); hud(); } else select(null); return; }
      if (!editable() || drag || e.target.type === 'range') return;
      if (k === 'r') { e.preventDefault(); clearTimeout(keyTimer); keyTimer = 0; send(`轉動 ${sel.it.name}`, [...moveOps(sel.it, sel.can.field, sel.was, sel.value), { op: 'set', id: sel.it.id, path: 'rot', value: turned(sel.it.def.rot), ...(sel.it.def.rot ? { was: sel.it.def.rot } : {}) }]); return; }
      if (e.key === 'Delete') { e.preventDefault(); cancel(); send(`刪除 ${sel.it.name}`, [{ op: 'remove', id: sel.it.id }]); return; }
      // 方向鍵照畫面方向：取最接近的世界座標軸
      const v = stage.camera.getWorldDirection(new THREE.Vector3()), fwd = Math.abs(v.x) > Math.abs(v.z) ? new THREE.Vector3(Math.sign(v.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(v.z) || -1), right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const dir = { ArrowUp: fwd, ArrowDown: fwd.clone().negate(), ArrowRight: right, ArrowLeft: right.clone().negate(), PageUp: new THREE.Vector3(0, 1, 0), PageDown: new THREE.Vector3(0, -1, 0) }[e.key]; if (!dir) return;
      e.preventDefault(); player.pause(); const d = toParent(sel.it, dir.multiplyScalar(e.shiftKey ? 10 : 1));
      sel.value = snapTo(sel.value.map((x, i) => x + d.getComponent(i)), .1); show();
      clearTimeout(keyTimer); keyTimer = setTimeout(commit, 700);                          // 連按算一筆
    });

    addEventListener('blur', () => { if (keyTimer) commit(); });                          // 焦點離開 3D（例如去按復原）：微調先存，不等計時

    const keep = store.get(); store.set({});
    if (Number.isFinite(keep.t)) { player.pause(); player.seekTo(Math.min(keep.t, project.total)); }
    if (keep.cam?.length === 6 && keep.cam.every(Number.isFinite)) stage.goTo(keep.cam.slice(0, 3), keep.cam.slice(3), true, 0, { fit: false });
    hud(); if (keep.sel) select(keep.sel);
    post('report', { state: 'ready', total: project.total, ct: Number.isFinite(project.ct) ? project.ct : null, steps: project.steps?.length ?? 0, problems: (project.problems || []).slice(0, 20), views: [...document.querySelectorAll('.views [data-view]')].slice(0, 12).map(b => ({ id: b.dataset.view, name: b.textContent.trim().slice(0, 20) })),
      timeline: (project.steps || []).slice(0, 500).map(s => ({ id: s.id, actor: s.actor, name: project.items.get(s.actor)?.name || s.actor, kind: s.kind, label: s.label, start: +s.start.toFixed(3), dur: +s.dur.toFixed(3), basis: s.basis || '' })),
      items: [...project.items.values()].map(it => { const c = movable(it, project); return { id: it.id, name: it.name, field: c.ok ? c.field : null, why: c.why || '', params: it.meta?.params || null }; }) });
    if (sel) setTimeout(clash, 60);
    if (origin) { tellTime(); setInterval(tellTime, 100); }
  }

  // 精確干涉：目前這個時刻、選到的設備和附近設備，用和 check.mjs 相同的程式比（穿插 2 mm、允許的接觸也相同）。整段動作的檢查由「檢查」執行
  async function clash() {
    if (!sel) return; const { verifyScene } = await import('../verify/scene.mjs'), { project, stage } = ctx, { it } = sel, id = it.id, T = ctx.player.T;
    neighbours(); const near = sel.others.filter(o => o.bound.clone().expandByScalar(5).intersectsBox(boundOf(sel.boxes))).map(o => o.id), pick = new Set([id, ...near]), base = it.def.attach?.to.split('.')[0]; if (base) pick.add(base);
    const own = o => { for (let p = o; p; p = p.parent) if (p.userData.machineItem) return p.userData.machineItem; return null; };
    const frozen = { ...project, total: .01, apply: () => { }, verify: { ...(project.verify || {}), dt: 1, skip: o => (o.isMesh && !pick.has(own(o))) || !!project.verify?.skip?.(o) } };
    const r = verifyScene(frozen, stage.scene, { dt: 1, probes: 1, zfightTimes: 1 }); project.apply(T); stage.invalidate(true);
    const mine = r.static.filter(s => [s.a, s.b].some(x => x.startsWith(`${id}/`))).slice(0, 12);
    post('report', { state: 'clash', id, t: T, list: mine });
  }
  return { attach };
}
