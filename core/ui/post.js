// 後處理與畫質分級（createStage({ quality }) 使用；站通常不直接呼叫）。沒填 quality 的站不會跑到這裡，畫面和以前相同。
//
//   級別      內容
//   high      接觸陰影（GTAO，全解析度）＋4 倍反鋸齒，平行光陰影照站的設定
//   medium    接觸陰影半解析度、陰影貼圖最多 1024
//   low       原本的繪圖流程，沒有後處理（手機、平板預設）
//   auto      依裝置選起始級別，再量前 60 格的時間，太慢就降一級；同一次瀏覽只降不升
//
// 畫法：不透明件 → 接觸陰影乘上去 → 透明件（相機光錐、雷射、玻璃）與線條 → 搬到螢幕。
//   透明件與線條最後才畫，所以不會在別人身上留下陰影，自己也不會變黑。
// 對數深度：GTAO 原本只認得一般深度，這裡把「深度 → 位置」換成對數深度的公式，不必關掉對數深度（大場景照樣能用）。
// 反鋸齒用多重取樣而不是 SMAA：和原本畫面同一種做法，細線條與鋁擠溝槽不會糊掉，也不用多帶 SMAA 的查表貼圖。
// 網址 ?quality=high|medium|low 強制指定（量測、比對用）；?ao=0～1 覆寫接觸陰影強度、?ao=only 只看接觸陰影。
import * as THREE from 'three';
import { GTAOShader, generateMagicSquareNoise } from 'three/addons/shaders/GTAOShader.js';

export const QUALITY = ['high', 'medium', 'low'];
const SLOW_MS = 34, WARMUP = 10, FRAMES = 60, KEY = 'spe-quality';          // 60 格的中位數超過 34 ms（約 30 fps）就降級

// 透視相機的深度貼圖 → 到相機平面的距離：對數深度存的是 log2(1 + w) ÷ log2(1 + far)
const DISTANCE = `uniform float near, far;
  float distanceOf( const in float depth ) {
    #if LOG_DEPTH == 1
      return exp2( depth * log2( far + 1.0 ) ) - 1.0;
    #else
      return near * far / ( far - depth * ( far - near ) );
    #endif
  }`;
const POSITION = `${DISTANCE}
  vec3 getViewPosition( const in vec2 screenPosition, const in float depth ) {
    vec2 ndc = screenPosition * 2.0 - 1.0;
    return vec3( ndc.x * cameraProjectionMatrixInverse[0][0] + cameraProjectionMatrixInverse[3][0], ndc.y * cameraProjectionMatrixInverse[1][1] + cameraProjectionMatrixInverse[3][1], - 1.0 ) * distanceOf( depth );
  }`;
const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
// 換掉 GTAO 著色器裡「深度 → 位置」的函式
export function gtaoFragment() {
  const src = GTAOShader.fragmentShader, from = src.indexOf('vec3 getViewPosition('), to = src.indexOf('}', from);
  if (from < 0 || to < 0) throw new Error('GTAO 著色器和預期不同（three.js 升級過？），core/ui/post.js 要跟著改');
  return src.slice(0, from) + POSITION + src.slice(to + 1);
}
// GTAO 的方向雜訊是 5 × 5 像素一塊重複的磚：在同一個面上平均剛好一塊，雜訊就會消掉。
// 同一個面＝深度落在中心點斜率延伸出去的平面上；半解析度時也在全解析度做，邊緣不會溢出
const BLUR = `varying vec2 vUv; uniform sampler2D tAO; uniform highp sampler2D tDepth; uniform vec2 texel; uniform float tolerance, reach, radius; ${DISTANCE}
  float at( ivec2 p ) { return distanceOf( texelFetch( tDepth, clamp( p, ivec2( 0 ), textureSize( tDepth, 0 ) - 1 ), 0 ).r ); }
  void main() {
    ivec2 full = textureSize( tDepth, 0 ), p = ivec2( vUv * vec2( full ) );
    float raw = texelFetch( tDepth, p, 0 ).r; if ( raw >= 1.0 ) { gl_FragColor = vec4( 1.0 ); return; }
    float c = distanceOf( raw ), l = c - at( p - ivec2( 1, 0 ) ), r = at( p + ivec2( 1, 0 ) ) - c, b = c - at( p - ivec2( 0, 1 ) ), t = at( p + ivec2( 0, 1 ) ) - c;
    vec2 slope = vec2( abs( l ) < abs( r ) ? l : r, abs( b ) < abs( t ) ? b : t );
    float sum = 0.0, weight = 0.0;
    for ( int j = - 2; j <= 2; j ++ ) for ( int i = - 2; i <= 2; i ++ ) {
      vec2 uv = vUv + vec2( i, j ) * texel, off = ( uv - vUv ) * vec2( full );
      float w = max( 1e-4, 1.0 - abs( distanceOf( textureLod( tDepth, uv, 0.0 ).r ) - c - dot( slope, off ) ) / tolerance );
      sum += w * textureLod( tAO, uv, 0.0 ).r; weight += w;
    }
    // 陰影半徑在畫面上只剩幾個像素時（太遠，或地坪掠射被壓扁），取樣落在同一格會算出假的暗帶：6 像素以下淡出、2 像素以下不畫
    gl_FragColor = vec4( vec3( mix( 1.0, sum / weight, smoothstep( 2.0, 6.0, reach / c / length( vec2( 1.0, length( slope ) * reach / ( c * radius ) ) ) ) ) ), 1.0 );
  }`;

