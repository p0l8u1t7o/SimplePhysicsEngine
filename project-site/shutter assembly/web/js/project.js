// 專案介面（core 統一檢查與 main.js 共用）：建立整站設備、零件與動作序列，apply(t) 把場景放到時間 t。
// 規格見 core/README.md「專案介面」。網頁與檢查用同一份場景，所以檢查的就是畫面上的幾何。
import { createStation } from './station.js';
import { createSequence } from './sequence.js';
import { TRAY_TOP } from './cell.js';
import { stepTimes } from '@core/anim/sampling.js';
import { solidMeshes as meshList } from '@core/electrical/cable-routing.js';

// 機台內再分工位：不同工位的固定件互相穿插也算架設相撞（其餘機台、線材、電盤為 misc）
const STATIONS = new Set(['nest', 'tester', 'ng-tray', 'up-camera', 'ionizer', 'thickness-sensor', 'ion-bar-A', 'ion-bar-B', 'ng-bin', 'drawer-A', 'drawer-B', 'occluders']);

// 配線取樣：間隔與實際開孔台面的網格名稱（cell.js 的 portPlate）
const CABLE_INTERVAL = .1;
const OPTICAL_PORTS = new Set(['table-optical-port', 'esd-optical-port']);

/**
 * @param scene    three.js 場景
 * @param headless Node 端檢查（不影響幾何）
 * @param ng       true＝「大葉片疊片 → 剔除重取」情境（網址 ?result=NG）；預設為網頁不帶參數時的 OK 流程
 * @param eng      true＝「前一顆電測 NG → 放電測 NG 盤」情境（網址 ?result=ENG）
 */
export function createProject({ scene, headless = false, ng = false, eng = false }) {
  void headless;
  const st = createStation(scene, { ng, eng });
  const { cell, robot, parts } = st;
  // 料盤列狀態燈：A 供料中（綠）、B 滿料待命（藍）
  cell.setDrawers(0x3dd68c, 0x4aa8ff);
  let state = null, step = null;
  const sequence = createSequence({ robot, apply: s => { state = s; st.apply(s); }, ng, eng });

  /**
   * 把整個場景放到時間 t：流程狀態 → 手臂目標 → 直接到位（snap）→ 零件依歸屬就位。
   * 靜止段（取像、吸取、保壓）的目標沒有參考姿態，原本以「目前關節」選肘部解與 J4 等價角，
   * 結果會受跳播前的姿態影響；這裡改以該步驟規劃好的終點關節為參考，只依 t 決定。
   */
  function apply(t) {
    const sm = sequence.sample(t); step = sm.step;
    if (!robot.goal.joints && !robot.goal.ref) robot.goal.ref = sm.step.pose1;
    robot.snap(); st.sync();
    return sm;
  }

  // 模組：手臂、產品（本體、葉片、上蓋、疊片）、機台（scene 第一層名稱 cell）
  const partSet = new Set(Object.values(parts));
  const within = (m, test) => { for (let p = m; p; p = p.parent) if (test(p)) return p; return null; };
  const moduleOf = m => within(m, p => partSet.has(p)) ? 'product' : within(m, p => p === robot.root) ? 'robot' : undefined;
  const stationOf = m => {
    if (within(m, p => p === robot.root || partSet.has(p))) return 'misc';
    const top = within(m, p => p.parent === cell.group);
    return top && STATIONS.has(top.name) ? top.name : 'misc';
  };
  const either = (a, b, f, g) => (f(a) && g(b)) || (f(b) && g(a));
  const partOf = m => { const p = within(m, o => partSet.has(o)); return p ? ids.get(p) : null; };
  const ids = new Map(Object.entries(parts).map(([id, p]) => [p, id]));
  // 本體各層是有開口（葉片腔、光圈、側邊避讓槽）的擠出件，OBB 外框會把開口也算成實體
  const bodyLayer = m => partOf(m) === 'base' && m.geometry.type === 'ExtrudeGeometry';
  // 前一顆成品（電測治具上）：本體與葉片、遮光板都在同一個群組裡
  const prevPart = m => partOf(m) === 'prev';
  const prevBody = m => prevPart(m) && m.geometry.type === 'ExtrudeGeometry' && within(m, p => p.name === 'shutter-base');
  // 零件已放在本體上，或正由吸嘴／吸盤在接近、接觸步驟中放進本體（放開前一刻歸屬仍在工具上）
  const onBody = id => state?.loc[id] === 'base' || (['T1', 'T2'].includes(state?.loc[id]) && !!(step?.near || step?.contact));

  return {
    total: sequence.total, apply, st, cell, robot, parts, sequence, ng, eng,
    get state() { return state; },
    verify: {
      moduleOf,
      stationOf,
      // 配線動態取樣（core electrical 檢查）：OK 流程由這裡跑，NG 由 project.json 的 variants 再建一次場景跑。
      // 與原本根目錄 tools/verify-cables.mjs（2026-10-04 退役） 的 SSD／快門區塊等價：取樣點是每個步驟各自等分（間隔 0.1 s，相鄰步驟交界會重複取樣），
      // 套用時不給靜止段參考姿態（只 sample → snap → sync）。
      cables: {
        interval: CABLE_INTERVAL,
        times: () => stepTimes(sequence.steps, CABLE_INTERVAL),
        apply: t => { sequence.sample(t); robot.snap(); st.sync?.(); },
        minRoutes: 5,
        obstacles: () => {
          // 手臂連桿、工具（不含配線五金）、工作台 keepout 與護罩；另加實際的開孔台面（光學埠板），不只靠手臂 keepout 代理
          const meshes = [...robot.clearanceParts.arm, ...meshList(robot.tool), ...cell.keepout.flatMap(meshList), ...meshList(cell.occluders)];
          scene.traverse(m => { if (m.isMesh && OPTICAL_PORTS.has(m.name)) meshes.push(m); });
          return meshes;
        },
      },
      // 產品是 0.06 mm 葉片、0.2 mm 上蓋：設備尺度的 2 mm 穿插、0.6 mm 重合面門檻不適用。
      // 對數深度在近看時解析度約 0.00002 mm，0.008 mm 以上的間隙不會閃爍；配合公差另由 tools/verify.mjs 以 0.005 mm 檢查
      thresholds: { product: { tol: .01, dist: .008, area: 1 } },
      // 線材端點接入、配線五金（拖鏈固定座、出線管口的接頭）已由 core 內建規則處理
      allow: [
        {
          why: '工具尖端（夾指、吸盤，userData.contact）伸入吸塑盤格孔取放料；片材的外框 OBB 把格孔開口也算成實體，實際杯壁與工具的間隙由 tools/verify-physics.mjs 逐格檢查',
          test: (a, b) => either(a, b, m => m.name === 'tray-sheet', m => !!m.userData.contact),
        },
        {
          why: '本循環的零件在料盤杯孔裡（放料高度以下，含取放的最後一段）：料盤杯壁與停放的料件合併成整列一個網格（batchStatic），外框蓋住整個抽屜；只放行產品零件對該列料盤內容，工具與手臂仍照常檢查。零件在杯孔內的容納（含取放偏移）由 tools/verify-physics.mjs 逐盤檢查',
          test: (a, b) => either(a, b, m => !!partOf(m) && m.matrixWorld.elements[13] < TRAY_TOP + 1, m => !!within(m, o => /^tray-content-/.test(o.name))),
        },
        {
          why: '電測治具的整線機構（撥線梳、拉線叉、探針頭，userData.wireTool）本來就要接觸導線與接頭：梳板把軟線收進槽、叉跨住導線推接頭、探針插進接頭；只放行導線與接頭對這三件，對本體與治具其他部分照常檢查。接頭被夾的位置由 tools/verify.mjs 檢查',
          test: (a, b) => either(a, b, m => !!within(m, o => /^harness/.test(o.name)), m => !!m.userData.wireTool),
        },
        {
          why: '葉片放進本體葉片腔、套在樞軸銷上（已放下，或放料步驟中仍由吸嘴吸著）：只放行葉片對本體擠出層；葉片對本體實際輪廓由 tools/verify-product-detail.mjs 逐頂點檢查，孔位對銷由 tools/verify.mjs 以 0.005 mm 檢查',
          test: (a, b) => either(a, b, m => /^[SL][12]$/.test(partOf(m)) && onBody(partOf(m)), bodyLayer),
        },
        {
          why: '上蓋放上本體（已放下，或放上步驟中仍由吸盤吸著），卡勾與折彎橋落在本體側邊避讓槽內：只放行上蓋對本體擠出層；卡勾接近到扣合的 201 個位置由 tools/verify-product-detail.mjs 逐頂點檢查',
          test: (a, b) => either(a, b, m => partOf(m) === 'cover' && onBody('cover'), bodyLayer),
        },
        {
          why: '前一顆成品內部：葉片套在樞軸銷上、遮光板卡勾落在本體側邊避讓槽，電測時葉片繞樞軸轉動示意快門開關（示意角度，葉片可能掃過本體腔壁）；成品配合已由本顆的放料與 tools/verify-product-detail.mjs 檢查',
          test: (a, b) => prevPart(a) && prevPart(b) && (prevBody(a) || prevBody(b)),
        },
        {
          why: '接近、接觸步驟中工具尖端（T1 吸嘴墊等，userData.contact）伸進本體葉片腔開口放料；吸嘴墊離腔壁約 0.5 mm',
          test: (a, b) => !!(step?.near || step?.contact) && either(a, b, m => !!m.userData.contact, bodyLayer),
        },
      ],
    },
  };
}
