# core：3D 自動化動畫共用框架

本庫 `project-site/` 底下每個有 `web/index.html` 的資料夾都是一個展示專案（studio 工作區則是 `projects/`）。共用的程式、three.js、檢查工具與建置都放在這裡，各專案直接引用，不複製。

**實作或修改一個站，先讀 [`SITE-RULES.md`](SITE-RULES.md)**（站實作規範：閱讀順序、開工步驟、實作規則、完成定義、新站的評估簡報）。本檔是 API 與工具的說明。

## 目錄

| 路徑 | 內容 |
|---|---|
| `vendor/` | three.js r187（`three.module.js`＋`three.core.js`，r171 起拆成兩個檔，`three.module.js` 以相對路徑引用 `three.core.js`）與 addons（含 3D Tiles 用的 GLTF、DRACO、KTX2、meshopt 解碼器，清單見 `vendor/addons/README.md`），全站只有這一份；`rapier/`：Rapier 決定性版 0.21.0（剛體動力學，WebAssembly 內嵌，只由 `physics/` 引用）；`mujoco/`：MuJoCo 4.0.0（手臂動力學，wasm 瘦身後 gzip 內嵌，只由 `robot/dynamics.js` 引用）；`3d-tiles-renderer/`：0.5.3（3D Tiles 串流載入，只由 `geo/tiles.js` 引用）；`laz-perf/`：0.0.7（LAZ 點雲解壓，只由 `geo/laz.js` 引用）。各資料夾的 README 記來源、版本與更新步驟 |
| `geom/` | `shapes.js`（統一形狀：block／blockBetween／cylinder／rod／tube／pipe／profile／rounded／bevelBox／screw／decal／plate／floorText／meshPanel 擴張網護板）、`materials.js`（共用材質表 MAT，含 `MAT.expandedMesh`）、`hardware.js`（倒角外殼、螺栓、腳座、馬達、感測器…）、`environment.js`（地面 `floor()`）、`finish.js`、`surfaces.js`、`perforated.js`、`obb.js`（有向包圍盒與間隙，檢查與網頁即時干涉共用，1.45.1）、`codec.js`（typed array ⇄ base64 字串：匯入的 CAD 網格、逐面資料存成 JS 模組，1.24.0） |
| `robot/` | `kinematics.js`：6 軸阻尼最小平方 IK（參數可調；`ik.solve(tcp, target, quat, iters, { near })` 解完把 J4、J6 這類連續旋轉軸平移整數圈到最接近 `near` 的等價解，環焊、繞圈點膠的 J6 不會跳一圈；同一套邏輯匯出 `unwrapToward(q, ref, limitsDeg)` 給排程規劃用；1.28.0）；`reach.js`：手臂可達檢查（IK 或工作空間包絡，回傳 layoutChecks 的列）；`dynamics.js`：MuJoCo 逆動力學（沿關節軌跡算各軸扭矩、負載的手腕力矩與慣量、對上限的比例，回傳 layoutChecks 的列；參數在 `dynamics/<手臂>.js`，目前有 VS-068，質量與扭矩上限是估計值）；`payload.js`：從 3D 工具模型估負載（`estimatePayload`、`combinePayloads`，給 `verify.dynamics` 用）；`motion.js`：移動計時（S 曲線 `sCurveTime`、點到點 `ptpTime`、直線 `linTime`、梯形 `trapezoid`／`trapEase`）與手臂標記 `tagArm`（core 手臂模型建立時寫入 `userData.robot`：關節、可動範圍、額定速度、`read()` 讀回目前關節值，給 `motion` 檢查用；1.24.0） |
| `models/` | 共用模型庫：每個模型有 `meta`（名稱、分類、可調參數、可動狀態、用法）與 `create(params) → { root, set(state) }`，在 `models/index.js` 登記；`models/parts.js`：`fromPart(元件編號)` 用元件庫的模型與參數建立並標 `partRef`、`tagPart`；目錄頁 `/core/catalog/` 可預覽、調參與搜尋。共 95 個，清單見下方「共用模型」 |
| `machine/` | 設計資料 `machine.json`：格式檢查、修改紀錄（套用、復原、版本衝突；1.29.0），以及編譯成場景與動作（`compileMachine`；1.31.0）；說明在 [`machine/README.md`](machine/README.md)，範例 `/core/examples/machine/` |
| `migrations/` | 各版共用模型的換用對照（各站把自己畫的零件換成共用模型時照著改）：`1.10.0-vision.md`、`1.10.0-motion.md`、`1.10.0-equipment.md`、`1.10.0-transport.md`；1.9.0 的對照表在 `MIGRATION.md` |
| `catalog/` | 模型目錄頁（發布在 Pages） |
| `anim/` | `sampling.js`：取樣時間（網頁與檢查共用，不依賴 three）；`cycle.js`：節拍分析（各站佔用、稼動率、瓶頸）；`track.js`：時間軌與時間軸（`createTimeline`、`Track`、`smooth`），狀態只由時間決定；`sequence.js`：單一手臂的步驟序列；`arrival.js`：手臂到位閘門（播放時等手臂到位、逾時故障） |
| `electrical/` | `cable-routing.js`（線材 `cable`、拖鏈 `carrier`、`solidMeshes`）、`electrical-cabinet.js`（電盤櫃、背板、穿板接頭）、`electrical-components.js`（電控元件、`component()` 元件表、`robotController`；ABB 等實物外形用 `look`／`model` 選）、`electrical-inspector.js`／`.css`（電控檢視器） |
| `examples/` | `segment2/`：第二段（電控、電盤、配線、相機子畫面、視覺疊圖）的完整範例與說明，跟著 core 一起檢查；新專案照 `examples/segment2/README.md` 做。`physics/`：剛體動力學四種用途（物料流、掉落與滑槽、料箱堆積、夾取穩定）與線材、布料、流體的範例頁與檢查（共七個情境）。`machine/`：用 `machine.json` 描述的單機（輸送帶、相機、手臂、換手、兩個配方）。`dynamics/`：手臂動力學的自我檢查。`structure/`：起伏地形上的固定式與追日支架、清洗水管（1D 水力）、電纜槽（電壓降），地形走 core/geo 的 DSM 流程，追日依太陽轉（SPA、回溯）並和固定式、地形一起算遮陰，電纜槽終點是組串式變流器（`?h=8&d=12,21&bt=0`）。`solar/`：追日陣列的日照遮陰（SPA、回溯、BVH 逐片遮陰、晴空日射；`?h=10&d=12,21&bt=1` 指定時間、日期、回溯）。`tiles/`：3D Tiles 放進案場座標（合成的地形＋建物，紅色標竿驗證轉換）。`cfd/`：外部 CFD 結果檢視（切面、流線、箭頭、障礙物表面 Cp、風力表；預設讀解析式假流場 `demo.cfdpack.gz`，`?pack=` 指定真的結果）。`weather/`：天候（大雪後放晴：10° 與 35° 的積雪、滑落、發電損失與雪載重；午後雷雨：雨絲、板面逕流、風載重；日射接 `core/solar`；`?sc=snow&h=38`） |
| `optics/` | 機器視覺的光學計算（純函式：L1 視野、倍率、每像素、最小缺陷、景深、運動模糊、行頻、像圈、接口、頻寬、打光；L2 `lighting.js` 明暗場、缺陷對比、遮擋、近似模擬影像；`raycast.js` 三角網格 BVH 射線、`specular.js` 鏡面反射與刀紋眩光、`coverage.js` 逐面覆蓋（視角、解析度、景深、模糊、夾爪遮擋、鏡面）——手臂取像 AOI 站用 STEP 網格算覆蓋率，1.24.0 從 MotorBodyAOI 收進來）與 3D 配置檢視頁 `optics/view.html`；studio 的光學工作台、`vs3d optics eval`、相機模型共用，說明在 `optics/README.md` |
| `physics/` | 剛體動力學（Rapier 決定性版）：`physics.js` 預先烘焙軌跡（輸送帶、投料、移除區、治具、吸附、力控制兩指夾爪），`apply(t)` 只取樣、可以倒著拖；`analysis.js` 物料流、靜止時間、落點、料箱堆積與可抓取件、夾取滑移。`cloth.js` 布料與薄膜（XPBD，釘點可移動、可放開、側風）；`fluid.js` 粒子流體（PBF，噴嘴與流量、開口方槽與圓桶、靜置後休眠，畫面用，不是 CFD）；`collide.js` 兩者共用的碰撞形狀；`rope.js` 線材、軟管的 XPBD（錨點跟著時間動、會垂下與擺動，檢查線長夠不夠；1.17.0；1.27.0 起有膠囊、容器內壁、會動碰撞體與最小彎曲半徑）。1.27.0 起剛體有複合形狀、`lengthUnit`／`prediction`（小工件、窄通道）與單一物體取樣 `bodySampler`。範例 `/core/examples/physics/`，說明在 `physics/README.md` |
| `structure/` | 光伏支架鋼構（2026-11-07）：固定式與單軸追日，依地形 `height(x, z)` 算每支構件的位置、切長、角度、重量與基樁埋深，`bom()` 彙總；`pvFixedRack`／`pvTracker` 三維模型（每種構件一個 InstancedMesh）；風、雪載重只做估算；`structureChecks()` 回傳 layoutChecks 的列；`solarFrame()` 和 `core/solar` 的座標對齊（追日 φ = θ）。說明在 `structure/README.md` |
| `piping/` | 管線管路（2026-11-07）：`routePipe` 把折線倒角成直管＋彎頭（依管徑的最小彎曲半徑），切長、配件、坡度、對地淨空；`solveNetwork` 1D 管網水力（Darcy–Weisbach、K 值、高程、泵揚程）；直流／交流電壓降；`createPipeBatch`、電纜槽幾何；檢查列。說明在 `piping/README.md` |
| `geo/` | 案場座標與空拍資料（2026-11-07）：WGS84／TWD97／UTM（和 PROJ 一致到 1e-6 mm）、案場座標（mm、+X 東、+Y 上、+Z 南）、浮動原點；自寫 GeoTIFF 讀取（DSM／DTM／正射影像，BigTIFF、COG、LZW／Deflate／JPEG）、地形網格與正射貼圖、LAS／LAZ 點雲、OBJ 實景網格（float64 解析、分塊保精度）、3D Tiles（`tiles.js`，ECEF → 案場座標，可逐頂點精確轉換；DRACO、KTX2、meshopt 壓縮圖磚）；設計與現況比對（樁位、排距、傾角）；空拍相機對位（DJI 雲台角、SRT）。說明在 `geo/README.md` |
| `solar/` | 日照與發電（2026-11-07）：NREL SPA 太陽位置、固定式與單軸追日（含回溯、坡地）、Ineichen–Perez 晴空與台灣 Linke 濁度、Erbs／DISC 分解、Perez 斜面日射、IAM、雙面背面、自寫 BVH 逐片／旁路二極體區段遮陰與地平線、EPW／TMY3／CSV、PVWatts 直流與變流器、全年模擬；和 pvlib 交叉驗證（`tools/solar-pvlib/`）。說明在 `solar/README.md` |
| `math/` | `dmath.js`：決定性的超越函式（fdlibm 移植）。Node 與 Chrome 的 `Math.sin`、`cos`、`exp` 等在 3～19% 的輸入差 1 ulp，要逐位元一致的模擬（`solar/`、`physics/rope.js`）用它；`Math.sqrt` 各引擎一致，可以直接用 |
| `weather/` | 天候（2026-11-07）：`precip.js` 雨雪粒子（位置直接由時間算出，可以任意跳時間，含風與陣風）；`snow.js` 板面積雪、密實、融雪、滑落（Marion 2013）與發電損失；`loads.js` 雪載重（ASCE 7-16、EN 1991-1-3、建築基準法形式）與風壓（ASCE 7、台灣耐風規範形式、JIS C 8955 陣列係數）——全部是估算、標 `estimate`；`runoff.js` 板面逕流。說明在 `weather/README.md` |
| `cfd/` | 外部 CFD（OpenFOAM）的瀏覽器端：案例產生（`case-gen.js`，命令列在根目錄 `tools/cfd/`）、VTK legacy／forces／probes 讀檔、`.cfdpack`、`createFlowView`（切面、流線、箭頭、面板 Cp）。OpenFOAM 只當外部程式（Docker／WSL／Linux），平台只交換檔案。說明在 `tools/cfd/README.md` |
| `twin/` | AutoSequence 數位孿生的 SPE 端（Twin Protocol v2 server，選配外接後端）：`session.js`（握手、鎖步、cmd、故障、增量 state，純模組、決定性）、`framing.js`、`binding.js`、`md.js`（MD 索引）、`dynamics/`（軸、致動器、機器人）、`sensors.js`、`geometry.js`（photoEye 射線）、`collisions.js`（即時干涉）、`workpieces.js`（工件持有權轉移）、`view.js`（網頁孿生觀看）、`automation-schema.lock.json`（要求的孿生用 schema 版本：AutoSequence/schema 的 release 與協定 schema 雜湊）；命令列 `tools/twin.mjs`。說明在 `twin/README.md` |
| `movie/` | 錄影程式（4K 取樣 1080p、絕對時間取樣、追焦運鏡），各專案以 `?movie` 呼叫 |
| `ui/` | `stage.js`（renderer／場景／相機／燈光／3D 標籤／視角轉場／畫面迴圈／`exposeSim`／`currentStage()` 取得頁面上目前的舞台，給截圖工具用）、`player.js`（標準播放列）、`viewer-workspace.js`／`.css`（相機視窗、焦點追隨與精簡版面，所有專案共用）、`vision-overlay.js`（視覺疊圖） |
| `verify/` | 統一檢查：`scene.mjs`（全場干涉＋重合面閃爍）、`electrical.mjs`（電控配置）、`cables.mjs`（配線動態取樣）、`feedthroughs.mjs`（穿板孔）、`clearance.mjs`（有向包圍盒間距）、`determinism.mjs`（倒序一致）、`physics.mjs`（站的物理烘焙）、`bom.mjs`（場景 ↔ 平台 BOM）、`solar.mjs`（站的光伏遮陰與發電）、`dynamics.mjs`（站的手臂扭矩與負載）、`motion.mjs`（core 手臂的關節速度、可動範圍、跳動）、`models.mjs`（共用模型檢查）、`fingerprint.mjs`／`fingerprint-compare.mjs`（排程指紋，渲染補強前後比對）、`run.mjs`（執行入口）、`dom-stub.mjs` |
| `template/` | 新專案範本（`tools/new-project.mjs` 複製） |
| `tools/` | 伺服器（`serve.mjs`）、檢查執行器（`check.mjs`、`run.mjs`）、Node 端模組解析（`register.mjs`＋`loader.mjs`）、import 路徑檢查（`check-imports.mjs`）、標準互動測試（`ui-check.mjs`）、截圖比對（`shots.mjs`，視角清單由 `views.mjs` 讀）、指定視角與時間的少量截圖（`snap.mjs`，開發中看畫面用）、簡報用的步驟特寫（`steps.mjs`，見「步驟特寫」）、場景傾印與比對（`scene-dump.mjs`）、效能量測（`perf-check.mjs`）、無頭 Chrome（`cdp.mjs`）、Pages 建置（`build-site.mjs`、`site.mjs`）、MuJoCo 更新（`vendor-mujoco.mjs`）、成品匯出（`export.mjs`：網站壓縮檔、單一 HTML、MP4）、建立新專案、範圍檢查（`check-scope.mjs`、`scope-guard.mjs`、`install-hooks.mjs`）、CI 依改動選站（`ci-check.mjs`）、STEP 轉網格的共用步驟（`step-mesh.mjs`，站的 CAD 匯入工具用）、工程計算（`eng.mjs`：手臂可達、節拍分項、手腕負載、剛體物料流，JSON 進出，3D工作室的 `vs3d tool` 也用它）、用戶名稱檢查（`check-names.mjs`）、結構檢查（`check-structure.mjs`）、孿生 server（`twin.mjs`＋`twin-server.mjs`、Automation-Schema 版本檢查 `twin-schema.mjs`、測試用 Hub `twin-hub.mjs`）（不發布） |
| `VERSION`、`REQUESTS.md` | core 版本號（語意化版本，改版紀錄在 `MIGRATION.md`）；子專案提出的 core 需求登記 |

## 新專案

```powershell
node core/tools/new-project.mjs MyStation "我的工作站" "首頁卡片上的一句說明"
```

範本已經接好標準版面（含手機／平板精簡版面與相機視窗）、舞台（`look`＋`extent`、`floor()`）、播放列、時間軸、`project.js` 與一支自有檢查，建好就能開啟、檢查，推送後自動出現在 Pages 首頁。之後在 `project.js` 建模型與時間軸，在 `main.js` 加視角與面板。

範本也帶出子專案規則：`AGENTS.md`（範圍、規格摘要、已拍板事項；建好後填入規格摘要，空的過不了 `structure` 檢查）、`CLAUDE.md`（`@AGENTS.md`）、`.claude/settings.json`（寫檔關卡：從這個資料夾啟動的 Claude Code 只能改本站）。範圍規則見根目錄 `AGENTS.md`「範圍」。新站的 `project.json` 帶 `"strict": true`（`bom` 落差會擋），完成定義見 [`SITE-RULES.md`](SITE-RULES.md)。

## 引用方式

各專案 `index.html` 的 importmap：

```html
<script type="importmap">
{ "imports": {
    "three": "../core/vendor/three.module.js",
    "three/addons/": "../core/vendor/addons/",
    "@core/": "../core/"
} }
</script>
```

