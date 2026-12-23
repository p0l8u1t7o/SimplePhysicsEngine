// 步驟特寫的網頁端：steps.mjs 在站的頁面裡載入這個檔。時間、視角與場景都用網頁上現成的，這裡只把畫面清乾淨、擺相機、量標註位置。
import * as THREE from 'three';
import { currentStage } from '../../ui/stage.js';
import { projectPoint } from './spec.js';

const shown = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
const viewList = () => { const v = window.sim.views; return Array.isArray(v) ? [...v] : v && typeof v === 'object' ? Object.keys(v) : []; };

/** 站的事件清單：各站放的位置不同（來源順序同 core/anim/cycle.js，再加上只掛在 window.sim 的站）。步驟物件很大，只取用得到的欄位 */
export function pickEvents(sim) {
  const p = sim.project ?? {}, lists = [p.timeline?.events, p.sequence?.events, p.events, sim.timeline?.events, sim.sequence?.events, sim.seq?.events, sim.events, sim.plan?.events, sim.steps, sim.chapters];
  const list = lists.find(l => Array.isArray(l) && l.length) ?? [];
  return list.map(e => {
    const span = Array.isArray(e.t) ? e.t : null;
    return { time: e.time ?? e.start ?? (span ? span[0] : e.t) ?? null, dur: e.dur ?? (span ? span[1] - span[0] : null), label: String(e.label ?? e.action ?? e.name ?? '') };
  });
}

/** 依名稱找看得見的物件：完全相符優先，其次正規表示式。hidden：有這個名稱但現在看不見 */
export function findObjects(scene, query) {
  const seen = [], unseen = [];
  (function walk(o, on) { on &&= o.visible; if (o.name) (on ? seen : unseen).push(o); for (const c of o.children) walk(c, on); })(scene, true);
  let re = null; try { re = new RegExp(query); } catch { /* 名稱裡有括號等符號時只比完全相符 */ }
  const match = list => { const exact = list.filter(o => o.name === query); return exact.length || !re ? exact : list.filter(o => re.test(o.name)); };
  const hits = match(seen);
  return { hits, hidden: !hits.length && match(unseen).length > 0 };
}

/** 看得見的部分的包圍盒（Box3.setFromObject 會把隱藏的子零件也算進去）；沒有任何面時用物件原點 */
export function visibleBox(root) {
  const box = new THREE.Box3(), one = new THREE.Box3();
  (function walk(o) {
    if (!o.visible) return;
    if (o.geometry?.attributes?.position) {
      if (o.isInstancedMesh || o.isBatchedMesh) o.computeBoundingBox(); else o.geometry.computeBoundingBox();
      one.copy(o.isInstancedMesh || o.isBatchedMesh ? o.boundingBox : o.geometry.boundingBox);
      if (!one.isEmpty()) box.union(one.applyMatrix4(o.matrixWorld));
    }
    for (const c of o.children) walk(c);
  })(root);
  return box.isEmpty() ? box.setFromCenterAndSize(new THREE.Vector3().setFromMatrixPosition(root.matrixWorld), new THREE.Vector3()) : box;
}

const solid = o => o.isMesh && [o.material].flat().some(m => m && m.visible !== false && m.colorWrite !== false && !m.transparent && !m.alphaMap && !(m.alphaTest > 0) && !(m.transmission > 0));      // 圍籬網片、玻璃看得穿，不算
const within = (o, root) => { for (; o; o = o.parent) if (o === root) return true; return false; };
/** 相機到標註點之間有沒有別的不透明零件；有就回傳它的名稱 */
export function blockerOf(scene, camera, point, object = null, box = null) {
  const from = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), dir = point.clone().sub(from), distance = dir.length(), ray = new THREE.Raycaster(from, dir.normalize());
  let far = distance * .98;                                                                       // 座標點通常貼在表面上，留一點餘量
  if (box && !box.containsPoint(from)) { const face = ray.ray.intersectBox(box, new THREE.Vector3()); if (face) far = Math.min(far, from.distanceTo(face)); }
  ray.near = camera.near; ray.far = Math.max(camera.near, far - .5); ray.camera = camera;
  const hit = ray.intersectObject(scene, true).find(h => solid(h.object) && shown(h.object) && !(object && within(h.object, object)));
  for (let o = hit?.object; o; o = o.parent) if (o.name) return o.name;
  return hit ? '沒有名稱的零件' : null;
}

let stage = null, limits = null;
const FREE = { minDistance: 0, maxDistance: Infinity, minPolarAngle: 0, maxPolarAngle: Math.PI, minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity };

/** 只留 3D 畫布並填滿視窗 */
export function prepare() {
  stage = currentStage(); if (!stage) throw new Error('這個頁面沒有用 core/ui/stage.js 的 createStage 建立舞台');
  const canvas = stage.renderer.domElement, css = document.createElement('style');
  // 用 visibility 而不是 display：版面不重排，站的程式照常讀得到元素尺寸
  css.textContent = 'html,body{overflow:hidden!important}body *,body *::before,body *::after{visibility:hidden!important;transition:none!important;animation:none!important}';
  document.head.append(css);
  // 行內的 !important 才蓋得過 viewer-workspace.css 與各站的 #c 規則
  const fill = { visibility: 'visible', position: 'fixed', inset: '0', left: '0', top: '0', right: 'auto', bottom: 'auto', width: '100vw', height: '100vh', 'max-width': 'none', 'max-height': 'none', margin: '0', border: '0', 'border-radius': '0', transform: 'none', 'z-index': '2147483647' };
  for (const [k, v] of Object.entries(fill)) canvas.style.setProperty(k, v, 'important');
  stage.resize();
  limits = Object.fromEntries(Object.keys(FREE).map(k => [k, stage.controls[k]]));
  return { total: +(window.sim.total || 0), views: viewList(), events: pickEvents(window.sim) };
}
/** 畫面是不是真的只剩畫布、尺寸對不對；沒問題回傳空字串 */
export function frameProblem() {
  const canvas = stage.renderer.domElement, r = canvas.getBoundingClientRect(), ratio = stage.renderer.getPixelRatio();
  if (Math.abs(r.left) > .5 || Math.abs(r.top) > .5 || Math.abs(r.width - innerWidth) > .5 || Math.abs(r.height - innerHeight) > .5) return `畫布沒有填滿畫面：${[r.left, r.top, r.width, r.height].map(Math.round).join(',')}，畫面 ${innerWidth}×${innerHeight}`;
  if (Math.abs(canvas.width - innerWidth * ratio) > 1 || Math.abs(canvas.height - innerHeight * ratio) > 1 || Math.abs(stage.camera.aspect - innerWidth / innerHeight) > .01) return `繪圖尺寸 ${canvas.width}×${canvas.height}、相機比例 ${stage.camera.aspect.toFixed(3)} 和畫面不一致`;
  const left = [...document.body.querySelectorAll('*')].filter(e => e !== canvas && !['SCRIPT', 'STYLE'].includes(e.tagName) && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length);
  return left.length ? `畫面上還有 ${left.length} 個元素沒藏起來：${left.slice(0, 3).map(e => e.id ? '#' + e.id : e.className || e.tagName).join('、')}` : '';
}

const names = () => { const all = new Set(); stage.scene.traverseVisible(o => { if (o.name) all.add(o.name); }); return [...all]; };
/** 錨點物件的世界座標原點：{ origin } 或 { missing, hidden, names }；多個符合時取第一個並附上數量 */
function originOf(anchor) {
  if (anchor == null) return { origin: new THREE.Vector3() };
  const { hits, hidden } = findObjects(stage.scene, anchor);
  if (!hits.length) return { missing: anchor, hidden, names: names() };
  return { origin: new THREE.Vector3().setFromMatrixPosition(hits[0].matrixWorld), many: hits.length > 1 ? hits.length : 0, name: hits[0].name };
}

let wanted = null;
/** 跳到時間 t 並擺好相機。視角照站的設定；特寫先回到全景（上一步可能開了剖視）再移動相機，並放寬軌道控制的距離與角度限制 */
export function place({ t, view, camera }) {
  const { controls, scene } = stage, sim = window.sim; wanted = null;
  Object.assign(controls, limits);
  sim.seekTo(t);
  if (view != null) { sim.setView(view, true); return {}; }
  const views = viewList(), base = views.includes('iso') ? 'iso' : views[0];
  if (base && sim.setView) sim.setView(base, true);
  scene.updateMatrixWorld(true);
  const at = originOf(camera.anchor); if (at.missing) return at;
  const pos = new THREE.Vector3(...camera.pos).add(at.origin), look = new THREE.Vector3(...camera.look).add(at.origin);
  Object.assign(controls, FREE);
  stage.goTo(pos.toArray(), look.toArray(), true, 0, { fit: false });
  wanted = pos;
  return { many: at.many, name: at.name };
}
/** 目前畫面的投影矩陣與每個標註的世界座標（物件取包圍盒中心；多個時先看落在圖內的，再取離相機最近的） */
export function measure({ camera, marks = [] }) {
  const { scene, camera: cam } = stage;
  scene.updateMatrixWorld(true); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const matrix = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).toArray(), eye = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const list = marks.map(m => {
    if (m.pos) {
      const at = originOf(m.anchor ?? camera?.anchor); if (at.missing) return at;
      const point = at.origin.add(new THREE.Vector3(...m.pos)); return { point: point.toArray(), blocker: blockerOf(scene, cam, point) };
    }
    const { hits, hidden } = findObjects(scene, m.object); if (!hits.length) return { missing: m.object, hidden, names: names() };
    const found = hits.map(object => { const box = visibleBox(object), point = box.getCenter(new THREE.Vector3()); return { object, box, point, distance: point.distanceTo(eye), inside: projectPoint(matrix, point.toArray()).inside }; });
    const best = found.sort((a, b) => b.inside - a.inside || a.distance - b.distance)[0];
    return { point: best.point.toArray(), name: best.object.name, blocker: blockerOf(scene, cam, best.point, best.object, best.box) };
  });
  return { matrix, marks: list, moved: wanted ? wanted.distanceTo(eye) : 0 };
}
