// 第二段的顯示細節：保留 core 路由與檢查資料，只減少固定線的管狀取樣與小件陰影。
import * as THREE from 'three';

// 每段直線只需兩個截面；圓角分段，避免以整條線等距取樣時跳過短圓角。
class CableCurve extends THREE.Curve {
  constructor(path) {
    super();
    this.parts = path.curves.map(curve => ({ curve, steps: curve.isLineCurve3 ? 1 : 8 }));
    this.steps = this.parts.reduce((sum, p) => sum + p.steps, 0);
  }
  locate(t) {
    let at = THREE.MathUtils.clamp(t, 0, 1) * this.steps;
    for (const p of this.parts) {
      if (at <= p.steps) return { curve: p.curve, t: at / p.steps };
      at -= p.steps;
    }
    return { curve: this.parts.at(-1).curve, t: 1 };
  }
  getPoint(t, target = new THREE.Vector3()) { const p = this.locate(t); return p.curve.getPoint(p.t, target); }
  getPointAt(t, target) { return this.getPoint(t, target); }
  getTangent(t, target = new THREE.Vector3()) { const p = this.locate(t); return p.curve.getTangent(p.t, target); }
  getTangentAt(t, target) { return this.getTangent(t, target); }
}

export function refineElectricalDetails(scene) {
  scene.traverse(m => {
    if (!m.isMesh) return;
    const hardware = m.userData.routingHardware, old = m.geometry;
    if (hardware === 'jacket' && old.type === 'TubeGeometry' && m.parent.userData.cable?.type === 'clamped') {
      const path = new CableCurve(old.parameters.path);
      m.geometry = new THREE.TubeGeometry(path, path.steps, old.parameters.radius, old.parameters.radialSegments, false);
      old.dispose();
    }
    // 線材、線夾與小接頭不投影；大機身、線槽、拖鏈與承托結構仍保留陰影。
    if (['jacket', 'clamp', 'gland', 'strain-relief'].includes(hardware) ||
        (hardware === 'support' && m.userData.support?.radius <= 3) ||
        ['duct finger', 'duct comb', 'vent slot', 'terminal plug'].includes(m.name)) m.castShadow = false;
  });
}

// batchScene 會複製初始頂點，動態變形的線芯要維持原網格繪製（只在 main.js 使用）。
export function preserveDeformingMeshes(scene) {
  scene.traverse(m => {
    if (m.isMesh && m.userData.deforming && m.onBeforeRender === THREE.Object3D.prototype.onBeforeRender)
      m.onBeforeRender = function () {};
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