程式中寫 `import { block, cylinder } from '@core/geom/shapes.js'`、`import { MAT } from '@core/geom/materials.js'`。Node 端用 `core/tools/register.mjs` 解析相同名稱：

```powershell
node --import ../../core/tools/register.mjs tools/verify.mjs      # 在專案資料夾
node core/tools/run.mjs <專案> tools/verify.mjs                 # 在庫根目錄
```

## 網址（本機與 GitHub Pages 相同）

| 網址 | 來源 |
|---|---|
| `/` | 首頁（`tools/site.mjs` 依各專案 `project.json` 產生） |
| `/core/…` | `core/`（不含 tools） |
| `/<專案>/…` | `project-site/<專案>/web/…` |

```powershell
node core/tools/serve.mjs                 # http://127.0.0.1:8770/  首頁
node core/tools/serve.mjs Chemical        # 直接開某專案（名稱可只打開頭）
```

根目錄的 `scripts\start.cmd -Site`（展示網站）、`-Station <名稱>`（直接開某一站）也是用它；不帶參數的 `scripts\start.cmd` 開的是 studio 的 vs3d 介面（8780）。停止用 `scripts\stop.cmd`。

## project.json

```json
{
  "title": "200L 化學桶自動清洗線",
  "summary": "首頁卡片上的一句說明",
  "order": 2,
  "coreVersion": "1.0.0",
  "strict": true,
  "gates": ["motion"],
  "checks": { "quick": ["tools/verify.mjs"], "full": ["tools/verify-gripper.mjs"] },
  "core": { "skip": [], "quick": [] },
  "variants": [{ "name": "NG", "params": { "ng": "A1" }, "query": "result=NG" }],
  "shots": { "views": ["iso", "robot"], "skip": ["follow"] },
  "ui": { "skip": ["labels"], "params": "&shadow=0" }
}
```

- 必填：`title`、`summary`、`coreVersion`（最後一次驗證通過的 core 版本，不能超過 `core/VERSION`；`structure` 檢查會看）。`order` 是首頁排序。
- `strict`：新站（2026-11-14 起由範本帶出）。`bom` 檢查有落差、或本機有平台資料庫卻沒有成本表就不通過；`scene` 檢查裡直接掛在場景底下的移動件撞到固定件也算干涉（1.47.0 起）。舊站沒有這一欄，兩項都維持只警告。站的工具自己呼叫 `verifyScene` 時要自己傳 `strict: true`。
- `gates`：原本只警告、這站要擋下發布的檢查，目前可以列 `motion`（1.30.0）。新站範本預設開；舊站的動作修好後逐站加上。
- `checks.quick`／`checks.full`：專案自有檢查（快速檢查只跑 `quick`）。
- `core.skip`：不跑的內建檢查；`core.quick`：本來只在完整檢查跑、但這站要放進快速檢查的內建項目。
- `variants`：預設情境之外另外跑一次的情境（`params` 傳給 `createProject`），檢查與場景傾印都會跑。
- `variants`：預設以外的情境。檢查用 `params` 建場景；`snap.mjs --variant`、`shots.mjs --variants`、`ui-check.mjs --variant` 開網頁時用 `query`，沒寫就把 `params` 轉成同名網址參數（1.51.0）——網頁讀的參數名稱不同時一定要寫 `query`，不然拍到的是預設情境。
- `shots`：`shots.mjs` 要拍的視角與跳過的視角（預設跳過 `follow`）；沒給 `views` 時讀頁面的 `window.sim.views`，讀不到才解析 `main.js` 的 `views`／`VIEWS`；`ui`：`ui-check.mjs` 跳過的項目（`load`、`play`、`labels`…）與接在 `?pause` 後面的網址參數。

## 專案介面：`web/js/project.js`

網頁（`main.js`）與統一檢查用同一個函式建立場景，所以檢查的就是畫面上的幾何。

```js
export function createProject({ scene, headless }) {
  // 建立所有設備並加入 scene；不得碰 DOM（文字貼圖可用 canvas，Node 端有 dom-stub）
  return {
    total,                 // 動畫總長（秒）
    apply(t, opts) {},     // 把整個場景放到時間 t；必須只依 t 決定（倒序、跳播結果相同）
    layoutChecks() {},     // 選用：[{ group, name, ok, value, note }]
    verify: {              // 選用：全場檢查設定
      dt: .5,              //   動態取樣間隔（預設 total/400，至少 0.05 s）
      sampleTimes: [],     //   選用：dt 之外再加的干涉取樣時間（流程很長時，在手臂擺動的那幾秒加密）
      probeTimes: [],      //   選用：判斷「哪些零件會動」時另外多看的時間（預設 60 個等分點加上全部干涉取樣時刻；動作短於 dt 的才要補）
      skip(obj) {},        //   非實體（尺寸標註、地面分區、天花板…）→ true
      moduleOf(mesh) {},   //   模組名稱（預設：scene 第一層子物件的 name）
      stationOf(mesh) {},  //   同模組再分工位；不同工位的固定件穿插也算相撞
      allow: [{ why, test(a, b, ctx) {} }],   // 允許的接觸，逐條寫原因；ctx.moduleOf(m)、ctx.bodyOf(m)
      thresholds: { 模組名: { tol, dist, area } },   // 選用：分模組的穿插門檻（預設 2 mm）與重合面門檻，兩零件取較嚴者
      compareFixed(a, b, ctx) {},   //   選用：同模組同工位的固定件也要比的組合（預設不比）
      envelope: ['robot'], //   回報這些模組的掃掠外圍（配置圍籬用）
      // 其他檢查的設定：cables（配線動態取樣）、physics、solar、dynamics，見下方「檢查」
    },
    // 其他給 main.js 用的物件（robot、sequence…）照常附上
  };
}
```

物件標記（`userData`）：

- `fx`：效果（噴霧、光束、氣流），不是實體，不檢查；
- `nonSolid`：core 自己標的非實體（粒子流體、布料、雨雪與板面積雪、CFD 結果顯示），和 `fx` 一樣略過（站不必自己標）；
- `guide = 'id'`／`on = 'id'`：導軌與在其上滑行的移動件；
- `nested = 另一個關節物件`：套筒式伸縮（內外管）；
- `coreModel = 模型 id`：共用模型的根群組（模型自己標）。它只是包裝——走線把它的直接子網格當成 parent 的固定面，全場檢查判斷安裝關係時往上跳過它；
- `coreModelPart = 模型 id`：共用模型裡會動的子群組（模型自己標）；站可以把它改掛到自己的移動群組；
- `cableHost = false`：這個群組相對父群組會動，走線不拿它當線夾固定面（會移動的 root、被當關節用的可動件；模型有預設，站可以改）。

`window.sim` 至少提供：`seekTo(t)`、`setView(name, instant)`、`views`（視角名稱陣列）、`total`、`play()`、`pause()`。

## 共用模型（`core/models/`，95 個）

每個模型是 `{ meta, create(參數) → { root, params, 子物件…, set? } }`（較早的手臂、輸送線等是整個模組匯出 `meta`、`create`）。`meta.params` 是目錄頁可調的數值，`meta.options` 是程式才傳的選項，`meta.states` 是 `set()` 的狀態範圍，`meta.usage` 是用法範例。新增模型後在 `models/index.js` 登記，就會出現在目錄頁並納入 `models` 檢查。

| 分類 | 檔案與模型 |
|---|---|
| 機械手臂 | `robots/`：`fanuc-r2000ic.js`、`fanuc-m710ic.js`（M-710iC/45M，另匯出型錄負載能力 `RATING`）、`nachi-sra166.js`（NACHI SRA166；臂長、限位、速度與手腕容許值取自型錄，另匯出 `limitHits` 檢查 J2／J3 連動限位）、`denso-vs068.js`、`denso-vm60b1.js`、`denso-cobotta-pro900.js`、`denso-hsr065.js`（SCARA）、`abb-irb360.js`（並聯手臂；另匯出 `createIRB360`、`deltaIK`）。六軸與 SCARA 匯出 `RATING.speed`（各軸額定速度 rad/s）並在 root 標 `userData.robot`（`@core/robot/motion.js` 的 `tagArm`） |
| 輸送 | `conveyor.js`：滾筒輸送線；`transport.js`：平皮帶輸送機 `beltConveyor`、邊皮帶雙軌輸送段 `edgeBeltConveyor`、V 槽滾輪輸送線 `vRollerConveyor`、止擋 `stopper`、萬向球旋轉台 `ballTurntable` |
| 供料 | `transport.js`：柔性供料盤 `flexFeeder` |
| 搬運 | `gantry.js`：兩軸龍門＋平行夾爪；`transport-handling.js`：塑膠棧板 `pallet`（大量靜態棧板用 `pallet.instances()`）、棧板穿梭車 `shuttleCar`、穿梭車密集架 `shuttleRack`、懸臂吊 `jibCrane`、平台台車 `dolly`、AGV 充電櫃 `agvCharger` |
| 物流、工件 | `agv-forklift.js`：平衡重式堆高 AGV；`drum-200l.js`：200 L 閉口 HDPE 桶（另匯出 `createDrum`、大量桶 `createDrumInstances`、桶用夾爪 `drumJaws(parent, armTo, stroke, { arc, segments })`） |
| 視覺 | `camera.js`：工業相機＋鏡頭＋環形光源（依感光元件與焦距決定外形與視角）；`vision.js`：逐件設定的工業相機 `visionCamera`、固定式讀碼器 `codeReader`、3D 線雷射輪廓儀 `laserProfiler`；`lights.js`：條形光 `barLight`、穹頂光 `domeLight`、低角度環形光（暗場）`ringLight`、同軸光（明場）`coaxLight` |
| 運動、夾持 | `motion.js`：線性模組／滑軌 `linearAxis`、伺服旋轉台 `rotaryTable`、Z-θ 主軸模組 `zThetaSpindle`、伺服鎖付軸 `nutrunner`、抽屜滑軌 `drawerSlide`、平行夾爪 `parallelGripper` |
| 氣動 | `motion.js`：氣缸 `airCylinder`、擺動式油壓／氣壓缸 `pivotCylinder`、氣動滑台 `slideTable`、浮動桿 `floatRod`、真空吸盤 `suctionCup`、真空發生器 `vacuumEjector`、電磁閥 `solenoidValve`、FRL 三點組 `frl` |
| 氣動與公用 | `equipment.js`：空壓機 `airCompressor`、儲氣筒 `airTank`、氣源分配座 `airManifold` |
| 標準件 | `hardware.js`：伺服馬達 `motor`、光電感測器 `sensor`、腳座 `foot`、壓力表 `gauge` |
| 指示與操作 | `indicators.js`：三色燈 `signalTower`、人機介面 `hmi`、急停按鈕 `estop`；`equipment.js`：操作電腦 `operatorPc`（另有會畫文字的小螢幕 `liveScreen`） |
| 感測與安全 | `fence.js`：網板式安全圍籬 `safetyFence`（開口、鉸鏈門、滑門）；`sensors.js`：盒型光電感測器 `boxSensor`、點雷射位移計 `displacementSensor`、安全光柵 `lightCurtain`、六軸力覺感測器 `ftSensor`；`equipment.js`：安全雷射掃描器 `safetyScanner`；`motion.js`：旋轉編碼器 `rotaryEncoder`、門互鎖開關 `doorSwitch`、荷重元 `loadCell` |
| 電控周邊 | `equipment.js`：櫃側散熱風扇 `cabinetFan`、教導器與掛座 `teachPendant`（控制器、I/O 模組等電控元件在 `core/electrical`，不在這裡） |
| 實驗室儀器 | `equipment-lab.js`：分析天平 `analyticalBalance`、自動進樣器 `autosampler`、電位滴定儀 `titrator`、機器人用移液模組 `pipetteModule`、移液吸頭 `pipetteTip`、廢液桶 `wasteCanister` |
| 製程設備 | `equipment.js`：離子風嘴 `ionizer`、離子風棒 `ionizerBar`；`equipment-process.js`：貼標機 `labeler`、翻桶機 `upender`、秤重顯示器 `weighIndicator`、風刀 `airKnife`、沖洗噴槍 `sprayLance`、熱風機 `hotAirBlower`、真空泵 `vacuumPump`、PE 儲槽 `storageTank`、離心泵 `centrifugalPump`、氣動隔膜泵 `diaphragmPump`、切換閥 `valve`、清運接頭 `transferCoupling`；`equipment.js`：離子風嘴 `ionizer` |
| 面板級封裝 | `panel.js`：面板載具 `panelFoup`（510×515／600×600，12 槽或 6 槽，門可拆）、面板 Load Port `panelLoadPort`（載台前進、夾持、開鎖、門內拉下降、mapping） |
| 光伏 | `pv.js`：太陽能板 `pvModule`（鋁框、電池片貼圖、背面接線盒）、大量板片 `pvArray(parent, modules)`（吃 core/solar 陣列配置的 `{ o, a, b }`，InstancedMesh）、組串式變流器 `stringInverter`（`set({ state })`）；支架是 `structure/build.js` 的 `pvFixedRack`、`pvTracker`（依地形逐支計算） |
| 人物 | `people.js`：作業員 `operator`（走路擺腿、以髖部彎腰、兩手 IK 伸到目標點、頭轉向手的目標；root 標 `operatorProxy`（各站全場檢查慣例上略過）與 `noBom`） |

模型的結構慣例（走線與全場檢查靠它）：

- 根群組標 `userData.coreModel = meta.id`，固定的實體網格**直接掛在 root 底下**；會動的部分放在子群組並回傳參考，`motion.js` 的可動子群組另外標 `userData.coreModelPart`。
- 走線（`cable(parent, …)`）的線夾固定面：`parent` 的直接子網格，加上 `parent` 底下模型 root 的直接子網格，加上站改掛到 `parent`（站自己的群組）底下的可動子群組的直接子網格；`userData.cableHost === false` 的群組不算。
- 全場檢查判斷「移動件裝在誰身上」時往上跳過模型的 root，所以把站內零件換成模型（多一層 root）不會改變放行範圍。
- 細節與各站換用時的注意事項見 `MIGRATION.md` 的 1.10.0 一段。

## 機構模組（`core/modules`，1.26.0 起）

元件（`core/models` 的市購品）之上的一層：由元件＋加工件組成、完成一個功能的機構（入料、翻轉、料盤供料…），對應公司真實的機構設計（圖號、CAD、實際成本與交期放元件庫的模組主檔，只留本機）。進版控並隨 Pages 發布的只有包絡加外觀細節等級的幾何。登記在 `modules/index.js` 的 `MODULES`，目錄頁「機構模組」分頁列出，core 的 `modules` 檢查涵蓋。**目前還沒有登記的模組**（第一批在 D2）。

```js
import { tagModule, moduleDefaults, action, moduleBom } from '@core/modules/contract.js';
export const infeed = {
  meta: { id: 'belt-infeed', name: '皮帶入料', category: '輸送', maturity: 'M1', source: ['MotorBodyAOI-1st', 'DRAM-Inspection'],
    params: { length: { value: 800, min: 400, max: 1500, unit: 'mm' } },
    series: [{ name: 'BI-600', params: { length: { min: 400, max: 1000 } } }],      // 真實設計有的規格系列；超出時標「需設計變更」
    states: { stop: { value: 0, min: 0, max: 1 } },
    verify: { allow: [{ why: '止擋缸穿過皮帶框開孔', test: (a, b) => … }] } },     // 只在同一個模組實例裡放行
  create(p = {}) {
    const P = { ...moduleDefaults(infeed.meta), ...p }, root = new THREE.Group();
    tagModule(root, infeed.meta, P);                                                 // userData.coreModule、coreModuleParams、maturity、designChange
    // …固定的實體網格直接掛在 root 底下，會動的放子群組…
    return { root, set,
      ports: [{ id: 'out', kind: 'flow-out', pos: [P.length / 2, 900, 0], dir: [1, 0, 0] }, { id: 'base', kind: 'mount', pos: [0, 0, 0] }],
      actions: { index: action(P.length, 300, { a: 1500, profile: 'trap' }) },     // 時間由行程與速度算，不手填
      bom: moduleBom(infeed.meta, P, [{ kind: 'buy', code: 'P-00111', name: '皮帶輸送', qty: 1 }, { kind: 'make', name: '止擋座', qty: 1 }]),
      electrical: { axes: [], di: [{ id: 'IN-ARRIVE', note: '到位' }], do: [], cylinders: [{ id: 'STOP', bore: 16, stroke: 20 }], safety: [] } };
  },
};
```

- 成熟度 `MATURITY`：M0 概念（只有 3D 示意，成本 C 級）、M1 已設計（有圖號與 CAD，B 級）、M2 已製作（做過 1 案，A 級）、M3 已驗證（3 案以上，標準模組）。M1 以上要有規格系列。
- 介面埠 `kind`：`pick`、`place`、`flow-in`、`flow-out`、`mount`、`footprint`、`service`（root 座標，mm）。
- 檢查怎麼認得模組：全場檢查的模組內部放行只限同一個實例（模組根群組不是包裝，安裝關係不跳過它）；走線把模組根群組的直接子網格當固定面；`bom` 以模組為單位（模組算一行，模組裡的模型不另外算）。
- 晉升規則：同一種機構在第 2 站出現時登記 `core/REQUESTS.md`，第 3 站開工前必須模組化；新站必用、舊站照截圖回歸逐站換。

## 共用舞台（`core/ui/stage.js`）

```js
const stage = createStage({ canvas, exposure: .86, fog: [5000, 11000], logDepth: true,
  camera: { fov: 40, near: 2, far: 20000 }, controls: { minDistance: 8, maxDistance: 7000 },
  envLight: 220, sun: { position, target, shadow: { mapSize, camera, bias, normalBias } }, fill: { … },
  extraLights: [{ color, intensity, position, target, shadow }],
  envIntensity: 1 });                         // 環境光整體強度；室外大場景 0.3～0.6，stage.setEnvIntensity(k) 隨太陽高度改
stage.loop(dt => { /* 推進時間、更新面板 */ return changed; }, { render: drawEverything });
exposeSim({ seekTo, setView, views, total, play, pause, get T() { return T; } });
```

- 網址參數一致：`?shadow=0`、`?aa=0`、`?logdepth=0/1`、`?movie`（錄影：不跑迴圈、不聽 resize、強制對數深度）。
- `loop(tick, { render })`：多畫面專案（主畫面＋相機子畫面＋疊圖）傳自己的整格繪製；不傳則只畫主畫面。
- 錄影：`?movie` 時在 main.js 呼叫 `installMovie({...})`（`core/movie/movie.js`），各站的取樣、追焦、細節重播設定寫在專案裡；`?movie&auto` 自動開始輸出。`installMovie` 另有 `title`（片頭與段落標題）、`far`（廠房級的站）、`glandShots: false`（接頭不在桌板上的站）、`targetSeconds`（製程段壓到指定總長）、`overview`（片頭片尾全景的鏡位 `{ p, t }`，不給時框整個場景；只錄某一站時用）；步驟可以帶 `offset`（這一步的鏡頭偏移，約 2 秒平滑過渡）與 `speed`（展示倍率）。
- 成品匯出總入口：`node core/tools/export.mjs <專案> [--zip] [--html] [--mp4] [--out 資料夾]`（不指定時輸出壓縮檔＋單一 HTML，預設 `TEMP/exports/`）。`--zip` 是首頁＋本站＋core 的網站壓縮檔，附 `open-demo.cmd`（雙擊用 Windows 內建 PowerShell 的本機伺服器 `tools/offline/serve.ps1` 開啟，客戶電腦不必安裝軟體）；匯出前後都做用戶名稱檢查，有名稱就不留下成品。zip 讀寫在 `tools/zip.mjs`（交接包也用）。
- MP4 匯出：`node core/tools/export-mp4.mjs <專案> [輸出資料夾]`（全自動：建單站網站副本、本機接收端、無頭 Chrome＋GPU、ffmpeg NVENC／libx264，結束時核對影格數；預設輸出 `TEMP/videos/<專案>-<日期>/`）；`--query "plan=…&scope=qc"` 把參數附加到錄影網址（例如只錄某一站、某個方案）。程式內用 `import { exportMp4 } from './export-mp4.mjs'`。
- 單一 HTML 匯出：`node core/tools/export-html.mjs <專案> [輸出檔] [--verify]`（預設 `TEMP/exports/<專案>.html`），模組、css、圖示與 `new URL('…', import.meta.url)` 資源全部內嵌，離線雙擊（file://）可開；`--verify` 用 Chrome／Edge 以 file:// 開啟，確認無錯誤、`window.sim` 可跳播、畫布有畫面。程式內用 `exportHtml(專案, 輸出檔)`、`verifyHtml(檔案)`。

## 新版展示外殼（`core/ui/shell/`，1.40.0 起）

新站範本與已換新外觀的站使用（使用者 2026-12-23 決定全部站分批換，進度在 `PENDING.md`）；還沒換的站保留原本的介面。版面骨架（`#topbar`、`#side`、`#bottombar`）、播放列、精簡版面都和原本相同，只換樣式並加上主題。

- `<head>` 依序放 `<script src="../core/ui/shell/boot.js">`、`shell/shell.css`、站自己的 `css/style.css`；`main.js` 在 `createViewerWorkspace` 之後呼叫 `installShell({ stage })`。
- 主題預設跟隨系統，工具列的按鈕可切換並記住。網址 `?theme=light|dark` 指定（自動截圖固定 `light`）；錄影（`?movie`）固定深色。
- 站自己的樣式只用外殼的變數：`--bg`、`--panel`、`--panel2`、`--fg`、`--muted`、`--line`、`--accent`（與 `-fg`、`-soft`）、`--ink`、`--ok`／`--warn`／`--bad`（與 `-soft`）。寫死顏色在另一個主題會看不清楚。
- 3D 的淺色主題由 `core/ui/scene-theme.js` 換背景、霧與 `floor()` 的地坪；站自己畫的地面不會換。給深色地坪設計的淺色標線、文字、透明鈑金在淺色主題會看不清楚，在物件、群組或材質上寫 `userData.sceneLight = { color, emissive, opacity }`（都可省略，要在 `installShell` 之前寫）就會跟著換。播放中會變色或變透明度的物件不要標。
- 舊站要換時（連同外觀加工、畫質分級一起換，寫法參考 SolarDismantling 的 `main.js`）：刪掉 `style.css` 裡和外殼重複的部分，剩下的顏色改成變數，跑 `ui-check.mjs` 並看過兩個主題的截圖。

## 統一寫法（新專案與既有專案都照這個）

| 項目 | 用法 |
|---|---|
| 形狀與材質 | `@core/geom/shapes.js`（block／cylinder／rod…，陣列參數）＋`@core/geom/materials.js` 的 `MAT`（含 `frame` 鋁擠型、`chrome`）與 `finished(MAT.alu, 'metal')`（帶細紋的快取複本）。常見材質用 MAT，產品專屬外觀才在專案自建 |
| 市購品 | 市購的元件與設備（三色燈、HMI、急停、感測器、相機與光源、氣缸與線性模組、夾爪、輸送機、泵與儀器…）用 `@core/models/` 的模型（`模型.create(參數) → { root, set, 子物件 }`，清單見下方「共用模型」），不要在站內重畫；加工件、支架、線材與產品留在站內。數值參數見 `meta.params`，材質、陣列、子物件等選項見 `meta.options`（子物件給 `false` 不裝）；外部傳入的材質原樣使用。狀態直接對應：`tower.set('green')`（多節同時亮用 `tower.setLamps({ red: true, green: true })`）、`sensor.set(true)`、`ft.setForce(N)`、`bar.set({ light })`、`hmi.draw(fn)`／`drawText(lines)`、`cam.set(亮度)`、`cyl.set({ ext })`、`axis.set({ pos })`、`grip.set({ width })`、`stop.set(0 或 1)`、`conv.set({ s })`。站原本就有移動群組時，把模型回傳的可動子群組 `add` 進去（關節與每格改位置的程式不變）。既有站換用時照 `core/migrations/` 的對照 |
| 排程 | 單一手臂依序作業：`createStepSequence`（`@core/anim/sequence.js`；`discrete`、`latch`、`nested`、步驟 `ease`／`easeKeys`、`peek`、`mark`／`rollback`、`retime`）；多台設備並行：`createTimeline`（`@core/anim/track.js`；`Track.at(T)`）。兩者都提供 `events`、`stationStart`、`total` |
| 播放列 | `createPlayer`（`@core/ui/player.js`）綁定標準元素 `playBtn／restartBtn／speed／speedVal／timeline／clock／stepSelect／previous／next／loop`，事件選單用排程的 `events`；`apply(T, { seek, dt })`、`advance(T, dt)`（等手臂到位、故障停住）、`maxStep`（高倍速拆子步）、`onChange(T, state, { seek })`、`loop`、`<select>` 速度選單、`speed` 預設值；上一步：已播過目前步驟 0.5 s 以上回到步驟開頭，否則回到前一步 |
| 手臂到位 | `createArrivalGate`（`@core/anim/arrival.js`）：規則（`tolerance` 門檻、`contactPosition`、`timeout`、`maxStep`，或自訂 `blocked(e, step, atEnd)`）放在專案的 `sequence.js` 匯出（如 `ARRIVAL`），網頁與驗證腳本共用；專案提供 `error()`、`step()`、`sample(t)`、`update(h)` 與選用的額外故障 `fault()`（如 NG 停線）。`advance` 直接交給 `createPlayer`（子步、步驟終點等到位、終點前一點取樣、逾時停住），跳播時 `reset()`，面板讀 `waiting`／`fault`；Node 驗證腳本用 `step(t, h)` 逐子步驅動 |
| 3D 標籤 | `stage.addLabel(html, getPos, cls, { anchor: 'center' 或 'above', priority })`，每格 `stage.updateLabels(show)`；畫布在頁面中的偏移由 stage 處理。精簡版面（或畫布寬度 < 900 px）時重疊的標籤自動避讓（priority 大、先加入者優先；`declutter` 選項或 `?declutter=0/1` 可改） |
| 視角 | `VIEWS = { 名稱: [位置, 注視點] 或 () => [...] }`，切換用 `stage.goTo(位置, 注視點, instant, 秒)`；`stage.cancelTween()`、`stage.shiftView(位移)`（跟著輸送中的工件）。手機直向等窄畫布（寬高比 < 1.25）由 stage 自動拉遠（`narrowFit`，`?narrowfit=0` 關閉），視角照桌面寫即可；已自己依畫面比例取景的視角傳 `goTo(…, { fit: false })`，只想拉遠部分方向的傳 `{ fit: (倍數, 偏移) => 新偏移 }`（視角可回傳 `[位置, 注視點, 選項]`）。橫向手機的側欄與電控面板改為右側面板；精簡版面打開抽屜時，3D 畫面中心自動移到沒被遮住的區域（`camera.setViewOffset`，收起即還原） |
| 光源與地面 | `createStage({ look: 'cell' 或 'plant' 或 'studio', extent: { center, radius } })`：look 給配色、曝光與燈光強度，extent（場景中心與半徑，mm）推算太陽／補光位置、陰影範圍與霧；專案明確給的 `sun`／`fill`／`hemi`／`fog` 逐欄優先。地面用 `floor(g, { size, cell })`（`@core/geom/environment.js`，深色地坪＋格線，建在 project.js 的場景樹裡） |
| 畫質分級（選用） | `createStage({ quality: 'auto', ao: { radius: 60, intensity: .85 } })`：接觸陰影（物件交界處的暗邊）；`'high'`、`'medium'`（半解析度、陰影 1024）、`'low'`（原本的畫法），`'auto'` 依裝置選級、太慢自動降級。不填＝原本的畫法。自己畫主畫面的站用 `stage.render()`，或 `workspace.renderOverview(renderer, scene, stage.render)`。`ao.radius` 單位 mm，約取場景裡小零件的大小。`?quality=high\|medium\|low` 指定級別、`?ao=only` 只看接觸陰影；`?pause`、`?movie` 時級別固定。在展示電腦上量幀率用 `?fps=1`，或 `export.mjs <專案…> --measure` 出一個雙擊就量的壓縮檔（`core/ui/fps-bench.js`）。說明在 `core/ui/post.js` |
| 外觀加工（選用） | `createStage({ look: 'workshop' })`＋場景建好後 `dressScene(scene)`（`@core/ui/dress.js`）：倒角、六種表面細節、廠房環境光。只在 `main.js` 呼叫，不要放進 `project.js`；材質判斷不對時寫 `material.userData.surface = 'paint'`（不加工寫 `'none'`）；`?dress=0` 退回原樣比對 |
| 合併繪製（選用） | 零件多、繪製次數高（每格數千次以上）的站：`installShell` 之後 `const batch = qp.get('batch') === '0' ? null : batchScene(scene)`（`@core/ui/draw-batch.js`），繪製時 `batch ? batch.draw(render) : render()`，主畫面與相機子畫面都包進去。只在 `main.js` 呼叫；`?batch=0` 關閉比對。變形網格（拖鏈線芯、懸垂線）自動不合併；大場景常近拍或有相機子畫面時加 `{ perObjectFrustumCulled: true }`（1.52.0） |
| 離線主圖 | `node core/tools/hero.mjs <站> --view iso --t 20 --studio`：光線追蹤的靜態圖（提案封面用），和網頁同一個場景、視角與時間；看構圖加 `--samples 50`，正式圖 300 以上；偏亮或偏暗用 `--exposure` 調 |
| 小螢幕與觸控 | 版面骨架固定為 `#topbar`（`.brand`、`#stations`、`.views`）、`#side`／`#left`、`#bottombar`（`#playBtn`、`#timeline`、`#clock`、`.stepRow`），並呼叫 `createViewerWorkspace`：≤900 px、觸控平板 ≤1100 px 與橫向手機自動改精簡版面（☰ 製程與視角、⚙ 播放設定、工具列開側欄，畫布全寬），較大的觸控平板加大點按目標；專案 CSS 不要再寫隱藏或縮小這些區塊的窄螢幕規則 |
| 相機子畫面與焦點追隨 | `createViewerWorkspace`（`@core/ui/viewer-workspace.js`）：`renderCamera`（3D 相機；模擬檢測影像加 `dark: true`，不跟著淺色主題變亮）、`renderImage`（2D 示意影像）、`setSources`（來源選單＋自動切換）、`startFollowing`／`stopFollowing`，`focusOffset` 可為函式；`getFocus()` 回傳 null（目標離線）時保持視角，目標重新出現時平移回去；`setCameraVisible(v)`、`cameraVisible`、`onCameraVisibilityChange((visible, { by }) => …)` 由程式開關相機視窗並分辨是不是使用者按的（1.54.0），不要直接改 `#showPip` |
| 電控檢視器 | `createElectricalInspector({ …, overviewId: 'QS1' })`（`@core/electrical/electrical-inspector.js`）回傳 `update(state)`、`selectById(id, { focus })`、`overview()`、`selectedId`、`open`（1.54.0），不要直接改 `#electrical-inspector` 的選單 |
| window.sim | `exposeSim({ seekTo, setView, views, total, play, pause, … })` |
| 圖示 | 每頁 `<link rel="icon" href="../core/favicon.svg" type="image/svg+xml">` |

## 步驟特寫（簡報用）

評估簡報的「步驟流程」與「步驟特寫」頁，用站的 `deck-steps.json`（和 `project.json` 放一起，進版控）指定每一步拍什麼：

```json
{
  "title": "步驟流程：從台車取出到插入機櫃",
  "query": "",
  "groups": { "A": "A 取料：全程不離開支撐面", "N": "異常：需要時才做" },
  "branches": ["N"],
  "note": "步驟 {n:a-pull} 每台一次，3D 排程 {sum:a-pull..a-pull} s",
  "steps": [
    { "id": "a-pull", "group": "A", "title": "薄拉板拉出伺服器",
      "event": "拉板拉出伺服器", "nth": 1, "at": 0.6,
      "span": { "from": "拉板伸入", "to": "拉板拉出伺服器" },
      "camera": { "anchor": "server 2", "pos": [340, 40, -600], "look": [340, 10, -243] },
      "points": ["重點 1", "重點 2"],
      "marks": [{ "object": "server latch tab", "text": "藍色拉扣" }, { "pos": [350, 0, -243], "text": "拉扣撥爪" }] }
  ]
}
```

| 欄位 | 說明 |
|---|---|
| `event`、`nth`、`at` | 比對排程事件名稱的正規表示式、第幾個符合的（從 1，預設 1）、事件進行到幾成時拍（0～1，預設 0.5）。也可以改用 `t`（秒），兩者擇一；用 `event` 排程改了不用改檔 |
| `span` | 步驟時間從 `from` 開始算到 `to` 結束：`from` 取拍攝點之前最近的一個，`to` 取 `from` 之後的第一個。不寫就用 `event` 本身的長度；`"seconds": false` 不顯示時間。步驟序列（`createStepSequence`）裡有名稱的步驟後面常接著沒名稱的動作，要用 `span` 才算得到全長 |
| `view` 或 `camera` | 擇一。`camera` 的 `pos`、`look` 是世界座標 mm；有 `anchor`（物件名稱，完全相符優先，其次正規表示式，只取看得見的）時是相對該物件原點的偏移，不跟著旋轉 |
| `points`、`marks` | 重點最多 3 條、每條 34 個全形字；標註最多 4 個、每個 10 字。標註用 `object`（包圍盒中心；多個時先取落在圖內的，再取離相機最近的）或 `pos`（沿用 `camera` 的 `anchor`，也可以自己寫 `anchor`） |
| `branches`、`note` | 選填，都寫在最外層。`branches`：不在主流程裡的組別（異常、換料），總覽頁的這幾步不畫箭頭、時間用淺色。`note`：總覽頁尾的一句說明（60 字內）；`{n:步驟 id}` 換成簡報上的編號、`{sum:起..訖}`（兩個都是步驟 id）換成這幾步的時間合計，用到的步驟沒拍到時整句不放 |
| `title`、`id`、`group` | `groups` 的值是組名（文字）；`title` 最多 14 字；`id` 只用英文、數字、`-`、`_`（會用在檔名）；步驟 6～12 個，最多 16 個 |

```powershell
node core/tools/steps.mjs <站> --list                     # 視角與事件名稱（寫設定檔時查）
node core/tools/steps.mjs <站> --check                    # 只檢查事件、視角、物件找不找得到
node core/tools/steps.mjs <站> [--only id,id] [--size 1280x800] [--out 資料夾]   # 拍到站的 docs/steps/（只留本機）
```

圖片與 `steps.json` 在全部拍完後一起寫入，拍到一半中斷不會動到上一次的結果；某一步出錯會列出來，其他步驟照拍。產生簡報時，截圖還沒拍或過期會自動執行。訊息裡「可能被…擋住」是從相機往標註點看到別的零件，換個角度或改標註點。

## 檢查

```powershell
node core/tools/check.mjs                  # 全部專案完整檢查
node core/tools/check.mjs Chemical         # 單一專案
node core/tools/check.mjs --quick          # 部署前快速檢查（GitHub Actions 分成 --core-only 與 --shard 1/4～4/4 平行跑）
node core/tools/check.mjs --only scene     # 只跑某項
node core/tools/check.mjs --quick --jobs 3 # 同時跑 3 站（每站輸出跑完才一起印）
node core/tools/ci-check.mjs --base <commit> --shard 1/4 --dry-run   # CI 依改動選站的判斷（只改站時只跑那些站）
```

layout、solar、bom、dynamics、motion、determinism 在同一個行程依序跑、共用每個情境的場景（`verify/run.mjs` 給逗號分隔的多項），結果仍是各自一列、各自寫 review。

| 檢查 | 快速 | 內容 |
|---|---|---|
| `models`（core） | ✓ | 每個共用模型以預設參數建立，狀態走完全範圍，做干涉與重合面檢查（`core/review/models.json`） |
| `modules`（core） | ✓ | 每個機構模組以預設參數與每個規格系列的端點建立：契約（介面埠、動作、BOM、電控格式）、系列判定、決定性、狀態走完全範圍的干涉與重合面（`core/review/modules.json`）；還沒有模組時照常通過 |
| `examples`（core） | ✓ | 第二段範例（`examples/segment2`）的電控與配線檢查 |
| `machine`（core） | ✓ | 設計資料範例（`examples/machine`）兩個配方的干涉、倒序與手臂速度；無頭 Chrome 編譯的步驟時間與零件位置和 Node 相同（差 ≤ 1e-6） |
| `twin`（core） | ✓ | `node --test core/twin/test/*.test.mjs`：分框、握手、鎖步順序、增量 state、cmd 與動態、六種故障、感測器、決定性（兩個工作階段、兩個行程逐位元相同）、即時模式、TCP 連線（含被拒連線送 RST）、聯調回饋 P1～P4 的回歸、孿生用 schema 定位與版本檢查，以及 `core/twin` 沒有掛鐘、亂數、`node:*`、schema import 的靜態檢查。找不到相鄰的 AutoSequence/schema 時，需要它的項目略過並寫出略過幾項 |
| `physics`（core） | ✓ | 物理範例（`examples/physics`）七個情境（剛體四個，線材、布料、流體各一個）在 Node 烘焙兩次相同、無頭 Chrome 的雜湊和 Node 相同、分析數字合理 |
| `dynamics`（core） | ✓ | 手臂動力學（`examples/dynamics`）：MuJoCo 靜態重力扭矩對照獨立手算（差 ≤ 1e-9 N·m）、同一段軌跡算兩次相同、檢查列齊全 |
| `solar`（core） | ✓ | `solar/test/browser-check.mjs`：SPA、追日＋Perez、BVH 遮陰、全年發電的工作量在 Node 跑兩次、無頭 Chrome 跑一次，雜湊逐位元相同 |
| `engineering`（core） | ✓ | `structure/`（含 piping）、`geo/`、`solar/`、`physics/`（布料、流體、天候、scene 略過規則）、`electrical/`、`anim/`、`tools/`、`robot/`、`models/`、`modules/`、`verify/`、`machine/`、`edit/`、`ui/` 的 `test/*.test.mjs` 與根目錄 `tools/cfd/test/`、`tools/mech/test/` 的 node:test 單元測試（手算值、PROJ 參考座標、合成 GeoTIFF／LAS／LAZ、決定性） |
| `structure` | ✓ | 開發架構（不管專案是哪個工具做的）：`project.json` 合法且有 `title`、`summary`、`coreVersion`（語意化版本、不超過 `core/VERSION`）；`AGENTS.md`（「規格摘要」不得為空，也不能只寫「見 README」）、`CLAUDE.md`（引用 `@AGENTS.md`）；本庫的站有 `.claude/settings.json` 寫檔關卡；`docs/` 被 git 忽略；`web/` 每個 HTML 連 `../core/favicon.svg`、importmap 的 `@core/` 指到 `../core/`。跑全部專案時另查 `project-site/` 底下沒有 `web/index.html` 的資料夾（`core · structure`）。pre-commit 也會檢查這次提交到的站 |
| `names` | ✓ | 專案資料夾（不含 `docs/`、`TEMP/`）不得出現用戶名稱；名單只放本機 `.private/client-names.txt`（studio 工作區是 `.studio/client-names.txt`），沒有名單就略過。pre-commit 也會掃要提交的內容 |
| `imports` | ✓ | 從 index.html 走遍 import 圖，找不到的檔案（部署後才會壞的路徑） |
| `determinism` | ✓ | 40 個時間點順序與倒序取樣，所有可見物件的世界矩陣必須相同 |
| `layout` | ✓ | `layoutChecks()` 全數通過 |
| `scene` | ✓ | 動態干涉、靜態架設相撞、重合面閃爍；結果寫入 `review/scene-verification.json/.txt`；曲面件以頂點加邊上每 20 mm 的點複核；會改 scale 的關節只對直接父群組放行；移動件直接掛在場景底下時不算「裝在某台設備上」，撞到固定件照樣算干涉，伸縮件對同樣直接掛著的移動件也是（1.47.0 起；舊站的列在 `unhosted` 只警告，`project.json` 有 `strict` 的新站會擋）；同模組的固定件預設不比，`verify.compareFixed(a, b, ctx)` 可以指定要比的組合。結果的 `suspects`（1.49.0 起；1.50.0 起 `strict` 的站會擋，舊站只警告；確定合理的接觸寫窄的 `verify.allow`）列出放行規則蓋掉的疑似穿插：`container` 靠安裝關係放行、一開始沒碰後來才穿進去，`thin` 穿過薄板，`models` 同模組兩個模型實例互疊，`instanced` 牽涉 InstancedMesh（逐個實例比對，最大邊不到 20 mm 或超過 400 個的只記數量）。`userData.groundMark = true` 的貼地示意件（管溝、標線）不參與干涉，只檢查重合面 |
| `physics` | ✓ | 用 `core/physics` 的站（`project.physics`）：再烘焙一次雜湊相同、靜止接觸穿透 ≤ 8 mm、烘焙時間 ≤ 10 s（`verify.physics` 可改）；結果寫入 `review/physics-checks.json`；沒有用物理就略過 |
| `electrical` | ✓ | 場景有電控元件或電盤時：元件在櫃內、編號不重複、機身不重疊、櫃內連線不穿元件、穿板孔與接頭；`verify.cables` 有宣告時另做配線動態取樣（線路與拖鏈對障礙物；當下沒有顯示的件不算，隱藏但要算的碰撞體標 `userData.collider`，1.47.1 起）。結果寫入 `review/electrical-checks.json`；沒有電控就略過 |
| `bom` | ✓ | 場景的共用模型（`userData.coreModel`，優先用 `partRef` 編號）對照平台的 BOM：場景有但沒列進成本、成本表有模型但場景沒畫（標 `noScene` 的除外）；標 `noBom` 的現場既有設備不算。舊站只警告；新站（`project.json` 的 `strict`）有落差、或沒有成本表就不通過，並提醒還沒產生評估簡報。本機沒有平台資料庫（例如 CI）就略過。結果寫入 `review/bom-checks.json` |
| `solar` | ✓ | `project.verify.solar` 宣告的光伏陣列（固定式或單軸追日）：冬至 9～15 時列間遮陰 ≤ `tol`（預設 0.5%）；對照組把排距縮成 90%（追日的回溯仍用設計排距）一定要抓得到遮陰，抓不到代表檢查放水；追日另列真追日的遮陰（資訊）；有 `obstacles`（`box`、`quads`、`terrain`）時另列含外部遮擋的最大遮陰（給 `obstacleTol` 才判定）。可以用 `structure`（core/structure 的鋼構參數＋方位）取代 `layout`：板片照鋼構實際算、排距對照組重算鋼構、鋼構的檢查列一起列。有 `energy`（天候檔、pdc0、預期值）時另列全年發電，和預期值（例如 pvlib）或上次結果相差 ≤ 2%（`SITE_PRECISION.energyRel`）。沒宣告就略過。結果寫入 `review/solar-checks.json`（`core/verify/solar.mjs`） |
| `dynamics` | ✓ | `project.verify.dynamics.arms` 宣告的手臂（型號 `denso-vs068` 或 spec 物件、負載（數值，或回傳 `estimatePayload` 結果的函式）、`sample(t)` 關節角、倒裝或斜裝時的 `gravity`（基座座標））：MuJoCo 逆動力學的每軸峰值扭矩對型錄上限、負載質量、手腕力矩與慣量、軌跡連續。**只警告**（超過的列標 `warn`，不擋）；型號不存在才失敗。沒宣告就略過。結果寫入 `review/dynamics-checks.json`（`core/verify/dynamics.mjs`） |
| `motion` | ✓ | 場景裡 core 手臂模型（`userData.robot`，`tagArm` 標記）與 `project.verify.motion.arms` 另外宣告的手臂：沿週期取樣關節值，快的地方自動加密。警告三種情況：超過**最高速度**（`RATING.max`）、超出可動範圍、姿態跳換（一瞬間換到另一個姿態，不計入峰值）。只高於規劃速度（`RATING.plan`）不警告、在說明裡註明；最高速度是假設值時也會註明。預設**只警告**；`project.json` 的 `gates` 列了 `motion` 的站有警告就不通過（1.30.0）。播放有快轉、慢動作或凍結時給 `verify.motion.clock = (t, 手臂名稱) => 製程時間`，速度依製程時間換算。`verify.motion = false` 整站不做、`ignore` 排除某支手臂。沒有手臂就略過。結果寫入 `review/motion-checks.json`（`core/verify/motion.mjs`） |
| `ui` |  | 標準互動測試（`core/tools/ui-check.mjs`）：桌面、手機直向、手機橫向、觸控平板四種尺寸，檢查載入與主控台錯誤、版面不溢出、畫布面積、播放／暫停、上一步／下一步／步驟選單、視角按鈕與選單收合、側欄、標籤在畫布內且（精簡版面）不重疊、點按目標 ≥ 30 px、`?movie`；結果寫入 `review/ui-check.json`，`--shots 資料夾` 另存截圖；`project.json` 的 `ui.skip`／`ui.params` 可設定 |
| 專案自有 | 依 `checks` | `project.json` 的 `checks.quick`／`checks.full` |

