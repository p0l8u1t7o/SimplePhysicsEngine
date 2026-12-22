// 廠房環境光：天花板兩排長條燈、一側大門的天光、淺色牆面與中灰地坪。金屬與烤漆的反射會看到長條燈，比原本的方塊房間像現場。
// createStage({ environment: 'plant' }) 使用；只用來產生環境貼圖，不會出現在畫面裡。
import * as THREE from 'three';

export function plantEnvironment() {
  const scene = new THREE.Scene(), box = new THREE.BoxGeometry(); scene.name = 'plant-environment';
  const block = (size, at, color, level = 1, side = THREE.FrontSide) => { const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(level), side, toneMapped: false })); m.scale.set(...size); m.position.set(...at); scene.add(m); return m; };
  const wall = (size, at, color, level) => block(size, at, color, level);
  wall([40, .2, 40], [0, -4, 0], 0x8d9196, .8);                                            // 地坪
  wall([40, .2, 40], [0, 9, 0], 0xb9bfc6, .8);                                              // 天花板
  for (const s of [-1, 1]) { wall([.2, 13, 40], [s * 20, 2.5, 0], 0xd3d8dc, 1.25); wall([40, 13, .2], [0, 2.5, s * 20], 0xd3d8dc, 1.25); }
  for (const s of [-1, 1]) { wall([.3, 3, 40], [s * 19.8, -2.5, 0], 0x6b7580, .8); wall([40, 3, .3], [0, -2.5, s * 19.8], 0x6b7580, .8); }   // 牆腳深色帶
  for (const x of [-12, -4, 4, 12]) for (const z of [-11, 0, 11]) wall([.9, .15, 7.5], [x, 8.2, z], 0xfff8ee, 11);                       // 長條燈
  for (const x of [-16, -8, 0, 8, 16]) wall([.35, .6, 40], [x, 8.7, 0], 0x59626b, .4);        // 樑
  wall([.3, 6, 9], [-19.6, 0, 5], 0xdcecff, 5);                                              // 大門的天光
  return scene;
}
