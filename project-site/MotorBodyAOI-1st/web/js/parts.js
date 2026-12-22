// machine.json 裡 ref 是 local:… 的零件（core/machine 的站內零件）。外形在 machine.js、robots.js、body-scene.js。
import * as THREE from 'three';
import { TABLE, FRAME, DOCK, machine } from './layout.js';
import { buildFrame, buildInput, buildIndex, buildFlip, buildDock, buildOutfeed, buildCoverModule, buildIndicators } from './machine.js';
import { buildBodyTool, buildCoverTool, buildQuickChange } from './robots.js';
import { buildCameraRig } from './body-scene.js';

const UP = [0, 1, 0];
// 外形函式都用世界座標畫：先畫在一個反向平移的群組裡，項目放到定位後剛好回到原來的世界座標
function placed(id, build, ports) {
  const def = machine.items.find(i => i.id === id), p = def.pos ?? [def.offset[0], TABLE + def.offset[1], def.offset[2]];
  const root = new THREE.Group(), world = new THREE.Group(); root.add(world);
  if (def.rot) world.quaternion.setFromEuler(new THREE.Euler(...def.rot.map(v => v * Math.PI / 180))).invert();
  world.position.set(-p[0], -p[1], -p[2]).applyQuaternion(world.quaternion);
  return { ...(build(world) || {}), root, ports };
}
const tool = (build, suffix) => ({ create: (_, { id }) => ({ ...build(`R${id[1]}-${suffix}`), ports: [{ id: 'qc', kind: 'tool', pos: [0, 0, 0], dir: [0, 0, -1] }] }) });
const slots = id => { const [a, b] = DOCK[`R${id[4]}`].z; return [{ id: 'body', kind: 'tool', pos: [0, -10, 0], dir: UP }, { id: 'cover', kind: 'tool', pos: [0, -10, b - a], dir: UP }]; };

export const LOCAL = {
  frame: { create: (_, { id }) => placed(id, g => { buildFrame(g); }, [{ id: 'table', kind: 'mount', pos: [0, TABLE, 0], dir: UP }, { id: 'top', kind: 'mount', pos: [0, FRAME.h, 0], dir: UP }]) },
  input: { create: (_, { id }) => placed(id, buildInput) },
  'index-table': { create: (_, { id }) => placed(id, buildIndex) },
  'flip-station': { create: (_, { id }) => placed(id, buildFlip) },
  'tool-dock': { create: (_, { id }) => placed(id, g => { buildDock(g, `R${id[4]}`); }, slots(id)) },
  'outfeed-belt': { create: (_, { id }) => placed(id, g => ({ belt: buildOutfeed(g, id.toLowerCase()) })) },
  'cover-module': { create: (_, { id }) => placed(id, g => buildCoverModule(g, id)) },
  indicators: { create: (_, { id }) => placed(id, buildIndicators) },
  'quick-change': { create: (_, { id }) => ({ root: buildQuickChange(`R${id[2]}-qc`), ports: [{ id: 'mount', kind: 'mount', pos: [0, 0, 0], dir: [0, 0, -1] }] }) },
  'body-tool': tool(buildBodyTool, 'body-tool'),
  'cover-tool': tool(buildCoverTool, 'cover-tool'),
  'camera-rig': { create: (_, { id }) => placed(id, g => ({ unit: buildCameraRig(g, id) })) },
};
