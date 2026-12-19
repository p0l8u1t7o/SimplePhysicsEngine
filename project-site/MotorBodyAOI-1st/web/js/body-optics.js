// 本體擴充的取像設定（2026-12-01 第二版，依使用者意見改）：
//   1. 不挖台面：相機全部裝在台面上的支撐架，鏡頭朝上；拍攝高度從 1150 提高到夾持帶中心約 1250，讓出相機與光源的高度。
//   2. 相機從 7 台減到 4 台：每站一台高解析大視野相機專拍軸向（站 3 同軸杯底、站 4 法蘭面），另一台 12 MP 由手臂換姿態拍其餘各面。
//   3. 不用 45° 反射鏡探頭：杯內壁改成手臂把工件傾 50°，相機從杯口斜看對側內壁，J6 轉一圈拍滿。
//   6. 各姿態、各面的照度不同（對焦面深度、入射角不同）：光源控制器（OPT DPA2024E-8 可程式觸發）每張切換亮度（見 brightnessPlan）。
// 每一個拍攝姿態（shot）用「工件座標」描述相機的位置與視線（同 MotorBodyAOI-2nd 的寫法，覆蓋計算共用 coverage.js）；
// 實體相機固定在世界座標（RIGS），手臂把工件轉到「該姿態的相機剛好在 RIGS 位置」，所以同一台相機的各姿態視野、焦距、光源都相同。
// station 決定遮擋計算用哪一種夾爪：'ST2'＝從法蘭側夾（站 3）；'ST1'＝從開口側夾（站 4）。
import { dirAzTilt, derive } from './optics-plan.js';

// 選型（2026-12-10 採購定案，取代 2026-12-02 的 IDS＋Kowa）：場景、CAD（docs/design/src/mb1-cad.py 經 TEMP/mb1-fx2.mjs）與文件共用這份尺寸
//   相機 JAI GO-X GOX-12401M-USB（Sony IMX304 1.1″ 4096×3000、3.45 µm、全域快門、黑白；滿解析度 23 fps @8 bit；內建 Sequencer）
//     外形 29 × 29 × 41.5＋前方 C-mount 凸台 10（JAI 外形圖與 STEP；後方接頭凸出約 6.3）；
//     底面 3 × M3 深 3：距 C-mount 前緣 12.5 mm 左右 ±10 各一、36.2 mm 中線一（外形圖判讀，STEP 只畫出後面那顆；到貨後以實品確認）；
//     後面板 USB3 Micro-B（螺絲鎖附，相機由 USB 供電）＋Hirose HR10A 6 pin（DC＋光耦觸發入＋光耦閃光出）
//   鏡頭 ICL-OG 系列（新亞洲，1.2″ 25 MP 級、F2.8～16、MOD 0.15 m）：25 mm Ø35 × 44.9～49.5（濾鏡牙 M30.5 × 0.5）、16 mm Ø35 × 54～57.7（無濾鏡牙）；
//     長度取近對焦端（工作距離約 145 mm，在 MOD 附近）
export const CAMERA_HW = { '12MP': { model: 'JAI GOX-12401M-USB', w: 29, h: 29, l: 41.5, mount: 10, mountR: 14, conn: 6.3,
  holes: { thread: 'M3', depth: 3, pts: [[12.5, -10], [12.5, 10], [36.2, 0]] }, usb: [0, 21.5], io: [0, 10] } };   // pts：[距 C-mount 前緣, 橫向]；usb／io：後面板接頭中心（橫向偏移、離底面高度）
//   pp：前主點在鏡頭前緣後方的距離（由規格表的工作距離－倍率反推：25 mm 約 25、16 mm 約 16）。derive() 的 pos 是前主點，
//     場景與 CAD 的鏡頭前緣放在 pos 往工件 pp 處（2026-12-10 修正：之前把鏡頭前緣放在主點，實際鏡頭離工件近 16～25 mm）
//   part：元件編號（機構概念設計包 tools/mech 的零件名稱用）
export const LENS_HW = { 25: { model: 'ICL-OG2519-2U', part: 'P-00336', r: 17.5, l: 49.5, pp: 25, filter: 'M30.5×0.5' }, 16: { model: 'ICL-OG1619-2U', part: 'P-00337', r: 17.5, l: 57.7, pp: 16, filter: null } };
// 光源（2026-12-10 採購定案：OPT，皕像科技報價 Q26121009）。條形光外形高度原廠未載明，先沿用 26 mm（待外形圖）
//   同軸 CO60：本體 60.5 × 63.6（光軸向）× 58＋側面 LED 段 43.5（全長 104）、發光面 52 × 51、相機口 36 × 32、6 × M5
//   環形 RI9015：外徑 90、內孔 46、高 20、LED 內傾 15°；LED 圈平均半徑約 34（光學模擬用）
//   條形 LI6132／LI8332：外長 61／83、寬 32、發光面 47／69 × 26
//   控制器 DPA2024E-8：8 通道定電流（每通道 10 mA～2 A、24 V）、4 路觸發輸入、可程式觸發 32 步（每步設各通道亮度與脈寬）、高亮度觸發脈寬 0.01～5 ms
export const LIGHT_HW = {
  coax: { model: 'OPT-CO60-W', box: [60.5, 63.6, 58], led: 43.5, emit: [52, 51], port: 18, watt: 7.5 },
  ring: { model: 'OPT-RI9015-W', od: 90, id: 46, h: 20, deg: 15, rLed: 34, watt: 6.1 },
  LI6132: { model: 'OPT-LI6132-W', l: 61, w: 32, h: 26, emit: 47, emitW: 26, watt: 4 },
  LI8332: { model: 'OPT-LI8332-W', l: 83, w: 32, h: 26, emit: 69, emitW: 26, watt: 5.9 },
  ctl: { model: 'OPT-DPA2024E-8', ch: 8, trig: 4, steps: 32, qty: 2 },
};

// 實體相機（4 台，型號示意）：at＝主點的水平位置 [x, z]（世界 mm）、focusY＝對焦點高度；鏡頭一律朝上（世界 +Y）
//   rot：整組支架（相機＋固定在支架上的光源）繞鏡頭軸的安裝轉角（°），只改手臂接近的方向，工件座標下的光學配置不變
//   2026-12-02 合理性審查：原位置離手臂基座太近（B3-1 水平 311 mm），P3-1 的 J5 只離限位 4°、P4-2 只離 2.6°，且要靠 3 mm 間隙才排得下；
//     改成搜尋支架位置／轉角／對焦高（J5 離限位 ≥ 8°、間隙 ≥ 10 mm、J6 在 ±240°），站 3 移到基座左後方 330～400 mm；
//     站 4 的 B4-1 放在 Robot-2 正後方 275 mm 並往 Robot-2 傾 20°（lean，見 body-scene.js 的 rigLean），B4-2 移到右後方（換爪區左側）；
//     B4-1 不能放在 Robot-2 右側：端蓋模式 Robot-2 送既有 M2 模組（x 990）時前臂會掃過，且右後方 x 620 以後是換爪區
//   2026-12-02 降費（使用者選定）：4 台都用 12.3 MP USB3 相機（原軸向 2 台 24.5 MP）；USB3 實際約 360～380 MB/s，12.3 MP 8-bit 設計值取 23 fps
//   postDir：主立柱在相機哪一側（世界方向，垂直光軸）；CAD（docs/design/src/mb1-cad.py）依周邊固定設備的靜態間隙挑選後寫回
//   fps：滿解析度幀率（USB3 設計值）；light：固定在相機支架上的光源（工件換姿態時不動）
export const RIGS = {
  'B3-1': { st: 3, sensor: '12MP', postDir: [0, 0, 1], f: 25, fovH: 100, lens: '25 mm 定焦（1.1″）＋同軸光', fps: 23, at: [-670, -479], focusY: 1285,   // 2026-12-02 抬高（鏡頭與線材空間），2026-12-10 換 ICL 25 mm 後維持 鏡頭長 69.4，相機背面要留 45 mm 給直角鎖附式 USB-C／I/O 線，對焦高 1240 → 1285
    name: '站 3 軸向（杯底）', light: { type: '同軸光（出光口 Ø50）', kind: 'coaxial', aperture: 25, note: '面 10、12 均勻亮場；面 7 在視野外緣、落在暗場' } },
  'B3-2': { st: 3, sensor: '12MP', postDir: [1, 0, 0], f: 25, fovH: 60, lens: '25 mm 定焦（1.1″）＋鏡頭環形光＋左右條形光', fps: 23, at: [-423, -475], focusY: 1230, rot: 0,
    name: '站 3 斜視（杯內壁、Ø28 孔壁、凸緣外側）',
    light: { type: '鏡頭環形光＋左右條形光（光度立體 3 方向）', kind: 'rig', ring: 34, bars: [{ f: 85, r: -113, u: 0, axis: 'up', length: 69, hw: 'LI8332' }, { f: 85, r: 113, u: 0, axis: 'up', length: 69, hw: 'LI8332' }],
      note: '光源都固定在相機支架上；杯內壁高反光，環形光照在內凹壁上可能形成亮帶，打樣時用條形光暗場比對' } },
  'B4-1': { st: 4, sensor: '12MP', postDir: [1, 0, 0], f: 16, fovH: 95, lens: '16 mm 定焦（1.1″）', fps: 23, at: [450, -425], focusY: 1265, rot: 0, lean: { deg: 20, to: [450, -150] },
    // 2026-12-02 抬高（當時 Kowa 16 mm 長 65.7；2026-12-10 換 ICL 16 mm 長 57.7 後維持），相機背面留 45 mm 線材＋傾斜安裝板的支撐柱，對焦高 1215 → 1265
    name: '站 4 軸向（法蘭面＋凸轂端面）',
    // 2026-12-02 不用分區環形光（使用者）：第二道影像（橫越刀紋）改成扇區外側一支徑向條形光（標準條形光，沿切向擺、光沿半徑往內打），
    //   半徑 100（原分區環形光 115，收進來讓開後方機架）、法蘭面下方 100 mm；工件旋轉 12 停、每停只用 ±20° 扇區，一支就等於原本 4 區裡實際用到的那一區；2026-12-10 改 OPT LI6132（外長 61、發光 47），三支同規格
    light: { type: '扇區切向條形光 ×2（沿刀紋，主影像）＋徑向條形光 ×1（橫越刀紋，第二道影像）', kind: 'sectorBars', bars: [[[14.5, 62, -165], [61.5, 62, -165]], [[14.5, -62, -165], [61.5, -62, -165]]], hw: 'LI6132',
      aux: { kind: 'radialBar', a: [100, -23.5, -165], b: [100, 23.5, -165], length: 47, hw: 'LI6132' }, note: '3 支條形光都在法蘭面下方 100 mm（相機與工件之間）' } },
  'B4-2': { st: 4, sensor: '12MP', postDir: [-0.866, 0, -0.5], f: 25, fovH: 60, lens: '25 mm 定焦（1.1″）＋鏡頭環形光＋上方條形光', fps: 23, at: [665, -450], focusY: 1190, rot: 0,
    name: '站 4 斜視（止口、Ø22 軸孔）',
    light: { type: '鏡頭環形光＋條形光（相機後側 90 mm）', kind: 'rig', ring: 34, bars: [{ f: 85, r: 0, u: -90, axis: 'right', length: 69, hw: 'LI8332' }], note: '止口用條形光（避開刀紋散射），軸孔用鏡頭環形光' } },
};

