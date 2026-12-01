// 本體擴充：站 3、站 4 新增的 7 台相機、光源、反射鏡探頭與支架（世界座標）。相機位姿＝拍攝段的工件姿態 × 工件座標下的拍攝設定。
// 新增的相機與條形光用元件庫編號（tagPart）；同軸光、分區環形光、反射鏡探頭是自製或待選型，列在成本表的自製項。
import * as THREE from 'three';
import { block } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { BODY_CAMERAS, SEGMENTS } from './body-optics.js';
import { derive, realCamera } from './optics-plan.js';
import { bodyPose, partPoint, partDir, TABLE, WELL_FLOOR, inHole } from './layout.js';
import { buildCameraUnit, markFx } from './optics-scene.js';

// 相機顏色（視錐、取像足跡、面板）
export const CAM_COLOR = { 'B3-1': 0xf2c230, 'B3-2': 0xf08c2e, 'B3-3': 0xd6336c, 'B3-4': 0xe8590c, 'B4-1': 0x3d8bfd, 'B4-2': 0x7a5cff, 'B4-3': 0x22b8cf };
export const segPose = s => bodyPose(s.side, s.at, s.yaw);

// 立柱：從 p 往下到台面（在相機井挖口內則到井底板）
function postDown(g, p, name, w = 16) {
  const floorY = inHole(p.x, p.z, 10) ? WELL_FLOOR : TABLE;
  if (p.y - floorY < 20) return;
  const m = block(g, [w, p.y - floorY, w], [p.x, (p.y + floorY) / 2, p.z], MAT.frame); m.name = name; return m;
}

export function buildBodyOptics(scene) {
  const g = new THREE.Group(); g.name = 'body-optics'; scene.add(g);
  const mounts = new THREE.Group(); mounts.name = 'body-camera-mounts'; scene.add(mounts);
  const viz = new THREE.Group(); viz.name = 'body-optics-viz'; scene.add(viz);
  const units = {};
  for (const cam of BODY_CAMERAS) {
    const s = SEGMENTS.find(x => x.id === cam.seg), T = segPose(s);
    const W = p => partPoint(T, p), D = v => partDir(T, v).normalize();
    const rc = realCamera(cam, derive(cam)), cp = W(rc.pos);
    const below = cp.y < TABLE + 40;
    // 反射鏡探頭支柱：沿工件軸落到相機鏡頭前 60 mm，再水平外移 150 mm 落到井底板（避開正下方的相機與調整座）
    const probe = cam.mirror ? (() => {
      const stem = W([-27, 0, -18]), axis = W([0, 0, -18]);
      return { yBot: cp.y + 60, stemTop: [-27, 0, -18], out: { dir: [stem.x - axis.x, stem.z - axis.z], len: 80, yFloor: WELL_FLOOR } };
    })() : {};
    const u = buildCameraUnit({ scene, g, mounts, viz, cam, color: CAM_COLOR[cam.id], name: cam.id, W, D,
      mount: { yEnd: below || inHole(cp.x, cp.z, 30) ? WELL_FLOOR : TABLE, gap: 40 }, probe });
    u.seg = s.id; units[cam.id] = u;
  }
  // 光源支架：條形光、同軸光箱、分區環形光沒有自己的支架，補一支立柱到台面或井底板
  g.updateMatrixWorld(true);
  for (const o of [...g.children]) {
    if (!/^(bar-|coaxial-|ps-ring-)/.test(o.name)) continue;
    const p = o.getWorldPosition(new THREE.Vector3());
    if (o.name.startsWith('ps-ring-')) {
      // 分區環形光（半徑 115）：吊架在 ±X，立柱接在外側
      const r = 115 + 22, a = new THREE.Vector3(p.x + r, p.y, p.z);
      block(g, [r - 105, 14, 14], [p.x + (r + 105) / 2, p.y, p.z], MAT.frame);
      postDown(g, a, `${o.name}-post`);
    } else if (o.name.startsWith('coaxial-')) {
      // 同軸光箱掛在相機調整座立柱旁：往外 80 mm 的支架＋立柱
      const side = new THREE.Vector3(p.x + 90, p.y, p.z);
      block(g, [30, 14, 14], [p.x + 72, p.y, p.z], MAT.frame);
      postDown(g, side, `${o.name}-post`);
    } else {
      // 條形光：往相機的反方向外移 40 mm（避開相機調整座）再往下
      const id = o.name.match(/^bar-(B\d-\d)/)?.[1], c = units[id]?.pos ?? p;
      const d = new THREE.Vector3(p.x - c.x, 0, p.z - c.z); if (d.length() < 1) d.set(1, 0, 0); d.setLength(40);
      const q = p.clone().add(d).add(new THREE.Vector3(0, -20, 0));
      block(g, [Math.abs(d.x) + 12, 10, Math.abs(d.z) + 12], [p.x + d.x / 2, q.y, p.z + d.z / 2], MAT.frame);
      postDown(g, q, `${o.name}-post`, 12);
    }
  }
  markFx(viz);
  return { group: g, mounts, viz, units };
}
