# core 改版紀錄

`core/` 的改版紀錄（版本對照在最後的「版本」表）。前半是 2026-10-03 起把原庫 `TestCode/` 各站統一到單一 `core/` 的遷移計畫（P0～P7）與之後各輪的進度，依日期由舊到新記到 1.10.0（「進度紀錄」）；之後每次改版一節，由新到舊排列。本庫在 2026-10 從原庫獨立出來，2026-10-03 那幾輪的 8 碼提交編號（例如 `d1392707`）在原庫、本庫查不到，「7 站」「91 張」等數字也是當時的狀態。待辦一律記在根目錄 `PENDING.md`，core 的功能需求登記在 `core/REQUESTS.md`。

2026-10-03 拍板（選項對話）：
- 單一 `core/` 直接引用（importmap `@core/`），不再複製同步；
- 7 個專案一次全部遷移；
- 本機跑完整檢查，Pages 部署前跑快速檢查，沒過就不發佈；
- 共用 3D 模組用程序式 JS，統一 `createX(參數) → { root, set(state), meta }`，另做模型目錄頁。

## 網址與檔案配置（本機與 Pages 相同）

| 網址 | 本機來源 | 說明 |
|---|---|---|
| `/` | 由 `core/tools/site.mjs` 產生 | 展示首頁 |
| `/core/…` | `core/` | 共用模組與 three.js（只發佈一份） |
| `/<專案>/…` | `project-site/<專案>/web/…`（1.3.0 起；之前在庫根目錄） | 各專案頁面 |

各專案 `index.html` 的 importmap 一律寫成：
`three` → `../core/vendor/three.module.js`、`three/addons/` → `../core/vendor/addons/`、`@core/` → `../core/`。
Node 端由 `core/tools/loader.mjs`（用 `node --import core/tools/register.mjs` 註冊）解析相同的三種名稱，檢查程式直接載入網頁用的同一份模組。

## 階段

| 階段 | 內容 | 狀態 |
|---|---|---|
| P0 基準 | 遷移前各專案原有檢查紀錄＋各視角截圖，作為逐一比對的依據 | 完成 |
| P1 骨架 | `core/vendor`、`loader.mjs`、統一伺服器 `serve.mjs`、`project.json`、importmap、移除 7 份 vendor／three-loader／serve.py、Pages 建置改用 `build-site.mjs` | 完成 d1392707 |
| P2 共用模組 | 根目錄 `tools/` 共用檔與手動複製檔移入 core；`detail.js`（A／A+／B）、`kinematics.js`（A／B）合併；移除 sync 腳本與無用檔 | 完成 03b6af01 |
| P3 標準介面＋統一檢查 | 各專案 `web/js/project.js` 提供 `createProject()`；`window.sim` 標準化；core 檢查：全場干涉、重合面閃爍、倒序一致、空間檢核；`check.mjs` 依 `project.json` 執行專案自有檢查；情境（variants）與分模組門檻 | 完成（7 專案） |
| P4 修正發現 | 各專案依新檢查修正閃爍與干涉 | 完成：7 專案 scene 全 0（PCB S1／S3 改懸臂、MGPC 加步驟並移 S3，均經使用者決定） |
| P5 渲染與 UI 共用 | `core/ui/stage.js`、`player.js`；錄影改用 `?movie` 掛鉤（`core/movie`） | 完成：7 專案改用 createStage＋exposeSim，截圖逐張差異 0 |
| P6 模型庫 | 手臂、AGV、桶、輸送、龍門、標準件移入 `core/models`；目錄頁 | 完成：12 個模型（FANUC R-2000iC、DENSO VS-068／VM-60B1／COBOTTA PRO 900／HSR065、AGV、200L 桶、輸送線、龍門、4 標準件） |
| P7 新專案範本與文件 | `core/template` ＋ `new-project.mjs`；README | 完成 |

## 比對方式

- 每階段前後跑 `core/tools/shots.mjs`，逐張比對截圖（像素差異），再跑各專案原有檢查，結果需與 P0 相同。
- 刻意的外觀改變（例如修閃爍）在該階段紀錄中註明。

## 進度紀錄

- 2026-10-03 P0：26 支專案檢查＋4 支根目錄檢查全數通過；`TEMP/shots-base`（91 張）重拍兩次差異 0，可作基準；`TEMP/review-base` 為 review JSON 基準（`core/tools/compare-review.py` 比對，忽略時間與雜湊欄位）。
- 2026-10-03 P1（d1392707）：截圖 91 張差異 0、檢查 33/33、review 結果相同。另刪除 MonocularDepthEstimation（性質不同，b575e21d）。
- 2026-10-03 P2：`core/electrical`（線材、電盤、元件、檢視器）、`core/ui`（viewer-workspace、vision-overlay、view-controls）、`core/geom`（primitives＝原 detail A+、parts／hardware＝原化學桶 parts／detail、finish、surfaces、perforated）、`core/robot/kinematics.js`（合併 A／B，B 的參數改由化學桶 robot.js 傳入）。刪除根目錄 tools 的 7 個正本與 3 支 sync 腳本、3 份未使用的 camera-panel.js。截圖差異 0、檢查 33/33＋根目錄 4 支、review 結果相同。
  - 原 detail A 的專案（滴定、軍規、PCB）改用 A+，`tube()` 多了陰影；截圖差異在門檻內。
  - 兩套基本形狀並存：`primitives.js`（block／cylinder／decal…）與 `parts.js`（MAT／box／cyl／plate…）。→ 2026-10-03 第二輪統一為 `shapes.js`＋`materials.js`。
- 2026-10-03 P3（95578342）：`core/verify/{scene,determinism,run,dom-stub}.mjs`；化學桶改用 `project.js`，舊的 `tools/verify-scene.mjs` 退役。dom-stub 讓瀏覽器才有的文字牌也進檢查，抓到「取桶位／放回位」牌在夾爪路徑上（已移到輸送架下方）。其餘 6 專案由平行代理各自完成 project.js、main.js 接上、修正 scene 發現。
- 2026-10-03 P5／P6／P7 先行（2595b72f、73d5d9f9、27b9886a）：stage／player／track、範本與 new-project、模型庫（輸送線、龍門、標準件）＋目錄頁＋models 檢查；Pages 不再發布 verify 與 review。範本產生的專案通過全部 core 檢查；檢查也抓到範本初稿的 2 組重合面與龍門原點超出行程。
- 2026-10-03 收尾：
  - 檢查規則修正：`bodyOf` 為 null 時「同一剛體」誤放行（固定件之間、頂層移動件對固定件），修正後各專案抓到大量真問題並全部處理；另加曲面／開孔擠出件頂點複核、線材端點與小型配線五金規則、自轉件歸屬、快取（MGPC 由 2 小時以上降到 90 秒）。
  - 部署前快速檢查加入 scene（干涉＋閃爍）。
  - 已知待實機確認：PCB S1／S3 相機與 S2 Y 軌間隙 1.75 mm；MGPC 週期 329.75 → 347.75 s。
  - 待延伸：各專案的 3D 標籤、視角轉場仍是自己的寫法（行為與 stage 版略有不同）；兩套基本形狀（primitives／parts）並存。→ 第二輪統一已完成（`shapes.js`＋`materials.js`、`stage.addLabel`／`goTo`）。
- 2026-10-03 第二輪統一（使用者選：四項全做、允許小幅外觀改變、一次做完）：
  - 形狀：`shapes.js`＋`materials.js` 取代 parts／primitives（codemod-shapes.py 自動轉換，91 張截圖不變）。
  - 排程：`createStepSequence`（SSD、快門、MGPC、WPM、滴定手臂）與 `createTimeline`（化學桶、PCB、滴定轉盤與滴定頭）；統一事件格式 `{time,dur,label,sub,station}`。各站排程結果與改寫前逐位元／1e-7 相同。
  - 介面：7 站播放列改用 `createPlayer`，標籤 `stage.addLabel`，視角 `stage.goTo`；化學桶相機視窗改用 viewer-workspace，`view-controls.js` 刪除。WPM 的 2D 模擬相機維持專案自有。
  - 材質：常見材質改用 MAT，框架、儀表盤等外觀略有變化（各站截圖差異已逐張檢視）。
  - 代理回報的 core 補強建議（當時尚未做，精進輪已全部完成，見下一條）：標籤自動加畫布偏移（6 站各自補正）、player 的到位閘門／loop／speed getter／select 速度、步驟逐鍵緩動與 latch／retime／rollback、stage 取消轉場與 shiftView、Track.at(T)、MAT.frame（0x6b7480）／chrome／帶細紋材質、viewer-workspace 的 focusOffset 函式與 startFollowing、2D 影像來源、verify-cables 改讀 tr.steps 後移除 PCB 的 segs 別名。
- 2026-10-03 精進輪（使用者選：四項全做、做完更新 Pages）：
  - core（07b00ea1）：player 的 `advance`／`loop`／`<select>` 速度／`speed`；標籤自動加畫布偏移與 `anchor`；`stage.cancelTween`／`shiftView`；`createStepSequence` 的 `latch`、逐鍵緩動、`peek`、`mark`／`rollback`、`retime`、`nested`；`Track.at(T)`；`MAT.frame`／`chrome`／`finished()`；viewer-workspace 的 `renderImage`／`setSources`／`startFollowing`／focusOffset 函式。
  - 7 站改用（ced15a38 化學桶、3dfc1a3a PCB、318e5f8a WPM、5d72ca9f 快門、ab2db938 滴定、864a053d 軍規、6592d70c SSD）：各站排程指紋、review JSON、專案檢查與改前相同；外觀差異只在改用 MAT.frame／chrome／finished 的框架、銷、鋁件。
  - 收尾補 core：上一步改為逐步回退（短步驟不再被跳過）；追隨目標離線後重新出現時平移回目標（化學桶的 focusAbsent 變通寫法移除）；獨立相機視窗的 2D 影像也更新標題時間；player 加 `apply` 的 `dt`、`onChange` 的 `seek`、`maxStep`（軍規的 stepDt／seeking／自拆子步移除）；`createStepSequence.add` 由 O(n²) 改用 Set；滴定、軍規樣式表中被 stage 覆蓋的 `.label3d` transform 移除。
  - 仍在專案內（刻意）：各站手臂 IK／PTP 規劃與到位判斷規則、SSD 的 `resume()`、各站自己的光源與產品外觀。
- 2026-10-03 第四輪（使用者選：手臂到位閘門、標準互動測試、光源與地面預設、favicon，另加「手機、平板等小螢幕可以順利觀看」）：
  - 到位閘門（43376644）：`core/anim/arrival.js` 的 `createArrivalGate`；MGPC、SSD 的網頁與 `tools/verify.mjs` 共用各站 `sequence.js` 的 `ARRIVAL`，9 支工具輸出逐字相同。
  - 小螢幕（d7e68b64、0af3983f、365678c0）：stage 的 `narrowFit`（窄畫布拉遠，旋轉時依視角的 `fit` 重算，霧與 maxDistance 一起放大）、標籤避讓（精簡版面時依 priority）；viewer-workspace 精簡版面擴及觸控平板 ≤1100 px，大平板加大點按目標，觸控裝置預設不開相機視窗；播放設定展開時步驟列緊接播放列；橫向手機的側欄與電控面板改為右側面板；手機直向電控面板精簡。
  - 光源與地面：`createStage({ look, extent })`（cell／plant／studio）、`core/geom/environment.js` 的 `floor()`。7 站都改用 look；`extent` 推算的燈位與各站手調值不同，為了桌面畫面不變，各站保留原本的燈位與陰影。地面：Acid、MGPC、PCB、SSD、快門改用 `floor()`，WPM 用 `material` 保留展示地面，化學桶的廠房地坪維持專案自建。
  - 標準互動測試：`core/tools/ui-check.mjs`（桌面、手機直向、手機橫向、觸控平板 × 載入、溢出、畫布、播放、步驟、視角、側欄、標籤、點按目標、?movie），接進 check.mjs 完整檢查的 `ui`（`UI_PORT`），結果在各站 `review/ui-check.json`。7 站四種尺寸全過。
  - favicon：`core/favicon.svg`，首頁、目錄頁、7 站與範本都連上。
  - 範本改為標準版面（viewer-workspace、look／extent、floor、標籤 priority），並修掉範本原本的靜態相撞（龍門 offset 300→400）；new-project 依檔案類型跳脫標題；`createTimeline` 補上 `stationStart`。
  - 桌面截圖：各站與第四輪前的 HEAD 逐張比對，差異 0；刻意改動只有 WPM 工件跟拍（原本同一格先跳播再切視角會空白）與 MGPC 手臂取景說明文字（原本壓在影像資訊框上，改到影像左下角）。
  - 收尾：精簡版面打開側欄或電控面板時，viewer-workspace 以 `camera.setViewOffset` 把 3D 畫面中心移到沒被遮住的區域（直向往上、橫向往左），手機看電盤視角時機櫃不再被面板蓋住；桌面不受影響（截圖差異 0）。
- 2026-10-04 子專案規則（使用者選：依提交位置判定、PR 依分支名稱限定、各站拍板紀錄搬進各站、這次就做寫檔關卡）：
  - 規則檔：根目錄 `AGENTS.md`（共通規則，Claude Code 與 Codex 共用；`CLAUDE.md` 以 `@AGENTS.md` 引用並另加 Claude Code 專屬說明）、各站 `AGENTS.md`／`CLAUDE.md`（範圍、規格摘要、已拍板事項）；範本一併帶出。
  - 範圍檢查：`core/tools/check-scope.mjs`（pre-commit 依 `GIT_PREFIX`、PR CI 依分支名稱）、`.githooks/pre-commit`＋`core/tools/install-hooks.mjs`（setup.ps1 自動安裝）、`.github/workflows/scope.yml`；`pages.yml` 只改 `studio/` 時不跑。
  - 寫檔關卡：各站 `.claude/settings.json` 的 PreToolUse 呼叫 `core/tools/scope-guard.mjs`。
  - core 需求登記 `core/REQUESTS.md`；版本號 `core/VERSION` 定為 1.0.0，各站 `project.json` 加 `coreVersion`。網頁與檢查行為不變。
- 2026-10-04 core 1.1.0（3D 動畫生成應用程式 P1 需要）：
  - 工作區模式：`core/tools/projects.mjs` 看到 core 旁邊有 `studio-workspace.json` 時，專案改從 `<工作區>/projects/` 找（`WORKSPACE`、`ROOT`），網址配置不變；`check.mjs` 在工作區模式只檢查單一專案時，結果寫到該專案的 `TEMP/`。本庫沒有標記檔，行為不變。
  - `new-project.mjs`：從範本複製出的檔案一律改成可寫（工作區的 core 是唯讀屬性）。
- 2026-10-04 core 1.2.0（studio P4b 渲染與細節補強的守門檢查需要）：
  - `core/verify/fingerprint.mjs`：排程指紋（時間軸總長、事件表、各取樣點 `apply(t)` 的狀態、有名稱且會動的物件軌跡）＋`fingerprint-compare.mjs`（不依賴 three 的比對：原有欄位不可變、可新增）。`core/verify/run.mjs` 新增 `fingerprint` 檢查，只印一行 JSON、不寫 review。
  - `core/tools/perf-check.mjs`：各視角 `renderer.info`（三角面、draw call、貼圖、幾何）與手機直向（CPU 降速 4 倍）幀率；`createStage` 把舞台登記到 `globalThis.__coreStages` 供量測讀取。
  - `viewNames` 從 `shots.mjs` 搬到 `core/tools/views.mjs`（shots 仍匯出）。7 站桌面截圖與改前 HEAD 比對 0 張超過門檻。
  - 現有各站的量測基準（無頭瀏覽器）：快門 572 萬三角面／4457 draw call／手機 11.7 fps，MGPC 134 萬／28172／5 fps，可作為之後最佳化的參考。
- 2026-10-04 core 1.3.0（專案搬進 `project-site/`）：
  - 7 站與 RecycleSorter 從庫根目錄搬到 `project-site/<專案>/`，之後的新專案也放在這裡；網址配置不變（`/<專案>/`、`/core/`），網頁 importmap 的 `../core/` 不用改。
  - `core/tools/projects.mjs` 新增 `REPO`（庫根目錄）與 `PROJECTS_DIR`（`project-site`，工作區模式為 `projects`）；`ROOT` 改指 `project-site/`。兩種配置的專案都在 core 往上兩層，專案的 Node 工具往根目錄一律寫 `../../core`、`../../tools`（工具檔在 `tools/` 底下時是 `../../../`）。
  - `check-scope.mjs` 新增 `scopeOf()`：`project-site/<專案>/…` 判為該專案，`core/`、`tools/`、`studio/` 判為固定範圍，其餘是 root；pre-commit、`scope.yml` 的分支名稱規則不變。`scope-guard.mjs` 與各站 `.claude/settings.json` 的 hook 改成 `$CLAUDE_PROJECT_DIR/../../core/tools/scope-guard.mjs`。
  - `new-project.mjs` 建在 `project-site/`；`check.mjs`、`install-hooks.mjs`、`compare-review.py` 改用 `REPO`。根目錄 `tools/`、`scripts/`、`.gitignore`（`docs/`、ffmpeg）同步改路徑。
  - 7 站桌面截圖與搬移前 HEAD 比對 0 張超過門檻，review JSON 內容不變。
- 2026-10-04 core 1.4.0（studio P4 第二段：電控、電盤、配線、相機；用戶名稱檢查）：
  - `core/verify/electrical.mjs`（`checkElectricalPlan`、`verifyElectrical`）與 `core/verify/cables.mjs`（`checkCableScenarios`）：從根目錄 `tools/verify-electrical-plan.mjs`、`verify-cables.mjs` 抽出通用的判定，根目錄工具改成只組各站情境再呼叫 core（各站 `cables.json`、`electrical-plan-checks.json` 結果不變）。`tools/geometry-clearance.mjs`、`check-feedthroughs.mjs` 搬到 `core/verify/clearance.mjs`、`feedthroughs.mjs`，根目錄留轉接檔，各站工具不用改。
  - `check.mjs` 內建 `electrical`（快速）：場景有電控元件或電盤時檢查元件在櫃內（場景沒有電盤櫃時不檢查這條）、編號、機身重疊、櫃內連線、穿板孔；`project.js` 的 `verify.cables = { obstacles, interval, times, minRoutes }` 有宣告時另做配線動態取樣。結果寫入 `review/electrical-checks.json`，沒有電控的專案略過、不產生報告。現有 7 站都通過（ChemicalTankWashing 略過）。
  - `electrical-components.js` 匯出 `component({...})`；`populatePanel`／`controlPanel` 可以直接收元件表 `schedule`（原本只能用寫死在 core 的 `profile`），`controlPanel` 另外回傳 `devices`。現有 `profile` 寫法不變。
  - 新模型 `core/models/camera.js`（工業相機＋鏡頭＋環形光源，內含依感光元件與焦距算視角的虛擬相機、`fieldOfView(工作距離)`、`lensFov`），共 13 個參數化模型。
  - `core/examples/segment2/`：第二段的完整範例（電盤櫃、背板元件表、穿板接頭、龍門拖鏈、外露線路、立柱相機與相機線）與說明；`check.mjs` 的 `core · examples` 會跟著檢查。
  - `core/tools/check-names.mjs` 與 `check.mjs` 內建 `names`（快速）：專案資料夾不得出現本機名單（`.private/client-names.txt`、工作區 `.studio/client-names.txt`）裡的用戶名稱；pre-commit 也會掃。
  - 7 站桌面截圖與改前比對 0 張超過門檻；根目錄配線、電盤、干涉回歸全過。
- 2026-10-04 core 1.5.0（現有 5 站的配線檢查改用 core，根目錄配線與電盤工具退役）：
  - `verify.cables` 新增 `variants`（只給配線檢查的額外情境：配方、SKU）、`apply`、`times`（陣列或函式）、`minRoutes`；預設取樣點另外加上排程事件的起訖時間（標準事件 `{ time, dur }`與時間軸事件 `{ start, dur }` 都認得）。
  - `run.mjs`：結果改用全部情境判斷（原本 `project.json` 沒有 variants 時只看第一個情境，配線額外情境失敗也會通過、也不會寫進報告）；各情境的配線報告用情境名稱命名。
  - 新增 `core/anim/sampling.js`（`sampleTimes`、`stepTimes(steps, interval)`，網頁也能載入）；`core/verify/clearance.mjs` 的 `sampleTimes` 改成轉匯出它。`cable-routing.js` 匯出 `solidMeshes(root)`（去掉配線五金與平面的實體網格，給 `verify.cables.obstacles` 用）。
  - 酸鹼、MGPC、PCB、SSD、快門的 `project.js` 宣告 `verify.cables`（取樣間隔 0.1 s，快速檢查就會跑）。退役前逐情境比對：線路、支架、拖鏈、取樣數與穿板孔統計都和根目錄版相同，0 個失敗。
  - 退役：根目錄 `tools/verify-cable-routing.mjs`、`verify-cables.mjs`、`verify-electrical-plan.mjs`、`check-feedthroughs.mjs` 與 `tools/review/cable-checks.json`、`electrical-plan-checks.json`、各站 `review/cables.json`；`electricalActivity` 的斷言移到 `core/examples/segment2/check.mjs`。`tools/geometry-clearance.mjs` 轉接檔保留（各站工具還在用）。
- 2026-10-04 core 1.6.0（成品匯出：網站壓縮檔、單一 HTML、MP4）：
  - `core/tools/export.mjs`：匯出總入口（`--zip`、`--html`、`--mp4`，預設輸出 `TEMP/exports/`），匯出前後做用戶名稱檢查，有名稱就不留下成品。
  - 網站壓縮檔：`build-site.mjs` 可以只建指定專案；壓縮檔附 `open-demo.cmd`＋`tools/offline/serve.ps1`（Windows 內建 PowerShell 的本機伺服器，只聽 localhost），客戶電腦不必安裝軟體。zip 讀寫在 `tools/zip.mjs`（沒有 npm 套件，studio 的交接包也用）。
  - `tools/export-html.mjs`：單一 HTML，模組以 Blob URL＋importmap 內嵌、CSS 與 `new URL('…', import.meta.url)` 資源轉 data URL，`file://` 雙擊可開；附 `verifyHtml`（Chrome 以 file:// 開啟檢查錯誤、`window.sim`、畫布）。8 站約 1.5 MB，全部驗證通過。
  - `tools/export-mp4.mjs`：Node 版錄影接收端（取代 Python 的 `tools/movie-export/server.py`、`prepare.py`，已刪除），無頭 Chrome（GPU）開 `?movie&auto` 全自動錄製，ffmpeg NVENC／libx264，結束時用 ffprobe 核對影格數。`audit.py`、`verify.py` 保留。
  - `movie/movie.js`：`installMovie` 新增 `title`（片頭標題，原本只有 6 站的對照表）；沒有電控元件的專案略過電盤與整線鏡頭。現有各站的鏡頭不變。
  - 範本 `main.js` 接好 `?movie` 錄影（依時間軸事件運鏡、追焦工件），新專案建好就能匯出 MP4。
- 2026-10-04 core 1.7.0（錄影的鏡頭方向與片長）：
  - `installMovie` 的步驟可以帶 `offset`（這一步的鏡頭偏移，切換時約 2 秒平滑過渡）與 `speed`（展示倍率，>1 較快）；新增 `targetSeconds`（製程段等比例壓到指定總長，短動作保底 0.25 s）。使用者決定不設預設上限，由各站自己調。另外 1.6.0 之後補了 `far`（廠房級的站）與 `glandShots`。
  - 沒有用這些參數的站走原本的程式路徑：SSD 2782 格、MGPC 6503 格與改前相同。
  - 化學桶的 AGV 段落改從南側走道拍（原本只能把固定的西北偏移拉遠）；`storage.js` 的 `zAt` 修正（示範車道第 4 位不再是 NaN）。
- 2026-10-04 core 1.8.0（結構檢查：別的工具做的站也要符合架構）：
  - `core/tools/check-structure.mjs`＋`check.mjs` 內建 `structure`（快速）：`project.json` 欄位、規則檔、寫檔關卡、`docs/` 不進版控、favicon、importmap；跑全部專案時另查 `project-site/` 底下不是專案的資料夾。pre-commit 加上 `check-structure.mjs --staged`（只查這次提交到的站）。
  - 根目錄 `.gitignore` 改用 `/project-site/*/docs/`，新站不必再手動加；`new-project.mjs` 的提示跟著改。
  - 給不讀 `AGENTS.md` 的工具放指向檔：`GEMINI.md`（`@AGENTS.md`）、`.github/copilot-instructions.md`。
  - 8 站結構檢查全數通過，執行期程式沒有改變。
- 2026-10-05 core 1.9.0（市購小件拆成共用模型；各站外觀不變）：
  - 新模型 8 個（共 22 個），都是 `{ meta, create(參數) }`，目錄頁可預覽：
    - `core/models/indicators.js`：`signalTower`（三色燈）、`hmi`（人機介面：機身＋螢幕面板＋canvas 畫面＋文字貼紙）、`estop`（急停／復歸鈕，可加按鈕盒）。
    - `core/models/sensors.js`：`boxSensor`（盒型光電＋動作指示燈，id `sensor-led`）、`lightCurtain`（安全光柵一對）、`ftSensor`（六軸力覺感測器＋力值色環）。
    - `core/models/lights.js`：`barLight`（條形光）、`domeLight`（穹頂光＋聚光燈）。
    - `core/models/util.js`：`defaults`、`shadow`、`pick`。既有的 `sensor`（黑色機身＋紅色鏡片）外觀與用法不變。
  - 參數分兩種：`meta.params` 是目錄頁可調的數值；`meta.options` 是程式才傳的選項（材質、陣列、子物件設定）。外部傳入的材質原樣使用、不複製。
  - 目錄頁：原點在機身中心的小件會抬到地面上再顯示。
  - 各站原寫法與模型（照下表參數）逐網格比對相同：幾何型別與參數、頂點數、世界矩陣、材質屬性、陰影旗標，共 40 組。各站改用由各站另外進行。
  - 換用對照（root 的位置＝原本群組或方塊的位置；沒列的參數用預設值）：

    | 站 | 元件 | 參數 | root 位置與狀態 |
    |---|---|---|---|
    | PCB | 三色燈 | `{ pole: false, base: 40, shadow: false }` | `(EX−100, H1+50, Z0+60)`；`tower.set(k)` 不變 |
    | PCB | HMI | `{ w: 260, h: 170, d: 16, bevel: 0, bodyMaterial: MAT.screen, panel: false, text: { lines, w: 240, h: 150, options: { bg, color } } }` | `(0, 1250, Z1+12)` |
    | SSD、快門 | 三色燈 | `{ base: 40, colors: { red: 0xff3b3b, yellow: 0xffb020, green: 0x3dd68c }, lens: { opacity: .85 }, pole: { y: 0 }, shadow: { lamps: false } }` | `(ex−80, h+40, z0+80)`；`tower.set(k)` |
    | SSD、快門 | HMI | 同 PCB，`w: 210, h: 150`，`text: { w: 190, h: 125 }` | `(ex−150, 1300 或 1250, z1+12)` |
    | SSD、快門 | 急停 | `{ collarZ: 10, capZ: 20 }` | `(ex−150, 1150 或 1110, z1)` |
    | SSD | 感測器 | `{}` | `(x, top+22, rearInner−14)`；`led: s.led` |
    | SSD | 全局光源 ×2 | `{ axis: 'x', housing: false, length: 260, lensT: 12, lensW: 30, lensMaterial: gLightMat }` | gcam 內 `(0, 20, ±70)`；`ko(bar.lens, '全局光源')` |
    | SSD | 手腕條形光 | `{ axis: 'x', housing: false, length: 100, lensT: 10, lensW: 16, bevel: 6, lensMaterial: lightMat }` | camMount 內 `(0, 30, 52)` |
    | SSD | 力覺感測器 | `{}` | `tool.add(ft.root)`；`setForceColor = ft.setForce` |
    | MGPC | 三色燈 | `{ height: 36, base: 10, pitch: 40, colors: 同 SSD, lens: { opacity: .85 }, pole: { r: 8, h: 300, y: −150, segments: 24 }, shadow: { lamps: false } }` | `(stationX[4]−450, top+320, −300)` |
    | MGPC | HMI（櫃、堆料架） | 櫃 `{ w: 500, h: 300, d: 20, bevel: 0, bodyMaterial: MAT.screen, panel: false, text: { lines, w: 390, h: 220, z: 12, options } }`；堆料架 `{ w: 160, h: 110, d: 14, bevel: 0, bodyMaterial: MAT.screen, panel: false }` | `(−3300, 1350, −40)`；`(0, 1500, D/2+10)` |
    | MGPC | 急停 | `{ collarR: 24, capH: 20, collarZ: 0, capZ: 10 }` | `(−3120, 1080, −40)` |
    | MGPC | 感測器 | `{ ledY: 11 }` | `(x, top+12, 210)`；`led: s.led` |
    | MGPC | 光柵 | `{ span: 2*endX, height: 900, w: 30, d: 30, material: MAT.yellow, window: false, beam: false }` | occ 內 `(0, 0, 900)` |
    | MGPC | 力覺感測器 | `{ radius: 44, height: 34, tube: 2.2, thresholds: [2, 8] }` | `tool.add`；`toolParts` 用 `ft.body` |
    | MGPC | 穹頂光 | `{ radius: LAYOUT.s1DomeR, material: matDome }` | head 內 `y = domeRim`；`dome.dome.name = 'S1 穹頂光'`；`topFlash = dome.light` |
    | WM | 三色燈 | `{ radius: 16, height: 28, segments: 24, base: 30, pitch: 30, colors: { red: 0xff3b30, yellow: 0xffc400, green: 0x2ee67a }, lens: { roughness: .35, opacity: .92 }, on: 1.8, off: .05, pole: { size: [10, 40, 10], y: 25, material: MAT.frame }, shadow: { lamps: false } }` | deco 內 `(330, top, −230)`；`setTower = k => tower.set(k)` |
    | WM | HMI | `{ w: 370, h: 235, d: 22, bevel: 0, bodyMaterial: MAT.axis, panel: false, display: { w: 340, h: 205, z: 11.75, canvas: [680, 410] } }` | `(470+HX, top−110, 270)`，`root.rotation.y = −.45; x = −.12`；`drawScreen` 用 `panel.canvas`／`panel.texture`，或 `panel.drawText(lines, { accent: color })` |
    | RS | 三色燈 | `{ name: 'tower', radius: 34, height: 46, segments: 18, lamps: ['green', 'amber', 'red'], base: 30, pitch: 48, materials: { red: MAT.red, amber: MAT.amber, green: MAT.green }, pole: { r: 26, h: 150, y: 75, segments: 18, material: MAT.black } }` | frame 內 `(−f.postX, f.top, PZ[0])`；`towerLights = [t.lamps.red, t.lamps.amber, t.lamps.green]`，換材質的寫法不變 |
    | RS | HMI | `{ w: hw, h: hh, d: hd, bevel: 12, panel: { w: 480, h: 270 }, display: { w: 468, h: 258, mipmaps: false } }` | hmi 群組內 `(hm.x, hm.y, hm.z)`；畫面用 `panel.ctx`／`panel.texture` |
    | RS | 急停、復歸 | 急停 `{ collarR: 25, capR: 18, capH: 14, collarZ: −6, capZ: 2, collarMaterial: MAT.amber, capMaterial: MAT.red, box: { size: [76, 65, 16] } }`；復歸 `{ reset: 1, collarR: 13, capR: 10, capH: 14, collarZ: −6, capZ: 2, box: { size: [52, 65, 16] } }` | `(−560 或 −500, 1250, 680)` |
    | RS | 光柵 | `{ span: 1750, height: 1200, w: 40, d: 36, window: { gap: .5, offset: −10 }, brackets: { ys: [40, 1160] }, beam: false }` | frame 內 `(0, 400, 620)`；光幕面留在 marks |
    | RS | 條燈（前後段） | `{ length: ledLen, lensOffset: [−side*20*Math.SQRT2, 0], lensMaterial: LED_ON }`，`side = lx < x ? −1 : 1` | `(lx, ledY, bz)`，`root.rotation.z = side*Math.PI/4`；`leds.push(bar.lens)` |
    | 化學桶 | 三色燈 | `{ radius: 45, height: 90, segments: 28, base: 10, pitch: 95, on: 1.2, off: .05, lamps: [{ key: 'fault', material: 'red' }, { key: 'wait', material: 'amber' }, { key: 'run', material: 'green' }], pole: { r: 25, h: 1950, y: −1025, segments: 12, material: MAT.steel } }` | `(FENCE[1][0]+100, 2000, FENCE[1][1]+100)`；原本的 `rod` 刪掉；`setTower(s) { tower.set(s); }` |
    | 化學桶 | HMI | `{ w: 380, h: 280, d: 50, bevel: 0, bodyMaterial: MAT.screen, panel: false }` | `(cx, 1250, cz)`，`root.rotation.x = −.35` |
    | 化學桶 | 光柵 ×4 | `{ span: w, axis: ax, height: 1700, w: 50, d: 50, window: false, beam: false }` | fences 內 `(x, 0, z)` |
- 2026-10-05 core 1.10.0（第二批市購品共用模型；走線與全場檢查認得共用模型；各站外觀與檢查結果不變）：
  - 新模型 58 個（共 80 個，17 個分類），都是 `{ meta, create(參數) }`，登記在 `core/models/index.js`，目錄頁可預覽：
    - `core/models/vision.js`（3）：`visionCamera`（逐件設定的工業相機）、`codeReader`、`laserProfiler`。
    - `core/models/motion.js`（16）：`airCylinder`、`pivotCylinder`、`slideTable`、`vacuumEjector`、`solenoidValve`、`floatRod`、`suctionCup`、`frl`、`linearAxis`、`zThetaSpindle`、`nutrunner`、`drawerSlide`、`parallelGripper`、`rotaryEncoder`、`doorSwitch`、`loadCell`。
    - `core/models/robots/abb-irb360.js`（1，並聯手臂；另匯出 `createIRB360`、`deltaIK`、`IRB360`）、`equipment.js`（8：空壓機、儲氣筒、分配座、櫃側風扇、教導器、離子風嘴、操作電腦、安全掃描器，另有 `liveScreen`）、`equipment-lab.js`（6：分析天平、自動進樣器、滴定儀、移液模組、吸頭、廢液桶）、`equipment-process.js`（12：貼標機、翻桶機、秤重顯示器、風刀、噴槍、熱風機、真空泵、PE 儲槽、離心泵、隔膜泵、切換閥、清運接頭）。
    - `core/models/transport.js`（6：平皮帶、邊皮帶雙軌段、V 槽滾輪線、止擋、萬向球旋轉台、柔性供料盤）、`transport-handling.js`（6：棧板、穿梭車、密集架、懸臂吊、台車、AGV 充電櫃）。既有的 `conveyor.js` 多了 `meta.options`（輸送方向、本體範圍、跳過區段、軸承座、側樑與支腳）與回傳欄位，預設外觀與 API 不變。
  - **各站換用對照**（參數、root 位置、狀態呼叫、注意事項；各站代理照這四份改）：`core/migrations/1.10.0-vision.md`、`1.10.0-motion.md`、`1.10.0-equipment.md`、`1.10.0-transport.md`。四個代理各自用「站原寫法 vs 模型＋對照參數」逐網格比對過（33＋31＋111＋57 組）；各站換用由各站另外進行。
  - **標記**（`userData`）：
    - `coreModel = 模型 id`：模型的根群組。第二批全部都有；1.9.0 的 `indicators.js`、`sensors.js`、`lights.js` 與既有的 `conveyor.js` 這次補上。更早的模型（手臂、`camera`、`gantry`、`hardware`、AGV、桶）**不補**——那些站從一開始就是照沒有標記的規則走線的，補了會改變現有結果。
    - `coreModelPart = 模型 id`：`motion.js` 模型裡會動的子群組（活塞桿、滑座、夾指、套筒…），站可以把它改掛到自己的移動群組。
    - `cableHost = false`：這個群組相對父群組會動，走線不拿它當線夾固定面。模型已標的：整支被站每格移動的 root（`pipette-module`、`pipette-tip`、`spray-lance`、`pallet-plastic`、`pallet-shuttle`、`platform-dolly`），以及改掛後仍被站當關節用的可動件（`parallelGripper.fingers[]`、`pivotCylinder.actuator`）。站可以自己標，也可以改回 `true`。
  - **走線的線夾固定面**（`core/electrical/cable-routing.js` 的 `cable(parent, …)`；原本登記在 `core/REQUESTS.md`「走線的夾具固定面只看直接子網格」）：
    1. `parent` 的直接子網格（原本的規則）。
    2. `parent` 底下標了 `coreModel` 的根群組只是包裝：它的直接子網格算固定面（模型裡再包一層模型也一樣），矩陣一路乘到 `parent` 座標。模型裡其他的子群組（可動件、螺絲與腳座的小群組）不往下找——換用前它們在站裡也是群組，本來就不算。
    3. `parent` 是站自己的群組（沒有 `coreModel`／`coreModelPart`）時，直接掛在它底下的 `coreModelPart` 群組（站改掛進來的可動件）的直接子網格算固定面。`parent` 本身是模型的 root 或可動件時，底下的 `coreModelPart` 是它自己的可動件，不算。
    4. 不算的：`cableHost === false` 的群組、走線五金（`routingHardware`），以及原本就有的條件（透明、開孔擠出件、厚度不到 4 mm、不是原生 Y 軸的圓柱）。
    - 沒有這些標記的場景，固定面的集合、順序與矩陣都和原本相同（直接子網格仍然用 `m.matrix`）。
    - 換用前後不是逐位元相同：多一層 root 的矩陣相乘會有 1e-12 mm 級的浮點差。
  - **全場檢查的安裝關係**（`core/verify/scene.mjs`）：判斷「移動件裝在誰身上」（`mountedOn`）與伸縮件的「同一載體」（`sameMount`）時，從移動件的父群組往上跳過標了 `coreModel` 的根群組（`hostOf`；直接掛在 scene 底下的根群組不跳）。站把自己畫的零件換成共用模型、多一層 root 之後，放行範圍和換用前相同。沒有標記的場景 `hostOf(A)` 就是 `A.parent`，判定不變。
    - 這是使用者的決定：「換用模型不能改變各站的檢查結果，被蓋住的既有問題另外記待辦」。已知被蓋住的既有問題：化學桶開蓋站的萬向球旋轉台與桶蓋收集桶重疊 37～45 mm；PE 儲槽 TK-F 的視管插進 TK-R 槽體、TK-R 的視管插進防溢堤北牆（各約 10 mm）。
    - 站保留自己的移動群組、把模型的可動子群組 `add` 進去（motion 對照的預設寫法）與直接用模型的子群組當關節，兩種寫法在新規則下放行範圍相同（合成場景比對：站原寫法、兩種換用寫法的干涉筆數、會動零件數、關節數都相同；用改之前的 `scene.mjs` 跑同一組場景則會多報 1 筆與 5 筆）。
  - **各站換用時的共通事項**：
    - 每換一批都比對三樣：`check.mjs --quick` 的數字、桌面截圖（0 張超過門檻）、場景傾印（`node core/tools/scene-dump.mjs <專案> --out 後.json`，再 `--diff 前.json 後.json --ignore-names`，要得到「完全相同」；走線五金的數量與位置在它的輸出裡另有一段）。`review/determinism.json` 的物件數會因為多了 root 而增加，屬預期。
    - 模型的 root 要在原本建立那些零件的位置加入（同一個父群組、同一個 `section`、在對它走線的 `cable()` 之前）。
    - `userData` 用 `Object.assign` 或逐欄設定，不要整個換掉（會蓋掉 `coreModel`、`cableHost`）。
    - 模型會給原本沒有名稱的網格預設名稱；站裡用「名稱」或「沒有名稱」判斷的 allow／verify 規則要看一下。
    - 同一個零件在兩份對照都出現時以這裡為準：輸送線止擋（PCB ×3、SSD、軍規 ×5）用 `stopper`；化學桶翻桶機的液壓缸在 `upender` 裡，不另外用 `pivotCylinder`；化學桶 2" 噴槍的滑塊在 `sprayLance` 裡，`linearAxis` 只畫導軌。
    - RecycleSorter 為 1.9.0 的 HMI 與急停寫的走線暫代（走線時把網格掛回外層群組）可以拿掉。
  - **已拍板不換用的**：化學桶的 PE 儲槽 ×4 這一批暫不換用（`pe-tank` 模型照樣登記）。拍板時的依據是「換了會讓 3 筆被蓋住的視管干涉浮現」；採用上面的安裝關係規則後重跑同一個階層模擬，換用也不會浮現（0 筆），要不要改成現在就換由主 session／使用者決定，見 `1.10.0-equipment.md` 第 4 節；WorkpieceMeasurement 的相機、光源與運動元件不換用（資料驅動幾何，和碰撞資料同源）；ABB OmniCore C30、DSQC 2000 不做成 models（屬電控元件，之後在 `core/electrical` 處理，已登記在 `core/REQUESTS.md`）。
  - **目錄頁**：加搜尋框與模型數；效果件（`userData.fx`）不投影；原點在上方或會往下伸的模型（並聯手臂、吸盤、浮動桿）依狀態兩端的最低點抬到地面上；小件最小以 80 mm 取景（原本 200 mm）。
  - **場景傾印與比對**（`core/tools/scene-dump.mjs`）：`<專案> --out 檔案.json` 用網頁同一份 `project.js` 建場景（預設情境＋`project.json` 的 variants＋`verify.cables.variants`），在 9 個時間點記下每個零件的簽章（幾何型別與參數、頂點數與頂點雜湊、世界矩陣、材質屬性、陰影旗標、可見性、名稱、`routingHardware`）以及燈光、虛擬相機，排序後存檔——多一層群組、建立順序不同不算差異，檔案沒有時間戳，同一份場景重跑逐位元組相同。`--diff 前.json 後.json [--ignore-names]` 列出每個情境、時間點缺少／多出／不同的零件，走線五金另外統計；完全相同離開碼 0。換用當時的基準傾印與基準截圖已刪除；要重做比對時，用 `git worktree add <暫存資料夾> f92175a`（各站換用前的提交）在裡面重新傾印與拍截圖。
  - `core/REQUESTS.md`：「走線的夾具固定面只看直接子網格」完成（上面的走線規則）；「並聯（Delta）手臂模型」完成（`abb-irb360.js`；RecycleSorter 的 `delta.js` 改成薄包裝由站代理做，連桿尺寸仍是目測的示意值，選型前要用型錄核對）。
  - 驗證（各站都還沒換用第二批模型）：
    - `check.mjs --quick`（8 站＋core）68/68 通過；各站 `review/` 154 個檔案裡 151 個與改前逐位元組相同，另外 3 個（酸鹼、快門、WM 的 `verification.json`）只有時間戳與耗時不同，已還原。`models` 80/80。
    - 桌面截圖 8 站 103 張與改前比對，0 張超過門檻；除了 SSD 的 2 張（差異 0.00001、0.0001，就是下一點的兩支夾腳），其餘 101 張差異都是 0。
    - 走線五金（`routingHardware` 的網格，8 站 17 個情境，全精度比對種類、名稱、世界位置與朝向；當時用暫存腳本，之後改用 `scene-dump.mjs`）：酸鹼、軍規、PCB、快門、RecycleSorter 與改前完全相同（化學桶、WM 沒有走線）。**SSD 有 2 支夾腳變了**——`CAM / bar-light power ±1` 的 clamp foot 回到 1.9.0 換用之前的位置：全局相機旁兩支條形光在 1.9.0 換成 `barLight` 模型後多了一層 root，那次夾腳默默改釘到別處（位置差約 20 mm、長度 18 → 40 mm）；這次條形光的 root 補上 `coreModel` 標記後恢復原狀。8 站 17 個情境的走線五金都與 1.9.0 換用之前（`d95317b`）全精度相同。
    - 目錄頁：無頭瀏覽器逐一開 80 個模型、拉動每個參數與狀態滑桿、跑來回動作，沒有主控台錯誤。studio 的 core 模型清單測試通過（80 個 id 不重複）。
  - **各站換用完成**（2026-10-05，7 站各一個代理，主 session 複查後提交；WorkpieceMeasurement 照拍板不換用）：
    - 酸鹼：讀碼器、瓶座氣缸 ×4、廢液桶、分析天平、自動進樣器、滴定儀、操作電腦、安全掃描器、移液模組＋吸頭 ×12、平行夾爪。
    - 化學桶：V 槽滾輪線、貼標機、相機 ×2、條形光、翻桶機、立放滾筒線、荷重元 ×4、頂升氣缸、秤重顯示器、萬向球旋轉台、線性軸 ×4、鎖付軸 ×2、風刀 ×2、噴槍 ×2、熱風機、真空泵、離心泵、隔膜泵、切換閥 ×2、清運接頭 ×2、棧板、密集架、穿梭車、懸臂吊、台車、AGV 充電櫃。PE 儲槽 ×4 照拍板不換。
    - 軍規：雙帶輸送線、止擋 ×5、推／拉料氣缸 ×2、線性軸 ×4（堆料架升降 ×2、S1 滑台、第七軸）、FRL、相機 ×2、讀碼器、線雷射輪廓儀。載具側夾氣缸與 S3 翻轉治具滑台對照文件沒有涵蓋，留在站內。
    - PCB：相機 ×8、邊軌輸送、止擋 ×3、頂升氣缸 ×12、柔性供料盤 ×2、線性軸 ×11、吸盤、Z-θ 主軸 ×8。
    - 回收分揀：平皮帶 ×5、IRB 360（`delta.js` 改成薄包裝）、真空發生器、電磁閥、浮動桿、吸盤、編碼器、FRL、櫃側風扇 ×3、教導器、空壓機、儲氣筒、分配座；1.9.0 的走線暫代已拿掉。
    - SSD：邊皮帶輸送 ×3、止擋、氣缸 ×2、門互鎖開關、相機 ×2。快門：12 個模型實例。
    - 驗證（主 session 重做，不沿用代理的結果）：7 站用 33 個時間點的場景傾印對換用前的提交（`a49c4ef` 的 worktree）比對，14 個情境 462 個時間點全部「完全相同」（零件、燈光、虛擬相機、走線五金）；桌面截圖 88 張對換用前的基準 0 張超過門檻；`check.mjs --quick` 7 站全過；各站 `review/determinism.json` 的物件數因為多了模型的 root 而增加，化學桶 `detail-verification.json` 的翻桶缸 `rodMax` 差 2e-13 mm（改用本地座標計算），其餘 review 檔與換用前相同。
    - 換用時補的站內標記與寫法（對照文件已補上）：
      - 原本是「站的普通群組」的設備換成模型後，root 有 `coreModel`，父群組上的 `cable()` 會把它的直接子網格當固定面。附近 65 mm 內有線夾時要標 `root.userData.cableHost = false`（酸鹼的分析天平、快門的下視相機）；沒標而結果相同的不用動。
      - `airCylinder` 用 `grow` 時桿端群組 `tip` 每格都在動，全場檢查會把它算成關節。推板要掛在 `tip` 上（不是 `rod`），關節數才和換用前相同（軍規的推／拉料氣缸）。
      - `visionCamera` 的機身標籤（`label`）在載入當下沒有 `document` 的檢查腳本裡不會建立；檢查腳本晚補 `document` 的站（SSD）把標籤留在站內。已登記在 `core/REQUESTS.md`。
  - **`scene-dump.mjs --diff` 的修正**（換用時發現判斷太嚴，畫面相同卻報差異）：
    - 實例批次（InstancedMesh）不比批次自己的世界矩陣——各實例的世界矩陣本來就在 `instanceHash` 裡。批次掛在有位移的模型 root 裡、實例改用相對座標時（腳座與底座螺栓）不再誤報；化學桶的懸臂吊、回收分揀 4 條皮帶的腳座因此改回用模型。
    - 燈光只比位置與目標點，不比旋轉（RectAreaLight 例外）——閃光燈掛在 `lookAt` 過的相機 root 裡時照射方向不變。
    - `--ignore-names` 也不比燈光與虛擬相機的名稱（`visionCamera` 的虛擬相機預設叫 `camera view`）。修正前換用的站在 `view` 傳了 `name: ''` 維持不命名，留著無妨。
    - 正規化在比對時做，傾印檔格式不變，舊的傾印可以直接再比。

