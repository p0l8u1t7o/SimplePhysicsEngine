# 鋁基產氫燃料電池發電系統

雙槽鋁水反應連續產氫，經緩衝罐與氣液分離供 5 kW 燃料電池發電

由 `node core/tools/new-project.mjs` 從 `core/template` 建立。框架說明見 [core/README.md](../../core/README.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "AluminumHydrogen"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "AluminumHydrogen"
```

開啟 http://127.0.0.1:8770/AluminumHydrogen/。網址參數：`?pause&t=170&view=reactorA`、`?xray=0`（槽體不透視）、`?shell=0`（拿掉側板與門）、`?shadow=0`、`?cam=x,y,z,tx,ty,tz`。視角：全景、正面、A 槽換匣、緩衝與泵、發電機櫃、控制箱、俯視；側欄「控制箱內部」打開控制箱門看背板。

手機、平板與橫向手機自動改用精簡版面（☰ 製程與視角、⚙ 播放設定、工具列 ◨ 開側欄、▣ 相機視窗、◎ 追隨工件），由 `createViewerWorkspace` 處理。工具列的主題按鈕可切換跟隨系統／淺色／深色（`?theme=light|dark` 指定），`?quality=high|medium|low` 指定畫質、`?dress=0` 關閉外觀加工。

## 檢查

```powershell
node ../../core/tools/check.mjs "AluminumHydrogen"          # 完整：import 路徑、結構、用戶名稱、倒序一致、空間檢核、全場干涉與閃爍、配線與電盤、物理、BOM 一致性、太陽能遮陰與手臂動力學（有宣告才跑）、四種尺寸的介面測試（ui）、本專案檢查
node ../../core/tools/check.mjs "AluminumHydrogen" --quick  # 部署前快速檢查
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `project.json` | 標題、首頁說明、檢查清單 |
| `web/index.html` | 標準版面骨架：`#topbar`（`.brand`、`#stations`、`.views` 視角按鈕 `data-view`）、`#side`（`.card`）、`#bottombar`（`.ctl`、`.stepRow`、`#timeline`、`#clock`） |
| `web/css/style.css` | 本站自己的面板樣式與製程線顏色（桌面版面與主題由 `core/ui/shell/shell.css`、窄螢幕規則由 `core/ui/viewer-workspace.css` 負責） |
| `web/js/project.js` | 建立場景、8 段站別、整個故事的時間軸（待命 → 黃金 60 秒 → 穩態 → B 槽預啟動 → 併聯 → A 槽退場 → 換匣 → 除氧待命）、`apply(t)`、HMI 畫面、空間檢核、全場檢查設定 |
| `web/js/layout.js` | 配置尺寸與製程參數（報價單、規格表、簡報的數字；示意值有註明） |
| `web/js/reactor.js` | 產氫桶：透視槽體、水冷套與加熱包、噴嘴、PTFE 液位管與光學液位開關、卡榫鎖環＋耳軸氣缸、翻蓋、水位、氣泡、渦流與冷卻水螺旋 |
| `web/js/cartridge.js` | 燃料匣（30 片鋁板，依剩餘燃料變薄、變白） |
| `web/js/plant.js` | 緩衝桶、氣液分離器、真空泵、出水泵、純水槽、蠕動泵、MFC、排氣管與全部配管（含流動光點） |
| `web/js/power.js` | 發電機櫃：燃料電池模組、IT8010 電子負載、48 V 啟動電池、匯流排、散熱水箱、冷卻軟管與動力電纜 |
| `web/js/skid.js`／`outside.js`／`electrical.js` | 機架與門、狀態燈、開蓋許可按鈕；廢液桶、燃料匣台車、作業員；控制箱（第二段電控、外露線路） |
| `web/js/field-wiring.js` | JB-1 到各閥件、感測器、泵的現場配線與線槽（第二段） |
| `web/js/optimize.js` | 網頁端效能：合併固定件、小零件不投影（不影響檢查） |
| `web/js/parts.js`／`refs.js` | 站內暫代的閥件、儀表、配管工具與材質；元件編號對照 |
| `web/js/main.js` | 舞台（`look`／`extent`／畫質分級）、外觀加工與主題、`createViewerWorkspace`、視角、站別按鈕、3D 標籤、播放列、面板、`exposeSim` |
| `tools/verify-details.mjs`／`verify-field.mjs` | 完整檢查：倒序與跳播的可見狀態、粒子、配線完整性與開蓋全角度 |
| `tools/verify.mjs` | 製程規則：併入壓差、有壓不可開、燃料電池入口壓力、溫度 60 ± 2 °C、交棒壓力波動、供電不中斷、換匣後除氧 |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |
