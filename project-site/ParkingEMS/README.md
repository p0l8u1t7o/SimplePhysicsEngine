# 停車場光儲充能源服務

三種場型（旗艦型光儲充、住商型與都會型市電儲能充電）的建置流程、全天 EMS 調度與停充整合

由 `node core/tools/new-project.mjs` 從 `core/template` 建立。框架說明見 [core/README.md](../../core/README.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "ParkingEMS"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "ParkingEMS"
```

開啟 http://127.0.0.1:8770/ParkingEMS/。網址參數：`?site=flagship｜mixed｜urban`（場型，側欄「場型」也能切換）、`?theme=light｜dark`、`?quality=high｜medium｜low`、`?dress=0`（不做外觀加工，比對用）、`?pause&t=110&view=charging`、`?shadow=0`、`?cam=x,y,z,tx,ty,tz`。

視角：全景、入口、能源區、充電區、車棚（旗艦型）、俯視、追車（追客戶車輛）。側欄：場型與場地條件、目前動作、能源調度（時刻、時段、光電、充電負載、儲能、SOC、市電對契約容量）、客戶充電、充電樁狀態、三種場型比較、空間檢核。相機視窗可切換「EMS 調度畫面」（全天曲線與目前時刻）、「充電區監視器（虛擬）」與「入口車辨（虛擬）」。

所有容量、需求與時段都是假設的示意值（見 `AGENTS.md`），不是場站設計或投資報價。

手機、平板與橫向手機自動改用精簡版面（☰ 製程與視角、⚙ 播放設定、工具列 ◨ 開側欄、▣ 相機視窗、◎ 追隨工件），由 `createViewerWorkspace` 處理。桌面版面與淺色／深色主題由 `core/ui/shell/` 負責（2026-12-23 換用），工具列最後一顆按鈕切換主題；`css/style.css` 只寫本站自己的樣式。

## 檢查

```powershell
node ../../core/tools/check.mjs "ParkingEMS"          # 完整：import 路徑、結構、用戶名稱、倒序一致、空間檢核、全場干涉與閃爍、配線與電盤、物理、BOM 一致性、太陽能遮陰與手臂動力學（有宣告才跑）、四種尺寸的介面測試（ui）、本專案檢查
node ../../core/tools/check.mjs "ParkingEMS" --quick  # 部署前快速檢查
```

- 三種場型都跑（預設旗艦型，`project.json` 的 `variants` 加住商型、都會型）。electrical、physics、bom 是明確略過：站內沒有櫃內電控、沒用剛體動力學、平台還沒有本站的 BOM，不能解讀成這幾項驗收通過。
- `tools/verify.mjs` 一併執行 `verify-details.mjs`（細節的正序／倒序、操作端點、燈光與能量流方向）與 `verify-realism.mjs`（手與槍把接觸、固定骨長、槍線端點、操作期間車輛靜止、授權前無供電、倒車互鎖），結果分別在 `review/verification.json`、`animation-details.json`、`render-realism.json`。
- scene 檢查略過車輛的裝飾件（輪圈、輪輻、座椅、燈、車牌、飾條、把手、窗柱），車身、車廂玻璃與車頂、後視鏡、車門、輪胎與充電口仍代表車的碰撞外形；人物標 `operatorProxy` 不檢查，連接器與動態槍線照常檢查。

瀏覽器工具與排程指紋（從根目錄執行）：

```powershell
node project-site/ParkingEMS/tools/verify-cinematic.mjs TEMP/pems-cinema/pipeline 8854   # 素材雜湊、三場型桌面／手機／標準深度渲染、強制缺檔降級
node project-site/ParkingEMS/tools/render-realism.mjs TEMP/pems-realism-shots 8848       # 三場型 31 個固定畫面＋本機無頭瀏覽器幀時間
node core/tools/run.mjs ParkingEMS ../../core/verify/run.mjs fingerprint                  # 排程指紋（腳本路徑相對於本站資料夾）
```

2026-10-14 已批准重排客戶動作，舊版 events／total／時間指紋不再相等（`review/fingerprint-comparison.json`）；車輛道路幾何與 EMS 規則沿用。驗證以新時序的互鎖、倒序一致與能源守恆為準。各輪的瀏覽器結果與資料限制見 [review/detail-pass.md](review/detail-pass.md)、[review/render-realism.md](review/render-realism.md)、[review/cinematic-render.md](review/cinematic-render.md)。

## 動畫細節

- 三種場型共用「開門下車 → 走到槍座 → 取槍 → 持槍步行 → 插槍授權 → 回座 → 下車拔槍 → 歸槍 → 回座關門 → 倒車」流程。步行以 1.05 m/s、上下車各 2.6 秒作展示假設；轉身、退槍與充電口蓋連續取樣。固定長度的上臂／前臂以關節與軀幹前傾追隨槍把。人體仍標 `operatorProxy`，不代表人體碰撞或安全驗證；連接器與動態槍線仍進場景檢查。
- 客戶操作段已延長；旗艦／住商／都會總長約 157.3／124.1／143.6 秒。車門關閉、駕駛回座與歸槍完成後才倒車。槍線採固定線段的下垂曲線，兩端持續連接樁體與槍把，沒有做繩索動力學、固定線長或廠商電纜可達認證。
- 車體改為分段曲面、斜風擋、側窗、窗柱、可開前門、座椅、後視鏡、輪胎與輪圈；背景占位車共享車身幾何並保留實例化。輪圈依路徑弧長／輪胎半徑轉動，倒車反轉；移動車輛依日夜亮頭燈，客戶車輛有煞車燈、倒車燈、充電口蓋與車牌 `EVA-0588`（示意）。
- AC／DC 螢幕依序顯示「確認費率（示意）→ 授權 → 啟動成功 → 充電中／排程等待 → 完成」，功率與已充電量取自既有 EMS 模型。車載 SOC 僅以 **60 kWh 電池、起始 30%** 換算作顯示假設，與能源區的儲能 SOC 分開，不回寫能源模型。繳費機與出口顯示「停車＋充電合併結算 ✓」，金額只有「示意」。
- 相機視窗的「入口車辨（虛擬）」：3D 影像、與既有補光時窗同步的掃描光束、車牌四角投影框。投影會排除背面與遮擋，不是 OCR 或辨識精度驗證。虛擬取像點相對原相機往閘桿內側偏移，避免機殼及車側遮蔽；原有相機實體位置不變。
- 施工新增基礎暗色剖面、鋼筋籠、配管前開挖與配管後回填的管溝、第一吊前的載貨平板車、施工告示牌「分區施工　照常營業」、指揮及模組安裝姿勢。地下坑是地表剖面示意，沒有對地坪做布林開孔；貨車卸料與後續批次配送尚未逐件演出。原始吊裝、建置及能源數值不變。
- 瀝青／混凝土／草地採固定種子紋理；補入口排水格柵、止輪擋、檢修蓋、建物樓層／陽台／屋頂與分枝樹冠。車棚補 I 型鋼、錨栓、模組電池片、邊框、線槽、天溝與接至柱側的落水管；圍籬改為可透視網孔與鋼管框。線槽與集水管在屋面就位後安裝，避免穿過主樑。
- 能量流箭頭依功率正負、大小改變方向、透明度與速度。能源區數值牌只在營運情境顯示。天空、霧與金屬環境反射隨日夜改變；旗艦型有棚底 LED，每場以 4～5 盞無陰影 SpotLight 補足路燈照明。網頁的淺色／深色主題只換介面與 EMS 調度圖，3D 的天空、地面與燈光只跟著場景時刻變。環境反射使用一次預烘的天空貼圖與日夜強度調整，並非逐時光線追蹤。
- 儲能／EMS／配電櫃外增加門把、格柵、消防偵測器、急停、接地端子與警示；EMS 螢幕補上契約容量與限功率狀態。附件是外觀示意，**未建立櫃內電控與消防迴路**，因此 electrical 檢查仍為略過，不能據此聲稱電控驗收通過。
- `?movie` 使用事件複本設定施工、能源區與客戶情境的鏡頭偏移及焦點；不修改時間軸事件。片頭與片尾用「全景」視角的鏡位。充電區改從車道側看充電樁正面，桌面也啟用標籤避讓。

尚未做：預拌車澆置、吊車撐腳收放（撐腳是基準指紋的原有移動物件，收放會改變它的世界座標）、櫃內電控與完整施工物流；要做時另以有設計依據的資料擴充。

## 渲染品質（2026-10-14 第二輪，2026-12-23 改用 core 畫質分級）

三級畫質用 core 的 `createStage({ quality: 'auto' })`（`core/ui/post.js`），依裝置選起始級別，桌面太慢時自動降一級；可用 `?quality=high｜medium｜low` 指定：

| 級別 | 接觸陰影（半徑 400 mm、厚度 160 mm） | 太陽陰影 | DPR 上限 | 天空 |
|---|---|---|---|---|
| 高（桌面預設） | 全解析度＋4× MSAA | 4096 | 1.5 | 4K |
| 中 | 半解析度＋4× MSAA | 1024 | 1.25 | 依載入時的級別 |
| 低（手機、平板預設） | 無，直接渲染 | 1024 | 1 | 1K |

原本站內的 `cinematic-renderer.js`（HDR 接觸遮蔽與亮部擴散）2026-12-23 移除，接觸遮蔽由 core 的接觸陰影取代；燈具邊緣的微弱擴散不再有，半透明件改在顯示色彩空間疊色，高畫質的車窗反光比原本平（和原本的低畫質相同）；[第二輪驗證](review/cinematic-render.md)裡的後處理說明與效能數字是當時的版本。HDR 環境反射、瀝青／混凝土 PBR 紋理沿用。外觀加工（`core/ui/dress.js` 的倒角與表面細節）只做充電樁、能源區櫃體、車棚鋼構、閘門與路燈；車輛、建物、植栽與鋪面不做倒角（槍線、車底等和設備共用材質的小零件會帶到表面細節）。

三場型共用加密車體／曲面玻璃／輪胎、實例化薄葉樹冠及立體建物窗框。素材封裝於 `web/assets/`，來源與授權見 [素材說明](web/assets/README.md)。表面貼圖逾時 8 秒、HDRI 逾時 20 秒，缺檔時顯示提示並保留基本材質／天空。`window.sim.renderQuality`、`window.sim.assets` 可查實際模式與素材狀態。

桌面 30 FPS 是目標，仍需在展示電腦確認。程序車體／人物與固定 HDRI 尚不等同掃描模型或離線電影渲染，詳見 [本輪驗證](review/cinematic-render.md)。

## 檔案

| 檔案 | 用途 |
|---|---|
| `project.json` | 標題、首頁說明、檢查清單 |
| `web/index.html` | 標準版面骨架：`#topbar`（`.brand`、`#stations`、`.views` 視角按鈕 `data-view`）、`#side`（`.card`）、`#bottombar`（`.ctl`、`.stepRow`、`#timeline`、`#clock`） |
| `web/css/style.css` | 本站自己的樣式與能源代表色（淺色／深色各一組，EMS 調度圖共用）；桌面版面與主題由 `core/ui/shell/shell.css`、窄螢幕規則由 `core/ui/viewer-workspace.css` 負責 |
| `web/js/project.js` | 組裝場景、`apply(t)`（構件出現、吊車、車輛與充電線、閘門、能量流、螢幕）、空間檢核、全場檢查設定（網頁與檢查共用） |
| `web/js/sites.js` | 三種場型的配置與設備規模（假設值集中在這裡）、充電樁安裝位置、比較表 |
| `web/js/energy.js` | 全天 EMS 調度模型與充電需求場次 |
| `web/js/sequence.js` | 三種場型的時間軸、施工構件出現方式、吊裝排程、時鐘對照、客戶車輛腿段與閘門時機 |
| `web/js/lot.js` | 停車場鋪面與標線、街道、建物、植栽、入口閘門、繳費機、路燈、電桿、能源區圍籬與隔音牆 |
| `web/js/models.js` | 設備與車輛模型（core 沒有的暫代，已登記 `core/REQUESTS.md`） |
| `web/js/paths.js` | 車輛路徑（圓角折線、貝茲、倒車） |
| `web/js/vehicles.js` | 參數化轎車外觀（分段曲面車殼、車門、輪胎與輪圈、燈具）；背景車共用網格、以實例化繪製 |
| `web/js/customer-motion.js`、`operator.js` | 客戶上下車、步行、取槍、插拔槍與歸槍的姿勢取樣；固定肢段的兩節手臂 IK（人物是姿勢代理） |
| `web/js/charging-cable.js` | 固定線段數的槍線下垂曲線，兩端接樁體與槍把 |
| `web/js/detail-state.js` | 只取樣既有排程的顯示狀態（輪圈轉角、交易畫面），不改事件與 EMS 數值 |
| `web/js/details.js` | 客戶與能源區的顯示細節（充電樁螢幕、能量流箭頭、櫃體附件、路燈 SpotLight） |
| `web/js/construction-details.js` | 施工細節（基礎剖面、鋼筋籠、管溝開挖與回填、載貨平板車、告示牌） |
| `web/js/lpr-overlay.js` | 入口車辨子畫面：3D 車牌四角投影框（不是 OCR） |
| `web/js/site-details.js`、`surfaces.js` | 場地外觀層（排水溝、鋪面接縫、建物與植栽細節）；固定種子的離線材質紋理 |
| `web/js/outdoor-lighting.js` | 戶外天空、霧與日夜環境反射（不改其他站的照明） |
| `web/js/cinematic-assets.js` | 載入 `web/assets/` 的 PBR 貼圖與 HDRI（逾時與缺檔降級） |
| `web/assets/` | 隨站封裝的素材，來源、授權與雜湊見 [素材說明](web/assets/README.md) |
| `web/js/main.js` | 舞台、日照（太陽方位與夜間照明）、視角、站別與場型切換、3D 標籤、播放列、面板、EMS 調度畫面、`exposeSim`、錄影 |
| `tools/verify.mjs` | 調度的功率平衡與 SOC 連續、契約容量與尖峰規則、上線前無充電車、客戶車輛只在閘門開啟時通過、停妥才插槍 |
| `tools/verify-details.mjs`、`verify-realism.mjs` | 細節與操作連續性檢查（由 `verify.mjs` 一併執行） |
| `tools/verify-cinematic.mjs`、`render-realism.mjs` | 瀏覽器端的渲染管線驗證與固定畫面截圖（不在 `check.mjs` 內，手動執行） |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |
