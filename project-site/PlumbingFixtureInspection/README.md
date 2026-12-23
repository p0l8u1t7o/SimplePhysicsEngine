# 水五金外觀 AOI 檢測機

DENSO VM-60B1：匯入 CAD 自動產生產品檔（A/B 面、遮罩、視角、路徑），偏折術免教導檢測

由 `node core/tools/new-project.mjs` 從 `core/template` 建立。框架說明見 [core/README.md](../../core/README.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "PlumbingFixtureInspection"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "PlumbingFixtureInspection"
```

開啟 http://127.0.0.1:8770/PlumbingFixtureInspection/。網址參數：`?product=gooseneck`（情境：鵝頸出水管）、`?pause&t=40&view=optics`、`?theme=light|dark`（主題，預設跟隨系統）、`?quality=high|medium|low`、`?dress=0`（退回沒有外觀加工的樣子）、`?shadow=0`、`?cam=x,y,z,tx,ty,tz`。

視角：`iso`（全景）、`front`、`load`（上料窗）、`scanner`（3D 快掃）、`optics`（光學艙）、`closeup`（特寫）、`twin`（數位空間）、`electrical`（電盤配線）、`rework`（重工站）、`top`。

手機、平板與橫向手機自動改用精簡版面（☰ 製程與視角、⚙ 播放設定、工具列 ◨ 開側欄、▣ 相機視窗、◎ 追隨工件），由 `createViewerWorkspace` 處理。桌面版面、顏色與淺色／深色主題在 `core/ui/shell/`，`css/style.css` 只寫本站自己的樣式。

## 檢查

```powershell
node ../../core/tools/check.mjs "PlumbingFixtureInspection"          # 完整：import 路徑、結構、用戶名稱、倒序一致、空間檢核、全場干涉與閃爍、配線與電盤、物理、BOM 一致性、太陽能遮陰與手臂動力學（有宣告才跑）、四種尺寸的介面測試（ui）、本專案檢查
node ../../core/tools/check.mjs "PlumbingFixtureInspection" --quick  # 部署前快速檢查
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `project.json` | 標題、首頁說明、檢查清單、情境（鵝頸出水管） |
| `web/index.html`、`web/css/style.css` | 標準版面骨架與本站自己的樣式（桌面版面與主題由 `core/ui/shell/shell.css`、窄螢幕規則由 `core/ui/viewer-workspace.css` 負責） |
| `web/js/layout.js` | 配置與尺寸：機台、手臂、光學艙（甜蜜點、條紋屏、相機選型與 `core/optics` 計算）、掃描位、上料抽屜、轉接頭 |
| `web/js/planner.js`、`raster.js` | 產品檔自動規劃：A/B 面、遮罩、視角集合覆蓋、拍攝順序（Node 與網頁共用） |
| `web/js/products/*.js` | 產品模組（`tools/import-cad.mjs` 產生，勿手改）：網格＋產品檔 |
| `web/js/product-mesh.js` | 產品模組解碼成 three.js 幾何（解碼用 `@core/geom/codec.js`） |
| `web/js/inspection.js` | 產品登錄、判定規則庫、示範候選點 |
| `web/js/cell.js` | 機台、抽屜、光學艙、掃描器、讀碼器、操作螢幕；市購品用 core 模型：抽屜滑軌 `drawerSlide`（`motion.js`）、相機 `visionCamera`、讀碼器 `codeReader`（`vision.js`）、三色燈 `signalTower`、操作面板 `hmi`（`indicators.js`） |
| `web/js/robot.js`、`poses.js` | VM-60B1（core `core/models/robots/denso-vm60b1.js` 的 `createVM60B1`）＋快換器＋轉接頭、逆解選解；產品在各處的姿態 |
| `web/js/sequence.js` | 8 站排程 |
| `web/js/twin.js` | 數位空間 |
| `web/js/effects.js` | 結構光條紋、掃描相機燈、硬體觸發與穩定燈號（全部由主時間 `t` 驅動） |
| `web/js/capture-overlay.js` | 取像後主相機視窗的相位圖 → 曲率圖 → 候選紅圈示意疊圖 |
| `web/js/operator.js` | 作業員上下料姿勢示意（`userData.operatorProxy`，不列入干涉檢查） |
| `web/js/electrical.js` | 下層機櫃電控、抽屜拖鏈與配線（electrical 檢查） |
| `web/js/project.js`、`main.js` | 專案介面、網頁 |
| `tools/import-cad.mjs`、`parametric.mjs` | 匯入 CAD 產生產品檔；參數化示範件 |
| `tools/verify.mjs` | 本站檢查（兩種產品；結果在 `review/verification.json`） |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項、產品檔重產指令（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |
