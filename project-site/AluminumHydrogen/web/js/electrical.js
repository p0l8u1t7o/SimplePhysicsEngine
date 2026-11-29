// 控制箱（報價單：W1200 × H700 × D240，掛在機架東側面，門朝東）：PLC、I/O、類比模組、RS-485 閘道（燃料電池 MODBUS RTU）、
// 安全繼電器（槽蓋硬體連鎖、急停）、加熱器 SSR、泵接觸器、24 V 電源與黑啟動 24 V／10 Ah 鋰鐵電池（簡報子系統 C）。
// 門上：HMI、急停、復歸、模式切換；箱頂主三色燈。元件型號都是配置估算（示意），待電控設計確認。
import * as THREE from 'three';
import { component } from '@core/electrical/electrical-components.js';
import { cabinetShell, controlPanel, entryGland, panelFeed } from '@core/electrical/electrical-cabinet.js';
import { cable, cableTray, CABLE } from '@core/electrical/cable-routing.js';
import { signalTower, hmi as hmiModel, estop } from '@core/models/indicators.js';
import { cabinetFan } from '@core/models/equipment.js';
import { CTRL, SKID } from './layout.js';
import { M, block, cylinder, label } from './parts.js';

export const SCHEDULE = [
  { y: 30, items: [
    component({ id: 'QS1', kind: 'isolator', title: '總電源隔離開關', size: [36, 75, 65], role: 'power', category: 'ac', description: '220 V 單相進線；檢修時隔離（額定待確認）。' }),
    component({ id: 'QF1', kind: 'breaker', title: '控制支路', size: [36, 75, 65], role: 'power', category: 'ac', source: 'QS1' }),
    component({ id: 'QF2', kind: 'breaker', title: '加熱包支路 A／B', size: [54, 75, 65], role: 'power', category: 'ac', source: 'QS1' }),
    component({ id: 'QF3', kind: 'breaker', title: '泵浦支路（出水泵、真空泵、蠕動泵）', size: [54, 75, 65], role: 'power', category: 'ac', source: 'QS1' }),
    component({ id: 'PS1', kind: 'psu', title: '24 VDC 電源', size: [50, 95, 100], role: 'power', category: 'ac', source: 'QF1', description: 'PLC、I/O、電磁閥、感測器。' }),
    component({ id: 'UB1', kind: 'psu', title: 'DC UPS 模組', size: [50, 95, 100], role: 'power', source: 'PS1', description: '市電中斷時無縫切到黑啟動電池。' }),
    component({ id: 'BT1', kind: 'psu', title: '黑啟動電池 24 V／10 Ah LFP', size: [150, 95, 100], role: 'power', source: 'UB1', description: '簡報：市電完全中斷時，控制系統仍能獨立啟動產氫程序。' }),
    component({ id: 'SR1', kind: 'safety', title: '安全繼電器', size: [45, 90, 95], role: 'safety', source: 'UB1', description: '槽蓋鎖環開關、急停；PLC 故障時也能切斷加熱、注水與鎖環氣缸（有壓不可開）。' }),
  ] },
  { y: -90, items: [
    component({ id: 'PLC1', kind: 'plc', title: '設備 PLC', size: [80, 90, 85], role: 'control', source: 'UB1', description: '啟停程序、雙槽交替、溫度 PID、壓力監控、安全連鎖。' }),
    component({ id: 'DI1', kind: 'io', title: '數位 I/O（液位開關、鎖環開關、按鈕）', size: [50, 80, 65], role: 'io', category: 'signal', source: 'PLC1' }),
    component({ id: 'DO1', kind: 'io', title: '數位輸出（電磁閥 ×10、泵、加熱）', size: [50, 80, 65], role: 'io', category: 'signal', source: 'PLC1' }),
    component({ id: 'AI1', kind: 'io', title: '類比輸入（壓力 ×7、熱電偶 ×2）', size: [50, 80, 65], role: 'io', category: 'signal', source: 'PLC1' }),
    component({ id: 'AO1', kind: 'io', title: '類比輸出（比例閥 ×2、MFC 4～20 mA）', size: [50, 80, 65], role: 'io', category: 'signal', source: 'PLC1' }),
    component({ id: 'GW1', kind: 'gateway', title: 'RS-485 MODBUS RTU 閘道', size: [45, 70, 60], role: 'network', category: 'network', source: 'PLC1', description: '讀寫燃料電池狀態、功率設定與故障碼；遙控起停乾接點。' }),
    component({ id: 'SW1', kind: 'switch', title: '乙太網路交換器', size: [40, 80, 70], role: 'network', source: 'PS1', description: 'PLC、HMI、電子負載（LAN）。' }),
  ] },
  { y: -200, items: [
    component({ id: 'SSR1', kind: 'contactor', title: '加熱包 A SSR', size: [45, 80, 90], role: 'io', category: 'ac', source: 'QF2' }),
    component({ id: 'SSR2', kind: 'contactor', title: '加熱包 B SSR', size: [45, 80, 90], role: 'io', category: 'ac', source: 'QF2' }),
    component({ id: 'KM1', kind: 'contactor', title: '出水泵接觸器', size: [45, 80, 90], role: 'io', category: 'ac', source: 'QF3' }),
    component({ id: 'KM2', kind: 'contactor', title: '真空泵接觸器', size: [45, 80, 90], role: 'io', category: 'ac', source: 'QF3' }),
    component({ id: 'MD1', kind: 'drive', title: '蠕動泵驅動器', size: [45, 100, 100], role: 'motion', category: 'ac', source: 'QF3' }),
    component({ id: 'KA1', kind: 'contactor', title: '電磁閥繼電器組', size: [90, 80, 70], role: 'io', category: 'signal', source: 'DO1' }),
  ] },
];