場景傾印與比對（把站內零件換成共用模型、或改 core 的幾何之後，確認畫出來的東西沒變）：

```powershell
node core/tools/scene-dump.mjs <專案> --out TEMP/<名>-before.json     # 改之前
node core/tools/scene-dump.mjs <專案> --out TEMP/<名>-after.json      # 改之後
node core/tools/scene-dump.mjs --diff TEMP/<名>-before.json TEMP/<名>-after.json [--ignore-names] [--show 8] [--all]
```

傾印用網頁同一份 `project.js` 建場景（所有情境、預設 9 個時間點，`--times N` 可改），記下每個零件的幾何、頂點雜湊、世界矩陣（1e-6）、材質屬性、陰影旗標、可見性、名稱與 `routingHardware`，以及燈光與虛擬相機；同一時間點內排序，所以多一層群組或建立順序不同不算差異，同一份場景重跑的檔案逐位元組相同。比對列出每個情境、時間點缺少／多出／不同的零件與差在哪個欄位，走線五金另外統計；完全相同離開碼 0、有差異 1。`--ignore-names` 不比一般零件的名稱。它不比群組階層、`userData`、貼圖內容與時間點之間的動作，檢查與截圖仍然要跑。

另有兩個不在 check.mjs 裡、給 studio 渲染補強守門用的工具：`node core/tools/run.mjs <專案> ../../core/verify/run.mjs fingerprint`（印出一行排程指紋 JSON）、`node core/tools/perf-check.mjs <專案> [--out 檔案]`（各視角三角面、draw call 與手機幀率）。

## 運動、碰撞與物理（評估平台 Q8、Q9）

做評估時，動作與空間要能回答「做不做得到、要多久」。core 提供四類工具，都只讀場景與排程、不改站的行為：

| 問題 | 工具 | 用法 |
|---|---|---|
| 手臂到不到得了 | `robot/reach.js` | `reachByIK(arm, tcp, points)`：6 軸手臂用 IK（多組初值）求解每個工作點，誤差 ≤ 1 mm 才算到得了；`reachByEnvelope({ base, rMin, rMax, yMin, yMax }, points)`：SCARA、並聯手臂用工作空間包絡。回傳的列直接放進 `layoutChecks` |
| 會不會撞 | `verify/scene.mjs`（`scene` 檢查） | 沿動畫取樣的動態干涉、固定件架設相撞、重合面閃爍（見「檢查」） |
| 節拍與瓶頸 | `anim/cycle.js` | `cycleReport(project)`：從排程事件算各站佔用時間、稼動率、瓶頸；`project.cycleTime`（秒／件）沒給就用動畫總長。`node core/tools/run.mjs <站> ../../core/verify/run.mjs cycle` 印一行 JSON；studio 在評估案的 3D 完成後把它回填到可行性分析 |
| 物料怎麼流、會不會掉 | `physics/` | 剛體動力學（Rapier 決定性版）：輸送物料流、掉落與滑槽、料箱堆積與可抓取件、夾取穩定；預先烘焙、`apply(t)` 只取樣（說明在 `physics/README.md`，範例 `/core/examples/physics/`） |

場景和成本表要一致：用元件庫的設備時以 `models/parts.js` 的 `fromPart('P-xxxxx')` 建立（模型根帶 `partRef`），自己畫的用 `tagPart` 標編號，現場既有、不採購的設備在根群組標 `userData.noBom = '原因'`。`bom` 檢查會列出場景有但成本表沒有、成本表有但場景沒畫的項目（舊站只警告，新站會擋）。

## 回歸比對（改共用模組或渲染時）

```powershell
node core/tools/shots.mjs --out TEMP/shots-base                          # 先拍基準
node core/tools/shots.mjs --out TEMP/shots-new --compare TEMP/shots-base # 改完比對
python core/tools/compare-review.py TEMP/review-base                     # review JSON 結果比對
```

每站拍 `iso`（0 與總長 97%）加上每個視角各一張（清單見上方 `project.json` 的 `shots`，時間輪流取總長的 12%、31%、50%、69%、88%）；預設埠 8790，平行執行時用 `--port` 錯開。截圖在同一台機器重拍差異為 0，超過門檻（預設 0.2% 像素，`--max` 可改；像素容差 `--tol` 預設 24）的會另存 `.diff.png`。工作目錄已經有改動時，基準改在 `git worktree add <暫存資料夾> HEAD` 開的 worktree 裡拍，用完 `git worktree remove`（根目錄 `AGENTS.md`「檢查與回歸的做法」）。

## GitHub Pages

`.github/workflows/pages.yml` 會先跑 `check.mjs --quick`（5 個工作平行：`--core-only`、`--shard 1/4`～`4/4`），全部通過再用 `tools/build-site.mjs _site` 建置。新增專案只要有 `web/index.html` 與 `project.json` 就會出現在首頁，不必改工作流程。
