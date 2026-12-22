// machine.json 的擴充程式（ext）：設計資料描述不了的顯示與檢查——取像時亮哪一組相機、塔燈、料件何時出現、負載估算、允許的接觸。
// 只加顯示與檢查，不動設備位置與動作時間（core/machine 會檢查）。
import { estimatePayload, combinePayloads } from '@core/robot/payload.js';
import { SEGMENTS, RIGS, BODY_CAMERAS } from './body-optics.js';
import { brightnessPlan, strobeSequence } from './brightness.js';
import { NO_BOM } from './layout.js';
import { N_PARTS, MODES } from './flow.js';
import { J } from './robots.js';

const D2R = Math.PI / 180, RN = ['R1', 'R2'];

export function extend(project, kind) {
  const { items, timeline: tl, steps } = project, inst = id => items.get(id).inst, endOf = s => s.start + s.dur;
  const input = inst('IN'), modules = { M1: inst('M1'), M2: inst('M2') }, indicators = inst('UI'), optics = { units: Object.fromEntries(Object.keys(RIGS).map(id => [id, inst(id).unit])) };
  const robots = Object.fromEntries(RN.map(rn => [rn, { arm: inst(rn).arm, tools: { body: inst(`T${rn[1]}B`), cover: inst(`T${rn[1]}C`) } }]));
  for (const rn of RN) { const root = robots[rn].arm.root; root.name = `robot-${rn}`; root.userData.noBom = NO_BOM; }
  const parts = Array.from({ length: N_PARTS }, (_, k) => ({ id: `P${k + 1}`, mesh: inst(`P${k + 1}`).mesh }));

  // 某時刻帶著項目的是誰（項目 id）；手臂 rn 手上的夾爪（'body'、'cover' 或 'none'）
  const holderOf = (id, t, st = tl.sample(t)) => items.get(id).holds[+st[`${id}@`].ref.slice(1)].by;
  const toolOf = (rn, t, st) => ['body', 'cover'].find(k => holderOf(`T${rn[1]}${k === 'body' ? 'B' : 'C'}`, t, st) === `QC${rn[1]}`) ?? 'none';
  const heldBy = (rn, t, st = tl.sample(t)) => parts.findIndex(p => holderOf(p.id, t, st)?.startsWith(`T${rn[1]}`));

  // 拍攝段：步驟 id 結尾是拍攝姿態（P3-1…）或既有端蓋模組（M1、M2）；兩支手臂可能同時拍，各自一條軌
  const segOf = s => /-(P\d-\d|M\d|ccd\d)$/.exec(s.id)?.[1] ?? '';
  for (const [rn, name] of [['R1', 'shot3'], ['R2', 'shot4']]) {
    const T = tl.track(name, { seg: '' }), mine = steps.filter(s => s.actor === rn);
    mine.forEach((s, i) => { const seg = segOf(s); if (seg && segOf(mine[i - 1] ?? { id: '' }) !== seg) T.add(0, { seg }, { at: s.start }); if (seg && segOf(mine[i + 1] ?? { id: '' }) !== seg) T.add(0, { seg: '' }, { at: endOf(s) }); });
  }
  const ccd = steps.filter(s => s.actor === 'GAN' && segOf(s));
  const ng = steps.find(s => s.actor === 'NG')?.start ?? null;
  // 送出後離放件點 380 mm 就不再顯示（接到下一段輸送）
  const leave = parts.map(p => { const h = items.get(p.id), k = h.holds.findIndex(x => x.by === 'PASS' || x.by === 'NG'); if (k < 0) return null; const on = h.holds[k].by, t = h.holder.steps.find(s => s.end.ref === `h${k}`).start; return { on, s0: tl.sample(t)[on].s }; });

  const segCams = id => SEGMENTS.filter(c => c.id === id).map(c => c.rig);
  function apply(t) {
    const st = tl.sample(t);
    parts.forEach((p, k) => { const by = holderOf(p.id, t, st); p.mesh.visible = by !== 'IN' && !(leave[k] && by === leave[k].on && st[by].s - leave[k].s0 > 380); });
    const now = ccd.filter(s => t >= s.start && t < endOf(s)).map(segOf);
    input.ys.forEach((Y, i) => Y.cam.set(now.includes(`ccd${i + 1}`) ? 1 : 0)); input.reader.set(now.includes('ccd2'));
    // 取像：拍攝段內該段相機與光源亮
    const segs = [st.shot3.seg, st.shot4.seg].filter(Boolean), on = new Set(segs.flatMap(segCams));
    for (const [id, u] of Object.entries(optics.units)) {
      const lit = on.has(id);
      u.vc?.set(lit ? 1 : .05);
      for (const L of u.lights) { if (L.set) L.set({ light: lit ? 1 : .05 }); else if (L.material?.emissiveIntensity != null) L.material.emissiveIntensity = lit ? 1.2 : .05; }
      u.viz.visible = lit || !segs.length;
    }
    for (const m of ['M1', 'M2']) modules[m].cam.set(segs.includes(m) ? 1 : .1);
    indicators.tower.set(ng != null && t >= ng && t < ng + 2 ? 'red' : 'green');
  }

  // 穩態節拍：分度台轉位間隔（前幾次還在補料，從第 3 次算起）
  const turns = steps.filter(s => s.actor === 'IDX').map(endOf), ct = Math.max(...turns.slice(2, N_PARTS).map((v, i) => v - turns[i + 1]));

  // 夾著工件時的負載（法蘭座標）：找第一個夾著工件的時刻，套用姿態後估算
  function payloadOf(rn) {
    let t = 0; while (t < project.total && heldBy(rn, t) < 0) t += .1;
    project.apply(t); project.scene.updateMatrixWorld(true);
    const k = heldBy(rn, t), rb = robots[rn], tool = rb.tools[toolOf(rn, t)], frame = rb.arm.tool, list = [estimatePayload(frame.getObjectByName(`${rn}-qc`), { frame }), tool && estimatePayload(tool.root, { frame })];
    if (k >= 0) list.push(estimatePayload(parts[k].mesh, { frame }));
    return combinePayloads(...list);
  }
  // 允許的接觸只限：工件 ↔ 承載／夾持它的東西；工具 ↔ 爪座叉臂
  const isPart = m => /^part-/.test(m.name);
  const anc = m => { const out = []; for (let p = m; p && p.type !== 'Scene'; p = p.parent) out.push(p.name); return out; };
  const HOLDS = /^(R[12]-(body|cover)-tool|carrier-\d|index-plate|flip-rotor|pass-belt|ng-belt)$/;
  const partWith = (a, b) => { const [p, o] = isPart(a) ? [a, b] : isPart(b) ? [b, a] : []; return !!p && anc(o).some(n => HOLDS.test(n)); };
  return {
    apply, mode: kind, kind, parts, robots, optics, modules, ct, cycleTime: ct, holderOf, toolOf, heldBy,
    shots: brightnessPlan(), strobe: strobeSequence(), cameras: BODY_CAMERAS, segments: SEGMENTS, rigs: RIGS,
    layoutChecks: () => [{ group: '節拍', name: `穩態節拍（${MODES[kind]}）≤ 15 s（規格）`, ok: ct <= 15, value: `${ct.toFixed(1)} s` }],
    verify: {
      dt: .1,
      // 手臂動力學（core/verify/dynamics.mjs，只警告）：MuJoCo 逆動力學的峰值扭矩、負載力矩、軌跡連續。
      // 負載取夾著工件時（最重）的 3D 模型估算：機器人側快換＋夾爪＋工件（體積 × 密度，金屬當鋁）
      dynamics: { arms: RN.map(rn => ({
        name: `${rn === 'R1' ? 'Robot-1' : 'Robot-2'}（VS-068）`, spec: 'denso-vs068', step: .02, payload: () => payloadOf(rn),
        sample: t => { const q = tl.sample(t)[rn]; return Object.fromEntries(J.map(n => [n, q[n] * D2R])); },
      })) },
      allow: [
        { why: '工件被載具、分度台治具、翻轉夾指、手臂夾爪或出料皮帶承載／夾持', test: partWith },
        { why: '換爪：工具側快換盤掛在爪座叉臂上', test: (a, b) => [a, b].some(m => anc(m).some(n => /-tool$/.test(n))) && [a, b].some(m => anc(m).some(n => /^dock-/.test(n))) },
      ],
      envelope: ['R1', 'QC1', 'R2', 'QC2'],   // 手臂與接在法蘭上的快換
    },
  };
}
