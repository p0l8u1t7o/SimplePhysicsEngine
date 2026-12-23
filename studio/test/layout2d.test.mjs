// 2D 規劃圖（2026-12-20）：配置資料的檢查、重疊與出界提醒、俯視圖 SVG、自由示意圖的過濾、提示詞
//   node --test studio/test/layout2d.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkLayout, renderLayoutSvg, listSketches, buildLayout, outline, LAYOUT_PROMPT } from '../lib/layout2d.mjs';
import { TASK } from '../lib/prompts.mjs';

const base = () => ({
  format: 1, floor: { x: [-1500, 3000], z: [-1500, 1500] },
  items: [
    { id: 'R1', name: '六軸手臂', kind: 'robot', shape: 'circle', at: [0, 0], r: 250, reach: 1300 },
    { id: 'SL1', name: '重載滑台', kind: 'conveyor', at: [1500, 0], size: [2400, 700] },
    { id: 'T1', name: '旋轉台', kind: 'fixture', shape: 'circle', at: [750, 0], r: 250, on: 'SL1' },
    { id: 'OP', name: '上下料作業區', kind: 'area', at: [1950, 0], size: [1500, 1500] },
  ],
  zones: [{ kind: 'fence', label: '安全圍籬', points: [[-800, -1200], [1350, -1200], [1350, 1200], [-800, 1200]] }],
  flows: [{ from: 'OP', to: 'T1', label: '工件進出' }],
});

test('檢查：格式正確就通過；疊放用 on、作業區不算重疊', () => {
  const r = checkLayout(base());
  assert.ok(r.ok, r.errors.join('；')); assert.deepEqual(r.warnings, []);
});

test('檢查：格式錯誤列出每一項（退回給規劃角色）', () => {
  assert.match(checkLayout(null).errors[0], /物件/);
  assert.match(checkLayout({ __error: 'Unexpected token' }).errors[0], /不是合法 JSON/);
  const d = base();
  d.items.push({ id: 'R1', name: '', at: [1], size: [0, 10], kind: 'robotic' });
  d.items[2].on = 'NOPE'; d.flows.push({ from: 'X9', to: 'R1' }); d.zones.push({ points: [[0, 0], [1, 1]] });
  const e = checkLayout(d).errors.join('\n');
  for (const s of ['id 重複', '缺 name', 'at 要是', 'size 要是', 'kind 只能是', 'on 指到不存在的 NOPE', 'flows[1] 的 from', 'zones[1] 的 points']) assert.ok(e.includes(s), `${s}\n${e}`);
});

test('檢查：重疊與出界只提醒；旋轉後的外框照 rot 算', () => {
  const d = base();
  delete d.items[2].on;                                    // 旋轉台沒標在滑台上：和滑台重疊
  d.items.push({ id: 'C1', name: '電控櫃', kind: 'cabinet', at: [2900, 1400], size: [600, 500] });     // 超出 floor
  const r = checkLayout(d);
  assert.ok(r.ok);
  assert.ok(r.warnings.some(w => /T1.*SL1.*重疊|SL1.*T1.*重疊/.test(w)), r.warnings.join('\n'));
  assert.ok(r.warnings.some(w => /C1.*超出 floor/.test(w)));
  // 1000×100 的長條轉 90° 後佔 Z 方向
  const o = outline({ at: [0, 0], size: [1000, 100], rot: 90 }), zs = o.map(p => p[1]);
  assert.ok(Math.max(...zs) - Math.min(...zs) > 990);
});

test('俯視圖：同一份資料逐字相同，標出 id、清單、整體尺寸；名稱會跳脫', () => {
  const d = base(); d.items[0].name = '手臂<script>alert(1)</script>';
  const a = renderLayoutSvg(d, { title: '測試站：配置圖' }), b = renderLayoutSvg(structuredClone(d), { title: '測試站：配置圖' });
  assert.equal(a, b);
  assert.match(a, /^<svg /); assert.match(a, /<title>測試站：配置圖<\/title>/);
  for (const id of ['R1', 'SL1', 'T1', 'OP']) assert.ok(a.includes(`>${id}<`), id);
  assert.ok(!a.includes('<script>')); assert.ok(a.includes('&lt;script&gt;'));
  assert.match(a, /設備清單/); assert.match(a, />1 m</);
  assert.ok(!/NaN|undefined|Infinity/.test(a));
});

