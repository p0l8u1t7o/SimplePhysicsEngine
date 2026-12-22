// 光學需求卡（開發書 W22）：代理只從使用者的話摘出需求並附原文，數字對不對、缺什麼、預設多少都由平台決定。
//   checkCard(raw, corpus)   驗證代理寫的 card.json：每一項要有原文引句，數字要能從引句讀出來；代理自己假設的一律當成缺項
//   nextQuestions(card)      會改變選型、又沒有值的項目 → 問題（一次最多 3 題）；applyAnswer(card, key, answer) 把回答寫回
//   finishCard(card)         其餘缺項套平台的預設值，標「假設」
//   sceneFrom(card, scene)   方案的場景欄位以需求卡為準（代理不能改需求來讓方案通過）
//   claimErrors(text)        代理的說明不能寫解析度、對比這類結果數字（介面只顯示平台算的）
//   changePrompt／checkChange 後續對話：把「反光少一點」轉成修改紀錄，只能改白名單的欄位
import { MATERIALS, DEFECT_KINDS } from '../../core/optics/lighting.js';

export const CARD_FILE = 'card.json', REQUEST_FILE = 'request.json', CHANGE_FILE = 'change.json', MAX_ASK = 3;
const MATS = Object.keys(MATERIALS);
// 需求欄位。essential：缺了會選到不同的相機、鏡頭或光源，要問（依重要順序）；def：其他缺項的預設值，標「假設」
export const FIELDS = {
  defectKinds: { label: '要檢出的缺陷', kind: 'kinds', essential: true, why: '缺陷種類決定要用明場還是暗場' },
  defect: { label: '最小缺陷', unit: 'mm', kind: 'length', essential: true, why: '決定相機解析度與鏡頭倍率' },
  material: { label: '工件材質', kind: 'material', essential: true, why: '反光程度決定光源種類' },
  target: { label: '檢測範圍', unit: 'mm', kind: 'size', essential: true, why: '決定視野，也就是相機與鏡頭的組合' },
  wd: { label: '工作距離', unit: 'mm', kind: 'length', essential: true, why: '鏡頭到工件的空間，會改變鏡頭選型' },
  heightRange: { label: '工件高低差', unit: 'mm', kind: 'length', def: 0.5 },
  takt: { label: '節拍', unit: 's', kind: 'time', def: 5 },
  speed: { label: '取像時的移動速度', unit: 'mm/s', kind: 'speed', def: 0 },
  background: { label: '背景材質', kind: 'material', def: '黑色塑膠' },
};
const num = v => typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;
const squash = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();

// ---------------------------------------------------------------- 從原文讀數字
const CJK = { 零: 0, 半: 0.5, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const cjk = s => { if (s.length === 1) return CJK[s]; const [a, b] = s.split('十'); if (b === undefined) return null; return (a ? CJK[a] : 1) * 10 + (b ? CJK[b] : 0); };
// 換算成 mm、s、mm/s 的倍率；沒寫單位時照原數字
const UNIT = [
  ['length', /^(mm|毫米|公厘|公釐)/, 1], ['length', /^(cm|公分|厘米)/, 10], ['length', /^(μm|um|微米)/, 0.001], ['length', /^(條|絲)/, 0.01], ['length', /^(m(?![a-z/])|公尺|米)/, 1000],
  ['speed', /^(mm\/s|mm\/秒|毫米\/秒|毫米每秒)/, 1], ['speed', /^(m\/s|公尺\/秒|米\/秒)/, 1000], ['speed', /^(m\/min|公尺\/分|米\/分)/, 1000 / 60], ['speed', /^(cm\/s|公分\/秒)/, 10],
  ['time', /^(ms|毫秒)/, 0.001], ['time', /^(s(?![a-z])|秒)/, 1], ['time', /^(min|分鐘|分)/, 60], ['time', /^(hr|h(?![a-z])|小時)/, 3600],
];
/** 原文裡的每個數字可以是哪些值：[{ kind, value }]；kind 是 null 代表沒寫單位 */
export function readNumbers(text) {
  const s = String(text ?? '').normalize('NFKC').toLowerCase().replace(/µ/g, 'μ').replace(/(\d),(?=\d{3}(?!\d))/g, '$1'), out = [];
  const list = [...s.matchAll(/\d+(?:\.\d+)?|\.\d+|[零半一二兩三四五六七八九十]+/g)].map(m => ({ n: /[\d.]/.test(m[0]) ? Number(m[0]) : cjk(m[0]), end: m.index + m[0].length, at: m.index, raw: m[0] })).filter(x => Number.isFinite(x.n));
  const unitAt = i => { const rest = s.slice(i).replace(/^\s*(個|顆)?\s*/, ''); return UNIT.filter(u => u[1].test(rest)).sort((a, b) => rest.match(b[1])[0].length - rest.match(a[1])[0].length)[0]; };
  list.forEach((x, i) => {
    let u = unitAt(x.end);
    // 「40×30 mm」「40 到 50 mm」：前面的數字用後面的單位
    for (let k = i; !u && k + 1 < list.length && /^\s*(x|×|\*|乘|~|～|-|到|至)\s*$/.test(s.slice(list[k].end, list[k + 1].at)); k++) u = unitAt(list[k + 1].end);
    // 「每分鐘 30 件」「30 件/分」「30 ppm」→ 每件 2 秒；件數本身不是長度也不是時間，不能當成沒寫單位的 30
    const per = s.slice(Math.max(0, x.at - 8), x.at), after = s.slice(x.end, x.end + 16), PC = '\\s*(?:件|個|顆|片|pcs|pc|ea)';
    const minute = /(每分鐘?|一分鐘)[^\d]{0,3}$/.test(per) || /^\s*(ppm|upm)/.test(after) || new RegExp(`^${PC}\\s*(\\/|每)\\s*(分|min)`).test(after);
    const hour = /(每小時|一小時)[^\d]{0,3}$/.test(per) || /^\s*uph/.test(after) || new RegExp(`^${PC}\\s*(\\/|每)\\s*(小時|時|hr|h(?![a-z]))`).test(after);
    if (u) out.push({ kind: u[0], value: x.n * u[2] });
    else if (/[\d.]/.test(x.raw) && !minute && !hour && !new RegExp(`^${PC}(?![a-z])`).test(after)) out.push({ kind: null, value: x.n });
    if (minute) out.push({ kind: 'time', value: 60 / x.n });
    if (hour) out.push({ kind: 'time', value: 3600 / x.n });
  });
  return out;
}
const close = (a, b) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 0.005);
const supported = (v, kind, text) => readNumbers(text).some(x => (x.kind === kind || x.kind === null) && close(x.value, v)) || (kind === 'speed' && v === 0 && /停|靜止|定點|不動/.test(text));
const MAT_HINT = { 鏡面金屬: /鏡面|拋光|電鍍|亮面/, 車削鋁: /車削|車銑|刀紋/, 噴砂面: /噴砂/, 黑色塑膠: /黑.*(塑|膠|abs|pom)|(塑|膠|abs|pom).*黑/i, 白色塑膠: /白.*(塑|膠|abs|pom|pp)|(塑|膠|abs|pom).*白/i, 透明: /透明|玻璃|壓克力/, 'PCB 綠漆': /pcb|電路板|綠漆|防焊/i, 銅箔: /銅/, 霧面金屬: /金屬|鋁|鋼|鐵|霧面|髮絲/ };
const KIND_HINT = { 刮傷: /刮|擦傷|劃痕|裂/, 凹痕: /凹|撞傷|壓痕|碰傷/, 髒污: /髒|污|油|異物|指紋|粉塵|色差/, 缺件: /缺件|漏裝|缺料|破|孔洞|缺角|崩|有無/ };

// ---------------------------------------------------------------- 驗證需求卡
function readValue(key, raw) {
  const f = FIELDS[key];
  if (f.kind === 'material') return MATS.includes(raw) ? raw : null;
  if (f.kind === 'kinds') { const l = (Array.isArray(raw) ? raw : [raw]).filter(x => DEFECT_KINDS.includes(x)); return l.length ? DEFECT_KINDS.filter(x => l.includes(x)) : null; }
  if (f.kind === 'size') { const l = (Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw.w, raw.h] : []).map(num); return l.length === 2 && l.every(x => x > 0) ? l : null; }
  const n = num(raw); return n == null || n < 0 || (n === 0 && key !== 'speed') ? null : n;
}
/** raw：代理寫的 { 欄位: { value, unit, source, quote } }；corpus：使用者的話（可以好幾段）。回傳 { card, errors } */
export function checkCard(raw, corpus) {
  const texts = [].concat(corpus).map(squash), errors = [], card = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { card, errors: ['card.json 要是一個物件'] };
  for (const k of Object.keys(raw)) if (!FIELDS[k]) errors.push(`沒有「${k}」這個欄位，請拿掉`);
  for (const [k, f] of Object.entries(FIELDS)) {
    const r = raw[k], miss = () => { card[k] = { value: null, unit: f.unit || '', source: 'missing', ...(f.why ? { why: f.why } : {}) }; };
    if (!r || r.value == null || r.source !== 'user') { miss(); continue; }      // 代理寫「假設」也當成沒有：預設值只能由平台給
    const v = readValue(k, r.value), q = String(r.quote || '').trim();
    if (v == null) { errors.push(`${f.label}的值不能用（${JSON.stringify(r.value)}）${f.kind === 'material' ? `：只能是 ${MATS.join('、')}` : f.kind === 'kinds' ? `：只能是 ${DEFECT_KINDS.join('、')}` : ''}`); miss(); continue; }
    if (!q || !texts.some(t => t.includes(squash(q)))) { errors.push(`${f.label}：引句「${q}」不在使用者的話裡；沒有提到就寫 "source": "missing"`); miss(); continue; }
    const vals = Array.isArray(v) && f.kind === 'size' ? v : [v];
    if (['length', 'size', 'time', 'speed'].includes(f.kind)) {
      const kind = f.kind === 'size' ? 'length' : f.kind, bad = vals.filter(x => !supported(x, kind, q));
      if (bad.length) { errors.push(`${f.label}：${bad.join('、')} ${f.unit} 不是引句「${q}」裡的數字；沒有提到就寫 "source": "missing"`); miss(); continue; }
    } else if (f.kind === 'kinds') { const bad = v.filter(x => !KIND_HINT[x].test(q)); if (bad.length) { errors.push(`${f.label}：引句「${q}」沒有提到${bad.join('、')}`); miss(); continue; } }
    // 有更明確的說法時不能籠統寫成霧面金屬；背景材質的引句要真的在講背景
    else if (!MAT_HINT[v].test(q) || (v === '霧面金屬' && ['鏡面金屬', '車削鋁', '噴砂面', '銅箔'].some(m => MAT_HINT[m].test(q))) || (k === 'background' && !/背景|底|墊|治具|托盤|載台/.test(q))) { errors.push(`${f.label}：引句「${q}」看不出是${v}；不確定就寫 "source": "missing"`); miss(); continue; }
    card[k] = { value: v, unit: f.unit || '', source: 'user', quote: q };
  }
  return { card, errors };
}
export const missingOf = card => Object.keys(FIELDS).filter(k => FIELDS[k].essential && card[k]?.value == null);

// ---------------------------------------------------------------- 追問
const GUESS = { defect: 0.1, wd: 200, target: [50, 40], material: '霧面金屬', defectKinds: ['刮傷', '髒污'] };
const show = (k, v) => v == null ? '（未定）' : FIELDS[k].kind === 'size' ? `${v[0]} × ${v[1]} mm` : Array.isArray(v) ? v.join('、') : `${v}${FIELDS[k].unit ? ` ${FIELDS[k].unit}` : ''}`;
export const cardText = card => Object.entries(FIELDS).map(([k, f]) => `${f.label}：${show(k, card[k]?.value)}${card[k]?.source === '假設' ? '（假設）' : ''}`);
const CHOICES = {
  defectKinds: [['刮傷'], ['髒污'], ['缺件']], defect: [0.05, 0.1, 0.2], material: ['鏡面金屬', '車削鋁', '黑色塑膠'], target: [[20, 15], [50, 40], [100, 80]], wd: [100, 200, 400],
};
const ASK = {
  defectKinds: '要檢出哪些缺陷？（可以複選）', defect: '最小要檢出多大的缺陷？', material: '工件表面最接近哪一種？', target: '一張影像要拍到多大的範圍？', wd: '鏡頭前端到工件，可以留多少距離？',
};
const HOW = { defectKinds: `其他請寫：${DEFECT_KINDS.join('、')}`, defect: '其他請寫數字與單位，例如 0.08 mm', material: `其他請寫：${MATS.join('、')}`, target: '其他請寫長寬，例如 80×60 mm', wd: '其他請寫數字與單位，例如 150 mm' };
/** 還缺的必要項目 → 問題檔（一次最多 3 題）；retry：上次看不懂的欄位 */
export function nextQuestions(card, { tag = 'a', retry = [] } = {}) {
  return missingOf(card).slice(0, MAX_ASK).map(k => {
    const f = FIELDS[k], options = CHOICES[k].map(v => ({ label: show(k, v), description: '', value: v })), g = GUESS[k];
    options.push({ label: '還不確定', description: `先用 ${show(k, g)} 估算，結果會標「假設」`, value: g, assume: true });
    return { id: `vs3d-optics-${k}-${tag}`, header: f.label, question: `${retry.includes(k) ? '上次的回答看不懂，請再回答一次。' : ''}${ASK[k]}${f.why}。${HOW[k]}。`, options, multiSelect: k === 'defectKinds' };
  });
}
/** 使用者的回答寫回需求卡；看不懂回傳 false（下一輪再問） */
export function applyAnswer(card, q, answer) {
  const k = q.id.replace(/^vs3d-optics-/, '').replace(/-[^-]*$/, ''), f = FIELDS[k]; if (!f) return false;
  const picked = (answer.choices || []).map(i => q.options[i]).filter(Boolean), text = String(answer.text || '').trim();
  const put = (value, source, quote) => { card[k] = { value, unit: f.unit || '', source, ...(quote ? { quote } : {}) }; return true; };
  const firm = picked.filter(o => !o.assume);
  if (!text && firm.length) return put(f.kind === 'kinds' ? DEFECT_KINDS.filter(x => firm.some(o => o.value.includes(x))) : firm[0].value, 'user', firm.map(o => o.label).join('、'));
  if (!text && picked.length) return put(picked[0].value, '假設');
  if (!text) return false;
  if (f.kind === 'material') { const v = MATS.find(m => text.includes(m)) || Object.keys(MAT_HINT).find(m => MAT_HINT[m].test(text)); return v ? put(v, 'user', text) : false; }
  if (f.kind === 'kinds') { const v = DEFECT_KINDS.filter(x => KIND_HINT[x].test(text) || firm.some(o => o.value.includes(x))); return v.length ? put(v, 'user', text) : false; }
  const ns = readNumbers(text).filter(x => (x.kind === 'length' || x.kind === null) && x.value > 0).map(x => +x.value.toFixed(6));
  if (f.kind === 'size') return ns.length >= 1 && ns.length <= 2 ? put(ns.length === 2 ? ns : [ns[0], ns[0]], 'user', text) : false;
  return ns.length === 1 ? put(ns[0], 'user', text) : false;
}
/** 沒問的缺項套平台預設，標「假設」；必要項目還缺就丟例外 */
export function finishCard(card) {
  const left = missingOf(card); if (left.length) throw new Error(`需求卡還缺：${left.map(k => FIELDS[k].label).join('、')}`);
  for (const [k, f] of Object.entries(FIELDS)) if (card[k]?.value == null) card[k] = { value: f.def, unit: f.unit || '', source: '假設' };
  return card;
}

// ---------------------------------------------------------------- 方案要照需求卡
/** 方案的場景：需求欄位一律用需求卡的值；工作距離是假設時代理可以自己選 */
export function sceneFrom(card, scene = {}) {
  const keep = Object.fromEntries(['exposureUs', 'imagesPerCycle', 'obstacles', 'wd'].filter(k => scene[k] != null).map(k => [k, scene[k]]));
  return { ...keep, target: { w: card.target.value[0], h: card.target.value[1], heightRange: card.heightRange.value }, defect: card.defect.value, pxPerDefect: 3, defectKinds: card.defectKinds.value, material: card.material.value, background: card.background.value,
    taktS: card.takt.value, speed: card.speed.value, ...(card.wd.source === 'user' || !num(keep.wd) ? { wd: card.wd.value } : {}) };
}
const CLAIM = /\d+(?:\.\d+)?\s*(px|像素|%|％|μm\s*\/\s*px|um\s*\/\s*px)/i, TOPIC = /解析度|對比|景深|視野|均勻度|每像素|檢出率|準確率|良率|成功率/g;
// 這幾種是型號或規格，不是結果：12MP、500 萬像素、0.35×（24×20 是尺寸，照算）、50 mm 鏡頭、F8、P-00012、2 個方案
const SPEC = /^\s*(mp|百萬|萬\s*像素|[x×](?!\s*\d)|倍\s*(的)?\s*(鏡頭|遠心|物鏡|定焦)|mm\s*(的)?\s*(鏡頭|定焦|焦距|遠心)|個|種|組|支|顆|案)/i;
/** 說明裡的結果數字（規格像 5MP、0.35× 不算） */
function topicClaim(s) {
  for (const m of s.matchAll(TOPIC)) {
    const from = m.index + m[0].length, part = s.slice(from).split(/[，。；、\n]/)[0]; let near = 0;
    for (const n of part.matchAll(/\d+(?:\.\d+)?/g)) {
      if (n.index - near > 8) break; const end = n.index + n[0].length;
      if (!/(^|[^a-z])f\/?$|p-$/i.test(part.slice(0, n.index)) && !SPEC.test(part.slice(end))) return s.slice(m.index, from + end);
      near = end;
    }
  }
  return null;
}
export function claimErrors(text) {
  const s = String(text || '').normalize('NFKC').replace(/µ/g, 'μ'); return [topicClaim(s), s.replace(/\d+(\.\d+)?\s*(萬|百萬)\s*像素/g, '').match(CLAIM)?.[0]].filter(Boolean).map(x => `說明寫了結果數字「${x}」；解析度、對比這類數字只顯示平台算的，請拿掉`);
}
export const cardPrompt = (request, dir) => `## 任務：光學需求卡

使用者的 AOI 需求：

${String(request).split('\n').map(l => '> ' + l).join('\n')}

把上面的話（和 \`AGENTS.md\` 裡使用者寫的需求）整理成需求卡，寫到 \`${dir}/${CARD_FILE}\`。這一步只摘錄，不要選元件、不要提方案。

\`\`\`json
{ "defectKinds": { "value": ["刮傷"], "source": "user", "quote": "刮傷 0.05 mm 要檢出" },
  "defect": { "value": 0.05, "unit": "mm", "source": "user", "quote": "刮傷 0.05 mm" },
  "wd": { "value": null, "source": "missing" } }
\`\`\`

欄位（都要列出來）：
${Object.entries(FIELDS).map(([k, f]) => `- \`${k}\`：${f.label}${f.unit ? `（${f.unit}${f.kind === 'size' ? '，寫成 [寬, 長]' : ''}）` : ''}${f.kind === 'material' ? `，只能是 ${MATS.join('、')}` : f.kind === 'kinds' ? `，陣列，只能是 ${DEFECT_KINDS.join('、')}` : ''}`).join('\n')}

- \`source\` 只有兩種：使用者說過的寫 \`user\`，並在 \`quote\` 逐字抄下原文；沒說的寫 \`missing\`、\`value\` 寫 null。
- **不要猜、不要自己補數字**：缺的由平台問使用者或套用預設值。平台會核對引句是不是原文、數字是不是引句裡的。
- 單位換算成上面寫的單位（50 µm 寫 0.05；台灣加工的「1 條」是 0.01 mm；每分鐘 30 件的節拍是 2 s）。
- 只寫這個檔案，寫完就結束。
`;

// ---------------------------------------------------------------- 後續對話：修改紀錄
export const CHANGE_PATHS = {
  'camera.part': '相機', 'lens.part': '鏡頭', 'light.part': '光源', 'lens.fNumber': '光圈', 'light.type': '光源類型', 'light.size': '發光尺寸', 'light.distance': '光源距離', 'light.width': '發光寬度', 'light.offset': '光源水平偏移',
  'light.wavelength': '波長', 'light.polarized': '偏光片', 'scene.wd': '工作距離', 'scene.exposureUs': '曝光時間', 'scene.imagesPerCycle': '每節拍取像',
};
const TYPES = ['環形', '條形', '穹頂', '同軸', '背光', '點光', '線光', '平面'];
const showV = v => v == null || v === '' ? '（沒設）' : v === true ? '有' : v === false ? '無' : String(v);
export const changePrompt = (request, setup, results, dir) => `## 任務：修改光學方案

使用者看過方案「${setup.name}」，要求：

${String(request).split('\n').map(l => '> ' + l).join('\n')}

目前的方案：

\`\`\`json
${JSON.stringify(setup.data, null, 1)}
\`\`\`

平台的計算結果（只供參考，你不能改）：
${results.map(r => `- ${r.label}：${r.value ?? '—'} ${r.unit || ''}${r.status === 'fail' ? '（不符合）' : r.status === 'warn' ? '（注意）' : ''}`).join('\n')}

可以選的元件在 \`${dir}/parts.json\`。把要求轉成修改紀錄，寫到 \`${dir}/${CHANGE_FILE}\`：

\`\`\`json
{ "summary": "一句話說明改了什麼、為什麼", "changes": [ { "path": "light.polarized", "value": true, "why": "偏光片擋掉鏡面反光" } ] }
\`\`\`

- \`path\` 只能是：${Object.entries(CHANGE_PATHS).map(([k, v]) => `\`${k}\`（${v}）`).join('、')}。元件寫編號（P-00000）；光源類型只能是 ${TYPES.join('、')}。
- 引用了元件的項目，規格（像素、倍率、光源類型、發光尺寸、寬度、波長）以元件庫為準，不能只改數字：要改就換成符合的元件。元件庫沒有合適的光源時，把 \`light.part\` 寫成 null（先不指定元件），再改類型與尺寸，並在 summary 說明要另外找元件。
- 例：「反光少一點」可以加偏光片、改穹頂光，或改光源的距離與尺寸（入射角）。只改必要的項目。
- 要求做不到，或要改的是需求本身（缺陷大小、材質、檢測範圍），寫 \`{ "no": "原因與建議" }\`。
- 說明不要寫解析度、對比這類結果數字，平台會重新計算並列出前後差異。
- 只寫這個檔案，寫完就結束。
`;
/** 驗證並套用修改紀錄：{ data, lines, paths（改到的欄位）, summary, errors } 或 { no }；filled 是用元件庫補過規格的原方案（拿掉光源元件時沿用） */
export function checkChange(raw, data, filled = data) {
  if (raw?.no) return { no: String(raw.no).slice(0, 500), errors: [] };
  const errors = [], next = structuredClone(data), lines = [], paths = [], isPart = c => String(c?.path).endsWith('.part');
  // 換元件會清掉手寫的規格，所以先換元件、再套其他欄位，順序不影響結果
  const given = Array.isArray(raw?.changes) ? raw.changes : [], list = [...given].sort((a, b) => isPart(b) - isPart(a));
  if (!list.length) errors.push('changes 至少要有一項');
  if (list.length > 10) errors.push('一次最多改 10 項');
  for (const c of list) {
    const label = CHANGE_PATHS[c?.path]; if (!label) { errors.push(`不能改「${c?.path}」`); continue; }
    const [a, b] = c.path.split('.'), old = data[a]?.[b]; let v = c.value;
    const none = c.path === 'light.part' && (v === null || v === '');
    if (none) v = undefined; else if (b === 'part') { if (!/^P-\d{5}$/.test(String(v))) { errors.push(`${label}要寫元件編號`); continue; } }
    else if (b === 'type') { if (!TYPES.includes(v)) { errors.push(`沒有「${v}」這種光源`); continue; } }
    else if (b === 'polarized') v = v === true;
    else { v = num(v); if (v == null || (v <= 0 && b !== 'offset')) { errors.push(`${label}的值不能用（${JSON.stringify(c.value)}）`); continue; } }
    if ((next[a]?.[b] ?? undefined) === v) continue;
    // 換元件時，方案裡原本手寫的規格不能留著蓋掉新元件的規格
    if (none) { next.light = { ...filled.light, ...next.light }; delete next.light.part; }
    else next[a] = b === 'part' ? { part: v, ...(a === 'light' ? Object.fromEntries(['distance', 'offset', 'polarized'].filter(k => next.light?.[k] != null).map(k => [k, next.light[k]])) : a === 'lens' && next.lens?.fNumber ? { fNumber: next.lens.fNumber } : {}) } : { ...next[a], [b]: v };
    paths.push(c.path);
    errors.push(...claimErrors(c.why));
    lines[given.indexOf(c)] = `${label}：${showV(old)} → ${showV(v)}${c.why ? `（${String(c.why).slice(0, 120)}）` : ''}`;
  }
  if (list.length && !paths.length && !errors.length) errors.push('修改後和原本一樣，沒有改到東西');
  errors.push(...claimErrors(raw?.summary));
  return { data: next, lines: lines.filter(Boolean), paths, summary: String(raw?.summary || '').slice(0, 300), errors };
}
/** 修改前後有變的計算結果（只列平台算的） */
export function resultDiff(before, after) {
  const old = Object.fromEntries((before || []).map(r => [r.key, r]));
  return (after || []).filter(r => old[r.key] && String(old[r.key].value) !== String(r.value)).map(r => `${r.label}：${old[r.key].value ?? '—'} → ${r.value ?? '—'} ${r.unit || ''}`.trim());
}
