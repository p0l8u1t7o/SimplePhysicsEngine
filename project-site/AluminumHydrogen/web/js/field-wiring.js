// JB-1 現場配線：頂部主槽 → 兩側落線槽 → 設備支線；支線以金屬托條及線夾固定。
// 配線尺寸與氣動旋轉接頭為配置示意，不新增 core 市購模型。
import * as THREE from 'three';
import { cable, cableTray, support, CABLE } from '@core/electrical/cable-routing.js';
import { M, block } from './parts.js';
import { SKID, RX, VAC, PERI, MFC } from './layout.js';

export function createFieldWiring(skid, R, plant) {
  const g = new THREE.Group(); g.name = 'JB-1 field wiring'; skid.group.add(g);
  const circuits = [], trays = [];
  const tray = (name, a, b, width = 64, height = 24) => {
    const t = cableTray(g, name, a, b, { width, height }); trays.push(t); return t;
  };
  tray('JB-1 overhead trunk tray', [-488, 1880, -120], [488, 1880, -120], 112, 32);
  // 主槽兩端鎖在側板；中間以吊桿接頂框，避開排氣總管與翻蓋掃掠區。
  for (const x of [-488, 0, 488]) support(g, 'trunk tray hanger', [x, 1864, -120], [x, 2098, -120], 5);
  for (const s of [-1, 1]) {
    // 落線槽在中段側樑內側，並往前錯開緩衝桶的外殼。
    tray(`${s < 0 ? 'west' : 'east'} trunk elbow tray`, [s * 488, 1880, -120], [s * 488, 1880, -60], 24, 32);
    if (s < 0) tray('west field drop tray', [-482, 1880, -50], [-482, 300, -50], 96, 30);
    else {
      // 純水槽外緣到 x=525；在槽頂上方折到側板內側，再下降，不能穿過槽體。
      tray('east upper field drop tray', [482, 1880, -50], [482, 920, -50], 96, 30);
      tray('east tank bypass tray', [482, 920, -50], [532, 920, -50], 96, 20);
      tray('east lower field drop tray', [532, 920, -50], [532, 300, -50], 96, 30);
    }
    tray(`${s < 0 ? 'west' : 'east'} front service tray`, [s * 494, 1208, -50], [s * 494, 1208, 745], 60, 52);
    for (const y of [500, 1160, 1780]) support(g, 'drop tray panel bracket', [s > 0 && y < 920 ? 532 : s * 482, y, -50], [s * 548, y, -50], 4);
    for (const z of [0, 400, 745]) support(g, 'service tray rail bracket', [s * 494, 1182, z], [s * 520, 1178, z], 4);
  }
  tray('front instrument cross tray', [-535, 1208, 745], [535, 1208, 745], 72, 52);
  support(g, 'front tray mullion bracket', [0, 1182, 745], [0, 1174, 810], 5);
  // JB 出線束沿側板短托槽接入頂部主槽。
  tray('JB-1 outlet tray', [466, 1610, -120], [466, 1880, -120], 160, 36);
  support(g, 'JB outlet tray mount', [472, 1730, -120], [516, 1730, -78], 5);

  const point = (o, p) => { o.updateWorldMatrix(true, false); return o.localToWorld(new THREE.Vector3(...p)).toArray(); };
  const compact = pts => pts.filter((p, i) => !i || p.some((v, k) => Math.abs(v - pts[i - 1][k]) > .001));
  function circuit(name, end, { side = Math.sign(end[0]) || 1, front = false, via = [], power = false } = {}) {
    const i = circuits.length, lane = i % 16, layer = Math.floor(i / 16);
    const y = 1873 + layer * 6, z = -162 + lane * 5.5;
    // 每條支線有獨立槽內路徑與 JB 出口；電源橘色，I/O 與儀表青色。
    const jb = [486, 1620 + Math.floor(i / 2) * 10, -62 + (i % 2) * 14];
    const jx = 472 - layer * 6, dx = side * (488 - layer * 6), sideX = side * (473 + (i % 8) * 6);
    const lowEast = side > 0 && !front && end[1] < 920;
    const start = front ? [end[0], 1190 + Math.floor(i / 8) * 7, 723 + (i % 8) * 6]
      : [lowEast ? 532 : side * 482, Math.min(end[1], 1800), -50];
    const trunk = compact([jb, [jx, jb[1], jb[2]], [jx, jb[1], z], [jx, y, z], [dx, y, z],
      [dx, y, z + 70],
      ...(lowEast ? [[dx, 920, z + 70], [532, 920, z + 70], [532, start[1], z + 70]] : [[dx, start[1], z + 70]]),
      ...(front ? [[sideX, start[1], z + 70], [sideX, start[1], start[2]]] : []), start]);
    const color = power ? CABLE.power : CABLE.signal, radius = power ? 3.2 : 2;
    cable(g, `${name} / trunk`, trunk, { radius, color, clips: 0 });
    // 支線托條的首端落在槽底，末端短腳鎖至設備；不以懸空直線跨設備。
    const branch = compact([start, ...via, end]);
    cable(g, name, branch, { radius, color, clips: 3,
      backing: { offset: [0, -12, 0], radius: 3, feet: [[0, [start[0], start[1] - 8, start[2]]], [branch.length - 1, end]] } });
    circuits.push({ name, power, end, trunk, branch });
  }
  for (const k of ['A', 'B']) {
    const r = R[k], s = RX[k].side;
    for (const [id, kind] of [[1, 'out'], [4, 'win'], [5, 'drain'], [6, 'vac'], [7, 'vent']]) {
      const end = point(plant.valves[k][kind].root, [0, 66, 41]);
      const approach = point(plant.valves[k][kind].root, [0, 66, 61]);
      const front = id === 4;
      const via = front ? [[approach[0], end[1], 760], approach]
        : [[s * 488, end[1], 100], [approach[0], end[1], 100], approach];
      circuit(`XV-${k}${id} coil cable`, end, { side: s, front, via });
    }
    for (const level of ['L', 'H']) {
      const sensor = r.group.getObjectByName(`${k} optical level switch ${level}`), end = point(sensor, [15, 0, 0]);
      circuit(`LS-${k}${level} optical level cable`, end, { side: s, front: true, via: [[end[0], end[1], 760]] });
    }
    const teEnd = point(r.te, [0, 86, 37]);
    circuit(`TE-${k} thermocouple cable`, teEnd, { side: s, front: true,
      via: [[teEnd[0], teEnd[1] - 20, 760], [teEnd[0], teEnd[1] - 20, teEnd[2]]] });
    const heaterEnd = point(r.heaterBox, [0, -35, 0]);
    circuit(`HT-${k} heater power cable`, heaterEnd, { side: s, front: true, power: true,
      via: [[heaterEnd[0], heaterEnd[1] - 24, 760], [heaterEnd[0], heaterEnd[1] - 24, heaterEnd[2]]] });
    const lockEnd = point(r.lockSw.root, [0, -11, 0]);
    circuit(`LS-${k} lid lock cable`, lockEnd, { side: s,
      via: [[s * 532, 1300, -120], [s * 532, 1300, 400], [lockEnd[0], lockEnd[1] - 20, 400]] });
    const pvEnd = point(plant.prop[k].root, [0, 70, -s * 32]);
    circuit(`PV-${k} actuator cable`, pvEnd, { side: s,
      via: [[s * 532, pvEnd[1], pvEnd[2]], point(plant.prop[k].root, [0, 70, -s * 54])] });
  }
  const sd = point(plant.separatorDrain.root, [0, 66, 41]);
  const sdApproach = point(plant.separatorDrain.root, [0, 66, 61]);
  circuit('separator auto-drain coil cable', sd, { side: 1,
    via: [[80, sd[1], -50], [80, sd[1], -220], [sdApproach[0], sd[1], -220], sdApproach] });
  for (const [id, gauge] of Object.entries(plant.gauges)) {
    const end = point(gauge.root, id === 'A' || id === 'B' ? [-RX[id].side * 42, 0, 0] : [0, 0, -20]);
    if (id === 'A' || id === 'B') {
      circuit(`PG-${id} pressure cable`, end, { side: RX[id].side, front: true, via: [[end[0], end[1], 760]] });
    } else if (id === 'FC') {
      // 隨氫氣供給管走西側管架，再沿機櫃背面下降至 FC 入口壓力計。
      circuit('PG-FC pressure cable', end, { side: -1,
        via: [[-520, 1840, -120], [-520, 1840, -790], [-900, 1840, -790],
          [plant.fcIn[0], 1840, -790], [plant.fcIn[0], 1840, end[2] - 20],
          [plant.fcIn[0], end[1], end[2] - 20], [end[0], end[1], end[2] - 20]] });
    } else if (id === 'SEP') {
      const face = point(gauge.root, [0, 0, 20]);
      circuit('PG-SEP pressure cable', face, { side: -1, via: [[-488, face[1], -420], [face[0], face[1], -420]] });
    } else {
      circuit(`PG-${id} pressure cable`, end, { side: id === 'VAC' ? 1 : -1,
        via: [[id === 'VAC' ? 532 : -488, end[1], end[2]]] });
    }
  }
  circuit('MFC control cable', point(plant.mfcG, [0, 65, -30]), { side: -1, via: [[-520, 1810, -670], [MFC.x, 1810, -670]] });
  circuit('vacuum pump power cable', point(plant.vac.root, [VAC.size[0] / 2, 100, 0]),
    { side: 1, power: true, via: [[520, 353, -790], [VAC.x + VAC.size[0] / 2 + 22, 353, -790], [VAC.x + VAC.size[0] / 2 + 22, 353, VAC.z]] });
  block(plant.pump.root, [30, 50, 64], [106, 300, 60], M.panelDark).name = 'drain pump motor terminal box';
  const pumpEnd = point(plant.pump.root, [121, 300, 60]);
  circuit('drain pump power cable', pumpEnd,
    { side: 1, power: true, via: [[532, pumpEnd[1], -790], [pumpEnd[0] - 24, pumpEnd[1], -790], [pumpEnd[0] - 24, pumpEnd[1], pumpEnd[2]]] });
  circuit('peristaltic pump power cable', point(plant.peri, [80, 160, 0]),
    { side: 1, power: true, front: true, via: [[544, SKID.deck + 160, 760], [544, SKID.deck + 160, PERI.z]] });

  const valveBlock = block(g, [54, 80, 70], [513, 1550, -270], M.ssDark); valveBlock.name = 'lock cylinder valve block';
  support(g, 'valve block panel mount', [540, 1550, -270], [548, 1550, -270], 5);
  for (const y of [1526, 1574]) block(g, [22, 24, 36], [475, y, -270], M.black).name = 'lock valve block coil';
  circuit('lock valve block control cable', [464, 1574, -270], { side: 1, via: [[444, 1574, -120], [444, 1574, -270]] });
  const air = [];
  for (const k of ['A', 'B']) for (const port of [-1, 1]) {
    const s = RX[k].side, tr = point(R[k].ram.root, [port * 7, -30, 0]);
    // 雙通道耳軸旋轉接頭：固定管到耳軸底部，缸體內通道供應兩腔，避免把固定管接在擺動缸身。
    if (port === -1) block(R[k].ram.root, [26, 12, 26], [0, -24, 0], M.ssDark).name = `${k} cylinder dual rotary air union`;
    const z = -140 + (port + 1) * 8, y = 1320 + (port + 1) * 6;
    const outletX = 496 + air.length * 12;
    const pts = compact([[outletX, 1540, -305], [outletX, 1540, -325], [488, 1540, -325],
      [488, 1882, -325], [488, 1882, z], [s * 488, 1882, z], [s * 488, 1882, z + 60], [s * 488, y, z + 60],
      [s * 532, y, z], [s * 532, y, 760], [tr[0], y, 760], [tr[0], tr[1] - 24, tr[2]], tr]);
    const name = `CY-${k} ${port < 0 ? 'lock' : 'unlock'} air tube`;
    const tube = cable(g, name, pts, { radius: 2.5, color: CABLE.air, clips: 6,
      backing: { offset: [0, -12, 0], radius: 3, feet: [[0, pts[0]], [pts.length - 1, tr]] } });
    air.push(tube);
  }
  return { group: g, circuits, air, trays };
}
