# 專案電路圖產生器

各子專案以 `docs/electrical/circuit-data.json` 保存自身的元件、軸別、I/O、功能介面及設計註記。共用程式只負責繪圖，不改動 3D 模型、PLC 或現場設備。

```powershell
python tools/circuit-drawings/render.py
python tools/circuit-drawings/render.py "shutter assembly"
python tools/circuit-drawings/verify.py --render
python tools/circuit-drawings/render.py --data <專案>/docs/electrical/circuit-data.json   # 指定資料檔（3D工作室的工作區專案），輸出在資料檔所在的 docs/
python tools/circuit-drawings/verify.py --data <專案>/docs/electrical/circuit-data.json
```

3D工作室（2026-12-19 起，內部產品化 B1）：專案組成有「電路圖」時，第二段的 `segment2.json` 另外寫 `electrical`，第二段完成後由 `studio/lib/circuit.mjs` 轉成本格式的 `circuit-data.json`，用 `--data` 跑 render 與 verify，再寫 I/O 表 xlsx（`vs3d circuit <專案>` 可以手動重產）。資料有 `design`（由站的 `machine.json` 產生，2026-12-23 起）時改用 `design_sheets.py`：只畫設計裡有的裝置與接線，不畫固定的電源頁與安全頁。圖框的 DRAWING BY 讀 `drawing_style.drawn_by`（沒寫是 Codex）。

## 有上下游資料（source）的圖面

2026-12-23 起，`components` 有任何一個元件寫 `source`（上游元件的代號）時，除了共用的圖框與 199 典型接線，其餘各頁由 `chain_sheets.py` 照資料畫，不再固定畫 QF1～QF3、K1、K2、GC1。沒有 `source` 的舊資料與有 `design` 的資料走原來的畫法，圖面不變。

| 欄位 | 用在哪裡 |
|---|---|
| `components[]` 的 `source`、`kind`、`category`（ac／dc／network／safety／signal）、`size`、`row` 或 `free` | 主電源圖與 24 V 圖的接法、盤面分列、盤外元件頁、元件對照表 |
| `power.supply`、`main`、`transformer`、`branches[]`（`id`、`load`、`loads`、`amps`、`breaker`、`wire`） | 主電源圖的額定、線徑與註記；`loads` 補 `source` 看不出來的負載（見下） |
| `power.dcBranches[]`（`cp`、`no`、`name`、`loads`、`watts`、`amps`、`set`、`note`）、`power.dc`（每台電源的 `watts`、`capacityW`、`load`） | 24 V 圖的每一路與電源負載率 |
| `safety.functions[]`（`id`、`name`、`trigger`、`zone`、`reaction`、`stop`、`plr`、`inputs`、`outputs`、`reset`、`network`、`standardIo`、`note`） | 安全功能表；沒寫的欄位不補值，整欄都沒有就不列 |
| `io[]` 的 `device`、`module`、`location` | 逐點接線依模組分頁；接在 `kind: safety` 模組的點另成安全輸入（110 起）、安全輸出（120 起） |
| `axes[].feedback: false` | 驅動回路不畫編碼器回授 |
| `panels[].rowsFrom: "cabinet"` | 列高來自第二段的 `cabinet.rows`，和 3D 相同；沒有這個欄位是平均分配 |

- **主電源圖**（100）：總開關 → 斷路器 → 接觸器 → 負載，每頁 8 路，多了自動分頁（100-2…），其他圖引用時寫實際的圖號。元件只有一個 `source`：操作面板這類 `source` 寫網路、電源另外接的，寫進 `branches[].loads` 才畫得出供電，圖上標「依支路表供電」；`loads` 和 `source` 不同時照 `source` 畫，`checkElectrical` 會提醒。上游接不到總開關的交流元件與電源只列在註記。
- **24 V 圖**（101）：每台電源一組，有分路保護的照分路表畫。資料有接、分路表沒列的元件標「分路與保護待分路表補上*」。接點後面還有負載（例如兩個煞車繼電器串聯，後一個的 `source` 寫前一個）時，接點畫在線上。分路保護下面還有分路保護時分成兩組，下一級標「接自」誰。分路保護往上找不到 24 V 電源時照樣畫，電源標「待確認*」；標 `dc` 但上游不是電源也不是分路保護、分路表也沒寫到的元件列在註記。
- **逐點接線**：用途以「備用」「預留」「未使用」開頭的點，虛線畫到端子為止，不畫現場元件。
- **代號**：用資料裡實際的代號比對文字，可以有連字號、小寫或中文；「V2～V4」這種範圍也認得。
- **安全頁**（105 架構、106 功能表）：照安全模組的 I/O 點整理。只有安全控制器、沒有逐點資料時，畫控制器與它的上下游，通道標待補。
- **盤面**：比例小於 0.6 或有列超出背板寬度時，加逐列放大頁。**盤外元件**兩欄、依內容高度自動換頁；舊資料的盤外元件超過 4 個時也用這個版面（原本會壓到註記）。
- `verify.py` 另外查漏畫（主電源圖、24 V 分路與負載、安全功能、盤外元件）、`source` 接成一圈，與文字壓到線或框（`text_line_candidates`）。該出現的元件直接從資料列，不經過畫圖時的分組。

