// 視覺用光源：條形光（bar-light）、穹頂光（dome-light）、低角度環形光（ring-light）、同軸光（coax-light）。相機模型自帶的環形光在 camera.js 與 vision.js。
// 這些原本各站自己畫；幾何、分段數、位置與材質都能用參數重現各站原樣（換用對照見 core/MIGRATION.md 1.9.0）。
import * as THREE from 'three';
import { block, bevelBox } from '../geom/shapes.js';
import { MAT, std } from '../geom/materials.js';
import { defaults } from './util.js';

// root.userData.coreModel＝模型 id：走線（cable 的線夾固定面）與全場檢查（安裝關係）靠它認得共用模型的根群組
const group = (name, id) => { const g = new THREE.Group(); g.name = name; g.userData.coreModel = id; return g; };
const level = v => v === true ? 1 : Math.min(1, Math.max(0, +v || 0));

// ---------------------------------------------------------------- 條形光
// 原點：外殼中心（不畫外殼時是發光面中心）；長邊沿 axis（預設 Z）。要斜打時旋轉 root。
// 發光面（lens）的截面是 lensW（水平、垂直長邊）× lensT（Y 向），位置用 lensOffset 指定（截面內的 [水平, Y]）。
export const barLight = {
  meta: {
    id: 'bar-light', name: '條形光', category: '視覺',
    source: 'RecycleSorter、RobotArmPressSSD',
    params: {
      length: { value: 300, min: 60, max: 1500, step: 10, unit: 'mm', label: '長度' },
      w: { value: 60, min: 10, max: 150, step: 1, unit: 'mm', label: '外殼寬' },
      h: { value: 50, min: 8, max: 120, step: 1, unit: 'mm', label: '外殼高' },
      lensW: { value: 52, min: 6, max: 140, step: 1, unit: 'mm', label: '發光面寬' },
      lensT: { value: 8, min: 2, max: 40, step: 1, unit: 'mm', label: '發光面厚' },
    },
    states: { light: { value: 1, min: 0, max: 1, label: '亮度' } },
    options: {
      axis: "長邊方向 'z'（預設）或 'x'",
      housing: 'false 不畫外殼（只有發光條）', housingMaterial: '外殼材質（預設 MAT.alu）',
      lensLength: '發光面長度（預設：有外殼 length−20，沒有外殼 length）',
      lensOffset: '發光面中心在截面內的 [水平, Y]（預設：有外殼 [0, −h/2] 半嵌在底面，沒有外殼 [0, 0]）',
      bevel: '發光條倒角半徑（預設 0 方塊；>0 用 bevelBox）',
      lensMaterial: '發光面材質（外部材質原樣使用，可多支共用；預設白色 emissive、粗糙度 roughness=.3）',
      on: '全亮的 emissiveIntensity（預設 1.1）', off: '熄燈的 emissiveIntensity（預設 0.05）',
      name: 'root 的名稱（預設 bar-light）',
    },
    usage: "import { barLight } from '@core/models/lights.js';\nconst bar = barLight.create({ length: 520 }); bar.root.position.set(x, y, z); bar.root.rotation.z = -Math.PI / 4; scene.add(bar.root);\nbar.set({ light: 1 });   // 0～1 或布林；bar.lens、bar.housing 是網格（也可以直接換 bar.lens.material）",
  },
  create(p = {}) {
    const P = { ...defaults(barLight.meta), axis: 'z', on: 1.1, off: .05, roughness: .3, bevel: 0, ...p };
    const root = group(P.name ?? 'bar-light', 'bar-light');
    const Z = P.axis !== 'x';
    const dims = (across, y, along) => Z ? [across, y, along] : [along, y, across];
    const shell = P.housing === false ? null : block(root, dims(P.w, P.h, P.length), [0, 0, 0], P.housingMaterial ?? MAT.alu);
    if (shell) shell.name = 'bar-light housing';
    const [ou, oy] = P.lensOffset ?? (shell ? [0, -P.h / 2] : [0, 0]);
    const material = P.lensMaterial ?? std(0xffffff, P.roughness, 0, { emissive: 0xffffff, emissiveIntensity: P.off });
    const size = dims(P.lensW, P.lensT, P.lensLength ?? (shell ? P.length - 20 : P.length));
    const lens = P.bevel > 0 ? bevelBox(...size, material, P.bevel) : block(null, size, [0, 0, 0], material);
    lens.name = 'bar-light lens'; lens.position.set(Z ? ou : 0, oy, Z ? 0 : ou); root.add(lens);
    function set(v) {
      if (v !== null && typeof v === 'object') v = v.light;
      const k = level(v);
      lens.material.emissiveIntensity = k >= 1 ? P.on : k <= 0 ? P.off : P.off + (P.on - P.off) * k;
    }
    return { root, params: P, housing: shell, lens, set };
  },
};

// ---------------------------------------------------------------- 穹頂光
// 原點：開口（底緣）中心；穹頂在 +Y，光朝 −Y 照。頂部留開口給相機鏡頭。
// spot：穹頂內的聚光燈（閃光），set({ light }) 設定強度＝light × power。
const DOME_WHITE = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: .9, side: THREE.DoubleSide });
export const domeLight = {
  meta: {
    id: 'dome-light', name: '穹頂光', category: '視覺',
    source: 'MilitaryGradePC',
    params: {
      radius: { value: 200, min: 50, max: 500, step: 10, unit: 'mm', label: '穹頂半徑' },
      opening: { value: .16, min: 0, max: .8, step: .01, unit: 'rad', label: '頂部開口（極角）' },
      ringTube: { value: 8, min: 2, max: 30, step: 1, unit: 'mm', label: '底緣環粗細（半徑）' },
      ringGap: { value: 2, min: 0, max: 30, step: 1, unit: 'mm', label: '底緣環比穹頂大多少' },
    },
    states: { light: { value: 0, min: 0, max: 1, label: '閃光亮度' } },
    options: {
      segments: '穹頂 [經, 緯] 分段（預設 [32, 16]）', ringSegments: '底緣環 [管圓周, 環圓周]（預設 [8, 48]）',
      material: '擴散罩材質（預設白色霧面雙面）', ringMaterial: '底緣環材質（預設 MAT.black）',
      spot: 'false 不裝；{ color=0xffffff, distance=1200, angle=.5, penumbra=.6, decay=1, y=250, targetY=−180, power=2000 }',
      name: 'root 的名稱（預設 dome-light）',
    },
    usage: "import { domeLight } from '@core/models/lights.js';\nconst dome = domeLight.create(); dome.root.position.set(x, 產品頂面 + 80, z); scene.add(dome.root);\ndome.set({ light: 1 });   // dome.dome、dome.ring 是網格，dome.light 是聚光燈（也可以直接設 intensity）",
  },
  create(p = {}) {
    const P = { ...defaults(domeLight.meta), segments: [32, 16], ringSegments: [8, 48], ...p };
    const root = group(P.name ?? 'dome-light', 'dome-light');
    const dome = new THREE.Mesh(new THREE.SphereGeometry(P.radius, P.segments[0], P.segments[1], 0, Math.PI * 2, P.opening, Math.PI / 2 - P.opening), P.material ?? DOME_WHITE);
    dome.name = 'dome light'; dome.castShadow = true; root.add(dome);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(P.radius + P.ringGap, P.ringTube, ...P.ringSegments), P.ringMaterial ?? MAT.black);
    ring.name = 'dome rim'; ring.rotation.x = Math.PI / 2; root.add(ring);
    let light = null, power = 0;
    const so = P.spot === undefined || P.spot === true ? {} : P.spot;
    if (so) {
      power = so.power ?? 2000;
      light = new THREE.SpotLight(so.color ?? 0xffffff, 0, so.distance ?? 1200, so.angle ?? .5, so.penumbra ?? .6, so.decay ?? 1);
      light.position.set(0, so.y ?? 250, 0); light.target.position.set(0, so.targetY ?? -180, 0); root.add(light, light.target);
    }
    function set(v) {
      if (v !== null && typeof v === 'object') v = v.light;
      if (light) light.intensity = level(v) * power;
    }
    return { root, params: P, dome, ring, light, set };
  },
};

