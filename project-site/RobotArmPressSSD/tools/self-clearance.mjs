import { meshBounds, separatingGap } from '../../../core/verify/clearance.mjs';

// 手臂與相機的最近距離：用 core 的有向包圍盒（相機斜裝時世界 AABB 會誤判重疊），
// 本站只保留回報手臂、相機零件名稱的這一段
export function cameraArmClearance(robot) {
  const arm = robot.clearanceParts.arm.map(meshBounds), camera = robot.clearanceParts.camera.map(meshBounds);
  let closest = { gap: Infinity };
  for (const a of arm) for (const c of camera) {
    const gap = separatingGap(a, c);
    if (gap < closest.gap) closest = { gap, arm: a.mesh.name, camera: c.mesh.name || c.mesh.geometry.type };
  }
  return closest;
}
