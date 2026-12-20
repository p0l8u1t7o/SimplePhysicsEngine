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
| `web/js/vision.js` | 單台手臂相機的示意疊圖與取像狀態；停放及移動不顯示判定 |
| `tools/verify-segment2.mjs` | 方向掃描 12 張＋逐孔取像 12 次、方向補正、同心度疊圖、視野、光源互斥、倒序顯示與升降拖鏈端點檢查 |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |

## 第二段展示與驗證邊界

### 本輪變更（M1）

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
- 完整 UI、手機 FPS 及截圖驗收由 app 執行。本輪 `snap.mjs` 遇 Chrome DevTools 連線錯誤，未完成目視驗收。
