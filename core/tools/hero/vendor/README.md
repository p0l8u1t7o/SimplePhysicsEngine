# 離線主圖用的函式庫

只給 `core/tools/hero.mjs` 用，在 `core/tools/` 底下，不會發布到網站。

| 檔案 | 來源 | 授權 | 改動 |
|---|---|---|---|
| `three-gpu-pathtracer.module.js` | npm `three-gpu-pathtracer@0.0.28`（套件 sha256 `306cae3b…`）的 `build/index.module.js` | MIT（`LICENSE-three-gpu-pathtracer`） | 兩行 import 改成同資料夾的檔案、拿掉 source map 註解；`CubeToEquirect` 與光線追蹤材質各拿掉一行 `#include <cube_uv_reflection_fragment>`（r187 沒有這個片段，這兩個著色器也沒有呼叫它的函式） |
| `three-mesh-bvh.module.js` | npm `three-mesh-bvh@0.10.1`（套件 sha256 `0bcfcc96…`）的 `build/index.module.js` | MIT（`LICENSE-three-mesh-bvh`） | 拿掉 source map 註解 |
| `Pass.js` | `three@0.187.0` 的 `examples/jsm/postprocessing/Pass.js` | MIT | 無 |

three-gpu-pathtracer 要求 three 0.187 以上、three-mesh-bvh 0.9.17 以上。升級 three.js 時三個檔一起檢查。套件的說明寫著 `WebGLPathTracer` 之後會被 WebGPU 版取代；目前用 WebGL 版，因為庫裡的畫面都走 WebGL。
