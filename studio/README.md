# studio：3D 設備動畫生成應用程式

上傳規格、輸入需求，由代理 CLI（Claude Code 或 Codex）做出與本庫各站同等級的 3D 設備動畫；2026-10-06 起同時是自動化專案評估平台（元件庫、可行性分析、BOM 與成本表、光學與 AOI 方案，名稱維持「3D工作室」）。介面是命令列 `vs3d`＋網頁介面（瀏覽器），不做 Electron 桌面外殼（2026-10-04 決議）。拍板紀錄在 `core/DECISIONS.md`，待辦在根目錄 `PENDING.md`。

命令列只需要 Node.js 22 以上（元件資料庫要 22.13 以上），沒有 npm 套件；網頁介面（`studio/ui/`）用 React＋Vite，npm 套件只放在那個資料夾。

## 網頁介面

```powershell
npm --prefix studio/ui install        # 第一次：安裝 React 與 Vite（只在 studio/ui）
npm --prefix studio/ui run build      # 建置到 studio/ui/dist（不進版控）
node studio/vs3d.mjs ui               # 開啟 http://127.0.0.1:8780/（--port、--no-open、--workspace）
```

也可以用根目錄的腳本在背景啟動與停止（第一次會自動安裝並建置前端）：`scripts\start.cmd [-Workspace <資料夾>]`（不帶參數就是開 vs3d 介面）、`scripts\stop.cmd -Studio`。

- 版面（2026-10-05 改版，版面參考使用者提供的儀表板截圖）：綠色側欄（導覽「儀表板、本庫的站、元件庫、光學、設定、帳號」、工作區的專案清單、新建專案）＋主面板（上方是搜尋、執行狀態、待回答的問題、主題切換），細框的圓角卡片與膠囊按鈕，表頭是淺綠色帶。左上角的名稱是「3D工作室」。
- 主題（W30，2026-12-22 拍板）：右上角可選「跟隨系統」（預設）、「淺色」、「深色」，記在各自的瀏覽器。品牌綠 `#217346` 用在淺色主題，深色主題的綠另外調亮。**顏色只寫在 `ui/src/styles.css` 最上面的兩個色票區塊**，其他地方一律用變數；`test/theme.test.mjs` 檢查兩組名稱一致、文字對比至少 4.5:1、區塊以外沒有寫死的顏色。
- 「本庫的站」（`#stations`）：本庫 `project-site/` 的站集中在這一頁用卡片列出，不放在左邊的專案清單（2026-10-05 拍板）；點進去是同一個專案頁。
- 儀表板首頁（`#home`，資料來自 `/api/dashboard`，`lib/dashboard.mjs` 彙整）：專案總覽（數字卡、各階段專案數、最近更新）、代理執行統計（每天耗時、各角色依 CLI 的耗時、最近的執行，讀各專案的每輪紀錄）、檢查與審查結果（本庫的站取 core 檢查寫在 `TEMP/check-*.json` 的結果）、元件資料庫統計（各類別數量、各專案用到的元件與成本表參考金額、資料整理進度、報價到期提醒）。圖表是 `ui/src/charts.jsx` 的純 HTML／SVG 元件，不用圖表套件；每張圖有提示框與「表格」檢視，系列色對白底驗證過色盲可辨識度。
- 新建專案：拖放規格、圖面、照片、影片、Office 檔（影片自動擷取影格，Office 檔自動抽出文字與圖片，PDF 自動抽出頁面圖片），勾選專案組成；也可以匯入交接包。
- 專案頁的分頁：進度、問題（提問卡片，補強項目是勾選清單）、提案、可行性、審查、預覽（3D）、截圖、補強對照、成本表、規則（`AGENTS.md` 與上傳檔）、成員；只顯示專案組成用得到的分頁。
  - 「提案」分頁（2026-12-20）：上方是 2D 規劃圖（見「2D 規劃圖」），下面是排版過的提案（`lib/md.mjs`：標題、表格、清單；文字先跳脫）；有提案時，每張提問卡片都有「看提案」按鈕，提案分頁也有「到問題分頁」的按鈕。
- 「設定」：角色與模型（工作區預設）、代理 CLI（狀態與認證方式）、API 金鑰、匯率、回收桶、系統設定；角色與模型以外的設定只有管理者能改（API 金鑰、匯率、回收桶只有管理者看得到）。
- 介面用子程序執行 `vs3d` 命令列，流程和終端機完全相同；回答完全部問題會自動續跑。
- **代理佇列**（2026-10-06，評估平台 Q1）：從介面按下的指令（新建、續跑、審查、補強、第二段、修改指令、檢查、匯出…）先進佇列，同時最多跑系統設定 `queue.parallel` 筆（部署版預設 2，本庫的站一次一個；見「多專案並行（A5）」）。別的專案在執行時，按鈕不再停用，指令會排隊；同一個專案同時只能有一筆在執行或排隊。上方狀態列顯示「排隊 N」，專案頁可以「取消排隊」（`DELETE /api/queue/<qid>`，要是專案成員）。啟動的人會傳給子程序（環境變數 `VS3D_BY`），記在每輪紀錄的 `by`，儀表板「最近的執行」列出啟動的人，並依人合計。伺服器預設只聽 127.0.0.1（給區網連見「給其他電腦連」），`/files/` 只開放專案的 `TEMP/`、`docs/`、`.studio/plan|reviews|render/`。
- 開發時 `npm --prefix studio/ui run dev`（Vite 5173，`/api` 轉給 8780 的 `vs3d ui`）。
- 端對端測試見最後的「測試」。
- 「元件庫」：「元件」「供應商」「AI 補全」三個分頁（見「元件資料庫」）。
- 「光學」：光學工作台與 AOI 方案（見「光學工作台與 AOI 方案」）。
- 「帳號」：登入帳號與權限（見「登入帳號與權限」）。
- 專案頁的「取消流程」：流程卡在等待續跑、又不想繼續時按（要按兩次確認），回到「完成」；已經提交的內容不動，還沒回答的問題收到 `.studio/questions/cancelled/`。本庫的站隨時可以取消；工作區的專案只有完成第一段之後才開始的流程（重新審查、補強、修改指令、修改評估、光學代理、第二段）可以取消，第一段還沒做完的沒有可以回去的狀態。第二段在開發與審查做完、停在補強（含最後的「補強結果」卡片）時取消，留在第二段；更早取消才退回第一段完成的狀態。
- 專案頁的「刪除專案」（只有工作區的專案）：輸入專案名稱確認後，整個資料夾移到工作區的 `.studio/trash/<名稱>-<時間>/`，不會直接消失；想救回來就搬回 `projects/`。本庫的站在版控裡，不從介面刪。
- **回收桶**（2026-10-06）：「設定」頁的「回收桶」卡片（管理者）列出刪除的專案（刪除時間、大小），可以永久刪除一個、清掉超過幾天的，或設定自動清理的天數（系統設定 `trash.keepDays`，預設 0 不自動清；伺服器啟動時與之後每 12 小時清一次）。命令列：`vs3d trash`（列出）、`vs3d trash --purge <項目>`、`vs3d trash --older-than <天>`。

## 用法

```powershell
node studio/vs3d.mjs doctor                                   # Claude Code／Codex 是否已安裝、已登入，目前的認證方式
node studio/vs3d.mjs init [--refresh-core]                    # 建立工作區（new 也會自動建）；--refresh-core 換成本庫目前的 core
node studio/vs3d.mjs new Conveyor --prompt "輸送帶＋龍門取放，節拍 10 s" --files spec.pdf photo.jpg
node studio/vs3d.mjs new Quote --prompt "…" --components assess,aoi   # 專案組成：assess（評估＋成本）、3d、aoi；沒指定是只有 3D
node studio/vs3d.mjs status Conveyor                          # 階段、輪數、等待中的問題
node studio/vs3d.mjs answer Conveyor layout-1 2 --note "靠牆"  # 不在終端機時回答問題
node studio/vs3d.mjs resume Conveyor                          # 回答後、中斷後續跑
node studio/vs3d.mjs resume Conveyor --text-file 意見.md       # 流程還沒走完就要改：回到開發角色的同一個工作階段照意見改，再檢查、審查（完成後改用 change）
node studio/vs3d.mjs check Conveyor --full                    # 手動跑檢查
node studio/vs3d.mjs review Conveyor                          # 重新審查（必修自動送修正），接著補強
node studio/vs3d.mjs render Conveyor --pick --focus "手臂與夾爪" # 重新補強：先挑項目、限定範圍
node studio/vs3d.mjs change Conveyor --text "出料台改成兩層" --keep-timing   # 修改指令：開發 → 檢查 → 審查（--keep-timing 不能改節拍與動作）
node studio/vs3d.mjs stage2 Conveyor                          # 開始第二段（電控、電盤、配線、相機）
node studio/vs3d.mjs export Conveyor [--zip] [--html] [--mp4]  # 匯出成品到專案 TEMP/exports/（不指定時壓縮檔＋單一 HTML）
node studio/vs3d.mjs handoff Conveyor                         # 交接包：git 歷史、上傳檔、提問與紀錄、不得顯示的名稱
node studio/vs3d.mjs import Conveyor-handoff-20261004.zip --name Conveyor2   # 匯入交接包，之後 resume 續跑
node studio/vs3d.mjs probe Conveyor --cli codex --other <另一個專案>   # 寫入隔離自我測試
node studio/vs3d.mjs models Conveyor                          # 各角色目前的 CLI 與模型
node studio/vs3d.mjs cancel Conveyor                          # 取消進行中的流程，回到「完成」（本庫的站加 --repo）
node studio/vs3d.mjs delete Conveyor --yes                    # 刪除工作區的專案（移到 .studio/trash/）
node studio/vs3d.mjs parts search 相機 GigE                    # 查元件資料庫（選型、單價、哪些專案用過），見「元件資料庫」
```

完整的指令清單用 `node studio/vs3d.mjs --help`；評估（`components`、`assess`）、光學（`optics`）、元件補全（`enrich`）、帳號（`users`）、版本別（`edition`）、回收桶（`trash`）的指令在各自的段落。

共通選項：

| 選項 | 說明 |
|---|---|
| `--workspace <資料夾>` | 工作區位置。開發機從本庫執行時預設就是本庫（站建在 `project-site/`）；部署版預設 `%USERPROFILE%\Documents\3D-Studio`。也可設環境變數 `VS3D_WORKSPACE` |
| `--cli claude｜codex` | 這次所有角色改用指定的 CLI |
| `--model <名稱>`、`--role plan=opus,fix=haiku` | 這次所有角色／個別角色的模型；`--role render=codex:<模型>` 可以同時換 CLI |
| `--effort <等級>` | 推理強度（Claude `--effort`、Codex `model_reasoning_effort`）；沒指定時 Claude 的主要角色是 `high`（見「工作區」的角色指派） |
| `--no-wait` | 有問題時寫出後就結束（預設在終端機直接詢問） |
| `--auto-approve` | 配置提案不必確認，直接開始開發 |
| `--no-review`、`--no-render`、`--no-perf`、`--no-fix` | 第一段完成後不自動審查／不補強／補強時不量效能；`--no-fix` 審查的必修項不送修正（只審查） |
| `--no-full` | 檢查只跑快速檢查，不跑含 ui 四尺寸的完整檢查（沒有可用瀏覽器的環境，例如 CI 上的整合測試） |
| `--no-stage2` | 第一段完成後不出「開始第二段？」卡片（之後可以用 `vs3d stage2`） |
| `--self-review <0～3>`、`--no-self-review` | 開發後自我檢查的次數（預設看專案 `studio.json` 的 `selfReview`，沒寫是 2，2026-11-14 起）；`new` 時指定會寫進 `studio.json` |
| `--no-references` | 這次不給參考站（固定關掉用 `studio.json` 的 `"references": []`） |
| `--repo`、`--no-repo` | 對本庫 `project-site/` 的站下指令（見「本庫模式」）；`ui --no-repo` 只看工作區 |
| `--db <檔案>` | 元件資料庫位置（預設 `studio/data/studio.db`，或環境變數 `VS3D_DB`） |
| `--private "名稱,…"` | `new` 時指定不得顯示的用戶名稱 |
| `--title`、`--summary`、`--prompt-file`、`--text-file` | `new` 的標題、一句說明、從檔案讀需求；`change`／`assess`／`optics` 從檔案讀要求（取代 `--text`） |
| `--create-only` | `new` 只建立專案，之後用 `resume` 開始 |
| `--pick`、`--focus "範圍"` | 補強前先用卡片挑項目（全部／只補高優先／自己挑編號）；限定這次補強的範圍 |
| `--max-rounds 40`、`--timeout 90` | 輪數上限、每輪逾時（分鐘）；opus 開發複雜案子單輪可能超過 60 分鐘 |

結束代碼：0 完成、10 等待回答、1 中途停止（代理失敗、額度、逾時），2 參數錯誤。

## 流程

```
new → 規劃（配置提案＋問題）⇄ 使用者回答 → 確認提案 → 開發第一段
    → 快速檢查 → 完整檢查（含 ui 四尺寸）→ 截圖
           └ 失敗 → 修正（續接同一個工作階段）→ 再檢查；同一項連續失敗 3 次轉成提問
    → 自我檢查：續接開發的工作階段看自己的截圖，修掉明顯的缺漏 → 再檢查與截圖（預設 1 次）
    → 審查（比對拍板事項與規則、看截圖）
           └ 必修 → 修正 → 再檢查 → 再審查（最多 3 次）；只要改規劃文件的必修（target: plan）交給規劃角色，
             評估資料寫回 → 改提案／配置資料／BOM → 重新匯入、重畫 2D 配置圖（場景沒動時不重跑檢查，直接再審查）
    → 渲染與細節補強（建議補強全部交給 render 角色；--pick 先挑）
    → 守門檢查：檢查全過、排程指紋與空間檢核不變、效能在預算內
           └ 沒過 → 退回 render（續接，最多 3 次，之後轉成提問）
    → 前後對照頁（TEMP/render-compare/）→ 接受／要調整／整批還原 → 第一段完成
    → 卡片「開始第二段？」（或之後 vs3d stage2、介面的「開始第二段」）
    → 第二段規劃（.studio/plan/segment2.md＋segment2.json：電控元件、電盤、走線、相機與光源）⇄ 回答 → 確認提案
    → 記下第一段的排程指紋 → 第二段開發（照 core/examples/segment2）
    → 檢查（含 electrical：電盤、櫃內連線、穿板孔、配線動態取樣）＋排程指紋與第一段相同 ⇄ 修正
      （提案有使用者核准的 scheduleChange 時：指紋差異先放行、交給審查核對；審查沒有必修才換成新基準）
    → 自我檢查（第二段；之後的檢查一樣比對排程指紋）
    → 審查（第二段）→ 補強 B（電盤內部、線材、相機與光源外觀）→ 守門 → 對照 → 第二段完成
```

**第二段要改第一段的排程**（2026-12-20）：原則上不改；規劃角色先寫問題檔請使用者決定，決定要改時在 `segment2.json` 寫 `scheduleChange`（`summary`、`changes`、`cycleBefore`／`cycleAfter`），確認卡會列出這項變更。使用者**手動確認**時 app 記下確認當時的版本（`state.seg2ScheduleChange`，之後改檔不算數）；開發改了排程時檢查不退回，排程差異摘要（總長、新增與拿掉的事件）寫到 `.studio/segment2/schedule-diff.json` 並附在審查提示裡，審查核對「差異都由這項變更解釋」，沒有必修時第一段的基準另存 `base-fingerprint-seg1.json`、目前的排程成為新基準，之後的修改要和它相同。自動確認（`--auto-approve`）不接受排程變更。差異摘要另外列「事件時刻位移」：同名事件依順序配對，連續相同位移的併成一段；只插入一段新步驟時插入點之後應該都位移同一個量，位移量又變的地方附近就是沒名稱的子步驟也改了（2026-12-20 BarrelLidProcessing 的換刀路徑就是這樣被審查抓到的）。開始第二段時，第一段的審查結果 `review-<n>.json` 收到 `.studio/reviews/seg1/`（第二段的審查從 1 重新編號）。

