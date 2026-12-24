# 自動化設備 3D 展示 — 共通規則

這個庫原本是 `Python` 庫底下的 `TestCode/`，2026-10 搬成獨立庫（從頭開始，舊歷史留在原庫）。本檔是 Claude Code 與 Codex 共用的規則（`CLAUDE.md` 以 `@AGENTS.md` 引用），各站自己的規則在 `<專案>/AGENTS.md`。**實作站一律照 `core/SITE-RULES.md`**，框架細節以 `core/README.md` 為準，已拍板的事在 `core/DECISIONS.md`，改版紀錄在 `core/MIGRATION.md`，待辦事項在 `PENDING.md`。

## 與使用者合作的方式

- **語言**：一律用繁體中文（台灣用語）回覆。程式碼、指令、檔名保持英文；程式註解用繁體中文；commit 訊息用英文。
- **要拍板的事用選項對話**：設計取捨、方案選擇都整理成 1～4 題、每題 2～4 個選項，推薦項放第一並標「（建議）」。有合理預設值的小事不必問。
- **提交與推送**：階段完成、檢查通過就直接 commit，不必問。**推送只在使用者要求時才做**；推送到 `main` 會觸發 Pages 檢查與發布。
- **不進版控**：各專案 `docs/`（使用者給的圖面、照片、影片、規劃與成本資料）、`TEMP/`、`question_log.txt`、ffmpeg 執行檔、元件資料庫 `studio/data/`。`.gitignore` 的 `/project-site/*/docs/` 已涵蓋新專案。
- **使用者自己也會改檔、提交**：改檔前先看 `git status`。有未提交改動的檔案**絕對不要** `git checkout`／`restore`／`stash`（曾經這樣弄丟過工作，只能事後重做）。
- 使用者要求「先討論不改」時，只討論、不動檔案。
- **不得顯示用戶名稱**（2026-10-04 拍板，所有代理都要遵守）：任何子專案的網頁、標籤、`project.json`、README、`AGENTS.md`、程式註解、review、commit 訊息都不得出現用戶（客戶）名稱，即使評估文件或提示詞裡有；改用中性描述（例如「回收物自動分揀展示機」）。名單只放本機 `.private/client-names.txt`（不進版控，一行一個）；`check.mjs` 的 `names` 檢查與 pre-commit 會擋（英文名稱整字比對、中文子字串比對；使用者拍板保留的內容在同一行標 `names-allow: <原因>`，2026-12-16 起）。新案匯入或產生後，先把用戶名稱加進名單再檢查。設備廠牌與零件供應商（例如手臂型號）不算用戶名稱。
- **待辦事項一律記在根目錄的 `PENDING.md`**（進版控），包括規劃中的工作、待使用者提供或待現場確認的事。完成就打勾或刪掉。規則檔（AGENTS.md、CLAUDE.md）只記已經拍板的事和慣例，不放待辦。

## 環境

- 安裝：`powershell -ExecutionPolicy Bypass -File scripts\setup.ps1 [-All]`（會一併安裝 git hook），需求見 `REQUIREMENTS.md`。
- 啟動網頁：`scripts\start.cmd`（不帶參數只開 vs3d 介面 8780；`-Site` 展示網站 8770、`-All` 兩個都開、`-Station <名稱>` 開某一站），停止：`scripts\stop.cmd`。腳本一律放在 `scripts/`，`.ps1` 存成 UTF-8 BOM。
- **3D 專案只需要 Node.js 22 以上**（開發機 26.13.0），沒有 npm 套件；three.js（r187）、Rapier、MuJoCo 等放在 `core/vendor/`。瀏覽器檢查用 Chrome 或 Edge（可設 `CHROME_PATH`）。
- Python 3.14（一般版，不要 `3.14t`）＋ `requirements.txt` 只給選用工具用（錄影稽核、電路圖、視覺採購品項表、pvlib 交叉驗證）；成本表已改在 3D工作室平台維護與匯出。
- Node 端跑 core 模組要加 `--import ./core/tools/register.mjs`（解析 `three` 與 `@core/`）。`core/tools/run.mjs` 會自動加上。
- Shell 是 Windows 上的 Git Bash 或 PowerShell 5.1。
- **與 AutoSequence 同機開發時，整機 CPU 不得超過 80%**（使用者 2026-10-21 要求）：完整檢查、`shots.mjs`、`scene-dump.mjs`、`ui-check.mjs`、長時間的鎖步聯調經 `powershell -NoProfile -ExecutionPolicy Bypass -File "D:\Working Space\AutoSequence\temp\cpu-cap.ps1" -Percent 50 -Command "<指令>"` 執行（所有包裝行程共用一個上限；`-Command` 一次只放一個指令，不要用 `;` 串接），重工作一次只跑一個。找不到 `cpu-cap.ps1` 時先問，不要改寫 AutoSequence 的檔案。

## 結構

| 位置 | 內容 |
|---|---|
| `core/` | 共用框架（以 importmap `@core/` 引用）：geom（形狀、材質、五金、地面）、models（95 個參數化模型＋目錄頁：市購品一律放這裡——手臂、輸送與搬運、相機與視覺、氣動與運動、夾爪、指示與感測小件、實驗室與製程設備、光伏；各站換用的對照在 `core/migrations/`）、anim（時間軸、步驟序列、到位閘門、取樣時間）、examples（範例頁：第二段電控／配線／相機、物理、手臂動力學、日照、鋼構與管路、3D Tiles、天候、CFD）、optics（光學計算 L1、打光與模擬影像 L2）、physics（剛體 Rapier 決定性版、XPBD 線材與布料、PBF 粒子流體）、machine（設計資料 `machine.json`：格式、修改紀錄，1.31.0 起可編譯成場景與動作）、modules（機構模組：元件＋加工件組成的機構，對應真實設計；契約、`modules` 檢查與目錄頁分頁，1.26.0 起，第一批模組待 D2）、robot（IK、手臂可達檢查、MuJoCo 手臂動力學、負載估算、移動計時與手臂標記）、solar（日照、追日、遮陰、全年發電）、geo（地形、GeoTIFF、LAS／LAZ、OBJ、3D Tiles）、structure、piping、weather、cfd（外部 CFD 結果讀檔與顯示）、math（決定性數學函式）、twin（AutoSequence 數位孿生的 SPE 端：Twin Protocol v2 server，2026-11-11 起為選配外接後端，說明在 `core/twin/README.md`）、ui（stage、player、viewer-workspace）、electrical、movie、verify、template、tools；版本號在 `core/VERSION`，core 需求登記在 `core/REQUESTS.md` |
| `project-site/<專案>/` | 所有展示專案（之後新增的也放這裡）。`web/`（網站；`web/js/project.js` 是網頁與檢查共用的場景）、`project.json`（首頁說明、`coreVersion`、`checks.quick`／`checks.full`、`variants`、`ui`）、`tools/`（專案自有檢查）、`review/`（檢查結果，進版控）、`docs/`（只留本機）、`AGENTS.md`／`CLAUDE.md`（該站規則）、`.claude/settings.json`（寫檔關卡） |
| `tools/` | 跨專案工具：干涉回歸、跨站視覺檢查（`verify-vision.mjs`）、外部 CFD（`cfd/`）、機構概念設計包（`mech/`，build123d 出 STEP＋尺寸表）、案場天候資料下載（`weather/fetch-tmy.mjs`，PVGIS）、`core/solar` 與 pvlib 交叉驗證（`solar-pvlib/`）、電路圖、錄影稽核與驗證（`movie-export`；MP4 輸出是 core 的 `export.mjs --mp4`；配線與電盤檢查已移到 core 的 `electrical`）；`bin/` 是各站共用的 ffmpeg／ffprobe（`setup.ps1 -Ffmpeg` 下載，不進版控） |
| `scripts/` | 腳本：`setup.ps1`（環境設定）、`start`／`stop`（`.ps1`＋可點兩下的 `.cmd`，網頁啟動與停止，PID 與輸出在 `logs/`）；搬庫腳本已在 2026-11-12 移除（搬庫 2026-10 完成，要看時從 git 歷史找） |
| `studio/` | 3D 動畫生成應用程式（從本庫啟動介面時也能對 `project-site/` 的站下指令：本庫模式，只提交該站路徑、每次開本機分支）：命令列 `node studio/vs3d.mjs`＋網頁介面 `vs3d ui`（第一段、第二段、審查補強、評估平台；說明見 `studio/README.md`，測試 `node --test "studio/test/*.test.mjs"`）；元件資料庫（介面「元件庫」、`vs3d parts`，SQLite 檔 `studio/data/studio.db` 只留本機） |
| `.githooks/` | pre-commit 範圍檢查 |
| `.github/workflows/` | `pages.yml`：PR 跑快速檢查；推送到 `main` 時快速檢查、建置、發布 Pages（只改 `studio/` 時不跑）；快速檢查分 5 個工作平行跑（core 本身＋站分 4 組），只改某幾站時只跑那幾站（`core/tools/ci-check.mjs`）。`studio.yml`：改 `studio/` 時跑 studio 測試。`scope.yml`：PR 範圍檢查 |
| `PENDING.md` | 待辦事項 |

23 個專案（都在 `project-site/`）：AutomaticAcid-BaseTitration（酸鹼滴定）、ChemicalTankWashing（200L 化學桶清洗＋填裝線）、MilitaryGradePC（軍規筆電 QC 線）、PCB-CopperAssembly（散熱銅片植入）、RobotArmPressSSD（USB 接頭壓合）、shutter assembly（快門葉片組裝，資料夾名稱有空白）、WorkpieceMeasurement（杯體 AOI＋共焦量測）、RecycleSorter（回收物分揀，vs3d 產生後匯入）、SolarDismantling（太陽能板拆框機器人上下料）、PlumbingFixtureInspection（水五金外觀 AOI）、WheelHangingAutomaticLine（輪框吊掛線手臂下掛）、ParkingEMS（停車場光儲充能源服務，三種場型）、StatorHeightMeasurement（定子轉子下料與高度檢測，四種量測方案）、TeflonWelding（襯 PTFE 桶內焊道自動焊接＋兆赫波檢測）、AluminumHydrogen（鋁基產氫燃料電池 5 kW 發電）、DRAM-Inspection（SOCAMM 記憶體檢測組裝）、MotorBodyAOI-1st（馬達本體 AOI，舊機擴充）、MotorBodyAOI-2nd（馬達本體 AOI 新機）、WaferInspection（晶圓表面 AOI 方案評估）、BarrelLidProcessing（PTFE 襯裡桶蓋開孔焊接切平，3D工作室真代理建站）、ServerMigration（伺服器自動上機，NACHI 手臂走地軌，3D工作室真代理建站）、PanelEFEM（面板級封裝 EFEM，Tray 盤料件逐塊送後段設備加工再放回）、PanelFOUP（Panel FOUP 生產線自動化，射出後段到出貨四段）。

**新專案一律放在 `project-site/<專案>/`**（`new-project.mjs` 會自動放在這裡）。專案裡的 Node 工具往庫根目錄要寫 `../../core`、`../../tools`；網頁的 importmap 是網址相對路徑（`../core/`），不用改。

## 常用指令

```powershell
node core/tools/serve.mjs                         # http://127.0.0.1:8770/（首頁、/core/catalog/、/<專案>/）
node core/tools/check.mjs [專案…] [--quick] [--only 名稱] [--core-only | --shard i/n] [--jobs N]   # 統一檢查（--core-only 只跑 core 本身、--shard 每 n 站取 1 組，CI 用；--jobs 同時跑 N 站）
node core/tools/ui-check.mjs <專案> --port <p> --shots TEMP/<資料夾>   # 四種尺寸互動測試＋截圖
node core/tools/shots.mjs [專案…] --out TEMP/<新> --compare TEMP/<基準> --port <p>   # 桌面截圖回歸
python core/tools/compare-review.py TEMP/<review 基準>   # review JSON 比對（忽略時間與雜湊）
node core/tools/new-project.mjs <資料夾> "<標題>" ["一句說明"] [--machine]   # 由範本建立新專案（含規則檔與寫檔關卡）；--machine：設備寫在 web/machine.json，用 3D工作室的「編輯」分頁擺
node core/tools/export.mjs <專案> [--zip] [--html] [--mp4]   # 成品匯出到 TEMP/exports/：網站壓縮檔（雙擊離線開）、單一 HTML、MP4（全自動）；<專案…> --measure：在展示電腦上雙擊就量幀率的壓縮檔
node core/tools/hero.mjs <專案> --view iso --t 20 --studio   # 離線主圖：光線追蹤的靜態圖（提案、簡報封面），輸出到 TEMP/hero/
node core/tools/twin.mjs <專案> --port 7600 --sse 8776      # 數位孿生 server（選配；AutoSequence Twin Hub 連入；網頁 ?twin=8776 觀看）；需要相鄰的 AutoSequence/schema（版本鎖在 core/twin/automation-schema.lock.json）
node core/tools/scene-dump.mjs <專案> --out TEMP/<檔>.json      # 場景傾印（每個網格、燈光、走線五金）；--diff <前> <後> 比對，換用 core 模型或改 core 前後各傾印一次
node core/tools/install-hooks.mjs                 # 安裝 pre-commit 範圍檢查（clone 後一次）
node core/tools/check-scope.mjs --scope <範圍> <路徑…>   # 手動檢查路徑是否在範圍內
node studio/vs3d.mjs parts search <關鍵字…> [--project 專案] [--json]   # 查元件資料庫：選型、單價、哪些專案用過（show <id> 看單一元件）
node tools/verify-interference.mjs [專案…]         # 四站干涉回歸；配線與電盤檢查是 check.mjs 內建的 electrical
```

## 範圍（子專案規則）

- **範圍**：各專案資料夾（`project-site/<專案>/`）、`core/`、根目錄 `tools/`、`studio/`，其餘根目錄檔案算 root。共用檔 `core/REQUESTS.md`、`PENDING.md` 任何範圍都可以改。
- **主 session**（從根目錄啟動）可以跨範圍；改 core 照「檢查與回歸的做法」。
- **子專案 session**（從 `project-site/<專案>/` 啟動的 Claude Code 或 Codex）只改自己的資料夾，加上根目錄 `TEMP/` 的暫存。
  - core 缺功能時，先在專案內暫代，並登記到 `core/REQUESTS.md`；由主 session 實作（基準截圖＋全專案檢查），再讓各站改用。
  - 要開 PR 時，分支名稱用 `<範圍>/<說明>`。專案名稱用小寫、空白換成 `-`，例如 `shutter-assembly/blade-detail`。
- **強制機制**（防誤改，不是防惡意；判定邏輯都在 `core/tools/check-scope.mjs`）：
  - **pre-commit**：在範圍資料夾（`project-site/<專案>/`、`core/`、`tools/`、`studio/`）內執行 `git commit` 時，只能提交該範圍的檔案；在根目錄提交不限制。
  - **PR CI**（`scope.yml`）：分支名稱是 `<範圍>/…` 時，只能改該範圍；其他分支名稱不限制。
  - **Claude Code 寫檔關卡**：各專案 `.claude/settings.json`（`node "$CLAUDE_PROJECT_DIR/../../core/tools/scope-guard.mjs"`） 的 PreToolUse 呼叫 `core/tools/scope-guard.mjs`，擋下寫到範圍外的 Write／Edit／MultiEdit／NotebookEdit。shell 指令擋不到，靠前兩項。
  - **Codex**：從專案資料夾啟動並用 `--sandbox workspace-write`。沙箱擋住共用檔時，把 core 需求或待辦寫在回報裡，由主 session 登記。
  - **其他代理工具**：GitHub Copilot 讀 `.github/copilot-instructions.md`，只指向本檔。不管用哪個工具，最後都要過 pre-commit（用戶名稱、結構、範圍）與 PR CI。
  - **結構檢查**（`check.mjs` 內建 `structure`，pre-commit 也查這次提交到的站）：站要有 `project.json`（`title`、`summary`、`coreVersion`）、`AGENTS.md`、`CLAUDE.md`、寫檔關卡，`docs/` 不進版控，網頁連 favicon、importmap 用 `@core/`。手動建的資料夾通常過不了，**新站一律用 `new-project.mjs` 建立**。
- **各站規則**：規格摘要與已拍板事項放在 `project-site/<專案>/AGENTS.md`（同資料夾的 `CLAUDE.md` 只有 `@AGENTS.md`）。新專案由 `new-project.mjs` 從範本帶出這些檔案。
- **開發流程**：規格 → new-project → 盤點 core 與元件庫 → project.js → 排程 → main.js 與 verify（可平行）→ check → 截圖 → 評估簡報（新站）→ commit → PR → Pages。每一步的做法與完成定義見 `core/SITE-RULES.md`。
- **core 版本**：`core/VERSION` 用語意化版本；各專案 `project.json` 的 `coreVersion` 記錄最後一次驗證通過的 core 版本。core 有 API 或外觀改變時升版、記進 `core/MIGRATION.md`，各站驗證通過後再更新 `coreVersion`。

## 實作站的規範

- **實作或修改任何站，一律照 [`core/SITE-RULES.md`](core/SITE-RULES.md)**：閱讀順序、開工步驟、實作規則、完成定義、新站的評估簡報，以及各工具（Claude Code、Codex、平行代理、3D工作室）的差異。VS Code 的 Claude Code 可以用 `/site` skill 照著走。API 的寫法在 [`core/README.md`](core/README.md)「統一寫法」。規則只維護這兩份，其他文件（本檔、站的 `AGENTS.md`、studio 的工作區規則、copilot 說明）都只放連結，不另外抄一份。
- **場景與成本表一致**（2026-10-06 拍板，評估平台 Q9）：寫法見 `core/SITE-RULES.md`「模型、材質與成本一致」；新站（`project.json` 的 `"strict": true`）的 `bom` 落差會擋，舊站只警告。
- **共用功能優先放 core**：專案內發現可共用的寫法，先在專案暫代，再搬進 core，然後各站改用。
- **共用的東西不放在某一站的資料夾**（2026-10-05 拍板）：多站會用到的執行檔（ffmpeg／ffprobe 在 `tools/bin/`）、跨站的檢查與工具放根目錄 `tools/`；站的 `tools/` 只放該站自己的檢查與產生器。

## 檢查與回歸的做法

- **`check.mjs` 內建項目**：`imports`、`structure`、`names`、`determinism`、`layout`、`scene`（干涉＋閃爍，部署前也會擋）、`electrical`（配線與電盤）、`physics`（剛體、線材、布料、流體的烘焙）、`bom`（場景 ↔ 平台 BOM，只警告）、`solar`（`verify.solar` 的冬至列間遮陰與對照組）、`dynamics`（`verify.dynamics` 的手臂峰值扭矩與負載力矩，只警告）、`motion`（core 手臂的關節速度、可動範圍、跳動，只警告）、`ui`（只在完整檢查跑；平行執行時設 `UI_PORT`），再加上 `project.json` 列的自有檢查。core 本身另有 `models`、`physics`、`dynamics`、`solar`（Node 與瀏覽器雜湊）、`engineering`、`examples`、`twin`、`structure`、`names` 檢查（不指定專案時才跑）。
- **改 core 或渲染時**：
  1. 先拍基準：`git worktree add <暫存資料夾> HEAD`，在 worktree 裡跑 `shots.mjs --out TEMP/shots-<名>-base`，用完 `git worktree remove`。
  2. 改完比對：全部站的桌面截圖要 0 張超過門檻（`shots.mjs` 不指定專案就是全部）。刻意的外觀改變要逐張看過，並記進 `core/MIGRATION.md`。
- **review JSON**：只有時間戳、`seconds`、`generated` 改變的，提交前先還原。有實質內容變化的才提交。根目錄 `tools/review/*.json` 的 sourceHash 會隨程式改變，連同程式一起提交。
- 站層級的檢查規則（allow 要窄、換用 core 模型三樣都要比、`userData` 標記、閃爍改幾何）在 `core/SITE-RULES.md`「檢查規則不放水」。
- 完整檢查（全部專案）要數十分鐘，MGPC 的 scene 約 90 秒，可以放到背景執行。

## 平行代理的慣例（主 session 派出的代理）

- 主 session 派出的代理在根目錄執行，不受寫檔關卡限制，靠以下約定：
- 每站只派一個代理，**代理只改自己那站**加上 `TEMP/<簡稱>*`；core 由主 session 修改。
- 每個代理分配不同的 port 區段（避開 8770、8771、8790），`UI_PORT` 與 `shots --port` 也要錯開。
- 代理不 commit、不 checkout。主 session 審過回報後，重新產生 `ui-check.json`、還原只有時間戳變動的 review，再逐站提交。
- 代理提出的 core 建議，由主 session 判斷後統一實作，再讓各站改用。

## 踩過的坑

- **Git Bash heredoc 會吃掉 `\n`、`\t`、`\\`**：含反斜線的內容用 Write／Edit 工具寫。經 heredoc 交給 Python 的替換字串也可能出錯，寫完要檢查結果。
- **PowerShell 5.1 讀沒有 BOM 的 UTF-8 腳本會變亂碼**：`.ps1` 一律存成 UTF-8 BOM。
- **化學桶用按需重繪（onDemand）**：狀態改變要 `invalidate`。標籤等每格的量測不能依賴下一格補正。
- **GitHub API 未登入每小時只能呼叫 60 次**：監看 Actions 時輪詢間隔至少 30 秒。
- **review JSON 不要寫入耗時**：`run.mjs` 已經拿掉 `seconds`，否則每次跑檢查都會產生差異。
- **Windows 的 casadi＋nlopt**：import cadquery 後 python.exe 結束時可能崩潰。之後做 STEP 轉換時要注意，解法是替換 nlopt。

## 框架的使用者拍板紀錄

已拍板的事（統一輪次、3D工作室、元件資料庫、評估平台、AutoSequence 孿生、物理擴充、太陽能平台、開發機環境等）記在 [`core/DECISIONS.md`](core/DECISIONS.md)。設計取捨前先查那份，新的拍板也寫在那裡；各站的拍板紀錄在各站的 `AGENTS.md`。
