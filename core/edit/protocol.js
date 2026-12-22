// 編輯器（站的 iframe）和 3D工作室（父視窗）之間的訊息（平台升級 W32）。兩邊共用這一份，不依賴 three 與 DOM。
//   load     父 → 站  { rev, readOnly, reload, theme }   theme：'light'｜'dark'，3D 的背景與地坪。目前是第幾版；reload：設計資料換版了，重新載入（時間、視角、選取由站自己記住）
//   select   雙向     { rev, id }                        選了哪個項目（null＝沒選）
//   preview  雙向     { rev, id, field, value }          還沒存檔的位置（站 → 父另外帶 gap：外框間隙）
//                     { rev, id, params: { 名稱: 數值 }｜null }   父 → 站：還沒存檔的尺寸參數，只重建這一個項目；null＝恢復。站回傳 { …, params, ms }
//                     { rev, add: { ref, type, name }, now }｜{ rev, add: null }   父 → 站：開始放新設備（now：直接放到畫面中央）；null＝取消（雙向）
//   commit   站 → 父  { rev, note, ops }｜{ rev, step }   放開滑鼠：一筆修改紀錄；step 是 'undo'／'redo'
//   time     父 → 站  { rev, t }｜{ rev, play }          跳到某個時間（會暫停）、播放或暫停
//            站 → 父  { rev, t, playing }                目前時間（播放中每 0.1 s）
//   view     父 → 站  { rev, view }                      換視角（站的 .views 按鈕，清單在 ready 回報裡）
//   report   站 → 父  { rev, state: 'ready'|'error'|'clash', … }   載入結果（含視角清單 views、步驟的開始與長度 timeline）、做不到的步驟、精確干涉
// 不認得的訊息、版本不合的訊息、不是對方視窗送來的訊息一律忽略。
export const TAG = 'vs3d-edit';
export const KINDS = ['load', 'preview', 'commit', 'select', 'report', 'time', 'view'];
const vec = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const id = v => v === null || (typeof v === 'string' && v.length <= 80);

export const pack = (kind, rev, body = {}) => ({ ...body, tag: TAG, kind, rev });
/** 收到的資料 → { kind, rev, … }；不是這套訊息或格式不對時回傳 null */
export function unpack(d) {
  if (!d || typeof d !== 'object' || d.tag !== TAG || !KINDS.includes(d.kind) || !Number.isInteger(d.rev) || d.rev < 0) return null;
  if (d.kind === 'select' && !id(d.id)) return null;
  if (d.kind === 'preview' && 'add' in d) return d.add === null || (typeof d.add?.ref === 'string' && /^[a-z0-9-]{1,60}$/.test(d.add.ref) && ['model', 'module'].includes(d.add.type) && typeof d.add.name === 'string' && d.add.name.length <= 80) ? d : null;
  if (d.kind === 'preview' && 'params' in d) return typeof d.id === 'string' && (d.params === null || (d.params && typeof d.params === 'object' && !Array.isArray(d.params) && Object.keys(d.params).length <= 60 && Object.values(d.params).every(Number.isFinite))) ? d : null;
  if (d.kind === 'preview' && !(typeof d.id === 'string' && ['pos', 'offset', 'rot'].includes(d.field) && vec(d.value))) return null;
  if (d.kind === 'commit' && !(d.step === 'undo' || d.step === 'redo' || (Array.isArray(d.ops) && d.ops.length > 0 && d.ops.length <= 200))) return null;
  if (d.kind === 'load' && d.theme !== undefined && !['light', 'dark'].includes(d.theme)) return null;
  if (d.kind === 'time' && !(('t' in d || 'play' in d) && (!('t' in d) || (Number.isFinite(d.t) && d.t >= 0)) && (!('play' in d) || typeof d.play === 'boolean'))) return null;
  if (d.kind === 'view' && !(typeof d.view === 'string' && d.view.length <= 40)) return null;
  if (d.kind === 'report' && !['ready', 'error', 'clash'].includes(d.state)) return null;
  return d;
}
/** 站這邊：網址的 ?edit=1&host=<父視窗的來源>。只接受同一個主機名稱（工作室和預覽是同一台、不同 port），其他來源回傳 null */
export function hostOrigin(text, hostname) {
  try { const u = new URL(text); return /^https?:$/.test(u.protocol) && u.hostname === hostname ? u.origin : null; } catch { return null; }
}
