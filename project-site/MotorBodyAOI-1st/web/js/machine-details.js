// 既有機台外觀補強：依總裝圖的門框、分片與機構層次；未標尺寸的五金為示意。
// 不改定位面、運動介面或排程；每批只合併同一剛體上的細節，不跨可動關節。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAT, std } from '@core/geom/materials.js';
import { FRAME, TABLE, INPUT, INDEX, INDEX_POS, FLIP, OUT, COVER_MODULE, NO_BOM, nestPos } from './layout.js';

const finish = {
  alu: std(0xc5cdd1, .38, .72), frame: std(0xb5bec3, .43, .65),
  cabinet: std(0xcdd3d5, .66, .12), steelBlue: std(0x465b66, .48, .42),
  steelDark: std(0x343d44, .56, .46), ppDark: std(0x485156, .82, .02),
};
const dark = std(0x20292d, .77, .08), silver = finish.alu;
const fastener = std(0x626d73, .36, .75);
const palette = new Map(Object.entries(finish).map(([k, v]) => [MAT[k], v]));
const profileCache = new Map();

// 正面型材用真正凹槽與中空截面，外框尺寸和原物件變換維持不變。
function profileGeometry(size, axis, length) {
  const key = [size, axis, length].join('/');
  if (profileCache.has(key)) return profileCache.get(key);
  const h = size / 2, w = size * .085, d = size * .105;
  const pts = [[-h,-h],[-w,-h],[-w,-h+d],[w,-h+d],[w,-h],[h,-h],
    [h,-w],[h-d,-w],[h-d,w],[h,w],[h,h],[w,h],[w,h-d],[-w,h-d],[-w,h],[-h,h],
    [-h,w],[-h+d,w],[-h+d,-w],[-h,-w]];
  const shape = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
  const hole = new THREE.Path(), r = size * .14;
  hole.moveTo(-r,-r); hole.lineTo(-r,r); hole.lineTo(r,r); hole.lineTo(r,-r); hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false, steps: 1 });
  geo.translate(0, 0, -length / 2);
  if (axis === 'y') geo.rotateX(-Math.PI / 2);
  else geo.rotateY(Math.PI / 2);
  profileCache.set(key, geo); return geo;
}

export function finishExisting(root) {
  root.traverse(o => { if (o.isMesh && palette.has(o.material)) o.material = palette.get(o.material); });
}

// 保留每個原始幾何的局部包圍盒，方便獨立核對合併後的禁入區與效能。
function batch(parent, name) {
  const pieces = new Map(), bounds = [];
  function add(geo, at, mat, axis = 'y') {
    geo.userData.detailPrimitive = { type: geo.type, parameters: geo.parameters, at, axis };
    if (axis === 'x') geo.rotateZ(Math.PI / 2);
    if (axis === 'z') geo.rotateX(Math.PI / 2);
    geo.translate(...at); geo.computeBoundingBox();
    bounds.push([geo.boundingBox.min.toArray(), geo.boundingBox.max.toArray()]);
    if (!pieces.has(mat)) pieces.set(mat, []);
    pieces.get(mat).push(geo);
  }
  return {
    box(size, at, mat = dark) { add(new THREE.BoxGeometry(...size), at, mat); },
    disc(r, h, at, mat = fastener, axis = 'y', segments = 12) { add(new THREE.CylinderGeometry(r, r, h, segments), at, mat, axis); },
    done() {
      const g = new THREE.Group(); g.name = name;
      Object.assign(g.userData, { noBom: NO_BOM, detailBounds: bounds, detailIllustrative: true });
      for (const [mat, geos] of pieces) {
        const geo = mergeGeometries(geos, false);
        if (!geo) throw new Error('既有機台細節合併失敗：' + name);
        const m = new THREE.Mesh(geo, mat); m.name = name + '-finish';
        // 驗證時可展開成原始幾何，避免合併網格掩蓋細節之間的重合面。
        m.userData.detailPrimitives = geos.map(x => x.userData.detailPrimitive);
        m.castShadow = true; m.receiveShadow = true; g.add(m);
        geos.forEach(x => x.dispose());
      }
      parent.add(g); return g;
    },
  };
}

function pull(b, x, y, z) {
  for (const dy of [-46, 46]) b.box([18, 16, 12], [x, y + dy, z]);
  b.box([12, 100, 12], [x, y, z + 10]);
}