/** auto 的起始級別：觸控為主的裝置（手機、平板）用 low */
export const deviceQuality = () => matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600 ? 'low' : 'high';

/** 量每格時間決定要不要降級（純計算，測試用得到）：push(毫秒) 回傳 true 代表太慢 */
export function slowMeter({ limit = SLOW_MS, warmup = WARMUP, frames = FRAMES } = {}) {
  let n = 0, list = [], done = false;
  return { get done() { return done; }, reset() { n = 0; list = []; done = false; },
    push(ms) {
      if (done || !(ms > 0) || ms > 1000) return false;                      // 超過 1 秒是切換分頁或中斷點，不算
      if (n++ < warmup) return false;                                        // 前幾格在編譯著色器
      list.push(ms); if (list.length < frames) return false;
      done = true; return list.sort((a, b) => a - b)[frames >> 1] > limit;
    } };
}

/**
 * @param o.renderer, o.scene, o.useLog, o.suns（投影的平行光）
 * @param o.quality   'auto' | 'high' | 'medium' | 'low'
 * @param o.ao        { radius, thickness, intensity }：半徑與厚度單位同場景（mm）
 * @param o.fixed     true：不量時間、不降級（截圖、檢查、錄影）
 */
export function createPost({ renderer, scene, useLog, suns = [], quality = 'auto', ao = {}, fixed = false, qp = new URLSearchParams(location.search), onChange }) {
  const { radius = 60, thickness = radius, intensity = .85 } = ao;
  const forced = QUALITY.includes(qp.get('quality')) ? qp.get('quality') : null, wanted = forced ?? quality;
  if (wanted !== 'auto' && !QUALITY.includes(wanted)) throw new Error(`quality 只能是 auto、${QUALITY.join('、')}：${quality}`);
  const only = qp.get('ao') === 'only', strength = qp.has('ao') && !only ? Math.min(1, Math.max(0, +qp.get('ao') || 0)) : intensity;
  const measured = wanted === 'auto' && !fixed, meter = slowMeter(), mapSize = suns.map(l => l.shadow.mapSize.x);
  let level = wanted === 'auto' ? deviceQuality() : wanted;
  if (measured) try { const seen = sessionStorage.getItem(KEY); if (QUALITY.indexOf(seen) > QUALITY.indexOf(level)) level = seen; } catch { /* 沒有 sessionStorage 就每次重量 */ }

  let target = null, last = 0, ao1 = null, ao2 = null;
  const size = new THREE.Vector2(), dummy = new THREE.WebGLRenderTarget(1, 1), nowhere = new THREE.PerspectiveCamera(1, 1, 1e-3, 2e-3);
  nowhere.position.set(1e8, 1e8, 1e8); nowhere.updateMatrixWorld();
  // 整張畫面的繪製：三角形鋪滿、不看深度
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); sheet.frustumCulled = false;
  const paint = (material, to) => { renderer.setRenderTarget(to); sheet.material = material; renderer.render(sheet, flat); };
  const material = (name, uniforms, fragmentShader, more = {}) => new THREE.ShaderMaterial({ name, vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...more });
  const lens = { near: { value: 1 }, far: { value: 1 }, tDepth: { value: null } }, defines = { LOG_DEPTH: useLog ? 1 : 0 };
  const gtao = material('post-gtao', { ...THREE.UniformsUtils.clone(GTAOShader.uniforms), ...lens }, gtaoFragment(), { defines: { ...GTAOShader.defines, ...defines, NORMAL_VECTOR_TYPE: 0, SAMPLES: 30 } });   // 法線由深度推，不必把整個場景再畫一次
  const g = gtao.uniforms; g.tNoise.value = generateMagicSquareNoise(); g.radius.value = radius; g.thickness.value = thickness; g.distanceExponent.value = 1.5;
  const blur = material('post-blur', { ...lens, tAO: { value: null }, texel: { value: new THREE.Vector2() }, tolerance: { value: radius / 6 }, reach: { value: 1 }, radius: { value: radius } }, BLUR, { defines });
  const multiply = material('post-multiply', { tDiffuse: { value: null }, k: { value: strength } }, 'varying vec2 vUv; uniform sampler2D tDiffuse; uniform float k; void main() { gl_FragColor = vec4( vec3( mix( 1.0, texture2D( tDiffuse, vUv ).r, k ) ), 1.0 ); }', { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.DstAlphaFactor, blendDstAlpha: THREE.ZeroFactor });
  const output = material('post-output', { tDiffuse: { value: null } }, 'varying vec2 vUv; uniform sampler2D tDiffuse; void main() { gl_FragColor = vec4( texture2D( tDiffuse, vUv ).rgb, 1.0 ); }');

  function build() {
    target = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType) });
    // 這個標記讓 three.js 把它當成螢幕畫布：材質直接輸出色調映射後的 sRGB，半透明疊色與反鋸齒都和原本的畫面相同
    //（用一般的線性中間畫布，玻璃會變亮、整片泛白）
    target.isXRRenderTarget = true; lens.tDepth.value = target.depthTexture;
    [ao1, ao2] = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })); blur.uniforms.tAO.value = ao1.texture; multiply.uniforms.tDiffuse.value = ao2.texture;
    resizeTo();
  }
  function resizeTo() {
    const k = level === 'medium' ? .5 : 1, w = Math.max(1, Math.round(size.x * k)), h = Math.max(1, Math.round(size.y * k));
    target.setSize(size.x, size.y); ao1.setSize(w, h); ao2.setSize(size.x, size.y); g.resolution.value.set(w, h); blur.uniforms.texel.value.set(1 / w, 1 / h);
  }
  function release() { if (!target) return; target.depthTexture.dispose(); for (const t of [target, ao1, ao2]) t.dispose(); target = ao1 = ao2 = null; }
  function setLevel(next) {
    level = next; release();
    suns.forEach((l, i) => { const s = level === 'medium' ? Math.min(1024, mapSize[i]) : mapSize[i]; if (l.shadow.mapSize.x !== s) { l.shadow.mapSize.set(s, s); l.shadow.map?.dispose(); l.shadow.map = null; } });
    renderer.shadowMap.needsUpdate = true; onChange?.(level);
  }
  if (level === 'medium') setLevel(level);

  // 先畫不透明件（含透射材質），再畫透明件與線條：用材質的 visible 分兩批，畫完一定還原
  const late = new Set(), early = new Set();
  function split() {
    late.clear(); early.clear();
    const put = (m, line) => { if (m?.visible) (line || (m.transparent && !(m.transmission > 0)) ? late : early).add(m); };
    scene.traverseVisible(o => { if (!o.material) return; const line = o.isLine || o.isPoints || o.isSprite; Array.isArray(o.material) ? o.material.forEach(m => put(m, line)) : put(o.material, line); });
    for (const m of late) early.delete(m);
  }
  const hide = (set, on) => { for (const m of set) m.visible = on; };

  function render(camera) {
    if (measured && !meter.done) {
      const now = performance.now(), ms = last ? now - last : 0; last = now;
      if (meter.push(ms) && level !== 'low') { setLevel(QUALITY[QUALITY.indexOf(level) + 1]); try { sessionStorage.setItem(KEY, level); } catch { /* 同上 */ } meter.reset(); last = 0; }
    }
    if (level === 'low' || !camera.isPerspectiveCamera) { renderer.render(scene, camera); return; }
    renderer.getDrawingBufferSize(size); if (!size.x || !size.y) return;
    if (!target) build(); else if (target.width !== size.x || target.height !== size.y) resizeTo();
    const sm = renderer.shadowMap, auto = sm.autoUpdate, clear = renderer.autoClear, bg = scene.background, old = renderer.getRenderTarget();
    const info = renderer.info, autoInfo = info.autoReset; if (autoInfo) { info.autoReset = false; info.reset(); }   // 繪製次數算整格的總和
    split();
    try {
      // 陰影貼圖要含透明件（它們本來就會投影），所以在分批之前先用看不到任何東西的相機更新一次
      if (sm.enabled && (auto || sm.needsUpdate)) { renderer.setRenderTarget(dummy); renderer.render(scene, nowhere); }
      sm.autoUpdate = false; sm.needsUpdate = false;
      hide(late, false); renderer.setRenderTarget(target); renderer.autoClear = true; renderer.render(scene, camera);
      hide(late, true); hide(early, false);
      renderer.autoClear = false;
      if (strength > 0) {
        lens.near.value = camera.near; lens.far.value = camera.far; g.cameraProjectionMatrix.value.copy(camera.projectionMatrix); g.cameraProjectionMatrixInverse.value.copy(camera.projectionMatrixInverse);
        blur.uniforms.reach.value = radius * camera.projectionMatrix.elements[5] * size.y / 2;      // 除以距離＝半徑在畫面上的像素數
        paint(gtao, ao1); paint(blur, ao2); paint(multiply, target);
      }
      scene.background = null; renderer.setRenderTarget(target); renderer.render(scene, camera);
    } finally {
      hide(late, true); hide(early, true); scene.background = bg; sm.autoUpdate = auto;
    }
    output.uniforms.tDiffuse.value = only ? ao2.texture : target.texture; paint(output, old);
    renderer.autoClear = clear; info.autoReset = autoInfo;
  }
  return { render, get level() { return level; }, setLevel, dispose() { release(); g.tNoise.value.dispose(); sheet.geometry.dispose(); for (const x of [dummy, gtao, blur, multiply, output]) x.dispose(); } };
}
