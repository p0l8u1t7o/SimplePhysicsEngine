// 光學需求卡的 10 句測試需求（開發書 W22）。card：正確的摘錄（值＋原文）；ask：必要但沒說、一定要追問的項目（依問的順序）
const u = (value, quote) => ({ value, source: 'user', quote });
export const REQUESTS = [
  { text: '鏡面不鏽鋼蓋 40×30 mm，刮傷 0.05 mm 與髒污都要檢出，節拍 3 秒', ask: ['wd'],
    card: { target: u([40, 30], '40×30 mm'), defectKinds: u(['刮傷', '髒污'], '刮傷 0.05 mm 與髒污都要檢出'), defect: u(0.05, '刮傷 0.05 mm'), material: u('鏡面金屬', '鏡面不鏽鋼蓋'), takt: u(3, '節拍 3 秒') } },
  { text: '車削鋁件要看刮傷', ask: ['defect', 'target', 'wd'],
    card: { material: u('車削鋁', '車削鋁件'), defectKinds: u(['刮傷'], '要看刮傷') } },
  { text: '幫我設計一個 AOI', ask: ['defectKinds', 'defect', 'material', 'target', 'wd'], card: {} },
  { text: '黑色 ABS 外殼，最小瑕疵 80 µm，視野 10 公分 × 8 公分，鏡頭離工件至少 30 cm，檢查刮傷', ask: [],
    card: { material: u('黑色塑膠', '黑色 ABS 外殼'), defect: u(0.08, '最小瑕疵 80 µm'), target: u([100, 80], '10 公分 × 8 公分'), wd: u(300, '至少 30 cm'), defectKinds: u(['刮傷'], '檢查刮傷') } },
  { text: 'PCB 綠漆板要檢查漏裝，每分鐘 30 件，輸送帶不停，速度 200 mm/s', ask: ['defect', 'target', 'wd'],
    card: { material: u('PCB 綠漆', 'PCB 綠漆板'), defectKinds: u(['缺件'], '檢查漏裝'), takt: u(2, '每分鐘 30 件'), speed: u(200, '速度 200 mm/s') } },
  { text: '噴砂鋁蓋上的碰傷要抓得到，大概 5 條的深度也要看到，一次拍 60x45mm', ask: ['wd'],
    card: { material: u('噴砂面', '噴砂鋁蓋'), defectKinds: u(['凹痕'], '碰傷要抓得到'), defect: u(0.05, '5 條'), target: u([60, 45], '60x45mm') } },
  { text: '透明玻璃瓶的缺角，兩秒一瓶，相機架在 25 公分外', ask: ['defect', 'target'],
    card: { material: u('透明', '透明玻璃瓶'), defectKinds: u(['缺件'], '缺角'), takt: u(2, '兩秒一瓶'), wd: u(250, '25 公分外') } },
  { text: '銅箔表面的油污與刮痕，瑕疵 0.1～0.3mm，工作距離 110mm', ask: ['target'],
    card: { material: u('銅箔', '銅箔表面'), defectKinds: u(['刮傷', '髒污'], '油污與刮痕'), defect: u(0.1, '瑕疵 0.1～0.3mm'), wd: u(110, '工作距離 110mm') } },
  { text: '白色塑膠件，範圍三公分見方，停下來拍', ask: ['defectKinds', 'defect', 'wd'],
    card: { material: u('白色塑膠', '白色塑膠件'), target: u([30, 30], '三公分見方'), speed: u(0, '停下來拍') } },
  { text: '客戶說之前的相機看不清楚，希望可以更清楚，反光也不要那麼嚴重', ask: ['defectKinds', 'defect', 'material', 'target', 'wd'], card: {} },
];
// 亂編的代理：每一項都填看起來合理的值。沒說的要全部被擋下來
export const INVENTED = { defectKinds: ['凹痕'], defect: 0.07, material: '霧面金屬', target: [77, 66], wd: 333, heightRange: 1.7, takt: 7, speed: 123, background: '白色塑膠' };
