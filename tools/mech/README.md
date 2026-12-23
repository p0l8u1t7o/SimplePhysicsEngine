# 機構概念設計包（`tools/mech/`）

站的場景參數 → `fixtures-data.json` → build123d → STEP＋加工件尺寸表＋設計說明。只產生**非標準件**（治具、轉接板、支架、鋁擠型框架）；市購品（相機、鏡頭、光源、手臂）只畫外形供干涉與組裝參考，不出圖。

**只做到概念設計與草稿**：沒有正式工程圖、公差與強度計算，交機構部門細部設計前要再確認；`--package` 的尺寸草圖每張都有「草稿，未發行」浮水印。

```powershell
node tools/mech/mech.mjs <站名或資料夾>                       # 輸出到站的 docs/mech/（只留本機）
node tools/mech/mech.mjs <站> --quick                         # 不出預覽 PNG
node tools/mech/mech.mjs <站> --only B3-1,B4-1                # 只做某幾組
node tools/mech/mech.mjs <站> --out TEMP/x --compare <基準 STEP 資料夾>   # 和基準比外形（每個零件的外框與體積）
node tools/mech/mech.mjs <站> --package                       # 另出製造包草稿到 docs/mech/package/
node studio/vs3d.mjs mech <專案>                              # 3D工作室：同一支程式
```

## 安裝（選用）

Python 端要 build123d（matplotlib 用來畫預覽圖）。程式依序找 `--python`、環境變數 `MECH_PYTHON`、`TEMP/cadenv`、`.venv`、`python`；都沒有 build123d 時**略過**（結束碼 0）並印出安裝方式：

```powershell
uv venv TEMP/cadenv --python 3.12
uv pip install --python TEMP/cadenv/Scripts/python.exe build123d==0.14.0 matplotlib
```

（`ezdxf` 是 build123d 的相依套件，不用另外裝。）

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
| `camera-rig` | 相機＋光源的可調固定機構（2026-12-23 第二版）：底板 → X、Y 滑板（長孔＋推頂座）→ 40×40 主立柱（端面 M8＋兩側角座）→ ㄇ形 Z 滑塊＋頂升塊 → 相機轉接板。光源板、懸臂或 20×20 獨立立柱裝同軸光與條形光；鏡頭前環形光鎖鏡頭。整組傾斜（`lean`）時底下是兩片斜頂側板＋肋板＋安裝板。同一個 `base` 的組共用一片底板。主立柱方向與獨立立柱的距離用窮舉挑：和 `obstacles`、前面排好的組間隙夠大，且離手臂方向最遠（避開 ±`exclude`°）。螺絲鎖不到立柱、Z 行程不夠、孔放不下都會列進待處理 | `id`、`base`（共用底板的名稱，省略＝自己一片）、`rig`（相機與光源位姿，CAD 座標）、`robot`、`exclude`、`labels`（零件名稱裡的元件編號與型號）；說明在 `mechlib/camera_rig.py` 開頭 |
| `parts` | 一般非標準件清單：`plate`、`block`（孔、沉頭孔、長孔）、`extrusion`（from／to、斷面邊長）、`angle`（角鐵） | `id`、`frame`（`world` 場景座標或 `cad`）、`parts[]`；說明在 `mechlib/parts.py` 開頭。新站建議用這個：場景畫方塊和這裡出 STEP 用同一張清單 |

要加新樣板：在 `mechlib/` 寫 `build(ctx, data, items, log, debug)`（回傳每組結果與共用的 `obbs`、`sceneExtra`，寫法照 `parts.py`）和 `SCENE_PARTS`（哪些零件畫進場景的正規式），並在 `gen.py` 的 `TEMPLATES` 登記。

## 輸出

| 檔案 | 內容 |
|---|---|
| `<label>.step`、`<prefix>-all-<allName>.step` | 每組一個、全部一個 |
| `parts.csv` | 加工件尺寸表（名稱、材質、尺寸、說明；UTF-8 BOM，Excel 直接開） |
| `design-notes.md` | 設計說明：概念設計聲明、座標、設計條件、各組選擇與間隙、尺寸表、限制 |
| 零件互相干涉 | 組與組、同一組的加工件與型材兩兩相交（同一組的市購品是外形示意，不比）；有重疊時指令以 1 結束，寫進 `design-notes.md` 與站的 `review/mech.json`（`clashes`） |
| `made-parts.json`、`shapes.json`、`obbs.json` | 加工件清單、每個零件的外框與體積（`--compare` 用）、干涉檢查用的 OBB |
| `scene-boxes.json`、`scene.js` | 場景用的零件方塊（資料有 `sceneFile` 時；`scene.js` 有變才複製到站） |
| `*.png` | 預覽圖（`--quick` 不出） |
| 站的 `review/mech.json` | 摘要（樣板、檔案、每組外框與零件數、選擇、體積），進版控 |

## 製造包（`--package`，2026-12-23，開發書 W40）

輸出到 `<輸出>/package/`（只留本機），給機構工程師審圖用：

| 檔案 | 內容 |
|---|---|
| `assembly.step` | 全部組合件 |
| `parts/<件號>_<品名>.step`、`.dxf` | 單件（零件自己的座標）；DXF 是前視 1:1 輪廓，圓與圓弧保留成圓弧 |
| `drawings/<件號>_<品名>.pdf` | A3 尺寸草圖：第三角法三視圖＋等角圖、外形與階面尺寸、孔位表、說明；文字可以選取 |
| `bom.xlsx` | 加工件（件號、材質、表面處理、數量、加工方式、用在哪一組）、市購品、待處理 |
| `review.xlsx` | 審圖清單：共通決定（公差、螺紋、粗糙度、強度…）、逐件審圖、發包前確認（資料模組的 `confirm`，一句一項） |
| `inspection.xlsx` | 到貨與裝機量測表：草圖上的每個數字一列，另有裝機後的位置與角度、安裝確認；黃色是要填的格子 |
| `manifest.json` | 設計版本（machine.json 的 rev、core、commit、資料雜湊）、工具版本、每個檔案的 SHA-256、審核狀態、不能發包的原因 |

- 外形與材質相同的零件合併成一個件號；左右對稱件不會合併。資料沒變時重跑，每個檔案的雜湊都相同。
- 自動檢查（任何一項有問題時結束碼 1，檔案照樣輸出，`review.releasable` 是 false）：
  - 設計：零件互相干涉、實體斷開、孔互相切到或破到外緣（壁厚不到 0.5 mm）、資料寫了但實體上沒有的孔、材質未指定、尺寸表文字和 STEP 不一致。
  - 材質、表面處理、外形與每個孔的位置都相同才併成同一個件號。`--package` 一定出全部，不能加 `--only`。
  - 放進 `package/` 的其他檔案（審圖意見、標註過的 PDF）不會列進 manifest，重出時也不會刪；改過 `design-notes.md`、`parts.csv` 再重跑時，改過的版本另存成 `*.edited-1.*`。
  - 草圖：從**輸出的 STEP 讀回來**重新抽一次特徵，和圖上實際標的比對——漏標、標錯；另外檢查文字重疊、文字壓線、方向錯誤（只能 0° 或 90°）、超出圖框、字太小。
- 沒有自動處理的：公差、螺紋標示、表面粗糙度、斜面位置、五金清單。斜面與刻度會註明「以 STEP 為準」。
- 審圖清單與量測表只列要決定什麼、設計值是多少，**不替工程師定公差**：公差欄沒填之前判定是「未定公差」，不會出現 OK；ISO 2768-m 只放在參考欄。設計值取自 STEP 到 0.01 mm。填過任一份再重跑時不會覆蓋，先把資料夾改名或搬走。
- 量完後執行 `node tools/mech/inspect.mjs <站>`：讀回量測表，重新判定並整理成 `inspection-report.md`（超差、安裝時有沒有修改零件、同一類尺寸是不是都往同一邊偏、還沒完成的項目）。有超差、安裝確認填「否」或格子填錯時結束碼 1。
- 審核狀態固定從 `draft` 開始。有人改過包裡的檔案、或把狀態改成別的，重跑就不覆蓋，先把資料夾改名或搬走。
- 核對別人交回來的包：`verifyPackage(資料夾)`（`tools/mech/package.mjs`）列出不見或被改過的檔案。

## 3D工作室

專案組成勾「機構設計包」（`mech`）時，第一段開發提示會要代理寫 `tools/mech-data.mjs`，每輪截圖後執行一次；產出在專案頁的輸出清單（`docs/mech`）。沒有 build123d 時略過，不擋流程。

## 測試

`node --test tools/mech/test/mech.test.mjs`（沒有 build123d 時只跑前兩項；`test/faults.py` 是草圖與設計檢查的反向測試）；`forms.test.mjs` 測審圖清單與量測表，不需要 build123d；`check.mjs` 的 core `engineering` 也會跑。
