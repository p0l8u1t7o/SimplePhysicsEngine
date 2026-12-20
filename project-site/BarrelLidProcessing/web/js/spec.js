// 規格與假設值（網頁、project.js、tools/verify.mjs 共用；不碰 DOM、不依賴 three）。
// 來源：.studio/plan/proposal.md 第 2 版（2026-12-20）與 AGENTS.md 已拍板事項；CAD 尚未提供，孔數、孔位、錐面尺寸都是示意。
// 座標：手臂底座中心為原點，+X 往加工位與上下料位，Y 朝上，地面 y = 0（mm）。

// ---------------------------------------------------------------- 配置（照 .studio/plan/layout2d.json）
export const LAYOUT = {
  robot: { x: 0, z: 0, stand: 400, standSize: 500 },            // R1／PD1：VM-60B1＋立座 H400
  work: { x: 750, z: 0 },                                       // 加工位（桶蓋中心）
  load: { x: 1950, z: 0 },                                      // 上下料位（圍籬外）
  slide: { x0: 300, x1: 2700, z: 0, width: 700, height: 220, railTop: 250, carriageTop: 300, stroke: 1200 },   // SL1
  table: { r: 250, h: 150 },                                    // T1 伺服中空旋轉台（台面 Ø500）
  fixture: { r: 380, ringIn: 290, base: 20, ring: 18 },         // FX1 桶蓋定位治具 Ø760
  backlight: { r: 285, t: 30, travel: 200 },                    // BL1 背光盤（升降；提案 250，治具內放不下，改 200）
  toolRack: { x: 150, z: -650, w: 1000, d: 400, h: 1100 },      // TR1
  pipeRack: { x: 250, z: 600, w: 600, d: 400, h: 1100 },        // PR1
  door: { x: 250, z: 1200, w: 800 },                            // DR1
  curtain: { x: 1350, span: 1060, h: 1500 },                    // LC1／LC2（z ±530）
  cabinet: { x: -1100, z: -700, w: 500, d: 600, h: 1800 },      // CB1（w 沿 X、d 沿 Z）
  dust: { x: -1150, z: 650, w: 600, d: 600, h: 1300 },          // DC1
  hmi: { x: 1600, z: 900 },                                     // HMI1
  fence: { x0: -800, x1: 1350, z0: -1200, z1: 1200, h: 1800, gap: 575 },   // +X 開口 |z| < 575（光柵內側 1000）
  person: { x: 2050, z: 600 },                                  // P1
  hosePick: [0, 2400, -450],                                    // 焊槍管束吊點（彈簧平衡器，示意）；HB1 立柱在 hose.js HOSE.post (−470, −930)，BOM 1-04
  // EX1 焊接排氣罩立架在 cell.js EXHAUST（罩面 x 1020、z −470；立架 (1020, −550)），BOM 5-02
};

// ---------------------------------------------------------------- 工件：SUS 法蘭底板＋PTFE 襯板（示意）
export const LID = {
  r: 330, sus: 55, liner: 6.5, linerR: 290,                     // Ø660、SUS 厚 55（由 150 kg 推算）、襯板厚 6.5、襯板 Ø580
  bolt: { n: 16, pcd: 610, d: 22 },                             // 法蘭螺栓孔（吊具鉤爪、定位銷用）
  residual: 1.0,                                                // 錐面底＝SUS 面＋1.0 mm（保留 1 mm 不鑽）
  stub: 20,                                                     // 接管頂端插好後高出襯板面（焊後連同焊道切平）
  clear: 0.25,                                                  // 管孔半徑＝管外半徑＋0.25（孔徑約管外徑＋0.5）
};
// 管徑（NPS 外徑；PTFE 接管壁厚示意）
export const PIPE = {
  '1/2"': { od: 21.3, wall: 3.0 },
  '3/4"': { od: 26.7, wall: 3.5 },
  '1"': { od: 33.4, wall: 4.0 },
  '1-1/2"': { od: 48.3, wall: 5.0 },
};
// 一片 6 孔示意（1/2"×2、3/4"×2、1"×1、1-1/2"×1）：r、a 是桶蓋座標的極座標（mm、度），below 是接管從 SUS 下方穿出的長度
export const HOLES = [
  { id: 'H1', size: '1/2"', r: 150, a: 30, below: 150, angle: 120 },
  { id: 'H2', size: '3/4"', r: 225, a: 95, below: 120, angle: 120 },
  { id: 'H3', size: '1"', r: 235, a: 160, below: 180, angle: 120 },
  { id: 'H4', size: '1/2"', r: 200, a: 225, below: 100, angle: 120 },
  { id: 'H5', size: '3/4"', r: 120, a: 280, below: 160, angle: 120 },
  { id: 'H6', size: '1-1/2"', r: 220, a: 335, below: 200, angle: 120 },
].map(h => {
  const p = PIPE[h.size], ro = p.od / 2, rh = ro + LID.clear, depth = LID.liner - LID.residual;
  const run = depth * Math.tan(h.angle / 2 * Math.PI / 180);   // 錐面的徑向寬度
  return { ...h, ro, ri: ro - p.wall, rh, depth, run, rc: rh + run, len: LID.stub + LID.liner + LID.sus + h.below };
});
// 加工順序：跳孔（相鄰孔不連焊，減少局部過熱）
export const ORDER = [0, 2, 4, 1, 3, 5];
// 第二段方向掃描：偏轉是加到分度指令的補正角；桶蓋來料姿態在 three.js 的 Y 軸為反號。
export const ORIENTATION = { radius: 200, offset: 67.5, frames: 12, start: -180, end: 180, limit: 200, real: 15, rotationReal: 8 };
export const SECTION_HOLE = 5;                                  // 孔剖面放大模型以 H6（1-1/2"）為例

// ---------------------------------------------------------------- 高度（y，mm）
export const Y = (() => {
  const s = LAYOUT.slide, tTop = s.carriageTop + LAYOUT.table.h, f = LAYOUT.fixture;
  const fixtureTop = tTop + 308.5;                              // 治具高約 310：襯板面落在 y 820
  const susBottom = fixtureTop, susTop = susBottom + LID.sus, top = susTop + LID.liner;
  return { carriage: s.carriageTop, table: tTop, fixtureBase: tTop + f.base, fixtureTop, susBottom, susTop, top, coneBottom: susTop + LID.residual };
})();

// ---------------------------------------------------------------- 末端工具（快換盤後的整支工具；重量見提案 3.2，示意）
// tcp：工具座標（+Z 為工具前進方向，原點在手臂法蘭面）；slot：工具架上的位置 x 與擺放方位
export const TOOLS = {
  vision: { name: '視覺量測工具', mass: 2.3, cog: 90, slot: 350, yaw: 90, parts: 'CCD P-00132＋16 mm 鏡頭 P-00264＋環形光 P-00042＋雷射位移計 P-00281＋渦電流感測器（新元件）' },
  spindle: { name: 'ATC 電主軸', mass: 6.9, cog: 134.5, slot: 150, yaw: 0, parts: 'ATC 電主軸 24,000 rpm（新元件）＋吸屑罩；刀具架 6 位＋對刀器' },
  gripper: { name: '接管夾爪', mass: 3.3, cog: 110, slot: -30, yaw: 0, parts: '長行程三爪氣動夾頭 P-00255＋XY 浮動頭（新元件）' },
  weld: { name: '熱風焊條焊槍', mass: 5.9, cog: 141, slot: -250, yaw: 180, parts: '熱風焊槍＋焊條送料＋切斷＋下壓滑靴（新元件）＋ATI Axia80 P-00032（只裝在這支）' },
};
export const TCP = {
  cam: [0, 0, 435],          // 相機取像焦點（工作距離 250 mm）
  meas: [-70, 0, 232],       // 渦電流＋雷射量測點（量測頭下方 15 mm）
  laser: [70, 0, 232],       // 完工平面度：雷射光點
  cutter: [0, 0, 332],       // 刀尖（倒角刀尖端／平刀端面）
  pipe: [0, 0, 142],         // 夾爪：被夾接管的頂端
  weld: [24, 0, 300],        // 焊嘴（偏離工具軸 24 mm，焊槍傾 35° 朝管）
};
export const RATED_PAYLOAD = 13;                                // VM-60B1 額定 kg
export const TOOL_Y = 1140;                                     // 工具架上工具座標原點（法蘭面）的高度

// ---------------------------------------------------------------- 製程參數（示意，待 POC）
export const PARAMS = {
  spindle: '18,000 rpm、25 mm/s 乾切＋吸屑',
  cone: '倒角刀 120°（另備 70°、140°）、繞 SUS 管孔中心 3 圈；錐面底＝SUS 面＋1.0 mm',
  hotAir: '熱風 350～420 °C（PFA 熔點約 310 °C、PTFE 約 327 °C）',
  rod: 'PFA 焊條 Ø3 mm、定力下壓 3～5 kgf（Axia80 閉迴路）、焊速 0.15 m/min、每孔 2 道搭接 10 mm',
  flat: 'Ø20 平刀繞孔 2 層、切到襯板面＋0.05 mm',
  insert: '插入 20 mm/s、浮動頭 XY ±2 mm 被動對心',
};

// ---------------------------------------------------------------- 節拍（實際秒數；evidence/cycle.json，6 孔示意）
// 動畫把每段壓縮成可看的長度，每一步依所屬段落分到實際秒數（同段依動畫時間比例分配）；面板顯示實際時間與倍率。
export const REAL = {
  load: 151.5,      // 人員以天車吊放 150 s（上下料共 300 s 的一半）＋夾緊 1.5 s
  slideIn: 8.5,     // 滑台 1200 mm、150 mm/s
  locate: 41.1,     // 方向掃描 15 s＋背光找 SUS 管孔中心與逐孔測厚 26.1 s
  cone: 115.8,      // 錐面 80.8＋孔間 18＋吹屑 12＋換刀 5
  insert: 54,       // 插管
  weld: 754,        // 預熱 72＋環焊 646＋收弧 36（瓶頸）
  cool: 120,        // 冷卻等待（只有最後一孔要等）
  flat: 78,         // 切平
  inspect: 24,      // 完工檢查
  out: 160,         // 滑台送出 8.5＋鬆開 1.5＋人員吊離 150
  pool: 97,         // 工具快換 5 次與往返工具架、旋轉台分度
};
export const CYCLE = Object.values(REAL).reduce((a, b) => a + b, 0);   // 1604 s ≈ 26.7 分／片（未四捨五入 1603.9 s）
export const TARGET = 45 * 60;                                   // 暫訂目標 ≤ 45 分／片（示意）

// 節拍分項（提案第 4 節）
export const CYCLE_ROWS = [
  ['上下料（天車吊卸＋滑台進出＋夾緊）', 320],
  ['定位（方向掃描＋背光找 SUS 管孔中心）與測厚', REAL.locate],
  ['錐面（含孔間、換刀、吹屑）', 115.8],
  ['插管', 54],
  ['焊接（預熱＋環焊＋收弧）', 754],
  ['冷卻等待', 120],
  ['切平', 78],
  ['完工檢查', 24],
  ['工具快換、旋轉台分度、往返工具架', 97],
];

// 站別（頂部列；工具快換算在下一道工序）
export const STATIONS = ['上料送入', '定位測厚', '錐面', '插管', '焊接', '冷卻', '切平', '完工檢查', '送出卸下'];

// 製程流程表（提案 1.2）
export const PROCESS = [
  { no: 1, name: '上料、送入、夾緊', equip: '廠內天車＋法蘭螺栓孔吊具、滑台 1200 mm、三爪定心治具', param: '滑台 150 mm/s；夾緊後到位感測確認', time: '人員 5 分（含卸下）＋8.5 s＋3 s' },
  { no: 2, name: '方向掃描、定位與測厚', equip: '視覺量測工具；治具內背光盤', param: '先於 r 200 mm 掃描 −180°→+180°，每 30° 取像，共 12 張（15 s）；方向 +67.5° 補正後，背光求 SUS 管孔圓心（取像高 250 mm、視野 132×110 mm）；每孔 3 點雷射與渦電流測厚（皆為示意）', time: '41.1 s' },
  { no: 3, name: '錐面（沉孔／倒角）', equip: 'ATC 電主軸＋倒角刀 70°／120°／140°', param: '18,000 rpm、3 圈、25 mm/s 乾切＋吸屑；錐面底＝SUS 面＋1.0 mm（深度＝實測厚度－1.0）', time: '115.8 s' },
  { no: 4, name: '插管', equip: '接管夾爪（三爪氣動）＋XY 浮動頭', param: '由襯板面插入、穿過 SUS 管孔向下；20 mm/s；到位感測', time: '54 s' },
  { no: 5, name: '熱風焊條焊接', equip: '熱風焊條焊槍＋ATI Axia80；紅外線測溫', param: '350～420 °C、PFA 焊條 Ø3、下壓 3～5 kgf、0.15 m/min、每孔 2 道', time: '754 s（瓶頸）' },
  { no: 6, name: '冷卻', equip: '—', param: '先焊的先切平，只有最後一孔要等；降到 80 °C 以下（待 POC）', time: '120 s' },
  { no: 7, name: '切平', equip: '同主軸，換 Ø20 平刀', param: '繞孔 2 層、切到板面＋0.05 mm；接管頂端與焊道一起切平', time: '78 s' },
  { no: 8, name: '完工檢查', equip: '視覺量測工具', param: '錐面同心度、焊道外觀、雷射繞圈量平面度', time: '24 s' },
  { no: 9, name: '送出、卸下', equip: '滑台、廠內天車', param: '—', time: '8.5 s（卸下已含在 #1）' },
];

// 注意事項與常見不良（提案 1.3）
export const DEFECTS = [
  ['定位', '錐面偏心', '以背光看到的 SUS 管孔輪廓為準；完工 CCD 複檢同心度'],
  ['錐面', '毛邊、孔緣拉毛', 'PTFE 專用拋光刃、高轉速低切深；吸屑＋吹氣；刀具壽命計數'],
  ['錐面', '切到 SUS／殘留不足', '每孔實測厚度、以 SUS 面為基準；對刀器量刀長；殘留 1.0 ±0.3 mm'],
  ['插管', '插不進、管歪', '浮動頭被動對心；行程未到位或彈簧壓縮超限就停'],
  ['焊接', '未熔合', '定力下壓（力覺閉迴路）；紅外線測溫；起焊預熱'],
  ['焊接', '燒焦、變色', '溫度上限警報；收弧後立即退出；焊槍待機遠離工件'],
  ['焊接', '板面變形', '單孔熱量控制；跳孔焊接'],
  ['切平', '密封面刮傷', '切到板面＋0.05 mm；切後吹氣；完工雷射平面度'],
  ['切平', '焊道拉起', '冷卻等待（溫度回饋），先焊的先切'],
];

// 檢驗項目（提案 1.6）
export const INSPECTION = [
  ['錐面與 SUS 管孔同心度', 'CCD 圓擬合', '機上', '偏心 ≤ 0.2 mm'],
  ['殘留厚度', '雷射＋渦電流測厚、切後雷射量錐面底', '機上', '1.0 ±0.3 mm'],
  ['焊道外觀', 'CCD 彩色取像', '機上', '無燒焦、缺口'],
  ['平面度', '雷射繞孔一圈', '機上', '≤ 0.1 mm'],
  ['焊接強度', '剝離／拉拔（破壞）', '離線抽檢', '待確認'],
  ['洩漏', '火花測試或氦氣／水壓', '離線', '待確認'],
];

// 待確認事項（提案 6.2）
export const PENDING = [
  'CAD：孔數、孔位、每孔管徑、錐面夾角與深度、接管長度',
  '錐面 70°／120°／140° 是夾角還是單邊角、各用在哪種孔',
  '襯板厚度與公差、有沒有膠層；「保留 1 mm」是 PTFE 本身還是含膠層',
  '襯板孔與 SUS 管孔的關係（孔徑、來料偏心、孔內是否露出 SUS）',
  '孔徑規格：製程.txt 寫 1-1/3"、需求寫 1-1/2"',
  '焊接參數（溫度、焊條、焊速）；樣品手寫「轉速 150」「剝離度 5／6」',
  '焊接強度與洩漏的驗收標準、是否全檢',
  '節拍目標、月產量、桶蓋外徑種類與換型頻率',
  '廠內天車涵蓋上下料位、吊鉤高度、額定荷重、排程',
  '現場電源、氣源、排氣（PTFE 分解氣體）、地面承重',
];
