// 介面色票（平台升級 W30）：淺色、深色兩組都要有同樣的名稱；文字對比至少 4.5:1；色票區塊以外不能寫死顏色。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const SRC = new URL('../ui/src/', import.meta.url), css = readFileSync(new URL('styles.css', SRC), 'utf8');
const cut = (a, b) => css.slice(css.indexOf(a) + a.length, css.indexOf(b));
const tokens = t => Object.fromEntries([...t.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const light = tokens(cut('/* tokens:light */', '/* tokens:dark')), dark = tokens(cut('/* tokens:dark', '/* tokens:end */')), THEMES = { light, dark };
const lum = hex => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };

test('兩組主題的色票名稱相同（尺寸類只寫在淺色）', () => {
  const same = Object.keys(light).filter(k => !['--r', '--h'].includes(k)); assert.deepEqual(same.filter(k => !(k in dark)), []); assert.deepEqual(Object.keys(dark).filter(k => !(k in light)), []);
});

const TEXT = [
  ...['--fg', '--mute', '--ink', '--accent', '--ok', '--bad', '--warn'].flatMap(f => ['--bg', '--panel', '--panel2'].map(b => [f, b])),
  ['--fg', '--page'], ['--fg', '--chip'], ['--mute', '--chip'], ['--ink', '--band'], ['--fg', '--band'], ['--mute', '--band'], ['--fg', '--accent-soft'], ['--mute', '--accent-soft'], ['--ink', '--accent-soft'], ['--accent', '--accent-soft'], ['--accent-fg', '--accent'],
  ['--ok', '--ok-soft'], ['--bad', '--bad-soft'], ['--warn', '--warn-soft'], ['--code-fg', '--code'],
  ...['--side-fg', '--side-mute'].map(f => [f, '--side']), ['--side-mute', '--side-hover'], ['--side-fg', '--side-hover'], ['--side-fg', '--side-on'], ['--side-btn-fg', '--side-btn'], ['--side-warn-fg', '--side-warn'],
];
for (const [name, t] of Object.entries(THEMES)) {
  test(`${name}：文字對比至少 4.5:1`, () => {
    const low = TEXT.map(([f, b]) => [f, b, ratio(t[f], t[b])]).filter(x => x[2] < 4.5).map(([f, b, r]) => `${f} 在 ${b}：${r.toFixed(2)}`); assert.deepEqual(low, []);
  });
  test(`${name}：圖表線條、選取框和底色至少 3:1`, () => {
    const low = ['--s1', '--s2', '--s3', '--accent'].map(f => [f, ratio(t[f], t['--panel'])]).filter(x => x[1] < 3); assert.deepEqual(low, []);
  });
}
test('狀態色分開：通過、警告、失敗、主要操作不共用同一個值', () => { for (const t of Object.values(THEMES)) assert.equal(new Set([t['--ok'], t['--warn'], t['--bad'], t['--accent']]).size, 4); });

test('色票區塊以外不寫死顏色', () => {
  const rest = css.slice(css.indexOf('/* tokens:end */')), hard = /#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(/i;
  assert.deepEqual(rest.split('\n').filter(l => hard.test(l)), []);
  for (const f of readdirSync(SRC).filter(f => /\.jsx?$/.test(f))) assert.deepEqual(readFileSync(new URL(f, SRC), 'utf8').split('\n').filter(l => /['"`](#[0-9a-f]{3}|#[0-9a-f]{6})['"`]|\b(rgb|hsl)a?\(/i.test(l)), [], f);
});

test('每個 var(--…) 都有定義', () => {
  const known = new Set([...Object.keys(light), ...[...css.matchAll(/(--[a-z0-9-]+):/g)].map(m => m[1]), ...readdirSync(SRC).filter(f => f.endsWith('.jsx')).flatMap(f => [...readFileSync(new URL(f, SRC), 'utf8').matchAll(/'(--[a-z0-9-]+)':/g)].map(m => m[1]))]), files = [css, ...readdirSync(SRC).filter(f => /\.jsx?$/.test(f)).map(f => readFileSync(new URL(f, SRC), 'utf8'))];
  const unknown = new Set(files.flatMap(t => [...t.matchAll(/var\((--[a-z0-9-]+)\)/g)].map(m => m[1])).filter(k => !known.has(k))); assert.deepEqual([...unknown], []);
});

test('index.html 和 theme.js 用同一個鍵值，畫面出來前就套主題', () => {
  const html = readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8'), js = readFileSync(new URL('theme.js', SRC), 'utf8');
  assert.ok(html.indexOf("'vs3d-theme'") > 0 && html.indexOf("'vs3d-theme'") < html.indexOf('<body>')); assert.match(js, /KEY = 'vs3d-theme'/);
});

// 新版展示外殼（core/ui/shell，W37）用同一套規則
const shell = readFileSync(new URL('../../core/ui/shell/shell.css', import.meta.url), 'utf8'), part = (a, b) => shell.slice(shell.indexOf(a) + a.length, shell.indexOf(b));
test('展示外殼：兩組色票名稱相同、文字對比至少 4.5:1、區塊以外不寫死顏色', () => {
  const a = tokens(part('/* tokens:light */', '/* tokens:dark')), b = tokens(part('/* tokens:dark */', '/* tokens:end */')), sizes = ['--font', '--top', '--bottom'];
  assert.deepEqual(Object.keys(a).filter(k => !sizes.includes(k)).sort(), Object.keys(b).sort());
  const pairs = [...['--fg', '--muted', '--ink', '--ok', '--warn', '--bad'].flatMap(f => ['--panel', '--panel2'].map(g => [f, g])), ['--fg', '--bg'], ['--muted', '--bg'], ['--fg', '--accent-soft'], ['--ink', '--accent-soft'], ['--fg', '--line'], ['--accent-fg', '--accent'], ['--ok', '--ok-soft'], ['--warn', '--warn-soft'], ['--bad', '--bad-soft']];
  for (const [name, t] of [['light', a], ['dark', b]]) assert.deepEqual(pairs.map(([f, g]) => [f, g, ratio(t[f], t[g])]).filter(x => x[2] < 4.5).map(([f, g, r]) => `${name} ${f} 在 ${g}：${r.toFixed(2)}`), []);
  assert.deepEqual(shell.slice(shell.indexOf('/* tokens:end */')).split('\n').filter(l => /#[0-9a-f]{3,8}\b(?=[;\s])|\b(rgb|hsl)a?\(/i.test(l) && !/^#|^html/.test(l)), []);
});
test('展示外殼：兩種範本都用它，boot.js 在樣式之前', () => {
  for (const d of ['template', 'template-machine']) { const h = readFileSync(new URL(`../../core/${d}/web/index.html`, import.meta.url), 'utf8'); assert.ok(h.indexOf('shell/boot.js') > 0 && h.indexOf('shell/boot.js') < h.indexOf('shell/shell.css') && h.indexOf('shell/shell.css') < h.indexOf('href="css/style.css"')); assert.match(readFileSync(new URL(`../../core/${d}/web/js/main.js`, import.meta.url), 'utf8'), /installShell\(\{ stage \}\)/); }
});
