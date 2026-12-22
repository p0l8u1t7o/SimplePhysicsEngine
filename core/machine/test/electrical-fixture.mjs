// 電控與成本表測試用的小型設計資料（core 與 studio 的測試共用）：一支手臂、一台相機、一支光源，既有 PLC
export const electricalMachine = () => ({
  format: 1, rev: 1, id: 'demo', title: '示範',
  items: [
    { id: 'R1', type: 'model', ref: 'denso-vs068', name: '手臂', part: 'P-00001', pos: [0, 0, 0], existing: true },
    { id: 'RIG', type: 'model', ref: 'vision-camera', name: '相機組', part: 'P-00002', pos: [500, 0, 0], parts: [{ part: 'P-00003', name: '鏡頭' }, { part: 'P-00004', name: '環形光', qty: 1 }] },
    { id: 'AX', type: 'model', ref: 'linear-axis', name: '滑台', part: 'P-00005', pos: [0, 0, 500], state: { x: 0 }, drives: { x: 'servo' } },
    { id: 'BR', type: 'make', ref: 'local:bracket', name: '支架', bom: '相機支架', pos: [500, 0, 0] },
    { id: 'W', type: 'work', ref: 'local:part', name: '工件', pos: [0, 0, 0] },
  ],
  stations: [], recipes: [],
  steps: [{ id: 'S1', actor: 'AX', kind: 'axis', to: { state: 'x', value: 300 }, speed: 250 }, { id: 'S2', actor: 'AX', kind: 'axis', to: { state: 'x', value: -20 }, speed: 400, after: ['S1'] }],
  devices: [
    { id: 'QS1', name: '總電源', kind: 'isolator', existing: true },
    { id: 'PLC1', name: '主控 PLC', kind: 'plc', existing: true },
    { id: 'RC1', name: '手臂控制器', kind: 'robot-controller', item: 'R1', existing: true },
    { id: 'PS1', name: '24 V 電源', kind: 'psu', part: 'P-00006' },
    { id: 'IPC1', name: '工控機', kind: 'ipc', part: 'P-00007', parts: [{ part: 'P-00008', name: '擴充卡' }] },
    { id: 'LC1', name: '光源控制器', kind: 'light-controller', part: 'P-00009' },
    { id: 'CAM1', name: '相機', kind: 'camera', item: 'RIG', part: 'P-00002' },
    { id: 'LT1', name: '環形光', kind: 'light', item: 'RIG', part: 'P-00004' },
  ],
  links: [
    { id: 'W1', from: 'QS1', to: 'PS1', kind: 'power', signals: 'AC' }, { id: 'W2', from: 'QS1', to: 'IPC1', kind: 'power', signals: 'AC' }, { id: 'W3', from: 'PS1', to: 'LC1', kind: 'power', signals: '24 V' },
    { id: 'W4', from: 'IPC1', to: 'CAM1', kind: 'usb3', signals: '影像與供電', cable: { part: 'P-00010', name: 'USB3 線', length: 5 } },
    { id: 'W5', from: 'CAM1', to: 'LC1', kind: 'trigger', signals: '曝光輸出' }, { id: 'W6', from: 'LC1', to: 'LT1', kind: 'light', signals: 'CH1' },
  ],
  io: [
    { id: 'DO00', dir: 'DO', function: '相機觸發', device: 'RC1', to: 'CAM1' },
    { id: 'DI00', dir: 'DI', function: '滑台原點', device: 'PLC1', item: 'AX' },
  ],
});
/** 和上面一致的成本表：[元件編號或品名, 數量, 單位] */
export const electricalBom = () => [['P-00002', 1], ['P-00003', 1], ['P-00004', 1], ['P-00005', 1], ['P-00006', 1], ['P-00007', 1], ['P-00008', 1], ['P-00009', 1], ['P-00010', 1], ['相機支架', 1, '式']]
  .map(([k, qty, unit = '個'], i) => ({ id: i + 1, line: `1-${i + 1}`, code: /^P-/.test(k) ? k : '', name: k, qty, unit, labor: '' })).concat([{ id: 99, line: '9-1', code: '', name: '安裝工程', qty: 5, unit: '人日', labor: 'eng' }]);