export function createElectrical(scene, skid) {
  const top = new THREE.Group(); top.name = 'control box'; scene.add(top);
  const g = new THREE.Group(); g.name = 'control box frame'; g.position.set(CTRL.x + 16 + CTRL.d / 2, CTRL.y, CTRL.z); g.rotation.y = Math.PI / 2; top.add(g);
  const { w, h, d } = CTRL;
  const entries = [-420, -300, 300, 420].map((x, i) => ({ x, z: -40, hole: 16, wire: i < 2 ? 6 : 4 }));
  const shell = cabinetShell(g, '控制箱', { center: [0, 0, 0], size: [w, h, d], entries, thickness: 16 });
  const backZ = -d / 2 + 3;
  const panel = controlPanel(g, 'CTRL / 背板', { center: [0, -20, backZ + 42], width: w - 120, height: h - 140, backZ, schedule: SCHEDULE });
  const holes = entries.map((e, i) => { const at = [e.x, h / 2, e.z]; entryGland(g, '控制箱頂板接頭 ' + (i + 1), { at, hole: e.hole, wire: e.wire, thickness: 16 }); return { ...e, at }; });
  const feedY = h / 2 - 30;
  holes.forEach((hl, i) => {
    const p = panel.ports[[0, 3, 7, 10][i]];
    panelFeed(g, '控制箱頂板到端子 ' + (i + 1), [[hl.at[0], h / 2 + 40, hl.at[2]], [hl.at[0], feedY, hl.at[2]], [hl.at[0], feedY, p[2]], [p[0], feedY, p[2]], p], { radius: hl.wire, color: i < 2 ? CABLE.power : CABLE.signal });
  });
  // 掛架（兩支角鐵鎖在機架東側立柱高度）
  for (const x of [-w / 2 + 80, w / 2 - 80]) block(g, [60, h + 80, 12], [x, 0, -d / 2 - 6 + .5], M.paint).name = 'control box mounting bracket';
  // 門上的操作件：HMI、急停、復歸、模式選擇（掛在可拆門上，剖視時一起拿掉）
  const doorR = g.getObjectByName('控制箱 / removable door 1'), doorL = g.getObjectByName('控制箱 / removable door 0');
  const hm = hmiModel.create({ w: 300, h: 220, d: 40, display: { canvas: [800, 586] }, name: 'HMI' });
  hm.root.position.set(w / 4, 40, d / 2 + 20 + .5); (doorR || g).add(hm.root);
  const es = estop.create({ name: 'E-stop' }); es.root.position.set(-w / 4 + 90, 110, d / 2 + .5); (doorL || g).add(es.root);
  const rs = estop.create({ collarMaterial: M.green, capMaterial: new THREE.MeshStandardMaterial({ color: 0x35c46a, emissive: 0x35c46a, emissiveIntensity: 0 }), name: 'reset-button' });
  rs.root.position.set(-w / 4 - 20, 110, d / 2 + .5); (doorL || g).add(rs.root);
  block(doorL || g, [36, 50, 26], [-w / 4 - 130, 110, d / 2 + 13.5], M.black).name = 'mode selector';
  label(doorL || g, ['急停', '復歸', '模式'].reverse(), 300, 34, [-w / 4 - 20, 60, d / 2 + 1.2], 0, { font: 30 });
  label(doorL || g, ['控制箱 CP-1', '24 V／10 Ah 黑啟動'], 260, 66, [-w / 4 - 20, -150, d / 2 + 1.2], 0, { font: 34 });
  // 櫃側散熱風扇（北、南側面）
  for (const s of [-1, 1]) { const f = cabinetFan.create({ size: 92, depth: 20, facing: s, name: 'control box fan' }); f.root.position.set(s * (w / 2 + 10.5), -120, 0); g.add(f.root); }
  // 主三色燈（箱頂）
  const tower = signalTower.create({ poleH: 160, name: 'main signal tower' });
  tower.root.position.set(0, h / 2 + .5, 40); g.add(tower.root);
  // ---- 外露線路：控制箱頂 → 機架東側板上緣的穿板接頭 → 機架內接線盒（感測器、閥件）；另一條沿屋頂線槽到發電機櫃（RS-485、遙控起停）
  const wroot = new THREE.Group(); wroot.name = 'control box wiring'; top.add(wroot);
  const cx = CTRL.x + 16 + CTRL.d / 2, roofY = CTRL.y + h / 2;
  const jb = block(skid.group, [60, 220, 160], [SKID.x1 - 34, 1720, 0], M.panelDark); jb.name = 'JB-1 junction box (inside skid)';
  for (const [i, zz] of [[0, 420], [1, 300]]) {
    cable(wroot, `控制箱 → JB-1 訊號 ${i + 1}`, [[cx - 40, roofY + 40, zz], [cx - 40, 1980 + i * 24, zz], [SKID.x1 + 6, 1980 + i * 24, zz], [SKID.x1 + 6, 1760 + i * 30, zz], [SKID.x1 + 6, 1760 + i * 30, 40 - i * 40], [SKID.x1 - 6, 1760 + i * 30, 40 - i * 40]], { radius: 6, color: CABLE.power, clips: 3 });
  }
  cableTray(wroot, '屋頂線槽（至發電機櫃）', [SKID.x1 - 60, SKID.top + 12, -300], [SKID.x0 + 40, SKID.top + 12, -300], { width: 80, height: 18 });
  cable(wroot, '控制箱 → 燃料電池 RS-485／遙控起停', [[cx - 40, roofY + 40, -300], [cx - 40, SKID.top + 22, -300], [SKID.x0 + 40, SKID.top + 22, -300], [SKID.x0 - 20, SKID.top + 22, -300], [SKID.x0 - 20, 1940, -300], [SKID.x0 - 20, 1940, -760], [-1112, 1940, -760], [-1112, 1940, -472], [-1112, 1300, -472]], { radius: 5, color: CABLE.signal, clips: 4 });
  return { group: top, frame: g, panel, hmi: hm, tower, reset: rs, estop: es, resetAt: () => rs.root.getWorldPosition(new THREE.Vector3()), hmiAt: () => hm.root.getWorldPosition(new THREE.Vector3()) };
}
