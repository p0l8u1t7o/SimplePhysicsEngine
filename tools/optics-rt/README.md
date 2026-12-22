# 光學光線追蹤（選用）

用 [Mitsuba 3](https://mitsuba-renderer.org/) 算出相機看到的影像，比較打光方案。3D工作室「光學」頁的「模擬影像」用它；沒安裝時自動退回 `core/optics` 的近似影像，並標明「近似影像」與原因，其他功能不受影響。

## 安裝與使用

```powershell
node tools/optics-rt/optics-rt.mjs install     # 建 tools/optics-rt/.venv（要有 Python 3.12）；不影響網站與 studio 的環境
node tools/optics-rt/optics-rt.mjs status      # 看有沒有裝好、會用哪個後端
node tools/optics-rt/optics-rt.mjs 方案.json --out TEMP/rt [--size 1024x768] [--spp 256] [--seed 1]
```

Python 也可以用環境變數 `OPTICS_PYTHON` 指定。後端依序試：NVIDIA 顯示卡（CUDA）→ LLVM（要另外裝 LLVM 函式庫）→ 一般 CPU（scalar，較慢、只用一半核心）。`OPTICS_RT_BACKEND=cuda|llvm|scalar` 可以指定只用一種。

方案檔就是 `core/optics` 的 setup；要另外指定材質或缺陷時用工作格式：

```json
{ "setup": { "camera": {}, "lens": {}, "light": {}, "scene": {} },
  "material": "車削鋁", "defect": { "kind": "刮傷", "w": 0.05, "depth": 0.01 },
  "size": [1024, 768], "spp": 256, "seed": 1 }
```

## 輸出

| 檔案 | 內容 |
|---|---|
| `image.png` | 整個視野（長寬比照感光元件，不超過 `size`） |
| `linear.exr` | 同一張的感測器線性值 |
| `defect-<n>.png`、`.exr` | 每個缺陷的特寫，一格就是一個相機像素 |
| `metrics.json` | 每個缺陷的對比、背景均勻度、過曝比例、後端、材質版本與是否校正、警告 |

- **對比**＝（缺陷亮度 − 周圍亮度）÷ 周圍亮度，正的是缺陷較亮、負的是較暗。用特寫的線性值算，不用 PNG。周圍全黑時寫 `null`，不硬給數字。注意 `core/optics` 結果表的「缺陷可見度」是 |差| ÷ 較亮者，兩個數字不能直接比。
- **背景均勻度**：工件範圍切 8 × 8 格，每格平均的最暗 ÷ 最亮。
- **過曝比例**：背景中位數調到滿刻度 45% 時，超過滿刻度的比例。背景幾乎全黑（暗場）時，改成最亮的 0.5% 放在 85%。
- 相同的輸入直接用快取；`render.py` 或 `materials.json` 改了就重算。最多留 200 組。
- 時間上限 60 秒；CPU 太慢時會減少取樣數並寫進警告，超過 60 秒就退回近似影像。

## 模型與限制

- 光源、刮傷（V 形溝）、凹痕（球面凹坑）、髒污（灰色霧面）、缺件（破洞）都是真的幾何；鏡頭有光圈與景深，遠心鏡頭保留收光角。
- 同軸光與平面光等效成鏡頭軸上的發光面，相機從它下方開始看。光束角沒有使用（發光面一律當成均勻漫射）。
- 工件是平面，曲面與邊緣倒角沒有算；車削刀紋是固定間距的直紋。線掃描還不支援。
- 刮傷、凹痕沒給 `depth` 時用傾角推算（刮傷 20°、凹痕 10°）。

## 校正

`materials.json` 目前**全部未校正**，介面會標「材質未校正」。校正方式（待樣品）：車削鋁、噴砂面、黑色塑膠 × 2 種打光，各拍 5 個位置；曝光固定、增益 1、關閉自動白平衡與 gamma，保留 RAW，同時拍灰階標準板。3 個位置用來調參數，另外 2 個只用來驗收：正負方向全對、對比誤差 20% 以內，才把 `calibrated` 改成 `true` 並更新 `version`。

測試：`node --test studio/test/optics-rt.test.mjs`（有裝才會真的算）。
