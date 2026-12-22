# 設計資料（`core/machine/`）

一台機器由什麼組成、怎麼動、怎麼接，寫在站的 `web/machine.json`。畫面操作、提示詞與代理都用同一種修改紀錄改它。

`compileMachine` 把它編譯成和 `project.js` 相同的專案介面，網頁、檢查、截圖、影片與匯出都不用改（core 1.31.0）。範圍已拍板：新站使用，加 1 個試點 MotorBodyAOI-1st，其他舊站不搬。

可以跑的完整範例：[`core/examples/machine/`](../examples/machine/)（網址 `/core/examples/machine/`，`?recipe=ng` 換配方）。

| 檔案 | 內容 |
|---|---|
| `schema.js` | `validateMachine(m, { metaOf })` 回傳 `{ ok, errors: [{ where, message }] }`；`formatMachine(m)` 固定格式的 JSON；`findCycle` |
| `compile.js` | `compileMachine(machine, { scene, recipe, local, extend, strict })`；`buildMachine(machine, { scene, recipe, local })` 只建零件、不排動作（回傳 `items`、`order`、`portOf`；動作還在站內程式的站用）；`MachineError`（`details` 列出每個問題的 `where` 與 `message`） |
| `registry.js` | 由 `ref` 找到模型、模組或站內零件並建立；共用模型的介面埠列在這裡的 `PORTS` |
| `arms.js` | 四種 DENSO 手臂的逆解、可動範圍與速度，包成同一種介面 |
| `motion.js` | 每種步驟的時間怎麼算 |
| `patch.js` | `applyPatch(machine, patch)` 回傳 `{ machine, inverse, changed }`；`rebasePatch(patch, since)`；`applyOne(m, op)`；`PatchError`（`code`：`conflict`、`invalid`） |
| `electrical.js` | `electricalPlan(m)` 電路圖資料、`bomOf(m)` 這次要買或做的東西、`compareBom(rows, lines)` 和成本表比、`checkElectrical(m)` 漏接檢查、`axesOf(m)` 軸與致動器 |
| `handover.js` | `autosequenceSkeleton(m, …)`：給 AutoSequence 的設備、點位、軸與動作順序；`ownerViolations` 檢查有沒有多寫對方的欄位 |
| `test/example.json` | 格式檢查與修改紀錄的測試資料 |

## 內容

單位 mm、度、秒、kg；座標和場景相同（X 往東、Y 往上、Z 往南）。`id` 在整份資料裡不重複，建立後不改。

| 清單 | 一筆代表 | 重點 |
|---|---|---|
| `items` | 設備、模組、加工件、工件 | `type`：`model`、`module`、`make`、`work`；`ref` 是模型或模組的 id，站內自有的用 `local:` 開頭；`pos` 與 `attach` 剛好填一個；`state` 是一開始的狀態（例如夾爪開口） |
| `optics` | 一組取像 | `camera`、`light` 是 `items` 的 id；鏡頭畫在相機模型上，`lens` 寫元件編號，並列在相機項目的 `parts`（沒有 3D 模型的光源也這樣寫） |
| `io` | 一個訊號 | `id` 用 `DI00`、`DO01` 這種格式，方向要和編號一致 |
| `devices` | 一個電控裝置（PLC、控制器、電源、相機、光源） | `kind` 見 `schema.js` 的 `DEVICE_KINDS`；`item` 指到場景裡的設備；`existing: true` 是沿用原設備，不列進採購 |
| `links` | 一條接線 | `from`、`to` 是 `devices` 的 id；`kind` 見 `LINK_KINDS`；要買的線材寫 `cable` |
| `stations` | 站別 | 給畫面的站別按鈕；步驟用 `station` 指到這裡 |
| `recipes` | 配方 | 步驟填了 `recipe` 就只在那個配方執行，沒填的每個配方都跑；`start` 寫開始時和平常不同的項目（`item` 加 `attach` 或 `state`，例如換線前手上裝的是另一支夾爪） |
| `steps` | 一個動作 | 同一個 `actor` 依清單順序執行；要等別人時寫 `after`（步驟）或 `confirm`（輸入訊號） |

- **時間不手填**：`ptp`、`lin`、`axis`、`action` 的時間由行程與速度算，只有 `process` 能填 `dur`，而且要寫 `basis`（依據）。算法見下方「時間」。
- **檔案會隨網站發布**：不能放成本、圖號、公差。不認得的欄位一律是錯誤。
- 介面埠寫成 `項目.介面埠`。埠存不存在在編譯時檢查，錯誤訊息會列出可用的埠。
- 傳入 `metaOf` 時會連同參數名稱與範圍一起檢查。

## 編譯

```js
import { compileMachine } from '@core/machine/compile.js';
import machine from '../machine.json' with { type: 'json' };
const LOCAL = { frame: { create: (params, { id }) => ({ root, ports: [{ id: 'top', kind: 'mount', pos: [0, 700, 0], dir: [0, 1, 0] }] }) } };
export const createProject = ({ scene, recipe }) => compileMachine(machine, { scene, recipe, local: LOCAL });
```

回傳 `total`、`timeline`、`apply(t)`、`stationStart`、`layoutChecks`、`verify`，另外有 `items`（id → 零件；`inst` 是模型實例）、`steps`（每一步的開始時間、長度與依據）、`problems`。

- **做不到就報錯**：手臂到不了、關節超出範圍、直線中途要翻姿態、超過最高速度、夾取時工具離工件太遠、走到時目標已經移開。`strict: false` 時改列在 `problems`，給編輯中預覽用。
- **安裝**：`attach` 讓兩個介面埠面對面貼合；`rot` 是貼合後在母體座標再轉的角度，`offset` 是母體座標的位移。
- **站內零件**：`local` 傳入 `create(params, { id })`，回傳 `{ root, set?, ports?, actions?, arm? }`。介面埠加 `on` 可以跟著會動的零件走。
- **擴充程式**（`ext` 與 `extend`）：只能加顯示物件、特效與檢查。改到項目的位置或把播放拉長會報錯。

### 目標與姿態

| 寫法 | 意思 |
|---|---|
| `to: { port, above }` | 工作點對準介面埠、工具朝向埠的反方向；`above` 沿埠的朝外方向退開 mm |
| `to: { pos, rot }` | 世界座標；工具預設朝下，再依 `rot` 轉 |
| `to: { joints }` | 關節角（度；直動軸 mm），只寫要動的軸 |
| `to: { value, state }` | `axis` 用；零件只有一個可動狀態時不用寫 `state` |

工作點是目前裝在手臂上、第一個有 `tcp` 介面埠的項目；沒有工具時是法蘭。`posture` 的 `elbow`、`wrist`、`shoulder` 填 1 或 −1 指定姿態；沒填時肩部朝前、手肘維持原本的方向，再取移動最快的一組。

### 先後

同一個 `actor` 依清單順序執行，不同 `actor` 可以同時動。`after` 等指定的步驟；`confirm` 等訊號所屬項目（`io.item`）在清單裡排在前面的最後一步。訊號沒寫 `item` 就是外部訊號，模擬時當成立即成立，並列在檢核裡。

`carry: { item, by }`：這一步**結束時**，`item` 改由 `by` 帶著走（夾取、放下、換爪都用它）。`by` 是項目或介面埠。兩側都有 `tool` 介面埠時（快換盤、換爪架），對接當下要面對面貼合、角度對齊（0.5 mm、0.5° 以內），歪著掛上去會報錯。

`label` 是播放器「目前動作」與步驟清單顯示的文字；沒寫的步驟照樣執行，只是不列出來（適合次要的伺服軸移動）。

### 時間

| 步驟 | 算法 |
|---|---|
| `ptp` | 每一軸依行程算五次 S 曲線，取最慢的一軸。速度用規劃速度；填 `use` 時用最高速度 × `use`。型錄沒有加速度，假設 0.25 s 加速到最高速度（`basis` 會寫「估」） |
| `ptp` 加 `speed`、`accel` | 行程最長的軸走梯形速度，其他軸同步（飛拍用） |
| `lin` | 工作點走直線，全程不超過 `speed`；某一段關節來不及時，那一段放慢 |
| `axis` | 有 `accel` 走梯形；沒有時走 S 曲線，`speed` 是峰值 |
| `action` | 模組的動作自己算 |
| `process` | 直接用 `dur` |

### 目前做不到

- 逆解只有 VS-068、VM-60B1、COBOTTA PRO 900、HSR065；其他手臂的目標只能用 `joints`。
- `axis` 不檢查行程上下限（模型目錄的範圍只是展示用）。
- 沒有條件分支與迴圈：不同流程用 `recipes`，重複的動作逐筆列出。

## 電控與成本表

電路圖、I/O 表、成本表的設備行都從設計資料產生（core 1.37.0，平台升級 W42）；在 3D工作室執行 `vs3d circuit`、`vs3d design-bom`、`vs3d solution`。

- **數量怎麼算**：`items`、`parts`（內含的零件）、`devices`、`links` 的 `cable` 依 `part`（元件編號）合併；沒有編號的寫 `bom`（成本表的品名）。工件、`existing` 不列；既有設備裡新增的零件（`parts`）要列。
- 裝置用 `item` 指到場景設備、而且是同一個元件編號時只算一次。已經含在另一行品名裡的裝置寫 `within`。
- **軸**由 `axis` 步驟列出，行程與最高速度取自步驟；`items` 的 `drives` 寫由什麼推動（`{ x: 'servo' }`）。
- `io` 的 `device` 是哪一台控制器、`to` 是接到哪個裝置。
- 沒寫的東西不會自動補：圖面只畫設計資料裡的裝置與接線，漏接由 `checkElectrical` 列出來。
- 單價、供應商、等級都留在平台，不寫進 `machine.json`。

## 給 AutoSequence 的骨架

`node core/tools/autosequence.mjs <站>` 輸出三個檔案到 `<站>/docs/autosequence/`（不進版控；平台升級 W44）：

| 檔案 | 內容 |
|---|---|
| `md-fragment.json` | 機台描述檔裡由本平台擁有的欄位：設備、I/O、軸、致動器、感測器、手臂、單元。點位的端子與線號和電路圖、I/O 表相同 |
| `design-values.json` | 軸的行程、速度、加速度、手臂關節上限、致動器時間的建議值。第一次匯入時採用，之後以 AutoSequence 為準 |
| `sequence.json` | 每個配方的步驟、先後、確認訊號、模擬時間與逾時建議 |

- 位址、連線、場景綁定、任務等 AutoSequence 擁有的欄位不輸出；旁邊有 AutoSequence 時，用它的 schema（`x-owner`）逐欄確認，並把前兩個檔案合起來交給它的驗證程式。不改它的任何檔案。
- 沒有把握的內容寫在 `provenance.assumptions`（例如設計資料沒有列軸控制器時，軸先掛在 PLC）。
- `io` 的 `sensor` 寫感測器型式（`{ type: 'reed', of: 'GR.open', at: 'opened' }`），輸出的 `drives` 寫它推動哪個致動器（`{ of: 'GR.open', action: 'close' }`）。旋轉的伺服軸寫 `rotary-servo`。
- `sequence.json` 標 `unconfirmed` 的步驟是沒有到位訊號的氣動動作，程式只能等時間。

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
- 版本不符時丟 `conflict`。中間的修改沒碰到同一個欄位，可以用 `rebasePatch` 移到新版本再套用。`add` 有寫 `at` 時會依中間的增刪換算位置，換算不出來也算衝突；`since` 的紀錄要帶 `inverse`。

## 光學方案

`optics.js` 把光學工作台選用的方案寫成設計資料，場景、成本表與光學結果就用同一組元件編號（3D工作室的「放進 3D 設計」呼叫這裡）。

- `placeOptics(machine, { name, setup, parts, wd, at })`：回傳改好的設計資料。`at` 是檢測面：介面埠 `{ port }`、座標 `{ pos }`，或換掉既有的一組 `{ group }`（位置不變）。
- 相機的鏡頭前緣放在檢測面正上方，距離是工作距離；光源的距離、偏移與角度和 `core/optics` 的打光計算相同。
- 相機已經裝到支架上（不是用 `lens` 埠）或轉過方向時，只換型號，不動位置。
- 數量大於 1 時場景只放一個，其他記在 `parts` 給成本表用。支架不會自動加。
- `opticsDiff(machine, plan)`：列出方案和設計資料不同的地方：元件編號、工作距離、檢測條件；都相同時再比焦距、光源尺寸與光源位置。整組一起移動不算不同。

測試：`core/machine/test/*.test.mjs`（core 的 `engineering` 檢查會跑）；範例的干涉、倒序、手臂速度與「Node 和瀏覽器結果相同」由 core 的 `machine` 檢查負責。

## 在網頁上編輯

站的 `main.js` 加兩行，3D工作室的「編輯」分頁就能用（`core/edit/`，1.35.0 起；發布與匯出時會自動拿掉）：

```js
const editor = qp.has('edit') ? (await import('@core/edit/editor.js'))?.createEditor({ qp }) : null;   // 在 createProject 之前
const project = createProject({ scene, recipe, strict: !editor });                                     // strict 傳給 compileMachine
editor?.attach({ stage, project, player, canvas });                                                    // 在 exposeSim 之後
```

- 點選設備後拖曳：沿水平面移動，吸附 10 mm 格線（Alt 暫停）；方向鍵 1 mm、Shift 10 mm；PageUp／PageDown 上下；Esc 取消；微調還沒存時按 Ctrl+Z 只取消微調；Ctrl+Z／Ctrl+Y 復原與重做。
- 新增設備：在 3D工作室的元件庫拖進 3D，或點一下再到 3D 點位置。放在朝上的安裝面會寫成 `attach`＋`offset`，夾爪、吸盤點到手臂會裝在法蘭，其他放在地面。
- 吸附依序是輸送出入口 → 台面或地面 → 對齊線（其他設備的中心與兩側）→ 格線；R 轉 90°、Delete 刪除（還有別人裝在上面或步驟用到時擋下）。
- 改的是 `pos`；有 `attach` 的項目改 `offset`。會換手的項目、裝在會動零件上的項目只能看。
- 改尺寸參數：共用模型邊打字邊更新外形（只重建那一台），Enter 或離開欄位才存檔。站內零件的外形完全由 `create(params)` 決定、每次都是新物件時，可以標 `live: true` 一起即時預覽。站內零件寫 `meta: { params, states }` 就會顯示中文名稱與單位，超出範圍的值也會擋下。
- 只想知道改了會怎樣：`node core/tools/machine-eval.mjs <站的資料夾> < 另一份.json`，回傳節拍、做不到的動作、空間檢核、成本表品項，不改任何檔案。
- 拖曳中顯示的是外框間隙。放開後寫成一筆修改紀錄，重新載入並用 `verifyScene` 比對目前這個時刻的干涉；整段動作要跑 `check.mjs`。
- 這樣擺做不到的動作（`strict: false` 的 `project.problems`）會列出來，不擋存檔。
- 編輯器自己不寫檔，只把修改送給父視窗；父視窗要和站在同一個主機名稱（`?host=`）。
