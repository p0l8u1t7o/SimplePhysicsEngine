# Panel FOUP 生產線自動化規劃

射出後段、清洗乾燥、無塵室組裝、出廠測試四段的產線自動化評估（參數為展示假設）

由 `node core/tools/new-project.mjs` 從 `core/template` 建立。框架說明見 [core/README.md](../../core/README.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "PanelFOUP"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "PanelFOUP"
```

開啟 http://127.0.0.1:8770/PanelFOUP/。情境用網址參數切換：`?size=600`、`?ng=dim`、`?ng=leak`、`?ng=aoi`（側欄「情境」也有連結）。其他參數：`?pause&t=2263&view=assembly`、`?shadow=0`、`?cam=x,y,z,tx,ty,tz`。全長約 1 小時，預設 10 倍速，可勾選「手臂待機時快轉」。

手機、平板與橫向手機自動改用精簡版面（☰ 製程與視角、⚙ 播放設定、工具列 ◨ 開側欄、▣ 相機視窗、◎ 追隨工件），由 `createViewerWorkspace` 處理；桌面版面與淺色／深色主題在 `core/ui/shell/shell.css`，`css/style.css` 只放本站專用的樣式。

## 檢查

```powershell
node ../../core/tools/check.mjs "PanelFOUP"          # 完整：import 路徑、結構、用戶名稱、倒序一致、空間檢核、全場干涉與閃爍、配線與電盤、物理、BOM 一致性、太陽能遮陰與手臂動力學（有宣告才跑）、四種尺寸的介面測試（ui）、本專案檢查
node ../../core/tools/check.mjs "PanelFOUP" --quick  # 部署前快速檢查
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `project.json` | 標題、首頁說明、檢查清單、情境 |
| `web/js/spec.js` | 全部參數（值、單位、來源、說明）、站別清單、配置 |
| `web/js/sequence.js` | 離散事件排程、手臂路徑、互鎖規則（`INTERLOCKS`）、節拍統計 |
| `web/js/project.js` | 建立場景、`apply(t)`、空間與能力檢核、全場檢查設定（網頁與檢查共用） |
| `web/js/front.js` | 前排設備：射出後段、清洗乾燥、清洗載具 |
| `web/js/back.js` | 後排設備：無塵室組裝、測試包裝、組裝托盤；廠房、操作站 |
| `web/js/guard.js` | 圍籬、維修門、跨越梯、濾網站轉盤 |
| `web/js/aoi.js` | 外觀檢測：量測站的外觀模組、成品 AOI |
| `web/js/tools.js`／`kit.js` | 六支手臂與夾爪／手臂共用的解算與包裝 |
| `web/js/items.js` | FOUP 零件：殼體、門、齒排、底板、凸緣、墊圈、濾網、RFID、包裝箱 |
| `web/js/physics.js` | 載具急停滑移的剛體模擬 |
| `web/js/main.js` | 舞台、視角、標籤、側欄（節拍、產能、在製品、檢核、參數來源）、播放列 |
| `tools/verify.mjs` | 流程順序、互鎖、分流、節拍、負載、潔淨邊界、滑移、對照組 |
| `deck-steps.json` | 評估簡報的步驟特寫 |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |
