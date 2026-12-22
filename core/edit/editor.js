// 網頁裡的編輯器（平台升級 W32）：只在 ?edit=1 時由站的 main.js 動態載入，不隨網站發布（core/tools/dev-only.mjs）。
//   const editor = qp.has('edit') ? (await import('@core/edit/editor.js')).createEditor({ qp }) : null;   // 要在 createProject 之前：載入失敗也要能回報
//   editor?.attach({ stage, project, player, canvas });
// 點選設備 → 再拖曳它就沿水平面移動（10 mm 格線，Alt 暫停吸附）；方向鍵 1 mm、Shift 10 mm，PageUp／PageDown 上下，Esc 取消。
// 這裡只算位置、不寫檔：放開後送一筆修改紀錄給父視窗（3D工作室），存檔後父視窗要求重新載入，時間、視角與選取會保留。
import * as THREE from 'three';
import { pack, unpack, hostOrigin } from './protocol.js';
import { GRID, snapTo, movable, valueOf, toParent, place, moveOps, meshesOf, boxesOf, boundOf, nearest } from './placement.js';

const KEEP = `vs3d-edit:${location.pathname}`, ACCENT = 0x2f9bff, WARN = 0xffa726;
const store = { get() { try { return JSON.parse(sessionStorage.getItem(KEEP)) || {}; } catch { return {}; } }, set(v) { try { sessionStorage.setItem(KEEP, JSON.stringify(v)); } catch { /* 隱私模式 */ } } };

export function createEditor({ qp = new URLSearchParams(location.search) } = {}) {
  const origin = window.parent === window ? null : hostOrigin(qp.get('host') || '', location.hostname);
  let rev = 0, readOnly = !origin, ctx = null, sel = null, drag = null, keyTimer = 0, waiting = false;
  const post = (kind, body) => { if (origin) window.parent.postMessage(pack(kind, rev, body), origin); };
  const fail = e => post('report', { state: 'error', message: String(e?.message || e), problems: (e?.problems || e?.details || []).slice(0, 20) });
  addEventListener('error', e => { if (!ctx) fail(e.error || e.message); });
  addEventListener('unhandledrejection', e => { if (!ctx) fail(e.reason); });

  const reload = () => { if (ctx) { const { camera, controls } = ctx.stage; store.set({ t: ctx.player.T, cam: [...camera.position.toArray(), ...controls.target.toArray()], sel: sel?.it.id ?? null }); } location.reload(); };
  addEventListener('message', e => {
    if (!origin || e.source !== window.parent || e.origin !== origin) return;
    const m = unpack(e.data); if (!m) return;
    if (m.kind === 'load') { readOnly = !!m.readOnly; waiting = false; if (m.reload) reload(); else { if (ctx && m.rev === rev) cancel(); hud(); } return; }
    if (!ctx || m.rev !== rev) return;
    if (m.kind === 'select') select(m.id, false);
    if (m.kind === 'preview') { select(m.id, false); if (sel?.can.ok && sel.can.field === m.field && !readOnly) { sel.value = [...m.value]; show(false); } }
  });

  // ---------------------------------------------------------------- 畫面：選取外框與小字
  const box = new THREE.Box3Helper(new THREE.Box3(), ACCENT); box.visible = false; box.userData.fx = true; box.name = 'edit selection'; box.material.depthTest = false; box.renderOrder = 999;
  const tip = document.createElement('div');
  tip.style.cssText = 'position:absolute;left:50%;top:60px;transform:translateX(-50%);z-index:60;padding:6px 12px;border-radius:6px;background:rgba(12,16,22,.9);color:#e8edf2;font:13px/1.5 system-ui,"Microsoft JhengHei",sans-serif;pointer-events:none;white-space:nowrap;max-width:92%;overflow:hidden;text-overflow:ellipsis';
  tip.setAttribute('role', 'status'); tip.hidden = true;
  const fmt = v => v.map(x => +x.toFixed(1)).join('、');
  function hud(gap) {
    if (!ctx) return; tip.hidden = false;
    if (waiting) tip.textContent = '儲存中…';
    else if (!sel) tip.textContent = readOnly ? '只能看：點選設備可以看它的位置' : '點選設備，再拖曳移動（10 mm 格線，按住 Alt 不吸附）';
    else tip.textContent = `${sel.it.name}　${sel.can.ok ? `X、Y、Z＝${fmt(sel.value)}` : sel.can.why}${gap ? `　最近：${gap.name} ${gap.gap < .05 ? '外框相碰' : `${gap.gap.toFixed(0)} mm`}` : ''}`;
    box.material.color.setHex(gap && gap.gap < .05 ? WARN : ACCENT); ctx.stage.invalidate();
  }
  const outline = () => { box.visible = !!sel; if (sel) { box.box.copy(boundOf(boxesOf(meshesOf(sel.it, { nested: true })))); ctx.stage.invalidate(true); } };

  // ---------------------------------------------------------------- 選取與移動
  function select(id, tell = true) {
    if ((sel?.it.id ?? null) === id) return;
    if (sel) restore();
    const it = id === null ? null : ctx.project.items.get(id);
    if (!it) sel = null; else { const can = movable(it, ctx.project), value = can.ok ? valueOf(it, can.field) : [0, 0, 0]; sel = { it, can, was: value, value: [...value], home: it.root.position.clone(), others: null, boxes: null }; }
    outline(); hud(); if (tell) post('select', { id: sel?.it.id ?? null });
  }
  const restore = () => { if (sel?.can.ok) { sel.value = [...sel.was]; place(sel.it, sel.home, sel.was, sel.was); } };
  function cancel() { clearTimeout(keyTimer); keyTimer = 0; drag = null; if (ctx) ctx.stage.controls.enabled = true; restore(); outline(); }
  // 其他設備的外框：開始移動時算一次。它裝在上面的母體一定相碰，不比；掛在它上面的項目會跟著走，也不比
  function neighbours() {
    if (sel.others) return; const { it } = sel, base = it.def.attach?.to.split('.')[0], riding = new Set();
    it.root.traverse(o => { if (o.userData.machineItem) riding.add(o.userData.machineItem); });
    const held = o => { for (let i = o; i?.def.attach; i = ctx.project.items.get(i.def.attach.to.split('.')[0])) if (riding.has(i.def.attach.to.split('.')[0])) return true; return false; };
    sel.boxes = boxesOf(meshesOf(it, { nested: true })); sel.others = [];
    for (const o of ctx.project.items.values()) { if (riding.has(o.id) || o.id === base || held(o)) continue; const boxes = boxesOf(meshesOf(o)); if (boxes.length) sel.others.push({ id: o.id, name: o.name, boxes, bound: boundOf(boxes) }); }
    sel.from = it.root.getWorldPosition(new THREE.Vector3());
  }
  function show(tell = true) {
    neighbours(); place(sel.it, sel.home, sel.was, sel.value);
    const d = sel.it.root.getWorldPosition(new THREE.Vector3()).sub(sel.from), gap = nearest(sel.boxes, d, sel.others);
    outline(); hud(gap);
    if (tell) post('preview', { id: sel.it.id, field: sel.can.field, value: sel.value, gap }); else post('preview', { id: sel.it.id, field: sel.can.field, value: sel.value, gap, echo: true });
  }
  function commit() {
    clearTimeout(keyTimer); keyTimer = 0; if (!sel?.can.ok) return;
    const ops = moveOps(sel.it, sel.can.field, sel.was, sel.value); if (!ops.length) { hud(); return; }
    waiting = true; hud(); post('commit', { note: `移動 ${sel.it.name}`, ops });
  }

  function attach({ stage, project, player, canvas }) {
    ctx = { stage, project, player }; rev = project.machine.rev; stage.scene.add(box); canvas.parentElement.appendChild(tip);
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(), hit = new THREE.Vector3(), editable = () => sel?.can.ok && !readOnly && !waiting;
    const aim = e => { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(ndc, stage.camera); };
    const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible || p.userData.fx) return false; return true; };
    const itemAt = e => {
      aim(e); const clear = o => [o.material].flat().every(m => m?.transparent && m.opacity < .9);
      for (const h of ray.intersectObject(stage.scene, true)) {
        if (!h.object.isMesh || !shown(h.object) || clear(h.object)) continue;      // 隔著門板的玻璃點裡面的設備
        for (let p = h.object; p; p = p.parent) if (p.userData.machineItem) return { id: p.userData.machineItem, point: h.point, chain: h.object };
        return null;                                             // 先打到地坪等不屬於設備的東西
      }
      return null;
    };
    const under = (o, root) => { for (let p = o; p; p = p.parent) if (p === root) return true; return false; };
    let down = null;
    // 捕捉階段先看：按在已選取的設備上才是拖曳，其他情況交給視角控制
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return; down = { x: e.clientX, y: e.clientY };
      if (!editable()) return;
      const h = itemAt(e); if (!h || !under(h.chain, sel.it.root)) return;
      e.stopImmediatePropagation(); e.preventDefault(); player.pause(); clearTimeout(keyTimer); keyTimer = 0;
      canvas.setPointerCapture(e.pointerId); stage.controls.enabled = false; stage.cancelTween();
      plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), h.point); drag = { start: h.point.clone(), base: [...sel.value], moved: false };
    }, true);
    canvas.addEventListener('pointermove', e => {
      if (!drag) return; if (!drag.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return; drag.moved = true;
      aim(e); if (!ray.ray.intersectPlane(plane, hit) || hit.distanceTo(stage.camera.position) > 60000) return;
      const d = toParent(sel.it, hit.clone().sub(drag.start)), raw = drag.base.map((v, i) => v + d.getComponent(i));
      // 只吸附真的在動的方向：母體轉過角度時高度也不會被取整
      sel.value = snapTo(raw, e.altKey ? 1 : GRID, [0, 1, 2].filter(i => Math.abs(d.getComponent(i)) > 1e-6)); show();
    });
    const release = e => {
      const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4; down = null;
      if (drag) { const { moved } = drag; drag = null; stage.controls.enabled = true; if (moved) { commit(); return; } }
      if (click && e.type === 'pointerup') { const h = itemAt(e); if (!waiting) select(h?.id ?? null); }
    };
    canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', () => { down = null; if (drag) { cancel(); hud(); } });

    addEventListener('keydown', e => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); if (!readOnly && !waiting && !drag) { waiting = true; hud(); post('commit', { step: k === 'y' || e.shiftKey ? 'redo' : 'undo' }); } return; }
      if (e.key === 'Escape' && sel) { e.preventDefault(); if (drag || keyTimer) { cancel(); hud(); } else select(null); return; }
      if (!editable() || drag || e.target.type === 'range') return;
      // 方向鍵照畫面方向：取最接近的世界座標軸
      const v = stage.camera.getWorldDirection(new THREE.Vector3()), fwd = Math.abs(v.x) > Math.abs(v.z) ? new THREE.Vector3(Math.sign(v.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(v.z) || -1), right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const dir = { ArrowUp: fwd, ArrowDown: fwd.clone().negate(), ArrowRight: right, ArrowLeft: right.clone().negate(), PageUp: new THREE.Vector3(0, 1, 0), PageDown: new THREE.Vector3(0, -1, 0) }[e.key]; if (!dir) return;
      e.preventDefault(); player.pause(); const d = toParent(sel.it, dir.multiplyScalar(e.shiftKey ? 10 : 1));
      sel.value = snapTo(sel.value.map((x, i) => x + d.getComponent(i)), .1); show();
      clearTimeout(keyTimer); keyTimer = setTimeout(commit, 700);                          // 連按算一筆
    });

    const keep = store.get(); store.set({});
    if (Number.isFinite(keep.t)) { player.pause(); player.seekTo(Math.min(keep.t, project.total)); }
    if (keep.cam?.length === 6 && keep.cam.every(Number.isFinite)) stage.goTo(keep.cam.slice(0, 3), keep.cam.slice(3), true, 0, { fit: false });
    hud(); if (keep.sel) select(keep.sel);
    post('report', { state: 'ready', total: project.total, ct: Number.isFinite(project.ct) ? project.ct : null, steps: project.steps?.length ?? 0, problems: (project.problems || []).slice(0, 20),
      items: [...project.items.values()].map(it => { const c = movable(it, project); return { id: it.id, name: it.name, field: c.ok ? c.field : null, why: c.why || '' }; }) });
    if (sel) setTimeout(clash, 60);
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
