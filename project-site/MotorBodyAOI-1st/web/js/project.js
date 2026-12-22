// 專案介面：網頁（main.js）與 core 統一檢查共用。規格見 core/README.md「專案介面」。
// 舊機（雙手臂＋分度台＋翻轉站）端蓋檢測機，擴充本體 12 面檢測；批次換線，mode：'body'（本體，預設）／'cover'（端蓋，既有流程）。
// 設備、位置與每一步動作都在 web/machine.json，這裡只編譯它；動作由 tools/plan-machine.mjs 規劃後寫入（改設備位置後要重跑）。
import { floor } from '@core/geom/environment.js';
import { compileMachine } from '@core/machine/compile.js';
import { machine } from './layout.js';
import { localParts } from './parts.js';
import { extend } from './extend.js';
export { STATIONS, MODES, N_PARTS, NG_PART } from './flow.js';

export function createProject({ scene, mode = 'body', strict = true }) {
  const kind = mode === 'cover' ? 'cover' : 'body';
  floor(scene, { size: [5200, 4000], cell: 200 });
  return compileMachine(machine, { scene, recipe: kind, local: localParts(kind), strict, extend: p => extend(p, kind) });
}