export function detailFrame(g) {
  const [x0, x1] = FRAME.x, [z0, z1] = FRAME.z, H = FRAME.h;
  // 只處理操作側原有型材；後方相機預留區內不增加或置換幾何。
  for (const o of g.children) {
    const p = o.geometry?.parameters;
    if (o.material !== finish.frame || o.geometry?.type !== 'BoxGeometry' || o.position.z < z1 - 31) continue;
    const axis = p.width === p.depth && p.height > p.width ? 'y' : p.height === p.depth && p.width > p.height ? 'x' : null;
    if (!axis || ![40, 60].includes(p.depth)) continue;
    Object.assign(o.userData, { profileSize: [p.width, p.height, p.depth] });
    o.geometry = profileGeometry(p.depth, axis, axis === 'y' ? p.height : p.width);
  }
  const front = batch(g, 'frame-front-hardware');
  // 正面三跨門框：窄槽、上下壓條、黑色墊條、鉸鏈與把手。
  for (const x of [x0 + 20, -400, 400, x1 - 20]) {
    front.box([7, H - TABLE - 76, 1.5], [x, (TABLE + H - 40) / 2, z1 + 1.5]);
    for (const y of [TABLE + 32, H - 80]) front.disc(4, 2, [x + 12, y, z1 + 1.5], fastener, 'z');
  }
  for (const [a, b] of [[x0 + 40, -420], [-380, 380], [420, x1 - 40]]) {
    for (const x of [a + 9, b - 9]) front.box([16, H - TABLE - 106, 9], [x, TABLE + (H - TABLE - 60) / 2, z1 - 12]);
    for (const y of [TABLE + 29, H - 89]) front.box([b - a - 36, 16, 9], [(a + b) / 2, y, z1 - 12]);
    pull(front, b - 40, 1290, z1 - 3);
    for (const y of [TABLE + 150, H - 210]) {
      front.box([30, 44, 8], [a + 8, y, z1 - 1]);
      front.disc(6, 48, [a + 6, y, z1 + 6], silver);
    }
  }
  // 下櫃維修門：沿原門板補分縫、鎖孔與底部通風格柵。
  for (const s of [-1, 1]) {
    const cx = s * 610;
    front.box([2, 510, 1.5], [cx, 450, z1 + 5]);
    pull(front, cx - s * 45, 665, z1 + 10);
    for (const x of [cx - 430, cx + 430]) for (const y of [270, 650]) front.box([22, 42, 9], [x, y, z1 + 8], silver);
    for (let j = 0; j < 6; j++) front.box([150, 5, 1.5], [cx + s * 250, 260 + j * 13, z1 + 5]);
  }
  front.done();
  // 側框與下橫樑槽口；避開後側兩個相機支架預留區。
  for (const x of [x0 + 20, x1 - 20]) {
    const b = batch(g, 'frame-side-slots-' + (x < 0 ? 'left' : 'right'));
    for (const z of [z0 + 20, z1 - 20]) b.box([1.5, H - TABLE - 80, 7], [x + Math.sign(x) * 21.5, (TABLE + H - 40) / 2, z]);
    b.box([1.5, 7, z1 - z0 - 90], [x + Math.sign(x) * 21.5, H - 40, (z0 + z1) / 2]);
    b.done();
  }
  // 電控櫃後門：在外表面分成三片，不在機內預留區增加實體。
  const rear = batch(g, 'cabinet-service-faces'), rz = FRAME.cabinetZ[0] - 1.5;
  for (const x of [-400, 400]) rear.box([3, H - 140, 1.5], [x, (H + 100) / 2, rz]);
  for (const x of [-800, 0, 800]) {
    pull(rear, x + 280, 1030, rz - 15);
    for (let j = 0; j < 9; j++) rear.box([220, 6, 1.5], [x, 350 + j * 14, rz]);
    for (const y of [370, 1480]) rear.box([24, 48, 8], [x - 330, y, rz - 4], silver);
  }
  rear.done();
  const feet = batch(g, 'frame-leveler-collars');
  for (const x of [x0 + 30, x1 - 30]) for (const z of [z0 + 30, z1 - 30]) {
    // 腳座外形不變，四角鎖付避開中央立柱，不把螺帽埋進型材。
    for (const dx of [-34, 34]) for (const dz of [-34, 34]) feet.disc(3.5, 2, [x + dx, 102.5, z + dz], fastener, 'y', 6);
  }
  feet.done();
}

export function detailInput(g, lanes, ys) {
  for (let k = 0; k < lanes.length; k++) {
    const { ax, car } = lanes[k], len = ax.params.length;
    const b = batch(ax.root, 'input-axis-trim-' + k);
    for (const s of [-1, 1]) {
      b.box([len - 30, 5, 1.5], [0, 29, s * 76.5]);
      for (const x of [-len / 2 + 35, len / 2 - 35]) b.disc(4, 2, [x, 45, s * 77], fastener, 'z');
    }
    // 端蓋只貼原有外形；不延長軸端或載具行程。
    b.box([2, 46, 126], [-len / 2 - 1.5, 30, 0], finish.steelDark);
    b.done();
    const c = batch(car, 'carrier-fasteners-' + k);
    for (const x of [-62, 62]) for (const z of [-62, 62]) c.disc(4, 2, [x, 109.5, z]);
    c.done();
  }
  const b = batch(g, 'gantry-column-details'), x = INPUT.gantryX, z = INPUT.gantryZ[1] + 15;
  for (const dx of [-27, 27]) b.box([7, INPUT.gantryY - TABLE - 40, 1.5], [x + dx, (TABLE + INPUT.gantryY) / 2, z + 56.5]);
  // 電纜槽沿前側立柱，保留後側手臂通道。
  b.box([26, INPUT.gantryY - TABLE - 65, 15], [x + 35, (TABLE + INPUT.gantryY) / 2, z + 65], finish.cabinet);
  b.done();
  ys.forEach(({ zc, zSlide }, k) => {
    const zBody = batch(zc, 'gantry-z-cover-' + k);
    zBody.box([38, 190, 2], [0, 125, 31.5], silver);
    zBody.box([42, 30, 2], [0, 241, 31.5]);
    for (const x of [-18, 18]) for (const y of [14, 213]) zBody.disc(3, 2, [x, y, 33.5], fastener, 'z');
    for (let j = 0; j < 4; j++) zBody.box([30, 2, 1], [0, 226 + j * 6, 33.5], fastener);
    zBody.done();
    const slide = batch(zSlide, 'ccd-mount-detail-' + k);
    for (const y of [-45, 120]) slide.disc(3, 2, [0, y, 22], fastener, 'z');
    slide.done();
  });
}

