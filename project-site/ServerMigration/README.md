# 伺服器自動上機設備

L10 伺服器從層架台車取出、掃碼開把手，由 NACHI 手臂插入 L11 機櫃滑軌；插入異常自動退回排料口

由 `node core/tools/new-project.mjs` 從 `core/template` 建立。框架說明見 [core/README.md](../../core/README.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "ServerMigration"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "ServerMigration"
```

開啟 http://127.0.0.1:8770/ServerMigration/。網址參數：`?pause&t=5&view=pick`、`?shadow=0`、`?cam=x,y,z,tx,ty,tz`。

手機、平板與橫向手機自動改用精簡版面（☰ 製程與視角、⚙ 播放設定、工具列 ◨ 開側欄、▣ 相機視窗、◎ 追隨工件），由 `createViewerWorkspace` 處理；桌面版面與淺色／深色主題在 `core/ui/shell/shell.css`，`css/style.css` 只放本站專用的樣式。

## 第二段：電控與配線

依第二段電控提案第 4 版。畫面與表格是配置規劃，不能當施工接線圖或安全認證依據；幾何調整與驗證紀錄見 [第二段開發與驗證紀錄](review/segment2-development.md)。

- 「電盤配線」視角與 ⚡ 檢視器：主櫃剖視、背板元件、13 個穿板接頭、櫃內連線與櫃外接線盒，共 54 個電控元件。
- 「A 站拖鏈」「地軌拖鏈」「夾具 I/O」視角：18 組線槽、CH1～CH4 會動的拖鏈、CH5 支撐梁收線示意。線型、彎曲半徑與重量待選型確認。
- CAM1 顯示把手、前緣與 SN 標籤；CAM2 顯示目標層與 +Z 中軌。來源可手動切換，框選與數值都標示 SIM／示意。
- [電控配置頁](web/electrical.html)：元件表、263 點 I/O、47 組線束路由與交握資料。畫面以主幹與代表分支呈現，不是逐芯配線。

## 檢查

```powershell
node ../../core/tools/check.mjs "ServerMigration"          # 完整：import 路徑、結構、用戶名稱、倒序一致、空間檢核、全場干涉與閃爍、配線與電盤、物理、BOM 一致性、太陽能遮陰與手臂動力學（有宣告才跑）、四種尺寸的介面測試（ui）、本專案檢查
node ../../core/tools/check.mjs "ServerMigration" --quick  # 部署前快速檢查
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `project.json` | 標題、首頁說明、檢查清單 |
| `web/index.html` | 標準版面骨架：`#topbar`（`.brand`、`#stations`、`.views` 視角按鈕 `data-view`）、`#side`（`.card`）、`#bottombar`（`.ctl`、`.stepRow`、`#timeline`、`#clock`） |
| `web/css/style.css` | 本站專用的樣式，用外殼的變數（`--panel`、`--fg`、`--accent`…）；版面與主題在 `core/ui/shell/shell.css`，窄螢幕規則在 `core/ui/viewer-workspace.css` |
| `web/js/project.js` | 建立場景（地面用 `floor()`）、站別、時間軸、`apply(t)`、空間檢核、全場檢查設定（網頁與檢查共用） |
| `web/js/main.js` | 舞台（`look`／`extent`）、`createViewerWorkspace`、視角、站別按鈕、3D 標籤、播放列、面板、`exposeSim` |
| `web/js/electrical.js` | 電盤、現場電控元件、線槽、拖鏈與每格同步 |
| `web/js/electrical-routing.js`／`electrical-motion.js` | 主幹與代表分支、支撐梁收線及手腕線束顯示導向 |
| `web/js/electrical-detail.js` | 子畫面自動切換、固定線的分段與陰影、背板顯示、合併繪製的例外 |
| `web/js/electrical-plan.js` | 核准第二段提案 v4 的只讀前端快照 |
| `web/js/vision.js` | 依取像事件產生世界座標 ROI，所有讀值均為示意 |
| `web/electrical.html`／`web/js/electrical-page.js` | 電控配置、元件、I/O 與路由資料頁 |
| `tools/verify.mjs` | 本專案的製程規則檢查 |
| `tools/segment2-detail.test.mjs` | 子畫面切換、線夾與走線幾何的測試 |
| `tools/levels.mjs` | 各層位的可達與干涉（只在完整檢查跑） |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |
