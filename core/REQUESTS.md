# core 需求登記

子專案發現 core 缺功能時，先在專案內暫代，再登記在這裡；由主 session（core 維護）判斷後統一實作（基準截圖 → 實作 → 全專案檢查 → 比對），再讓各站改用。規則見根目錄 `AGENTS.md`「範圍」。

任何範圍的 session 都可以改本檔。登記格式：

```
### <一句話需求>
- 提出：<專案>（<日期>）
- 暫代：<專案內的檔案與函式>
- 期望介面：<想要的 core API，例如 createX({ … })>
- 影響：<還有哪些站可能會用到>
```

實作完成後，把該條目移到 `core/MIGRATION.md` 的進度紀錄，並從這裡刪除。

## 待處理

### 面板搬送機器人（走行軸＋升降＋旋轉＋雙臂）
- 提出：PanelEFEM（2026-12-24）
- 暫代：`project-site/PanelEFEM/web/js/panel-robot.js` 的 `createPanelRobot(L)`
- 期望介面：`panelRobot.create({ travel, reach, handOffset, fork })`，`set({ x, y, th, A, B })`、`pose(state, 'A'|'B')`、`limits`；型號拍板後再做，現在的外形與行程是假設值
- 影響：其他面板級封裝設備的站；PanelFOUP 不搬面板，用不到

### 載具型 AGV（移載叉）
- 提出：PanelEFEM（2026-12-24）
- 暫代：`project-site/PanelEFEM/web/js/cell.js` 的 `createAgv(scene, name, L)`；core 的 `agvForklift` 是堆高型，不合用
- 期望介面：`agvCarrier.create({ deckH, forkSpan })`，`set({ x, z, fork, ext, on })`
- 影響：PanelFOUP（站間搬送 FOUP）、其他用 AGV 搬料盒的站

### 射出後段、清洗乾燥與測試設備的示意外形
- 提出：PanelFOUP（2026-12-24）
- 暫代：`project-site/PanelFOUP/web/js/front.js`（射出機、去澆口站、冷卻治具、清洗腔、真空乾燥腔、傳遞窗、滾筒輸送段 `rollerBed`）與 `back.js`（氣密測試台、門功能測試台、包裝台）
- 期望介面：先做最可能重複用到的兩個：`injectionMoulder.create({ platen, tieBar, open })`（`set({ open })`）、`processChamber.create({ w, h, l, doors })`（`set({ in, out })`）；其餘等第二個站要用再做
- 影響：之後的射出、清洗、乾燥、氣密測試站

### 六軸手臂的負載資料與 eng 工具支援
- 提出：PanelFOUP（2026-12-24）
- 現象：M-710iC、R-2000iC、VM-60B1 沒有動力學參數，不能算關節峰值扭矩；R-2000iC 模型沒有額定負載與手腕容許力矩，VM-60B1 沒有手腕容許力矩；`eng.mjs payload` 不支援這三型；R-2000iC 的解算種子假設底座不旋轉
- 暫代：`project-site/PanelFOUP/web/js/tools.js` 的 `R2_RATING`（型錄概略值）、`kit.js` 的 `wrapArm`（自己帶解算種子），手腕靜態力矩 × 1.5 放在 `layoutChecks`
- 期望介面：各手臂模組的 `RATING` 補 `payload`、`moment`、`inertia`（附型錄來源）；`eng.mjs payload` 比照 SRA166 只算手腕靜態負載；R-2000iC 的種子把底座轉角算進去
- 影響：所有用這三型手臂的站

### 電盤重複小件採用共用幾何或 InstancedMesh
- 提出：ServerMigration（2026-12-23，3D工作室代理自動登記，待主 session 判斷）
- 現象：CB1 背板約有 1177 個網格，duct finger、duct comb、vent slot、terminal plug 各自建立 Mesh；batchScene 可降低繪製次數，但不會減少三角面與模型建置成本。
- 暫代：web/js/main.js 使用既有 batchScene，關門時僅在網頁端隱藏背板；web/js/electrical-detail.js refineElectricalDetails 關閉小件投影，保留所有電控標記與檢查物件。
- 期望介面：controlPanel／electricalDevice 內重複細節使用 InstancedMesh 或共用幾何，保留 electricalBody、electrical、controlPanel 與端子座標。
- 影響：第二段電盤元件與端子數量較多的展示站。

### 固定 cable 依直線與圓角分配管狀分段
- 提出：ServerMigration（2026-12-23，3D工作室代理自動登記，待主 session 判斷）
- 現象：cable() 對兩點直線及短接線一律使用 TubeGeometry(64,8)，每條線 1024 面，線槽內雙色束線亦相同；全長等距降採樣又可能切掉短圓角。
- 暫代：web/js/electrical-detail.js refineElectricalDetails 沿原 CurvePath 逐段取樣，直線 1 段、圓角 8 段，保持原半徑、端點及 cable 檢查點列；線夾與線套不投射陰影。
- 期望介面：cable({segments:'adaptive',cornerTolerance}) 依路徑曲率選截面，保留轉角及既有檢查資料；可選小件 castShadow。
- 影響：含多條外露短線、線槽內束線與電盤接線的第二段展示站。

### batchScene 排除逐格變形幾何或同步其頂點
- 提出：ServerMigration（2026-12-23，3D工作室代理自動登記，待主 session 判斷）
- 現象：batchScene 目前只同步矩陣與可見性，carrier-cable 每格改寫同一份 BufferGeometry，合併後仍是建批次時的頂點。
- 暫代：web/js/electrical-detail.js preserveDeformingMeshes 只在網頁端替 deforming 網格設定空的 onBeforeRender，利用 core 現有不合併自訂回呼的規則保留原線芯繪製。
- 期望介面：batchScene 原生略過 userData.deforming／DynamicDrawUsage，或提供 exclude(object)；若要合併變形物件，需同步頂點版本。
- 影響：有拖鏈線芯、懸垂線或其他逐格更新頂點的站。

### batchScene 提供逐物件視錐剔除選項
- 提出：ServerMigration（2026-12-23，3D工作室代理自動登記，待主 session 判斷）
- 現象：batchScene 預設 perObjectFrustumCulled=false，主畫面近拍及相機子畫面也送出畫面外的整站幾何；本站同一版效能量測啟用剔除後，最大三角面由 982750 降至 572278。
- 暫代：web/js/main.js 在 batchScene 後對 batch.root.children 設 perObjectFrustumCulled=true；沿用 Three.js 原生剔除，不另外合併網格。
- 期望介面：batchScene(scene, { perObjectFrustumCulled: true })，保留現有模式供 CPU／GPU 取捨，並覆蓋子畫面與陰影視錐。
- 影響：大型場景同時顯示近拍主畫面與窄視野相機的展示站。

### controlPanel 支援可設定端子數量
- 提出：ServerMigration（2026-12-23，3D工作室代理登記）
- 現象：core controlPanel 固定建立 12 個端子，本站核准提案有 13 個穿板接頭，不能將第 13 條束線接回第一個入口。
- 暫代：web/js/electrical.js createElectrical 在既有 DIN rail 加 terminal 13、terminal entry 13，並追加 panel.ports；每個 G 對應獨立 X1 端子。
- 期望介面：controlPanel({terminalCount,terminalPitch}) 自動產生對應數量的幾何與 ports，原預設維持 12。
- 影響：進線數量較多、需逐孔對應端子的大型設備。

### carrier 的變形線芯要標記 deforming
- 提出：ServerMigration（2026-12-23，3D工作室代理登記）
- 現象：carrier-cable 每格覆寫 BufferGeometry 頂點，但 scene 的 OBB 與 localSamples 沿用初始快取。CH2 在 50 s 的回報仍使用初始外框，誤指移動固定板穿過線芯。
- 暫代：web/js/electrical.js 僅為 routingHardware=carrier-cable 加 deforming，依 scene 既有契約交給 verify.cables；鏈節、端座及所有機構仍保留原檢查。
- 期望介面：carrier() 建立線芯時設定 userData.deforming=true，並提供動態幾何間隙複核。
- 影響：使用 core carrier 的升降、地軌與夾具拖鏈站。

### NACHI SRA166 的動力學參數（verify.dynamics 內建型號）
- 提出：ServerMigration（2026-12-23，3D工作室代理登記）
- 現象：physics.json 的「手臂扭矩」標 use:true；core/robot/dynamics 只有 denso-vs068，SRA166 沒有連桿質量與慣量，verify.dynamics 只能略過（快速檢查列在「略過的物理與工程計算」）
- 暫代：layoutChecks 用手腕靜態力矩×動態係數 1.3 檢查 J5／J6（84%／86%），關節扭矩在提案寫「待原廠確認」
- 期望介面：core/robot/dynamics/nachi-sra166.js（和 denso-vs068 同格式），verify/dynamics.mjs 的 SPECS 加 'nachi-sra166'；站端用 verify.dynamics = { arms: [{ spec: 'nachi-sra166', payload: { mass: 90.6, com: [359, -366.5, 0] }, sample }] }
- 影響：用 SRA166（與同系列大負載 NACHI）的站

### 機架式伺服器、19 吋機櫃（含三段滑軌）、層架台車的共用模型
- 提出：ServerMigration（2026-12-23，3D工作室代理登記）
- 現象：本站的伺服器（1U／2U、前面板把手、藍色拉扣、內軌）、機櫃（Type A／B、18 層、中軌伸縮與前端勾片）、無動力層架台車都在站內自己畫（web/js/server.js、rack.js、cell.js createCart）
- 暫代：站內暫代：server.js（createServer）、rack.js（createRack，中軌伸出量 set({ ext })）、cell.js（createCart）
- 期望介面：core/models：rackServer.create({ u: 1|2, width, length, handle, latch }) 回傳 set({ handle, latch })；rack19.create({ width, depth, height, levels, rails: 'three-stage' }) 回傳 set({ ext: { [層]: mm } })；shelfCart.create({ levels, pitch, first })
- 影響：資料中心相關的上下架、測試、搬運站

### 重載手臂地軌（第 7 軸）與套疊式伸縮梁的共用模型
- 提出：ServerMigration（2026-12-23，3D工作室代理登記）
- 現象：SRA166 站在 1.3 m 地軌上：底座、導軌、拖鏈、外部軸伺服都在 robot.js 自己畫；夾具的三段套疊支撐梁、A 站兩段伸縮薄拉板也是站內自己畫
- 暫代：robot.js 的 'robot rail' 群組（導軌標 userData.guide、滑座標 userData.on）；伸縮梁用 guide／on 讓套疊段不互相報干涉
- 期望介面：core/models：robotTrack.create({ length, carriage: [w, d], cableChain: true }) 回傳 set({ pos })；telescopic.create({ stages: 3, retracted, extended, section }) 回傳 set({ ext: 0～1 })
- 影響：大型手臂走地軌、夾具或治具有伸縮支撐的站

### core/physics 輸送帶速度可以隨時間變化（分區啟停）
- 提出：ServerMigration（2026-12-23，3D工作室代理登記）
- 現象：物料流要模擬「B1 空才送、到止擋後該區滾筒停止」的分區控制；conveyors 的 speed 只能是定值，伺服器停在止擋前會被滾筒一直推著，靜止約 2 s 後 Rapier 讓它休眠，止擋放行也不會再被帶動
- 暫代：B1 停留時間縮短到 0.9 s（不影響撞擊、間距與輸送時間的結果）；止擋放行時同時下降並往前退開（只往下抽會沿用舊接觸點）
- 期望介面：conveyors: [{ …, speed: number | t => number }]；速度改變時喚醒接觸到的物體
- 影響：有分區輸送、累積式輸送線的站

### FANUC 兩支手臂模型改用共用的 `robot/offset-solver.js`
- 提出：主 session（2026-12-23，加 NACHI SRA166 時）
- 暫代：`fanuc-r2000ic.js`、`fanuc-m710ic.js` 各自留一份幾乎相同的 `createSolver`
- 期望介面：兩支模型都呼叫 `offsetSolver({ root, j, q, apply, K, limits, options })`；換之前先用 `scene-dump` 確認 ChemicalTankWashing、SolarDismantling 的關節角逐位元相同
- 影響：之後新增的大型六軸手臂

### 電控展示批次保留選取代理、連線高亮與原始工程幾何
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：batchStatic 會移除原網格，無法直接保留 electricalBody 選取與元件階層；cable 固定使用 64×8 分段，長直線仍有冗餘環。升降拖鏈停住時 set 仍逐格重建線材與鏈節。
- 暫代：web/js/electrical-batch.js 的 batchElectrical／compactTube 僅在 prepareDisplay 合併靜態電控與固定線材，保留原物件作選取代理、完整 userData 與工程幾何，連線使用原材質維持高亮；electrical.js 只在升降座標改變時呼叫 lift.set。
- 期望介面：batchElectricalDisplay(root, { preserveSources: true, exclude, anchors }) 回傳來源頂點範圍與可釋放的展示批次；cable 提供保持輪廓的直線簡化或 segments 選項；carrier.set 在座標未變且參數不變時重用結果。
- 影響：所有第二段含電盤背板、端子、線槽、銘牌、線材及電控檢視器的站。
- 相關：下方「`cable()` 的管子分段依長度」（同一個 `cable` 分段參數，一個要加密轉角、一個要減少長直線的段數，要一起設計）。

### 檢視器提供相機顯示與電控元件選取 API
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：待機相機長時間遮住主畫面；電盤總覽沿用遠端接線盒選取時，穿透標記容易被誤認成櫃內元件。目前只能透過共用 DOM 控制顯示與選取。
- 暫代：web/js/main.js 的 render 以 showPip 控制取像時自動展開，手動操作優先；setView 在電盤總覽把選單設回 QS1，元件特寫保留選取。
- 期望介面：workspace.setCameraVisible(boolean)、onCameraVisibilityChange；electricalInspector.selectById(id)、overview()，與選單及標記同步。
- 影響：所有使用相機子畫面及電控檢視器的第二段展示站。

### cabinetShell 支援指定雙門及低層板控制器接線
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：600 mm 櫃需要雙門；controllerLeads 的側線在 RC8A 左緣內，低層板布置會穿過機身。
- 暫代：web/js/electrical.js 建雙片可剖視門，RC1 線路沿機身外側與底部接端子，並保留 electricalWire 檢查。
- 期望介面：cabinetShell({doors:2})；controllerLeads 可指定 sideClearance、terminal 與 servicePlane。
- 影響：600 mm 狹窄電盤、櫃底放 RC8A 或 UPS 的站。

### 新模型：伺服旋轉台（中空旋轉平台）
- 提出：MilitaryGradePC（2026-12-16，修訂方案 v2）、BarrelLidProcessing（2026-12-20，3D工作室代理自動登記）
- 現象：MilitaryGradePC 轉托盤取像；BarrelLidProcessing 桶蓋每孔轉到手臂側 ±25° 扇區，治具下方要留淨空給向下穿出的接管與背光盤（中空、≥ 300 kg 負載）
- 暫代：`project-site/MilitaryGradePC/web/js/v2/cell.js` 的 `createNest`（座台、旋轉平台本體與馬達、轉盤、托盤支柱；`set(theta)`）；`project-site/BarrelLidProcessing/web/js/cell.js` 用圓柱與方塊暫代本體與轉盤，轉角由排程的 turn 值驅動
- 期望介面：`rotaryTable.create({ r, height, plate: [w, d], motor: 'side'|'below', hollow, bore, load })` ＋ `set({ angle })`，`root.userData.partRef` 可標元件編號
- 影響：轉動工件取像、分度組裝或加工的站（AOI、鎖付、點膠、大工件分度加工與焊接）
### 新模型：ATC 電主軸（含可縮回吸屑罩）與 ATC 刀座、對刀器
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：錐面與切平要換倒角刀與平刀，換刀時吸屑罩要讓開刀座
- 暫代：web/js/tools.js 的 spindleTool、cutter、createToolRack 暫代：主軸本體、散熱鰭片、吸屑罩群組（set({ hood }) 縮回 60 mm）、6 位刀座與對刀器
- 期望介面：spindle.create({ power, rpm, hood: true }) → { root, set({ spin, hood }) }；atcRack.create({ slots, pitch }) → { root, slots[] }；toolSetter.create()
- 影響：手臂加工（去毛邊、倒角、修平）類案子

### 新模型：手臂快換工具架（前開式導軌停放位）與快換盤
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：單臂換 4 支工具，停放位要能水平推入、拉出，避免手臂伸到又高又近、J5 到不了的位置
- 暫代：web/js/tools.js 的 createToolRack 與 base() 暫代：後立柱＋懸臂導軌、前立柱降到 760；快換盤用圓柱暫代
- 期望介面：toolRack.create({ slots: [{ x, yaw }], railLength, height, frontOpen: true }) → { root, slotPose(k) }；toolChanger.create({ payload }) → { armSide, toolSide }
- 影響：所有多工具單臂案子；slotPose 可以直接給路徑規劃用

### 新模型：熱風焊條焊槍（送條機、下壓滑靴、紅外線測溫）
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：PFA/PTFE 接管與襯板環焊用熱風焊條，焊槍要帶送條機與下壓滑靴
- 暫代：web/js/tools.js 的 weldTool 用方塊與圓柱暫代，熱風用效果錐面
- 期望介面：hotAirWelder.create({ angle, rodD }) → { root, tcp, inlet, set({ heat, force }) }
- 影響：塑膠焊接（PP、PVDF、PFA）類案子

### 新模型：背光盤、渦電流感測器、XY 浮動頭、集塵機、管束平衡器吊桿
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：背光找 SUS 管孔中心、渦電流量 SUS 面、插管被動浮動、切削集塵、焊槍管束吊掛都是本站用到但 core 沒有的元件
- 暫代：web/js/cell.js（背光盤、集塵機）、tools.js（渦電流探頭、浮動頭）、hose.js（平衡器吊桿）以基本幾何暫代，BOM 列為新元件
- 期望介面：backlight.create({ w, d }) → { root, set({ on }) }；eddySensor.create({ d }) → { root }；floatHead.create({ d, stroke }) → { root }；dustCollector.create({ flow }) → { root, inlet }；balancerBoom.create({ h, reach }) → { root, hook }
- 影響：視覺定位、量測、組裝與加工站常用

### DENSO VM-60B1 補動力學參數
- 提出：BarrelLidProcessing（2026-12-20，3D工作室代理自動登記，待主 session 判斷）
- 現象：負載 6.9 kg（主軸工具）在 1298 mm 臂長下要算各軸扭矩；目前 VM-60B1 沒有連桿質量與慣量，扭矩計算只能不做
- 暫代：project.js 只算負載率（質量 ÷ 額定 13 kg、重心距離）放進 layoutChecks；verify.dynamics 不宣告
- 期望介面：createVM60B1() 回傳的 arm 帶 dynamics: { links: [{ mass, com, inertia }], motorTorque, gear }，可給 core/robot 的扭矩計算用
- 影響：所有用 VM-60B1 的站都能做扭矩與加減速檢查

### 截圖與 UI 檢查支援網址參數（情境）
- 提出：MilitaryGradePC（2026-12-16，v2 情境用 `?layout=v2` 切換）
- 現象：`snap.mjs`、`shots.mjs`、`ui-check.mjs` 固定開 `/<站>/?pause`；`project.json` 的 `variants` 只給 Node 端的檢查用，網頁的情境畫面沒有工具拍
- 暫代：手動用暫存腳本（複製 `snap.mjs`、網址加 `&layout=v2`）
- 已有的部分（2026-12-20 核對）：`ui-check.mjs` 認得 `project.json` 的 `ui.params`（單一固定字串）；`scene-dump.mjs` 認得 `variants`；`snap.mjs`、`shots.mjs` 仍寫死 `?pause`
- 期望介面：三個工具加 `--query layout=v2`；或 `project.json` 的 `variants[].query`，`shots.mjs` 不指定時把每個情境都拍一輪
- 影響：有方案切換或 SKU 情境的站（MilitaryGradePC、StatorHeightMeasurement 的量測方案、ParkingEMS 的場型）

### 網狀護欄（安全圍籬）的共用模型
- 提出：RobotArmPressSSD（2026-12-09）
- 暫代：`project-site/RobotArmPressSSD/web/js/cell.js` 的 `createFence`（60 方立柱＋腳座、上下橫框、40 mm 網目格線貼圖的網片、前側雙片橫向滑門＋上軌與門互鎖、側邊輸送通過的開口框）
- 期望介面：`safetyFence.create({ path: [[x, z]…], closed, height, post, mesh, gaps: [{ at, width, y }], doors: [{ at, width, type: 'slide2'｜'slide'｜'hinge' }] })`（`@core/models/`，網片用共用貼圖材質；`set({ door })` 開關門）
- 影響：ChemicalTankWashing（`line.js` 的 `fencePath`）、MilitaryGradePC（後側圍籬與光柵）都在站內自己畫；元件庫 P-00083

### 點雷射位移感測器（可斜裝）與離子風棒的共用模型
- 提出：shutter assembly（2026-11-30）
- 暫代：`project-site/shutter assembly/web/js/cell.js` 的 `createCell`：`thickness-sensor`（座＋斜裝感測頭 24 × 30 × 20、投光／受光窗）、`ion-bar-A`／`ion-bar-B`（立柱＋16 × 22 × 200 風棒、一排噴針）
- 期望介面：`displacementSensor.create({ size, tilt, window })`（`@core/models/sensors.js`，原點在安裝面、量測方向可設）；`ionizerBar.create({ length, posts, emitters })`（`@core/models/equipment.js`，與現有 `ionizer` 同類）
- 影響：DRAM-Inspection（P-00281 雷射位移計 ×4）、WorkpieceMeasurement 的測厚、其他薄片或靜電敏感料件的取放站

### HSR065 花鍵軸限位環與馬達蓋頂面在下降量約 106 mm 時同高
- 提出：DRAM-Inspection（2026-11-26）
- 現象：`core/models/robots/denso-hsr065.js` 的限位環頂面在 `270.8 − d3`、J3／J4 馬達蓋頂面在 164.5（相對 J2 群組），d3 ≈ 106.3 mm 時兩個面重合；重合面檢查剛好取樣到下降中的那一刻就會報閃爍
- 暫代：`project-site/DRAM-Inspection/web/js/project.js` 的 `verify.skip` 排除限位環與花鍵軸（`robot.arm.shaft.children[0..1]`；花鍵軸頂面在 d3 ≈ 105.5 mm 時也和馬達蓋頂面同高）
- 期望介面：模型把限位環改高或改小（例如頂面再高 1 mm，或半徑小於馬達蓋開孔），各站移除 skip
- 影響：所有用 HSR065 的站（DRAM-Inspection、RecycleSorter、StatorHeightMeasurement、shutter assembly）

### bom 盤點：裝在別的共用模型裡的共用模型不列入（例如手臂工具上的氣動滑台）
- 提出：DRAM-Inspection（2026-11-26）
- 現象：`core/verify/bom.mjs` 的 `sceneInventory` 遇到祖先有 `coreModel` 就跳過；SCARA 工具上的氣動滑台（雙頭切換）與鎖附 X 軸滑座上的壓持滑台都沒算到，成本表列 P-00210 時 strict 站會報「場景裡沒有」
- 暫代：成本表不單列 P-00210，併進自製件（取放頭、鎖附模組本體）的規格說明
- 期望介面：站掛到別的模型可動子群組（`coreModelPart`）或站自己群組底下的模型照常盤點；或 `userData.bomCount = true` 強制列入
- 影響：手臂工具上裝共用模型的站（shutter assembly 的滑台、MotorBodyAOI-2nd 的推料軸）

### Tray 盤、吹送式螺絲供料機、FFU 的共用模型
- 提出：DRAM-Inspection（2026-11-26）
- 暫代：`project-site/DRAM-Inspection/web/js/parts.js` 的 `createTray`（8 格、支撐環）；`machine.js` 鎖附頭上的螺絲供料箱與取釘座、`buildFrame` 的 FFU 箱體
- 期望介面：`jedecTray.create({ rows, cols, pitch })`、`screwFeeder.create({ type: 'blow'|'present' })`、`ffu.create({ w, d })`
- 影響：電子組裝、潔淨室類的站

### variants 的 bom 檢查：方案比較型情境各自的成本表（或略過）
- 提出：MotorBodyAOI-2nd（2026-11-22）
- 暫代：手臂持件方案沒有放進 `project.json` 的 `variants`（core 的 bom 檢查會拿站的同一份成本表比對，strict 站必定不通過）；改由站內 `tools/verify-arm.mjs` 直接呼叫 `verifyScene`、`verifyDeterminism`，並把方案寫成 `createProject({ plan: 'arm' })`、網頁 `?plan=arm`
- 期望介面：`project.json` 的 `variants[].bom` 可給 `false`（不比，寫原因）或另一份成本表的站內路徑；`scene-dump`、`shots` 也能指定 variant 的網址參數
- 影響：有多方案評估的站（TeflonWelding 的 A2／B／C、ParkingEMS 的三種場型、StatorHeightMeasurement 的四種量測方案）

### 晶圓載台：θ 微調台＋真空吸盤
- 提出：WaferInspection（2026-11-14）
- 暫代：`project-site/WaferInspection/web/js/machine.js` 的 `theta stage`、`vacuum chuck`（多孔陶瓷＋鋁環）
- 期望介面：`waferChuck.create({ diameter, thetaRange })`，回傳可轉的 rotor 群組與晶圓安裝面高度
- 影響：之後的半導體或面板類站

### optics：固定倍率物鏡的 NA 景深，以及晶圓／圖案化表面的適用範圍標示
- 提出：WaferInspection（2026-11-14）
- 現象：`optics.js` 的鏡頭只有薄透鏡或固定倍率（遠心），景深用 F 值近似；晶圓這類顯微取像通常給 NA。L2 的材質沒有拋光矽或圖案化表面，站只能借用「鏡面金屬」判斷明暗場，並在畫面上自行說明不能預測薄膜干涉、圖案繞射與缺陷散射。
- 暫代：`project-site/WaferInspection/web/js/budget.js` 用 `{ type: '遠心', magnification, fNumber }` 與 `鏡面金屬`，結果旁邊加警示
- 期望介面：`lens.na`（DOF ≈ λ/NA² + 像素項）；`MATERIALS` 加「拋光矽」並在結果列加 `applicability` 說明（哪些現象不在模型內）
- 影響：AOI 類的站、studio 的光學工作台

### 停拍掃描取像時序（移動、停穩、曝光、相機緩衝、介面傳輸、並行處理）
- 提出：WaferInspection（2026-11-14）
- 暫代：`project-site/WaferInspection/web/js/sequence.js` 的 `buildSchedule`（梯形速度、緩衝滿時等待、處理執行緒池，同一份時序給動畫與週期估算）
- 期望介面：`core/anim` 或 `core/optics` 提供 `stopAndGo({ positions, motion, camera, interface, processing })` → 每個位置的曝光、傳輸、處理時間與關鍵路徑分項
- 影響：多視野拼接的 AOI 站

### `cable()` 的管子分段依長度
- 提出：RecycleSorter（2026-11-08）
- 現象：`electrical/cable-routing.js` 的 `cable()` 管子固定 64 段，幾公尺長的線每段 40～60 mm，轉角被弦切進內側 10～20 mm；並排 9 mm 的一束線在彎道互相穿過，加大間距也沒用。
- 暫代：`project-site/RecycleSorter/web/js/electrical-details.js` 的 `fineCable()`（沿同一條中心線重建管子，每段 ≤ 6 mm；線夾、端子、`userData.cable` 不動）
- 期望介面：`cable(…, { segmentLength = 6 })`，分段數 `ceil(長度 ÷ segmentLength)`；或只在轉角附近加密（頂點數對手機幀率的影響要量）
- 影響：所有有配線的站（外觀與 scene 結果都會變，要跑全站截圖與 scene）
- 相關：上方「電控展示批次保留選取代理…」（BarrelLidProcessing 要的是長直線少分段）。

### scene 干涉檢查：放行規則還有的漏洞（穿插存在、檢查 0 筆）
- 提出：ServerMigration 審查（2026-12-23，core 1.47.0 之後；每一項都用最小場景重現並經第二人複核）
- 有實站穿插被蓋掉的（優先）：
  1. **移動件掛在大容器群組**（`cell`、`machine`、`lab`）底下，或共用模型（`coreModel`）放在容器裡：`hostOf` 落到容器，對容器內所有固定件放行，strict 站也不報。17 站是這種寫法。實例：ServerMigration 的擋塊與滾筒、關把手撥桿與推板；ChemicalTankWashing 開蓋橫樑與立柱（t 299～303 s）；酸鹼滴定吸頭穿過檯面（t 186.5 s）；ParkingEMS 兩個櫃基座。
  2. **關節只用 60 個時刻探測**：片長 240 s 以上時，1～2 s 的伸出縮回多半不會被認成移動件。ParkingEMS 改 400 點後多出 5 筆（變流器外殼對充電樁 142 mm）。
  3. **曲面件穿過 4 mm 以下的薄板**：板側判定用「半厚 − 2 mm」，恆為否。實例：MotorBodyAOI-1st 的環形燈切進左側護板 4×10×57 mm。
  4. **同模組、分屬兩個不同模型實例的固定件不比，也沒有提示**：DRAM-Inspection 電磁閥互疊 34 mm（中心距 26、寬 60）、MotorBodyAOI-2nd 兩段輸送機腳柱 40 mm、StatorHeightMeasurement 擋塊與滾筒 23 mm。
- 目前沒有實站受影響的：以中心對稱伸縮的圓柱被當成自轉件（只用 t＝0 的大小比）；多支軸共用預設導軌 id；五金 `support` 不分長度整類放行；大片 `PlaneGeometry` 與兩個 `openEnded` 圓筒互撞；同一會動載台上的兩台設備互穿；容器裡的伸縮件對同容器移動件放行。
- 暫代：主 session 用偵測腳本逐站找（條件：只靠安裝關係放行、第一次同時看得到時沒碰、之後才穿插）；ServerMigration 三種機型 25 秒，沒有誤報到真正的安裝面
- 期望：
  - 第 1 項用上述條件記到 `unhosted`（strict 擋、舊站警告）；第 4 項先只警告。
  - 探測時刻和動態取樣相同，比對矩陣加 1e-6 容差（不加的話 WorkpieceMeasurement 會多出浮點誤差造成的假關節）。
  - 薄板在板中面取格點；伸縮件不算自轉件；結果列出略過的 InstancedMesh 數量。
  - 先量全部站，再決定各站修正順序；strict 站（DRAM-Inspection、MotorBodyAOI-1st、MotorBodyAOI-2nd）要先修站再擋。
- 影響：所有站（只會多報，不影響外觀）

### scene 干涉檢查：InstancedMesh 不檢查、薄板可能落在取樣點之間
- 提出：MilitaryGradePC（2026-11-08，修 S1 相機線時看到）
- 現象：`verify/scene.mjs` 只收一般網格，拖鏈的鏈節（`carrier` 用 InstancedMesh）完全不在檢查範圍；相機線原本垂直穿過下層鏈也沒被抓到。另外沿邊取樣每 20 mm 一點，8 mm 的薄導板剛好落在兩點之間時，線材斜穿過它也會漏（雙方都沒有取樣點在對方體內）。
- 暫代：站已改線路避開，沒有靠檢查；PanelFOUP（2026-12-24）的重複五金在 `headless` 時改成一般網格（`web/js/trim.js` 的 `expandRepeats`），網頁仍用實例
- 期望：InstancedMesh 逐個實例展開成有向包圍盒（數量多時只取外框）；薄件（任一邊 < 取樣間距）改用線段對方塊的相交測試，或取樣間距依對方最薄的邊縮小
- 影響：所有用拖鏈、InstancedMesh 陣列（光伏板、料件）的站

### ABB OmniCore C30 控制器與 DSQC I/O 的電控元件外觀
- 提出：core 1.10.0 整合（2026-10-05，RecycleSorter 的既有分選站；已拍板不做成 `core/models`，因為它們是電控元件）
- 暫代：`project-site/RecycleSorter/web/js/frontline.js` 的 `abbDevice()` 與其後的 DSQC 2000（`CTM1`）、OmniCore C30（`ABB1`）兩段在站內自己畫（`userData.electrical`、`electricalBody`；機身置中、轉 180° 朝門）。RC8A 用 core 的 `robotController()`，放進 `electrical.js` 轉 180° 的安裝座 `RC1 安裝座`
- 期望介面：`core/electrical/electrical-components.js` 的 `robotController`（目前只有 RC8A 與 `crc: true` 的 CRC9M 兩種外形）加 ABB OmniCore C30 的外觀與朝向參數，`electricalDevice` 加 DSQC 類 I/O 擴充模組的外觀；原點與朝向照 core 的慣例（背面在 z = 0、正面朝本地 +Z）
- 影響：之後用 ABB 手臂的站都會用到。電控檢視器的「聚焦元件」已在 1.20.4 改成依元件朝向取景，轉 180° 的元件不必再翻面暫代

### 長方形棧板與木棧板
- 提出：SolarDismantling（2026-10-07）
- 現象：`pallet`（`core/models/transport-handling.js`）只有正方形塑膠棧板（`size` 單一邊長，上板與底樑沿 Z 的長度都用它）；太陽能板要 1100×1750 的長方形棧板，叉車從長邊進叉
- 暫代：`project-site/SolarDismantling/web/js/cell.js` 的 `woodPallet()`（上板＋三支沿 X 的底樑，木色材質）
- 期望介面：`pallet.create({ size: [寬, 長], runnerAxis: 'x'|'z', material: 'wood'|'plastic' })`，`size` 給單一數值時維持現狀
- 影響：之後放板材、長件的站

### FANUC R-2000iC 模型支援底座旋轉
- 提出：SolarDismantling（2026-10-07）
- 現象：`core/models/robots/fanuc-m710ic.js`（1.14.0 新增）的逆解初始解在底座座標計算，root 可以繞 Y 旋轉，用來把 J1 的 ±180° 分界轉到不需要經過的方向；`core/models/robots/fanuc-r2000ic.js` 仍假設 root 不旋轉（`createArm` 註解寫明不可旋轉，`seeds()` 直接用世界座標減 root 位置）
- 期望：R-2000iC 的 `seeds()` 照 M-710iC 的寫法改成底座座標（目前用 R-2000iC 的化學桶清洗線、輪框吊掛線都沒有轉 root，要用基準截圖與場景傾印確認畫面不變）
- 影響：之後用 R-2000iC 且需要轉向的站

### 吊掛輸送線（I 型鋼軌道＋吊鉤）與鋁合金輪框模型
- 提出：WheelHangingAutomaticLine（2026-10-12）
- 現象：core 只有地面輸送（滾筒、皮帶）；吊掛線的軌道、支架、台車與 C 型吊鉤，以及參數化的鋁合金輪框（輪圈旋轉體、輪轂中心孔與螺栓孔、輪輻、切削面材質）都在站內自己畫
- 暫代：`project-site/WheelHangingAutomaticLine/web/js/line.js`（軌道、支架、`createHook`、吊鉤循環排列 `hookX`）、`web/js/wheel.js`（`createWheel(spec)`）
- 期望介面：`overheadConveyor.create({ length, railY, hooks: { pitch, shape }, supports })` ＋ `set({ s })`；`wheel.create({ od, w, bore, pcd, lugs, spokes, hub, finish })`
- 影響：之後有吊掛線、輪框或圓盤件搬運的站

### 手臂搭載雙眼相機頭（兩台相機＋基線樑＋選配投影器）
- 提出：WheelHangingAutomaticLine（2026-10-12）
- 現象：用兩個 `visionCamera` 加碳纖維樑、濾鏡座、投影器在站內組；視野錐（視野錐體效果）也是站內畫
- 暫代：`project-site/WheelHangingAutomaticLine/web/js/robot.js`「雙眼相機」一段
- 期望介面：`stereoHead.create({ baseline, focal, sensor, tilt, filters, projector })`，回傳左右相機與 `setFov(dist)`
- 影響：之後手眼立體視覺的站

### 停車場與能源設備模型（電動車、充電樁、儲能櫃、配電盤、光電車棚、柵欄機、車載吊車）
- 提出：ParkingEMS（2026-10-14）
- 現象：core 沒有室外與能源類設備；電動車（含充電口）、背景停放車輛（InstancedMesh）、AC 壁掛／立柱與 DC 快充樁、室外儲能櫃、低壓配電盤、受電變壓器、PV 逆變器、柵欄機、車牌辨識相機、繳費機、路燈、電桿、施工圍籬、伸縮臂車載吊車、T 型雙懸臂光電車棚都在站內畫
- 暫代：`project-site/ParkingEMS/web/js/models.js`（全部）、`web/js/lot.js`（停車場鋪面與標線、建物、植栽）
- 外觀與動作暫代補充（2026-10-14）：本站 `vehicles.js` 的曲面車體／開門、`surfaces.js` 的戶外材質、`site-details.js` 的植栽／立面、`outdoor-lighting.js` 的日夜天空，以及 `operator.js` 固定骨長與 `charging-cable.js` 的兩端固定下垂線。尚未提升為 core API；抽出時需保留幾何、倒序與場景回歸。
- 寫實渲染暫代補充（2026-10-14）：`cinematic-assets.js` 封裝 PBR／HDRI 的同源載入與可見降級；原本的 `cinematic-renderer.js`（HDR 接觸遮蔽與亮部擴散）2026-12-23 換用 core 畫質分級時已移除。抽入 core 前需保留多相機子畫面、手機模式、缺檔處理與全部站的基準回歸；來源授權清單在本站 `web/assets/`。
- core 已有的（1.20.2，本站尚未換用）：太陽能板 `pvModule`／`pvArray`、組串式變流器 `stringInverter`（`core/models/pv.js`）
- 期望介面：`evCharger.create({ type: 'AC'|'DC', kw, mount })` ＋ `set(state)`／`screen`；`bess.create({ kw, kwh, size })`；`carport.create({ cols, mod, nx, ny, tilt })`；`truckCrane.create({ boom, scale })` ＋ `aim(hook)`；`car.create({ color })` ＋ `portWorld(side)`
- 影響：之後的能源、停車、室外工地類展示

### 桶裝填裝頭（灌裝槍＋鎖蓋頭換位）
- 提出：ChemicalTankWashing（2026-10-31）
- 暫代：`project-site/ChemicalTankWashing/web/js/filling.js` 的填裝頭（每位一組：換位橫樑、台車、灌裝槍升降、2"／3/4" 伺服鎖付頭，鎖付頭用 core 的 `nutrunner`）
- 期望介面：`core/models/equipment-process.js` 的 `drumFillHead.create({ shift, bungR })`，`set({ e, sx, cy, spin })`（灌裝槍插入量、換位、鎖蓋頭下降、套筒轉數）
- 影響：其他桶裝、IBC 填裝的站

### 製程配管元件：2 通電磁閥、卡套球閥、安全閥、比例閥、數位壓力計、熱電偶頭、MFC、配管流動光點
- 提出：AluminumHydrogen（2026-11-29）
- 現象：core 的 `solenoid-valve` 是氣動閥島用的小方塊、`valve` 是箱形示意，沒有製程管路用的閥件與儀表；`shapes.js` 的 `pipe` 只能直角折線、流動是貼圖
- 暫代：`project-site/AluminumHydrogen/web/js/parts.js`（`solenoidValve2`（線圈＋DIN 接頭＋LED）、`ballValve`（把手開關）、`reliefValve`、`propValve`（致動器＋開度指示）、`thermocouple`、`digitalGauge`（liveScreen 數值）、`pipeRun`（圓角折線 TubeGeometry）、`flowDots`（沿路徑移動的發光短段，InstancedMesh、位置只由時間決定））；MFC 在 `plant.js`
- 期望介面：`processValve.create({ type: 'solenoid'|'ball'|'relief'|'proportional', size })` ＋ `set(open)`；`digitalGauge.create({ unit })` ＋ `set(value)`；`pipeRun(parent, points, { r, bend })` ＋ `flowDots(path, { color })` ＋ `set(t, on, { speed })`
- 影響：之後有化學、氣體、水處理管路的站（ChemicalTankWashing 也有類似配管）

### 壓力容器（快開蓋、水冷套、錐底）、IBC 1000 L 桶、蠕動泵、19 吋機櫃與機架式設備
- 提出：AluminumHydrogen（2026-11-29）
- 暫代：`web/js/reactor.js`（卡榫式快開蓋：鎖環 8 爪＋耳軸氣缸、往後翻的槽蓋、水冷套與加熱包、PTFE 液位管與光學液位開關、透視槽體與水位／氣泡）、`web/js/outside.js`（`createIbc`：棧板、框籠、HDPE 內桶、液位）、`web/js/plant.js`（蠕動泵：轉子依時間累計轉角）、`web/js/power.js`（19 吋機櫃、燃料電池模組 AGS-5000、IT8010 電子負載、機架式電池與匯流排、雙風扇散熱水箱）
- 期望介面：`pressureVessel.create({ id, height, bottom: 'cone60'|'dish', jacket, closure: 'bayonet'|'bolted', nozzles })` ＋ `set({ level, lid, ring })`；`ibcTote.create()` ＋ `set({ level })`；`peristalticPump.create()` ＋ `set({ rot })`；`rack19.create({ units })`
- 影響：之後的製程設備、能源（燃料電池、儲能）類展示

### 手臂取像站的動作規劃、計時與光學模擬
- 提出：MotorBodyAOI-1st（2026-12-01，動作與光學檢查）
- 暫代：`web/js/project.js` 的 `planStation`（整站拍攝姿態 DP：psi、手臂與手腕分支、J6 等價角；端點＋路徑碰撞、|J5| 餘裕）、移動計時（型錄關節速度 70%＋加速度上限，S 曲線峰值 1.875 Δ/T、5.774 Δ/T²）、`chain`（直線移動的 IK 子點共用一條整段 S 曲線）、`trapEase`（飛拍梯形加減速）；`web/js/mesh-gap.js`（網格最小間隙）；`tools/motion-check.mjs`（關節速度、J5、可達、拍攝時與其他移動的間隙）；`tools/optics-sim.mjs`（STEP 網格射線渲染＋瑕疵灰階差與 CNR 判定）
- 已有的部分（core 1.24.0）：`core/robot/motion.js` 的 `sCurveTime`、`ptpTime`、`linTime`、`trapezoid`、`trapEase`（本站還沒換用，見 `PENDING.md`）
- 期望介面（還沒有的）：`@core/robot` 加 `moveTime(arm, from, to, { speedUse, accTime })` 與 `lineChain(arm, pts, opts)`，時間軸直接用；`@core/verify` 加 `meshGap(a, b)`；`@core/optics` 加瑕疵可辨識度模擬（輸入網格、相機、光源、瑕疵尺寸，輸出 ΔGL／CNR／像素數）
- 影響：所有手臂持件或手臂取像的站（MotorBodyAOI-2nd、MotorBodyAOI-1st、PlumbingFixtureInspection、WorkpieceMeasurement）；只限速度不限加速度時 dynamics 會抓到扭矩尖峰（本站 244%）


### scene 檢查：貼地示意件（管溝、地面標線、施工剖面）的標記
- 提出：ParkingEMS（2026-12-19，core 的 scene 檢查開始比對 t=0 隱藏、之後才出現的固定件之後）
- 暫代：`web/js/project.js` 的 verify allow：`trench cut section`（貼地 8 mm 的管溝示意帶）和落到地面的零件重疊時放行
- 期望介面：`userData.groundMark = true`：不參與干涉檢查，但保留重合面（閃爍）檢查
- 影響：有施工、配管、地面標線示意的站（ParkingEMS、AluminumHydrogen 的戶外段）

### scene 動態干涉的取樣間隔跟著動作速度調整（固定間隔漏掉短暫碰撞）
- 提出：BarrelLidProcessing（2026-12-20，主 session 審查時發現）
- 現象：`core/verify/scene.mjs` 的 `DT = max(0.05, total / 400)`，長動畫的間隔很大（BarrelLidProcessing 總長 432 s → 約 1.1 s）。第一段的換刀動作裡，主軸吸屑罩穿過停放板約 3.9 mm（OBB −24.8 mm），只持續一小段時間，剛好落在兩個取樣點之間，第一段檢查與三次審查都沒抓到；第二段插入 15 s 方向掃描讓時間軸平移後，取樣點才剛好落在碰撞上（scene 回報 73.7 s，−2.1 mm），站的 `review/m1-tool-path.md` 用 0.01 s 取樣確認是真碰撞。
- 暫代：站沒有暫代（避讓路徑改好後碰撞已消失），只能各站在 `verify.dt` 自己調小，全時間軸變慢。
- 期望介面：取樣時刻除了固定間隔，再加上 (1) 每個步驟（`steps`／事件）的起訖與中點；(2) 依移動件的速度細分：相鄰兩點之間移動件的位移超過 `tol`（或例如 10 mm）就在中間補點，最多細分到 0.01 s；或 `verify.dense: [{ from, to, dt }]` 讓站對換刀、插入等近距離動作加密。報告列出實際取樣數與最大間隔。
- 影響：所有長動畫、壓縮倍率高的站（換刀、插入、放回這類近距離動作），要基準截圖與全站 scene 檢查比對（加密後可能抓到新的碰撞）。

### 時間軸取樣的小陷阱（2026-12-19 巡檢各站時發現）
- 提出：AluminumHydrogen、ChemicalTankWashing、MotorBodyAOI-2nd（2026-12-19）
- 暫代：各站自己補（AluminumHydrogen 的 `setLamps` 列出全部燈節、ChemicalTankWashing 在 `draw()` 依 `player.playing` 補三色燈並 `invalidate`、MotorBodyAOI-2nd 補 `station`）
- 期望介面：`signalTower` 的 `setLamps(states, { exclusive: true })`（沒列的燈節熄；時間軸取樣時應該用這個）；`core/ui/player.js` 在播放／暫停切換時呼叫 `onChange` 或 `stage.invalidate()`（按需重繪的站）；`Track.add` 的 `action` 非空但沒有 `station` 時警告
- 影響：所有用三色燈、按需重繪或事件選單的站

### 接觸陰影（`core/ui/post.js`）的細部控制
- 提出：AluminumHydrogen、PCB-CopperAssembly、ParkingEMS（2026-12-23，新外觀第二、三批）
- 現象：密集細鰭片出現水波紋；零點幾 mm 的窄縫被壓成黑色（銅片孔壁）；中畫質半解析度時大平面變暗；半透明件在顯示色彩空間疊色，車窗反光比線性空間疊色平
- 暫代：鰭片材質標成透明、孔壁材質補自發光、厚度調小（ParkingEMS `ao.thickness` 160）
- 期望介面：材質 `userData.noAO`；半透明件可選在線性空間疊色；中畫質時調整偏移量
- 影響：所有用 `quality` 的站

### 新外觀各站自己補的小設定
- 提出：新外觀第二、三批各站（2026-12-23）
- 暫代：ParkingEMS 自訂各畫質的像素倍率與陰影尺寸（`fitTier`），並用空場景呼叫 `installShell` 只換介面；AluminumHydrogen 中畫質自己加大陰影 `normalBias`；AutomaticAcid-BaseTitration 自己限制製程相機的更新頻率；ChemicalTankWashing 自己避開網格材質在 `finishMaterials` 後殘留 `sceneLight`；PCB-CopperAssembly 自己關掉低不透明度材質的 `transmission`
- 期望介面：`createStage` 的 `tiers`（像素倍率、陰影尺寸）與 `onQuality`；`installShell({ sceneTheme: false })`；`renderCamera` 的更新間隔；`finishMaterials` 換成 alphaTest 時清掉 `sceneLight`；`dressScene` 對低不透明度加 `transmission` 的材質提出警告、可指定不倒角的物件
- 第四批補充（2026-12-23）：TeflonWelding 的透視桶身會在播放中改透明度，不能用 `sceneLight`，站內自己換色並在相機影像時換回；同站與 WaferInspection 自己調環境光方向或替晶圓換環境光；RobotArmPressSSD 的 `ao.radius` 全景與特寫要的值不同（希望可依視角距離調整）；shutter assembly 的多材質網格 `batchScene` 不合併（站內改用 InstancedMesh），播放子步重算全場景矩陣也由站內跳過；`installMovie` 的 `far` 預設 16 m，大場景片頭會被切掉（TeflonWelding、ParkingEMS 自己加大）；`.vision-summary` 與相機「標記」按鈕是 11 px
- 影響：之後要換新外觀或調效能的站