export function detailIndex(g, plate) {
  const b = batch(plate, 'index-machining-details');
  // 螺栓置於空白盤面，不改任何治具頂面、定位銷或工件接觸面。
  for (let j = 0; j < 12; j++) {
    const a = j * Math.PI / 6;
    b.disc(4.5, 2, [Math.cos(a) * 248, INDEX.top - 2, Math.sin(a) * 248]);
  }
  for (const slot of Object.values(INDEX_POS)) for (const kind of ['body', 'cover']) {
    const p = nestPos(slot, kind, 0);
    for (const dx of [-38, 38]) b.disc(4, 2, [p.x - INDEX.c[0] + dx, INDEX.top - 2, p.z - INDEX.c[1] + 58]);
  }
  b.done();
  const housing = batch(g, 'index-drive-face');
  housing.disc(38, 3, [INDEX.c[0], TABLE + 45, INDEX.c[1] + 182], silver, 'z', 24);
  housing.disc(18, 4, [INDEX.c[0], TABLE + 45, INDEX.c[1] + 186], dark, 'z');
  housing.done();
}

export function detailFlip(g, carriage, lift) {
  // 上樑位於預留區上方；移動缸的裝飾跟隨原有關節，不另寫 set()。
  const b = batch(g, 'flip-upper-rail-cover');
  const back = nestPos(INDEX_POS.B, 'body', 0).z - 190;
  for (const dx of [-140, -70, 140]) b.disc(4, 2, [FLIP.base[0] + dx, FLIP.beamY + 2.5, back]);
  b.done();
  const c = batch(carriage, 'flip-slide-face');
  for (const dx of [-42, 42]) c.disc(4, 2, [dx, FLIP.beamY - 44, back + 52], fastener, 'z');
  c.done();
  const r = batch(lift, 'flip-rotary-endcap');
  r.disc(35, 2, [0, 0, -222], silver, 'z', 24);
  for (const x of [-37, 37]) for (const y of [-37, 37]) r.disc(3, 2, [x, y, -222], fastener, 'z');
  r.done();
}

export function detailBelt(belt, lane) {
  const b = batch(belt.root, 'belt-side-hardware-' + lane.z), len = OUT.x[1] - OUT.x[0];
  // 兩皮帶間的空隙不足以加五金，只補機外段朝外的維修面。
  for (const s of [lane.z === OUT.pass.z ? -1 : 1]) {
    // 側樑外側的張緊槽與軸承蓋；不碰皮帶承載面與滾筒。
    const z = s * (lane.w / 2 + 22);
    b.box([len / 2 - 100, 5, 1.5], [len / 4 + 50, OUT.top - 65, z]);
    for (const x of [len / 2 - 32]) {
      b.box([44, 8, 1.5], [x, OUT.top - 35, z]);
      b.disc(6, 2, [x, OUT.top - 35, z + s * 2], fastener, 'z');
    }
  }
  b.done();
}

export function detailCover(g, id) {
  const M = COVER_MODULE[id], [x, y, z] = M.cam, px = x - M.dir[0] * 40;
  const b = batch(g, 'cover-module-trim-' + id);
  b.box([6, y - TABLE + 50, 1.5], [px, TABLE + (y - TABLE + 80) / 2, z + 31.5]);
  for (const dy of [-20, 20]) b.disc(3, 2, [px, y + dy, z + 44], fastener, 'z');
  b.done();
}

export function detailIndicators(g) {
  const b = batch(g, 'operator-post-details');
  b.box([6, 1180, 1.5], [FRAME.x[1] - 60, 615, FRAME.z[1] + 61.5]);
  // 操作柱頂部橫向安裝臂留在 HMI 背側。
  b.box([160, 22, 28], [FRAME.x[1] - 160, 1310, FRAME.z[1] + 40], silver);
  const x = FRAME.x[1] - 80, z = FRAME.z[0] + 40;
  for (const dx of [-18, 18]) for (const dz of [-18, 18]) b.disc(3, 2, [x + dx, FRAME.h + 5, z + dz]);
  b.done();
}
