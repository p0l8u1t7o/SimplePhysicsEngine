// 由設計資料的項目找到並建立零件（平台升級 W08）：共用模型（core/models）、機構模組（core/modules）、站內自有零件（ref 以 local: 開頭）。
// 介面埠也在這裡補齊：模組與站內零件自己帶 ports，共用模型的埠列在 PORTS；每個零件至少有一個 mount（安裝面）。
//
// 站內零件：compileMachine(machine, { local: { frame: { meta?, create(params, { id }) } } })，create 回傳
//   { root, set(state)?, ports?, actions?, arm? }     ports 的寫法同 core/modules/contract.js，另外可以用 on 指定埠跟著哪個物件動
//   零件的外形完全由傳進來的 params 決定、每次 create 都是新物件時可以標 live: true：編輯時改尺寸就能即時預覽
//   meta 可以省略；有 meta.params、meta.states 時會檢查參數與狀態名稱
import * as THREE from 'three';
import { MODELS } from '../models/index.js';
import { MODULES } from '../modules/index.js';
import { ARMS, armAdapter } from './arms.js';

const MOUNT = { id: 'mount', kind: 'mount', pos: [0, 0, 0], dir: [0, -1, 0] };
// 輸送出入口：在機身兩端外 5 mm（over 是滾筒超出 length 的量），兩段對接時中間留 10 mm 縫，不會疊在一起
const flow = (i, top, over = 0) => { const x = i.params.length / 2 + over + 5, up = [0, 1, 0]; return [{ id: 'in', kind: 'flow-in', pos: [-x, top, 0], dir: up }, { id: 'out', kind: 'flow-out', pos: [x, top, 0], dir: up }]; };
// 輸送面：隨輸送距離 s 前進的埠，工件掛上去就跟著走
function belt(inst, top, over) {
  const on = new THREE.Object3D(); on.name = 'belt port'; inst.root.add(on);
  const set = inst.set; inst.set = st => { set(st); on.position.x = st.s; };
  const up = [0, 1, 0];
  return [MOUNT, { id: 'belt', kind: 'belt', pos: [0, top, 0], dir: up, on },
    { id: 'pick', kind: 'pick', pos: [0, top, 0], dir: up }, ...flow(inst, top, over)];
}
const LIGHT = pos => ({ id: 'light', kind: 'mount', pos, dir: [0, -1, 0] });
const PORTS = {
  conveyor: i => belt(i, i.params.height),
  'belt-conveyor': i => belt(i, i.params.top, i.params.rollerR),
  'edge-belt-conveyor': i => [MOUNT, ...flow(i, i.params.top, 5)],
  'v-roller-conveyor': i => [MOUNT, ...flow(i, i.params.axisY + i.params.waist)],
  // 相機：安裝面在機身側面（−Z；上面是接頭）
  camera: i => [{ ...MOUNT, pos: [0, i.params.lensL + i.params.body * .65, -i.params.body / 2], dir: [0, 0, -1] }, { id: 'lens', kind: 'mount', pos: [0, 0, 0], dir: [0, -1, 0] }],
  'vision-camera': i => [{ ...MOUNT, pos: [0, i.params.lensL + i.params.bodyL / 2, -i.params.bodyD / 2], dir: [0, 0, -1] }, { id: 'lens', kind: 'mount', pos: [0, 0, 0], dir: [0, -1, 0] }],
  // 光源：light 埠在出光面（環形、穹頂是底緣），貼到檢測面的埠上就朝著工件；offset 的 Y 就是光源到工件的距離
  'ring-light': i => [{ ...MOUNT, pos: [0, i.params.height, 0], dir: [0, 1, 0] }, LIGHT([0, 0, 0])],
  'bar-light': i => [{ ...MOUNT, pos: [0, i.params.h / 2, 0], dir: [0, 1, 0] }, LIGHT([0, -i.params.h / 2, 0])],
  'dome-light': () => [MOUNT, LIGHT([0, 0, 0])],
  'coax-light': () => [MOUNT, LIGHT([0, 0, 0])],
  'linear-axis': i => [MOUNT, { id: 'carriage', kind: 'mount', pos: [0, i.params.height + 4 + i.params.carH, 0], dir: [0, 1, 0], on: i.carriage }],
  // 夾爪：安裝面朝手臂；工作點在標準手指的中段
  'parallel-gripper': i => [{ ...MOUNT, dir: [0, 0, -1] }, { id: 'tcp', kind: 'tcp', pos: [0, 0, i.params.bodyOffset + i.params.bodyW + i.params.jawW + 47], dir: [0, 0, 1] }],
  'suction-cup': i => [{ ...MOUNT, pos: [0, i.params.h / 2, 0], dir: [0, 1, 0] }, { id: 'tcp', kind: 'tcp', pos: [0, -i.params.h / 2, 0], dir: [0, -1, 0] }],
};

export function createRegistry(local = {}) {
  const byId = new Map([...MODELS, ...MODULES].map(m => [m.meta.id, m]));
  const find = it => typeof it?.ref !== 'string' ? null : it.ref.startsWith('local:') ? local[it.ref.slice(6)] ?? null : byId.get(it.ref) ?? null;
  // 手臂的可動狀態一律用關節名稱（度；直動軸 mm），不用模型目錄的範圍
  const armStates = id => Object.fromEntries(ARMS[id].joints.map(n => [n, { value: ARMS[id].ready[n], min: ARMS[id].limits[n][0], max: ARMS[id].limits[n][1] }]));
  return {
    /** validateMachine 用：找不到是 null；站內零件沒寫 meta 是 undefined（不檢查） */
    metaOf(it) { const m = find(it); return !m ? (typeof it?.ref === 'string' ? null : undefined) : ARMS[it.ref] ? { ...m.meta, states: armStates(it.ref) } : m.meta; },
    /** 建立零件：{ root, set?, states, ports: Map, actions, arm? } */
    create(it) {
      const m = find(it), own = it.ref.startsWith('local:'), inst = m.create({ ...(it.params || {}) }, { id: it.id });
      const arm = inst.arm?.solve ? inst.arm : ARMS[it.ref] ? armAdapter(it.ref, inst.arm) : null;
      const list = [...(inst.ports || PORTS[it.ref]?.(inst) || [MOUNT])];
      if (!list.some(p => p.id === 'mount')) list.push(MOUNT);
      if (arm && !list.some(p => p.id === 'flange')) list.push({ id: 'flange', kind: 'tool', pos: [0, 0, 0], dir: arm.dir, on: arm.tool });
      const ports = new Map(list.map(p => [p.id, { ...p, dir: p.dir || [0, 1, 0], on: p.on || inst.root }]));
      const states = arm ? { ...arm.ready } : Object.fromEntries(Object.entries(m.meta?.states || {}).map(([k, s]) => [k, s.value]));
      if (!own) inst.root.name = it.id;                    // 站內零件保留自己的名稱（檢查的放行規則會用）
      return { inst, meta: m.meta || null, root: inst.root, set: arm ? arm.set : inst.set ? s => inst.set(s) : null, states, ports, actions: inst.actions || {}, arm, live: !own || m.live === true };
    },
  };
}
