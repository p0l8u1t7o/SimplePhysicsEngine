// 專案介面：網頁（main.js）與 core 統一檢查共用。設備、位置、動作都寫在 ../machine.json（格式見 core/machine/README.md），
// 可以在 3D工作室的「編輯」分頁直接擺設備。這裡只放地坪與站內自有零件（LOCAL，ref 是 local:名稱）。
import { floor } from '@core/geom/environment.js';
import { compileMachine } from '@core/machine/compile.js';
import machine from '../machine.json' with { type: 'json' };

// 站內自有零件：{ 名稱: { create(params, { id }) => { root, ports?, set? } } }，寫法見 core/examples/machine/project.js
export const LOCAL = {};
export const RECIPES = machine.recipes || [], STATIONS = (machine.stations || []).map(s => s.name);

export function createProject({ scene, recipe, strict = true }) {
  floor(scene, { size: [12000, 8000], cell: 500 });
  return compileMachine(machine, { scene, recipe, local: LOCAL, strict });
}