**第二段的效能比較**（2026-12-20，只警告）：補強守門的效能預算只和補強前比，第二段開發本身加的電盤、線材不會被量到（BarrelLidProcessing 第二段 draw call 834 → 3539、手機 42.5 → 14.8 fps，守門照樣通過）。開始第二段時，app 把第一段結束時的效能（第一段補強守門最後一次的 `render/perf-<輪>.json`；補強整批還原或沒有守門量測時用 `render/base-perf.json`）存成 `.studio/segment2/seg1-perf.json`；第二段每次審查前量一次（`segment2/perf-review-<n>.json`），用同一套 `budget` 比較，表格和超出預算的項目附在審查提示裡，由審查角色判斷要不要列必修。不擋流程；`--no-perf` 時不量。

**修改評估後的規格摘要與審查結果**（2026-12-20）：提案確認後再匯入評估（修改評估、簡報目視檢查後的內容修改）時，規劃角色更新的 `spec-summary.md` 也填回站的 `AGENTS.md`「規格摘要」（內容有變才寫，另提交一次）；修改指令的審查從 1 重新編號，開始前先把之前的 `review-<n>.json` 收到 `.studio/reviews/seg<段>-before-change-r<輪>/`。評估簡報的資料來源標「存檔 vN，日期」（資料庫每次匯入加 1 的存檔次數，不是文件標題的第幾版）。

**節拍回填與簡報重產**（2026-12-20）：第二段接受了核准的排程變更時，完成時把新的排程節拍再回填一次可行性分析（新的一版，備註「第二段排程變更：排程節拍回填」），並重產評估簡報與逐頁目視檢查；`vs3d assess <站> --text …`（修改評估）完成時也會重產（截圖沒變也重產，原本只有截圖換了才重產，修改評估後簡報還是舊的數字）。重產後的目視檢查可以再送一次內容修改給規劃角色。

第二段的開發與修正預設用 Codex `gpt-6-astra` 高推理，審查仍用 Claude `opus`（`lib/roles.mjs` 的 `SEGMENT_DEFAULTS`）。只想改某一段的指派時寫「角色@段」，例如 `studio.json` 的 `roles: { "build@2": { "cli": "claude", "model": "opus" } }` 或 `--role build@2=claude:opus`。工作階段也分段保存（`state.sessions['build@2']`），第二段不會續接第一段的開發工作階段。

### 自我檢查與參考站（2026-11-07）

studio 產生的專案原本比在 VS Code 裡和 Claude 互動做的粗糙，原因是開發角色看不到自己的成品（工作區規則不准開瀏覽器，只有審查角色看截圖），也沒有品質範例。所以加了兩件事：

- **自我檢查**：每段開發之後，第一次檢查通過並截圖時，app 續接**同一個開發工作階段**（Claude 的 `--resume`、Codex 的 `exec resume`），把這次的截圖交給它（Claude 在提示裡列路徑、用讀檔工具開圖片；Codex 用 `--image`），對照配置提案（第二段是 `segment2.md`／`json`）、`AGENTS.md` 拍板事項與參考站，修掉明顯不對或粗糙的地方（漏做的設備、位置錯、懸空、空蕩、沒有標籤），不改使用者決定的事，改完跑快速檢查；之後照常檢查 → 審查。第二段的自我檢查之後一樣比對第一段的排程指紋，改到節拍會被退回修正。次數在專案 `studio.json` 的 `selfReview`（0～3，預設 2；0 關掉）。2026-11-14 起，寫程式與審查的角色另外可以隨時用 `core/tools/snap.mjs` 拍指定視角與時間的截圖自己看（提示開頭有用法），命令列 `--self-review <n>`、`--no-self-review` 蓋過。進度記在 `state.json`（`selfReviewDue`、`selfReviews`），中斷後 `resume` 會重做沒完成的那一次、不會重做已經完成的；這次沒拍到截圖就略過。每輪紀錄的這一輪是 `role: build`、`step: self-review`。修改指令（`change`）、重新審查、補強不做自我檢查。
- **參考站**（`lib/references.mjs`）：規劃、開發（含自我檢查、修改指令）、審查、補強這幾輪，把本庫 `project-site/` 的 1～2 個已完成的站唯讀交給代理，提示的交接摘要會列出站名、程式路徑，並要求「看細節水準與寫法，不要複製場景、不要套用它們的規格、不要改它們」。來源：本庫模式就是本庫（不挑自己這站）；工作區模式要 app 在本庫裡執行（`studio/` 的上一層有 `core/` 與 `project-site/`），部署版沒有就不給。挑法：專案 `studio.json` 的 `references: ["MilitaryGradePC", …]` 指定；沒寫就自動挑——專案 `AGENTS.md`＋配置提案，和各站 `project.json` 標題、說明＋`AGENTS.md`＋`README.md` 比關鍵字（中文兩字詞、英數單字；依出現在幾個站加權、每站都有的字不算、依站的字數正規化），取前 2 名（同分依名稱，決定性；分數 0 的不挑）。`"references": []` 關掉，命令列 `--no-references` 只關這次。只做評估的專案不給。
  - **給法**：`--add-dir` 只能給整個資料夾，而站的根目錄底下有 `docs/`（使用者的圖面、規劃與成本資料）、`.studio/`、`TEMP/` 這些只留本機的資料，所以**不給站的根目錄**：Claude 只加 `<站>/web`（`--add-dir`），站的 `AGENTS.md`、`README.md` 由 app 複製到專案的 `.studio/references/<站>/`（用工作區與本庫的名單遮掉用戶名稱，每輪重寫，不進版控）；Codex 的沙箱本來就能讀，提示列出絕對路徑。Claude 另外在寫檔關卡掛上讀取限制（`guard.mjs` 的 `VS3D_NOREAD`）：參考站的 `docs/`、`.studio/`、`TEMP/` 不能用 Read／Glob／Grep 讀，搜尋範圍包含它們（例如對整個 `project-site/` 搜尋）也擋。shell 指令（`cat` 等）和 Codex 攔不到，靠提示與規則約束。
  - **寫入**：參考站整站加進寫檔關卡的禁止清單，Codex 的沙箱只能寫專案資料夾；本庫模式由每輪的專案外比對偵測，工作區模式另外比對參考站 `web/`、`AGENTS.md`、`README.md`、`project.json` 的雜湊，有變動就警告並列為越界（那是本庫的工作目錄，app 不還原）。
  - 工作區的 core 可能比本庫舊：提示會說 API 以工作區的 `core/README.md` 為準。

**用戶名稱**：任何產出都不得出現用戶（客戶）名稱。`new --private "名稱,…"`（介面的「不得顯示的用戶名稱」欄）會加進工作區的 `.studio/client-names.txt`，需求原文裡的名稱換成「（用戶）」；規劃角色在資料裡發現的名稱寫進 `.studio/plan/client-names.txt`，app 併進名單並遮掉專案 `AGENTS.md`。core 的 `names` 檢查（快速）擋下出現名稱的檔案，審查角色把它當必修。

效能預算在專案 `studio.json` 的 `budget`：三角面 ≤ 補強前 1.5 倍、draw call ≤ 1.3 倍、手機幀率不低於補強前的 80%。`phoneMinFps`（30）只當提示：無頭瀏覽器加 CPU 降速的幀率不等於實機，現有各站本身也低於 30。

每一輪：

1. 專案有未提交的變更就先 commit（還原點）。
2. 記下受保護路徑的雜湊：工作區的 `core/`、core 還原副本、規則檔、其他專案。
3. 執行代理；Claude Code 掛上寫檔關卡（`lib/guard.mjs`，可寫範圍依角色決定），Codex 用 `workspace-write` 沙箱。
4. 比對雜湊，被改動的自動還原（`lib/isolation.mjs`）；再用 git 檢查角色範圍：規劃角色不能改程式，開發與修正角色不能改 `AGENTS.md`、`studio.json`。
5. commit，並把這一輪寫進 `.studio/rounds.jsonl`（角色、CLI、模型、工作階段、秒數、用量、違規）。

判定一律看 app 自己跑的檢查結果，不採信代理自己回報的「已通過」。

## 工作區（只有部署版）

2026-11-14 起，開發機上的 3D工作室不建立工作區，直接在本庫 `project-site/` 建站（見「本庫模式」）；下面的工作區只給部署版（給同事用的中央主機）。介面啟動與 `new` 時，工作區的 core 比 app 舊就自動換新（`initWorkspace` 的 `refreshCore`），規則檔也一起重寫。代理的實作規則是工作區 core 的 `SITE-RULES.md`，工作區的 `AGENTS.md` 只寫 app 管理下的特別規定。

```
<工作區>/
├── studio-workspace.json   標記：core 的 projects.mjs 看到它就改從 projects/ 找專案（網址配置不變）
├── core/                   內附的 core（唯讀屬性）
├── .studio/                core 還原副本、工作區設定（settings.json：defaultCli、各角色預設）、用戶名稱名單（client-names.txt）、回收桶（trash/）
├── AGENTS.md、CLAUDE.md     代理的共通規則（studio/templates/）
└── projects/<專案>/         每個專案一個 git 庫
    ├── AGENTS.md            需求、已拍板事項（app 寫入）
    ├── studio.json          角色與模型、效能預算、自我檢查次數（selfReview）、參考站（references）
    ├── docs/                上傳檔（不進版控）；Office、CAD、PDF、影片另有 <檔名>.extract/（text.md＋圖片）
    ├── .studio/             狀態、問題與回答、配置提案、每輪紀錄與事件記錄、參考站的規格摘要（references/）（不進版控）
    └── web/ tools/ review/  與本庫各站相同
```

代理 CLI 讀不了 Office 檔，所以建立專案時（`new --files` 與網頁上傳都一樣）由 `lib/office.mjs` 自動抽出（純 Node，自己解 zip，不用套件）：pptx 依投影片順序抽文字（含表格、SmartArt、備忘稿），圖片命名 `slideNN-…` 標出所在投影片；docx 抽段落、標題、清單、表格，圖片位置以 `[圖片：…]` 標在本文；xlsx 每個工作表轉成 Markdown 表格（列號＋欄字母，日期與百分比依儲存格格式，最多 2000 列），圖片標出錨點儲存格。結果寫到 `docs/<檔名>.extract/text.md`，專案 `AGENTS.md` 的上傳檔清單會標出路徑。檔案損壞只記警告；舊格式（.ppt／.doc／.xls）不處理，建立時提示另存成新格式。圖表數據、版面位置不會保留。

PDF 與影片（2026-12-23，`lib/media.mjs`，純 Node；影片要 ffmpeg）一樣抽到 `docs/<檔名>.extract/`，`new --files`、網頁上傳與本庫裡使用者先放好的 `docs/` 都會處理：
- **PDF**：取出每頁內嵌的圖存成 `pageNN.png`／`.jpg`（掃描件、簡報轉存的 PDF 整頁就是一張圖；邊長 200 px 以下的商標、圖示略過，最多 60 張），`text.md` 標出哪幾頁有文字、要讀原檔。不排版、不抽文字；JPEG 2000、CCITT、CMYK 的圖不支援，會列在警告。
- **影片**：短片每秒一張、長片平均分配，最多 30 張。CLI 建站存成 `<檔名>.extract/frameNN.jpg`；網頁上傳時就擷取，存成 `<檔名>-影格-NN.jpg`。

CAD 與圖面（2026-11-14，`lib/cad.mjs`，純 Node，預覽圖用軟體光柵化）也一樣抽到 `docs/<檔名>.extract/`：
- **DXF**（文字與二進位，R13 以後；2007 以前的檔依 `$DWGCODEPAGE` 解碼，常見是 Big5）：
  - 線條畫成 `preview.png`，再加四個象限的放大圖 `tile-1`～`4.png`，顏色依圖層。
  - `text.md` 列出單位、範圍（排除零星遠點）、圖層、圖塊插入、尺寸標註的量測值、文字與位置。
  - 剖面線、填色、線型、字型不畫；`$INSUNITS` 是 0 時標「請向使用者確認單位」。
  - 輪框吊掛站 63 MB 的二進位整廠配置圖約 1.2 秒。
- **STEP**：
  - `text.md` 列出格式、單位、零件名稱（解 `\X2\` 跳脫）與組立數；檔頭的作者、公司欄位不列出。
  - 外形尺寸用所有座標點估，沒有套組立的位移，標「近似」。
  - 有 occt-import-js（`VS3D_OCCT`，或本庫 `TEMP/occt/node_modules/occt-import-js`，安裝方式同水五金站：`npm install --prefix TEMP/occt occt-import-js@0.0.23`）時，改用實際網格：精確外形、每個零件的尺寸與中心、`iso`／`front`／`right`／`top` 四張預覽圖。
- **補抽或重抽**：`vs3d extract <名稱> [檔名…]`（Office 與 CAD 都會重抽；本庫的站加 `--repo`）。

**core 缺功能的自動登記**（2026-11-14，`lib/core-requests.mjs`）：寫程式的角色在站裡暫代 core 缺的功能時，把需求寫到專案的 `.studio/core-requests.json`（`title`、`why`、`workaround`、`interface`、`impact`）。app 每輪結束後遮掉用戶名稱、去重，照原格式加到 `core/REQUESTS.md`「待處理」最上面（本庫模式：`core/REQUESTS.md` 是任何範圍都可以改的共用檔，2026-12-20 起跟著那一輪一起提交到站的分支，主 session 審 PR 時判斷；登記前那個檔已經有使用者沒提交的改動時不一起提交、只提醒。之前不提交，留在工作目錄會擋住 rebase 與切換分支），部署版寫到工作區的 `.studio/core-requests.md`。介面的專案清單標「N 個 core 需求」。

**常見錯誤清單**（2026-11-14，`lib/lessons.mjs`）：審查角色的必修項多一個選填的 `lesson`（給之後所有專案的一句通則，不寫站名、用戶名稱、專案特有的尺寸）。app 把它累積到 `studio/data/lessons.json`（只留本機；同一句去掉空白與標點後相同就累計次數），每次執行前把啟用的前 40 條寫到專案的 `.studio/lessons.md`，交接摘要會列出它，規劃、開發、修正、補強先看過。介面「設定」頁可以改寫、停用、刪除（唯讀帳號只能看）。

**規劃角色上網查規格**（2026-11-14，`lib/web-policy.mjs`）：系統設定「代理上網」（只有管理者能改）的開關 `web.planSearch`（開發機預設開、部署版預設關）與網域清單 `web.domains`（預設是常見的手臂、視覺、氣動、傳動、電控廠商官網）。開的時候規劃角色（只有它）的 Claude 加上 `WebSearch` 與白名單網域的 `WebFetch(domain:…)`，Codex 加 `--search`（沒有網域限制）。提示要求查詢不得含用戶名稱、專案名稱或需求原文，查到的數字在提案註明出處並標「待確認」；每輪結束後 app 檢查這一輪的搜尋字串與網址，出現用戶名稱就記為違規（已經送出，只能提醒）。

**代理的 skills**（2026-11-14，`lib/skills.mjs`）：用 API 金鑰的代理以 `studio/data/agent-home/<cli>` 當設定目錄，讀不到主機使用者的 skills。系統設定 `skills.list`（介面「設定」的「代理的 skills」，只有管理者能改；開發機預設 `zq-work-deck`、`coding-action`、`pptx`、`xlsx`、`docx`、`pdf`，部署版預設只有公司自己的 `zq-work-deck`、`coding-action`）列的 skill，每次執行前從 `~/.claude/skills`（含 `synced/` 底下同步來的）與 `~/.claude/plugins/synced`（同步來的外掛帶的 skill）取最新的一份，複製到 `<設定目錄>/skills/`，Claude 與 Codex 都同步；白名單拿掉的會刪除，設定目錄裡不是 app 放的不動。用訂閱帳號的 Claude 本來就讀使用者自己的 `~/.claude`，不必同步；使用者自己的 `~/.codex` 不動（所以用訂閱帳號的 Codex 沒有這些 skills）。

**對話式修改**（2026-11-14，B 項）：專案頁的「對話」分頁（命令列 `vs3d chat <名稱> --text "…" [--keep-timing]`）。像在 VS Code 裡和 Claude 對話一樣一句一句改：第一句用修改指令的完整提示開新的開發工作階段，之後每句都續接同一個（記得前面說過的）；每句改完只跑快速檢查，不審查、不補強、不自我檢查，聊完再按「重新審查」做完整檢查與審查。紀錄在 `.studio/chat.jsonl`（使用者、代理的回覆、app 的檢查結果），代理這一輪用 `snap.mjs` 拍的截圖附在回覆裡。本庫的站沿用同一個本機分支，每句提交一次。

角色指派的優先順序：app 預設（`lib/roles.mjs`）＜ 工作區 `.studio/settings.json` ＜ 專案 `studio.json` ＜ 命令列。正式預設（2026-10-04 拍板）：規劃、開發、修正、審查用 Claude `opus`（推理強度 `high`，見下）；渲染與細節補強用 Codex `gpt-6-astra` 高推理（`lib/roles.mjs` 的 `ROLE_DEFAULTS`）；第二段的開發與修正也預設 Codex `gpt-6-astra` 高推理（`SEGMENT_DEFAULTS`）。這是使用者的實務分工：opus 做規劃與主體實作，gpt-6 補強渲染、電盤、電線與細節。評估平台另有兩個角色：光學 `optics`（Claude 預設 opus）與元件補全 `enrich`（Claude 預設 sonnet）。角色改用 Codex 而沒指定模型時，用 Codex 帳號的預設模型（`~/.codex/config.toml`）。命令列 `--cli` 會讓所有角色改用同一種 CLI。`new` 時指定的 `--cli`、`--model`、`--effort`、`--role` 會寫進專案 `studio.json`，之後 `resume` 沿用。

推理強度（2026-11-07）：Claude 的規劃、開發、修正、審查、補強、光學預設 `--effort high`（`lib/roles.mjs` 的 `EFFORT_PRESETS`；元件補全 `enrich` 不設）。原因是 API 金鑰模式用獨立的 `CLAUDE_CONFIG_DIR`（`lib/agent-auth.mjs`），讀不到使用者自己的 effort 設定，不指定就是 CLI 的預設值。和模型一樣只在該 CLI 生效，工作區設定、專案 `studio.json` 的 `roles.<角色>.effort`、命令列 `--effort`／`--role` 都可以蓋過；寫空字串（`"effort": ""`）＝不帶 `--effort`，用 CLI 預設。

## 本庫模式（2026-10-04；2026-11-14 起是開發機的預設）

**新建（2026-11-14）**：開發機從本庫啟動介面（或命令列沒給 `--workspace`）時，「新建專案」直接建在 `project-site/<名稱>/`：
- 先從目前的 HEAD 開本機分支 `<站>/vs3d-new-<月日-時分>`（目前停在別站的 vs3d 分支時改從 `main` 開，見下方「分支」），再用 `core/tools/new-project.mjs` 建站。
- 資料夾已經存在、但只有 `docs/`（先把規格與圖面放進去）時沿用那些檔案；有其他內容就拒絕（2026-12-23）。
- 保留範本帶出的 `AGENTS.md`、`CLAUDE.md`、`.claude/settings.json`（寫檔關卡）；`project.json` 帶 `"strict": true`。
- 在 `AGENTS.md` 的「規格摘要」前插入需求。不另建 git 庫，只提交這一站。專案組成預設「評估＋成本」＋「3D 動畫」。
- 規劃角色另外寫 `.studio/plan/spec-summary.md`，提案確認後 app 把它填進 `AGENTS.md` 的「規格摘要」。
- 介面左側的專案清單列出 3D工作室建的站（有 `studio.json` 的），所有站仍在「本庫的站」那一頁。交接包匯入只在部署版；上傳暫存放在 `TEMP/studio/uploads/`。
- 第一段完成後自動產生評估簡報與成本表到 `docs/assessment/`（見「評估簡報」）。

從本庫啟動介面（`scripts\start.cmd` 或 `node studio/vs3d.mjs ui`）時，工作區的專案在左邊的清單，本庫 `project-site/` 的站在「本庫的站」那一頁，可以直接對本庫的站下指令；`--no-repo` 只看工作區。命令列用 `--repo`（或 `--workspace` 指到本庫根目錄）：

```powershell
node studio/vs3d.mjs status --repo                                        # 本庫各站的狀態
node studio/vs3d.mjs review RecycleSorter --repo                          # 審查＋補強（沒有 vs3d 截圖時先檢查、截圖）
node studio/vs3d.mjs change RecycleSorter --repo --text "出料台改成兩層" --keep-timing   # 修改指令：開發 → 檢查 → 審查
node studio/vs3d.mjs stage2 ChemicalTankWashing --repo                    # 第二段（電控、配線、相機）
node studio/vs3d.mjs check RecycleSorter --repo ；export RecycleSorter --repo --zip
node studio/vs3d.mjs push RecycleSorter --repo                            # 推送這次的 vs3d 分支（之後在 GitHub 開 PR）
```

- **開工檢查**：該站有未提交的改動就拒絕開始（`docs/`、`TEMP/`、`.studio/` 不算）。其他路徑有未提交改動沒關係，app 不會碰。
- **別的工具改的站**：用 Claude Code、Codex 桌面版等工具新增或修改 `project-site/` 的站，介面不必重開就看得到（每次載入清單都重新掃描，有 `project.json` 的資料夾就列出來）。還沒提交的改動會在清單標「N 個未提交」，站頁列出檔案，並停用會開分支的指令（審查、補強、第二段、修改指令）；檢查與匯出照常可用。
- **分支**：每次指令從目前的 HEAD 開一個本機分支 `<範圍>/vs3d-<指令>-<月日-時分>`（不改任何檔案）；已經在本站的 vs3d 分支上就沿用。目前停在**別站**的 vs3d 分支（上一站的流程還沒合併）時，改從 `main`（沒有就 `master`）開，避免新分支夾帶別站的 commit、PR 被範圍檢查擋下；這要切換工作樹，所以只在本庫的追蹤檔沒有未提交改動、而且 `main` 上已經有這一站時才做（`git switch -c`，不 stash、不強制），否則停下請你先處理。流程進行中切到別的分支時，續跑會拒絕，app 不會替你切換分支。
- **提交**：每輪只 `git add`／`commit` 該站的路徑（pathspec），review JSON 只有時間變動的寫回原內容不提交。推送只在你按「推送分支」或執行 `vs3d push` 時做。
- **絕不執行** `checkout`／`restore`／`stash`／`reset --hard`／`clean`。角色越界與補強的「整批還原」都用逐檔寫回（`git show <commit>:<路徑>`）；整批還原只寫回代理改過、而且你之後沒再改的檔案，你改過的會列出來不動。
- **專案外的變動**只警告、不還原（分不出是你同時在改還是代理越界；代理已經被寫檔關卡與 Codex 沙箱擋在本站內）。
- 代理的規則是本庫根目錄的 `AGENTS.md`＋本站的 `AGENTS.md`，提示另外寫明「不要自己 commit／checkout」；回答的問題照樣寫進本站 `AGENTS.md` 的「已拍板事項」。提案選「要修改」不是拍板結論，補充說明只存在 `.studio/answers/`、交給規劃角色，不寫進 `AGENTS.md`。app 狀態在各站的 `.studio/`（不進版控），鎖與設定在本庫 `TEMP/studio/`，用戶名稱名單用本庫的 `.private/client-names.txt`。
- **併改偵測**（2026-11-08）：代理執行中你（或別的工具）也改了代理改的同一個檔案時，這一輪不提交、轉成「併改」提問：選「照常提交」就把目前內容一起提交並繼續，選「先停下」流程停住，整理好後 `vs3d resume`。只有你改、代理沒碰的檔案會列出來並一起提交。判斷依據是代理的寫檔工具事件（`lib/repo.mjs` 的 `createEditTracker`）；代理用 shell 指令改的檔案、以及代理指令執行期間你改的檔案分不出是誰改的，所以執行中仍然盡量不要改本站的檔案。

## 匯出與交接（2026-10-04）

- **成品**：`vs3d export`（介面「匯出成品」列）呼叫工作區 core 的 `tools/export.mjs`，輸出到專案 `TEMP/exports/`，介面列出已匯出的檔案可以下載。
  - 網站壓縮檔：首頁＋本站＋core，解壓後雙擊 `open-demo.cmd` 用 Windows 內建 PowerShell 的本機伺服器開啟，客戶電腦不必安裝軟體。
  - 單一 HTML：模組、CSS、圖示全部內嵌（Blob URL），雙擊就能離線開；一站約 1.5 MB，超過 15 MB 時建議改用壓縮檔。
  - MP4：無頭 Chrome（GPU）開 `?movie&auto` 全自動錄製，ffmpeg 用 NVENC（不可用時 libx264），結束時核對影格數。範本已經接好錄影；這個功能之前建立的專案要自己在 `main.js` 加 `installMovie`（照 `core/template/web/js/main.js` 最後一段）。
  - 匯出前後都做用戶名稱檢查，成品裡有名稱就失敗、不留下檔案。
- **交接包**：`vs3d handoff` 產生 `TEMP/exports/<專案>-handoff-<日期>.zip`，內容是專案 git 全部歷史（bundle）、`docs/` 上傳檔、`.studio/` 的狀態、提問、回答、提案、審查與每輪紀錄（不含代理的完整對話記錄），以及這個專案不得顯示的用戶名稱。對方用 `vs3d import`（或介面「新建專案」頁的「匯入交接包」）匯入後，名稱加進他的工作區名單，代理的工作階段清掉（屬於原本的電腦），可以直接 `resume`。
- 專案自己的名單在 `.studio/client-names.txt`：建立時的 `--private` 與規劃角色列出的名稱都會記在這裡，交接包靠它把名稱保護帶給接手的人。

## 登入帳號與權限（2026-10-05）

- **預設不用登入**：還沒有任何帳號時和以前一樣直接使用（單機模式）。在介面的「帳號」頁建立第一個管理者之後，介面、API、專案檔案（`/files/`）都要登入。
- **角色**：管理者（全部，含帳號管理與設定）、一般（執行流程、改元件、建立與刪除專案）、唯讀（只能看；修改會被伺服器拒絕）。至少要留一個可用的管理者；改角色、停用、重設密碼後那個帳號要重新登入。
- **資料只留本機**：帳號在 `studio/data/users.json`（密碼只存 scrypt 雜湊），操作紀錄在 `studio/data/audit.jsonl`（誰、什麼時候、哪個會改東西的請求、結果），「帳號」頁可以看最近 100 筆。登入狀態是簽章過的 cookie，7 天到期。
- **命令列不受影響**：`vs3d` 的指令不需要登入（能在這台電腦開終端機的人本來就能動檔案）。忘記管理者密碼時從命令列重設：

```powershell
node studio/vs3d.mjs users                                              # 列出帳號
node studio/vs3d.mjs users add amy --level editor --password <密碼>      # --level admin｜editor｜viewer
node studio/vs3d.mjs users passwd boss --password <新密碼>
node studio/vs3d.mjs users remove amy
node studio/vs3d.mjs users token amy --label "筆電的 Claude Code"   # 個人 API 權杖（外部代理經 MCP 用；見「外部代理介面（C2）」）
```

- **唯讀帳號**：介面上會改東西的按鈕與輸入框先停用（新建專案、執行流程、回答問題、元件的新增與編輯），伺服器也會拒絕。
- **登入失敗次數限制**（2026-10-06）：同一個帳號或同一個來源 IP 在 15 分鐘內錯 5 次，鎖 15 分鐘（回 429；記在記憶體，重開伺服器就清掉）。
- **依專案分權限**（2026-10-06）：專案頁的「成員」分頁。從介面建立或匯入專案的人自動成為擁有者；有成員的專案只有成員與管理者能執行流程、回答問題、修改、刪除與停止，其他人只能看。擁有者與管理者可以改名單（至少一個擁有者；清空名單就回到「所有一般帳號都能動」）。還沒有成員的專案（之前建立的、本庫的站）所有一般帳號都能動。成員存在元件資料庫的 `project_members` 表。
- **給其他電腦連（中央主機）**（2026-10-06 改成強制條件）：伺服器預設只聽本機（127.0.0.1）。要讓區網的同事連進來，啟動時加 `--host 0.0.0.0`，而且：
  - **必須先有帳號**：沒有任何帳號時拒絕啟動（用 `vs3d users add <帳號> --level admin --password <密碼>` 建第一個管理者）。
  - **必須用 HTTPS**：`--pfx <憑證.pfx>`（密碼放環境變數 `VS3D_PFX_PASS`）或 `--cert <憑證.pem> --key <私鑰.pem>`；登入的 cookie 會加上 `Secure`。只在測試時用 `--insecure-http` 跳過。
  - 公司沒有內部憑證時可以自己做一張（PowerShell，以主機名稱 `studio-host` 為例；同事的瀏覽器第一次連要信任它）：
    ```powershell
    $c = New-SelfSignedCertificate -DnsName studio-host, localhost -CertStoreLocation Cert:\CurrentUser\My -NotAfter (Get-Date).AddYears(3)
    Export-PfxCertificate -Cert $c -FilePath studio\data\studio.pfx -Password (Read-Host -AsSecureString '憑證密碼')
    $env:VS3D_PFX_PASS = '<憑證密碼>'; node studio/vs3d.mjs ui --host 0.0.0.0 --pfx studio\data\studio.pfx
    ```
  - **3D 預覽與模型目錄**：core 的 `serve.mjs` 只聽本機，對外由主伺服器另開的 port 轉送（有帳號時要登入；HTTPS 時一起加密，主畫面的 iframe 才不會被當成混合內容擋掉）。
  - 這個介面能在這台電腦上啟動代理與執行指令，只適合在信任的區網內使用，不要對外網開放。
- 會改東西的請求如果帶了別的網站的 `Origin` 會被拒絕。
- **防 DNS rebinding**（2026-12-19）：網址的主機名稱（`Host` 標頭）只接受 `127.0.0.1`、`localhost`、`::1`；用 `--host 0.0.0.0` 開放給區網時再加上這台電腦的名稱與網卡位址。同事用區網 DNS 的別名（例如 `studio-host.corp`）連線時，啟動加 `--allow-host studio-host.corp`（逗號分隔，或環境變數 `VS3D_ALLOWED_HOSTS`），否則回 421。預覽的 port 也一樣。

## 代理的認證：訂閱帳號與 API 金鑰（2026-10-06）

拍板：**開發機**上每種 CLI 可以在「訂閱帳號登入」與「API 金鑰」之間切換；**打包部署**（給同事用的中央主機）拿掉訂閱帳號功能，只用 API 金鑰，避免違反訂閱方案的條款。

- **版本別**（`lib/edition.mjs`）：環境變數 `VS3D_EDITION`，或打包時寫進 `studio/edition.json` 的 `{ "edition": "deploy" }`；都沒有就是開發機。訂閱帳號的程式只放在 `lib/subscription.mjs`，打包部署時**整個刪掉**這個檔；`node studio/vs3d.mjs edition` 會檢查部署版裡確實沒有它（有就結束代碼 1），安裝檔的建置要跑這一步。
- **切換**：介面「設定」的「代理 CLI」卡片（管理者），存在系統設定 `agents.auth.claude`／`agents.auth.codex`。部署版沒有這個選項，資料庫裡存了訂閱設定也一律讀成 API 金鑰。
- **金鑰**：「API 金鑰」卡片（管理者）設定 Anthropic 與 OpenAI 的金鑰，存在 `studio/data/secrets.json`（Windows 用 DPAPI 加密，只有這個 Windows 使用者解得開；介面只顯示末四碼；不進版控與交接包）。
- **API 金鑰模式怎麼交給 CLI**（`lib/agent-auth.mjs`）：每輪開始才解開金鑰——
  - Codex：環境變數 `CODEX_API_KEY`（`codex exec` 支援）。
  - Claude Code：`--settings` 掛 `apiKeyHelper`（`lib/key-helper.mjs` 印出環境變數 `VS3D_AGENT_KEY`）。實測 Claude Code 2.1.266 的 `-p` 模式在新的設定目錄**不採用** `ANTHROPIC_API_KEY`（要互動確認過），所以不用它，而且會從子程序環境拿掉。
  - 兩者都把 CLI 的設定目錄換成 `studio/data/agent-home/<cli>`（`CLAUDE_CONFIG_DIR`、`CODEX_HOME`），那裡沒有訂閱的登入憑證：金鑰錯了只會失敗（Claude 的 401 重試會顯示成警告），不會悄悄改用訂閱帳號。
  - 沒有設定金鑰時這一輪直接停下並說明。
- 工作階段存在各認證方式自己的設定目錄，所以換了認證方式後不續接舊的工作階段（會重新開始）；每輪紀錄記下 `auth`（`subscription`／`apiKey`）。
- 認證方式是依 CLI 選（同一種 CLI 的所有角色用同一種方式）。
- `vs3d doctor` 與介面列出每種 CLI 目前的認證方式與能不能用。

## 內部產品化（2026-12-19）

規劃書在 `studio/PLAN-productization.md`（工作包 A1～D8），拍板在 `core/DECISIONS.md`，剩下的在根目錄 `PENDING.md`。程式與測試的註解用工作包編號；測試在 `test/productization.test.mjs`（多專案並行在 `test/parallel.test.mjs`）。

### 費用與用量上限（A4）

- 系統設定（介面「設定」的「代理費用與並行」，管理者）：每案上限 `budget.projectUsd`、每人每月上限 `budget.userMonthUsd`（US$，0＝不限），以及沒有回報費用的 CLI 的 token 費率 `budget.rates`（`{ "codex": { "input", "cached", "output" } }`，US$／每百萬 token）。
- 每輪費用：Claude 用 CLI 回報的 `total_cost_usd`；Codex 只回報 token 數，用費率估，沒填費率的輪記為「未計價」（儀表板會提示）。
- 流程在每一步開始前檢查（`lib/budget.mjs` 的 `overBudget`，`loop.mjs` 的 `budgetGate`）：超過就出「費用上限」卡片——「提高上限並繼續」再給一份原本的上限（補充說明寫數字就用那個金額，記在專案 `state.json` 的 `budget`），「先停下」流程結束在 stopped，調整上限後 `resume`。
- 每人每月依代理佇列記下的啟動帳號（每輪紀錄的 `by`）與月份，加總工作區所有專案的每輪紀錄；命令列與沒登入時不算每人上限。元件補全（`enrich`）的費用記在資料庫，不算進上限。
- 儀表板「各角色的耗時」卡片多了累計費用與本月費用，「最近的執行」下面列出各專案的累計費用與每人本月費用。

### 資料備份與還原（A3）

- 內容（`lib/backup.mjs`）：`studio/data/` 的資料庫（`VACUUM INTO` 的一致副本，伺服器開著也能備份，寫完跑 `integrity_check`）、附件 `files/`（和上一份備份相同的檔用硬連結）、`users.json`、`audit.jsonl`、`secrets.json`、`lessons.json`、`enrich/`；選用的工作區專案（git 庫、`docs/` 上傳檔、`.studio/`，不含 `TEMP/`）。不備份 `thumbs/`（可以重拍）、`agent-home/`、資料庫升級前的 `*.bak-*`。每份是 `<備份資料夾>/studio-backup-<YYYYMMDD-HHMMSS>/`，`manifest.json` 記時間、資料庫雜湊、元件與附件數量。
- 定期備份：系統設定（介面「設定」的「資料備份」卡片，管理者）的備份資料夾 `backup.dir`（空白＝不自動備份）、間隔 `backup.hours`（預設 24）、保留份數 `backup.keep`（預設 14）、`backup.workspace`（一併備份工作區的專案）。伺服器啟動 1 分鐘後與之後每小時看一次，距上次備份超過間隔就備份；卡片也能「立即備份」（`POST /api/backups`）。
- 命令列：`vs3d backup [list] [--out 資料夾] [--keep N] [--with-workspace｜--no-workspace] [--db 資料庫]`。
- 還原：`vs3d restore <備份資料夾> --to <資料夾> [--force]`——只寫到空的資料夾，核對資料庫雜湊、`integrity_check` 與每個附件檔。之後用 `vs3d parts search --db <資料夾>/studio.db` 確認，沒問題再停掉伺服器、把資料夾換成 `studio/data/`；工作區的專案在備份的 `workspace/`，整個搬回工作區。
- **API 金鑰**：`secrets.json` 是 Windows DPAPI 加密，只有原本那個 Windows 使用者解得開；換機器或換服務帳號還原後要重新設定金鑰。

### 部署版建置（A2，第一部分）

- 資料一律放在程式資料夾外（`lib/util.mjs` 的 `dataDir`、`defaultWorkspace`）：`VS3D_DATA_DIR` → `APP_DATA_DIR\data` → `studio/data`（開發機）；資料庫、附件、帳號、操作紀錄、金鑰、常見錯誤清單、縮圖、代理設定目錄都跟著走（個別的 `VS3D_DB`、`VS3D_USERS`… 仍然優先）。有 `APP_DATA_DIR` 時預設工作區是 `APP_DATA_DIR\workspace`（服務以 LocalSystem 執行，沒有一般使用者的文件資料夾）。所以覆蓋安裝或升級換掉整個程式資料夾，資料不會動。
- `node studio/tools/build-deploy.mjs [--version X.Y.Z] [--out 資料夾] [--skip-ui] [--no-sites] [--with-ffmpeg] [--no-node] [--no-zip]`（預設輸出 `TEMP/deploy/<版本>/`，版本預設是日期）：建前端 → 只取 git 追蹤的檔暫存 `app/`（`studio`、`core`、`tools/circuit-drawings`、`requirements.txt`，預設帶 `project-site` 當參考站；不含 `studio/data`、`studio/test`、`node_modules`、各站 `docs/`）→ 寫 `studio/edition.json`、刪 `lib/subscription.mjs` → 在暫存的 app 裡跑 `vs3d edition` 並核對部署版的預設值（同時執行 2、只用 API 金鑰、規劃角色不上網、資料在 `APP_DATA_DIR`）→ 寫 `version.json`、`files.json`（每個檔的 SHA-256）→ 壓 `3D-Studio-<版本>.zip`。預設帶這台建置機的 `node.exe`（`app/node/`）。輸出 `##progress`／`##error`／`##done` 行，之後的打包精靈直接接。
- 手動啟動：`app\start-studio.cmd [--host 0.0.0.0 --pfx …]`（`APP_DATA_DIR` 預設 `%ProgramData%\3D-Studio`）；第一次先 `node\node.exe studio\vs3d.mjs users add <帳號> --level admin --password <密碼>`。
- **還沒做**：Inno Setup 安裝包、WinSW 服務註冊（開機自動、當掉重啟）、遠端支援與網頁匯入升級包。這些照 deploy-kit 範本做，範本資料夾（`D:\Working Space\deploy-kit-template\`）到位後再接，見 `PENDING.md`。

### 多專案並行（A5）

- 2026-12-19 拍板：部署版預設同時跑 **2** 個代理，開發機（本庫模式）一次一個。系統設定 `queue.parallel`（1～8，介面「設定」的「代理費用與並行」卡片；部署版預設 2、開發機版本別預設 1），改了馬上生效，名額變多時排隊中的立刻補上。
- 代理佇列（`lib/runner.mjs`）：依排隊順序、名額有空就開始；本庫的站（`@<名稱>`）共用一個 git 工作目錄與分支，不管名額多少都一次一個，但不會卡住排在後面的工作區專案。`POST /api/stop { id }` 停指定的那一筆。
- 執行鎖（`lib/workspace.mjs` 的 `acquireLock`）：工作區每個專案一把（`<工作區>/.studio/locks/<專案>.lock`，放在專案外，建立專案前就拿得到）；工作區那一把（`.studio/run.lock`）還有活著的持有者時一律不開始（給獨占整個工作區的舊版程式）。本庫模式仍是整庫一把（`TEMP/studio/run.lock`）。
- 雜湊比對（`lib/isolation.mjs`）改成「本專案＋共用的 core 與規則檔＋沒人動過的其他專案」：其他專案正在跑（鎖有活著的持有者），或這段時間有人合法地動過它（活動記號 `<專案>/.studio/activity` 換了）就略過、不還原，記在 `skipped`，每輪紀錄印「同時在跑或這段時間有人動過的專案不比對」。專案開始與結束執行、介面寫入（回答問題、改專案組成）、建立、匯入與刪除都會換活動記號，所以代理執行中也能回答別的專案的問題、匯入交接包，不再擋 409。
- 取捨：寫到「正在跑的其他專案」的越界，這一層偵測不到（那是對方的工作範圍）；第一層的沙箱與寫檔關卡照樣擋。`probe` 自我測試照樣偵測並還原 core 與沒在跑的專案。

### 品質回歸基準（A7）

- 固定案例在 `studio/bench/cases/*.json`（`{ id, title, prompt, components, stage2, maxRounds, notes }`；目前 3 個通用需求：輸送帶取放＋外觀檢查、轉盤壓合站、料盤高度量測，不含用戶名稱）。
- `vs3d bench run [案例…] --cli <cli> [--model …] [--role …] [--label 名稱] [--keep-workspace] --yes`：每個案例在全新的工作區（`<app>/bench/<runId>/<案例>/`，開發機是 `TEMP/studio/bench/`）從頭跑一次完整流程，問題一律自動回答（建議項，沒有就第一項）、提案自動確認。資料庫用這次輸出資料夾裡的副本（元件庫有資料時先 `VACUUM INTO` 一份，`--db` 可以換來源），不動 `studio/data/` 與正式工作區。真的代理要加 `--yes`（每個案例約一段完整流程的費用與時間）。
- 每個案例記下（`lib/bench.mjs` 的 `collectMetrics`）：結果與階段、代理輪數與各角色輪數、修正輪、快速／完整檢查的次數與失敗、第一次檢查有沒有過、提問數、首次審查必修與剩餘必修、費用（A4 的算法）、總時間與代理時間、越界次數、用的模型，以及提案節拍、3D 排程節拍與差距 %（B2 的驗收看這一欄）。結果寫在 `<runId>/result.json`。
- `vs3d bench compare <A.json> <B.json> [--out 比較.md]` 對齊同一個案例輸出比較表；`vs3d bench save <result.json>` 複製到 `studio/bench/results/` 當基準（進版控）。
- 真代理的第一次基準排在 2027-01 拿到公司 API 金鑰之後（和 A1 一起）。

### 工程計算工具（B2）

- 計算在 core 的 `core/tools/eng.mjs`（core 1.25.0；輸入格式寫在檔案開頭），`vs3d tool <reach|motion|payload|physics|robots> <輸入.json|-> [--out 結果.json]` 另開 node 行程轉呼叫。JSON 進出、同一份輸入逐字相同，結束碼 0 通過、1 有不通過的列、2 輸入錯誤。
  - `reach` 工作點可達（DENSO 六軸 IK、FANUC、NACHI 解算器、SCARA 與自給 envelope 用包絡）；`motion` 節拍分項（PTP 用 IK 關節角＋型錄速度×使用率、直線、單軸梯形、等待）；`payload` 手腕負載力矩與峰值扭矩（VS-068；NACHI SRA166 沒有動力學參數，只算手腕靜態力矩與慣量）；`physics` 剛體物料流（產能、靜止時間、落點、料箱堆積、夾取滑移）。
  - 光學仍用 `vs3d optics eval`（core/optics），元件選型與單價用 `vs3d parts search`。
- 規劃角色（有評估＋成本的專案）的提示要求：節拍、可達、負載、物料流先算再寫，結果放 `.studio/plan/evidence/`，feasibility.json 加 `evidence: [{ topic, tool, file, summary }]`。
- 平台檢查（`lib/assess.mjs`）：提案確認前核對依據檔在 `.studio/plan/` 底下、是該工具的輸出（錯了會退回）；有估算節拍但沒有 `motion`、有手臂但沒有 `reach` 時只提醒；計算結果不通過時提醒要說明對策。提案確認匯入資料庫時，每個依據的結果摘要（`evidenceDigest`）嵌進可行性分析的 `result`，工作區刪掉後仍看得到。審查角色也核對依據與 feasibility.md 的數字一致。
- C2（MCP 伺服器，讓代理直接呼叫這些工具）排在 B2 之後，見 `PENDING.md`。

### 物理適用性表（B3）

- 2026-12-19 拍板：**新站必填、舊站不補**。規劃角色在第一段提案時寫 `.studio/plan/physics.json`：物料流、掉落、堆積、夾持滑移、懸垂線、液體、手臂扭矩七項，每項 `{ item, use, reason }`（格式與檢查在 `lib/physics-fit.mjs`）。
- 新站（`project.json` 的 `"strict": true`）提案時缺表或缺項，app 退回給規劃角色補寫（最多 3 次，之後停下）；`vs3d assess <站> --repo import` 也檢查。七項都不用時提醒，審查角色核對每項原因與 3D 是否做到。
- 開發角色：標「用」的項目要接上 `core/physics` 的烘焙（`createProject` 回傳 `physics`）或 `verify.dynamics`。
- 第一段完成後，app 讀站的 `review/physics-checks.json`、`dynamics-checks.json` 回填每項的 `result`（比照排程節拍回填）：有評估＋成本的存成可行性分析的新一版（`data.physics`，內文附「物理結果回填」），沒有的寫回 `physics.json`；宣告要用但 3D 沒做到的標出來，`assess check` 的 `physics` 列會警告。
- 介面「可行性」分頁的「技術依據」卡片列出物理適用性表（含回填的模擬數字，宣告要用但還沒有數字的標出來）與工程計算依據（主題、計算、結論、每步秒數或每列判定、通過與否）；節拍那一行在回填後也顯示 3D 排程節拍與瓶頸。
- `core/tools/check.mjs` 跑完在最後列出每站「略過的物理與工程計算」（`physics`、`dynamics`、`solar` 沒宣告而略過的）。

### 電路圖接進第二段（B1）

- 專案組成多了「電路圖」（`electrical`，新增專案與「專案組成」都可以勾；`vs3d new … --components 3d,electrical`）。
- 第二段規劃：`segment2.json` 另外寫 `electrical`（`robot`、`control`、`links` 交握、`safety.guards`、`aux`、`axes`、`io`、`notes`），有元件編號的寫 `ref`。元件要寫 `source`（上游元件的代號）：電源圖照上下游畫，代號與數量照實際需要，不必湊 K1、K2。有資料時另外寫 `power.branches`、`power.dcBranches`、`safety.functions`、`cabinet.rows` 的 `y`、`io` 的 `device` 與 `location`。缺 `electrical`、元件沒有 size、I/O 信號格式不對或重複、`source` 不存在或接成一圈、分路表與安全功能引用不存在的代號或信號時，app 退回給規劃角色（最多 3 次）；控制器往上找不到斷路器、元件沒寫 `source`、支路表的 `loads` 和 `source` 不同、24 V 分路往上找不到電源、盤面一列太寬只提醒。舊資料沒有 `source` 時，照舊提醒缺少的慣例代號（QS1、QF1、QF2、PS1、K1、PLC1、IO1），圖面維持固定版面。格式與檢查在 `lib/circuit.mjs`（`checkElectrical`、`ELECTRICAL_PROMPT`）。
- 第二段完成後：`circuitData` 轉成 `docs/electrical/circuit-data.json`（本庫 5 站共用 `tools/circuit-drawings` 的格式；端子 `XDI:01`、線號 `W-DI00` 沒寫就依序編，背板依元件的 `row` 分列；列高在 `cabinet.rows` 每列都有合理的 `y` 時整組採用，否則整組平均分配並提醒原因），用 `render.py --data` 產生 `docs/circuit-diagrams.pdf`（A3）與 `docs/electrical/E*.svg`，`verify.py --data` 核對頁數、元件、軸、I/O 都出現在圖面與清單、文字重疊；有 `source` 時再查主電源圖、24 V 分路、安全功能與盤外元件有沒有漏畫、文字有沒有壓到線（欄位與圖紙見 `tools/circuit-drawings/README.md`），再寫 `docs/electrical/<專案>-IO表.xlsx`（I/O、軸、電盤元件三個工作表）。結果記在 `state.json` 的 `circuit`；失敗只記錄、不擋流程。
- 有評估＋成本時，segment2 元件的 `ref` 不在成本表的會提醒（電控元件與 BOM 一致）。
- 需要 Python＋`reportlab`、`pypdf`（`requirements.txt`）與中文字型（`CIRCUIT_FONT`）；沒裝時只寫 `circuit-data.json` 與 I/O 表並提示。`vs3d circuit <專案>` 手動重產。
- 部署版打包（A2）要一併帶 `tools/circuit-drawings/`。

### 評估簡報缺口（B7）

- 新增「02 技術評估」一節（`lib/deck.mjs` 的 `techData`＋`tools/assessment_deck.py` 的 `tech_pages`，有內容的頁才出）：可行性分析「技術評估」章節的各子系統條列、選用 AOI 方案的平台檢查摘要、節拍分項（取 `evidence` 裡 `motion` 的每步秒數，附 3D 排程回填的每件節拍與瓶頸；沒有工具依據時用「節拍核算」章節）、物理適用性表（用的項目顯示回填的模擬數字）、工程計算依據（主題、計算、結論、判定）、模擬與實機的界線（固定說明＋依這個專案用到的計算補上）。原本的「可行性與風險」「成本分析」改為 03、04。
- 成本表有沒有單價的行時：封面、結論卡片與總計頁改標「已知項小計」並註明「另有 N 行待詢價，未計入」，估價範圍標「（已知項）」，附錄明細的小計寫「待詢價」。

### 機構概念設計包（B6）

- 跨專案產生器 `tools/mech/`（說明在 `tools/mech/README.md`）：站的資料模組 `tools/mech-data.mjs` 從場景同一份參數產生 fixtures-data → build123d 出每組 STEP、`parts.csv`（加工件尺寸表）、`design-notes.md`（設計說明）與預覽圖，放站的 `docs/mech/`（只留本機），摘要寫 `review/mech.json`。只做非標準件、只到概念設計。樣板 `camera-rig`（相機＋光源可調支架，由 MotorBodyAOI-1st 的腳本提升）與 `parts`（一般板件、鋁擠型、角鐵清單）。
- 專案組成多了「機構設計包」（`mech`）：第一段開發提示要代理寫資料模組（`lib/prompts.mjs` 的 `MECH_PROMPT`），每輪截圖後跑一次（`lib/mech.mjs`，結果記在 `state.mech`）；產出列在專案頁的輸出清單。命令列 `vs3d mech <專案> [--quick]`。沒有 build123d 時略過，不擋流程。
- 驗收：MotorBodyAOI-1st 用新產生器重產，5 個 STEP 每個零件的外框與體積和站內舊腳本一致（`tools/mech/mech.mjs --compare`），場景的零件方塊不變。測試：`node --test studio/test/mech.test.mjs tools/mech/test/mech.test.mjs`。

### 外部代理介面（C2，MCP）

同事在自己的 Claude Code 裡完成「建案 → 回答問題 → 下載評估簡報」，不必開瀏覽器。

- **端點**：`vs3d ui` 的 `/mcp`（MCP Streamable HTTP，只回 JSON、不開伺服器推播；協定 2025-06-18／2025-03-26／2024-11-05）。程式在 `lib/mcp.mjs`。
- **權杖**：介面「帳號」頁（一般帳號是選單的「我的帳號」）的「API 權杖」建立，完整字串只顯示一次，同時給出 `claude mcp add` 指令；有效 1～365 天（預設 90），每個帳號最多 10 個，可以撤銷。命令列：`vs3d users token <帳號> --label <名稱> [--days 90]`、`users tokens <帳號>`、`users revoke <帳號> <id>`。檔案只存雜湊；權限跟著帳號目前的角色，帳號停用或刪除就失效。權杖不能再建立權杖、不能改密碼、不能碰帳號、API 金鑰、備份與回收桶（外流時影響限縮在專案與元件）。還沒有帳號的單機模式不需要權杖（伺服器只聽本機）。
- **連線**（同事的電腦）：

```powershell
claude mcp add --transport http studio https://studio-host:8780/mcp --header "Authorization: Bearer vs3d_…"
```

  中央主機用自簽憑證時，Claude Code（Node）要信任它：把憑證匯出成 PEM，設環境變數 `NODE_EXTRA_CA_CERTS=<憑證.pem>` 再啟動 Claude Code。區網 DNS 別名要加進 `--allow-host`。
- **工具**：`list_projects`、`get_project`（階段、待回答的問題與選項 index、最近輸出、成品、下一步提示）、`create_project`、`answer_question`、`run_project`（resume、stage2、review、render、export、assess、change、check）、`list_outputs`（`docs/assessment/` 的簡報與成本表、電路圖冊與 I/O 表、`TEMP/exports/`）、`download`（成品或即時產生的評估報告 PDF／HTML、成本表 xlsx；`report-md` 直接回文字）、`search_parts`、`engineering_tool`（`core/tools/eng.mjs`）。
- **做法**：工具呼叫在伺服器行程內轉成一般 API（同一個處理函式），權限、專案成員、操作紀錄都和介面一樣；經權杖的修改在操作紀錄多記 `via: token`。下載給的是 `/dl/<代碼>`：10 分鐘內、只能用一次，以建立連結的帳號重新檢查權限（代理用 `curl -o` 存檔）。
- 測試：`node --test studio/test/mcp.test.mjs`（假代理建案到提問、回答、成品與一次性連結、權限）。用公司 API 金鑰的真代理全流程，排在 2027-01 一起實測。

### 方案樣式庫（C3）

從本庫各站依製程整理出 9 個樣式（`patterns/patterns.json`）：小件精密組裝、固定相機 AOI、手臂取像 AOI、精密量測、大件上下料與搬運、輸送線分揀、路徑加工、實驗室與液體製程、能源系統。每個樣式有站位骨架、典型節拍（含本庫的例子與數字）、BOM 骨架、物理適用性、常見風險。

- **挑選**（`lib/patterns.mjs`）：每次執行前，用 `AGENTS.md` 的需求、規格摘要、已拍板事項，加上提案與 `docs/` 抽出的文字，和各樣式的關鍵字比對（只出現在少數樣式的字權重高），挑 1～2 個；結果是決定性的。專案 `studio.json` 的 `"patterns": ["small-assembly"]` 指定，`false` 或 `[]` 關掉。
- **給代理**：挑到的樣式全文寫在 `.studio/patterns.md`（其他樣式列一行），每個樣式的全文另外在 `.studio/patterns/<id>.md`。規劃任務要求提案開頭寫「採用樣式：<id>」（沒有合適的寫「無」並說明原因），和樣式不同的地方說明原因；第一段提案確認前 app 檢查，沒寫就請規劃角色補一次，再沒寫只記下來、不擋。採用的樣式記在 `state.json` 的 `patternCited`。審查角色對照樣式的常見風險與節拍範圍，寫在 summary 提醒（同時違反需求或拍板的才是必修）。
- **命令列**：`vs3d patterns` 列出、`vs3d patterns <id>` 看全文、`vs3d patterns --text "需求"` 試挑選（列出每個樣式的分數與命中的字）。
- **維護**：新站完成後把有代表性的節拍數字補進對應樣式的 `examples`；測試會檢查本庫每一站至少被一個樣式引用、引用的站都存在。
- 效果（A7 案例的審查必修數有沒有下降）要用真代理跑，排在 2027-01。測試：`node --test studio/test/patterns.test.mjs`。

### 2D 規劃圖（2026-12-20）

拍板記在 `core/DECISIONS.md`：讓使用者先用 2D 看懂配置再確認提案；**選附**，有附的話第一段照圖做、審查核對。程式在 `lib/layout2d.mjs`，測試 `node --test studio/test/layout2d.test.mjs`。

- **配置資料** `.studio/plan/layout2d.json`（規劃角色寫，格式與範例在 `LAYOUT_PROMPT`）：`items`（`id`、`name`、`kind`、`shape` rect／circle、`at: [x, z]`、`size` 或 `r`、`rot`、手臂的 `reach`、疊放的 `on`、`partRef`）、`zones`（圍籬、作業區、禁入區、維修空間）、`flows`（物流箭頭）、選填的 `floor` 範圍。座標和 3D 場景同一套（mm，X 往右、Z 往下，`rot` 和 rotation.y 同號）。
- **檢查與畫圖**：第一段提案確認前，app 檢查格式（錯了退回給規劃角色，最多 3 次，之後不畫、不擋），提醒重疊（疊放用 `on` 標出、作業區與人員不算）與超出 `floor`，畫成 `.studio/plan/layout2d.svg`：格線 500 mm、依種類上色、臂展虛線圓、區域、物流箭頭、整體尺寸、比例尺、設備清單。同一份資料輸出逐字相同。結果記在 `state.json` 的 `layout2d`。
- **自由示意圖** `.studio/plan/sketches/*.svg`（最多 6 張、每張 1 MB 內）：剖面、工序順序等配置圖畫不出來的東西。含 `<script>`、事件屬性、外部連結或 `foreignObject` 的略過；介面用 `<img>` 顯示，伺服器送 SVG 時另外加 CSP（直接開檔也不能執行腳本）。
- **代理自己看圖**：`node studio/tools/svg-png.mjs --layout .studio/plan/layout2d.json .studio/plan/sketches [--out <資料夾>] [--width 1600]` 先檢查配置資料（列出錯誤與提醒），再用 Chrome 把配置圖與示意圖轉成 PNG（預設 `.studio/plan/preview/`），讓規劃角色畫完自己看一次；結束碼 0 正常、1 有錯、2 沒有瀏覽器。
- **之後的流程**：開發角色的任務寫明照 `layout2d.json` 的座標做（偏離要說明），審查角色對照俯視截圖核對；還沒有自動比對座標。

### 設計資料與版本（平台升級 W31，2026-12-23）

站有 `web/machine.json`（`core/machine`）時，介面、提示詞與代理都經 `lib/machine.mjs` 修改它，不直接寫檔。

- API：`GET /api/projects/:id/machine`（內容、版本、復原／重做、最近檢查是不是這一版）；`POST …/machine/patches`（`{ base, note, ops, dry }`，`dry` 只算結果不寫）、`undo`／`redo`（`{ base }`）、`save`（`{ note }`）、`checks`（`{ full }`）。
- `base` 是修改所依據的版本。依據舊版時，中間的修改沒碰到同一個欄位就自動移到新版；碰到同一個欄位回 409，不會覆蓋別人的修改。
- 代理正在執行這個專案時回 423，只能看。內容含客戶名稱會擋下（`machine.json` 會隨網站發布）。
- 每次修改記在 `<專案>/.studio/machine/history.jsonl`（不進版控）；檔案在外面被改過之後，之前的修改不能再復原。
- 「編輯」分頁（W32、W30）占滿整個視窗，按左上角「‹ 專案」回到其他分頁。上方是模式：「配置」擺設備、「動作」看每一步怎麼算出來並改速度或製程時間、「方案」並排比較；左邊設備清單與元件庫、中間 3D（站的網頁加 `?edit=1`）、右邊數值與影響、下方時間軸（點動作會跳到那個時間）。視窗 1440 px 以上三欄同時顯示，1024～1439 右欄可以收合，1024 以下只能檢視。外殼的測試是 `node studio/test/machine-shell-e2e.mjs`。
- 在 3D 裡拖曳或在右邊改數值都送成一筆修改紀錄；左邊的「元件庫」可以拖設備進 3D 並自動吸附（W33）。端對端測試 `node studio/test/machine-e2e.mjs`、`machine-line-e2e.mjs`（複製到暫存庫執行，不動到真正的站）。
- 「這次修改的影響」（W35）：存檔後重算節拍、做不到的動作、空間檢核、採購與加工金額、和成本表的差異、電控漏接，和上次儲存的版本並列；干涉與扭矩要按「檢查」，沒跑之前標「待重新驗證」。單價取自成本表，成本表沒有的用元件庫，都沒有就列「沒有單價」，不當成 0 元。
- 「方案比較」（W35）：把目前的設計存成方案（最多 12 個，`.studio/machine/scenarios.json`，只留本機），並排比較；套用前先列出會改哪些地方，套用後可以復原。每次打開都重算，不顯示舊數字。
- 上面兩項的 API：`GET …/machine/impact`；`GET｜POST …/machine/scenarios`（`{ name, note }`）、`POST …/scenarios/:方案/apply`（`{ base, dry }`）、`DELETE …/scenarios/:方案`。程式在 `lib/scenario.mjs`，測試 `scenario.test.mjs`、`machine-impact-e2e.mjs`。
- 「用一句話改設計」（W36）：`edit` 角色把要求轉成修改紀錄，**只提案**；畫面列出會改哪些地方、節拍與金額的前後、做不到的動作，按「套用」才寫入（之後可以復原）。要求不清楚時會反問，做不到時說明原因。
  - 代理只拿得到設計資料的複本。Claude 不能用 shell 與上網；Codex 仍有 shell，靠沙箱限制成只能寫工作資料夾、沒有網路。跑完會比對真正的 `machine.json`，代理寫了就寫回原內容（被蓋掉的留在 `.studio/machine/overwritten.json`），別人在外面改的則保留，兩種情況這次的提案都作廢。
  - 參數名稱、範圍、引用不對時退回給代理改一次；節拍、金額由平台算，不採用代理寫的數字。
  - 還有提案沒處理時，不能再提下一個，也不能開始會改檔的代理流程。
  - 命令列：`vs3d design-edit <站> --text "NG 皮帶加長 200 mm"`，再用 `--apply` 或 `--discard`。API：`GET｜POST …/machine/proposal`、`POST …/proposal/apply｜discard`。程式在 `lib/prompt-edit.mjs`（流程與檢查）、`lib/prompt-agent.mjs`（呼叫代理）。
  - 測試：`prompt-edit.test.mjs`（20 句，用假代理，確認沒有未經確認的修改）、`machine-prompt-e2e.mjs`。真代理的理解準確度用 `node studio/test/prompt-edit-bench.mjs --yes` 考（`--pick <編號>` 只考幾句），會用掉代理額度；2026-12-23 的結果在 `PENDING.md` 的 W36。
  - 自動測試設了 `VS3D_NO_REAL_AGENT=1` 時，程式一律拒絕啟動真的代理。
- 不自動 commit。「儲存版本」只提交 `machine.json` 這一個檔；本庫模式會先開 `<站>/vs3d-edit-<時間>` 本機分支。

### 設計資料產生電路圖、I/O 表與成本表（W42）

站的 `machine.json` 有電控裝置（`devices`）時，`lib/design.mjs` 用它取代 `segment2.json`；格式見 `core/machine/README.md`「電控與成本表」。

- `vs3d circuit <名稱> [--repo]`：產生 A3 圖冊與 I/O 表。圖冊只畫設計資料裡的裝置與接線（`tools/circuit-drawings/design_sheets.py`），I/O 表另有接線、軸與裝置三個工作表。
- `vs3d design-bom <名稱> [--repo] [--apply]`：列出設計資料和平台成本表的差異。`--apply` 才寫入：先存一份快照，再補上缺的行、改數量。單價、供應商、說明不動；不刪行。成本表多出來的行、同一個元件分成好幾行時，列出來由人決定。
- `vs3d solution`：另外檢查漏接、設計資料和成本表的差異、電路圖是不是最新的。這時不再用名稱猜類別（`kind:`、`elec-bom:`、`arm-rc` 等規則），因為已經逐項對過編號。
- 測試：`node --test studio/test/design.test.mjs`。

### 方案資料一致性（C1 第一步）

把同一個方案散在各處的資料收成一份 `.studio/solution.json`（`lib/solution.mjs`，格式 `format: 1`），再交叉檢查，只列清單、不改任何來源。有設計資料的站，成本表與電控已經改由設計資料產生（上一節）；以機構模組為單位的設備要等 D3 模組主檔。

- **收集**：成本表（平台的 BOM）、場景（另開行程建預設情境，用 core 的 `sceneInventory`：標 `coreModel` 的共用模型）、電路圖資料（`docs/electrical/circuit-data.json` 或 `.studio/plan/`）、3D 排程的每件節拍（core 的 `cycle`）、`AGENTS.md` 規格摘要寫的節拍、可行性分析的估算、物理適用性表。
- **檢查**（代號固定，`✗` 是不一致、`?` 是請人核對）：
  - `qty:<行>`：成本表行數量 ↔ 場景數量（場景帶 `partRef` 的逐行比；只靠模型 id 對上的，同模型的幾行合計比；單位是組、套、式的只請核對）。
  - `kind:arm|camera|light`：類別總數（場景一個都沒認出時只請核對：較早的共用模型如手臂、`camera` 不標 `coreModel`）。
  - `elec-bom:<類>`／`bom-elec:<類>`：電路圖元件（PLC、安全控制、工控機、光源控制器、HMI、伺服；電路圖的 `axes` 也算伺服）↔ 成本表的行。
  - `arm-rc`：手臂數 ↔ 手臂控制器；`axes-drives`：電路圖軸數 ↔ 成本表伺服類數量（請核對）。
  - `safety-io:<模型>`、`safety-ctrl`：場景的門開關、光柵、安全雷射掃描器 ↔ 電路圖的防護裝置（`guards`）、I/O 與元件（急停固定畫在安全頁，不檢查）。
  - `cycle-spec`、`cycle-feas`：規格摘要、可行性估算 ↔ 3D 排程，差超過 10%。
- **命令列**：`vs3d solution <名稱> [--repo] [--json] [--no-scene] [--out 報告.md]`；有不一致時結束碼 1。確認過不是問題的代號寫進專案 `studio.json` 的 `"solutionIgnore": ["qty:2-04"]`。
- 分類靠名稱與型號的規則，會有誤判；新的誤判補進 `lib/solution.mjs` 的規則和測試。測試：`node --test studio/test/solution.test.mjs`。

## 評估平台 Q1～Q10 對照（2026-10-06）

評估平台的計畫書把工作分成 Q1～Q10，程式與測試的註解用這些編號。各項在本檔的位置：

| 編號 | 內容 | 說明在 |
|---|---|---|
| Q1 | 中央主機部署：代理佇列、附件、回收桶、帳號與專案權限、HTTPS、代理認證 | 「網頁介面」「登入帳號與權限」「代理的認證」「元件資料庫」的附件 |
| Q2 | 元件分類樹與欄位範本、模組與關聯件 | 「元件資料庫」 |
| Q3 | 元件版本、BOM 與成本表、匯率、xlsx 匯出 | 「元件資料庫」 |
| Q4 | 光學 L1 計算與光學工作台、AOI 方案 | 「光學工作台與 AOI 方案」 |
| Q5 | 元件補全（AI 查規格） | 「元件補全」 |
| Q6 | 專案組成、可行性分析、BOM 入庫、評估報告 | 「評估流程」 |
| Q7 | L2 打光與模擬影像、光學代理 | 「光學工作台與 AOI 方案」 |
| Q8 | 剛體動力學（Rapier，預先烘焙） | core 的 `core/physics/README.md`（studio 沒有對應功能） |
| Q9 | 場景、成本表與節拍的一致性 | 「場景、成本表與節拍的一致性」 |
| Q10 | 整體驗收 | 進行中，見根目錄 `PENDING.md` 第 3 節 |

## 光學工作台與 AOI 方案（2026-10-06，評估平台 Q4）

評估 AOI 架構（相機、鏡頭、光源的選用與配置）。公式在 `core/optics/`（L1 計算：視野、倍率、每像素、最小缺陷、景深、運動模糊、行頻、像圈、接口、頻寬、打光；說明與方案格式在 `core/optics/README.md`），工作台、命令列與相機模型共用同一份。

- **介面「光學」**（`#optics`）：選專案；相機、鏡頭、光源從元件庫對應的分類（相機與讀碼、鏡頭與光學、光源，含子分類）挑選，參數取元件的規格欄位（灰字），自己填的值優先；設定工件尺寸、高低差、最小缺陷、輸送速度、曝光、節拍。結果表即時重算並標出符合、注意、不符合；右邊是 3D 配置（core 的 `optics/view.html`：相機、視錐、景深、光源與照射錐、工件，可切換斜看、側面、正上方）；下面是元件參考成本（最新參考單價 × 數量）。
- **AOI 方案**：存在資料庫的 `aoi_setups`（屬於專案，存方案內容與計算結果）。可以另存、開啟、勾選多個並排比較；**選用**一個方案時其他方案改回草稿，方案引用的相機、鏡頭、光源加進專案的成本表（子系統「AOI 視覺」、編號 V-xx，已經在 BOM 的元件不重複加）。存方案要是專案成員；唯讀帳號也可以試算。
- **命令列**：`node studio/vs3d.mjs optics eval <方案.json> [--json]`（有不符合的項目時結束代碼 1；方案引用的元件會用元件庫補參數）。
- 驗證：`studio/test/optics.test.mjs` 對照杯體量測站線掃描（4K × 7 µm、1.5× 遠心 → 視野 19.1 mm，和站的設計文件一致）、快門站上視相機（5MP、0.35× 遠心 → 24.13 × 20.19 mm）與教科書公式；介面測試 `node studio/test/optics-e2e.mjs`。
- **L2 打光與模擬影像（Q7，core 1.12.0）**：工件材質、背景材質、要檢出的缺陷（刮傷、凹痕、髒污、缺件）填了之後，結果表多出明暗場、照度均勻度、遮擋、每種缺陷的對比；3D 配置貼明暗場分布，按「模擬影像」看近似的灰階影像與缺陷特寫（說明在 `core/optics/README.md`「L2」）。評估報告的 AOI 方案附上模擬影像。
- **放進 3D 設計**（開發書 W23）：專案有設計資料（`web/machine.json`）時，選用方案後選檢測面（設備的介面埠、座標，或換掉既有的一組）→「預覽」列出設計資料與成本表會改什麼 →「放進設計」。
  - 寫入前先試算，介面埠不存在或模型建不起來就不寫；走一般的修改紀錄，可以在「編輯」分頁復原。復原只還原設計資料，成本表用自動存的快照還原。
  - 換選別的方案時，成本表會拿掉之前選用時自動加、現在沒用到的行；人自己加的行不動。
  - 方案、設計資料、成本表的元件編號不同時，這裡和「方案資料一致性」都會列出來。
  - 程式在 `studio/lib/optics-place.mjs`、`core/machine/optics.js`；`GET`／`POST /api/projects/:id/aoi/:id/place`。測試 `studio/test/optics-place.test.mjs`、`node studio/test/machine-optics-e2e.mjs`。
- **光線追蹤影像**（開發書 W20）：工作台最下面的「模擬影像」，把目前的方案與勾選比較的方案並排（只算平台檢查沒有「不符合」的），列出缺陷對比、背景均勻度、過曝比例。`POST /api/optics/render` 排入、一次一件、60 秒逾時、可以取消；程式在 `tools/optics-rt/`（選用，安裝與限制見該處 README），沒裝時顯示近似影像。影像快取在資料資料夾的 `optics-rt/`。
- **用一句話提需求**（Q7；開發書 W22 改版）：工作台最上面，或 `vs3d optics <專案> --text "需求"`。`optics` 角色（Claude 預設 opus）和平台分工：
  1. **需求卡**：代理只從你的話摘出缺陷種類、最小缺陷、材質、檢測範圍、工作距離、高低差、節拍、速度、背景，每一項附原文；平台核對引句是不是原文、數字是不是引句裡的（單位換算、中文數字、「1 條」＝0.01 mm 都認得），對不上就退回。代理自己寫的假設一律不採用。
  2. **追問**：前五項缺了會選到不同的相機、鏡頭或光源，由平台出題，一次最多 3 題，直接在工作台回答；選「還不確定」用預設值並標「假設」。其他缺項不問，套預設並標「假設」。
  3. **2～3 個方案**：代理讀 `.studio/optics/parts.json` 挑元件，寫 `setups.json`。場景的需求欄位由平台照需求卡填，元件庫已有的規格以元件庫為準；說明裡寫了解析度、對比這類結果數字會退回。平台逐一用 L1＋L2 檢查，不通過就退回（最多 3 次），通過的存成 AOI 方案，自動勾選比較並產生模擬影像。
  4. **一句話修改**：開啟一個方案，選「修改」再寫「反光少一點」（命令列加 `--setup <方案 id>`）。代理寫成修改紀錄（只能改元件、光圈、光源類型與位置、偏光片、工作距離、曝光），平台套用、重算、另存成新方案，說明列出改了什麼與前後差異；原方案不動。改需求本身要重新提需求。
  - 有勾 AOI 的專案，平台檢查多一項 `aoi`（要有方案、選用一個、選用的通過檢查）。程式在 `studio/lib/optics-card.mjs`、`aoi.mjs`；測試 `studio/test/optics-card.test.mjs`（10 句需求）。

## 元件補全：AI 查規格（2026-10-06，評估平台 Q5）

讓代理上網查元件的原廠規格，補齊規格欄位、廠牌、型號、產品網址，順便找公開標價與規格書。**`enrich` 是唯一可以上網的角色**（其他角色照舊禁止 WebSearch／WebFetch），結果一律由使用者逐欄審核後才寫進元件。

- **怎麼用**：元件編輯視窗的「AI 補全規格」卡片按「開始補全」（可以只查必填但沒填的欄位）；或在清單上方按「AI 批次補全」，從目前的清單勾選（一次最多 10 個）。工作排進代理佇列（`vs3d enrich <元件> --job <id>`，和專案共用同一個佇列與同時執行的名額），完成後在卡片或「AI 補全」分頁審核。
- **代理**：角色 `enrich`（Claude 預設 sonnet；指派方式和其他角色相同）。Claude 只給讀寫檔與 WebSearch／WebFetch（沒有 shell），寫檔關卡只放行工作資料夾；Codex 加 `--search`、沙箱只能寫工作資料夾。工作資料夾在資料庫旁邊的 `enrich/<工作>/`（`part.json` 元件資料與欄位範本、`task.md` 提示、`result.json` 代理的結果、`agent.jsonl` 事件），只留本機。
- **驗證**（`lib/enrich.mjs` 的 `validateResult`）：每個值都要有來源網址；數字欄位去掉單位後要是數字、是否欄位只能是「是／否」；名稱不讓代理改；和目前相同的標「相同」；這次沒指定的欄位標「另外查到」。不合格的項目留在審核表上並寫出原因，不能勾選。
- **下載防護**（`lib/safe-fetch.mjs`）：採用檔案時主機抓代理給的網址，只接受 http／https、不帶帳號密碼；連線前解析 DNS，落在本機、私有網段、link-local（含雲端 metadata）、CGNAT 等位址一律拒絕，轉址最多 5 次且每一跳重新檢查。測試或確定要抓內網檔案時設環境變數 `VS3D_ENRICH_ALLOW_PRIVATE=1`。
- **採用**：預設勾合格、有變動、信心不是「低」的欄位；價格與檔案要自己勾。欄位與價格在同一個交易寫入，**元件只升一版**；價格記成 **C 級**的價格紀錄（來源「網路查詢 <網址>」）；檔案由主機下載成附件（類型與大小照附件上限，失敗的只列出來，不影響其他）。每個採用的值記在 `part_sources`（欄位、值、來源網址、原文摘錄、採用後的版本、誰採用），卡片下方的「採用過的來源」看得到。
- **命令列**：`vs3d enrich <元件> [--fields 像素尺寸,幀率] [--cli …] [--model …]` 建立並執行；`vs3d enrich [list|show <工作>|accept <工作> (--all|--keys brand,attrs.像素尺寸) [--price] [--download 0,1]|dismiss <工作>]`。
- **狀態**：排隊中 → 查詢中 → 待審核 → 已採用／已放棄；代理失敗、被停止或沒寫出 `result.json` 時是「失敗」，可以再查一次。唯讀帳號只能看。
- 驗證：`studio/test/enrich.test.mjs`（假代理跑完整流程、採用與下載、命令列、兩種 CLI 的上網參數）；介面測試 `node studio/test/enrich-e2e.mjs`。

## 評估流程：可行性分析、BOM、評估報告（2026-10-06，評估平台 Q6）

- **專案組成**：建立專案時勾「評估＋成本」「3D 動畫」「AOI」（至少一項，介面預設前兩項；命令列 `--components assess,3d,aoi`，沒指定是只有 3D）。存在 `studio.json` 的 `components`。之後可以再加（專案頁「進度」分頁的專案組成，或 `vs3d components <名稱> --set assess,3d`）；只做評估的專案加上 3D 後按續跑就開始第一段。專案頁只顯示有勾的分頁與動作。
- **規劃**：有「評估＋成本」時，規劃角色除了提案，另外寫 `.studio/plan/feasibility.md`（8 個章節：結論、需求與量化指標、技術評估、節拍核算、風險與對策、POC、要拍板與現場確認的事、假設值）、`feasibility.json`（`verdict` 可行／有條件可行／不可行、`summary`、`conditions`、`cycle`、`risks`、`poc`…）與 `bom.json`（取代 parts.json）。提案確認前 app 先檢查格式（`lib/assess.mjs`），不對就退回規劃角色（最多 3 次）。
- **BOM 規則**：市購品用 `ref` 引用元件，沒有的列成新元件（name、category、spec 或廠牌型號＋estimate）；`custom: true` 只能用在加工件、治具、機架、外罩這類（名稱或子系統要對得上白名單，防止把市購品標成客製繞過元件庫）；`labor` 是工程人日（eng／tech，單價用成本費率）。代理不自己加總成本。
- **入庫**：提案確認後，提案與可行性分析各存一版到 `assessments`；BOM 匯入成本表（沿用的元件鎖定當下的版本，新元件建成「待確認」並把估價記成第一筆 C 級價格，來源「代理估價」；重新匯入前自動留快照）。只做評估的專案到這裡就完成，不進 3D。評估資料只放資料庫，`.studio/plan/` 的檔案只是給代理改的工作檔。
- **修改**：「可行性」分頁可以直接改（結論、條件、風險、POC、全文；每次存一版，不得顯示的名稱自動換掉），也可以「請代理修改」（`vs3d assess <名稱> --text "…"`）：app 先把資料庫的最新版寫回 `.studio/plan/`，規劃角色照要求改，檢查格式後存成新的一版。
- **平台檢查**（`vs3d assess <名稱> check`、「可行性」分頁）：`feasibility`（章節、結構、有條件可行要列條件、有 3D 時估算節拍和排程總長相差 5% 以上警告）、`bom`（沒引用元件的行要像加工件類，待確認的元件警告）、`cost`（估價行、過期、缺單價、缺匯率、有新版，只警告）。
- **審查**：有「評估＋成本」的 3D 專案，審查前把可行性分析與成本表摘要（`.studio/plan/bom-summary.md`）寫給審查角色，必修另外看可行性與 3D 的節拍、配置是否一致、BOM 有沒有漏列場景的設備。
- **評估報告**：「可行性」分頁匯出 HTML（單一檔，截圖內嵌）、PDF（無頭 Chrome 印出）、Markdown；內容是封面結論與總計、配置提案、可行性分析、成本摘要與明細、AOI 方案（選用的，沒有就全部）、3D 截圖。下載時才產生、不留在主機，不得顯示的名稱換掉，記一筆操作紀錄。成本表 xlsx 在「成本表」分頁。
- **評估簡報**（2026-11-14，`lib/deck.mjs`＋`tools/assessment_deck.py`）：新站（`project.json` 的 `strict`）在開發機上完成第一段後，自動把公司樣板的評估簡報 pptx 與成本表 xlsx 寫到站的 `docs/assessment/`（不進版控）；部署版維持上面的「下載時才產生」。
  - 簡報內容：封面、結論與關鍵數字（結論、總計、節拍、風險數）、量化指標、製程與站位、設備選型、3D 截圖（iso 優先，最多 4 張）、取像對照（提案裡標題含「對照」的章節的第一個表格，加上 `map-` 開頭視角的截圖當配圖，2026-12-01）、風險與對策、待拍板與 POC、成本圖表與摘要、選用的 AOI 方案；附錄放成本明細與假設值。數字都標資料來源。
  - **步驟流程與動畫特寫**（2026-12-23，`tools/step_pages.py`）：站有 `deck-steps.json` 時，「站位配置」之後多兩種頁，原本那一頁的「製程流程」條列由步驟流程取代。
    - 步驟流程總覽：每列 4 張特寫縮圖，標編號、名稱與時間，同一組用同一條色條；超過 12 步分兩頁，只有一步時不出這頁。9～12 步排三列，縮圖會上下裁切，保留標註所在的高度。設定檔的 `branches` 列出的組別（異常、更換）不畫箭頭、時間用淺色；`note` 放在頁尾。
    - 步驟特寫：每頁 2 步、盡量同一組，大圖加上原生的文字標註與引線（在 PowerPoint 拖動文字框，引線會跟著），下面是 2～3 條重點。落單的一步圖放大、重點放右欄。
    - 設定檔 `deck-steps.json` 的欄位見 `core/README.md`「步驟特寫」（只維護那一份）。新站由開發角色在 3D 做完後寫；沒有時簡報照樣產生，警告會提醒。
    - 產生簡報前自動檢查 `docs/steps/steps.json`（只留本機）：還沒拍、缺圖，或站的 `web/js/`、`web/machine.json`、設定檔改過，就先執行 `core/tools/steps.mjs` 重拍。拍不成只加警告：有上次的截圖就沿用，沒有就略過這兩種頁。工作區的 core 沒有這個工具時一樣只加警告。
    - 時間由 3D 排程算，不手寫。缺圖的步驟不放進簡報，其他步驟重新編號；警告會列出少了哪幾步。
  - 提案的「站位配置」「設備選型」有表格時照表格排（設備選型最多 8 列、每個子系統先各取一列，其餘放備忘稿）；提到內部檔名的括號與句子不放進簡報。
  - 命令列：`vs3d assess <站> --repo import`（VS Code 等其他工具做的站：檢查 `.studio/plan/` 的提案、可行性分析、`bom.json` 後匯入資料庫）、`vs3d assess <站> --repo deck [--shots 截圖資料夾]`（截圖預設找 3D工作室最近一次截圖或 `TEMP/<站>-shots/`）。
  - **逐頁目視檢查**（G 項）：產生後用 PowerPoint 的 COM 把每頁轉成 1280×720 的圖片（`.studio/deck-render/`），交給審查角色逐頁看文字溢出、重疊、空白頁、殘留假資料、數字不一致與用戶名稱，結果寫在 `.studio/reviews/deck-<n>.json` 和簡報旁的 `<簡報>-目視檢查.md`。內容問題（文字太長、數字矛盾）由規劃角色修改評估資料、重新匯入後再產一次（每個專案最多一次）；版面問題只記在報告裡。轉圖開的是複本：使用者自己開著的 PowerPoint 與簡報不會被關掉。沒有 PowerPoint 的電腦略過檢查並說明；`VS3D_DECK_REVIEW=0` 可以關掉。
  - 公司樣板只留本機、不進版控：`VS3D_DECK_KIT` 指定的資料夾，或 `~/.claude/skills`、`~/.claude/plugins/synced`（同步來的外掛）底下的 `zq-work-deck`（資源回收筒 `.trash` 裡的不算；要有 `assets/template.pptx` 與 `scripts/zqdeck.py`）；找不到就只產生 xlsx 並提示。需要 Python 與 `python-pptx`、`pillow`（`requirements.txt`）；`VS3D_PYTHON` 可指定 Python。
- **儀表板**：「評估案」數字卡（可行／有條件可行／不可行）。
- 驗證：`studio/test/assess.test.mjs`（格式檢查、BOM 匯入、只做評估的完整流程與修改評估，用假代理）；介面測試 `node studio/test/assess-e2e.mjs`（佇列、格式退回、可行性分頁、介面修改、三種報告、請代理修改、加上 3D）。

### 場景、成本表與節拍的一致性（評估平台 Q9）

- **元件 ↔ 3D 模型**：每輪代理執行前，app 把元件庫裡有 3D 模型的元件寫到專案的 `web/js/parts-models.js`（編號 → 模型與參數，內容沒變就不寫；本庫的站不寫）。開發角色用 core 的 `fromPart('P-xxxxx')` 建立設備（模型根帶 `partRef`），自己畫的用 `tagPart` 標編號，現場既有、不採購的設備標 `userData.noBom`。
- **bom 檢查**（core 內建，只警告）：跑檢查前 app 把專案的 BOM 寫到 `.studio/bom.json`（環境變數 `VS3D_BOM_JSON`），檢查列出「場景有但沒列進成本」與「成本表有模型但場景沒畫」（不畫的在 BOM 標 noScene）。本庫的站直接讀本機資料庫；CI 沒有資料庫就略過。
- **節拍回填**：有「評估＋成本」的 3D 專案，第一段完成時 app 跑 core 的節拍分析（`anim/cycle.js`：各站佔用、稼動率、瓶頸），把每件節拍與瓶頸回填到可行性分析（存成新的一版，全文附上一段「3D 排程回填」）；之後平台的 feasibility 檢查用它和估算節拍對照。
- 驗證：`studio/test/consistency.test.mjs`（手臂可達、節拍分析、場景 ↔ BOM、fromPart、元件模型清單）、`assess.test.mjs` 的「評估＋3D」流程（節拍回填）。

## 元件資料庫（2026-10-05）

各站做設計、選型與成本表時共用的參考：元件的規格、歷次價格、供應商，以及哪些專案用過。用 Node 內建的 `node:sqlite`（Node.js 22.13 以上，沒有 npm 套件）。

- **資料庫檔只留本機，不進版控**（2026-10-05 拍板）：`studio/data/studio.db`（2026-10-06 以前叫 `parts.db`，第一次開啟時自動改名），環境變數 `VS3D_DB`（舊的 `VS3D_PARTS_DB` 也可以）或 `--db <檔案>` 可以改位置。換電腦或給別人用時，連同旁邊的附件資料夾 `files/` 一起複製。改名時舊檔不能被別的程式開著：先停掉舊版的 `vs3d ui`。
- **結構升級**：資料庫結構的版本記在 `PRAGMA user_version`（目前第 10 版，各版內容見 `lib/partsdb.mjs` 的 `SCHEMA_VERSION`），開啟時自動升級，升級前先備份成 `<檔名>.bak-v<舊版>`（`VACUUM INTO`）。
- **介面**：`vs3d ui` 側欄的「元件庫」（`#parts`）。「元件」分頁左邊是分類樹，右邊是清單（元件編號、渲染圖、附件數）：可以搜尋（空白分隔多個關鍵字，比對名稱、廠牌、型號、規格、自由規格欄位、專案、編號、供應商、報價來源）、依分類／專案／供應商／種類篩選、只看「待確認」、新增、編輯、刪除；點一列開啟編輯面板（規格欄位、3D 模型、附件、模組組成與關聯件、版本紀錄、價格紀錄與專案使用紀錄）。「供應商」分頁管理供應商主檔，「AI 補全」分頁審核補全結果（見「元件補全」）。刪除都要按兩次確認。
- **命令列**（代理與腳本查詢用，`--json` 輸出完整欄位）：

```powershell
node studio/vs3d.mjs parts search 相機 GigE --project RecycleSorter   # 查詢；不給關鍵字就列全部，--category 篩類別
node studio/vs3d.mjs parts show 132                                   # 單一元件的規格、價格紀錄、使用紀錄
node studio/vs3d.mjs parts seed [--dry-run]                           # 從各站 docs/ 的成本表匯入
node studio/vs3d.mjs parts merge <保留 id> <併入 id>                   # 合併重複的元件（價格與使用紀錄都移過去）
node studio/vs3d.mjs parts link [--dry-run]                           # 把型號對得上的元件連到 core 共用模型；core 新增模型後再跑一次
node studio/vs3d.mjs parts bom @RecycleSorter [--json]                # 專案的成本表（平台即時計算；本庫的站前面加 @）
```

| 資料表 | 內容 |
|---|---|
| `parts` | 元件：唯一編號 `code`、狀態 `status`（「待確認」）、core 模型 `model_id`、分類 `category_id`（分類樹）、群組 `grp` 與類別 `category`（舊的文字欄位，由分類樹同步成最上層與最下層的名稱）、種類 `kind`（一般／模組）、模組單價 `price_mode`（自己的報價／子件加總）、3D 模型參數 `model_params`（JSON，Q9 的 fromPart 用）、名稱、廠牌、型號／建議選型、規格、`attrs`（自由規格欄位，JSON）、單位、選型備註、替代方案、標籤、資料連結、備註 |
| `prices` | 價格紀錄，一個元件多筆：報價日、單價、幣別、等級（成本表的 A／B／C）、供應商、來源或報價單號、有效期限、備註 |
| `usages` | 專案使用紀錄：專案、來源檔、成本表編號、子系統、數量、選型理由、備註 |
| `files` | 附件：檔名、用途 `kind`（報價單／圖片／型錄或規格書／CAD／其他）、MIME、大小、SHA-256、上傳者、對應的價格紀錄 `price_id`、備註；檔案本身在資料庫旁邊的 `files/<SHA-256>`（內容相同只存一份） |
| `settings` | 系統設定（鍵值，JSON）：附件上限、允許的檔案類型、成本費率；預設值與驗證在 `lib/settings.mjs` |
| `suppliers` | 供應商：名稱、類型（原廠／代理商／經銷商／加工廠／網購）、聯絡窗口、電話、Email、網站、交期、付款條件、備註 |
| `categories` | 分類樹：上層 `parent_id`、名稱、排序、說明（不限層，介面最多 4 層） |
| `category_fields` | 欄位範本：分類、鍵（同時是元件 `attrs` 的名稱）、顯示名稱、型別（文字／數字／選項／是否）、單位、選項、必填、排序；子分類繼承上層的欄位 |
| `part_links` | 關聯件：元件 → 關聯元件、關係（組成／配件／替代／相容）、數量、備註 |
| `part_versions` | 元件的版本：每一版的完整快照（JSON）、改了哪些欄位、誰、什麼時候；`parts.version` 是目前的版本號 |
| `boms`／`bom_items` | 專案的 BOM（每個專案一份「目前」＋凍結的快照）與每一行（元件＋鎖定的版本、工程人日、客製件） |
| `aoi_setups` | AOI 方案（光學工作台）：專案、名稱、方案內容與計算結果（JSON）、選用與否 |
| `assessments` | 評估資料：專案、種類（提案／可行性分析）、版本、全文、結構化資料（JSON）、結論、來源（代理／使用者）、說明、誰、時間 |
| `enrich_jobs`／`part_sources` | 元件補全的工作（要查的欄位、狀態、驗證過的結果、採用了哪些、代理與費用）；採用的值的來源（欄位、值、網址、原文摘錄、版本、誰採用） |
| `bom_upgrades`／`fx_rates` | 升級紀錄；匯率（每 1 單位外幣折合新台幣、日期） |
| `project_members` | 專案成員（專案、帳號、角色；見「登入帳號與權限」的依專案分權限） |
| `part_latest` | 檢視表：元件＋報價日最新的一筆價格＋供應商（清單的「參考單價」就是它） |

**成本表匯入**（`parts seed`，`lib/parts-seed.mjs`）：讀 `project-site/<專案>/docs/*.xlsx` 裡表頭有「編號、項目或品項、單位」的工作表（各站的 `cost-estimate.xlsx`、回收物分揀的 `integration-cost.xlsx` 與 `vision-items.xlsx`）。

- 只匯採購品項：工程人日、工程類的列、選型只寫「自製」的一式項目不匯入（2026-10-05 拍板）；數量 0 的選配照樣匯入，使用紀錄標「選配」。
- 每一列變成一筆使用紀錄（專案、來源檔、編號）和一筆價格紀錄（報價日用成本表檔案的修改日，來源寫「專案 檔名 編號」）。同名同選型的列併成同一個元件；品項表「對應成本表」欄指到的列、規格寫「同 V-01」的列也併到那個元件。
- 可以重複執行：同一個專案、來源檔、編號已經有使用紀錄的列會跳過，介面上改過的內容不會被蓋掉。成本表改版後想重匯某一列，先在介面刪掉那筆使用紀錄。
- 類別與廠牌是從名稱與選型文字猜的，匯入後在介面上校正；成本表沒有供應商資料，供應商要自己建。文字裡出現 `.private/client-names.txt` 的用戶名稱會換成「（用戶）」。

**唯一編號**：每個元件有一個流水編號 `P-00001`、`P-00002`…（2026-10-05 拍板），建立時自動給、之後不能改、刪掉的也不重用；提案、成本表、代理的清單都用它引用，`parts show P-00132` 與搜尋也認得。既有的 239 個元件升級時依原本的順序編號。合併元件時，被併掉的那個編號就作廢。

**3D 顯示與渲染圖**（2026-10-05 拍板：只連 core 共用模型）：編輯面板可以把元件連到 `core/models` 的一個共用模型（手臂、輸送線、相機等），面板裡直接嵌入模型目錄頁，可以旋轉、調參數、播放動作。它和各專案用的是同一份模型程式，所以模型一改，專案和元件庫看到的都是新的。清單上的縮圖是伺服器用無頭瀏覽器拍的模型目錄頁截圖（`studio/data/thumbs/`），旁邊記模型程式與 core 版本的雜湊，變了就在背景自動重拍。專案裡自己畫的設備（不是 core 模型）目前連不到。

**附件**（2026-10-06，評估平台 Q1）：編輯面板的「附件」可以加入報價單、圖片、型錄、CAD 檔（STEP、IGES、DWG、SLDPRT…），存在資料庫旁邊的 `files/`，可以下載、刪除；刪除元件時附件一起刪（別的元件還用到同一個內容時檔案留著）。

- **上限與類型由系統設定決定**（拍板：依類型分開）：一般附件預設 20 MB、CAD 檔預設 300 MB，允許的檔案類型（圖片、PDF、Office、CAD、壓縮檔、文字檔）也可以勾選。前端選檔時先檢查；伺服器先看 `Content-Length`、再邊讀邊數，超過就回 413 並關掉連線，不會先讀完整個檔。
- **用途與報價單**：每個附件標用途（沒指定時依副檔名猜：圖片、CAD、PDF 當型錄）；報價單可以對應一筆價格紀錄，價格紀錄表的「報價單」欄直接點開。
- **預覽與封面圖**：圖片與 PDF 可以在瀏覽器直接開（`?inline=1`，其他類型一律下載）；圖片可以設成封面，清單上沒有 3D 模型的元件用它當縮圖。
- 目前只保存原始檔，不會把 CAD 轉成 3D 畫面。

**系統設定**（2026-10-06）：介面「設定」頁最下面的「系統設定」，存在資料庫的 `settings` 表，所有人共用，只有管理者能改（`PUT /api/system`；還沒有帳號的單機模式不限）。目前有附件上限、允許的檔案類型、成本費率（工程與技術人日、預備金、稅率、A／B／C 等級幅度，成本表建立時帶入）、回收桶自動清理天數。

**新案子的元件自動匯入**（2026-10-05 拍板：提案確認後自動匯入，新元件標「待確認」）：規劃角色除了提案，另外寫一份元件表（第一段 `.studio/plan/parts.json`、第二段 `parts-segment2.json`），沿用的寫元件編號。你確認提案後 app 自動匯入（`lib/parts-import.mjs`）：有編號的、或名稱與型號完全相同的，視為既有元件，只加一筆專案使用紀錄；資料庫沒有的才新增，狀態是「待確認」。元件庫的「待確認」按鈕可以篩出來，看過沒問題就在編輯面板按「確認這個元件」，重複的用 `parts merge` 併掉。重複執行不會重複匯入。

**分類樹與欄位範本**（2026-10-06，評估平台 Q2；拍板：使用者自訂、不限層、介面最多 4 層）：程式在 `lib/categories.mjs`。

- 元件庫左邊的樹狀選單就是分類樹；點節點列出它與子分類的元件。**管理者**按「管理分類」可以在任一節點底下新增子分類（＋）、開分類設定（⚙：改名、搬到別的上層、說明、欄位範本、刪除），或新增最上層分類。搬家時不能搬到自己底下，整棵子樹不能超過 4 層；底下還有子分類或元件時不能刪。一般帳號只能把元件放進既有的分類。
- **欄位範本**：每個分類可以定義規格欄位（文字、數字＋單位、選項、是否、必填），子分類繼承上層的；元件的編輯面板依分類顯示這些欄位，值存在 `attrs`（鍵就是欄位名稱），範本以外的照舊是「其他規格欄位」。數字欄位要填純數字（只檢查有改動的值，舊資料不會因此存不回去）；選項只是建議，可以填別的值；必填沒填時元件標「缺 N 個欄位」（`missing`，AI 補全可以只查這些）。「相機與讀碼」「鏡頭與光學」「光源」預先放好光學欄位（感光元件尺寸、像素尺寸、焦距、倍率、光圈、像圈、接口、工作距離、光源類型、波長…），光學工作台用它們計算。其他分類（機器人、夾爪與末端工具、量測與感測、運動與驅動、氣動與真空、輸送與供料、控制器與 I/O、安全、電力與配電）在 2026-11-08 也放了選型常比的欄位（負載、工作半徑、行程、缸徑、保護高度…）；既有的資料庫升到第 10 版時，只補給名稱相同、還沒有任何欄位的分類（刪掉或改名的分類不會長回來，升級前照舊自動備份）。
- **升級**：第 4 版以前的群組與類別升級時自動轉成預設的樹（`GROUPS` 的 6 個群組與類別，加上資料裡自訂的）；只有類別、沒有群組的放在「其他」底下。本機 239 個元件的副本試升級，分類路徑全部一致。
- `parts.grp`／`category` 文字欄位保留，由分類樹同步（最上層、最下層的名稱），成本表匯入、代理的元件清單、`vs3d parts search --category` 沿用。用文字指定分類時（成本表匯入、命令列）找不到就建立；**代理提案帶進來的元件不自動建分類**：找得到就放進去，找不到放群組底下或未分類，原文記在備註。

**模組與關聯件**（2026-10-06，評估平台 Q2）：程式在 `lib/part-links.mjs`，元件編輯面板的「模組的組成」與「關聯件」。

- **模組**：元件的種類改成「模組」就能加子件（用編號或名稱搜尋挑選、填數量）；子件也可以是模組（多層），但不能形成循環。模組單價二選一：用自己的價格紀錄（例如供應商整組報價），或**子件加總**（子件參考單價 × 數量，只加新台幣；沒有單價或外幣的子件標出來）。清單上的參考單價會換成加總，模組沒有自己的 3D 模型時縮圖用第一個有模型的子件。還有子件時不能改回一般元件。
- **關聯件**：配件（選購時通常要一起買，有數量）、替代（可以互換的選型）、相容（接口或規格相容）。替代與相容是雙向的，在任一邊加都可以、不會重複。子件與配件的另一端會列出「用在哪些模組」「是哪些元件的配件」。
- 給代理的元件清單（`.studio/parts-catalog.md`）依分類路徑分段，模組列出組成。

**代理怎麼引用元件資料庫**（2026-10-05）：

- vs3d 每次開始執行（新建、續跑、審查、補強、修改指令、第二段）時，把資料庫整理成一份 Markdown 清單寫到專案的 `.studio/parts-catalog.md`（`lib/parts-catalog.mjs`）：依分類路徑分段，每個元件有元件編號、名稱、廠牌、型號、規格、單位、參考單價與等級、用過的專案、選型備註。代理在工作區或沙箱裡讀不到本庫的資料庫檔，所以用這份清單；用戶名稱一樣會換成「（用戶）」。資料庫不存在或是空的就不寫。
- 每一輪的交接摘要都會提到這份清單；規劃（配置提案的「設備選型」）與第二段規劃（電控架構）的任務說明要求先查清單：有合用的就沿用並寫出編號（例如 `P-00132`），沒有的才另外選型並標「新元件」。
- 本庫裡直接用 Claude Code／Codex 開發時（不經過 vs3d），照根目錄 `AGENTS.md`：選型與成本表先用 `node studio/vs3d.mjs parts search <關鍵字>` 查，`parts show <編號>` 看價格紀錄與使用紀錄。
- 代理提案裡的元件會自動進資料庫（見上面「新案子的元件自動匯入」）；單價不會自動帶入，新元件的價格要自己補。

**元件版本**（2026-10-06，評估平台 Q3；程式在 `lib/versions.mjs`）：影響選型或成本的欄位（名稱、廠牌、型號、規格、規格欄位、單位、種類、模組單價算法、3D 模型參數、參考單價、模組組成）一改就升一版，每一版存完整快照、改了哪些欄位、誰改的；備註、標籤、選型備註、替代方案文字、資料連結、狀態、封面圖、3D 模型、分類不升版。編輯面板的「版本紀錄」可以展開每一版的差異、任兩版比較。模組的子件出新版時模組不會自己變，面板提示後按「更新模組」才升。被 BOM（目前的或快照）引用的元件不能刪、不能被併掉。

**BOM 與成本表**（2026-10-06，評估平台 Q3；拍板：元件有版本，專案記錄使用當時的版本；元件更新後專案成本不跟著變，但可以做差異比較、逐行或全部升級）：程式在 `lib/bom.mjs`，介面是專案頁的「成本表」分頁（本庫的站也有，專案代號是 `@<站>`）。

- **一行**是三種之一：引用元件（鎖定加入當時的版本，單價取那一版的參考單價，也可以自填單價）、工程人日（工程師／技術員，單價取費率）、客製件（加工件、治具，自己填單價）。每行有編號、子系統、分部、性質（設備與材料／工程人日／選配）、數量、等級（元件沒填就用元件價格的等級，都沒有當 C）。
- **算法**照各站原本的成本表：小計 ＝ 數量 × 單價（外幣依 BOM 的匯率日期以前最近的匯率換成新台幣）；上下限依等級幅度；設備＋工程人日＋已選選配 ＝ 小計，×（1＋預備費）＝ 預算主數字，再 ×（1＋稅）＝ 含稅；有分部時每個分部也算一份。費率、預備費、稅、等級幅度、匯率日期在建立 BOM 時從系統設定帶入，之後是專案自己的。每行標出估價（C 級）、報價過期、元件待確認、沒有單價、沒有匯率。
- **新版**：元件庫改了，引用它的行仍用鎖定的版本；成本表上方提示「N 行的元件有新版」，專案清單也標出來。「比較差異」列出每行改了哪些欄位、單價與小計的差額，可以勾選升級或全部升級；**升級前自動留一份快照**，並記在升級紀錄。
- **快照**：「儲存快照」凍結當時的明細與金額（例如報價給客戶前），之後不能改，可以和目前的成本表比較（新增、刪除、改變的行與總計差額）、匯出 xlsx。
- **匯率**：「設定」頁的「匯率」卡片（管理者）。
- **xlsx 匯出**（純 Node，`lib/xlsx-write.mjs`＋`lib/cost-xlsx.mjs`）：「摘要」與「明細」兩個工作表，照各站原本的格式；單價、數量、費率、幅度是藍字輸入，小計、上下限、摘要是公式並同時寫入計算結果，客戶拿到可以改數量、費率自己重算；明細另外有元件編號與版本、原幣單價與匯率、提醒。快照也能匯出。
- **既有成本表轉成 BOM**：`node studio/vs3d.mjs parts bom-import [--project 站]`（先跑過 `parts seed`）。市購品依 seed 留下的使用紀錄引用元件（單價和元件目前的參考單價不同時用成本表上的，金額才不會變）、人日依單價對應工程或技術費率、其餘是客製件；費率、預備費、稅、幅度、美元匯率從摘要讀；轉完逐行與摘要和原檔比對（原檔沒有存公式結果時用原本的公式重算），重轉前自動留快照。2026-10-06 用本機資料庫的副本試轉 7 站（快門、杯體量測、回收物分揀、酸鹼、軍規、PCB、SSD），逐行與摘要全部一致。

**其他工具讀資料庫**：同一個檔案可以直接讀，例如成本表產生器（Python 內建 `sqlite3`）：

```python
import sqlite3
db = sqlite3.connect("studio/data/studio.db")
price, grade = db.execute("select unit_price, grade from part_latest where id = ?", (132,)).fetchone()
```

寫入請走介面或 `lib/partsdb.mjs`（有欄位驗證）。資料庫結構的版本記在 `PRAGMA user_version`，改結構時在 `partsdb.mjs` 加升級步驟。

## 實測紀錄（2026-10-04）

開發時用真代理跑過三輪（P1 原型、P2 第一段重做、P4 第二段）。對之後選模型與設計流程仍有用的結論：

- **成本與時間**：第二段（回收物分揀、MGPC，規劃與審查 opus、開發與補強 gpt-6）每站約 70～75 分、Claude 約 US$18～19。第一段重做時 Codex gpt-6 的成品最完整（代理約 22～30 分）；Claude sonnet 兩站都偏弱、而且規劃容易偏離範圍，opus 介於中間（約 57 分、API 等值約 US$22），所以正式預設不用 sonnet 做主流程。
- **檢查擋不住「做錯東西」**：葉片層序做反、第一段多出相機子畫面、相機視窗被 CSS 藏起來、電纜懸空、標牌缺漏，都只有審查角色比對拍板事項與截圖才抓得到；排程指紋、效能預算（手機幀率 22.7 → 12.3 fps 被擋下）、審查三道關都實際擋下過問題。
- **規則遵守**：Claude 曾自己跑 ui／截圖並寫到工作區根目錄，由雜湊比對偵測還原；Codex 的沙箱在第一層就擋下寫入。`names` 檢查在工作區擋下過 README 標題裡的用戶名稱。
- 回收物分揀的第二段成品已匯入本庫 `project-site/RecycleSorter/`。

## 代理 CLI 的實測重點（2026-10-04，Claude Code 2.1.266、codex-cli 0.154.0）

- Claude Code：`claude -p --output-format stream-json --verbose`，提示從 stdin 傳入；`result` 事件有 `session_id`、`num_turns`、`total_cost_usd`、`usage`；另有 `rate_limit_event`。`.claude/settings.json` 只從啟動資料夾讀取，寫檔關卡改用 `--settings <JSON>` 傳入，不必在專案裡放設定檔。Windows 上 Bash 工具的寫入攔不到，靠第 2、3 層。
- Claude Code 的安裝：原生安裝程式（PATH 上是 `claude.exe`）或 `npm install -g @anthropic-ai/claude-code`（PATH 上只有 `claude.cmd`）都可以；Windows 上 `lib/adapters/claude.mjs` 的 `resolveClaude()` 會改用 npm 套件裡的 `bin/claude.exe`（2026-11-07 新開發機用 2.1.319 實測），作法同 Codex 的 `resolveCodex()`。
- Codex：`codex exec --json -`；續接 `codex exec resume <id> -` 沒有 `-s`，改用 `-c sandbox_mode="workspace-write"`。Windows 原生沙箱**會擋下**工作目錄以外的寫入（PowerShell 回「拒絕存取」），但預設允許寫系統暫存目錄。Codex 只從 git 根目錄（專案）往下找 `AGENTS.md`，工作區規則由 app 放進提示。頂層的 `error` 事件多半是重新連線，只有 `turn.failed` 才算失敗。

## 測試

```powershell
node --test "studio/test/*.test.mjs"   # 不耗額度（約 1 分鐘）：事件解析、角色、提問、隔離、本庫模式、參考站、Office 抽取、元件資料庫與分類、BOM 與 xlsx、評估、光學、帳號與權限、代理認證、佇列、回收桶、儀表板彙整，以及用假代理跑完整流程
```

介面的端對端測試（無頭 Chrome，手動執行；先 `npm --prefix studio/ui run build`，都可加 `--shots 資料夾`）：

```powershell
node studio/test/ui-e2e.mjs             # 整個流程（暫存工作區＋假代理，跑真正的檢查、截圖與效能量測，約數分鐘）
node studio/test/parts-e2e.mjs          # 元件資料庫（約 20 秒）
node studio/test/accounts-e2e.mjs       # 登入帳號與權限、元件的 3D 模型與附件（約 30 秒）
node studio/test/cost-e2e.mjs           # 成本表（Q3）
node studio/test/optics-e2e.mjs         # 光學工作台（Q4）
node studio/test/enrich-e2e.mjs         # 元件補全（Q5；假代理走真正的代理佇列）
node studio/test/assess-e2e.mjs         # 評估流程（Q6）
```

`test/fixtures/` 是實際錄下、去掉本機資訊的兩種 CLI 事件；測試用的 Office 檔由 `test/office-fixtures.mjs` 在記憶體裡組出。
