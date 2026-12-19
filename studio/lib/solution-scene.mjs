// 場景清單（方案資料 C1 用）：在站的資料夾用網頁同一份 web/js/project.js 建立預設情境的場景，印出 core 的 sceneInventory（共用模型、元件編號、路徑）。
//   由 lib/solution.mjs 以 core/tools/register.mjs 啟動：node --import <register> solution-scene.mjs <core 資料夾>
//   輸出一行「INVENTORY <JSON>」。
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const core = process.argv[2];
await import(pathToFileURL(join(core, 'verify', 'dom-stub.mjs')).href);
const THREE = await import('three');
const { sceneInventory } = await import(pathToFileURL(join(core, 'verify', 'bom.mjs')).href);
const { createProject } = await import(pathToFileURL(join(process.cwd(), 'web', 'js', 'project.js')).href);
const scene = new THREE.Scene();
await createProject({ scene, headless: true });
console.log('INVENTORY ' + JSON.stringify(sceneInventory(scene)));
process.exit(0);
