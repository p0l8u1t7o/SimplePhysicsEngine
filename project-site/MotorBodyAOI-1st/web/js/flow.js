// 流程的常數：站別、模式（＝machine.json 的配方）與示範料件。網頁、檢查與動作規劃（tools/plan/）共用。
export const STATIONS = ['換線（換爪）', '雙入料＋CCD', '站 3 Robot-1 取像', '分度台＋翻轉', '站 4 Robot-2 取像', 'Pass／NG 出料'];
export const MODES = { body: '本體（擴充）', cover: '端蓋（既有）' };
export const N_PARTS = 4;
export const NG_PART = 2;                                  // 示範：第 3 顆判 NG
export const IN_YAW = [37, -112, 154, -58];                // 來料角度（CCD1 判角後手臂預轉）
