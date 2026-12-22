# 機構概念設計包（`tools/mech/`）

站的場景參數 → `fixtures-data.json` → build123d → STEP＋加工件尺寸表＋設計說明。只產生**非標準件**（治具、轉接板、支架、鋁擠型框架）；市購品（相機、鏡頭、光源、手臂）只畫外形供干涉與組裝參考，不出圖。

**只做到概念設計**：沒有工程圖、公差、表面處理與強度計算，交機構部門細部設計前要再確認。

```powershell
node tools/mech/mech.mjs <站名或資料夾>                       # 輸出到站的 docs/mech/（只留本機）
node tools/mech/mech.mjs <站> --quick                         # 不出預覽 PNG
node tools/mech/mech.mjs <站> --only B3-1,B4-1                # 只做某幾組
node tools/mech/mech.mjs <站> --out TEMP/x --compare <基準 STEP 資料夾>   # 和基準比外形（每個零件的外框與體積）
node studio/vs3d.mjs mech <專案>                              # 3D工作室：同一支程式
```

## 安裝（選用）

Python 端要 build123d（matplotlib 用來畫預覽圖）。程式依序找 `--python`、環境變數 `MECH_PYTHON`、`TEMP/cadenv`、`.venv`、`python`；都沒有 build123d 時**略過**（結束碼 0）並印出安裝方式：

```powershell
uv venv TEMP/cadenv --python 3.12
uv pip install --python TEMP/cadenv/Scripts/python.exe build123d==0.14.0 matplotlib
```

Windows 主控台要 UTF-8 輸出時設 `PYTHONIOENCODING=utf-8`（`mech.mjs` 會自動帶）。

## 站要準備的東西

`project.json` 加上 `"mech": { "data": "tools/mech-data.mjs" }`（預設就是這個路徑）。資料模組 `default export` 一個函式（可 async），回傳 fixtures-data；**從網頁同一份常數與場景取值**（`@core/` 可用），場景與 CAD 才是同一份參數。範例：`project-site/MotorBodyAOI-1st/tools/mech-data.mjs`。

```js
export default function () {   // 也可以是 async
  return {
    title: '相機與光源固定機構',   // 設計說明的標題
    site: 'MotorBodyAOI-1st',     // 設計說明裡的重產指令
    prefix: 'MB1',                // 零件名稱前綴
    allName: 'camera-fixtures',   // 全部一個 STEP 的檔名：<prefix>-all-<allName>.step
    table: 820,                   // 台面高（mm，CAD Z）
    dims: { cable: 45 },          // camera-rig 的尺寸覆寫（見 camera_rig.py 的 DIMS）
    obstacles: [ /* 周邊固定設備的 OBB：{ name, c, ax: [[…],[…],[…]], h: [hx, hy, hz] }，CAD 座標 */ ],
    notes: ['…設計條件，一行一條'],
    assemblies: [ /* 每組一筆，template 決定用哪個樣板 */ ],
    sceneFile: { path: 'web/js/fixtures-data.js', export: 'FIXTURES', header: '…' },   // 選用：CAD 算出的零件方塊寫回場景
  };
}
```

座標：CAD X = 場景 x、CAD Y = −場景 z、CAD Z = 場景 y（向上），單位 mm。

### 樣板

| 樣板 | 用途 | 欄位 |
|---|---|---|
| `camera-rig` | 相機＋光源的可調固定機構：底板 → XY 可調平台（長孔＋推頂螺絲）→ 40×40 主立柱 → Z 滑塊 → 相機轉接板；同軸光、條形光、鏡頭前環形光、分區環形光的支架；整組傾斜（`lean`）時多一塊垂直光軸的安裝板。主立柱方向、條形光立柱內外側、吊臂方向用窮舉挑（和 `obstacles` 間隙最大、避開手臂方向 ±`exclude`°） | `id`、`rig`（相機與光源位姿，CAD 座標）、`robot`、`exclude`、`labels`（零件名稱裡的元件編號與型號）；說明在 `mechlib/camera_rig.py` 開頭 |
| `parts` | 一般非標準件清單：`plate`、`block`（孔、沉頭孔、長孔）、`extrusion`（from／to、斷面邊長）、`angle`（角鐵） | `id`、`frame`（`world` 場景座標或 `cad`）、`parts[]`；說明在 `mechlib/parts.py` 開頭。新站建議用這個：場景畫方塊和這裡出 STEP 用同一張清單 |

要加新樣板：在 `mechlib/` 寫 `build(ctx, data, items, log, debug)`（回傳每組結果與共用的 `obbs`、`sceneExtra`，寫法照 `parts.py`）和 `SCENE_PARTS`（哪些零件畫進場景的正規式），並在 `gen.py` 的 `TEMPLATES` 登記。

## 輸出

| 檔案 | 內容 |
|---|---|
| `<label>.step`、`<prefix>-all-<allName>.step` | 每組一個、全部一個 |
| `parts.csv` | 加工件尺寸表（名稱、材質、尺寸、說明；UTF-8 BOM，Excel 直接開） |
| `design-notes.md` | 設計說明：概念設計聲明、座標、設計條件、各組選擇與間隙、尺寸表、限制 |
| 組與組干涉 | 所有組的實體兩兩相交；有重疊時指令以 1 結束，寫進 `design-notes.md` 與站的 `review/mech.json`（`clashes`） |
| `made-parts.json`、`shapes.json`、`obbs.json` | 加工件清單、每個零件的外框與體積（`--compare` 用）、干涉檢查用的 OBB |
| `scene-boxes.json`、`scene.js` | 場景用的零件方塊（資料有 `sceneFile` 時；`scene.js` 有變才複製到站） |
| `*.png` | 預覽圖（`--quick` 不出） |
| 站的 `review/mech.json` | 摘要（樣板、檔案、每組外框與零件數、選擇、體積），進版控 |

## 3D工作室

專案組成勾「機構設計包」（`mech`）時，第一段開發提示會要代理寫 `tools/mech-data.mjs`，每輪截圖後執行一次；產出在專案頁的輸出清單（`docs/mech`）。沒有 build123d 時略過，不擋流程。

## 測試

`node --test tools/mech/test/mech.test.mjs`（沒有 build123d 時 `parts` 樣板那一項略過）；`check.mjs` 的 core `engineering` 也會跑。
