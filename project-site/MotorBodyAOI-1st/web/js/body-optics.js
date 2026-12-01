// 本體擴充的取像設定（2026-12-01 拍板：沿用 MotorBodyAOI 手臂持件方案的取像鏈，拆到舊機兩支手臂旁的檢測站）。
//   站 3（Robot-1）：手臂從法蘭側夾、開口朝下，拍開口側（杯內壁、杯底、Ø28 孔壁、凸緣外側＋開口端面）；
//   翻轉站翻 180° 後，站 4（Robot-2）：手臂從開口側夾、法蘭朝下，拍法蘭側（凸轂端面＋法蘭面、止口、Ø22 軸孔）。
// 每一筆拍攝設定在「工件座標」的位置、視線、焦距、視野和 MotorBodyAOI 的 ARM_CAMERAS 相同（覆蓋、反光、刀紋計算共用 coverage.js），
// 只是改成兩站各自一組實體相機：同一種規格在兩站各裝一台（R4、R5 兩站都有），所以實體相機是 7 台。
// station 決定遮擋計算用哪一種夾爪：'ST2'＝從法蘭側夾（爪柱往 −Z）；'ST1'＝從開口側夾（爪柱往 +Z）。
import { CAMERAS, dirAzTilt } from './optics-plan.js';

const base = id => CAMERAS.find(c => c.id === id);

// 規格（型號示意，元件編號見 project.js 的 PART）：鏡頭與光源全部固定；光源每張可以各自設亮度（序列式頻閃控制器）
export const SPEC = {
  R1: { sensor: '5MP', f: 16, fovH: 110, lens: '16 mm 定焦', fps: 75 },
  R2: { sensor: '5MP', f: 25, fovH: 98, lens: '25 mm 定焦＋同軸光', fps: 75 },
  R3: { sensor: '1.6MP', f: 25, fovH: 52, lens: '25 mm 定焦＋45° 反射鏡探頭', fps: 120 },
  R4: { sensor: '5MP', f: 35, fovH: 40, lens: '35 mm 定焦＋鏡頭環形光', fps: 75 },
  R5: { sensor: '1.6MP', f: 50, fovH: 18, lens: '50 mm 定焦＋鏡頭環形光', fps: 120 },
};

// 拍攝段：手臂把工件送到 at（夾持帶中心，世界 mm）、工件軸鉛直，第 6 軸等速旋轉飛拍 12 停（每 30° 一組）
//   side：O＝開口朝下（站 3）、F＝法蘭朝下（站 4）；yaw：第 0 張時工件 +X 的水平方向（0＝世界 +Z）
//   speed：J6 等速（°/s）；perPos：每個位置連拍張數（光度立體 3 方向）；statics：轉之前的靜態張數；insert：沿工件軸罩住探頭的行程（mm）
export const SEGMENTS = [
  { id: 'S3a', st: 3, side: 'O', name: '站 3 ①反射鏡探頭（杯內壁 8、9）', at: [-860, 1150, -300], yaw: 90, speed: 450, insert: 90 },
  { id: 'S3b', st: 3, side: 'O', name: '站 3 ②同軸杯底＋Ø28 孔壁（7、10、12、11）', at: [-680, 1150, -340], yaw: 90, speed: 450, statics: 2 },
  { id: 'S3c', st: 3, side: 'O', name: '站 3 ③凸緣外側＋開口端面（5、6）', at: [-450, 1150, -380], yaw: -90, speed: 300, perPos: 3 },
  { id: 'S4a', st: 4, side: 'F', name: '站 4 ①法蘭面＋凸轂端面＋止口（1、4、3）', at: [400, 1150, -420], yaw: -90, speed: 300, statics: 5 },
  { id: 'S4b', st: 4, side: 'F', name: '站 4 ② Ø22 軸孔（2）', at: [640, 1150, -340], yaw: 0, speed: 450 },
];

const cfg = (from, id, rig, seg, station, name, extra = {}) => {
  const R = SPEC[rig];
  return { ...base(from), id, rig, seg, station, from, name, sensor: R.sensor, f: R.f, fovH: R.fovH, lens: R.lens, ...extra };
};

// 新增的 7 台相機（每台一筆拍攝設定）
export const BODY_CAMERAS = [
  cfg('C1-4', 'B3-1', 'R3', 'S3a', 'ST2', '反射鏡探頭（杯內壁）'),
  cfg('C2-1', 'B3-2', 'R2', 'S3b', 'ST2', '同軸仰視（杯底）'),
  cfg('C2-4', 'B3-3', 'R5', 'S3b', 'ST2', '斜視 Ø28 孔壁'),
  cfg('C2-2', 'B3-4', 'R4', 'S3c', 'ST2', '斜視凸緣外側＋開口端面'),
  cfg('C1-1', 'B4-1', 'R1', 'S4a', 'ST1', '仰視法蘭側全幅'),
  cfg('C1-3', 'B4-2', 'R4', 'S4a', 'ST1', '側視止口'),
  cfg('C1-2', 'B4-3', 'R5', 'S4b', 'ST1', '斜視 Ø22 軸孔', { toCam: dirAzTilt(90, 140) }),
];

// 光源配方（每個拍攝位置的通道、亮度；示意值，打樣時以標準樣品校正後鎖進配方）
//   bright：% 額定（頻閃過驅動可到 500%）；pulse：發光脈寬（µs）；per：同一位置連拍張數
export const RECIPE = [
  { seg: 'S3a', cam: 'B3-1', faces: [8, 9], ch: '探頭條形光（暗場）', bright: 320, pulse: 50, per: 1 },
  { seg: 'S3b', cam: 'B3-2', faces: [10, 12], ch: '同軸光（亮場）', bright: 40, pulse: 40, per: 1, statics: true },
  { seg: 'S3b', cam: 'B3-2', faces: [7], ch: '同軸光（暗場、提亮）', bright: 260, pulse: 40, per: 1, statics: true },
  { seg: 'S3b', cam: 'B3-3', faces: [11], ch: '鏡頭環形光', bright: 180, pulse: 40, per: 1 },
  { seg: 'S3c', cam: 'B3-4', faces: [5, 6], ch: '左條形光', bright: 300, pulse: 30, per: 1 },
  { seg: 'S3c', cam: 'B3-4', faces: [5, 6], ch: '右條形光', bright: 300, pulse: 30, per: 1 },
  { seg: 'S3c', cam: 'B3-4', faces: [5, 6], ch: '鏡頭環形光', bright: 150, pulse: 30, per: 1 },
  { seg: 'S4a', cam: 'B4-1', faces: [1, 4], ch: '分區環形光 4 區＋亮場（橫越刀紋）', bright: 220, pulse: 60, per: 5, statics: true },
  { seg: 'S4a', cam: 'B4-1', faces: [1, 4], ch: '扇區切向條形光（沿刀紋）', bright: 350, pulse: 60, per: 1 },
  { seg: 'S4a', cam: 'B4-2', faces: [3], ch: '頂條形光', bright: 280, pulse: 30, per: 1 },
  { seg: 'S4b', cam: 'B4-3', faces: [2], ch: '鏡頭環形光', bright: 120, pulse: 40, per: 1 },
];

// 飛拍時序：加速 30° → 等速 330°（12 停）→ 減速 30°；靜態張在旋轉前
export const RAMP_DEG = 30;
export function segmentTiming(s) {
  const fps = Math.min(...BODY_CAMERAS.filter(c => c.seg === s.id).map(c => SPEC[c.rig].fps));
  const statics = s.statics || 0, perPos = s.perPos || 1;
  const tStatic = statics * (1 / fps + .01), accel = 2 * RAMP_DEG / s.speed, run = 330 / s.speed;
  return { fps, statics, perPos, tStatic, accel, run, total: tStatic + accel * 2 + run + (perPos - 1) / fps };
}

// 本次擴充新增的相機與光源清單（網頁面板、成本表與回報共用；舊機既有的 CCD1、CCD2、讀碼器、端蓋檢測模組不在內）
export const NEW_LIGHTS = [
  { name: '同軸光（出光口 Ø50）', qty: 1, use: 'B3-2：杯底亮場＋提亮暗場', part: 'P-00251' },
  { name: '45° 反射鏡探頭＋探頭條形光', qty: 1, use: 'B3-1：杯內壁（自製，碰撞脫開座）', part: null },
  { name: '直射環形光（鏡頭前，外徑 60～80）', qty: 3, use: 'B3-3、B3-4、B4-3', part: 'P-00269' },
  { name: '條形光（長 70～80、擴散）', qty: 5, use: 'B3-4 左右 2、B4-1 扇區切向 2、B4-2 頂 1', part: 'P-00270' },
  { name: '分區環形光（4 區低角度暗場，外徑約 260）', qty: 1, use: 'B4-1：法蘭面＋凸轂端面（橫越刀紋）', part: 'P-00273' },
  { name: '4 通道頻閃控制器', qty: 4, use: '14 個光源通道（探頭 1、同軸 1、環形 3、條形 5、分區 4）', part: 'P-00039' },
];
export const NEW_CAMERAS = BODY_CAMERAS.map(c => ({ id: c.id, sensor: c.sensor, lens: c.lens, seg: c.seg, name: c.name, part: c.sensor === '5MP' ? 'P-00262' : 'P-00263' }));
