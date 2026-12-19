// 取像覆蓋檢查：計算在 core（@core/optics/coverage.js，core 1.24.0 從本站收進去），這裡只接上本站的工件網格與光學配置。
import { createCoverage } from '@core/optics/coverage.js';
import { bodyData, faceTriangles, FACES } from './body.js';
import { specular } from './specular.js';
import { CAMERAS, MAX_VIEW_ANGLE, TARGET_MMPX, LAMBDA, derive, rotZ, frameAngles, lightPoints, jawBoxes, blurFor, dofOf, mirrorHit } from './optics-plan.js';

const C = createCoverage({ bodyData, faceTriangles, faces: FACES, cameras: CAMERAS, maxViewAngle: MAX_VIEW_ANGLE, targetMmpx: TARGET_MMPX, lambda: LAMBDA,
  derive, rotZ, frameAngles, lightPoints, jawBoxes, blurFor, dofOf, mirrorHit, specular });
export const { REASONS, computeCoverage, checkFaceGeometry, coverageReport } = C;