## 2026-12-24：core 1.54.0 電控展示

沒用新選項的站畫面不變。

- `controlPanel`：`terminalCount`（預設 12）、`terminalPitch`；整排置中，`ports` 由左到右。放不進 DIN 軌會報錯；櫃內連線與接地線跟著實際的端子位置走。
- `cabinetShell`：`doors` 指定門片數；雙數時左右對開，把手在中間、鉸鏈在外側。不給時照舊依寬度。
- `controllerLeads(parent, controller, panel, { sideClearance, terminal, servicePlane, radius })`：控制器放低層板、機身比線槽寬時，線沿機身外側走到前緣；起點可以是端子序號或櫃內元件 id。
- `robotController({ model: 'omnicore-c30' })` 與 `component({ look: 'omnicore-c30' | 'dsqc-io' })`：ABB OmniCore C30（449 × 170 × 443）與 DSQC 2000 的外形。原點在背面中心、正面朝 +Z；要朝別的方向時，放進轉過的群組，或直接轉元件。
- `workspace.setCameraVisible(v)`、`workspace.cameraVisible`、`workspace.onCameraVisibilityChange((visible, { by }) => …)`：`by` 是 `'user'`、`'program'` 或 `'layout'`，自動展開的站可以據此讓手動操作優先。使用者拉出去的獨立視窗，程式不會關掉。
- `createElectricalInspector` 回傳多了 `selectById(id, { focus })`、`overview()`、`selectedId`、`open`；選項 `overviewId` 指定按「電盤總覽」時選回哪個元件。
- 改用的站：
  - BarrelLidProcessing：雙門、控制器側線、相機自動展開、總覽選回 QS1。門片由鋁色改成和櫃體同色。
  - ServerMigration：13 個端子；整排置中，每個端子比以前左移 12.5 mm。
  - RecycleSorter：ABB 控制器與 DSQC 模組、電盤視角收起相機。

## 2026-12-24：core 1.53.0 四個共用模型

模型數 91 → 95，都是兩站以上會用到的：

- `fence.js` 的 `safetyFence`：沿折線排立柱與網片，開口（可只留輸送窗口）、鉸鏈門、單片與雙片滑門、門互鎖，`set({ door })` 開關。開口旁有輸送機的腳或馬達時用 `posts: false`，兩側改成不落地的直框。滑門行程不會超出所在的那一段圍籬。
- `motion.js` 的 `rotaryTable`：中空伺服旋轉台，可加方形承板、側掛或下掛馬達；治具掛在 `table`，角度單位是度。
- `sensors.js` 的 `displacementSensor`：點雷射位移計，可斜裝；`target(d)` 回傳量測點，`set(true)` 顯示光束。
- `equipment.js` 的 `ionizerBar`：離子風棒，含吊架與斜吹角。
- 改用的站：
  - RobotArmPressSSD 的外圍護欄。後側與兩側的立柱間距改為 600 mm 以內；進料側的輸送驅動器原本穿過網片（舊的檢查沒列出），開口由 380 × 100 加大到 445 × 190 mm 讓開它。
  - MilitaryGradePC 修訂方案 v2 的轉台。馬達由朝前改成朝 +X，承板和轉盤之間原有的 4 mm 空隙補上。
  - shutter assembly 的測厚感測器與兩支離子風棒，外觀不變。
- 其他站自己畫的圍籬、旋轉台、位移計可以改用，清單在 `PENDING.md`；只有一站用到的（地軌、機櫃、載具型 AGV 等）留在 `REQUESTS.md`。

## 2026-12-24：core 1.52.0 線材與合併繪製的效能

- `cable()` 的管子依路徑分配截面：直線段兩端各一個，圓角每約 11° 一段（最多 8 段）。以前整條線固定等距 64 段（1,024 面）：兩點短線現在 16 面，兩個圓角的線 304 面；長線的圓角不再落在兩個截面之間被切掉，**外觀會略有改變**（轉角比較圓、長線更貼近走線路徑）。`geometry.parameters.path` 仍是原本的直線＋圓角路徑，檢查與負載估算不受影響。
- `batchScene()`：
  - 每格改寫頂點的網格（`userData.deforming` 或 `DynamicDrawUsage`）不合併。以前拖鏈的線芯會停在建立合併時的形狀，鏈節動、線芯不動。
  - 新選項 `perObjectFrustumCulled`（預設關）：逐零件剔除畫面外的，7 個站量到三角面少 12～65%，但降速 4 倍的模擬手機幀率沒有變好（多花 CPU），所以預設關，瓶頸在顯示卡的站再開。
- 電盤（`controlPanel`、`populatePanel`）同尺寸的方塊共用一份幾何（`sharedBox`）；要改某個方塊的頂點時先換一份新的幾何。
- 「電控展示批次保留選取」的需求由 `batchScene` 滿足：原零件只在畫的那一刻換掉，點選、連線高亮與工程標記都還在；`carrier.set` 座標沒變時本來就直接返回。BarrelLidProcessing 的站內做法留著可用，不強制改。
- 驗證：全部 23 站桌面截圖 260 張 0 張超過門檻；最大差異 0.15%，是長線轉角由折角變圓弧。
- ServerMigration 拿掉站內的線材分段與線芯排除，剔除改用新選項。

## 2026-12-24：core 1.51.0 檢查的漏洞收尾

- `createHSR065`：馬達蓋標 `guide`、花鍵軸標 `on`。止擋環隨軸進出中空的馬達蓋不再列成疑似穿插（52 mm），兩者頂面同高的那一刻也不再報閃爍；DRAM-Inspection 拿掉暫代的 `verify.skip`。
- `carrier()` 的線芯標 `userData.deforming`：頂點每格改寫，`scene` 不再拿 t=0 的外形比對；線芯在鏈節寬度內，間隙由逐格比對的鏈節把關。ServerMigration 拿掉站內的標記。
- `bom` 盤點：裝在別的模型上的模型，標了 `partRef` 或 `userData.bomCount` 就照常各算一項；模型內建的零件（相機的鏡頭、條光）照舊只算外層。DRAM-Inspection 的三個氣動滑台已併在自製件的規格裡，標 `noBom`，成本不變。
- 截圖工具支援情境：`snap.mjs --variant <情境>`／`--query "layout=v2"`、`shots.mjs --variants`（每個情境多拍一輪，存到 `<站>@<情境>/`）、`ui-check.mjs --variant <情境>`（不寫 review）。網址參數由 `variants[].params` 轉成同名參數；網頁用別的名稱時在 `project.json` 寫 `variants[].query`（shutter assembly、WaferInspection、WorkpieceMeasurement 已補）。

## 2026-12-24：core 1.50.0 strict 站的疑似穿插會擋

- `scene` 的 `suspects`：`project.json` 有 `strict` 的站只要有一筆就不通過，舊站照舊只警告。合理的接觸寫窄的 `verify.allow`，不要為了過檢查改寬。
- 直接用 `create` 建立的手臂沒有 `coreModel`，改用 `userData.robot` 認出是同一個模型，上臂對前臂不再列出。
- 9 個 strict 站都已清到 0 筆，外觀有小改、動作與節拍不變：
  - AluminumHydrogen：正面門改成外掛鉸鏈（軸心在門板前方 20 mm，開 110° 時門框不再轉進立柱）；氣彈簧筒身、蠕動泵滾輪尺寸微調。
  - BarrelLidProcessing：吸屑罩內徑 88 → 92（散熱片外徑 88）。
  - DRAM-Inspection：閥島的閥寬 60 → 24（間距 26）；上視相機的 X 向條形光 140 → 112；Tray 抽屜拖鏈外移 7 mm。
  - MotorBodyAOI-1st：舊機 CCD1 的環形光縮小，不再切進左護板。
  - MotorBodyAOI-2nd：出料帶與 NG 帶改窄側樑、窄腳柱（中心距 230 mm 不變），手臂持件方案（`?plan=arm`）的兩條出料帶同樣處理；斜視條形光燈座寬 30 → 26（發光長度不變）。
  - PanelFOUP：門功能測試台滑座抬到床身上方並加滑塊；門去澆口立柱讓出刀座行程、另加導柱。
  - ServerMigration：拖板車把手樞軸抬高 10 mm。

## 2026-12-24：core 1.49.0 場景檢查補漏洞並加速

- **疑似穿插 `suspects`（只警告，不影響通過與否）**：放行規則蓋掉的穿插另外列出，每筆標明規則：
  - `container`：移動件掛在大容器群組底下，靠安裝關係放行，但第一次同時看得到時沒碰、之後才穿進去。同一個共用模型裡的關節不列（由 core 的 `models` 檢查負責）。
  - `thin`：穿過薄板（門檻 2 mm 時，4 mm 以下的板以前永遠判定沒碰；薄件落在 20 mm 取樣點之間也會漏）。改算三角形邊線和方塊的相交。
  - `models`：同模組、兩個互不包含的共用模型實例互疊。
  - `instanced`：InstancedMesh 逐個實例比對。同一條拖鏈、同一個陣列、平行陣列中同編號的實例視為同一組件；最大邊不到 20 mm 或超過 400 個的只記在 `instancesSkipped`。
- **會動的零件改用全部取樣時刻判斷**（以前只看 60 個等分點，長片裡 1～2 s 的動作會被當成固定件），矩陣比對加 1e-6 容差；以中心對稱伸縮的圓柱不再當成自轉件。這會讓正式的干涉變多：全部站量過，只有兩站受影響，已一起修正：
  - ParkingEMS：掛在立柱上的 AC 充電樁安裝時穿過上方的逆變器 142 mm，改成從正面推入。
  - MilitaryGradePC：出料端的止擋升起時和拉料鞋重疊 10 mm，止擋移到鞋的旁邊（z 100）。
- **`userData.groundMark = true`**：貼地示意件不參與干涉，只檢查重合面。
- **加速**：曲面複核的射線改用包圍盒樹（`core/verify/tri-bvh.mjs`），相交次數和 three 的 Raycaster 逐條相同。STEP 網格多的站差最多：MotorBodyAOI-2nd 由 101 s 降到 2.4 s。
- 站端不用改；其他站原有的干涉、靜態、重合面、`unhosted` 筆數都和改版前相同。

## 2026-12-24：core 1.48.2 場景檢查加速

- `core/verify/scene.mjs` 的曲面頂點複核會記住上次結果：兩個零件的世界矩陣與幾何都和上次完全相同時直接沿用，其他情況照常重算。判定規則、取樣時間與報告內容不變，站端不用改。
- PanelFOUP 五個情境由約 24 分鐘降到 5.4 分鐘，CI 的快速檢查才不會超過單一工作 30 分鐘的上限。

## 2026-12-24：core 1.48.1 長流程的場景檢查取樣

- `verify` 多兩個選用參數，給總長數十分鐘的流程（PanelFOUP 一輪約一小時）：
  - `probeTimes: [秒…]`：判斷哪些零件會動時另外多看的時間點。預設只看 60 個等分時間點，只動幾秒的腔門、氣缸會被當成固定件而漏比或誤報。
  - `sampleTimes: [秒…]`：等間隔 `dt` 之外再加的干涉取樣時間，用來在手臂擺動的那幾秒加密（PanelFOUP 點到點每 0.15 s 一點，抓到 1 s 間隔看不到的擦碰）。
- 沒有給這兩個參數的站，取樣時間與結果和 1.48.0 完全相同，不用重驗。

## 2026-12-24：core 1.48.0 面板載具與面板 Load Port

新增 `models/panel.js`，給 PanelEFEM、PanelFOUP 兩站共用（使用者拍板直接做進 core，不先在站內暫代）。既有模型與各站外觀不變，站端不用改。

- **`panelFoup`**（`panel-foup`）：510×515／600×600 面板用的前開式載具。`create({ size, slots, pitch, door, combs, base, flange, shellMaterial, name })`；門是可拆的群組 `door`，`set({ latch })` 轉鎖舌；`geo.slotY(i)`、`geo.panelZ` 給槽位位置。原點在底部支承面中心，+Z 是門。內裝可以逐項關掉，給組裝線的半成品用。
- **`panelLoadPort`**（`panel-load-port`）：`create({ size, loadH, label, name })`；`set({ dock, clamp, latch, pull, down, map, lamps })`；`foupPos(dock)` 是載具的位置、`doorOffset({ pull, down })` 是門跟著開門機構走的位移、`mapY(down)` 是掃描高度。原點在地面、介面板前表面，+Z 是設備內側。
- 匯出 `PANEL_SIZES`、`foupGeometry(p)`、`LOAD_PORT`，站可以只取尺寸。
- **尺寸依據**：510 用載具的外形、槽距與 Load Port 的寬、高取公開規格；600 用外形是等比放大。門、定位銷、支撐的細部是示意，還沒有 SEMI E181／E182 本文，不可當成標準尺寸。

## 2026-12-23：core 1.47.1 電控檢查的三種誤判

伺服器自動上機站做第二段電控時查出來的，都是檢查把沒有碰到的東西報成相撞。站端不用改。

- **沒有顯示的件不當障礙物**：配線動態取樣時，自己或上層群組當下是 `visible = false` 的件（還沒上料的工件、已換走的機櫃）不列入。刻意隱藏、但要一直算的碰撞體標 `userData.collider = true`。
- **拖鏈用實際截面**：原本把拖鏈當成半徑等於半寬的圓管，薄的方向放大太多。現在沿每一段用寬 `width`＋6、高 16 的有向包圍盒判定。
- **斜裝的電控元件**：機身的世界軸向外框相交後，再用有向包圍盒確認真的有交疊，跟著手臂轉的接線盒、閥島不再誤報。

測試 `core/verify/test/electrical.test.mjs` 四項都帶「真的撞到仍要報」的對照。有電控的站重跑 `electrical` 全部通過，取樣次數與線路數不變。

## 2026-12-23：core 1.47.0 直接掛在場景底下的移動件不再放行

新站的手臂底座直接 `scene.add`，地軌馬達穿進升降塔封板 27 mm，`scene` 檢查卻是 0 筆。原因：移動件對「承載它的設備」放行，而直接掛著時承載它的就是整個場景，等於對所有固定件放行。1.43.0 只補了設計資料的項目（`machineItem`），這次補齊所有移動件。

- **新站（`project.json` 的 `strict`）**：算干涉，會擋。6 個新站加範本重跑都是 0 筆。
- **舊站**：列在結果的 `unhosted`，只警告。`review/scene-verification.txt` 以 `UNHOSTED` 開頭，終端機以「!」列出。原本的干涉、架設、重合面結果 20 站都沒有改變，耗時也相同。
- 只自轉的件（轉盤）碰到固定件、伸縮件碰到同樣直接掛著的移動件，也照同一條規則分流。
- 怎麼修：先確認是不是真的穿插。承載關係就把移動件掛到**直接承載它的那一段**底下（例如手臂底座掛在地軌群組），不要掛到整台設備的大群組；合理的接觸寫窄的 `allow`。
- 站的工具自己呼叫 `verifyScene` 時要自己傳 `strict: true`（MotorBodyAOI-2nd 的 `verify-arm.mjs` 已補）。

5 個舊站查出來的項目（待修，記在 `PENDING.md`）：

| 站 | 筆數 | 內容 |
|---|---|---|
| ChemicalTankWashing | 46 | AGV 車架與棧板底座互穿 40 mm（38.5～136 s）；其餘是車輪壓過 9 mm 高的地面標線 |
| StatorHeightMeasurement | 30～36（五種情境） | 料盒進下料機時穿過光柵柱、立柱與 HMI，最深 118 mm；逐顆檢測時穿過檢測站立柱 116 mm；台車輪子擦過廢料坑邊緣 19 mm |
| SolarDismantling | 15（兩種情境各 15） | 面板掃過圍籬柱 24 mm；拆下的長框擦過輸送滾筒 32 mm、收集箱側板與導板 |
| WheelHangingAutomaticLine | 4 | 62.7 s 手上的輪框穿過旁邊疊好的輪框 103 mm |
| PlumbingFixtureInspection | 2（鵝頸出水管） | 工件對螢幕框 57 mm、對出料盒薄板 35 mm；鵝頸是彎的，外框偏大，要用實際外形複核 |

## 2026-12-23：core 1.46.0 步驟特寫截圖 `tools/steps.mjs`

評估簡報要有步驟流程與動畫裡的特寫圖。時間、視角與標註位置都從站的排程和場景算，排程改了重跑就好。

- **`core/tools/steps.mjs <站>`**：照站的 `deck-steps.json` 逐步拍乾淨的 3D 畫面（只留畫布，沒有側欄、工具列、播放列、相機子畫面與標籤），輸出在站的 `docs/steps/`（只留本機）。`steps.json` 記每一步的時間、步驟長度、重點，以及標註在圖上的比例座標，簡報用它畫可以編輯的引線與文字。設定檔格式見 `core/README.md`「步驟特寫」。
- `--check` 只檢查不寫圖，`--list` 列出站的視角與事件名稱，`--only` 只重拍其中幾步。事件、視角、物件找不到時列出最接近的名稱，結束代碼 1，其他步驟照拍。
- 圖片與 `steps.json` 全部拍完才一起寫入，拍到一半中斷時保留上一次的結果。
- 設定檔可以寫 `branches`（不在主流程裡的組別）與 `note`（總覽頁尾的說明，編號與時間合計由排程算）。
- `stepsSource(站的資料夾)` 算來源雜湊（`web/js/`、`web/machine.json`、`deck-steps.json`），不開瀏覽器就能判斷截圖過期沒有。
- **`ui/stage.js`** 新增 `currentStage()`：頁面上最近一次 `createStage` 的舞台，工具不經過站的程式也拿得到相機與場景。
- 只有新增：各站的外觀與行為不變，沒有重拍全站截圖。20 站都跑過 `--list`，畫布填滿畫面、沒有殘留的介面元素，事件都讀得到。

## 2026-12-23：core 1.45.1 公開網站的軍規站打不開

`twin/collisions.js`（孿生的即時干涉）從 `verify/scene.mjs` 引用 `obb`、`gap`，但 `verify/` 不隨網站發布，公開網站的 MilitaryGradePC 因此 404、整頁載不出來（2026-10-22 起）。本機伺服器有這個檔，所以檢查都沒發現。

- `obb`、`gap` 搬到新的 `geom/obb.js`，內容不變；`verify/scene.mjs` 照樣匯出，站的檢查不用改。
- `check-imports.mjs`（內建檢查 `imports`）把不發布的資料夾當成缺檔：`tools`、`template`、`template-machine`、`verify`、`review` 與各模組的 `test/`。名單 `NODE_ONLY` 在 `tools/dev-only.mjs`，和 `build-site.mjs` 共用。只從編輯器（`edit/`，發布時拿掉）用到的不算。core 自己會發布的頁面（目錄頁、範例頁、光學檢視）也開始查，在 `check.mjs --core-only` 的 `core · imports`。測試在 `tools/test/check-imports.test.mjs`。
- 網頁要用的共用函式不要放在 `verify/`。

## 2026-12-23：core 1.45.0 NACHI SRA166 手臂

新案指定 NACHI 手臂，core 原本沒有這個廠牌，平台的可達、節拍與負載計算都不能用。

