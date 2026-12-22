// 光學方案 → 設計資料（平台升級 W23）：選用的相機、鏡頭、光源寫成 items 與 optics，場景、BOM 與光學結果用同一組元件編號。純文字運算，Node 與網頁都能用。
//
//   placeOptics(machine, plan)    回傳改好的設計資料（不動原本的）；寫檔與復原走修改紀錄（diffMachine → patchMachine）
//   opticsDiff(machine, plan)     設計資料裡有沒有這個方案、哪裡不一樣（元件編號、工作距離、檢測條件、相機與光源的尺寸、光源的位置）；沒有不同是空的
//
// plan：{ name, setup, parts: { camera, lens, light: { code, name } }, wd }，setup 是 core/optics 的方案（元件的規格已經補進去）
// 位置：相機的鏡頭前緣在檢測面正上方 wd；光源依 light.distance、light.offset 放，方向和 core/optics 的打光計算相同（感光元件的寬沿 X、條形光的長邊沿 X）。
// 鏡頭沒有獨立的模型，畫在相機上，元件編號記在相機項目的 parts，optics.lens 寫同一個編號。點光也沒有模型，做法相同。
import { sensorOf } from '../optics/optics.js';

const KIND = { camera: '相機', lens: '鏡頭', light: '光源' };
const num = (v, d) => v === '' || v == null || !Number.isFinite(Number(v)) ? d : Number(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const add = (a, b) => a.map((v, i) => r3(v + b[i])), fail = m => { throw new Error(m); };

// 光源類型 → 模型與擺法。root 是模型原點相對檢測面中心的位置；rot 是角度（度）。貼在介面埠上時改用出光面的埠 light，位置相同
function lightOf(l, wd, lensR) {
  const t = l.type || '環形', h = num(l.distance, 50), size = num(l.size), state = { light: 1 };
  if (t === '環形') { const D = clamp(size ?? 80, 40, 600), w = num(l.width, Math.max(8, D / 2 * .12)); return { ref: 'ring-light', params: { diameter: r1(D), bore: r1(clamp(D - 2 * w - 4, 20, 560)) }, state, root: [0, h, 0], top: h + 10 }; }
  if (t === '穹頂') { const R = clamp(Math.max((size ?? 0) / 2, h, 50), 50, 500); return { ref: 'dome-light', params: { radius: r1(R), opening: r3(clamp(Math.asin(clamp(num(l.hole, 40) / 2 / R, 0, .7)), 0, .8)) }, state, root: [0, h, 0], top: h + R }; }
  if (t === '同軸') { const f = clamp(size ?? 40, 10, 160), H = r1(f + 18); return { ref: 'coax-light', params: { w: r1(Math.max(40, f + 24)), h: Math.max(20, H), d: Math.max(20, r1(f + 12)), face: r1(f) }, state, root: [lensR, wd + Math.max(20, H) / 2 + 2, 0], lensL: Math.max(20, H) + 8 }; }
  if (t === '條形' || t === '線光') {
    const o = num(l.offset, t === '線光' ? h * .6 : h), a = Math.atan2(o, h), H = 50;       // 出光面在外殼底面：外殼中心沿出光的反方向退半個外殼高
    return { ref: 'bar-light', params: { length: clamp(r1(size ?? 100), 60, 1500) }, state, root: [0, h + Math.cos(a) * H / 2, o + Math.sin(a) * H / 2], rot: [r1(a * 180 / Math.PI), 90, 0] };
  }
  if (t === '背光' || t === '平面') {
    const s = size ?? 100, w = clamp(s, 10, 150), p = { length: clamp(r1(s), 60, 1500), w: r1(w), h: 20, lensW: r1(clamp(w - 8, 6, 140)) };
    return t === '背光' ? { ref: 'bar-light', params: p, state, root: [0, -h - 10, 0], rot: [180, 90, 0], under: true } : { ref: 'bar-light', params: p, state, root: [0, h + 10, 0], rot: [0, 90, 0], blocks: true };
  }
  return null;
}

/** 方案要寫進設計資料的缺項；空的才能寫 */
export function missingFor(plan) {
  const { setup = {}, parts = {} } = plan, sc = setup.scene || {}, s = sensorOf(setup.camera || {});
  return [...Object.keys(KIND).filter(k => !parts[k]?.code).map(k => `${KIND[k]}沒有引用元件庫的元件`), ...(s.w && s.h ? [] : ['感光元件尺寸']), ...(plan.wd > 0 ? [] : ['工作距離']),
    ...(num(sc.target?.w) > 0 && num(sc.target?.h) > 0 ? [] : ['檢測範圍（工件寬、高）']), ...(num(sc.defect) > 0 ? [] : ['最小缺陷'])];
}

/**
 * @param plan.at  { port: '項目.介面埠' }｜{ pos: [x, y, z] }（檢測面中心）｜{ group: 'OPT1' }（換掉既有的光學組，位置不變）；group 可以和 port、pos 一起寫，表示換位置
 * @returns { machine, group, camera, light, notes: [提醒], replaced: [不再使用的元件編號] }
 */
export function placeOptics(machine, plan) {
  const lack = missingFor(plan); if (lack.length) fail(`這個方案還不能放進設計資料，缺：${lack.join('、')}`);
  const m = structuredClone(machine), { setup, parts, at = {} } = plan, wd = plan.wd, sc = setup.scene, notes = [];
  m.items ||= []; m.optics ||= [];
  const used = new Set(['items', 'optics', 'devices', 'links', 'io', 'stations', 'recipes', 'steps'].flatMap(k => (m[k] || []).map(o => o.id)));
  const fresh = p => { let n = 1; while (used.has(p + n)) n++; used.add(p + n); return p + n; }, item = id => m.items.find(i => i.id === id);
  const old = at.group ? m.optics.find(o => o.id === at.group) || fail(`沒有光學組 ${at.group}`) : null, oldCam = old && item(old.camera), oldLight = old && item(old.light);
  if (old && !oldCam) fail(`光學組 ${at.group} 的相機不是單獨的項目，不能替換`);
  const before = old ? [oldCam.part, old.lens, oldLight ? oldLight.part : old.light].filter(c => /^P-\d+$/.test(c || '')) : [];

  // 檢測面中心：新位置，或由既有相機倒推
  let port = at.port, target = at.pos || (at.port ? [0, 0, 0] : null), keep = false;
  if (!target && old) {
    keep = !!oldCam.rot?.some(v => v) || (!!oldCam.attach && oldCam.attach.port !== 'lens');       // 相機已經裝到支架上或轉過方向：只換型號，位置留給設計的人調
    port = oldCam.attach?.to; target = add(oldCam.attach ? oldCam.offset || [0, 0, 0] : oldCam.pos, [0, -old.wd, 0]);
  }
  if (!target || target.length !== 3 || !target.every(Number.isFinite)) fail('請選放在哪裡');
  const place = (o, root, child) => port ? { ...o, attach: { to: port, port: child }, offset: add(target, root) } : { ...o, pos: add(target, root) };
  const put = (o, id) => { const i = m.items.findIndex(x => x.id === id); if (i < 0) m.items.push(o); else m.items[i] = o; };
  const pose = o => Object.fromEntries(['pos', 'attach', 'offset', 'rot'].filter(k => o[k] !== undefined).map(k => [k, o[k]]));

  // 相機＋鏡頭
  const s = sensorOf(setup.camera), lens = setup.lens || {}, tele = lens.type === '遠心' || !!lens.telecentric, lensR = 17, L = lightOf(setup.light || {}, wd, lensR), qty = k => Math.max(1, Math.round(num(setup.quantity?.[k], 1)));
  const sw = clamp(s.w, 3, 36), sh = clamp(s.h, 2, 24), f = clamp(r1(tele ? wd * num(lens.magnification, .5) : num(lens.focal, 25)), 4, 200);
  if (sw !== s.w || sh !== s.h) notes.push('感光元件超出相機模型的範圍，子畫面的視野只是近似');
  const camId = oldCam?.id || fresh('CAM'), inner = (oldCam?.parts || []).filter(p => !before.includes(p.part));
  inner.push({ part: parts.lens.code, name: parts.lens.name, ...(qty('lens') > 1 ? { qty: qty('lens') } : {}) });
  if (qty('camera') > 1) { inner.push({ part: parts.camera.code, name: parts.camera.name, qty: qty('camera') - 1 }); notes.push(`相機 ×${qty('camera')}：場景只放 1 台，其他只列進成本表，位置要自己加`); }
  if (!L) { inner.push({ part: parts.light.code, name: parts.light.name, ...(qty('light') > 1 ? { qty: qty('light') } : {}) }); notes.push(`「${setup.light.type}」光源沒有 3D 模型，只列進成本表`); }
  const cam = { id: camId, type: 'model', ref: 'camera', name: parts.camera.name, part: parts.camera.code };
  const camParams = { sensorW: r3(sw), sensorH: r3(sh), focal: f, ring: 0, ...(L?.lensL > 45 ? { lensL: r1(L.lensL) } : {}) };
  put({ ...(keep ? { ...cam, ...pose(oldCam) } : place(cam, [0, wd, 0], 'lens')), params: camParams, parts: inner }, camId);
  if (keep) notes.push(`相機 ${camId} 已經裝到支架上或轉過方向，位置沒有動${old.wd !== wd ? `；工作距離由 ${old.wd} 改成 ${wd} mm，請自己調整` : ''}`);

  // 光源
  let light = parts.light.code;
  if (L) {
    light = oldLight?.id || fresh('LGT'); const o = { id: light, type: 'model', ref: L.ref, name: parts.light.name, part: parts.light.code }, extra = qty('light') > 1 ? { parts: [{ part: parts.light.code, name: parts.light.name, qty: qty('light') - 1 }] } : {};
    if (extra.parts) notes.push(`光源 ×${qty('light')}：場景只放 1 個，其他只列進成本表，位置要自己加`);
    const stay = keep || (at.port === undefined && at.pos === undefined && oldLight?.attach && oldLight.attach.port !== 'light');
    if (stay && oldLight?.ref !== L.ref) fail('相機或光源已經裝到支架上，這個方案的光源種類又不同，沒辦法沿用原本的位置；請重新選位置');
    const face = L.rot ? [0, L.under ? 10 : L.blocks ? -10 : -25 * Math.cos(L.rot[0] * Math.PI / 180), !L.under && !L.blocks ? -25 * Math.sin(L.rot[0] * Math.PI / 180) : 0] : [0, 0, 0];
    put({ ...(stay ? { ...o, ...pose(oldLight) } : { ...place(o, port ? add(L.root, face) : L.root.map(r3), 'light'), ...(L.rot ? { rot: L.rot } : {}) }), params: L.params, state: L.state, ...extra }, light);
    if (L.top > wd) notes.push(`光源頂端（離檢測面 ${r1(L.top)} mm）高過鏡頭前緣（${r1(wd)} mm），鏡頭要能穿過光源的開口，請看 3D 確認`);
    if (L.blocks) notes.push('平面光源在鏡頭正下方會擋住相機，實際要開孔或移到旁邊');
    if (L.under) notes.push('背光在檢測面下方，工件下面要有開口或透光的承載面');
  } else if (oldLight) m.items = m.items.filter(i => i !== oldLight);

  const id = old?.id || fresh('OPT'), group = { id, name: plan.name, camera: camId, lens: parts.lens.code, light, wd: r3(wd), target: { w: num(sc.target.w), h: num(sc.target.h), ...(num(sc.heightRange) > 0 ? { heightRange: num(sc.heightRange) } : {}) }, defect: num(sc.defect), ...(sc.material ? { material: sc.material } : {}) };
  const gi = m.optics.findIndex(o => o.id === id); if (gi < 0) m.optics.push(group); else m.optics[gi] = group;
  // 電控裝置對應到這兩個項目、編號又是舊的：一起換
  for (const [iid, was, k] of [[camId, oldCam?.part, 'camera'], [light, oldLight?.part, 'light']]) for (const d of m.devices || []) if (was && d.item === iid && d.part === was) d.part = parts[k].code;
  if (!keep) notes.push('相機與光源還沒有支架，要自己加');
  const now = Object.values(parts).map(p => p.code); return { machine: m, group: id, camera: camId, light, notes, replaced: [...new Set(before)].filter(c => !now.includes(c)) };
}

/** 光學組用到的元件編號：{ camera, lens, light }；寫的是項目就取項目的編號 */
export function opticsParts(machine, o) { const code = v => machine.items.find(i => i.id === v)?.part ?? (/^P-\d+$/.test(v || '') ? v : null); return { camera: code(o.camera), lens: code(o.lens), light: code(o.light) }; }

/** 選用的方案和設計資料比：{ group, diffs: [訊息] }；設計資料裡沒有任何光學組時 group 是 null。有好幾組時比最接近的那一組 */
export function opticsDiff(machine, plan) {
  const sc = plan.setup?.scene || {}, all = (machine.optics || []).map(o => {
    const have = opticsParts(machine, o), diffs = Object.keys(KIND).filter(k => have[k] !== (plan.parts[k]?.code ?? null)).map(k => `${KIND[k]}：方案是 ${plan.parts[k]?.code || '（沒有引用元件）'}，設計資料是 ${have[k] || '（沒有編號）'}`), miss = diffs.length;
    for (const [label, a, b, unit] of [['工作距離', plan.wd, o.wd, 'mm'], ['檢測寬', num(sc.target?.w), o.target?.w, 'mm'], ['檢測高', num(sc.target?.h), o.target?.h, 'mm'], ['最小缺陷', num(sc.defect), o.defect, 'mm']]) if (a !== undefined && Math.abs(a - b) > 1e-3) diffs.push(`${label}：方案 ${a} ${unit}，設計資料 ${b} ${unit}`);
    return { group: o.id, diffs, miss };
  });
  all.sort((a, b) => a.miss - b.miss || a.diffs.length - b.diffs.length); if (!all.length) return { group: null, diffs: [] };
  const { group, diffs } = all[0]; if (!diffs.length) diffs.push(...replayDiff(machine, plan, group)); return { group, diffs };
}
// 編號與檢測條件都相同時，再把方案重放到同一組：焦距、光源尺寸或距離改過、光源被移開都看得出來
function replayDiff(machine, plan, group) {
  let r; try { r = placeOptics(machine, { ...plan, at: { group } }); } catch (e) { return [`和方案核對不了：${e.message}`]; }
  const out = [], eq = (a, b) => typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < .05 : JSON.stringify(a) === JSON.stringify(b);
  const was = machine.optics.find(o => o.id === group), none = '沒有 3D 模型的光源', v3 = (a, b) => [0, 1, 2].every(i => eq(a?.[i] ?? 0, b?.[i] ?? 0));
  for (const [from, to, label] of [[was.camera, r.camera, '相機'], [was.light, r.light, '光源']]) {
    const now = machine.items.find(i => i.id === from), want = r.machine.items.find(i => i.id === to); if (!now && !want) continue;      // 點光沒有模型：兩邊都只有編號
    if (now?.ref !== want?.ref) { out.push(`${label}種類：方案是 ${want?.ref ?? none}，設計資料是 ${now?.ref ?? none}`); continue; }
    const k = Object.keys(want.params || {}).filter(p => !eq(want.params[p], now.params?.[p])); if (k.length) out.push(`${label}的尺寸和方案不同（${k.map(p => `${p}：方案 ${want.params[p]}，設計資料 ${now.params?.[p] ?? '沒有填'}`).join('；')}）`);
    if (label === '光源' && (!eq(want.attach, now.attach) || ['pos', 'offset', 'rot'].some(p => !v3(want[p], now[p])))) out.push('光源的位置或方向和方案不同');
  }
  return out;
}
