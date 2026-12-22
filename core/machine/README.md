# 設計資料（`core/machine/`）

一台機器由什麼組成、怎麼動、怎麼接，寫在站的 `web/machine.json`。畫面操作、提示詞與代理都用同一種修改紀錄改它。

**目前只有格式檢查與修改紀錄**（core 1.29.0，平台升級 W07）。把它編譯成場景與動作的部分（W08）還沒做，所以還沒有站使用，也還不能取代 `project.js`。範圍已拍板：新站使用，加 1 個試點 MotorBodyAOI-1st，其他舊站不搬。

| 檔案 | 內容 |
|---|---|
| `schema.js` | `validateMachine(m, { metaOf })` 回傳 `{ ok, errors: [{ where, message }] }`；`formatMachine(m)` 固定格式的 JSON；`findCycle` |
| `patch.js` | `applyPatch(machine, patch)` 回傳 `{ machine, inverse, changed }`；`rebasePatch(patch, since)`；`PatchError`（`code`：`conflict`、`invalid`） |
| `test/example.json` | 完整範例，也是測試資料 |

## 內容

單位 mm、度、秒、kg；座標和場景相同（X 往東、Y 往上、Z 往南）。`id` 在整份資料裡不重複，建立後不改。

| 清單 | 一筆代表 | 重點 |
|---|---|---|
| `items` | 設備、模組、加工件 | `type`：`model`、`module`、`make`；`ref` 是模型或模組的 id，站內自有的用 `local:` 開頭；`pos` 與 `attach` 剛好填一個 |
| `optics` | 一組取像 | `camera`、`lens`、`light` 都是 `items` 的 id |
| `io` | 一個訊號 | `id` 用 `DI00`、`DO01` 這種格式，方向要和編號一致 |
| `steps` | 一個動作 | 同一個 `actor` 依清單順序執行；要等別人時寫 `after`（步驟）或 `confirm`（輸入訊號） |

- **時間不手填**：`ptp`、`lin`、`axis`、`action` 的時間由行程與速度算，只有 `process` 能填 `dur`，而且要寫 `basis`（依據）。
- **檔案會隨網站發布**：不能放成本、圖號、公差。不認得的欄位一律是錯誤。
- 介面埠寫成 `項目.介面埠`。埠存不存在要建出模型才知道，由 W08 檢查。
- 傳入 `metaOf` 時會連同參數名稱與範圍一起檢查。

## 修改

```js
import { applyPatch } from '@core/machine/patch.js';
const { machine, inverse } = applyPatch(current, {
  base: current.rev, note: '輸送帶加長', source: 'ui',
  ops: [{ op: 'set', id: 'CV1', path: 'params.length', value: 2000, was: 1600 }],
});
const undone = applyPatch(machine, inverse).machine;      // 內容和 current 相同，rev 繼續往前加
```

- 操作：`add`、`remove`、`set`、`connect`（寫法在 `patch.js` 開頭）。`set` 不帶 `value` 是刪掉欄位。
- 一筆紀錄全部成功或全部不套用；刪掉還有人引用的項目會被擋下。
- 版本不符時丟 `conflict`。中間的修改沒碰到同一個欄位，可以用 `rebasePatch` 移到新版本再套用。

測試：`node --test core/machine/test/machine.test.mjs`（core 的 `engineering` 檢查會跑）。