// 拍攝姿態（依序拍）：faces 負責的面；target 對焦點、toCam 從對焦點指向相機（工件座標）；frames 每圈張數（0＝不轉、只拍靜態）；
//   statics 轉之前的靜態張數；perPos 每停連拍張數（光度立體 3 方向）；speed J6 等速（°/s）
//   side：工件被夾的姿態（O＝站 3 從法蘭側夾、F＝站 4 從開口側夾）
//   psi：相機繞鏡頭軸的轉角（°；固定在支架上的光源依它換到工件座標）。2026-12-01 動作檢查：由 project.js 的整站規劃（psi 全試、
//     移動時間最短、J5 離限位 ≥ 8° 優先、對焦位與退開點不碰固定設備）挑出後寫在這裡
export const SEGMENTS = [
  { id: 'P3-1', st: 3, rig: 'B3-1', side: 'O', name: '站 3 ①軸向杯底（7、10、12）', faces: [7, 10, 12], target: [0, 0, -55], toCam: [0, 0, 1], frames: 0, statics: 2, speed: 450, psi: 195, boost: { 7: 2.6 } },   // 面 7 在同軸光暗場：第 2 張提亮
  { id: 'P3-2', st: 3, rig: 'B3-2', side: 'O', name: '站 3 ②傾 50° 杯內壁（8、9）', faces: [8, 9], target: [46.6, 0, -23.5], toCam: dirAzTilt(180, 50), frames: 12, speed: 450, psi: 195 },
  { id: 'P3-3', st: 3, rig: 'B3-2', side: 'O', name: '站 3 ③傾 40° Ø28 孔壁（11）', faces: [11], target: [0, 14, -57.9], toCam: dirAzTilt(270, 40), frames: 12, speed: 450, psi: 225 },
  { id: 'P3-4', st: 3, rig: 'B3-2', side: 'O', name: '站 3 ④傾 45° 凸緣外側＋開口端面（5、6）', faces: [5, 6], target: [-53, 0, -2], toCam: dirAzTilt(180, 45), frames: 12, perPos: 3, speed: 200, psi: 210 },
  { id: 'P4-1', st: 4, rig: 'B4-1', side: 'F', name: '站 4 ①軸向法蘭面＋凸轂端面（1、4）', faces: [1, 4], target: [0, 0, -65.3], toCam: [0, 0, -1], frames: 12, statics: 5, speed: 300, psi: 60 },
  { id: 'P4-2', st: 4, rig: 'B4-2', side: 'F', name: '站 4 ②傾 60° 止口（3）', faces: [3], target: [40, 0, -66], toCam: dirAzTilt(0, 120), frames: 12, speed: 450, psi: 165 },
  { id: 'P4-3', st: 4, rig: 'B4-2', side: 'F', name: '站 4 ③傾 40° Ø22 軸孔（2）', faces: [2], target: [0, -11, -64.5], toCam: dirAzTilt(90, 140), frames: 12, speed: 450, psi: 165 },
];

// 相機在世界的座標軸（鏡頭朝上 +Y）：psi＝繞鏡頭軸的轉角（°）。psi 0 時影像 right＝世界 +X、up＝世界 +Z。
//   手臂把工件轉到某個姿態時，相機在工件座標的 right／up 對應到 psi 轉過的世界方向；同一台相機各姿態的 psi 由手臂可達性挑選（project.js），寫在 SEGMENTS
export function camBasis(psiDeg = 0) {
  const a = psiDeg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { right: [c, 0, s], up: [-s, 0, c], back: [0, -1, 0] };
}
// 固定在支架上的條形光（psi 0 的相機座標）換到某個姿態的相機座標（psi）
function rigLightFor(L, psi) {
  if (L.kind !== 'rig' || !psi) return L;
  const B = camBasis(psi), R0 = [1, 0, 0], U0 = [0, 0, 1];
  const toPsi = (r, u) => { const v = R0.map((x, i) => r * x + u * U0[i]); return [v[0] * B.right[0] + v[2] * B.right[2], v[0] * B.up[0] + v[2] * B.up[2]]; };
  return { ...L, bars: L.bars.map(b => { const [r, u] = toPsi(b.r, b.u), d0 = b.dir ?? (b.axis === 'right' ? [1, 0] : [0, 1]); return { ...b, r, u, dir: toPsi(...d0) }; }) };
}
// 影像的 up 方向（工件座標）：不和視線平行即可（相機繞視線的轉角由手臂姿態另外決定）
const upFor = d => Math.abs(d[2]) > .9 ? [0, 1, 0] : [0, 0, d[2] >= 0 ? 1 : -1];
// 覆蓋計算用的拍攝設定（每個姿態一筆；id 用姿態編號，rig 是實體相機）
export const BODY_CAMERAS = SEGMENTS.map(s => {
  const R = RIGS[s.rig];
  return { id: s.id, rig: s.rig, seg: s.id, station: s.side === 'O' ? 'ST2' : 'ST1', name: s.name, faces: s.faces, sensor: R.sensor, f: R.f, fovH: R.fovH, lens: R.lens,
    target: s.target, toCam: s.toCam, up: upFor(s.toCam), frames: s.frames, b: .2, planes: 1, light: rigLightFor(R.light, s.psi ?? 0), psi: s.psi ?? 0, postDir: R.postDir, hw: { cam: CAMERA_HW[R.sensor], lens: LENS_HW[R.f] } };
});

