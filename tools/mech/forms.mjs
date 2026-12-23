// 審圖清單（review.xlsx）與到貨量測表（inspection.xlsx）：mech.mjs --package 一起輸出，給工程師與品檢填（開發書 W41）。
// 只列「要決定什麼、設計值是多少」，不替工程師定公差：公差欄留空，沒填之前判定一律是「未定公差」，不會出現 OK。
// 填好的量測表用 node tools/mech/inspect.mjs <站> 讀回來整理。
import { writeXlsx, colName } from '../../studio/lib/xlsx-write.mjs';

export const FORMS = ['review.xlsx', 'inspection.xlsx'], PIECES = 4;      // 同一件號最多先列 4 件；要多量就在「第 4 件」左邊插入欄，判定公式會自動包含；inspect.mjs 會讀所有「第 n 件」
export const SHEETS = { size: '尺寸量測', mount: '裝機量測' };
const head = a => a.map(v => ({ v, s: 'head' })), w = v => ({ v, s: 'wrap' }), IN = { v: null, s: 'input' }, blank = n => Array.from({ length: n }, () => IN);
const useText = use => Object.entries(use).map(([k, n]) => `${k} ×${n}`).join('、'), r1 = v => Math.round(v * 10) / 10 + 0;

/** ISO 2768-1 中級（m）的長度一般公差：只當參考欄，採不採用由工程師決定 */
export const iso2768m = v => { const a = Math.abs(v); for (const [max, t] of [[6, .1], [30, .2], [120, .3], [400, .5], [1000, .8], [2000, 1.2]]) if (a <= max) return a < .5 ? null : t; return null; };

const COMMON = [
  ['一般公差', '沒有單獨標註的尺寸用哪一級', '參考：ISO 2768-m（量測表的參考欄用這一級）'],
  ['孔位公差', '螺絲過孔、牙孔、定位銷孔各用多少', '定位銷孔要比螺絲孔嚴；兩件一起鎖的孔要一起看'],
  ['螺紋', '底孔直徑、牙深、要不要牙套', '圖上的孔徑是模型的孔，牙孔還沒標螺紋規格；鋁件常拆的牙孔考慮鋼牙套'],
  ['表面粗糙度', '滑動面、安裝面、其他面', '滑板、滑塊的滑動面單獨標'],
  ['倒角與去毛邊', '銳角怎麼處理、內角半徑', '模型的內角是直角，CNC 要給刀具半徑'],
  ['表面處理', '膜厚、有沒有要遮蔽的孔與面', '陽極膜厚會影響配合尺寸'],
  ['強度與剛性', '懸臂件、傾斜座在手臂加減速振動下的變形', '這份草稿沒有算強度'],
  ['五金清單', '螺絲、T 型螺帽、定位銷、推頂螺絲的規格與長度', '模型沒有畫五金，規格寫在各零件的說明'],
  ['圖框與發行', '圖框、圖號規則、版次、審核人', '件號 MB… 是程式編的，可以換成公司的圖號'],
];

export function reviewBook({ title, version, parts, issues, confirm = [] }) {
  const note = [{ v: `草稿，未發行　${version}` }], by = {}; for (const i of issues) for (const p of String(i.part).split(' ↔ ')) (by[p] ||= []).push(p === i.part ? i.message : `${i.part}：${i.message}`);
  const known = new Set(parts.flatMap(p => [p.no, ...p.labels])), loose = issues.filter(i => !String(i.part).split(' ↔ ').some(p => known.has(p)));      // 對不到加工件的問題（市購品、整組）也要看得到
  return writeXlsx([
    { name: '共通決定', cols: [18, 40, 50, 36, 14, 14], freeze: 'A4', rows: [[{ v: `${title}　審圖清單`, s: 'title' }], note, head(['項目', '要決定什麼', '參考', '決定', '審核人', '日期']), ...COMMON.map(r => [...r.map(w), ...blank(3)])] },
    { name: '逐件審圖', cols: [11, 22, 7, 22, 22, 22, 22, 36, 18, 18, 18, 18, 14, 40, 14, 14], freeze: 'C4', rows: [[{ v: '逐件審圖（結果填：通過／修改／退回）', s: 'title' }], note,
      head(['件號', '品名', '數量', '外形（mm）', '材質', '表面處理', '用在', '要特別看的', '公差', '螺紋', '粗糙度', '強度', '結果', '意見', '審核人', '日期']),
      ...parts.map(p => [w(p.no), w(p.name), w(p.qty), w(p.size.join(' × ')), w(p.material || '未指定'), w(p.finish || '未指定'), w(useText(p.use)),
        w([...(by[p.no] ?? []), ...p.labels.flatMap(l => by[l] ?? []), ...(p.review.length ? [`${p.review.join('、')}：圖上沒有逐一標註，要對照 STEP`] : []), ...(p.section ? ['市購型材：確認廠牌、斷面與端面攻牙'] : [])].join('\n')), ...blank(8)])] },
    { name: '發包前確認', cols: [6, 80, 14, 40, 14, 14], freeze: 'A4', rows: [[{ v: '發包前要先確認的事（結果填：可以／不行）', s: 'title' }], note, head(['', '項目', '結果', '說明', '確認人', '日期']),
      ...[...loose.map(i => `${i.part}：${i.message}`), ...confirm, '共通決定與逐件審圖都有結果，沒有「修改」或「退回」'].map((c, i) => [i + 1, w(c), ...blank(4)])] },
  ], { title: `${title} 審圖清單`, created: new Date(Date.UTC(2000, 0, 1)) });      // 時間固定：內容沒變，雜湊就不變
}

/** camera-rig 樣板的裝機量測：鏡頭前端的位置與光軸角度，基準是台面與底板的邊 */
export function rigMounts(data, shapes, choices = {}) {
  const deg = v => Math.acos(Math.min(1, Math.max(-1, v))) * 180 / Math.PI;
  return (data.assemblies || []).filter(a => a.template === 'camera-rig').flatMap(a => {
    const { camera: c, focus } = a.rig, plate = `${a.base ?? a.id}-base-plate`, b = shapes.find(s => s.label === plate)?.bbox, up = -c.ey[2],
      ch = Object.entries(choices).filter(([k, v]) => v?.final != null && (k === a.id || v.finalWith.split(' ↔ ').some(s => s.startsWith(`${a.id}-`)))).map(([, v]) => v).sort((x, y) => x.final - y.final)[0];      // 後面才排的組可能更近，要一起比
    return [
      ...(data.table != null ? [{ of: a.id, item: '鏡頭前端中心的高度', value: r1(c.o[2] - data.table), unit: 'mm', how: '從台面量到鏡頭前端中心' }] : []),
      ...(b ? [{ of: a.id, item: '鏡頭前端中心的左右位置', value: r1(c.o[0] - b[0][0]), unit: 'mm', how: `從 ${plate} 的左緣（CAD −X 側）量` }, { of: a.id, item: '鏡頭前端中心的前後位置', value: r1(c.o[1] - b[0][1]), unit: 'mm', how: `從 ${plate} 的前緣（CAD −Y 側，操作側）量` }] : []),
      { of: a.id, item: '光軸和鉛直線的夾角', value: r1(deg(up)), unit: '°', how: '傾角計貼在相機轉接板或鏡筒上量' },
      { of: a.id, item: '鏡頭前端到對焦點的距離', value: r1(Math.hypot(...focus.map((v, i) => v - c.o[i]))), unit: 'mm', how: '工件停在取像位置時量；對焦清楚為準，再記實際值' },
      ...(ch?.final != null ? [{ of: a.id, item: '和周邊最近的間隙', value: r1(ch.final), unit: 'mm', how: `${ch.finalWith.replaceAll('<frame<', '機架').replaceAll('<', '／')}；下偏差填允許縮小多少，變大沒關係就把上偏差填 999` }] : []),
    ];
  });
}
const CHECKS = ['安裝時沒有修改任何零件（擴孔、銼修、墊片都算修改；有改就寫在說明）', '每支螺絲都鎖得到，扳手不會碰到其他零件', 'X、Y、Z 調整走完全行程，沒有碰到周邊與線材'];

// 偏差先取到小數 6 位再取 3 位：去掉浮點誤差，和 inspect.mjs 的 round3 一致
const dv = (v, d) => `ROUND(ROUND(${v}-${d},6),3)`;
// 有文字的格子（「25.3 mm」）COUNT、MIN、MAX 都會略過，所以要先擋，不然超差會顯示 OK
const judge = (f, g, need, a, b, n) => (r, d) => { const V = `${a}${r}:${b}${r}`, T = `${f}${r}:${g}${r}`, D = `${d}${r}`; return `IF(OR(NOT(ISNUMBER(${D})),COUNTA(${V})>COUNT(${V}),COUNTA(${T})>COUNT(${T})),"不是數字",IF(COUNT(${V})=0,IF(${need ? `AND(${need}${r}<>"",${need}${r}<>"否")` : 'TRUE'},"未量","不用量"),IF(COUNT(${T})<2,"未定公差",IF(OR(${dv(`MIN(${V})`, D)}<${f}${r},${dv(`MAX(${V})`, D)}>${g}${r}),"NG",IF(COUNT(${V})<${n},"件數不足","OK")))))`; };