// ---------------------------------------------------------------- 低角度環形光（暗場）
// 原點：外殼底面中心；環在 XZ 平面，光從內緣下側照向 −Y（core 1.24.0，來源 WaferInspection 的 darkfield ring light）。
// 外殼是中空圓柱（外徑 diameter、內徑 bore、高 height），發光環是內緣下側的圓環管（半徑 bore/2 − emitterInset、高 emitterY）。
// 固定方式（鏡頭夾環、吊桿）各站不同，留在站內畫。
const ringShell = (ri, ro, h, material, seg) => {
  const s = new THREE.Shape(); s.absarc(0, 0, ro, 0, Math.PI * 2, false);
  const hole = new THREE.Path(); hole.absarc(0, 0, ri, 0, Math.PI * 2, true); s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: seg }); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, material); m.castShadow = m.receiveShadow = true; return m;
};
const glow = (color, off, roughness) => std(color, roughness, 0, { emissive: color, emissiveIntensity: off });
const dimmer = (material, P) => v => {
  if (v !== null && typeof v === 'object') v = v.light;
  const k = level(v);
  material.emissiveIntensity = k >= 1 ? P.on : k <= 0 ? P.off : P.off + (P.on - P.off) * k;
};
export const ringLight = {
  meta: {
    id: 'ring-light', name: '低角度環形光', category: '視覺',
    source: 'WaferInspection',
    params: {
      diameter: { value: 196, min: 40, max: 600, step: 2, unit: 'mm', label: '外徑' },
      bore: { value: 152, min: 20, max: 560, step: 2, unit: 'mm', label: '內徑' },
      height: { value: 10, min: 4, max: 60, step: 1, unit: 'mm', label: '外殼高' },
    },
    states: { light: { value: 0, min: 0, max: 1, label: '亮度' } },
    options: {
      color: '發光色（預設 0xd6ecff 冷白）', tube: '發光環管半徑（預設 2）', emitterInset: '發光環比內緣小多少（預設 0.8）', emitterY: '發光環高度（預設 3，外殼底面起算）',
      segments: '圓周分段（預設 64）', housingMaterial: '外殼材質（預設 MAT.black）',
      on: '全亮的 emissiveIntensity（預設 2.4）', off: '熄燈的 emissiveIntensity（預設 0.05）', roughness: '發光環粗糙度（預設 0.4）',
      name: 'root 的名稱（預設 ring-light）', housingName: '外殼網格名稱（預設 ring light housing）', emitterName: '發光環網格名稱（預設 ring light emitter）',
    },
    usage: "import { ringLight } from '@core/models/lights.js';\nconst ring = ringLight.create({ diameter: 196, bore: 152 }); ring.root.position.set(x, 工件面 + 工作距離, z); scene.add(ring.root);\nring.set({ light: 1 });   // 0～1 或布林；ring.emitter.material.emissiveIntensity 也可以直接設",
  },
  create(p = {}) {
    const P = { ...defaults(ringLight.meta), color: 0xd6ecff, tube: 2, emitterInset: .8, emitterY: 3, segments: 64, on: 2.4, off: .05, roughness: .4, ...p };
    const root = group(P.name ?? 'ring-light', 'ring-light');
    const housing = ringShell(P.bore / 2, P.diameter / 2, P.height, P.housingMaterial ?? MAT.black, P.segments);
    housing.name = P.housingName ?? 'ring light housing'; root.add(housing);
    const emitter = new THREE.Mesh(new THREE.TorusGeometry(P.bore / 2 - P.emitterInset, P.tube, 8, P.segments), glow(P.color, P.off, P.roughness));
    emitter.name = P.emitterName ?? 'ring light emitter'; emitter.rotation.x = Math.PI / 2; emitter.position.y = P.emitterY; root.add(emitter);
    const set = dimmer(emitter.material, P);
    return { root, params: P, housing, emitter, set };
  },
};

// ---------------------------------------------------------------- 同軸光（明場）
// 原點：光源盒貼鏡頭的那一面的中心；盒子往 side（+1 為 +X、−1 為 −X）伸出 size[0]，發光面貼在外側面（core 1.24.0，來源 WaferInspection 的 coaxial light）。
// 實機的光從側面經半反射鏡打進鏡頭光軸；這裡只畫光源盒與外側的發光面（亮度示意）。
export const coaxLight = {
  meta: {
    id: 'coax-light', name: '同軸光', category: '視覺',
    source: 'WaferInspection',
    params: {
      w: { value: 64, min: 20, max: 200, step: 1, unit: 'mm', label: '盒寬（伸出方向）' },
      h: { value: 58, min: 20, max: 200, step: 1, unit: 'mm', label: '盒高' },
      d: { value: 52, min: 20, max: 200, step: 1, unit: 'mm', label: '盒深' },
      face: { value: 40, min: 10, max: 180, step: 1, unit: 'mm', label: '發光面邊長' },
    },
    states: { light: { value: 0, min: 0, max: 1, label: '亮度' } },
    options: {
      side: '伸出方向 1（+X，預設）或 −1（−X）', faceT: '發光面厚（預設 4）', color: '發光色（預設 0xfff2c8 暖白）',
      housingMaterial: '外殼材質（預設 MAT.black）', on: '全亮的 emissiveIntensity（預設 2.2）', off: '熄燈的 emissiveIntensity（預設 0.05）', roughness: '發光面粗糙度（預設 0.4）',
      name: 'root 的名稱（預設 coax-light）', housingName: '外殼網格名稱（預設 coax housing）', emitterName: '發光面網格名稱（預設 coax emitter）',
    },
    usage: "import { coaxLight } from '@core/models/lights.js';\nconst coax = coaxLight.create(); coax.root.position.set(鏡頭半徑, 鏡頭上的高度, 0); lensGroup.add(coax.root);\ncoax.set({ light: 1 });   // coax.emitter.material.emissiveIntensity 也可以直接設",
  },
  create(p = {}) {
    const P = { ...defaults(coaxLight.meta), side: 1, faceT: 4, color: 0xfff2c8, on: 2.2, off: .05, roughness: .4, ...p };
    const root = group(P.name ?? 'coax-light', 'coax-light'), s = P.side < 0 ? -1 : 1;
    const housing = block(root, [P.w, P.h, P.d], [s * P.w / 2, 0, 0], P.housingMaterial ?? MAT.black); housing.name = P.housingName ?? 'coax housing';
    const emitter = block(root, [P.faceT, P.face, P.face], [s * (P.w + P.faceT / 2), 0, 0], glow(P.color, P.off, P.roughness)); emitter.name = P.emitterName ?? 'coax emitter';
    const set = dimmer(emitter.material, P);
    return { root, params: P, housing, emitter, set };
  },
};
