# 晶圓表面 AOI 檢測評估

設備方案評估與溝通用的 3D 動畫：單片晶圓＋真空吸盤＋XYθ 平台＋固定上視面掃相機＋同軸明場／低角度暗場切換的停拍掃描。可以操作、比較取像參數、觀察掃描流程與檢測限制。**所有檢測結果都是 SIM（模擬），不是實拍影像辨識；參數多為展示假設，不是客戶規格。** 規格摘要與已拍板事項見 [AGENTS.md](AGENTS.md)。

## 啟動

在根目錄執行 `scripts\start.cmd -Station "WaferInspection"`（停止：`scripts\stop.cmd`），或：

```powershell
node ../../core/tools/serve.mjs "WaferInspection"
```

開啟 http://127.0.0.1:8770/WaferInspection/。

| 網址參數 | 作用 |
|---|---|
| `?mode=full` | 完整掃描（預設 `compact` 精簡展示：只掃中央幾列，其餘標「展示略過」，不算已取像） |
| `?sc=clean｜line｜particle｜defocus` | 情境：無注入缺陷、線狀表面異常（預設）、顆粒／污染、失焦或照明不足 |
| `?mag=2&camIf=10GigE…` | 覆寫 `web/js/spec.js` 的參數（面板「參數與假設」改完按「套用並重新計算」會帶上這些參數重新載入） |
| `?theme=light｜dark`、`?dress=0`、`?quality=high｜medium｜low` | 指定主題（不寫就跟隨系統或上次的選擇）、關閉外觀加工（比對用）、指定畫質 |
| `?hood=solid｜glass｜off`、`?truth=1`、`?view=top`、`?src=photo`、`?pause&t=20` | 外罩、顯示 A 真值、視角、影像來源、跳到指定時間 |

## 畫面

- 視角：全機、晶圓俯視（隱藏光學頭與龍門、跟著晶圓）、相機／照明近看、正面。
- 左側：wafer map（已取像、目前、未掃描、展示略過、待複檢、缺圖；B 候選、C 待人工確認、A 真值可切換；點選格子或候選會定位）、複檢列表、SIM 對照真值。
- 右側：目前流程與取像時序（移動 → 停穩 → 明場 → 切換 → 暗場，並列傳輸與演算）、情境與顯示、光學與節拍估算、參數與假設（每項標來源）、檢測演算方式、線掃描參數比較、空間與流程檢核。
- 影像視窗：目前取像位置或選取位置的 SIM 檢測影像（明場／暗場、原圖／標記），或用「本機參考照片」載入的客戶照片（只在本機瀏覽器顯示；照片上的紅色箭頭是客戶的人工標記，點畫面可加本機註記）。
- 主題：工具列的按鈕切換跟隨系統／淺色／深色；面板、wafer map、時序與 3D 背景跟著換，SIM 檢測影像與參考照片固定深色。
- 播放倍率只影響觀看速度，工程週期由 `sequence.js` 的時序計算。

## 資料分離

| 類別 | 來源 | 用途 |
|---|---|---|
| A 模擬缺陷真值 | `spec.js` 的 `SCENARIOS`（固定資料） | 只給相機模擬 `renderTile` 與事後評分 `scoreAgainstTruth` |
| B 演算法候選區 | `inspection-sim.js` 的 `detect(影像, 參考影像)` | 只看影像：缺圖 → 影像品質 → 明暗補正 → 差異比對 → 連通區域 |
| C 人工註記／待確認 | 複檢完成的項目、參考照片上的人工標記 | 交人工確認，不是判定結果 |

## 檔案

| 檔案 | 用途 |
|---|---|
| `web/js/spec.js` | 參數（值、單位、來源、合法範圍）、情境、照片的人工標記、機台配置 |
| `web/js/budget.js` | 光學（core/optics L1＋L2）、整片估算、線掃描比較 |
| `web/js/scan-plan.js` | 圓形晶圓的取像位置（蛇形）、逐點覆蓋率、排除區、die 數、精簡模式 |
| `web/js/inspection-sim.js` | 示意圖樣、相機模擬、演算法、候選合併、複檢清單、SIM 評分 |
| `web/js/sequence.js` | 停拍時序（梯形速度、停穩、曝光、相機緩衝、傳輸、處理並行）→ core 的 `createStepSequence` |
| `web/js/wafer.js`、`machine.js` | 晶圓與疊圖、設備（core 模型＋站內示意包絡） |
| `web/js/project.js` | 組合以上，提供 `total`、`apply(t)`、`layoutChecks`、`verify`、`resultsAt(t)` |
| `web/js/main.js`、`views2d.js` | 網頁介面與 2D 畫面（wafer map、時序、影像） |
| `web/css/style.css` | 只有本站自己的樣式：左側欄、圖例、表格、狀態標籤，以及圖表顏色 `--plot-*`（淺色、深色各一組）；版面骨架與主題在 `core/ui/shell/shell.css` |
| `tools/scenario-shots.mjs` | 情境截圖（四種情境、完整掃描、非法參數、外罩、參考照片、候選定位）與渲染時間量測，輸出 `TEMP/WaferInspection-shots/scenarios`；簡報的 SIM 情境頁用它 |
| `tools/vs-composite.mjs`、`vs_composite.py` | 檢測軟體頁：以 VisionSequence 的介面截圖（相鄰庫的 `Image/`，唯讀；`VISIONSEQUENCE_DIR` 可指定）為底，換上本站 SIM 晶圓影像、B 候選與晶圓流程，輸出「流程編輯器」「運行總覽」兩張示意合成圖到 `TEMP/WaferInspection-shots/visionsequence`；`--clean` 產生提案簡報用的版本（不加示意標語） |
| `tools/verify-appearance.mjs` | 外觀補強回歸與 SIM 影像預覽（`TEMP/appearance/`；列在完整檢查） |
| `tools/proposal-deck.mjs`、`proposal_deck.py` | 提案簡報（公司樣板）：前段以提案目標呈現配置、檢測能力、檢測影像、VisionSequence 平台與節拍；未知事項、假設、風險、POC、模擬與實機界線、參數敏感度、模擬驗證放最後的隱藏頁；不放成本數字。輸出 `docs/assessment/WaferInspection-評估簡報-<日期>.pptx`（成本表 xlsx 另由 `vs3d assess deck` 產生；它也會寫同名簡報，之後要再跑本工具覆蓋） |
| `tools/presentation-shots.mjs` | 提案簡報用的 3D 畫面（只留 3D 畫布，1920×1080）到 `TEMP/WaferInspection-shots/presentation` |
| `tools/verify.mjs` | 自有檢查（倒序與跳播、未取像不顯示完成、倒退清除、覆蓋、張數、參數重算、停拍互鎖、資料分離、非法參數／缺圖／失焦） |

## 檢查

外觀補強：`wafer-pattern.js` 用程序產生 6×6 區塊與兩種交錯排列，包含栗紅墊片、米白線陣、點陣、2×4 環墊、橄欖綠對稱電路與粉彩摩爾紋。3D 貼圖與 SIM 使用同一套座標圖樣；沒有使用照片、裁切或照片像素。桌面貼圖為 4096，窄螢幕為 2048（另受 GPU 上限限制）。晶圓本體包含斜面與 notch，吸盤有程序多孔／溝槽材質。

SIM 明場輸出 RGB，演算法用其亮度與暗場做比對；顯示取樣為 0.02 mm/px，演算取樣仍為 0.12 mm/px。細暗線有斷續暗點，短暗線位於栗紅墊片內並附小顆粒；暗場以亮散射呈現。輕微點擴散與固定種子的感測器雜訊都走成像流程，上方暗帶／下緣漸暗只出現在照明不足情境。正常取像維持 θ 對位後的方向，放片動畫保留 0.35° 誤差修正。曝光後最多 85 ms 的光暈只是示意餘暉，平台移動時立即關閉，不改排程。

以下補強回歸會逐一驗證四種情境的全部 777 個位置、乾淨樣本零候選、暗線與顆粒命中、A5 漏檢、失焦／暗帶待複檢、RGB／亮度一致及移動時無餘暉，並輸出 10 張標示 SIM 的純程序預覽到 `TEMP/appearance/`：

```powershell
node --import ../../core/tools/register.mjs tools/verify-appearance.mjs
```

預覽是直接由 `renderTile` 輸出的像素，不能替代瀏覽器畫面驗收。外觀參考照片的示意尚不等同實拍；薄膜光學、實際缺陷尺寸／形貌、檢出率與手機實機幀率仍需實測。

```powershell
node ../../core/tools/check.mjs "WaferInspection"          # 完整（含 ui）
node ../../core/tools/check.mjs "WaferInspection" --quick  # 快速
```
