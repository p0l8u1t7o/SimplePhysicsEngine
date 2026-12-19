// 二進位陣列編碼：typed array ⇄ base64 字串（匯入的 CAD 網格、逐面資料用它存成 JS 模組，Node 與瀏覽器共用）。
// 從 MotorBodyAOI-1st／2nd（i16/u16/u32/f32）與 PlumbingFixtureInspection（i32/u32/u16/u8/f32）收進 core（core 1.24.0），
// 型別代碼取聯集，既有的編碼字串都能直接解。
const TYPES = { i16: Int16Array, i32: Int32Array, u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, f32: Float32Array };

export function encode(arr) {
  const type = Object.keys(TYPES).find(k => arr instanceof TYPES[k]);
  if (!type) throw new Error('codec: 不支援的陣列型別');
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `${type}:${btoa(s)}`;
}

export function decode(str) {
  const [type, data] = str.split(':'), bin = atob(data), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TYPES[type](bytes.buffer);
}

// 索引陣列：頂點數 < 65536 用 Uint16，否則 Uint32
export const indexArray = (n, len) => n < 65536 ? new Uint16Array(len) : new Uint32Array(len);