export function inspectionBook({ title, version, data, sizes = '', parts, mounts = [], assemblies = [] }) {
  const note = [{ v: `草稿，未發行　${version}` }], first = 5, P = Array.from({ length: PIECES }, (_, i) => `第 ${i + 1} 件`), a = colName(9), b = colName(9 + PIECES - 1), dev = colName(9 + PIECES);
  const size = parts.flatMap(p => (p.measure ?? []).map(m => ({ p, m })));
  const S = size.map(({ p, m }, i) => { const r = first + i, n = Math.min(p.qty, PIECES); return [p.no, w(p.name), p.qty, w(m.item), m.value, IN, IN, m.unit === 'mm' ? iso2768m(m.value) : null, { v: m.need ? '是' : null, s: 'input' }, ...blank(PIECES),
    { v: '', f: `IF(OR(COUNT(${a}${r}:${b}${r})=0,NOT(ISNUMBER(E${r}))),"",IF(ABS(MIN(${a}${r}:${b}${r})-E${r})>ABS(MAX(${a}${r}:${b}${r})-E${r}),${dv(`MIN(${a}${r}:${b}${r})`, `E${r}`)},${dv(`MAX(${a}${r}:${b}${r})`, `E${r}`)}))` },
    { v: m.need ? '未量' : '不用量', f: judge('F', 'G', 'I', a, b, n)(r, 'E'), s: 'bold' }, IN]; });
  const M = mounts.map((m, i) => { const r = first + i; return [m.of, w(m.item), m.value, m.unit, IN, IN, IN, { v: '', f: `IF(COUNT(C${r},G${r})<2,"",${dv(`G${r}`, `C${r}`)})` }, { v: '未量', f: judge('E', 'F', null, 'G', 'G', 1)(r, 'C'), s: 'bold' }, w(m.how), IN]; });
  const jS = `'${SHEETS.size}'!${colName(9 + PIECES + 1)}${first}:${colName(9 + PIECES + 1)}${first + Math.max(size.length, 1) - 1}`, jM = `'${SHEETS.mount}'!I${first}:I${first + Math.max(mounts.length, 1) - 1}`;
  const count = (list, k) => list.filter(x => x === k).length, vS = size.map(x => x.m.need ? '未量' : '不用量'), vM = mounts.map(() => '未量');
  return writeXlsx([
    { name: '摘要', cols: [18, 14, 14, 70], rows: [[{ v: `${title}　到貨與裝機量測`, s: 'title' }], note, [{ v: `資料版本 ${[data, sizes].filter(Boolean).join('-')}` }], head(['判定', SHEETS.size, SHEETS.mount, '意思']),
      ...[['OK', '量到的值都在公差內'], ['NG', '有任一件超出公差'], ['未定公差', '量了，但工程師還沒填上、下偏差'], ['件數不足', '在公差內，但件數還沒量滿'], ['未量', '要量的項目還沒量'], ['不用量', '「要量」留空'], ['不是數字', '格子裡有文字：只填數字，不要加單位']]
        .map(([k, t]) => [k, { v: count(vS, k), f: `COUNTIF(${jS},"${k}")` }, { v: count(vM, k), f: `COUNTIF(${jM},"${k}")` }, w(t)]), [],
      ...['1. 工程師在「尺寸量測」填上、下偏差，並決定哪些項目要量：要量的在「要量」填「是」，不量就留空（預先填好的是孔位）。偏差填帶正負號的數字，例如 -0.1 與 0.1。', `2. 品檢把量到的值填在黃色欄位；同一件號超過 ${PIECES} 件時先列 ${PIECES} 件，抽幾件由工程師決定；要多量就在「第 ${PIECES} 件」的左邊插入一欄，欄名寫「第 5 件」，判定會自動包含。只填數字，不要加單位。`, '3. 裝機後填「裝機量測」。', '4. 填好存檔，執行 node tools/mech/inspect.mjs <站>，產生整理好的報告。'].map(t => [{ v: t }])] },
    { name: SHEETS.size, cols: [11, 22, 7, 40, 10, 10, 10, 12, 8, ...P.map(() => 10), 10, 12, 36], freeze: `C${first}`, rows: [[{ v: '加工件尺寸（設計值取自 STEP，單位 mm、°）', s: 'title' }], note, [{ v: 'X、Y 是孔中心到該視圖左下角的距離，標記對照尺寸草圖' }],
      head(['件號', '品名', '數量', '項目', '設計值', '下偏差', '上偏差', '參考 ±（ISO 2768-m）', '要量', ...P, '最大偏差', '判定', '說明']), ...S] },
    { name: SHEETS.mount, cols: [10, 28, 10, 7, 10, 10, 10, 10, 12, 60, 36], freeze: `A${first}`, rows: [[{ v: '裝機後的位置與角度', s: 'title' }], note, [{ v: '調整前先量一次；調整後的值另外記在說明' }], head(['組', '項目', '設計值', '單位', '下偏差', '上偏差', '實測', '偏差', '判定', '怎麼量', '說明']), ...M] },
    { name: '安裝確認', cols: [10, 70, 12, 50], freeze: 'A4', rows: [[{ v: '安裝確認（結果填：是／否）', s: 'title' }], note, head(['組', '項目', '結果', '說明']), ...assemblies.flatMap(id => CHECKS.map(c => [id, w(c), IN, IN]))] },
  ], { title: `${title} 量測表`, created: new Date(Date.UTC(2000, 0, 1)) });
}
