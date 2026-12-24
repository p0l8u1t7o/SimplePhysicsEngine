// 第二段的顯示細節：保留 core 路由與檢查資料，只關掉小件陰影（線材分段與變形線芯由 core 1.52.0 處理）。
import * as THREE from 'three';

export function refineElectricalDetails(scene) {
  scene.traverse(m => {
    if (!m.isMesh) return;
    const hardware = m.userData.routingHardware;
    // 線材、線夾與小接頭不投影；大機身、線槽、拖鏈與承托結構仍保留陰影。
    if (['jacket', 'clamp', 'gland', 'strain-relief'].includes(hardware) ||
        (hardware === 'support' && m.userData.support?.radius <= 3) ||
        ['duct finger', 'duct comb', 'vent slot', 'terminal plug'].includes(m.name)) m.castShadow = false;
  });
}

// 檢視器的「外殼／剖視／透視」按鈕不一定發事件，直接讀外殼的實際顯示狀態。
export function panelVisibility(panel, shell) {
  const covers = [];
  shell.traverse(o => { if (o.userData.electricalCover) covers.push(o); });
  const coverMeshes = [];
  for (const cover of covers) cover.traverse(m => { if (m.isMesh) coverMeshes.push(m); });
  return () => {
    panel.visible = covers.some(o => !o.visible) || coverMeshes.some(m =>
      (Array.isArray(m.material) ? m.material : [m.material]).some(mat => mat.transparent && mat.opacity < 1));
  };
}

export function automaticCamera(activity) {
  if (activity.some(s => /B1 影像複判/.test(s.action))) return 'CAM1';
  if (activity.some(s => /拉鉤|中軌|層位/.test(s.action))) return 'CAM2';
  if (activity.some(s => s.station === 1)) return 'CAM1';
  // NG 是第 5 個站別，但仍是同一支手臂／夾具的動作。
  return activity.some(s => s.station === 2 || s.station === 4) ? 'CAM2' : 'CAM1';
}
