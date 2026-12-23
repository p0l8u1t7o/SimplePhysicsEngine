// L10 伺服器（2U 高 88.9／1U 高 44.45，寬 485 × 長 900，示意外形；高度取 SERVER.H，layout.setFormat 切換）：
// 機殼、前面板（硬碟槽、指示燈）、側面掛耳支架、內軌、藍色拉扣、左右把手長桿。
// 群組原點＝前面板中心，長度往 +X；前面板朝 −X。把手打開時長桿繞垂直樞軸轉 90°，往前（−X）突出約 120 mm（待量測）。
// 細節照照片判讀（docx 照片說明、滑軌影片），實際尺寸待樣品量測。
import { markLatch, railPattern } from './finish.js';
import * as THREE from 'three';
import { block, cylinder, decal } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { SERVER } from './layout.js';

const D2R = Math.PI / 180;
const M = {
  chassis: new THREE.MeshStandardMaterial({ color: 0x5b636c, metalness: .55, roughness: .45 }),
  bezel: new THREE.MeshStandardMaterial({ color: 0x1d2228, metalness: .2, roughness: .6 }),
  bay: new THREE.MeshStandardMaterial({ color: 0x30363d, metalness: .3, roughness: .55 }),
  lug: new THREE.MeshStandardMaterial({ color: 0x15181c, metalness: .3, roughness: .5 }),
  rail: new THREE.MeshStandardMaterial({ color: 0xb9c0c6, metalness: .8, roughness: .3 }),
  latch: new THREE.MeshStandardMaterial({ color: 0x1f6fd1, metalness: .1, roughness: .5 }),
  handle: new THREE.MeshStandardMaterial({ color: 0x2a2f35, metalness: .4, roughness: .45 }),
  led: new THREE.MeshStandardMaterial({ color: 0x3fd07a, emissive: 0x2fbf6a, emissiveIntensity: .8 }),
  ledNg: new THREE.MeshStandardMaterial({ color: 0xe0503c, emissive: 0xd0402c, emissiveIntensity: .9 }),
};
export const SERVER_MAT = M;

/** 建立一台伺服器。回傳 { root, set({ handle（0 關～90 開，度）, latch（0～1 拉住）, ng }) } */
export function createServer({ name = 'server', label = 'SN', parent = null } = {}) {
  const S = SERVER, h = S.H / 2, root = new THREE.Group(); root.name = name;
  // 機殼與前面板
  block(root, [S.L - 4, S.H, S.body * 2], [(S.L + 4) / 2, 0, 0], M.chassis).name = 'server chassis';
  block(root, [4, S.H, S.body * 2], [2, 0, 0], M.bezel).name = 'server bezel';
  // 硬碟槽（2U 2 排、1U 1 排 × 6）、指示燈：凸出前面板 1.5 mm；都在推墊（Z ±155～185）以內或以外，不和推墊重疊
  const rows = S.H > 60 ? 2 : 1;
  for (let r = 0; r < rows; r++) for (let c = 0; c < 6; c++)
    block(root, [1.5, 36, 40], [-0.75, rows > 1 ? -20 + r * 40 : 0, -125 + c * 50], M.bay).name = 'server drive bay';
  block(root, [1.5, 6, 6], [-0.75, h - 7, 200], M.led).name = 'server led';
  const ngLed = block(root, [1.5, 6, 6], [-0.75, h - 7, 212], M.ledNg); ngLed.name = 'server led ng'; ngLed.visible = false;
  // 側面：掛耳支架（黑色，側夾墊只壓這一段）、內軌、藍色拉扣
  for (const s of [-1, 1]) {
    block(root, [S.lug[1] - S.lug[0], S.H - 6, S.W / 2 - S.body], [(S.lug[0] + S.lug[1]) / 2, 0, s * (S.body + S.W / 2) / 2], M.lug).name = 'server lug';
    const part = block(root, [S.innerRail[1] - S.innerRail[0], 36, S.W / 2 - S.body], [(S.innerRail[0] + S.innerRail[1]) / 2, 0, s * (S.body + S.W / 2) / 2], M.rail); part.name = 'server inner rail';
    railPattern(part, S.latchX - S.innerRail[0]);
  }
  const latches = [-1, 1].map(s => {
    const g = new THREE.Group(); g.name = 'server latch'; g.userData.cableHost = false; root.add(g);
    const part = block(g, [S.latchW, 14, 6.5], [S.latchX, 0, s * (S.body + 4.25)], M.latch); part.name = 'server latch tab';   // z 238～244.5：比內軌外緣多 2 mm
    markLatch(part, s);
    return g;
  });
  // 把手長桿：樞軸在前面板前 7 mm、Z ±235；關閉時沿前面板往中心躺平（Z 115～235），打開時繞垂直軸轉 90° 往前突出
  const handles = [-1, 1].map(s => {
    const g = new THREE.Group(); g.name = 'server handle'; g.userData.cableHost = false;
    g.position.set(S.handle.pivotX, S.handle.y, s * S.handle.pivotZ); root.add(g);
    cylinder(g, 7, 18, [0, 0, 0], M.handle, 'y', 14).name = 'server handle pivot';
    const lh = S.H > 60 ? 16 : 14;                                                                         // 1U 長桿高 14（在推墊吊架下方留 2 mm）
    block(g, [12, lh, S.handle.len - 8], [0, 0, -s * (S.handle.len / 2 + 4)], M.handle).name = 'server handle lever';
    block(g, [8, lh, 9], [-10, 0, -s * (S.handle.len - 4)], M.handle).name = 'server handle tip';          // 端部勾片（撥爪勾這裡）
    return { g, s };
  });
  decal(root, 120, 34, [70, h + 1.2, 120], [-Math.PI / 2, 0, -Math.PI / 2], [label], { bg: '#f2f2ee', color: '#1a1a1a', center: true, bold: true, barcode: false });
  if (rows > 1) decal(root, 60, 22, [-2.2, -30, -40], [0, -Math.PI / 2, 0], [S.format], { color: '#c9d0d6', center: true, bold: true });
  if (parent) parent.add(root);

  function set({ handle = 0, latch = 0, ng = false } = {}) {
    for (const { g, s } of handles) g.rotation.y = s * handle * D2R;
    latches.forEach(g => { g.position.x = -14 * latch; });          // 撥爪往前拉 15 mm（拉扣行程約 14 mm，待量測）
    ngLed.visible = !!ng;
  }
  set({});
  return { root, set, handles, latches };
}