字型（msjh）沒有的字，`render.py` 會換成同義的字再畫（負號「−」→「-」、「≤」→「≦」、「↔」→「←→」等，表在 `GLYPHS`）；以前 PDF 會印成空白，座標的負號會不見。沒有對應的字列為版面問題，由 `verify.py` 報錯。

## 選填欄位

`candidates`（選填，只用在沒有 `source` 的資料）：電源頁與安全頁以 `*` 標出的新增候選代號，目前認得 `QF3`（輔助／儀器電源支路）與 `K2`（第二監控接觸器）；代號已在 `components` 時照寫不加 `*`，兩邊都沒有就不畫（AUX 改標「未列入本盤分支」、EDM 與安全輸出只畫 K1），盤面頁的註記也只列出有的候選。舊站的資料沒有這個欄位，沿用原本固定畫的 QF3、K2；3D工作室產生的資料一律明確寫出（沒有就是空清單）。電源與安全頁的手臂介面字樣只在 `components` 有 `RC1` 時出現。

`drive_command`、`drive_notes`（選填）：驅動回路頁的運動命令來源字樣（例如 `"PLC1 / 運動命令"`）與頁尾註記清單；沒寫時沿用舊站固定的 `EC1 / 運動命令` 與兩行註記（含 Z 軸音圈說明），既有站的圖面不變。沒有 EtherCAT 主控的站要明確寫。

## 環境與輸出

需要 Python `reportlab`。Windows 預設使用 `C:/Windows/Fonts/msjh.ttc`，PDF 內嵌中文字型。其他環境可用 `CIRCUIT_FONT` 指定相容的繁中文字型 TTF／TTC 路徑。

每個專案產出：

- `docs/circuit-diagrams.pdf`：A3 橫式完整圖冊。
- `docs/circuit-diagrams.md`：圖紙索引、設計註記、相對 3D 的新增項與來源。
- `docs/electrical/E01.svg` 等：可編輯向量圖。

`TEMP/circuit-review/layout-checks.json` 記錄產生時的文字範圍／表格高度檢查，不能取代圖面目視審核。重新分頁時，只移除內容標題相符且超出新頁數的本工具舊 SVG。

P02 依使用者提供的壓鑄件檢測設備電路圖參考檔（V1.00，2026-07-14）重排：A3 橫式座標圖框、底部專案與簽核欄、細黑線元件、洋紅電源、藍色 DC、綠色線號／PE，以及青色尺寸線。參考檔只用於版式分析，不複製到專案輸出，也不沿用其品牌、簽名或設備電氣額定。

`cad_sheets.py` 負責盤面與盤外元件，以及固定版面的逐點 I/O、荷重元及驅動回路；`chain_sheets.py` 負責有上下游資料的電源、安全、I/O、驅動與清單；`design_sheets.py` 負責設計資料的圖面；`render.py` 負責共用 PDF/SVG 繪圖、圖框、功能接線與清單。各專案 JSON 的 `panels` 保留從現有 `panelSchedule` 取得的尺寸與元件資料，後續 3D 改版時需同步更新。長型 PCB 背板另提供局部放大頁；盤面上 LD-X/Z、UL-X/Z 分別對應 LOADX/Z、UNLOADX/Z。

圖紙編碼：P1 起為配置，100/101 為電源，102 起為介面，105 為安全，199 為典型 I/O，200 起為 DI，300 起為 DO，350 為量測，400 起為驅動，450 起為軸清單，500 起為 I/O 清單，600 起為元件清單，699 為設計依據。PDF 檔名與 SVG 檔名維持原路徑，重建直接覆蓋上一版。

`verify.py` 使用 pypdf、ReportLab 與 XML 檢查頁數、A3 尺寸、元件／軸／I/O 完整性、文字重疊及頁尾範圍；每個專案的 `docs/electrical/verification.json` 記錄目前 PDF 雜湊與檢查結果。`--render` 另需 Pillow 及 Poppler，可用 `PDFTOPPM` 指定執行檔。全部頁面與聯絡表輸出至忽略版控的 `TEMP/circuit-review/P02`，仍需目視審核線路與符號。

P02 是工程規劃圖，不是施工放行圖。現有專案未確定現場電源、完整負載表、I/O 料號、安全停止方案及原廠腳位，因此圖中保留待選項；X 端子、W 線號及 DI/DO 序號是分配草案。新增元件不會自動出現在既有 3D 或成本表。
