// 流程主體：規劃 → 提問 → 開發 → 檢查 ⇄ 修正 → 審查 → 渲染與細節補強 → 完成；第一段完成後出卡片問要不要開始第二段（電控、電盤、配線、相機），
//   第二段走同一套流程（規劃寫 .studio/plan/segment2.md／json、開發不能改第一段的排程指紋），角色依段落指派（roles.mjs SEGMENT_DEFAULTS）。
// 原本：規劃 → 提問 → 開發 → 檢查 ⇄ 修正 → 審查 → 渲染與細節補強 → 完成。狀態存在 .studio/state.json，隨時可以中斷後用 resume 續跑。
//   自我檢查（2026-11-07）：每段開發後第一次檢查通過並截圖，續接同一個開發工作階段看自己的截圖修一次（studio.json selfReview，預設 2），再檢查 → 審查
//   參考站（2026-11-07，lib/references.mjs）：規劃、開發、審查、補強時把本庫 1～2 個已完成的站唯讀交給代理看細節水準
//   每輪：開工前 commit → 記雜湊 → 執行代理 → 比對還原（越界）→ 角色範圍檢查 → commit → 記錄 rounds.jsonl
//   品質迴圈：快速檢查 → 完整檢查（含 ui 四尺寸）→ 截圖；失敗就回送修正角色，同一項連續失敗 3 次轉成提問
//   審查（計畫書 4.7）：看截圖、比對拍板事項與規則；必修項自動送修正 → 重新檢查 → 再審查（最多 3 次）
//   補強：記下基準（commit、排程指紋、效能、截圖）→ 補強角色 → 守門檢查（檢查全過、指紋與空間檢核不變、效能在預算內，
//         沒過就退回補強角色，最多 3 次）→ 前後對照頁 → 使用者接受／要求調整／整批還原
import { existsSync, writeFileSync, mkdirSync, renameSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { adapterFor, runAgent } from './adapters/index.mjs';
import { agentEnv, AUTH_MODES, loadSystem } from './agent-auth.mjs';
import { resolveRole, loadRoleContext } from './roles.mjs';
import { paths, projectPaths, acquireLock, addClientNames, readClientNames, redactNames, addProjectNames, writeSpecSummary } from './workspace.mjs';
import { snapshot, verifyAndRestore } from './isolation.mjs';
import { applyAnswer as opticsAnswer } from './optics-card.mjs';
import { loadQuestions, pendingQuestions, askInteractive, writeAppQuestion, readAnswer, printQuestion } from './questions.mjs';
import { runChecks, takeShots, failureSummary, runFingerprint, runCycle, compareRenderFingerprint, scheduleDiffSummary, runPerf, comparePerf } from './checks.mjs';
import { header, rolePrompt, taskPrompt, chatTurnPrompt, chatFirstNote, answersPrompt, fixAgainPrompt, invalidQuestionsPrompt, mustFixPrompt, renderGuardPrompt, renderRevisePrompt, selfReviewPrompt, scheduleChangeText, scheduleReviewNote, perfReviewNote } from './prompts.mjs';
import { REF_ROLES, refRootFor, pickReferences, prepareReferences, snapshotRefs, diffRefs } from './references.mjs';
import { writeComparePage } from './compare.mjs';
import { componentsOf, checkPlanFiles, importAssessment, writePlanFiles, writeBomSummary } from './assess.mjs';
import * as repoGit from './repo.mjs';
import { buildProjectDeck, renderDeck } from './deck.mjs';
import { registerCoreRequests } from './core-requests.mjs';
import { addLessons, writeLessons } from './lessons.mjs';
import { webTools, webLeaks, isWebEvent, planWebPolicy } from './web-policy.mjs';
import { systemDefaults } from './settings.mjs';
import { isDeploy } from './edition.mjs';
import { overBudget, grantExtra } from './budget.mjs';
import { readPhysicsTable, checkPhysicsTable, physicsResults, backfillPhysics, writePhysicsTable, PHYSICS_PROMPT } from './physics-fit.mjs';
import { checkElectrical, buildCircuit, ELECTRICAL_PROMPT } from './circuit.mjs';
import { buildMech } from './mech.mjs';
import { readRounds } from './dashboard.mjs';
import { REPO } from './util.mjs';
import { readJson, writeJson, writeText, appendJsonl, git, now, readText, rel } from './util.mjs';
import { MACHINE, editedSince, machineText, restoreMachine } from './machine.mjs';
import { readdirSync } from 'node:fs';
import { pickPatterns, writePatternsDoc, citedPattern, patternsDoc, PATTERN_PROMPT } from './patterns.mjs';
import { buildLayout, listSketches, LAYOUT_PROMPT } from './layout2d.mjs';

const REVIEW_LIMIT = 3, RENDER_TRIES = 3;
const pngs = dir => dir && existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.png') && !f.endsWith('.diff.png')).sort().map(f => join(dir, f)) : [];
// 審查的參考圖，最多 12 張：docs/ 第一層的圖優先，剩下的名額由各個抽出資料夾（docs/<檔名>.extract/：Office、CAD、PDF 頁面、影格）
//   與網頁上傳影片的影格（<檔名>-影格-NN.jpg）輪流分配，同一來源等距取樣，不讓一支影片或一份 PDF 占滿
const IMG = /\.(png|jpe?g|webp)$/i;
export const refImages = (J, max = 12) => {
  if (!existsSync(J.docs)) return [];
  const top = [], groups = new Map(), add = (k, f) => groups.set(k, [...(groups.get(k) || []), f]);
  for (const f of readdirSync(J.docs).sort()) {
    if (f.endsWith('.extract')) { for (const g of readdirSync(join(J.docs, f)).filter(g => IMG.test(g)).sort()) add(f, join(J.docs, f, g)); continue; }
    if (!IMG.test(f)) continue;
    const m = /^(.+)-影格-\d+\.jpg$/.exec(f); if (m) add(m[1], join(J.docs, f)); else top.push(join(J.docs, f));
  }
  const list = [...groups.values()], quota = list.map(() => 0);
  for (let left = max - top.length, k = 0; left > 0 && list.some((l, i) => quota[i] < l.length); k = (k + 1) % list.length) if (quota[k] < list[k].length) { quota[k]++; left--; }
  return [...top, ...list.flatMap((l, i) => Array.from({ length: quota[i] }, (_, j) => l[Math.floor(j * l.length / quota[i])]))].slice(0, max);
};

const STREAK_LIMIT = 3;
const GIT_ID = ['-c', 'user.name=vs3d', '-c', 'user.email=vs3d@localhost'];
const short = (s, n = 160) => (s = String(s ?? '').replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n) + '…' : s;

export const loadState = J => readJson(J.state, { stage: J.repo ? 'done' : 'plan', round: 0, sessions: {}, streak: {}, waiting: null, lastCheck: null, violations: [] });   // 本庫的站沒有 vs3d 狀態時視為已完成

/** 續跑開發角色的提示：中斷後續跑；有附意見（vs3d resume --text／--text-file）時照意見改 */
export const resumeBuildPrompt = (seg, note = '') => { const part = seg === 2 ? '第二段' : '第一段';
  return note ? `開發停在中途，使用者看過目前的進度，要求照下面的意見修改。請先照意見改完，再補完${part}還沒做的部分，最後跑快速檢查。\n\n${note}`
    : `上一輪開發中斷了。請檢查目前的進度，繼續完成${part}開發，完成後跑快速檢查。`; };
/** 流程停在開發到審查之間時附意見續跑：回到開發角色的同一個工作階段。不能附時回傳原因 */
export function attachResumeNote(state, note) {
  const at = ['build', 'check', 'self-review', 'review', 'review-fix', 'fix'];
  if (!at.includes(state.stage) || !state.buildStarted) return state.stage === 'done' ? '專案已經完成：用 vs3d change 下修改指令' : `專案目前在「${state.stage}」階段，開發開始後才能附意見續跑`;
  Object.assign(state, { stage: 'build', resumeNote: note, reviewData: null, streak: {} });
  return null;
}

// full：快速檢查通過後是否再跑完整檢查（含 ui）；shots：通過後是否截圖；perf：補強前後是否量效能（測試時可關掉以節省時間）
// stage2：第一段完成後是否出卡片問要不要開始第二段
// review／render：每段完成後是否自動審查、補強；reviewFix：必修項是否自動送修正（override.pick 時先讓使用者挑補強項目，override.focus 限定範圍）
// selfReview：開發後自我檢查幾次（不給就看 studio.json 的 selfReview，預設 2；0 關掉）
// references：是否給參考站（false 關掉）；refRoot：參考站來源的本庫根目錄（不給就自動判斷，null 不用；測試用）
// shotsFn：截圖函式（測試用，預設 checks.mjs 的 takeShots）
export async function runProject(ws, id, { interactive = false, override = {}, maxRounds = 40, timeoutMin = 90, full = true, shots: wantShots = true,
  perf: wantPerf = true, review: wantReview = true, reviewFix: wantReviewFix = true, render: wantRender = true, stage2: wantStage2 = true,
  selfReview, references: wantRefs = true, refRoot: refRootOpt, shotsFn = takeShots, log = console.log } = {}) {
  const P = paths(ws), J = projectPaths(ws, id);
  if (!existsSync(J.dir)) throw new Error(`找不到專案：${J.dir}`);
  let release;
  try { release = acquireLock(ws, id); } catch (e) { log(`■ ${e.message}`); return { status: 'stopped', message: e.message }; }
  const state = loadState(J);
  const save = () => writeJson(J.state, state);
  // 流程開始時給的 --auto-approve、--pick（vs3d.mjs 記在 state.flowOpts）：回答問題後的續跑不帶參數也沿用，流程完成時清掉
  override = { ...override, autoApprove: !!(override.autoApprove || state.flowOpts?.autoApprove), pick: !!(override.pick || state.flowOpts?.pick) };
  if (J.repo && state.flowActive && state.branch && repoGit.branch(J) !== state.branch) {
    release();
    const msg = `本庫的 ${id} 有進行中的 vs3d 流程在分支 ${state.branch}，目前是 ${repoGit.branch(J)}；請切回該分支再續跑（app 不會替你切換分支）`;
    log(`■ ${msg}`); return { status: 'stopped', message: msg };
  }
  // 元件資料庫的清單寫一份到專案裡給代理查（資料庫不存在、是空的、或 Node 版本太舊沒有 node:sqlite 就略過）
  try { const { writeCatalog, writePartsModels } = await import('./parts-catalog.mjs'); const names = readClientNames(ws), redact = s => redactNames(s, names); writeCatalog(J, { redact }); writePartsModels(J, { redact }); } catch { /* 沒有清單不影響流程 */ }
  // 常見錯誤清單（過去審查的必修項通則）寫一份到專案裡給代理看
  try { writeLessons(J, { names: readClientNames(ws) }); } catch { /* 沒有清單不影響流程 */ }
  // 方案樣式（內部產品化 C3，lib/patterns.mjs）：依需求挑 1～2 個寫成 .studio/patterns.md 給規劃角色當骨架
  try {
    const pk = pickPatterns({ J, studioJson: readJson(J.studioJson, {}) }), ids = writePatternsDoc(J, pk);
    if (pk.unknown.length) log(`  ! studio.json 的 patterns 找不到這些樣式：${pk.unknown.join('、')}`);
    if (ids.join('|') !== (state.patterns || []).join('|')) { state.patterns = ids; if (ids.length) log(`  方案樣式（${pk.how === 'set' ? 'studio.json 指定' : '自動挑選'}）：${ids.join('、')}`); }
  } catch (e) { log(`  ! 方案樣式沒有寫出：${String(e.message || e).split('\n')[0]}`); }
  // 規劃角色上網查規格的政策（系統設定；資料庫開不了就用預設值）
  const planWeb = planWebPolicy(await loadSystem().then(s => Object.keys(s).length ? s : systemDefaults()));
  // 提案確認後：把規劃角色寫的元件表匯入元件資料庫（沿用的加使用紀錄，新的標「待確認」）；沒有元件表或讀不了資料庫都不影響流程
  async function importParts() {
    try {
      const { importFromProject } = await import('./parts-import.mjs'); const names = readClientNames(ws);
      const r = importFromProject(J, { redact: s => redactNames(s, names) });
      if (r && (r.reused || r.created)) log(`  元件資料庫：沿用 ${r.reused} 個、新增 ${r.created} 個（標「待確認」，到元件庫審核）${r.existing ? `、之前已匯入 ${r.existing} 個` : ''}`);
    } catch (e) { log(`  ! 元件表沒有匯入元件資料庫：${String(e.message || e).split('\n')[0]}`); }
  }
  const roleCtx = () => loadRoleContext(P.settings, J.studioJson, override);
  // 專案組成（評估平台 Q6）：評估＋成本／3D／AOI；資料庫裡的專案代號（本庫的站是 @<名稱>，和介面相同）
  const comps = () => componentsOf(readJson(J.studioJson, {})), has = c => comps().includes(c), pkey = J.repo ? '@' + id : id;
  async function withDb(fn) {
    const { openPartsDb, defaultPartsDb } = await import('./partsdb.mjs'), db = openPartsDb(defaultPartsDb());
    try { return await fn(db); } finally { db.close(); }
  }
  // 提案確認後（或修改評估後）：提案、可行性各存一版，BOM 匯入成本表（重新匯入前自動留快照）
  async function importAssess(note = '') {
    const names = readClientNames(ws);
    let r;
    try { r = await withDb(db => importAssessment(db, pkey, J, { by: process.env.VS3D_BY || '', redact: s => redactNames(s, names), note })); }
    catch (e) { throw new Stop(`評估資料沒有存進資料庫：${String(e.message || e).split('\n')[0]}`); }
    const b = r.bom;
    log(`  評估資料存進資料庫：提案 v${r.proposal ?? '—'}、可行性分析 v${r.feasibility ?? '—'}${b ? `；BOM ${b.lines} 行（沿用元件 ${b.reused}、新元件 ${b.created}（待確認）、客製 ${b.custom}、工程 ${b.labor}）${b.snapshot ? `，重新匯入前已留快照「${b.snapshot.name}」` : ''}` : ''}`);
    for (const w of b?.warnings || []) log(`    ! ${w}`);
    // 提案確認後再修改評估（修改評估、簡報目視檢查後的內容修改）：規劃角色更新的規格摘要也填回 AGENTS.md（2026-12-20：節拍改成 1604 s 後 AGENTS.md 還寫 1589 s）
    if (state.proposalApproved && writeSpecSummary(J, readClientNames(ws), { onlyChanged: true })) { log('  規格摘要已更新到 AGENTS.md'); commitAll('vs3d: update spec summary'); }
  }
  // 評估＋成本：規劃角色寫的可行性分析與 BOM 先檢查格式；不對就退回（最多 3 次）。回傳 true 表示已經退回、這一步結束
  // 評估簡報（core/SITE-RULES.md）＋逐頁目視檢查（G 項）：產生 → PowerPoint 轉成圖片 → 審查角色逐頁看 →
  //   有「內容」問題（文字太長、數字矛盾）就請規劃角色修改評估資料、重新匯入再產一次（每個專案最多一次）；版面問題記在報告裡給使用者
  async function assessmentDeck() {
    const out = join(J.docs, 'assessment'), build = () => withDb(db => buildProjectDeck(db, ws, J, { outDir: out, log }));
    let r;
    try { r = await build(); } catch (e) { log(`  ! 評估簡報沒有產生：${String(e.message || e).split('\n')[0]}`); return; }
    for (const f of [r.pptx, r.xlsx].filter(Boolean)) log(`  評估簡報與成本表：${rel(ws, f)}`);
    for (const w of r.warnings) log(`  ! ${w}`);
    if (!r.pptx || process.env.VS3D_DECK_REVIEW === '0') return;
    const rd = renderDeck(r.pptx, join(J.studio, 'deck-render'));
    if (rd.error) { log(`  ! 簡報目視檢查略過：${rd.error}`); return; }
    const n = (state.deckReviews || 0) + 1; state.deckReviews = n; save();
    await round('review', taskPrompt('review', 'deckReview', ctxFor({ role: 'review', pngs: rd.pngs.map(f => rel(J.dir, f)), n })), { images: rd.pngs, step: 'deck-review' });
    const res = readJson(join(J.studio, 'reviews', `deck-${n}.json`), null);
    if (!res) { log('  ! 簡報目視檢查沒有寫出結果'); return; }
    const issues = Array.isArray(res.issues) ? res.issues : [], content = issues.filter(i => i.fix === 'content');
    writeText(r.pptx.replace(/\.pptx$/, '-目視檢查.md'), [`# 評估簡報目視檢查（第 ${n} 次）`, '', res.summary || '', '',
      ...(issues.length ? issues.map(i => `- 第 ${i.slide} 頁［${i.kind}／${i.fix === 'content' ? '內容' : '版面'}］${i.where || ''}：${i.text || ''} → ${i.suggestion || ''}`) : ['- 沒有問題']), ''].join('\n'));
    log(`  簡報目視檢查：${issues.length ? `${issues.length} 個問題（內容 ${content.length}、版面 ${issues.length - content.length}）` : '沒有問題'}`);
    if (!content.length || state.deckRevised) return;
    state.deckRevised = true; save();
    await withDb(db => writePlanFiles(db, pkey, J));
    await round('plan', taskPrompt('plan', 'deckRevise', ctxFor({ role: 'plan', issues: content })));
    const errs = await withDb(db => checkPlanFiles(J, db)).catch(e => [String(e.message || e)]);
    if (errs.length) { log(`  ! 修改後的評估檔格式不對（${errs.length} 項），沒有重新匯入：${errs.slice(0, 3).join('；')}`); return; }
    await importAssess('簡報目視檢查後修改');
    try { r = await build(); if (r.pptx) { renderDeck(r.pptx, join(J.studio, 'deck-render')); log(`  評估簡報已依檢查重新產生：${rel(ws, r.pptx)}`); } }
    catch (e) { log(`  ! 評估簡報沒有重新產生：${String(e.message || e).split('\n')[0]}`); }
  }
  // 審查必修裡只要改規劃文件的項目（target: plan）：評估資料寫回 → 規劃角色改 → 檢查格式後重新匯入、重畫 2D 配置圖
  async function reviewPlanRevise(items) {
    const assess = seg() === 1 && has('assess');
    log(`  必修 ${items.map(m => m.id).join('、')} 只要改規劃文件，交給規劃角色`);
    if (assess) await withDb(db => writePlanFiles(db, pkey, J));
    await round('plan', taskPrompt('plan', 'reviewRevise', ctxFor({ role: 'plan', items, assess })), { resume: !!state.sessions[sk('plan')] });
    if (assess) {
      const errs = await withDb(db => checkPlanFiles(J, db)).catch(e => [String(e.message || e)]);
      if (errs.length) log(`  ! 修改後的評估檔格式不對（${errs.length} 項），沒有重新匯入：${errs.slice(0, 3).join('；')}`);
      else await importAssess(`審查必修 ${items.map(m => m.id).join('、')} 修改`);
    }
    if (seg() === 1) relayout();
  }
  // 第二段已核准的排程變更通過審查：目前的指紋成為新基準（第一段的基準另存 base-fingerprint-seg1.json）
  async function acceptScheduleChange() {
    const dir = join(J.studio, 'segment2'), fp = await runFingerprint(ws, id);
    if (!fp.ok) { log(`  ! 排程變更通過審查，但指紋產生不了，先不換基準：${short(fp.error, 120)}`); return; }
    if (!existsSync(join(dir, 'base-fingerprint-seg1.json'))) writeJson(join(dir, 'base-fingerprint-seg1.json'), readJson(join(dir, 'base-fingerprint.json')));
    writeJson(join(dir, 'base-fingerprint.json'), fp);
    state.seg2ScheduleAccepted = true; save();
    log(`  ✓ 已核准的排程變更通過審查，排程指紋換成新的基準${state.seg2ScheduleDiff?.summary?.length ? `（${short(state.seg2ScheduleDiff.summary.join('；'), 160)}）` : ''}`);
  }
  // 規劃文件改過之後重畫 2D 配置圖（有 layout2d.json 才畫）
  function relayout() {
    const lay = buildLayout(J, { title: `${readJson(join(J.dir, 'project.json'), {}).title || J.id}：配置圖（俯視）` });
    if (!lay) return;
    state.layout2d = { ok: lay.ok, items: lay.items, warnings: lay.ok ? lay.warnings : lay.errors };
    log(lay.ok ? `  2D 配置圖已重畫：${lay.items} 個設備${lay.warnings.length ? `，${lay.warnings.length} 個提醒：${lay.warnings.join('；')}` : ''}` : `  ! 2D 配置資料不對，沒有重畫：${lay.errors[0]}`);
  }
  async function assessFormat(what) {
    const errs = await withDb(db => checkPlanFiles(J, db)).catch(e => [String(e.message || e)]);
    if (!errs.length) { state.assessTries = 0; return false; }
    state.assessTries = (state.assessTries || 0) + 1;
    if (state.assessTries > 3) throw new Stop(`${what}的格式修了 3 次還不對：${errs.slice(0, 5).join('；')}`);
    log(`  ! ${what}的格式不對（${errs.length} 項），退回規劃角色`);
    for (const e of errs.slice(0, 8)) log(`    ✗ ${e}`);
    await round('plan', `app 檢查 \`.studio/plan/\` 的可行性分析與 BOM，發現下列問題，請修正後結束（格式照原本的任務說明）：\n\n${errs.map(e => '- ' + e).join('\n')}`, { resume: true });
    return true;
  }
  // 段落：工作階段與角色指派分段（第二段的開發不續接第一段的工作階段）
  const seg = () => state.segment || 1, sk = role => seg() === 2 ? role + '@2' : role, resolve = role => resolveRole(role, roleCtx(), seg());
  // 自我檢查次數：命令列 ＞ 專案 studio.json 的 selfReview ＞ 2（2026-11-14 起；開發代理也能用 snap.mjs 自己看畫面）；限制在 0～3
  const selfReviewMax = () => { const v = Number(selfReview ?? readJson(J.studioJson, {}).selfReview ?? 2); return Math.max(0, Math.min(3, Math.floor(v) || 0)); };
  // 參考站：挑選結果改變時才重新複製規格摘要並記一行
  const refRoot = refRootOpt !== undefined ? refRootOpt : refRootFor(ws, J);
  let refCache = null;
  function referencesFor(role) {
    if (!REF_ROLES.has(role) || !has('3d')) return [];      // 只做評估的專案用不到
    const pick = pickReferences({ root: refRoot, J, studioJson: readJson(J.studioJson, {}), enabled: wantRefs }), key = pick.list.map(s => s.name).join('|');
    if (refCache?.key !== key) {
      refCache = { key, refs: prepareReferences(ws, J, pick.list, refRoot) };
      if (pick.unknown.length) log(`  ! studio.json 的 references 找不到這些站：${pick.unknown.join('、')}`);
      if (key) log(`  參考站（${pick.how === 'set' ? 'studio.json 指定' : '自動挑選'}）：${pick.list.map(s => s.name).join('、')}`);
      state.references = pick.list.map(s => s.name);
    }
    return refCache.refs;
  }
  // 費用上限（內部產品化 A4，lib/budget.mjs）：每一步開始前檢查；超過就出提問卡片（提高上限並繼續／先停下），回傳 true 表示已經轉成提問
  async function budgetGate() {
    const system = await loadSystem();
    if (!Object.keys(system).length) return false;          // 資料庫開不了：沒有上限可比
    const roots = [P.projects, !P.repo && existsSync(join(REPO, 'project-site')) ? join(REPO, 'project-site') : null];
    const over = overBudget({ system, rounds: readRounds(J.rounds), roots, user: process.env.VS3D_BY || '', extra: state.budget || {} });
    if (!over) return false;
    const n = (state.budgetAsks || 0) + 1, qid = `vs3d-budget-r${state.round}-${n}`;
    state.budgetAsks = n;
    state.budgetOver = { ...over, base: over.kind === 'project' ? Number(system['budget.projectUsd']) : Number(system['budget.userMonthUsd']) };
    const what = over.kind === 'project' ? `這個專案的代理費用累計 US$${over.spent}，已達每案上限 US$${over.cap}` : `${over.user} 這個月（${over.month}）的代理費用累計 US$${over.spent}，已達每人每月上限 US$${over.cap}`;
    log(`\n■ 費用上限：${what}；流程停在「${state.stage}」之前`);
    writeAppQuestion(J, { id: qid, header: '費用上限', question: `${what}。要提高上限繼續嗎？`,
      options: [{ label: '提高上限並繼續', description: `再給 US$${state.budgetOver.base}（在補充說明寫數字可以改金額），從「${state.stage}」繼續` },
        { label: '先停下', description: '流程停在這裡；之後可以請管理者調整系統設定的上限再續跑' }], recommended: 1 });
    state.waiting = { askedBy: 'app', ids: [qid] };
    save();
    return true;
  }
  const abort = new AbortController();
  const onInt = () => { log('\n中斷：停止代理，狀態已保存，之後用 vs3d resume 續跑。'); abort.abort(); };
  process.once('SIGINT', onInt);

  // ---------------------------------------------------------------- 一輪
  // prompt 可以是函式 (續接了沒有) => 文字：續接不到原本的工作階段時要補上共通開頭（自我檢查用）
  // step：同一個角色的特別步驟（例如 'self-review'），記在 rounds.jsonl 與記錄檔名
  async function round(role, prompt, { resume = false, images = [], step = '' } = {}) {
    if (state.round >= maxRounds) throw new Error(`已達 ${maxRounds} 輪上限（--max-rounds 可調整）`);
    // 上一輪的併改還沒確認：不開新的一輪（開工前的「Changes before round」會把沒確認的內容提交掉）
    if (state.concurrent) throw new Stop(`第 ${state.concurrent.round} 輪有併改（${state.concurrent.files.join('、')}）還沒確認，請先回答問題 ${state.concurrent.qid}`);
    const rc = resolve(role), adapter = adapterFor(rc.cli);
    // 認證（訂閱帳號或 API 金鑰）：金鑰沒設好就在這裡停下；工作階段存在各認證方式自己的設定目錄，換了就不能續接
    const auth = await agentEnv(rc.cli);
    const prev = state.sessions[sk(role)], sameAuth = (prev?.auth || 'subscription') === (auth.mode || 'subscription');
    const sessionId = resume && prev?.cli === rc.cli && sameAuth ? prev.sessionId : null;
    if (resume && prev && prev.cli !== rc.cli) log(`  ! ${role} 上次用 ${prev.cli}，這次指派為 ${rc.cli}：無法續接，改開新的工作階段`);
    else if (resume && prev && !sameAuth) log(`  ! ${role} 上次用${AUTH_MODES[prev.auth || 'subscription']}，這次是${AUTH_MODES[auth.mode]}：無法續接，改開新的工作階段`);
    commitAll(`Changes before round ${state.round + 1}`);
    // 參考站：程式資料夾唯讀加進來（Claude 的 --add-dir；Codex 的沙箱本來就能讀），整站禁止寫入，本機資料禁止讀取；
    //   工作區模式的參考站在工作區外，另外比對雜湊（本庫模式由 diffOutside 涵蓋）
    const refs = referencesFor(role), refSnap = !J.repo && refs.length ? snapshotRefs(refs) : null;
    const startHead = git(J.dir, ['rev-parse', 'HEAD']).trim(), snap = J.repo ? repoGit.snapshotOutside(J) : snapshot(ws, id), scope = roleScope(role, J);
    const n = ++state.round, t0 = now();
    state.lastRole = role;
    log(`\n▶ 第 ${n} 輪 ${role}${step === 'self-review' ? '（自我檢查）' : ''}${seg() === 2 ? '（第二段）' : ''}（${adapter.label}${rc.model ? ' ' + rc.model : ''}${rc.effort ? ` effort=${rc.effort}` : ''}${sessionId ? '，續接' : ''}）`);
    save();
    // 本庫模式的併改偵測：使用者在同一個工作目錄改檔，代理改的檔案如果也被使用者改了，這一輪不提交、轉成提問
    let tracker = null;
    if (J.repo) try { tracker = repoGit.createEditTracker(J.dir); } catch (e) { log(`  ! 併改偵測沒辦法啟動（${e.message}），這一輪照舊提交`); }
    const webEvents = [];
    const onEvent = e => {
      if (tracker) try { tracker.on(e); } catch (err) { tracker = null; log(`  ! 併改偵測中斷（${err.message}），這一輪照舊提交`); }
      if (isWebEvent(e)) webEvents.push(e);
      printEvent(e, log);
    };
    const res = await runAgent(adapter, {
      cwd: J.dir, prompt: typeof prompt === 'function' ? prompt(!!sessionId) : prompt, sessionId, model: rc.model || undefined, effort: rc.effort || undefined,
      readDirs: [P.core, ...refs.map(r => r.web).filter(d => existsSync(d))], allowWrite: scope.allow, denyWrite: [...scope.deny, ...refs.map(r => r.dir)], denyRead: refs.flatMap(r => r.noRead), images,
      logFile: join(J.logs, `round-${String(n).padStart(2, '0')}-${role}${step ? '-' + step : ''}${seg() === 2 ? '-s2' : ''}.jsonl`), timeoutMs: timeoutMin * 60000, signal: abort.signal,
      env: auth.env, unsetEnv: auth.unset, settings: auth.settings,
      ...(role === 'plan' ? webTools(planWeb, rc.cli) : {}),       // 規劃角色可以上網查規格（D 項；系統設定可關）
    }, onEvent);
    let edits = null;
    if (tracker) try { edits = tracker.finish(); } catch (e) { log(`  ! 併改偵測中斷（${e.message}），這一輪照舊提交`); }
    // 本庫模式：專案外的變動只警告（可能是使用者同時在改；代理已被寫檔關卡與沙箱擋在專案外），不自動還原
    //   本庫模式的角色範圍檢查：別人同時改的檔（edits.others）不算越界；沒有併改偵測結果時只警告、不寫回
    const iso = J.repo ? { violations: [], warnings: repoGit.diffOutside(J, snap) } : verifyAndRestore(ws, id, snap), roleViol = enforceRoleScope(role, J, startHead, edits);
    for (const w of iso.warnings || []) log(`  ! 專案外有變動：${w.path}（${w.change}）；可能是你同時在改，app 沒有動它，請自行確認`);
    if (iso.skipped?.length) log(`  · 同時在跑或這段時間有人動過的專案不比對：${iso.skipped.join('、')}`);
    const refViol = refSnap ? diffRefs(refs, refSnap) : [];
    for (const w of refViol) log(`  ! 參考站有變動：${w.area} ${w.path}（${w.change}）；那是本庫的工作目錄，app 沒有還原，請自行確認`);
    const webViol = webLeaks(webEvents, readClientNames(ws));     // 查詢字串或網址帶了用戶名稱：送出去收不回，記為違規提醒使用者
    if (webEvents.length) log(`  上網 ${webEvents.length} 次${webViol.length ? `，其中 ${webViol.length} 次含用戶名稱` : ''}`);
    const violations = [...iso.violations, ...roleViol, ...refViol, ...webViol];
    if (role === 'plan') syncClientNames();
    for (const v of violations) log(`  ⚠ 越界：${v.area} ${v.path}（${v.change}）${v.restored ? '→ 已還原' : v.warnOnly ? `→ ${v.why}，app 沒有動它，請檢查` : '→ 未能自動還原，請檢查'}`);
    const message = `${J.repo ? 'vs3d ' : ''}Round ${n} (${role}): ${short(res.text.split('\n').find(l => l.trim()) || 'no summary', 60)}`;
    if (edits?.others.length) log(`  ! 代理執行中，本站還有 ${edits.others.length} 個檔案被別人改過（代理沒有改它們）：${short(edits.others.join('、'), 200)}；沒有和代理重疊，不算越界、不還原，會一起提交`);
    // core 缺功能：代理寫的 .studio/core-requests.json 由 app 登記（代理改不到 core/REQUESTS.md）
    //   本庫模式：core/REQUESTS.md 是任何範圍都可以改的共用檔，跟著這一輪一起提交到站的分支，PR 時一起審（2026-12-20 起；之前留在工作目錄不提交，
    //   會擋住 rebase 與切換分支）。登記前那個檔已經有使用者沒提交的改動時不一起提交，只提醒
    let shared = [];
    try {
      const reqDirty = J.repo && repoGit.sharedDirty(J, 'core/REQUESTS.md');
      const cr = registerCoreRequests(ws, J, { names: readClientNames(ws) });
      if (cr.added.length && J.repo && !reqDirty) shared = ['core/REQUESTS.md'];
      if (cr.added.length) log(`  ⊕ core 需求登記 ${cr.added.length} 筆到 ${rel(ws, cr.file)}：${cr.added.join('、')}${J.repo ? (reqDirty ? '（這個檔原本就有沒提交的改動，app 不一起提交，請自行處理）' : '（跟著這一輪一起提交，主 session 審 PR 時判斷）') : ''}`);
      for (const w of cr.invalid) log(`  ! core 需求：${w}`);
    } catch (e) { log(`  ! core 需求沒有登記：${e.message}`); }
    let commit = null;
    if (edits?.conflicts.length) askConcurrent(n, role, edits.conflicts, message);
    else commit = commitAll(message, shared);
    if (res.sessionId) state.sessions[sk(role)] = { cli: rc.cli, model: rc.model, sessionId: res.sessionId, ...(auth.mode ? { auth: auth.mode } : {}) };
    state.violations = violations;
    appendJsonl(J.rounds, { round: n, role, ...(step ? { step } : {}), ...(refs.length ? { references: refs.map(r => r.name) } : {}), segment: seg(), cli: rc.cli, model: rc.model, effort: rc.effort, sessionId: res.sessionId, resumed: !!sessionId, startedAt: t0, seconds: res.seconds,
      ok: res.ok, aborted: res.aborted, timedOut: res.timedOut, usage: res.usage, costUsd: res.costUsd, turns: res.turns, commit, violations, summary: short(res.text, 400),
      ...(edits?.conflicts.length ? { concurrent: edits.conflicts } : {}),      // 併改的檔案（這一輪沒提交，等使用者確認）
      ...(process.env.VS3D_BY ? { by: process.env.VS3D_BY } : {}),      // 從介面啟動時記下是誰（代理佇列給的環境變數）
      ...(auth.mode ? { auth: auth.mode } : {}) });                       // 這一輪用訂閱帳號還是 API 金鑰
    save();
    log(`  ${res.ok ? '✓' : '✗'} 第 ${n} 輪結束（${res.seconds} s${commit ? `，commit ${commit}` : state.concurrent?.round === n ? '，有併改，先不提交' : '，沒有變更'}）`);
    if (!res.ok) {
      if (res.aborted) throw new Stop('中斷');
      throw new Stop(`代理執行失敗（${res.timedOut ? `超過 ${timeoutMin} 分鐘` : `exit ${res.code}`}）：${short(res.stderr || res.text, 300)}\n之後可用 vs3d resume 重試。`);
    }
    return res;
  }
  // 提交：工作區＝專案自己的 git 全部提交；本庫＝只提交該專案路徑（review JSON 只有時間變動的不提交）
  // extra：本庫模式一起提交的共用檔（app 代登記的 core 需求）
  function commitAll(message, extra = []) {
    if (J.repo) return state.concurrent ? null : repoGit.commitProject(J, message, extra);      // 併改還沒確認：什麼都不提交
    if (!git(J.dir, ['status', '--porcelain']).trim()) return null;
    git(J.dir, ['add', '-A']); git(J.dir, [...GIT_ID, 'commit', '-qm', message]);
    return git(J.dir, ['rev-parse', '--short', 'HEAD']).trim();
  }
  // 規劃角色列出的用戶名稱併進工作區名單，專案 AGENTS.md（app 寫的需求原文、拍板事項）裡的名稱換成「（用戶）」
  function syncClientNames() {
    const listed = readText(join(J.plan, 'client-names.txt')).split(/\r?\n/), added = addClientNames(ws, listed);
    addProjectNames(J, listed);
    if (added.length) log(`  ⊘ 規劃角色列出 ${added.length} 個用戶名稱，已加進名單（不得顯示）`);
    const names = readClientNames(ws), text = readText(J.agents);
    if (names.length && text && names.some(n => text.includes(n))) writeFileSync(J.agents, redactNames(text, names));
  }
  const ctxFor = extra => ({ ws, J, adapter: adapterFor(resolve(extra.role).cli), scope: roleScope(extra.role, J).text, violations: state.violations, segment: seg(), components: comps(), references: referencesFor(extra.role), web: extra.role === 'plan' ? planWeb : null, ...extra });

  // ---------------------------------------------------------------- 回答後續接
  async function handleAnswers(answers) {
    const asker = state.waiting?.askedBy;
    state.waiting = null; save();
    const appAnswers = answers.filter(a => a.id.startsWith('vs3d-'));
    for (const a of appAnswers) applyAppAnswer(a);
    const agentAnswers = answers.filter(a => !a.id.startsWith('vs3d-'));
    if (agentAnswers.length && asker && asker !== 'app' && state.sessions[sk(asker)])
      await round(asker, answersPrompt(agentAnswers, ctxFor({ role: asker })), { resume: true });
  }
  function applyAppAnswer(a) {
    if (a.id.startsWith('vs3d-budget')) {
      const over = state.budgetOver; state.budgetOver = null;
      const text = [a.text, a.note].filter(Boolean).join(' ');
      if (over && (a.choices[0] === 0 || /\d/.test(a.text || ''))) {
        const g = grantExtra(state.budget || {}, over, { 'budget.projectUsd': over.base, 'budget.userMonthUsd': over.base }, text);
        state.budget = g.extra; log(`  ✓ ${over.kind === 'project' ? '本案' : `${over.user} 本月`}的費用上限提高 US$${g.add}，繼續`);
      } else if (over) { save(); throw new Stop('費用已達上限，依你的選擇停下（調整上限後用 vs3d resume 續跑）'); }
    }
    if (a.id.startsWith('vs3d-concurrent')) {
      const c = state.concurrent; state.concurrent = null;
      if (c && a.choices[0] === 0 && !a.text) {
        const h = commitAll(`${c.message} (with concurrent user edits)`);
        log(`  ✓ 第 ${c.round} 輪的成果連同你同時改的 ${c.files.join('、')} 一起提交${h ? `（commit ${h}）` : ''}`);
      } else if (c) {
        save();
        throw new Stop(`第 ${c.round} 輪的成果沒有提交（${c.files.join('、')} 代理和你都改了）。請整理本站的檔案後再續跑（vs3d resume），續跑時本站當下的內容會一起提交`);
      }
    }
    if (a.id.startsWith('vs3d-proposal')) {
      if (a.choices[0] === 0 && !a.text) state.proposalApproved = true;
      else state.planFeedback = [a.text, a.note].filter(Boolean).join('；') || '請修改提案';
    }
    if (a.id.startsWith('vs3d-optics-')) {      // 光學需求卡的缺項：平台直接讀答案；看不懂的下一輪再問
      const q = loadQuestions(J).list.find(x => x.id === a.id);
      if (q && state.opticsCard && !opticsAnswer(state.opticsCard, q, a)) state.opticsRetry = [...(state.opticsRetry || []), a.id.replace(/^vs3d-optics-/, '').replace(/-[^-]*$/, '')];
      save(); return;
    }
    if (a.id.startsWith('vs3d-stage2')) {
      if (a.choices[0] === 0 && !a.text) { beginSegment2(state, J); log('\n▶ 開始第二段：電控、電盤、配線、相機'); }
      else if (a.text) { beginSegment2(state, J); state.planNote = [a.text, a.note].filter(Boolean).join('；'); log('\n▶ 開始第二段（附使用者說明）'); }
    }
    if (a.id.startsWith('vs3d-streak')) {
      if (a.choices[0] === 0 || a.text) { state.streak = {}; state.stage = 'fix'; state.extraNote = a.text || a.note || ''; }
      else if (a.choices[0] === 1) state.stage = 'paused';
      else state.stage = 'done';
    }
    if (a.id.startsWith('vs3d-render-pick')) {
      const all = state.reviewData?.suggest || [];
      if (a.choices[0] === 0 && !a.text) state.renderItems = all;
      else if (a.choices[0] === 1 && !a.text) state.renderItems = all.filter(x => (x.priority ?? 2) <= 1);
      else {
        // 「我自己挑」卻一個編號都沒寫（介面的全不選會送「（不補強）」）：不補強。pickItems 沒有編號時回傳全部，這裡要先擋
        const t = [a.text, a.note].filter(Boolean).join(' ');
        state.renderItems = a.choices[0] === 2 && !/\d/.test(t) ? [] : pickItems(all, t);
      }
      state.renderPicked = true;
    }
    if (a.id.startsWith('vs3d-render-accept') || a.id.startsWith('vs3d-render-stuck')) {
      const stuck = a.id.startsWith('vs3d-render-stuck'), c = a.choices[0], text = [a.text, a.note].filter(Boolean).join('；');
      if (!stuck && c === 0 && !a.text) { state.render = { ...state.render, result: 'accepted' }; state.stage = 'done'; }
      else if ((!stuck && (c === 1 || a.text)) || (stuck && c === 0)) { state.renderRevise = text || '請依守門檢查的結果修正'; state.renderTries = 0; state.stage = 'render-revise'; }
      else if ((!stuck && c === 2) || (stuck && c === 1)) {
        // 補強開始之後使用者在編輯分頁改過設計資料：留著目前的內容，不跟著代理的改動一起還原（紀錄也才接得起來）
        const mine = editedSince(J, state.renderBase.at || new Date(git(J.dir, ['show', '-s', '--format=%cI', state.renderBase.commit]).trim()).toISOString()), text = mine ? machineText(J) : null;
        if (J.repo) {   // 本庫不能 reset：逐檔寫回補強前的內容，再提交一個還原 commit；使用者之後又改過的檔案不動
          const r = repoGit.revertToCommit(J, state.renderBase.commit, 'vs3d: revert render', { keep: mine ? [MACHINE] : [] });
          log(`  ↺ 已寫回補強前的內容（${r.files} 個檔案${r.commit ? `，commit ${r.commit}` : ''}）${r.skipped.length ? `；你之後改過的 ${r.skipped.join('、')} 沒有動` : ''}`);
        } else { git(J.dir, ['reset', '-q', '--hard', state.renderBase.commit]); git(J.dir, ['clean', '-fdq']); if (mine) restoreMachine(J, text); log(`  ↺ 已還原到補強前（${state.renderBase.commit.slice(0, 7)}）`); }
        if (mine) log(`  · 設計資料（${MACHINE}）保留你在補強之後改的 ${mine} 筆，沒有還原；不要的話到「編輯」分頁復原`);
        state.render = { ...state.render, result: 'reverted' }; state.stage = 'done';
      } else { state.render = { ...state.render, result: 'accepted-with-failures' }; state.stage = 'done'; }
    }
    save();
  }

  // 「要開始第二段嗎？」是第一段完成後的選擇性卡片：還沒回答就開始別的流程（修改評估、修改指令、重新審查…，階段不再是 done）時收起來，
  //   不然流程會一直停在這張卡片上；之後用 vs3d stage2 或介面的「開始第二段」開始
  if (state.stage !== 'done') {
    const stale = loadQuestions(J).list.filter(q => !q.answered && q.id.startsWith('vs3d-stage2'));
    if (stale.length) {
      mkdirSync(join(J.questions, 'cancelled'), { recursive: true });
      for (const q of stale) renameSync(join(J.questions, q.file), join(J.questions, 'cancelled', q.file));
      if (state.waiting) state.waiting = { ...state.waiting, ids: state.waiting.ids.filter(x => !stale.some(q => q.id === x)) };
      if (!state.waiting?.ids.length) state.waiting = null;
      save();
      log('  「要開始第二段嗎？」先收起來（之後用 vs3d stage2 或介面的「開始第二段」）');
    }
  }

  // ---------------------------------------------------------------- 主迴圈
  try {
    for (;;) {
      const { list, invalid } = loadQuestions(J);
      const asker = state.lastRole;
      if (invalid.length && asker && asker !== 'app' && state.sessions[sk(asker)]) {
        state.invalidRetries = (state.invalidRetries || 0) + 1;
        if (state.invalidRetries > 2) throw new Stop('問題檔格式連續錯誤：' + invalid.map(x => `${x.file}（${x.errors.join('；')}）`).join('、'));
        await round(asker, invalidQuestionsPrompt(invalid), { resume: true }); continue;
      }
      const pending = list.filter(q => !q.answered);
      if (pending.length) {
        state.waiting = { askedBy: state.waiting?.askedBy || (pending.every(q => q.source === 'app') ? 'app' : state.lastRole), ids: pending.map(q => q.id) };
        save();
        if (!interactive) {
          log(`\n？ 有 ${pending.length} 個問題等你回答：`);
          pending.forEach((q, i) => printQuestion(q, i, pending.length, log));
          log(`\n回答：vs3d answer "${id}" <問題 id> <編號或文字> [--note 補充]，全部回答後 vs3d resume "${id}"`);
          return { status: 'waiting', questions: pending.map(q => q.id) };
        }
        await handleAnswers(await askInteractive(J, pending));
        continue;
      }
      if (state.waiting) {   // 用 vs3d answer 回答完畢後 resume
        const answers = state.waiting.ids.map(qid => readAnswer(J, qid)).filter(Boolean);
        await handleAnswers(answers); continue;
      }

      if (!['done', 'paused', 'check'].includes(state.stage) && await budgetGate()) continue;

      switch (state.stage) {
        case 'plan': {
          const pfile = seg() === 2 ? 'segment2.md' : 'proposal.md', planSession = state.sessions[sk('plan')];
          const proposal = readText(join(J.plan, pfile)).trim();
          if (state.planFeedback) {
            const fb = state.planFeedback; state.planFeedback = null;
            await round('plan', `使用者看過${seg() === 2 ? '第二段提案' : '配置提案'}，要求修改：\n\n${fb}\n\n請更新 \`.studio/plan/${pfile}\`${seg() === 2 ? '與 `segment2.json`' : ''}；還有必須由使用者決定的事就寫問題檔。`, { resume: true });
            break;
          }
          if (proposal && planSession) {
            const assess = seg() === 1 && has('assess'), only = assess && !has('3d');
            if (assess && !state.proposalApproved && await assessFormat('可行性分析或 BOM')) break;
            // 規格摘要（core/SITE-RULES.md 完成定義第 4 項）：第一段的提案要附 spec-summary.md，確認後由 app 填進 AGENTS.md
            if (seg() === 1 && !existsSync(join(J.plan, 'spec-summary.md'))) {
              state.specTries = (state.specTries || 0) + 1;
              if (state.specTries > 3) throw new Stop('規劃角色沒有寫出 .studio/plan/spec-summary.md（規格摘要）');
              await round('plan', '請補寫 `.studio/plan/spec-summary.md`：規格摘要，8～20 行條列（資料來源、製程流程、主要設備與選型含元件編號、節拍、關鍵尺寸、假設值標「示意」）；寫完就結束這一輪。', { resume: true });
              break;
            }
            // 電路圖（B1）：專案組成有 electrical 時，第二段的 segment2.json 要有 electrical（I/O、軸、交握）
            if (seg() === 2 && has('electrical') && !state.proposalApproved) {
              const ec = checkElectrical(readJson(join(J.plan, 'segment2.json'), null), { required: true });
              if (!ec.ok) {
                state.electricalTries = (state.electricalTries || 0) + 1;
                if (state.electricalTries > 3) throw new Stop(`規劃角色沒有寫好 segment2.json 的電控資料：${ec.errors[0]}`);
                log(`  segment2.json 的電控資料要補：${ec.errors.join('；')}`);
                await round('plan', `\`.studio/plan/segment2.json\` 的電控資料（電路圖用）要修正：\n\n${ec.errors.map(e => `- ${e}`).join('\n')}\n\n${ELECTRICAL_PROMPT}\n\n寫完就結束這一輪。`, { resume: true });
                break;
              }
            }
            // 物理適用性表（B3，2026-12-19 拍板：新站必填、舊站不補）：新站（project.json 的 strict）第一段的提案要附 physics.json
            if (seg() === 1 && !state.proposalApproved && readJson(join(J.dir, 'project.json'), {}).strict === true) {
              const pt = checkPhysicsTable(readPhysicsTable(J), { required: true });
              if (!pt.ok) {
                state.physicsTries = (state.physicsTries || 0) + 1;
                if (state.physicsTries > 3) throw new Stop(`規劃角色沒有寫好物理適用性表（.studio/plan/physics.json）：${pt.errors[0]}`);
                log(`  物理適用性表要補：${pt.errors.join('；')}`);
                await round('plan', `物理適用性表（\`.studio/plan/physics.json\`）要修正：\n\n${pt.errors.map(e => `- ${e}`).join('\n')}\n\n${PHYSICS_PROMPT}\n寫完就結束這一輪。`, { resume: true });
                break;
              }
            }
            // 方案樣式（C3）：第一段的提案要寫「採用樣式：<id>」（或「無」）；沒寫請規劃角色補一次，再沒寫只記下來、不擋
            if (seg() === 1 && !state.proposalApproved && existsSync(patternsDoc(J))) {
              const cited = citedPattern(proposal);
              if (!cited && !state.patternAsked) {
                state.patternAsked = true;
                log('  提案沒有寫採用哪個方案樣式，請規劃角色補上');
                await round('plan', `提案（\`.studio/plan/proposal.md\`）開頭要寫一行「採用樣式：<id>」。${PATTERN_PROMPT}\n補上這一行（需要時一併說明和樣式不同的地方）就結束這一輪。`, { resume: true });
                break;
              }
              if (state.patternCited !== (cited || null)) { state.patternCited = cited || null; log(`  提案採用的方案樣式：${cited === 'none' ? '無（提案說明了原因）' : cited || '沒有寫'}`); }
            }
            // 2D 規劃圖（2026-12-20 拍板：選附）：有 layout2d.json 就檢查並畫成 layout2d.svg；格式錯退回給規劃角色（最多 3 次，之後不畫、不擋）
            if (seg() === 1 && !state.proposalApproved) {
              const lay = buildLayout(J, { title: `${readJson(join(J.dir, 'project.json'), {}).title || J.id}：配置圖（俯視）` });
              if (lay && !lay.ok && (state.layoutTries || 0) < 3) {
                state.layoutTries = (state.layoutTries || 0) + 1;
                log(`  2D 配置資料要修正：${lay.errors.join('；')}`);
                await round('plan', `2D 配置資料（\`.studio/plan/layout2d.json\`）要修正：\n\n${lay.errors.map(e => `- ${e}`).join('\n')}\n\n${LAYOUT_PROMPT}\n寫完就結束這一輪。`, { resume: true });
                break;
              }
              const sk = listSketches(J);
              state.layout2d = lay ? { ok: lay.ok, items: lay.items, warnings: lay.ok ? lay.warnings : lay.errors } : null;
              if (lay?.ok) log(`  2D 配置圖：${lay.items} 個設備${lay.warnings.length ? `，${lay.warnings.length} 個提醒：${lay.warnings.join('；')}` : ''}`);
              else if (lay) log(`  2D 配置資料還是不對，這次不畫：${lay.errors[0]}`);
              if (sk.ok.length) log(`  示意圖 ${sk.ok.length} 張：${sk.ok.map(s => s.title).join('、')}`);
              for (const s of sk.skipped) log(`  示意圖 ${s.file} 略過：${s.why}`);
            }
            if (state.proposalApproved || override.autoApprove) {
              // 第二段原則上不改第一段的排程；規劃寫了 scheduleChange（使用者拍板要改）時，記下「確認當時」的版本——之後改檔案不算數。
              // 自動確認（--auto-approve）沒有人看過，不接受排程變更
              if (seg() === 2) {
                const sc = readJson(join(J.plan, 'segment2.json'), {})?.scheduleChange || null;
                state.seg2ScheduleChange = sc && state.proposalApproved ? sc : null; state.seg2ScheduleAccepted = false; state.seg2ScheduleDiff = null;
                if (sc && state.proposalApproved) log(`  第二段含已核准的排程變更：${short(scheduleChangeText(sc), 160)}（開發照做；指紋差異交給審查核對，通過後換成新的基準）`);
                else if (sc) log('  ! segment2.json 有 scheduleChange，但提案是自動確認的：不接受排程變更，第一段的排程指紋仍要相同');
              }
              await importParts();
              if (seg() === 1 && writeSpecSummary(J, readClientNames(ws))) log('  規格摘要已填進 AGENTS.md');
              if (assess) await importAssess('提案確認');
              state.stage = seg() === 2 || has('3d') ? 'build' : 'done';
              break;
            }
            // 提案做成提問卡片請使用者確認（計畫書第 5 節第 3 步）
            log(`\n${seg() === 2 ? '第二段提案' : '配置提案'}：${join(J.plan, pfile)}`);
            const qid = `vs3d-proposal-r${state.round}`;
            writeAppQuestion(J, {
              id: qid, header: '確認提案', question: seg() === 2 ? `請看過第二段提案（.studio/plan/segment2.md），要開始開發電控、電盤、配線與相機嗎？`
                : only ? '請看過配置提案與可行性分析（介面的「提案」「可行性」分頁），確認後存進資料庫並產生成本表？' : `請看過配置提案（.studio/plan/proposal.md）${assess ? '與可行性分析' : ''}，要直接開始第一段開發嗎？`,
              options: [
                only ? { label: '確認提案', description: '提案與可行性分析存進資料庫、BOM 變成成本表草稿；之後可以在介面上修改或匯出評估報告' }
                  : { label: '確認，開始開發', description: seg() === 2 ? `依提案開發第二段（${(r => r.cli + (r.model ? ' ' + r.model : ''))(resolve('build'))}）；${(sc => sc ? `第一段只照提案的排程變更修改：${short(scheduleChangeText(sc), 90)}，其他節拍與動作不變` : '不會改第一段的節拍與動作')(readJson(join(J.plan, 'segment2.json'), {})?.scheduleChange)}` : `依目前的提案與已拍板事項開始第一段（場景、排程、視角、播放列、手機版面）${assess ? '；可行性分析與 BOM 先存進資料庫' : ''}` },
                { label: '要修改', description: '在補充說明寫下要改的地方，規劃角色會更新提案後再請你確認', record: false },
              ], recommended: 0,
            });
            state.waiting = { askedBy: 'app', ids: [qid] };
            break;
          }
          state.planTries = (state.planTries || 0) + 1;
          if (state.planTries > 3) throw new Stop(`規劃角色沒有寫出 .studio/plan/${pfile}`);
          const note = state.planNote ? `\n\n使用者補充：${state.planNote}` : ''; state.planNote = '';
          await round('plan', planSession ? `你還沒有寫出 \`.studio/plan/${pfile}\`。請完成提案（需要拍板的事寫問題檔）。` : rolePrompt('plan', ctxFor({ role: 'plan' })) + note, { resume: !!planSession });
          break;
        }
        case 'optics-design': {   // AOI 光學方案（評估平台 Q7、開發書 W22）：需求卡 → 缺項追問 → 2～3 個方案 → 平台用 L1＋L2 檢查（不通過退回，最多 3 次）→ 存成 AOI 方案
          const { opticsCatalog, opticsPrompt, checkSetups, OPTICS_DIR } = await import('./aoi.mjs'), C = await import('./optics-card.mjs'), dir = join(J.dir, ...OPTICS_DIR.split('/')), file = join(dir, 'setups.json');
          const head = () => [header({ ...ctxFor({ role: 'optics' }), role: 'optics' }), ''].join('\n') + '\n';
          // 1. 需求卡：代理只摘錄，平台核對引句與數字；改兩次還不對的項目當成沒提到，改問使用者
          if (!state.opticsCard) {
            const cf = join(dir, C.CARD_FILE);
            if (!state.opticsCardTries) {
              mkdirSync(dir, { recursive: true }); for (const f of [C.CARD_FILE, C.REQUEST_FILE, 'setups.json']) rmSync(join(dir, f), { force: true });
              await withDb(db => writeJson(join(dir, 'parts.json'), opticsCatalog(db)));
              await round('optics', head() + C.cardPrompt(state.opticsRequest || '', OPTICS_DIR), { resume: false });
              state.opticsCardTries = 1; break;
            }
            const r = C.checkCard(readJson(cf, null), [state.opticsRequest || '', readText(J.agents)]);
            if (r.errors.length && state.opticsCardTries < 3) {
              state.opticsCardTries++;
              log(`  ! 需求卡有 ${r.errors.length} 項對不上使用者的話，退回光學角色`); for (const e of r.errors.slice(0, 8)) log(`    ✗ ${e}`);
              await round('optics', `app 核對 \`${OPTICS_DIR}/${C.CARD_FILE}\`，發現下列問題，請修正後結束：\n\n${r.errors.map(e => '- ' + e).join('\n')}`, { resume: true });
              break;
            }
            Object.assign(state, { opticsCard: r.card, opticsAskN: 0, opticsRetry: [] }); break;
          }
          // 2. 會改變選型的缺項：一次最多問 3 題，回答由平台讀（applyAppAnswer）
          if (C.missingOf(state.opticsCard).length) {
            state.opticsAskN = (state.opticsAskN || 0) + 1;
            if (state.opticsAskN > 6) throw new Stop('光學需求問了 6 次還有看不懂的回答，請重新寫一次需求');
            const qs = C.nextQuestions(state.opticsCard, { tag: `r${state.round}n${state.opticsAskN}`, retry: state.opticsRetry || [] });
            for (const q of qs) writeAppQuestion(J, q);
            state.opticsRetry = []; state.waiting = { askedBy: 'app', ids: qs.map(q => q.id) }; break;
          }
          // 3. 方案
          if (!state.opticsAsked) {
            C.finishCard(state.opticsCard); writeJson(join(dir, C.REQUEST_FILE), { request: state.opticsRequest, card: state.opticsCard });
            log('  需求卡：' + C.cardText(state.opticsCard).join('；'));
            await round('optics', opticsPrompt(state.opticsRequest || '', state.opticsCard), { resume: true });
            state.opticsAsked = true; state.opticsTries = 0; break;
          }
          const r = await withDb(db => checkSetups(db, file, state.opticsCard));
          if (r.errors.length) {
            state.opticsTries = (state.opticsTries || 0) + 1;
            if (state.opticsTries > 3) throw new Stop(`光學方案修了 3 次還沒通過檢查：${r.errors.slice(0, 4).join('；')}`);
            log(`  ! 光學方案沒有通過檢查（${r.errors.length} 項），退回光學角色`); for (const e of r.errors.slice(0, 8)) log(`    ✗ ${e}`);
            await round('optics', `app 用 core/optics 檢查 \`${OPTICS_DIR}/setups.json\`，發現下列問題，請修正方案（可以換元件、改距離或光源）後結束：\n\n${r.errors.map(e => '- ' + e).join('\n')}`, { resume: true });
            break;
          }
          for (const d of r.dropped) log(`  · ${d}，用元件庫的值`);
          const saved = await withDb(db => db.withActor('optics 代理', () => r.setups.map(s => db.aoi.save(pkey, { name: s.name, data: s.setup, note: [s.rationale, r.compare && `比較：${r.compare}`, `需求：${C.cardText(state.opticsCard).join('；')}`].filter(Boolean).join('\n') }))));
          log(`  ✓ 光學方案 ${saved.length} 個存進專案的 AOI 方案：${saved.map(s => `${s.name}（${{ ok: '全部符合', warn: '有要注意的項目' }[s.result.status] || s.result.status}）`).join('、')}；到光學工作台比較、選用`);
          if (r.compare) log(`  比較：${short(r.compare, 300)}`);
          Object.assign(state, { opticsAsked: false, opticsRequest: null, opticsTries: 0, opticsCard: null, opticsCardTries: 0, opticsAskN: 0, opticsRetry: [], flow: null });
          state.stage = 'done'; break;
        }
        case 'optics-change': {   // 後續對話（開發書 W22）：「反光少一點」→ 修改紀錄 → 平台套用、重算、列出前後差異 → 另存成新方案（原方案不動）
          const { opticsCatalog, specConflicts, OPTICS_DIR } = await import('./aoi.mjs'), C = await import('./optics-card.mjs'), dir = join(J.dir, ...OPTICS_DIR.split('/')), file = join(dir, C.CHANGE_FILE);
          const end = () => { Object.assign(state, { opticsAsked: false, opticsRequest: null, opticsTries: 0, opticsSetup: null, flow: null }); state.stage = 'done'; };
          const base = await withDb(db => db.aoi.list(pkey).find(s => s.id === state.opticsSetup));
          if (!base) { const no = `找不到要改的光學方案（${state.opticsSetup}），可能已經刪除；請重新選一個方案`; log(`  ! ${no}`); state.opticsReply = { at: now(), setup: null, no }; end(); break; }
          if (!state.opticsAsked) {
            mkdirSync(dir, { recursive: true }); rmSync(file, { force: true });
            await withDb(db => writeJson(join(dir, 'parts.json'), opticsCatalog(db)));
            await round('optics', [header({ ...ctxFor({ role: 'optics' }), role: 'optics' }), '', C.changePrompt(state.opticsRequest || '', base, base.result.results || [], OPTICS_DIR)].join('\n'), { resume: false });
            state.opticsAsked = true; state.opticsTries = 0; break;
          }
          const c = C.checkChange(readJson(file, null), base.data, base.result.setup);
          if (c.no) { log(`  光學角色說做不到：${c.no}`); state.opticsReply = { at: now(), setup: base.id, no: c.no }; end(); break; }
          let result = null;
          if (!c.errors.length) try { result = await withDb(db => { c.errors.push(...specConflicts(db, c.data, c.paths)); return db.aoi.evaluate(c.data); }); } catch (e) { c.errors.push(e.message); }
          // 只退回這次改壞的項目；原本就不符合的不擋
          const was = new Set((base.result.results || []).filter(x => x.status === 'fail').map(x => x.key));
          for (const x of result?.results || []) if (x.status === 'fail' && !was.has(x.key)) c.errors.push(`改了之後「${x.label}」不符合（${x.note || x.value}）`);
          if (c.errors.length) {
            state.opticsTries = (state.opticsTries || 0) + 1;
            if (state.opticsTries > 2) throw new Stop(`光學方案的修改沒有通過檢查：${c.errors.slice(0, 4).join('；')}`);
            log(`  ! 修改沒有通過檢查（${c.errors.length} 項），退回光學角色`); for (const e of c.errors.slice(0, 8)) log(`    ✗ ${e}`);
            await round('optics', `app 檢查 \`${OPTICS_DIR}/${C.CHANGE_FILE}\`，發現下列問題，請修正後結束（仍然是相對原方案的修改）：\n\n${c.errors.map(e => '- ' + e).join('\n')}`, { resume: true });
            break;
          }
          const diff = C.resultDiff(base.result.results, result.results), root = base.name.replace(/（修改 \d+）$/, '');
          const made = await withDb(db => { const names = new Set(db.aoi.list(pkey).map(s => s.name)); let n = 1; while (names.has(`${root}（修改 ${n}）`)) n++;
            return db.withActor('optics 代理', () => db.aoi.save(pkey, { name: `${root}（修改 ${n}）`, data: c.data, note: [`從「${base.name}」改：${c.summary}`, ...c.lines.map(l => `・${l}`), diff.length ? `計算結果：${diff.join('；')}` : '計算結果沒有變'].join('\n') })); });
          log(`  ✓ 另存「${made.name}」：${c.lines.join('；')}`); if (diff.length) log(`  計算結果：${diff.slice(0, 6).join('；')}`);
          state.opticsReply = { at: now(), setup: made.id, summary: c.summary }; end(); break;
        }
        case 'assess-revise': {   // 修改評估（評估平台 Q6）：資料庫的最新版寫回 .studio/plan/ → 規劃角色照要求改 → 檢查格式 → 存回資料庫
          if (!state.assessRevised) {
            await withDb(db => writePlanFiles(db, pkey, J));
            const req = String(state.assessRequest || '').split('\n').map(l => '> ' + l).join('\n');
            await round('plan', [header({ ...ctxFor({ role: 'plan' }), role: 'plan' }), '', '## 任務：修改評估', '', '使用者要求修改配置提案、可行性分析或 BOM：', '', req, '',
              '`.studio/plan/` 的 proposal.md、feasibility.md、feasibility.json、bom.json 是資料庫目前的版本（使用者可能在介面上改過，以它為準）。照要求修改這幾個檔，格式和原本的規劃任務相同（bom.json 的市購品用 ref 引用元件、客製件只能是加工件類、不要自己加總成本；沒要求改的行原樣保留，特別是 part_version（鎖定的元件版本，換成別的元件時才拿掉）、unit_price、currency、note、no_scene）。要求和設備位置、尺寸有關時，`layout2d.json`（2D 配置資料）也一起改，app 會重畫配置圖。只寫 `.studio/plan/` 與 `.studio/questions/`；要求不清楚就寫問題檔。'].join('\n'),
              { resume: !!state.sessions[sk('plan')] });
            state.assessRevised = true; break;
          }
          if (await assessFormat('修改後的可行性分析或 BOM')) break;
          await importAssess(`依要求修改：${short(state.assessRequest, 80)}`);
          relayout();
          Object.assign(state, { assessRevised: false, assessRequest: null, flow: null });
          state.deckDirty = '修改評估';     // 評估改了：完成時重產評估簡報（截圖沒變也要重產，不然簡報還是舊的數字）
          state.stage = 'done'; break;
        }
        case 'change': {   // 修改指令（本庫的站與完成的專案）：開發角色照使用者的要求改，之後檢查 → 審查
          if (state.lockSchedule && !state.segBase) {
            commitAll('Before change');
            const fp = await runFingerprint(ws, id);
            if (!fp.ok) throw new Stop(`無法產生排程指紋：${fp.error}`);
            writeJson(join(J.studio, 'segment2', 'base-fingerprint.json'), fp); state.segBase = { commit: git(J.dir, ['rev-parse', 'HEAD']).trim() };
          }
          if (state.flow === 'chat') {
            // 對話式修改（B 項）：有開發工作階段就續接（上下文延續），沒有就用修改指令的完整提示開新的；代理這一輪拍的 snap 截圖附在回覆裡
            const t0 = Date.now(), resume = !!state.sessions[sk('build')];
            const res = await round('build', resume ? chatTurnPrompt(state.changeRequest, { lockSchedule: !!state.lockSchedule })
              : `${rolePrompt('change', ctxFor({ role: 'build', request: state.changeRequest, lockSchedule: !!state.lockSchedule }))}\n\n${chatFirstNote}`, { resume });
            const snapDir = join(J.dir, 'TEMP', 'snap');
            const images = existsSync(snapDir) ? readdirSync(snapDir).filter(f => f.endsWith('.png')).map(f => join(snapDir, f)).filter(f => statSync(f).mtimeMs >= t0 - 1000).slice(-6).map(f => rel(J.dir, f)) : [];
            appendJsonl(join(J.studio, 'chat.jsonl'), { at: now(), role: 'agent', text: res.text || '', images, round: state.round });
          } else await round('build', rolePrompt('change', ctxFor({ role: 'build', request: state.changeRequest, lockSchedule: !!state.lockSchedule })));
          state.selfReviewDue = false;     // 修改指令不做自我檢查（之後直接審查）
          state.stage = 'check';
          break;
        }
        case 'build': {
          // 上次開發中斷（額度、逾時）時續接同一個工作階段
          const again = !!state.sessions[sk('build')] && state.buildStarted;
          if (seg() === 2 && !state.segBase) {   // 第二段不能改第一段的排程與動作：先記下指紋
            commitAll('Before segment 2');
            const fp = await runFingerprint(ws, id);
            if (!fp.ok) throw new Stop(`無法產生排程指紋，不能開始第二段：${fp.error}`);
            writeJson(join(J.studio, 'segment2', 'base-fingerprint.json'), fp); state.segBase = { commit: git(J.dir, ['rev-parse', 'HEAD']).trim() };
          }
          if (!again) state.selfReviews = 0;
          state.buildStarted = true; save();
          await round('build', again ? resumeBuildPrompt(seg(), state.resumeNote) : rolePrompt('build', ctxFor({ role: 'build', check: state.lastCheck })), { resume: again });
          state.resumeNote = null;         // 這一輪正常結束才清掉：中斷時下次續跑還會帶到
          state.selfReviewDue = true;      // 第一次檢查通過並截圖後做自我檢查
          state.stage = 'check';
          break;
        }
        case 'check': {
          const record = c => {
            log(`  ${c.ok ? '✓' : '✗'} ${failureSummary(c).split('\n')[0]}${c.ok ? '' : c.failures.map(f => f.check).join('、')}（${c.seconds} s）`);
            appendJsonl(J.rounds, { check: c.quick ? 'quick' : 'full', at: now(), ok: c.ok, seconds: c.seconds, failures: c.failures.map(f => `${f.check}：${f.note}`) });
          };
          log('\n▶ 快速檢查');
          let c = await runChecks(ws, id, { quick: true });
          record(c);
          if (c.ok && full) { log('▶ 完整檢查（含 ui 四尺寸）'); c = await runChecks(ws, id, { quick: false }); record(c); }
          if (c.ok && state.segBase && (seg() === 2 || state.lockSchedule)) {
            const base = readJson(join(J.studio, 'segment2', 'base-fingerprint.json')), fpNow = await runFingerprint(ws, id), fails = compareRenderFingerprint(base, fpNow);
            // 已核准的排程變更（第二段、還沒經審查接受）：差異不退回，記下摘要交給審查核對；指紋產生不了仍算失敗
            if (fails.length && fpNow.ok && seg() === 2 && state.seg2ScheduleChange && !state.seg2ScheduleAccepted) {
              state.seg2ScheduleDiff = { at: now(), round: state.round, summary: scheduleDiffSummary(base, fpNow), diffs: fails.slice(0, 40) };
              writeJson(join(J.studio, 'segment2', 'schedule-diff.json'), { scheduleChange: state.seg2ScheduleChange, ...state.seg2ScheduleDiff });
              log(`  ! 排程指紋和第一段不同，依已核准的排程變更先放行，交給審查核對：${short(state.seg2ScheduleDiff.summary.join('；') || fails[0], 200)}`);
            } else if (fails.length) { c = { ...c, ok: false, failures: [...c.failures, { check: 'fingerprint', note: state.lockSchedule ? '修改改到了原本的排程或動作（排程指紋不同）' : '第二段改到第一段的排程或動作（排程指紋不同）', detail: fails.slice(0, 25) }] }; log(`  ✗ 排程指紋：${short(fails.join('；'), 200)}`); }
            else { if (seg() === 2 && state.seg2ScheduleChange && !state.seg2ScheduleAccepted) state.seg2ScheduleDiff = null; log(`  ✓ 排程指紋與${state.seg2ScheduleAccepted ? '核准變更後的基準' : '第一段'}相同`); }
          }
          state.lastCheck = { quick: c.quick, ok: c.ok, rows: c.rows.length, failures: c.failures };
          if (c.ok) {
            // 本庫的站：檢查寫出的 review 結果跟著流程分支提交（只有時間變動的寫回原內容），否則下次開工會被當成未提交的改動
            if (J.repo) { const h = commitAll(`vs3d check results (round ${state.round})`); if (h) log(`  已提交檢查結果 ${h}`); }
            let taken = [];
            if (wantShots) { log('▶ 截圖'); const s = await shotsFn(ws, id, join(J.temp, `shots-r${state.round}`)); state.shots = s.ok ? s.dir : null; taken = pngs(state.shots && join(state.shots, id)); }
            // 開發後的自我檢查：用這次拍的截圖（沒有截圖就略過，不拿舊的截圖）
            if (state.selfReviewDue && (state.selfReviews || 0) < selfReviewMax()) {
              if (taken.length) { state.stage = 'self-review'; break; }
              log('  ! 這次沒有截圖，略過自我檢查');
            }
            state.selfReviewDue = false;
            state.stage = wantReview ? 'review' : wantRender ? 'render' : 'done';
          } else state.stage = 'fix';
          break;
        }
        case 'self-review': {   // 續接開發的工作階段看自己的截圖修一次，之後重新檢查（第二段的排程指紋比對也在檢查裡）
          const n = (state.selfReviews || 0) + 1, max = Math.max(n, selfReviewMax()), shotList = pngs(state.shots && join(state.shots, id));
          if (!shotList.length) { log('  ! 截圖不見了，重新檢查與截圖'); state.stage = 'check'; break; }
          log(`\n▶ 自我檢查 ${n}/${max}：開發角色看 ${shotList.length} 張截圖，對照提案與拍板事項修正`);
          await round('build', resumed => selfReviewPrompt(ctxFor({ role: 'build', shots: shotList.map(f => rel(J.dir, f)), pass: n, total: max, fresh: !resumed })),
            { resume: true, images: shotList, step: 'self-review' });
          state.selfReviews = n; state.stage = 'check';
          break;
        }
        case 'review': {
          const n = (state.reviews || 0) + 1, shotList = pngs(state.shots && join(state.shots, id)), refs = refImages(J);
          state.reviews = n; save();
          // 評估＋成本：審查時對照資料庫的最新版（可行性分析與 BOM 摘要寫到 .studio/plan/）
          if (seg() === 1 && has('assess')) await withDb(db => { writePlanFiles(db, pkey, J); writeBomSummary(db, pkey, J); }).catch(e => log(`  ! 評估資料沒有寫出給審查：${e.message}`));
          const schedNote = seg() === 2 && state.seg2ScheduleChange && !state.seg2ScheduleAccepted ? scheduleReviewNote(state.seg2ScheduleChange, state.seg2ScheduleDiff) : '';
          const perfNote = seg() === 2 && wantPerf && has('3d') ? await reviewPerf(J, ws, id, n, log) : '';
          await round('review', rolePrompt('review', ctxFor({ role: 'review', round: n, request: state.flow === 'change' ? state.changeRequest : '', shots: shotList.map(f => rel(J.dir, f)), refs: refs.map(f => rel(J.dir, f)) })) + schedNote + perfNote, { images: [...shotList, ...refs] });
          const rv = readJson(join(J.studio, 'reviews', `review-${n}.json`), null);
          if (!rv) { log('  ! 審查角色沒有寫出審查結果，略過審查'); state.reviewData = { must: [], suggest: [] }; state.stage = wantRender ? 'render' : 'done'; break; }
          state.reviewData = { n, must: rv.must || [], suggest: (rv.suggest || []).sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2)), summary: rv.summary || '' };
          log(`  審查：必修 ${state.reviewData.must.length} 項、建議補強 ${state.reviewData.suggest.length} 項${rv.summary ? `；${short(rv.summary, 120)}` : ''}`);
          for (const m of state.reviewData.must) log(`    ✗ ${m.id}${m.target === 'plan' ? '（規劃文件）' : ''} ${short(m.issue, 140)}`);
          // 必修項的通則（lesson）累積成常見錯誤清單，之後的專案先看過
          try { const L = addLessons(state.reviewData.must, { project: J.repo ? '@' + id : id, names: readClientNames(ws) }); if (L.added || L.counted) log(`  常見錯誤清單：新增 ${L.added} 條${L.counted ? `、已有的再出現 ${L.counted} 條` : ''}`); } catch (e) { log(`  ! 常見錯誤清單沒有更新：${e.message}`); }
          appendJsonl(J.rounds, { review: n, at: now(), must: state.reviewData.must.map(m => `${m.id}：${m.issue}`), suggest: state.reviewData.suggest.length });
          // 已核准的排程變更：審查沒有必修（差異都由變更解釋）才接受，換成新的指紋基準（第一段的留一份）；之後的修改要和新基準相同
          if (seg() === 2 && state.seg2ScheduleChange && !state.seg2ScheduleAccepted && !state.reviewData.must.length) await acceptScheduleChange();
          if (state.reviewData.must.length && n < REVIEW_LIMIT && wantReviewFix) state.stage = 'review-fix';
          else {
            if (state.reviewData.must.length && !wantReviewFix) log(`  ! 只審查（--no-fix）：${state.reviewData.must.length} 項必修沒有送修正`);
            else if (state.reviewData.must.length) log(`  ! 審查 ${n} 次後仍有 ${state.reviewData.must.length} 項必修，先繼續；請在最後的對照中確認`);
            state.stage = wantRender && state.flow !== 'change' ? 'render' : 'done';
          }
          break;
        }
        case 'review-fix': {
          // 必修分兩種（2026-12-20）：target plan 只要改規劃文件，交給規劃角色（修正角色不能寫 .studio/plan/，以前會空轉到審查上限）；其他交給修正角色
          const must = state.reviewData.must, planItems = must.filter(m => m.target === 'plan'), sceneItems = must.filter(m => m.target !== 'plan');
          if (planItems.length && state.planRevised !== state.reviewData.n) {
            await reviewPlanRevise(planItems);
            state.planRevised = state.reviewData.n; save();
          }
          if (sceneItems.length) { await round('fix', mustFixPrompt(sceneItems, ctxFor({ role: 'fix' }))); state.stage = 'check'; }
          else state.stage = 'review';      // 場景沒動：不用重跑檢查與截圖，直接再審查
          break;
        }
        case 'render': {
          if (!state.renderBase) {
            log('\n▶ 補強前基準：排程指紋與空間檢核' + (wantPerf ? '、效能' : ''));
            commitAll('Before render');
            const fp = await runFingerprint(ws, id);
            if (!fp.ok) throw new Stop(`無法產生排程指紋，不能開始補強：${fp.error}`);
            writeJson(join(J.studio, 'render', 'base-fingerprint.json'), fp);
            const perf = wantPerf ? await runPerf(ws, id, join(J.studio, 'render', 'base-perf.json')) : null;
            if (perf?.max) log(`  三角面 ${perf.max.triangles}、draw call ${perf.max.calls}、手機 ${perf.phoneFps} fps`);
            state.renderBase = { commit: git(J.dir, ['rev-parse', 'HEAD']).trim(), at: now(), perf, shots: state.shots };
            state.renderPicked = false; state.renderItems = null; state.renderTries = 0;
          }
          const suggest = state.reviewData?.suggest || [];
          if (!state.renderPicked && override.pick && suggest.length) {
            log(`\n建議補強清單：`); suggest.forEach((x, i) => log(`  ${i + 1}. ［${x.area || '其他'}］${x.item}（優先 ${x.priority ?? 2}）`));
            const qid = `vs3d-render-pick-r${state.round}`;
            writeAppQuestion(J, { id: qid, header: '補強項目', question: `審查列出 ${suggest.length} 項建議補強（見上方清單），要交給補強角色處理哪些？`,
              options: [{ label: '全部補強', description: `${suggest.length} 項都做` },
                { label: '只補高優先', description: `只做優先 1 的 ${suggest.filter(x => (x.priority ?? 2) <= 1).length} 項` },
                { label: '我自己挑', description: '在補充說明寫編號，例如「1,3,5」或「除了 2、4」' }], recommended: 0 });
            state.waiting = { askedBy: 'app', ids: [qid] };
            break;
          }
          if (!state.renderItems) state.renderItems = suggest;
          if (state.renderPicked && !state.renderItems.length && suggest.length) {
            // 使用者挑了「不補強」：空清單交給補強角色的話，提示會變成「自行找 3～5 處補強」
            log('\n使用者沒有挑任何補強項目，略過補強。');
            state.render = { ...state.render, result: 'skipped' }; state.stage = 'done';
            break;
          }
          state.renders = (state.renders || 0) + 1;
          await round('render', rolePrompt('render', ctxFor({ role: 'render', items: state.renderItems, focus: override.focus || '', round: state.renders })));
          state.stage = 'render-guard';
          break;
        }
        case 'render-revise': {
          const text = state.renderRevise; state.renderRevise = null;
          await round('render', renderRevisePrompt(text, ctxFor({ role: 'render' })), { resume: true });
          state.stage = 'render-guard';
          break;
        }
        case 'render-guard': {
          log('\n▶ 守門檢查：檢查、排程指紋、空間檢核' + (wantPerf ? '、效能預算' : ''));
          const fails = [], notes = [];
          let c = await runChecks(ws, id, { quick: true });
          if (c.ok && full) c = await runChecks(ws, id, { quick: false });
          if (!c.ok) fails.push(...c.failures.map(f => `檢查 ${f.check}：${f.note}${f.detail.length ? `（${short(f.detail.join(' '), 200)}）` : ''}`));
          fails.push(...compareRenderFingerprint(readJson(join(J.studio, 'render', 'base-fingerprint.json')), await runFingerprint(ws, id)));
          let perf = null;
          if (wantPerf && state.renderBase.perf?.max) {
            perf = await runPerf(ws, id, join(J.studio, 'render', `perf-${state.round}.json`));
            const r = comparePerf(state.renderBase.perf, perf, readJson(J.studioJson, {}).budget);
            fails.push(...r.fails); notes.push(...r.notes);
          }
          for (const f of fails) log(`  ✗ ${short(f, 200)}`);
          for (const x of notes) log(`  ! ${x}`);
          appendJsonl(J.rounds, { guard: state.renders, at: now(), ok: !fails.length, fails, notes, perf: perf?.max ? { ...perf.max, phoneFps: perf.phoneFps } : null });
          if (fails.length) {
            state.renderTries = (state.renderTries || 0) + 1;
            if (state.renderTries >= RENDER_TRIES) {
              const qid = `vs3d-render-stuck-r${state.round}`;
              writeAppQuestion(J, { id: qid, header: '補強卡關', question: `補強後的守門檢查連續 ${state.renderTries} 次沒通過（${short(fails.join('；'), 160)}），要怎麼處理？`,
                options: [{ label: '繼續修正', description: `再給補強角色 ${RENDER_TRIES} 次機會；可以在補充說明寫修正方向` },
                  { label: '整批還原', description: `退回補強前（${state.renderBase.commit.slice(0, 7)}），保留第一段成品` },
                  { label: '接受目前狀態', description: '保留補強結果（守門檢查未全過），之後再處理' }], recommended: 1 });
              state.waiting = { askedBy: 'app', ids: [qid] };
              break;
            }
            await round('render', renderGuardPrompt(fails, ctxFor({ role: 'render' })), { resume: true });
            break;
          }
          // 通過：截圖、前後對照頁，讓使用者決定
          let after = null;
          if (wantShots) { log('▶ 補強後截圖'); const s = await takeShots(ws, id, join(J.temp, `shots-render-r${state.round}`)); after = s.ok ? s.dir : null; state.shots = after || state.shots; }
          const page = writeComparePage(J, { id, before: state.renderBase.shots, after, basePerf: state.renderBase.perf, perf, items: state.renderItems, review: state.reviewData, notes });
          state.render = { round: state.round, page, after };
          log(`  ✓ 守門檢查通過；前後對照：${page}`);
          const qid = `vs3d-render-accept-r${state.round}`;
          writeAppQuestion(J, { id: qid, header: '補強結果', question: `補強通過守門檢查，請看前後對照（${rel(J.dir, page)}），要保留嗎？`,
            options: [{ label: '接受', description: `保留補強結果，${seg() === 2 ? '第二段' : '第一段'}完成` },
              { label: '要調整', description: '在補充說明寫要改或退回的部分，補強角色會再處理一次' },
              { label: '整批還原', description: `退回補強前（${state.renderBase.commit.slice(0, 7)}）` }], recommended: 0 });
          state.waiting = { askedBy: 'app', ids: [qid] };
          break;
        }
        case 'fix': {
          const c = state.lastCheck;
          for (const f of c.failures) state.streak[f.check] = (state.streak[f.check] || 0) + 1;
          for (const k of Object.keys(state.streak)) if (!c.failures.some(f => f.check === k)) delete state.streak[k];
          const stuck = Object.entries(state.streak).filter(([, v]) => v > STREAK_LIMIT);
          if (stuck.length) { askStreak(stuck); break; }
          const note = state.extraNote ? `\n\n使用者補充：${state.extraNote}` : '';
          state.extraNote = '';
          const resume = !!state.sessions[sk('fix')];
          await round('fix', (resume ? fixAgainPrompt(c, ctxFor({ role: 'fix' })) : rolePrompt('fix', ctxFor({ role: 'fix', check: c }))) + note, { resume });
          state.stage = 'check';
          break;
        }
        case 'paused':
          log('\n⏸ 已暫停（你選擇手動處理）。處理完後 vs3d resume 會重新檢查。');
          state.stage = 'check'; save();
          return { status: 'paused' };
        case 'done':
          // 對話式修改的一句做完：檢查結果記進對話，回到「完成」等下一句
          if (state.flow === 'chat') {
            const lc = state.lastCheck;
            appendJsonl(join(J.studio, 'chat.jsonl'), { at: now(), role: 'app', ok: !!lc?.ok, text: lc ? (lc.ok ? `快速檢查通過（${lc.rows} 項）` : `快速檢查有 ${lc.failures.length} 項沒過：${lc.failures.slice(0, 3).map(f => f.check).join('、')}`) : '沒有檢查結果' });
            state.flow = null;
          }
          // 評估＋3D：第一段完成後，把排程的節拍與瓶頸回填到可行性分析（存成新的一版；評估平台 Q9）；要在產生評估簡報之前。
          //   第二段接受了使用者核准的排程變更（節拍改了）時再回填一次，並重產評估簡報（2026-12-20：方向掃描 +15 s 沒進簡報，簡報兩種節拍並存）
          const seg2Cycle = seg() === 2 && state.seg2ScheduleAccepted && !state.seg2CycleBackfilled;
          if (has('assess') && has('3d') && state.buildStarted && ((seg() === 1 && !state.cycleBackfilled) || seg2Cycle)) {
            if (seg2Cycle) { state.seg2CycleBackfilled = true; state.deckDirty = '第二段排程變更'; } else state.cycleBackfilled = true;
            await backfillCycle({ ws, id, pkey, withDb, log, note: seg2Cycle ? '第二段排程變更：排程節拍回填' : '3D 完成：排程節拍回填' });
          }
          // 物理適用性表（B3）：第一段完成後，把 physics／dynamics 檢查的數字回填到表格（有評估的存成可行性分析的新版，沒有的寫回 physics.json）
          if (seg() === 1 && has('3d') && state.buildStarted && !state.physicsBackfilled) {
            state.physicsBackfilled = true;
            const results = physicsResults(J.dir);
            const note = (filled, missing) => `物理結果回填：${filled.length ? `有數字 ${filled.join('、')}` : '沒有要用的項目'}${missing.length ? `；宣告要用但 3D 沒做到：${missing.join('、')}` : ''}`;
            if (has('assess')) await withDb(db => {
              const fe = db.assess.latest(pkey, 'feasibility'); if (!fe || !Array.isArray(fe.data?.physics)) return;
              const { table, filled, missing } = backfillPhysics(fe.data.physics, results);
              const lines = table.filter(x => x.use).map(x => `> - ${x.item}：${x.result}`);
              const md = `${fe.content.trimEnd()}\n\n> 物理結果回填（${now().slice(0, 10)}）：${lines.length ? '' : '物理適用性表沒有要用的項目。'}\n${lines.join('\n')}\n`;
              db.assess.save(pkey, 'feasibility', { content: md, data: { ...fe.data, physics: table }, source: 'agent', note: '3D 完成：物理結果回填', by: 'vs3d' });
              writePhysicsTable(J, table);
              log(`  ${note(filled, missing)}`);
            }).catch(e => log(`  ! 物理結果沒有回填：${e.message}`));
            else {
              const t = readPhysicsTable(J);
              if (Array.isArray(t)) { const { table, filled, missing } = backfillPhysics(t, results); writePhysicsTable(J, table); log(`  ${note(filled, missing)}`); }
            }
          }
          // 電路圖（B1）：第二段完成後產生 A3 電路圖冊、I/O 表並跑 verify.py；失敗只記錄、不擋流程（vs3d circuit 可以重產）
          if (seg() === 2 && has('electrical') && state.buildStarted && !state.circuitBuilt) {
            state.circuitBuilt = true;
            const bomLines = has('assess') ? await withDb(db => db.bom.get(pkey)?.lines || null).catch(() => null) : null;
            const pjTitle = readJson(join(J.dir, 'project.json'), {}).title || id;
            const c = buildCircuit(J, { title: pjTitle, bomLines, log });
            state.circuit = { ok: c.ok, pages: c.pages || 0, errors: c.errors || [], warnings: c.warnings || [], at: now() };
            for (const w of c.warnings || []) log(`  ! ${w}`);
            for (const e of c.errors || []) log(`  ✗ ${e}`);
            if (c.pdf) log(`  電路圖冊：${rel(J.dir, c.pdf)}；I/O 表：${rel(J.dir, c.xlsx)}`);
            save();
          }
          // 機構設計包（B6）：第一段完成後（配置定案）產生非標準件的概念 STEP、尺寸表與設計說明到 docs/mech/；有新的截圖（第一段、審查或補強之後）才重產。
          //   沒裝 build123d 或站沒有 tools/mech-data.mjs 時只記錄、不擋流程（vs3d mech 可以重產）
          if (seg() === 1 && has('mech') && state.buildStarted && state.mechShots !== (state.shots || '')) {
            state.mechShots = state.shots || ''; save();
            const m = await buildMech(J, { log });
            state.mech = { status: m.status, files: m.files || [], message: m.message, at: now() };
            save();
          }
          // 新站（project.json 的 strict）的評估簡報與成本表（core/SITE-RULES.md）：開發機在第一段完成後寫到 docs/assessment/（不進版控）；
          //   部署版維持下載時才產生。有新的截圖（第一段、審查或補強之後）才重產；失敗只記錄、不擋流程
          //   第一段以外（第二段、修改評估）只在評估內容改了（deckDirty）時重產；重產後目視檢查可以再送一次內容修改
          if (has('assess') && !isDeploy() && readJson(join(J.dir, 'project.json'), {}).strict === true && ((seg() === 1 && state.deckShots !== (state.shots || '')) || state.deckDirty)) {
            if (state.deckDirty) { log(`\n▶ 評估簡報重產（${state.deckDirty}）`); state.deckRevised = false; }
            state.deckShots = state.shots || ''; state.deckDirty = null; save();
            await assessmentDeck();
          }
          if (J.repo && state.flowActive) { state.flowActive = false; log(`\n本庫：成果在本機分支 ${state.branch}（只提交了 ${id} 的路徑）；要推送與開 PR 用 vs3d push "${id}" 或介面的按鈕`); }
          if (seg() === 1 && wantStage2 && !state.stage2Asked && (!J.repo || state.newSite) && has('3d')) {
            state.stage2Asked = true;
            const qid = `vs3d-stage2-r${state.round}`, b = resolveRole('build', roleCtx(), 2);      // 第二段的開發角色（這時 seg() 還是 1）
            writeAppQuestion(J, { id: qid, header: '第二段', question: '第一段完成了，要開始第二段（電控、電盤、配線、相機子畫面、視覺疊圖）嗎？',
              options: [{ label: '開始第二段', description: `先由規劃角色整理電控與相機提案給你確認，再由 ${b.cli}${b.model ? ' ' + b.model : ''} 開發；不會改第一段的節拍與動作` },
                { label: '先不要', description: '停在第一段；之後可以用 vs3d stage2 或介面的「開始第二段」按鈕' }], recommended: 0 });
            state.waiting = { askedBy: 'app', ids: [qid] };
            break;
          }
          state.flowOpts = null;      // 這次流程的選項到此為止（下一個流程由啟動它的指令重新給）
          if (!has('3d')) { log(`\n✔ 評估完成：提案、可行性分析與成本表在資料庫（介面的「可行性」「成本表」分頁可以修改與匯出），共 ${state.round} 輪。`); save(); return { status: 'done', rounds: state.round }; }
          log(`\n✔ ${seg() === 2 ? '第二段' : '第一段'}完成：${state.lastCheck?.ok ? '檢查全部通過' : '依你的選擇結束（檢查未全過）'}，共 ${state.round} 輪。`);
          if (state.selfReviews) log(`  自我檢查 ${state.selfReviews} 次`);
          if (state.reviewData) log(`  審查 ${state.reviews} 次：剩餘必修 ${state.reviewData.must.length} 項`);
          if (state.render) log(`  補強：${{ accepted: '已接受', reverted: '已整批還原', 'accepted-with-failures': '接受（守門檢查未全過）' }[state.render.result] || '未完成'}${state.render.page ? `；對照 ${state.render.page}` : ''}`);
          if (state.shots) log(`  截圖：${state.shots}`);
          log(`  預覽：node "${join(P.core, 'tools', 'serve.mjs')}" "${id}"`);
          save();
          return { status: 'done', rounds: state.round };
        default: throw new Error(`未知的階段：${state.stage}`);
      }
      save();
    }
  } catch (e) {
    save();
    if (e instanceof Stop) { log(`\n■ ${e.message}`); return { status: 'stopped', message: e.message }; }
    throw e;
  } finally { process.off('SIGINT', onInt); release(); }

  // 併改：這一輪代理改的檔案，使用者（或別的工具）在代理執行中也改了。先不提交，問使用者（state.waiting 由主迴圈依問題檔算）
  function askConcurrent(n, role, files, message) {
    const qid = `vs3d-concurrent-r${n}`;
    state.concurrent = { round: n, role, files, qid, message };
    writeAppQuestion(J, {
      id: qid, header: '併改', question: `第 ${n} 輪（${role}）代理執行中，本站有 ${files.length} 個代理也改了的檔案同時被你（或別的工具）改過：${files.join('、')}。這一輪的成果先不提交，要怎麼處理？`,
      options: [
        { label: '我看過了，照常提交', description: '目前工作目錄的內容（代理的改動＋你的改動）一起提交成這一輪的 commit，然後繼續流程' },
        { label: '先停下，我自己整理', description: '不提交、流程停在這裡；整理好後按「續跑」（vs3d resume），續跑時本站當下的內容會一起提交' },
      ], recommended: 0,
    });
    log(`  ⚠ 併改：${files.join('、')} 代理和你（或別的工具）都改了；這一輪先不提交，等你確認（問題 ${qid}）`);
    save();
  }

  function askStreak(stuck) {
    const names = stuck.map(([k, v]) => `${k}（${v - 1} 次）`).join('、');
    writeAppQuestion(J, {
      id: `vs3d-streak-r${state.round}`, header: '檢查卡關', question: `檢查項目 ${names} 連續修正都沒有通過，要怎麼處理？`,
      options: [
        { label: '繼續修正', description: `再給修正角色 ${STREAK_LIMIT} 次機會；可以在補充說明寫下修正方向` },
        { label: '暫停，我手動處理', description: '停在目前狀態，你改完後用 vs3d resume 重新檢查' },
        { label: '接受目前狀態', description: '結束第一段（檢查未全過），之後再處理' },
      ], recommended: 0,
    });
    state.waiting = { askedBy: 'app', ids: [`vs3d-streak-r${state.round}`] };
  }
}

class Stop extends Error {}

// 取消進行中的流程，回到「完成」。已經提交的內容不動；本庫的站留在原本的 vs3d 分支上，要不要保留由使用者決定。
// 可以取消的：本庫的站，以及完成第一段之後才開始的流程（重新審查、補強、修改指令、第二段）。
// 第一段還沒做完的專案沒有可以回去的狀態，不要的話用刪除。還沒回答的問題移到 questions/cancelled/。
// 第二段：開發與審查已經做完、停在補強（含最後的「補強結果」卡片）時取消，留在第二段（成果已提交，只是不補強）；
//   更早取消才退回第一段完成的狀態（2026-12-20：在補強結果卡片取消後退回第一段，續跑時把第一段的完成步驟又跑了一次）
const seg2Built = state => ['render', 'render-guard', 'render-revise'].includes(state.stage);
export function cancelFlow(ws, id) {
  const J = projectPaths(ws, id);
  if (!existsSync(J.dir)) throw new Error(`找不到專案：${id}`);
  const state = loadState(J), seg2 = (state.segment || 1) === 2;
  if (state.stage === 'done' && !state.flowActive) throw new Error('沒有進行中的流程');
  if (!J.repo && !state.flow && !seg2) throw new Error('第一段還沒完成，沒有可以回去的狀態；不要這個專案的話請刪除專案');
  const release = acquireLock(ws, id);      // 正在執行就會丟出錯誤：先停止再取消
  try {
    const pending = pendingQuestions(J);
    if (pending.length) mkdirSync(join(J.questions, 'cancelled'), { recursive: true });
    for (const q of pending) renameSync(join(J.questions, q.file), join(J.questions, 'cancelled', q.file));
    const from = state.stage;
    Object.assign(state, { stage: 'done', segment: seg2 && state.stage !== 'done' && !seg2Built(state) ? 1 : state.segment, waiting: null, flow: null, flowActive: false, changeRequest: null, lockSchedule: false, concurrent: null,
      segBase: null, streak: {}, renderBase: null, renderPicked: false, renderItems: null, renderTries: 0, selfReviewDue: false });
    writeJson(J.state, state);
    appendJsonl(J.rounds, { cancel: from, at: now(), branch: state.branch || null });
    return { from, branch: state.branch || null, questions: pending.length };
  } finally { release(); }
}

// 開始第二段：保留第一段的摘要，重設每段各自的狀態（工作階段用「角色@2」另存，不會續接第一段）
// J：有給就把第一段的審查結果（.studio/reviews/review-<n>.json）收到 reviews/seg1/——第二段的審查從 1 重新編號，之前會蓋掉第一段的
// 審查結果 .studio/reviews/review-<n>.json 收到 reviews/<sub>/：審查次數從 1 重新算的流程（第二段、修改指令）開始前呼叫，不然會蓋掉前一次的
export function archiveReviews(J, sub) {
  const dir = join(J.studio, 'reviews'), keep = join(dir, sub);
  const files = existsSync(dir) ? readdirSync(dir).filter(f => /^review-\d+\.json$/.test(f)) : [];
  if (files.length) { mkdirSync(keep, { recursive: true }); for (const f of files) renameSync(join(dir, f), join(keep, existsSync(join(keep, f)) ? f.replace('.json', `-${Date.now()}.json`) : f)); }
  return files.length;
}

export function beginSegment2(state, J = null) {
  if (J) archiveReviews(J, 'seg1');
  if (J) saveSeg1Perf(J, state);
  state.segments = { ...state.segments, 1: { rounds: state.round, selfReviews: state.selfReviews || 0, reviews: state.reviews || 0, must: state.reviewData?.must?.length ?? null, render: state.render?.result || null } };
  Object.assign(state, { segment: 2, stage: 'plan', waiting: null, stage2Asked: true, proposalApproved: false, planFeedback: null, planTries: 0, planNote: '', buildStarted: false,
    reviews: 0, reviewData: null, renderBase: null, render: null, renders: 0, renderTries: 0, renderPicked: false, renderItems: null, streak: {}, invalidRetries: 0, segBase: null,
    selfReviews: 0, selfReviewDue: false, circuitBuilt: false, electricalTries: 0 });
  return state;
}

// 第一段結束時的效能（第二段審查時比較用）：第一段補強守門最後一次的量測（.studio/render/perf-<輪>.json），補強被整批還原或沒有守門量測時用補強前基準。
//   第二段的補強會蓋掉 render/base-perf.json，所以開始第二段時先存到 segment2/seg1-perf.json；都沒有就不存（第二段審查不比較）
export function saveSeg1Perf(J, state = {}) {
  const dir = join(J.studio, 'render'), out = join(J.studio, 'segment2', 'seg1-perf.json');
  if (!existsSync(dir)) return null;
  const guards = state.render?.result === 'reverted' ? [] : readdirSync(dir).map(f => /^perf-(\d+)\.json$/.exec(f)).filter(Boolean).sort((a, b) => b[1] - a[1]).map(m => m[0]);
  for (const f of [...guards, 'base-perf.json']) {
    const p = readJson(join(dir, f), null);
    if (p?.max) { mkdirSync(join(J.studio, 'segment2'), { recursive: true }); writeJson(out, { ...p, from: `render/${f}` }); return out; }
  }
  return null;
}

// 第二段審查前量效能，和第一段結束時（segment2/seg1-perf.json）比較；回傳附給審查角色的說明，沒有基準或量測失敗時回傳空字串。
//   超出預算只警告，交給審查角色判斷（使用者 2026-12-20 拍板）；量測存 segment2/perf-review-<n>.json，比較結果記進 rounds.jsonl
async function reviewPerf(J, ws, id, n, log) {
  const base = readJson(join(J.studio, 'segment2', 'seg1-perf.json'), null);
  if (!base?.max) return '';
  log('▶ 效能量測（和第一段結束時比較，只警告）');
  const perf = await runPerf(ws, id, join(J.studio, 'segment2', `perf-review-${n}.json`));
  if (!perf?.max) { log(`  ! 效能量測失敗，這次審查不附效能比較：${short((perf?.errors || []).join('；'), 160)}`); return ''; }
  const cmp = comparePerf(base, perf, readJson(J.studioJson, {}).budget), warnings = [...cmp.fails, ...cmp.notes];
  log(`  draw call ${base.max.calls} → ${perf.max.calls}、三角面 ${base.max.triangles} → ${perf.max.triangles}、手機 ${base.phoneFps ?? '—'} → ${perf.phoneFps ?? '—'} fps`);
  for (const x of warnings) log(`  ! ${x}`);
  appendJsonl(J.rounds, { perfReview: n, at: now(), base: { ...base.max, phoneFps: base.phoneFps }, perf: { ...perf.max, phoneFps: perf.phoneFps }, warnings });
  return perfReviewNote(cmp, base, perf);
}

// 把排程分析的節拍與瓶頸回填到可行性分析（存成新的一版，note 寫在版本說明）；失敗只記 log，不中斷流程
async function backfillCycle({ ws, id, pkey, withDb, log, note }) {
  const cy = await runCycle(ws, id).catch(e => ({ ok: false, error: e.message }));
  if (!cy.ok) { log(`  ! 節拍分析失敗，沒有回填：${String(cy.error || '').split('\n')[0]}`); return; }
  await withDb(db => {
    const fe = db.assess.latest(pkey, 'feasibility'); if (!fe) return;
    // 站用數字編號時（例如整站只有一個手臂工作站）「瓶頸 0」沒有意義
    const bn = /^\d+$/.test(String(cy.bottleneck)) ? (cy.stations.length <= 1 ? '單一工作站（各步驟見節拍分項）' : `工作站 ${cy.bottleneck}`) : cy.bottleneck;
    const top = cy.stations.slice(0, 3).map(s => `${s.station}（佔用 ${s.busy} s、${Math.round(s.util * 100)}%）`).join('、');
    const md = `${fe.content.trimEnd()}\n\n> 3D 排程回填（${now().slice(0, 10)}）：動畫總長 ${cy.total} s、每件節拍 ${cy.cycle} s；瓶頸 ${bn}；佔用最多的站：${top}。\n`;
    db.assess.save(pkey, 'feasibility', { content: md, data: { ...fe.data, cycle: { ...(fe.data.cycle || {}), schedule: cy.cycle, bottleneck: cy.bottleneck } }, source: 'agent', note, by: 'vs3d' });
    log(`  可行性分析回填排程節拍：每件 ${cy.cycle} s、瓶頸 ${bn}${fe.data.cycle?.estimate != null ? `（原本估算 ${fe.data.cycle.estimate} s）` : ''}`);
  }).catch(e => log(`  ! 節拍沒有回填：${e.message}`));
}

// 「1,3,5」「S2、S4」只做這些；「除了 2、4」做其他全部（編號從 1 起，也可以寫審查的 id）
export function pickItems(all, text = '') {
  const tokens = [...String(text).matchAll(/S?\d+/gi)].map(m => m[0].toUpperCase());
  const hit = (x, i) => tokens.includes(String(i + 1)) || tokens.includes(String(x.id).toUpperCase());
  if (!tokens.length) return all;
  return /除了|除外|不要|排除|except/i.test(text) ? all.filter((x, i) => !hit(x, i)) : all.filter(hit);
}

// 角色的可寫範圍：寫檔關卡（Claude）用 allow／deny；結束後再用 git 檢查追蹤中的檔案
export function roleScope(role, J) {
  if (role === 'optics') return { allow: [join(J.studio, 'optics'), J.questions], deny: [], text: '只有 `.studio/optics/` 與 `.studio/questions/`' };
  if (role === 'plan' || role === 'review') {
    // 規劃角色另外可以寫站的 TEMP/（暫存腳本與中間結果，不進版控）
    const allow = role === 'plan' ? [J.plan, J.questions, J.temp] : [join(J.studio, 'reviews'), J.questions];
    return { allow, deny: [], text: role === 'plan' ? '只有 `.studio/plan/` 與 `.studio/questions/`（暫存腳本放 `TEMP/`）' : '只有 `.studio/reviews/` 與 `.studio/questions/`' };
  }
  const deny = [J.agents, J.studioJson, join(J.dir, 'CLAUDE.md'), join(J.dir, '.gitignore'), join(J.dir, '.git'), join(J.dir, '.claude'), J.answers, J.state, J.rounds, J.logs, J.handoff];
  return { allow: [J.dir], deny, text: '整個專案資料夾，但不含 `AGENTS.md`、`CLAUDE.md`、`studio.json`、`.gitignore`、`.claude/` 與 `.studio/`（`.studio/questions/`、`.studio/core-requests.json` 除外）' };
}

// 用 git 檢查這一輪追蹤中的變更；不在角色範圍內的檔案退回開工前的版本（工作區的專案由 app 管理，可以直接還原）
// edits：本庫模式的併改偵測結果（createEditTracker 的 finish()）。本庫的工作目錄使用者也在改，所以：
//   - edits.others（代理執行中別人改的、代理沒碰的檔）不是代理越界，不列也不寫回（會和這一輪一起提交，見 round 的提醒）
//   - edits.conflicts（代理和別人都改了）只記錄、不寫回：寫回會連使用者的改動一起丟掉；這一輪本來就不提交、轉成提問
//   - 沒有 edits（併改偵測沒啟動或中斷）：分不出是誰改的，只警告、不寫回（warnOnly）
export function enforceRoleScope(role, J, startHead, edits = null) {
  // 已 stage 的改名拆成兩筆：新路徑當成新增（要移除）、原路徑當成刪除（要寫回），保護的檔案被改名走也抓得到
  const changed = (J.repo ? repoGit.changes(J) : repoGit.parseStatusZ(git(J.dir, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])))
    .flatMap(c => c.from != null && c.code[0] === 'R' ? [{ code: 'A ', path: c.path }, { code: 'D ', path: c.from }] : [c]);
  const others = new Set(J.repo ? edits?.others || [] : []), conflicts = new Set(J.repo ? edits?.conflicts || [] : []);
  const bad = changed.filter(c => !others.has(c.path))
    .filter(c => role === 'plan' || role === 'review' || role === 'optics' || ['AGENTS.md', 'CLAUDE.md', 'studio.json', '.gitignore'].includes(c.path) || c.path.startsWith('.claude/'));
  const out = [];
  for (const c of bad) {
    let restored = false;
    const added = c.code.includes('?') || c.code[0] === 'A', change = added ? 'added' : c.code.includes('D') ? 'deleted' : 'modified';
    if (J.repo && (!edits || conflicts.has(c.path))) {
      out.push({ area: `角色 ${role} 範圍`, path: c.path, change, restored: false, warnOnly: true, why: edits ? '代理和別人都改了這個檔' : '分不出是代理還是別人改的' });
      continue;
    }
    try {
      if (J.repo) repoGit.writeBack(J, startHead, c.path);     // 本庫不用 clean／checkout
      else if (c.code.includes('?')) git(J.dir, ['clean', '-fq', '--', c.path]);
      else if (c.code[0] === 'A') git(J.dir, ['rm', '-qf', '--', c.path]);       // 已 stage 的新增：開工前的版本沒有這個檔
      else git(J.dir, ['checkout', '-q', startHead, '--', c.path]);
      restored = true;
    } catch { /* 留給使用者 */ }
    out.push({ area: `角色 ${role} 範圍`, path: c.path, change, restored });
  }
  return out;
}

function printEvent(e, log) {
  if (e.kind === 'tool') log(`  · ${e.name} ${e.detail}`);
  else if (e.kind === 'tool_result' && !e.ok) log(`    ✗ ${e.detail}`);
  else if (e.kind === 'text') log(`  » ${short(e.text, 200)}`);
  else if (e.kind === 'warn' && e.message) log(`  ! ${short(e.message, 160)}`);
  else if (e.kind === 'error') log(`  ✗ ${short(e.message, 200)}`);
}
