// 鏡面反光與刀紋分析：計算在 core（@core/optics/specular.js，core 1.24.0 從本站收進去），這裡只接上本站的工件網格與光學配置。
import { createSpecular } from '@core/optics/specular.js';
import { bodyData, faceTriangles } from './body.js';
import { CAMERAS, derive, rotZ, frameAngles, lightPoints } from './optics-plan.js';

const S = createSpecular({ bodyData, faceTriangles, cameras: CAMERAS, derive, rotZ, frameAngles, lightPoints });
export const { SPREAD, CLASS, GROOVE, emitters, specularReport, glareTriangles, grooveReport } = S;
export const specular = S;
