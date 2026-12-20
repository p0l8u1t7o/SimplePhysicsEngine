# PTFE 襯裡桶蓋開孔焊接切平自動化

大型桶蓋 PTFE/PFA 襯板的開孔、接管熱熔焊接與切平全自動化評估

由 `node core/tools/new-project.mjs` 從 `core/template` 建立。框架說明見 [core/README.md](../../core/README.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "BarrelLidProcessing"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "BarrelLidProcessing"
```

開啟 http://127.0.0.1:8770/BarrelLidProcessing/。網址參數：`?pause&t=28&view=electrical`、`?shadow=0`、`?cam=x,y,z,tx,ty,tz`。

手機、平板與橫向手機自動改用精簡版面（☰ 製程與視角、⚙ 播放設定、工具列 ◨ 開側欄、▣ 相機視窗、◎ 追隨工件），由 `createViewerWorkspace` 處理；`css/style.css` 只寫桌面版面。

## 檢查

```powershell
node ../../core/tools/check.mjs "BarrelLidProcessing"          # 完整：import 路徑、結構、用戶名稱、倒序一致、空間檢核、全場干涉與閃爍、配線與電盤、物理、BOM 一致性、太陽能遮陰與手臂動力學（有宣告才跑）、四種尺寸的介面測試（ui）、本專案檢查
node ../../core/tools/check.mjs "BarrelLidProcessing" --quick  # 部署前快速檢查（只有本站寫入權限時，彙總檔自動改存本站 TEMP/，core 1.28.1 起）
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `project.json` | 標題、首頁說明、檢查清單 |
| `web/index.html` | 標準版面骨架：`#topbar`（`.brand`、`#stations`、`.views` 視角按鈕 `data-view`）、`#side`（`.card`）、`#bottombar`（`.ctl`、`.stepRow`、`#timeline`、`#clock`） |
| `web/css/style.css` | 桌面版面與深色主題（窄螢幕規則由 `core/ui/viewer-workspace.css` 負責，這裡不寫） |
| `web/js/project.js` | 建立場景（地面用 `floor()`）、站別、時間軸、`apply(t)`、空間檢核、全場檢查設定（網頁與檢查共用） |
| `web/js/main.js` | 舞台（`look`／`extent`）、`createViewerWorkspace`、視角、站別按鈕、3D 標籤、播放列、面板、`exposeSim` |
| `tools/verify.mjs` | 本專案的製程規則檢查 |
| `web/js/electrical.js`／`electrical-spec.js` | 五列電盤、RC8A／UPS、穿板接頭、固定線槽、滑座接線盒與背光盤升降配線 |
| `web/js/electrical-batch.js`／`render-budget.js` | 展示端靜態電控批次、線管直線簡化；原始幾何、元件選取與工程標記保留 |
| `web/js/vision.js` | 單台手臂相機的示意疊圖與取像狀態；停放及移動不顯示判定 |
| `tools/verify-segment2.mjs` | 方向掃描 12 張＋逐孔取像 12 次、方向補正、同心度疊圖、視野、光源互斥、倒序顯示與升降拖鏈端點檢查 |
| `tools/verify-render-budget.mjs` | 合併前後排程、元件外框、raycast、連線高亮、剖視及工程標記回歸 |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |

## 第二段展示與驗證邊界

### 本輪變更（手機效能，2026-12-20）

| 量測 | draw calls 最大值 | 三角面最大值 | 幾何最大值 | 手機 fps |
|---|---:|---:|---:|---:|
| 第一段紀錄 `perf-16.json` | 834 | 123,524 | 500 | 42.5 |
| 第二段紀錄 `perf-33.json` | 3,539 | 508,396 | 2,129 | 14.8 |
| 本輪修改前重測 | 3,539 | 508,396 | 2,129 | 24.4 |
| 本輪修改後 | **1,190** | **282,048** | **746** | **32.6** |

- 使用 `perf-check.mjs`，port 8796；桌面七視角、手機直向 390 × 844／CPU 降速 4 倍，重工作經 50% CPU 上限包裝。各視角 draw calls ≤ 1,200、手機 ≥ 30 fps 達標。相較第二段幾何紀錄，draw calls 減少 66.4%、三角面減少 44.5%；**三角面仍高於 25 萬的期望值**。無頭瀏覽器 fps 會受環境負載影響，14.8 與同輪重測 24.4 分開列示，非實體手機實測。
- 展示端把 1,541 個靜態網格按材質、陰影及所屬座標合併為 158 個批次；原元件留在原階層作不可見選取代理。批次記錄來源頂點範圍、元件 id、`coreModel`／`partRef`／`routingHardware` 等標記；工程檢查仍使用完整原始幾何，沒有修改 allow。銘牌貼圖、指示燈、各連線高亮材質、可切換線槽蓋及外殼保留。
- 線管只刪去可線性插值的冗餘環，位置誤差上限 0.001 mm；不減圓周邊數、不改路徑、不隱藏遠景細節。CB1 固定世界矩陣不逐格重算；背光拖鏈僅在升降座標改變時更新，停住期間重用原結果。
- 快速檢查 **15/15 通過**（core 1.28.2）；scene 動態／靜態干涉及閃爍均 0，electrical 為 31 元件／30 連線／10 接頭／86 路徑，BOM 15 模型與 68 品項無落差。排程指紋 40 時點、0 mm 容差，444.05 s／93 事件、原 `apply(t)` 狀態與配置檢核完全相同。新增測試驗證 31 個原元件的 raycast、外框、LED 與 30 條連線高亮資料；未以此宣稱完成整套瀏覽器互動測試。
- 桌面七視角於 28 s 的前後截圖已逐張看過；最大 RGB 平均差 0.00142／255，灰階差 > 16 的像素最多占 0.00173%，未見外觀差異。完整跨尺寸互動驗收仍由 app 執行。
- 假設：CB1 固定不動；固定線材只在同一父座標內合併，跨滑座、轉盤或手臂關節不合併；背光拖鏈的幾何只取決於既有升降座標。未改設備、視角、排程及動作。core 共用需求已追加至 `.studio/core-requests.json`，由 app 登記。
- 量測與證據摘要：[效能回歸資料](review/performance.json)；本機原始檔在 `TEMP/perf-baseline/`、`TEMP/perf-after.json`、`TEMP/perf-after-snap/`、`TEMP/pixel-compare.json`、`TEMP/perf-fingerprint-comparison.json`。

### 先前變更（M1）

- **第一段換刀路徑修正：已由使用者於 `q-m1-tool-path` 獨立核准「接受避讓路徑」。** 修正原因是基準路徑和相鄰工具干涉（最小間隙 −24.823 mm，為 OBB 分離軸指標），吸屑罩實際頂點進入停放視覺工具板件內 3.855 mm。此核准涵蓋下列完整避讓路徑，與方向掃描的核准分別記錄。
- 保留工序 3、7 取主軸後的收罩與垂直抬高，以及四次 ATC 的 `front` 進出段。只保留抬高的縮減方案仍在放刀後離開時碰撞（全場檢查最大穿插 13.3 mm），因此保留完整避讓。這 10 個子動作全部改成具名事件「主軸避讓：收罩並垂直抬高」及「ATC 避讓：沿通道進入／退出刀座」，供排程差異摘要呈現。
- `tools/verify.mjs` 每 ≤ 0.01 s 量測上述碰撞對，涵蓋保留的抬高段與四次 ATC；修正後最小 OBB 間隙約 39.000 mm，未發現頂點進入板內。這是離散模型檢查，不是連續碰撞或實機安全驗證。基準證據與重現方式見 [M1 路徑紀錄](review/m1-tool-path.md)。
- 保留方向掃描、分度偏轉補正、±200° 限制與回 0° 解扭。動畫總長維持本輪開始時的 444.05 s；實際節拍估算仍為 1603.9 s（僅方向掃描增加 15 s），未替避讓另加實際節拍，現場換刀工時待確認。

### 展示範圍

- ⚡ 開啟電控檢視器；「電盤配線」視角自動剖視。線材圖例區分動力、訊號、氣管；▣ 開關 CAM1 子畫面。
- 三相 220 V 60 Hz 已確認；容量、線徑、彎曲半徑、未定型號與影像量測值仍為示意。背光定位、環形光完工檢查，共用原有工具相機，不增設焊接監看相機。
- 工序 2 已加入方向掃描：鏡頭在 (550, 1070, 0) mm，長邊沿切線；旋轉台 −180°→+180° 每 30° 取一張，共 12 張，最後顯示示意方向 +67.5°、5/5 孔吻合。分度角套用補正、全程限制 ±200°。掃描與轉位增加 15 s，定位與測厚 41.1 s，合計 1603.9 s（約 1604 s、26.7 分／片）；動畫顯示各段倍率。
- 完工檢查分別顯示 PFA 外緣圓、管口內孔、定位保存的 SUS 圓心、PFA 擬合圓心、偏心線段及焊道環形 ROI；另有明示 ×100 的圓心對照，方便辨識小於顯示像素的偏移。0.08 mm 與 OK 均為 SIM／示意，未接實際影像演算法。
- 旋轉台內部中空通道以入口與出口分段表示，內部未展開；孔徑、扭轉限制與壽命需旋轉台 CAD／廠商確認。配線取樣不等於實機安全驗證。
- M1 當時 `snap.mjs` 遇 Chrome DevTools 連線錯誤；本輪手機效能量測與截圖結果見上方「本輪變更」，完整 UI 互動驗收由 app 執行。
