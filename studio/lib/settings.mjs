// 系統設定（介面「設定」頁的「系統」分頁，只有管理者能改）：存在資料庫的 settings 表，這裡定義鍵、預設值與驗證。
// 讀取時沒有存過的鍵用預設值；寫入時只收認得的鍵，型別與範圍不對就拒絕。
import { FILE_TYPES } from './partsdb.mjs';
import { isDeploy, subscriptionAllowed } from './edition.mjs';
import { COST_DEFAULTS } from './bom.mjs';
import { DEFAULT_DOMAINS, DOMAIN_RE } from './web-policy.mjs';
import { DEFAULT_SKILLS, SKILL_NAME_RE } from './skills.mjs';

// 代理 CLI 的認證方式：開發機可以選訂閱帳號或 API 金鑰；部署版只有 API 金鑰（lib/edition.mjs）
const authCheck = (v, label) => {
  if (v !== 'subscription' && v !== 'apiKey') throw new Error(`${label}只能是 subscription 或 apiKey`);
  if (v === 'subscription' && !subscriptionAllowed()) throw new Error(`${label}：${isDeploy() ? '部署版' : '這個版本'}沒有訂閱帳號功能，只能用 API 金鑰`);
  return v;
};

const num = (min, max) => (v, label) => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) throw new Error(`${label}要是 ${min}～${max} 的數字`);
  return n;
};
const ratio = num(0, 1);

export const SYSTEM_SETTINGS = {
  'attachment.maxMB': { label: '一般附件上限（MB）', value: 20, check: num(1, 2048), hint: '報價單、圖片、型錄、文件等' },
  'attachment.cadMaxMB': { label: 'CAD 檔上限（MB）', value: 300, check: num(1, 4096), hint: 'STEP、IGES、SLDPRT、DWG、STL…' },
  'attachment.types': {
    label: '允許上傳的檔案類型', value: Object.keys(FILE_TYPES),
    check: (v, label) => { if (!Array.isArray(v) || v.some(t => !FILE_TYPES[t])) throw new Error(`${label}只能從 ${Object.keys(FILE_TYPES).join('、')} 選`); return [...new Set(v)]; },
  },
  'cost.engRate': { label: '工程人日費率（TWD）', value: COST_DEFAULTS.engRate, check: num(0, 1e6) },
  'cost.techRate': { label: '技術人日費率（TWD）', value: COST_DEFAULTS.techRate, check: num(0, 1e6) },
  'cost.contingency': { label: '預備金比例', value: COST_DEFAULTS.contingency, check: ratio },
  'cost.tax': { label: '稅率', value: COST_DEFAULTS.tax, check: ratio },
  'cost.gradeRange': {
    label: '估價等級的上下幅度', value: COST_DEFAULTS.gradeRange,
    check: (v, label) => { if (!v || typeof v !== 'object') throw new Error(`${label}格式不對`); return Object.fromEntries(['A', 'B', 'C'].map(g => [g, ratio(v[g], `${label} ${g}`)])); },
  },
  'trash.keepDays': { label: '回收桶自動清理（天）', value: 0, check: num(0, 3650), hint: '刪除的專案留幾天後自動永久刪除；0 是不自動清' },
  // 規劃角色上網查規格（2026-11-14，lib/web-policy.mjs）：開發機預設開、部署版預設關
  'web.planSearch': { label: '規劃角色可以上網查規格', value: !isDeploy(), check: (v, label) => { if (typeof v !== 'boolean') throw new Error(`${label}要是 true 或 false`); return v; } },
  'web.domains': {
    label: '可以開啟的廠商網域', value: DEFAULT_DOMAINS,
    check: (v, label) => {
      const list = (Array.isArray(v) ? v : String(v || '').split(/[\s,，、]+/)).map(s => String(s).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean);
      const bad = list.filter(d => !DOMAIN_RE.test(d));
      if (bad.length) throw new Error(`${label}格式不對：${bad.slice(0, 5).join('、')}`);
      return [...new Set(list)];
    },
  },
  // API 金鑰模式的代理要帶哪些 skills（lib/skills.mjs）
  'skills.list': {
    label: '代理可以用的 skills', value: DEFAULT_SKILLS[isDeploy() ? 'deploy' : 'dev'],
    check: (v, label) => { const l = (Array.isArray(v) ? v : String(v || '').split(/[\s,，、]+/)).map(x => String(x).trim()).filter(Boolean); const bad = l.filter(x => !SKILL_NAME_RE.test(x)); if (bad.length) throw new Error(`${label}名稱不對：${bad.join('、')}`); return [...new Set(l)]; },
  },
  // 費用上限（內部產品化 A4，lib/budget.mjs）：0＝不限；超過時流程停下轉成提問
  'budget.projectUsd': { label: '每案代理費用上限（US$）', value: 0, check: num(0, 1e6), hint: '一個專案所有代理執行的累計費用；0 是不限' },
  'budget.userMonthUsd': { label: '每人每月代理費用上限（US$）', value: 0, check: num(0, 1e6), hint: '依啟動的帳號、每個月加總（命令列與沒登入時不算）；0 是不限' },
  'budget.rates': {
    label: '沒有回報費用的 CLI 的 token 費率（US$／每百萬 token）', value: {},
    hint: 'Codex 只回報 token 數：填 { "codex": { "input": …, "cached": …, "output": … } } 才會算進上限與儀表板；沒填的標「未計價」',
    check: (v, label) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${label}格式不對`);
      const out = {};
      for (const [cli, r] of Object.entries(v)) {
        if (!['claude', 'codex'].includes(cli)) throw new Error(`${label}只能設 claude 或 codex`);
        if (r == null) continue;
        out[cli] = Object.fromEntries(['input', 'cached', 'output'].filter(k => r[k] !== undefined && r[k] !== '').map(k => [k, num(0, 1e4)(r[k], `${label} ${cli}.${k}`)]));
      }
      return out;
    },
  },
  // 多專案並行（內部產品化 A5，lib/runner.mjs）：部署版預設 2、開發機 1（和 AutoSequence 同機，CPU 不得超過 80%）；本庫的站不管設多少都一次一個
  'queue.parallel': { label: '同時執行的代理數', value: isDeploy() ? 2 : 1, check: (v, label) => Math.round(num(1, 8)(v, label)), hint: '工作區的專案可以同時跑；本庫的站一次一個。依主機的 CPU 與記憶體調整' },
  // 定期備份（內部產品化 A3，lib/backup.mjs）：伺服器每小時看一次，距上次備份超過間隔就備份；資料夾空白＝不自動備份
  'backup.dir': {
    label: '備份資料夾', value: '', hint: '建議放在另一顆磁碟或 NAS；空白是不自動備份（命令列 vs3d backup 仍可手動）',
    check: (v, label) => { const s = String(v ?? '').trim(); if (s && !/^([a-zA-Z]:[\\/]|\\\\|\/)/.test(s)) throw new Error(`${label}要寫絕對路徑`); if (/[\0\r\n]/.test(s)) throw new Error(`${label}格式不對`); return s; },
  },
  'backup.hours': { label: '備份間隔（小時）', value: 24, check: num(1, 24 * 30) },
  'backup.keep': { label: '保留幾份備份', value: 14, check: num(1, 1000) },
  'backup.workspace': { label: '一併備份工作區的專案', value: true, check: (v, label) => { if (typeof v !== 'boolean') throw new Error(`${label}要是 true 或 false`); return v; } },
  'agents.auth.claude': { label: 'Claude Code 的認證', value: 'subscription', check: authCheck },
  'agents.auth.codex': { label: 'Codex 的認證', value: 'subscription', check: authCheck },
};

// 部署版沒有訂閱帳號：不管資料庫裡存了什麼，認證一律讀成 apiKey
const forceAuth = s => subscriptionAllowed() ? s : { ...s, 'agents.auth.claude': 'apiKey', 'agents.auth.codex': 'apiKey' };
export const systemDefaults = () => forceAuth(Object.fromEntries(Object.entries(SYSTEM_SETTINGS).map(([k, d]) => [k, d.value])));
export const readSystem = db => forceAuth({ ...systemDefaults(), ...Object.fromEntries(Object.entries(db.readSettings()).filter(([k]) => SYSTEM_SETTINGS[k])) });

// 驗證要寫入的值；回傳清理過的值（不認得的鍵直接拒絕）
export function cleanSystem(values) {
  const out = {};
  for (const [k, v] of Object.entries(values || {})) {
    const d = SYSTEM_SETTINGS[k];
    if (!d) throw new Error(`不認得的設定：${k}`);
    out[k] = d.check(v, d.label);
  }
  return out;
}

// 這個檔案可以上傳嗎？回傳 { type, limit }，不行就丟出錯誤（status 400／413）
export function attachmentRule(system, type) {
  if (!type || !system['attachment.types'].includes(type)) {
    const allowed = system['attachment.types'].flatMap(t => FILE_TYPES[t].ext);
    throw Object.assign(new Error(`不接受這種檔案；可以上傳：${allowed.join('、')}`), { status: 400 });
  }
  const mb = type === 'cad' ? system['attachment.cadMaxMB'] : system['attachment.maxMB'];
  return { type, limit: mb * 1024 * 1024, mb };
}
