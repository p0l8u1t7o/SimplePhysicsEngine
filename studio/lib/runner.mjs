// 介面的執行管理（代理佇列）：用子程序跑 vs3d 命令列（和終端機同一套流程），把輸出逐行廣播給介面。
// 中央主機上多人共用：指令先進佇列，同時最多跑 parallel 筆（系統設定 queue.parallel，內部產品化 A5）：
//   工作區（部署版）的專案各有一把執行鎖，每輪的雜湊比對會略過同時在跑的其他專案（lib/isolation.mjs），可以並行；
//   本庫的站（代號 @<名稱>）共用一個 git 工作目錄與分支，一次只跑一個（其他的照樣可以並行）。
// 同一個專案同時只能有一筆在執行或排隊；代理提問時子程序以代碼 10 結束，介面回答後再自動排入續跑。
// 子程序的環境變數 VS3D_BY 是啟動的人（每輪紀錄會記下來）；env 是另外要給的（例如介面用 --db 指定的資料庫 VS3D_DB）。
// parallel：數字或回傳數字的函式（系統設定改了不用重啟）；至少 1。
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { STUDIO } from './util.mjs';

const isRepoItem = x => String(x.id).startsWith('@');

export function createRunner(ws, { onLine = () => {}, onExit = () => {}, onQueue = () => {}, env = {}, parallel = 1 } = {}) {
  const running = [];
  const queue = [];
  const history = new Map();          // 專案 → 最近 400 行輸出（介面重新整理後補回）
  const limit = () => Math.max(1, Math.floor(Number(typeof parallel === 'function' ? parallel() : parallel)) || 1);
  const push = (id, line) => { const h = history.get(id) || []; h.push(line); if (h.length > 400) h.splice(0, h.length - 400); history.set(id, h); onLine(id, line); };
  const pub = x => x && { qid: x.qid, id: x.id, cmd: x.cmd, by: x.by, queuedAt: x.queuedAt, ...(x.started ? { started: x.started } : {}) };
  // 這一筆現在可以開始嗎：名額還有、本庫的站沒有別的在跑
  const canLaunch = item => running.length < limit() && !(isRepoItem(item) && running.some(isRepoItem));

  function launch(item) {
    let child;
    // spawn 在參數不合法時會同步丟例外；這裡常在前一筆的 'close' 事件裡被呼叫，沒接住的話整個介面伺服器會結束
    try {
      child = spawn(process.execPath, [join(STUDIO, 'vs3d.mjs'), item.cmd, item.name, '--no-wait', '--workspace', item.root, ...item.args],
        { cwd: STUDIO, windowsHide: true, env: { ...process.env, ...env, VS3D_BY: item.by || '' } });
    } catch (e) {
      push(item.id, `（無法啟動：${e.message}）`);
      onExit(item.id, 'error', -1);
      return false;
    }
    const cur = { ...item, child, started: Date.now() };
    running.push(cur);
    push(item.id, `$ vs3d ${item.cmd} ${item.name} ${item.args.join(' ')}`.trim());
    let buf = '';
    const feed = d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { push(item.id, buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); } };
    child.stdout.on('data', feed); child.stderr.on('data', feed);
    child.on('close', code => {
      if (buf) push(item.id, buf);
      // 「停止」要看是不是使用者按的：Windows 上 taskkill 的結束代碼是 1，未捕捉的例外也是 1，只看代碼會把當掉記成停止
      const status = cur.stopping ? 'stopped' : ({ 0: 'done', 10: 'waiting' }[code] || 'error');
      push(item.id, `（結束：${status}，代碼 ${code}）`);
      running.splice(running.indexOf(cur), 1);
      onExit(item.id, status, code);
      next();
    });
    return true;
  }
  // 依排隊順序，能開始的都開始（前面被擋住的本庫站不會卡住後面的工作區專案）
  function next() {
    let changed = false;
    for (let i = 0; i < queue.length && running.length < limit();) {
      if (!canLaunch(queue[i])) { i++; continue; }
      const [item] = queue.splice(i, 1);
      launch(item); changed = true;
    }
    if (changed) onQueue();
  }

  // id：介面用的專案代號（本庫的站是 @<名稱>，當作輸出記錄的鍵）；name／root：實際傳給 vs3d 的專案名稱與工作區（或本庫）；by：啟動的人
  // 回傳 { qid, position }：position 0 是馬上開始，1 以上是排隊第幾位
  function start(cmd, id, args = [], { name = id, root = ws, by = '' } = {}) {
    if (running.some(r => r.id === id) || queue.some(q => q.id === id)) throw new Error(`${id} 已經在執行或排隊中，等它結束再試`);
    if ([cmd, name, root, ...args].some(a => String(a).includes('\0'))) throw new Error('參數不能含 NUL 字元');
    const item = { qid: randomUUID().slice(0, 8), cmd, id, args, name, root, by, queuedAt: Date.now() };
    queue.push(item);
    next();
    const position = queue.indexOf(item) + 1;
    if (position) push(id, `（排隊：${cmd}，第 ${position} 位；同時執行 ${running.length}／${limit()} 筆）`);
    onQueue();
    return { qid: item.qid, position };
  }
  const stopOne = r => { r.stopping = true; if (process.platform === 'win32') spawn('taskkill', ['/pid', String(r.child.pid), '/T', '/F'], { windowsHide: true }); else r.child.kill('SIGINT'); };

  return {
    start,
    // 取消排隊中的一筆（執行中的用 stop）；回傳被取消的那筆或 null
    cancel(qid) {
      const i = queue.findIndex(q => q.qid === qid);
      if (i < 0) return null;
      const [item] = queue.splice(i, 1);
      push(item.id, `（已取消排隊：${item.cmd}）`); onQueue();
      return pub(item);
    },
    // 停止執行中的：給 id 只停那一筆，不給就全部停（伺服器關閉時）；回傳有沒有停到
    stop(id) {
      const list = id == null ? [...running] : running.filter(r => r.id === id);
      for (const r of list) stopOne(r);
      return list.length > 0;
    },
    // 系統設定改了同時執行數：名額變多時馬上把排隊中的補上
    refresh: next,
    get current() { return pub(running[0] || null); },      // 舊介面相容：第一筆執行中的
    get running() { return running.map(pub); },
    get queue() { return queue.map(pub); },
    get parallel() { return limit(); },
    isRunning: id => running.some(r => r.id === id),
    queued: qid => pub(queue.find(q => q.qid === qid)),
    history: id => history.get(id) || [],
  };
}