- 新增 `models/robots/nachi-sra166.js`：臂長、關節範圍、最高速度、手腕容許力矩與慣量取自型錄 R7201E-3（2024-04）；模型算出的最大伸展、最高、最低與背側範圍和型錄外形圖相差 1.5 mm 以內（`models/test/nachi-sra166.test.mjs`）。型錄的 J3 是前臂對水平面的角度，模型的 `j3` 是相對上臂，連動限位用 `limitHits(q)` 檢查。`j3` 相對上臂的下限（−75°）是假設，外形是示意。
- 新增 `robot/offset-solver.js`：大型六軸手臂的逆解，由 M-710iC 的解算器抽出，加上連動限位。兩支 FANUC 模型暫時沿用自己的一份，換用登記在 `core/REQUESTS.md`。
- `eng.mjs` 支援 `nachi-sra166` 的 `reach`、`motion`、`payload`；`payload` 只算手腕靜態力矩與慣量（可加 `dynamicFactor`），沒有關節扭矩。大型手臂 `reach` 輸出的 `method` 由 `fanuc-solver` 改名 `model-solver`。
- `new-project.mjs`：資料夾已經存在、但裡面只有 `docs/` 時照樣建站，不動使用者先放好的檔案。
- 只有新增：既有站沒有用到新模組，沒有重拍全站截圖。

## 2026-12-23：core 1.44.2 合併繪製 `ui/draw-batch.js`

零件多的站每格要下成千上萬次繪製指令，瓶頸在 CPU，換畫質沒有用。`batchScene(scene)` 把同材質的不透明零件合成 `BatchedMesh` 一次畫完，只影響網頁的畫法，場景、動作與檢查都不變；`?batch=0` 關閉，比對用。寫法見 `core/README.md`「統一寫法」。

- 從 ChemicalTankWashing 的 `web/js/draw-batch.js` 搬來，並改兩點：畫到一半切換 `visible` 會自動跟上（站不用再呼叫 `refresh`，已移除）；零件換回原本的材質後會重新合併。
- 開發機單獨量的高畫質幀率：MilitaryGradePC 現行方案 14.6 → 44.7 fps、v2 46.8 → 94.8；PCB-CopperAssembly 37.6 → 65.7；ChemicalTankWashing 66.9。四種場景共 78 組截圖，合併與不合併逐像素比對，只差邊緣取樣捨入。
- 新增模組，沒有用到的站不受影響。

## 2026-12-23：core 1.44.1 一般新站範本改用外觀加工與畫質分級，舊站分批換新外觀

規格最低的展示電腦量到四站高畫質 44～60 fps，使用者決定其他 16 站分批換成新外觀，一般新站範本也換。

- **`core/template`**：`look: 'workshop'`、`quality: 'auto'`、`dressScene`，主畫面用 `stage.render`（`--machine` 範本本來就是）。已建立的站不受影響。
- **第一批**：WheelHangingAutomaticLine、PlumbingFixtureInspection、StatorHeightMeasurement、RecycleSorter 換成新版展示外殼、外觀加工與畫質分級；場景配置、動作與檢查條件都沒有改。
- **`ui/scene-theme.js`**：給深色地坪設計的淺色標線、文字、透明鈑金，在淺色主題會看不清楚。物件、群組或材質加上 `userData.sceneLight = { color, emissive, opacity }`，淺色主題就換成複製的材質，深色主題不變。`floorText` 沒有底色的文字與 `MAT.mesh` 圍籬網片已內建標記。
- **淺色主題的地坪**保留 `dressScene` 的表面細節（以前換色時會掉）。
- **`viewer-workspace.js`**：`renderCamera` 加 `dark: true`，模擬檢測影像固定用深色場景畫，不跟著網頁主題變亮；修正 2D 影像與 3D 相機切換後，下緣留著上一張影像。
- **`electrical-cabinet.js`**：`setElectricalMode` 只在透視時換外罩材質；以前每次切視角都寫回第一次看到的材質，會蓋掉目前的主題。
- **`shell.css`**：桌面視窗較窄（約 1300 px 以下）、視角按鈕放不下時，視角列可以左右捲；以前最後幾顆在畫面外點不到。
- 已換新外觀的站只有淺色主題會變：SolarDismantling 圍籬網片變淡、地坪恢復細節，DRAM-Inspection 地坪恢復細節。還沒換的 12 站截圖都沒有超過門檻。

## 2026-12-23：core 1.44.0 展示電腦的幀率量測

各站的畫面與檢查結果不變；網址沒有 `?fps` 時不會載入這個功能。

- **`?fps=1`**（`ui/fps-bench.js`，由 `exposeSim` 載入）：自動播放，依序量高、中、低三個畫質級別的平均幀率與最慢 5% 的一格，最後列表並可複製。`&sites=甲站,乙站` 量完自動換下一站。量測時畫質級別固定，每一級都從頭播同一段動作。
- **`export.mjs <專案…> --measure`**：多站合成一個壓縮檔，附 `measure.cmd`；拿到展示電腦上解壓縮、雙擊就會量，不用安裝軟體，也不用先發布網站。
- **`stage.setQuality(級別)`**：切換畫質級別（沒有開畫質分級的站不做事）。

## 2026-12-23：core 1.43.2 三個舊站試用新外殼、外觀加工與畫質分級

使用者選「先挑 2～3 站試」：SolarDismantling、DRAM-Inspection、WorkpieceMeasurement 改用新版展示外殼、`dressScene` 的 `workshop` 外觀與 `quality: 'auto'`。其他舊站沒有套用，畫面不變。三站的場景配置、動作與檢查條件都沒有改。

- **`ui/post.js`**：接觸陰影的半徑在畫面上不到 6 像素時淡出、不到 2 像素不畫（把地坪掠射的壓扁也算進去）。以前大地坪遠處會多一條灰帶，地平線會有一條細線。
- **`ui/shell/shell.css`**：電控檢視面板、接線說明、線材圖例、相機子畫面的來源列改用主題顏色；以前在淺色主題仍是深色。
- **效能**（開發機，前 → 後）：手機模擬 7.7 → 10.4、14 → 22.8、18.7 → 23.9 fps（手機自動用 `low`）。桌面播放約 48～58 → 42～46、99 → 95、99 → 99 fps；桌面最多三角面增加約 26%～49%，draw call 幾乎不變。

## 2026-12-23：core 1.43.1 設計資料的錯誤說明

各站的畫面與檢查結果不變。

- **編譯**：建立零件時程式出錯（例如站內 `local:` 零件只認得原本的項目，卻多加一台），以前直接當掉、只有一句程式錯誤；現在丟 `MachineError`，寫明是哪個項目與零件。
- **`machine-eval.mjs --models`**：多回傳可以新增的共用模型與參數名稱，一句話改設計（W36）用它告訴代理有哪些模型可加。

## 2026-12-23：core 1.43.0 設計資料與檢查的修正（平台升級收尾審查）

只影響設計寫在 `machine.json` 的站；手寫 `project.js` 的站檢查結果與畫面不變。

- **`scene` 檢查**：設計資料裡直接放在場景頂層、會移動的項目互相穿插時，以前會被當成「裝在同一個底座上」而放行，現在會列出來。舊站頂層移動件的同樣情況沒有改（會改變既有結果），記在 `PENDING.md`。
- **`bom` 檢查**：既有設備與工件（`existing`、`work`）不列成本表；裝在它們上面的新設備仍然會列。
- **編譯**：交接目標走到時已經轉開（超過 0.5°）會列為做不到；步驟沒寫狀態名稱時，編譯、電控、換手三處用同一個規則（`schema.js` 的 `stateOf`）。
- **電控**：軸沒寫起點（`state`）時，行程只算到動作的目標值並提醒補上，不當成從 0 開始（`axesOf` 帶 `startUnknown`）。
- **固定格式**：`formatMachine` 對 `state`、`drives` 也依欄位名稱排序，復原後逐字相同。已有的 `machine.json` 下次存檔時，這兩欄的順序可能改變，內容不變。
- **修改紀錄**：`rebasePatch` 會換算「加在第幾個」；換算不出來列為衝突。要換算別人刪掉的項目，傳入的紀錄要帶 `inverse`。`diffMachine` 先刪再加，換了型別的項目不再撞代號。新增 `applyOne`。
- **編輯器**：方向鍵微調還沒存就點同一台設備、按 R 或離開 3D 時會先存；Ctrl+Z 先取消微調。
- **光學方案比對** `opticsDiff`：編號與檢測條件都相同時，再比光源種類、焦距、光源尺寸與光源位置。
- `machine-eval.mjs` 的結果多了 `wired`（有沒有做電控）；`check.mjs --only engineering` 包含 `edit/` 的測試；`new-project.mjs --machine` 的設計資料代號用專案名稱。

## 2026-12-23：core 1.42.0 光學方案寫進設計資料（平台升級 W23）

- 新增 `core/machine/optics.js`：把選用的光學方案轉成 `items`（相機、光源）與 `optics`，並比對兩邊是不是同一組元件。說明在 `core/machine/README.md`「光學方案」。
- `optics` 的 `lens`、`light` 除了 `items` 的 id，也可以寫元件編號；那個編號要列在相機項目的 `parts`。原有的資料不用改。
- 四種光源模型在設計資料裡多一個介面埠 `light`（出光面）；`bar-light` 的 `mount` 改在外殼背面（原本是外殼中心）。目前沒有站用到。
- `machine-eval.mjs` 的結果多了 `ports`：不會動、朝上的介面埠，可以當檢測面。
- **修正**：`bom` 檢查會漏算裝在另一個共用模型上的設備（例如裝在輸送帶上的相機），因為被當成那個模型裡的零件。設計資料的項目現在各自算一項；手寫 `project.js` 的站結果不變。

## 2026-12-23：core 1.41.0 光學材質與偏光片（平台升級 W20、W22）

`core/optics/lighting.js` 的 `MATERIALS` 加「車削鋁」「噴砂面」；光源加 `polarized`（偏光片：鏡面反光約剩 2%、漫射約一半）。其他材質與沒有偏光片時的結果不變，各站不用改。光線追蹤本身在根目錄 `tools/optics-rt/`（選用），不在 core。

## 2026-12-23：core 1.40.0 主題、編輯外殼與新版展示外殼（平台升級 W30、W37）

- 新增 `core/ui/scene-theme.js`：`applySceneTheme(stage, 'light'｜'dark')` 換背景、霧與地坪（`floor()` 建的），設備與燈光不變；`dark` 是各站原本的樣子。沒有呼叫的站不受影響，目前只有編輯畫面與新版展示外殼使用。
- 編輯器放在 3D工作室裡時，站自己的面板、播放列、相機小窗都收起來，畫布占滿；時間、視角改由 3D工作室操作。訊息多了 `time`、`view`，`load` 多了 `theme`，`ready` 回報多了 `views` 與 `timeline`（`core/edit/protocol.js`）。
- 新增 `core/ui/shell/`（`boot.js`、`shell.css`、`shell.js`）：新版展示外殼，淺色／深色兩個主題（預設跟隨系統，工具列可切換），版面骨架與精簡版面沿用原本的。兩種新站範本與 MotorBodyAOI-1st 改用；其他舊站保留原本的介面，要換時照 `core/README.md`「新版展示外殼」。
- 自動截圖（`shots.mjs`、`snap.mjs`、`ui-check.mjs`）的網址加 `theme=light`，截圖固定用淺色；錄影與離線主圖維持原本的深色背景。
- 沒有改用新外殼的站，畫面、場景、動作都不變。

## 2026-12-23：core 1.39.0 參數即時預覽、試算與差異（平台升級 W35）

- 編輯器：改共用模型的尺寸參數時只重建那一台（`preview` 訊息的 `params`）；站內自有零件要標 `live: true` 才即時預覽，沒標的存檔後重新載入才更新。
- 新增 `core/tools/machine-eval.mjs`：用另一份設計資料試算節拍、做不到的動作、空間檢核、成本表品項與電控漏接，不改站的檔案。
- `core/machine/patch.js` 新增 `diffMachine(a, b)`（兩份設計的差異寫成修改紀錄）；新增 `core/machine/describe.js`（修改紀錄轉成看得懂的說明）。
- `compileMachine` 的回傳多了 `registry`。各站的場景、動作都不變。

## 2026-12-23：core 1.38.0 給 AutoSequence 的骨架（平台升級 W44）

- 新增 `core/machine/handover.js` 與 `core/tools/autosequence.mjs`：由 `machine.json` 輸出設備與點位、設計建議值、動作順序三個檔案。說明在 `core/machine/README.md`「給 AutoSequence 的骨架」。
- `core/machine/schema.js`：`io` 可以寫 `sensor`、`drives`；`drives` 多了 `rotary-servo`（旋轉伺服）。原有的資料不用改。
- 各站的場景、動作都不變。

## 2026-12-23：core 1.37.0 設計資料產生電控與成本表（平台升級 W42）

- `core/machine/schema.js`：新增清單 `devices`（電控裝置）、`links`（接線）；`items` 可以寫 `existing`、`bom`、`parts`、`drives`；`io` 可以寫 `device`、`to`、`circuit`、`terminal`、`wire`、`existing`。原有的資料不用改。
- 新增 `core/machine/electrical.js`：電路圖資料、成本表的品項與數量、漏接檢查。說明在 `core/machine/README.md`「電控與成本表」。
- 有 `devices` 的站，3D工作室的電路圖與 I/O 表改由設計資料產生，圖面只畫設計裡有的元件（以前固定會畫 K1、GC1、PS1）；沒有的站照舊用 `segment2.json`，圖面不變。
- 各站的場景、動作都不變。

## 2026-12-23：core 1.36.0 元件庫拖曳與吸附、設計資料的新站範本（平台升級 W33）

- `core/edit`：新增設備（預覽物件跟著指標走，放下時寫成一筆 `add`）、轉 90°、刪除；吸附依序是輸送出入口 → 台面、法蘭或地面 → 對齊線 → 10 mm 格線，Alt 暫停。
- `core/machine/registry.js`：`belt-conveyor`、`conveyor` 的 `in`／`out` 埠改在機身兩端外 5 mm（之前在滾筒中心，兩段對接會重疊 84 mm）；`edge-belt-conveyor`、`v-roller-conveyor` 補上出入口。現有的站沒有用到這些埠，場景不變。
- 新增 `core/template-machine/`：`node core/tools/new-project.mjs <資料夾> "<標題>" --machine` 建立設備寫在 `machine.json` 的空站。不加 `--machine` 和以前相同。

## 2026-12-23：core 1.35.0 網頁編輯器（平台升級 W32）

- 新增 `core/edit/`：`editor.js`（網頁裡點選、拖曳、方向鍵移動設備）、`placement.js`（位置計算與吸附）、`protocol.js`（和 3D工作室之間的訊息）。說明在 `core/machine/README.md`「在網頁上編輯」。
- `core/edit/` 只在開發時用，不隨網站發布：`core/tools/dev-only.mjs` 在 `build-site.mjs`、`export-html.mjs` 把 `import('@core/edit/…')` 換成 `Promise.resolve(null)`；用靜態 import 會讓建置失敗。
- 各站的畫面、動作與檢查結果都不變；只有加上 `?edit=1` 的站會載入。目前是 MotorBodyAOI-1st。

## 2026-12-23：core 1.34.0 離線主圖

平台升級 W13。只新增工具，網站與各站畫面不變。

- **`core/tools/hero.mjs <站> [--view] [--t] [--size] [--samples] [--studio]`**：用光線追蹤把網頁的同一個視角、同一個時間輸出成靜態圖（提案封面、簡報用），輸出在 `TEMP/hero/`。`--studio` 換成淺色地面與背景。線條、標籤與相機光錐不畫。
- **可以重出**：取樣順序與亂數種子固定；開發機上同樣設定重跑，不同的像素少於 0.01%。圖檔的文字區塊與旁邊的 `.json` 記錄設計版本（`machine.json` 或 `project.js` 的雜湊）、提交編號與全部設定。
- **時間**：開發機（RTX 5090 Laptop）1280 × 720、80 個取樣約 8～26 秒；1920 × 1080、500 個取樣約 95 秒。
- **函式庫**：three-gpu-pathtracer 0.0.28＋three-mesh-bvh 0.10.1（都是 MIT），放在 `core/tools/hero/vendor/`，不發布。改動與原因寫在該資料夾的 README。
- **`openBrowser({ angle })`**（`core/tools/cdp.mjs`）：可以指定顯示卡介面。光線追蹤的著色器用 Direct3D 編譯要二十幾秒，用 Vulkan 只要一兩秒；沒有 Vulkan 時自動退回。

## 2026-12-23：core 1.33.0 外觀加工（倒角、表面細節、廠房環境光）

平台升級 W11。沒有使用的站畫面不變。

- **`dressScene(scene, { bevel })`**（`core/ui/dress.js`）：站的 `main.js` 在場景建好之後呼叫一次。方塊與圓柱換成外框尺寸相同、稜線有倒角的版本（預設 0.8 mm，太薄的零件自動縮小），並依材質加上六種表面細節（鋁、深色陽極鋁、不鏽鋼、烤漆、壓克力、環氧地坪）。`project.js` 不呼叫，所以檢查、干涉與 CAD 用的仍是原本的場景。
- **`look: 'workshop'`**：深色背景＋廠房長條燈的環境光（`core/ui/plant-environment.js`），曝光與燈光配合調低，白色零件不再過曝。
- **和開發書不同的地方**：表面細節由程式算出來，沒有外部貼圖，所以沒有授權紀錄與下載量的問題（原訂上限 8 MB）。倒角方塊的頂點數和原本一樣，每格時間量不出差別，所以沒有做「遠看換無倒角版」。
- **比對**：網址 `?dress=0` 會連同燈光退回原本的樣子，和 1.32.0 逐像素相同。
- **試點**：只有 MotorBodyAOI-1st 使用，外觀待使用者認可。

## 2026-12-23：core 1.32.0 接觸陰影與畫質分級

平台升級 W10。沒填 `quality` 的站畫面不變（19 站截圖 0 張超過門檻）。

- **`createStage({ quality, ao })`**（`core/ui/post.js`）：不透明件先畫、乘上接觸陰影，最後畫透明件與線條，所以相機光錐和玻璃不會變黑。接觸陰影關掉時（`?ao=0`）和原本的畫面逐像素相同。
- **對數深度可以一起用**：把 GTAO 著色器「深度還原成位置」的公式換成對數版，不必關對數深度，大場景也能用。
- **和開發書不同的地方**：沒有用 EffectComposer、SMAA。中間畫布用和螢幕相同的 4 倍多重取樣，細線與鋁擠溝槽才不會糊；three.js 內建的降噪會留下細沙狀雜點，改用對齊雜訊磚的 5 × 5 平均。因此 vendor 只多一個 `GTAOShader.js`。
- **`workspace.renderOverview(renderer, scene, draw)`**：第三個參數可以換成 `stage.render`。
- **試點**：MotorBodyAOI-1st 用 `quality: 'auto'`；開發機（RTX 5090 Laptop）每格 2.6 → 3.4 ms。其他電腦還沒量。

## 2026-12-22：core 1.31.0 設計資料編譯成場景與動作

平台升級 W08。既有各站的畫面與節拍不變。

- **`core/machine/compile.js`**：`compileMachine(machine, { scene, recipe, local, extend, strict })` 回傳專案介面。說明與限制在 `core/machine/README.md`，範例在 `core/examples/machine/`。
- **格式新增**（`format` 仍是 1；還沒有站使用，不需要轉換）：項目類型 `work`、項目的 `state`；`stations`、`recipes`（`start`：配方開始時不同的安裝位置與狀態）；步驟的 `recipe`、`station`、`speed`、`accel`、`carry`、`to.state`、`posture.shoulder`。`lin` 與 `axis` 現在必填 `speed`。
- **編譯時擋下**：到不了、超速、夾不到、走到時目標已移開、快換對接沒對齊（0.5 mm、0.5°）。沒寫 `label` 的步驟照樣執行，但不列在播放器。
- **試點**：MotorBodyAOI-1st 的設備與動作都改由 `machine.json` 描述；原本每次載入要規劃 9～16 s，現在編譯不到 0.4 s。
- **`core/modules/contract.js`**：介面埠種類新增 `tool`、`tcp`、`belt`；埠可以帶 `on`，動作可以帶 `set`。
- **`core/robot/motion.js`**：新增 `chainPath`（沿一串關節點連續走過去，不在子點停頓）。
- `denso-hsr065` 的 `create()` 多回傳 `arm`，和其他手臂一致。
- **`buildMachine`**：只建零件、不排動作，給動作還在站內程式的站用。
- **檢查**：新增 core 層的 `machine`；測試 `core/machine/test/compile.test.mjs`。
- **`scene` 檢查以設備項目為單位**：由設計資料建立的零件（`userData.machineItem`）以最近的項目當一台設備，掛在同一個母體的兩台設備重疊也會報。沒有用設計資料的站不受影響。

## 2026-12-22：core 1.30.0 HSR065 原廠最高速度、`motion` 的製程時間與發布開關

- **`denso-hsr065`**：`RATING.max` 由假設值換成型錄值——J1 378 → **450**、J2 699 → **785**、T 2406 → **2500** °/s、Z 1700 → **2300** mm/s（Z 行程 200）；`basis` 改成 `catalog`。出處是 DENSO Robotics General Product Catalogue 2024，歐洲版與 2017 年 HSR 單張型錄的速度相同。`HSR065.speed`（＝`RATING.plan`）沒有改，用它排時間的站節拍不變。
  - J1 可動範圍 ±130° 再次確認（2024 型錄）；2017 單張型錄的規格表寫 ±155°，以新版為準。
- **`verify.motion.clock`**：播放有快轉、慢動作或凍結的站，給 `clock(t, 手臂名稱)` 回傳製程時間，速度依它換算。沒給時照舊當成實時播放。1.29.0 對 StatorHeightMeasurement「逐顆」第二支手臂報的約 5,300% 是約 20 倍快轉造成的，實際約 260%。
- **`project.json` 的 `gates`**：`["motion"]` 時 `motion` 有任何警告就不通過（`check.mjs`、PR 與發布都會擋）。新站範本預設開；舊站沒有這一欄，維持只警告。`structure` 檢查會擋掉不認得的名稱。
- **移除 `useLegacyHSR065()`**：DRAM-Inspection、RecycleSorter、StatorHeightMeasurement 都換成官方尺寸（375＋275、J1 ±130°、J2 ±150°）。站內還在呼叫的會 import 失敗，拿掉那行、重新檢查可達與干涉。
- 四站依最高速度的 70% 重排手臂時間，並開 `gates: ["motion"]`（使用者拍板，見 `core/DECISIONS.md`）；畫面是刻意改變：
  - StatorHeightMeasurement：下料機底座轉 90°；下料每顆由手填 1.52 s 改成平均約 2.2 s（最久 2.6 s，仍小於 3.33 s）；逐顆量測改梯形加減速，2.6 → 2.84 s（雷射）、2.4 → 2.63 s（視覺）。第一顆起點 25 mm 的跳動一併修掉。
  - RecycleSorter：底座轉 180°、A 帶投放點外移 50 mm；混合料流 1.57 → 1.53 s／瓶（70%）；同類連抓 1.40 s 改用 90%，註明是短時能力。
  - TeflonWelding C 案：手臂每個動作都不超過 70%，總長 332.9 → 378.7 s；肘部管束走線外移 8 mm（原本會被上臂與前臂夾到）。A、A2、B 案不變。
  - DRAM-Inspection：底面線雷射站與 NG 盒各移 15、5 mm，複檢移動途中第二臂多摺 12° 避開料盤立柱；總長 121.6 → 121.3 s。
