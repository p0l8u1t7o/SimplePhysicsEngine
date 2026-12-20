// 本專案自有檢查：製程規則（通用的干涉、閃爍、倒序一致由 core 統一檢查負責）。
//   node --import ../../core/tools/register.mjs tools/verify.mjs
// 檢查：節拍與分段秒數、每孔工序順序（錐面 → 插管 → 焊接 → 切平）、錐面底保留 1.0 mm（刀尖實際位置）、插管到位、
//       工具快換次數、背光盤與接管不打架、焊接只在焊槍上、桶蓋在上下料位進出、加工時滑台在加工位。
import '@core/verify/dom-stub.mjs';
import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createProject } from '../web/js/project.js';
import { LAYOUT, LID, HOLES, Y, REAL, CYCLE, TARGET } from '../web/js/spec.js';
import { obb, gap } from '@core/verify/scene.mjs';

const scene = new THREE.Scene(), project = await createProject({ scene });
const seq = project.sequence, steps = seq.steps, failures = [], notes = [];
const fail = s => failures.push(s);
const v = new THREE.Vector3();

// M1：加密取樣全場檢查抓到的碰撞對；負值表示有向包圍盒穿插，曲面仍須搭配 scene 複核。
// 基準路徑重現：將 pickTool／atc 換回 ab91199^ 的函式後執行 --tool-clearance-only。
const hood = project.tools.list.spindle.root.getObjectByName('dust-hood');
const park = project.tools.list.vision.root.getObjectByName('park-plate');
if (!hood || !park) throw new Error('缺少主軸吸屑罩或視覺工具停放板，不能量測換刀間隙');
const clearance = { method: 'OBB SAT，負值為穿插；非實體表面精確距離', interval: .01, pair: ['spindle/dust-hood', 'vision/park-plate'], legs: [] };
for (let i = 0; i < steps.length; i++) {
  const s = steps[i];
  if (!s.action.startsWith('ATC 換刀：')) continue;
  let end = i + 1;
  while (end < steps.length && (!steps[end].action || steps[end].action.startsWith('ATC 避讓：'))) end++;
  const start = steps[i - 1]?.action.startsWith('主軸避讓：') ? steps[i - 1].start : s.start;
  const stop = steps[end - 1].start + steps[end - 1].dur;
  const count = Math.ceil((stop - start) / clearance.interval);
  const leg = { action: s.action, start, end: stop, samples: count + 1, minGap: Infinity, time: 0, maxVertexPenetration: 0 };
  for (let n = 0; n <= count; n++) {
    const t = start + (stop - start) * n / count;
    project.apply(t); scene.updateMatrixWorld(true);
    const d = gap(obb(hood), obb(park));
    if (d < leg.minGap) { leg.minGap = d; leg.time = t; }
    // 停放板是實心 Box：直接檢查吸屑罩實際頂點落入板內，避免把曲面 OBB 重疊當成實體干涉。
    if (d < 0) {
      const matrix = park.matrixWorld.clone().invert().multiply(hood.matrixWorld);
      const half = park.geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
      const center = park.geometry.boundingBox.getCenter(new THREE.Vector3());
      const points = hood.geometry.attributes.position;
      for (let k = 0; k < points.count; k++) {
        v.fromBufferAttribute(points, k).applyMatrix4(matrix).sub(center);
        const depth = Math.min(half.x - Math.abs(v.x), half.y - Math.abs(v.y), half.z - Math.abs(v.z));
        if (depth > leg.maxVertexPenetration) { leg.maxVertexPenetration = depth; leg.vertexTime = t; }
      }
    }
  }
  clearance.legs.push(leg);
}
if (clearance.legs.length !== 4) fail(`ATC 換刀段 ${clearance.legs.length} 段（應有 4 段）`);
clearance.minGap = Math.min(...clearance.legs.map(s => s.minGap));
if (clearance.minGap < 0) fail(`主軸吸屑罩與停放視覺工具板件最小 OBB 間隙 ${clearance.minGap.toFixed(3)} mm`);
if (process.argv.includes('--tool-clearance-only')) {
  console.log(JSON.stringify({ ok: !failures.length, clearance, failures }, null, 2));
  process.exit(failures.length ? 1 : 0);
}

// ---- 節拍
if (Math.abs(CYCLE - 1603.9) > 1e-6) fail(`節拍 ${CYCLE.toFixed(1)} s 和第二段提案 1604 s 不符`);
if (CYCLE > TARGET) fail(`節拍 ${CYCLE.toFixed(0)} s 超過暫訂 ${TARGET} s`);
if (Math.abs(project.realTotal - CYCLE) > 1e-6) fail(`動畫各步的實際秒數合計 ${project.realTotal.toFixed(1)} s ≠ 節拍`);
for (const k of Object.keys(REAL)) if (!steps.some(s => s.sec === k)) fail(`段落 ${k} 沒有對應的動畫步驟`);
notes.push(`動畫 ${project.total.toFixed(1)} s、實際 ${CYCLE.toFixed(1)} s（${(CYCLE / 60).toFixed(1)} 分）`);

// ---- 每孔工序順序：錐面完成 → 插入 → 焊完 2 道 → 切平完成
const firstEnd = pred => { const i = steps.findIndex(s => pred(s.end)); return i < 0 ? Infinity : i; };
HOLES.forEach((h, i) => {
  const c = firstEnd(e => e.cone[i] >= 3), p = firstEnd(e => e.pipes[i] === 'i'), w = firstEnd(e => e.weld[i] >= 2), f = firstEnd(e => e.flat[i] >= 1);
  if (!(c < p && p < w && w < f && f < Infinity)) fail(`${h.id} 工序順序不對（錐面 ${c}、插管 ${p}、焊接 ${w}、切平 ${f}）`);
  // 插管前錐面要做完、焊接時接管要在孔裡、切平時兩道要焊完
  steps.forEach((s, k) => {
    if (s.end.pipes[i] === 'i' && s.end.cone[i] < 3) fail(`${h.id} 錐面沒做完就插管（步驟 ${k}）`);
    if (s.end.weld[i] > s.initial.weld[i] && s.end.pipes[i] !== 'i') fail(`${h.id} 接管不在孔裡就焊接（步驟 ${k}）`);
    if (s.end.flat[i] > s.initial.flat[i] && s.end.weld[i] < 2) fail(`${h.id} 沒焊完就切平（步驟 ${k}）`);
  });
});
// 切平在冷卻之後
const cool = steps.findIndex(s => s.sec === 'cool'), flat0 = steps.findIndex(s => s.sec === 'flat');
if (!(cool >= 0 && cool < flat0)) fail('冷卻等待要在切平之前');

// ---- 錐面底保留 1.0 mm：倒角刀尖在每孔最深點的實際高度（手臂 TCP 世界座標）
if (Math.abs(Y.coneBottom - Y.susTop - LID.residual) > 1e-9 || LID.residual !== 1) fail('錐面底不是 SUS 面＋1.0 mm');
HOLES.forEach((h, i) => {
  const s = steps.find(s => s.end.cone[i] >= 3 && s.initial.cone[i] < 3); if (!s) return;
  project.apply(s.start + s.dur - 1e-6); project.tcp.cutter.getWorldPosition(v);
  const res = v.y - Y.susTop;
  if (Math.abs(res - LID.residual) > .3) fail(`${h.id} 刀尖最深處離 SUS 面 ${res.toFixed(2)} mm（要 1.0 ±0.3）`);
  if (v.y < Y.susTop + .5) fail(`${h.id} 刀尖低於 SUS 面＋0.5 mm，會傷到 SUS`);
});

// ---- 插管到位：夾爪鬆開時接管頂端在孔中心、高出襯板面 20 mm
HOLES.forEach((h, i) => {
  const s = steps.find(s => s.end.pipes[i] === 'i' && s.initial.pipes[i] === 'h'); if (!s) return fail(`${h.id} 沒有插管步驟`);
  project.apply(s.start + .01); project.tcp.pipe.getWorldPosition(v);
  const want = project.lid.root.localToWorld(new THREE.Vector3(project.lid.holes[i].x, project.lid.top + LID.stub, project.lid.holes[i].z));
  const d = v.distanceTo(want); if (d > .5) fail(`${h.id} 插管到位偏差 ${d.toFixed(2)} mm`);
});

// ---- 工具快換：視覺 → 主軸 → 夾爪 → 焊槍 → 主軸 → 視覺（換 5 次）
const seqTools = []; for (const s of steps) if (s.end.tool && seqTools.at(-1) !== s.end.tool) seqTools.push(s.end.tool);
const changes = seqTools.length - 1;
if (seqTools.join('>') !== 'vision>spindle>gripper>weld>spindle>vision') fail(`工具順序 ${seqTools.join(' → ')}`);
if (changes !== 5) fail(`工具快換 ${changes} 次（提案 5 次）`);
// 換工具時手臂上不能有工具；刀具只在主軸上換
for (let k = 1; k < steps.length; k++) {
  const a = steps[k - 1].end, b = steps[k].end;
  if (a.tool && b.tool && a.tool !== b.tool) fail(`步驟 ${k} 直接從 ${a.tool} 換成 ${b.tool}`);
  if (a.cutter !== b.cutter && b.tool !== 'spindle') fail(`步驟 ${k} 換刀時手臂上不是主軸`);
}

// ---- 背光盤：接管在孔裡或在夾爪上時背光盤要降下（接管向下穿出）
steps.forEach((s, k) => { if (s.end.pipes.some(p => p !== 'r') && s.end.pipes.some(p => p === 'i') && (s.end.back > 0 || s.initial.back > 0)) fail(`步驟 ${k} 接管已插入時背光盤沒降下`); });
// ---- 焊接只在焊槍上：下壓力、熱風只在焊槍裝在手臂上時
steps.forEach((s, k) => { if ((s.end.force > 0 || s.end.heatOn > 0) && s.end.tool !== 'weld' && s.initial.tool !== 'weld') fail(`步驟 ${k} 焊槍不在手臂上卻有熱風或下壓`); });
// ---- 主軸轉動時手臂上是主軸且吸屑罩罩下
steps.forEach((s, k) => { if (s.end.spin && (s.end.tool !== 'spindle' || s.end.hood > 0)) fail(`步驟 ${k} 主軸轉動時工具或吸屑罩不對`); });

// ---- 桶蓋進出：開始與結束都吊在天車上、位於上下料位；手臂作業時滑台在加工位
const first = steps[0].initial, last = steps.at(-1).end;
if (first.lidOn !== 'crane' || last.lidOn !== 'crane' || first.slide !== LAYOUT.load.x || last.slide !== LAYOUT.load.x) fail('桶蓋開始與結束要在上下料位、吊在天車上');
steps.forEach((s, k) => {
  if (s.end.tool && (s.end.slide !== LAYOUT.work.x || s.initial.slide !== LAYOUT.work.x)) fail(`步驟 ${k} 手臂作業時滑台不在加工位`);
  if (s.end.hookY !== s.initial.hookY && s.end.slide !== LAYOUT.load.x) fail(`步驟 ${k} 天車在滑台不在上下料位時移動`);
  if (s.end.slide !== s.initial.slide && s.end.clamp < 1 && s.initial.clamp < 1 && s.end.lidOn === 'fixture') fail(`步驟 ${k} 桶蓋沒夾緊就移動滑台`);
});

const result = { ok: !failures.length, total: +project.total.toFixed(2), cycle: +CYCLE.toFixed(1), toolChanges: changes, clearance, notes, failures };
mkdirSync(new URL('../review/', import.meta.url), { recursive: true });
writeFileSync(new URL('../review/verification.json', import.meta.url), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
