// 場景裡的市購品 ↔ 元件庫編號（bom 檢查用編號比對成本表 .studio/plan/bom.json）。
// 沿用的元件寫既有編號；新元件在 vs3d assess --repo import 時取得編號。
export const REF = {
  tower: 'P-00084',        // 三色燈（Patlite LR 級）：控制箱主燈＋兩槽狀態燈
  hmi: 'P-00221',          // HMI 與燈號（Keyence VT 級）
  estop: 'P-00319',             // 急停與復歸按鈕
  fan: 'P-00320',               // 控制箱散熱風扇
  vacuumPump: 'P-00303',        // 油式真空泵 120 L/min（報價單第 7 項）
  drainPump: 'P-00304',         // 產氫桶出水泵 1/2 HP（報價單第 18 項）
  waterTank: 'P-00306',         // 純水槽 60 L
  lockCylinder: 'P-00287',      // 卡榫環鎖定氣缸
  lockSwitch: 'P-00288',        // 槽蓋（鎖環）微動開關
  gasSpring: 'P-00322',         // 槽蓋氣彈簧（翻蓋輔助）
  dolly: 'P-00308',             // 燃料匣台車
};