test('整體尺寸：站在圍籬外的人員不算進設備佔地；只有人員時也畫得出來', () => {
  const dims = d => [...renderLayoutSvg(d).matchAll(/(?:text-anchor="middle"|y="[\d.]+")>(\d+)<\/text>/g)].map(m => +m[1]);
  const d = base(), before = dims(d);
  assert.deepEqual(before, [3500, 2400]);
  d.items.push({ id: 'P1', name: '操作員', kind: 'person', shape: 'circle', at: [0, 1900], r: 200 });
  assert.deepEqual(dims(d), before);
  assert.deepEqual(dims({ format: 1, items: [{ id: 'P1', name: '操作員', kind: 'person', shape: 'circle', at: [0, 0], r: 200 }] }), [400, 400]);
});

test('buildLayout 與示意圖：通過才畫圖；危險或太大的示意圖略過', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-layout-')), J = { plan: join(dir, 'plan') };
  try {
    mkdirSync(join(J.plan, 'sketches'), { recursive: true });
    assert.equal(buildLayout(J), null, '沒附配置資料就不處理');
    writeFileSync(join(J.plan, 'layout2d.json'), '{ "items": [ ');
    assert.ok(!buildLayout(J).ok); assert.ok(!existsSync(join(J.plan, 'layout2d.svg')));
    writeFileSync(join(J.plan, 'layout2d.json'), JSON.stringify(base()));
    const r = buildLayout(J, { title: '圖' });
    assert.ok(r.ok); assert.equal(r.items, 4); assert.match(readFileSync(join(J.plan, 'layout2d.svg'), 'utf8'), /<title>圖<\/title>/);

    const sk = (f, s) => writeFileSync(join(J.plan, 'sketches', f), s);
    sk('a-section.svg', '<svg xmlns="http://www.w3.org/2000/svg"><title>孔的剖面</title><rect width="10" height="10"/></svg>');
    sk('b-script.svg', '<svg><script>alert(1)</script></svg>');
    sk('c-onload.svg', '<svg onload="alert(1)"></svg>');
    sk('d-link.svg', '<svg><image href="https://example.com/x.png"/></svg>');
    sk('e-fo.svg', '<svg><foreignObject></foreignObject></svg>');
    sk('f-big.svg', '<svg>' + 'x'.repeat(1024 * 1024) + '</svg>');
    sk('g-note.txt', 'not svg');
    const l = listSketches(J);
    assert.deepEqual(l.ok, [{ file: 'sketches/a-section.svg', title: '孔的剖面' }]);
    assert.deepEqual(l.skipped.map(s => s.file), ['b-script.svg', 'c-onload.svg', 'd-link.svg', 'e-fo.svg', 'f-big.svg']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('提示詞：規劃說明怎麼附 2D 圖；開發照圖做；審查核對', () => {
  assert.match(TASK.plan({ components: ['assess', '3d'] }), /layout2d\.json[\s\S]*sketches/);
  assert.match(TASK.build({ components: ['3d'] }), /layout2d\.json.*照它的座標/);
  // 提示裡的範例本身要通過檢查、沒有重疊提醒（代理會照抄）
  const ex = checkLayout(JSON.parse(/```json\n([\s\S]*?)```/.exec(LAYOUT_PROMPT)[1]));
  assert.ok(ex.ok, ex.errors.join('；')); assert.deepEqual(ex.warnings, []);
});

// 轉圖工具（規劃角色看自己畫的圖）：配置資料錯了結束碼 1 並列出錯誤；有 Chrome／Edge 時實際轉成 PNG
test('轉圖工具：錯誤列出來；通過時俯視圖與示意圖都轉成 PNG', async () => {
  const { spawnSync } = await import('node:child_process');
  const { PREVIEW_TOOL } = await import('../lib/layout2d.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'vs3d-preview-'));
  try {
    writeFileSync(join(dir, 'bad.json'), JSON.stringify({ items: [{ id: 'A' }] }));
    let r = spawnSync(process.execPath, [PREVIEW_TOOL, '--layout', join(dir, 'bad.json'), '--out', join(dir, 'out')], { encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout + r.stderr); assert.match(r.stdout, /✗ items\[0\]（A） 缺 name/);
    const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).some(existsSync);
    if (!chrome) return;
    writeFileSync(join(dir, 'ok.json'), JSON.stringify(base()));
    mkdirSync(join(dir, 'sk')); writeFileSync(join(dir, 'sk', 'a.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#217346"/></svg>');
    r = spawnSync(process.execPath, [PREVIEW_TOOL, '--layout', join(dir, 'ok.json'), join(dir, 'sk'), '--out', join(dir, 'out'), '--width', '800'], { encoding: 'utf8', timeout: 90000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    for (const f of ['layout2d.png', 'a.png']) assert.deepEqual([...readFileSync(join(dir, 'out', f)).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], f);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