- 測試：`core/verify/test/motion.test.mjs` 增加製程時間與開關。

## 2026-12-22：core 1.29.0 手臂最高速度與規劃速度分開、設計資料的格式

平台升級第一批（W01、W02、W07；拍板在 `core/DECISIONS.md`）。各站的畫面與節拍不變。

- **手臂速度（W01）**：以前只有 `RATING.speed`，內容其實是排程用的較低速度（多半是最高速度的 50%），`motion` 檢查卻把它當成額定速度，誤報了 MotorBodyAOI-1st、MilitaryGradePC、PlumbingFixtureInspection 與 TeflonWelding 的 A、A2、B 案。
  - `robot/motion.js` 新增 `armRating({ max, plan, basis, source })`。六支手臂的 `RATING` 改有 `max`（最高速度）、`plan`（規劃速度）、`basis`（`catalog` 型錄、`assumed` 假設）、`source`；`RATING.speed` 仍等於 `plan`，各站排程結果不變。
  - 依據是型錄的有 VS-068、VM-60B1；HSR065、COBOTTA PRO 900、兩支 FANUC 仍是假設或概略值。
  - `tagArm` 改收 `rating`；仍可只給 `speed`，那時當成最高速度。
- **`verify/motion.mjs`**：改用最高速度判定。快的地方加密 10 倍取樣，0.1 s 左右的短動作不再低估。「跳動」改成「姿態跳換」：把間隔縮到約 0.02 ms 位移仍不縮小才算，超速很多倍的連續動作一律列為超速。原本的 `verify.motion.jump` 取消（沒有站使用）。
  - `review/motion-checks.json` 的 `ratio` 改成對最高速度的比例，各手臂多了 `basis`。
  - 目前還有警告的站：StatorHeightMeasurement、RecycleSorter、TeflonWelding C 案（W03～W05 處理）。
- **DRAM-Inspection（W02）**：直線段播放時才逆解，讀到的肘向是排程結束後的值，部分直線段以鏡像姿態播放（J2 −120.7°→+120.7°）。改成每段記住排程當下的肘向；節拍不變，掃描與擦拭時的手臂姿態會和以前不同。
- **設計資料（W07）**：新增 `core/machine/`（`schema.js`、`patch.js`、說明 `README.md`）。還沒有站使用。
- 測試：`core/verify/test/motion.test.mjs`、`core/machine/test/machine.test.mjs`，已加進 `engineering`。

## 2026-12-20：core 1.28.3 無頭 Chrome 的暫存設定檔確實刪除

- `tools/cdp.mjs`：`close()` 原本 `kill` 後等 300 ms 就刪設定檔，Windows 上 Chrome 的子行程還鎖著檔案，刪除失敗又被吞掉，暫存資料夾累積了 42 個 `core-cdp-*`（262 MB）。改成等行程結束（最多 3 s）再刪，刪除帶重試；啟動失敗（含 `--no-sandbox` 重試前那一次）的設定檔也刪掉；`openBrowser` 啟動時順便清掉 12 小時以前、已經沒人用的舊設定檔。截圖與參數都不變。

## 2026-12-20：core 1.28.2 沙箱裡的無頭 Chrome

- `tools/cdp.mjs`（`snap`、`shots`、`ui-check`、`perf-check`、`export --html` 共用）：受限權杖的沙箱（Codex 的 `workspace-write`）裡，Chrome 的 GPU 與渲染行程會以 `STATUS_ACCESS_DENIED` 結束——GPU 先掛時 Chrome 整個關掉（「Chrome 啟動後立刻結束」），渲染行程掛時 DevTools 連線中斷。3D工作室第二段的 Codex 代理因此每次 `snap` 都失敗，只能等 app 截圖。
  - 環境變數 `CDP_NO_SANDBOX=1` 時一開始就帶 `--no-sandbox`（3D工作室的 Codex 介面卡會設定）；沒設定但啟動後立刻結束時帶 `--no-sandbox` 重試一次。只加 `--disable-gpu-sandbox` 不夠（實測渲染行程仍會掛）。
  - 實測：`codex sandbox` 裡拍 RecycleSorter 的 iso，和一般環境拍的逐像素相同。一般環境不帶這個參數，截圖回歸不受影響。

## 2026-12-20：core 1.28.1 檢查彙總檔寫不出來不影響結束碼、worktree 內的結構檢查

- `check.mjs` 的彙總檔（`TEMP/check-quick.json`／`check-full.json`）：本庫模式從站資料夾啟動的受限代理（Codex `workspace-write`）寫不到根目錄 `TEMP/`，之前檢查全過仍因 EPERM 以 1 結束（BarrelLidProcessing 的代理只好在站裡寫轉接工具）。現在只查一站時寫不進根目錄就改寫到該站的 `TEMP/`，都寫不出來只警告，結束碼只看檢查結果。
- `check-structure.mjs` 檢查 `docs/` 有沒有被忽略時不繼承 `GIT_DIR` 等變數：pre-commit 在 git worktree 裡執行時 `GIT_DIR` 是絕對路徑，git 會把站資料夾當成工作樹根目錄而誤報（1.28.0 提交時發現，同一個提交修好）。
- 沒有 API 與外觀改變，各站不用重新驗證。

## 2026-12-20：core 1.28.0 IK 連續旋轉軸、相機與標準件自動標 coreModel

BarrelLidProcessing（3D工作室真代理建的站）登記的 9 筆 core 需求中，先做通用的兩項（2026-12-20 選項對話）。

- **IK 的連續旋轉軸（`robot/kinematics.js`）**：
  - `ik.solve(tcp, target, quat, iters, { near })`：`near` 是 `{ jN: rad }`，解完把有給的軸平移整數圈（姿態完全相同），挑限位內最接近 `near` 的一組。環焊每道約 380°、J6 累積超過 ±180° 時，用上一點的關節角當 `near`，下一點就不會跳一圈。
  - 同一套邏輯匯出 `unwrapToward(q, ref, limitsDeg)`，給站的排程規劃直接用（之前 BarrelLidProcessing 的 `solveFree` 先折回 J6 再加回，Fanuc M-710iC 模型內部也有一份）。
  - 沒給 `near` 時行為不變，各站雜湊與截圖不變。
- **相機與標準件自動標 `userData.coreModel`**：`models/camera.js` 的 `create()`、`models/hardware.js` 的 `motor`／`sensor`／`foot`／`gauge` 的根群組都標上模型 id（其他模型本來就有）。之前站要自己 `Object.assign(root.userData, { coreModel })`，漏標時 `bom` 檢查看不到它。
  - 影響：用到這幾個模型的站，`bom` 檢查多算到這些物件（RecycleSorter 的相機、TeflonWelding 的馬達；兩站都不是 strict，只警告）。BarrelLidProcessing 原本就手動標，結果相同。
  - TeflonWelding 的 `mergeStatic`（靜態件依材質合併）本來就跳過共用模型，馬達現在被認成共用模型而不合併：每台馬達多 9 個獨立網格（四個變體 +9／+18／+9／+9 個物件，review 的 `determinism`、`scene-verification` 已更新），外觀與走線五金完全相同（`scene-dump --diff` 確認）。其他站沒有這種合併寫法。
- 測試：`core/robot/test/kinematics.test.mjs`、`core/models/test/core-model-tag.test.mjs`（`engineering` 會跑）。
- 驗證：全站（20 站）桌面截圖 0 張超過門檻；core 本身檢查全過；RecycleSorter、TeflonWelding 快速檢查全過。

## 2026-12-20：core 1.27.0 物理補強（B5 示範站提出的需求）

B5 物理示範站（StatorHeightMeasurement、SolarDismantling、TeflonWelding）在站內暫代、登記在 `core/REQUESTS.md` 的需求，收進 core 後三站改用。各站的雜湊不變。

- **剛體（`physics/physics.js`）**：
  - `bake(spec)` 開放 `lengthUnit`（Rapier 的長度單位，公尺）與 `prediction`（接觸預測距離，mm）。預設下預測距離 20 mm：窄通道會產生假接觸，只平移的滑動接觸會一直沿用舊接觸點。之前兩站改寫 `R.World.prototype` 的 `timestep` setter 暫代，屬於全域副作用。
  - 複合形狀 `shape: 'compound'`、`parts: [{ shape, size, pos, rot }]`：statics、items、drops 都能用，顯示時每個部分一個網格。凸包沒有做，T 形、L 形用複合形狀就夠。
  - `frictionCombine`（`average`｜`min`｜`max`｜`multiply`）。
  - drops 的 `angularVelocity`（度/s）。
  - `bodySampler(baked, id)`：單一物體取樣，之前 Stator 站內有一份。
  - `createPhysicsView(b, { lift })`：顯示上抬，避免和接觸面閃爍。Solar 的隨時間漸增上抬仍留在站內。
  - **`stats.maxPenetration` 的定義改變**：接觸兩邊都要已經慢下來至少 0.1 s 才算，條件是線速 < 50 mm/s 且角速 < 0.5 rad/s；固定物與 kinematic 一律算靜止。撞擊轉折點、旋轉中沿用的舊接觸點不再算進去。只是統計，雜湊不變；用到物理的站，`physics` 檢查的 `rest` 數字會變小（Stator 1.317 → 0.134、轉子 4.223 → 1.447，Solar、RecycleSorter 不變）。
  - 說明補上已知行為：支撐從靜止物體下方抽走時，Rapier 會沿用舊接觸點。
- **分析（`physics/analysis.js`）**：
  - `pileStats` 的堆高改用依姿態算出的 y 方向半高，之前用最大邊長的一半。core 範例的料箱檢查照常通過。
  - 新增 `yHalfExtent(item, quat)`，涵蓋方塊、圓柱、球、複合形狀。Solar 的 `halfHeight` 改用它。
- **線材（`physics/rope.js`）**：
  - 新碰撞體：`capsule`（`a`、`b`、`r`，手臂連桿）與 `tube`（容器內壁，把線留在內側）。
  - 會動的碰撞體：`pos`、`rot`、`a`、`b` 可以是 `t => 值`。
  - `minBendRadius`：不等式約束，以迭代近似。
  - `ropeStats` 加 `spans`（相鄰錨點之間各段的下垂）與 `minBendRadius`（`{ r, t, node }`）。
  - 說明補上兩點：damping 是絕對速度衰減；碰撞只看節點，碰撞體直徑要大於節點間距。
  - `createRopeView` 的網格改標 `userData.deforming`，之前是 `cable: true`。
- **全場檢查（`verify/scene.mjs`）**：
  - 祖先有 `userData.deforming` 的網格不比對（t=0 的形狀不代表之後），結果多一個 `deforming` 數量，scope 也會註明。
  - 線材端點規則遇到沒有 `points` 的 `cable` 標記時不再拋錯。
  - 重合面（閃爍）檢查和動態干涉一樣，認得導軌 `userData.guide`／`on` 配對。
- **各站改用**：
  - Stator：spec 的 `lengthUnit: 0.02`、core 的 `bodySampler`。
  - Solar：spec 的 `prediction: 2`、`bake`、`yHalfExtent`。
  - Teflon：拿掉 `verify.skip` 裡跳過軟管的條件。
  - 三站物理雜湊與 review 的 hash 相同。
- 測試：`core/physics/test/physics-1-27.test.mjs`，已加進 `engineering`。
- 全站桌面截圖 0 張超過門檻。只改物理的站，`coreVersion` 照常在下一次驗證時更新。

## 2026-12-19：core 1.26.0 機構模組的契約與基礎設施（3D工作室內部產品化 D1）

內部產品化（`studio/PLAN-productization.md` 3.6）的 D1：在元件（`core/models`）之上加一層機構模組，對應公司真實的機構設計。這一版只有契約與基礎設施，**還沒有登記任何模組**（第一批在 D2 從 MotorBodyAOI-1st、MotorBodyAOI-2nd、DRAM-Inspection 萃取）。拍板：模組幾何做到「包絡加外觀細節」（2026-12-19）。

- **`core/modules/`（新）**：`index.js` 的 `MODULES`（目前空）；`contract.js` 是契約與工具：
  - 模組檔案輸出 `{ meta, create(params) → inst }`。`meta` 比模型多 `maturity`（`MATURITY` 四級 M0～M3：成本等級與對客戶的說法）、`source`（萃取自哪幾站）、`series`（真實設計有的規格系列）、`limits`、`designChangeDays`、`verify.allow`（模組內部已驗證的接觸）。
  - `inst` 除了 `root`、`set`，還有 `ports`（介面埠：取放點、輸送入出口、安裝面、佔地、維修空間）、`actions`（命名動作，時間用 `action()` 由行程與速度算，沿用 `robot/motion.js`）、`bom`（市購件、加工件、工時；`moduleBom()` 在超出規格系列時補設計工時）、`electrical`（軸、DI／DO、氣缸、安全元件）。
  - `tagModule(root, meta, params)` 標記根群組：`userData.coreModule`、`coreModuleParams`、`maturity`，超出規格系列時 `designChange`；`seriesCheck()` 判定系列；`validateModule()` 檢查契約。
- **`modules` 檢查（core 本身，`core/verify/modules.mjs`，`check.mjs` 不指定專案時跑）**：每個模組用預設參數與每個規格系列的端點建立，查契約、系列判定、決定性（建兩次介面埠、動作、BOM、電控相同）、狀態走完全範圍的干涉與重合面；結果在 `core/review/modules.json`。還沒有模組時照常通過。元件編號是否存在於元件庫等 D3 模組主檔再查。
- **全場檢查**（`verify/scene.mjs`）：模組 `meta.verify.allow` 只在兩個零件屬於同一個模組實例時放行。模組根群組**不是**包裝（模組是一台設備），安裝關係不跳過它。場景裡沒有模組時不加這條，放行清單與結果和原本相同。
- **走線固定面**（`electrical/cable-routing.js`）：模組根群組和模型 root 一樣，直接子網格算線夾固定面，裡面的模型 root 照原規則；其他子群組不往下找。
- **成本表盤點**（`verify/bom.mjs` 的 `sceneInventory`）：以模組為單位，模組根群組算一行（`kind: 'module'`，`model` 是模組 id、`partRef` 是模組主檔的元件編號），模組裡的模型不另外算。模組 id 不能和模型 id 重複（`modules` 檢查會擋）。
- **目錄頁**（`core/catalog/`）：新增「模型／機構模組」分頁，模組顯示成熟度、規格系列（超出時標「需設計變更」）、介面埠、動作時間、BOM 與電控；網址 `#module:<id>`。縮圖工具（studio 的 `renderThumbs`）照舊只拍模型。
- 測試：`core/modules/test/contract.test.mjs`（用測試專用的雙滑塊模組驗證上面各項，含「名稱符合放行規則但不在同一實例的零件照樣報干涉」），已加進 `engineering`。
- 各站沒有用到模組，檢查結果與畫面不變（全站桌面截圖 0 張超過門檻）；`coreVersion` 照常在下一次驗證時更新。

## 2026-12-19：core 1.25.0 工程計算工具、物理適用性（3D工作室內部產品化 B2、B3）

3D工作室內部產品化（`studio/PLAN-productization.md`，拍板在 `core/DECISIONS.md`）的 B2：規劃角色寫可行性分析前先算數字，不再只憑經驗估節拍與可達。

- **`core/tools/eng.mjs`（新）**：`node core/tools/eng.mjs <reach|motion|payload|physics> <輸入.json|-> [--out 結果.json]`，`robots` 列出支援的手臂。JSON 進出、決定性（同一份輸入逐字相同；輸出有 `inputHash`，不含耗時），自己註冊 loader，不必加 `--import`。結束碼：0 通過、1 有不通過的列、2 輸入錯誤。
  - `reach`：DENSO 六軸（VS-068、VM-60B1、COBOTTA PRO 900）用 IK、FANUC（M-710iC、R-2000iC）用模型的解算器（也比姿態誤差 ≤ 1°）、HSR065 與自給 `envelope` 用包絡；輸出各點關節角與超出可動範圍的軸。
  - `motion`：步驟 `ptp`（IK 解出的關節角＋`RATING.speed`×使用率，五次 S 曲線，前一點的解當參考避免翻腕）、`ptpJ`、`lin`、`axis`（梯形）、`wait`，每步秒數與依據、總和與目標比較；計時沿用 `robot/motion.js`。
  - `payload`：手腕負載力矩與慣量（`payloadWrist`）對型錄值，給了 `path` 再沿 PTP 軌跡跑 MuJoCo 逆動力學；目前只有 VS-068 有參數。
  - `physics`：`physics.js` 的 bake spec，函式欄位改成關鍵格（`kinematics`／`grippers` 的 `keys: [{ t, pos, rot }]`），加 `analyze`（flow、settle、landings、pile、slip）。
- 3D工作室用 `vs3d tool …` 轉呼叫；規劃角色把結果放進 `.studio/plan/evidence/`、在 feasibility.json 的 `evidence` 引用，平台核對檔案與工具，匯入時把摘要嵌進資料庫。
- **物理適用性（B3，拍板：新站必填、舊站不補）**：`check.mjs` 跑完在最後列出每站「略過的物理與工程計算」（`physics`、`dynamics`、`solar` 沒宣告而略過的，部分方案略過會註明幾個方案）；結果檔的那幾列多了 `skipped: "all"|"some"`。範本 `project.js` 加了接上 `physics` 與 `verify.dynamics` 的註解；`SITE-RULES.md` 完成定義新增第 10 項「物理適用性表（新站）」（`.studio/plan/physics.json` 七項），原第 10 項改為第 11 項。
- 只新增工具檔、檢查摘要與範本註解，不改任何模組與渲染，各站不需要重新驗證；`coreVersion` 照常在下一次驗證時更新。

## 2026-12-19：core 1.24.0 全庫巡檢的修正、各站模組收進 core、檢查合併行程

使用者 2026-12-19 要求全庫巡檢（選項對話拍板：高＋中全修、低的修明確的；收進 core 前 6 項；不改外觀與節拍的先換）。

- **修正（可能讓站冒出新的檢查結果）**
  - `verify/scene.mjs`：t=0 時隱藏、之後才出現的固定件也做干涉比對（原本只取 t=0 看得到的固定件），靜態候選只算一次並記錄是否同時出現過。ParkingEMS 因此抓到一處真干涉（旗艦型車棚立柱上的逆變器和 AC 充電樁疊 10 mm，逆變器上移 60 mm），另加一條窄 allow（施工期管溝示意帶）；其他 18 站沒有新失敗。
  - `anim/sampling.js`：`sampleTimes` 的間隔不是正數時丟例外（原本會無窮迴圈）。
- **修正（行為不變或只影響錯誤處理）**：`verify/fingerprint.mjs` 事件改用 `time ?? start ?? t`；`tools/cdp.mjs` 改用 `--remote-debugging-port=0`（讀 `DevToolsActivePort`，可以同時開多個瀏覽器）、連線中斷時所有等待中的指令立即失敗、指令逾時 180 s；`verify/run.mjs` 情境名稱打錯時 exit 2（不再寫出空的 review）、`variant` 保留字串；`check.mjs` 參數組合沒對到任何檢查時 exit 2；`twin-hub.mjs` 資料錯誤回 error 並關連線（不再丟例外讓行程結束）；`export-mp4.mjs` 串流錯誤時關閉回應；`anim/sequence.js` 沒有步驟時 `sample()` 回傳初始狀態；`ui/stage.js` 的 `dispose()` 一併釋放 controls、標籤、環境貼圖與 renderer；`verify/dynamics.mjs` 取樣不足 2 點時給檢查列；`robot/payload.js` 先檢查 position；`physics/physics.js` 材質快取 key 加上顏色；`new-project.mjs` 拒絕結尾是空白或句點的資料夾名稱；`build-site.mjs` 不發布任何 `test/` 資料夾；根目錄 `tools/verify-interference.mjs` 的 review 不寫耗時與時間戳。
- **收進 core 的模組**
  - `optics/raycast.js`、`optics/specular.js`、`optics/coverage.js`（`createRaycaster`、`createSpecular`、`createCoverage`）：MotorBodyAOI-1st／2nd 原本逐字相同的複本，兩站改成只接上工件與光學配置的薄殼；`tools/plan.mjs` 重算的 `coverage-data.js`、兩站 `tools/verify.mjs` 都和改前相同。
  - `geom/codec.js`（typed array ⇄ base64，型別取兩種寫法的聯集）：MotorBodyAOI-1st／2nd、PlumbingFixtureInspection 刪掉站內複本。
  - `robot/motion.js`：移動計時（`sCurveTime`、`ptpTime`、`linTime`、`trapezoid`、`trapEase`、`sCurve`）與手臂標記 `tagArm`／`sixAxisReader`；core 六支手臂（`denso-vs068`、`denso-vm60b1`、`denso-cobotta-pro900`、`denso-hsr065`、`fanuc-r2000ic`、`fanuc-m710ic`）匯出 `RATING.speed`（rad/s）並在 root 標 `userData.robot`（`read` 不列舉，clone／JSON 時略過）。站內的計時複本還沒換（會改節拍，見 `PENDING.md`）。
  - `verify/motion.mjs`＋`check.mjs` 內建 `motion`（只警告）：場景裡標記的手臂沿週期每 0.05 s 讀回關節值，峰值速度對額定、超出可動範圍、瞬間跳動；結果 `review/motion-checks.json`（13 站產生）。MotorBodyAOI-1st 兩支手臂多軸峰值約 130～141%、DRAM-Inspection 每情境 3 列，記在 `PENDING.md`。
  - 共用模型 85 → 88：`lights.js` 的低角度環形光 `ringLight`、同軸光 `coaxLight`（WaferInspection 換用，`scene-dump --diff` 4 個情境完全相同，bom 10/10 對上）；`people.js` 的作業員 `operator`（AluminumHydrogen 換用，`scene-dump --diff` 完全相同；root 標 `operatorProxy`、`noBom`）。其他站的人物與光源換用會改外觀，記在 `PENDING.md`。
  - `tools/step-mesh.mjs`（`loadOcct`、`readStep`、`mergeMeshes`、`quantize`、`bounds`、`dropFlyaway`、`meshModule`）：MotorBodyAOI-1st／2nd 的 `import-step.mjs`、PlumbingFixtureInspection 的 `import-cad.mjs` 改用；MB2 本體網格與 MB1 端蓋網格的輸出逐位元相同。
  - 移除根目錄 `tools/geometry-clearance.mjs` 轉接檔（各站改直接引用 `core/verify/clearance.mjs`）；RobotArmPressSSD 的 `self-clearance.mjs` 改用 core 的 `meshBounds`、`separatingGap`；站的檢查腳本改用 `core/verify/dom-stub.mjs`。
- **檢查與 CI**
  - `check.mjs`：layout、solar、bom、dynamics、motion、determinism 在同一個行程依序跑、共用每個情境的場景（`verify/run.mjs` 接受逗號分隔的多項，`@@CHECK`／`@@END` 分段）。19 站的 review 結果和分開跑逐檔相同，這 6 項合計 671 s → 450 s。`--jobs N` 同時跑 N 站（輸出依站緩衝，ui 的 port 依工作序號遞增）。
  - `tools/ci-check.mjs`＋`pages.yml`：只改 `project-site/<站>/` 時只跑那些站、core 本身略過；改到其他地方或手動執行時全部跑。新增 `studio.yml`（Windows、`node --test studio/test/*.test.mjs`）與 `.gitattributes`（文字檔一律 LF，`.cmd`／`.bat`／`.ps1` 用 CRLF）。
- **截圖回歸**：基準是改動前 HEAD（`973abaf`）的 worktree，19 站 218 張桌面截圖，超過門檻 5 張，都在 MotorBodyAOI-1st，逐張看過：差異只在左上的相機小窗——閒置時原本依播放歷史顯示上一台相機，改成只看時間、顯示下一段要拍的相機（本輪巡檢修的「跳播結果與歷史有關」）。ParkingEMS 逆變器上移 60 mm 低於門檻。

## 2026-12-16：core 1.23.1 用戶名稱檢查改為英文整字比對、行內豁免

軍規站收到客戶回覆簡報後，把客戶的英文名、廠區代號與中文名加進本機名單，舊的「不分大小寫子字串」比對在全庫誤判 52 處（three.js 的 `getActive…` 識別字、base64 模型資料、studio 的本機紀錄）。使用者拍板（選項對話）改成整字比對，產品外觀上的品牌字樣保留不改。不影響畫面與場景（沒有截圖回歸）。

- **`core/tools/check-names.mjs`**：全由英文字母、數字組成的名稱改用整字比對（前後不是英文字母或數字才算，仍不分大小寫）；中文等其他名稱維持子字串比對。新增 `matcher(name)` 匯出。
- **行內豁免**：同一行寫了 `names-allow: <原因>` 就不算，原因不得空白。只給使用者拍板保留的內容用（目前只有軍規站產品模型的上蓋 Logo 與底面印刷，AOI 檢測對象）。
- 測試：`studio/test/names.test.mjs` 加整字比對與豁免的案例（用虛構名稱）。
- 各站不必改程式；`coreVersion` 等之後各站驗證時再更新。

## 2026-12-09：core 1.23.0 HSR065 改為 DENSO 官方規格、Z 軸工具線可改穿軸

快門站確認客戶放料配置的手臂行程時，發現 `denso-hsr065` 的臂長與關節範圍和 DENSO 官網規格表不符（[HSR 系列](https://www.densorobotics.com/products/4-axis/hsr-series)，2026-12-09 查核）。使用者拍板「現在修正 core；別站若有不可達或干涉，記進 PENDING，不在這次改別站的配置」。

- **`HSR065`**：臂長 350＋300 → **375＋275**、J1 ±170° → **±130°**、J2 ±145° → **±150°**（Z 200 mm、T ±360° 不變）。J1 座高、法蘭高、外殼尺寸與速度（型錄值的 50%）仍是假設值。前臂固定護套的終點改成跟著前臂長度（止於馬達蓋後緣前 10 mm；舊尺寸算出的座標與原本相同）。目錄頁的 J2 拖拉範圍維持 −140°～120°（基座干涉區）。
- **`useLegacyHSR065()`**（過渡用）：把共用的 `HSR065` 改回舊尺寸。DRAM-Inspection、RecycleSorter、StatorHeightMeasurement 在 import 後呼叫一次，畫面與檢查和 1.22.0 相同（截圖 34 張 0 張超過門檻、快速檢查全過）；RecycleSorter 用官方尺寸時 J1 ±130° 下有取放點解不出 IK。各站用官方規格重新驗證後拿掉這行（待辦在 `PENDING.md`）。
- **`createHSR065({ zCarrier })`**：預設 `true` 照舊在第二臂 +x 側畫 Z 軸拖鏈與回線；`false` 表示工具線穿過中空 Z 軸（DENSO 選配「Stopper with Bearing」保護從軸頂軸承孔穿入的線材），不畫外掛拖鏈，`zHarness` 回傳 `null`。外掛拖鏈往側邊凸出約 140 mm、手臂左右不對稱，靠近外罩的配置要注意。
- 快門站改用官方尺寸與 `zCarrier: false`（截圖 13 張是刻意改變：手臂比例、拿掉外掛拖鏈、節拍 27.97 → 28.17 s 使截圖時間點不同），`coreVersion` 更新為 1.23.0；其他 3 站維持 1.22.0 的驗證紀錄。

## 2026-11-14：core 1.22.0 站實作規範、規格摘要檢查、新站的 strict BOM

使用者拍板（見根目錄 `AGENTS.md`「站實作規範與 3D工作室的存放位置」）：實作一個站的規則只維護一份，不論 VS Code 的 Claude Code、Codex 或 3D工作室的代理都照它。不影響畫面與場景（沒有截圖回歸）。

- **`core/SITE-RULES.md`**（新）：閱讀順序、開工步驟（範圍、不清楚就問、盤點 core 模型、查元件庫）、實作規則、完成定義（10 項）、新站的評估簡報與成本表、各工具的差異。根目錄 `AGENTS.md`、`core/README.md`、範本、studio 的工作區規則、copilot 說明都只連到它。
- **`structure` 檢查**（`core/tools/check-structure.mjs` 的 `specSummaryProblem`）：站 `AGENTS.md` 要有「## 規格摘要」，扣掉範本說明、只指向 README 的行之後至少 40 個字。7 個舊站（酸鹼、化學桶、軍規、PCB、SSD、杯體量測、快門）這次補上規格摘要與已拍板事項。
- **`bom` 檢查的 strict**（`core/verify/bom.mjs`）：`project.json` 有 `"strict": true` 的站，場景與成本表有落差、或本機有平台資料庫卻沒有成本表就不通過；另外提醒還沒產生評估簡報（`docs/assessment/*.pptx`，只提醒）。沒有 `strict` 的舊站照舊只警告，review JSON 也不多欄位。
- **範本**（`core/template/`）：`project.json` 帶 `"strict": true`；`AGENTS.md` 開頭連到 `SITE-RULES.md`。剛建好的站在填好規格摘要前過不了 `structure`（這是刻意的，完成定義第 4 項）。
- 各站不必改程式；`coreVersion` 等之後各站驗證時再更新。

## 2026-11-11：core 1.21.0 孿生改為選配外接、schema 改讀 AutoSequence、聯調回饋 P1～P4

AutoSequence 改以內建物理後端自建數位孿生，SPE 的 `core/twin` 降為選配外接後端、保留並持續維護（使用者拍板，見根目錄 `AGENTS.md`）。只影響孿生路徑；各站的網頁、時間軸與檢查不受影響（MilitaryGradePC 以 `verify-twin` 驗過）。

- **孿生用 schema 改讀 AutoSequence repo 的 `schema/`**（`core/tools/twin-schema.mjs`）：預設位置 `..\AutoSequence\schema`（`--schema-repo`、環境變數 `SPE_AUTOMATION_SCHEMA` 照舊）。lock 檔改成**只鎖協定**：RELEASE（現為 `2.0.0`）與 `schemas/twin-protocol/v2`、`machine-description/v2`、`common/v2` 的 `*.schema.json`（換行統一後的 SHA-256）；AutoSequence 的 commit 只做紀錄。`--write-lock` 不再帶 tag。AutoSequence 新增其他 schema（例如 `twin-model`）或改產生碼不會擋住 SPE；協定或 MD schema 改了才要確認相容後重新鎖。`scripts/setup.ps1` 的檢查一起改。
- **P1**（`core/tools/twin-server.mjs`）：被拒的第二條連線掛 `error` 監聽、送完拒絕訊息即 `destroy()`；佔用中的連線已失效時先釋放；tcp／http 伺服器層級的錯誤只記日誌。修正前對方送 RST 會讓 SPE 行程結束（已用舊版重現）。
- **P2**（`core/twin/binding.js`）：初始狀態改為 PLC 全部 DO OFF 的穩態——單線圈與無電磁閥的致動器一律從 `states[0]`（行程比例 0）開始，不取站的 `initialView()`；雙線圈、軸、機器人照舊。MGPC 的 `act-S0-FORK`、`act-S4-FORK` 的 snapshot n = 0 從伸出變成收回，Hub 的第一批 DO OFF 不再讓它們動。
- **P3**（`core/twin/session.js`）：有 schema 時，cmd／fault 一律驗證（`--validate` 只控制其他訊息），不合的回 non-fatal error、不執行；內建檢查也擋 `vision` 的非字串 `shot`。
- **P4**（`core/twin/session.js`）：即時干涉在格點上檢查時，幾何（各實體的 MD 值與工件持有者）和上次相同就不重算；事件輸出不變，靜止的 idle tick 不再每次整場重算。
- 測試：`core/twin/test/` 70 項（新增 `feedback.test.mjs`、被拒連線 RST、lock 的只鎖協定規則）；換到 AutoSequence/schema 後 0 項略過。範例 transcript 重播 24 行全部合 schema。MGPC 的範例 MD 與 AutoSequence 的同名範例內容相同（只差換行），mdHash 不變。
- 文件：`core/twin/README.md`（定位、schema 來源、MD 欄位擁有權、P1～P4）、`REQUIREMENTS.md`、`README.md`、MGPC 的 `twin/SOURCE.md`。`core/REQUESTS.md` 撤回「由站產生 MD（S4）」：MD 的場景與物理欄位已歸 AutoSequence。

## 2026-11-08：core 1.20.4 REQUESTS 的四個小需求

- `ui/stage.js`：`createStage({ envIntensity })`（預設 1，外觀不變）＋`stage.setEnvIntensity(k)`，用 r187 的 `scene.environmentIntensity` 調整整體環境光（室外大場景陰影不被洗掉、日夜變化），不必逐材質改 `envMapIntensity`。
- `models/drum-200l.js`：`drumJaws(parent, armTo, stroke, { arc = 1.4, segments = 20 })`。ChemicalTankWashing 的窄爪 `narrowJaws` 改用它（30°、8 段，幾何與原本站內畫的相同：scene-dump 完全相同、截圖 0 張超過門檻）。
- `geom/materials.js` 的 `MAT.expandedMesh` 與 `geom/shapes.js` 的 `meshPanel(parent, a, b, { cell = 60, thickness = 6 })`：擴張網護板（菱形網目貼圖、依實際尺寸換算 UV）。RecycleSorter 的 `meshGuard`／`guard` 改用它（scene-dump 相同、截圖 0 張超過門檻）。
- `electrical/electrical-inspector.js` 的「聚焦元件」：鏡頭放在元件正面（元件群組本地 +Z 轉到世界的方向），之前固定在世界 +Z 側。沒有旋轉的元件和之前完全相同；RecycleSorter 拿掉翻到正面的暫代（21 個元件聚焦後鏡頭都在正面）。

## 2026-11-08：core 1.20.3 線材端點接入只放行端點附近

- `verify/scene.mjs` 的線材端點放行（REQUESTS「全場檢查的『線材端點接入』放行範圍太大」）：之前一條線只要一端落在對方外框（放大「半徑＋30 mm」）裡，整對就放行，長線沿線的穿插、兩條線在共用立管裡互相穿過都看不到。改成確定有穿插之後再看位置：端點附近「半徑＋30 mm」以外的取樣點都不在對方體內才放行（`ALLOW` 的規則多一種 `late`，在頂點複核之後判斷）。全站檢查因此多抓到 MilitaryGradePC 1 筆、RecycleSorter 45 筆，都是真的線材重疊或穿過骨架，已在站裡改線路（沒有加 allow）。
- 回歸測試 `physics/test/scene-skip.test.mjs`「線材：一端接進設備照樣放行；同一條線在別處穿過設備要抓到」（舊寫法會漏報）。

## 2026-11-07：core 1.20.2 影片涵蓋範圍、日照的發電量檢查、core 模型小需求

- `movie/movie.js` 的 `.shots.json` 多記 `simulationStart`（製程鏡頭的起點；`?scope=qc` 這種只拍一段的影片不是 0），`tools/movie-export/verify.py` 改成檢查從這裡連續涵蓋到結束；舊輸出沒有這個欄位時用第一個鏡頭並印提醒。定子站 QC 影片因此通過（原本被當成漏拍 0～20.2 s）。
- **光伏共用模型**（`models/pv.js`，原 REQUESTS「太陽能板、光伏支架與組串式變流器的共用模型」）：`pvModule`（鋁框、電池片 DataTexture、背面接線盒）、`pvArray`（吃 core/solar 板片 `{ o, a, b }` 的 InstancedMesh，受光面和日照計算的平行四邊形重合，`update` 給追日）、`stringInverter`（壁掛，`set({ state })` 待機／運轉／故障燈）；支架直接用 core/structure 的 `pvFixedRack`／`pvTracker`，四個都登記到目錄（分類「光伏」）。ParkingEMS、SolarDismantling 的暫代程式可以改用（各站驗證後再換）。
- 範例 `/core/examples/structure/`：地形改走 core/geo 的 DSM 流程（合成一份 TWD97、1 m 像素的高程網格 → `createTerrain`，鋼構、管路、遮陰都用 `heightAt`；和原本的解析地形差 0.1 mm）、電纜槽終點放上組串式變流器；追日改成每列一直線（跟地形走時 R1 的軸承轉折 3.4° 超過 1.5°），清洗水管與電纜槽的路點抬高，範例的 27 項檢查全部通過（之前有 3 項不通過）。
- **截圖回歸的視角清單**（`tools/views.mjs`、`shots.mjs`、`perf-check.mjs`）：解析 `const views` 時跳過註解與字串（之前註解後面的視角會漏掉：ChemicalTankWashing 漏 `label`、ParkingEMS 漏 `charging`）；沒在 `project.json` 指定時改讀頁面上的 `window.sim.views`（TeflonWelding 的 `const VIEWS = plan.views` 之前只拍得到 iso）。這幾站下次跑截圖會多出新視角（基準缺圖），後面視角的取樣時間也可能跟著移位，要重拍基準。
- 快門站加「狀態燈」視角（三色燈在外罩頂後方，原本 11 張截圖都拍不到）。
- **`verify.solar.structure`**：鋼構與日照合成一個站層宣告（鋼構參數＋`solarFrame` 方位取代 `layout`）：板片照鋼構實際算、排距 90% 對照組用同一組參數重算鋼構、`structureChecks` 的列一起列（群組「鋼構｜…」）；發電量的 pdc0 預設用模組的 wp。
- **3D Tiles**（`geo/tiles.js`、`vendor/3d-tiles-renderer` 0.5.3、`vendor/addons` 加 GLTFLoader／BufferGeometryUtils／SkeletonUtils）：`createTiles` 把 ECEF 的 tileset 放進案場座標，剛體轉換或 `exact` 逐頂點精確轉換，`geoidOffset` 處理橢球高與正高的差。範例 `/core/examples/tiles/`（合成資料，`make-tileset.mjs` 產生；標竿穿過建物中央驗證轉換）。壓縮圖磚：`installDecoders` 在 `tiles.manager` 掛上設好 DRACO、KTX2（要給 renderer）、meshopt 解碼器的 GLTFLoader（`createTiles` 的 `decoders` 選項，預設全開；解碼器在 `vendor/addons/`，第一次遇到才載入 wasm）。
- **`scene` 曲面件複核加密**（`verify/scene.mjs`，REQUESTS「scene 干涉檢查的三個盲點」的 (a)）：除了頂點，也沿三角形邊每 20 mm 取點（每個網格最多 1500 點），長方塊穿過圓柱、兩邊都沒有頂點在對方體內的情況也抓得到。(b) 會改 scale 的關節（液面、視管、伸縮件）放行只限直接父群組，不再跳過模型根群組往上找（之前儲槽的視管會對整個儲槽區放行）；(c) 新增 `verify.compareFixed(a, b, ctx)`，站可以指定同模組同工位的固定件也要比（預設照舊不比）。曲面件複核先用對方的包圍盒過濾取樣點，射線判定只做盒內的點。
- 沿邊取樣在全站完整檢查抓到的既有問題（都是真的幾何問題，沒有加 allow）：RecycleSorter 站的纜線走在地面線槽的 1 mm 中央隔板上（改走電源／訊號半邊）、E5 幹線穿過 HMI 安裝板（改從骨架內側接到 HMI 背面）；ParkingEMS 車棚落水管切進柱腳板（基礎墩內放不下直管，改成柱腳板上方 45° 偏移彎）；StatorHeightMeasurement 整盒品檢站的夾持墊壓過鐵盒側面的流水號標籤（標籤改貼南側長邊）；core 的 VM-60B1 前臂端蓋（見上）。
- `geom/shapes.js` 加 `hasDom()`：貼紙、模型標籤（`decal`、`visionCamera` 的 label、`indicators` 的面板文字、200 L 桶的標籤）改成呼叫當下判斷有沒有 `document`（檢查腳本先 import 模型、之後才補 document 時，之前不會建立）。`HAS_DOM` 常數保留給站裡既有的寫法。
- REQUESTS 的「模型提供 `cableHost` 選項」評估後不做（2026-11-08，使用者授權依建議）：要逐一改 85 個模型的建立函式，站裡一行 `root.userData.cableHost = false` 就有同樣效果。
- `models/robots/denso-vm60b1.js` 前臂端蓋半徑 56 → 49：沿邊取樣後模型目錄抓到 J5 彎到 ±120° 限位時腕部方塊切進端蓋約 2.5 mm（只取頂點時看不到）。MilitaryGradePC、PlumbingFixtureInspection 的端蓋外觀稍小。
- `codeReader` 機身預設名稱改成 `reader body`（之前沿用共用組裝的 `camera body`；各站沒有用這個名稱判斷的規則）。
- `conveyor` 的 `frame.skip: [[中心, 半寬]…]`：側樑在插入的模組處斷開。化學桶的立放輸送改用它（之前 `frame: false`＋站內自己畫兩段）。
- `physics/fluid.js` 的 `sleep`（選用，預設關、既有烘焙的雜湊不變）：注入結束、碰撞面不動、格間位移夠小一段時間後停止模擬，之後的格沿用停下時的狀態（`stats.sleptAt`）。
- `physics/collide.js`：圓桶壁（`annulus`）與圓柱上下面加連續碰撞：一個子步整個穿過壁或底板的快粒子推回上一步那一側（之前 1/60 s、3 m/s 往 2 mm 壁噴會有四分之一漏出桶外）。依上一步在壁中心哪一側判斷，已經被擠進壁裡一點的粒子也算。布料、流體用到 `drum`／`cylinder` 的烘焙雜湊可能改變。
- `geo/geotiff.js` 讀 JPEG 壓縮（7）的正射影像：`JPEGTables` 合併後交給瀏覽器的 `createImageBitmap`；Node 用 `setJpegDecoder(fn)` 指定解碼器，沒指定時丟出說明錯誤。商用空拍軟體輸出的 JPEG 正射影像不必再先轉 Deflate。
- `weather/snow.js`：`snowOnPanels` 的 `tilt` 可以是數字、`t => 度` 或逐時陣列；`snowLossSeries` 吃追日的逐時轉角（夜間 NaN 當 0°），`stowAngle` 讓下雪的小時轉到收藏角。固定傾角的結果不變。
- `verify.solar.energy`：全年發電列（`verify/solar.mjs`），讀站的天候檔、照陣列組 `simulate`，和預期值或上次的 `review/solar-checks.json` 比，容許 `SITE_PRECISION.energyRel`。

## 2026-11-07：core 1.20.1 巡檢疑點修正、高精度門檻、從 3D 模型估手臂負載

巡檢時記下、沒證實的 core 疑點逐項寫測試確認，證實的都修了（每項都有回歸測試，並確認測試在改回舊寫法時會失敗）：
- `twin/view.js` 的 `twinUrl`：只給埠號時寫死 `127.0.0.1`，從內網其他電腦開頁面會連錯。改成頁面從本機或內網主機開時用那台主機，Pages 與 `file://` 仍連 `127.0.0.1`。
- `electrical/cable-routing.js`：擠出件的 `shapes` 是陣列時判斷不到開孔，會被當成線夾固定面。14 站目前都沒有這種網格，結果不變。
- `anim/track.js`：`Track.end`（與 `createTimeline().total`）沒算軌尾的 `hold(until)`。14 站的 `total` 都不變。
- `twin/sensors.js`：`axisWindow` 感測器改用回授位置（命令＋未超差的追隨誤差），和軸回報的 `pos` 一致（twin README v2 §6「軸回授偏離命令」）。
- `physics/physics.js`：同時刻的生成與掉落排序改用字碼比較；`localeCompare` 看執行環境語系，中文 id 在 Node 與瀏覽器可能排不同。RecycleSorter 的烘焙雜湊不變。靜態檢查加上禁止 `localeCompare`。
- `ui/stage.js`：`stop()` 取消已排定的 rAF（之前 `stop()` 後馬上 `loop()` 會有兩條迴圈）；新增 `dispose()` 移除 resize 監聽。
- 工具：`scope-guard` 擋得住 `\\?\`／`\\.\` 長路徑前綴；`tools/verify-interference.mjs` 的 sourceHash 用 / 路徑並把 CRLF 換成 LF（Windows 與 Linux 相同，`tools/review/interference-checks.json` 的雜湊因此換一次）；`ui-check` 的標籤數等避讓收斂才記；`movie-export/verify.py` 往子資料夾找輸出（`--latest` 每個專案只驗最新一份）。
- **高精度門檻**（`solar/precision.js` 的 `SITE_PRECISION`）：平面 50 mm、高程 30 mm、太陽位置 0.01°、發電 2%。`geo/asbuilt.js` 的預設容許值、`tools/solar-pvlib/compare.mjs` 的發電門檻引用它；`solar/test/precision.test.mjs` 檢查 NREL SPA 範例、預設 ΔT 對實測 ΔT 的位置差（以方向夾角量，< 0.0001°；方位角在天頂附近會放大到 0.012°，那不是位置誤差）。之前文件寫的「方位 < 0.007°」不對，已改。
- **從 3D 模型估手臂負載**（`robot/payload.js`）：`estimatePayload(arm.tool)` 用封閉網格的體積 × 密度（金屬當鋁、其他當塑膠；`userData.mass`／`density` 覆寫），管子依參數，開口網格列為 skipped；`combinePayloads` 合併。`verify.dynamics` 的 `payload` 可以是函式，檢查時才算，並多一列「負載來源」。RobotArmPressSSD 改用模型估（1.21 kg，原手填 2.6 kg）；TeflonWelding 取快換盤＋夾著的工具最重的一刻（5.99 kg，夾焊帶工具時，原手填 3.5 kg）。
- core 檢查 `engineering` 加上 `electrical`、`anim`、`tools`、`robot` 的 test 資料夾。

## 2026-11-07：core 1.20.0 布料、粒子流體、天候、外部 CFD、LAZ、站層日照與動力學檢查、鋼構與日照對齊

- **布料與粒子流體**（`physics/cloth.js`、`fluid.js`、共用碰撞 `collide.js`；原型在本機 `TEMP/physx-dev/`）：XPBD 布料（釘點可移動或放開、側風）、PBF 粒子流體（噴嘴與流量、開口方槽、圓桶、移除區；畫面用，不是 CFD）。`verify/physics.mjs` 依 `kind` 重烘比雜湊：布料檢查伸長率（`clothStretchTol` 0.05）、流體檢查密度誤差（`densityTol` 0.05）、鄰居溢位、留在容器內的比例（`containTol` 0.98）；只用線材、布料、流體的站不載入 Rapier。物理範例加「篷布覆蓋」「噴嘴注入方槽」，七個情境 Node 與無頭 Chrome 逐位元相同。
- 布料加選用的自我碰撞 `selfCollision`（節點之間，空間雜湊、決定性；不開時結果不變）。
- **天候**（`weather/`）：雨雪粒子（位置直接由時間算，可以任意跳）、板面積雪與滑落（Marion 2013）與發電損失、雪與風載重的規範形式估算（標 `estimate`）、板面逕流。
- **鋼構與日照對齊**（`structure/solar-frame.js`）：`solarFrame()` 把 structure 的本地座標（列與追日軸沿 +X）轉到 core/solar 的世界座標（X 東、Z 南）；南北軸追日的 yaw = −90°，轉角 φ 就是 solar 的 θ（測試逐片對照 `trackerArray` 與 3D 實例）。`/core/examples/structure/` 的追日改成南北軸、依太陽轉（回溯／不回溯／手動），並和固定式、地形一起算遮陰；原本手動轉角的拉桿保留。
- **積雪損失接全年發電**：`solar/energy.js` 的 `simulate` 加選用的 `hourlyLoss`（逐筆額外直流損失，遮陰之後、變流器之前扣，`annual.hourlyLossKWh`；沒給時逐位元不變），`readEPW` 多讀第 30 欄雪深 `snowDepth`；`weather/snow.js` 加 `snowLossSeries`（天候檔 → 逐時積雪損失）。
- 範例頁 `/core/examples/weather/`：大雪後放晴（10° 與 35° 的積雪、滑落、損失、雪載重）、午後雷雨（雨絲、逕流、風載重），板面日射由 `core/solar` 算。
- **外部 CFD**：OpenFOAM v2412 的案例產生、不需要 OpenFOAM 的字典檢查、PowerShell 執行腳本（Docker／WSL／Linux 偵測）在根目錄 `tools/cfd/`；VTK legacy／forces／probes 讀檔、`.cfdpack` 與 `createFlowView` 在 `core/cfd/`。OpenFOAM 是 GPL，只當外部程式執行。範例頁 `/core/examples/cfd/`（假流場 `demo.cfdpack.gz`，370 KB）；`loadPack` 自動解 gzip。本機沒有 Docker／WSL，還沒實跑過。
- **LAZ**：`vendor/laz-perf/`（0.0.7，Apache-2.0，wasm 以 base64 內嵌）與 `geo/laz.js`（`readLAZ`、`lazToLas`：解壓成一般 LAS，保留 VLR 座標系與 1.4 的 EVLR，清掉 laszip VLR）；laspy 寫的 LAZ 逐點和參考值相同。
- **OBJ 實景網格**（`geo/obj.js`）：`readOBJ`／`readMTL`／`createOBJMesh`，float64 解析後減掉案場原點、分塊存 Float32（three 的 OBJLoader 直接存 Float32，北距 254 萬公尺只剩 0.25 m 解析度）。
- **站層的日照檢查 `solar`**（`verify/solar.mjs`）：`project.verify.solar` 宣告固定式或追日陣列時，檢查冬至列間遮陰、排距 90% 的對照組（追日的回溯仍用設計排距，模擬列距被做短）、真追日的遮陰（資訊）。宣告 `obstacles`（方塊、四邊形、地形函式）時另列「含外部遮擋的最大遮陰」，給 `obstacleTol` 才判定。目前沒有站宣告。
- **決定性**：`physics/physics.js` 的旋轉、吸附找最近物體、靜止判斷改用 `math/dmath.js`（`Math.cos/sin/hypot` 在 Node 與 Chrome 的部分輸入差 1 ulp）；`physics/collide.js` 自帶的三角函式統一成 dmath。
- `verify/scene.mjs`：core 標了 `userData.nonSolid` 的網格（粒子流體、布料、雨雪與板面積雪、CFD 結果顯示）不算實體，和 `fx` 一樣不做干涉與重合面檢查。不用 `fluid`／`cloth` 這類通用欄位判斷：酸鹼滴定的瓶子群組 `userData.fluid` 是液面物件，一開始用它判斷時瓶子與燒杯被漏出干涉檢查（1094 → 1040 個網格，當天發現並改掉，有回歸測試）。
- **站層的手臂動力學檢查 `dynamics`**（`verify/dynamics.mjs`）：`project.verify.dynamics.arms` 宣告型號、負載、`sample(t)` 與倒裝／斜裝的 `gravity`（基座座標；給函式時會檢查週期內基座方向是否改變），用 MuJoCo 算峰值扭矩對型錄上限、負載質量與手腕力矩、軌跡連續；照拍板只警告（`warn`），型號不存在才失敗。core 的 `dynamics` 自我檢查多驗證站層的略過、警告與擋錯。RobotArmPressSSD 與 TeflonWelding（VS-068 的方案）已宣告，負載都是估計值。
- core 檢查新增 `solar`（`solar/test/browser-check.mjs`）：日照的 SPA、追日、遮陰、全年發電在 Node 與無頭 Chrome 逐位元相同（約 3 秒）。
- core 檢查 `engineering` 加上 `physics/test`（布料、流體、天候）、`solar/test/verify.test.mjs` 與 `tools/cfd/test`。

## 2026-11-07：core 1.19.0 日照與發電（core/solar）、決定性數學函式

- **新模組 `solar/`**（使用者拍板的太陽能案場第一階段）：NREL SPA、固定式與單軸追日（回溯、坡地 cross-axis）、Ineichen–Perez 晴空（台灣 Linke 濁度表）、Erbs／DISC、Perez／Hay–Davies 斜面日射、IAM、雙面背面（uniform 與 resolved）、自寫 BVH 遮陰（逐片、旁路二極體區段、地平線、天空視角因子、太陽分箱快取）、EPW／TMY3／CSV、SAPM／Faiman 溫度、PVWatts、全年模擬。和 pvlib 0.16.1 交叉驗證全部在浮點捨入等級（`tools/solar-pvlib/`）；決定性：Node 與 Chrome 157 逐位元相同。效能：1 萬片＋8 萬三角形地形，全年逐時遮陰 5.6 分、太陽分箱 1°×2° 1.5 分。原型在本機 `TEMP/solar-dev/`。
- **新模組 `math/dmath.js`**：原型實測 Node 26.13 與 Chrome 157 的 `Math.sin/cos/tan/atan/atan2/asin/acos/exp/log` 在 3～19% 的輸入差 1 ulp（`sqrt`、`pow` 相同），「兩邊都是 V8」不保證逐位元相同；dmath 是 fdlibm 5.3 的移植，只用 IEEE 精確運算。`solar/` 全部改用它，`physics/rope.js` 的碰撞物旋轉與起始形狀也改用（`Math.hypot` 換成 `hypot3`）。
- `solar/test/` 併進 core 檢查 `engineering`（共 80 項）；合成台南 EPW 以 gzip 放在 `solar/test/fixtures/`（83 KB）。`requirements.txt` 加 pvlib 0.16.1（只有交叉驗證工具用）。
- 待做：站層的 `verify.solar`（冬至排距遮陰與對照組、回溯、發電量）、core 的瀏覽器雜湊比對、Worker 平行與先篩可能被遮的排、台灣天候資料來源（PENDING.md 第 5 節）。

## 2026-11-07：core 1.18.0 three.js r187、MuJoCo 手臂動力學、鋼構／管路／案場座標

使用者拍板（根目錄 `AGENTS.md`「物理模擬擴充」「太陽能案場平台」）：three.js 直接升級、導入 MuJoCo、第一階段的鋼構管路與地形空拍。

- **three.js r160 → r187**：`vendor/three.module.js` 換新，另加 `vendor/three.core.js`（r171 起拆成兩個檔，`three.module.js` 以相對路徑引用它；importmap 與 Node loader 都不用改）；addons 的 OrbitControls、RoomEnvironment 換成 r187 版。調整：
  - `ui/stage.js`：`PCFSoftShadowMap` 已被移除（會印警告），改 `PCFShadowMap`；`RoomEnvironment()` 不再收 renderer；r187 的 RoomEnvironment 把房間往下移 3.5，整體亮 3～10 階，設回 `position.y = 0` 維持原本的環境光。
  - `geom/hardware.js`：網片的 `alphaToCoverage` 關掉（r187 和 `alphaTest` 一起用時改成依覆蓋率平滑，細網線變淡變細）。
  - ParkingEMS `site-details.js`：窗戶玻璃的著色器補丁 `vColor` 改成 `vColor.rgb`（r187 的頂點色是 vec4，原本會編譯失敗）。
  - `tools/export-html.mjs`：字串資源的改寫跳過 `core/vendor/`（`three.core.js` 文件註解裡的 `audioLoader.load('sounds/song.ogg')` 範例會被當成資源）。
  - **外觀變化（刻意，逐站看過）**：陰影邊緣由 PCF 柔邊變成 PCF（陰影邊緣略硬）、少數材質的亮面與凹凸貼圖著色略不同。修正後 14 站平均亮度差 +0.2～+4（化學桶 +8，凹凸與粗糙度貼圖的著色差），161 張裡 ParkingEMS 0 張超過門檻，其他站多數超過門檻但逐張看過沒有缺件、變形或錯位。新的截圖基準是本機 `TEMP/shots-newmachine-base`（r187）。
  - 完整檢查 184/184（含 14 站 `ui` 四種尺寸，主控台沒有錯誤與棄用警告）；review 有 3 個檔是 1e-12 級的浮點差（AutomaticAcid 的自我間隙最近一對平手換了時刻、化學桶夾爪 mm 末位、ParkingEMS 手部誤差 1e-11 mm），已提交。
- **MuJoCo**（`vendor/mujoco/`，4.0.0，Apache-2.0）：`robot/dynamics.js`（`inverseDynamics`：沿關節軌跡算扭矩、負載的手腕力矩與慣量、對上限的比例、檢查列；`payloadWrist`；`toMJCF`、`createArmModel`）、`robot/dynamics/denso-vs068.js`（質量與扭矩上限是估計值）。wasm 瘦身後 gzip 內嵌（`tools/vendor-mujoco.mjs` 產生）。core 檢查 `dynamics`：靜態扭矩對照獨立手算差 7e-15 N·m、兩次相同。原型與 Chrome 比對在本機 `TEMP/mujoco-proto/`。
- **新模組**（各有 README 與 node:test，core 檢查 `engineering` 一起跑，64 項）：
  - `structure/`：固定式與單軸追日支架的構件、切長、重量、基樁埋深、BOM、檢查列、三維模型。
  - `piping/`：管路倒角成直管＋彎頭、切長與配件、坡度與淨空、1D 管網水力、電壓降、三維幾何。
  - `geo/`：WGS84／TWD97／UTM（和 PROJ 9.8 差 ≤ 5e-6 mm）、案場座標與浮動原點、GeoTIFF（自寫，不用 geotiff.js）、地形與正射貼圖、LAS 點雲、設計與現況比對、空拍相機對位。
  - 表格（斷面、管徑、K 值、風雪係數）多是記憶值，標「示意」，正式使用前要核對（各 README 有清單）。

## 2026-11-07：core 1.17.0 線材 XPBD、手臂肩部翻轉初值

- **新模組 `physics/rope.js`**（使用者拍板，見根目錄 `AGENTS.md`「物理模擬擴充」）：線材、軟管的 XPBD 預先烘焙，錨點可以跟著時間移動，被地面、方塊、圓柱、球擋住；`createRopeView` 用共用的 GPU 緩衝畫圓管。子步比多迭代有效（1/240 s × 40 次迭代仍有 5% 伸長，8 子步 × 4 次只剩 0.5%）。純 JS、不載入 Rapier。
- `verify/physics.mjs`：`project.physics` 可以放線材（`kind: 'rope'`），重烘比雜湊；多一項 **`stretchTol`（預設 3%）**：最大伸長率超過就失敗，代表線長不夠。只用線材的站不載入 Rapier。
- 範例 `examples/physics/` 加「線材下垂與擺動」情境（`?s=cable`）；core 的 `physics` 檢查變成五個情境，線材在 Node 與無頭 Chrome 逐位元相同，並驗證線長 1.1 m 時（伸長 13%）會被擋。
- **手臂幾何初值補上肩部翻轉**：VS-068、VM-60B1、COBOTTA、R-2000iC、M-710iC 的 `seeds`／`seedJoints` 多 4 組 J1 轉 180° 的初值（原本的排在前面）。腕點在 J1 軸後方的姿態以前只用幾何初值會差 12.5 mm，現在 0 mm；隨機 60 個姿態 VM-60B1 由 58 → 60。`reachByIK` 對 COBOTTA 改成一次取兩種手肘。
- 回歸：用手臂的 8 站＋RecycleSorter 修改前後各做場景傾印，7 站完全相同；PlumbingFixtureInspection 2 個時間點有 ≤ 0.02 mm 的世界矩陣差（翻轉初值收斂到同一個解、數值上差一點被選中），`layout-checks.json` 的 IK 最大誤差 0.01 → 0.04 mm（仍在門檻內，已提交）。14 站 161 張截圖 0 張超過門檻；完整檢查 184/184。Rapier 維持 0.21.0（JS 決定性版最新）。

## 2026-11-07：core 1.16.2 巡檢修正

主 session 派 4 個代理分區巡檢（studio 後端、studio 介面、core 工具與腳本、core 執行期），回報的項目逐一複核後修正；沒能證實的記在 `PENDING.md`。

- **`tools/compare-review.py` 原本會漏掉結果的變化**：它用子字串比對 key，`hash`、`mdHash`、事件時刻 `at`／`time`、`cycleSeconds`、`source` 整個子樹都被跳過（twin 的 `mdHash.ok` 翻轉也比不出來）。改成只忽略完整名稱相符的 `seconds`、`generated`、`startedAt`、`finishedAt`、`ms`、`sourceHash`，`at`、`date` 只在頂層忽略。**1.16.1 那一節說「review JSON 結果不同 0 個」是用舊版比的**，這次用新版重比，結果見下方版本表。studio 的 `revertTimestampOnly`（`studio/lib/repo.mjs`）有同樣的問題，一起改。
- 工具：`serve.mjs` 收到格式錯誤的 `%` 編碼會整個伺服器結束（現在回 404），路徑比對補上分隔符、讀檔錯誤不再讓伺服器結束；`check-names.mjs` 英文名稱改成不分大小寫，`docs/` 只在站的那一層跳過（進版控的 `tools/docs` 以前沒掃到），core 的名單掃描補上 studio/ui 的設定檔；`check.mjs --only` 對不到任何項目時不再回報「0/0 通過」（結束碼 2）；`check-scope.mjs --scope` 接受分支用的 slug（`shutter-assembly`）；`perf-check.mjs` 沒指定專案時印用法；`tools/circuit-drawings/verify.py` 沒有資料時印「略過」並以結束碼 3 結束。
- 腳本：`setup.ps1` 在 Automation-Schema 版本不符時不再整個中止；`start.ps1` 啟動逾時時顯示原本的錯誤訊息；`start.ps1`／`stop.ps1` 動手前核對 PID 的命令列，PID 檔過期、被別的程式重用時不會誤停。
- 執行期：
  - `robot/reach.js` 的 `reachByIK`：COBOTTA 改用它的 `seedJoints`（兩種手肘），每點另外用目前姿態試一次，沒有 `arm.ik` 的手臂（FANUC `createArm`）直接報錯。隨機 40 個可達姿態：COBOTTA 39 → 40，VS-068 基座轉 90°／180° 由 35 → 39／40。
  - `physics/physics.js`：`hz` 與 `1/dt` 不成整數倍時，以實際取樣率換算時間（以前會變慢動作或快轉，例如 `hz` 100、`dt` 1/240 時自由落體 1 s 高度差 30%）。整除時數字不變。
  - `ui/player.js` 的 `fmtTime`：整分前 0.05 s 內不再顯示「00:60.0」。
  - `optics/view.js`：重建時釋放舊的幾何、材質與貼圖（相機模型的共用材質除外）。
  - `models/conveyor.js`：`axis: 'z'` 時滾筒轉向和輸送方向相反，已修正（目前沒有站同時用 `axis: 'z'` 和 `set()`）。
  - `verify/physics.mjs`：烘焙耗時 `ms` 不再寫進 review JSON（只用來比預算）；RecycleSorter 的 `tools/physics-flow.mjs` 同步拿掉。
- 只有 `fmtTime` 有可能改變畫面上的字（剛好在整分前時），各站截圖不受影響。

## 2026-11-07：core 1.16.1 Node 端 loader 改用 registerHooks

開發機搬到新電腦並升到 Node 26.13.0（Python 3.14）時，Node 26 對 `module.register()` 印出 DEP0205 棄用警告（`run.mjs` 等啟動子程序時加了 `--no-warnings`，平常看不到）。

- `tools/register.mjs` 改用同步的 `module.registerHooks({ resolve })`（同一執行緒）；沒有 `registerHooks` 的舊版 Node 22（22.15 以前）自動退回 `module.register()`。
- `tools/loader.mjs` 的 `resolve` 改成同步函式，兩種註冊方式共用；解析規則（`three`、`three/addons/`、`@core/`）不變。
- 只影響 Node 端的檢查與工具，網頁畫面不受影響。
- 回歸：改動前在新機拍基準（本機 `TEMP/shots-newmachine-base`，之後改 core 也以它為基準）；改動後 14 站 161 張桌面截圖 0 張超過門檻；完整檢查 184/184 通過（含 14 站 `ui` 四種尺寸、core 的 `twin` 62/62，Automation-Schema 在鎖定的 preview.3）；重新產生的 102 個 review JSON 用 `compare-review.py` 對照舊機提交的版本，結果不同 0 個。14 站的 `coreVersion` 改為 1.16.1。
- 同一天移除 PV DEMO 站；它提出的兩條 core 需求仍留在 `REQUESTS.md`。

## 2026-11-02：core 1.16.0 錄影只錄某一站

- `movie/movie.js` 的 `installMovie` 加選項 `overview`：片頭與片尾全景的鏡位 `{ p, t }`（或回傳它的函式）。不給時照舊框整個場景，現有各站的錄影不變。
- `tools/export-mp4.mjs` 加 `--query`（程式內 `exportMp4(id, out, { query })`）：附加到錄影網址的參數，例如 `plan=box-vision&scope=qc`，由站的 `main.js` 決定方案與錄哪一段。
- 第一個使用者是 StatorHeightMeasurement 的品檢站影片（`?movie&scope=qc`，四個方案各一支）。兩項都只在錄影時生效，網頁畫面與檢查不受影響，所以沒有跑全站截圖回歸。

## 2026-10-22：core 1.15.0 數位孿生（core/twin）

依 AutoSequence 孿生開發計畫 v0.2（本機 `TEMP/AutoSequence孿生_SPE開發計畫_v0.2.md`，使用者 2026-10-21 拍板）新增 SPE 端的 Twin Protocol v2 server。Automation-Schema `v2.0.0-preview.3` 在開工當天發版，所以計畫的 M1-a／M1-b 一次做完。

- 新模組 `core/twin/`：工作階段引擎 `session.js`（握手、鎖步 tick、增量 state、snapshot、cmd 14 種 op、六種故障、即時模式、事件；與 AutoSequence 假 SPE 的 `Handle` 同形，運動學運算順序相同）、`framing.js`、`binding.js`、`md.js`、`dynamics/`、`sensors.js`、`geometry.js`（photoEye、proximity）、`collisions.js`（即時干涉）、`workpieces.js`（持有權轉移）、`view.js`（網頁 SSE 觀看）。都是瀏覽器與 Node 都能載入的純模組，不讀掛鐘、不 import Automation-Schema。
- 新工具：`tools/twin.mjs`（命令列）、`twin-server.mjs`（TCP＋SSE）、`twin-schema.mjs`（Automation-Schema 定位與版本檢查、`--write-lock`）、`twin-hub.mjs`（測試用 Hub，重播 transcript）。版本鎖在 `core/twin/automation-schema.lock.json`（`v2.0.0-preview.3`，`3b112cc`）。
- 新 core 檢查 `twin`（快速）：`core/twin/test/` 的 node:test 62 項；找不到 Automation-Schema 時需要它的 6 項略過並寫出略過幾項。另新增 core 檢查 `names`（站以外的檔案也掃用戶名稱；這次整理時發現漏洞）。
- MilitaryGradePC 是示範站：`twin/`（範例 MD 原樣複本與來源紀錄）、`web/js/twin-binding.js`、`tools/verify-twin.mjs`（列入快速檢查）、網頁 `?twin=<埠>` 觀看模式；`cell.js` 把 `updateTransport` 拆成三個 setter、加 `setLamp`，`project.js` 匯出 `applyState`、`initialState`，`robot.js` 匯出 `solveJoints`（時間軸模式的呼叫不變）。
- 驗收（開發計畫的 SPE-AC）：範例 transcript 重播後以 preview.3 的 `validate.py session` 驗證 0 error（SPE-AC-04）；兩個工作階段、兩個 Node 行程輸出逐位元相同（SPE-AC-09）；MGPC 綁定 33 個實體、unbound 只有 `act-S3-PCLAMP`（SPE-AC-15）；applyState 與 apply(t) 40 個時間點差 2e-13（SPE-AC-16）；photoEye（SPE-AC-18）、手臂撞 S3 左立柱的干涉事件與 S2 夾持情境 0 則（SPE-AC-22）、S3 的工件轉移（SPE-AC-23）。速度：MGPC 120 s 虛擬時間（dt 1 ms）約 8.5 s。
- 回歸：改動前以目前的 HEAD 拍基準；13 站 154 張桌面截圖 0 張超過門檻；MGPC 的場景傾印 2 個情境、18 個時間點完全相同；8 個舊站的快速檢查與介面測試通過後 `coreVersion` 改為 1.14.0（同一天的文件整理），MGPC 改為 1.15.0。
- 三色燈 `signalTower` 加 `setLamps({ red, green, … })`（多節同時亮；`set(k)` 照舊一次一節），MGPC 的孿生紅、綠燈改用它。
- 尚未做：由站產生 MD（S4，第二階段），登記在 `REQUESTS.md`；與 AutoSequence 的聯調 A1～A8 等 Hub 升到 preview.3（`PENDING.md` 第 4 節）。

## 2026-10-14：ParkingEMS 寫實渲染第二輪（本站外觀變更）

以 `daa9fdf` 獨立 worktree 為基準，本站新增封裝的 PBR／HDRI 素材、高低畫質管線、接觸遮蔽與亮部擴散，加密車體／輪胎、薄葉簇與立體窗框，降低充電視角。素材來源與授權在本站 `web/assets/`，core 執行碼與 API 均未改，不升版。

七站 91 張基準回歸超過門檻 0 張；本站 31 張事件畫面與三場型高低畫質／深度模式逐圖檢視，外觀變更為預期。CCTV／LPR 子畫面及缺檔降級另有瀏覽器檢查。量測、圖檔位置與限制見 `project-site/ParkingEMS/review/cinematic-render.md`。

## 2026-10-14：ParkingEMS 實物感與操作時序（本站外觀變更）

使用者批准三場型完整修正，延長客戶操作段並保留 EMS 規則。本站改用曲面車體、可開前門、固定骨長人物、跟隨槍線、戶外材質與日夜反射，補鋼構／光電模組／排水／櫃體／植栽。施工線槽與集水管改為屋面就位後出現；沒有新增干涉 allow。都會型全景與能源區、住商型入口重新取景，避免前景建物遮蔽。

基準為 `e19d07f` 的獨立 worktree；原有 7 站 91 張桌面回歸圖，超過門檻 0 張（像素容差 24、差異面積 0.2%）。ParkingEMS 的刻意差異逐圖檢視：三場型各 10 張（全景、入口、設備、夜間、開門、取槍、插槍、連接後、退槍、施工），旗艦型另 1 張車棚，共 31 張。修正了首次檢視發現的夜間入口偏暗、能源區數值牌遮蔽與都會型相機進入建物問題；詳細數字及限制見 `project-site/ParkingEMS/review/render-realism.md`。

此輪僅改本站執行碼與共用紀錄；core API／渲染執行碼未變，不升 core 版本。基準與回歸圖片在本機 `TEMP/shots-pems-realism-base/`、`TEMP/shots-pems-realism-regression/`，本站修改前後畫面在 `TEMP/pems-realism-audit/`，均不進版控。

## 版本

| 版本 | 日期 | 內容 |
|---|---|---|
| 1.34.0 | 2026-12-23 | 離線主圖 `core/tools/hero.mjs`（光線追蹤） |
| 1.35.0 | 2026-12-23 | 網頁編輯器 `core/edit`（不隨網站發布） |
| 1.36.0 | 2026-12-23 | 編輯器的元件庫拖曳與吸附；`new-project.mjs --machine` |
| 1.37.0 | 2026-12-23 | 設計資料加電控裝置與接線；`core/machine/electrical.js` 產生電路圖資料與成本表品項 |
| 1.40.0 | 2026-12-23 | 新版展示外殼 `ui/shell/`；3D 淺色／深色主題 `scene-theme.js`；編輯器的時間軸、視角與主題訊息 |
| 1.54.0 | 2026-12-24 | 電控展示：端子數、雙門、控制器側線、ABB 外形；相機視窗與電控元件選取的 API |
| 1.53.0 | 2026-12-24 | 新模型：安全圍籬、伺服旋轉台、點雷射位移計、離子風棒 |
| 1.52.0 | 2026-12-24 | `cable()` 截面依路徑分配；`batchScene` 不合併變形網格、加視錐剔除選項；電盤小方塊共用幾何 |
| 1.51.0 | 2026-12-24 | `carrier` 線芯標變形、`bom` 盤點裝在模型上的採購件、截圖工具的情境參數、HSR065 花鍵軸標導軌 |
| 1.50.0 | 2026-12-24 | `scene` 的疑似穿插：strict 站會擋 |
| 1.49.0 | 2026-12-24 | 場景檢查：疑似穿插 `suspects`、InstancedMesh、薄板、短暫動作、`groundMark`；射線複核加速 |
| 1.48.0 | 2026-12-24 | 面板載具 `panelFoup`、面板 Load Port `panelLoadPort`（`models/panel.js`） |
| 1.47.0 | 2026-12-23 | `scene` 檢查：直接掛在場景底下的移動件撞到固定件也要報（新站擋、舊站警告 `unhosted`） |
| 1.47.1 | 2026-12-23 | `electrical` 檢查的誤判：沒有顯示的件不當障礙物、拖鏈用實際截面、斜裝元件用有向包圍盒確認重疊 |
| 1.46.0 | 2026-12-23 | 步驟特寫截圖 `core/tools/steps.mjs`（簡報的步驟流程用）；`ui/stage.js` 的 `currentStage` |
| 1.45.1 | 2026-12-23 | `obb`、`gap` 搬到 `geom/obb.js`，修正公開網站的軍規站；`imports` 檢查擋下不發布的 core 資料夾 |
| 1.45.0 | 2026-12-23 | NACHI SRA166 手臂模型、大型六軸手臂共用逆解 `robot/offset-solver.js`、`eng.mjs` 支援 |
| 1.44.2 | 2026-12-23 | 合併繪製 `ui/draw-batch.js`（同材質零件一次畫完） |
| 1.44.1 | 2026-12-23 | 一般新站範本改用外觀加工與畫質分級；第一批四個舊站換新外觀；淺色主題的 `sceneLight` 標記、`renderCamera` 的 `dark` |
| 1.44.0 | 2026-12-23 | 展示電腦的幀率量測：網址 `?fps=1`、`export.mjs --measure`；`stage.setQuality` |
| 1.43.2 | 2026-12-23 | 接觸陰影在遠處與掠射地坪淡出；新外殼補上電控面板的主題顏色；三個舊站試用新外觀 |
| 1.43.1 | 2026-12-23 | 設計資料建零件出錯時寫明項目；`machine-eval.mjs --models` |
| 1.43.0 | 2026-12-23 | 設計資料的檢查、編譯、修改紀錄與編輯器修正；`machine.json` 的 `state`、`drives` 固定順序 |
| 1.42.0 | 2026-12-23 | `core/machine/optics.js`：光學方案寫進設計資料；`bom` 檢查修正裝在別的模型上的設備漏算 |
| 1.41.0 | 2026-12-23 | 光學材質加「車削鋁」「噴砂面」；光源加偏光片 `polarized` |
| 1.39.0 | 2026-12-23 | 編輯分頁的尺寸即時預覽；`machine-eval.mjs` 試算；`diffMachine`、`describeOps` |
| 1.38.0 | 2026-12-23 | `core/tools/autosequence.mjs`：給 AutoSequence 的設備、點位、建議值與動作順序 |
| 1.33.0 | 2026-12-23 | 外觀加工 `dressScene`（`core/ui/dress.js`）與 `look: 'workshop'`（選用） |
| 1.32.0 | 2026-12-23 | 接觸陰影與畫質分級 `createStage({ quality, ao })`（`core/ui/post.js`，選用），`renderOverview` 可指定主畫面的畫法 |
| 1.31.0 | 2026-12-22 | 設計資料 `machine.json` 編譯成場景與動作（`compileMachine`）、範例與 core 的 `machine` 檢查 |
| 1.30.0 | 2026-12-22 | HSR065 型錄最高速度；`motion` 檢查依製程時間換算（`verify.motion.clock`）；`project.json` 的 `gates` 可讓 `motion` 擋下發布；移除 `useLegacyHSR065()`，四站依 70% 最高速度重排 |
| 1.29.0 | 2026-12-22 | 手臂 `RATING` 分成 `max`／`plan`（`armRating`）、`motion` 改用最高速度判定並加密取樣、設計資料 `core/machine/`（格式與修改紀錄）；DRAM-Inspection 的鏡像姿態修正 |
| 1.28.3 | 2026-12-20 | `cdp.mjs` 關閉時等 Chrome 結束再刪暫存設定檔（重試）、啟動時清掉 12 小時以前的舊設定檔 |
| 1.28.2 | 2026-12-20 | `cdp.mjs` 在沙箱裡用 `--no-sandbox`（`CDP_NO_SANDBOX=1`，或啟動後立刻結束時重試） |
| 1.28.1 | 2026-12-20 | `check.mjs` 彙總檔寫不出來時改寫到站的 `TEMP/` 或只警告，不影響結束碼 |
| 1.28.0 | 2026-12-20 | IK 的連續旋轉軸：`ik.solve` 的 `{ near }` 與 `unwrapToward`；相機與標準件（`motor`、`sensor`、`foot`、`gauge`）的根群組自動標 `coreModel` |
| 1.27.0 | 2026-12-20 | 物理補強（B5 示範站的需求）：剛體的 `lengthUnit`、`prediction`、複合形狀、`frictionCombine`、`angularVelocity`、`bodySampler`、`lift`，`maxPenetration` 只算持續靜止的接觸；`yHalfExtent` 與 `pileStats` 依姿態算堆高；線材的膠囊、容器內壁、會動碰撞體、`minBendRadius`、`ropeStats` 的分段下垂與最小彎曲半徑；全場檢查略過 `userData.deforming`、閃爍檢查認得導軌配對 |
| 1.26.0 | 2026-12-19 | 機構模組的契約與基礎設施：`core/modules/`（`MODULES`、`contract.js`）、core 的 `modules` 檢查、目錄頁的模組分頁、全場檢查的模組內部放行、走線固定面與 `bom` 盤點認得 `coreModule` |
| 1.25.0 | 2026-12-19 | `tools/eng.mjs` 工程計算工具（reach、motion、payload、physics，JSON 進出、決定性；3D工作室 `vs3d tool` 與可行性分析的計算依據）、check 摘要列出略過的物理與工程計算、完成定義的物理適用性表（新站） |
| 1.24.0 | 2026-12-19 | 巡檢修正（scene 比對之後才出現的固定件、`sampleTimes` 檢查參數）、`optics/raycast`／`specular`／`coverage`、`geom/codec`、`robot/motion`（計時、`tagArm`、`RATING.speed`）、`motion` 檢查、`ringLight`／`coaxLight`／`operator`、`tools/step-mesh`、`tools/ci-check`、check 合併行程與 `--jobs` |
| 1.23.1 | 2026-12-16 | `check-names` 英文名稱改整字比對、行內豁免 `names-allow: <原因>` |
| 1.23.0 | 2026-12-09 | `denso-hsr065` 改為 DENSO 官方規格（375＋275、J1 ±130°、J2 ±150°）、過渡用 `useLegacyHSR065()`、`createHSR065({ zCarrier: false })` 工具線穿 Z 軸 |
| 1.22.0 | 2026-11-14 | 站實作規範 `SITE-RULES.md`、`structure` 檢查站 `AGENTS.md` 的規格摘要、`project.json` 的 `strict`（新站的 `bom` 落差會擋）、範本帶 `strict` |
| 1.21.0 | 2026-11-11 | 孿生改為選配外接、孿生用 schema 改讀 AutoSequence/schema（只鎖協定）、聯調回饋 P1～P4（被拒連線 RST、DO OFF 初始狀態、cmd／fault 一律驗證、干涉免重算） |
| 1.20.4 | 2026-11-08 | `createStage({ envIntensity })`、`drumJaws` 的 `arc`、`MAT.expandedMesh`／`meshPanel`、檢視器依元件朝向聚焦 |
| 1.20.3 | 2026-11-08 | `scene` 線材端點接入只放行端點附近 |
| 1.20.2 | 2026-11-07 | 影片 `simulationStart`；`verify.solar.energy` 全年發電列；光伏共用模型 `models/pv.js`（`pvModule`、`pvArray`、`stringInverter`）＋支架登記到目錄；結構範例改用 DSM 地形；截圖回歸的視角清單改讀頁面；`scene` 曲面件沿邊取樣；`hasDom()`；`codeReader` 機身名稱；`conveyor` 側樑 `skip`；追日的積雪收藏；3D Tiles（`geo/tiles.js`，含 DRACO／KTX2／meshopt 解碼器）；VM-60B1 前臂端蓋縮小；流體 `sleep`；圓桶的連續碰撞；GeoTIFF 的 JPEG 圖塊；`verify.solar.structure` |
| 1.20.1 | 2026-11-07 | 巡檢疑點修正（twinUrl、clampable、Track.end、axisWindow、localeCompare、stage stop／dispose、scope-guard 長路徑、interference sourceHash、ui-check 標籤、movie verify）；`solar/precision.js` 高精度門檻；`robot/payload.js` 從 3D 模型估負載 |
| 1.20.0 | 2026-11-07 | 布料（`physics/cloth.js`）、粒子流體（`physics/fluid.js`）、天候（`weather/`）、外部 CFD（`cfd/`＋`tools/cfd/`）、LAZ（`vendor/laz-perf`、`geo/laz.js`）、站層檢查 `solar`（含外部遮擋）與 `dynamics`（只警告）、core 檢查 `solar`（Node 與瀏覽器雜湊）、`structure/solar-frame.js` 座標對齊、`simulate({ hourlyLoss })` 與積雪損失、範例 `weather/`；剛體物理改用 dmath；`scene` 略過 core 標 `nonSolid` 的網格 |
| 1.19.0 | 2026-11-07 | 新模組 `solar/`（SPA、追日回溯、晴空與斜面日射、雙面、BVH 遮陰、全年發電；和 pvlib 一致到浮點捨入）與 `math/dmath.js`（決定性超越函式）；`physics/rope.js` 改用 dmath。各站畫面與檢查不受影響 |
| 1.18.0 | 2026-11-07 | three.js r187（`three.core.js`、PCF 陰影、RoomEnvironment 位置、網片 alphaToCoverage、ParkingEMS 頂點色）；MuJoCo 4.0.0 與 `robot/dynamics.js`；新模組 `structure/`、`piping/`、`geo/`；core 檢查 `dynamics`、`engineering`。陰影邊緣與部分材質著色有刻意的外觀變化；完整檢查 184/184 |
| 1.17.0 | 2026-11-07 | 線材 XPBD `physics/rope.js`（`bakeRope`、`ropeSampler`、`createRopeView`、`ropeStats`），`physics` 檢查認得線材並檢查線長（`stretchTol`）；範例加線材情境；手臂幾何初值補肩部翻轉（8 組）。PlumbingFixtureInspection 的 IK 誤差 0.01 → 0.04 mm，其他站場景傾印完全相同；161 張截圖 0 張超過門檻；完整檢查 184/184 |
| 1.16.2 | 2026-11-07 | 巡檢修正：`compare-review.py` 改成精確的欄位名單（以前會漏掉 hash、mdHash、事件時刻的變化）、`serve.mjs` 壞編碼不再當掉、`check-names` 不分大小寫並補掃 `tools/docs`、`check --only` 打錯不再算通過、啟動／停止腳本核對 PID；`reachByIK` 支援 COBOTTA 並在基座旋轉時少誤判、物理 `hz` 不整除時的時間比例、`fmtTime` 的 60 秒、光學檢視頁釋放資源、Z 向輸送線滾筒轉向、物理檢查不寫耗時。14 站 161 張截圖 0 張超過門檻；完整檢查 184/184；102 個 review 用新版 `compare-review.py` 對照舊機提交的結果，不同 0 個（RecycleSorter 的兩個物理 review 只少了 `ms`） |
| 1.16.1 | 2026-11-07 | Node 端 loader 改用 `module.registerHooks`（Node 26 對 `module.register` 有 DEP0205 棄用警告；舊版 Node 22 自動退回）；`loader.mjs` 的 `resolve` 改成同步。API 與畫面不變，14 站檢查與截圖結果不變 |
| 1.16.0 | 2026-11-02 | 錄影：`installMovie` 的 `overview`（片頭片尾鏡位）、`export-mp4.mjs --query`（附加網址參數）；只錄某一站時用。其他站畫面與檢查結果不變。首用：StatorHeightMeasurement 品檢站影片 |
| 1.15.0 | 2026-10-22 | 數位孿生 `core/twin/`（Twin Protocol v2 server：握手、鎖步、cmd、故障、感測器、即時干涉、工件持有權、SSE 觀看）與 `tools/twin*.mjs`；Automation-Schema 版本鎖 `twin/automation-schema.lock.json`；新 core 檢查 `twin`、`names`；三色燈 `setLamps`。示範站 MilitaryGradePC。其他站畫面與檢查結果不變 |
| 1.14.0 | 2026-10-07 | 新共用模型 FANUC M-710iC/45M（`models/robots/fanuc-m710ic.js`，介面與 R-2000iC 相同，另匯出型錄負載能力 `RATING`；臂長為推估值待型錄核對），共 81 個。其他站畫面與檢查結果不變。來源：SolarDismantling 手臂改選 45 kg 級 |
| 1.13.0 | 2026-10-06 | 剛體動力學：Rapier 決定性版 0.21 放 `vendor/rapier/`；`physics/physics.js`（烘焙：固定物、輸送帶、投料、移除區、治具、吸附、力控制兩指夾爪；取樣、`createPhysicsView`）、`physics/analysis.js`；範例 `examples/physics/`（四種用途）；新檢查：站的 `physics`（用了才檢查）、core 的 `physics`；全場干涉對 `userData.physics` 的網格把穿插門檻放寬到 8 mm。一致性工具（Q9）：`robot/reach.js`（手臂可達：IK／工作空間包絡）、`anim/cycle.js`（節拍分析，`run.mjs cycle`）、`models/parts.js`（`fromPart`／`tagPart`，模型根帶 `partRef`）、新檢查 `bom`（場景 ↔ 平台 BOM，只警告；`noBom` 排除現場既有設備）。回收物分揀的分流帶尾端到收料箱改用物理（`createProject` 改成 async，出料視角有一張截圖改變，屬刻意）；其他站畫面與檢查結果不變。評估平台 Q8、Q9 |
| 1.12.0 | 2026-10-06 | 光學 L2 `optics/lighting.js`：幾何打光（明場／暗場、穹頂的相機孔、照度均勻度、遮擋與陰影）、缺陷對比（刮傷、凹痕、髒污、缺件）、近似模擬影像（整個視野＋原解析度特寫，景深與運動模糊、雜訊，決定性）；`evaluate()` 在方案有工件材質時加上 L2 結果（`scene.defectKinds` 列的缺陷才判定符合與否）；`optics/view.html` 貼明暗場分布、標缺陷位置、「模擬影像」面板。各站沒有引用 L2，畫面不變。評估平台 Q7 |
| 1.11.0 | 2026-10-06 | 光學計算 `core/optics/`（L1：視野、倍率、每像素、最小缺陷、景深、運動模糊、行頻、像圈、接口、頻寬、打光；3D 配置檢視 `optics/view.html`）；`models/camera.js` 的 `lensFov`／`fieldOfView` 改用它（公式不變，畫面不變）。評估平台 Q4 |
| 1.10.0 | 2026-10-05 | 第二批市購品共用模型 58 個（視覺、氣動與運動、機器人與專用設備、輸送與搬運；共 80 個）、`core/migrations/` 換用對照、走線固定面與全場檢查的安裝關係認得共用模型（`coreModel`／`coreModelPart`／`cableHost`）、目錄頁搜尋 |
| 1.9.0 | 2026-10-05 | 市購小件共用模型：三色燈、HMI、急停、盒型感測器、安全光柵、力覺感測器、條形光、穹頂光（`models/indicators.js`、`sensors.js`、`lights.js`） |
| 1.8.1 | 2026-10-05 | ffmpeg／ffprobe 的預設位置改成共用的 `tools/bin/`（原本在軍規專案的 `tools/bin/`）；`setup.ps1 -Ffmpeg` 會把舊位置的搬過去 |
| 1.8.0 | 2026-10-04 | 結構檢查 `structure`（check、pre-commit）、`docs/` 萬用忽略規則 |
| 1.7.0 | 2026-10-04 | 錄影步驟 `offset`／`speed`、`targetSeconds`、`far`、`glandShots` |
| 1.6.0 | 2026-10-04 | 成品匯出（`export.mjs`：網站壓縮檔、單一 HTML、MP4）、`zip.mjs`、離線伺服器、範本接上錄影；Python 錄影接收端退役 |
| 1.5.0 | 2026-10-04 | `verify.cables` 的 variants／apply／times、結果判斷修正、`core/anim/sampling.js`、`solidMeshes`；根目錄配線與電盤工具退役 |
| 1.4.0 | 2026-10-04 | 通用電控與配線檢查（`electrical`）、元件表 `schedule`、相機模型、第二段範例、用戶名稱檢查（`names`） |
| 1.3.0 | 2026-10-04 | 專案搬進 `project-site/`；`REPO`、`PROJECTS_DIR`、`scopeOf` |
| 1.2.0 | 2026-10-04 | 排程指紋、效能量測、舞台登記 |
| 1.1.0 | 2026-10-04 | 工作區模式（studio）；new-project 複製後設為可寫 |
| 1.0.0 | 2026-10-04 | 開始編號：搬庫後、第四輪統一完成時的 core |
