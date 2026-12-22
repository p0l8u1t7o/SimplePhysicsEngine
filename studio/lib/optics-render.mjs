// 光學光線追蹤的工作佇列（開發書 W20）：一次只算一件（顯示卡或 CPU 只給一件用），每件最多 60 秒；算圖在 tools/optics-rt（Python＋Mitsuba，選用）。
// 和代理佇列分開：代理一輪要十幾分鐘，算一張圖只要幾秒，排在代理後面會一直等不到。
// 沒安裝、沒有後端、逾時時由 tools/optics-rt 退回 core/optics 的近似影像，結果的 mode 是 approx、reason 是原因。
// 工作只存在記憶體（重啟介面就清掉）；影像在快取資料夾 <資料資料夾>/optics-rt/，相同的輸入直接用快取。
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { dataDir } from './util.mjs';
import { prepareJob, renderOptics, status as engineStatus, TIMEOUT_MS } from '../../tools/optics-rt/optics-rt.mjs';

const KEEP = 100, PER_USER = 8;
const FILE_RE = /^(image|defect-\d{1,2})\.png$/;

export function createRenderQueue({ root = join(dataDir(), 'optics-rt'), timeoutMs = TIMEOUT_MS, render = renderOptics, onChange = () => {} } = {}) {
  const jobs = new Map(); let running = null, closed = false;
  const waiting = () => [...jobs.values()].filter(j => j.status === 'queued');
  const pub = j => j && { id: j.id, name: j.name, status: j.status, by: j.by, position: j.status === 'queued' ? waiting().indexOf(j) + 1 : 0, ...(j.result ? { result: j.result } : {}), ...(j.error ? { error: j.error } : {}) };
  const trim = () => { for (const [id, j] of jobs) { if (jobs.size <= KEEP) break; if (!['queued', 'running'].includes(j.status)) jobs.delete(id); } };
  async function next() {
    if (running || closed) return;
    const j = waiting()[0]; if (!j) return;
    running = j; j.status = 'running'; onChange();
    try {
      const { dir, ...r } = await render(j.job, { root, timeoutMs, signal: j.abort.signal });
      j.dir = dir; j.result = r; j.status = r.ok ? 'done' : 'failed'; if (!r.ok) j.error = r.error || r.reason;
    } catch (e) {
      j.status = e.name === 'AbortError' ? 'cancelled' : 'failed'; j.error = e.name === 'AbortError' ? '已取消' : e.message;
    }
    running = null; j.done?.(); trim(); onChange(); next();
  }
  return {
    // input：{ setup（已用元件庫補過參數）, material?, defect?, size?, spp?, seed? }
    start(input, { by = '', name = '' } = {}) {
      if (!input?.setup || typeof input.setup !== 'object') throw Object.assign(new Error('缺少方案（setup）'), { status: 400 });
      if ([...jobs.values()].filter(j => j.by === by && ['queued', 'running'].includes(j.status)).length >= PER_USER) throw Object.assign(new Error(`同時最多排 ${PER_USER} 件，等前面的算完再試`), { status: 429 });
      const job = prepareJob(input), j = { id: randomUUID(), name: String(name).slice(0, 80), by, job, status: 'queued', abort: new AbortController() };
      jobs.set(j.id, j); next(); onChange();
      return pub(j);
    },
    get: id => pub(jobs.get(id)),
    // 排隊中的直接拿掉、執行中的結束 Python 行程；已經結束的不動
    cancel(id) {
      const j = jobs.get(id); if (!j) return null;
      if (j.status === 'queued') { j.status = 'cancelled'; j.error = '已取消'; onChange(); }
      else if (j.status === 'running') j.abort.abort();
      return pub(j);
    },
    file(id, name) { const j = jobs.get(id); if (!j?.dir || !FILE_RE.test(name)) return null; const f = join(j.dir, name); return existsSync(f) ? f : null; },
    list: () => ({ running: pub(running), queue: waiting().map(pub) }),
    engine: () => engineStatus(),
    // 關閉介面：排隊的取消、執行中的結束，等它收完
    close() { closed = true; for (const j of waiting()) j.status = 'cancelled'; if (!running) return Promise.resolve(); const r = running; return new Promise(ok => { r.done = ok; r.abort.abort(); }); },
  };
}
