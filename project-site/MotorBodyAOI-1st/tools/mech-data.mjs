// 機構概念設計包的資料（tools/mech 的 fixtures-data）：4 組相機＋光源固定機構（樣板 camera-rig）。
// 由 node tools/mech/mech.mjs MotorBodyAOI-1st 呼叫；相機、光源位姿與周邊固定設備都從網頁同一份場景取，CAD 的結果
// （scene-boxes）再寫回 web/js/fixtures-data.js 給場景畫支架，所以場景與 STEP 用同一份參數與幾何。
// 座標：CAD X = 世界 x、Y = −世界 z、Z = 世界 y（台面 Z = 820）。2026-12-20 由本機 docs/design/src 的 mb1-fx2／mb1-obst 收進來。
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { meshBounds } from '@core/verify/clearance.mjs';
import { createProject } from '../web/js/project.js';
import { RIGS, SEGMENTS, BODY_CAMERAS, LIGHT_HW, CAMERA_PART, NEW_LIGHTS } from '../web/js/body-optics.js';
import { derive } from '../web/js/optics-plan.js';

const TABLE = 820;
const W2C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);   // 世界 → CAD
const C = v => [v.x, -v.z, v.y];
// 主立柱方向不能朝手臂 ± exclude°（預設 60）；B3-1 後方機架與換爪區爪具夾住，放寬到 30°（動態檢查確認過）
const EXCLUDE = { 'B3-1': 30 };
// 共用底板（2026-12-23 使用者選定）：站 4 兩組的底板原本重疊 60 × 150 mm，改成一片；沒列的各自一片
const BASE = { 'B4-1': 'B4', 'B4-2': 'B4' };
const partOf = model => NEW_LIGHTS.find(l => l.name.includes(model))?.part;
const slug = s => s.replace(/\s+/g, '-').replace(/-USB$/, '');

// 物件本地 −Y 是發光／取像方向；輸出 CAD 座標的原點與三軸（ex, ey, ez，ez = 物件本地 +Y）
const pose = o => {
  const e = W2C.clone().multiply(o.matrixWorld).elements, r = a => a.map(x => +x.toFixed(4));
  return { o: r([e[12], e[13], e[14]]), ex: r([e[0], e[1], e[2]]), ey: r([e[4], e[5], e[6]]), ez: r([e[8], e[9], e[10]]) };
};

function rigs() {
  const scene = new THREE.Scene(), p = createProject({ scene, mode: 'body' });
  scene.updateMatrixWorld(true);
  return Object.entries(RIGS).map(([id, R]) => {
    const s = SEGMENTS.find(x => x.rig === id), cam = BODY_CAMERAS.find(c => c.id === s.id), dv = derive(cam), hw = cam.hw;
    const camObj = scene.getObjectByName(`camera-${id}`), robot = new THREE.Vector3();
    scene.getObjectByName(`robot-R${R.st - 2}`).getWorldPosition(robot);
    const rig = { id, sensor: cam.sensor, f: cam.f, lens: R.lens, light: R.light?.type, rot: R.rot ?? 0, lean: R.lean ? { ...R.lean, towardLabel: 'Robot-2' } : null, wd: +dv.wd.toFixed(1),
      focus: [R.at[0], -R.at[1], R.focusY],
      camera: { ...pose(camObj), bodyW: hw.cam.w, bodyH: hw.cam.h, bodyL: hw.cam.l, mountL: hw.cam.mount, mountR: hw.cam.mountR, connL: hw.cam.conn,
        lensR: hw.lens.r, lensL: hw.cam.mount + hw.lens.l, lensModel: hw.lens.model, camModel: hw.cam.model, holes: hw.cam.holes, usb: hw.cam.usb, io: hw.cam.io,
        ring: cam.light.kind === 'rig' && cam.light.ring ? LIGHT_HW.ring : null, lensFilter: hw.lens.filter, lensFilterThread: hw.lens.filter?.split('×')[0] ?? null, f: cam.f },
      lightCfg: cam.light, lights: [] };
    const nodes = []; scene.traverse(o => { if (o.parent?.name === 'body-optics') nodes.push(o); });
    for (const o of nodes) {
      if (o.name === `coaxial-${id}`) rig.lights.push({ kind: 'coaxial', ...pose(o), size: LIGHT_HW.coax.box, led: LIGHT_HW.coax.led, emit: LIGHT_HW.coax.emit, port: LIGHT_HW.coax.port });
      else if (new RegExp(`^bar-${id}-[0-9]+$`).test(o.name)) {
        const length = o.userData?.length, li = Object.values(LIGHT_HW).find(x => x.l === length && x.emit);
        rig.lights.push({ kind: 'bar', name: o.name, ...pose(o), length, part: o.userData?.partRef ?? null, emit: li?.emit ?? null });
      }
    }
    return { template: 'camera-rig', id, base: BASE[id], rig, robot: C(robot).map((v, i) => i === 2 ? 0 : Math.round(v)), exclude: EXCLUDE[id] ?? 60,
      labels: { camera: `${CAMERA_PART[cam.sensor]}-${slug(hw.cam.model)}`, lens: `${hw.lens.part}-${hw.lens.model}`, lensRing: partOf(LIGHT_HW.ring.model), coaxial: partOf(LIGHT_HW.coax.model) } };
  });
}

// 支架周邊的固定設備（CAD 座標的 OBB）：機架、電控櫃、換爪區（含掛在爪座上的爪具，換爪前後各取一次）、翻轉站、分度台、出料、既有模組
//   本體模式 t 0、8；端蓋模式開頭換爪（0～4 s，手臂把爪具放進／取出爪座，爪具在 x 700 以外、z < −360 時當固定設備）
function obstacles() {
  const out = [], seen = new Set();
  for (const [mode, times, xTool] of [['body', [0, 8], 760], ['cover', Array.from({ length: 41 }, (_, i) => i * .1), 700]]) {
    const scene = new THREE.Scene(), p = createProject({ scene, mode });
    for (const t of times) {
      p.apply(t); scene.updateMatrixWorld(true);
      scene.traverse(o => {
        if (!o.isMesh || o.userData?.fx || o.material?.transparent) return;
        const a = []; for (let x = o; x; x = x.parent) a.push(x.name);
        if (a.some(n => /^robot-R[12]$|^part-|body-optics|body-camera-mounts|^table$|floor|ground|viz/.test(n))) return;
        const b = meshBounds(o);
        // 爪具：掛在爪座上才算固定設備，在手臂上時會動、由動態檢查負責
        if (a.some(n => /-tool$/.test(n)) && !(Math.abs(b.center.x) > xTool && b.center.z < -360)) return;
        if (mode === 'cover' && !a.some(n => /-tool$/.test(n))) return;
        if (!Object.values(RIGS).some(R => Math.hypot(b.center.x - R.at[0], b.center.z - R.at[1]) < 600 + Math.hypot(...b.half))) return;
        const key = a.slice(0, 3).join('<') + ':' + C(b.center).map(v => Math.round(v / 3)).join(','); if (seen.has(key)) return; seen.add(key);
        out.push({ name: a.slice(0, 3).join('<'), c: C(b.center), ax: b.axes.map(C), h: b.half });
      });
    }
  }
  return out;
}

export default function mechData() {
  return {
    title: '馬達本體 AOI（舊機擴充）相機與光源固定機構 概念設計', prefix: 'MB1', allName: 'camera-fixtures', assemblyTitle: '相機與光源固定機構',
    table: TABLE, assemblies: rigs(), obstacles: obstacles(),
    notes: [
      '每組：相機轉接板 → ㄇ形 Z 滑塊（±25 mm，兩側長孔鎖立柱側面 T 槽，下方頂升塊用 M5 螺絲往上頂）→ 40×40 主立柱（底端 M8＋兩側角座）→ Y 滑板 → X 滑板（各 ±10 mm，M5 推頂螺絲）→ 底板（台面 M8 沉頭＋定位銷 Ø6）。',
      '2026-12-23 改版：B4-1、B4-2 改成一片共用底板並移開立柱（原本兩片底板重疊、傾斜板切進立柱）；相機與光源的位置、角度都沒有改。',
      '光源：B3-1 同軸光與 B4-1 三支條形光鎖在主立柱的光源板上；立柱正後方的條形光用懸臂；其餘用 20×20 獨立立柱＋托架（上下 ±15 mm）。',
      '主立柱方向在垂直光軸平面每 30° 窮舉，取和周邊固定設備、前面已排好的組靜態間隙夠大（15 mm 以上同分）且離手臂方向最遠的方向，不朝手臂 ±60°（B3-1 ±30°）；結果的世界方向要和 web/js/body-optics.js 的 RIGS.postDir 一致。',
      'B4-1 整組往 Robot-2 傾 20°：兩片斜頂側板＋肋板＋垂直光軸的安裝板；側板從底板下面鎖，要先鎖好再把底板放上台面。',
      '相機背面留 45 mm 給 USB3 鎖附線與 I/O 線。',
    ],
    confirm: [      // 審圖清單「發包前確認」
      '加工廠已停用 2026-12-20 的舊圖（舊圖兩片底板會互撞，不能加工）',
      '到現場量共用底板的位置：和後方機架立柱（場景 x 380～420）只留 3 mm；台面或立柱有偏差時，底板這個角要開缺口',
      '到現場量 B4-1 傾斜安裝板和機架的間隙（設計 5.5 mm）',
      '台面鑽孔位置沒有既有孔、線槽或台面下的設備',
      '相機實品：底面 M3 牙孔的位置與深度（圖面照外形圖判讀）',
      '條形光實品：端面 M4 牙孔與出線位置',
      '同軸光實品：底面 M5 牙孔的位置與深度',
      '鋁擠型廠牌與 T 槽尺寸，T 型螺帽、角座能不能用市購品代替',
    ],
    sceneFile: { path: 'web/js/fixtures-data.js', export: 'FIXTURES',
      header: '相機與光源固定機構的零件外形（方塊，世界座標 mm）：由 node tools/mech/mech.mjs MotorBodyAOI-1st 產生（STEP 在本機 docs/mech/），不要手改。\n  網頁場景照這份畫支架，場景與手臂動作檢查因此和 STEP 用同一份幾何；c 中心、ax 三軸（單位向量）、h 半邊長（已各縮 1 mm 避免接觸面共面）' },
  };
}
