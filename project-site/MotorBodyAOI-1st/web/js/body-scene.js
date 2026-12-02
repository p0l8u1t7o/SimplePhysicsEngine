// 本體擴充：站 3、站 4 新增的 4 台相機、光源與台面支撐架（世界座標）。
// 相機固定在台面上的支撐架、鏡頭朝上；每個拍攝姿態的工件位姿＝「該姿態在工件座標的相機」對齊到「世界的實體相機」（shotPose）。
// 新增的相機與光源用元件編號（tagPart）；新相機型號還沒進元件庫時標示待選型（成本表的新元件）。
import * as THREE from 'three';
import { MAT } from '@core/geom/materials.js';
import { BODY_CAMERAS, SEGMENTS, RIGS, camBasis } from './body-optics.js';
import { derive } from './optics-plan.js';
import { partPoint, partDir } from './layout.js';
import { FIXTURES } from './fixtures-data.js';
import { buildCameraUnit, markFx } from './optics-scene.js';

// 相機顏色（視錐、取像足跡、面板）
export const CAM_COLOR = { 'B3-1': 0xf2c230, 'B3-2': 0xe8590c, 'B4-1': 0x3d8bfd, 'B4-2': 0x22b8cf };

// 拍攝姿態 s 時工件的世界矩陣（第 0 張）：工件座標的相機（derive）對齊到世界的實體相機（主點在 RIGS.at、對焦高 focusY、鏡頭朝上、繞鏡頭軸轉 psi）
export function shotPose(s, psi = s.psi ?? 0) {
  const c = BODY_CAMERAS.find(x => x.id === s.id), dv = derive(c), R = RIGS[s.rig];
  const V = a => new THREE.Vector3(...a);
  const Fw = new THREE.Matrix4().makeBasis(V(dv.right), V(dv.up), V(dv.fwd).negate()).setPosition(V(dv.pos));
  // R.rot：整組相機支架（相機＋固定在支架上的光源）繞鏡頭軸的安裝轉角（°）。只改手臂接近的方向，工件座標下的光學配置不變
  const B = camBasis(psi + (R.rot ?? 0)), q = rigLean(R);
  const right = V(B.right).applyQuaternion(q), up = V(B.up).applyQuaternion(q), back = V(B.back).applyQuaternion(q);
  // 對焦點固定在 (at[0], focusY, at[1])；相機主點沿光軸往後 wd（傾斜時也一樣）
  const cam = new THREE.Vector3(R.at[0], R.focusY, R.at[1]).addScaledVector(back, dv.wd);
  const FW = new THREE.Matrix4().makeBasis(right, up, back).setPosition(cam);
  return FW.multiply(Fw.invert());
}
// R.lean：整組支架往某個水平方向傾斜（{ deg, to: [x, z] }，光軸從鉛直往 to 那一點的方向倒 deg°）。
//   2026-12-02 合理性審查：站 4 從開口側夾、法蘭面朝下給 B4-1 看，工具朝正下方時手腕比肩高約 370 mm、前臂一定上翹，
//   J5 在任何位置都只離限位 4°；光軸往手臂方向倒 lean°，工具軸跟著倒，J5 少 lean°。工件座標下的光學配置不變
export function rigLean(R) {
  const q = new THREE.Quaternion();
  if (!R.lean?.deg) return q;
  const d = new THREE.Vector3(R.lean.to[0] - R.at[0], 0, R.lean.to[1] - R.at[1]).normalize();
  return q.setFromAxisAngle(new THREE.Vector3(0, 1, 0).cross(d).normalize(), R.lean.deg * Math.PI / 180);
}
export const segPose = shotPose;

// 支架零件（CAD 產生的方塊）：鋁擠型灰、XYZ 調整件深色、加工板鋁色
const fixMat = n => /post/.test(n) ? MAT.frame : /slide|push|slider|cap/.test(n) ? MAT.steelDark : MAT.alu;
function buildFixtures(parent) {
  for (const f of FIXTURES) {
    const V = a => new THREE.Vector3(...a), m = new THREE.Mesh(new THREE.BoxGeometry(2 * f.h[0], 2 * f.h[1], 2 * f.h[2]), fixMat(f.name));
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(f.ax[0]), V(f.ax[1]), V(f.ax[2])));
    m.position.copy(V(f.c)); m.name = f.name; parent.add(m);
  }
}

export function buildBodyOptics(scene) {
  const g = new THREE.Group(); g.name = 'body-optics'; scene.add(g);
  const mounts = new THREE.Group(); mounts.name = 'body-camera-mounts'; scene.add(mounts);
  const viz = new THREE.Group(); viz.name = 'body-optics-viz'; scene.add(viz);
  const units = {};
  // 每台實體相機用它的第一個姿態建相機、光源與視錐（同一台相機各姿態的相機位置、光源都相同）
  for (const [rig] of Object.entries(RIGS)) {
    const s = SEGMENTS.find(x => x.rig === rig), cam = BODY_CAMERAS.find(c => c.id === s.id), T = shotPose(s);
    const W = p => partPoint(T, p), D = v => partDir(T, v).normalize();
    const u = buildCameraUnit({ scene, g, mounts, viz, cam: { ...cam, id: rig }, color: CAM_COLOR[rig], name: rig, W, D, mount: { style: 'none' } });
    u.rig = rig; u.segs = SEGMENTS.filter(x => x.rig === rig).map(x => x.id); units[rig] = u;
  }
  // 相機與光源的固定機構：照 CAD（docs/design/src/mb1-cad.py）輸出的零件方塊畫，和 STEP 同一份幾何（2026-12-02：XYZ 可調平台取代市售調整座）
  buildFixtures(mounts);
  markFx(viz);
  return { group: g, mounts, viz, units };
}
