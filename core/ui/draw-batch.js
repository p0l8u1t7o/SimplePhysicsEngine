// 合併繪製（只影響網頁的畫法，不放進 project.js）：零件多的站，每個零件各自是一個網格，每格要對顯示卡下成千上萬次繪製指令，
// 相機子畫面、陰影、主畫面各一輪，瓶頸在 CPU。這裡把「同材質的不透明零件」收進 three.js 的 BatchedMesh，一種材質一次畫完。
//   const batch = qp.get('batch') === '0' ? null : batchScene(scene);   // 場景建好、dressScene 與 installShell 之後呼叫一次
//   batch ? batch.draw(render) : render();                              // render 裡畫主畫面、相機子畫面都可以
// 模型、位置與動作完全沿用原本的零件：每次繪製前照抄零件目前的世界矩陣與可見性（畫到一半切換 visible 也會跟上），畫的時候才用合併版代替；
// 畫完就還原，所以其他工具（檢查、離線主圖、焦點、點選）看到的場景和沒有合併時相同。
// perObjectFrustumCulled（1.52.0，預設關）：逐零件剔除畫面外的，三角面少很多、每次繪製多花 CPU；大場景常近拍或有相機子畫面、瓶頸在顯示卡時開。
//   batchScene(scene, { perObjectFrustumCulled: true })
// 不合併：透明件（要各自排前後）、InstancedMesh、每格改寫頂點的網格（userData.deforming 或 DynamicDrawUsage：拖鏈線芯、懸垂線）、自訂圖層、淺色主題會換材質的物件（sceneLight、floor）；播放中換了材質或幾何的零件先個別繪製，換回來再合併。
import * as THREE from 'three';

const HIDDEN = 0;      // 圖層遮罩 0：哪台相機都看不到
const layoutOf = g => Object.keys(g.attributes).sort().map(k => { const a = g.attributes[k]; return `${k}${a.itemSize}${a.array.constructor.name}${a.normalized}`; }).join() + !!g.index;
// 內容相同的幾何只存一份（同樣大小的滾輪、螺栓各自建了一份）：先用雜湊分堆，再逐值比對確認
const buffersOf = g => [...Object.keys(g.attributes).sort().map(k => g.attributes[k].array), ...(g.index ? [g.index.array] : [])];
function hashOf(g) {
  let h = 0; const word = new Uint32Array(1), real = new Float32Array(word.buffer);
  for (const list of buffersOf(g)) { h = h * 31 + list.length | 0; for (let i = 0; i < list.length; i++) { real[0] = list[i]; h = Math.imul(h ^ word[0], 0x9e3779b1); h ^= h >>> 15; } }      // 右移混回低位：整數尺寸的浮點數低位都是 0
  return h;
}
const sameShape = (a, b) => { const x = buffersOf(a), y = buffersOf(b); return x.every((list, k) => list.length === y[k].length && list.every((v, i) => v === y[k][i])); };

export function batchScene(scene, { min = 3, perObjectFrustumCulled = false } = {}) {
  const groups = new Map(), entries = new Map(), root = new THREE.Group(); root.name = 'draw batches'; root.visible = false;
  scene.updateMatrixWorld(true);
  const collect = (o, mark) => {
    mark ||= !!o.userData.sceneLight || o.name === 'floor' || !!o.userData.deforming;
    const m = o.material, g = o.geometry;
    if (o.isMesh && !mark && !o.isInstancedMesh && !o.isSkinnedMesh && !o.isBatchedMesh && !Array.isArray(m) && !m.transparent && !(m.transmission > 0) && !m.userData.sceneLight
      && g.attributes.position && g.attributes.normal && g.attributes.position.usage !== THREE.DynamicDrawUsage && !Object.keys(g.morphAttributes).length && !Object.values(g.attributes).some(a => a.isInterleavedBufferAttribute) && g.drawRange.start === 0 && g.drawRange.count === Infinity
      && o.layers.mask === 1 && o.onBeforeRender === THREE.Object3D.prototype.onBeforeRender && !o.customDepthMaterial && o.matrixWorld.determinant() > 0) {
      const key = [m.uuid, o.castShadow, o.receiveShadow, o.renderOrder, layoutOf(g)].join('|');
      if (!groups.has(key)) groups.set(key, []); groups.get(key).push(o);
    }
    for (const c of o.children) collect(c, mark);
  };
  collect(scene, false);
  for (const list of groups.values()) {
    if (list.length < min) continue;
    // 幾何先去重、同一種排在一起
    const shapes = [], buckets = new Map();
    for (const o of list) {
      const g = o.geometry, h = hashOf(g); if (!buckets.has(h)) buckets.set(h, []);
      const bucket = buckets.get(h); let s = bucket.find(s => s.g === g || sameShape(s.g, g)); if (!s) { s = { g, users: [] }; bucket.push(s); shapes.push(s); } s.users.push(o);
    }
    let vertices = 0, indices = 0; for (const { g } of shapes) { vertices += g.attributes.position.count; indices += g.index?.count ?? 0; }
    const [first] = list, mesh = new THREE.BatchedMesh(list.length, vertices, indices, first.material);
    Object.assign(mesh, { castShadow: first.castShadow, receiveShadow: first.receiveShadow, renderOrder: first.renderOrder, frustumCulled: false, perObjectFrustumCulled, sortObjects: false });
    for (const { g, users } of shapes) { const id = mesh.addGeometry(g); for (const o of users) { const i = mesh.addInstance(id), last = new Float64Array(16); last[0] = NaN; mesh.setVisibleAt(i, false); entries.set(o, { mesh, i, last, on: false, material: o.material, geometry: o.geometry }); } }
    root.add(mesh);
  }
  scene.add(root); root.updateMatrixWorld(true);

  const same = (o, e) => o.material === e.material && o.geometry === e.geometry;
  // 照抄每個零件目前的可見性與世界矩陣；沒變的不寫（寫了要重傳貼圖）
  function sync(o, shown) {
    shown &&= o.visible; const e = entries.get(o);
    if (e) {
      const on = shown && e.hidden;
      if (on !== e.on) e.mesh.setVisibleAt(e.i, e.on = on);
      if (on) { const a = o.matrixWorld.elements, b = e.last; let k = 0; while (k < 16 && a[k] === b[k]) k++; if (k < 16) { b.set(a); e.mesh.setMatrixAt(e.i, o.matrixWorld); } }
    }
    for (const c of o.children) sync(c, shown);
  }
  function draw(render) {
    for (const [o, e] of entries) if (e.hidden = same(o, e)) o.layers.mask = HIDDEN;      // 換過材質的（取像閃光、按鈕亮燈）這一格個別畫
    for (const b of root.children) b.sortObjects = b.material.transparent;                // 「剖視」會把同一個材質變透明：這時才需要排前後
    const before = scene.onBeforeRender; root.visible = true;
    scene.onBeforeRender = function (...a) { for (const c of scene.children) if (c !== root) sync(c, scene.visible); before.apply(this, a); };   // 每次繪製（主畫面、子畫面）前，矩陣更新之後
    try { render(); } finally { scene.onBeforeRender = before; root.visible = false; for (const [o, e] of entries) if (e.hidden) o.layers.mask = 1; }
  }
  return { draw, root, get count() { return entries.size; }, batches: root.children.length };
}
