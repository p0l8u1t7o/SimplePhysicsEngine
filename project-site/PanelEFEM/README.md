# Panel EFEM 示範線

兩個 Load Port 互傳面板的 EFEM 示範線評估：AGV 送 FOUP、開門 mapping、取片、對位、放片（參數為展示假設）

由 `node core/tools/new-project.mjs` 從 `core/template` 建立。框架說明見 [core/README.md](../../core/README.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "PanelEFEM"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "PanelEFEM"
```

開啟 http://127.0.0.1:8770/PanelEFEM/。情境用網址參數切換：`?size=600`、`?warp=3`、`?warp=12`、`?warp=12&slots=6`（側欄「情境」也有連結）。其他參數：`?pause&t=92&view=slot`、`?shadow=0`、`?cam=x,y,z,tx,ty,tz`。俯視（`top`）時藏起 FFU 與頂板，才看得到機內。

手機、平板與橫向手機自動改用精簡版面（☰ 製程與視角、⚙ 播放設定、工具列 ◨ 開側欄、▣ 相機視窗、◎ 追隨工件），由 `createViewerWorkspace` 處理；桌面版面與淺色／深色主題在 `core/ui/shell/shell.css`，`css/style.css` 只放本站專用的樣式。

## 檢查

```powershell
node ../../core/tools/check.mjs "PanelEFEM"          # 完整：import 路徑、結構、用戶名稱、倒序一致、空間檢核、全場干涉與閃爍、配線與電盤、物理、BOM 一致性、太陽能遮陰與手臂動力學（有宣告才跑）、四種尺寸的介面測試（ui）、本專案檢查
node ../../core/tools/check.mjs "PanelEFEM" --quick  # 部署前快速檢查
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `project.json` | 標題、首頁說明、檢查清單、五個情境 |
| `web/js/spec.js` | 全部參數（值、單位、來源、說明）、配置、翹曲與移動時間公式 |
| `web/js/sequence.js` | 排程、互鎖規則（`INTERLOCKS`）、到位閘門設定 |
| `web/js/project.js` | 建立場景、`apply(t)`、即時間隙、空間與能力檢核、全場檢查設定（網頁與檢查共用） |
| `web/js/panel-robot.js` | 面板搬送機器人（走行、升降、旋轉、雙臂、fork） |
| `web/js/cell.js` | EFEM 機台、對位站、AGV |
| `web/js/physics.js` | 持片滑移的剛體模擬（真空失效時） |
| `web/js/main.js` | 舞台、視角、標籤、側欄、操作面板畫面、播放列 |
| `tools/verify.mjs` | 流程與槽位對應、等待關係、軸速度與行程、互鎖、間隙、拒收、滑移、對照組 |
| `deck-steps.json` | 評估簡報的步驟特寫 |
| `AGENTS.md`／`CLAUDE.md` | 本站規則：範圍、規格摘要、已拍板事項（`CLAUDE.md` 以 `@AGENTS.md` 引用） |
| `.claude/settings.json` | 寫檔關卡：從本資料夾啟動的 Claude Code 只能改本站 |
