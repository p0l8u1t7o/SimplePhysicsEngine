// deck-steps.json 的規則：檢查設定檔、由排程事件算出拍攝時間與步驟長度、標註投影到圖上。
// 只有純計算，不碰檔案也不碰瀏覽器：steps.mjs（Node）與 page.js（頁面）共用，測試在 core/tools/test/steps.test.mjs。
export const LIMITS = { steps: 16, title: 14, points: 3, point: 34, marks: 4, mark: 10, note: 60 };      // 字數以全形字計，半形算半個
const KEYS = {
  spec: ['title', 'query', 'groups', 'branches', 'note', 'steps'],
  step: ['id', 'group', 'title', 'event', 'nth', 'at', 't', 'span', 'seconds', 'view', 'camera', 'points', 'marks'],
  span: ['from', 'to'], camera: ['anchor', 'pos', 'look'], mark: ['object', 'pos', 'anchor', 'text'],
};
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v), isText = v => typeof v === 'string' && !!v.trim();
const isPoint = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
/** 簡報上的組名；設定檔沒寫或寫錯時用組別代號 */
export const groupTitle = (spec, key) => key == null ? '' : isText(spec.groups?.[key]) ? spec.groups[key] : String(key);
const regexError = s => { try { new RegExp(s); return ''; } catch (e) { return e.message; } };

/** 全形字數：半形字元算 0.5 */
export const textWidth = s => [...String(s)].reduce((n, c) => n + (c.codePointAt(0) < 0x2e80 ? .5 : 1), 0);

/** 候選名稱中最像 query 的幾個（query 可以是正規表示式，先拿掉符號再比） */
export function closest(query, names, count = 4) {
  const grams = s => { const c = [...s]; return new Set([...c, ...c.slice(1).map((x, i) => c[i] + x)]); };
  const q = grams(String(query).replace(/\\[a-zA-Z]|[\\^$.*+?()[\]{}|\s]/g, '').toLowerCase());
  const scored = [...new Set(names)].filter(Boolean).map((name, i) => {
    const g = grams(name.toLowerCase().replace(/\s/g, '')); let same = 0; for (const x of g) if (q.has(x)) same++;
    return { name, i, score: 2 * same / (g.size + q.size || 1) };
  });
  const near = scored.filter(s => s.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  return (near.length ? near : scored).slice(0, count).map(s => s.name);
}

/** 名稱本身常有頓號，逐個加引號才分得開 */
export const quoted = names => names.map(n => `「${n}」`).join('');

/**
 * 檢查設定檔。fatal：整份不能用；problems：[{ index, id, message, skip }]，skip 代表那一步沒辦法拍，其他問題照拍但算錯誤。
 */
export function validateSpec(spec) {
  if (!isObject(spec)) return { fatal: ['最外層要是物件：{ "title": …, "steps": [ … ] }'], problems: [] };
  if (!Array.isArray(spec.steps) || !spec.steps.length) return { fatal: ['steps 要是陣列，至少一個步驟'], problems: [] };
  const problems = [], add = (index, message, skip = false) => problems.push({ index, id: spec.steps[index]?.id ?? null, message, skip });
  const unknown = (index, value, kind, where) => { for (const k of Object.keys(value)) if (!KEYS[kind].includes(k)) add(index, `${where}不認得的欄位 ${k}（可用：${KEYS[kind].join('、')}）`); };
  unknown(-1, spec, 'spec', '最外層');
  if (!isText(spec.title)) add(-1, '缺 title（簡報頁的標題）');
  if (spec.query != null && typeof spec.query !== 'string') return { fatal: ['query 要是字串，例如 "server=1U"'], problems };
  if (spec.groups != null && !isObject(spec.groups)) add(-1, 'groups 要是物件：{ "A": "A 取料" }');
  else for (const [k, v] of Object.entries(spec.groups ?? {})) if (!isText(v)) add(-1, `groups.${k} 要是文字（組名）`);
  if (spec.steps.length > LIMITS.steps) add(-1, `步驟 ${spec.steps.length} 個，最多 ${LIMITS.steps} 個`);
  const groups = isObject(spec.groups) ? spec.groups : {}, seen = new Set();
  if (spec.branches != null && !(Array.isArray(spec.branches) && spec.branches.every(k => Object.hasOwn(groups, k)))) add(-1, `branches 要是 groups 裡的代號陣列（有：${Object.keys(groups).join('、') || '無'}）`);
  if (noteProblem(spec.note, spec.steps.map(s => s?.id))) add(-1, noteProblem(spec.note, spec.steps.map(s => s?.id)));
  const long = (i, what, s, max) => { if (textWidth(s) > max) add(i, `${what}「${s}」有 ${textWidth(s)} 個全形字，最多 ${max}`); };
  spec.steps.forEach((s, i) => {
    if (!isObject(s)) return add(i, `第 ${i + 1} 個步驟要是物件`, true);
    const skip = m => add(i, m, true), note = m => add(i, m);
    unknown(i, s, 'step', '');
    const key = String(s.id).toLowerCase();                                                       // Windows 的檔名不分大小寫
    if (typeof s.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,39}$/i.test(s.id)) skip(`第 ${i + 1} 個步驟的 id 只能用英文、數字、-、_（40 字以內），會用在檔名`);
    else if (seen.has(key)) skip(`id 重複：${s.id}`);
    seen.add(key);
    if (!isText(s.title)) note('缺 title'); else long(i, 'title', s.title, LIMITS.title);
    if (s.group != null && !Object.hasOwn(groups, s.group)) note(`groups 裡沒有「${s.group}」（有：${Object.keys(groups).join('、') || '無'}）`);
    // 時間
    if ((s.event != null) === (s.t != null)) skip('event 和 t 要擇一');
    else if (s.event != null && (!isText(s.event) || regexError(s.event))) skip(`event 不是正確的正規表示式：${s.event}${isText(s.event) ? `（${regexError(s.event)}）` : ''}`);
    else if (s.t != null && !(Number.isFinite(s.t) && s.t >= 0)) skip('t 要是 0 以上的秒數');
    if (s.nth != null && !(Number.isInteger(s.nth) && s.nth >= 1)) skip('nth 要是 1 以上的整數');
    if (s.at != null && !(Number.isFinite(s.at) && s.at >= 0 && s.at <= 1)) skip('at 要在 0～1 之間');
    if (s.seconds != null && s.seconds !== false) note('seconds 只能寫 false（不顯示時間）；時間由排程算，不手寫');
    if (s.span != null) {
      if (spanProblem(s.span)) note(spanProblem(s.span)); else unknown(i, s.span, 'span', 'span ');
    }
    // 取景
    if ((s.view != null) === (s.camera != null)) skip('view 和 camera 要擇一');
    else if (s.view != null && !isText(s.view)) skip('view 要是視角名稱');
    else if (s.camera != null) {
      const c = s.camera;
      if (!isObject(c) || !isPoint(c.pos) || !isPoint(c.look)) skip('camera 要有 pos 與 look，各是三個數字 [x, y, z]（mm）');
      else if (c.pos.every((v, k) => Math.abs(v - c.look[k]) < 1e-6)) skip('camera 的 pos 和 look 是同一點');
      if (isObject(c)) { unknown(i, c, 'camera', 'camera '); if (c.anchor != null && !isText(c.anchor)) skip('camera.anchor 要是物件名稱'); }
    }
    // 文字與標註
    const points = s.points ?? [], marks = s.marks ?? [];
    if (!Array.isArray(points) || !points.every(isText)) note('points 要是文字陣列');
    else { if (points.length > LIMITS.points) note(`points 有 ${points.length} 條，最多 ${LIMITS.points} 條`); for (const p of points) long(i, '重點', p, LIMITS.point); }
    if (!Array.isArray(marks)) return note('marks 要是陣列');
    if (marks.length > LIMITS.marks) note(`marks 有 ${marks.length} 個，最多 ${LIMITS.marks} 個`);
    marks.forEach((m, k) => {
      if (markProblem(m)) return note(`第 ${k + 1} 個標註${markProblem(m)}`);
      unknown(i, m, 'mark', `第 ${k + 1} 個標註`); long(i, '標註', m.text, LIMITS.mark);
    });
  });
  return { fatal: [], problems };
}
/** note（總覽頁尾的說明）的問題；{n:步驟 id} 是編號、{sum:id..id} 是這幾步的時間合計，由 studio/lib/deck.mjs 換成數字 */
function noteProblem(note, ids) {
  if (note == null) return '';
  if (!isText(note)) return 'note 要是文字';
  if (textWidth(note.replace(/\{[^}]*\}/g, '00.0')) > LIMITS.note) return `note 太長，最多 ${LIMITS.note} 個全形字`;
  for (const [all, body] of note.matchAll(/\{([^}]*)\}/g)) {
    const m = /^(?:n:([\w-]+)|sum:([\w-]+)\.\.([\w-]+))$/.exec(body), [a, b] = m ? (m[1] ? [m[1], m[1]] : [m[2], m[3]]).map(id => ids.indexOf(id)) : [];
    if (!m || a < 0 || b < a) return `note 的 ${all} 不對：要寫 {n:步驟 id} 或 {sum:步驟 id..步驟 id}（照步驟順序）`;
  }
  return '';
}
const spanProblem = span => {
  if (!isObject(span)) return 'span 要是 { "from": …, "to": … }';
  const bad = KEYS.span.find(k => !isText(span[k]) || regexError(span[k]));
  return bad ? `span.${bad} 不是正確的正規表示式` : '';
};
/** 標註寫法不對時回傳說明，正確時回傳空字串 */
export function markProblem(m) {
  if (!isObject(m)) return '要是物件';
  if (!isText(m.text)) return '缺 text';
  if ((m.object != null) === (m.pos != null)) return '的 object 和 pos 要擇一';
  if (m.object != null && !isText(m.object)) return '的 object 要是物件名稱';
  if (m.pos != null && !isPoint(m.pos)) return '的 pos 要是三個數字 [x, y, z]（mm）';
  return m.anchor != null && !isText(m.anchor) ? '的 anchor 要是物件名稱' : '';
}

/** 事件清單整理成 [{ time, dur, label }]：依時間排序，去掉沒有名稱的；沒寫長度的算到下一個事件（或總長） */
export function normalizeEvents(raw, total = 0) {
  const list = raw.filter(e => Number.isFinite(e.time) && e.label).sort((a, b) => a.time - b.time);
  return list.map(e => ({ time: e.time, label: e.label, dur: Number.isFinite(e.dur) ? e.dur : Math.max(0, (list.find(x => x.time > e.time + 1e-6)?.time ?? total) - e.time) }));
}

const EPS = 1e-6, sec = t => `${t.toFixed(2)} s`;
/**
 * 一個步驟的拍攝時間與步驟長度：{ t, seconds, errors, warnings }。t 是 null 代表算不出來（不能拍）；seconds 是 null 代表不顯示時間。
 */
export function resolveTime(step, events, total) {
  const out = { t: null, seconds: null, errors: [], warnings: [] }, labels = events.map(e => e.label);
  const none = (what, pattern) => out.errors.push(events.length ? `${what}找不到事件「${pattern}」；最接近的：${quoted(closest(pattern, labels))}` : `${what}讀不到事件：這個站的 window.sim 沒有 project.timeline／sequence 的 events，改用 t（秒）`);
  let event = null;
  if (step.event != null) {
    const re = new RegExp(step.event), hits = events.filter(e => re.test(e.label)), nth = step.nth ?? 1;
    if (!hits.length) { none('', step.event); return out; }
    if (nth > hits.length) { out.errors.push(`符合「${step.event}」的事件只有 ${hits.length} 個，沒有第 ${nth} 個：${hits.slice(0, 6).map(e => `${sec(e.time)}「${e.label}」`).join('')}`); return out; }
    event = hits[nth - 1]; out.t = event.time + event.dur * (step.at ?? .5);
  } else if (step.t > total + EPS) { out.errors.push(`t ${step.t} 超過動畫總長 ${sec(total)}`); return out; } else out.t = step.t;
  out.t = Math.min(out.t, total);
  if (step.seconds === false || (step.span != null && spanProblem(step.span))) return out;         // 寫錯的 span 已經在 validateSpec 報過
  if (step.span == null) { out.seconds = event?.dur > .005 ? event.dur : null; return out; }              // 瞬間的事件（長度 0）不顯示時間
  const { from, to } = step.span, a = new RegExp(from), b = new RegExp(to);
  const starts = events.filter(e => a.test(e.label)), start = starts.filter(e => e.time <= out.t + EPS).at(-1);
  if (!starts.length) { none('span.from ', from); return out; }
  if (!start) { out.errors.push(`span.from「${from}」都在拍攝點 ${sec(out.t)} 之後（最早 ${sec(starts[0].time)}）`); return out; }
  const ends = events.filter(e => b.test(e.label)), end = ends.find(e => e.time >= start.time - EPS);
  if (!ends.length) { none('span.to ', to); return out; }
  if (!end) { out.errors.push(`span.to「${to}」都在 span.from（${sec(start.time)}）之前`); return out; }
  out.seconds = end.time + end.dur - start.time;
  if (end.time + end.dur < out.t - EPS) out.warnings.push(`拍攝點 ${sec(out.t)} 在 span 結束（${sec(end.time + end.dur)}）之後`);
  return out;
}

/**
 * 世界座標投影到圖上：matrix 是 投影矩陣 × 相機反矩陣（16 個數，three.js 的欄優先順序）。
 * x、y 是比例座標（左上角 0,0），behind：在相機後面，inside：落在圖內。
 */
export function projectPoint(matrix, [x, y, z]) {
  const m = matrix, w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (!(w > 0)) return { x: null, y: null, behind: true, inside: false };
  const px = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2, py = (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2;
  return { x: px, y: py, behind: false, inside: px >= 0 && px <= 1 && py >= 0 && py <= 1 };
}