// 飛拍時序：加速 30° → 等速 330°（12 停）→ 減速 30°；靜態張在旋轉前（frames 0 只拍靜態）
export const RAMP_DEG = 30;
export function segmentTiming(s) {
  const fps = RIGS[s.rig].fps, statics = s.statics || 0, perPos = s.perPos || 1;
  const tStatic = statics * (1 / fps + .01);
  if (!s.frames) return { fps, statics, perPos, tStatic, accel: 0, run: 0, total: tStatic, spin: false };
  const accel = 2 * RAMP_DEG / s.speed, run = 330 / s.speed;
  return { fps, statics, perPos, tStatic, accel, run, total: tStatic + accel * 2 + run + (perPos - 1) / fps, spin: true };
}

// 新增清單（網頁面板、成本表與回報共用；舊機既有的 CCD1、CCD2、讀碼器、端蓋檢測模組不在內）
export const CAMERA_PART = { '12MP': 'P-00335' };      // JAI GOX-12401M-USB（12.3 MP 全域快門 USB3，2026-12-10 PO）
export const NEW_CAMERAS = Object.entries(RIGS).map(([id, R]) => {
  const segs = SEGMENTS.filter(s => s.rig === id), dv = derive(BODY_CAMERAS.find(c => c.rig === id));
  return { id, st: R.st, sensor: R.sensor, lens: R.lens, name: R.name, segs: segs.map(s => s.id), faces: segs.flatMap(s => s.faces),
    mmpx: Math.round(dv.mmpx * 1e4) / 1e4, wd: Math.round(dv.wd), fov: [Math.round(dv.fovW), R.fovH], mount: `台面支撐架，主點 (${R.at[0]}, ${R.at[1]})、鏡頭朝上、對焦高 ${R.focusY}` };
});
export const NEW_LIGHTS = [
  { name: '同軸光 OPT-CO60-W（發光面 52 × 51）', qty: 1, use: 'B3-1：杯底亮場＋面 7 暗場', part: 'P-00347' },
  { name: '環形光 OPT-RI9015-W（Ø90／內孔 46、15°）', qty: 2, use: 'B3-2、B4-2：鏡頭前，各姿態共用', part: 'P-00348' },
  { name: '條形光 OPT-LI6132-W（發光 47 × 26）', qty: 3, use: 'B4-1 扇區切向 2＋徑向 1（橫越刀紋）', part: 'P-00349' },
  { name: '條形光 OPT-LI8332-W（發光 69 × 26）', qty: 3, use: 'B3-2 左右 2（光度立體）、B4-2 後側 1', part: 'P-00350' },
  { name: '8 通道定電流控制器 OPT-DPA2024E-8（可程式觸發）', qty: 2, use: '9 個光源通道：站 3 一台（同軸 1、環形 1、條形 2）、站 4 一台（條形 4、環形 1）；可程式觸發依 brightnessPlan 每張換通道與亮度', part: 'P-00351' },
];
